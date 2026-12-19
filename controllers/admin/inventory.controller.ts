import { Request, Response } from "express";
import mongoose from "mongoose";
import InventoryItem from "../../models/inventory-item.model";
import Product from "../../models/product.model";
import ProductVariant from "../../models/product-variant.model";
import AttributeProduct from "../../models/attribute-product.model";
import StockReceipt from "../../models/stock-receipt.model";
import Supplier from "../../models/supplier.model";
import CategoryProduct from "../../models/category-product.model";
import WarrantyTicket from "../../models/warranty-ticket.model";
import { pathAdmin } from "../../configs/variable.config";
import { logAdminAction } from "../../helpers/log.helper";
import { syncStockToProduct, ensureDefaultVariantsForProducts } from "../../helpers/variant.helper";
import moment from "moment";
import slugify from "slugify";
import Papa from "papaparse";
import { Parser } from "json2csv";
import { isXlsxBuffer, parseXlsxRows } from "../../helpers/xlsx.helper";

interface DraftLineMeta {
  parentName: string;
  colorLabel?: string;
  colorEnHint?: string;
  sku?: string;
  inventoryType?: "imei" | "quantity";
}

interface ReceiptLineInput {
  variantId: string;
  quantity?: number | string;
  identifiers?: string[] | string;
  purchasePrice?: number | string;
  draftMeta?: DraftLineMeta;
}

const normalizeLookupKey = (s: string): string =>
  String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

const buildSmartAutoSku = (name: string): string => {
  const cleaned = String(name || "")
    .replace(/đtdđ|dtdđ|điện thoại di động|màu/gi, " ")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .replace(/\s+/g, " ")
    .trim();
  const slug = slugify(cleaned || name, { replacement: "-", lower: false, strict: true }).toUpperCase();
  return (slug || `SP-${Date.now()}`).slice(0, 48).replace(/-+$/, "");
};

const normalizeIdentifiers = (value: unknown): string[] => {
  const values = Array.isArray(value) ? value : typeof value === "string" ? value.split(/[\n,;]+/) : [];
  return values.map((item) => String(item).trim().toUpperCase()).filter(Boolean);
};

const createReceiptCode = (): string => {
  const dateStr = moment().format("YYMMDD");
  const randomSuffix = Math.floor(1000 + Math.random() * 9000);
  return `PNK-${dateStr}-${randomSuffix}`;
};

