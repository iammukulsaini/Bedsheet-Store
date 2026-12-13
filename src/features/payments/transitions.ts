export type GatewayPaymentStatus =
  | "PENDING"
  | "AUTHORIZED"
  | "PAID"
  | "FAILED"
  | "REFUND_PENDING"
  | "REFUNDED"
  | "REVERSED";

const ALLOWED_TRANSITIONS: Record<GatewayPaymentStatus, readonly GatewayPaymentStatus[]> = {
  PENDING: ["AUTHORIZED", "PAID", "FAILED"],
  AUTHORIZED: ["PAID", "FAILED"],
  FAILED: ["AUTHORIZED", "PAID"],
  PAID: ["REFUND_PENDING", "REFUNDED", "REVERSED"],
  REFUND_PENDING: ["REFUNDED", "REVERSED"],
  REFUNDED: [],
  REVERSED: [],
};

export function canTransitionPaymentStatusPure(
  current: GatewayPaymentStatus,
  next: GatewayPaymentStatus
): boolean {
  if (current === next) return false;
  return ALLOWED_TRANSITIONS[current].includes(next);
}
