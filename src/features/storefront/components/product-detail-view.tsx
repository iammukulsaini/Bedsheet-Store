"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Image as ImageIcon,
  Info,
  Minus,
  Package,
  Plus,
  Ruler,
  ShoppingBag,
  Sparkles,
  Truck,
} from "lucide-react";
import { LOW_STOCK_THRESHOLD } from "@/features/inventory/constants";
import { useCart } from "@/features/orders/components/cart-provider";
import { ProductCard } from "@/features/storefront/components/product-card";
import { STOREFRONT_PLACEHOLDERS } from "@/features/storefront/placeholders";
import type { StorefrontProductDTO } from "@/features/storefront/types";
import { formatInr } from "@/lib/money";

interface ProductDetailViewProps {
  product: StorefrontProductDTO;
  relatedProducts: StorefrontProductDTO[];
}

export function ProductDetailView({ product, relatedProducts }: ProductDetailViewProps) {
  const { addItem } = useCart();
  const [imageIndex, setImageIndex] = useState(0);
  const initialVariant =
    product.variants.find((variant) => variant.stockOnHand > 0) ?? product.variants[0];
  const [selectedVariantId, setSelectedVariantId] = useState(initialVariant.id);
  const [quantity, setQuantity] = useState(1);
  const [justAdded, setJustAdded] = useState(false);

  const selectedVariant =
    product.variants.find((variant) => variant.id === selectedVariantId) ?? initialVariant;
  const activeImage = product.images[imageIndex] ?? null;

  const sizes = product.sizes;
  const colours = product.colours;

  function selectSize(size: string) {
    const exactMatch = product.variants.find(
      (variant) => variant.size === size && variant.colour === selectedVariant.colour
    );
    const inStockMatch = product.variants.find(
      (variant) => variant.size === size && variant.stockOnHand > 0
    );
    const anyMatch = product.variants.find((variant) => variant.size === size);
    const next = exactMatch ?? inStockMatch ?? anyMatch;
    if (next) {
      setSelectedVariantId(next.id);
      setQuantity(1);
      setJustAdded(false);
    }
  }

  function selectColour(colour: string) {
    const exactMatch = product.variants.find(
      (variant) => variant.colour === colour && variant.size === selectedVariant.size
    );
    const inStockMatch = product.variants.find(
      (variant) => variant.colour === colour && variant.stockOnHand > 0
    );
    const anyMatch = product.variants.find((variant) => variant.colour === colour);
    const next = exactMatch ?? inStockMatch ?? anyMatch;
    if (next) {
      setSelectedVariantId(next.id);
      setQuantity(1);
      setJustAdded(false);
    }
  }

  function stepImage(delta: number) {
    if (product.images.length <= 1) return;
    setImageIndex((current) => (current + delta + product.images.length) % product.images.length);
  }

  const stockStatus =
    selectedVariant.stockOnHand === 0
      ? { label: "Out of stock for this option", tone: "out" as const }
      : selectedVariant.stockOnHand <= LOW_STOCK_THRESHOLD
        ? {
            label: `Low stock — only ${selectedVariant.stockOnHand} left`,
            tone: "low" as const,
          }
        : {
            label: `In stock (${selectedVariant.stockOnHand} available)`,
            tone: "in" as const,
          };

  const discountPercent =
    selectedVariant.compareAtPrice && selectedVariant.compareAtPrice > selectedVariant.price
      ? Math.round(
          ((selectedVariant.compareAtPrice - selectedVariant.price) /
            selectedVariant.compareAtPrice) *
            100
        )
      : null;

  return (
    <div className="shop-container">
      <nav className="shop-breadcrumbs" aria-label="Breadcrumb">
        <Link href="/">Collection</Link>
        <span aria-hidden="true">/</span>
        <Link href={`/products?category=${encodeURIComponent(product.category.slug)}`}>
          {product.category.name}
        </Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{product.name}</span>
      </nav>

      <div className="shop-pdp-grid">
        <section className="shop-pdp-gallery" aria-label="Product images">
          <div className="shop-pdp-main-frame">
            {activeImage ? (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={activeImage.url} alt={activeImage.altText} />
                {product.images.length > 1 && (
                  <>
                    <button
                      type="button"
                      className="shop-gallery-nav shop-gallery-prev"
                      aria-label="Previous product image"
                      onClick={() => stepImage(-1)}
                    >
                      <ChevronLeft size={18} />
                    </button>
                    <button
                      type="button"
                      className="shop-gallery-nav shop-gallery-next"
                      aria-label="Next product image"
                      onClick={() => stepImage(1)}
                    >
                      <ChevronRight size={18} />
                    </button>
                    <span className="shop-gallery-counter" aria-live="polite">
                      {imageIndex + 1} / {product.images.length}
                    </span>
                  </>
                )}
              </>
            ) : (
              <div className="shop-pdp-no-photo">
                <ImageIcon size={32} aria-hidden="true" />
                <span>Product photography pending upload</span>
              </div>
            )}
          </div>

          {product.images.length > 1 && (
            <div className="shop-pdp-thumbs" role="group" aria-label="Select product image">
              {product.images.map((image, idx) => (
                <button
                  key={image.id}
                  type="button"
                  className={`shop-pdp-thumb ${idx === imageIndex ? "shop-pdp-thumb-active" : ""}`}
                  aria-label={`View image ${idx + 1}: ${image.altText}`}
                  aria-pressed={idx === imageIndex}
                  onClick={() => setImageIndex(idx)}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={image.url} alt={image.altText} />
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="shop-pdp-info">
          <div className="shop-pdp-kicker">
            <span>{product.category.name}</span>
            {product.isFeatured && (
              <span className="shop-badge shop-badge-featured">
                <Sparkles size={11} aria-hidden="true" /> Featured
              </span>
            )}
          </div>

          <h1>{product.name}</h1>

          <div className="shop-pdp-price-row">
            <strong>{formatInr(selectedVariant.price)}</strong>
            {selectedVariant.compareAtPrice &&
              selectedVariant.compareAtPrice > selectedVariant.price && (
                <>
                  <span className="compare-price">
                    {formatInr(selectedVariant.compareAtPrice)}
                  </span>
                  {discountPercent && (
                    <span className="shop-save-tag">Save {discountPercent}%</span>
                  )}
                </>
              )}
          </div>
          <p className="shop-tax-note">
            MRP in INR (tax rules to be confirmed before checkout launch).
          </p>

          <div className="shop-pdp-specs" aria-label="Fabric specifications">
            <div>
              <span>Material</span>
              <strong>{product.material}</strong>
            </div>
            <div>
              <span>Thread count</span>
              <strong>{product.threadCount ? `${product.threadCount} TC` : "Not specified"}</strong>
            </div>
            <div>
              <span>Pattern</span>
              <strong>{product.pattern || "Not specified"}</strong>
            </div>
          </div>

          <div className="shop-option-block">
            <div className="shop-option-label" id="size-group-label">
              Size: <strong>{selectedVariant.size}</strong>
            </div>
            <div className="shop-option-pills" role="group" aria-labelledby="size-group-label">
              {sizes.map((size) => {
                const isSelected = selectedVariant.size === size;
                const hasStock = product.variants.some(
                  (v) => v.size === size && v.stockOnHand > 0
                );
                return (
                  <button
                    key={size}
                    type="button"
                    aria-pressed={isSelected}
                    className={`option-chip ${isSelected ? "option-chip-active" : ""} ${
                      !hasStock ? "option-chip-muted" : ""
                    }`}
                    onClick={() => selectSize(size)}
                  >
                    {size}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="shop-option-block">
            <div className="shop-option-label" id="colour-group-label">
              Colour: <strong>{selectedVariant.colour}</strong>
            </div>
            <div className="shop-option-pills" role="group" aria-labelledby="colour-group-label">
              {colours.map((colour) => {
                const matchingForSize = product.variants.find(
                  (v) => v.size === selectedVariant.size && v.colour === colour
                );
                const existsAnywhere = product.variants.some((v) => v.colour === colour);
                const isSelected = selectedVariant.colour === colour;
                const unavailableForSize = !matchingForSize;
                const outForSize = matchingForSize ? matchingForSize.stockOnHand === 0 : false;

                return (
                  <button
                    key={colour}
                    type="button"
                    disabled={!existsAnywhere}
                    aria-pressed={isSelected}
                    className={`option-chip ${isSelected ? "option-chip-active" : ""} ${
                      unavailableForSize || outForSize ? "option-chip-muted" : ""
                    }`}
                    onClick={() => selectColour(colour)}
                    title={
                      unavailableForSize
                        ? `Select ${colour} (switches size if needed)`
                        : outForSize
                          ? `${colour} is currently out of stock in ${selectedVariant.size}`
                          : colour
                    }
                  >
                    {colour}
                    {outForSize && !unavailableForSize ? " (Out)" : ""}
                  </button>
                );
              })}
            </div>
          </div>

          <div
            className={`shop-availability-banner shop-availability-${stockStatus.tone}`}
            role="status"
            aria-live="polite"
          >
            <Package size={16} aria-hidden="true" />
            <div>
              <strong>{stockStatus.label}</strong>
              <span>SKU: {selectedVariant.sku}</span>
            </div>
          </div>

          <div className="shop-pdp-cta">
            <div className="shop-pdp-buy-row">
              <div className="shop-qty-stepper" aria-label="Select quantity">
                <button
                  type="button"
                  aria-label="Decrease quantity"
                  disabled={selectedVariant.stockOnHand === 0 || quantity <= 1}
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                >
                  <Minus size={14} />
                </button>
                <span aria-live="polite">{quantity}</span>
                <button
                  type="button"
                  aria-label="Increase quantity"
                  disabled={
                    selectedVariant.stockOnHand === 0 ||
                    quantity >= Math.min(50, selectedVariant.stockOnHand)
                  }
                  onClick={() =>
                    setQuantity((q) => Math.min(50, selectedVariant.stockOnHand, q + 1))
                  }
                >
                  <Plus size={14} />
                </button>
              </div>

              <button
                type="button"
                className="primary-button shop-add-cart-btn"
                disabled={selectedVariant.stockOnHand === 0}
                onClick={() => {
                  addItem(selectedVariant.id, quantity, selectedVariant.stockOnHand);
                  setJustAdded(true);
                }}
              >
                <ShoppingBag size={16} aria-hidden="true" />
                {selectedVariant.stockOnHand === 0 ? "Out of stock" : "Add to cart"}
              </button>
            </div>

            {justAdded && (
              <div className="shop-added-banner" role="status" aria-live="polite">
                <span>
                  <Check size={14} aria-hidden="true" /> Added {selectedVariant.size} ·{" "}
                  {selectedVariant.colour} to cart.
                </span>
                <Link href="/cart">View cart &amp; checkout →</Link>
              </div>
            )}
          </div>

          <div className="shop-pdp-description">
            <h2>About this weave</h2>
            <p>{product.description}</p>
          </div>

          <div className="shop-guidance-list">
            <div className="shop-guidance-card">
              <div className="shop-guidance-head">
                <Ruler size={16} aria-hidden="true" />
                <h3>Dimensions &amp; sizing</h3>
                <span className="shop-placeholder-tag">Placeholder</span>
              </div>
              <p>{STOREFRONT_PLACEHOLDERS.dimensionsNote}</p>
            </div>

            <div className="shop-guidance-card">
              <div className="shop-guidance-head">
                <Info size={16} aria-hidden="true" />
                <h3>Care instructions</h3>
                <span className="shop-placeholder-tag">Placeholder</span>
              </div>
              <p>{STOREFRONT_PLACEHOLDERS.careNote}</p>
            </div>

            <div className="shop-guidance-card">
              <div className="shop-guidance-head">
                <Truck size={16} aria-hidden="true" />
                <h3>Delivery &amp; returns (India)</h3>
                <span className="shop-placeholder-tag">Placeholder</span>
              </div>
              <p>{STOREFRONT_PLACEHOLDERS.deliveryPromise}</p>
            </div>
          </div>
        </section>
      </div>

      {relatedProducts.length > 0 && (
        <section className="shop-section" aria-labelledby="related-heading">
          <div className="shop-section-head">
            <div>
              <div className="section-kicker">MORE IN {product.category.name.toUpperCase()}</div>
              <h2 id="related-heading">You may also like</h2>
            </div>
            <Link
              href={`/products?category=${encodeURIComponent(product.category.slug)}`}
              className="text-button"
            >
              Explore category →
            </Link>
          </div>
          <div className="shop-product-grid">
            {relatedProducts.map((item) => (
              <ProductCard key={item.id} product={item} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
