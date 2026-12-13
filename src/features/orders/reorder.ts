import type { HydratedCartLine, OrderItemSnapshotDTO } from "@/features/orders/types";

export interface ReorderAddableItem {
  variantId: string;
  productName: string;
  sku: string;
  quantity: number;
  maxStock: number;
  unitPrice: number;
  cappedFromRequested: boolean;
}

export interface ReorderSkippedItem {
  sku: string;
  productName: string;
  reason: string;
}

export interface ReorderSelectionResult {
  addableItems: ReorderAddableItem[];
  skippedItems: ReorderSkippedItem[];
}

export function buildReorderSelectionPure(
  orderItems: readonly Pick<
    OrderItemSnapshotDTO,
    "variantId" | "productName" | "sku" | "quantity"
  >[],
  hydratedLines: readonly HydratedCartLine[]
): ReorderSelectionResult {
  const byVariant = new Map<string, HydratedCartLine>();
  for (const line of hydratedLines) {
    byVariant.set(line.variantId, line);
  }

  const addableItems: ReorderAddableItem[] = [];
  const skippedItems: ReorderSkippedItem[] = [];

  for (const item of orderItems) {
    if (!item.variantId) {
      skippedItems.push({
        sku: item.sku,
        productName: item.productName,
        reason: "Variant is no longer in the catalog.",
      });
      continue;
    }

    const live = byVariant.get(item.variantId);
    if (!live || live.acceptedQuantity <= 0 || live.stockOnHand <= 0) {
      skippedItems.push({
        sku: item.sku,
        productName: item.productName,
        reason: live?.issue ?? "Currently out of stock or unavailable.",
      });
      continue;
    }

    addableItems.push({
      variantId: live.variantId,
      productName: live.productName,
      sku: live.sku,
      quantity: live.acceptedQuantity,
      maxStock: live.stockOnHand,
      unitPrice: live.unitPrice,
      cappedFromRequested: live.acceptedQuantity < item.quantity,
    });
  }

  return {
    addableItems,
    skippedItems,
  };
}
