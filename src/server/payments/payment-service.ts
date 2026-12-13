import "server-only";

import type { PaymentStatus } from "@/generated/prisma/enums";
import { canTransitionPaymentStatus } from "@/features/payments/constants";
import type {
  OnlineGatewayProvider,
  PaymentReconciliationDTO,
  PaymentReconciliationSummaryDTO,
} from "@/features/payments/types";
import { prisma } from "@/lib/prisma";
import {
  InsufficientStockError,
  ReservationConflictError,
  finalizeOrderStockReservationTx,
  releaseOrderStockTx,
  reserveOrderStockTx,
} from "@/server/inventory/stock-reservation";
import { dispatchOrderStatusNotification } from "@/server/notifications/order-confirmation";
import { recordAuditLogTx } from "@/server/operations/audit-service";
import { verifyOrderReceiptToken } from "@/server/orders/receipt-token";
import { resolveOnlineGatewayProvider } from "@/server/payments/gateway-registry";
import {
  createPhonePeCheckoutOrder,
  fetchPhonePeOrderStatusNormalized,
  fetchPhonePeRefundStatusNormalized,
} from "@/server/payments/phonepe-adapter";
import {
  createRazorpayOrder,
  fetchRazorpayPaymentNormalized,
  verifyRazorpayCheckoutSignature,
  type NormalizedGatewayEvent,
} from "@/server/payments/razorpay-adapter";

export class PaymentServiceError extends Error {
  constructor(
    message: string,
    public readonly statusCode = 400
  ) {
    super(message);
    this.name = "PaymentServiceError";
  }
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "P2002"
  );
}

/**
 * Pure transition helper (also unit-tested directly) to decide how an incoming
 * gateway event updates Payment & Order state without allowing stale/out-of-order
 * events to downgrade PAID, REFUNDED, or REVERSED states.
 */
export function evaluatePaymentTransition(
  currentStatus: PaymentStatus,
  targetStatus: PaymentStatus
): "apply" | "duplicate_state" | "ignored_stale" {
  if (currentStatus === targetStatus) {
    return "duplicate_state";
  }
  if (canTransitionPaymentStatus(currentStatus, targetStatus)) {
    return "apply";
  }
  return "ignored_stale";
}

