import "server-only";

import crypto from "node:crypto";
import type { OrderStatus } from "@/generated/prisma/enums";
import {
  ALLOWED_ORDER_STATUS_TRANSITIONS,
  CHECKOUT_PLACEHOLDERS,
  ORDER_STATUS_LABELS,
} from "@/features/orders/constants";
import { validateCodEligibility } from "@/features/payments/constants";
import { resolveOnlineGatewayProvider } from "@/server/payments/gateway-registry";
import type { CheckoutSubmitInput } from "@/features/orders/schemas/checkout";
import type {
  CartClientItem,
  HydratedCartLine,
  OrderDTO,
  ServerCartSummary,
  TrackedOrderDTO,
} from "@/features/orders/types";
import { normalizeIndianPhone } from "@/features/orders/schemas/checkout";
import { prisma } from "@/lib/prisma";
import {
  InsufficientStockError,
  releaseOrderStockTx,
  reserveOrderStockTx,
} from "@/server/inventory/stock-reservation";
import {
  dispatchOrderConfirmation,
  dispatchOrderStatusNotification,
} from "@/server/notifications/order-confirmation";
import { recordAuditLogTx } from "@/server/operations/audit-service";
import { serializePublicReturns } from "@/server/operations/returns-service";
import {
  consumeCouponTx,
  CouponServiceError,
  releaseCouponUsageTx,
  resolveCouponPreview,
} from "@/server/orders/coupon-service";
import { signOrderReceiptToken, verifyOrderReceiptToken } from "@/server/orders/receipt-token";
import {
  serializePublicShipment,
  serializeShipment,
} from "@/server/shipping/fulfilment-service";

export class OrderServiceError extends Error {
  constructor(
    message: string,
    public readonly fieldErrors?: Record<string, string>,
    public readonly statusCode = 400
  ) {
    super(message);
    this.name = "OrderServiceError";
  }
}

function roundMoney(amount: number): number {
  return Math.round(amount * 100) / 100;
}

function consolidateClientItems(items: CartClientItem[]): CartClientItem[] {
  const byVariant = new Map<string, number>();
  for (const item of items) {
    const id = item.variantId.trim();
    if (!id || !Number.isInteger(item.quantity) || item.quantity <= 0) continue;
    byVariant.set(id, Math.min(50, (byVariant.get(id) ?? 0) + item.quantity));
  }
  return Array.from(byVariant.entries()).map(([variantId, quantity]) => ({
    variantId,
    quantity,
  }));
}

function generateOrderNumber(): string {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");
  const rand = crypto.randomBytes(4).toString("hex").toUpperCase();
  return `ML-${y}${m}${d}-${rand}`;
}

type PrismaOrderWithItems = Awaited<
  ReturnType<typeof prisma.order.findMany<{ include: { items: true } }>>
>[number];

function serializeOrder(order: PrismaOrderWithItems): OrderDTO {
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    status: order.status,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    currency: order.currency,
    subtotal: Number(order.subtotal.toString()),
    shippingFee: Number(order.shippingFee.toString()),
    discount: Number(order.discount.toString()),
    total: Number(order.total.toString()),
    couponCode: order.couponCode,
    customerName: order.customerName,
    customerEmail: order.customerEmail,
    customerPhone: order.customerPhone,
    shippingAddress: order.shippingAddress,
    shippingCity: order.shippingCity,
    shippingState: order.shippingState,
    shippingPostalCode: order.shippingPostalCode,
    shippingCountry: order.shippingCountry,
    note: order.note,
    cancellationReason: order.cancellationReason,
    cancelledBy: order.cancelledBy,
    cancelledAt: order.cancelledAt?.toISOString() ?? null,
    items: order.items.map((item) => ({
      id: item.id,
      variantId: item.variantId,
      productName: item.productName,
      variantLabel: item.variantLabel,
      sku: item.sku,
      quantity: item.quantity,
      unitPrice: Number(item.unitPrice.toString()),
      lineTotal: Number(item.lineTotal.toString()),
    })),
    createdAt: order.createdAt.toISOString(),
    updatedAt: order.updatedAt.toISOString(),
  };
}

