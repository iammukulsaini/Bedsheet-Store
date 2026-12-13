import "server-only";

import crypto from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import type { PaymentStatus, ReturnStockOutcome } from "@/generated/prisma/enums";
import {
  DEFAULT_RETURN_WINDOW_DAYS,
  canTransitionReturnStatusPure,
  evaluateReturnRestockPure,
  isWithinReturnWindow,
  roundMoneyInr,
  validateRefundCapPure,
} from "@/features/operations/rules";
import type {
  ProcessReturnRequestInput,
  RecordRefundInput,
} from "@/features/operations/schemas/operations";
import type { PublicReturnSummaryDTO, ReturnRequestDTO } from "@/features/operations/types";
import { prisma } from "@/lib/prisma";
import { enqueueAndSendNotification } from "@/server/notifications/outbox-service";
import { recordAuditLogTx } from "@/server/operations/audit-service";

export class ReturnsServiceError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = "ReturnsServiceError";
    this.statusCode = statusCode;
  }
}

type PrismaReturnWithDetails = Prisma.ReturnRequestGetPayload<{
  include: {
    items: true;
    order: {
      include: {
        payment: true;
      };
    };
  };
}>;

export function serializeReturnRequest(row: PrismaReturnWithDetails): ReturnRequestDTO {
  return {
    id: row.id,
    orderId: row.orderId,
    orderNumber: row.order.orderNumber,
    orderStatus: row.order.status,
    paymentMethod: row.order.paymentMethod,
    paymentStatus: row.order.paymentStatus,
    orderTotalInr: Number(row.order.total.toString()),
    alreadyRefundedInr: row.order.payment?.refundAmount
      ? Number(row.order.payment.refundAmount.toString())
      : 0,
    customerName: row.order.customerName,
    type: row.type,
    status: row.status,
    reason: row.reason,
    customerNote: row.customerNote,
    adminNote: row.adminNote,
    requestedBy: row.requestedBy,
    handledBy: row.handledBy,
    stockOutcome: row.stockOutcome,
    restockedAt: row.restockedAt?.toISOString() ?? null,
    refundAmount: row.refundAmount ? Number(row.refundAmount.toString()) : null,
    refundMethod: row.refundMethod,
    refundReference: row.refundReference,
    refundedAt: row.refundedAt?.toISOString() ?? null,
    items: row.items.map((item) => ({
      id: item.id,
      orderItemId: item.orderItemId,
      variantId: item.variantId,
      sku: item.sku,
      productName: item.productName,
      variantLabel: item.variantLabel,
      quantity: item.quantity,
    })),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function serializePublicReturns(
  rows: {
    id: string;
    type: ReturnRequestDTO["type"];
    status: ReturnRequestDTO["status"];
    reason: string;
    stockOutcome: ReturnRequestDTO["stockOutcome"];
    refundAmount: Prisma.Decimal | null;
    refundedAt: Date | null;
    createdAt: Date;
  }[]
): PublicReturnSummaryDTO[] {
  return rows.map((row) => ({
    id: row.id,
    type: row.type,
    status: row.status,
    reason: row.reason,
    stockOutcome: row.stockOutcome,
    refundAmount: row.refundAmount ? Number(row.refundAmount.toString()) : null,
    refundedAt: row.refundedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  }));
}

export async function listReturnRequests(): Promise<{
  requests: ReturnRequestDTO[];
  deliveredOrdersForReturn: {
    orderId: string;
    orderNumber: string;
    customerName: string;
    items: {
      id: string;
      sku: string;
      productName: string;
      variantLabel: string;
      quantity: number;
    }[];
  }[];
}> {
  const [requests, eligibleOrders] = await Promise.all([
    prisma.returnRequest.findMany({
      orderBy: [{ createdAt: "desc" }],
      take: 200,
      include: {
        items: true,
        order: { include: { payment: true } },
      },
    }),
    prisma.order.findMany({
      where: {
        status: { in: ["DELIVERED", "RETURNED"] },
      },
      orderBy: [{ updatedAt: "desc" }],
      take: 100,
      include: {
        items: true,
      },
    }),
  ]);

  return {
    requests: requests.map(serializeReturnRequest),
    deliveredOrdersForReturn: eligibleOrders.map((order) => ({
      orderId: order.id,
      orderNumber: order.orderNumber,
      customerName: order.customerName,
      items: order.items.map((i) => ({
        id: i.id,
        sku: i.sku,
        productName: i.productName,
        variantLabel: i.variantLabel,
        quantity: i.quantity,
      })),
    })),
  };
}

export async function createReturnRequest(params: {
  orderId: string;
  type: "RETURN" | "EXCHANGE";
  reason: string;
  customerNote?: string;
  items: { orderItemId: string; quantity: number }[];
  requestedBy: string;
  enforceWindow: boolean;
  idempotencyKey?: string;
}): Promise<{ request: ReturnRequestDTO; deduplicated: boolean }> {
  const attemptKey = params.idempotencyKey?.trim() || null;

  if (attemptKey) {
    const existing = await prisma.returnRequest.findUnique({
      where: { idempotencyKey: attemptKey },
      include: { items: true, order: { include: { payment: true } } },
    });
    if (existing) {
      return { request: serializeReturnRequest(existing), deduplicated: true };
    }
  }

  const created = await prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({
      where: { id: params.orderId },
      include: {
        items: true,
        shipment: true,
        payment: true,
        returnRequests: {
          where: { status: { notIn: ["REJECTED", "CANCELLED"] } },
          include: { items: true },
        },
      },
    });

    if (!order) {
      throw new ReturnsServiceError("Order not found.", 404);
    }

    if (order.status !== "DELIVERED" && (params.enforceWindow || order.status !== "RETURNED")) {
      throw new ReturnsServiceError(
        "Return or exchange requests are only eligible once an order is Delivered.",
        409
      );
    }

    if (params.enforceWindow) {
      const deliveredRef = order.shipment?.deliveredAt ?? order.updatedAt;
      if (!isWithinReturnWindow(deliveredRef, new Date(), DEFAULT_RETURN_WINDOW_DAYS)) {
        throw new ReturnsServiceError(
          `Return window (${DEFAULT_RETURN_WINDOW_DAYS} days from delivery) has closed for this order.`,
          409
        );
      }

      const openExisting = order.returnRequests.find(
        (r) => r.status === "REQUESTED" || r.status === "APPROVED" || r.status === "RECEIVED"
      );
      if (openExisting) {
        throw new ReturnsServiceError(
          "An active return/exchange request is already open for this order.",
          409
        );
      }
    }

    const alreadyRequestedQtyByItem = new Map<string, number>();
    for (const req of order.returnRequests) {
      for (const reqItem of req.items) {
        alreadyRequestedQtyByItem.set(
          reqItem.orderItemId,
          (alreadyRequestedQtyByItem.get(reqItem.orderItemId) ?? 0) + reqItem.quantity
        );
      }
    }

    const itemsById = new Map(order.items.map((item) => [item.id, item]));
    const consolidatedItems = new Map<string, number>();
    for (const line of params.items) {
      consolidatedItems.set(
        line.orderItemId,
        (consolidatedItems.get(line.orderItemId) ?? 0) + line.quantity
      );
    }

    const itemCreates: Prisma.ReturnRequestItemCreateWithoutReturnRequestInput[] = [];
    for (const [orderItemId, reqQty] of consolidatedItems.entries()) {
      const orderItem = itemsById.get(orderItemId);
      if (!orderItem) {
        throw new ReturnsServiceError("One or more selected items do not belong to this order.", 400);
      }
      const remainingQty =
        orderItem.quantity - (alreadyRequestedQtyByItem.get(orderItem.id) ?? 0);
      if (reqQty > remainingQty) {
        throw new ReturnsServiceError(
          `Requested quantity (${reqQty}) exceeds remaining returnable quantity (${Math.max(0, remainingQty)}) for ${orderItem.sku}.`,
          409
        );
      }

      itemCreates.push({
        orderItem: { connect: { id: orderItem.id } },
        variantId: orderItem.variantId,
        sku: orderItem.sku,
        productName: orderItem.productName,
        variantLabel: orderItem.variantLabel,
        quantity: reqQty,
      });
    }

    const row = await tx.returnRequest.create({
      data: {
        orderId: order.id,
        type: params.type,
        status: "REQUESTED",
        reason: params.reason.trim(),
        customerNote: params.customerNote?.trim() || null,
        requestedBy: params.requestedBy,
        idempotencyKey: attemptKey,
        items: { create: itemCreates },
      },
      include: {
        items: true,
        order: { include: { payment: true } },
      },
    });

    await recordAuditLogTx(tx, {
      actor: params.requestedBy,
      action: "return.created",
      entityType: "ReturnRequest",
      entityId: row.id,
      beforeSummary: null,
      afterSummary: `order=${order.orderNumber} type=${row.type} status=REQUESTED`,
      note: row.reason,
    });

    return row;
  });

  await enqueueAndSendNotification({
    orderId: created.orderId,
    channel: created.order.customerEmail ? "EMAIL" : "SMS",
    recipient: created.order.customerEmail || created.order.customerPhone,
    eventType: "return.requested",
    idempotencyKey: `notify:return.requested:${created.id}`,
    subject: `${created.type === "EXCHANGE" ? "Exchange" : "Return"} request received for ${created.order.orderNumber}`,
    body: `We received your ${created.type.toLowerCase()} request (${created.reason}). Our studio team will review it shortly.`,
  });

  return { request: serializeReturnRequest(created), deduplicated: false };
}

