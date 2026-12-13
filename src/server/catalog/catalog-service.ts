import "server-only";

import type { ProductStatus } from "@/generated/prisma/enums";
import type {
  CategoryInput,
  CreateProductInput,
} from "@/features/catalog/schemas/product";
import { STARTER_CATEGORIES } from "@/features/catalog/constants";
import type { CategoryDTO, ProductDTO } from "@/features/catalog/types";
import { prisma } from "@/lib/prisma";
import { getImageStorageMode, type StorageMode } from "@/server/storage/image-storage";

export class CatalogServiceError extends Error {
  constructor(
    message: string,
    public readonly fieldErrors?: Record<string, string>
  ) {
    super(message);
    this.name = "CatalogServiceError";
  }
}

type PrismaProductWithRelations = {
  id: string;
  categoryId: string;
  name: string;
  slug: string;
  description: string;
  material: string;
  threadCount: number | null;
  pattern: string | null;
  status: ProductStatus;
  isFeatured: boolean;
  createdAt: Date;
  updatedAt: Date;
  category: { id: string; name: string };
  images: { id: string; url: string; altText: string | null; position: number }[];
  variants: {
    id: string;
    sku: string;
    size: string;
    colour: string;
    price: { toString(): string };
    compareAtPrice: { toString(): string } | null;
    stockOnHand: number;
    isActive: boolean;
  }[];
};

function serializeProduct(product: PrismaProductWithRelations): ProductDTO {
  return {
    id: product.id,
    categoryId: product.categoryId,
    categoryName: product.category.name,
    name: product.name,
    slug: product.slug,
    description: product.description,
    material: product.material,
    threadCount: product.threadCount,
    pattern: product.pattern,
    status: product.status,
    isFeatured: product.isFeatured,
    images: product.images
      .slice()
      .sort((a, b) => a.position - b.position)
      .map((img) => ({
        id: img.id,
        url: img.url,
        altText: img.altText ?? "",
        position: img.position,
      })),
    variants: product.variants.map((variant) => ({
      id: variant.id,
      sku: variant.sku,
      size: variant.size,
      colour: variant.colour,
      price: Number(variant.price.toString()),
      compareAtPrice: variant.compareAtPrice ? Number(variant.compareAtPrice.toString()) : null,
      stockOnHand: variant.stockOnHand,
      isActive: variant.isActive,
    })),
    createdAt: product.createdAt.toISOString(),
    updatedAt: product.updatedAt.toISOString(),
  };
}

const productInclude = {
  category: { select: { id: true, name: true } },
  images: { orderBy: { position: "asc" as const } },
  variants: { orderBy: { createdAt: "asc" as const } },
};

export async function seedStarterCategories(): Promise<number> {
  let createdCount = 0;
  for (const cat of STARTER_CATEGORIES) {
    const existing = await prisma.category.findUnique({ where: { slug: cat.slug } });
    if (!existing) {
      await prisma.category.create({
        data: {
          name: cat.name,
          slug: cat.slug,
          description: cat.description,
          sortOrder: cat.sortOrder,
          isActive: true,
        },
      });
      createdCount += 1;
    }
  }
  return createdCount;
}

export async function ensureStarterCategoriesIfEmpty(): Promise<void> {
  const [categoryCount, productCount] = await Promise.all([
    prisma.category.count(),
    prisma.product.count(),
  ]);

  if (categoryCount === 0 && productCount === 0) {
    await seedStarterCategories();
  }
}

export async function getAdminShellSummary(): Promise<{
  productCount: number;
  openOrderCount: number;
  storageMode: StorageMode;
}> {
  const [productCount, openOrderCount] = await Promise.all([
    prisma.product.count(),
    prisma.order.count({
      where: { status: { in: ["PENDING", "CONFIRMED", "PROCESSING"] } },
    }),
  ]);
  return {
    productCount,
    openOrderCount,
    storageMode: getImageStorageMode(),
  };
}

export async function listAdminCatalog(): Promise<{
  categories: CategoryDTO[];
  products: ProductDTO[];
  storageMode: StorageMode;
}> {
  await ensureStarterCategoriesIfEmpty();

  const [categories, products] = await Promise.all([
    prisma.category.findMany({
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      include: { _count: { select: { products: true } } },
    }),
    prisma.product.findMany({
      orderBy: [{ updatedAt: "desc" }],
      include: productInclude,
    }),
  ]);

  return {
    categories: categories.map((cat) => ({
      id: cat.id,
      name: cat.name,
      slug: cat.slug,
      description: cat.description,
      isActive: cat.isActive,
      sortOrder: cat.sortOrder,
      productCount: cat._count.products,
    })),
    products: products.map(serializeProduct),
    storageMode: getImageStorageMode(),
  };
}

