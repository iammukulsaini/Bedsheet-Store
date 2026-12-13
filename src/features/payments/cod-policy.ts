export const DEFAULT_COD_MAX_ORDER_INR = 15_000;

export interface CodPolicyPublicStatus {
  maxOrderInr: number;
  codFeeInr: number;
  configuredFromEnv: boolean;
  confirmationOwner: string;
  policyNote: string;
}

export function parseCodMaxOrderInr(raw: string | undefined): {
  value: number;
  configuredFromEnv: boolean;
} {
  const trimmed = raw?.trim();
  if (!trimmed) {
    return { value: DEFAULT_COD_MAX_ORDER_INR, configuredFromEnv: false };
  }

  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return { value: DEFAULT_COD_MAX_ORDER_INR, configuredFromEnv: false };
  }

  return { value: Math.floor(parsed), configuredFromEnv: true };
}

export function getCodPolicy(rawMaxInr = process.env.COD_MAX_ORDER_INR): CodPolicyPublicStatus {
  const { value: maxOrderInr, configuredFromEnv } = parseCodMaxOrderInr(rawMaxInr);
  const codFeeInr = 0;

  const policyNote =
    maxOrderInr <= 0
      ? "Cash on Delivery is currently disabled by store configuration (COD_MAX_ORDER_INR=0). Choose online payment."
      : `COD is eligible across valid Indian PIN codes up to ₹${maxOrderInr.toLocaleString("en-IN")} with ₹0 extra fee; confirmed manually by the store owner.`;

  return {
    maxOrderInr,
    codFeeInr,
    configuredFromEnv,
    confirmationOwner: "Store Owner (Admin via /store-desk/orders or /store-desk/payments)",
    policyNote,
  };
}

export function evaluateCodOrderValue(
  subtotalInr: number,
  policy: Pick<CodPolicyPublicStatus, "maxOrderInr" | "codFeeInr"> = getCodPolicy()
): { eligible: boolean; codFeeInr: number; reason?: string } {
  if (policy.maxOrderInr <= 0) {
    return {
      eligible: false,
      codFeeInr: 0,
      reason: "Cash on Delivery is currently disabled. Please choose online payment.",
    };
  }

  if (subtotalInr > policy.maxOrderInr) {
    return {
      eligible: false,
      codFeeInr: 0,
      reason: `Cash on Delivery is currently available for orders up to ₹${policy.maxOrderInr.toLocaleString("en-IN")}. Please choose online payment or reduce order value.`,
    };
  }

  return {
    eligible: true,
    codFeeInr: policy.codFeeInr,
  };
}
