"use client";

import { useState } from "react";
import { Edit3, Image as ImageIcon, Package, Sparkles, X } from "lucide-react";
import type { ProductDTO } from "@/features/catalog/types";
import { formatInr } from "@/lib/money";

interface ProductPreviewModalProps {
  product: ProductDTO;
  onClose: () => void;
  onEdit: (product: ProductDTO) => void;
}

export function ProductPreviewModal({
  product,
  onClose,
  onEdit,
}: ProductPreviewModalProps) {
  const [selectedImageIndex, setSelectedImageIndex] = useState(0);
  const initialVariant =
    product.variants.find((variant) => variant.isActive) ?? product.variants[0] ?? null;
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(
    initialVariant?.id ?? null
  );

  const selectedImage = product.images[selectedImageIndex] ?? product.images[0] ?? null;
  const selectedVariant =
    product.variants.find((variant) => variant.id === selectedVariantId) ?? initialVariant;

  const sizes = Array.from(new Set(product.variants.map((variant) => variant.size)));
  const coloursForSize = selectedVariant
    ? product.variants.filter((variant) => variant.size === selectedVariant.size)
    : product.variants;

  function pickSize(size: string) {
    const sameColour = product.variants.find(
      (variant) =>
        variant.size === size &&
        selectedVariant &&
        variant.colour === selectedVariant.colour
    );
    const fallback = product.variants.find((variant) => variant.size === size);
    const next = sameColour ?? fallback;
    if (next) setSelectedVariantId(next.id);
  }

  return (
    <div
      className="dialog-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="product-dialog product-preview-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="preview-dialog-title"
      >
        <div className="dialog-heading">
          <div>
            <div className="section-kicker">STOREFRONT PREVIEW</div>
            <h2 id="preview-dialog-title">{product.name}</h2>
          </div>
          <button type="button" className="icon-button" aria-label="Close" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="preview-layout">
          <div className="preview-gallery">
            <div className="preview-main-image">
              {selectedImage ? (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={selectedImage.url} alt={selectedImage.altText || product.name} />
                </>
              ) : (
                <div className="preview-empty-photo">
                  <ImageIcon size={28} />
                  <span>No product photos uploaded yet</span>
                </div>
              )}
            </div>

            {product.images.length > 0 && (
              <>
                <div className="preview-alt-caption">
                  Alt text: {selectedImage?.altText || "None"}
                </div>
                <div className="preview-thumbs">
                  {product.images.map((image, index) => (
                    <button
                      key={image.id}
                      type="button"
                      className={`preview-thumb ${
                        index === selectedImageIndex ? "preview-thumb-active" : ""
                      }`}
                      onClick={() => setSelectedImageIndex(index)}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={image.url} alt={image.altText || `${product.name} ${index + 1}`} />
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>

          <div className="preview-details">
            <div className="preview-badges">
              <span className="coming-soon-tag">{product.categoryName}</span>
              <span
                className={`status-pill ${
                  product.status === "ACTIVE"
                    ? "status-in-stock"
                    : product.status === "DRAFT"
                      ? "status-low-stock"
                      : "status-out-of-stock"
                }`}
              >
                <i />
                {product.status === "ACTIVE"
                  ? "Published"
                  : product.status === "DRAFT"
                    ? "Draft"
                    : "Archived"}
              </span>
              {product.isFeatured && (
                <span className="coming-soon-tag">
                  <Sparkles size={12} /> Featured
                </span>
              )}
            </div>

            {selectedVariant && (
              <div className="preview-price-row">
                <strong>{formatInr(selectedVariant.price)}</strong>
                {selectedVariant.compareAtPrice && (
                  <span className="compare-price">
                    {formatInr(selectedVariant.compareAtPrice)}
                  </span>
                )}
              </div>
            )}

            <div className="preview-specs">
              <span>Material: {product.material}</span>
              {product.threadCount && <span>· {product.threadCount} TC</span>}
              {product.pattern && <span>· {product.pattern}</span>}
            </div>

            <div className="preview-option-group">
              <div className="preview-option-label">Size</div>
              <div className="preview-pill-row">
                {sizes.map((size) => (
                  <button
                    key={size}
                    type="button"
                    className={`option-chip ${
                      selectedVariant?.size === size ? "option-chip-active" : ""
                    }`}
                    onClick={() => pickSize(size)}
                  >
                    {size}
                  </button>
                ))}
              </div>
            </div>

            <div className="preview-option-group">
              <div className="preview-option-label">Colour</div>
              <div className="preview-pill-row">
                {coloursForSize.map((variant) => (
                  <button
                    key={variant.id}
                    type="button"
                    className={`option-chip ${
                      selectedVariant?.id === variant.id ? "option-chip-active" : ""
                    }`}
                    onClick={() => setSelectedVariantId(variant.id)}
                  >
                    {variant.colour}
                    {!variant.isActive ? " (Hidden)" : ""}
                  </button>
                ))}
              </div>
            </div>

            {selectedVariant && (
              <div className="preview-variant-meta">
                <Package size={14} />
                <span>
                  SKU <strong>{selectedVariant.sku}</strong> · {selectedVariant.stockOnHand} in
                  stock
                </span>
              </div>
            )}

            <p className="preview-description">{product.description}</p>

            <div className="dialog-actions">
              <button type="button" className="secondary-button" onClick={onClose}>
                Close
              </button>
              <button
                type="button"
                className="primary-button"
                onClick={() => {
                  onClose();
                  onEdit(product);
                }}
              >
                <Edit3 size={15} /> Edit product
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