export async function saveCategory(input: CategoryInput): Promise<CategoryDTO> {
  const existingConflict = await prisma.category.findFirst({
    where: {
      AND: [
        input.id ? { id: { not: input.id } } : {},
        {
          OR: [
            { name: { equals: input.name, mode: "insensitive" } },
            { slug: { equals: input.slug, mode: "insensitive" } },
          ],
        },
      ],
    },
  });

  if (existingConflict) {
    const fieldErrors: Record<string, string> = {};
    if (existingConflict.name.toLowerCase() === input.name.toLowerCase()) {
      fieldErrors.name = `Category "${input.name}" already exists.`;
    }
    if (existingConflict.slug.toLowerCase() === input.slug.toLowerCase()) {
      fieldErrors.slug = `Slug "${input.slug}" is already in use.`;
    }
    throw new CatalogServiceError("Please resolve the duplicate category details.", fieldErrors);
  }

  const data = {
    name: input.name,
    slug: input.slug,
    description: input.description?.trim() ? input.description.trim() : null,
    isActive: input.isActive,
    sortOrder: input.sortOrder,
  };

  const saved = input.id
    ? await prisma.category.update({
        where: { id: input.id },
        data,
        include: { _count: { select: { products: true } } },
      })
    : await prisma.category.create({
        data,
        include: { _count: { select: { products: true } } },
      });

  return {
    id: saved.id,
    name: saved.name,
    slug: saved.slug,
    description: saved.description,
    isActive: saved.isActive,
    sortOrder: saved.sortOrder,
    productCount: saved._count.products,
  };
}

export async function toggleCategoryActive(id: string, isActive: boolean): Promise<CategoryDTO> {
  const updated = await prisma.category.update({
    where: { id },
    data: { isActive },
    include: { _count: { select: { products: true } } },
  });

  return {
    id: updated.id,
    name: updated.name,
    slug: updated.slug,
    description: updated.description,
    isActive: updated.isActive,
    sortOrder: updated.sortOrder,
    productCount: updated._count.products,
  };
}

async function assertUniqueProductFields(
  input: CreateProductInput,
  editingProductId?: string
): Promise<void> {
  const category = await prisma.category.findUnique({ where: { id: input.categoryId } });
  if (!category) {
    throw new CatalogServiceError("Selected category was not found.", {
      categoryId: "Please select an existing category.",
    });
  }

  const slugOwner = await prisma.product.findFirst({
    where: {
      slug: { equals: input.slug, mode: "insensitive" },
      ...(editingProductId ? { id: { not: editingProductId } } : {}),
    },
    select: { id: true },
  });

  if (slugOwner) {
    throw new CatalogServiceError("This URL slug is already used by another product.", {
      slug: `Slug "${input.slug}" is already taken.`,
    });
  }

  const skus = input.variants.map((variant) => variant.sku);
  const conflictingVariants = await prisma.productVariant.findMany({
    where: {
      OR: skus.map((sku) => ({ sku: { equals: sku, mode: "insensitive" } })),
      ...(editingProductId ? { productId: { not: editingProductId } } : {}),
    },
    select: { sku: true },
  });

  if (conflictingVariants.length > 0) {
    const conflictingSet = new Set(conflictingVariants.map((item) => item.sku.toLowerCase()));
    const fieldErrors: Record<string, string> = {};
    input.variants.forEach((variant, index) => {
      if (conflictingSet.has(variant.sku.toLowerCase())) {
        fieldErrors[`variants.${index}.sku`] = `SKU "${variant.sku}" already exists in the catalog.`;
      }
    });

    throw new CatalogServiceError("One or more SKUs are already assigned to another product.", fieldErrors);
  }
}

export async function createProduct(
  input: CreateProductInput,
  actorEmail = "admin"
): Promise<ProductDTO> {
  await assertUniqueProductFields(input);

  const created = await prisma.$transaction(async (tx) => {
    const product = await tx.product.create({
      data: {
        categoryId: input.categoryId,
        name: input.name,
        slug: input.slug,
        description: input.description,
        material: input.material,
        threadCount: input.threadCount ?? null,
        pattern: input.pattern?.trim() ? input.pattern.trim() : null,
        status: input.status,
        isFeatured: input.isFeatured,
        images: {
          create: input.images.map((img, index) => ({
            url: img.url,
            altText: img.altText,
            position: index,
          })),
        },
        variants: {
          create: input.variants.map((variant) => ({
            sku: variant.sku,
            size: variant.size,
            colour: variant.colour,
            price: variant.price,
            compareAtPrice: variant.compareAtPrice ?? null,
            stockOnHand: variant.stockOnHand,
            isActive: variant.isActive,
          })),
        },
      },
      include: productInclude,
    });

    const openingMovements = product.variants
      .filter((variant) => variant.stockOnHand > 0)
      .map((variant) => ({
        variantId: variant.id,
        quantity: variant.stockOnHand,
        reason: "PURCHASE" as const,
        reference: `OPENING_STOCK · ${actorEmail}`,
        note: "Initial stock recorded when creating product",
      }));

    if (openingMovements.length > 0) {
      await tx.inventoryMovement.createMany({ data: openingMovements });
    }

    return product;
  });

  return serializeProduct(created);
}

