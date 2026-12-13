import { z } from "zod";
import { INDIAN_STATES_AND_UTS, validateDeliveryPincode } from "@/features/orders/constants";

const INDIAN_STATE_SET = new Set<string>(INDIAN_STATES_AND_UTS);

export const cartItemSchema = z.object({
  variantId: z.string().trim().min(1, "Variant ID is required."),
  quantity: z
    .number({ error: "Quantity must be a whole number." })
    .int("Quantity must be a whole number.")
    .min(1, "Quantity must be at least 1.")
    .max(50, "Maximum 50 units per variant in one order."),
});

export const cartPreviewSchema = z.object({
  items: z.array(cartItemSchema).max(50, "Too many items in cart."),
  couponCode: z.string().trim().max(40).optional().or(z.literal("")),
});

export function normalizeIndianPhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith("0")) {
    return digits.slice(1);
  }
  return digits;
}

export const checkoutSubmitSchema = z.object({
  idempotencyKey: z
    .string()
    .trim()
    .min(12, "Missing checkout request token.")
    .max(100, "Invalid checkout request token.")
    .regex(/^[A-Za-z0-9_-]+$/, "Invalid checkout request token."),
  items: z
    .array(cartItemSchema)
    .min(1, "Your cart is empty.")
    .max(50, "Maximum 50 line items per order."),
  customerName: z
    .string()
    .trim()
    .min(2, "Enter recipient full name.")
    .max(120, "Name must be 120 characters or fewer."),
  customerPhone: z
    .string()
    .trim()
    .transform(normalizeIndianPhone)
    .refine(
      (digits) => /^[6-9]\d{9}$/.test(digits),
      "Enter a valid 10-digit Indian mobile number."
    ),
  customerEmail: z
    .string()
    .trim()
    .email("Enter a valid email address.")
    .max(254)
    .optional()
    .or(z.literal("")),
  addressLine1: z
    .string()
    .trim()
    .min(5, "Enter house/flat number, building, and street.")
    .max(240, "Address line 1 is too long."),
  addressLine2: z
    .string()
    .trim()
    .max(240, "Address line 2 is too long.")
    .optional()
    .or(z.literal("")),
  shippingCity: z
    .string()
    .trim()
    .min(2, "Enter your city or town.")
    .max(100, "City name is too long."),
  shippingState: z
    .string()
    .trim()
    .refine((val) => INDIAN_STATE_SET.has(val), "Select an Indian state or union territory."),
  shippingPostalCode: z
    .string()
    .trim()
    .superRefine((pin, ctx) => {
      const check = validateDeliveryPincode(pin);
      if (!check.valid) {
        ctx.addIssue({
          code: "custom",
          message: check.reason ?? "Enter a valid 6-digit Indian PIN code.",
        });
      }
    }),
  paymentMethod: z.enum(["CASH_ON_DELIVERY", "UPI", "ONLINE"]),
  gatewayProvider: z.enum(["phonepe", "razorpay"]).optional(),
  couponCode: z.string().trim().max(40).optional().or(z.literal("")),
  note: z.string().trim().max(400, "Delivery note is too long.").optional().or(z.literal("")),
});

export const orderStatusUpdateSchema = z.object({
  orderId: z.string().trim().min(1, "Order ID is required."),
  nextStatus: z.enum([
    "PENDING",
    "CONFIRMED",
    "PROCESSING",
    "SHIPPED",
    "DELIVERED",
    "CANCELLED",
    "RETURNED",
  ]),
  reason: z.string().trim().max(300, "Reason must be 300 characters or fewer.").optional(),
});

export const trackOrderLookupSchema = z.object({
  orderNumber: z
    .string()
    .trim()
    .transform((val) => val.toUpperCase())
    .refine(
      (val) => /^[A-Z0-9-]{6,40}$/.test(val),
      "Enter a valid order number (for example ML-20261210-ABCD1234)."
    ),
  customerPhone: z
    .string()
    .trim()
    .transform(normalizeIndianPhone)
    .refine(
      (digits) => /^[6-9]\d{9}$/.test(digits),
      "Enter the 10-digit Indian mobile number used at checkout."
    ),
});

export type CheckoutSubmitInput = z.infer<typeof checkoutSubmitSchema>;
export type TrackOrderLookupInput = z.infer<typeof trackOrderLookupSchema>;
