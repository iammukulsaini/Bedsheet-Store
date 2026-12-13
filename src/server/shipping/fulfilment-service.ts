import "server-only";

import crypto from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import type { OrderStatus, ShipmentStatus } from "@/generated/prisma/enums";
import type { PublicShipmentDTO } from "@/features/orders/types";
import { SHIPMENT_STATUS_LABELS, SHIPPING_FULFILMENT_DEFAULTS } from "@/features/shipping/constants";
import type {
  CarrierDispatchInput,
  ManualDispatchInput,
  PackOrderInput,
  ShipmentStatusUpdateInput,
} from "@/features/shipping/schemas/shipment";
import {
  buildValidatedOrderTransitionSteps,
  canTransitionShipmentStatusPure,
  evaluateCarrierShipmentTransition,
  isActiveOrCompletedShipmentStatus,
  resolveOrderTargetStatusForShipment,
} from "@/features/shipping/transitions";
import { projectPublicShipment } from "@/features/shipping/public-projection";
import type {
  FulfilmentOrderDTO,
  FulfilmentSummaryDTO,
  ServiceabilityCheckDTO,
  ShipmentDTO,
  ShipmentEventDTO,
} from "@/features/shipping/types";
import { prisma } from "@/lib/prisma";
import { dispatchShipmentUpdateNotification } from "@/server/notifications/shipment-updates";
import { recordAuditLogTx } from "@/server/operations/audit-service";
import { getShippingProvider } from "@/server/shipping";
import {
  ShippingProviderError,
  type NormalizedShippingWebhookEvent,
} from "@/server/shipping/shipping-provider";

export class FulfilmentServiceError extends Error {
  readonly statusCode: number;
  readonly retryable: boolean;
  readonly fieldErrors?: Record<string, string>;

  constructor(
    message: string,
    statusCode = 400,
    retryable = false,
    fieldErrors?: Record<string, string>
  ) {
    super(message);
    this.name = "FulfilmentServiceError";
    this.statusCode = statusCode;
    this.retryable = retryable;
    this.fieldErrors = fieldErrors;
  }
}

type ShipmentWithEvents = Prisma.ShipmentGetPayload<{
  include: { events: true };
}>;

export function serializeShipmentEvent(
  event: ShipmentWithEvents["events"][number]
): ShipmentEventDTO {
  return {
    id: event.id,
    source: event.source,
    provider: event.provider,
    externalEventId: event.externalEventId,
    eventType: event.eventType,
    statusAfter: event.statusAfter,
    actor: event.actor,
    location: event.location,
    note: event.note,
    occurredAt: event.occurredAt?.toISOString() ?? null,
    createdAt: event.createdAt.toISOString(),
  };
}

export function serializeShipment(shipment: ShipmentWithEvents): ShipmentDTO {
  return {
    id: shipment.id,
    orderId: shipment.orderId,
    provider: shipment.provider,
    carrierOrderId: shipment.carrierOrderId,
    carrierShipmentId: shipment.carrierShipmentId,
    carrier: shipment.carrier,
    trackingNumber: shipment.trackingNumber,
    trackingUrl: shipment.trackingUrl,
    labelUrl: shipment.labelUrl,
    dispatchAttemptKey: shipment.dispatchAttemptKey,
    status: shipment.status,
    weightKg: shipment.weightKg ? Number(shipment.weightKg.toString()) : null,
    lengthCm: shipment.lengthCm,
    breadthCm: shipment.breadthCm,
    heightCm: shipment.heightCm,
    lastError: shipment.lastError,
    packedBy: shipment.packedBy,
    packedAt: shipment.packedAt?.toISOString() ?? null,
    dispatchedBy: shipment.dispatchedBy,
    shippedAt: shipment.shippedAt?.toISOString() ?? null,
    deliveredAt: shipment.deliveredAt?.toISOString() ?? null,
    createdAt: shipment.createdAt.toISOString(),
    updatedAt: shipment.updatedAt.toISOString(),
    events: [...shipment.events]
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map(serializeShipmentEvent),
  };
}

/**
 * Exposes only non-sensitive buyer-facing shipment fields & timeline.
 * Admin emails (`actor`, `packedBy`, `dispatchedBy`), internal error text,
 * and idempotency keys are stripped.
 */
export function serializePublicShipment(
  shipment: ShipmentWithEvents | null | undefined
): PublicShipmentDTO | null {
  return projectPublicShipment(shipment);
}

