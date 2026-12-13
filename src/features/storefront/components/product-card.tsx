import Link from "next/link";
import { Image as ImageIcon, Sparkles } from "lucide-react";
import { LOW_STOCK_THRESHOLD } from "@/features/inventory/constants";
import type { StorefrontProductDTO } from "@/features/storefront/types";
import { formatInr } from "@/lib/money";
import { storefrontProductPath } from "@/lib/routes";

export function ProductCard({ product }: { product: StorefrontProductDTO }) {
  const cover = product.images[0] ?? null;
  const firstCompareAt = product.variants.find(
    (variant) => variant.compareAtPrice && variant.compareAtPrice > variant.price
  )?.compareAtPrice;

  const availability =
    product.totalStock === 0
      ? { label: "Out of stock", cls: "shop-badge-out" }
      : product.totalStock <= LOW_STOCK_THRESHOLD
        ? { label: `Low stock · ${product.totalStock} left`, cls: "shop-badge-low" }
        : { label: "In stock", cls: "shop-badge-in" };

  return (
    <article className="shop-card">
      <Link href={storefrontProductPath(product.slug)} className="shop-card-media">
        {cover ? (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img src={cover.url} alt={cover.altText} loading="lazy" />
        ) : (
          <div className="shop-card-no-photo" aria-label={`${product.name} photo placeholder`}>
            <ImageIcon size={24} aria-hidden="true" />
            <span>Photo coming soon</span>
          </div>
        )}
        <div className="shop-card-badges">
          {product.isFeatured && (
            <span className="shop-badge shop-badge-featured">
              <Sparkles size={11} aria-hidden="true" /> Featured
            </span>
          )}
          <span className={`shop-badge ${availability.cls}`}>{availability.label}</span>
        </div>
      </Link>

      <div className="shop-card-body">
        <div className="shop-card-kicker">
          {product.category.name} · {product.material}
          {product.threadCount ? ` · ${product.threadCount} TC` : ""}
        </div>

        <h3 className="shop-card-title">
          <Link href={storefrontProductPath(product.slug)}>{product.name}</Link>
        </h3>

        <div className="shop-card-options">
          {product.sizes.length} {product.sizes.length === 1 ? "size" : "sizes"} ·{" "}
          {product.colours.length} {product.colours.length === 1 ? "colour" : "colours"}
          {product.pattern ? ` · ${product.pattern}` : ""}
        </div>

        <div className="shop-card-price-row">
          <strong className="shop-card-price">
            {product.minPrice === product.maxPrice
              ? formatInr(product.minPrice)
              : `From ${formatInr(product.minPrice)}`}
          </strong>
          {firstCompareAt && product.minPrice === product.maxPrice && (
            <span className="compare-price">{formatInr(firstCompareAt)}</span>
          )}
        </div>
      </div>
    </article>
  );
}
