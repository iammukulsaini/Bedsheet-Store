"use client";

import { useState } from "react";
import Link from "next/link";
import { LoaderCircle, RotateCcw, ShoppingBag } from "lucide-react";
import { useCart } from "@/features/orders/components/cart-provider";
import { buildReorderSelectionPure } from "@/features/orders/reorder";
import type { OrderItemSnapshotDTO, ServerCartSummary } from "@/features/orders/types";
import { STOREFRONT_ROUTES } from "@/lib/routes";

export function ReorderItemsButton({
  items,
  enabled = true,
}: {
  items: OrderItemSnapshotDTO[];
  enabled?: boolean;
}) {
  const { addItem } = useCart();
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{
    addedCount: number;
    notes: string[];
    error?: string;
  } | null>(null);

  if (!enabled || items.length === 0) {
    return null;
  }

  async function handleReorder() {
    setLoading(true);
    setFeedback(null);

    const candidateItems = items
      .filter((item): item is OrderItemSnapshotDTO & { variantId: string } => Boolean(item.variantId))
      .map((item) => ({
        variantId: item.variantId,
        quantity: Math.max(1, Math.min(50, item.quantity)),
      }));

    if (candidateItems.length === 0) {
      setLoading(false);
      setFeedback({
        addedCount: 0,
        notes: ["None of the variants from this order are currently listed in the catalog."],
      });
      return;
    }

    try {
      const response = await fetch("/api/shop/cart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: candidateItems }),
      });

      const payload = (await response.json().catch(() => null)) as
        | (ServerCartSummary & { error?: string })
        | null;

      if (!response.ok || !payload || !Array.isArray(payload.items)) {
        setFeedback({
          addedCount: 0,
          notes: [],
          error: payload?.error ?? "Unable to check current stock right now.",
        });
        setLoading(false);
        return;
      }

      const selection = buildReorderSelectionPure(items, payload.items);
      let addedUnits = 0;
      const notes: string[] = [];

      for (const line of selection.addableItems) {
        addItem(line.variantId, line.quantity, line.maxStock);
        addedUnits += line.quantity;
        if (line.cappedFromRequested) {
          notes.push(`${line.productName} adjusted to ${line.quantity} unit(s) based on current stock.`);
        }
      }

      for (const skipped of selection.skippedItems) {
        notes.push(`${skipped.productName} (${skipped.sku}) skipped: ${skipped.reason}`);
      }

      setFeedback({
        addedCount: addedUnits,
        notes,
      });
    } catch {
      setFeedback({
        addedCount: 0,
        notes: [],
        error: "Network error while checking live catalog availability.",
      });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={{ display: "grid", gap: "10px" }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "center" }}>
        <button
          type="button"
          className="secondary-button"
          disabled={loading}
          onClick={handleReorder}
        >
          {loading ? <LoaderCircle size={14} className="spin" /> : <RotateCcw size={14} />}
          {loading ? "Checking live stock…" : "Reorder available items"}
        </button>

        {feedback && feedback.addedCount > 0 && (
          <Link href={STOREFRONT_ROUTES.cart} className="primary-button shop-cta-link">
            <ShoppingBag size={14} /> Go to Cart ({feedback.addedCount} added)
          </Link>
        )}
      </div>

      {feedback?.error && (
        <div className="form-alert" role="alert">
          {feedback.error}
        </div>
      )}

      {feedback && !feedback.error && (
        <div
          className={feedback.addedCount > 0 ? "order-success-banner" : "form-alert"}
          role="status"
          style={{ display: "grid", gap: "4px" }}
        >
          <strong>
            {feedback.addedCount > 0
              ? `Added ${feedback.addedCount} item unit(s) to your cart using current prices.`
              : "No items from this order are currently available to reorder."}
          </strong>
          {feedback.notes.map((note, idx) => (
            <span key={idx}>{note}</span>
          ))}
        </div>
      )}
    </div>
  );
}
