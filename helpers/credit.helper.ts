import mongoose from "mongoose";
import AccountUser from "../models/account-user.model";
import Order from "../models/order.model";
import { getWholesalePolicy, WholesaleCreditTier } from "../configs/setting.config";

export interface DealerCreditProfile {
  userId: string;
  fullName: string;
  storeName: string;
  phone: string;
  email: string;
  isApprovedDealer: boolean;
  totalPoint: number;
  usedPoint: number;
  tierName: string;
  tierMinPoint: number;
  tierCreditLimit: number;
  tierPaymentTermDays: number;
  nextTierName: string | null;
  pointsToNextTier: number;
  creditLimitOverride: number | null;
  effectiveCreditLimit: number;
  effectivePaymentTermDays: number;
  creditStatus: "active" | "frozen";
  currentDebt: number;
  availableCredit: number;
  utilizationPercent: number;
  unpaidOrderCount: number;
  overdueOrderCount: number;
  overdueDebt: number;
}

export const calculateDueDate = (fromDate: Date, termDays: number): Date => {
  const days = Math.max(1, Math.round(Number(termDays) || 7));
  const d = new Date(fromDate.getTime());
  d.setDate(d.getDate() + days);
  return d;
};

export const resolveCreditTier = (
  totalPoint: number,
  tiers: WholesaleCreditTier[]
): {
  tier: WholesaleCreditTier;
  nextTier: WholesaleCreditTier | null;
  pointsToNextTier: number;
} => {
  const pts = Math.max(0, Number(totalPoint) || 0);
  const sorted = [...tiers].sort((a, b) => a.minPoint - b.minPoint);
  let matchedIdx = 0;
  for (let i = 0; i < sorted.length; i++) {
    if (pts >= sorted[i].minPoint) {
      matchedIdx = i;
    }
  }
  const tier = sorted[matchedIdx] || {
    name: "Đồng",
    minPoint: 0,
    creditLimit: 20000000,
    paymentTermDays: 7
  };
  const nextTier = matchedIdx + 1 < sorted.length ? sorted[matchedIdx + 1] : null;
  const pointsToNextTier = nextTier ? Math.max(0, nextTier.minPoint - pts) : 0;
  return { tier, nextTier, pointsToNextTier };
};

export const computeOrderRemainingDebt = (order: any): number => {
  if (!order) return 0;
  if (["cancelled", "returned"].includes(String(order.orderStatus || ""))) return 0;
  if (["paid", "refunded"].includes(String(order.paymentStatus || ""))) return 0;
  const total = Number(order.total || 0);
  const paid = Number(order.paidAmount || 0);
  return Math.max(0, total - paid);
};

export const isOrderOverdue = (order: any, now: Date = new Date()): boolean => {
  const rem = computeOrderRemainingDebt(order);
  if (rem <= 0) return false;
  if (!order.dueDate) return false;
  return new Date(order.dueDate).getTime() < now.getTime();
};