function evaluateFulfilmentEligibility(order: {
  status: OrderStatus;
  paymentMethod: string;
  paymentStatus: string;
  shipment: { status: ShipmentStatus; trackingNumber: string | null } | null;
}): { canPack: boolean; canDispatch: boolean; blockReason: string | null } {
  if (order.status === "CANCELLED" || order.status === "RETURNED") {
    return {
      canPack: false,
      canDispatch: false,
      blockReason: `Orders in ${order.status} status cannot be packed or dispatched.`,
    };
  }

  if (order.paymentMethod !== "CASH_ON_DELIVERY" && order.paymentStatus !== "PAID") {
    return {
      canPack: false,
      canDispatch: false,
      blockReason: "Online payment must be verified PAID before packing or dispatching.",
    };
  }

  if (order.paymentMethod === "CASH_ON_DELIVERY" && order.status === "PENDING") {
    return {
      canPack: false,
      canDispatch: false,
      blockReason: "Confirm COD order first before packing or dispatching.",
    };
  }

  if (order.status === "PENDING") {
    return {
      canPack: false,
      canDispatch: false,
      blockReason: "Order must be Confirmed or Processing before packing.",
    };
  }

  if (
    order.shipment &&
    (Boolean(order.shipment.trackingNumber) ||
      isActiveOrCompletedShipmentStatus(order.shipment.status))
  ) {
    return {
      canPack: false,
      canDispatch: false,
      blockReason: "An active shipment is already associated with this order.",
    };
  }

  if (order.status === "SHIPPED" || order.status === "DELIVERED") {
    return {
      canPack: false,
      canDispatch: false,
      blockReason: `Order is already marked ${order.status}.`,
    };
  }

  return {
    canPack: order.shipment?.status !== "PACKED",
    canDispatch: true,
    blockReason: null,
  };
}

async function advanceOrderStatusStepwiseTx(
  tx: Prisma.TransactionClient,
  orderId: string,
  currentOrderStatus: OrderStatus,
  targetShipmentStatus: ShipmentStatus
): Promise<OrderStatus> {
  const desired = resolveOrderTargetStatusForShipment(currentOrderStatus, targetShipmentStatus);
  if (!desired) return currentOrderStatus;

  const steps = buildValidatedOrderTransitionSteps(currentOrderStatus, desired);
  let activeStatus = currentOrderStatus;

  for (const nextStep of steps) {
    const res = await tx.order.updateMany({
      where: { id: orderId, status: activeStatus },
      data: { status: nextStep },
    });
    if (res.count === 0) {
      throw new FulfilmentServiceError(
        "Order status changed concurrently while syncing shipment. Refresh and retry.",
        409
      );
    }
    activeStatus = nextStep;
  }

  return activeStatus;
}

function handleTrackingConflictError(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    throw new FulfilmentServiceError(
      "That tracking number or attempt key is already used by another shipment.",
      409,
      false,
      { trackingNumber: "Tracking number must be unique across shipments." }
    );
  }
  throw error;
}

