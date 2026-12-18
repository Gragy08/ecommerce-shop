import { Request, Response } from "express";
import mongoose from "mongoose";
import moment from "moment";
import AccountUser from "../../models/account-user.model";
import Order from "../../models/order.model";
import WholesaleRegistration from "../../models/wholesale-registration.model";
import { getWholesalePolicy } from "../../configs/setting.config";
import {
  computeOrderRemainingDebt,
  getDealerCreditProfile,
  resolveCreditTier
} from "../../helpers/credit.helper";
import { addPointByAmount } from "../../helpers/point.helper";
import { logAdminAction } from "../../helpers/log.helper";
import { pathAdmin } from "../../configs/variable.config";

const parseDateRangeVN = (rawFrom?: any, rawTo?: any, defaultDays = 30) => {
  const now = new Date();
  let start: Date;
  let end: Date;

  if (typeof rawFrom === "string" && /^\d{4}-\d{2}-\d{2}$/.test(rawFrom.trim())) {
    start = new Date(`${rawFrom.trim()}T00:00:00+07:00`);
  } else {
    const d = new Date(now.getTime() - (defaultDays - 1) * 24 * 60 * 60 * 1000);
    const ymd = moment(d).format("YYYY-MM-DD");
    start = new Date(`${ymd}T00:00:00+07:00`);
  }

  if (typeof rawTo === "string" && /^\d{4}-\d{2}-\d{2}$/.test(rawTo.trim())) {
    end = new Date(`${rawTo.trim()}T23:59:59.999+07:00`);
  } else {
    const ymd = moment(now).format("YYYY-MM-DD");
    end = new Date(`${ymd}T23:59:59.999+07:00`);
  }

  if (start.getTime() > end.getTime()) {
    const tmp = start;
    start = new Date(`${moment(end).format("YYYY-MM-DD")}T00:00:00+07:00`);
    end = new Date(`${moment(tmp).format("YYYY-MM-DD")}T23:59:59.999+07:00`);
  }

  return {
    start,
    end,
    fromDateStr: moment(start).format("YYYY-MM-DD"),
    toDateStr: moment(end).format("YYYY-MM-DD")
  };
};

