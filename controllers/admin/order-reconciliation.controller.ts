import { Request, Response } from "express";
import moment from "moment";
import { Parser } from "json2csv";
import Order from "../../models/order.model";
import { computeOrderRemainingDebt } from "../../helpers/credit.helper";
import { pathAdmin } from "../../configs/variable.config";

const resolvePeriodRange = (query: any) => {
  const preset = typeof query.preset === "string" ? query.preset.trim() : "";
  const now = new Date();
  const todayStr = moment(now).format("YYYY-MM-DD");
  let fromDateStr = todayStr;
  let toDateStr = todayStr;

  if (preset === "today") {
    fromDateStr = todayStr;
    toDateStr = todayStr;
  } else if (preset === "week") {
    const d = new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000);
    fromDateStr = moment(d).format("YYYY-MM-DD");
    toDateStr = todayStr;
  } else if (preset === "month") {
    fromDateStr = moment(now).startOf("month").format("YYYY-MM-DD");
    toDateStr = todayStr;
  } else {
    const rawFrom = typeof query.fromDate === "string" ? query.fromDate.trim() : "";
    const rawTo = typeof query.toDate === "string" ? query.toDate.trim() : "";
    if (/^\d{4}-\d{2}-\d{2}$/.test(rawFrom) && /^\d{4}-\d{2}-\d{2}$/.test(rawTo)) {
      fromDateStr = rawFrom;
      toDateStr = rawTo;
    } else {
      // Mặc định 7 ngày gần nhất (đối soát tuần)
      const d = new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000);
      fromDateStr = moment(d).format("YYYY-MM-DD");
      toDateStr = todayStr;
    }
  }

  let start = new Date(`${fromDateStr}T00:00:00+07:00`);
  let end = new Date(`${toDateStr}T23:59:59.999+07:00`);
  if (start.getTime() > end.getTime()) {
    const tmp = fromDateStr;
    fromDateStr = toDateStr;
    toDateStr = tmp;
    start = new Date(`${fromDateStr}T00:00:00+07:00`);
    end = new Date(`${toDateStr}T23:59:59.999+07:00`);
  }

  return { start, end, fromDateStr, toDateStr, preset: preset || "custom" };
};

