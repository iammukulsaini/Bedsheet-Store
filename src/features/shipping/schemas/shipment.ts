import { z } from "zod";

const optionalWeightSchema = z.preprocess(
  (value) => (value === "" || value === null || value === undefined ? undefined : value),
  z.coerce
    .number()
    .finite()
    .min(0.1, "Weight must be at least 0.1 kg.")
    .max(50, "Weight cannot exceed 50 kg.")
    .optional()
);

const optionalDimensionCmSchema = z.preprocess(
  (value) => (value === "" || value === null || value === undefined ? undefined : value),
  z.coerce
    .number()
    .int()
    .min(1, "Dimension must be at least 1 cm.")
    .max(200, "Dimension cannot exceed 200 cm.")
    .optional()
);

export const packOrderSchema = z.object({
  orderId: z.string().trim().min(1, "Order ID is required."),
  weightKg: optionalWeightSchema,
  lengthCm: optionalDimensionCmSchema,
  breadthCm: optionalDimensionCmSchema,
  heightCm: optionalDimensionCmSchema,
  note: z.string().trim().max(300, "Note must be 300 characters or fewer.").optional(),
});

export const manualDispatchSchema = z.object({
  orderId: z.string().trim().min(1, "Order ID is required."),
  carrier: z
    .string()
    .trim()
    .min(2, "Enter carrier / courier name.")
    .max(80, "Carrier name is too long."),
  trackingNumber: z
    .string()
    .trim()
    .min(4, "Enter tracking / AWB number (at least 4 characters).")
    .max(80, "Tracking number is too long.")
    .regex(/^[A-Za-z0-9._/-]+$/, "Tracking number may use letters, numbers, -, _, ., or /."),
  trackingUrl: z
    .string()
    .trim()
    .max(500, "Tracking URL is too long.")
    .refine(
      (val) => !val || /^https?:\/\/.+/i.test(val),
      "Tracking URL must start with http:// or https://."
    )
    .optional(),
  weightKg: optionalWeightSchema,
  lengthCm: optionalDimensionCmSchema,
  breadthCm: optionalDimensionCmSchema,
  heightCm: optionalDimensionCmSchema,
  note: z.string().trim().max(300, "Note must be 300 characters or fewer.").optional(),
  idempotencyKey: z.string().trim().min(6).max(120).optional(),
});

export const carrierDispatchSchema = z.object({
  orderId: z.string().trim().min(1, "Order ID is required."),
  idempotencyKey: z.string().trim().min(6, "Attempt key is required.").max(120),
  weightKg: optionalWeightSchema,
  lengthCm: optionalDimensionCmSchema,
  breadthCm: optionalDimensionCmSchema,
  heightCm: optionalDimensionCmSchema,
});

export const shipmentStatusUpdateSchema = z.object({
  orderId: z.string().trim().min(1, "Order ID is required."),
  nextStatus: z.enum([
    "PENDING",
    "PACKED",
    "PICKED_UP",
    "IN_TRANSIT",
    "OUT_FOR_DELIVERY",
    "DELIVERED",
    "EXCEPTION",
    "RETURNED",
  ]),
  location: z.string().trim().max(120, "Location is too long.").optional(),
  note: z.string().trim().max(300, "Note must be 300 characters or fewer.").optional(),
});

export type PackOrderInput = z.infer<typeof packOrderSchema>;
export type ManualDispatchInput = z.infer<typeof manualDispatchSchema>;
export type CarrierDispatchInput = z.infer<typeof carrierDispatchSchema>;
export type ShipmentStatusUpdateInput = z.infer<typeof shipmentStatusUpdateSchema>;
