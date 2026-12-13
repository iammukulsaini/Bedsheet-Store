"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import {
  ArrowRight,
  ExternalLink,
  LoaderCircle,
  PackageSearch,
  RefreshCw,
  Truck,
} from "lucide-react";
import { ORDER_STATUS_LABELS, PAYMENT_METHOD_LABELS } from "@/features/orders/constants";
import {
  RETURN_STATUS_LABELS,
  RETURN_TYPE_LABELS,
  SUPPORT_PLACEHOLDERS,
} from "@/features/operations/constants";
import { PAYMENT_STATUS_LABELS } from "@/features/payments/constants";
import { SHIPMENT_STATUS_LABELS } from "@/features/shipping/constants";
import { OrderStatusTimeline } from "@/features/orders/components/order-status-timeline";
import { ReorderItemsButton } from "@/features/orders/components/reorder-items-button";
import type { TrackedOrderDTO } from "@/features/orders/types";
import { formatInr } from "@/lib/money";

export function TrackOrderView({
  initialOrderNumber = "",
  quickReorderEnabled = true,
}: {
  initialOrderNumber?: string;
  quickReorderEnabled?: boolean;
}) {
  const [orderNumber, setOrderNumber] = useState(initialOrderNumber);
  const [customerPhone, setCustomerPhone] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [trackedOrder, setTrackedOrder] = useState<TrackedOrderDTO | null>(null);

  const [showReturnForm, setShowReturnForm] = useState(false);
  const [returnType, setReturnType] = useState<"RETURN" | "EXCHANGE">("RETURN");
  const [returnReason, setReturnReason] = useState("");
  const [returnNote, setReturnNote] = useState("");
  const [submittingReturn, setSubmittingReturn] = useState(false);
  const [returnError, setReturnError] = useState<string | null>(null);
  const [returnSuccess, setReturnSuccess] = useState<string | null>(null);

  async function handleReturnSubmit(event: FormEvent) {
    event.preventDefault();
    if (!trackedOrder) return;
    setSubmittingReturn(true);
    setReturnError(null);
    setReturnSuccess(null);

    try {
      const res = await fetch("/api/shop/track-order/return-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderNumber: trackedOrder.orderNumber,
          customerPhone,
          type: returnType,
          reason: returnReason,
          customerNote: returnNote || undefined,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setReturnError(payload.error ?? "Could not submit your request right now.");
        setSubmittingReturn(false);
        return;
      }

      setReturnReason("");
      setReturnNote("");
      setShowReturnForm(false);
      setReturnSuccess("Return / exchange request submitted. Our studio team will review it shortly.");
      await runLookup(trackedOrder.orderNumber, customerPhone);
    } catch {
      setReturnError("Network error while submitting return request.");
    } finally {
      setSubmittingReturn(false);
    }
  }

  async function runLookup(targetOrderNumber: string, targetPhone: string) {
    setLoading(true);
    setError(null);

    try {
      const response = await fetch("/api/shop/track-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderNumber: targetOrderNumber.trim(),
          customerPhone: targetPhone.trim(),
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        order?: TrackedOrderDTO;
        error?: string;
      };

      if (!response.ok || !payload.order) {
        setTrackedOrder(null);
        setError(
          payload.error ??
            "We couldn’t find an order matching those details. Check your order number and 10-digit mobile number."
        );
        setLoading(false);
        return;
      }

      setTrackedOrder(payload.order);
      setLoading(false);
    } catch {
      setError("Network error while looking up your order. Please try again.");
      setLoading(false);
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    await runLookup(orderNumber, customerPhone);
  }

  return (
    <div className="shop-container">
      <div className="track-order-wrap">
        <div className="shop-plp-header">
          <div>
            <div className="eyebrow">
              <span className="eyebrow-line" /> GUEST ORDER LOOKUP
            </div>
            <h1>
              Track your <em>order.</em>
            </h1>
            <p className="page-intro">
              Enter your order number and the 10-digit mobile number you used at checkout.
            </p>
          </div>
        </div>

        <form className="panel track-order-form" onSubmit={handleSubmit}>
          {error && (
            <div className="form-alert" role="alert">
              {error}
            </div>
          )}

          <div className="form-row">
            <label className="field-group">
              <span>Order number</span>
              <input
                value={orderNumber}
                onChange={(event) => setOrderNumber(event.target.value.toUpperCase())}
                placeholder="e.g. ML-20261210-A1B2C3D4"
                required
                autoFocus={!initialOrderNumber}
              />
            </label>

            <label className="field-group">
              <span>Checkout mobile number</span>
              <input
                type="tel"
                value={customerPhone}
                onChange={(event) => setCustomerPhone(event.target.value)}
                placeholder="10-digit mobile number"
                required
                autoFocus={Boolean(initialOrderNumber)}
              />
            </label>
          </div>

          <div className="dialog-actions">
            <button type="submit" className="primary-button" disabled={loading}>
              {loading ? (
                <>
                  <LoaderCircle size={15} className="auth-spinner" /> Checking status…
                </>
              ) : (
                <>
                  <PackageSearch size={15} /> Check order status
                </>
              )}
            </button>
          </div>
        </form>

        {trackedOrder && (
          <section className="panel receipt-panel track-result-panel" aria-live="polite">
            <div className="track-result-head">
              <div>
                <div className="section-kicker">LIVE ORDER STATUS</div>
                <h2>{trackedOrder.orderNumber}</h2>
                <p className="page-intro">
                  Placed on {new Date(trackedOrder.createdAt).toLocaleString("en-IN")} · Last
                  updated {new Date(trackedOrder.updatedAt).toLocaleString("en-IN")}
                </p>
              </div>
              <button
                type="button"
                className="secondary-button compact-button"
                disabled={loading}
                onClick={() => runLookup(trackedOrder.orderNumber, customerPhone)}
              >
                <RefreshCw size={14} /> Refresh
              </button>
            </div>

            <OrderStatusTimeline status={trackedOrder.status} />

            <div className="receipt-meta-grid">
              <div className="review-box">
                <div className="section-kicker">STATUS &amp; PAYMENT</div>
                <strong>Order: {ORDER_STATUS_LABELS[trackedOrder.status]}</strong>
                <p>
                  Payment:{" "}
                  <strong>
                    {trackedOrder.paymentMethod === "CASH_ON_DELIVERY" &&
                    trackedOrder.paymentStatus === "PENDING"
                      ? "Unpaid · Awaiting COD collection"
                      : PAYMENT_STATUS_LABELS[trackedOrder.paymentStatus]}
                  </strong>{" "}
                  ({PAYMENT_METHOD_LABELS[trackedOrder.paymentMethod]})
                </p>
                <small>
                  Destination: {trackedOrder.shippingCity}, {trackedOrder.shippingState}
                </small>
              </div>

              <div className="review-box">
                <div className="section-kicker">SHIPMENT &amp; TRACKING</div>
                {trackedOrder.shipment?.trackingNumber ? (
                  <>
                    <strong>
                      {trackedOrder.shipment.carrier || "Carrier"} ·{" "}
                      {trackedOrder.shipment.trackingNumber}
                    </strong>
                    <p>
                      Shipment status:{" "}
                      <strong>{SHIPMENT_STATUS_LABELS[trackedOrder.shipment.status]}</strong>
                    </p>
                    {trackedOrder.shipment.shippedAt && (
                      <small>
                        Dispatched:{" "}
                        {new Date(trackedOrder.shipment.shippedAt).toLocaleString("en-IN")}
                      </small>
                    )}
                    {trackedOrder.shipment.deliveredAt && (
                      <small>
                        Delivered:{" "}
                        {new Date(trackedOrder.shipment.deliveredAt).toLocaleString("en-IN")}
                      </small>
                    )}
                    {trackedOrder.shipment.trackingUrl && (
                      <a
                        href={trackedOrder.shipment.trackingUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-button"
                      >
                        Track parcel <ExternalLink size={12} />
                      </a>
                    )}
                  </>
                ) : trackedOrder.shipment?.status === "PACKED" ? (
                  <>
                    <strong>
                      <Truck size={14} aria-hidden="true" /> Packed &amp; ready for dispatch
                    </strong>
                    <p>
                      Your parcel is packed at the studio. Courier tracking details will appear here
                      shortly after handover.
                    </p>
                  </>
                ) : (
                  <>
                    <strong>
                      <Truck size={14} aria-hidden="true" /> Awaiting dispatch details
                    </strong>
                    <p>
                      Tracking number and courier updates will appear here once your order is
                      dispatched.
                    </p>
                  </>
                )}
              </div>
            </div>

            {trackedOrder.shipment && trackedOrder.shipment.events.length > 0 && (
              <div className="review-items-list">
                <div className="section-kicker">SHIPMENT TIMELINE</div>
                {trackedOrder.shipment.events.map((ev) => (
                  <div key={ev.id} className="review-item-row">
                    <div>
                      <strong>{ev.label}</strong>
                      <span>
                        {ev.location ? `Location: ${ev.location}` : "Studio / carrier update"}
                      </span>
                    </div>
                    <span>{new Date(ev.occurredAt).toLocaleString("en-IN")}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="review-items-list">
              <div className="section-kicker">ITEMS IN THIS ORDER</div>
              {trackedOrder.items.map((item) => (
                <div key={item.id} className="review-item-row">
                  <div>
                    <strong>{item.productName}</strong>
                    <span>
                      {item.variantLabel} · SKU {item.sku} · {item.quantity} ×{" "}
                      {formatInr(item.unitPrice)}
                    </span>
                  </div>
                  <strong>{formatInr(item.lineTotal)}</strong>
                </div>
              ))}
            </div>

            <div className="summary-rows receipt-totals">
              <div>
                <span>Subtotal</span>
                <strong>{formatInr(trackedOrder.subtotal)}</strong>
              </div>
              <div>
                <span>Shipping (placeholder)</span>
                <strong>{formatInr(trackedOrder.shippingFee)}</strong>
              </div>
              <div className="summary-total-row">
                <span>Total</span>
                <strong>{formatInr(trackedOrder.total)}</strong>
              </div>
            </div>

            {trackedOrder.returnRequests && trackedOrder.returnRequests.length > 0 && (
              <div className="review-items-list">
                <div className="section-kicker">RETURN &amp; EXCHANGE REQUESTS</div>
                {trackedOrder.returnRequests.map((req) => (
                  <div key={req.id} className="review-item-row">
                    <div>
                      <strong>
                        {RETURN_TYPE_LABELS[req.type]} · {RETURN_STATUS_LABELS[req.status]}
                      </strong>
                      <span>
                        Reason: {req.reason}
                        {req.refundAmount !== null
                          ? ` · Refund ${formatInr(req.refundAmount)}`
                          : ""}
                      </span>
                    </div>
                    <span>{new Date(req.createdAt).toLocaleDateString("en-IN")}</span>
                  </div>
                ))}
              </div>
            )}

            {returnSuccess && (
              <div className="order-success-banner" role="status">
                <span>{returnSuccess}</span>
              </div>
            )}

            {trackedOrder.status === "DELIVERED" && (
              <div className="editor-section">
                <div className="editor-section-head">
                  <div>
                    <h3>Need a return or exchange?</h3>
                    <p className="editor-hint">
                      Eligible within {SUPPORT_PLACEHOLDERS.returnWindowDays} days of delivery (temporary policy).
                    </p>
                  </div>
                  <button
                    type="button"
                    className="secondary-button compact-button"
                    onClick={() => setShowReturnForm((v) => !v)}
                  >
                    {showReturnForm ? "Hide form" : "Request return / exchange"}
                  </button>
                </div>

                {showReturnForm && (
                  <form className="catalog-form" onSubmit={handleReturnSubmit}>
                    {returnError && (
                      <div className="form-alert" role="alert">
                        {returnError}
                      </div>
                    )}
                    <div className="form-row">
                      <label className="field-group">
                        <span>Request type</span>
                        <select
                          value={returnType}
                          onChange={(e) => setReturnType(e.target.value as "RETURN" | "EXCHANGE")}
                        >
                          <option value="RETURN">Return &amp; Refund</option>
                          <option value="EXCHANGE">Size / Colour Exchange</option>
                        </select>
                      </label>
                      <label className="field-group">
                        <span>Reason</span>
                        <input
                          type="text"
                          required
                          minLength={4}
                          value={returnReason}
                          placeholder="e.g. Wrong bed size ordered"
                          onChange={(e) => setReturnReason(e.target.value)}
                        />
                      </label>
                    </div>
                    <label className="field-group">
                      <span>Additional notes (optional)</span>
                      <input
                        type="text"
                        value={returnNote}
                        placeholder="Packaging condition or exchange preference"
                        onChange={(e) => setReturnNote(e.target.value)}
                      />
                    </label>
                    <div>
                      <button
                        type="submit"
                        className="primary-button"
                        disabled={submittingReturn}
                      >
                        {submittingReturn ? "Submitting…" : "Submit request"}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}

            <div className="shop-empty-actions" style={{ display: "grid", gap: "12px" }}>
              <ReorderItemsButton items={trackedOrder.items} enabled={quickReorderEnabled} />
              <div style={{ display: "flex", flexWrap: "wrap", gap: "10px" }}>
                <Link href={trackedOrder.receiptUrl} className="primary-button shop-cta-link">
                  Open full receipt <ArrowRight size={15} />
                </Link>
                <Link href="/products" className="secondary-button shop-cta-link">
                  Continue browsing
                </Link>
              </div>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