// ==========================================
// 1. DANH SÁCH TỒN KHO & IN PHIẾU KHO THEO KỲ
// ==========================================
const buildInventoryReportData = async (req: Request) => {
  const keyword = typeof req.query.keyword === "string" ? req.query.keyword.trim() : "";
  const status = typeof req.query.status === "string" ? req.query.status.trim() : "";
  const parentCategory = typeof req.query.parentCategory === "string" ? req.query.parentCategory.trim() : "";
  const fromDate = typeof req.query.fromDate === "string" ? req.query.fromDate.trim() : "";
  const toDate = typeof req.query.toDate === "string" ? req.query.toDate.trim() : "";

  const allCategories: any[] = await CategoryProduct.find({ deleted: false })
    .select("_id name parent")
    .sort({ name: 1 })
    .lean();
  const parentCategories = allCategories.filter((c) => !c.parent || String(c.parent).trim() === "");

  const andConditions: any[] = [{ deleted: false }];
  const validStatus = ["available", "sold", "warranty", "returned", "damaged", "liquidated"].includes(status)
    ? status
    : "";
  if (validStatus) {
    andConditions.push({ status: validStatus });
  }

  // Lọc theo khoảng ngày (giờ Việt Nam UTC+7)
  if (fromDate || toDate) {
    const dateRange: any = {};
    if (/^\d{4}-\d{2}-\d{2}$/.test(fromDate)) {
      dateRange.$gte = new Date(`${fromDate}T00:00:00.000+07:00`);
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(toDate)) {
      dateRange.$lte = new Date(`${toDate}T23:59:59.999+07:00`);
    }
    if (Object.keys(dateRange).length > 0) {
      if (validStatus === "sold") {
        andConditions.push({
          $or: [
            { soldAt: dateRange },
            { soldAt: { $exists: false }, updatedAt: dateRange },
            { soldAt: null, updatedAt: dateRange }
          ]
        });
      } else if (validStatus === "available") {
        andConditions.push({
          $or: [
            { receivedAt: dateRange },
            { receivedAt: { $exists: false }, createdAt: dateRange }
          ]
        });
      } else {
        andConditions.push({
          $or: [{ receivedAt: dateRange }, { soldAt: dateRange }, { createdAt: dateRange }]
        });
      }
    }
  }

  let parentCategoryName = "";
  if (parentCategory) {
    if (parentCategory === "uncategorized") {
      parentCategoryName = "Chưa phân loại";
      const uncategorizedProducts = await Product.find({
        deleted: false,
        $or: [{ category: { $exists: false } }, { category: { $size: 0 } }]
      })
        .select("_id")
        .lean();
      andConditions.push({ productId: { $in: uncategorizedProducts.map((p) => p._id) } });
    } else {
      const catDoc = allCategories.find((c) => String(c._id) === parentCategory);
      parentCategoryName = catDoc ? catDoc.name : "";
      const collectDescendantIds = (rootId: string): string[] => {
        const collected = new Set<string>([rootId]);
        const queue = [rootId];
        while (queue.length > 0) {
          const curr = queue.shift()!;
          for (const cat of allCategories) {
            const cid = String(cat._id);
            if (String(cat.parent || "") === curr && !collected.has(cid)) {
              collected.add(cid);
              queue.push(cid);
            }
          }
        }
        return Array.from(collected);
      };

      const targetCategoryIds = collectDescendantIds(parentCategory);
      const matchedCatProducts = await Product.find({
        deleted: false,
        category: { $in: targetCategoryIds }
      })
        .select("_id")
        .lean();
      andConditions.push({ productId: { $in: matchedCatProducts.map((p) => p._id) } });
    }
  }

  if (keyword) {
    const regex = new RegExp(keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    const [matchedProducts, matchedVariants] = await Promise.all([
      Product.find({ name: regex, deleted: false }).select("_id").lean(),
      ProductVariant.find({ sku: regex }).select("_id").lean()
    ]);
    andConditions.push({
      $or: [
        { identifier: regex },
        { productId: { $in: matchedProducts.map((p) => p._id) } },
        { variantId: { $in: matchedVariants.map((v) => v._id) } }
      ]
    });
  }

  const find: any = andConditions.length === 1 ? andConditions[0] : { $and: andConditions };

  const inventoryItems = await InventoryItem.find(find)
    .populate("productId", "name inventoryType images purchasePrice")
    .populate("variantId", "sku attributeValue stock purchasePrice")
    .populate({
      path: "receiptId",
      match: { deleted: false },
      select: "receiptCode supplierId createdAt",
      populate: { path: "supplierId", select: "name" }
    })
    .sort({ createdAt: -1 })
    .lean();

  interface SkuGroup {
    variantId: string;
    productId: string;
    productName: string;
    productImage: string;
    sku: string;
    attributeLabel: string;
    inventoryType: string;
    totalQuantity: number;
    availableCount: number;
    soldCount: number;
    otherCount: number;
    unitCost: number;
    totalCostValue: number;
    suppliers: Array<{ id: string; name: string }>;
    latestReceipt?: { id: string; code: string; date: Date };
    identifiers: Array<{
      id: string;
      identifier: string;
      status: string;
      receiptCode?: string;
      supplierName?: string;
    }>;
  }

  const skuMap = new Map<string, SkuGroup>();

  for (const item of inventoryItems) {
    if (!item.variantId || !item.productId) continue;
    const v: any = item.variantId;
    const p: any = item.productId;
    const variantIdStr = String(v._id);

    if (!skuMap.has(variantIdStr)) {
      const attributeLabel = Array.isArray(v.attributeValue)
        ? v.attributeValue.map((a: any) => a.label || a.value || "").filter(Boolean).join(" - ")
        : "";
      const defaultUnitCost = Number(item.purchasePrice || v.purchasePrice || p.purchasePrice || 0);

      skuMap.set(variantIdStr, {
        variantId: variantIdStr,
        productId: String(p._id),
        productName: p.name || "Sản phẩm",
        productImage: (p.images && p.images[0]) || "",
        sku: v.sku || "N/A",
        attributeLabel,
        inventoryType: item.trackingType || p.inventoryType || "quantity",
        totalQuantity: 0,
        availableCount: 0,
        soldCount: 0,
        otherCount: 0,
        unitCost: defaultUnitCost,
        totalCostValue: 0,
        suppliers: [],
        identifiers: []
      });
    }

    const group = skuMap.get(variantIdStr)!;
    const qty = item.trackingType === "quantity" ? (Number(item.quantity) || 1) : 1;
    const itemCost = Number(item.purchasePrice || v.purchasePrice || p.purchasePrice || 0);
    if (!group.unitCost && itemCost > 0) group.unitCost = itemCost;

    group.totalQuantity += qty;
    group.totalCostValue += qty * itemCost;
    if (item.status === "available") {
      group.availableCount += qty;
    } else if (item.status === "sold") {
      group.soldCount += qty;
    } else {
      group.otherCount += qty;
    }

    const receipt: any = item.receiptId;
    if (receipt) {
      if (!group.latestReceipt || new Date(receipt.createdAt) > new Date(group.latestReceipt.date)) {
        group.latestReceipt = { id: String(receipt._id), code: receipt.receiptCode, date: receipt.createdAt };
      }
      if (receipt.supplierId && !group.suppliers.some((s) => s.id === String(receipt.supplierId._id))) {
        group.suppliers.push({ id: String(receipt.supplierId._id), name: receipt.supplierId.name });
      }
    }

    if (item.identifier) {
      group.identifiers.push({
        id: String(item._id),
        identifier: item.identifier,
        status: item.status,
        receiptCode: receipt ? receipt.receiptCode : undefined,
        supplierName: receipt && receipt.supplierId ? receipt.supplierId.name : undefined
      });
    }
  }

  const allInventoryGroups = Array.from(skuMap.values());
  const totalSKUs = allInventoryGroups.length;
  const totalStock = allInventoryGroups.reduce((acc, g) => acc + g.totalQuantity, 0);
  const totalAvailable = allInventoryGroups.reduce((acc, g) => acc + g.availableCount, 0);
  const totalSold = allInventoryGroups.reduce((acc, g) => acc + g.soldCount, 0);
  const totalOther = allInventoryGroups.reduce((acc, g) => acc + g.otherCount, 0);
  const totalCostValue = allInventoryGroups.reduce((acc, g) => acc + g.totalCostValue, 0);

  return {
    allInventoryGroups,
    stats: { totalSKUs, totalStock, totalAvailable, totalSold, totalOther, totalCostValue },
    keyword,
    status: validStatus,
    parentCategory,
    parentCategoryName,
    parentCategories,
    fromDate,
    toDate
  };
};

export const list = async (req: Request, res: Response): Promise<void> => {
  try {
    const report = await buildInventoryReportData(req);

    // Phân trang
    const limitItems = 15;
    let page = 1;
    if (req.query.page && parseInt(String(req.query.page)) > 0) {
      page = parseInt(String(req.query.page));
    }
    const totalRecord = report.allInventoryGroups.length;
    const totalPage = Math.ceil(totalRecord / limitItems) || 1;
    const skip = (page - 1) * limitItems;

    const pagination = {
      totalRecord,
      totalPage,
      skip,
      currentPage: page,
      limitItems
    };

    const inventoryList = report.allInventoryGroups.slice(skip, skip + limitItems);

    const qs = new URLSearchParams();
    if (report.keyword) qs.set("keyword", report.keyword);
    if (report.status) qs.set("status", report.status);
    if (report.parentCategory) qs.set("parentCategory", report.parentCategory);
    if (report.fromDate) qs.set("fromDate", report.fromDate);
    if (report.toDate) qs.set("toDate", report.toDate);
    const printUrl = `/${pathAdmin}/inventory/print${qs.toString() ? `?${qs.toString()}` : ""}`;

    res.render("admin/pages/inventory-list", {
      pageTitle: "Danh sách tồn kho",
      inventoryList,
      stats: report.stats,
      keyword: report.keyword,
      status: report.status,
      parentCategory: report.parentCategory,
      parentCategories: report.parentCategories,
      fromDate: report.fromDate,
      toDate: report.toDate,
      printUrl,
      pagination
    });
  } catch (error) {
    console.error("Inventory list error:", error);
    res.redirect(`/${pathAdmin}/dashboard`);
  }
};

// [GET] /admin/inventory/print - In báo cáo / phiếu nhập - xuất - tồn kho theo bộ lọc hiện tại
export const printInventory = async (req: Request, res: Response): Promise<void> => {
  try {
    const report = await buildInventoryReportData(req);
    const statusLabels: Record<string, string> = {
      "": "Tất cả trạng thái",
      available: "Có sẵn (Nhập / Tồn kho)",
      sold: "Đã bán (Xuất kho)",
      warranty: "Đang bảo hành",
      returned: "Hàng trả về",
      damaged: "Hư hỏng",
      liquidated: "Đã thanh lý"
    };

    let voucherTitle = "BÁO CÁO NHẬP - XUẤT - TỒN KHO";
    if (report.status === "sold") voucherTitle = "PHIẾU BÁO CÁO XUẤT KHO THEO KỲ";
    else if (report.status === "available") voucherTitle = "PHIẾU BÁO CÁO NHẬP - TỒN KHO THEO KỲ";

    const fmtDate = (d: string) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return "";
      const [y, m, day] = d.split("-");
      return `${day}/${m}/${y}`;
    };

    let periodLabel = "Toàn thời gian";
    if (report.fromDate && report.toDate) {
      periodLabel = `Từ ${fmtDate(report.fromDate)} đến ${fmtDate(report.toDate)}`;
    } else if (report.fromDate) {
      periodLabel = `Từ ngày ${fmtDate(report.fromDate)} đến nay`;
    } else if (report.toDate) {
      periodLabel = `Đến hết ngày ${fmtDate(report.toDate)}`;
    }

    const printedAt = new Intl.DateTimeFormat("vi-VN", {
      timeZone: "Asia/Ho_Chi_Minh",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit"
    }).format(new Date());

    res.render("admin/pages/inventory-print", {
      pageTitle: voucherTitle,
      voucherTitle,
      inventoryList: report.allInventoryGroups,
      stats: report.stats,
      periodLabel,
      statusLabel: statusLabels[report.status] || "Tất cả trạng thái",
      categoryLabel: report.parentCategoryName || "Tất cả danh mục",
      keyword: report.keyword,
      printedAt
    });
  } catch (error) {
    console.error("Print inventory error:", error);
    res.redirect(`/${pathAdmin}/inventory/list`);
  }
};

// [GET] /admin/inventory/items/:variantId - Lấy danh sách IMEI của biến thể (JSON cho Modal)
export const variantItemsJson = async (req: Request, res: Response): Promise<void> => {
  try {
    const { variantId } = req.params;
    if (!mongoose.isValidObjectId(variantId)) {
      res.status(400).json({ code: "error", message: "Mã biến thể không hợp lệ!" });
      return;
    }

    const items = await InventoryItem.find({
      variantId,
      deleted: false
    })
      .populate({
        path: "receiptId",
        select: "receiptCode supplierId createdAt",
        populate: { path: "supplierId", select: "name" }
      })
      .sort({ createdAt: -1 })
      .lean();

    res.json({
      code: "success",
      items: items.map((i: any) => ({
        id: String(i._id),
        identifier: i.identifier,
        status: i.status,
        note: i.note,
        receiptCode: i.receiptId?.receiptCode || "-",
        supplierName: i.receiptId?.supplierId?.name || "-",
        receivedAt: i.receivedAt ? moment(i.receivedAt).format("DD/MM/YYYY") : "-"
      }))
    });
  } catch (error) {
    console.error("variantItemsJson error:", error);
    res.status(500).json({ code: "error", message: "Lỗi tải danh sách IMEI!" });
  }
};

