import type { InventoryReason } from "@/generated/prisma/enums";

export const LOW_STOCK_THRESHOLD = 5;
export const STOCK_RESERVATION_WINDOW_MINUTES = 15;

export const INVENTORY_REASON_META: Record<
  InventoryReason,
  {
    label: string;
    direction: "in" | "out" | "either";
    description: string;
  }
> = {
  PURCHASE: {
    label: "Restock / Purchase",
    direction: "in",
    description: "New stock received from supplier or dye house.",
  },
  RETURN: {
    label: "Customer Return",
    direction: "in",
    description: "Returned items inspected and placed back on the shelf.",
  },
  ADJUSTMENT: {
    label: "Stock Correction",
    direction: "either",
    description: "Cycle-count correction (positive or negative).",
  },
  DAMAGED: {
    label: "Damaged / Spoilage",
    direction: "out",
    description: "Units removed due to fabric defects or storage damage.",
  },
  SALE: {
    label: "Sale / Order",
    direction: "out",
    description: "Units deducted for an order or manual offline sale.",
  },
};