export async function listFulfilmentQueue(): Promise<{
  orders: FulfilmentOrderDTO[];
  summary: FulfilmentSummaryDTO;
}> {
  const rows = await prisma.order.findMany({
    where: {
      status: { not: "CANCELLED" },
    },
    orderBy: [{ createdAt: "desc" }],
    take: 250,
    include: {
      items: true,
      shipment: {
        include: {
          events: {
            orderBy: { createdAt: "desc" },
            take: 15,
          },
        },
      },
    },
  });

  const orders: FulfilmentOrderDTO[] = rows.map((row) => {
    const eligibility = evaluateFulfilmentEligibility(row);
    return {
      orderId: row.id,
      orderNumber: row.orderNumber,
      orderStatus: row.status,
      paymentMethod: row.paymentMethod,
      paymentStatus: row.paymentStatus,
      total: Number(row.total.toString()),
      customerName: row.customerName,
      customerPhone: row.customerPhone,
      shippingAddress: row.shippingAddress,
      shippingCity: row.shippingCity,
      shippingState: row.shippingState,
      shippingPostalCode: row.shippingPostalCode,
      note: row.note,
      items: row.items.map((item) => ({
        id: item.id,
        variantId: item.variantId,
        productName: item.productName,
        variantLabel: item.variantLabel,
        sku: item.sku,
        quantity: item.quantity,
        unitPrice: Number(item.unitPrice.toString()),
        lineTotal: Number(item.lineTotal.toString()),
      })),
      shipment: row.shipment ? serializeShipment(row.shipment) : null,
      canPack: eligibility.canPack,
      canDispatch: eligibility.canDispatch,
      dispatchBlockReason: eligibility.blockReason,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  });

  return {
    orders,
    summary: {
      readyToPackCount: orders.filter(
        (o) =>
          (o.orderStatus === "CONFIRMED" || o.orderStatus === "PROCESSING") &&
          (!o.shipment || o.shipment.status === "PENDING")
      ).length,
      packedReadyCount: orders.filter((o) => o.shipment?.status === "PACKED").length,
      dispatchedCount: orders.filter(
        (o) =>
          o.shipment?.status === "PICKED_UP" ||
          o.shipment?.status === "IN_TRANSIT" ||
          o.shipment?.status === "OUT_FOR_DELIVERY"
      ).length,
      deliveredCount: orders.filter((o) => o.shipment?.status === "DELIVERED").length,
      exceptionCount: orders.filter(
        (o) => o.shipment?.status === "EXCEPTION" || o.shipment?.status === "RETURNED"
      ).length,
    },
  };
}

export async function packOrder(
  input: PackOrderInput,
  actorEmail: string
): Promise<ShipmentDTO> {
  return prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({
      where: { id: input.orderId },
      include: { shipment: { include: { events: true } } },
    });

    if (!order) {
      throw new FulfilmentServiceError("Order not found.", 404);
    }

    const eligibility = evaluateFulfilmentEligibility(order);
    if (!eligibility.canPack) {
      throw new FulfilmentServiceError(
        eligibility.blockReason ?? "Order cannot be marked packed in its current state.",
        409
      );
    }

    const now = new Date();
    const weight = input.weightKg ?? SHIPPING_FULFILMENT_DEFAULTS.weightKg;
    const lengthCm = input.lengthCm ?? SHIPPING_FULFILMENT_DEFAULTS.lengthCm;
    const breadthCm = input.breadthCm ?? SHIPPING_FULFILMENT_DEFAULTS.breadthCm;
    const heightCm = input.heightCm ?? SHIPPING_FULFILMENT_DEFAULTS.heightCm;

    const shipment = await tx.shipment.upsert({
      where: { orderId: order.id },
      create: {
        orderId: order.id,
        provider: "manual",
        status: "PACKED",
        weightKg: weight,
        lengthCm,
        breadthCm,
        heightCm,
        packedBy: actorEmail,
        packedAt: now,
      },
      update: {
        status: "PACKED",
        weightKg: weight,
        lengthCm,
        breadthCm,
        heightCm,
        packedBy: order.shipment?.packedBy ?? actorEmail,
        packedAt: order.shipment?.packedAt ?? now,
        lastError: null,
      },
    });

    await advanceOrderStatusStepwiseTx(tx, order.id, order.status, "PACKED");

    await tx.shipmentEvent.create({
      data: {
        shipmentId: shipment.id,
        orderId: order.id,
        source: "manual",
        provider: shipment.provider ?? "manual",
        externalEventId: `manual:pack:${order.id}:${crypto.randomUUID()}`,
        eventType: "shipment.packed",
        statusAfter: "PACKED",
        actor: actorEmail,
        note: input.note?.trim() || "Order picked and packed at studio.",
        occurredAt: now,
      },
    });

    await recordAuditLogTx(tx, {
      actor: actorEmail,
      action: "shipment.packed",
      entityType: "Shipment",
      entityId: shipment.id,
      beforeSummary: `order=${order.orderNumber} shipment=${order.shipment?.status ?? "NONE"}`,
      afterSummary: `order=${order.orderNumber} shipment=PACKED`,
      note: input.note?.trim() || null,
    });

    const refreshed = await tx.shipment.findUniqueOrThrow({
      where: { id: shipment.id },
      include: { events: { orderBy: { createdAt: "desc" } } },
    });
    return serializeShipment(refreshed);
  });
}

