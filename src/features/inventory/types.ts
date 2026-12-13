import type { InventoryReason, ProductStatus } from "@/generated/prisma/enums";

export interface InventoryVariantRowDTO {
  variantId: string;
  productId: string;
  productName: string;
  productStatus: ProductStatus;
  categoryName: string;
  sku: string;
  size: string;
  colour: string;
  isActive: boolean;
  stockOnHand: number;
  ledgerBalance: number;
  isReconciled: boolean;
  lastMovementAt: string | null;
}

export interface InventoryMovementDTO {
  id: string;
  variantId: string;
  productName: string;
  sku: string;
  size: string;
  colour: string;
  quantity: number;
  reason: InventoryReason;
  reference: string | null;
  note: string | null;
  createdAt: string;
}

export interface InventorySummaryDTO {
  totalVariants: number;
  totalUnitsOnHand: number;
  lowStockCount: number;
  outOfStockCount: number;
  unreconciledCount: number;
}

export interface InventoryDashboardData {
  variants: InventoryVariantRowDTO[];
  movements: InventoryMovementDTO[];
  summary: InventorySummaryDTO;
}

export type InventoryActionResult<T = void> =
  | { ok: true; data: T }
  | {
      ok: false;
      error: string;
      fieldErrors?: Record<string, string>;
    };