const buildReconciliationData = async (query: any) => {
  const { start, end, fromDateStr, toDateStr, preset } = resolvePeriodRange(query);
  const channel = typeof query.channel === "string" ? query.channel.trim() : "";
  const orderType = typeof query.orderType === "string" ? query.orderType.trim() : "";

  const baseMatch: any = { deleted: false };
  if (channel === "online") {
    baseMatch.$and = baseMatch.$and || [];
    baseMatch.$and.push({ $or: [{ channel: "online" }, { channel: { $exists: false } }] });
  } else if (channel === "pos") {
    baseMatch.channel = "pos";
  }
  if (orderType === "wholesale") {
    baseMatch.orderType = "wholesale";
  } else if (orderType === "retail") {
    baseMatch.$and = baseMatch.$and || [];
    baseMatch.$and.push({ $or: [{ orderType: "retail" }, { orderType: { $exists: false } }] });
  }

  // 1. Các đơn hàng TẠO TRONG KỲ
  const periodOrders: any[] = await Order.find({
    ...baseMatch,
    createdAt: { $gte: start, $lte: end }
  })
    .sort({ createdAt: -1 })
    .lean();

  // 2. Các đơn có GIAO DỊCH THU TIỀN (paymentLogs.receivedAt) nằm TRONG KỲ (kể cả đơn nợ tạo từ trước!)
  const cashflowOrders: any[] = await Order.find({
    ...baseMatch,
    orderStatus: { $nin: ["cancelled", "returned"] },
    paymentLogs: {
      $elemMatch: {
        receivedAt: { $gte: start, $lte: end }
      }
    }
  })
    .select("code channel orderType fullName phone createdAt total paymentMethod paymentStatus paymentLogs")
    .lean();

  // Thống kê theo 6 trạng thái đơn hàng
  const statusBuckets: Record<string, { label: string; count: number; total: number; badge: string }> = {
    pending: { label: "Chờ xác nhận", count: 0, total: 0, badge: "warning" },
    confirmed: { label: "Đã xác nhận", count: 0, total: 0, badge: "info" },
    shipping: { label: "Đang giao", count: 0, total: 0, badge: "primary" },
    completed: { label: "Hoàn thành", count: 0, total: 0, badge: "success" },
    returned: { label: "Trả hàng", count: 0, total: 0, badge: "secondary" },
    cancelled: { label: "Đã hủy", count: 0, total: 0, badge: "danger" }
  };

  let recognizedRevenue = 0;
  let periodNewDebtTotal = 0;
  let periodRemainingTotal = 0;
  let totalImeiExported = 0;

  const formattedOrders = periodOrders.map((o) => {
    const st = o.orderStatus || "pending";
    const total = Number(o.total || 0);
    const paid = Number(o.paidAmount || 0);
    const remaining = computeOrderRemainingDebt(o);
    if (statusBuckets[st]) {
      statusBuckets[st].count++;
      statusBuckets[st].total += total;
    }
    if (!["cancelled", "returned"].includes(st)) {
      recognizedRevenue += total;
      periodRemainingTotal += remaining;
      if (o.paymentMethod === "debt") {
        periodNewDebtTotal += total;
      }
      const imeis = (o.items || []).flatMap((it: any) => (Array.isArray(it.identifiers) ? it.identifiers : []));
      totalImeiExported += imeis.filter(Boolean).length;
    }
    return {
      id: String(o._id),
      code: o.code,
      channel: o.channel || "online",
      orderType: o.orderType || "retail",
      fullName: o.fullName || "",
      phone: o.phone || "",
      orderStatus: st,
      paymentStatus: o.paymentStatus || "unpaid",
      paymentMethod: o.paymentMethod || "money",
      total,
      paidAmount: paid,
      remainingDebt: remaining,
      createdAtFormat: o.createdAt ? moment(o.createdAt).format("DD/MM/YYYY HH:mm") : "-",
      imeis: (o.items || []).flatMap((it: any) => (Array.isArray(it.identifiers) ? it.identifiers : [])).filter(Boolean)
    };
  });

  // Thống kê sổ giao dịch THỰC THU trong kỳ theo phương thức (BR-12)
  const methodTotals: Record<string, { label: string; amount: number; count: number; fromOldDebt: number }> = {
    money: { label: "Tiền mặt / COD", amount: 0, count: 0, fromOldDebt: 0 },
    bank_transfer: { label: "Chuyển khoản ngân hàng", amount: 0, count: 0, fromOldDebt: 0 },
    vnpay: { label: "VNPay", amount: 0, count: 0, fromOldDebt: 0 },
    zalopay: { label: "ZaloPay", amount: 0, count: 0, fromOldDebt: 0 },
    other: { label: "Thẻ / Trả góp / Khác", amount: 0, count: 0, fromOldDebt: 0 }
  };

  const cashflowRows: any[] = [];
  let totalCashReceived = 0;
  let oldDebtCollectedInPeriod = 0;

  for (const o of cashflowOrders) {
    const orderCreatedBeforePeriod = o.createdAt && new Date(o.createdAt).getTime() < start.getTime();
    for (const log of o.paymentLogs || []) {
      const recAt = log.receivedAt ? new Date(log.receivedAt) : null;
      const amt = Number(log.amount || 0);
      if (!recAt || amt <= 0) continue;
      if (recAt.getTime() < start.getTime() || recAt.getTime() > end.getTime()) continue;

      const rawMethod = String(log.paymentMethod || o.paymentMethod || "other");
      const key = methodTotals[rawMethod] ? rawMethod : "other";
      methodTotals[key].amount += amt;
      methodTotals[key].count++;
      if (orderCreatedBeforePeriod) {
        methodTotals[key].fromOldDebt += amt;
        oldDebtCollectedInPeriod += amt;
      }
      totalCashReceived += amt;

      cashflowRows.push({
        orderId: String(o._id),
        orderCode: o.code,
        channel: o.channel || "online",
        orderType: o.orderType || "retail",
        customerName: o.fullName || "",
        phone: o.phone || "",
        amount: amt,
        paymentMethod: key,
        paymentMethodLabel: methodTotals[key].label,
        isOldDebtCollection: Boolean(orderCreatedBeforePeriod),
        receivedAt: recAt,
        receivedAtFormat: moment(recAt).format("DD/MM/YYYY HH:mm"),
        receivedByName: log.receivedByName || "Hệ thống",
        note: log.note || ""
      });
    }
  }

  cashflowRows.sort((a, b) => b.receivedAt.getTime() - a.receivedAt.getTime());

  const exportParams = new URLSearchParams();
  exportParams.set("fromDate", fromDateStr);
  exportParams.set("toDate", toDateStr);
  if (channel) exportParams.set("channel", channel);
  if (orderType) exportParams.set("orderType", orderType);

  return {
    filters: { fromDate: fromDateStr, toDate: toDateStr, preset, channel, orderType },
    exportQueryString: exportParams.toString(),
    kpi: {
      totalOrderCount: periodOrders.length,
      recognizedRevenue,
      totalCashReceived,
      oldDebtCollectedInPeriod,
      periodNewDebtTotal,
      periodRemainingTotal,
      totalImeiExported
    },
    statusBuckets,
    methodTotals,
    formattedOrders,
    cashflowRows
  };
};

