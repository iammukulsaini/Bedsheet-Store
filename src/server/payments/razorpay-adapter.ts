import "server-only";

import type { RazorpayPublicStatus } from "@/features/payments/types";
import {
  mapRazorpayPaymentStatus,
  parseRazorpayWebhookPayload,
  verifyRazorpayCheckoutSignatureWithSecret,
  verifyRazorpayWebhookSignatureWithSecret,
  type NormalizedGatewayEvent,
} from "@/server/payments/razorpay-crypto";

export { parseRazorpayWebhookPayload, type NormalizedGatewayEvent };

export interface CreateGatewayOrderInput {
  amountInr: number;
  currency: "INR";
  orderNumber: string;
}

export interface GatewayOrderResult {
  provider: "razorpay";
  gatewayOrderId: string;
  amountPaise: number;
  currency: "INR";
  publicKeyId: string;
}

interface RazorpayConfig {
  keyId: string;
  keySecret: string;
}

function readRazorpayConfig(): RazorpayConfig | null {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim();
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();

  if (!keyId || !keySecret) {
    return null;
  }

  return { keyId, keySecret };
}

export function getRazorpayPublicStatus(): RazorpayPublicStatus {
  const missing: string[] = [];
  if (!process.env.RAZORPAY_KEY_ID?.trim()) missing.push("RAZORPAY_KEY_ID");
  if (!process.env.RAZORPAY_KEY_SECRET?.trim()) missing.push("RAZORPAY_KEY_SECRET");
  if (!process.env.RAZORPAY_WEBHOOK_SECRET?.trim()) missing.push("RAZORPAY_WEBHOOK_SECRET");

  const keyId = process.env.RAZORPAY_KEY_ID?.trim() || null;
  const configured = missing.length === 0;

  return {
    configured,
    publicKeyId: configured ? keyId : null,
    missingEnvVars: missing,
  };
}

export async function createRazorpayOrder(
  input: CreateGatewayOrderInput
): Promise<GatewayOrderResult> {
  const config = readRazorpayConfig();
  if (!config) {
    throw new Error(
      "Online payment gateway is not configured. Add RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, and RAZORPAY_WEBHOOK_SECRET to .env."
    );
  }

  const amountPaise = Math.round(input.amountInr * 100);
  const authHeader = Buffer.from(`${config.keyId}:${config.keySecret}`).toString("base64");

  const response = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: {
      Authorization: `Basic ${authHeader}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      amount: amountPaise,
      currency: input.currency,
      receipt: input.orderNumber,
      notes: {
        orderNumber: input.orderNumber,
      },
    }),
  });

  if (!response.ok) {
    throw new Error(`Payment gateway order creation failed (${response.status}).`);
  }

  const data = (await response.json()) as {
    id?: string;
    amount?: number;
  };

  if (!data.id) {
    throw new Error("Payment gateway returned an invalid order payload.");
  }

  return {
    provider: "razorpay",
    gatewayOrderId: data.id,
    amountPaise: data.amount ?? amountPaise,
    currency: "INR",
    publicKeyId: config.keyId,
  };
}

export function verifyRazorpayCheckoutSignature(params: {
  gatewayOrderId: string;
  gatewayPaymentId: string;
  signature: string;
}): boolean {
  return verifyRazorpayCheckoutSignatureWithSecret({
    ...params,
    keySecret: process.env.RAZORPAY_KEY_SECRET,
  });
}

export function verifyRazorpayWebhookSignature(
  rawBody: string,
  signatureHeader: string | null
): { ok: true } | { ok: false; reason: "unconfigured" | "invalid" } {
  return verifyRazorpayWebhookSignatureWithSecret(
    rawBody,
    signatureHeader,
    process.env.RAZORPAY_WEBHOOK_SECRET
  );
}

export async function fetchRazorpayPaymentNormalized(
  gatewayPaymentId: string,
  orderNumberHint: string
): Promise<NormalizedGatewayEvent> {
  const config = readRazorpayConfig();
  if (!config) {
    throw new Error("Online payment gateway credentials are not configured.");
  }

  const authHeader = Buffer.from(`${config.keyId}:${config.keySecret}`).toString("base64");
  const response = await fetch(
    `https://api.razorpay.com/v1/payments/${encodeURIComponent(gatewayPaymentId)}`,
    {
      method: "GET",
      headers: {
        Authorization: `Basic ${authHeader}`,
      },
    }
  );

  if (!response.ok) {
    throw new Error(`Unable to verify payment status from gateway (${response.status}).`);
  }

  const payment = (await response.json()) as {
    id?: string;
    order_id?: string | null;
    status?: string;
    amount?: number;
    currency?: string;
    method?: string;
    error_description?: string | null;
    amount_refunded?: number;
    refund_status?: string | null;
  };

  const targetStatus = mapRazorpayPaymentStatus(payment.status, payment.refund_status);
  const eventType = `api.fetch.${payment.status ?? "unknown"}`;

  return {
    provider: "razorpay",
    externalEventId: `fetch:${gatewayPaymentId}:${payment.status ?? "unknown"}:${payment.amount_refunded ?? 0}`,
    eventType,
    targetStatus,
    gatewayOrderId: payment.order_id ?? null,
    providerPaymentId: payment.id ?? gatewayPaymentId,
    orderNumberHint,
    amountPaise: typeof payment.amount === "number" ? payment.amount : null,
    currency: payment.currency ?? null,
    methodDetail: payment.method ?? null,
    failureReason: payment.error_description ?? null,
    refundId: null,
    refundAmountPaise:
      typeof payment.amount_refunded === "number" && payment.amount_refunded > 0
        ? payment.amount_refunded
        : null,
    payloadSummary: `Server status check: ${payment.status ?? "unknown"} via ${payment.method ?? "online"}`,
  };
}
