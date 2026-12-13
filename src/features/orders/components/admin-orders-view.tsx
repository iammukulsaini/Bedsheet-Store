"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  CheckCircle2,
  ClipboardList,
  ExternalLink,
  LoaderCircle,
  PackageCheck,
  Search,
  ShoppingBag,
  Truck,
  X,
  XCircle,
} from "lucide-react";
import type { OrderStatus } from "@/generated/prisma/enums";
import { updateOrderStatusAction } from "@/features/orders/actions/order-actions";
import {
  confirmCodOrderAction,
  markCodCollectedAction,
} from "@/features/payments/actions/payment-actions";
import { PAYMENT_STATUS_LABELS } from "@/features/payments/constants";
import { SHIPMENT_STATUS_LABELS } from "@/features/shipping/constants";
import {
  ALLOWED_ORDER_STATUS_TRANSITIONS,
  ORDER_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
} from "@/features/orders/constants";
import type { OrderDTO } from "@/features/orders/types";
import { formatInr } from "@/lib/money";
import { ADMIN_ROUTES } from "@/lib/routes";

interface AdminOrdersViewProps {
  orders: OrderDTO[];
  summary: {
    totalOrders: number;
    pendingCount: number;
    activeCount: number;
    cancelledCount: number;
  };
}

function parseStatusFilter(raw: string | null): "ALL" | OrderStatus {
  if (
    raw === "PENDING" ||
    raw === "CONFIRMED" ||
    raw === "PROCESSING" ||
    raw === "SHIPPED" ||
    raw === "DELIVERED" ||
    raw === "CANCELLED" ||
    raw === "RETURNED"
  ) {
    return raw;
  }
  return "ALL";
}

function getOrderStatusClass(status: OrderStatus): string {
  if (status === "CONFIRMED" || status === "DELIVERED") return "status-in-stock";
  if (status === "CANCELLED" || status === "RETURNED") return "status-out-of-stock";
  return "status-low-stock";
}

