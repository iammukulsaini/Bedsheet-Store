import "server-only";

import { LOW_STOCK_THRESHOLD } from "@/features/inventory/constants";
import type { StockAdjustmentInput } from "@/features/inventory/schemas/inventory";
import type {
  InventoryDashboardData,
  InventoryMovementDTO,
  InventoryVariantRowDTO,
} from "@/features/inventory/types";
import { prisma } from "@/lib/prisma";
import { recordAuditLogTx } from "@/server/operations/audit-service";

export class InventoryServiceError extends Error {
  constructor(
    message: string,
    public readonly fieldErrors?: Record<string, string>
  ) {
    super(message);
    this.name = "InventoryServiceError";
  }
}

export async function getInventoryDashboardData(): Promise<InventoryDashboardData> {
  const [variants, movementSums, recentMovements] = await Promise.all([
    prisma.productVariant.findMany({
      orderBy: [
        { stockOnHand: "asc" },
        { product: { name: "asc" } },
        { size: "asc" },
      ],
      include: {
        product: {
          select: {
            id: true,
            name: true,
            status: true,
            category: { select: { name: true } },
          },
        },
        inventoryMovements: {
          orderBy: { createdAt: "desc" },
          take: 1,
          select: { createdAt: true },
        },
      },
    }),
    prisma.inventoryMovement.groupBy({
      by: ["variantId"],
      _sum: { quantity: true },
    }),
    prisma.inventoryMovement.findMany({
      orderBy: { createdAt: "desc" },
      take: 250,
      include: {
        variant: {
          select: {
            sku: true,
            size: true,
            colour: true,
            product: { select: { name: true } },
          },
        },
      },
    }),
  ]);

  const ledgerByVariantId = new Map(
    movementSums.map((row) => [row.variantId, row._sum.quantity ?? 0])
  );

  let totalUnitsOnHand = 0;
  let lowStockCount = 0;
  let outOfStockCount = 0;
  let unreconciledCount = 0;

  const variantRows: InventoryVariantRowDTO[] = variants.map((variant) => {
    const ledgerBalance = ledgerByVariantId.get(variant.id) ?? 0;
    const isReconciled = variant.stockOnHand === ledgerBalance;

    if (variant.isActive) {
      totalUnitsOnHand += variant.stockOnHand;
      if (variant.stockOnHand === 0) {
        outOfStockCount += 1;
      } else if (variant.stockOnHand <= LOW_STOCK_THRESHOLD) {
        lowStockCount += 1;
      }
    }

    if (!isReconciled) {
      unreconciledCount += 1;
    }

    return {
      variantId: variant.id,
      productId: variant.product.id,
      productName: variant.product.name,
      productStatus: variant.product.status,
      categoryName: variant.product.category.name,
      sku: variant.sku,
      size: variant.size,
      colour: variant.colour,
      isActive: variant.isActive,
      stockOnHand: variant.stockOnHand,
      ledgerBalance,
      isReconciled,
      lastMovementAt: variant.inventoryMovements[0]?.createdAt.toISOString() ?? null,
    };
  });

  const movements: InventoryMovementDTO[] = recentMovements.map((movement) => ({
    id: movement.id,
    variantId: movement.variantId,
    productName: movement.variant.product.name,
    sku: movement.variant.sku,
    size: movement.variant.size,
    colour: movement.variant.colour,
    quantity: movement.quantity,
    reason: movement.reason,
    reference: movement.reference,
    note: movement.note,
    createdAt: movement.createdAt.toISOString(),
  }));

  return {
    variants: variantRows,
    movements,
    summary: {
      totalVariants: variantRows.length,
      totalUnitsOnHand,
      lowStockCount,
      outOfStockCount,
      unreconciledCount,
    },
  };
}

function buildActorReference(customReference: string | null | undefined, actorEmail: string): string {
  const cleanRef = customReference?.trim();
  return cleanRef ? `${cleanRef} · ${actorEmail}` : `ADMIN · ${actorEmail}`;
}

export async function applyInventoryAdjustment(
  input: StockAdjustmentInput,
  actorEmail: string
): Promise<{ variantId: string; newStockOnHand: number }> {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.productVariant.findUnique({
      where: { id: input.variantId },
      select: { id: true, sku: true, stockOnHand: true },
    });

    if (!existing) {
      throw new InventoryServiceError("Variant not found.");
    }

    let updatedStock: number;

    if (input.quantity < 0) {
      const deductAmount = Math.abs(input.quantity);
      const updated = await tx.productVariant.updateMany({
        where: {
          id: existing.id,
          stockOnHand: { gte: deductAmount },
        },
        data: {
          stockOnHand: { decrement: deductAmount },
        },
      });

      if (updated.count === 0) {
        throw new InventoryServiceError(
          `Cannot deduct ${deductAmount} units from ${existing.sku}; stock cannot go below zero.`,
          {
            quantity: `Stock cannot go below zero (current stock: ${existing.stockOnHand}).`,
          }
        );
      }

      const refreshed = await tx.productVariant.findUniqueOrThrow({
        where: { id: existing.id },
        select: { stockOnHand: true },
      });
      updatedStock = refreshed.stockOnHand;
    } else {
      const updated = await tx.productVariant.update({
        where: { id: existing.id },
        data: {
          stockOnHand: { increment: input.quantity },
        },
        select: { stockOnHand: true },
      });
      updatedStock = updated.stockOnHand;
    }

    await tx.inventoryMovement.create({
      data: {
        variantId: existing.id,
        quantity: input.quantity,
        reason: input.reason,
        reference: buildActorReference(input.reference, actorEmail),
        note: input.note?.trim() ? input.note.trim() : null,
      },
    });

    await recordAuditLogTx(tx, {
      actor: actorEmail,
      action: "inventory.adjusted",
      entityType: "ProductVariant",
      entityId: existing.id,
      beforeSummary: `sku=${existing.sku} stock=${existing.stockOnHand}`,
      afterSummary: `sku=${existing.sku} stock=${updatedStock} delta=${input.quantity >= 0 ? `+${input.quantity}` : input.quantity} reason=${input.reason}`,
      note: input.note?.trim() || input.reference?.trim() || null,
    });

    return {
      variantId: existing.id,
      newStockOnHand: updatedStock,
    };
  });
}
