export interface StorefrontCategoryDTO {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  productCount: number;
}

export interface StorefrontImageDTO {
  id: string;
  url: string;
  altText: string;
  position: number;
}

export interface StorefrontVariantDTO {
  id: string;
  sku: string;
  size: string;
  colour: string;
  price: number;
  compareAtPrice: number | null;
  stockOnHand: number;
}

export interface StorefrontProductDTO {
  id: string;
  name: string;
  slug: string;
  description: string;
  material: string;
  threadCount: number | null;
  pattern: string | null;
  isFeatured: boolean;
  category: {
    id: string;
    name: string;
    slug: string;
  };
  images: StorefrontImageDTO[];
  variants: StorefrontVariantDTO[];
  minPrice: number;
  maxPrice: number;
  totalStock: number;
  sizes: string[];
  colours: string[];
  createdAt: string;
}

export type ThreadCountBucket = "all" | "under-250" | "250-399" | "400-plus";
export type StorefrontSort = "featured" | "newest" | "price-asc" | "price-desc";

export interface StorefrontFilterParams {
  q?: string;
  category?: string;
  size?: string;
  colour?: string;
  material?: string;
  pattern?: string;
  threadCount?: ThreadCountBucket;
  inStock?: boolean;
  sort?: StorefrontSort;
}

export interface StorefrontFacetOptions {
  categories: StorefrontCategoryDTO[];
  sizes: string[];
  colours: string[];
  materials: string[];
  patterns: string[];
}