export async function dispatchOrderManually(
  input: ManualDispatchInput,
  actorEmail: string
): Promise<{ shipment: ShipmentDTO; deduplicated: boolean }> {
  try {
    const result = await prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({
        where: { id: input.orderId },
        include: { shipment: { include: { events: true } } },
      });

      if (!order) {
        throw new FulfilmentServiceError("Order not found.", 404);
      }

      if (
        input.idempotencyKey &&
        order.shipment?.dispatchAttemptKey === input.idempotencyKey &&
        order.shipment.trackingNumber
      ) {
        return {
          shipment: serializeShipment(order.shipment),
          deduplicated: true,
          orderNumber: order.orderNumber,
          eventId: order.shipment.events[0]?.id ?? order.shipment.id,
        };
      }

      const eligibility = evaluateFulfilmentEligibility(order);
      if (!eligibility.canDispatch) {
        throw new FulfilmentServiceError(
          eligibility.blockReason ?? "Order is not eligible for dispatch.",
          409
        );
      }

      const cleanTracking = input.trackingNumber.trim();
      const existingWithTracking = await tx.shipment.findUnique({
        where: { trackingNumber: cleanTracking },
        select: { id: true, orderId: true },
      });
      if (existingWithTracking && existingWithTracking.orderId !== order.id) {
        throw new FulfilmentServiceError(
          "That tracking number is already assigned to another order.",
          409,
          false,
          { trackingNumber: "Tracking number already assigned to another order." }
        );
      }

      const now = new Date();
      const weight = input.weightKg ?? SHIPPING_FULFILMENT_DEFAULTS.weightKg;
      const lengthCm = input.lengthCm ?? SHIPPING_FULFILMENT_DEFAULTS.lengthCm;
      const breadthCm = input.breadthCm ?? SHIPPING_FULFILMENT_DEFAULTS.breadthCm;
      const heightCm = input.heightCm ?? SHIPPING_FULFILMENT_DEFAULTS.heightCm;
      const attemptKey =
        input.idempotencyKey?.trim() || `manual:${order.id}:${crypto.randomUUID()}`;

      const shipment = await tx.shipment.upsert({
        where: { orderId: order.id },
        create: {
          orderId: order.id,
          provider: "manual",
          carrier: input.carrier.trim(),
          trackingNumber: cleanTracking,
          trackingUrl: input.trackingUrl?.trim() || null,
          dispatchAttemptKey: attemptKey,
          status: "PICKED_UP",
          weightKg: weight,
          lengthCm,
          breadthCm,
          heightCm,
          packedBy: actorEmail,
          packedAt: now,
          dispatchedBy: actorEmail,
          shippedAt: now,
          lastError: null,
        },
        update: {
          provider: "manual",
          carrier: input.carrier.trim(),
          trackingNumber: cleanTracking,
          trackingUrl: input.trackingUrl?.trim() || null,
          dispatchAttemptKey: attemptKey,
          status: "PICKED_UP",
          weightKg: weight,
          lengthCm,
          breadthCm,
          heightCm,
          packedBy: order.shipment?.packedBy ?? actorEmail,
          packedAt: order.shipment?.packedAt ?? now,
          dispatchedBy: actorEmail,
          shippedAt: now,
          lastError: null,
        },
      });

      await advanceOrderStatusStepwiseTx(tx, order.id, order.status, "PICKED_UP");

      const event = await tx.shipmentEvent.create({
        data: {
          shipmentId: shipment.id,
          orderId: order.id,
          source: "manual",
          provider: "manual",
          externalEventId: `manual:dispatch:${order.id}:${attemptKey}`,
          eventType: "shipment.dispatched",
          statusAfter: "PICKED_UP",
          actor: actorEmail,
          note:
            input.note?.trim() ||
            `Manually dispatched via ${input.carrier.trim()} (${cleanTracking}).`,
          occurredAt: now,
        },
      });

      await recordAuditLogTx(tx, {
        actor: actorEmail,
        action: "shipment.dispatched",
        entityType: "Shipment",
        entityId: shipment.id,
        beforeSummary: `order=${order.orderNumber} shipment=${order.shipment?.status ?? "NONE"}`,
        afterSummary: `order=${order.orderNumber} shipment=PICKED_UP carrier=${input.carrier.trim()} tracking=${cleanTracking}`,
        note: input.note?.trim() || null,
      });

      const refreshed = await tx.shipment.findUniqueOrThrow({
        where: { id: shipment.id },
        include: { events: { orderBy: { createdAt: "desc" } } },
      });

      return {
        shipment: serializeShipment(refreshed),
        deduplicated: false,
        orderId: order.id,
        orderNumber: order.orderNumber,
        customerEmail: order.customerEmail,
        customerPhone: order.customerPhone,
        eventId: event.id,
      };
    });

    if (!result.deduplicated) {
      await dispatchShipmentUpdateNotification({
        orderId: result.orderId,
        orderNumber: result.orderNumber,
        customerEmail: result.customerEmail,
        customerPhone: result.customerPhone,
        shipmentStatus: result.shipment.status,
        carrier: result.shipment.carrier,
        trackingNumber: result.shipment.trackingNumber,
        eventId: result.eventId,
      });
    }

    return { shipment: result.shipment, deduplicated: result.deduplicated };
  } catch (error) {
    handleTrackingConflictError(error);
  }
}

export async function checkOrderCarrierServiceability(
  orderId: string,
  weightKg: number = SHIPPING_FULFILMENT_DEFAULTS.weightKg
): Promise<ServiceabilityCheckDTO> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { shippingPostalCode: true, paymentMethod: true },
  });

  if (!order) {
    throw new FulfilmentServiceError("Order not found.", 404);
  }

  const provider = getShippingProvider();
  if (!provider) {
    return {
      providerId: "manual",
      serviceable: true,
      couriers: [],
      reason: "Manual shipping mode active. Enter courier & tracking manually at dispatch.",
    };
  }

  try {
    const result = await provider.checkServiceability({
      pickupPostcode: "560001",
      deliveryPostcode: order.shippingPostalCode,
      weightKg,
      isCod: order.paymentMethod === "CASH_ON_DELIVERY",
    });

    return {
      providerId: provider.providerId,
      serviceable: result.serviceable,
      couriers: result.couriers,
      reason: result.reason,
    };
  } catch (error) {
    if (error instanceof ShippingProviderError) {
      throw new FulfilmentServiceError(error.message, error.statusCode ?? 502, error.retryable);
    }
    throw error;
  }
}