export const getDealerCreditProfile = async (userId: string): Promise<DealerCreditProfile | null> => {
  if (!userId || !mongoose.isValidObjectId(userId)) return null;

  const [user, policy] = await Promise.all([
    AccountUser.findOne({ _id: userId, deleted: false }).lean(),
    getWholesalePolicy()
  ]);

  if (!user) return null;

  const u: any = user;
  const isApprovedDealer = u.wholesaleStatus === "approved" || u.userType === "wholesale";
  const totalPoint = Number(u.totalPoint || 0);
  const usedPoint = Number(u.usedPoint || 0);
  const { tier, nextTier, pointsToNextTier } = resolveCreditTier(totalPoint, policy.creditTiers);

  const hasOverride =
    u.creditLimitOverride !== null &&
    u.creditLimitOverride !== undefined &&
    !Number.isNaN(Number(u.creditLimitOverride));
  const creditLimitOverride = hasOverride ? Math.max(0, Number(u.creditLimitOverride)) : null;
  const effectiveCreditLimit = hasOverride ? creditLimitOverride! : tier.creditLimit;

  const hasCustomTerm =
    u.paymentTermDays !== null &&
    u.paymentTermDays !== undefined &&
    Number(u.paymentTermDays) > 0;
  const effectivePaymentTermDays = hasCustomTerm
    ? Math.round(Number(u.paymentTermDays))
    : tier.paymentTermDays;

  const creditStatus: "active" | "frozen" = u.creditStatus === "frozen" ? "frozen" : "active";

  // Tổng hợp các đơn đang còn dư nợ của đại lý (khớp theo userId hoặc SĐT đại lý)
  const ownerOr: any[] = [{ userId: String(u._id) }];
  if (u.phone && String(u.phone).trim()) {
    ownerOr.push({ phone: String(u.phone).trim() });
  }

  const debtOrders: any[] = await Order.find({
    deleted: false,
    orderStatus: { $nin: ["cancelled", "returned"] },
    paymentStatus: { $in: ["unpaid", "partially_paid"] },
    $and: [
      { $or: ownerOr },
      { $or: [{ paymentMethod: "debt" }, { orderType: "wholesale" }] }
    ]
  })
    .select("total paidAmount orderStatus paymentStatus dueDate createdAt")
    .lean();

  const now = new Date();
  let currentDebt = 0;
  let overdueDebt = 0;
  let unpaidOrderCount = 0;
  let overdueOrderCount = 0;

  for (const ord of debtOrders) {
    const rem = computeOrderRemainingDebt(ord);
    if (rem > 0) {
      currentDebt += rem;
      unpaidOrderCount++;
      if (ord.dueDate && new Date(ord.dueDate).getTime() < now.getTime()) {
        overdueDebt += rem;
        overdueOrderCount++;
      }
    }
  }

  const availableCredit = Math.max(0, effectiveCreditLimit - currentDebt);
  const utilizationPercent =
    effectiveCreditLimit > 0
      ? Math.min(100, Math.round((currentDebt / effectiveCreditLimit) * 100))
      : currentDebt > 0
      ? 100
      : 0;

  return {
    userId: String(u._id),
    fullName: u.fullName || "",
    storeName: u.storeName || "",
    phone: u.phone || "",
    email: u.email || "",
    isApprovedDealer,
    totalPoint,
    usedPoint,
    tierName: tier.name,
    tierMinPoint: tier.minPoint,
    tierCreditLimit: tier.creditLimit,
    tierPaymentTermDays: tier.paymentTermDays,
    nextTierName: nextTier ? nextTier.name : null,
    pointsToNextTier,
    creditLimitOverride,
    effectiveCreditLimit,
    effectivePaymentTermDays,
    creditStatus,
    currentDebt,
    availableCredit,
    utilizationPercent,
    unpaidOrderCount,
    overdueOrderCount,
    overdueDebt
  };
};

export const validateDealerDebtCheckout = async (
  userId: string,
  orderTotal: number
): Promise<{
  ok: boolean;
  message?: string;
  profile?: DealerCreditProfile;
  dueDate?: Date;
}> => {
  const profile = await getDealerCreditProfile(userId);
  if (!profile || !profile.isApprovedDealer) {
    return {
      ok: false,
      message: "Phương thức thanh toán Công nợ chỉ áp dụng cho tài khoản Đại lý đã được duyệt!"
    };
  }

  if (profile.creditStatus === "frozen") {
    return {
      ok: false,
      message: "Tài khoản công nợ của Đại lý hiện đang tạm khóa. Vui lòng thanh toán bằng phương thức khác hoặc liên hệ quản trị viên!",
      profile
    };
  }

  const totalNum = Math.max(0, Number(orderTotal) || 0);
  if (profile.currentDebt + totalNum > profile.effectiveCreditLimit) {
    return {
      ok: false,
      message: `Vượt hạn mức công nợ được cấp! Hạn mức hiện tại: ${profile.effectiveCreditLimit.toLocaleString("vi-VN")}đ, Dư nợ đang dùng: ${profile.currentDebt.toLocaleString("vi-VN")}đ, Khả dụng còn lại: ${profile.availableCredit.toLocaleString("vi-VN")}đ (Đơn mới: ${totalNum.toLocaleString("vi-VN")}đ).`,
      profile
    };
  }

  const dueDate = calculateDueDate(new Date(), profile.effectivePaymentTermDays);
  return { ok: true, profile, dueDate };
};