/**
 * Recalculates every cart line price, availability, and order total on the server
 * directly from PostgreSQL. Client-submitted prices/totals are ignored.
 */
export async function hydrateCartFromServer(
  rawItems: CartClientItem[],
  rawCouponCode?: string
): Promise<ServerCartSummary> {
  const consolidated = consolidateClientItems(rawItems);
  if (consolidated.length === 0) {
    return {
      items: [],
      itemCount: 0,
      subtotal: 0,
      shippingFee: 0,
      discount: 0,
      total: 0,
      appliedCouponCode: null,
      couponError: null,
      hasIssues: false,
    };
  }

  const variants = await prisma.productVariant.findMany({
    where: {
      id: { in: consolidated.map((item) => item.variantId) },
    },
    include: {
      product: {
        include: {
          category: { select: { isActive: true } },
          images: { orderBy: { position: "asc" }, take: 1 },
        },
      },
    },
  });

  const variantById = new Map(variants.map((variant) => [variant.id, variant]));
  const lines: HydratedCartLine[] = [];
  let subtotal = 0;
  let itemCount = 0;
  let hasIssues = false;

  for (const reqItem of consolidated) {
    const variant = variantById.get(reqItem.variantId);
    if (!variant) {
      hasIssues = true;
      lines.push({
        variantId: reqItem.variantId,
        productId: "",
        productName: "Unavailable item",
        productSlug: "",
        imageUrl: null,
        imageAlt: "Unavailable item",
        size: "-",
        colour: "-",
        sku: "-",
        requestedQuantity: reqItem.quantity,
        acceptedQuantity: 0,
        stockOnHand: 0,
        unitPrice: 0,
        lineTotal: 0,
        isAvailable: false,
        issue: "This item is no longer in the catalog. Remove it to continue.",
      });
      continue;
    }

    const published =
      variant.isActive &&
      variant.product.status === "ACTIVE" &&
      variant.product.category.isActive;
    const unitPrice = Number(variant.price.toString());
    const stock = Math.max(0, variant.stockOnHand);

    let issue: string | null = null;
    let acceptedQuantity = reqItem.quantity;

    if (!published) {
      issue = "This product option is no longer available for purchase.";
      acceptedQuantity = 0;
      hasIssues = true;
    } else if (stock === 0) {
      issue = "Currently out of stock. Remove this item to continue.";
      acceptedQuantity = 0;
      hasIssues = true;
    } else if (reqItem.quantity > stock) {
      issue = `Only ${stock} available right now; update quantity to proceed.`;
      acceptedQuantity = stock;
      hasIssues = true;
    }

    const lineTotal = roundMoney(unitPrice * acceptedQuantity);
    if (published && stock > 0) {
      subtotal = roundMoney(subtotal + lineTotal);
      itemCount += acceptedQuantity;
    }

    const cover = variant.product.images[0] ?? null;

    lines.push({
      variantId: variant.id,
      productId: variant.product.id,
      productName: variant.product.name,
      productSlug: variant.product.slug,
      imageUrl: cover?.url ?? null,
      imageAlt: cover?.altText?.trim() || `${variant.product.name} bedsheet`,
      size: variant.size,
      colour: variant.colour,
      sku: variant.sku,
      requestedQuantity: reqItem.quantity,
      acceptedQuantity,
      stockOnHand: stock,
      unitPrice,
      lineTotal,
      isAvailable: published && stock > 0,
      issue,
    });
  }

  const shippingFee = itemCount > 0 ? CHECKOUT_PLACEHOLDERS.shippingFeeInr : 0;
  const couponPreview =
    itemCount > 0
      ? await resolveCouponPreview(rawCouponCode, subtotal)
      : { appliedCouponCode: null, discountInr: 0, couponError: null };
  const discount = couponPreview.discountInr;
  const total = roundMoney(Math.max(0, roundMoney(subtotal - discount)) + shippingFee);

  return {
    items: lines,
    itemCount,
    subtotal,
    shippingFee,
    discount,
    total,
    appliedCouponCode: couponPreview.appliedCouponCode,
    couponError: couponPreview.couponError,
    hasIssues,
  };
}

