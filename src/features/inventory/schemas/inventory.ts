import { z } from "zod";

export const inventoryReasonSchema = z.enum([
  "PURCHASE",
  "SALE",
  "RETURN",
  "ADJUSTMENT",
  "DAMAGED",
]);

export const stockAdjustmentSchema = z
  .object({
    variantId: z.string().trim().min(1, "Select a variant."),
    reason: inventoryReasonSchema,
    quantity: z
      .number({ error: "Enter a whole number quantity." })
      .int("Quantity must be a whole number.")
      .min(-100_000, "Quantity is out of range.")
      .max(100_000, "Quantity is out of range.")
      .refine((val) => val !== 0, "Quantity change cannot be zero."),
    reference: z
      .string()
      .trim()
      .max(100, "Reference must be 100 characters or fewer.")
      .optional()
      .nullable(),
    note: z
      .string()
      .trim()
      .max(500, "Note must be 500 characters or fewer.")
      .optional()
      .nullable(),
  })
  .superRefine((input, ctx) => {
    if ((input.reason === "PURCHASE" || input.reason === "RETURN") && input.quantity < 0) {
      ctx.addIssue({
        code: "custom",
        path: ["quantity"],
        message: `${input.reason === "PURCHASE" ? "Restock" : "Return"} quantity must be positive.`,
      });
    }

    if ((input.reason === "SALE" || input.reason === "DAMAGED") && input.quantity > 0) {
      ctx.addIssue({
        code: "custom",
        path: ["quantity"],
        message: `${input.reason === "SALE" ? "Sale" : "Damaged"} movement must deduct stock.`,
      });
    }

    if (
      (input.reason === "ADJUSTMENT" || input.reason === "DAMAGED") &&
      (!input.note || input.note.trim().length < 3)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["note"],
        message: "Please add a short note explaining this stock change.",
      });
    }
  });

export type StockAdjustmentInput = z.infer<typeof stockAdjustmentSchema>;
