import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { ArrowRight, Layers, ShieldCheck, Sparkles } from "lucide-react";
import { BEDSHEET_SIZES } from "@/features/catalog/constants";
import { ProductCard } from "@/features/storefront/components/product-card";
import { STOREFRONT_PLACEHOLDERS } from "@/features/storefront/placeholders";
import { STOREFRONT_ROUTES } from "@/lib/routes";
import { getStorefrontHomeData } from "@/server/storefront/storefront-service";

export const metadata: Metadata = {
  title: "Collection",
  description:
    "Browse breathable Indian cotton sateen, organic cotton, linen blend, and hand block-printed bedsheets.",
  alternates: {
    canonical: STOREFRONT_ROUTES.home,
  },
};

export default function StorefrontHomePage() {
  return (
    <Suspense fallback={<div className="shop-container empty-search">Loading collection…</div>}>
      <StorefrontHomeContent />
    </Suspense>
  );
}

async function StorefrontHomeContent() {
  const { categories, featuredProducts, allSizes } = await getStorefrontHomeData();
  const displaySizes = allSizes.length > 0 ? allSizes : [...BEDSHEET_SIZES];

  return (
    <div className="shop-container">
      <section className="shop-hero">
        <div className="shop-hero-copy">
          <div className="eyebrow">
            <span className="eyebrow-line" /> INDIA BEDDING COLLECTION · PREVIEW
          </div>
          <h1>
            Breathable weaves for <em>unhurried</em> rest.
          </h1>
          <p>
            Thoughtfully crafted cotton sateen, organic cotton, linen blends, and hand block
            prints—stocked directly and displayed with live size and colour availability.
          </p>
          <div className="shop-hero-actions">
            <Link href={STOREFRONT_ROUTES.products} className="primary-button shop-cta-link">
              Explore all bedding <ArrowRight size={16} />
            </Link>
            <Link
              href={`${STOREFRONT_ROUTES.products}?inStock=1`}
              className="secondary-button shop-cta-link"
            >
              In-stock ready to ship
            </Link>
          </div>
          <p className="shop-placeholder-inline">{STOREFRONT_PLACEHOLDERS.brandNotice}</p>
        </div>

        <aside className="shop-hero-card" aria-label="Store highlights">
          <div className="shop-hero-stat">
            <Layers size={18} aria-hidden="true" />
            <div>
              <strong>Real-time inventory</strong>
              <span>Live stock visibility across Single, Double, Queen, King &amp; Fitted sizes.</span>
            </div>
          </div>
          <div className="shop-hero-stat">
            <Sparkles size={18} aria-hidden="true" />
            <div>
              <strong>Guest browsing enabled</strong>
              <span>Filter freely by weave, pattern, colour, and thread count without signing in.</span>
            </div>
          </div>
          <div className="shop-hero-stat">
            <ShieldCheck size={18} aria-hidden="true" />
            <div>
              <strong>Delivery &amp; care placeholders</strong>
              <span>{STOREFRONT_PLACEHOLDERS.deliveryPromise}</span>
            </div>
          </div>
        </aside>
      </section>

      {categories.length > 0 && (
        <section className="shop-section" aria-labelledby="categories-heading">
          <div className="shop-section-head">
            <div>
              <div className="section-kicker">SHOP BY WEAVE</div>
              <h2 id="categories-heading">Curated fabric collections</h2>
            </div>
            <Link href={STOREFRONT_ROUTES.products} className="text-button">
              View full catalog <ArrowRight size={14} />
            </Link>
          </div>

          <div className="shop-category-grid">
            {categories.map((category) => (
              <Link
                key={category.id}
                href={`${STOREFRONT_ROUTES.products}?category=${encodeURIComponent(category.slug)}`}
                className="shop-category-card"
              >
                <div className="shop-category-top">
                  <strong>{category.name}</strong>
                  <span>{category.productCount} styles</span>
                </div>
                {category.description && <p>{category.description}</p>}
                <span className="shop-category-link">
                  Browse {category.name} <ArrowRight size={13} />
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}

      <section className="shop-section" aria-labelledby="sizes-heading">
        <div className="shop-section-head">
          <div>
            <div className="section-kicker">FIND YOUR FIT</div>
            <h2 id="sizes-heading">Shop by bed size</h2>
          </div>
        </div>
        <div className="shop-size-strip">
          {displaySizes.map((size) => (
            <Link
              key={size}
              href={`${STOREFRONT_ROUTES.products}?size=${encodeURIComponent(size)}`}
              className="shop-size-pill"
            >
              {size}
            </Link>
          ))}
        </div>
      </section>

      <section className="shop-section" aria-labelledby="featured-heading">
        <div className="shop-section-head">
          <div>
            <div className="section-kicker">PUBLISHED COLLECTION</div>
            <h2 id="featured-heading">Featured bedsheets</h2>
          </div>
          <Link href={STOREFRONT_ROUTES.products} className="text-button">
            See all bedsheets <ArrowRight size={14} />
          </Link>
        </div>

        {featuredProducts.length > 0 ? (
          <div className="shop-product-grid">
            {featuredProducts.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        ) : (
          <div className="shop-empty-state">
            <h2>Collection coming soon</h2>
            <p>
              No published products are live yet. Check back soon as new weaves are added to the
              storefront.
            </p>
            <div className="shop-empty-actions">
              <Link href={STOREFRONT_ROUTES.trackOrder} className="secondary-button shop-cta-link">
                Track an existing order
              </Link>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