// [GET] /admin/wholesale/debt
export const debtDashboard = async (req: Request, res: Response): Promise<void> => {
  try {
    const { start, end, fromDateStr, toDateStr } = parseDateRangeVN(req.query.fromDate, req.query.toDate, 30);
    const keyword = typeof req.query.keyword === "string" ? req.query.keyword.trim() : "";
    const statusFilter = typeof req.query.statusFilter === "string" ? req.query.statusFilter.trim() : "all";

    const [policy, dealers, regs, wholesaleOrders] = await Promise.all([
      getWholesalePolicy(),
      AccountUser.find({
        deleted: false,
        $or: [{ wholesaleStatus: "approved" }, { userType: "wholesale" }]
      })
        .sort({ createdAt: -1 })
        .lean(),
      WholesaleRegistration.find({ deleted: false, status: "approved" })
        .select("phone storeName fullName")
        .lean(),
      Order.find({
        deleted: false,
        orderStatus: { $nin: ["cancelled", "returned"] },
        $or: [{ paymentMethod: "debt" }, { orderType: "wholesale" }]
      })
        .sort({ createdAt: -1 })
        .lean()
    ]);

    const regByPhone = new Map<string, any>();
    for (const r of regs as any[]) {
      if (r.phone) regByPhone.set(String(r.phone).trim(), r);
    }

    const now = new Date();

    // 1. Tính KPI dòng tiền công nợ trong kỳ & Tuổi nợ hiện tại
    let periodNewDebt = 0;
    let periodCollectedDebt = 0;
    let totalCurrentReceivable = 0;
    let totalOverdueDebt = 0;

    const agingBuckets = {
      inTerm: 0,
      overdue1to15: 0,
      overdue16to30: 0,
      overdueOver30: 0
    };

    // Bản đồ timeline theo ngày YYYY-MM-DD trong khoảng start..end
    const timelineMap = new Map<string, { debtOut: number; cashIn: number }>();
    const cursor = new Date(start.getTime());
    while (cursor.getTime() <= end.getTime()) {
      const key = moment(cursor).format("YYYY-MM-DD");
      timelineMap.set(key, { debtOut: 0, cashIn: 0 });
      cursor.setDate(cursor.getDate() + 1);
    }

    for (const ord of wholesaleOrders as any[]) {
      const createdAt = ord.createdAt ? new Date(ord.createdAt) : null;
      const total = Number(ord.total || 0);
      const rem = computeOrderRemainingDebt(ord);

      // Ghi nợ phát sinh trong kỳ (Output)
      if (
        createdAt &&
        createdAt.getTime() >= start.getTime() &&
        createdAt.getTime() <= end.getTime() &&
        (ord.paymentMethod === "debt" || rem > 0)
      ) {
        periodNewDebt += total;
        const dayKey = moment(createdAt).format("YYYY-MM-DD");
        if (timelineMap.has(dayKey)) {
          timelineMap.get(dayKey)!.debtOut += total;
        }
      }

      // Tiền thu hồi thực tế trong kỳ (Input) theo paymentLogs.receivedAt
      if (Array.isArray(ord.paymentLogs) && ord.paymentLogs.length > 0) {
        for (const log of ord.paymentLogs) {
          const recAt = log.receivedAt ? new Date(log.receivedAt) : createdAt;
          const amt = Number(log.amount || 0);
          if (recAt && amt > 0 && recAt.getTime() >= start.getTime() && recAt.getTime() <= end.getTime()) {
            periodCollectedDebt += amt;
            const dayKey = moment(recAt).format("YYYY-MM-DD");
            if (timelineMap.has(dayKey)) {
              timelineMap.get(dayKey)!.cashIn += amt;
            }
          }
        }
      }

      // Tổng dư nợ phải thu & Tuổi nợ hiện tại
      if (rem > 0) {
        totalCurrentReceivable += rem;
        if (ord.dueDate) {
          const due = new Date(ord.dueDate);
          const diffDays = Math.floor((now.getTime() - due.getTime()) / (24 * 60 * 60 * 1000));
          if (diffDays <= 0) {
            agingBuckets.inTerm += rem;
          } else {
            totalOverdueDebt += rem;
            if (diffDays <= 15) agingBuckets.overdue1to15 += rem;
            else if (diffDays <= 30) agingBuckets.overdue16to30 += rem;
            else agingBuckets.overdueOver30 += rem;
          }
        } else {
          agingBuckets.inTerm += rem;
        }
      }
    }

    // 2. Gom nhóm công nợ theo từng Đại lý
    let overdueDealerCount = 0;
    const dealerRows: any[] = [];

    for (const u of dealers as any[]) {
      const uId = String(u._id);
      const uPhone = String(u.phone || "").trim();
      const totalPoint = Number(u.totalPoint || 0);
      const { tier } = resolveCreditTier(totalPoint, policy.creditTiers);

      const hasOverride =
        u.creditLimitOverride !== null &&
        u.creditLimitOverride !== undefined &&
        !Number.isNaN(Number(u.creditLimitOverride));
      const effectiveCreditLimit = hasOverride ? Math.max(0, Number(u.creditLimitOverride)) : tier.creditLimit;
      const effectivePaymentTermDays =
        u.paymentTermDays && Number(u.paymentTermDays) > 0
          ? Math.round(Number(u.paymentTermDays))
          : tier.paymentTermDays;
      const creditStatus: "active" | "frozen" = u.creditStatus === "frozen" ? "frozen" : "active";

      const myOrders = (wholesaleOrders as any[]).filter(
        (o) =>
          (o.userId && String(o.userId) === uId) ||
          (uPhone && o.phone && String(o.phone).trim() === uPhone)
      );

      let currentDebt = 0;
      let overdueDebt = 0;
      let unpaidOrderCount = 0;
      let overdueOrderCount = 0;
      let maxOverdueDays = 0;
      let periodPaid = 0;

      for (const o of myOrders) {
        const rem = computeOrderRemainingDebt(o);
        if (rem > 0) {
          currentDebt += rem;
          unpaidOrderCount++;
          if (o.dueDate) {
            const diffDays = Math.floor((now.getTime() - new Date(o.dueDate).getTime()) / (24 * 60 * 60 * 1000));
            if (diffDays > 0) {
              overdueDebt += rem;
              overdueOrderCount++;
              if (diffDays > maxOverdueDays) maxOverdueDays = diffDays;
            }
          }
        }
        if (Array.isArray(o.paymentLogs)) {
          for (const log of o.paymentLogs) {
            const recAt = log.receivedAt ? new Date(log.receivedAt) : null;
            if (recAt && recAt.getTime() >= start.getTime() && recAt.getTime() <= end.getTime()) {
              periodPaid += Number(log.amount || 0);
            }
          }
        }
      }

      if (overdueDebt > 0) overdueDealerCount++;

      const availableCredit = Math.max(0, effectiveCreditLimit - currentDebt);
      const utilizationPercent =
        effectiveCreditLimit > 0
          ? Math.min(100, Math.round((currentDebt / effectiveCreditLimit) * 100))
          : currentDebt > 0
          ? 100
          : 0;

      const regInfo = uPhone ? regByPhone.get(uPhone) : null;
      const storeName = u.storeName || regInfo?.storeName || u.fullName || "Đại lý";

      dealerRows.push({
        userId: uId,
        fullName: u.fullName || "",
        storeName,
        phone: uPhone,
        email: u.email || "",
        totalPoint,
        tierName: tier.name,
        tierCreditLimit: tier.creditLimit,
        hasOverride,
        creditLimitOverride: hasOverride ? Number(u.creditLimitOverride) : null,
        effectiveCreditLimit,
        effectivePaymentTermDays,
        customPaymentTermDays: u.paymentTermDays || null,
        creditStatus,
        currentDebt,
        availableCredit,
        utilizationPercent,
        unpaidOrderCount,
        overdueOrderCount,
        overdueDebt,
        maxOverdueDays,
        periodPaid,
        totalOrdersCount: myOrders.length
      });
    }

    // Lọc danh sách đại lý theo keyword & statusFilter
    const kwLower = keyword.toLowerCase();
    const filteredDealers = dealerRows
      .filter((d) => {
        if (kwLower) {
          const hay = `${d.storeName} ${d.fullName} ${d.phone} ${d.email} ${d.tierName}`.toLowerCase();
          if (!hay.includes(kwLower)) return false;
        }
        if (statusFilter === "has_debt") return d.currentDebt > 0;
        if (statusFilter === "overdue") return d.overdueDebt > 0;
        if (statusFilter === "frozen") return d.creditStatus === "frozen";
        return true;
      })
      .sort((a, b) => b.overdueDebt - a.overdueDebt || b.currentDebt - a.currentDebt);

    const limitItems = 10;
    let page = 1;
    if (req.query.page && parseInt(String(req.query.page)) > 0) {
      page = parseInt(String(req.query.page));
    }
    const totalRecord = filteredDealers.length;
    const totalPage = Math.ceil(totalRecord / limitItems) || 1;
    if (page > totalPage) page = totalPage;
    const skip = (page - 1) * limitItems;
    const pagedDealers = filteredDealers.slice(skip, skip + limitItems);
    const pagination = {
      skip,
      totalRecord,
      totalPage,
      currentPage: page,
      limitItems
    };

    const timelineLabels = Array.from(timelineMap.keys()).map((k) => moment(k, "YYYY-MM-DD").format("DD/MM"));
    const timelineDebtOut = Array.from(timelineMap.values()).map((v) => v.debtOut);
    const timelineCashIn = Array.from(timelineMap.values()).map((v) => v.cashIn);

    res.render("admin/pages/wholesale-debt", {
      pageTitle: "Quản lý Công nợ Đại lý & Dòng tiền",
      filters: {
        fromDate: fromDateStr,
        toDate: toDateStr,
        keyword,
        statusFilter
      },
      kpi: {
        periodNewDebt,
        periodCollectedDebt,
        netCashflow: periodCollectedDebt - periodNewDebt,
        totalCurrentReceivable,
        totalOverdueDebt,
        overdueDealerCount,
        totalDealers: dealerRows.length
      },
      chartData: {
        timelineLabels: JSON.stringify(timelineLabels),
        timelineDebtOut: JSON.stringify(timelineDebtOut),
        timelineCashIn: JSON.stringify(timelineCashIn),
        agingValues: JSON.stringify([
          agingBuckets.inTerm,
          agingBuckets.overdue1to15,
          agingBuckets.overdue16to30,
          agingBuckets.overdueOver30
        ])
      },
      dealerRows: pagedDealers,
      pagination
    });
  } catch (error) {
    console.error("Error debtDashboard:", error);
    res.redirect(`/${pathAdmin}/dashboard`);
  }
};