async function applyReturnRefundTx(params: {
  tx: Prisma.TransactionClient;
  orderId: string;
  orderNumber: string;
  paymentMethod: ReturnRequestDTO["paymentMethod"];
  refundAmount: number;
  refundMethod: "manual_cod" | "gateway_razorpay" | "gateway_phonepe" | "none";
  refundReference?: string | null;
  actorEmail: string;
  sourceKey: string;
  note?: string;
}): Promise<{ nextStatus: PaymentStatus; totalRefunded: number }> {
  const payment = await params.tx.payment.findUnique({
    where: { orderId: params.orderId },
  });

  if (!payment) {
    throw new ReturnsServiceError("Payment record not found for this order.", 404);
  }

  const paidAmountInr = Number(payment.amount.toString());
  const alreadyRefundedInr = payment.refundAmount
    ? Number(payment.refundAmount.toString())
    : 0;

  const capCheck = validateRefundCapPure({
    paymentMethod: params.paymentMethod,
    paymentStatus: payment.status,
    paidAmountInr,
    alreadyRefundedInr,
    requestedRefundInr: params.refundAmount,
  });

  if (!capCheck.ok) {
    throw new ReturnsServiceError(capCheck.error, 400);
  }

  const resolvedMethod =
    params.refundMethod === "none"
      ? params.paymentMethod === "CASH_ON_DELIVERY"
        ? "manual_cod"
        : `gateway_${payment.provider ?? "online"}`
      : params.refundMethod;

  const nextStatus: PaymentStatus =
    capCheck.remainingAfterInr === 0 ? "REFUNDED" : "REFUND_PENDING";
  const now = new Date();
  const refundId =
    params.refundReference?.trim() ||
    payment.refundId ||
    `${resolvedMethod === "manual_cod" ? "codref" : "gwref"}_${crypto.randomBytes(5).toString("hex")}`;

  await params.tx.payment.update({
    where: { id: payment.id },
    data: {
      status: nextStatus,
      refundAmount: capCheck.nextTotalRefundedInr,
      refundId,
      refundedAt: now,
    },
  });

  await params.tx.order.update({
    where: { id: params.orderId },
    data: { paymentStatus: nextStatus },
  });

  await params.tx.paymentEvent.create({
    data: {
      paymentId: payment.id,
      orderId: params.orderId,
      provider: resolvedMethod,
      externalEventId: `refund:${params.sourceKey}:${crypto.randomUUID()}`,
      eventType: "admin.refund_recorded",
      statusAfter: nextStatus,
      payloadSummary: `Refund INR ${roundMoneyInr(params.refundAmount).toFixed(2)} (${resolvedMethod}) by ${params.actorEmail}${params.note ? ` — ${params.note}` : ""}`,
    },
  });

  await recordAuditLogTx(params.tx, {
    actor: params.actorEmail,
    action: "payment.refund_recorded",
    entityType: "Payment",
    entityId: payment.id,
    beforeSummary: `status=${payment.status} refunded=${alreadyRefundedInr}`,
    afterSummary: `status=${nextStatus} refunded=${capCheck.nextTotalRefundedInr} ref=${refundId}`,
    note: `${params.orderNumber}${params.note ? ` — ${params.note}` : ""}`,
  });

  return { nextStatus, totalRefunded: capCheck.nextTotalRefundedInr };
}

