import type { PaymentStatus } from "@/generated/prisma/enums";
import { validateDeliveryPincode } from "@/features/orders/constants";
import {
  DEFAULT_COD_MAX_ORDER_INR,
  evaluateCodOrderValue,
  getCodPolicy,
} from "@/features/payments/cod-policy";
import { canTransitionPaymentStatusPure } from "@/features/payments/transitions";

export { DEFAULT_COD_MAX_ORDER_INR, getCodPolicy };

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  PENDING: "Pending",
  AUTHORIZED: "Authorized",
  PAID: "Paid",
  FAILED: "Failed",
  REFUND_PENDING: "Refund pending",
  REFUNDED: "Refunded",
  REVERSED: "Reversed",
};

export function validateCodEligibility(
  subtotalInr: number,
  pincode: string
): { eligible: boolean; codFeeInr: number; reason?: string } {
  const pinCheck = validateDeliveryPincode(pincode);
  if (!pinCheck.valid) {
    return {
      eligible: false,
      codFeeInr: 0,
      reason: pinCheck.reason ?? "Enter a valid Indian PIN code for COD.",
    };
  }

  return evaluateCodOrderValue(subtotalInr, getCodPolicy());
}

export function canTransitionPaymentStatus(
  current: PaymentStatus,
  next: PaymentStatus
): boolean {
  return canTransitionPaymentStatusPure(current, next);
}