export async function applyNormalizedGatewayEvent(
  event: NormalizedGatewayEvent
): Promise<{ outcome: "applied" | "deduplicated" | "ignored" | "unmatched"; statusAfter?: PaymentStatus }> {
  try {
    return await prisma.$transaction(async (tx) => {
      const existingEvent = await tx.paymentEvent.findUnique({
        where: { externalEventId: event.externalEventId },
        select: { id: true, statusAfter: true },
      });

      if (existingEvent) {
        return {
          outcome: "deduplicated" as const,
          statusAfter: existingEvent.statusAfter ?? undefined,
        };
      }

      const payment = await tx.payment.findFirst({
        where: {
          OR: [
            ...(event.gatewayOrderId ? [{ gatewayOrderId: event.gatewayOrderId }] : []),
            ...(event.providerPaymentId ? [{ providerPaymentId: event.providerPaymentId }] : []),
            ...(event.orderNumberHint
              ? [{ order: { orderNumber: event.orderNumberHint } }]
              : []),
          ],
        },
        include: {
          order: {
            include: { items: true },
          },
        },
      });

      if (!payment) {
        await tx.paymentEvent.create({
          data: {
            provider: event.provider,
            externalEventId: event.externalEventId,
            eventType: event.eventType,
            statusAfter: null,
            payloadSummary: `${event.payloadSummary} (unmatched order)`,
          },
        });
        return { outcome: "unmatched" as const };
      }

      // Guard against tampered or mismatched gateway amounts before marking PAID/AUTHORIZED
      if (
        (event.targetStatus === "PAID" || event.targetStatus === "AUTHORIZED") &&
        event.amountPaise !== null
      ) {
        const expectedPaise = Math.round(Number(payment.amount.toString()) * 100);
        if (event.amountPaise !== expectedPaise || (event.currency && event.currency !== payment.currency)) {
          await tx.paymentEvent.create({
            data: {
              paymentId: payment.id,
              orderId: payment.orderId,
              provider: event.provider,
              externalEventId: event.externalEventId,
              eventType: event.eventType,
              statusAfter: payment.status,
              payloadSummary: `Amount/currency mismatch (${event.amountPaise} vs ${expectedPaise})`,
            },
          });
          return { outcome: "ignored" as const, statusAfter: payment.status };
        }
      }

      const decision = evaluatePaymentTransition(payment.status, event.targetStatus);
      if (decision !== "apply") {
        await tx.paymentEvent.create({
          data: {
            paymentId: payment.id,
            orderId: payment.orderId,
            provider: event.provider,
            externalEventId: event.externalEventId,
            eventType: event.eventType,
            statusAfter: payment.status,
            payloadSummary: `${event.payloadSummary} (${decision})`,
          },
        });
        return { outcome: "ignored" as const, statusAfter: payment.status };
      }

      let nextOrderStatus = payment.order.status;
      let reconciliationNote: string | null = null;

      if (event.targetStatus === "PAID") {
        try {
          await finalizeOrderStockReservationTx(tx, payment.order.orderNumber);
        } catch (err) {
          if (err instanceof ReservationConflictError) {
            // Delayed payment callback after earlier release: try re-reserving stock safely
            const lines = payment.order.items
              .filter((item): item is typeof item & { variantId: string } => Boolean(item.variantId))
              .map((item) => ({
                variantId: item.variantId,
                quantity: item.quantity,
                sku: item.sku,
              }));
            try {
              await reserveOrderStockTx(tx, lines, `${payment.order.orderNumber}-RE`);
            } catch (stockErr) {
              if (stockErr instanceof InsufficientStockError) {
                reconciliationNote = `[RECONCILE: Delayed payment captured after stock sold out — ${stockErr.message}]`;
              }
            }
          } else {
            throw err;
          }
        }

        if (payment.order.status === "PENDING") {
          nextOrderStatus = "CONFIRMED";
        }
      }

      const nextPaidAt =
        event.targetStatus === "PAID" ? payment.paidAt ?? new Date() : payment.paidAt;
      const nextRefundedAt =
        event.targetStatus === "REFUNDED" ? payment.refundedAt ?? new Date() : payment.refundedAt;

      await tx.payment.update({
        where: { id: payment.id },
        data: {
          provider: event.provider,
          status: event.targetStatus,
          gatewayOrderId: event.gatewayOrderId ?? payment.gatewayOrderId,
          providerPaymentId: event.providerPaymentId ?? payment.providerPaymentId,
          gatewaySignatureVerified:
            event.targetStatus === "PAID" || event.targetStatus === "AUTHORIZED"
              ? true
              : payment.gatewaySignatureVerified,
          methodDetail: event.methodDetail ?? payment.methodDetail,
          failureReason:
            event.targetStatus === "FAILED"
              ? event.failureReason ?? "Payment failed"
              : event.targetStatus === "PAID"
                ? null
                : payment.failureReason,
          paidAt: nextPaidAt,
          refundId: event.refundId ?? payment.refundId,
          refundAmount:
            event.refundAmountPaise !== null
              ? Math.round(event.refundAmountPaise) / 100
              : payment.refundAmount,
          refundedAt: nextRefundedAt,
        },
      });

      await tx.order.update({
        where: { id: payment.orderId },
        data: {
          paymentStatus: event.targetStatus,
          status: nextOrderStatus,
          ...(reconciliationNote
            ? {
                note: payment.order.note
                  ? `${payment.order.note}\n${reconciliationNote}`
                  : reconciliationNote,
              }
            : {}),
        },
      });

      await tx.paymentEvent.create({
        data: {
          paymentId: payment.id,
          orderId: payment.orderId,
          provider: event.provider,
          externalEventId: event.externalEventId,
          eventType: event.eventType,
          statusAfter: event.targetStatus,
          payloadSummary: event.payloadSummary,
        },
      });

      return { outcome: "applied" as const, statusAfter: event.targetStatus };
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      return { outcome: "deduplicated" as const };
    }
    throw error;
  }
}

export async function createOnlinePaymentAttempt(params: {
  orderNumber: string;
  receiptToken: string;
  provider?: OnlineGatewayProvider;
}) {
  const order = await prisma.order.findUnique({
    where: { orderNumber: params.orderNumber },
    include: { payment: true },
  });

  if (!order || !verifyOrderReceiptToken(order.id, order.orderNumber, params.receiptToken)) {
    throw new PaymentServiceError("Invalid order reference.", 404);
  }

  if (order.paymentMethod === "CASH_ON_DELIVERY") {
    throw new PaymentServiceError("Cash on Delivery orders do not use an online gateway.", 400);
  }

  if (order.paymentStatus === "PAID") {
    throw new PaymentServiceError("This order is already paid.", 409);
  }

  if (order.status === "CANCELLED") {
    throw new PaymentServiceError("Cancelled orders cannot start a new payment.", 409);
  }

  const storedProvider =
    order.payment?.provider === "phonepe" || order.payment?.provider === "razorpay"
      ? order.payment.provider
      : undefined;
  const resolvedProvider = resolveOnlineGatewayProvider(params.provider ?? storedProvider);

  if (!resolvedProvider) {
    throw new PaymentServiceError(
      "Online payment gateway credentials are not configured.",
      503
    );
  }

  if (resolvedProvider === "phonepe") {
    const baseUrl = (process.env.BETTER_AUTH_URL?.trim() || "http://localhost:3000").replace(
      /\/+$/,
      ""
    );
    const redirectUrl = `${baseUrl}/checkout/phonepe-return?orderNumber=${encodeURIComponent(order.orderNumber)}&token=${encodeURIComponent(params.receiptToken)}`;

    const session = await createPhonePeCheckoutOrder({
      orderNumber: order.orderNumber,
      amountInr: Number(order.total.toString()),
      redirectUrl,
    });

    await prisma.payment.update({
      where: { orderId: order.id },
      data: {
        provider: "phonepe",
        gatewayOrderId: session.gatewayOrderId,
        status: "PENDING",
      },
    });

    return {
      flow: "redirect" as const,
      provider: "phonepe" as const,
      gatewayOrderId: session.gatewayOrderId,
      redirectUrl: session.redirectUrl,
      amountPaise: session.amountPaise,
      currency: "INR" as const,
    };
  }

  if (order.payment?.gatewayOrderId && order.payment.provider === "razorpay") {
    const publicKeyId = process.env.RAZORPAY_KEY_ID?.trim();
    if (!publicKeyId) {
      throw new PaymentServiceError("Online payment gateway credentials are not configured.", 503);
    }
    return {
      flow: "razorpay_modal" as const,
      provider: "razorpay" as const,
      gatewayOrderId: order.payment.gatewayOrderId,
      amountPaise: Math.round(Number(order.total.toString()) * 100),
      currency: "INR" as const,
      publicKeyId,
    };
  }

  const gatewayOrder = await createRazorpayOrder({
    amountInr: Number(order.total.toString()),
    currency: "INR",
    orderNumber: order.orderNumber,
  });

  await prisma.payment.update({
    where: { orderId: order.id },
    data: {
      provider: "razorpay",
      gatewayOrderId: gatewayOrder.gatewayOrderId,
      status: "PENDING",
    },
  });

  return {
    flow: "razorpay_modal" as const,
    ...gatewayOrder,
  };
}

export async function verifyPhonePeOrderStatusAndSync(params: {
  orderNumber: string;
  receiptToken: string;
}) {
  const order = await prisma.order.findUnique({
    where: { orderNumber: params.orderNumber },
    include: { payment: true },
  });

  if (!order || !verifyOrderReceiptToken(order.id, order.orderNumber, params.receiptToken)) {
    throw new PaymentServiceError("Invalid order reference.", 404);
  }

  if (order.payment?.provider !== "phonepe") {
    throw new PaymentServiceError("Order is not configured for PhonePe checkout.", 400);
  }

  const normalized = await fetchPhonePeOrderStatusNormalized(order.orderNumber);
  const result = await applyNormalizedGatewayEvent(normalized);
  const refreshed = await prisma.order.findUniqueOrThrow({
    where: { id: order.id },
    select: { orderNumber: true, status: true, paymentStatus: true },
  });

  return { ...result, order: refreshed };
}

export async function verifyCheckoutOnlinePayment(params: {
  orderNumber: string;
  receiptToken: string;
  gatewayOrderId: string;
  gatewayPaymentId: string;
  signature: string;
}) {
  const order = await prisma.order.findUnique({
    where: { orderNumber: params.orderNumber },
    include: { payment: true },
  });

  if (!order || !verifyOrderReceiptToken(order.id, order.orderNumber, params.receiptToken)) {
    throw new PaymentServiceError("Invalid order reference.", 404);
  }

  if (!order.payment || order.payment.gatewayOrderId !== params.gatewayOrderId) {
    throw new PaymentServiceError("Gateway order reference mismatch.", 400);
  }

  const signatureOk = verifyRazorpayCheckoutSignature({
    gatewayOrderId: params.gatewayOrderId,
    gatewayPaymentId: params.gatewayPaymentId,
    signature: params.signature,
  });

  if (!signatureOk) {
    throw new PaymentServiceError("Gateway signature could not be verified.", 400);
  }

  // Always fetch authoritative status from the gateway API rather than trusting the client callback
  const verifiedEvent = await fetchRazorpayPaymentNormalized(
    params.gatewayPaymentId,
    order.orderNumber
  );

  const result = await applyNormalizedGatewayEvent(verifiedEvent);
  const refreshed = await prisma.order.findUniqueOrThrow({
    where: { id: order.id },
    select: { orderNumber: true, status: true, paymentStatus: true },
  });

  return { ...result, order: refreshed };
}

export async function cancelAbandonedOnlineAttempt(params: {
  orderNumber: string;
  receiptToken: string;
  reason?: string;
}) {
  return prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({
      where: { orderNumber: params.orderNumber },
      include: { items: true, payment: true },
    });

    if (!order || !verifyOrderReceiptToken(order.id, order.orderNumber, params.receiptToken)) {
      throw new PaymentServiceError("Invalid order reference.", 404);
    }

    if (order.paymentStatus === "PAID") {
      throw new PaymentServiceError("Paid orders cannot be cancelled as abandoned.", 409);
    }

    if (order.status === "CANCELLED") {
      return { cancelled: true, stockRestored: false };
    }

    const updated = await tx.order.updateMany({
      where: {
        id: order.id,
        status: "PENDING",
        paymentStatus: { in: ["PENDING", "FAILED"] },
      },
      data: {
        status: "CANCELLED",
        paymentStatus: "FAILED",
      },
    });

    if (updated.count === 0) {
      return { cancelled: false, stockRestored: false };
    }

    const lines = order.items
      .filter((item): item is typeof item & { variantId: string } => Boolean(item.variantId))
      .map((item) => ({
        variantId: item.variantId,
        quantity: item.quantity,
        sku: item.sku,
      }));

    if (lines.length > 0) {
      await releaseOrderStockTx(
        tx,
        lines,
        order.orderNumber,
        params.reason ?? "Online checkout cancelled/abandoned before payment completion"
      );
    }

    if (order.payment) {
      await tx.payment.update({
        where: { id: order.payment.id },
        data: {
          status: "FAILED",
          failureReason: params.reason ?? "Cancelled by customer before completing payment.",
        },
      });
    }

    return { cancelled: true, stockRestored: true };
  });
}

