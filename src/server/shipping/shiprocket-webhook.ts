import crypto from "node:crypto";
import type {
  NormalizedShipmentStatus,
  NormalizedShippingWebhookEvent,
} from "./shipping-provider";

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Verifies Shiprocket's `x-api-key` webhook header against the configured secret.
 * Fails closed when `SHIPROCKET_WEBHOOK_SECRET` is unset.
 */
export function verifyShiprocketWebhookApiKey(
  headerValue: string | null,
  configuredSecret: string | undefined
): { ok: true } | { ok: false; reason: "unconfigured" | "invalid" } {
  const secret = configuredSecret?.trim();
  if (!secret) {
    return { ok: false, reason: "unconfigured" };
  }
  if (!headerValue?.trim()) {
    return { ok: false, reason: "invalid" };
  }
  return timingSafeStringEqual(headerValue.trim(), secret)
    ? { ok: true }
    : { ok: false, reason: "invalid" };
}

export function mapShiprocketStatusToNormalized(
  rawStatus?: string | number | null
): NormalizedShipmentStatus {
  const label = String(rawStatus ?? "").trim().toUpperCase();

  if (label.includes("DELIVERED") && !label.includes("UNDELIVERED") && !label.includes("RTO")) {
    return "DELIVERED";
  }
  if (label.includes("RTO") || label.includes("RETURN")) {
    return "RETURNED";
  }
  if (
    label.includes("UNDELIVERED") ||
    label.includes("EXCEPTION") ||
    label.includes("CANCELLED") ||
    label.includes("LOST") ||
    label.includes("DAMAGED") ||
    label.includes("FAILED")
  ) {
    return "EXCEPTION";
  }
  if (label.includes("PICKED UP") || label === "PICKUP SCHEDULED" || label === "SHIPPED") {
    return "PICKED_UP";
  }
  if (label.includes("OUT FOR DELIVERY") || label === "OFD") {
    return "OUT_FOR_DELIVERY";
  }
  if (
    label.includes("IN TRANSIT") ||
    label.includes("REACHED") ||
    label.includes("DISPATCHED")
  ) {
    return "IN_TRANSIT";
  }
  return "PENDING";
}

export function parseShiprocketWebhookPayload(
  rawBody: string
): NormalizedShippingWebhookEvent | null {
  const parsed = JSON.parse(rawBody) as {
    awb?: string;
    order_id?: string | number;
    sr_order_id?: string | number;
    current_status?: string;
    shipment_status?: string;
    courier_name?: string;
    etd?: string;
    current_timestamp?: string;
    tracking_url?: string;
  };

  const rawStatus = parsed.current_status?.trim() || parsed.shipment_status?.trim();
  if (!rawStatus) {
    return null;
  }

  const awbCode = parsed.awb?.trim() || null;
  const orderHint =
    parsed.order_id !== undefined && parsed.order_id !== null
      ? String(parsed.order_id).trim()
      : null;
  const normalizedStatus = mapShiprocketStatusToNormalized(rawStatus);
  const occurredAtIso = parsed.current_timestamp?.trim() || null;
  const digest = crypto.createHash("sha256").update(rawBody).digest("hex").slice(0, 20);
  const externalEventId = `sr:wh:${awbCode ?? orderHint ?? "unknown"}:${normalizedStatus}:${occurredAtIso ?? digest}`;

  return {
    provider: "shiprocket",
    externalEventId,
    awbCode,
    orderNumberHint: orderHint,
    normalizedStatus,
    rawStatusLabel: rawStatus,
    courierName: parsed.courier_name?.trim() || null,
    trackingUrl: parsed.tracking_url?.trim() || null,
    occurredAtIso,
    summary: `Shiprocket update: ${rawStatus} (${normalizedStatus})`,
  };
}
