import type { FulfilmentOrderDTO } from "@/features/shipping/types";

export interface ConsolidatedPickItem {
  sku: string;
  productName: string;
  variantLabel: string;
  totalQuantity: number;
  orderNumbers: string[];
}

export interface ConsolidatedPickListResult {
  orderNumbers: string[];
  totalOrders: number;
  totalUnits: number;
  items: ConsolidatedPickItem[];
}

export function buildConsolidatedPickList(
  orders: readonly FulfilmentOrderDTO[]
): ConsolidatedPickListResult {
  const bySku = new Map<string, ConsolidatedPickItem>();
  const orderNumbers: string[] = [];
  let totalUnits = 0;

  for (const order of orders) {
    orderNumbers.push(order.orderNumber);
    for (const item of order.items) {
      totalUnits += item.quantity;
      const existing = bySku.get(item.sku);
      if (existing) {
        existing.totalQuantity += item.quantity;
        if (!existing.orderNumbers.includes(order.orderNumber)) {
          existing.orderNumbers.push(order.orderNumber);
        }
      } else {
        bySku.set(item.sku, {
          sku: item.sku,
          productName: item.productName,
          variantLabel: item.variantLabel,
          totalQuantity: item.quantity,
          orderNumbers: [order.orderNumber],
        });
      }
    }
  }

  const items = Array.from(bySku.values()).sort(
    (a, b) => b.totalQuantity - a.totalQuantity || a.sku.localeCompare(b.sku)
  );

  return {
    orderNumbers,
    totalOrders: orders.length,
    totalUnits,
    items,
  };
}