// [PATCH] /admin/inventory/item/change-status/:id - Đổi trạng thái 1 IMEI
export const changeItemStatus = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { toStatus, reason, note } = req.body;

    const allowed = ["available", "warranty", "damaged", "liquidated"];
    if (!allowed.includes(toStatus)) {
      res.status(400).json({ code: "error", message: "Trạng thái chuyển đổi không hợp lệ!" });
      return;
    }

    const item = await InventoryItem.findOne({ _id: id, deleted: false });
    if (!item) {
      res.status(404).json({ code: "error", message: "Không tìm thấy thiết bị!" });
      return;
    }

    if (item.status === "sold" && toStatus !== "returned") {
      res.status(400).json({ code: "error", message: "Thiết bị đã bán, không thể chuyển trạng thái nội bộ!" });
      return;
    }

    const fromStatus = item.status;
    const rawAdminId = (req as any).adminId;
    item.status = toStatus;
    item.statusLogs.push({
      fromStatus: fromStatus as any,
      toStatus: toStatus as any,
      reason: reason || "Điều chỉnh tồn kho",
      note: note || "",
      updatedBy: rawAdminId && mongoose.isValidObjectId(rawAdminId) ? new mongoose.Types.ObjectId(rawAdminId) : undefined,
      updatedAt: new Date()
    } as any);

    await item.save();

    // Đồng bộ lại tồn kho biến thể
    const availableCount = await InventoryItem.countDocuments({
      variantId: item.variantId,
      status: "available",
      deleted: false
    });

    await ProductVariant.updateOne({ _id: item.variantId }, { stock: availableCount });
    await syncStockToProduct(String(item.productId));

    logAdminAction(req, `Đổi trạng thái IMEI ${item.identifier} từ ${fromStatus} sang ${toStatus}`);

    res.json({
      code: "success",
      message: `Đã chuyển trạng thái IMEI ${item.identifier} thành công!`
    });
  } catch (error) {
    console.error("changeItemStatus error:", error);
    res.status(500).json({ code: "error", message: "Lỗi đổi trạng thái thiết bị!" });
  }
};

// ==========================================
// 2. PHIẾU NHẬP KHO (BƯỚC 2.1)
// ==========================================

// [GET] /admin/inventory/receipt
export const receiptList = async (req: Request, res: Response): Promise<void> => {
  try {
    const find: any = { deleted: false };

    if (req.query.keyword) {
      const keyword = String(req.query.keyword).trim();
      const regex = new RegExp(keyword, "i");
      find.$or = [
        { receiptCode: regex },
        { invoiceNumber: regex },
        { supplierContactName: regex }
      ];
    }

    const limitItems = 15;
    let page = 1;
    if (req.query.page && parseInt(String(req.query.page)) > 0) {
      page = parseInt(String(req.query.page));
    }
    const totalRecord = await StockReceipt.countDocuments(find);
    const totalPage = Math.ceil(totalRecord / limitItems) || 1;
    const skip = (page - 1) * limitItems;

    const pagination = {
      totalRecord,
      totalPage,
      skip,
      currentPage: page,
      limitItems
    };

    const receipts: any = await StockReceipt.find(find)
      .populate("supplierId", "name phone")
      .populate("createdBy", "fullName email")
      .sort({ createdAt: -1 })
      .limit(limitItems)
      .skip(skip)
      .lean();

    for (const item of receipts) {
      item.createdAtFormat = moment(item.createdAt).format("DD/MM/YYYY HH:mm");
      item.totalCostFormatted = (Number(item.totalCost) || 0).toLocaleString("vi-VN") + " đ";
    }

    res.render("admin/pages/inventory-receipt-list", {
      pageTitle: "Danh sách phiếu nhập kho",
      receiptList: receipts,
      pagination
    });
  } catch (error) {
    console.error("Receipt list error:", error);
    res.redirect(`/${pathAdmin}/inventory/list`);
  }
};

// [GET] /admin/inventory/receipt/create
export const createReceipt = async (_req: Request, res: Response): Promise<void> => {
  try {
    await ensureDefaultVariantsForProducts();

    const [variants, suppliers] = await Promise.all([
      ProductVariant.find({ status: "active" })
        .populate("productId", "name inventoryType purchasePrice images deleted status")
        .sort({ createdAt: -1 })
        .lean(),
      Supplier.find({ deleted: false, status: "active" }).sort({ name: 1 }).lean()
    ]);

    const activeVariants = variants.filter(
      (v: any) => v.productId && !(v.productId as any).deleted
    );

    const variantClientData = activeVariants.map((variant: any) => {
      const product = variant.productId || {};
      const labels = Array.isArray(variant.attributeValue)
        ? variant.attributeValue.map((item: any) => item.value || item.label || "").filter(Boolean).join(" - ")
        : "";
      const effectivePrice = variant.purchasePrice || product.purchasePrice || 0;

      return {
        id: String(variant._id),
        productId: String(product._id || ""),
        productName: product.name || "Không xác định",
        sku: variant.sku || "",
        labels,
        fullTitle: `${product.name || ""}${labels ? " - " + labels : ""}${variant.sku ? " (" + variant.sku + ")" : ""}`,
        trackingType: product.inventoryType || "quantity",
        defaultPrice: effectivePrice
      };
    });

    res.render("admin/pages/inventory-receipt-create", {
      pageTitle: "Tạo phiếu nhập kho",
      variantClientData,
      suppliers,
      canCreate: variantClientData.length > 0 && suppliers.length > 0
    });
  } catch (error) {
    console.error("Create receipt view error:", error);
    res.redirect(`/${pathAdmin}/inventory/receipt`);
  }
};

// [GET] /admin/inventory/receipt/csv-template — Tải file CSV mẫu nhập kho (UTF-8 BOM chuẩn Excel)
export const downloadReceiptCsvTemplate = async (_req: Request, res: Response): Promise<void> => {
  try {
    await ensureDefaultVariantsForProducts();
    const variants: any[] = await ProductVariant.find({ status: "active" })
      .populate("productId", "name inventoryType purchasePrice deleted")
      .sort({ createdAt: -1 })
      .limit(40)
      .lean();

    const active = variants.filter((v) => v.productId && !v.productId.deleted);
    const imeiSample = active.find((v) => (v.productId.inventoryType || "quantity") === "imei");
    const qtySample = active.find((v) => (v.productId.inventoryType || "quantity") === "quantity");

    const buildLabel = (v: any) => {
      const attrs = Array.isArray(v.attributeValue)
        ? v.attributeValue.map((a: any) => a.value || a.label || "").filter(Boolean).join(" - ")
        : "";
      return `${v.productId.name || ""}${attrs ? " - " + attrs : ""}`;
    };

    const rows: any[] = [];
    if (imeiSample) {
      rows.push({
        "Mã SKU": imeiSample.sku || "",
        "Sản phẩm (tham khảo)": buildLabel(imeiSample),
        "Danh sách IMEI": "'359988770001091 | 359988770001092",
        "Số lượng": 2,
        "Giá nhập (VNĐ)": Number(imeiSample.purchasePrice || imeiSample.productId.purchasePrice || 30000000),
        "Ghi chú": "Nhập nhiều IMEI cách nhau bởi dấu | hoặc tách nhiều dòng cùng Mã SKU"
      });
    }
    if (qtySample) {
      rows.push({
        "Mã SKU": qtySample.sku || "",
        "Sản phẩm (tham khảo)": buildLabel(qtySample),
        "Danh sách IMEI": "",
        "Số lượng": 10,
        "Giá nhập (VNĐ)": Number(qtySample.purchasePrice || qtySample.productId.purchasePrice || 200000),
        "Ghi chú": "Phụ kiện theo số lượng để trống cột IMEI"
      });
    }

    const fields = [
      "Mã SKU",
      "Sản phẩm (tham khảo)",
      "Danh sách IMEI",
      "Số lượng",
      "Giá nhập (VNĐ)",
      "Ghi chú"
    ];
    const parser = new Parser({ fields });
    const csv = "\uFEFF" + (rows.length > 0 ? parser.parse(rows) : fields.join(","));

    res.header("Content-Type", "text/csv; charset=utf-8");
    res.attachment("mau-nhap-kho.csv");
    res.send(csv);
  } catch (error) {
    console.error("Download receipt CSV template error:", error);
    res.status(500).send("Lỗi khi tạo file CSV mẫu!");
  }
};