export async function confirmCodOrder(orderId: string, actorEmail: string) {
  const confirmed = await prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({
      where: { id: orderId },
      include: { payment: true },
    });

    if (!order || !order.payment) {
      throw new PaymentServiceError("Order payment record not found.", 404);
    }
    if (order.paymentMethod !== "CASH_ON_DELIVERY") {
      throw new PaymentServiceError("Only Cash on Delivery orders can use COD confirmation.", 400);
    }
    if (order.status === "CANCELLED" || order.status === "RETURNED") {
      throw new PaymentServiceError("Cancelled or returned orders cannot be confirmed.", 409);
    }

    const now = new Date();
    await tx.payment.update({
      where: { id: order.payment.id },
      data: {
        provider: "cod",
        methodDetail: "cash_on_delivery",
        codConfirmedAt: order.payment.codConfirmedAt ?? now,
        codConfirmedBy: order.payment.codConfirmedBy ?? actorEmail,
      },
    });

    let movedToConfirmed = false;
    if (order.status === "PENDING") {
      await tx.order.update({
        where: { id: order.id },
        data: { status: "CONFIRMED" },
      });
      movedToConfirmed = true;
    }

    const eventKey = `cod:confirm:${order.id}`;
    const existing = await tx.paymentEvent.findUnique({
      where: { externalEventId: eventKey },
      select: { id: true },
    });

    if (!existing) {
      await tx.paymentEvent.create({
        data: {
          paymentId: order.payment.id,
          orderId: order.id,
          provider: "cod",
          externalEventId: eventKey,
          eventType: "cod.confirmed",
          statusAfter: order.payment.status,
          payloadSummary: `COD confirmed by ${actorEmail} (remains unpaid awaiting collection)`,
        },
      });
    }

    await recordAuditLogTx(tx, {
      actor: actorEmail,
      action: "payment.cod_confirmed",
      entityType: "Order",
      entityId: order.id,
      beforeSummary: `order=${order.orderNumber} status=${order.status}`,
      afterSummary: `order=${order.orderNumber} status=${movedToConfirmed ? "CONFIRMED" : order.status} codConfirmed=true`,
    });

    return movedToConfirmed
      ? {
          orderId: order.id,
          orderNumber: order.orderNumber,
          customerEmail: order.customerEmail,
          customerPhone: order.customerPhone,
        }
      : null;
  });

  if (confirmed) {
    await dispatchOrderStatusNotification({
      orderId: confirmed.orderId,
      orderNumber: confirmed.orderNumber,
      customerEmail: confirmed.customerEmail,
      customerPhone: confirmed.customerPhone,
      nextStatus: "CONFIRMED",
    });
  }
}

