"use client";

import { useState, type FormEvent } from "react";
import { usePathname, useRouter } from "next/navigation";
import { RotateCcw, Search, SlidersHorizontal, X } from "lucide-react";
import { ProductCard } from "@/features/storefront/components/product-card";
import type {
  StorefrontFacetOptions,
  StorefrontFilterParams,
  StorefrontProductDTO,
  StorefrontSort,
  ThreadCountBucket,
} from "@/features/storefront/types";

interface CatalogBrowserProps {
  products: StorefrontProductDTO[];
  facets: StorefrontFacetOptions;
  filters: StorefrontFilterParams;
  totalPublishedCount: number;
}

const THREAD_BUCKETS: { value: ThreadCountBucket; label: string }[] = [
  { value: "all", label: "Any thread count" },
  { value: "under-250", label: "Under 250 TC" },
  { value: "250-399", label: "250 – 399 TC" },
  { value: "400-plus", label: "400+ TC" },
];

export function CatalogBrowser({
  products,
  facets,
  filters,
  totalPublishedCount,
}: CatalogBrowserProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [searchDraft, setSearchDraft] = useState(filters.q ?? "");

  function navigateWithFilters(patch: Partial<StorefrontFilterParams>) {
    const merged: StorefrontFilterParams = { ...filters, ...patch };
    const params = new URLSearchParams();

    if (merged.q?.trim()) params.set("q", merged.q.trim());
    if (merged.category) params.set("category", merged.category);
    if (merged.size) params.set("size", merged.size);
    if (merged.colour) params.set("colour", merged.colour);
    if (merged.material) params.set("material", merged.material);
    if (merged.pattern) params.set("pattern", merged.pattern);
    if (merged.threadCount && merged.threadCount !== "all") {
      params.set("threadCount", merged.threadCount);
    }
    if (merged.inStock) params.set("inStock", "1");
    if (merged.sort && merged.sort !== "featured") params.set("sort", merged.sort);

    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  function clearAllFilters() {
    setSearchDraft("");
    router.replace(pathname, { scroll: false });
  }

  function handleSearchSubmit(event: FormEvent) {
    event.preventDefault();
    navigateWithFilters({ q: searchDraft.trim() || undefined });
  }

  const activeFilterChips: { label: string; onClear: () => void }[] = [];
  if (filters.q) {
    activeFilterChips.push({
      label: `Search: “${filters.q}”`,
      onClear: () => {
        setSearchDraft("");
        navigateWithFilters({ q: undefined });
      },
    });
  }
  if (filters.category) {
    const match = facets.categories.find((c) => c.slug === filters.category);
    activeFilterChips.push({
      label: `Category: ${match?.name ?? filters.category}`,
      onClear: () => navigateWithFilters({ category: undefined }),
    });
  }
  if (filters.size) {
    activeFilterChips.push({
      label: `Size: ${filters.size}`,
      onClear: () => navigateWithFilters({ size: undefined }),
    });
  }
  if (filters.colour) {
    activeFilterChips.push({
      label: `Colour: ${filters.colour}`,
      onClear: () => navigateWithFilters({ colour: undefined }),
    });
  }
  if (filters.material) {
    activeFilterChips.push({
      label: `Material: ${filters.material}`,
      onClear: () => navigateWithFilters({ material: undefined }),
    });
  }
  if (filters.pattern) {
    activeFilterChips.push({
      label: `Pattern: ${filters.pattern}`,
      onClear: () => navigateWithFilters({ pattern: undefined }),
    });
  }
  if (filters.threadCount && filters.threadCount !== "all") {
    const bucketLabel =
      THREAD_BUCKETS.find((b) => b.value === filters.threadCount)?.label ?? filters.threadCount;
    activeFilterChips.push({
      label: bucketLabel,
      onClear: () => navigateWithFilters({ threadCount: "all" }),
    });
  }
  if (filters.inStock) {
    activeFilterChips.push({
      label: "In stock only",
      onClear: () => navigateWithFilters({ inStock: false }),
    });
  }

  const filterControls = (
    <div className="shop-filter-stack">
      <form className="shop-filter-search" onSubmit={handleSearchSubmit} role="search">
        <label htmlFor="plp-search-input">Search collection</label>
        <div className="shop-filter-search-row">
          <input
            id="plp-search-input"
            type="search"
            value={searchDraft}
            onChange={(event) => setSearchDraft(event.target.value)}
            placeholder="Name, weave, SKU, colour…"
          />
          <button type="submit" className="secondary-button compact-button" aria-label="Apply search">
            <Search size={14} />
          </button>
        </div>
      </form>

      <label className="field-group">
        <span>Collection / Category</span>
        <select
          value={filters.category ?? ""}
          onChange={(event) => navigateWithFilters({ category: event.target.value || undefined })}
        >
          <option value="">All collections</option>
          {facets.categories.map((category) => (
            <option key={category.id} value={category.slug}>
              {category.name} ({category.productCount})
            </option>
          ))}
        </select>
      </label>

      <label className="field-group">
        <span>Bed size</span>
        <select
          value={filters.size ?? ""}
          onChange={(event) => navigateWithFilters({ size: event.target.value || undefined })}
        >
          <option value="">All sizes</option>
          {facets.sizes.map((size) => (
            <option key={size} value={size}>
              {size}
            </option>
          ))}
        </select>
      </label>

      <label className="field-group">
        <span>Colour</span>
        <select
          value={filters.colour ?? ""}
          onChange={(event) => navigateWithFilters({ colour: event.target.value || undefined })}
        >
          <option value="">All colours</option>
          {facets.colours.map((colour) => (
            <option key={colour} value={colour}>
              {colour}
            </option>
          ))}
        </select>
      </label>

      <label className="field-group">
        <span>Material / Fabric</span>
        <select
          value={filters.material ?? ""}
          onChange={(event) => navigateWithFilters({ material: event.target.value || undefined })}
        >
          <option value="">All materials</option>
          {facets.materials.map((material) => (
            <option key={material} value={material}>
              {material}
            </option>
          ))}
        </select>
      </label>

      <label className="field-group">
        <span>Design / Pattern</span>
        <select
          value={filters.pattern ?? ""}
          onChange={(event) => navigateWithFilters({ pattern: event.target.value || undefined })}
        >
          <option value="">All patterns</option>
          {facets.patterns.map((pattern) => (
            <option key={pattern} value={pattern}>
              {pattern}
            </option>
          ))}
        </select>
      </label>

      <label className="field-group">
        <span>Thread count</span>
        <select
          value={filters.threadCount ?? "all"}
          onChange={(event) =>
            navigateWithFilters({
              threadCount: (event.target.value as ThreadCountBucket) || "all",
            })
          }
        >
          {THREAD_BUCKETS.map((bucket) => (
            <option key={bucket.value} value={bucket.value}>
              {bucket.label}
            </option>
          ))}
        </select>
      </label>

      <label className="checkbox-card">
        <input
          type="checkbox"
          checked={Boolean(filters.inStock)}
          onChange={(event) => navigateWithFilters({ inStock: event.target.checked })}
        />
        <span>In-stock variants only</span>
      </label>

      {activeFilterChips.length > 0 && (
        <button type="button" className="secondary-button compact-button" onClick={clearAllFilters}>
          <RotateCcw size={13} /> Clear all filters
        </button>
      )}
    </div>
  );

  return (
    <div className="shop-container">
      <div className="shop-plp-header">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" /> BEDDING CATALOG
          </div>
          <h1>
            All <em>bedsheets.</em>
          </h1>
          <p className="page-intro">
            Showing <strong>{products.length}</strong> of {totalPublishedCount} published designs.
          </p>
        </div>

        <div className="shop-plp-controls">
          <button
            type="button"
            className="secondary-button shop-mobile-filter-btn"
            aria-expanded={mobileFiltersOpen}
            aria-controls="shop-filter-panel"
            onClick={() => setMobileFiltersOpen((open) => !open)}
          >
            <SlidersHorizontal size={15} />
            Filters {activeFilterChips.length > 0 ? `(${activeFilterChips.length})` : ""}
          </button>

          <label className="shop-sort-wrap">
            <span className="sr-only">Sort products</span>
            <select
              className="select-button"
              aria-label="Sort bedsheets"
              value={filters.sort ?? "featured"}
              onChange={(event) =>
                navigateWithFilters({ sort: event.target.value as StorefrontSort })
              }
            >
              <option value="featured">Sort: Featured</option>
              <option value="newest">Sort: Newest</option>
              <option value="price-asc">Price: Low to High</option>
              <option value="price-desc">Price: High to Low</option>
            </select>
          </label>
        </div>
      </div>

      {activeFilterChips.length > 0 && (
        <div className="shop-active-chips" aria-label="Active filters">
          {activeFilterChips.map((chip) => (
            <button
              key={chip.label}
              type="button"
              className="shop-filter-chip"
              onClick={chip.onClear}
            >
              <span>{chip.label}</span>
              <X size={12} aria-hidden="true" />
            </button>
          ))}
        </div>
      )}

      <div className="shop-plp-layout">
        <aside
          id="shop-filter-panel"
          className={`shop-filter-sidebar ${mobileFiltersOpen ? "shop-filter-sidebar-open" : ""}`}
          aria-label="Product filters"
        >
          {filterControls}
        </aside>

        <div className="shop-plp-results">
          {products.length > 0 ? (
            <div className="shop-product-grid">
              {products.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </div>
          ) : (
            <div className="shop-empty-state">
              <h2>
                {totalPublishedCount === 0
                  ? "No published bedsheets yet"
                  : "No bedsheets match these filters"}
              </h2>
              <p>
                {totalPublishedCount === 0
                  ? "The store does not have any published items yet. Draft and archived items stay private."
                  : `No published product matched your combination of ${activeFilterChips
                      .map((c) => c.label)
                      .join(", ")}. Try widening your size, colour, or weave filters.`}
              </p>
              {activeFilterChips.length > 0 && (
                <div className="shop-empty-actions">
                  <button type="button" className="primary-button" onClick={clearAllFilters}>
                    Reset all filters
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
