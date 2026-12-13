import { z } from "zod";

export const cancelOrderWithReasonSchema = z.object({
  orderId: z.string().trim().min(1, "Order ID is required."),
  reason: z
    .string()
    .trim()
    .min(3, "Enter a cancellation reason (at least 3 characters).")
    .max(300, "Cancellation reason must be 300 characters or fewer."),
});

export const returnItemInputSchema = z.object({
  orderItemId: z.string().trim().min(1, "Order item ID is required."),
  quantity: z.coerce.number().int().min(1, "Quantity must be at least 1.").max(50),
});

export const createReturnRequestSchema = z.object({
  orderId: z.string().trim().min(1, "Order ID is required."),
  type: z.enum(["RETURN", "EXCHANGE"]).default("RETURN"),
  reason: z
    .string()
    .trim()
    .min(4, "Enter a return/exchange reason (at least 4 characters).")
    .max(300, "Reason must be 300 characters or fewer."),
  customerNote: z.string().trim().max(400).optional(),
  items: z.array(returnItemInputSchema).min(1, "Select at least one item."),
  idempotencyKey: z.string().trim().min(6).max(120).optional(),
});

export const guestReturnRequestSchema = z.object({
  orderNumber: z
    .string()
    .trim()
    .toUpperCase()
    .min(6, "Order number is required.")
    .max(40),
  customerPhone: z
    .string()
    .trim()
    .transform((v) => {
      const digits = v.replace(/\D/g, "");
      if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
      if (digits.length === 11 && digits.startsWith("0")) return digits.slice(1);
      return digits;
    })
    .refine((v) => /^[6-9]\d{9}$/.test(v), "Enter a valid 10-digit Indian mobile number."),
  type: z.enum(["RETURN", "EXCHANGE"]).default("RETURN"),
  reason: z
    .string()
    .trim()
    .min(4, "Enter a short reason for your request.")
    .max(300, "Reason must be 300 characters or fewer."),
  customerNote: z.string().trim().max(400).optional(),
  items: z.array(returnItemInputSchema).optional(),
  idempotencyKey: z.string().trim().min(6).max(120).optional(),
});

const optionalMoneySchema = z.preprocess(
  (v) => (v === "" || v === null || v === undefined ? undefined : v),
  z.coerce.number().finite().min(0).max(500_000).optional()
);

export const processReturnRequestSchema = z.object({
  returnRequestId: z.string().trim().min(1, "Return request ID is required."),
  nextStatus: z.enum(["REQUESTED", "APPROVED", "REJECTED", "RECEIVED", "COMPLETED", "CANCELLED"]),
  stockOutcome: z.enum(["PENDING", "RESTOCK", "DAMAGED", "DISCARD"]).optional(),
  adminNote: z.string().trim().max(400).optional(),
  refundAmount: optionalMoneySchema,
  refundMethod: z
    .enum(["manual_cod", "gateway_razorpay", "gateway_phonepe", "none"])
    .optional(),
  refundReference: z.string().trim().max(120).optional(),
});

export const recordRefundSchema = z.object({
  orderId: z.string().trim().min(1, "Order ID is required."),
  refundAmount: z.coerce
    .number()
    .finite()
    .positive("Refund amount must be greater than ₹0.")
    .max(500_000),
  refundMethod: z.enum(["manual_cod", "gateway_razorpay", "gateway_phonepe"]),
  refundReference: z.string().trim().max(120).optional(),
  note: z.string().trim().max(300).optional(),
});

export type CancelOrderWithReasonInput = z.infer<typeof cancelOrderWithReasonSchema>;
export type CreateReturnRequestInput = z.infer<typeof createReturnRequestSchema>;
export type GuestReturnRequestInput = z.infer<typeof guestReturnRequestSchema>;
export type ProcessReturnRequestInput = z.infer<typeof processReturnRequestSchema>;
export type RecordRefundInput = z.infer<typeof recordRefundSchema>;
