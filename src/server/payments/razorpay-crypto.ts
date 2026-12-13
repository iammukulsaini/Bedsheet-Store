import crypto from "node:crypto";
import type { GatewayPaymentStatus } from "../../features/payments/transitions";

export type { GatewayPaymentStatus };

export type GatewayProviderId = "razorpay" | "phonepe";

export interface NormalizedGatewayEvent {
  provider: GatewayProviderId;
  externalEventId: string;
  eventType: string;
  targetStatus: GatewayPaymentStatus;
  gatewayOrderId: string | null;
  providerPaymentId: string | null;
  orderNumberHint: string | null;
  amountPaise: number | null;
  currency: string | null;
  methodDetail: string | null;
  failureReason: string | null;
  refundId: string | null;
  refundAmountPaise: number | null;
  payloadSummary: string;
}

export function timingSafeHexEqual(a: string, b: string): boolean {
  if (!/^[a-f0-9]+$/i.test(a) || !/^[a-f0-9]+$/i.test(b) || a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(Buffer.from(a.toLowerCase()), Buffer.from(b.toLowerCase()));
}

export function verifyRazorpayCheckoutSignatureWithSecret(params: {
  gatewayOrderId: string;
  gatewayPaymentId: string;
  signature: string;
  keySecret: string | undefined;
}): boolean {
  const secret = params.keySecret?.trim();
  if (!secret) return false;

  const expected = crypto
    .createHmac("sha256", secret)
    .update(`${params.gatewayOrderId}|${params.gatewayPaymentId}`)
    .digest("hex");

  return timingSafeHexEqual(expected, params.signature);
}

export function verifyRazorpayWebhookSignatureWithSecret(
  rawBody: string,
  signatureHeader: string | null,
  webhookSecretInput: string | undefined
): { ok: true } | { ok: false; reason: "unconfigured" | "invalid" } {
  const webhookSecret = webhookSecretInput?.trim();
  if (!webhookSecret) {
    return { ok: false, reason: "unconfigured" };
  }
  if (!signatureHeader) {
    return { ok: false, reason: "invalid" };
  }

  const expected = crypto
    .createHmac("sha256", webhookSecret)
    .update(rawBody)
    .digest("hex");

  return timingSafeHexEqual(expected, signatureHeader.trim())
    ? { ok: true }
    : { ok: false, reason: "invalid" };
}

export function mapRazorpayPaymentStatus(
  status?: string,
  refundStatus?: string | null
): GatewayPaymentStatus {
  if (refundStatus === "full" || status === "refunded") return "REFUNDED";
  if (refundStatus === "partial") return "REFUND_PENDING";
  if (status === "captured") return "PAID";
  if (status === "authorized") return "AUTHORIZED";
  if (status === "failed") return "FAILED";
  return "PENDING";
}

export function parseRazorpayWebhookPayload(
  rawBody: string,
  headerEventId: string | null
): NormalizedGatewayEvent | null {
  const parsed = JSON.parse(rawBody) as {
    event?: string;
    payload?: {
      payment?: {
        entity?: {
          id?: string;
          order_id?: string | null;
          amount?: number;
          currency?: string;
          method?: string;
          status?: string;
          error_description?: string | null;
          notes?: { orderNumber?: string };
        };
      };
      refund?: {
        entity?: {
          id?: string;
          payment_id?: string;
          amount?: number;
          status?: string;
        };
      };
      order?: {
        entity?: {
          id?: string;
          receipt?: string;
          amount?: number;
          currency?: string;
        };
      };
    };
  };

  const eventName = parsed.event;
  if (!eventName) return null;

  const paymentEntity = parsed.payload?.payment?.entity;
  const refundEntity = parsed.payload?.refund?.entity;
  const orderEntity = parsed.payload?.order?.entity;

  const fallbackDigest = crypto.createHash("sha256").update(rawBody).digest("hex").slice(0, 24);
  const externalEventId = headerEventId?.trim() || `rzp:${eventName}:${fallbackDigest}`;

  if (eventName === "payment.authorized" && paymentEntity?.id) {
    return {
      provider: "razorpay",
      externalEventId,
      eventType: eventName,
      targetStatus: "AUTHORIZED",
      gatewayOrderId: paymentEntity.order_id ?? null,
      providerPaymentId: paymentEntity.id,
      orderNumberHint: paymentEntity.notes?.orderNumber ?? null,
      amountPaise: paymentEntity.amount ?? null,
      currency: paymentEntity.currency ?? null,
      methodDetail: paymentEntity.method ?? null,
      failureReason: null,
      refundId: null,
      refundAmountPaise: null,
      payloadSummary: `Webhook ${eventName} (${paymentEntity.method ?? "online"})`,
    };
  }

  if ((eventName === "payment.captured" || eventName === "order.paid") && paymentEntity?.id) {
    return {
      provider: "razorpay",
      externalEventId,
      eventType: eventName,
      targetStatus: "PAID",
      gatewayOrderId: paymentEntity.order_id ?? orderEntity?.id ?? null,
      providerPaymentId: paymentEntity.id,
      orderNumberHint: paymentEntity.notes?.orderNumber ?? orderEntity?.receipt ?? null,
      amountPaise: paymentEntity.amount ?? orderEntity?.amount ?? null,
      currency: paymentEntity.currency ?? orderEntity?.currency ?? null,
      methodDetail: paymentEntity.method ?? null,
      failureReason: null,
      refundId: null,
      refundAmountPaise: null,
      payloadSummary: `Webhook ${eventName} (${paymentEntity.method ?? "online"})`,
    };
  }

  if (eventName === "payment.failed" && paymentEntity?.id) {
    return {
      provider: "razorpay",
      externalEventId,
      eventType: eventName,
      targetStatus: "FAILED",
      gatewayOrderId: paymentEntity.order_id ?? null,
      providerPaymentId: paymentEntity.id,
      orderNumberHint: paymentEntity.notes?.orderNumber ?? null,
      amountPaise: paymentEntity.amount ?? null,
      currency: paymentEntity.currency ?? null,
      methodDetail: paymentEntity.method ?? null,
      failureReason: paymentEntity.error_description ?? "Payment failed at gateway.",
      refundId: null,
      refundAmountPaise: null,
      payloadSummary: `Webhook ${eventName}: ${paymentEntity.error_description ?? "failed"}`,
    };
  }

  if (eventName === "refund.created" && refundEntity?.id) {
    return {
      provider: "razorpay",
      externalEventId,
      eventType: eventName,
      targetStatus: "REFUND_PENDING",
      gatewayOrderId: paymentEntity?.order_id ?? null,
      providerPaymentId: refundEntity.payment_id ?? paymentEntity?.id ?? null,
      orderNumberHint: paymentEntity?.notes?.orderNumber ?? null,
      amountPaise: null,
      currency: null,
      methodDetail: null,
      failureReason: null,
      refundId: refundEntity.id,
      refundAmountPaise: refundEntity.amount ?? null,
      payloadSummary: `Webhook ${eventName} (${refundEntity.id})`,
    };
  }

  if (eventName === "refund.processed" && refundEntity?.id) {
    return {
      provider: "razorpay",
      externalEventId,
      eventType: eventName,
      targetStatus: "REFUNDED",
      gatewayOrderId: paymentEntity?.order_id ?? null,
      providerPaymentId: refundEntity.payment_id ?? paymentEntity?.id ?? null,
      orderNumberHint: paymentEntity?.notes?.orderNumber ?? null,
      amountPaise: null,
      currency: null,
      methodDetail: null,
      failureReason: null,
      refundId: refundEntity.id,
      refundAmountPaise: refundEntity.amount ?? null,
      payloadSummary: `Webhook ${eventName} (${refundEntity.id})`,
    };
  }

  if (eventName === "payment.dispute.lost" && paymentEntity?.id) {
    return {
      provider: "razorpay",
      externalEventId,
      eventType: eventName,
      targetStatus: "REVERSED",
      gatewayOrderId: paymentEntity.order_id ?? null,
      providerPaymentId: paymentEntity.id,
      orderNumberHint: paymentEntity.notes?.orderNumber ?? null,
      amountPaise: paymentEntity.amount ?? null,
      currency: paymentEntity.currency ?? null,
      methodDetail: paymentEntity.method ?? null,
      failureReason: "Chargeback / dispute lost",
      refundId: null,
      refundAmountPaise: null,
      payloadSummary: `Webhook ${eventName}`,
    };
  }

  return null;
}