export async function dispatchOrderViaCarrier(
  input: CarrierDispatchInput,
  actorEmail: string
): Promise<{ shipment: ShipmentDTO; deduplicated: boolean }> {
  const provider = getShippingProvider();
  if (!provider) {
    throw new FulfilmentServiceError(
      "No carrier provider is active (SHIPPING_PROVIDER=manual). Use manual dispatch instead.",
      400
    );
  }

  const order = await prisma.order.findUnique({
    where: { id: input.orderId },
    include: {
      items: true,
      shipment: { include: { events: true } },
    },
  });

  if (!order) {
    throw new FulfilmentServiceError("Order not found.", 404);
  }

  if (
    order.shipment?.dispatchAttemptKey === input.idempotencyKey &&
    order.shipment.trackingNumber
  ) {
    return {
      shipment: serializeShipment(order.shipment),
      deduplicated: true,
    };
  }

  const eligibility = evaluateFulfilmentEligibility(order);
  if (!eligibility.canDispatch) {
    throw new FulfilmentServiceError(
      eligibility.blockReason ?? "Order cannot be dispatched through carrier.",
      409
    );
  }

  const weightKg = input.weightKg ?? SHIPPING_FULFILMENT_DEFAULTS.weightKg;
  const lengthCm = input.lengthCm ?? SHIPPING_FULFILMENT_DEFAULTS.lengthCm;
  const breadthCm = input.breadthCm ?? SHIPPING_FULFILMENT_DEFAULTS.breadthCm;
  const heightCm = input.heightCm ?? SHIPPING_FULFILMENT_DEFAULTS.heightCm;

  let carrierResult;
  try {
    carrierResult = await provider.createShipmentOrder({
      orderNumber: order.orderNumber,
      orderDateIso: order.createdAt.toISOString(),
      pickupLocation: SHIPPING_FULFILMENT_DEFAULTS.pickupLocation,
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      customerEmail: order.customerEmail,
      shippingAddress: order.shippingAddress,
      shippingCity: order.shippingCity,
      shippingState: order.shippingState,
      shippingPostalCode: order.shippingPostalCode,
      paymentMethod: order.paymentMethod === "CASH_ON_DELIVERY" ? "COD" : "Prepaid",
      subtotalInr: Number(order.total.toString()),
      lengthCm,
      breadthCm,
      heightCm,
      weightKg,
      items: order.items.map((item) => ({
        name: `${item.productName} (${item.variantLabel})`,
        sku: item.sku,
        quantity: item.quantity,
        unitPriceInr: Number(item.unitPrice.toString()),
      })),
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Carrier shipment creation failed.";
    const retryable = error instanceof ShippingProviderError ? error.retryable : false;

    await prisma.$transaction(async (tx) => {
      const shipment = await tx.shipment.upsert({
        where: { orderId: order.id },
        create: {
          orderId: order.id,
          provider: provider.providerId,
          status: order.status === "PROCESSING" ? "PACKED" : "PENDING",
          weightKg,
          lengthCm,
          breadthCm,
          heightCm,
          lastError: message,
        },
        update: {
          provider: provider.providerId,
          weightKg,
          lengthCm,
          breadthCm,
          heightCm,
          lastError: message,
        },
      });

      await tx.shipmentEvent.create({
        data: {
          shipmentId: shipment.id,
          orderId: order.id,
          source: provider.providerId,
          provider: provider.providerId,
          externalEventId: `${provider.providerId}:create_failed:${order.id}:${crypto.randomUUID()}`,
          eventType: "carrier.create_failed",
          statusAfter: null,
          actor: actorEmail,
          note: message,
        },
      });
    });

    throw new FulfilmentServiceError(
      message,
      error instanceof ShippingProviderError ? (error.statusCode ?? 502) : 502,
      retryable
    );
  }

  try {
    const committed = await prisma.$transaction(async (tx) => {
      const latestOrder = await tx.order.findUniqueOrThrow({
        where: { id: order.id },
        include: { shipment: { include: { events: true } } },
      });

      if (
        latestOrder.shipment &&
        (Boolean(latestOrder.shipment.trackingNumber) ||
          isActiveOrCompletedShipmentStatus(latestOrder.shipment.status))
      ) {
        return {
          shipment: serializeShipment(latestOrder.shipment),
          deduplicated: true,
          eventId: latestOrder.shipment.events[0]?.id ?? latestOrder.shipment.id,
        };
      }

      const now = new Date();
      const trackingCode = carrierResult.awbCode || carrierResult.carrierShipmentId;
      const shipment = await tx.shipment.upsert({
        where: { orderId: order.id },
        create: {
          orderId: order.id,
          provider: carrierResult.provider,
          carrierOrderId: carrierResult.carrierOrderId,
          carrierShipmentId: carrierResult.carrierShipmentId,
          carrier: carrierResult.courierName ?? carrierResult.provider,
          trackingNumber: trackingCode,
          labelUrl: carrierResult.labelUrl,
          dispatchAttemptKey: input.idempotencyKey,
          status: "PICKED_UP",
          weightKg,
          lengthCm,
          breadthCm,
          heightCm,
          packedBy: actorEmail,
          packedAt: now,
          dispatchedBy: actorEmail,
          shippedAt: now,
          lastError: null,
        },
        update: {
          provider: carrierResult.provider,
          carrierOrderId: carrierResult.carrierOrderId,
          carrierShipmentId: carrierResult.carrierShipmentId,
          carrier: carrierResult.courierName ?? carrierResult.provider,
          trackingNumber: trackingCode,
          labelUrl: carrierResult.labelUrl,
          dispatchAttemptKey: input.idempotencyKey,
          status: "PICKED_UP",
          weightKg,
          lengthCm,
          breadthCm,
          heightCm,
          packedBy: latestOrder.shipment?.packedBy ?? actorEmail,
          packedAt: latestOrder.shipment?.packedAt ?? now,
          dispatchedBy: actorEmail,
          shippedAt: now,
          lastError: null,
        },
      });

      await advanceOrderStatusStepwiseTx(tx, order.id, latestOrder.status, "PICKED_UP");

      const event = await tx.shipmentEvent.create({
        data: {
          shipmentId: shipment.id,
          orderId: order.id,
          source: carrierResult.provider,
          provider: carrierResult.provider,
          externalEventId: `${carrierResult.provider}:created:${order.id}:${input.idempotencyKey}`,
          eventType: "carrier.shipment_created",
          statusAfter: "PICKED_UP",
          actor: actorEmail,
          note: `Carrier shipment created (${carrierResult.courierName ?? carrierResult.provider} · ${trackingCode}).`,
          occurredAt: now,
        },
      });

      await recordAuditLogTx(tx, {
        actor: actorEmail,
        action: "shipment.dispatched",
        entityType: "Shipment",
        entityId: shipment.id,
        beforeSummary: `order=${order.orderNumber} provider=${carrierResult.provider}`,
        afterSummary: `order=${order.orderNumber} shipment=PICKED_UP tracking=${trackingCode}`,
      });

      const refreshed = await tx.shipment.findUniqueOrThrow({
        where: { id: shipment.id },
        include: { events: { orderBy: { createdAt: "desc" } } },
      });

      return {
        shipment: serializeShipment(refreshed),
        deduplicated: carrierResult.deduplicated,
        eventId: event.id,
      };
    });

    if (!committed.deduplicated) {
      await dispatchShipmentUpdateNotification({
        orderId: order.id,
        orderNumber: order.orderNumber,
        customerEmail: order.customerEmail,
        customerPhone: order.customerPhone,
        shipmentStatus: committed.shipment.status,
        carrier: committed.shipment.carrier,
        trackingNumber: committed.shipment.trackingNumber,
        eventId: committed.eventId,
      });
    }

    return {
      shipment: committed.shipment,
      deduplicated: committed.deduplicated,
    };
  } catch (error) {
    handleTrackingConflictError(error);
  }
}

export async function updateShipmentStatusManual(
  input: ShipmentStatusUpdateInput,
  actorEmail: string
): Promise<ShipmentDTO> {
  const result = await prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({
      where: { id: input.orderId },
      include: { shipment: true },
    });

    if (!order || !order.shipment) {
      throw new FulfilmentServiceError("Shipment record not found for this order.", 404);
    }

    if (!canTransitionShipmentStatusPure(order.shipment.status, input.nextStatus)) {
      throw new FulfilmentServiceError(
        `Cannot transition shipment from ${SHIPMENT_STATUS_LABELS[order.shipment.status]} to ${SHIPMENT_STATUS_LABELS[input.nextStatus]}.`,
        400
      );
    }

    const now = new Date();
    const updatedCount = await tx.shipment.updateMany({
      where: { id: order.shipment.id, status: order.shipment.status },
      data: {
        status: input.nextStatus,
        shippedAt:
          input.nextStatus === "PICKED_UP" && !order.shipment.shippedAt
            ? now
            : order.shipment.shippedAt,
        deliveredAt:
          input.nextStatus === "DELIVERED" && !order.shipment.deliveredAt
            ? now
            : order.shipment.deliveredAt,
        lastError: input.nextStatus === "EXCEPTION" ? (input.note?.trim() ?? null) : null,
      },
    });

    if (updatedCount.count === 0) {
      throw new FulfilmentServiceError(
        "Shipment was updated concurrently. Refresh and review the latest state.",
        409
      );
    }

    await advanceOrderStatusStepwiseTx(tx, order.id, order.status, input.nextStatus);

    const event = await tx.shipmentEvent.create({
      data: {
        shipmentId: order.shipment.id,
        orderId: order.id,
        source: "manual",
        provider: order.shipment.provider ?? "manual",
        externalEventId: `manual:status:${order.shipment.id}:${input.nextStatus}:${crypto.randomUUID()}`,
        eventType: `shipment.${input.nextStatus.toLowerCase()}`,
        statusAfter: input.nextStatus,
        actor: actorEmail,
        location: input.location?.trim() || null,
        note:
          input.note?.trim() ||
          `Status updated to ${SHIPMENT_STATUS_LABELS[input.nextStatus]} by ${actorEmail}.`,
        occurredAt: now,
      },
    });

    await recordAuditLogTx(tx, {
      actor: actorEmail,
      action: "shipment.status_updated",
      entityType: "Shipment",
      entityId: order.shipment.id,
      beforeSummary: `order=${order.orderNumber} shipment=${order.shipment.status}`,
      afterSummary: `order=${order.orderNumber} shipment=${input.nextStatus}`,
      note: input.note?.trim() || input.location?.trim() || null,
    });

    const refreshed = await tx.shipment.findUniqueOrThrow({
      where: { id: order.shipment.id },
      include: { events: { orderBy: { createdAt: "desc" } } },
    });

    return {
      shipment: serializeShipment(refreshed),
      orderId: order.id,
      orderNumber: order.orderNumber,
      customerEmail: order.customerEmail,
      customerPhone: order.customerPhone,
      eventId: event.id,
    };
  });

  await dispatchShipmentUpdateNotification({
    orderId: result.orderId,
    orderNumber: result.orderNumber,
    customerEmail: result.customerEmail,
    customerPhone: result.customerPhone,
    shipmentStatus: result.shipment.status,
    carrier: result.shipment.carrier,
    trackingNumber: result.shipment.trackingNumber,
    eventId: result.eventId,
  });

  return result.shipment;
}

