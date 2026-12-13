import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ProductDetailView } from "@/features/storefront/components/product-detail-view";
import { STOREFRONT_PLACEHOLDERS } from "@/features/storefront/placeholders";
import { formatInr } from "@/lib/money";
import { storefrontProductPath } from "@/lib/routes";
import { getPublishedProductBySlug } from "@/server/storefront/storefront-service";

interface ProductPageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: ProductPageProps): Promise<Metadata> {
  const { slug } = await params;
  const result = await getPublishedProductBySlug(slug);

  if (!result) {
    return {
      title: "Product Not Found",
      description: "This bedsheet could not be found or is no longer published.",
      robots: { index: false, follow: false },
    };
  }

  const { product } = result;
  const cover = product.images[0];
  const priceText =
    product.minPrice === product.maxPrice
      ? formatInr(product.minPrice)
      : `From ${formatInr(product.minPrice)}`;
  const summary = `${product.material}${product.threadCount ? ` (${product.threadCount} TC)` : ""} · ${priceText}. ${product.description.slice(0, 130)}`;
  const productUrl = storefrontProductPath(product.slug);

  return {
    title: product.name,
    description: summary,
    alternates: {
      canonical: productUrl,
    },
    openGraph: {
      type: "website",
      title: `${product.name} | ${STOREFRONT_PLACEHOLDERS.brandName}`,
      description: summary,
      url: productUrl,
      images: cover
        ? [
            {
              url: cover.url,
              alt: cover.altText,
            },
          ]
        : undefined,
    },
    twitter: {
      card: cover ? "summary_large_image" : "summary",
      title: `${product.name} | ${STOREFRONT_PLACEHOLDERS.brandName}`,
      description: summary,
      images: cover ? [cover.url] : undefined,
    },
  };
}

export default function StorefrontProductDetailPage({ params }: ProductPageProps) {
  return (
    <Suspense fallback={<div className="shop-container empty-search">Loading bedsheet…</div>}>
      <StorefrontProductDetailContent params={params} />
    </Suspense>
  );
}

async function StorefrontProductDetailContent({ params }: ProductPageProps) {
  const { slug } = await params;
  const result = await getPublishedProductBySlug(slug);

  if (!result) {
    notFound();
  }

  return (
    <ProductDetailView
      product={result.product}
      relatedProducts={result.relatedProducts}
    />
  );
}
