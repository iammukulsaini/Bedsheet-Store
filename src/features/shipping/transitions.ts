export type ShipmentLifecycleStatus =
  | "PENDING"
  | "PACKED"
  | "PICKED_UP"
  | "IN_TRANSIT"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "EXCEPTION"
  | "RETURNED";

export type OrderLifecycleStatus =
  | "PENDING"
  | "CONFIRMED"
  | "PROCESSING"
  | "SHIPPED"
  | "DELIVERED"
  | "CANCELLED"
  | "RETURNED";

export const ALLOWED_SHIPMENT_STATUS_TRANSITIONS: Record<
  ShipmentLifecycleStatus,
  readonly ShipmentLifecycleStatus[]
> = {
  PENDING: ["PACKED", "PICKED_UP", "IN_TRANSIT", "EXCEPTION"],
  PACKED: ["PICKED_UP", "IN_TRANSIT", "EXCEPTION"],
  PICKED_UP: ["IN_TRANSIT", "OUT_FOR_DELIVERY", "DELIVERED", "EXCEPTION", "RETURNED"],
  IN_TRANSIT: ["OUT_FOR_DELIVERY", "DELIVERED", "EXCEPTION", "RETURNED"],
  OUT_FOR_DELIVERY: ["DELIVERED", "EXCEPTION", "RETURNED"],
  EXCEPTION: ["PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY", "DELIVERED", "RETURNED"],
  DELIVERED: ["RETURNED"],
  RETURNED: [],
};

const SHIPMENT_PROGRESS_RANK: Record<ShipmentLifecycleStatus, number> = {
  PENDING: 0,
  PACKED: 1,
  PICKED_UP: 2,
  IN_TRANSIT: 3,
  OUT_FOR_DELIVERY: 4,
  DELIVERED: 5,
  EXCEPTION: 3,
  RETURNED: 6,
};

export function canTransitionShipmentStatusPure(
  current: ShipmentLifecycleStatus,
  next: ShipmentLifecycleStatus
): boolean {
  if (current === next) return false;
  return ALLOWED_SHIPMENT_STATUS_TRANSITIONS[current].includes(next);
}

/**
 * Prevents stale or out-of-order carrier webhooks (e.g. PICKED_UP after IN_TRANSIT
 * or DELIVERED) from moving shipment status backward.
 */
export function evaluateCarrierShipmentTransition(
  current: ShipmentLifecycleStatus,
  incoming: ShipmentLifecycleStatus
): { action: "apply" | "ignore_duplicate" | "ignore_stale"; reason: string } {
  if (current === incoming) {
    return { action: "ignore_duplicate", reason: `Shipment is already ${current}.` };
  }

  if (current === "RETURNED") {
    return { action: "ignore_stale", reason: "Shipment is already RETURNED (terminal)." };
  }

  if (current === "DELIVERED" && incoming !== "RETURNED") {
    return {
      action: "ignore_stale",
      reason: `Ignored stale ${incoming} event after DELIVERED.`,
    };
  }

  if (!canTransitionShipmentStatusPure(current, incoming)) {
    return {
      action: "ignore_stale",
      reason: `Ignored invalid/out-of-order transition ${current} -> ${incoming}.`,
    };
  }

  if (
    incoming !== "EXCEPTION" &&
    incoming !== "RETURNED" &&
    current !== "EXCEPTION" &&
    SHIPMENT_PROGRESS_RANK[incoming] < SHIPMENT_PROGRESS_RANK[current]
  ) {
    return {
      action: "ignore_stale",
      reason: `Ignored regression from ${current} to ${incoming}.`,
    };
  }

  return { action: "apply", reason: "Valid forward transition." };
}

export function isActiveOrCompletedShipmentStatus(status: ShipmentLifecycleStatus): boolean {
  return status !== "PENDING" && status !== "PACKED";
}

const ORDER_FORWARD_PATH: readonly OrderLifecycleStatus[] = [
  "PENDING",
  "CONFIRMED",
  "PROCESSING",
  "SHIPPED",
  "DELIVERED",
  "RETURNED",
];

/**
 * Computes the validated target OrderStatus matching a ShipmentLifecycleStatus.
 * Returns null if the order should not advance automatically (e.g. PENDING/EXCEPTION/CANCELLED).
 */
export function resolveOrderTargetStatusForShipment(
  currentOrderStatus: OrderLifecycleStatus,
  shipmentStatus: ShipmentLifecycleStatus
): OrderLifecycleStatus | null {
  if (currentOrderStatus === "CANCELLED" || currentOrderStatus === "RETURNED") {
    return null;
  }

  let desired: OrderLifecycleStatus | null = null;
  if (shipmentStatus === "PACKED") {
    desired = "PROCESSING";
  } else if (
    shipmentStatus === "PICKED_UP" ||
    shipmentStatus === "IN_TRANSIT" ||
    shipmentStatus === "OUT_FOR_DELIVERY"
  ) {
    desired = "SHIPPED";
  } else if (shipmentStatus === "DELIVERED") {
    desired = "DELIVERED";
  } else if (shipmentStatus === "RETURNED") {
    desired = "RETURNED";
  }

  if (!desired) {
    return null;
  }

  const currentIdx = ORDER_FORWARD_PATH.indexOf(currentOrderStatus);
  const desiredIdx = ORDER_FORWARD_PATH.indexOf(desired);
  if (currentIdx === -1 || desiredIdx === -1 || desiredIdx <= currentIdx) {
    return null;
  }

  // Must start from at least CONFIRMED before shipping/packing; PENDING orders require confirmation first.
  if (currentOrderStatus === "PENDING") {
    return null;
  }

  return desired;
}

/**
 * Walks one step at a time along the allowed forward order lifecycle
 * (e.g. CONFIRMED -> PROCESSING -> SHIPPED) so multi-hop carrier updates never bypass transitions.
 */
export function buildValidatedOrderTransitionSteps(
  currentOrderStatus: OrderLifecycleStatus,
  targetOrderStatus: OrderLifecycleStatus
): OrderLifecycleStatus[] {
  const startIdx = ORDER_FORWARD_PATH.indexOf(currentOrderStatus);
  const endIdx = ORDER_FORWARD_PATH.indexOf(targetOrderStatus);
  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) {
    return [];
  }

  if (currentOrderStatus === "PENDING") {
    return [];
  }

  return ORDER_FORWARD_PATH.slice(startIdx + 1, endIdx + 1);
}
