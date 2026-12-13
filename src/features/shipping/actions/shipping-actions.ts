"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  carrierDispatchSchema,
  manualDispatchSchema,
  packOrderSchema,
  shipmentStatusUpdateSchema,
  type CarrierDispatchInput,
  type ManualDispatchInput,
  type PackOrderInput,
  type ShipmentStatusUpdateInput,
} from "@/features/shipping/schemas/shipment";
import type {
  ServiceabilityCheckDTO,
  ShipmentDTO,
  ShippingActionResult,
} from "@/features/shipping/types";
import { requireAdmin } from "@/lib/auth/guards";
import { ADMIN_ROUTES } from "@/lib/routes";
import { getShippingProvider } from "@/server/shipping";
import {
  checkOrderCarrierServiceability,
  dispatchOrderManually,
  dispatchOrderViaCarrier,
  FulfilmentServiceError,
  packOrder,
  syncShipmentTrackingFromCarrier,
  updateShipmentStatusManual,
} from "@/server/shipping/fulfilment-service";
import {
  MockShippingProvider,
  type MockScenarioMode,
} from "@/server/shipping/mock-shipping-provider";

function revalidateFulfilmentRoutes() {
  revalidatePath(ADMIN_ROUTES.overview);
  revalidatePath(ADMIN_ROUTES.fulfilment);
  revalidatePath(ADMIN_ROUTES.orders);
  revalidatePath(ADMIN_ROUTES.payments);
  revalidatePath("/", "layout");
}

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

function handleShippingError<T>(error: unknown, fallback: string): ShippingActionResult<T> {
  if (error instanceof FulfilmentServiceError) {
    return {
      ok: false,
      error: error.message,
      retryable: error.retryable,
      fieldErrors: error.fieldErrors,
    };
  }

  return {
    ok: false,
    error: error instanceof Error ? error.message : fallback,
  };
}

export async function packOrderAction(
  rawInput: PackOrderInput
): Promise<ShippingActionResult<ShipmentDTO>> {
  const session = await requireAdmin();
  const parsed = packOrderSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Review parcel details before packing.",
      fieldErrors: formatZodIssues(parsed.error),
    };
  }

  try {
    const shipment = await packOrder(parsed.data, session.user.email);
    revalidateFulfilmentRoutes();
    return { ok: true, data: shipment };
  } catch (error) {
    return handleShippingError(error, "Could not mark order packed.");
  }
}

export async function manualDispatchOrderAction(
  rawInput: ManualDispatchInput
): Promise<ShippingActionResult<{ shipment: ShipmentDTO; deduplicated: boolean }>> {
  const session = await requireAdmin();
  const parsed = manualDispatchSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Check courier and tracking details.",
      fieldErrors: formatZodIssues(parsed.error),
    };
  }

  try {
    const result = await dispatchOrderManually(parsed.data, session.user.email);
    revalidateFulfilmentRoutes();
    return { ok: true, data: result };
  } catch (error) {
    return handleShippingError(error, "Could not dispatch shipment manually.");
  }
}

export async function carrierDispatchOrderAction(
  rawInput: CarrierDispatchInput
): Promise<ShippingActionResult<{ shipment: ShipmentDTO; deduplicated: boolean }>> {
  const session = await requireAdmin();
  const parsed = carrierDispatchSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Review carrier parcel details.",
      fieldErrors: formatZodIssues(parsed.error),
    };
  }

  try {
    const result = await dispatchOrderViaCarrier(parsed.data, session.user.email);
    revalidateFulfilmentRoutes();
    return { ok: true, data: result };
  } catch (error) {
    revalidateFulfilmentRoutes();
    return handleShippingError(error, "Could not create carrier shipment.");
  }
}

export async function updateShipmentStatusAction(
  rawInput: ShipmentStatusUpdateInput
): Promise<ShippingActionResult<ShipmentDTO>> {
  const session = await requireAdmin();
  const parsed = shipmentStatusUpdateSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid shipment status transition.",
      fieldErrors: formatZodIssues(parsed.error),
    };
  }

  try {
    const shipment = await updateShipmentStatusManual(parsed.data, session.user.email);
    revalidateFulfilmentRoutes();
    return { ok: true, data: shipment };
  } catch (error) {
    return handleShippingError(error, "Could not update shipment status.");
  }
}

export async function checkOrderServiceabilityAction(
  orderId: string,
  weightKg?: number
): Promise<ShippingActionResult<ServiceabilityCheckDTO>> {
  await requireAdmin();
  if (!orderId.trim()) {
    return { ok: false, error: "Order ID is required." };
  }

  try {
    const data = await checkOrderCarrierServiceability(orderId, weightKg);
    return { ok: true, data };
  } catch (error) {
    return handleShippingError(error, "Could not check courier serviceability.");
  }
}

export async function syncCarrierTrackingAction(
  orderId: string
): Promise<ShippingActionResult<{ shipment: ShipmentDTO; updated: boolean }>> {
  const session = await requireAdmin();
  if (!orderId.trim()) {
    return { ok: false, error: "Order ID is required." };
  }

  try {
    const result = await syncShipmentTrackingFromCarrier(orderId, session.user.email);
    revalidateFulfilmentRoutes();
    return { ok: true, data: result };
  } catch (error) {
    return handleShippingError(error, "Could not sync tracking from carrier.");
  }
}

export async function setMockShippingScenarioAction(
  mode: MockScenarioMode
): Promise<ShippingActionResult<{ mode: MockScenarioMode }>> {
  await requireAdmin();
  const provider = getShippingProvider();
  if (!(provider instanceof MockShippingProvider)) {
    return {
      ok: false,
      error: "Scenario simulation is only available when SHIPPING_PROVIDER=mock.",
    };
  }

  provider.setScenarioMode(mode);
  return { ok: true, data: { mode } };
}