export async function markCodPaymentCollected(orderId: string, actorEmail: string) {
  return prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({
      where: { id: orderId },
      include: { payment: true },
    });

    if (!order || !order.payment) {
      throw new PaymentServiceError("Order payment record not found.", 404);
    }
    if (order.paymentMethod !== "CASH_ON_DELIVERY") {
      throw new PaymentServiceError("Only Cash on Delivery orders can be marked collected here.", 400);
    }
    if (order.status === "CANCELLED" || order.status === "RETURNED") {
      throw new PaymentServiceError("Cancelled or returned orders cannot be marked paid.", 409);
    }
    if (order.payment.status === "PAID") {
      return;
    }

    const now = new Date();
    await tx.payment.update({
      where: { id: order.payment.id },
      data: {
        provider: "cod",
        methodDetail: "cash_on_delivery",
        status: "PAID",
        paidAt: now,
        codConfirmedAt: order.payment.codConfirmedAt ?? now,
        codConfirmedBy: order.payment.codConfirmedBy ?? actorEmail,
      },
    });

    await tx.order.update({
      where: { id: order.id },
      data: { paymentStatus: "PAID" },
    });

    const eventKey = `cod:collected:${order.id}`;
    const existing = await tx.paymentEvent.findUnique({
      where: { externalEventId: eventKey },
      select: { id: true },
    });

    if (!existing) {
      await tx.paymentEvent.create({
        data: {
          paymentId: order.payment.id,
          orderId: order.id,
          provider: "cod",
          externalEventId: eventKey,
          eventType: "cod.collected",
          statusAfter: "PAID",
          payloadSummary: `COD cash collected and reconciled by ${actorEmail}`,
        },
      });
    }

    await recordAuditLogTx(tx, {
      actor: actorEmail,
      action: "payment.cod_collected",
      entityType: "Payment",
      entityId: order.payment.id,
      beforeSummary: `order=${order.orderNumber} paymentStatus=${order.payment.status}`,
      afterSummary: `order=${order.orderNumber} paymentStatus=PAID`,
    });
  });
}