export async function updateProduct(
  id: string,
  input: CreateProductInput,
  actorEmail = "admin"
): Promise<ProductDTO> {
  await assertUniqueProductFields(input, id);

  const updated = await prisma.$transaction(async (tx) => {
    const existing = await tx.product.findUnique({
      where: { id },
      include: {
        variants: {
          include: {
            _count: {
              select: {
                inventoryMovements: true,
                orderItems: true,
              },
            },
          },
        },
      },
    });

    if (!existing) {
      throw new CatalogServiceError("Product not found.");
    }

    const incomingIds = new Set(
      input.variants.map((variant) => variant.id).filter((variantId): variantId is string => Boolean(variantId))
    );

    const variantsToRemove = existing.variants.filter((variant) => !incomingIds.has(variant.id));
    for (const candidate of variantsToRemove) {
      if (candidate._count.inventoryMovements > 0 || candidate._count.orderItems > 0) {
        throw new CatalogServiceError(
          `Variant "${candidate.sku}" has stock or order history and cannot be deleted. Turn off Active instead.`,
          {
            variants: `Variant "${candidate.sku}" has history; deactivate it instead of deleting.`,
          }
        );
      }
    }

    if (variantsToRemove.length > 0) {
      await tx.productVariant.deleteMany({
        where: { id: { in: variantsToRemove.map((variant) => variant.id) } },
      });
    }

    await tx.productImage.deleteMany({ where: { productId: id } });
    if (input.images.length > 0) {
      await tx.productImage.createMany({
        data: input.images.map((img, index) => ({
          productId: id,
          url: img.url,
          altText: img.altText,
          position: index,
        })),
      });
    }

    const existingVariantById = new Map(existing.variants.map((variant) => [variant.id, variant]));
    for (const variantInput of input.variants) {
      if (variantInput.id && existingVariantById.has(variantInput.id)) {
        const prev = existingVariantById.get(variantInput.id)!;
        await tx.productVariant.update({
          where: { id: prev.id },
          data: {
            sku: variantInput.sku,
            size: variantInput.size,
            colour: variantInput.colour,
            price: variantInput.price,
            compareAtPrice: variantInput.compareAtPrice ?? null,
            stockOnHand: variantInput.stockOnHand,
            isActive: variantInput.isActive,
          },
        });

        const delta = variantInput.stockOnHand - prev.stockOnHand;
        if (delta !== 0) {
          await tx.inventoryMovement.create({
            data: {
              variantId: prev.id,
              quantity: delta,
              reason: "ADJUSTMENT",
              reference: `CATALOG_EDIT · ${actorEmail}`,
              note: `Stock adjusted from ${prev.stockOnHand} to ${variantInput.stockOnHand} in catalog editor`,
            },
          });
        }
      } else {
        const createdVariant = await tx.productVariant.create({
          data: {
            productId: id,
            sku: variantInput.sku,
            size: variantInput.size,
            colour: variantInput.colour,
            price: variantInput.price,
            compareAtPrice: variantInput.compareAtPrice ?? null,
            stockOnHand: variantInput.stockOnHand,
            isActive: variantInput.isActive,
          },
        });

        if (createdVariant.stockOnHand > 0) {
          await tx.inventoryMovement.create({
            data: {
              variantId: createdVariant.id,
              quantity: createdVariant.stockOnHand,
              reason: "PURCHASE",
              reference: `OPENING_STOCK · ${actorEmail}`,
              note: "Initial stock recorded when adding variant",
            },
          });
        }
      }
    }

    return tx.product.update({
      where: { id },
      data: {
        categoryId: input.categoryId,
        name: input.name,
        slug: input.slug,
        description: input.description,
        material: input.material,
        threadCount: input.threadCount ?? null,
        pattern: input.pattern?.trim() ? input.pattern.trim() : null,
        status: input.status,
        isFeatured: input.isFeatured,
      },
      include: productInclude,
    });
  });

  return serializeProduct(updated);
}

export async function updateProductStatus(id: string, status: ProductStatus): Promise<ProductDTO> {
  const existing = await prisma.product.findUnique({
    where: { id },
    include: productInclude,
  });

  if (!existing) {
    throw new CatalogServiceError("Product not found.");
  }

  if (status === "ACTIVE") {
    if (existing.images.length === 0) {
      throw new CatalogServiceError("Upload at least one image before publishing this product.");
    }
    if (!existing.variants.some((variant) => variant.isActive)) {
      throw new CatalogServiceError("At least one active variant is required to publish.");
    }
  }

  const updated = await prisma.product.update({
    where: { id },
    data: { status },
    include: productInclude,
  });

  return serializeProduct(updated);
}
