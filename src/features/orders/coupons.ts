import { z } from "zod";

export type CouponDiscountType = "FLAT" | "PERCENT";

export interface CouponRuleRecord {
  code: string;
  type: CouponDiscountType;
  value: number;
  minOrderInr: number;
  maxDiscountInr: number | null;
  maxUses: number | null;
  usedCount: number;
  startsAt: Date | string | null;
  expiresAt: Date | string | null;
  isActive: boolean;
}

export function normalizeCouponCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, "");
}

export function roundMoneyInr(value: number): number {
  return Math.round(value * 100) / 100;
}

function toTimestamp(raw: Date | string | null | undefined): number | null {
  if (!raw) return null;
  const ms = typeof raw === "string" ? new Date(raw).getTime() : raw.getTime();
  return Number.isFinite(ms) ? ms : null;
}

export function evaluateCouponDiscountPure(
  coupon: CouponRuleRecord,
  subtotalInr: number,
  now: Date = new Date()
): { ok: true; code: string; discountInr: number } | { ok: false; error: string } {
  if (!coupon.isActive) {
    return { ok: false, error: `Coupon ${coupon.code} is currently paused or inactive.` };
  }

  const nowMs = now.getTime();
  const startsMs = toTimestamp(coupon.startsAt);
  if (startsMs !== null && nowMs < startsMs) {
    return { ok: false, error: `Coupon ${coupon.code} is not active yet.` };
  }

  const expiresMs = toTimestamp(coupon.expiresAt);
  if (expiresMs !== null && nowMs > expiresMs) {
    return { ok: false, error: `Coupon ${coupon.code} has expired.` };
  }

  if (coupon.maxUses !== null && coupon.usedCount >= coupon.maxUses) {
    return { ok: false, error: `Coupon ${coupon.code} has reached its redemption limit.` };
  }

  const safeSubtotal = roundMoneyInr(Math.max(0, subtotalInr));
  if (safeSubtotal <= 0) {
    return { ok: false, error: "Add items to your cart before applying a coupon." };
  }

  if (safeSubtotal < coupon.minOrderInr) {
    return {
      ok: false,
      error: `Minimum item subtotal of ₹${coupon.minOrderInr.toLocaleString("en-IN")} is required for ${coupon.code}.`,
    };
  }

  let discount = 0;
  if (coupon.type === "FLAT") {
    discount = Math.max(0, coupon.value);
  } else {
    const pct = Math.min(100, Math.max(0, coupon.value));
    discount = roundMoneyInr((safeSubtotal * pct) / 100);
    if (coupon.maxDiscountInr !== null && coupon.maxDiscountInr > 0) {
      discount = Math.min(discount, coupon.maxDiscountInr);
    }
  }

  discount = roundMoneyInr(Math.min(safeSubtotal, Math.max(0, discount)));

  return {
    ok: true,
    code: coupon.code,
    discountInr: discount,
  };
}

export const createCouponSchema = z
  .object({
    code: z
      .string()
      .trim()
      .transform(normalizeCouponCode)
      .refine(
        (val) => /^[A-Z0-9_-]{3,24}$/.test(val),
        "Code must be 3–24 uppercase letters, numbers, dashes, or underscores."
      ),
    type: z.enum(["FLAT", "PERCENT"]),
    value: z.coerce
      .number({ error: "Enter a whole number value." })
      .int("Discount value must be a whole number.")
      .min(1, "Discount value must be at least 1."),
    minOrderInr: z.coerce
      .number()
      .int()
      .min(0, "Minimum order cannot be negative.")
      .max(500000)
      .default(0),
    maxDiscountInr: z.coerce.number().int().min(1).max(500000).optional().nullable(),
    maxUses: z.coerce.number().int().min(1).max(1000000).optional().nullable(),
    expiresAt: z.string().trim().optional().or(z.literal("")),
    description: z.string().trim().max(200).optional().or(z.literal("")),
  })
  .superRefine((data, ctx) => {
    if (data.type === "PERCENT" && data.value > 90) {
      ctx.addIssue({
        code: "custom",
        path: ["value"],
        message: "Percentage discount is capped at 90% to protect pricing.",
      });
    }
    if (data.type === "FLAT" && data.value > 100000) {
      ctx.addIssue({
        code: "custom",
        path: ["value"],
        message: "Flat discount cannot exceed ₹1,00,000.",
      });
    }
  });

export const toggleCouponSchema = z.object({
  couponId: z.string().trim().min(1),
  isActive: z.boolean(),
});

export interface CouponAdminDTO {
  id: string;
  code: string;
  description: string | null;
  type: CouponDiscountType;
  value: number;
  minOrderInr: number;
  maxDiscountInr: number | null;
  maxUses: number | null;
  usedCount: number;
  attributedOrders: number;
  attributedRevenueInr: number;
  startsAt: string | null;
  expiresAt: string | null;
  isActive: boolean;
  createdAt: string;
}
