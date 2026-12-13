import "server-only";

import { enqueueAndSendNotification } from "@/server/notifications/outbox-service";

export interface OrderConfirmationPayload {
  orderId?: string | null;
  orderNumber: string;
  customerEmail: string | null;
  customerPhone: string;
  totalInr: number;
}

export interface OrderConfirmationDispatchResult {
  status: "sent" | "failed" | "deduplicated";
  channel: string;
  note: string;
}

/**
 * Customer notification dispatch on order creation or status updates.
 * Uses NotificationOutbox idempotency keys and MockNotificationProvider until
 * live Email/SMS/WhatsApp providers are selected.
 */
export async function dispatchOrderConfirmation(
  payload: OrderConfirmationPayload
): Promise<OrderConfirmationDispatchResult> {
  const recipient = payload.customerEmail?.trim() || payload.customerPhone;
  const channel = payload.customerEmail?.trim() ? "EMAIL" : "SMS";
  const result = await enqueueAndSendNotification({
    orderId: payload.orderId ?? null,
    channel,
    recipient,
    eventType: "order.created",
    idempotencyKey: `notify:order.created:${payload.orderNumber}`,
    subject: `Order ${payload.orderNumber} recorded`,
    body: `Thank you for your order ${payload.orderNumber} totaling INR ${payload.totalInr.toFixed(2)}. Track status anytime on /track-order.`,
  });

  return {
    status: result.outcome,
    channel: result.outbox.channel,
    note: `Outbox ${result.outbox.id} (${result.outcome}) via ${result.outbox.provider}.`,
  };
}

export async function dispatchOrderStatusNotification(input: {
  orderId: string;
  orderNumber: string;
  customerEmail: string | null;
  customerPhone: string;
  nextStatus: string;
  reason?: string | null;
}): Promise<void> {
  const recipient = input.customerEmail?.trim() || input.customerPhone;
  const channel = input.customerEmail?.trim() ? "EMAIL" : "SMS";
  const suffix = input.reason?.trim() ? ` Reason: ${input.reason.trim()}` : "";

  await enqueueAndSendNotification({
    orderId: input.orderId,
    channel,
    recipient,
    eventType: `order.status.${input.nextStatus.toLowerCase()}`,
    idempotencyKey: `notify:order.status:${input.orderNumber}:${input.nextStatus}`,
    subject: `Order ${input.orderNumber} update: ${input.nextStatus}`,
    body: `Your order ${input.orderNumber} is now ${input.nextStatus}.${suffix}`,
  });
}
