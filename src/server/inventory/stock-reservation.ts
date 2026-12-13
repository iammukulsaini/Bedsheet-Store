import "server-only";

import type { Prisma } from "@/generated/prisma/client";

export interface StockOrderLine {
  variantId: string;
  quantity: number;
  sku?: string;
}

export class InsufficientStockError extends Error {
  constructor(
    message: string,
    public readonly variantId: string
  ) {
    super(message);
    this.name = "InsufficientStockError";
  }
}

export class ReservationConflictError extends Error {
  constructor(
    message: string,
    public readonly orderReference: string
  ) {
    super(message);
    this.name = "ReservationConflictError";
  }
}

function reservationRef(orderReference: string): string {
  return `RESERVE:${orderReference.trim()}`;
}

function releaseRef(orderReference: string): string {
  return `RELEASE:${orderReference.trim()}`;
}

function consolidateLines(lines: StockOrderLine[]): StockOrderLine[] {
  const totals = new Map<string, StockOrderLine>();
  for (const line of lines) {
    if (!Number.isInteger(line.quantity) || line.quantity <= 0) {
      throw new InsufficientStockError(
        "Order line quantity must be a positive whole number.",
        line.variantId
      );
    }
    const existing = totals.get(line.variantId);
    if (existing) {
      existing.quantity += line.quantity;
    } else {
      totals.set(line.variantId, { ...line });
    }
  }
  // Sort by variantId so concurrent multi-item transactions lock rows in deterministic order.
  return Array.from(totals.values()).sort((a, b) => a.variantId.localeCompare(b.variantId));
}

/**
 * Atomically reserves stock inside a caller-owned Prisma transaction at checkout.
 * - Safe to retry: if an unreleased reservation already exists for `orderReference`,
 *   returns `{ status: "already_reserved" }` without deducting twice.
 * - Prevents overselling: conditional `stockOnHand >= quantity` ensures concurrent
 *   transactions cannot sell the last unit twice or drive stock negative.
 */
export async function reserveOrderStockTx(
  tx: Prisma.TransactionClient,
  lines: StockOrderLine[],
  orderReference: string
): Promise<{ status: "reserved" | "already_reserved" }> {
  const reserveKey = reservationRef(orderReference);
  const releaseKey = releaseRef(orderReference);

  const [existingReserve, existingRelease] = await Promise.all([
    tx.inventoryMovement.findFirst({
      where: { reference: reserveKey },
      select: { id: true },
    }),
    tx.inventoryMovement.findFirst({
      where: { reference: releaseKey },
      select: { id: true },
    }),
  ]);

  if (existingRelease) {
    throw new ReservationConflictError(
      `Reservation for ${orderReference} was already released.`,
      orderReference
    );
  }

  if (existingReserve) {
    return { status: "already_reserved" };
  }

  const ordered = consolidateLines(lines);

  for (const line of ordered) {
    const updated = await tx.productVariant.updateMany({
      where: {
        id: line.variantId,
        isActive: true,
        stockOnHand: { gte: line.quantity },
      },
      data: {
        stockOnHand: { decrement: line.quantity },
      },
    });

    if (updated.count === 0) {
      const label = line.sku ? `SKU ${line.sku}` : "the requested item";
      throw new InsufficientStockError(
        `Insufficient available stock for ${label}.`,
        line.variantId
      );
    }

    await tx.inventoryMovement.create({
      data: {
        variantId: line.variantId,
        quantity: -line.quantity,
        reason: "SALE",
        reference: reserveKey,
        note: "Pending checkout stock reservation",
      },
    });
  }

  return { status: "reserved" };
}

/**
 * Verifies and finalizes a pending stock reservation when payment succeeds.
 * - Safe to retry: since stock was already decremented atomically on reservation and
 *   `InventoryMovement` rows are immutable, repeated calls neither double-deduct nor
 *   mutate history.
 * - Throws `ReservationConflictError` if the reservation expired/released before a
 *   delayed payment confirmation arrived, so the payment handler can re-reserve or refund.
 */
export async function finalizeOrderStockReservationTx(
  tx: Prisma.TransactionClient,
  orderReference: string
): Promise<{ status: "finalized" }> {
  const reserveKey = reservationRef(orderReference);
  const releaseKey = releaseRef(orderReference);

  const [existingReserve, existingRelease] = await Promise.all([
    tx.inventoryMovement.findFirst({
      where: { reference: reserveKey },
      select: { id: true },
    }),
    tx.inventoryMovement.findFirst({
      where: { reference: releaseKey },
      select: { id: true },
    }),
  ]);

  if (existingRelease) {
    throw new ReservationConflictError(
      `Cannot finalize ${orderReference}: reservation was already released.`,
      orderReference
    );
  }

  if (!existingReserve) {
    throw new ReservationConflictError(
      `Cannot finalize ${orderReference}: no active stock reservation found.`,
      orderReference
    );
  }

  return { status: "finalized" };
}

/**
 * Atomically releases reserved stock inside a Prisma transaction when payment fails,
 * checkout is abandoned/expires, or an order is cancelled.
 * - Safe to retry: if `RELEASE:<orderReference>` already exists, returns
 *   `{ status: "already_released" }` without incrementing stock twice.
 * - Never creates phantom stock if no `RESERVE:<orderReference>` movement exists.
 */
export async function releaseOrderStockTx(
  tx: Prisma.TransactionClient,
  lines: StockOrderLine[],
  orderReference: string,
  note = "Stock released after order cancellation, expiry, or failed payment"
): Promise<{ status: "released" | "already_released" | "no_reservation" }> {
  const reserveKey = reservationRef(orderReference);
  const releaseKey = releaseRef(orderReference);

  const [existingReserve, existingRelease] = await Promise.all([
    tx.inventoryMovement.findFirst({
      where: { reference: reserveKey },
      select: { id: true },
    }),
    tx.inventoryMovement.findFirst({
      where: { reference: releaseKey },
      select: { id: true },
    }),
  ]);

  if (existingRelease) {
    return { status: "already_released" };
  }

  if (!existingReserve) {
    return { status: "no_reservation" };
  }

  const ordered = consolidateLines(lines);

  for (const line of ordered) {
    await tx.productVariant.update({
      where: { id: line.variantId },
      data: {
        stockOnHand: { increment: line.quantity },
      },
    });

    await tx.inventoryMovement.create({
      data: {
        variantId: line.variantId,
        quantity: line.quantity,
        reason: "RETURN",
        reference: releaseKey,
        note,
      },
    });
  }

  return { status: "released" };
}
