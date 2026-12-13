import type {
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  ShipmentStatus,
} from "@/generated/prisma/enums";
import type { PublicReturnSummaryDTO } from "@/features/operations/types";
import type { ShipmentDTO } from "@/features/shipping/types";

export interface CartClientItem {
  variantId: string;
  quantity: number;
}

export interface HydratedCartLine {
  variantId: string;
  productId: string;
  productName: string;
  productSlug: string;
  imageUrl: string | null;
  imageAlt: string;
  size: string;
  colour: string;
  sku: string;
  requestedQuantity: number;
  acceptedQuantity: number;
  stockOnHand: number;
  unitPrice: number;
  lineTotal: number;
  isAvailable: boolean;
  issue: string | null;
}

export interface ServerCartSummary {
  items: HydratedCartLine[];
  itemCount: number;
  subtotal: number;
  shippingFee: number;
  discount: number;
  total: number;
  appliedCouponCode?: string | null;
  couponError?: string | null;
  hasIssues: boolean;
}

export interface OrderItemSnapshotDTO {
  id: string;
  variantId: string | null;
  productName: string;
  variantLabel: string;
  sku: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface OrderDTO {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  currency: string;
  subtotal: number;
  shippingFee: number;
  discount: number;
  total: number;
  couponCode?: string | null;
  customerName: string;
  customerEmail: string | null;
  customerPhone: string;
  shippingAddress: string;
  shippingCity: string;
  shippingState: string;
  shippingPostalCode: string;
  shippingCountry: string;
  note: string | null;
  cancellationReason?: string | null;
  cancelledBy?: string | null;
  cancelledAt?: string | null;
  items: OrderItemSnapshotDTO[];
  shipment?: ShipmentDTO | null;
  publicShipment?: PublicShipmentDTO | null;
  publicReturns?: PublicReturnSummaryDTO[];
  createdAt: string;
  updatedAt: string;
}

export interface PublicShipmentEventDTO {
  id: string;
  status: ShipmentStatus | null;
  label: string;
  location: string | null;
  occurredAt: string;
}

export interface PublicShipmentDTO {
  carrier: string | null;
  trackingNumber: string | null;
  trackingUrl: string | null;
  status: ShipmentStatus;
  packedAt: string | null;
  shippedAt: string | null;
  deliveredAt: string | null;
  events: PublicShipmentEventDTO[];
}

export interface TrackedOrderDTO {
  orderNumber: string;
  status: OrderStatus;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  currency: string;
  subtotal: number;
  shippingFee: number;
  total: number;
  shippingCity: string;
  shippingState: string;
  items: OrderItemSnapshotDTO[];
  shipment: PublicShipmentDTO | null;
  returnRequests?: PublicReturnSummaryDTO[];
  receiptUrl: string;
  createdAt: string;
  updatedAt: string;
}

export type OrderActionResult<T = void> =
  | { ok: true; data: T }
  | {
      ok: false;
      error: string;
      fieldErrors?: Record<string, string>;
    };