export async function processReturnRequest(
  input: ProcessReturnRequestInput,
  actorEmail: string
): Promise<ReturnRequestDTO> {
  const updatedRow = await prisma.$transaction(async (tx) => {
    const existing = await tx.returnRequest.findUnique({
      where: { id: input.returnRequestId },
      include: {
        items: true,
        order: { include: { payment: true } },
      },
    });

    if (!existing) {
      throw new ReturnsServiceError("Return request not found.", 404);
    }

    if (!canTransitionReturnStatusPure(existing.status, input.nextStatus)) {
      throw new ReturnsServiceError(
        `Cannot transition return request from ${existing.status} to ${input.nextStatus}.`,
        400
      );
    }

    const nextOutcome: ReturnStockOutcome =
      input.stockOutcome ?? existing.stockOutcome;

    const restockDecision = evaluateReturnRestockPure({
      nextStatus: input.nextStatus,
      stockOutcome: nextOutcome,
      alreadyRestockedAt: existing.restockedAt,
    });

    const now = new Date();
    let restockedNow = false;

    if (restockDecision === "restock_now") {
      // Atomic single-restock claim using restockedAt: null predicate
      const claim = await tx.returnRequest.updateMany({
        where: { id: existing.id, restockedAt: null },
        data: { restockedAt: now, stockOutcome: "RESTOCK" },
      });

      if (claim.count === 1) {
        const refKey = `RETURN_REQ:${existing.id} · ${actorEmail}`;
        const existingMovements = await tx.inventoryMovement.findFirst({
          where: { reference: { startsWith: `RETURN_REQ:${existing.id}` } },
          select: { id: true },
        });

        if (!existingMovements) {
          const sortedItems = [...existing.items].sort((a, b) =>
            (a.variantId ?? a.id).localeCompare(b.variantId ?? b.id)
          );

          for (const item of sortedItems) {
            if (!item.variantId) continue;
            const variant = await tx.productVariant.findUnique({
              where: { id: item.variantId },
              select: { id: true, stockOnHand: true },
            });
            if (!variant) continue;

            await tx.productVariant.update({
              where: { id: variant.id },
              data: { stockOnHand: { increment: item.quantity } },
            });

            await tx.inventoryMovement.create({
              data: {
                variantId: variant.id,
                quantity: item.quantity,
                reason: "RETURN",
                reference: refKey,
                note: `Return ${existing.order.orderNumber} restocked`,
              },
            });
          }

          await recordAuditLogTx(tx, {
            actor: actorEmail,
            action: "return.restocked",
            entityType: "ReturnRequest",
            entityId: existing.id,
            beforeSummary: `stockOutcome=${existing.stockOutcome} restockedAt=null`,
            afterSummary: `stockOutcome=RESTOCK items=${existing.items.map((i) => `${i.sku}x${i.quantity}`).join(",")}`,
            note: existing.order.orderNumber,
          });

          restockedNow = true;
        }
      }
    }

    let recordedRefundAmount = existing.refundAmount;
    let recordedRefundMethod = existing.refundMethod;
    let recordedRefundRef = existing.refundReference;
    let recordedRefundAt = existing.refundedAt;

    if (input.refundAmount && input.refundAmount > 0) {
      if (input.nextStatus !== "RECEIVED" && input.nextStatus !== "COMPLETED") {
        throw new ReturnsServiceError(
          "Record refunds when marking items Received or Completed.",
          400
        );
      }

      const refundMethod =
        input.refundMethod && input.refundMethod !== "none"
          ? input.refundMethod
          : existing.order.paymentMethod === "CASH_ON_DELIVERY"
            ? "manual_cod"
            : existing.order.payment?.provider === "phonepe"
              ? "gateway_phonepe"
              : "gateway_razorpay";

      await applyReturnRefundTx({
        tx,
        orderId: existing.orderId,
        orderNumber: existing.order.orderNumber,
        paymentMethod: existing.order.paymentMethod,
        refundAmount: input.refundAmount,
        refundMethod,
        refundReference: input.refundReference,
        actorEmail,
        sourceKey: `ret:${existing.id}`,
        note: `Return request ${existing.id}`,
      });

      recordedRefundAmount = new Prisma.Decimal(roundMoneyInr(input.refundAmount).toFixed(2));
      recordedRefundMethod = refundMethod;
      recordedRefundRef = input.refundReference?.trim() || existing.refundReference;
      recordedRefundAt = now;
    }

    if (
      (input.nextStatus === "RECEIVED" || input.nextStatus === "COMPLETED") &&
      existing.order.status === "DELIVERED"
    ) {
      await tx.order.updateMany({
        where: { id: existing.orderId, status: "DELIVERED" },
        data: { status: "RETURNED" },
      });
    }

    const updated = await tx.returnRequest.update({
      where: { id: existing.id },
      data: {
        status: input.nextStatus,
        stockOutcome: restockedNow ? "RESTOCK" : nextOutcome,
        adminNote: input.adminNote?.trim() ?? existing.adminNote,
        handledBy: actorEmail,
        refundAmount: recordedRefundAmount,
        refundMethod: recordedRefundMethod,
        refundReference: recordedRefundRef,
        refundedAt: recordedRefundAt,
      },
      include: {
        items: true,
        order: { include: { payment: true } },
      },
    });

    await recordAuditLogTx(tx, {
      actor: actorEmail,
      action: "return.updated",
      entityType: "ReturnRequest",
      entityId: existing.id,
      beforeSummary: `status=${existing.status} stockOutcome=${existing.stockOutcome}`,
      afterSummary: `status=${updated.status} stockOutcome=${updated.stockOutcome}`,
      note: input.adminNote?.trim() || existing.order.orderNumber,
    });

    return updated;
  });

  await enqueueAndSendNotification({
    orderId: updatedRow.orderId,
    channel: updatedRow.order.customerEmail ? "EMAIL" : "SMS",
    recipient: updatedRow.order.customerEmail || updatedRow.order.customerPhone,
    eventType: `return.${updatedRow.status.toLowerCase()}`,
    idempotencyKey: `notify:return.${updatedRow.id}:${updatedRow.status}`,
    subject: `Return update for ${updatedRow.order.orderNumber}: ${updatedRow.status}`,
    body: `Your ${updatedRow.type.toLowerCase()} request status is now ${updatedRow.status}.`,
  });

  return serializeReturnRequest(updatedRow);
}

export async function recordStandaloneOrderRefund(
  input: RecordRefundInput,
  actorEmail: string
): Promise<{ nextStatus: PaymentStatus; totalRefunded: number }> {
  const result = await prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({
      where: { id: input.orderId },
      select: { id: true, orderNumber: true, paymentMethod: true },
    });

    if (!order) {
      throw new ReturnsServiceError("Order not found.", 404);
    }

    return applyReturnRefundTx({
      tx,
      orderId: order.id,
      orderNumber: order.orderNumber,
      paymentMethod: order.paymentMethod,
      refundAmount: input.refundAmount,
      refundMethod: input.refundMethod,
      refundReference: input.refundReference,
      actorEmail,
      sourceKey: `ord:${order.id}`,
      note: input.note,
    });
  });

  return result;
}