// [POST] /admin/inventory/receipt/parse-csv — Đọc & đối chiếu file Excel (.xlsx) / CSV nhập kho hàng loạt
export const parseReceiptCsvPost = async (req: Request, res: Response): Promise<void> => {
  try {
    const file = (req as any).file;
    if (!file || !file.buffer) {
      res.status(400).json({ code: "error", message: "Vui lòng chọn tệp Excel (.xlsx) hoặc CSV cần nhập!" });
      return;
    }

    const originalName = String(file.originalname || "").toLowerCase();
    let parsedRows: Record<string, any>[] = [];

    if (isXlsxBuffer(file.buffer) || originalName.endsWith(".xlsx")) {
      try {
        parsedRows = parseXlsxRows(file.buffer);
      } catch (xlsxErr) {
        console.error("Parse XLSX error:", xlsxErr);
        res.status(400).json({ code: "error", message: "Không thể đọc tệp Excel (.xlsx). Vui lòng kiểm tra lại định dạng file!" });
        return;
      }
    } else if (originalName.endsWith(".xls")) {
      res.status(400).json({
        code: "error",
        message: "Định dạng Excel cũ (.xls) chưa được hỗ trợ. Vui lòng lưu lại thành .xlsx hoặc .csv rồi tải lên!"
      });
      return;
    } else {
      const csvText = file.buffer.toString("utf8").replace(/^\uFEFF/, "");
      const parsed = Papa.parse<Record<string, any>>(csvText, {
        header: true,
        skipEmptyLines: true
      });
      parsedRows = parsed.data || [];
    }

    if (!parsedRows || parsedRows.length === 0) {
      res.status(400).json({ code: "error", message: "Tệp trống hoặc không có dòng dữ liệu hợp lệ!" });
      return;
    }

    await ensureDefaultVariantsForProducts();
    const allVariants: any[] = await ProductVariant.find({ status: "active" })
      .populate("productId", "name inventoryType purchasePrice deleted")
      .lean();
    const activeVariants = allVariants.filter((v) => v.productId && !v.productId.deleted);

    const normalizeKey = normalizeLookupKey;

    const variantBySku = new Map<string, any>();
    const variantByTitle = new Map<string, any>();
    for (const v of activeVariants) {
      if (v.sku) variantBySku.set(String(v.sku).trim().toUpperCase(), v);
      const attrLabels = Array.isArray(v.attributeValue)
        ? v.attributeValue.map((a: any) => a.label || a.value || "").filter(Boolean).join(" ")
        : "";
      const attrValues = Array.isArray(v.attributeValue)
        ? v.attributeValue.map((a: any) => a.value || a.label || "").filter(Boolean).join(" ")
        : "";
      const fullLabelKey = normalizeKey(`${v.productId.name || ""} ${attrLabels}`);
      if (fullLabelKey && !variantByTitle.has(fullLabelKey)) variantByTitle.set(fullLabelKey, v);
      const fullValueKey = normalizeKey(`${v.productId.name || ""} ${attrValues}`);
      if (fullValueKey && !variantByTitle.has(fullValueKey)) variantByTitle.set(fullValueKey, v);
      if (!Array.isArray(v.attributeValue) || v.attributeValue.length === 0) {
        const nameOnlyKey = normalizeKey(v.productId.name || "");
        if (nameOnlyKey && !variantByTitle.has(nameOnlyKey)) variantByTitle.set(nameOnlyKey, v);
      }
    }

    // Chỉ đọc (read-only) thuộc tính Màu sắc để preview tên màu khớp — KHÔNG ghi DB cho tới khi bấm "Tạo mới"
    const colorAttrDoc: any = await AttributeProduct.findOne({
      deleted: false,
      $or: [{ type: "color" }, { name: /màu/i }, { name: /color/i }]
    }).lean();

    const parseModelAndColor = (rawModel: string, explicitColor: string): {
      baseName: string;
      colorLabel: string;
      colorEnHint: string;
    } => {
      const cleanedModel = String(rawModel || "").replace(/\s*x\d+\s*$/i, "").trim();
      let baseName = cleanedModel;
      let rawColor = String(explicitColor || "").trim();

      if (!rawColor) {
        const mauMatch = cleanedModel.match(/^(.*?)\s+màu\s+(.+)$/i);
        if (mauMatch && mauMatch[1].trim() && mauMatch[2].trim()) {
          baseName = mauMatch[1].replace(/[-–—,|/]+$/, "").trim();
          rawColor = mauMatch[2].trim();
        }
      }

      if (!rawColor) {
        return { baseName, colorLabel: "", colorEnHint: "" };
      }

      const parenMatch = rawColor.match(/\(([^)]+)\)/);
      const colorEnHint = parenMatch ? parenMatch[1].trim() : "";
      const viPart = rawColor.replace(/\([^)]*\)/g, "").replace(/\s+/g, " ").trim();
      const chosenLabel = viPart || colorEnHint;
      const colorLabel = chosenLabel
        ? chosenLabel.charAt(0).toUpperCase() + chosenLabel.slice(1)
        : "";
      return { baseName, colorLabel, colorEnHint };
    };

    const findMatchingColorOption = (colorLabel: string, colorEnHint: string) => {
      const options: any[] = Array.isArray(colorAttrDoc?.options) ? colorAttrDoc.options : [];
      const normVi = normalizeKey(colorLabel);
      const normEn = normalizeKey(colorEnHint);
      let opt = options.find((o) => normalizeKey(o.label) === normVi || normalizeKey(o.value) === normVi);
      if (!opt && normEn) {
        opt = options.find((o) => normalizeKey(o.value) === normEn);
      }
      return opt || null;
    };

    const pickField = (row: Record<string, any>, aliases: string[]): string => {
      for (const key of Object.keys(row)) {
        const norm = normalizeKey(key);
        if (!norm) continue;
        if (aliases.some((al) => norm === al || norm.includes(al))) {
          const val = row[key];
          if (val !== undefined && val !== null && String(val).trim() !== "") {
            return String(val).replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim();
          }
        }
      }
      return "";
    };

    // Tìm nhanh danh sách nhà cung cấp để gợi ý tự chọn nếu file CSV có cột Nhà phân phối
    const allSuppliers: any[] = await Supplier.find({ deleted: false, status: "active" })
      .select("_id name")
      .lean();
    let matchedSupplierId = "";
    let detectedSupplierName = "";

    const autoCreateDraft =
      req.body?.autoCreateDraft === "true" ||
      req.body?.autoCreateDraft === true ||
      req.body?.autoCreateDraft === "1";

    const grouped = new Map<
      string,
      {
        variant: any;
        identifiers: string[];
        quantity: number;
        purchasePrice: number;
      }
    >();
    const warnings: string[] = [];
    const pendingDraftMap = new Map<
      string,
      { name: string; sku: string; inventoryType: string; variantCount: number; variantLabels: string[] }
    >();
    const seenImeisInFile = new Set<string>();

    for (let idx = 0; idx < parsedRows.length; idx++) {
      const row = parsedRows[idx];
      const rowNum = idx + 2;
      const rawSku = pickField(row, ["masku", "sku", "mavariant", "mabienthe"]);
      const rawName = pickField(row, ["model", "tenmodel", "sanpham", "tensanpham", "mathang", "tenhanghoa", "product", "name"]);
      const rawColorCol = pickField(row, ["mausac", "mau", "color", "colour"]);
      const rawImeis = pickField(row, ["danhsachimei", "soimei", "imei", "serial", "identifiers"]);
      const rawQty = pickField(row, ["soluong", "quantity", "qty", "sl"]);
      const rawPrice = pickField(row, ["gianhap", "dongia", "purchaseprice", "price"]);
      const rawSupplier = pickField(row, ["nhaphanphoi", "nhacungcap", "supplier", "ncc"]);

      if (rawSupplier && !detectedSupplierName) {
        detectedSupplierName = rawSupplier;
        const normSup = normalizeKey(rawSupplier);
        const foundSup = allSuppliers.find(
          (s) => normalizeKey(s.name).includes(normSup) || normSup.includes(normalizeKey(s.name))
        );
        if (foundSup) matchedSupplierId = String(foundSup._id);
      }

      if (!rawSku && !rawName && !rawImeis) continue;

      const cleanName = rawName.replace(/\s*x\d+\s*$/i, "").trim();
      const parsedModel = parseModelAndColor(cleanName, rawColorCol);

      let matchedVariant: any = null;
      const cleanSku = rawSku.replace(/^'+/, "").trim().toUpperCase();
      if (cleanSku) {
        matchedVariant = variantBySku.get(cleanSku) || null;
      }
      if (!matchedVariant && cleanName) {
        matchedVariant = variantByTitle.get(normalizeKey(cleanName)) || null;
      }
      if (!matchedVariant && parsedModel.baseName && parsedModel.colorLabel) {
        matchedVariant =
          variantByTitle.get(normalizeKey(`${parsedModel.baseName} ${parsedModel.colorLabel}`)) ||
          (parsedModel.colorEnHint
            ? variantByTitle.get(normalizeKey(`${parsedModel.baseName} ${parsedModel.colorEnHint}`))
            : null) ||
          null;
        if (!matchedVariant) {
          const existingColorOpt = findMatchingColorOption(parsedModel.colorLabel, parsedModel.colorEnHint);
          if (existingColorOpt) {
            matchedVariant =
              variantByTitle.get(normalizeKey(`${parsedModel.baseName} ${existingColorOpt.label}`)) ||
              variantByTitle.get(normalizeKey(`${parsedModel.baseName} ${existingColorOpt.value}`)) ||
              null;
          }
        }
      }

      const parsedPrice = Number(String(rawPrice).replace(/[^0-9.]/g, "")) || 0;

      // Hướng B (Preview sạch — CHƯA ghi DB): chỉ tạo dòng nháp tạm trên bảng,
      // chỉ khi người dùng nhấn "Tạo mới" phiếu nhập kho mới thực sự tạo sản phẩm nháp trong MongoDB!
      if (!matchedVariant && autoCreateDraft && (cleanSku || cleanName)) {
        const parentName = parsedModel.colorLabel ? parsedModel.baseName : (cleanName || cleanSku);
        const inferredType: "imei" | "quantity" = rawImeis.trim() ? "imei" : "quantity";
        const matchedColorOpt = parsedModel.colorLabel
          ? findMatchingColorOption(parsedModel.colorLabel, parsedModel.colorEnHint)
          : null;
        const displayColorLabel = matchedColorOpt ? String(matchedColorOpt.label) : parsedModel.colorLabel;
        const displayColorVal = matchedColorOpt
          ? String(matchedColorOpt.value)
          : (parsedModel.colorEnHint || parsedModel.colorLabel);
        const finalSku = cleanSku || buildSmartAutoSku(cleanName || parentName);
        const virtualId = `draft::${normalizeKey(parentName)}::${normalizeKey(displayColorVal || finalSku)}`;

        const draftMeta: DraftLineMeta = {
          parentName,
          colorLabel: parsedModel.colorLabel || "",
          colorEnHint: parsedModel.colorEnHint || "",
          sku: finalSku,
          inventoryType: inferredType
        };

        matchedVariant = {
          _id: virtualId,
          sku: finalSku,
          isPendingDraft: true,
          draftMeta,
          attributeValue: displayColorLabel
            ? [{ attrId: String(colorAttrDoc?._id || ""), value: displayColorVal, label: displayColorLabel }]
            : [],
          purchasePrice: parsedPrice,
          productId: {
            name: parentName,
            inventoryType: inferredType,
            purchasePrice: parsedPrice
          }
        };

        variantBySku.set(finalSku.toUpperCase(), matchedVariant);
        if (cleanName) variantByTitle.set(normalizeKey(cleanName), matchedVariant);
        if (displayColorLabel) {
          variantByTitle.set(normalizeKey(`${parentName} ${displayColorLabel}`), matchedVariant);
          if (displayColorVal) variantByTitle.set(normalizeKey(`${parentName} ${displayColorVal}`), matchedVariant);
          if (parsedModel.colorLabel) {
            variantByTitle.set(normalizeKey(`${parentName} ${parsedModel.colorLabel}`), matchedVariant);
          }
        } else {
          variantByTitle.set(normalizeKey(parentName), matchedVariant);
        }

        const pKey = normalizeKey(parentName);
        const existingPending = pendingDraftMap.get(pKey);
        if (existingPending) {
          existingPending.variantCount += 1;
          if (displayColorLabel && !existingPending.variantLabels.includes(displayColorLabel)) {
            existingPending.variantLabels.push(displayColorLabel);
          }
        } else {
          pendingDraftMap.set(pKey, {
            name: parentName,
            sku: buildSmartAutoSku(parentName),
            inventoryType: inferredType,
            variantCount: 1,
            variantLabels: displayColorLabel ? [displayColorLabel] : []
          });
        }
      }

      if (!matchedVariant) {
        warnings.push(`Dòng ${rowNum}: Không tìm thấy biến thể khớp với "${rawSku || rawName}".`);
        continue;
      }

      const vId = String(matchedVariant._id);
      const trackingType = matchedVariant.productId?.inventoryType || "quantity";
      const defaultPrice = Number(matchedVariant.purchasePrice || matchedVariant.productId?.purchasePrice || 0);
      const effectivePrice = parsedPrice > 0 ? parsedPrice : defaultPrice;

      if (!grouped.has(vId)) {
        grouped.set(vId, {
          variant: matchedVariant,
          identifiers: [],
          quantity: 0,
          purchasePrice: effectivePrice
        });
      }
      const entry = grouped.get(vId)!;
      if (parsedPrice > 0) entry.purchasePrice = parsedPrice;

      if (trackingType === "imei") {
        const imeiList = rawImeis
          .split(/[\n|;,]+/)
          .map((s) => s.replace(/^'+/, "").trim().toUpperCase())
          .filter(Boolean);

        if (imeiList.length === 0) {
          warnings.push(`Dòng ${rowNum} (${matchedVariant.sku}): Sản phẩm quản lý IMEI nhưng cột IMEI đang trống.`);
          continue;
        }
        for (const imei of imeiList) {
          if (seenImeisInFile.has(imei)) {
            warnings.push(`Dòng ${rowNum}: Trùng mã IMEI "${imei}" ngay trong file (đã tự bỏ qua bản trùng).`);
            continue;
          }
          seenImeisInFile.add(imei);
          entry.identifiers.push(imei);
        }
        entry.quantity = entry.identifiers.length;
      } else {
        const qty = Math.max(1, parseInt(String(rawQty).replace(/[^0-9]/g, ""), 10) || 1);
        entry.quantity += qty;
      }
    }

    const pendingDrafts = Array.from(pendingDraftMap.values());

    const allParsedImeis = Array.from(seenImeisInFile);
    const existingSet = new Set<string>();
    if (allParsedImeis.length > 0) {
      const existingDocs = await InventoryItem.find({
        identifier: { $in: allParsedImeis },
        deleted: false
      })
        .select("identifier status")
        .lean();
      const invStatusVi: Record<string, string> = {
        available: "Có sẵn trong kho",
        sold: "Đã bán",
        warranty: "Đang bảo hành",
        returned: "Hàng trả về",
        damaged: "Hư hỏng / Lỗi",
        liquidated: "Đã thanh lý"
      };
      for (const doc of existingDocs) {
        existingSet.add(String(doc.identifier));
        const stLabel = invStatusVi[String(doc.status)] || String(doc.status);
        warnings.push(`Mã IMEI "${doc.identifier}" đã tồn tại trong kho (trạng thái: ${stLabel}) — vui lòng xóa trước khi tạo phiếu!`);
      }
    }

    const lines = Array.from(grouped.values())
      .filter((g) => g.quantity > 0)
      .map((g) => {
        const v = g.variant;
        const trackingType = v.productId?.inventoryType || "quantity";
        const labels = Array.isArray(v.attributeValue)
          ? v.attributeValue.map((a: any) => a.label || a.value || "").filter(Boolean).join(" - ")
          : "";
        return {
          variantId: String(v._id),
          sku: v.sku || "",
          productName: v.productId?.name || "",
          fullTitle: `${v.productId?.name || ""}${labels ? " - " + labels : ""}${v.sku ? " (" + v.sku + ")" : ""}${v.isPendingDraft ? " [SP mới - tạo khi lưu]" : ""}`,
          trackingType,
          isPendingDraft: Boolean(v.isPendingDraft),
          draftMeta: v.draftMeta || undefined,
          identifiers: g.identifiers,
          quantity: g.quantity,
          purchasePrice: g.purchasePrice
        };
      });

    if (lines.length === 0) {
      res.status(400).json({
        code: "error",
        message: warnings[0] || "Không đọc được dòng sản phẩm hợp lệ nào từ file!",
        warnings
      });
      return;
    }

    const totalImeiCount = lines.reduce((sum, l) => sum + (l.trackingType === "imei" ? l.identifiers.length : 0), 0);
    const totalQtyCount = lines.reduce((sum, l) => sum + l.quantity, 0);

    res.json({
      code: "success",
      message: `Đã nạp ${lines.length} biến thể (${totalQtyCount} sản phẩm${totalImeiCount > 0 ? `, ${totalImeiCount} IMEI` : ""}) từ file!`,
      lines,
      warnings,
      pendingDrafts,
      matchedSupplierId,
      detectedSupplierName,
      existingImeis: Array.from(existingSet)
    });
  } catch (error) {
    console.error("Parse receipt file error:", error);
    res.status(500).json({ code: "error", message: "Lỗi hệ thống khi đọc tệp nhập kho!" });
  }
};

// [POST] /admin/inventory/receipt/create
export const createReceiptPost = async (req: Request, res: Response): Promise<void> => {
  try {
    let lines: ReceiptLineInput[] = [];
    try {
      lines = typeof req.body.lines === "string" ? JSON.parse(req.body.lines) : req.body.lines;
    } catch (_e) {
      res.status(400).json({ code: "error", message: "Danh sách sản phẩm nhập không hợp lệ!" });
      return;
    }

    if (!Array.isArray(lines) || lines.length === 0) {
      res.status(400).json({ code: "error", message: "Phiếu nhập phải có ít nhất một dòng sản phẩm!" });
      return;
    }

    const supplierId = String(req.body.supplierId || "").trim();
    if (!mongoose.isValidObjectId(supplierId) || !(await Supplier.exists({ _id: supplierId, deleted: false, status: "active" }))) {
      res.status(400).json({ code: "error", message: "Vui lòng chọn nhà cung cấp hợp lệ!" });
      return;
    }

    const supplierContactName = String(req.body.supplierContactName || "").trim();
    const hasInvoice = req.body.hasInvoice === true || req.body.hasInvoice === "true" || req.body.hasInvoice === "on" || req.body.hasInvoice === 1;
    const invoiceNumber = String(req.body.invoiceNumber || "").trim();

    const rawVariantIds = lines.map((l) => String(l.variantId || "").trim());
    if (new Set(rawVariantIds).size !== rawVariantIds.length) {
      res.status(400).json({ code: "error", message: "Biến thể sản phẩm bị trùng trong phiếu nhập!" });
      return;
    }

    const existingVariantIds: string[] = [];
    const draftLines: { index: number; line: ReceiptLineInput; meta: DraftLineMeta }[] = [];

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const vid = String(line.variantId || "").trim();
      if (vid.startsWith("draft::") && line.draftMeta && String(line.draftMeta.parentName || "").trim()) {
        draftLines.push({ index: i, line, meta: line.draftMeta });
      } else if (mongoose.isValidObjectId(vid)) {
        existingVariantIds.push(vid);
      } else {
        res.status(400).json({ code: "error", message: `Biến thể sản phẩm ở dòng ${i + 1} không hợp lệ!` });
        return;
      }
    }

    const existingVariants = existingVariantIds.length > 0
      ? await ProductVariant.find({ _id: { $in: existingVariantIds }, status: "active" })
          .populate("productId", "name inventoryType purchasePrice")
          .lean()
      : [];

    if (existingVariants.length !== existingVariantIds.length) {
      res.status(400).json({ code: "error", message: "Một số biến thể sản phẩm đã bị xóa hoặc ngưng hoạt động!" });
      return;
    }

    const variantMap = new Map<string, any>(existingVariants.map((v: any) => [String(v._id), v]));

    // Bước kiểm tra TRƯỚC toàn bộ số lượng & IMEI (kể cả dòng nháp) — nếu lỗi sẽ trả về ngay và KHÔNG tạo rác DB!
    const preCheckImeis = new Set<string>();
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const vid = String(line.variantId || "").trim();
      const existingVar = variantMap.get(vid);
      const prodName = existingVar ? existingVar.productId?.name : (line.draftMeta?.parentName || `Dòng ${i + 1}`);
      const trackingType: "imei" | "quantity" = existingVar
        ? (existingVar.productId?.inventoryType === "imei" ? "imei" : "quantity")
        : (line.draftMeta?.inventoryType === "imei" ? "imei" : "quantity");

      if (trackingType === "quantity") {
        const quantity = Number(line.quantity) || 1;
        if (quantity < 1) {
          res.status(400).json({ code: "error", message: "Số lượng nhập phải lớn hơn 0!" });
          return;
        }
      } else {
        const identifiers = normalizeIdentifiers(line.identifiers);
        if (identifiers.length === 0) {
          res.status(400).json({ code: "error", message: `Sản phẩm "${prodName}" yêu cầu nhập danh sách mã IMEI!` });
          return;
        }
        for (const imei of identifiers) {
          if (preCheckImeis.has(imei)) {
            res.status(400).json({ code: "error", message: `Mã IMEI "${imei}" bị nhập trùng trong phiếu!` });
            return;
          }
          preCheckImeis.add(imei);
        }
      }
    }

    if (preCheckImeis.size > 0) {
      const existingImei = await InventoryItem.findOne({
        identifier: { $in: [...preCheckImeis] },
        deleted: false
      }).lean();

      if (existingImei) {
        res.status(409).json({
          code: "error",
          message: `Mã IMEI "${existingImei.identifier}" đã tồn tại trong kho hàng!`
        });
        return;
      }
    }

    // Mọi kiểm tra đều hợp lệ -> Lúc này MỚI thực sự tạo sản phẩm nháp (status: "inactive") + biến thể màu trong DB
    const createdDraftProductNames = new Set<string>();
    if (draftLines.length > 0) {
      const allProducts: any[] = await Product.find({ deleted: false })
        .select("_id name sku inventoryType purchasePrice attributes variants status")
        .lean();
      const productByNameKey = new Map<string, any>();
      for (const p of allProducts) {
        const pk = normalizeLookupKey(p.name || "");
        if (pk && !productByNameKey.has(pk)) productByNameKey.set(pk, p);
      }

      let colorAttrDoc: any = await AttributeProduct.findOne({
        deleted: false,
        $or: [{ type: "color" }, { name: /màu/i }, { name: /color/i }]
      });

      const resolveOrCreateColorOption = async (colorLabel: string, colorEnHint: string) => {
        if (!colorAttrDoc) {
          colorAttrDoc = await AttributeProduct.create({
            name: "Màu sắc",
            type: "color",
            options: [],
            search: "mau sac",
            deleted: false
          });
        }
        const options: any[] = Array.isArray(colorAttrDoc.options) ? colorAttrDoc.options : [];
        const normVi = normalizeLookupKey(colorLabel);
        const normEn = normalizeLookupKey(colorEnHint);

        let opt = options.find((o) => normalizeLookupKey(o.label) === normVi || normalizeLookupKey(o.value) === normVi);
        if (!opt && normEn) {
          opt = options.find((o) => normalizeLookupKey(o.value) === normEn);
        }
        if (!opt) {
          const baseValSlug =
            slugify((colorEnHint || colorLabel).replace(/đ/g, "d").replace(/Đ/g, "D"), { lower: true, strict: true }) ||
            `color-${Date.now()}`;
          let finalVal = baseValSlug;
          if (options.some((o) => normalizeLookupKey(o.value) === normalizeLookupKey(finalVal))) {
            finalVal = `${baseValSlug}-${options.length + 1}`;
          }
          opt = { label: colorLabel, value: finalVal };
          colorAttrDoc.options.push(opt);
          await colorAttrDoc.save();
        }
        return {
          attrId: String(colorAttrDoc._id),
          value: String(opt.value),
          label: String(opt.label)
        };
      };

      for (const item of draftLines) {
        const { line, meta } = item;
        const parentName = String(meta.parentName || "").trim();
        const inferredType: "imei" | "quantity" = meta.inventoryType === "imei" ? "imei" : "quantity";
        const unitPrice = Number(line.purchasePrice) >= 0 ? Number(line.purchasePrice) : 0;

        const variantAttrValue: { attrId: string; value: string; label: string }[] = [];
        if (meta.colorLabel && String(meta.colorLabel).trim()) {
          const colorOpt = await resolveOrCreateColorOption(
            String(meta.colorLabel).trim(),
            String(meta.colorEnHint || "").trim()
          );
          variantAttrValue.push(colorOpt);
        }

        let finalSku = String(meta.sku || "").trim().toUpperCase() || buildSmartAutoSku(`${parentName} ${meta.colorLabel || ""}`);
        if (await ProductVariant.exists({ sku: finalSku })) {
          finalSku = `${finalSku}-${Date.now().toString().slice(-4)}`;
        }

        const parentKey = normalizeLookupKey(parentName);
        let parentProduct: any = productByNameKey.get(parentKey) || null;

        if (!parentProduct) {
          const baseSlug =
            slugify(parentName.replace(/đ/g, "d").replace(/Đ/g, "D"), { lower: true, strict: true }) ||
            `sp-${Date.now()}`;
          const existingSlug = await Product.exists({ slug: baseSlug });
          const finalSlug = existingSlug ? `${baseSlug}-${Date.now().toString().slice(-5)}` : baseSlug;
          const searchStr = slugify(parentName, { replacement: " ", lower: true });
          const parentSku = buildSmartAutoSku(parentName);

          const createdProd: any = await Product.create({
            name: parentName,
            slug: finalSlug,
            search: searchStr,
            sku: parentSku,
            status: "inactive", // Tạm dừng — chưa hiện lên storefront cho tới khi bổ sung ảnh & giá bán
            inventoryType: inferredType,
            purchasePrice: unitPrice,
            priceOld: 0,
            priceNew: 0,
            priceWholeSale: 0,
            stock: 0,
            images: [],
            attributes: variantAttrValue.length > 0 ? [variantAttrValue[0].attrId] : [],
            variants: [],
            deleted: false
          });
          parentProduct = createdProd.toObject();
          productByNameKey.set(parentKey, parentProduct);
          createdDraftProductNames.add(parentName);
        }

        const newDraftVariant: any = await ProductVariant.create({
          productId: parentProduct._id,
          sku: finalSku,
          attributeValue: variantAttrValue,
          purchasePrice: unitPrice,
          priceOld: 0,
          priceNew: 0,
          priceWholeSale: 0,
          stock: 0,
          status: "active"
        });

        if (variantAttrValue.length > 0) {
          const attrId = variantAttrValue[0].attrId;
          const currentAttrs: string[] = Array.isArray(parentProduct.attributes)
            ? parentProduct.attributes.map(String)
            : [];
          if (!currentAttrs.includes(attrId)) currentAttrs.push(attrId);

          const variantSummary = {
            variantId: newDraftVariant._id,
            sku: finalSku,
            attributeValue: variantAttrValue,
            priceOld: 0,
            priceNew: 0,
            priceWholeSale: 0,
            purchasePrice: unitPrice,
            stock: 0,
            status: true
          };

          await Product.updateOne(
            { _id: parentProduct._id },
            {
              $set: { attributes: currentAttrs },
              $push: { variants: variantSummary }
            }
          );
          parentProduct.attributes = currentAttrs;
          parentProduct.variants = [...(Array.isArray(parentProduct.variants) ? parentProduct.variants : []), variantSummary];
        }

        const materializedVariant = {
          ...newDraftVariant.toObject(),
          productId: parentProduct
        };
        const realVid = String(newDraftVariant._id);
        line.variantId = realVid;
        variantMap.set(realVid, materializedVariant);
      }

      if (createdDraftProductNames.size > 0) {
        await logAdminAction(
          req as any,
          `Tự động tạo ${createdDraftProductNames.size} sản phẩm nháp (Tạm dừng) khi lập phiếu nhập kho: ${Array.from(createdDraftProductNames).join(", ")}`
        );
      }
    }

    const inventoryRows: Array<Record<string, unknown>> = [];
    const receiptItems: Array<any> = [];
    const identifiersInReceipt = new Set<string>();

    for (const line of lines) {
      const variant: any = variantMap.get(line.variantId);
      const product: any = variant.productId;
      const trackingType: "imei" | "quantity" = product.inventoryType === "imei" ? "imei" : "quantity";
      const purchasePrice = Number(line.purchasePrice) >= 0 ? Number(line.purchasePrice) : (variant.purchasePrice || product.purchasePrice || 0);

      if (trackingType === "quantity") {
        const quantity = Number(line.quantity) || 1;
        const totalPrice = quantity * purchasePrice;
        receiptItems.push({
          productId: product._id,
          variantId: variant._id,
          trackingType,
          quantity,
          purchasePrice,
          totalPrice,
          identifiers: []
        });
        inventoryRows.push({
          productId: product._id,
          variantId: variant._id,
          trackingType,
          quantity,
          purchasePrice
        });
      } else {
        const identifiers = normalizeIdentifiers(line.identifiers);
        for (const imei of identifiers) {
          identifiersInReceipt.add(imei);
          inventoryRows.push({
            productId: product._id,
            variantId: variant._id,
            trackingType,
            identifier: imei,
            quantity: 1,
            purchasePrice
          });
        }

        const quantity = identifiers.length;
        const totalPrice = quantity * purchasePrice;
        receiptItems.push({
          productId: product._id,
          variantId: variant._id,
          trackingType,
          quantity,
          purchasePrice,
          totalPrice,
          identifiers
        });
      }
    }

    const calculatedTotalCost = receiptItems.reduce((acc, curr) => acc + curr.totalPrice, 0);
    const receiptCode = createReceiptCode();
    const rawAdminId = (req as any).adminId;

    // Dọn dẹp các IMEI cũ đã bị xóa mềm (nếu từng hủy phiếu trước đó) để tránh đụng unique index
    if (identifiersInReceipt.size > 0) {
      await InventoryItem.deleteMany({
        identifier: { $in: [...identifiersInReceipt] },
        deleted: true
      });
    }

    const receipt = await StockReceipt.create({
      receiptCode,
      supplierId: new mongoose.Types.ObjectId(supplierId),
      supplierContactName,
      hasInvoice,
      invoiceNumber: hasInvoice ? invoiceNumber : "",
      totalCost: calculatedTotalCost,
      note: String(req.body.note || "").trim(),
      lineCount: lines.length,
      items: receiptItems,
      createdBy: rawAdminId && mongoose.isValidObjectId(rawAdminId) ? new mongoose.Types.ObjectId(rawAdminId) : undefined
    });

    // Tạo các bản ghi tồn kho
    await InventoryItem.insertMany(
      inventoryRows.map((row) => ({
        ...row,
        receiptId: receipt._id,
        status: "available",
        receivedAt: new Date(),
        statusLogs: [
          {
            fromStatus: undefined,
            toStatus: "available",
            reason: "Nhập kho mới",
            note: `Nhập theo phiếu ${receiptCode}`,
            updatedBy: rawAdminId && mongoose.isValidObjectId(rawAdminId) ? new mongoose.Types.ObjectId(rawAdminId) : undefined,
            updatedAt: new Date()
          }
        ]
      }))
    );

    // Đồng bộ tồn kho & giá vốn sang ProductVariant và Product
    const updatedProductCostIds = new Set<string>();
    for (const line of lines) {
      const variant: any = variantMap.get(line.variantId);
      const isImei = variant.productId?.inventoryType === "imei";
      const linePurchasePrice = Number(line.purchasePrice) || 0;

      if (isImei) {
        const availableStock = await InventoryItem.countDocuments({
          variantId: variant._id,
          status: "available",
          deleted: false
        });
        const setPayload: any = { stock: availableStock };
        if (linePurchasePrice > 0) setPayload.purchasePrice = linePurchasePrice;
        await ProductVariant.updateOne({ _id: variant._id }, { $set: setPayload });
      } else {
        const qty = Number(line.quantity) || 1;
        const updateOps: any = { $inc: { stock: qty } };
        if (linePurchasePrice > 0) updateOps.$set = { purchasePrice: linePurchasePrice };
        await ProductVariant.updateOne({ _id: variant._id }, updateOps);
      }

      const prodIdStr = String(variant.productId._id);
      if (linePurchasePrice > 0 && !updatedProductCostIds.has(prodIdStr)) {
        updatedProductCostIds.add(prodIdStr);
        await Product.updateOne({ _id: variant.productId._id }, { $set: { purchasePrice: linePurchasePrice } });
      }

      await syncStockToProduct(prodIdStr);
    }

    logAdminAction(req, `Đã tạo phiếu nhập kho: ${receiptCode} (Tổng tiền: ${calculatedTotalCost.toLocaleString("vi-VN")} đ)`);

    res.json({
      code: "success",
      message: `Nhập kho thành công ${inventoryRows.length} đơn vị sản phẩm!`,
      receiptId: receipt._id
    });
  } catch (error) {
    console.error("createReceiptPost error:", error);
    res.status(500).json({ code: "error", message: "Lỗi hệ thống khi tạo phiếu nhập kho!" });
  }
};