// [GET] /admin/order/reconciliation
export const reconciliationPage = async (req: Request, res: Response): Promise<void> => {
  try {
    const data = await buildReconciliationData(req.query);

    const limitItems = 15;
    let page = 1;
    if (req.query.page && parseInt(String(req.query.page)) > 0) {
      page = parseInt(String(req.query.page));
    }
    const totalRecord = data.formattedOrders.length;
    const totalPage = Math.ceil(totalRecord / limitItems) || 1;
    if (page > totalPage) page = totalPage;
    const skip = (page - 1) * limitItems;
    const pagedOrders = data.formattedOrders.slice(skip, skip + limitItems);
    const pagination = {
      skip,
      totalRecord,
      totalPage,
      currentPage: page,
      limitItems
    };

    const statusKeys = Object.keys(data.statusBuckets);
    const statusLabels = statusKeys.map((k) => data.statusBuckets[k].label);
    const statusCounts = statusKeys.map((k) => data.statusBuckets[k].count);
    const statusAmounts = statusKeys.map((k) => data.statusBuckets[k].total);

    const methodKeys = Object.keys(data.methodTotals);
    const methodLabels = methodKeys.map((k) => data.methodTotals[k].label);
    const methodAmounts = methodKeys.map((k) => data.methodTotals[k].amount);

    res.render("admin/pages/order-reconciliation", {
      pageTitle: "Báo cáo Đối soát Đơn hàng & Dòng tiền",
      ...data,
      formattedOrders: pagedOrders,
      pagination,
      chartData: {
        statusLabels: JSON.stringify(statusLabels),
        statusCounts: JSON.stringify(statusCounts),
        statusAmounts: JSON.stringify(statusAmounts),
        methodLabels: JSON.stringify(methodLabels),
        methodAmounts: JSON.stringify(methodAmounts)
      }
    });
  } catch (error) {
    console.error("Error reconciliationPage:", error);
    res.redirect(`/${pathAdmin}/order/list`);
  }
};

// [GET] /admin/order/reconciliation/export-cashflow — Xuất CSV sổ thu tiền thực tế (paymentLogs)
export const exportCashflowCSV = async (req: Request, res: Response): Promise<void> => {
  try {
    const data = await buildReconciliationData(req.query);
    const rows = data.cashflowRows.map((r) => ({
      "Thời gian thực thu": r.receivedAtFormat,
      "Mã đơn": r.orderCode,
      "Kênh bán": r.channel === "pos" ? "Tại quầy (POS)" : "Online Web",
      "Loại đơn": r.orderType === "wholesale" ? "Khách sỉ (B2B)" : "Khách lẻ (B2C)",
      "Khách hàng / Đại lý": r.customerName,
      "SĐT": r.phone ? `'${r.phone}` : "",
      "Phương thức": r.paymentMethodLabel,
      "Loại giao dịch": r.isOldDebtCollection ? "Thu nợ đơn kỳ trước" : "Thu tiền đơn trong kỳ",
      "Số tiền thực thu (đ)": r.amount,
      "Người thu": r.receivedByName,
      "Ghi chú": String(r.note || "").replace(/\r?\n/g, " | ")
    }));

    const fields = [
      "Thời gian thực thu",
      "Mã đơn",
      "Kênh bán",
      "Loại đơn",
      "Khách hàng / Đại lý",
      "SĐT",
      "Phương thức",
      "Loại giao dịch",
      "Số tiền thực thu (đ)",
      "Người thu",
      "Ghi chú"
    ];
    const parser = new Parser({ fields });
    const csv = "\uFEFF" + (rows.length > 0 ? parser.parse(rows) : fields.join(","));

    res.header("Content-Type", "text/csv; charset=utf-8");
    res.attachment(`so-thu-tien_${data.filters.fromDate}_to_${data.filters.toDate}.csv`);
    res.send(csv);
  } catch (error) {
    console.error("Error exportCashflowCSV:", error);
    res.status(500).send("Lỗi khi xuất sổ thu tiền CSV!");
  }
};