const dateFormatter = new Intl.DateTimeFormat("en-IN", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export function AdminOrdersView({ orders, summary }: AdminOrdersViewProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const statusFilter = parseStatusFilter(searchParams.get("status"));
  const [query, setQuery] = useState(() => searchParams.get("q") ?? "");
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const selectedOrder = useMemo(
    () => orders.find((order) => order.id === selectedOrderId) ?? null,
    [orders, selectedOrderId]
  );

  function updateQueryParams(updates: Record<string, string | null>) {
    const next = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(updates)) {
      if (!value || value === "ALL") {
        next.delete(key);
      } else {
        next.set(key, value);
      }
    }
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  const filteredOrders = useMemo(() => {
    const search = query.trim().toLowerCase();
    return orders.filter((order) => {
      if (statusFilter !== "ALL" && order.status !== statusFilter) return false;
      if (!search) return true;
      const itemsText = order.items
        .map((item) => `${item.productName} ${item.sku} ${item.variantLabel}`)
        .join(" ");
      return `${order.orderNumber} ${order.customerName} ${order.customerPhone} ${order.customerEmail ?? ""} ${order.shippingCity} ${order.shippingPostalCode} ${itemsText}`
        .toLowerCase()
        .includes(search);
    });
  }, [orders, query, statusFilter]);

  async function handleStatusTransition(order: OrderDTO, nextStatus: OrderStatus) {
    if (nextStatus === "CANCELLED" && cancelReason.trim().length < 3) {
      setActionError("Enter a cancellation reason (at least 3 characters) before cancelling.");
      return;
    }

    setUpdatingStatus(true);
    setActionError(null);
    setActionMessage(null);

    const result = await updateOrderStatusAction({
      orderId: order.id,
      nextStatus,
      reason: nextStatus === "CANCELLED" ? cancelReason.trim() : undefined,
    });

    setUpdatingStatus(false);

    if (!result.ok) {
      setActionError(result.error);
      return;
    }

    if (nextStatus === "CANCELLED") {
      setCancelReason("");
    }
    setActionMessage(
      result.data.stockRestored
        ? `Order ${result.data.order.orderNumber} marked ${ORDER_STATUS_LABELS[nextStatus]} and reserved stock was restored once.`
        : `Order ${result.data.order.orderNumber} updated to ${ORDER_STATUS_LABELS[nextStatus]}.`
    );
    router.refresh();
  }

  async function handleCodConfirm(order: OrderDTO) {
    setUpdatingStatus(true);
    setActionError(null);
    setActionMessage(null);
    const res = await confirmCodOrderAction(order.id);
    setUpdatingStatus(false);
    if (!res.ok) {
      setActionError(res.error);
      return;
    }
    setActionMessage(`COD confirmed for ${order.orderNumber} (unpaid awaiting collection).`);
    router.refresh();
  }

  async function handleCodCollect(order: OrderDTO) {
    setUpdatingStatus(true);
    setActionError(null);
    setActionMessage(null);
    const res = await markCodCollectedAction(order.id);
    setUpdatingStatus(false);
    if (!res.ok) {
      setActionError(res.error);
      return;
    }
    setActionMessage(`COD payment marked collected & paid for ${order.orderNumber}.`);
    router.refresh();
  }

  return (
    <>
      <div className="welcome-row">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" /> ORDER QUEUE &amp; LIFECYCLE
          </div>
          <h1>
            Orders &amp; <em>fulfilment.</em>
          </h1>
          <p className="page-intro">
            Review customer snapshots, advance allowed order statuses, and cancel orders with single-restore inventory protection.
          </p>
        </div>
      </div>

      <div className="metric-grid">
        <article className="metric-card">
          <div className="metric-top">
            <span className="metric-label">Total orders</span>
            <span className="metric-icon sage">
              <ShoppingBag size={17} strokeWidth={1.7} />
            </span>
          </div>
          <div className="metric-value">{summary.totalOrders}</div>
          <div className="metric-foot">
            <span className="metric-note">Durable order snapshots</span>
          </div>
        </article>

        <button
          type="button"
          className="metric-card metric-card-btn"
          onClick={() => updateQueryParams({ status: "PENDING" })}
        >
          <div className="metric-top">
            <span className="metric-label">Pending review</span>
            <span className="metric-icon peach">
              <ClipboardList size={17} strokeWidth={1.7} />
            </span>
          </div>
          <div className="metric-value">{summary.pendingCount}</div>
          <div className="metric-foot">
            <span className="metric-note">Click to filter pending</span>
          </div>
        </button>

        <article className="metric-card">
          <div className="metric-top">
            <span className="metric-label">Open queue</span>
            <span className="metric-icon blue">
              <PackageCheck size={17} strokeWidth={1.7} />
            </span>
          </div>
          <div className="metric-value">{summary.activeCount}</div>
          <div className="metric-foot">
            <span className="metric-note">Pending, confirmed &amp; processing</span>
          </div>
        </article>

        <button
          type="button"
          className="metric-card metric-card-btn"
          onClick={() => updateQueryParams({ status: "CANCELLED" })}
        >
          <div className="metric-top">
            <span className="metric-label">Cancelled</span>
            <span className="metric-icon lavender">
              <XCircle size={17} strokeWidth={1.7} />
            </span>
          </div>
          <div className="metric-value">{summary.cancelledCount}</div>
          <div className="metric-foot">
            <span className="metric-note">Stock restored once</span>
          </div>
        </button>
      </div>

      <section className="panel products-panel products-page-panel">
        <div className="products-toolbar">
          <div className="products-count">
            <strong>{filteredOrders.length}</strong> of {orders.length} orders
          </div>

          <label className="search-box">
            <Search size={16} />
            <input
              value={query}
              onChange={(event) => {
                const val = event.target.value;
                setQuery(val);
                updateQueryParams({ q: val.trim() || null });
              }}
              placeholder="Search order #, customer, phone, PIN, SKU…"
              aria-label="Search orders"
            />
          </label>

          <select
            className="select-button"
            aria-label="Filter by order status"
            value={statusFilter}
            onChange={(event) => updateQueryParams({ status: event.target.value })}
          >
            <option value="ALL">All statuses</option>
            {(Object.keys(ORDER_STATUS_LABELS) as OrderStatus[]).map((status) => (
              <option key={status} value={status}>
                {ORDER_STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </div>

        <div className="table-scroll">
          <table className="product-table orders-table">
            <thead>
              <tr>
                <th>ORDER &amp; CUSTOMER</th>
                <th>TOTAL</th>
                <th>PAYMENT</th>
                <th>STATUS</th>
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredOrders.map((order) => (
                <tr key={order.id}>
                  <td>
                    <div className="product-meta">
                      <strong>
                        {order.orderNumber} · {order.customerName}
                      </strong>
                      <small>
                        {dateFormatter.format(new Date(order.createdAt))} · +91{" "}
                        {order.customerPhone} · {order.shippingCity} ({order.shippingPostalCode})
                      </small>
                    </div>
                  </td>
                  <td className="price-cell">
                    <span className="mobile-cell-label">Total</span>
                    {formatInr(order.total)}{" "}
                    <span className="stock-unit">
                      ({order.items.reduce((sum, i) => sum + i.quantity, 0)} items)
                    </span>
                  </td>
                  <td>
                    <span className="mobile-cell-label">Payment</span>
                    <div className="product-meta">
                      <strong>
                        {order.paymentMethod === "CASH_ON_DELIVERY" &&
                        order.paymentStatus === "PENDING"
                          ? "Unpaid (COD)"
                          : PAYMENT_STATUS_LABELS[order.paymentStatus]}
                      </strong>
                      <small>{order.paymentMethod.replaceAll("_", " ")}</small>
                    </div>
                  </td>
                  <td>
                    <span className="mobile-cell-label">Status</span>
                    <span className={`status-pill ${getOrderStatusClass(order.status)}`}>
                      <i />
                      {ORDER_STATUS_LABELS[order.status]}
                    </span>
                  </td>
                  <td>
                    <div className="row-actions-group">
                      <button
                        type="button"
                        className="secondary-button compact-button"
                        onClick={() => {
                          setActionError(null);
                          setActionMessage(null);
                          setSelectedOrderId(order.id);
                        }}
                      >
                        Inspect / update
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {filteredOrders.length === 0 && (
            <div className="empty-search">
              {orders.length === 0
                ? "No customer orders yet. Place a test order from /checkout to see it here."
                : "No orders match your search or status filter."}
            </div>
          )}
        </div>
      </section>

      {selectedOrder && (
        <div
          className="dialog-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !updatingStatus) {
              setSelectedOrderId(null);
            }
          }}
        >
          <section
            className="product-dialog product-editor-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="order-detail-title"
          >
            <div className="dialog-heading">
              <div>
                <div className="section-kicker">ORDER SNAPSHOT</div>
                <h2 id="order-detail-title">{selectedOrder.orderNumber}</h2>
              </div>
              <button
                type="button"
                className="icon-button"
                aria-label="Close"
                onClick={() => setSelectedOrderId(null)}
                disabled={updatingStatus}
              >
                <X size={18} />
              </button>
            </div>

            <div className="catalog-form">
              {actionError && (
                <div className="form-alert" role="alert">
                  {actionError}
                </div>
              )}
              {actionMessage && (
                <div className="order-success-banner" role="status">
                  <CheckCircle2 size={15} aria-hidden="true" />
                  <span>{actionMessage}</span>
                </div>
              )}

              <div className="review-box-grid">
                <div className="review-box">
                  <div className="section-kicker">CUSTOMER &amp; SHIPPING SNAPSHOT</div>
                  <strong>{selectedOrder.customerName}</strong>
                  <p>
                    {selectedOrder.shippingAddress}
                    <br />
                    {selectedOrder.shippingCity}, {selectedOrder.shippingState} —{" "}
                    {selectedOrder.shippingPostalCode}
                  </p>
                  <small>
                    +91 {selectedOrder.customerPhone}
                    {selectedOrder.customerEmail ? ` · ${selectedOrder.customerEmail}` : ""}
                  </small>
                  {selectedOrder.note && <small>Note: {selectedOrder.note}</small>}
                </div>

                <div className="review-box">
                  <div className="section-kicker">STATUS &amp; PAYMENT</div>
                  <strong>
                    {ORDER_STATUS_LABELS[selectedOrder.status]} ·{" "}
                    {selectedOrder.paymentMethod === "CASH_ON_DELIVERY" &&
                    selectedOrder.paymentStatus === "PENDING"
                      ? "Unpaid · Awaiting COD collection"
                      : `Payment ${PAYMENT_STATUS_LABELS[selectedOrder.paymentStatus]}`}
                  </strong>
                  <p>{PAYMENT_METHOD_LABELS[selectedOrder.paymentMethod]}</p>
                  <small>
                    Subtotal {formatInr(selectedOrder.subtotal)} · Shipping{" "}
                    {formatInr(selectedOrder.shippingFee)} · Total{" "}
                    <strong>{formatInr(selectedOrder.total)}</strong>
                  </small>
                  {selectedOrder.cancellationReason && (
                    <small>
                      Cancelled: {selectedOrder.cancellationReason}
                      {selectedOrder.cancelledBy ? ` (by ${selectedOrder.cancelledBy})` : ""}
                    </small>
                  )}
                </div>
              </div>

              <div className="review-items-list">
                <div className="section-kicker">ITEM SNAPSHOTS</div>
                {selectedOrder.items.map((item) => (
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

              <div className="editor-section">
                <div className="editor-section-head">
                  <div>
                    <h3>Shipment &amp; event history</h3>
                    <p className="editor-hint">
                      Pack, dispatch manually, or manage carrier labels in Fulfilment.
                    </p>
                  </div>
                  <Link href={ADMIN_ROUTES.fulfilment} className="secondary-button compact-button">
                    <Truck size={13} /> Open Fulfilment
                  </Link>
                </div>

                {selectedOrder.shipment ? (
                  <div className="review-box">
                    <strong>
                      {SHIPMENT_STATUS_LABELS[selectedOrder.shipment.status]}
                      {selectedOrder.shipment.carrier
                        ? ` · ${selectedOrder.shipment.carrier}`
                        : ""}
                    </strong>
                    <p>
                      Tracking:{" "}
                      {selectedOrder.shipment.trackingNumber ? (
                        <code>{selectedOrder.shipment.trackingNumber}</code>
                      ) : (
                        "Not assigned yet"
                      )}
                      {selectedOrder.shipment.trackingUrl && (
                        <>
                          {" "}
                          ·{" "}
                          <a
                            href={selectedOrder.shipment.trackingUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-button"
                          >
                            Track <ExternalLink size={12} />
                          </a>
                        </>
                      )}
                    </p>
                    {selectedOrder.shipment.events.slice(0, 5).map((ev) => (
                      <small key={ev.id}>
                        {dateFormatter.format(new Date(ev.occurredAt ?? ev.createdAt))} ·{" "}
                        {ev.eventType} ({ev.source})
                        {ev.actor ? ` by ${ev.actor}` : ""}
                        {ev.note ? ` — ${ev.note}` : ""}
                      </small>
                    ))}
                  </div>
                ) : (
                  <div className="empty-images-box">
                    No shipment record yet. Pack and dispatch this order from Fulfilment.
                  </div>
                )}
              </div>

              <div className="editor-section">
                <div className="editor-section-head">
                  <div>
                    <h3>Order status transition</h3>
                    <p className="editor-hint">
                      Only valid next transitions are shown. Cancelling restores stock exactly once.
                    </p>
                  </div>
                </div>

                {ALLOWED_ORDER_STATUS_TRANSITIONS[selectedOrder.status].length > 0 ? (
                  <>
                    {ALLOWED_ORDER_STATUS_TRANSITIONS[selectedOrder.status].includes("CANCELLED") && (
                      <label className="field-group">
                        <span>Cancellation reason (required when cancelling)</span>
                        <input
                          type="text"
                          value={cancelReason}
                          placeholder="e.g. Buyer requested cancellation before dispatch"
                          onChange={(event) => setCancelReason(event.target.value)}
                        />
                      </label>
                    )}
                    <div className="order-transition-actions">
                    {selectedOrder.paymentMethod === "CASH_ON_DELIVERY" &&
                      selectedOrder.status === "PENDING" && (
                        <button
                          type="button"
                          disabled={updatingStatus}
                          className="secondary-button"
                          onClick={() => handleCodConfirm(selectedOrder)}
                        >
                          Confirm COD order
                        </button>
                      )}
                    {selectedOrder.paymentMethod === "CASH_ON_DELIVERY" &&
                      selectedOrder.paymentStatus !== "PAID" &&
                      selectedOrder.status !== "CANCELLED" &&
                      selectedOrder.status !== "RETURNED" && (
                        <button
                          type="button"
                          disabled={updatingStatus}
                          className="secondary-button"
                          onClick={() => handleCodCollect(selectedOrder)}
                        >
                          Mark COD collected (Paid)
                        </button>
                      )}
                    {ALLOWED_ORDER_STATUS_TRANSITIONS[selectedOrder.status].map((nextStatus) => {
                      const isCancel = nextStatus === "CANCELLED";
                      return (
                        <button
                          key={nextStatus}
                          type="button"
                          disabled={updatingStatus}
                          className={
                            isCancel
                              ? "secondary-button order-cancel-btn"
                              : "primary-button"
                          }
                          onClick={() => handleStatusTransition(selectedOrder, nextStatus)}
                        >
                          {updatingStatus ? (
                            <LoaderCircle size={14} className="auth-spinner" />
                          ) : null}
                          {isCancel
                            ? "Cancel order & restore stock"
                            : `Mark as ${ORDER_STATUS_LABELS[nextStatus]}`}
                        </button>
                      );
                    })}
                    </div>
                  </>
                ) : (
                  <div className="empty-images-box">
                    This order is in a terminal state ({ORDER_STATUS_LABELS[selectedOrder.status]})
                    and cannot transition further.
                  </div>
                )}
              </div>

              <div className="dialog-actions">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => setSelectedOrderId(null)}
                  disabled={updatingStatus}
                >
                  Close
                </button>
              </div>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