// [GET] /admin/inventory/receipt/detail/:id
export const receiptDetail = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      res.redirect(`/${pathAdmin}/inventory/receipt`);
      return;
    }

    const receipt: any = await StockReceipt.findOne({ _id: id, deleted: false })
      .populate("supplierId", "name phone email address contactPerson")
      .populate("items.productId", "name images inventoryType")
      .populate("items.variantId", "sku attributeValue")
      .populate("createdBy", "fullName email")
      .lean();

    if (!receipt) {
      res.redirect(`/${pathAdmin}/inventory/receipt`);
      return;
    }

    receipt.createdAtFormat = moment(receipt.createdAt).format("DD/MM/YYYY HH:mm");
    receipt.totalCostFormatted = (Number(receipt.totalCost) || 0).toLocaleString("vi-VN") + " đ";

    for (const item of receipt.items) {
      item.purchasePriceFormatted = (Number(item.purchasePrice) || 0).toLocaleString("vi-VN") + " đ";
      item.totalPriceFormatted = (Number(item.totalPrice) || 0).toLocaleString("vi-VN") + " đ";
      if (item.variantId && Array.isArray(item.variantId.attributeValue)) {
        item.attributeLabel = item.variantId.attributeValue
          .map((a: any) => a.value || a.label || "")
          .filter(Boolean)
          .join(" - ");
      }
    }

    res.render("admin/pages/inventory-receipt-detail", {
      pageTitle: `Chi tiết phiếu nhập: ${receipt.receiptCode}`,
      receipt
    });
  } catch (error) {
    console.error("receiptDetail error:", error);
    res.redirect(`/${pathAdmin}/inventory/receipt`);
  }
};

