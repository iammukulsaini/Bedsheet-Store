import type {
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  ShipmentStatus,
} from "@/generated/prisma/enums";
import type { OrderItemSnapshotDTO } from "@/features/orders/types";
import type { ShippingProviderId } from "@/server/shipping/shipping-provider";

export interface ShipmentEventDTO {
  id: string;
  source: string;
  provider: string;
  externalEventId: string;
  eventType: string;
  statusAfter: ShipmentStatus | null;
  actor: string | null;
  location: string | null;
  note: string | null;
  occurredAt: string | null;
  createdAt: string;
}

export interface ShipmentDTO {
  id: string;
  orderId: string;
  provider: string | null;
  carrierOrderId: string | null;
  carrierShipmentId: string | null;
  carrier: string | null;
  trackingNumber: string | null;
  trackingUrl: string | null;
  labelUrl: string | null;
  dispatchAttemptKey: string | null;
  status: ShipmentStatus;
  weightKg: number | null;
  lengthCm: number | null;
  breadthCm: number | null;
  heightCm: number | null;
  lastError: string | null;
  packedBy: string | null;
  packedAt: string | null;
  dispatchedBy: string | null;
  shippedAt: string | null;
  deliveredAt: string | null;
  createdAt: string;
  updatedAt: string;
  events: ShipmentEventDTO[];
}

export interface FulfilmentOrderDTO {
  orderId: string;
  orderNumber: string;
  orderStatus: OrderStatus;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  total: number;
  customerName: string;
  customerPhone: string;
  shippingAddress: string;
  shippingCity: string;
  shippingState: string;
  shippingPostalCode: string;
  note: string | null;
  items: OrderItemSnapshotDTO[];
  shipment: ShipmentDTO | null;
  canPack: boolean;
  canDispatch: boolean;
  dispatchBlockReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FulfilmentSummaryDTO {
  readyToPackCount: number;
  packedReadyCount: number;
  dispatchedCount: number;
  deliveredCount: number;
  exceptionCount: number;
}

export interface ServiceabilityCheckDTO {
  providerId: ShippingProviderId;
  serviceable: boolean;
  couriers: {
    courierId: string;
    courierName: string;
    estimatedDays: number | null;
    rateInr: number | null;
    codSupported: boolean;
  }[];
  reason?: string;
}

export type ShippingActionResult<T = void> =
  | { ok: true; data: T }
  | {
      ok: false;
      error: string;
      retryable?: boolean;
      fieldErrors?: Record<string, string>;
    };