// [GET] /admin/wholesale/debt/dealer/:userId — Sổ công nợ chi tiết của 1 đại lý (JSON)
export const dealerStatementJson = async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = String(req.params.userId || "");
    const profile = await getDealerCreditProfile(userId);
    if (!profile) {
      res.json({ code: "error", message: "Không tìm thấy hồ sơ đại lý!" });
      return;
    }

    const ownerOr: any[] = [{ userId: profile.userId }];
    if (profile.phone) ownerOr.push({ phone: profile.phone });

    const orders: any[] = await Order.find({
      deleted: false,
      orderStatus: { $nin: ["cancelled", "returned"] },
      $and: [
        { $or: ownerOr },
        { $or: [{ paymentMethod: "debt" }, { orderType: "wholesale" }] }
      ]
    })
      .sort({ createdAt: -1 })
      .lean();

    const now = new Date();
    const formattedOrders = orders.map((o) => {
      const rem = computeOrderRemainingDebt(o);
      const due = o.dueDate ? new Date(o.dueDate) : null;
      const overdueDays =
        rem > 0 && due ? Math.max(0, Math.floor((now.getTime() - due.getTime()) / (24 * 60 * 60 * 1000))) : 0;
      return {
        id: String(o._id),
        code: o.code,
        channel: o.channel || "online",
        createdAtFormat: o.createdAt ? moment(o.createdAt).format("DD/MM/YYYY HH:mm") : "-",
        dueDateFormat: due ? moment(due).format("DD/MM/YYYY") : "-",
        total: Number(o.total || 0),
        paidAmount: Number(o.paidAmount || 0),
        remainingDebt: rem,
        paymentStatus: o.paymentStatus,
        orderStatus: o.orderStatus,
        overdueDays,
        paymentLogs: (o.paymentLogs || []).map((l: any) => ({
          amount: Number(l.amount || 0),
          paymentMethod: l.paymentMethod,
          note: l.note || "",
          receivedByName: l.receivedByName || "",
          receivedAtFormat: l.receivedAt ? moment(l.receivedAt).format("DD/MM/YYYY HH:mm") : "-"
        }))
      };
    });

    res.json({
      code: "success",
      profile,
      orders: formattedOrders
    });
  } catch (error) {
    console.error("Error dealerStatementJson:", error);
    res.json({ code: "error", message: "Lỗi khi tải sổ công nợ đại lý!" });
  }
};

