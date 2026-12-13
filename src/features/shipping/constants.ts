import type { ShipmentStatus } from "@/generated/prisma/enums";
import {
  ALLOWED_SHIPMENT_STATUS_TRANSITIONS,
  canTransitionShipmentStatusPure,
  type ShipmentLifecycleStatus,
} from "@/features/shipping/transitions";

export const SHIPMENT_STATUS_LABELS: Record<ShipmentStatus, string> = {
  PENDING: "Awaiting pack",
  PACKED: "Packed & ready",
  PICKED_UP: "Shipped / Picked up",
  IN_TRANSIT: "In transit",
  OUT_FOR_DELIVERY: "Out for delivery",
  DELIVERED: "Delivered",
  EXCEPTION: "Delivery exception",
  RETURNED: "Returned to origin",
};

/**
 * Temporary Phase 8 studio defaults. Owner can adjust or override per parcel
 * on /store-desk/fulfilment until live carrier policies are finalized.
 */
export const SHIPPING_FULFILMENT_DEFAULTS = {
  isTemporaryDefault: true,
  weightKg: 1.2,
  lengthCm: 35,
  breadthCm: 28,
  heightCm: 8,
  pickupLocation: process.env.SHIPROCKET_PICKUP_LOCATION?.trim() || "Primary",
  dispatchAddressPlaceholder:
    "Primary Studio Dispatch (Temporary Placeholder), Bengaluru, Karnataka — 560001",
  returnsAddressPlaceholder:
    "Primary Studio Returns (Temporary Placeholder), Bengaluru, Karnataka — 560001",
} as const;

export function getNextShipmentStatuses(
  current: ShipmentStatus
): readonly ShipmentLifecycleStatus[] {
  return ALLOWED_SHIPMENT_STATUS_TRANSITIONS[current];
}

export function canTransitionShipmentStatus(
  current: ShipmentStatus,
  next: ShipmentStatus
): boolean {
  return canTransitionShipmentStatusPure(current, next);
}
