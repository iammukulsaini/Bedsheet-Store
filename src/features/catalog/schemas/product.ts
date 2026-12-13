import { z } from "zod";

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SKU_REGEX = /^[A-Za-z0-9_-]+$/;

function isValidImageUrl(value: string): boolean {
  if (value.startsWith("/api/uploads/")) {
    return !value.includes("..") && !/\s/.test(value);
  }
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export const categoryInputSchema = z.object({
  id: z.string().trim().min(1).optional(),
  name: z
    .string()
    .trim()
    .min(2, "Category name must be at least 2 characters.")
    .max(80, "Category name must be 80 characters or fewer."),
  slug: z
    .string()
    .trim()
    .min(2, "Slug must be at least 2 characters.")
    .max(100, "Slug must be 100 characters or fewer.")
    .regex(SLUG_REGEX, "Slug may only contain lowercase letters, numbers, and hyphens."),
  description: z
    .string()
    .trim()
    .max(400, "Description must be 400 characters or fewer.")
    .optional()
    .nullable(),
  isActive: z.boolean().default(true),
  sortOrder: z.number().int().min(0, "Sort order cannot be negative.").max(9999).default(0),
});

export const productImageSchema = z.object({
  id: z.string().trim().min(1).optional(),
  url: z
    .string()
    .trim()
    .min(1, "Image URL is required.")
    .max(2000, "Image URL is too long.")
    .refine(isValidImageUrl, "Provide a valid uploaded image or http(s) image URL."),
  altText: z
    .string()
    .trim()
    .min(2, "Alt text is required (at least 2 characters).")
    .max(160, "Alt text must be 160 characters or fewer."),
  position: z.number().int().min(0).default(0),
});

export const productVariantSchema = z
  .object({
    id: z.string().trim().min(1).optional(),
    sku: z
      .string()
      .trim()
      .min(2, "SKU must be at least 2 characters.")
      .max(64, "SKU must be 64 characters or fewer.")
      .regex(SKU_REGEX, "SKU may only contain letters, numbers, hyphens, and underscores."),
    size: z.string().trim().min(1, "Size is required.").max(40, "Size is too long."),
    colour: z.string().trim().min(1, "Colour is required.").max(40, "Colour is too long."),
    price: z
      .number({ error: "Price must be a valid number." })
      .finite("Price must be a valid number.")
      .positive("Price must be greater than ₹0.")
      .max(1_000_000, "Price is unreasonably high."),
    compareAtPrice: z
      .number({ error: "Compare-at price must be a valid number." })
      .finite("Compare-at price must be a valid number.")
      .positive("Compare-at price must be greater than ₹0.")
      .max(1_000_000, "Compare-at price is unreasonably high.")
      .nullable()
      .optional(),
    stockOnHand: z
      .number({ error: "Stock must be a whole number." })
      .int("Stock must be a whole number.")
      .min(0, "Stock cannot be negative.")
      .max(100_000, "Stock is unreasonably high."),
    isActive: z.boolean().default(true),
  })
  .superRefine((variant, ctx) => {
    if (
      variant.compareAtPrice !== null &&
      variant.compareAtPrice !== undefined &&
      variant.compareAtPrice < variant.price
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["compareAtPrice"],
        message: "Compare-at price must be at least as high as the selling price.",
      });
    }
  });

export const productStatusSchema = z.enum(["DRAFT", "ACTIVE", "ARCHIVED"]);

export const createProductSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "Product name must be at least 2 characters.")
      .max(120, "Product name must be 120 characters or fewer."),
    slug: z
      .string()
      .trim()
      .min(2, "Slug must be at least 2 characters.")
      .max(140, "Slug must be 140 characters or fewer.")
      .regex(SLUG_REGEX, "Slug may only contain lowercase letters, numbers, and hyphens."),
    categoryId: z.string().trim().min(1, "Please choose a category."),
    description: z
      .string()
      .trim()
      .min(10, "Description must be at least 10 characters.")
      .max(5000, "Description must be 5,000 characters or fewer."),
    material: z
      .string()
      .trim()
      .min(2, "Material is required.")
      .max(100, "Material must be 100 characters or fewer."),
    threadCount: z
      .number({ error: "Thread count must be a whole number." })
      .int("Thread count must be a whole number.")
      .min(60, "Thread count must be at least 60.")
      .max(2000, "Thread count must be 2000 or fewer.")
      .nullable()
      .optional(),
    pattern: z
      .string()
      .trim()
      .max(100, "Pattern must be 100 characters or fewer.")
      .nullable()
      .optional(),
    status: productStatusSchema.default("DRAFT"),
    isFeatured: z.boolean().default(false),
    images: z.array(productImageSchema).max(10, "You can attach up to 10 images.").default([]),
    variants: z
      .array(productVariantSchema)
      .min(1, "Add at least one size and colour variant.")
      .max(40, "Maximum 40 variants per product."),
  })
  .superRefine((product, ctx) => {
    const seenSkus = new Map<string, number>();
    const seenSizeColours = new Map<string, number>();

    product.variants.forEach((variant, index) => {
      const normalizedSku = variant.sku.trim().toUpperCase();
      if (seenSkus.has(normalizedSku)) {
        ctx.addIssue({
          code: "custom",
          path: ["variants", index, "sku"],
          message: `Duplicate SKU "${variant.sku}" within this product.`,
        });
      } else {
        seenSkus.set(normalizedSku, index);
      }

      const sizeColourKey = `${variant.size.trim().toLowerCase()}::${variant.colour.trim().toLowerCase()}`;
      if (seenSizeColours.has(sizeColourKey)) {
        ctx.addIssue({
          code: "custom",
          path: ["variants", index, "colour"],
          message: `Duplicate ${variant.size} / ${variant.colour} combination.`,
        });
      } else {
        seenSizeColours.set(sizeColourKey, index);
      }
    });

    if (product.status === "ACTIVE") {
      if (product.images.length === 0) {
        ctx.addIssue({
          code: "custom",
          path: ["images"],
          message: "Upload at least one image before publishing this product.",
        });
      }

      const activeVariants = product.variants.filter((variant) => variant.isActive);
      if (activeVariants.length === 0) {
        ctx.addIssue({
          code: "custom",
          path: ["variants"],
          message: "Keep at least one active variant before publishing this product.",
        });
      }
    }
  });

export type CategoryInput = z.infer<typeof categoryInputSchema>;
export type ProductImageInput = z.infer<typeof productImageSchema>;
export type ProductVariantInput = z.infer<typeof productVariantSchema>;
export type CreateProductInput = z.infer<typeof createProductSchema>;
