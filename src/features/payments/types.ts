import type { OrderStatus, PaymentMethod, PaymentStatus } from "@/generated/prisma/enums";
import type { CodPolicyPublicStatus } from "@/features/payments/cod-policy";

export type { CodPolicyPublicStatus };

export type OnlineGatewayProvider = "phonepe" | "razorpay";

export interface RazorpayPublicStatus {
  configured: boolean;
  publicKeyId: string | null;
  missingEnvVars: string[];
}

export interface PhonePePublicStatus {
  configured: boolean;
  env: "sandbox" | "production";
  missingEnvVars: string[];
}

export interface PaymentGatewayPublicStatus {
  configured: boolean;
  activeProviders: OnlineGatewayProvider[];
  defaultProvider: OnlineGatewayProvider | null;
  configuredMode: "auto" | "phonepe" | "razorpay" | "both";
  razorpay: RazorpayPublicStatus;
  phonepe: PhonePePublicStatus;
  codPolicy: CodPolicyPublicStatus;
}

export interface PaymentEventDTO {
  id: string;
  provider: string;
  externalEventId: string;
  eventType: string;
  statusAfter: PaymentStatus | null;
  payloadSummary: string | null;
  receivedAt: string;
}

export interface PaymentReconciliationDTO {
  id: string;
  orderId: string;
  orderNumber: string;
  orderStatus: OrderStatus;
  paymentMethod: PaymentMethod;
  status: PaymentStatus;
  provider: string | null;
  gatewayOrderId: string | null;
  providerPaymentId: string | null;
  gatewaySignatureVerified: boolean;
  methodDetail: string | null;
  amount: number;
  currency: string;
  failureReason: string | null;
  paidAt: string | null;
  refundId: string | null;
  refundAmount: number | null;
  refundedAt: string | null;
  codConfirmedAt: string | null;
  codConfirmedBy: string | null;
  customerName: string;
  customerPhone: string;
  createdAt: string;
  updatedAt: string;
  events: PaymentEventDTO[];
}

export interface PaymentReconciliationSummaryDTO {
  totalPayments: number;
  paidCount: number;
  paidAmountInr: number;
  pendingCount: number;
  codAwaitingCount: number;
  failedCount: number;
  refundOrReversalCount: number;
}

export type PaymentActionResult<T = void> =
  | { ok: true; data: T }
  | {
      ok: false;
      error: string;
    };
