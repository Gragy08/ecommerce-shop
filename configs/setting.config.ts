import Setting from "../models/setting.model";

export const getApiShipping = async () => {
  const setting = await Setting.findOne({
    key: "apiShipping"
  });
  return setting ? setting.data : null;
}

export const getApiPayment = async () => {
  const setting = await Setting.findOne({
    key: "apiPayment"
  });
  return setting ? setting.data : null;
}

export const getApiLoginSocial = async () => {
  const setting = await Setting.findOne({
    key: "apiLoginSocial"
  });
  return setting ? setting.data : null;
}

export const getApiAppPassword = async () => {
  const setting = await Setting.findOne({
    key: "apiAppPassword"
  });
  return setting ? setting.data : null;
}

export const getGeneral = async () => {
  const setting = await Setting.findOne({
    key: "general"
  });
  return setting ? setting.data : null;
}

export interface WholesaleCreditTier {
  name: string;
  minPoint: number;
  creditLimit: number;
  paymentTermDays: number;
}

export interface WholesalePolicyConfig {
  enabled: boolean;
  minQuantity: number;
  minOrderTotal: number;
  conditionMode: "or" | "and";
  countOnlyImei: boolean;
  allowPosOverride: boolean;
  policyNote: string;
  creditTiers: WholesaleCreditTier[];
}

export const defaultCreditTiers: WholesaleCreditTier[] = [
  { name: "Đồng", minPoint: 0, creditLimit: 20000000, paymentTermDays: 7 },
  { name: "Bạc", minPoint: 5000, creditLimit: 50000000, paymentTermDays: 15 },
  { name: "Vàng", minPoint: 20000, creditLimit: 120000000, paymentTermDays: 30 },
  { name: "Kim Cương", minPoint: 50000, creditLimit: 300000000, paymentTermDays: 30 }
];

export const defaultWholesalePolicy: WholesalePolicyConfig = {
  enabled: true,
  minQuantity: 3,
  minOrderTotal: 20000000,
  conditionMode: "or",
  countOnlyImei: true,
  allowPosOverride: true,
  policyNote: "Đơn hàng đại lý yêu cầu từ 3 thiết bị trở lên hoặc tổng giá trị đơn hàng từ 20.000.000đ.",
  creditTiers: defaultCreditTiers.map((t) => ({ ...t }))
};

export const normalizeCreditTiers = (raw: any): WholesaleCreditTier[] => {
  if (!Array.isArray(raw) || raw.length === 0) {
    return defaultCreditTiers.map((t) => ({ ...t }));
  }
  const cleaned: WholesaleCreditTier[] = raw
    .map((item: any) => ({
      name: String(item?.name || "").trim(),
      minPoint: Math.max(0, Number(item?.minPoint) || 0),
      creditLimit: Math.max(0, Number(item?.creditLimit) || 0),
      paymentTermDays: Math.max(1, Math.round(Number(item?.paymentTermDays) || 7))
    }))
    .filter((t) => t.name.length > 0);

  if (cleaned.length === 0) {
    return defaultCreditTiers.map((t) => ({ ...t }));
  }
  cleaned.sort((a, b) => a.minPoint - b.minPoint);
  return cleaned;
};

export const getWholesalePolicy = async (): Promise<WholesalePolicyConfig> => {
  const setting = await Setting.findOne({
    key: "wholesale_policy"
  }).lean();
  if (!setting || !setting.data) {
    return {
      ...defaultWholesalePolicy,
      creditTiers: defaultCreditTiers.map((t) => ({ ...t }))
    };
  }
  const data = setting.data as Partial<WholesalePolicyConfig>;
  return {
    enabled: data.enabled !== undefined ? Boolean(data.enabled) : defaultWholesalePolicy.enabled,
    minQuantity: Math.max(1, Number(data.minQuantity) || defaultWholesalePolicy.minQuantity),
    minOrderTotal: Math.max(0, Number(data.minOrderTotal) || defaultWholesalePolicy.minOrderTotal),
    conditionMode: data.conditionMode === "and" ? "and" : "or",
    countOnlyImei: data.countOnlyImei !== undefined ? Boolean(data.countOnlyImei) : defaultWholesalePolicy.countOnlyImei,
    allowPosOverride: data.allowPosOverride !== undefined ? Boolean(data.allowPosOverride) : defaultWholesalePolicy.allowPosOverride,
    policyNote: typeof data.policyNote === "string" ? data.policyNote.trim() : defaultWholesalePolicy.policyNote,
    creditTiers: normalizeCreditTiers((data as any).creditTiers)
  };
};