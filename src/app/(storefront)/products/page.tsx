import { Suspense } from "react";
import type { Metadata } from "next";
import { CatalogBrowser } from "@/features/storefront/components/catalog-browser";
import type {
  StorefrontFilterParams,
  StorefrontSort,
  ThreadCountBucket,
} from "@/features/storefront/types";
import { STOREFRONT_ROUTES } from "@/lib/routes";
import { listStorefrontCatalog } from "@/server/storefront/storefront-service";

export const metadata: Metadata = {
  title: "All Bedding",
  description:
    "Filter cotton, sateen, linen blend, and hand block-printed bedsheets by size, colour, material, pattern, and thread count.",
  alternates: {
    canonical: STOREFRONT_ROUTES.products,
  },
};

function firstParam(value: string | string[] | undefined): string | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  const trimmed = raw?.trim();
  return trimmed ? trimmed : undefined;
}

function parseThreadCount(raw?: string): ThreadCountBucket {
  if (raw === "under-250" || raw === "250-399" || raw === "400-plus") {
    return raw;
  }
  return "all";
}

function parseSort(raw?: string): StorefrontSort {
  if (raw === "newest" || raw === "price-asc" || raw === "price-desc") {
    return raw;
  }
  return "featured";
}

export default function StorefrontProductsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <Suspense fallback={<div className="shop-container empty-search">Loading bedsheets…</div>}>
      <StorefrontProductsContent searchParams={searchParams} />
    </Suspense>
  );
}

async function StorefrontProductsContent({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = await searchParams;
  const filters: StorefrontFilterParams = {
    q: firstParam(raw.q),
    category: firstParam(raw.category),
    size: firstParam(raw.size),
    colour: firstParam(raw.colour),
    material: firstParam(raw.material),
    pattern: firstParam(raw.pattern),
    threadCount: parseThreadCount(firstParam(raw.threadCount)),
    inStock: firstParam(raw.inStock) === "1",
    sort: parseSort(firstParam(raw.sort)),
  };

  const data = await listStorefrontCatalog(filters);

  return (
    <CatalogBrowser
      products={data.products}
      facets={data.facets}
      filters={filters}
      totalPublishedCount={data.totalPublishedCount}
    />
  );
}