async function findExistingOrderByIdempotency(
  checkoutIdempotencyKey: string
): Promise<OrderDTO | null> {
  const existingOrder = await prisma.order.findUnique({
    where: { checkoutIdempotencyKey },
    include: { items: true },
  });

  return existingOrder ? serializeOrder(existingOrder) : null;
}

function isUniqueViolationOnIdempotency(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "P2002"
  );
}

/**
 * Atomically validates stock, recalculates totals from live database prices,
 * creates durable Order + OrderItem + Customer snapshots, and reserves stock
 * inside a single Prisma transaction with idempotency protection.
 */
export async function placeGuestOrder(input: CheckoutSubmitInput): Promise<{
  order: OrderDTO;
  receiptToken: string;
  deduplicated: boolean;
}> {
  const idempotencyKey = input.idempotencyKey.trim();

  // Fast-path idempotency check for retries
  const alreadyCreated = await findExistingOrderByIdempotency(idempotencyKey);
  if (alreadyCreated) {
    return {
      order: alreadyCreated,
      receiptToken: signOrderReceiptToken(alreadyCreated.id, alreadyCreated.orderNumber),
      deduplicated: true,
    };
  }

  let selectedOnlineProvider: "phonepe" | "razorpay" | null = null;
  if (input.paymentMethod !== "CASH_ON_DELIVERY") {
    selectedOnlineProvider = resolveOnlineGatewayProvider(input.gatewayProvider);
    if (!selectedOnlineProvider) {
      throw new OrderServiceError(
        "Online / UPI payment gateway credentials are not configured yet. Please choose Cash on Delivery or configure gateway keys in .env.",
        undefined,
        503
      );
    }
  }

  const consolidated = consolidateClientItems(input.items);
  if (consolidated.length === 0) {
    throw new OrderServiceError("Your cart is empty.");
  }

  const cleanEmail = input.customerEmail?.trim() ? input.customerEmail.trim().toLowerCase() : null;
  const formattedAddress = [input.addressLine1.trim(), input.addressLine2?.trim()]
    .filter(Boolean)
    .join(", ");

  let createdOrder: OrderDTO;

  try {
    createdOrder = await prisma.$transaction(async (tx) => {
      // Re-check inside transaction
      const existingInTx = await tx.order.findUnique({
        where: { checkoutIdempotencyKey: idempotencyKey },
        include: { items: true },
      });
      if (existingInTx) {
        return serializeOrder(existingInTx);
      }

      const variants = await tx.productVariant.findMany({
        where: {
          id: { in: consolidated.map((item) => item.variantId) },
        },
        include: {
          product: {
            include: {
              category: { select: { isActive: true } },
            },
          },
        },
      });

      const variantById = new Map(variants.map((variant) => [variant.id, variant]));
      let subtotal = 0;

      const orderItemsData: {
        variantId: string;
        productName: string;
        variantLabel: string;
        sku: string;
        quantity: number;
        unitPrice: number;
        lineTotal: number;
      }[] = [];

      for (const reqItem of consolidated) {
        const variant = variantById.get(reqItem.variantId);
        if (
          !variant ||
          !variant.isActive ||
          variant.product.status !== "ACTIVE" ||
          !variant.product.category.isActive
        ) {
          throw new OrderServiceError(
            "One or more items in your cart are no longer available. Review your cart and try again.",
            undefined,
            409
          );
        }

        if (variant.stockOnHand < reqItem.quantity) {
          throw new OrderServiceError(
            `Only ${variant.stockOnHand} unit(s) left for ${variant.product.name} (${variant.size} · ${variant.colour}).`,
            undefined,
            409
          );
        }

        const unitPrice = Number(variant.price.toString());
        const lineTotal = roundMoney(unitPrice * reqItem.quantity);
        subtotal = roundMoney(subtotal + lineTotal);

        orderItemsData.push({
          variantId: variant.id,
          productName: variant.product.name,
          variantLabel: `${variant.size} · ${variant.colour}`,
          sku: variant.sku,
          quantity: reqItem.quantity,
          unitPrice,
          lineTotal,
        });
      }

      let couponId: string | null = null;
      let couponCode: string | null = null;
      let discount = 0;

      if (input.couponCode?.trim()) {
        const applied = await consumeCouponTx(tx, input.couponCode, subtotal);
        couponId = applied.couponId;
        couponCode = applied.couponCode;
        discount = applied.discountInr;
      }

      const discountedSubtotal = Math.max(0, roundMoney(subtotal - discount));
      let shippingFee: number = CHECKOUT_PLACEHOLDERS.shippingFeeInr;
      const payableBeforeCodFee = roundMoney(discountedSubtotal + shippingFee);

      if (input.paymentMethod === "CASH_ON_DELIVERY") {
        const codCheck = validateCodEligibility(payableBeforeCodFee, input.shippingPostalCode);
        if (!codCheck.eligible) {
          throw new OrderServiceError(
            codCheck.reason ?? "Cash on Delivery is unavailable for this order.",
            undefined,
            400
          );
        }
        shippingFee = roundMoney(shippingFee + codCheck.codFeeInr);
      }

      const total = roundMoney(discountedSubtotal + shippingFee);
      const orderNumber = generateOrderNumber();

      // Match or create Customer snapshot without tripping email/phone unique constraints
      let customer = await tx.customer.findUnique({
        where: { phone: input.customerPhone },
      });
      if (!customer && cleanEmail) {
        customer = await tx.customer.findUnique({
          where: { email: cleanEmail },
        });
      }

      if (!customer) {
        customer = await tx.customer.create({
          data: {
            fullName: input.customerName,
            phone: input.customerPhone,
            email: cleanEmail,
            addresses: {
              create: {
                fullName: input.customerName,
                phone: input.customerPhone,
                addressLine1: input.addressLine1.trim(),
                addressLine2: input.addressLine2?.trim() || null,
                city: input.shippingCity.trim(),
                state: input.shippingState.trim(),
                postalCode: input.shippingPostalCode.trim(),
                country: "India",
                isDefault: true,
              },
            },
          },
        });
      }

      // Reserve inventory atomically before committing the order
      await reserveOrderStockTx(
        tx,
        orderItemsData.map((item) => ({
          variantId: item.variantId,
          quantity: item.quantity,
          sku: item.sku,
        })),
        orderNumber
      );

      const order = await tx.order.create({
        data: {
          orderNumber,
          checkoutIdempotencyKey: idempotencyKey,
          customerId: customer.id,
          status: "PENDING",
          paymentMethod: input.paymentMethod,
          paymentStatus: "PENDING",
          currency: "INR",
          subtotal,
          shippingFee,
          discount,
          total,
          couponId,
          couponCode,
          customerName: input.customerName,
          customerEmail: cleanEmail,
          customerPhone: input.customerPhone,
          shippingAddress: formattedAddress,
          shippingCity: input.shippingCity.trim(),
          shippingState: input.shippingState.trim(),
          shippingPostalCode: input.shippingPostalCode.trim(),
          shippingCountry: "India",
          note: input.note?.trim() || null,
          items: {
            create: orderItemsData,
          },
          payment: {
            create: {
              provider:
                input.paymentMethod === "CASH_ON_DELIVERY"
                  ? "cod"
                  : selectedOnlineProvider ?? "unconfigured",
              methodDetail:
                input.paymentMethod === "CASH_ON_DELIVERY" ? "cash_on_delivery" : null,
              status: "PENDING",
              amount: total,
              currency: "INR",
            },
          },
        },
        include: { items: true },
      });

      return serializeOrder(order);
    });
  } catch (error) {
    if (error instanceof InsufficientStockError) {
      throw new OrderServiceError(error.message, undefined, 409);
    }

    if (error instanceof CouponServiceError) {
      throw new OrderServiceError(
        error.message,
        { couponCode: error.message },
        error.statusCode
      );
    }

    if (isUniqueViolationOnIdempotency(error)) {
      const winner = await findExistingOrderByIdempotency(idempotencyKey);
      if (winner) {
        return {
          order: winner,
          receiptToken: signOrderReceiptToken(winner.id, winner.orderNumber),
          deduplicated: true,
        };
      }
    }

    throw error;
  }

  await dispatchOrderConfirmation({
    orderId: createdOrder.id,
    orderNumber: createdOrder.orderNumber,
    customerEmail: createdOrder.customerEmail,
    customerPhone: createdOrder.customerPhone,
    totalInr: createdOrder.total,
  });

  return {
    order: createdOrder,
    receiptToken: signOrderReceiptToken(createdOrder.id, createdOrder.orderNumber),
    deduplicated: false,
  };
}

