import type {
  NotificationChannel,
  OutboxStatus,
  ReturnRequestStatus,
  ReturnRequestType,
  ReturnStockOutcome,
} from "@/generated/prisma/enums";
import { DEFAULT_RETURN_WINDOW_DAYS } from "@/features/operations/rules";

export const SUPPORT_PLACEHOLDERS = {
  isTemporary: true,
  supportEmail: process.env.STORE_SUPPORT_EMAIL?.trim() || "support@example.invalid (Placeholder)",
  supportPhone: process.env.STORE_SUPPORT_PHONE?.trim() || "+91-0000000000 (Placeholder)",
  notificationModeNote:
    "Notification outbox uses MockNotificationProvider (console/DB outbox only). Live Email/SMS/WhatsApp providers remain disconnected until owner selection.",
  returnWindowDays: DEFAULT_RETURN_WINDOW_DAYS,
  returnPolicyNote: `Temporary Phase 9 policy: Delivered orders can request a return or exchange within ${DEFAULT_RETURN_WINDOW_DAYS} days; restocked items post one RETURN movement and refunds cannot exceed paid amount.`,
} as const;

export const OUTBOX_STATUS_LABELS: Record<OutboxStatus, string> = {
  QUEUED: "Queued",
  SENT: "Sent (Mock/Log)",
  FAILED: "Failed",
};

export const NOTIFICATION_CHANNEL_LABELS: Record<NotificationChannel, string> = {
  CONSOLE: "Console / Log",
  EMAIL: "Email (Stub)",
  SMS: "SMS (Stub)",
  WHATSAPP: "WhatsApp (Stub)",
};

export const RETURN_TYPE_LABELS: Record<ReturnRequestType, string> = {
  RETURN: "Return & Refund",
  EXCHANGE: "Exchange",
};

export const RETURN_STATUS_LABELS: Record<ReturnRequestStatus, string> = {
  REQUESTED: "Requested",
  APPROVED: "Approved",
  REJECTED: "Rejected",
  RECEIVED: "Items received",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};

export const RETURN_STOCK_OUTCOME_LABELS: Record<ReturnStockOutcome, string> = {
  PENDING: "Pending inspection",
  RESTOCK: "Restock (+stock)",
  DAMAGED: "Damaged (no restock)",
  DISCARD: "Discard (no restock)",
};
