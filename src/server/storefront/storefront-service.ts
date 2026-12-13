import "server-only";

import type {
  StorefrontCategoryDTO,
  StorefrontFacetOptions,
  StorefrontFilterParams,
  StorefrontProductDTO,
  StorefrontSort,
  ThreadCountBucket,
} from "@/features/storefront/types";
import { prisma } from "@/lib/prisma";

const storefrontProductInclude = {
  category: {
    select: {
      id: true,
      name: true,
      slug: true,
      isActive: true,
    },
  },
  images: {
    orderBy: { position: "asc" as const },
    select: {
      id: true,
      url: true,
      altText: true,
      position: true,
    },
  },
  variants: {
    where: { isActive: true },
    orderBy: [{ price: "asc" as const }, { size: "asc" as const }, { colour: "asc" as const }],
    select: {
      id: true,
      sku: true,
      size: true,
      colour: true,
      price: true,
      compareAtPrice: true,
      stockOnHand: true,
    },
  },
};

type RawStorefrontProduct = Awaited<
  ReturnType<typeof prisma.product.findMany<{ include: typeof storefrontProductInclude }>>
>[number];

function serializeStorefrontProduct(product: RawStorefrontProduct): StorefrontProductDTO | null {
  if (product.status !== "ACTIVE" || !product.category.isActive || product.variants.length === 0) {
    return null;
  }

  const variants = product.variants.map((variant) => ({
    id: variant.id,
    sku: variant.sku,
    size: variant.size,
    colour: variant.colour,
    price: Number(variant.price.toString()),
    compareAtPrice: variant.compareAtPrice ? Number(variant.compareAtPrice.toString()) : null,
    stockOnHand: variant.stockOnHand,
  }));

  const prices = variants.map((variant) => variant.price);
  const totalStock = variants.reduce((sum, variant) => sum + variant.stockOnHand, 0);

  return {
    id: product.id,
    name: product.name,
    slug: product.slug,
    description: product.description,
    material: product.material,
    threadCount: product.threadCount,
    pattern: product.pattern,
    isFeatured: product.isFeatured,
    category: {
      id: product.category.id,
      name: product.category.name,
      slug: product.category.slug,
    },
    images: product.images.map((img) => ({
      id: img.id,
      url: img.url,
      altText: img.altText?.trim() || `${product.name} — ${product.material} bedsheet`,
      position: img.position,
    })),
    variants,
    minPrice: Math.min(...prices),
    maxPrice: Math.max(...prices),
    totalStock,
    sizes: Array.from(new Set(variants.map((variant) => variant.size))),
    colours: Array.from(new Set(variants.map((variant) => variant.colour))),
    createdAt: product.createdAt.toISOString(),
  };
}