export async function getOrderByNumberWithToken(
  orderNumber: string,
  token: string
): Promise<OrderDTO | null> {
  const order = await prisma.order.findUnique({
    where: { orderNumber },
    include: {
      items: true,
      shipment: {
        include: {
          events: { orderBy: { createdAt: "desc" } },
        },
      },
      returnRequests: {
        orderBy: { createdAt: "desc" },
      },
    },
  });

  if (!order) return null;
  if (!verifyOrderReceiptToken(order.id, order.orderNumber, token)) {
    return null;
  }

  return {
    ...serializeOrder(order),
    publicShipment: serializePublicShipment(order.shipment),
    publicReturns: serializePublicReturns(order.returnRequests),
  };
}

export async function lookupGuestOrder(
  orderNumber: string,
  normalizedPhone: string
): Promise<TrackedOrderDTO | null> {
  const order = await prisma.order.findUnique({
    where: { orderNumber: orderNumber.trim().toUpperCase() },
    include: {
      items: true,
      shipment: {
        include: {
          events: { orderBy: { createdAt: "desc" } },
        },
      },
      returnRequests: {
        orderBy: { createdAt: "desc" },
      },
    },
  });

  if (!order) return null;

  const storedPhone = normalizeIndianPhone(order.customerPhone);
  if (storedPhone !== normalizedPhone) {
    return null;
  }

  const token = signOrderReceiptToken(order.id, order.orderNumber);

  return {
    orderNumber: order.orderNumber,
    status: order.status,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    currency: order.currency,
    subtotal: Number(order.subtotal.toString()),
    shippingFee: Number(order.shippingFee.toString()),
    total: Number(order.total.toString()),
    shippingCity: order.shippingCity,
    shippingState: order.shippingState,
    items: order.items.map((item) => ({
      id: item.id,
      variantId: item.variantId,
      productName: item.productName,
      variantLabel: item.variantLabel,
      sku: item.sku,
      quantity: item.quantity,
      unitPrice: Number(item.unitPrice.toString()),
      lineTotal: Number(item.lineTotal.toString()),
    })),
    shipment: serializePublicShipment(order.shipment),
    returnRequests: serializePublicReturns(order.returnRequests),
    receiptUrl: `/orders/${encodeURIComponent(order.orderNumber)}?token=${encodeURIComponent(token)}`,
    createdAt: order.createdAt.toISOString(),
    updatedAt: order.updatedAt.toISOString(),
  };
}

