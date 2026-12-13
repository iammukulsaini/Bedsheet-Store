"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/guards";
import { orderStatusUpdateSchema } from "@/features/orders/schemas/checkout";
import type { OrderActionResult, OrderDTO } from "@/features/orders/types";
import { OrderServiceError, updateAdminOrderStatus } from "@/server/orders/order-service";

export async function updateOrderStatusAction(rawInput: {
  orderId: string;
  nextStatus: string;
  reason?: string;
}): Promise<OrderActionResult<{ order: OrderDTO; stockRestored: boolean }>> {
  const session = await requireAdmin();

  const parsed = orderStatusUpdateSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid order status update.",
    };
  }

  try {
    const result = await updateAdminOrderStatus(
      parsed.data.orderId,
      parsed.data.nextStatus,
      session.user.email,
      parsed.data.reason
    );
    revalidatePath("/store-desk");
    revalidatePath("/store-desk/orders");
    revalidatePath("/store-desk/fulfilment");
    revalidatePath("/store-desk/operations");
    revalidatePath("/store-desk/payments");
    revalidatePath("/store-desk/inventory");
    revalidatePath("/", "layout");
    return { ok: true, data: result };
  } catch (error) {
    if (error instanceof OrderServiceError) {
      return {
        ok: false,
        error: error.message,
        fieldErrors: error.fieldErrors,
      };
    }

    return {
      ok: false,
      error: error instanceof Error ? error.message : "Could not update order status.",
    };
  }
}
