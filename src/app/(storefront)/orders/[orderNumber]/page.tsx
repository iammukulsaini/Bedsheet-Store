import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowRight, CheckCircle2, Info } from "lucide-react";
import {
  CHECKOUT_PLACEHOLDERS,
  ORDER_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
} from "@/features/orders/constants";
import { PAYMENT_STATUS_LABELS } from "@/features/payments/constants";
import { SHIPMENT_STATUS_LABELS } from "@/features/shipping/constants";
import { OrderStatusTimeline } from "@/features/orders/components/order-status-timeline";
import { ReorderItemsButton } from "@/features/orders/components/reorder-items-button";
import { getPhase11FeatureFlags } from "@/lib/feature-flags";
import { formatInr } from "@/lib/money";
import { STOREFRONT_ROUTES } from "@/lib/routes";
import { getOrderByNumberWithToken } from "@/server/orders/order-service";

export const metadata: Metadata = {
  title: "Order Confirmation",
  description: "Your durable order summary and reserved items.",
  robots: { index: false, follow: false },
};

interface OrderReceiptPageProps {
  params: Promise<{ orderNumber: string }>;
  searchParams: Promise<{ token?: string | string[] }>;
}

export default function OrderConfirmationPage({ params, searchParams }: OrderReceiptPageProps) {
  return (
    <Suspense fallback={<div className="shop-container empty-search">Loading order summary…</div>}>
      <OrderConfirmationContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function OrderConfirmationContent({ params, searchParams }: OrderReceiptPageProps) {
  const [{ orderNumber }, query] = await Promise.all([params, searchParams]);
  const rawToken = Array.isArray(query.token) ? query.token[0] : query.token;
  if (!rawToken) {
    notFound();
  }

  const order = await getOrderByNumberWithToken(orderNumber, rawToken);
  if (!order) {
    notFound();
  }
  const flags = getPhase11FeatureFlags();

  return (
    <div className="shop-container">
      <section className="panel receipt-panel">
        <div className="receipt-header">
          <div className="receipt-icon">
            <CheckCircle2 size={24} aria-hidden="true" />
          </div>
          <div>
            <div className="eyebrow">
              <span className="eyebrow-line" /> ORDER RECORDED
            </div>
            <h1>
              Order <em>{order.orderNumber}</em>
            </h1>
            <p className="page-intro">
              Your items have been reserved in PostgreSQL. Save your order number—you can check live updates anytime on Track Order.
            </p>
          </div>
        </div>

        <OrderStatusTimeline status={order.status} />

        <div className="receipt-meta-grid">
          <div className="review-box">
            <div className="section-kicker">ORDER &amp; PAYMENT STATUS</div>
            <strong>Order: {ORDER_STATUS_LABELS[order.status]}</strong>
            <p>
              Payment:{" "}
              <strong>
                {order.paymentMethod === "CASH_ON_DELIVERY" && order.paymentStatus === "PENDING"
                  ? "Unpaid · Awaiting COD collection"
                  : PAYMENT_STATUS_LABELS[order.paymentStatus]}
              </strong>{" "}
              ({PAYMENT_METHOD_LABELS[order.paymentMethod]})
            </p>
            <small>Placed on {new Date(order.createdAt).toLocaleString("en-IN")}</small>
          </div>

          <div className="review-box">
            <div className="section-kicker">DELIVERY ADDRESS</div>
            <strong>{order.customerName}</strong>
            <p>
              {order.shippingAddress}
              <br />
              {order.shippingCity}, {order.shippingState} — {order.shippingPostalCode}
            </p>
            <small>
              +91 {order.customerPhone}
              {order.customerEmail ? ` · ${order.customerEmail}` : ""}
            </small>
          </div>
        </div>

        <div className="review-items-list">
          <div className="section-kicker">SHIPMENT &amp; DISPATCH</div>
          {order.publicShipment?.trackingNumber ? (
            <div className="review-item-row">
              <div>
                <strong>
                  {SHIPMENT_STATUS_LABELS[order.publicShipment.status]} ·{" "}
                  {order.publicShipment.carrier || "Carrier"}
                </strong>
                <span>Tracking: {order.publicShipment.trackingNumber}</span>
              </div>
              {order.publicShipment.trackingUrl ? (
                <a
                  href={order.publicShipment.trackingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-button"
                >
                  Track parcel
                </a>
              ) : (
                <span>Track anytime on Track Order</span>
              )}
            </div>
          ) : (
            <div className="review-item-row">
              <div>
                <strong>
                  {order.publicShipment
                    ? SHIPMENT_STATUS_LABELS[order.publicShipment.status]
                    : "Awaiting packing & dispatch"}
                </strong>
                <span>
                  Courier &amp; tracking updates will appear on Track Order once dispatched.
                </span>
              </div>
            </div>
          )}
        </div>

        <div className="review-items-list">
          <div className="section-kicker">ORDER ITEMS SNAPSHOT</div>
          {order.items.map((item) => (
            <div key={item.id} className="review-item-row">
              <div>
                <strong>{item.productName}</strong>
                <span>
                  {item.variantLabel} · SKU {item.sku} · {item.quantity} × {formatInr(item.unitPrice)}
                </span>
              </div>
              <strong>{formatInr(item.lineTotal)}</strong>
            </div>
          ))}
        </div>

        <div className="summary-rows receipt-totals">
          <div>
            <span>Subtotal</span>
            <strong>{formatInr(order.subtotal)}</strong>
          </div>
          {order.discount > 0 && (
            <div>
              <span>Discount ({order.couponCode ?? "Promo"})</span>
              <strong>−{formatInr(order.discount)}</strong>
            </div>
          )}
          <div>
            <span>Shipping (placeholder)</span>
            <strong>{formatInr(order.shippingFee)}</strong>
          </div>
          <div className="summary-total-row">
            <span>Total</span>
            <strong>{formatInr(order.total)}</strong>
          </div>
        </div>

        <div className="receipt-notice">
          <Info size={16} aria-hidden="true" />
          <div>
            <p>{CHECKOUT_PLACEHOLDERS.confirmationChannelNote}</p>
            <p>{CHECKOUT_PLACEHOLDERS.taxPolicyNote}</p>
          </div>
        </div>

        <div className="shop-empty-actions" style={{ display: "grid", gap: "12px" }}>
          <ReorderItemsButton items={order.items} enabled={flags.quickReorderEnabled} />
          <div style={{ display: "flex", flexWrap: "wrap", gap: "10px" }}>
            <Link
              href={`${STOREFRONT_ROUTES.trackOrder}?order=${encodeURIComponent(order.orderNumber)}`}
              className="primary-button shop-cta-link"
            >
              Track order status <ArrowRight size={15} />
            </Link>
            <Link href={STOREFRONT_ROUTES.products} className="secondary-button shop-cta-link">
              Continue browsing
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
