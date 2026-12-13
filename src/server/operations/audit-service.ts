import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import type { AuditLogDTO } from "@/features/operations/types";
import { prisma } from "@/lib/prisma";

export interface AuditEntryInput {
  actor: string;
  action: string;
  entityType: string;
  entityId: string;
  beforeSummary?: string | null;
  afterSummary?: string | null;
  note?: string | null;
}

export async function recordAuditLogTx(
  tx: Prisma.TransactionClient,
  entry: AuditEntryInput
): Promise<void> {
  await tx.auditLog.create({
    data: {
      actor: entry.actor.trim() || "system",
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      beforeSummary: entry.beforeSummary ?? null,
      afterSummary: entry.afterSummary ?? null,
      note: entry.note?.trim() || null,
    },
  });
}

export async function recordAuditLog(entry: AuditEntryInput): Promise<void> {
  await prisma.auditLog.create({
    data: {
      actor: entry.actor.trim() || "system",
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      beforeSummary: entry.beforeSummary ?? null,
      afterSummary: entry.afterSummary ?? null,
      note: entry.note?.trim() || null,
    },
  });
}

export async function listAuditLogs(filters?: {
  action?: string;
  entityType?: string;
  q?: string;
}): Promise<AuditLogDTO[]> {
  const action = filters?.action?.trim();
  const entityType = filters?.entityType?.trim();
  const q = filters?.q?.trim();

  const rows = await prisma.auditLog.findMany({
    where: {
      ...(action && action !== "ALL" ? { action } : {}),
      ...(entityType && entityType !== "ALL" ? { entityType } : {}),
      ...(q
        ? {
            OR: [
              { actor: { contains: q, mode: "insensitive" } },
              { entityId: { contains: q, mode: "insensitive" } },
              { action: { contains: q, mode: "insensitive" } },
              { beforeSummary: { contains: q, mode: "insensitive" } },
              { afterSummary: { contains: q, mode: "insensitive" } },
              { note: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 250,
  });

  return rows.map((row) => ({
    id: row.id,
    actor: row.actor,
    action: row.action,
    entityType: row.entityType,
    entityId: row.entityId,
    beforeSummary: row.beforeSummary,
    afterSummary: row.afterSummary,
    note: row.note,
    createdAt: row.createdAt.toISOString(),
  }));
}