export async function listStorefrontCategories(): Promise<StorefrontCategoryDTO[]> {
  const categories = await prisma.category.findMany({
    where: { isActive: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    include: {
      _count: {
        select: {
          products: {
            where: {
              status: "ACTIVE",
              variants: { some: { isActive: true } },
            },
          },
        },
      },
    },
  });

  return categories.map((category) => ({
    id: category.id,
    name: category.name,
    slug: category.slug,
    description: category.description,
    productCount: category._count.products,
  }));
}

async function fetchAllPublishedProducts(): Promise<StorefrontProductDTO[]> {
  const rows = await prisma.product.findMany({
    where: {
      status: "ACTIVE",
      category: { isActive: true },
      variants: { some: { isActive: true } },
    },
    orderBy: [{ isFeatured: "desc" }, { createdAt: "desc" }],
    include: storefrontProductInclude,
  });

  return rows
    .map(serializeStorefrontProduct)
    .filter((item): item is StorefrontProductDTO => item !== null);
}

export async function getStorefrontHomeData(): Promise<{
  categories: StorefrontCategoryDTO[];
  featuredProducts: StorefrontProductDTO[];
  allSizes: string[];
}> {
  const [categories, allPublished] = await Promise.all([
    listStorefrontCategories(),
    fetchAllPublishedProducts(),
  ]);

  const featured = allPublished.filter((product) => product.isFeatured);
  const featuredProducts = (featured.length > 0 ? featured : allPublished).slice(0, 8);
  const allSizes = Array.from(new Set(allPublished.flatMap((product) => product.sizes)));

  return {
    categories,
    featuredProducts,
    allSizes,
  };
}

function matchesThreadCount(threadCount: number | null, bucket: ThreadCountBucket): boolean {
  if (bucket === "all") return true;
  if (threadCount === null) return false;
  if (bucket === "under-250") return threadCount < 250;
  if (bucket === "250-399") return threadCount >= 250 && threadCount <= 399;
  return threadCount >= 400;
}

function sortProducts(
  products: StorefrontProductDTO[],
  sort: StorefrontSort
): StorefrontProductDTO[] {
  const copy = [...products];
  if (sort === "price-asc") {
    copy.sort((a, b) => a.minPrice - b.minPrice || a.name.localeCompare(b.name));
  } else if (sort === "price-desc") {
    copy.sort((a, b) => b.minPrice - a.minPrice || a.name.localeCompare(b.name));
  } else if (sort === "newest") {
    copy.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  return copy;
}

export async function listStorefrontCatalog(filters: StorefrontFilterParams): Promise<{
  products: StorefrontProductDTO[];
  facets: StorefrontFacetOptions;
  totalPublishedCount: number;
}> {
  const [categories, allPublished] = await Promise.all([
    listStorefrontCategories(),
    fetchAllPublishedProducts(),
  ]);

  const facets: StorefrontFacetOptions = {
    categories,
    sizes: Array.from(new Set(allPublished.flatMap((p) => p.sizes))).sort(),
    colours: Array.from(new Set(allPublished.flatMap((p) => p.colours))).sort(),
    materials: Array.from(new Set(allPublished.map((p) => p.material))).sort(),
    patterns: Array.from(
      new Set(allPublished.map((p) => p.pattern).filter((val): val is string => Boolean(val)))
    ).sort(),
  };

  const q = filters.q?.trim().toLowerCase() ?? "";
  const categorySlug = filters.category?.trim().toLowerCase();
  const size = filters.size?.trim().toLowerCase();
  const colour = filters.colour?.trim().toLowerCase();
  const material = filters.material?.trim().toLowerCase();
  const pattern = filters.pattern?.trim().toLowerCase();
  const threadBucket = filters.threadCount ?? "all";
  const inStockOnly = Boolean(filters.inStock);

  const filtered = allPublished.filter((product) => {
    if (categorySlug && product.category.slug.toLowerCase() !== categorySlug) return false;
    if (material && product.material.toLowerCase() !== material) return false;
    if (pattern && (product.pattern ?? "").toLowerCase() !== pattern) return false;
    if (!matchesThreadCount(product.threadCount, threadBucket)) return false;
    if (inStockOnly && product.totalStock <= 0) return false;

    // When both size and colour are selected, require at least one variant matching BOTH.
    if (size || colour) {
      const hasMatchingVariant = product.variants.some((variant) => {
        const sizeOk = !size || variant.size.toLowerCase() === size;
        const colourOk = !colour || variant.colour.toLowerCase() === colour;
        const stockOk = !inStockOnly || variant.stockOnHand > 0;
        return sizeOk && colourOk && stockOk;
      });
      if (!hasMatchingVariant) return false;
    }

    if (q) {
      const variantText = product.variants
        .map((variant) => `${variant.sku} ${variant.size} ${variant.colour}`)
        .join(" ");
      const haystack = `${product.name} ${product.description} ${product.category.name} ${product.material} ${product.pattern ?? ""} ${product.threadCount ?? ""} ${variantText}`.toLowerCase();
      if (!haystack.includes(q)) return false;
    }

    return true;
  });

  const sorted = sortProducts(filtered, filters.sort ?? "featured");

  return {
    products: sorted,
    facets,
    totalPublishedCount: allPublished.length,
  };
}

export async function getPublishedProductBySlug(
  slug: string
): Promise<{ product: StorefrontProductDTO; relatedProducts: StorefrontProductDTO[] } | null> {
  const row = await prisma.product.findUnique({
    where: { slug },
    include: storefrontProductInclude,
  });

  if (!row) return null;

  const product = serializeStorefrontProduct(row);
  if (!product) return null;

  const relatedRaw = await prisma.product.findMany({
    where: {
      status: "ACTIVE",
      categoryId: product.category.id,
      id: { not: product.id },
      category: { isActive: true },
      variants: { some: { isActive: true } },
    },
    take: 4,
    orderBy: [{ isFeatured: "desc" }, { createdAt: "desc" }],
    include: storefrontProductInclude,
  });

  const relatedProducts = relatedRaw
    .map(serializeStorefrontProduct)
    .filter((item): item is StorefrontProductDTO => item !== null);

  return { product, relatedProducts };
}
