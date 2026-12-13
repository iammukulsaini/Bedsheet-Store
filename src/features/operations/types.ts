import type {
  NotificationChannel,
  OrderStatus,
  OutboxStatus,
  PaymentMethod,
  PaymentStatus,
  ReturnRequestStatus,
  ReturnRequestType,
  ReturnStockOutcome,
} from "@/generated/prisma/enums";

export interface NotificationOutboxDTO {
  id: string;
  orderId: string | null;
  orderNumber: string | null;
  provider: string;
  channel: NotificationChannel;
  recipientMasked: string;
  eventType: string;
  idempotencyKey: string;
  subject: string;
  body: string;
  status: OutboxStatus;
  attempts: number;
  lastError: string | null;
  sentAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReturnRequestItemDTO {
  id: string;
  orderItemId: string;
  variantId: string | null;
  sku: string;
  productName: string;
  variantLabel: string;
  quantity: number;
}

export interface ReturnRequestDTO {
  id: string;
  orderId: string;
  orderNumber: string;
  orderStatus: OrderStatus;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  orderTotalInr: number;
  alreadyRefundedInr: number;
  customerName: string;
  type: ReturnRequestType;
  status: ReturnRequestStatus;
  reason: string;
  customerNote: string | null;
  adminNote: string | null;
  requestedBy: string;
  handledBy: string | null;
  stockOutcome: ReturnStockOutcome;
  restockedAt: string | null;
  refundAmount: number | null;
  refundMethod: string | null;
  refundReference: string | null;
  refundedAt: string | null;
  items: ReturnRequestItemDTO[];
  createdAt: string;
  updatedAt: string;
}

export interface PublicReturnSummaryDTO {
  id: string;
  type: ReturnRequestType;
  status: ReturnRequestStatus;
  reason: string;
  stockOutcome: ReturnStockOutcome;
  refundAmount: number | null;
  refundedAt: string | null;
  createdAt: string;
}

export interface AuditLogDTO {
  id: string;
  actor: string;
  action: string;
  entityType: string;
  entityId: string;
  beforeSummary: string | null;
  afterSummary: string | null;
  note: string | null;
  createdAt: string;
}

export interface CustomerListRowDTO {
  id: string;
  fullName: string;
  phoneMasked: string;
  emailMasked: string | null;
  orderCount: number;
  totalSpentInr: number;
  lastOrderNumber: string | null;
  lastOrderAt: string | null;
}

export interface CustomerDetailDTO {
  id: string;
  fullName: string;
  phone: string | null;
  email: string | null;
  addresses: {
    id: string;
    label: string | null;
    addressLine1: string;
    addressLine2: string | null;
    city: string;
    state: string;
    postalCode: string;
  }[];
  orders: {
    id: string;
    orderNumber: string;
    status: OrderStatus;
    paymentStatus: PaymentStatus;
    total: number;
    createdAt: string;
  }[];
}

export interface OperationsSummaryReportDTO {
  fromDate: string;
  toDate: string;
  totalOrdersInRange: number;
  grossRevenueInr: number;
  paidRevenueInr: number;
  cancelledCountInRange: number;
  ordersByStatus: { status: OrderStatus; count: number }[];
  topSellers: {
    sku: string;
    productName: string;
    variantLabel: string;
    unitsSold: number;
    revenueInr: number;
  }[];
  lowStockItems: {
    sku: string;
    productName: string;
    size: string;
    colour: string;
    stockOnHand: number;
  }[];
  packingMetrics: {
    shippedCountInRange: number;
    medianPackingHours: number | null;
    within24hCount: number;
  };
  repeatBuyerMetrics: {
    activeCustomerCount: number;
    repeatCustomerCount: number;
    repeatOrderRatePct: number;
  };
}

export type OperationsActionResult<T = void> =
  | { ok: true; data: T }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };
