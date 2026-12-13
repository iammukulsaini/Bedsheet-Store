"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/guards";
import {
  categoryInputSchema,
  createProductSchema,
  productStatusSchema,
  type CategoryInput,
  type CreateProductInput,
} from "@/features/catalog/schemas/product";
import type { CatalogActionResult, CategoryDTO, ProductDTO } from "@/features/catalog/types";
import {
  CatalogServiceError,
  createProduct,
  saveCategory,
  seedStarterCategories,
  toggleCategoryActive,
  updateProduct,
  updateProductStatus,
} from "@/server/catalog/catalog-service";

function formatZodIssues(error: z.ZodError): Record<string, string> {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "_form";
    if (!fieldErrors[key]) {
      fieldErrors[key] = issue.message;
    }
  }
  return fieldErrors;
}

function revalidateCatalogRoutes() {
  revalidatePath("/store-desk");
  revalidatePath("/store-desk/products");
  revalidatePath("/store-desk/inventory");
  revalidatePath("/", "layout");
}

function handleCatalogError<T>(error: unknown, fallbackMessage: string): CatalogActionResult<T> {
  if (error instanceof CatalogServiceError) {
    return {
      ok: false,
      error: error.message,
      fieldErrors: error.fieldErrors,
    };
  }

  return {
    ok: false,
    error: error instanceof Error ? error.message : fallbackMessage,
  };
}

export async function saveCategoryAction(
  rawInput: CategoryInput
): Promise<CatalogActionResult<CategoryDTO>> {
  await requireAdmin();

  const parsed = categoryInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Please check the category fields.",
      fieldErrors: formatZodIssues(parsed.error),
    };
  }

  try {
    const category = await saveCategory(parsed.data);
    revalidateCatalogRoutes();
    return { ok: true, data: category };
  } catch (error) {
    return handleCatalogError(error, "Could not save category.");
  }
}

export async function toggleCategoryActiveAction(
  id: string,
  isActive: boolean
): Promise<CatalogActionResult<CategoryDTO>> {
  await requireAdmin();

  if (!id.trim()) {
    return { ok: false, error: "Category ID is required." };
  }

  try {
    const category = await toggleCategoryActive(id, isActive);
    revalidateCatalogRoutes();
    return { ok: true, data: category };
  } catch (error) {
    return handleCatalogError(error, "Could not update category.");
  }
}

export async function seedStarterCategoriesAction(): Promise<CatalogActionResult<{ createdCount: number }>> {
  await requireAdmin();

  try {
    const createdCount = await seedStarterCategories();
    revalidateCatalogRoutes();
    return { ok: true, data: { createdCount } };
  } catch (error) {
    return handleCatalogError(error, "Could not load starter categories.");
  }
}

export async function createProductAction(
  rawInput: CreateProductInput
): Promise<CatalogActionResult<ProductDTO>> {
  const session = await requireAdmin();

  const parsed = createProductSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Please review the highlighted fields.",
      fieldErrors: formatZodIssues(parsed.error),
    };
  }

  try {
    const product = await createProduct(parsed.data, session.user.email);
    revalidateCatalogRoutes();
    return { ok: true, data: product };
  } catch (error) {
    return handleCatalogError(error, "Could not create product.");
  }
}

export async function updateProductAction(
  productId: string,
  rawInput: CreateProductInput
): Promise<CatalogActionResult<ProductDTO>> {
  const session = await requireAdmin();

  if (!productId.trim()) {
    return { ok: false, error: "Product ID is required." };
  }

  const parsed = createProductSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Please review the highlighted fields.",
      fieldErrors: formatZodIssues(parsed.error),
    };
  }

  try {
    const product = await updateProduct(productId, parsed.data, session.user.email);
    revalidateCatalogRoutes();
    return { ok: true, data: product };
  } catch (error) {
    return handleCatalogError(error, "Could not update product.");
  }
}

export async function updateProductStatusAction(
  productId: string,
  rawStatus: string
): Promise<CatalogActionResult<ProductDTO>> {
  await requireAdmin();

  const parsedStatus = productStatusSchema.safeParse(rawStatus);
  if (!parsedStatus.success || !productId.trim()) {
    return { ok: false, error: "Invalid product status request." };
  }

  try {
    const product = await updateProductStatus(productId, parsedStatus.data);
    revalidateCatalogRoutes();
    return { ok: true, data: product };
  } catch (error) {
    return handleCatalogError(error, "Could not change product status.");
  }
}