export async function syncShipmentTrackingFromCarrier(
  orderId: string,
  actorEmail: string
): Promise<{ shipment: ShipmentDTO; updated: boolean }> {
  const provider = getShippingProvider();
  if (!provider) {
    throw new FulfilmentServiceError(
      "Carrier sync requires SHIPPING_PROVIDER=mock or an authorized carrier provider.",
      400
    );
  }

  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { shipment: { include: { events: true } } },
  });

  if (!order || !order.shipment || !order.shipment.trackingNumber) {
    throw new FulfilmentServiceError("No carrier tracking number is linked to this order yet.", 404);
  }

  const tracking = await provider.getTrackingByAwb(order.shipment.trackingNumber);
  const latestEvent = tracking.events[tracking.events.length - 1];
  const syncResult = await applyNormalizedCarrierWebhook({
    provider: tracking.provider,
    externalEventId: `sync:${tracking.provider}:${order.shipment.trackingNumber}:${tracking.normalizedStatus}:${latestEvent?.timestampIso ?? "latest"}`,
    awbCode: tracking.awbCode,
    orderNumberHint: order.orderNumber,
    normalizedStatus: tracking.normalizedStatus,
    rawStatusLabel: tracking.rawStatusLabel,
    courierName: tracking.courierName,
    trackingUrl: tracking.trackingUrl,
    occurredAtIso: latestEvent?.timestampIso ?? new Date().toISOString(),
    summary: `Carrier sync (${actorEmail}): ${tracking.rawStatusLabel}`,
  });

  const refreshed = await prisma.shipment.findUniqueOrThrow({
    where: { id: order.shipment.id },
    include: { events: { orderBy: { createdAt: "desc" } } },
  });

  return {
    shipment: serializeShipment(refreshed),
    updated: syncResult.outcome === "applied",
  };
}

