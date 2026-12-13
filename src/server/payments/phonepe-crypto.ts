import crypto from "node:crypto";
import type { GatewayPaymentStatus } from "../../features/payments/transitions";
import type { NormalizedGatewayEvent } from "./razorpay-crypto.ts";
import { timingSafeHexEqual } from "./razorpay-crypto.ts";

/**
 * Verifies PhonePe Standard Checkout v2 webhook Authorization header.
 * PhonePe computes lowercase hex SHA-256 of `<username>:<password>` (or accepts
 * optional `Basic ` prefix normalization if stripped). Fails closed when unset.
 */
export function verifyPhonePeWebhookAuthorization(
  authorizationHeader: string | null,
  configuredUsername: string | undefined,
  configuredPassword: string | undefined
): { ok: true } | { ok: false; reason: "unconfigured" | "invalid" } {
  const user = configuredUsername?.trim();
  const pass = configuredPassword?.trim();
  if (!user || !pass) {
    return { ok: false, reason: "unconfigured" };
  }

  if (!authorizationHeader) {
    return { ok: false, reason: "invalid" };
  }

  const candidate = authorizationHeader.trim().replace(/^SHA256\s+/i, "");
  const expectedHex = crypto
    .createHash("sha256")
    .update(`${user}:${pass}`)
    .digest("hex");

  return timingSafeHexEqual(expectedHex, candidate)
    ? { ok: true }
    : { ok: false, reason: "invalid" };
}

export function mapPhonePeOrderState(state?: string): GatewayPaymentStatus {
  const normalized = state?.trim().toUpperCase();
  if (normalized === "COMPLETED") return "PAID";
  if (normalized === "FAILED") return "FAILED";
  return "PENDING";
}

export function mapPhonePeRefundState(state?: string): GatewayPaymentStatus {
  const normalized = state?.trim().toUpperCase();
  if (normalized === "COMPLETED") return "REFUNDED";
  if (normalized === "PENDING" || normalized === "CONFIRMED") return "REFUND_PENDING";
  return "PAID";
}

export interface PhonePePaymentAttemptDetail {
  transactionId?: string;
  paymentMode?: string;
  state?: string;
  amount?: number;
  errorCode?: string;
  detailedErrorCode?: string;
}

export interface PhonePeStatusResponsePayload {
  orderId?: string;
  merchantOrderId?: string;
  state?: string;
  amount?: number;
  errorCode?: string;
  detailedErrorCode?: string;
  paymentDetails?: PhonePePaymentAttemptDetail[];
}

export function normalizePhonePeOrderStatus(
  data: PhonePeStatusResponsePayload,
  fallbackOrderNumber: string,
  sourceTag = "status"
): NormalizedGatewayEvent {
  const targetStatus = mapPhonePeOrderState(data.state);
  const attempts = data.paymentDetails ?? [];
  const preferredAttempt =
    attempts.find((a) => a.state?.toUpperCase() === "COMPLETED") ??
    attempts[attempts.length - 1];

  const orderNumber = data.merchantOrderId?.trim() || fallbackOrderNumber;
  const transactionId = preferredAttempt?.transactionId?.trim() || null;
  const paymentMode = preferredAttempt?.paymentMode?.trim()?.toLowerCase() || null;
  const failureReason =
    targetStatus === "FAILED"
      ? data.detailedErrorCode ||
        data.errorCode ||
        preferredAttempt?.detailedErrorCode ||
        preferredAttempt?.errorCode ||
        "PhonePe payment failed."
      : null;

  return {
    provider: "phonepe",
    externalEventId: `phonepe:${sourceTag}:${orderNumber}:${data.state ?? "UNKNOWN"}:${transactionId ?? "none"}`,
    eventType: `phonepe.${sourceTag}.${(data.state ?? "unknown").toLowerCase()}`,
    targetStatus,
    gatewayOrderId: data.orderId?.trim() || orderNumber,
    providerPaymentId: transactionId,
    orderNumberHint: orderNumber,
    amountPaise: typeof data.amount === "number" ? data.amount : null,
    currency: "INR",
    methodDetail: paymentMode,
    failureReason,
    refundId: null,
    refundAmountPaise: null,
    payloadSummary: `PhonePe ${sourceTag}: ${data.state ?? "UNKNOWN"}${paymentMode ? ` via ${paymentMode}` : ""}`,
  };
}