// [PATCH] /admin/inventory/receipt/delete/:id
export const deleteReceiptPatch = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      res.status(400).json({ code: "error", message: "Mã phiếu không hợp lệ!" });
      return;
    }

    const receipt = await StockReceipt.findOne({ _id: id, deleted: false });
    if (!receipt) {
      res.status(404).json({ code: "error", message: "Phiếu nhập kho không tồn tại!" });
      return;
    }

    // KHÓA BẢO VỆ: Nếu bất kỳ IMEI nào trong phiếu đã bán, cấm xóa!
    const soldCount = await InventoryItem.countDocuments({
      receiptId: id,
      status: "sold",
      deleted: false
    });

    if (soldCount > 0) {
      res.status(400).json({
        code: "error",
        message: `Không thể hủy phiếu nhập vì đã có ${soldCount} sản phẩm trong phiếu được bán ra!`
      });
      return;
    }

    // Xóa mềm phiếu nhập
    await StockReceipt.updateOne(
      { _id: id },
      { deleted: true, deletedAt: new Date() }
    );

    // Xóa mềm các inventory items
    await InventoryItem.updateMany(
      { receiptId: id, deleted: false },
      { deleted: true, deletedAt: new Date() }
    );

    // Đồng bộ lại tồn kho cho các biến thể trong phiếu
    for (const item of receipt.items) {
      if (item.trackingType === "imei") {
        const availableStock = await InventoryItem.countDocuments({
          variantId: item.variantId,
          status: "available",
          deleted: false
        });
        await ProductVariant.updateOne({ _id: item.variantId }, { stock: availableStock });
      } else {
        await ProductVariant.updateOne(
          { _id: item.variantId },
          { $inc: { stock: -item.quantity } }
        );
      }
      await syncStockToProduct(String(item.productId));
    }

    logAdminAction(req, `Đã hủy phiếu nhập kho: ${receipt.receiptCode}`);

    res.json({
      code: "success",
      message: `Đã hủy phiếu nhập kho ${receipt.receiptCode} thành công!`
    });
  } catch (error) {
    console.error("deleteReceiptPatch error:", error);
    res.status(500).json({ code: "error", message: "Lỗi hệ thống khi hủy phiếu nhập kho!" });
  }
};