export async function getOpenOrdersCount(): Promise<number> {
  return prisma.order.count({
    where: {
      status: { in: ["PENDING", "CONFIRMED", "PROCESSING"] },
    },
  });
}

export async function listAdminOrders(): Promise<{
  orders: OrderDTO[];
  summary: {
    totalOrders: number;
    pendingCount: number;
    activeCount: number;
    cancelledCount: number;
  };
}> {
  const orders = await prisma.order.findMany({
    orderBy: [{ createdAt: "desc" }],
    include: {
      items: true,
      shipment: {
        include: {
          events: { orderBy: { createdAt: "desc" } },
        },
      },
    },
    take: 250,
  });

  const serialized: OrderDTO[] = orders.map((order) => ({
    ...serializeOrder(order),
    shipment: order.shipment ? serializeShipment(order.shipment) : null,
  }));
  const pendingCount = serialized.filter((o) => o.status === "PENDING").length;
  const activeCount = serialized.filter((o) =>
    o.status === "PENDING" || o.status === "CONFIRMED" || o.status === "PROCESSING"
  ).length;
  const cancelledCount = serialized.filter((o) => o.status === "CANCELLED").length;

  return {
    orders: serialized,
    summary: {
      totalOrders: serialized.length,
      pendingCount,
      activeCount,
      cancelledCount,
    },
  };
}

