export const DEFAULT_RETURN_WINDOW_DAYS = 7;

export type ReturnLifecycleStatus =
  | "REQUESTED"
  | "APPROVED"
  | "REJECTED"
  | "RECEIVED"
  | "COMPLETED"
  | "CANCELLED";

export type ReturnStockOutcomeValue = "PENDING" | "RESTOCK" | "DAMAGED" | "DISCARD";

export const ALLOWED_RETURN_TRANSITIONS: Record<
  ReturnLifecycleStatus,
  readonly ReturnLifecycleStatus[]
> = {
  REQUESTED: ["APPROVED", "REJECTED", "CANCELLED"],
  APPROVED: ["RECEIVED", "CANCELLED"],
  RECEIVED: ["COMPLETED", "CANCELLED"],
  REJECTED: [],
  COMPLETED: [],
  CANCELLED: [],
};

export function canTransitionReturnStatusPure(
  current: ReturnLifecycleStatus,
  next: ReturnLifecycleStatus
): boolean {
  if (current === next) return false;
  return ALLOWED_RETURN_TRANSITIONS[current].includes(next);
}

export function isWithinReturnWindow(
  deliveredAt: Date | string | null | undefined,
  now: Date = new Date(),
  windowDays: number = DEFAULT_RETURN_WINDOW_DAYS
): boolean {
  if (!deliveredAt) return false;
  const deliveredDate = typeof deliveredAt === "string" ? new Date(deliveredAt) : deliveredAt;
  if (Number.isNaN(deliveredDate.getTime())) return false;
  const diffMs = now.getTime() - deliveredDate.getTime();
  if (diffMs < 0) return false;
  return diffMs <= windowDays * 24 * 60 * 60 * 1000;
}

export function roundMoneyInr(value: number): number {
  return Math.round(value * 100) / 100;
}

export function validateRefundCapPure(input: {
  paymentMethod: "UPI" | "ONLINE" | "CASH_ON_DELIVERY";
  paymentStatus:
    | "PENDING"
    | "AUTHORIZED"
    | "PAID"
    | "FAILED"
    | "REFUND_PENDING"
    | "REFUNDED"
    | "REVERSED";
  paidAmountInr: number;
  alreadyRefundedInr: number;
  requestedRefundInr: number;
}): { ok: true; nextTotalRefundedInr: number; remainingAfterInr: number } | { ok: false; error: string } {
  const requested = roundMoneyInr(input.requestedRefundInr);
  if (!Number.isFinite(requested) || requested <= 0) {
    return { ok: false, error: "Refund amount must be greater than ₹0." };
  }

  if (input.paymentStatus === "PENDING" || input.paymentStatus === "FAILED") {
    return {
      ok: false,
      error:
        input.paymentMethod === "CASH_ON_DELIVERY"
          ? "COD payment was not collected yet (Unpaid); no cash refund applies."
          : "Cannot record a refund for an unpaid or failed payment.",
    };
  }

  if (input.paymentStatus === "AUTHORIZED") {
    return {
      ok: false,
      error: "Payment is only authorized, not settled as Paid yet.",
    };
  }

  const paidCap = roundMoneyInr(Math.max(0, input.paidAmountInr));
  const already = roundMoneyInr(Math.max(0, input.alreadyRefundedInr));
  const remaining = roundMoneyInr(paidCap - already);

  if (remaining <= 0) {
    return { ok: false, error: "This order payment has already been fully refunded." };
  }

  if (requested > remaining) {
    return {
      ok: false,
      error: `Refund ₹${requested.toLocaleString("en-IN")} exceeds remaining refundable amount ₹${remaining.toLocaleString("en-IN")}.`,
    };
  }

  const nextTotal = roundMoneyInr(already + requested);
  return {
    ok: true,
    nextTotalRefundedInr: nextTotal,
    remainingAfterInr: roundMoneyInr(paidCap - nextTotal),
  };
}

export function evaluateReturnRestockPure(input: {
  nextStatus: ReturnLifecycleStatus;
  stockOutcome: ReturnStockOutcomeValue;
  alreadyRestockedAt: Date | string | null;
}): "skip" | "already_restocked" | "restock_now" {
  if (input.stockOutcome !== "RESTOCK") {
    return "skip";
  }
  if (input.nextStatus !== "RECEIVED" && input.nextStatus !== "COMPLETED") {
    return "skip";
  }
  if (input.alreadyRestockedAt !== null && input.alreadyRestockedAt !== undefined) {
    return "already_restocked";
  }
  return "restock_now";
}

export interface PackingMetricsSummary {
  shippedCountInRange: number;
  medianPackingHours: number | null;
  within24hCount: number;
}

export function computePackingMetricsPure(
  samples: readonly {
    createdAt: Date | string;
    shippedAt: Date | string | null | undefined;
  }[]
): PackingMetricsSummary {
  const durationsHours: number[] = [];
  let within24hCount = 0;

  for (const sample of samples) {
    if (!sample.shippedAt) continue;
    const createdMs =
      typeof sample.createdAt === "string"
        ? new Date(sample.createdAt).getTime()
        : sample.createdAt.getTime();
    const shippedMs =
      typeof sample.shippedAt === "string"
        ? new Date(sample.shippedAt).getTime()
        : sample.shippedAt.getTime();

    if (!Number.isFinite(createdMs) || !Number.isFinite(shippedMs) || shippedMs < createdMs) {
      continue;
    }

    const hours = (shippedMs - createdMs) / (1000 * 60 * 60);
    durationsHours.push(hours);
    if (hours <= 24) {
      within24hCount += 1;
    }
  }

  if (durationsHours.length === 0) {
    return {
      shippedCountInRange: 0,
      medianPackingHours: null,
      within24hCount: 0,
    };
  }

  durationsHours.sort((a, b) => a - b);
  const mid = Math.floor(durationsHours.length / 2);
  const rawMedian =
    durationsHours.length % 2 === 1
      ? durationsHours[mid]
      : (durationsHours[mid - 1] + durationsHours[mid]) / 2;

  return {
    shippedCountInRange: durationsHours.length,
    medianPackingHours: Math.round(rawMedian * 10) / 10,
    within24hCount,
  };
}

export interface RepeatBuyerMetricsSummary {
  activeCustomerCount: number;
  repeatCustomerCount: number;
  repeatOrderRatePct: number;
}

export function computeRepeatBuyerMetricsPure(
  orderCountsByCustomer: readonly number[]
): RepeatBuyerMetricsSummary {
  let activeCustomerCount = 0;
  let repeatCustomerCount = 0;

  for (const count of orderCountsByCustomer) {
    if (count <= 0) continue;
    activeCustomerCount += 1;
    if (count >= 2) {
      repeatCustomerCount += 1;
    }
  }

  return {
    activeCustomerCount,
    repeatCustomerCount,
    repeatOrderRatePct:
      activeCustomerCount > 0
        ? Math.round((repeatCustomerCount / activeCustomerCount) * 1000) / 10
        : 0,
  };
}