// ==========================================
// 3. TRA CỨU VÒNG ĐỜI IMEI (BƯỚC 2.3)
// ==========================================

// [GET] /admin/inventory/tracker
export const trackerPage = async (req: Request, res: Response): Promise<void> => {
  try {
    const keyword = typeof req.query.keyword === "string" ? req.query.keyword.trim().toUpperCase() : "";
    let matchedItem: any = null;
    let warrantyTickets: any[] = [];

    if (keyword) {
      matchedItem = await InventoryItem.findOne({
        identifier: keyword,
        deleted: false
      })
        .populate("productId", "name inventoryType images")
        .populate("variantId", "sku attributeValue purchasePrice priceNew")
        .populate("soldOrderId", "code fullName phone customerId channel total createdAt")
        .populate({
          path: "receiptId",
          select: "receiptCode supplierId supplierContactName createdAt invoiceNumber createdBy hasInvoice totalCost",
          populate: [
            { path: "supplierId", select: "name phone contactPerson" },
            { path: "createdBy", select: "fullName email" }
          ]
        })
        .populate("statusLogs.updatedBy", "fullName email")
        .lean();

      if (matchedItem) {
        matchedItem.receivedAtFormat = matchedItem.receivedAt
          ? moment(matchedItem.receivedAt).format("DD/MM/YYYY HH:mm")
          : "-";
        matchedItem.soldAtFormat = matchedItem.soldAt
          ? moment(matchedItem.soldAt).format("DD/MM/YYYY HH:mm")
          : "-";
        matchedItem.purchasePriceFormatted = (Number(matchedItem.purchasePrice) || 0).toLocaleString("vi-VN") + " đ";

        if (matchedItem.statusLogs && matchedItem.statusLogs.length > 0) {
          for (const log of matchedItem.statusLogs) {
            log.updatedAtFormat = moment(log.updatedAt).format("DD/MM/YYYY HH:mm");
          }
        }
      }

      warrantyTickets = await WarrantyTicket.find({
        $or: [{ identifier: keyword }, { replacementIdentifier: keyword }],
        deleted: false
      })
        .sort({ createdAt: -1 })
        .lean();

      for (const wt of warrantyTickets) {
        wt.createdAtFormat = wt.createdAt ? moment(wt.createdAt).format("DD/MM/YYYY HH:mm") : "-";
        wt.totalAmountFormatted = Number(wt.totalAmount || 0).toLocaleString("vi-VN") + " đ";
      }
    }

    res.render("admin/pages/inventory-tracker", {
      pageTitle: "Tra cứu vòng đời IMEI",
      keyword,
      item: matchedItem,
      warrantyTickets
    });
  } catch (error) {
    console.error("trackerPage error:", error);
    res.redirect(`/${pathAdmin}/inventory/list`);
  }
};
