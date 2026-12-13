import type { OrderStatus, PaymentMethod } from "@/generated/prisma/enums";

/**
 * Temporary Phase 6 checkout policy placeholders.
 * Owner decisions still needed before launch:
 * - Delivery regions & serviceable PIN-code rules
 * - Shipping fee & free-shipping threshold
 * - Minimum order value
 * - GST / tax & invoice requirements (confirm with accountant; never guess tax rates)
 * - Order-number prefix/format & cancellation window
 * - Customer confirmation provider (email / WhatsApp / SMS)
 */
export const CHECKOUT_PLACEHOLDERS = {
  isPlaceholderShipping: true,
  shippingFeeInr: 0,
  shippingPolicyNote:
    "Placeholder shipping (₹0): Final India shipping fees, free-shipping threshold, and minimum order value are pending owner confirmation.",
  taxPolicyNote:
    "Tax & GST invoice rules are not calculated yet and must be confirmed with your accountant before launch.",
  orderNumberFormatNote: "Temporary order number format: ML-YYYYMMDD-XXXXXX",
  cancellationWindowNote:
    "Orders in Pending, Confirmed, or Processing status can be cancelled by the store owner (restoring stock once). Customer cancellation window to be confirmed.",
  confirmationChannelNote:
    "Customer notifications (Email / WhatsApp / SMS) will be connected in Phase 9.",
} as const;

export const INDIAN_STATES_AND_UTS = [
  "Andhra Pradesh",
  "Arunachal Pradesh",
  "Assam",
  "Bihar",
  "Chhattisgarh",
  "Goa",
  "Gujarat",
  "Haryana",
  "Himachal Pradesh",
  "Jharkhand",
  "Karnataka",
  "Kerala",
  "Madhya Pradesh",
  "Maharashtra",
  "Manipur",
  "Meghalaya",
  "Mizoram",
  "Nagaland",
  "Odisha",
  "Punjab",
  "Rajasthan",
  "Sikkim",
  "Tamil Nadu",
  "Telangana",
  "Tripura",
  "Uttar Pradesh",
  "Uttarakhand",
  "West Bengal",
  "Andaman and Nicobar Islands",
  "Chandigarh",
  "Dadra and Nagar Haveli and Daman and Diu",
  "Delhi",
  "Jammu and Kashmir",
  "Ladakh",
  "Lakshadweep",
  "Puducherry",
] as const;

export const ALLOWED_ORDER_STATUS_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  PENDING: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["PROCESSING", "CANCELLED"],
  PROCESSING: ["SHIPPED", "CANCELLED"],
  SHIPPED: ["DELIVERED", "RETURNED"],
  DELIVERED: ["RETURNED"],
  CANCELLED: [],
  RETURNED: [],
};

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  PENDING: "Pending",
  CONFIRMED: "Confirmed",
  PROCESSING: "Processing",
  SHIPPED: "Shipped",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
  RETURNED: "Returned",
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  CASH_ON_DELIVERY: "Cash on Delivery (COD)",
  UPI: "UPI (QR / Intent / UPI ID)",
  ONLINE: "Online (Card / NetBanking / UPI)",
};

/**
 * Indian 6-digit PIN code validation strategy:
 * 1. Format check: exactly 6 digits, first digit 1-9 (India Post range 100000-999999).
 * 2. Serviceability hook: currently accepts all valid Indian PIN codes; Phase 8
 *    carrier integration can enforce regional restrictions here in one place.
 */
export function validateDeliveryPincode(pincode: string): {
  valid: boolean;
  reason?: string;
} {
  const trimmed = pincode.trim();
  if (!/^[1-9]\d{5}$/.test(trimmed)) {
    return {
      valid: false,
      reason: "Enter a valid 6-digit Indian PIN code (first digit 1–9).",
    };
  }
  return { valid: true };
}
