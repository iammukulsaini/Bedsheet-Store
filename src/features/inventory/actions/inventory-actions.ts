"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/guards";
import {
  stockAdjustmentSchema,
  type StockAdjustmentInput,
} from "@/features/inventory/schemas/inventory";
import type { InventoryActionResult } from "@/features/inventory/types";
import {
  applyInventoryAdjustment,
  InventoryServiceError,
} from "@/server/inventory/inventory-service";

function formatZodIssues(error: z.ZodError): Record<string, string> {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "_form";
    if (!fieldErrors[key]) {
      fieldErrors[key] = issue.message;
    }
  }
  return fieldErrors;
}

export async function adjustInventoryAction(
  rawInput: StockAdjustmentInput
): Promise<InventoryActionResult<{ variantId: string; newStockOnHand: number }>> {
  const session = await requireAdmin();

  const parsed = stockAdjustmentSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Please review the stock adjustment fields.",
      fieldErrors: formatZodIssues(parsed.error),
    };
  }

  try {
    const result = await applyInventoryAdjustment(parsed.data, session.user.email);
    revalidatePath("/store-desk");
    revalidatePath("/store-desk/products");
    revalidatePath("/store-desk/inventory");
    revalidatePath("/", "layout");
    return { ok: true, data: result };
  } catch (error) {
    if (error instanceof InventoryServiceError) {
      return {
        ok: false,
        error: error.message,
        fieldErrors: error.fieldErrors,
      };
    }

    return {
      ok: false,
      error: error instanceof Error ? error.message : "Could not record stock adjustment.",
    };
  }
}