// [POST] /admin/wholesale/debt/collect/:userId — Thu nợ nhanh FIFO (hoặc chỉ định orderId)
export const quickCollectFifoPost = async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = String(req.params.userId || "");
    const profile = await getDealerCreditProfile(userId);
    if (!profile) {
      res.json({ code: "error", message: "Không tìm thấy đại lý!" });
      return;
    }

    const rawAmount = parseFloat(String(req.body.amount || "").replace(/[^0-9.]/g, ""));
    if (isNaN(rawAmount) || rawAmount <= 0) {
      res.json({ code: "error", message: "Vui lòng nhập số tiền thu nợ hợp lệ lớn hơn 0 đ!" });
      return;
    }

    const specificOrderId = typeof req.body.orderId === "string" ? req.body.orderId.trim() : "";
    const validPaymentMethods = ["money", "bank_transfer", "credit_card", "other"];
    const chosenMethod = validPaymentMethods.includes(req.body.paymentMethod)
      ? req.body.paymentMethod
      : "bank_transfer";
    const note = String(req.body.note || "").trim();

    const ownerOr: any[] = [{ userId: profile.userId }];
    if (profile.phone) ownerOr.push({ phone: profile.phone });

    const query: any = {
      deleted: false,
      orderStatus: { $nin: ["cancelled", "returned"] },
      paymentStatus: { $in: ["unpaid", "partially_paid"] },
      $and: [
        { $or: ownerOr },
        { $or: [{ paymentMethod: "debt" }, { orderType: "wholesale" }] }
      ]
    };
    if (specificOrderId && mongoose.isValidObjectId(specificOrderId)) {
      query._id = specificOrderId;
    }

    // Sắp xếp FIFO: ưu tiên đơn sắp/đã quá hạn trước, rồi tới đơn cũ nhất
    const targetOrders: any[] = await Order.find(query).sort({ dueDate: 1, createdAt: 1 });

    if (targetOrders.length === 0) {
      res.json({ code: "error", message: "Đại lý này hiện không còn đơn công nợ nào cần thu!" });
      return;
    }

    const rawAdminId = (req as any).adminId;
    const validAdminObjectId =
      rawAdminId && mongoose.isValidObjectId(rawAdminId)
        ? new mongoose.Types.ObjectId(rawAdminId)
        : undefined;
    const cashierName = res.locals.accountAdmin ? res.locals.accountAdmin.fullName : "SuperAdmin";

    let leftToAllocate = rawAmount;
    let totalCollected = 0;
    const allocatedSummary: string[] = [];

    for (const order of targetOrders) {
      if (leftToAllocate <= 0) break;
      const rem = computeOrderRemainingDebt(order);
      if (rem <= 0) continue;

      const payThis = Math.min(leftToAllocate, rem);
      const newPaid = Number(order.paidAmount || 0) + payThis;
      const newRem = Math.max(0, Number(order.total || 0) - newPaid);

      order.paidAmount = newPaid;
      order.paymentStatus = newRem <= 0 ? "paid" : "partially_paid";

      if (!Array.isArray(order.paymentLogs)) {
        order.paymentLogs = [];
      }
      order.paymentLogs.push({
        amount: payThis,
        paymentMethod: chosenMethod,
        note: note || `Thu nợ nhanh FIFO (${payThis.toLocaleString("vi-VN")} đ)`,
        receivedAt: new Date(),
        receivedBy: validAdminObjectId,
        receivedByName: cashierName
      });

      const logLine = `[Thu nợ tập trung ${moment().format("DD/MM/YYYY HH:mm")}: +${payThis.toLocaleString("vi-VN")} đ. Còn nợ: ${newRem.toLocaleString("vi-VN")} đ]`;
      order.note = order.note ? `${order.note}\n${logLine}` : logLine;
      await order.save();

      totalCollected += payThis;
      leftToAllocate -= payThis;
      allocatedSummary.push(`${order.code}: +${payThis.toLocaleString("vi-VN")}đ`);
    }

    if (totalCollected <= 0) {
      res.json({ code: "error", message: "Các đơn đã thanh toán đủ 100%, không còn dư nợ!" });
      return;
    }

    const earnedPoints = await addPointByAmount(profile.userId, totalCollected);

    await logAdminAction(
      req as any,
      `Thu nợ nhanh đại lý ${profile.storeName || profile.fullName}: ${totalCollected.toLocaleString("vi-VN")} đ (${allocatedSummary.join("; ")})${earnedPoints > 0 ? ` [+${earnedPoints} điểm]` : ""}`
    );

    res.json({
      code: "success",
      message: `Đã thu ${totalCollected.toLocaleString("vi-VN")} đ cho ${profile.storeName || profile.fullName} (${allocatedSummary.join(", ")})${earnedPoints > 0 ? ` • +${earnedPoints.toLocaleString("vi-VN")} điểm tích lũy` : ""}!`,
      totalCollected,
      earnedPoints
    });
  } catch (error) {
    console.error("Error quickCollectFifoPost:", error);
    res.json({ code: "error", message: "Lỗi hệ thống khi thu nợ nhanh!" });
  }
};

