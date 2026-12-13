"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/guards";
import type { PaymentActionResult } from "@/features/payments/types";
import {
  confirmCodOrder,
  markCodPaymentCollected,
  PaymentServiceError,
  reconcilePaymentWithGateway,
} from "@/server/payments/payment-service";

function revalidatePaymentRoutes() {
  revalidatePath("/store-desk");
  revalidatePath("/store-desk/orders");
  revalidatePath("/store-desk/payments");
  revalidatePath("/store-desk/inventory");
  revalidatePath("/", "layout");
}

function handlePaymentError<T>(error: unknown, fallback: string): PaymentActionResult<T> {
  if (error instanceof PaymentServiceError) {
    return { ok: false, error: error.message };
  }
  return {
    ok: false,
    error: error instanceof Error ? error.message : fallback,
  };
}

export async function confirmCodOrderAction(orderId: string): Promise<PaymentActionResult> {
  const session = await requireAdmin();
  if (!orderId.trim()) {
    return { ok: false, error: "Order ID is required." };
  }

  try {
    await confirmCodOrder(orderId, session.user.email);
    revalidatePaymentRoutes();
    return { ok: true, data: undefined };
  } catch (error) {
    return handlePaymentError(error, "Could not confirm COD order.");
  }
}

export async function markCodCollectedAction(orderId: string): Promise<PaymentActionResult> {
  const session = await requireAdmin();
  if (!orderId.trim()) {
    return { ok: false, error: "Order ID is required." };
  }

  try {
    await markCodPaymentCollected(orderId, session.user.email);
    revalidatePaymentRoutes();
    return { ok: true, data: undefined };
  } catch (error) {
    return handlePaymentError(error, "Could not mark COD payment collected.");
  }
}

export async function reconcilePaymentAction(
  paymentId: string
): Promise<PaymentActionResult<{ outcome: string }>> {
  await requireAdmin();
  if (!paymentId.trim()) {
    return { ok: false, error: "Payment ID is required." };
  }

  try {
    const result = await reconcilePaymentWithGateway(paymentId);
    revalidatePaymentRoutes();
    return { ok: true, data: { outcome: result.outcome } };
  } catch (error) {
    return handlePaymentError(error, "Could not reconcile payment with gateway.");
  }
}
