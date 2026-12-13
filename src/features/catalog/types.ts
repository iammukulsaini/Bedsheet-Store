import type { ProductStatus } from "@/generated/prisma/enums";

export interface CategoryDTO {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  isActive: boolean;
  sortOrder: number;
  productCount: number;
}

export interface ProductImageDTO {
  id: string;
  url: string;
  altText: string;
  position: number;
}

export interface ProductVariantDTO {
  id: string;
  sku: string;
  size: string;
  colour: string;
  price: number;
  compareAtPrice: number | null;
  stockOnHand: number;
  isActive: boolean;
}

export interface ProductDTO {
  id: string;
  categoryId: string;
  categoryName: string;
  name: string;
  slug: string;
  description: string;
  material: string;
  threadCount: number | null;
  pattern: string | null;
  status: ProductStatus;
  isFeatured: boolean;
  images: ProductImageDTO[];
  variants: ProductVariantDTO[];
  createdAt: string;
  updatedAt: string;
}

export type CatalogActionResult<T = void> =
  | { ok: true; data: T }
  | {
      ok: false;
      error: string;
      fieldErrors?: Record<string, string>;
    };