// [PATCH] /admin/wholesale/debt/credit-config/:userId — Cấp hạn mức ngoại lệ / Kỳ hạn riêng / Khóa tín dụng
export const updateDealerCreditConfigPatch = async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = String(req.params.userId || "");
    if (!mongoose.isValidObjectId(userId)) {
      res.json({ code: "error", message: "ID đại lý không hợp lệ!" });
      return;
    }

    const dealer: any = await AccountUser.findOne({ _id: userId, deleted: false });
    if (!dealer) {
      res.json({ code: "error", message: "Không tìm thấy tài khoản đại lý!" });
      return;
    }

    const rawOverride = req.body.creditLimitOverride;
    const creditLimitOverride =
      rawOverride === "" || rawOverride === null || rawOverride === undefined
        ? null
        : Math.max(0, Number(rawOverride) || 0);

    const rawTerm = req.body.paymentTermDays;
    const paymentTermDays =
      rawTerm === "" || rawTerm === null || rawTerm === undefined
        ? null
        : Math.max(1, Math.round(Number(rawTerm) || 7));

    const creditStatus = req.body.creditStatus === "frozen" ? "frozen" : "active";

    dealer.creditLimitOverride = creditLimitOverride;
    dealer.paymentTermDays = paymentTermDays;
    dealer.creditStatus = creditStatus;
    await dealer.save();

    await logAdminAction(
      req as any,
      `Cập nhật cấu hình tín dụng đại lý ${dealer.storeName || dealer.fullName}: Hạn mức ngoại lệ=${creditLimitOverride === null ? "Tự động theo hạng" : creditLimitOverride.toLocaleString("vi-VN") + "đ"}, Kỳ hạn=${paymentTermDays === null ? "Theo hạng" : paymentTermDays + " ngày"}, Trạng thái=${creditStatus}`
    );

    res.json({
      code: "success",
      message: "Đã cập nhật hạn mức & trạng thái tín dụng cho đại lý thành công!"
    });
  } catch (error) {
    console.error("Error updateDealerCreditConfigPatch:", error);
    res.json({ code: "error", message: "Lỗi khi cập nhật cấu hình tín dụng đại lý!" });
  }
};