/**
 * Transitions an order along validated `ALLOWED_ORDER_STATUS_TRANSITIONS`.
 * Uses an atomic conditional update on `status` and `releaseOrderStockTx`
 * so cancellation restores stock exactly once even under concurrent retries.
 */
export async function updateAdminOrderStatus(
  orderId: string,
  nextStatus: OrderStatus,
  actorEmail: string,
  reason?: string
): Promise<{ order: OrderDTO; stockRestored: boolean }> {
  const cleanReason = reason?.trim() || null;
  if (nextStatus === "CANCELLED" && (!cleanReason || cleanReason.length < 3)) {
    throw new OrderServiceError(
      "Enter a cancellation reason (at least 3 characters).",
      { reason: "Cancellation reason is required." },
      400
    );
  }

  const result = await prisma.$transaction(async (tx) => {
    const existing = await tx.order.findUnique({
      where: { id: orderId },
      include: { items: true },
    });

    if (!existing) {
      throw new OrderServiceError("Order not found.", undefined, 404);
    }

    const allowedNext = ALLOWED_ORDER_STATUS_TRANSITIONS[existing.status];
    if (!allowedNext.includes(nextStatus)) {
      throw new OrderServiceError(
        `Cannot move order ${existing.orderNumber} from ${ORDER_STATUS_LABELS[existing.status]} to ${ORDER_STATUS_LABELS[nextStatus]}.`,
        undefined,
        400
      );
    }

    const now = new Date();
    // Conditional update prevents concurrent duplicate cancellation or status races
    const updatedCount = await tx.order.updateMany({
      where: {
        id: existing.id,
        status: existing.status,
      },
      data: {
        status: nextStatus,
        ...(nextStatus === "CANCELLED"
          ? {
              cancellationReason: cleanReason,
              cancelledBy: actorEmail,
              cancelledAt: now,
            }
          : {}),
      },
    });

    if (updatedCount.count === 0) {
      throw new OrderServiceError(
        "Order status was updated concurrently. Refresh and review the latest status.",
        undefined,
        409
      );
    }

    let stockRestored = false;
    if (nextStatus === "CANCELLED") {
      const restorableLines = existing.items
        .filter((item): item is typeof item & { variantId: string } => Boolean(item.variantId))
        .map((item) => ({
          variantId: item.variantId,
          quantity: item.quantity,
          sku: item.sku,
        }));

      if (restorableLines.length > 0) {
        const releaseResult = await releaseOrderStockTx(
          tx,
          restorableLines,
          existing.orderNumber,
          `Order cancelled by ${actorEmail}: ${cleanReason}`
        );
        stockRestored = releaseResult.status === "released";
      }

      if (existing.couponId) {
        await releaseCouponUsageTx(tx, existing.couponId);
      }
    }

    await recordAuditLogTx(tx, {
      actor: actorEmail,
      action: nextStatus === "CANCELLED" ? "order.cancelled" : "order.status_updated",
      entityType: "Order",
      entityId: existing.id,
      beforeSummary: `order=${existing.orderNumber} status=${existing.status}`,
      afterSummary: `order=${existing.orderNumber} status=${nextStatus}${stockRestored ? " stockRestored=true" : ""}`,
      note: cleanReason,
    });

    const refreshed = await tx.order.findUniqueOrThrow({
      where: { id: existing.id },
      include: { items: true },
    });

    return {
      order: serializeOrder(refreshed),
      stockRestored,
    };
  });

  await dispatchOrderStatusNotification({
    orderId: result.order.id,
    orderNumber: result.order.orderNumber,
    customerEmail: result.order.customerEmail,
    customerPhone: result.order.customerPhone,
    nextStatus: result.order.status,
    reason: cleanReason,
  });

  return result;
}
