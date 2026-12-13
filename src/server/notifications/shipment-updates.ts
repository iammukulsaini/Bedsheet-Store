import "server-only";
import type { ShipmentStatus } from "@/generated/prisma/enums";
import { SHIPMENT_STATUS_LABELS } from "@/features/shipping/constants";
import { enqueueAndSendNotification } from "@/server/notifications/outbox-service";

export interface ShipmentUpdateNotificationPayload {
  orderId?: string | null;
  orderNumber: string;
  customerEmail?: string | null;
  customerPhone?: string | null;
  shipmentStatus: ShipmentStatus;
  carrier: string | null;
  trackingNumber: string | null;
  eventId: string;
}

export interface ShipmentUpdateNotificationResult {
  status: "sent" | "failed" | "deduplicated";
  channel: string;
  deduplicationKey: string;
}

/**
 * Sends a deduplicated shipment/tracking notification via NotificationOutbox.
 * Only called after a real Shipment transition commits.
 */
export async function dispatchShipmentUpdateNotification(
  payload: ShipmentUpdateNotificationPayload
): Promise<ShipmentUpdateNotificationResult> {
  const deduplicationKey = `notify:shipment:${payload.orderNumber}:${payload.shipmentStatus}:${payload.eventId}`;
  const recipient = payload.customerEmail?.trim() || payload.customerPhone?.trim() || payload.orderNumber;
  const channel = payload.customerEmail?.trim() ? "EMAIL" : "SMS";
  const label = SHIPMENT_STATUS_LABELS[payload.shipmentStatus];
  const trackingLine = payload.trackingNumber
    ? ` Courier: ${payload.carrier || "Carrier"} (${payload.trackingNumber}).`
    : "";

  const result = await enqueueAndSendNotification({
    orderId: payload.orderId ?? null,
    channel,
    recipient,
    eventType: `shipment.${payload.shipmentStatus.toLowerCase()}`,
    idempotencyKey: deduplicationKey,
    subject: `Shipping update for ${payload.orderNumber}: ${label}`,
    body: `Order ${payload.orderNumber} shipment status is now "${label}".${trackingLine}`,
  });

  return {
    status: result.outcome,
    channel: result.outbox.channel,
    deduplicationKey,
  };
}
