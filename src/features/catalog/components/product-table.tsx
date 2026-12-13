"use client";

import { Archive, Edit3, Eye, Globe, RotateCcw } from "lucide-react";
import type { ProductStatus } from "@/generated/prisma/enums";
import type { ProductDTO } from "@/features/catalog/types";
import { formatInr } from "@/lib/money";

const swatchClasses = ["sand", "sage", "sky", "rose", "clay"] as const;

function getSwatchClass(name: string): string {
  const sum = name.split("").reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  return swatchClasses[sum % swatchClasses.length];
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return parts.map((part) => part[0]).join("").slice(0, 2).toUpperCase() || "ML";
}

function getPriceSummary(product: ProductDTO): string {
  const activeVariants = product.variants.filter((variant) => variant.isActive);
  const pool = activeVariants.length > 0 ? activeVariants : product.variants;
  if (pool.length === 0) return "—";
  const prices = pool.map((variant) => variant.price);
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  return min === max ? formatInr(min) : `${formatInr(min)} – ${formatInr(max)}`;
}

function getTotalStock(product: ProductDTO): number {
  return product.variants
    .filter((variant) => variant.isActive)
    .reduce((sum, variant) => sum + variant.stockOnHand, 0);
}

interface ProductTableProps {
  products: ProductDTO[];
  busyProductId: string | null;
  emptyMessage: string;
  onEdit: (product: ProductDTO) => void;
  onPreview: (product: ProductDTO) => void;
  onStatusChange: (product: ProductDTO, status: ProductStatus) => void;
}

export function ProductTable({
  products,
  busyProductId,
  emptyMessage,
  onEdit,
  onPreview,
  onStatusChange,
}: ProductTableProps) {
  return (
    <div className="table-scroll">
      <table className="product-table">
        <thead>
          <tr>
            <th>PRODUCT</th>
            <th>PRICE</th>
            <th>INVENTORY</th>
            <th>STATUS</th>
            <th>
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {products.map((product) => {
            const cover = product.images[0];
            const totalStock = getTotalStock(product);
            const busy = busyProductId === product.id;
            const statusClass =
              product.status === "ACTIVE"
                ? "status-in-stock"
                : product.status === "DRAFT"
                  ? "status-low-stock"
                  : "status-out-of-stock";
            const statusLabel =
              product.status === "ACTIVE"
                ? "Published"
                : product.status === "DRAFT"
                  ? "Draft"
                  : "Archived";

            return (
              <tr key={product.id}>
                <td>
                  <div className="product-cell">
                    {cover ? (
                      <span className="product-thumb-cell">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={cover.url} alt={cover.altText || product.name} />
                      </span>
                    ) : (
                      <span className={`product-swatch swatch-${getSwatchClass(product.name)}`}>
                        {getInitials(product.name)}
                      </span>
                    )}
                    <span className="product-meta">
                      <strong>{product.name}</strong>
                      <small>
                        {product.categoryName} · {product.material}
                        {product.threadCount ? ` · ${product.threadCount} TC` : ""} ·{" "}
                        {product.variants.length}{" "}
                        {product.variants.length === 1 ? "variant" : "variants"}
                      </small>
                    </span>
                  </div>
                </td>
                <td className="price-cell">
                  <span className="mobile-cell-label">Price</span>
                  {getPriceSummary(product)}
                </td>
                <td>
                  <span className="mobile-cell-label">Inventory</span>
                  {totalStock} <span className="stock-unit">in stock</span>
                </td>
                <td>
                  <span className="mobile-cell-label">Status</span>
                  <span className={`status-pill ${statusClass}`}>
                    <i />
                    {statusLabel}
                  </span>
                </td>
                <td>
                  <div className="row-actions-group">
                    <button
                      type="button"
                      className="icon-button"
                      title="Preview product"
                      aria-label={`Preview ${product.name}`}
                      onClick={() => onPreview(product)}
                    >
                      <Eye size={16} />
                    </button>
                    <button
                      type="button"
                      className="icon-button"
                      title="Edit product"
                      aria-label={`Edit ${product.name}`}
                      onClick={() => onEdit(product)}
                    >
                      <Edit3 size={16} />
                    </button>
                    {product.status !== "ACTIVE" ? (
                      <button
                        type="button"
                        className="icon-button"
                        title="Publish product"
                        aria-label={`Publish ${product.name}`}
                        disabled={busy}
                        onClick={() => onStatusChange(product, "ACTIVE")}
                      >
                        <Globe size={16} />
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="icon-button"
                        title="Move to draft"
                        aria-label={`Move ${product.name} to draft`}
                        disabled={busy}
                        onClick={() => onStatusChange(product, "DRAFT")}
                      >
                        <RotateCcw size={16} />
                      </button>
                    )}
                    {product.status !== "ARCHIVED" && (
                      <button
                        type="button"
                        className="icon-button"
                        title="Archive product"
                        aria-label={`Archive ${product.name}`}
                        disabled={busy}
                        onClick={() => onStatusChange(product, "ARCHIVED")}
                      >
                        <Archive size={16} />
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {products.length === 0 && <div className="empty-search">{emptyMessage}</div>}
    </div>
  );
}
