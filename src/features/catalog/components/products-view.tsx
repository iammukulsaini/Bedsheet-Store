"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { FolderTree, Package, Plus, Search } from "lucide-react";
import type { ProductStatus } from "@/generated/prisma/enums";
import { updateProductStatusAction } from "@/features/catalog/actions/catalog-actions";
import { CategoryManager } from "@/features/catalog/components/category-manager";
import { ProductEditorModal } from "@/features/catalog/components/product-editor-modal";
import { ProductPreviewModal } from "@/features/catalog/components/product-preview-modal";
import { ProductTable } from "@/features/catalog/components/product-table";
import type { CategoryDTO, ProductDTO } from "@/features/catalog/types";

interface ProductsViewProps {
  products: ProductDTO[];
  categories: CategoryDTO[];
  storageMode: "s3" | "local";
}

function parseStatusParam(raw: string | null): "ALL" | ProductStatus {
  if (raw === "ACTIVE" || raw === "DRAFT" || raw === "ARCHIVED") {
    return raw;
  }
  return "ALL";
}

export function ProductsView({
  products,
  categories,
  storageMode,
}: ProductsViewProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const searchInputRef = useRef<HTMLInputElement>(null);

  const productsTab = searchParams.get("tab") === "categories" ? "categories" : "catalog";
  const statusFilter = parseStatusParam(searchParams.get("status"));
  const categoryFilter = searchParams.get("category") ?? "ALL";

  const [query, setQuery] = useState(() => searchParams.get("q") ?? "");
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<ProductDTO | null>(null);
  const [previewProduct, setPreviewProduct] = useState<ProductDTO | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [busyProductId, setBusyProductId] = useState<string | null>(null);

  useEffect(() => {
    if (searchParams.get("focus") === "search") {
      searchInputRef.current?.focus();
    }
  }, [searchParams]);

  function updateQueryParams(updates: Record<string, string | null>) {
    const nextParams = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(updates)) {
      if (!value || value === "ALL" || (key === "tab" && value === "catalog")) {
        nextParams.delete(key);
      } else {
        nextParams.set(key, value);
      }
    }
    const qs = nextParams.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  const filteredProducts = useMemo(() => {
    const search = query.trim().toLowerCase();
    return products.filter((product) => {
      if (statusFilter !== "ALL" && product.status !== statusFilter) return false;
      if (categoryFilter !== "ALL" && product.categoryId !== categoryFilter) return false;
      if (!search) return true;

      const variantText = product.variants
        .map((variant) => `${variant.sku} ${variant.size} ${variant.colour}`)
        .join(" ");
      return `${product.name} ${product.slug} ${product.categoryName} ${product.material} ${product.pattern ?? ""} ${variantText}`
        .toLowerCase()
        .includes(search);
    });
  }, [products, query, statusFilter, categoryFilter]);

  async function handleStatusChange(product: ProductDTO, nextStatus: ProductStatus) {
    setStatusError(null);
    setBusyProductId(product.id);
    const result = await updateProductStatusAction(product.id, nextStatus);
    setBusyProductId(null);

    if (!result.ok) {
      setStatusError(result.error);
      return;
    }

    router.refresh();
  }

  return (
    <>
      <div className="welcome-row">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" /> YOUR CURATED COLLECTION
          </div>
          <h1>
            Products &amp; <em>pieces.</em>
          </h1>
          <p className="page-intro">
            Create bedsheets with size &amp; colour variants, ordered photos, and draft/publish controls.
          </p>
        </div>
        <button
          type="button"
          className="primary-button"
          onClick={() => {
            setEditingProduct(null);
            setEditorOpen(true);
          }}
        >
          <Plus size={16} /> Add a product
        </button>
      </div>

      <div className="catalog-subtabs" role="tablist" aria-label="Catalog sections">
        <button
          type="button"
          role="tab"
          aria-selected={productsTab === "catalog"}
          className={`catalog-tab ${productsTab === "catalog" ? "catalog-tab-active" : ""}`}
          onClick={() => updateQueryParams({ tab: "catalog" })}
        >
          <Package size={15} /> Products ({products.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={productsTab === "categories"}
          className={`catalog-tab ${productsTab === "categories" ? "catalog-tab-active" : ""}`}
          onClick={() => updateQueryParams({ tab: "categories" })}
        >
          <FolderTree size={15} /> Categories ({categories.length})
        </button>
      </div>

      {productsTab === "categories" ? (
        <CategoryManager categories={categories} onRefresh={() => router.refresh()} />
      ) : (
        <section className="panel products-panel products-page-panel">
          <div className="products-toolbar">
            <div className="products-count">
              <strong>{filteredProducts.length}</strong> of {products.length} pieces shown
            </div>
            <label className="search-box">
              <Search size={16} />
              <input
                id="catalog-search-input"
                ref={searchInputRef}
                value={query}
                onChange={(event) => {
                  const val = event.target.value;
                  setQuery(val);
                  updateQueryParams({ q: val.trim() || null, focus: null });
                }}
                placeholder="Search name, SKU, colour, fabric…"
                aria-label="Search products"
              />
              <kbd>⌘ K</kbd>
            </label>
            <select
              className="select-button"
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={(event) => updateQueryParams({ category: event.target.value })}
            >
              <option value="ALL">All categories</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
            <select
              className="select-button"
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(event) => updateQueryParams({ status: event.target.value })}
            >
              <option value="ALL">All status</option>
              <option value="ACTIVE">Published</option>
              <option value="DRAFT">Draft</option>
              <option value="ARCHIVED">Archived</option>
            </select>
          </div>

          {statusError && (
            <div className="form-alert table-alert" role="alert">
              {statusError}
            </div>
          )}

          <ProductTable
            products={filteredProducts}
            busyProductId={busyProductId}
            emptyMessage={
              products.length === 0
                ? "No products in your catalog yet. Click “Add a product” to create your first bedsheet."
                : "No products match your search or filters."
            }
            onEdit={(product) => {
              setEditingProduct(product);
              setEditorOpen(true);
            }}
            onPreview={setPreviewProduct}
            onStatusChange={handleStatusChange}
          />
        </section>
      )}

      {editorOpen && (
        <ProductEditorModal
          product={editingProduct}
          categories={categories}
          storageMode={storageMode}
          onClose={() => {
            setEditorOpen(false);
            setEditingProduct(null);
          }}
          onSaved={() => {
            setEditorOpen(false);
            setEditingProduct(null);
            router.refresh();
          }}
        />
      )}

      {previewProduct && (
        <ProductPreviewModal
          product={previewProduct}
          onClose={() => setPreviewProduct(null)}
          onEdit={(item) => {
            setEditingProduct(item);
            setEditorOpen(true);
          }}
        />
      )}
    </>
  );
}