export async function reconcilePaymentWithGateway(paymentId: string) {
  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: { order: true },
  });

  if (!payment) {
    throw new PaymentServiceError("Payment record not found.", 404);
  }

  if (payment.provider === "phonepe") {
    const orderStatus = await fetchPhonePeOrderStatusNormalized(payment.order.orderNumber);
    const result = await applyNormalizedGatewayEvent(orderStatus);
    if (payment.refundId) {
      const refundStatus = await fetchPhonePeRefundStatusNormalized(
        payment.refundId,
        payment.order.orderNumber
      );
      return applyNormalizedGatewayEvent(refundStatus);
    }
    return result;
  }

  if (!payment.providerPaymentId || payment.provider !== "razorpay") {
    throw new PaymentServiceError(
      "This payment does not have a supported gateway payment reference to reconcile.",
      400
    );
  }

  const normalized = await fetchRazorpayPaymentNormalized(
    payment.providerPaymentId,
    payment.order.orderNumber
  );
  return applyNormalizedGatewayEvent(normalized);
}

export async function listPaymentsForReconciliation(): Promise<{
  payments: PaymentReconciliationDTO[];
  summary: PaymentReconciliationSummaryDTO;
}> {
  const rows = await prisma.payment.findMany({
    orderBy: [{ createdAt: "desc" }],
    take: 250,
    include: {
      order: {
        select: {
          id: true,
          orderNumber: true,
          status: true,
          paymentMethod: true,
          customerName: true,
          customerPhone: true,
        },
      },
      events: {
        orderBy: { receivedAt: "desc" },
        take: 10,
      },
    },
  });

  const payments: PaymentReconciliationDTO[] = rows.map((row) => ({
    id: row.id,
    orderId: row.order.id,
    orderNumber: row.order.orderNumber,
    orderStatus: row.order.status,
    paymentMethod: row.order.paymentMethod,
    status: row.status,
    provider: row.provider,
    gatewayOrderId: row.gatewayOrderId,
    providerPaymentId: row.providerPaymentId,
    gatewaySignatureVerified: row.gatewaySignatureVerified,
    methodDetail: row.methodDetail,
    amount: Number(row.amount.toString()),
    currency: row.currency,
    failureReason: row.failureReason,
    paidAt: row.paidAt?.toISOString() ?? null,
    refundId: row.refundId,
    refundAmount: row.refundAmount ? Number(row.refundAmount.toString()) : null,
    refundedAt: row.refundedAt?.toISOString() ?? null,
    codConfirmedAt: row.codConfirmedAt?.toISOString() ?? null,
    codConfirmedBy: row.codConfirmedBy,
    customerName: row.order.customerName,
    customerPhone: row.order.customerPhone,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    events: row.events.map((ev) => ({
      id: ev.id,
      provider: ev.provider,
      externalEventId: ev.externalEventId,
      eventType: ev.eventType,
      statusAfter: ev.statusAfter,
      payloadSummary: ev.payloadSummary,
      receivedAt: ev.receivedAt.toISOString(),
    })),
  }));

  const paidRows = payments.filter((p) => p.status === "PAID");
  const paidAmountInr = paidRows.reduce((sum, p) => sum + p.amount, 0);

  return {
    payments,
    summary: {
      totalPayments: payments.length,
      paidCount: paidRows.length,
      paidAmountInr: Math.round(paidAmountInr * 100) / 100,
      pendingCount: payments.filter((p) => p.status === "PENDING" || p.status === "AUTHORIZED")
        .length,
      codAwaitingCount: payments.filter(
        (p) =>
          p.paymentMethod === "CASH_ON_DELIVERY" &&
          p.status === "PENDING" &&
          p.orderStatus !== "CANCELLED"
      ).length,
      failedCount: payments.filter((p) => p.status === "FAILED").length,
      refundOrReversalCount: payments.filter(
        (p) =>
          p.status === "REFUND_PENDING" || p.status === "REFUNDED" || p.status === "REVERSED"
      ).length,
    },
  };
}