export function parsePhonePeWebhookPayload(rawBody: string): NormalizedGatewayEvent | null {
  const parsed = JSON.parse(rawBody) as {
    event?: string;
    payload?: {
      orderId?: string;
      merchantOrderId?: string;
      originalMerchantOrderId?: string;
      merchantRefundId?: string;
      refundId?: string;
      state?: string;
      amount?: number;
      errorCode?: string;
      detailedErrorCode?: string;
      paymentDetails?: PhonePePaymentAttemptDetail[];
    };
  };

  const eventName = parsed.event?.trim();
  const payload = parsed.payload;
  if (!eventName || !payload) return null;

  const fallbackDigest = crypto.createHash("sha256").update(rawBody).digest("hex").slice(0, 24);

  if (
    eventName === "checkout.order.completed" ||
    eventName === "checkout.order.failed"
  ) {
    const orderNumber = payload.merchantOrderId?.trim() || null;
    const attempts = payload.paymentDetails ?? [];
    const preferredAttempt =
      attempts.find((a) => a.state?.toUpperCase() === "COMPLETED") ??
      attempts[attempts.length - 1];
    const targetStatus =
      eventName === "checkout.order.completed"
        ? "PAID"
        : mapPhonePeOrderState(payload.state ?? "FAILED");

    return {
      provider: "phonepe",
      externalEventId: `phonepe:wh:${eventName}:${orderNumber ?? fallbackDigest}:${preferredAttempt?.transactionId ?? fallbackDigest}`,
      eventType: eventName,
      targetStatus,
      gatewayOrderId: payload.orderId?.trim() || orderNumber,
      providerPaymentId: preferredAttempt?.transactionId?.trim() || null,
      orderNumberHint: orderNumber,
      amountPaise: typeof payload.amount === "number" ? payload.amount : null,
      currency: "INR",
      methodDetail: preferredAttempt?.paymentMode?.trim()?.toLowerCase() || null,
      failureReason:
        targetStatus === "FAILED"
          ? payload.detailedErrorCode || payload.errorCode || "PhonePe payment failed."
          : null,
      refundId: null,
      refundAmountPaise: null,
      payloadSummary: `PhonePe webhook ${eventName} (${payload.state ?? "unknown"})`,
    };
  }

  if (eventName === "pg.refund.completed" || eventName === "pg.refund.accepted") {
    const refundState =
      eventName === "pg.refund.completed"
        ? "REFUNDED"
        : mapPhonePeRefundState(payload.state ?? "PENDING");
    const refundId =
      payload.refundId?.trim() || payload.merchantRefundId?.trim() || fallbackDigest;
    const orderHint =
      payload.originalMerchantOrderId?.trim() || payload.merchantOrderId?.trim() || null;

    return {
      provider: "phonepe",
      externalEventId: `phonepe:wh:${eventName}:${refundId}:${fallbackDigest}`,
      eventType: eventName,
      targetStatus: refundState,
      gatewayOrderId: payload.orderId?.trim() || null,
      providerPaymentId: null,
      orderNumberHint: orderHint,
      amountPaise: null,
      currency: "INR",
      methodDetail: null,
      failureReason: null,
      refundId,
      refundAmountPaise: typeof payload.amount === "number" ? payload.amount : null,
      payloadSummary: `PhonePe webhook ${eventName} (${refundId})`,
    };
  }

  if (eventName === "pg.refund.failed") {
    const refundId =
      payload.refundId?.trim() || payload.merchantRefundId?.trim() || fallbackDigest;
    return {
      provider: "phonepe",
      externalEventId: `phonepe:wh:${eventName}:${refundId}:${fallbackDigest}`,
      eventType: eventName,
      targetStatus: "PAID",
      gatewayOrderId: payload.orderId?.trim() || null,
      providerPaymentId: null,
      orderNumberHint:
        payload.originalMerchantOrderId?.trim() || payload.merchantOrderId?.trim() || null,
      amountPaise: null,
      currency: "INR",
      methodDetail: null,
      failureReason: payload.detailedErrorCode || payload.errorCode || "Refund failed at PhonePe.",
      refundId,
      refundAmountPaise: null,
      payloadSummary: `PhonePe webhook ${eventName} (${refundId})`,
    };
  }

  return null;
}
