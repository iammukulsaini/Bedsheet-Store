"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowRight, Image as ImageIcon, Minus, Plus, ShoppingBag, Trash2 } from "lucide-react";
import { CHECKOUT_PLACEHOLDERS } from "@/features/orders/constants";
import { useCart } from "@/features/orders/components/cart-provider";
import type { ServerCartSummary } from "@/features/orders/types";
import { formatInr } from "@/lib/money";

export function CartPageView() {
  const { items, setQuantity, removeItem, clearCart } = useCart();
  const [summary, setSummary] = useState<ServerCartSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function hydrate() {
      if (items.length === 0) {
        setSummary({
          items: [],
          itemCount: 0,
          subtotal: 0,
          shippingFee: 0,
          discount: 0,
          total: 0,
          hasIssues: false,
        });
        setLoading(false);
        setError(null);
        return;
      }

      setLoading(true);
      setError(null);
      try {
        const res = await fetch("/api/shop/cart", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ items }),
        });
        const data = (await res.json()) as ServerCartSummary & { error?: string };
        if (cancelled) return;
        if (!res.ok) {
          setError(data.error ?? "Unable to verify cart prices and stock.");
          setLoading(false);
          return;
        }
        setSummary(data);
        setLoading(false);
      } catch {
        if (!cancelled) {
          setError("Network error while checking live stock and prices.");
          setLoading(false);
        }
      }
    }

    void hydrate();
    return () => {
      cancelled = true;
    };
  }, [items]);

  if (!loading && items.length === 0) {
    return (
      <div className="shop-container">
        <div className="shop-empty-state">
          <div className="empty-view-icon">
            <ShoppingBag size={22} />
          </div>
          <h1>Your cart is empty.</h1>
          <p>Browse our published cotton, sateen, and linen bedsheets to add items to your cart.</p>
          <div className="shop-empty-actions">
            <Link href="/products" className="primary-button shop-cta-link">
              Browse bedding <ArrowRight size={15} />
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="shop-container">
      <div className="shop-plp-header">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" /> SHOPPING BAG
          </div>
          <h1>
            Your <em>cart.</em>
          </h1>
          <p className="page-intro">
            Prices and stock availability below are recalculated directly from PostgreSQL.
          </p>
        </div>
        {items.length > 0 && (
          <button type="button" className="secondary-button compact-button" onClick={clearCart}>
            Clear cart
          </button>
        )}
      </div>

      {error && (
        <div className="form-alert" role="alert">
          {error}
        </div>
      )}

      {loading && !summary ? (
        <div className="shop-empty-state">Checking live stock and prices…</div>
      ) : summary ? (
        <div className="cart-layout">
          <div className="cart-items-col">
            {summary.items.map((line) => (
              <article key={line.variantId} className="cart-line-card">
                <div className="cart-line-thumb">
                  {line.imageUrl ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img src={line.imageUrl} alt={line.imageAlt} />
                  ) : (
                    <div className="shop-card-no-photo">
                      <ImageIcon size={20} aria-hidden="true" />
                    </div>
                  )}
                </div>

                <div className="cart-line-info">
                  <div className="cart-line-head">
                    <div>
                      {line.productSlug ? (
                        <Link
                          href={`/products/${line.productSlug}`}
                          className="cart-line-title"
                        >
                          {line.productName}
                        </Link>
                      ) : (
                        <strong className="cart-line-title">{line.productName}</strong>
                      )}
                      <div className="cart-line-meta">
                        {line.size} · {line.colour} · SKU {line.sku}
                      </div>
                    </div>
                    <strong className="cart-line-total">{formatInr(line.lineTotal)}</strong>
                  </div>

                  {line.issue && (
                    <div className="cart-line-issue" role="alert">
                      <AlertTriangle size={14} aria-hidden="true" />
                      <span>{line.issue}</span>
                    </div>
                  )}

                  <div className="cart-line-actions">
                    <span className="cart-unit-price">{formatInr(line.unitPrice)} each</span>

                    <div className="shop-qty-stepper" aria-label={`Quantity for ${line.productName}`}>
                      <button
                        type="button"
                        aria-label="Decrease quantity"
                        disabled={!line.isAvailable || line.requestedQuantity <= 1}
                        onClick={() =>
                          setQuantity(line.variantId, line.requestedQuantity - 1, line.stockOnHand)
                        }
                      >
                        <Minus size={13} />
                      </button>
                      <span>{line.requestedQuantity}</span>
                      <button
                        type="button"
                        aria-label="Increase quantity"
                        disabled={
                          !line.isAvailable ||
                          line.requestedQuantity >= Math.min(50, line.stockOnHand)
                        }
                        onClick={() =>
                          setQuantity(line.variantId, line.requestedQuantity + 1, line.stockOnHand)
                        }
                      >
                        <Plus size={13} />
                      </button>
                    </div>

                    {line.isAvailable &&
                      line.requestedQuantity > line.stockOnHand &&
                      line.stockOnHand > 0 && (
                        <button
                          type="button"
                          className="secondary-button compact-button"
                          onClick={() =>
                            setQuantity(line.variantId, line.stockOnHand, line.stockOnHand)
                          }
                        >
                          Set to {line.stockOnHand}
                        </button>
                      )}

                    <button
                      type="button"
                      className="text-danger-button"
                      onClick={() => removeItem(line.variantId)}
                    >
                      <Trash2 size={13} /> Remove
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>

          <aside className="panel cart-summary-panel" aria-label="Order summary">
            <h2>Order summary</h2>
            <div className="summary-rows">
              <div>
                <span>Items ({summary.itemCount})</span>
                <strong>{formatInr(summary.subtotal)}</strong>
              </div>
              <div>
                <span>Shipping (placeholder)</span>
                <strong>{formatInr(summary.shippingFee)}</strong>
              </div>
              <div className="summary-total-row">
                <span>Estimated total</span>
                <strong>{formatInr(summary.total)}</strong>
              </div>
            </div>

            <p className="summary-policy-note">{CHECKOUT_PLACEHOLDERS.shippingPolicyNote}</p>
            <p className="summary-policy-note">{CHECKOUT_PLACEHOLDERS.taxPolicyNote}</p>

            {summary.hasIssues ? (
              <div className="form-alert" role="alert">
                Resolve the stock or availability issue above before proceeding to checkout.
              </div>
            ) : (
              <Link href="/checkout" className="primary-button shop-cta-link cart-checkout-btn">
                Proceed to checkout <ArrowRight size={15} />
              </Link>
            )}
          </aside>
        </div>
      ) : null}
    </div>
  );
}
