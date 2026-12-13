import "server-only";

import { Prisma } from "@/generated/prisma/client";
import type { NotificationChannel } from "@/generated/prisma/enums";
import { maskEmail, maskPhone } from "@/features/operations/pii";
import type { NotificationOutboxDTO } from "@/features/operations/types";
import { prisma } from "@/lib/prisma";
import { recordAuditLogTx } from "@/server/operations/audit-service";
import { getNotificationProvider } from "@/server/notifications/notification-provider";

export interface EnqueueNotificationInput {
  orderId?: string | null;
  channel?: NotificationChannel;
  recipient: string;
  eventType: string;
  idempotencyKey: string;
  subject: string;
  body: string;
}

function maskRecipientForDisplay(recipient: string, channel: NotificationChannel): string {
  const clean = recipient.trim();
  if (!clean) return "••••";
  if (clean.includes("@") || channel === "EMAIL") {
    return maskEmail(clean) ?? "•••";
  }
  return maskPhone(clean);
}

function serializeOutbox(
  row: Prisma.NotificationOutboxGetPayload<{
    include: { order: { select: { orderNumber: true } } };
  }>
): NotificationOutboxDTO {
  return {
    id: row.id,
    orderId: row.orderId,
    orderNumber: row.order?.orderNumber ?? null,
    provider: row.provider,
    channel: row.channel,
    recipientMasked: maskRecipientForDisplay(row.recipient, row.channel),
    eventType: row.eventType,
    idempotencyKey: row.idempotencyKey,
    subject: row.subject,
    body: row.body,
    status: row.status,
    attempts: row.attempts,
    lastError: row.lastError,
    sentAt: row.sentAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Records a message in `NotificationOutbox` guarded by `@unique idempotencyKey`
 * and attempts delivery via the configured `NotificationProvider`.
 * Delivery failures mark the outbox row FAILED without throwing or mutating order/payment truth.
 */
export async function enqueueAndSendNotification(
  input: EnqueueNotificationInput
): Promise<{
  outcome: "sent" | "failed" | "deduplicated";
  outbox: NotificationOutboxDTO;
}> {
  const provider = getNotificationProvider();
  const channel: NotificationChannel = input.channel ?? "CONSOLE";

  let row;
  try {
    row = await prisma.notificationOutbox.create({
      data: {
        orderId: input.orderId ?? null,
        provider: provider.providerId,
        channel,
        recipient: input.recipient.trim() || "guest",
        eventType: input.eventType,
        idempotencyKey: input.idempotencyKey,
        subject: input.subject,
        body: input.body,
        status: "QUEUED",
      },
      include: { order: { select: { orderNumber: true } } },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const existing = await prisma.notificationOutbox.findUniqueOrThrow({
        where: { idempotencyKey: input.idempotencyKey },
        include: { order: { select: { orderNumber: true } } },
      });
      return { outcome: "deduplicated", outbox: serializeOutbox(existing) };
    }
    throw error;
  }

  let result;
  try {
    result = await provider.send({
      channel: row.channel,
      recipientMasked: maskRecipientForDisplay(row.recipient, row.channel),
      subject: row.subject,
      body: row.body,
      idempotencyKey: row.idempotencyKey,
    });
  } catch (error) {
    result = {
      ok: false as const,
      providerId: provider.providerId,
      retryable: true,
      error: error instanceof Error ? error.message : "Notification send threw an unexpected error.",
    };
  }

  const updated = await prisma.notificationOutbox.update({
    where: { id: row.id },
    data: {
      attempts: { increment: 1 },
      status: result.ok ? "SENT" : "FAILED",
      sentAt: result.ok ? new Date() : null,
      lastError: result.ok ? null : result.error,
    },
    include: { order: { select: { orderNumber: true } } },
  });

  return {
    outcome: result.ok ? "sent" : "failed",
    outbox: serializeOutbox(updated),
  };
}

export async function retryNotificationOutbox(
  outboxId: string,
  actorEmail: string
): Promise<{
  outcome: "sent" | "failed" | "already_sent";
  outbox: NotificationOutboxDTO;
}> {
  const existing = await prisma.notificationOutbox.findUnique({
    where: { id: outboxId },
    include: { order: { select: { orderNumber: true } } },
  });

  if (!existing) {
    throw new Error("Outbox message not found.");
  }

  if (existing.status === "SENT") {
    return { outcome: "already_sent", outbox: serializeOutbox(existing) };
  }

  const provider = getNotificationProvider();
  let result;
  try {
    result = await provider.send({
      channel: existing.channel,
      recipientMasked: maskRecipientForDisplay(existing.recipient, existing.channel),
      subject: existing.subject,
      body: existing.body,
      idempotencyKey: existing.idempotencyKey,
    });
  } catch (error) {
    result = {
      ok: false as const,
      providerId: provider.providerId,
      retryable: true,
      error: error instanceof Error ? error.message : "Notification retry failed.",
    };
  }

  const updated = await prisma.$transaction(async (tx) => {
    const nextRow = await tx.notificationOutbox.update({
      where: { id: existing.id },
      data: {
        provider: provider.providerId,
        attempts: { increment: 1 },
        status: result.ok ? "SENT" : "FAILED",
        sentAt: result.ok ? new Date() : existing.sentAt,
        lastError: result.ok ? null : result.error,
      },
      include: { order: { select: { orderNumber: true } } },
    });

    await recordAuditLogTx(tx, {
      actor: actorEmail,
      action: "notification.retried",
      entityType: "NotificationOutbox",
      entityId: existing.id,
      beforeSummary: `status=${existing.status} attempts=${existing.attempts}`,
      afterSummary: `status=${nextRow.status} attempts=${nextRow.attempts}`,
      note: `${existing.eventType} (${existing.order?.orderNumber ?? "no-order"})`,
    });

    return nextRow;
  });

  return {
    outcome: result.ok ? "sent" : "failed",
    outbox: serializeOutbox(updated),
  };
}

export async function listNotificationOutbox(): Promise<{
  items: NotificationOutboxDTO[];
  summary: { total: number; sentCount: number; failedCount: number; queuedCount: number };
}> {
  const rows = await prisma.notificationOutbox.findMany({
    orderBy: { createdAt: "desc" },
    take: 200,
    include: { order: { select: { orderNumber: true } } },
  });

  const items = rows.map(serializeOutbox);
  return {
    items,
    summary: {
      total: items.length,
      sentCount: items.filter((i) => i.status === "SENT").length,
      failedCount: items.filter((i) => i.status === "FAILED").length,
      queuedCount: items.filter((i) => i.status === "QUEUED").length,
    },
  };
}