export async function applyNormalizedCarrierWebhook(
  event: NormalizedShippingWebhookEvent
): Promise<{
  outcome: "applied" | "deduplicated" | "ignored_stale" | "not_found";
  orderNumber?: string;
  statusAfter?: ShipmentStatus;
}> {
  let matchedOrder = event.awbCode
    ? await prisma.shipment.findUnique({
        where: { trackingNumber: event.awbCode },
        include: { order: true },
      })
    : null;

  if (!matchedOrder && event.orderNumberHint) {
    const orderByNumber = await prisma.order.findUnique({
      where: { orderNumber: event.orderNumberHint },
      include: { shipment: { include: { order: true } } },
    });
    matchedOrder = orderByNumber?.shipment ?? null;
  }

  if (!matchedOrder) {
    return { outcome: "not_found" };
  }

  try {
    const txResult = await prisma.$transaction(async (tx) => {
      const existingEvent = await tx.shipmentEvent.findUnique({
        where: { externalEventId: event.externalEventId },
        select: { id: true, statusAfter: true },
      });

      if (existingEvent) {
        return {
          outcome: "deduplicated" as const,
          orderNumber: matchedOrder.order.orderNumber,
          statusAfter: existingEvent.statusAfter ?? matchedOrder.status,
          eventId: existingEvent.id,
        };
      }

      const freshShipment = await tx.shipment.findUniqueOrThrow({
        where: { id: matchedOrder.id },
        include: { order: true },
      });

      const incomingStatus = event.normalizedStatus as ShipmentStatus;
      const transitionCheck = evaluateCarrierShipmentTransition(
        freshShipment.status,
        incomingStatus
      );
      const occurredAt = event.occurredAtIso ? new Date(event.occurredAtIso) : new Date();
      const safeOccurredAt = Number.isNaN(occurredAt.getTime()) ? new Date() : occurredAt;

      if (transitionCheck.action !== "apply") {
        await tx.shipmentEvent.create({
          data: {
            shipmentId: freshShipment.id,
            orderId: freshShipment.orderId,
            source: "carrier_webhook",
            provider: event.provider,
            externalEventId: event.externalEventId,
            eventType: `webhook.ignored.${incomingStatus.toLowerCase()}`,
            statusAfter: freshShipment.status,
            actor: "carrier-webhook",
            note: transitionCheck.reason,
            occurredAt: safeOccurredAt,
          },
        });

        return {
          outcome:
            transitionCheck.action === "ignore_duplicate"
              ? ("deduplicated" as const)
              : ("ignored_stale" as const),
          orderNumber: freshShipment.order.orderNumber,
          statusAfter: freshShipment.status,
          eventId: event.externalEventId,
        };
      }

      const updatedCount = await tx.shipment.updateMany({
        where: { id: freshShipment.id, status: freshShipment.status },
        data: {
          status: incomingStatus,
          carrier: freshShipment.carrier ?? event.courierName ?? event.provider,
          trackingUrl: freshShipment.trackingUrl ?? event.trackingUrl,
          shippedAt:
            (incomingStatus === "PICKED_UP" ||
              incomingStatus === "IN_TRANSIT" ||
              incomingStatus === "OUT_FOR_DELIVERY") &&
            !freshShipment.shippedAt
              ? safeOccurredAt
              : freshShipment.shippedAt,
          deliveredAt:
            incomingStatus === "DELIVERED" && !freshShipment.deliveredAt
              ? safeOccurredAt
              : freshShipment.deliveredAt,
          lastError: incomingStatus === "EXCEPTION" ? event.summary : null,
        },
      });

      if (updatedCount.count === 0) {
        return {
          outcome: "deduplicated" as const,
          orderNumber: freshShipment.order.orderNumber,
          statusAfter: freshShipment.status,
          eventId: event.externalEventId,
        };
      }

      await advanceOrderStatusStepwiseTx(
        tx,
        freshShipment.orderId,
        freshShipment.order.status,
        incomingStatus
      );

      const createdEvent = await tx.shipmentEvent.create({
        data: {
          shipmentId: freshShipment.id,
          orderId: freshShipment.orderId,
          source: "carrier_webhook",
          provider: event.provider,
          externalEventId: event.externalEventId,
          eventType: `webhook.${incomingStatus.toLowerCase()}`,
          statusAfter: incomingStatus,
          actor: "carrier-webhook",
          note: event.summary,
          occurredAt: safeOccurredAt,
        },
      });

      return {
        outcome: "applied" as const,
        orderId: freshShipment.orderId,
        orderNumber: freshShipment.order.orderNumber,
        customerEmail: freshShipment.order.customerEmail,
        customerPhone: freshShipment.order.customerPhone,
        statusAfter: incomingStatus,
        carrier: freshShipment.carrier ?? event.courierName ?? event.provider,
        trackingNumber: freshShipment.trackingNumber,
        eventId: createdEvent.id,
      };
    });

    if (txResult.outcome === "applied") {
      await dispatchShipmentUpdateNotification({
        orderId: txResult.orderId,
        orderNumber: txResult.orderNumber,
        customerEmail: txResult.customerEmail,
        customerPhone: txResult.customerPhone,
        shipmentStatus: txResult.statusAfter,
        carrier: txResult.carrier ?? null,
        trackingNumber: txResult.trackingNumber ?? null,
        eventId: txResult.eventId,
      });
    }

    return {
      outcome: txResult.outcome,
      orderNumber: txResult.orderNumber,
      statusAfter: txResult.statusAfter,
    };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return {
        outcome: "deduplicated",
        orderNumber: matchedOrder.order.orderNumber,
        statusAfter: matchedOrder.status,
      };
    }
    throw error;
  }
}
