import type { ShipmentLifecycleStatus } from "./transitions.ts";

export interface RawShipmentForPublicProjection {
  carrier: string | null;
  trackingNumber: string | null;
  trackingUrl: string | null;
  status: ShipmentLifecycleStatus;
  packedAt: Date | string | null;
  shippedAt: Date | string | null;
  deliveredAt: Date | string | null;
  events: {
    id: string;
    eventType: string;
    statusAfter: ShipmentLifecycleStatus | null;
    location: string | null;
    occurredAt: Date | string | null;
    createdAt: Date | string;
  }[];
}

export interface SanitizedPublicShipment {
  carrier: string | null;
  trackingNumber: string | null;
  trackingUrl: string | null;
  status: ShipmentLifecycleStatus;
  packedAt: string | null;
  shippedAt: string | null;
  deliveredAt: string | null;
  events: {
    id: string;
    status: ShipmentLifecycleStatus | null;
    label: string;
    location: string | null;
    occurredAt: string;
  }[];
}

const PUBLIC_STATUS_LABELS: Record<ShipmentLifecycleStatus, string> = {
  PENDING: "Awaiting pack",
  PACKED: "Packed & ready",
  PICKED_UP: "Shipped / Picked up",
  IN_TRANSIT: "In transit",
  OUT_FOR_DELIVERY: "Out for delivery",
  DELIVERED: "Delivered",
  EXCEPTION: "Delivery exception",
  RETURNED: "Returned to origin",
};

function toIsoStringOrNull(value: Date | string | null): string | null {
  if (!value) return null;
  return typeof value === "string" ? value : value.toISOString();
}

/**
 * Strips internal admin fields (actor emails, dispatchAttemptKey, carrierOrderId,
 * lastError, internal notes) so buyer tracking receipts never leak internal data.
 */
export function projectPublicShipment(
  shipment: RawShipmentForPublicProjection | null | undefined
): SanitizedPublicShipment | null {
  if (!shipment) return null;

  const publicEvents = shipment.events
    .filter((ev) => ev.statusAfter !== null && ev.eventType !== "carrier.create_failed")
    .sort((a, b) => {
      const aTime = new Date(a.occurredAt ?? a.createdAt).getTime();
      const bTime = new Date(b.occurredAt ?? b.createdAt).getTime();
      return bTime - aTime;
    })
    .map((ev) => ({
      id: ev.id,
      status: ev.statusAfter,
      label: ev.statusAfter ? PUBLIC_STATUS_LABELS[ev.statusAfter] : "Shipment updated",
      location: ev.location,
      occurredAt: toIsoStringOrNull(ev.occurredAt ?? ev.createdAt) ?? "",
    }));

  return {
    carrier: shipment.carrier,
    trackingNumber: shipment.trackingNumber,
    trackingUrl: shipment.trackingUrl,
    status: shipment.status,
    packedAt: toIsoStringOrNull(shipment.packedAt),
    shippedAt: toIsoStringOrNull(shipment.shippedAt),
    deliveredAt: toIsoStringOrNull(shipment.deliveredAt),
    events: publicEvents,
  };
}
