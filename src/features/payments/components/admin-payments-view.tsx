"use client";

import { useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  CreditCard,
  LoaderCircle,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import type { PaymentMethod, PaymentStatus } from "@/generated/prisma/enums";
import { PAYMENT_METHOD_LABELS } from "@/features/orders/constants";
import {
  confirmCodOrderAction,
  markCodCollectedAction,
  reconcilePaymentAction,
} from "@/features/payments/actions/payment-actions";
import { PAYMENT_STATUS_LABELS } from "@/features/payments/constants";
import type {
  PaymentGatewayPublicStatus,
  PaymentReconciliationDTO,
  PaymentReconciliationSummaryDTO,
} from "@/features/payments/types";
import { formatInr } from "@/lib/money";

interface AdminPaymentsViewProps {
  payments: PaymentReconciliationDTO[];
  summary: PaymentReconciliationSummaryDTO;
  gatewayStatus: PaymentGatewayPublicStatus;
}

function parsePaymentStatusFilter(raw: string | null): "ALL" | PaymentStatus {
  if (
    raw === "PENDING" ||
    raw === "AUTHORIZED" ||
    raw === "PAID" ||
    raw === "FAILED" ||
    raw === "REFUND_PENDING" ||
    raw === "REFUNDED" ||
    raw === "REVERSED"
  ) {
    return raw;
  }
  return "ALL";
}

function parseMethodFilter(raw: string | null): "ALL" | PaymentMethod {
  if (raw === "CASH_ON_DELIVERY" || raw === "UPI" || raw === "ONLINE") {
    return raw;
  }
  return "ALL";
}

function getPaymentStatusClass(status: PaymentStatus): string {
  if (status === "PAID") return "status-in-stock";
  if (status === "FAILED" || status === "REVERSED") return "status-out-of-stock";
  return "status-low-stock";
}

const dateFormatter = new Intl.DateTimeFormat("en-IN", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export function AdminPaymentsView({
  payments,
  summary,
  gatewayStatus,
}: AdminPaymentsViewProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const statusFilter = parsePaymentStatusFilter(searchParams.get("status"));
  const methodFilter = parseMethodFilter(searchParams.get("method"));
  const [query, setQuery] = useState(() => searchParams.get("q") ?? "");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const selected = useMemo(
    () => payments.find((item) => item.id === selectedId) ?? null,
    [payments, selectedId]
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

  const filtered = useMemo(() => {
    const search = query.trim().toLowerCase();
    return payments.filter((item) => {
      if (statusFilter !== "ALL" && item.status !== statusFilter) return false;
      if (methodFilter !== "ALL" && item.paymentMethod !== methodFilter) return false;
      if (!search) return true;
      return `${item.orderNumber} ${item.customerName} ${item.customerPhone} ${item.gatewayOrderId ?? ""} ${item.providerPaymentId ?? ""} ${item.refundId ?? ""}`
        .toLowerCase()
        .includes(search);
    });
  }, [payments, query, statusFilter, methodFilter]);

  async function runAction(
    fn: () => Promise<{ ok: boolean; error?: string; data?: unknown }>,
    successText: string
  ) {
    setBusy(true);
    setActionError(null);
    setActionMessage(null);
    const res = await fn();
    setBusy(false);

    if (!res.ok) {
      setActionError(res.error ?? "Action failed.");
      return;
    }

    setActionMessage(successText);
    router.refresh();
  }

  return (
    <>
      <div className="welcome-row">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" /> PAYMENTS &amp; RECONCILIATION
          </div>
          <h1>
            Payments &amp; <em>settlements.</em>
          </h1>
          <p className="page-intro">
            Track verified gateway payments, Cash on Delivery collections, and refunds/reversals.
          </p>
        </div>
      </div>

      <div
        className={`gateway-status-banner ${
          gatewayStatus.configured ? "gateway-status-ready" : "gateway-status-pending"
        }`}
        role="note"
      >
        {gatewayStatus.configured ? (
          <>
            <ShieldCheck size={16} aria-hidden="true" />
            <span>
              <strong>
                Online gateways active (
                {gatewayStatus.activeProviders
                  .map((p) =>
                    p === "phonepe"
                      ? `PhonePe ${gatewayStatus.phonepe.env}`
                      : "Razorpay"
                  )
                  .join(", ")}
                ):
              </strong>{" "}
              Signed checkout verification and webhooks are enabled.
              {!gatewayStatus.phonepe.configured && (
                <>
                  {" "}
                  PhonePe awaits: <code>{gatewayStatus.phonepe.missingEnvVars.join(", ")}</code>.
                </>
              )}
              {!gatewayStatus.razorpay.configured && (
                <>
                  {" "}
                  Razorpay awaits: <code>{gatewayStatus.razorpay.missingEnvVars.join(", ")}</code>.
                </>
              )}
              {" "}COD max order value:{" "}
              <strong>
                {gatewayStatus.codPolicy.maxOrderInr <= 0
                  ? "Disabled"
                  : formatInr(gatewayStatus.codPolicy.maxOrderInr)}
              </strong>{" "}
              ({gatewayStatus.codPolicy.configuredFromEnv ? "from COD_MAX_ORDER_INR" : "default"}).
            </span>
          </>
        ) : (
          <>
            <AlertTriangle size={16} aria-hidden="true" />
            <span>
              <strong>Online / UPI gateways awaiting credentials:</strong> Configure PhonePe (
              <code>{gatewayStatus.phonepe.missingEnvVars.join(", ")}</code>) or Razorpay (
              <code>{gatewayStatus.razorpay.missingEnvVars.join(", ")}</code>) in local{" "}
              <code>.env</code> (never commit secrets). COD max order value:{" "}
              <strong>
                {gatewayStatus.codPolicy.maxOrderInr <= 0
                  ? "Disabled"
                  : formatInr(gatewayStatus.codPolicy.maxOrderInr)}
              </strong>{" "}
              ({gatewayStatus.codPolicy.configuredFromEnv ? "from COD_MAX_ORDER_INR" : "default"}).
            </span>
          </>
        )}
      </div>

      <div className="metric-grid">
        <button
          type="button"
          className="metric-card metric-card-btn"
          onClick={() => updateQueryParams({ status: "PAID", method: "ALL" })}
        >
          <div className="metric-top">
            <span className="metric-label">Verified paid</span>
            <span className="metric-icon sage">
              <CheckCircle2 size={17} strokeWidth={1.7} />
            </span>
          </div>
          <div className="metric-value">{formatInr(summary.paidAmountInr)}</div>
          <div className="metric-foot">
            <span className="metric-note">{summary.paidCount} settled / collected orders</span>
          </div>
        </button>

        <button
          type="button"
          className="metric-card metric-card-btn"
          onClick={() => updateQueryParams({ status: "PENDING", method: "CASH_ON_DELIVERY" })}
        >
          <div className="metric-top">
            <span className="metric-label">COD awaiting collection</span>
            <span className="metric-icon peach">
              <Banknote size={17} strokeWidth={1.7} />
            </span>
          </div>
          <div className="metric-value">{summary.codAwaitingCount}</div>
          <div className="metric-foot">
            <span className="metric-note">Unpaid COD orders</span>
          </div>
        </button>

        <button
          type="button"
          className="metric-card metric-card-btn"
          onClick={() => updateQueryParams({ status: "FAILED", method: "ALL" })}
        >
          <div className="metric-top">
            <span className="metric-label">Failed attempts</span>
            <span className="metric-icon blue">
              <CreditCard size={17} strokeWidth={1.7} />
            </span>
          </div>
          <div className="metric-value">{summary.failedCount}</div>
          <div className="metric-foot">
            <span className="metric-note">Click to inspect failures</span>
          </div>
        </button>

        <button
          type="button"
          className="metric-card metric-card-btn"
          onClick={() => updateQueryParams({ status: "REFUNDED", method: "ALL" })}
        >
          <div className="metric-top">
            <span className="metric-label">Refunds &amp; reversals</span>
            <span className="metric-icon lavender">
              <RotateCcw size={17} strokeWidth={1.7} />
            </span>
          </div>
          <div className="metric-value">{summary.refundOrReversalCount}</div>
          <div className="metric-foot">
            <span className="metric-note">Pending, refunded &amp; reversed</span>
          </div>
        </button>
      </div>

      <section className="panel products-panel products-page-panel">
        <div className="products-toolbar">
          <div className="products-count">
            <strong>{filtered.length}</strong> of {payments.length} payment records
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
              placeholder="Search order #, payment ID, refund ID, customer…"
              aria-label="Search payments"
            />
          </label>

          <select
            className="select-button"
            aria-label="Filter by payment method"
            value={methodFilter}
            onChange={(event) => updateQueryParams({ method: event.target.value })}
          >
            <option value="ALL">All methods</option>
            <option value="CASH_ON_DELIVERY">Cash on Delivery</option>
            <option value="UPI">UPI</option>
            <option value="ONLINE">Online</option>
          </select>

          <select
            className="select-button"
            aria-label="Filter by payment status"
            value={statusFilter}
            onChange={(event) => updateQueryParams({ status: event.target.value })}
          >
            <option value="ALL">All statuses</option>
            {(Object.keys(PAYMENT_STATUS_LABELS) as PaymentStatus[]).map((status) => (
              <option key={status} value={status}>
                {PAYMENT_STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </div>

        <div className="table-scroll">
          <table className="product-table orders-table">
            <thead>
              <tr>
                <th>ORDER &amp; GATEWAY REF</th>
                <th>AMOUNT</th>
                <th>METHOD</th>
                <th>STATUS</th>
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((item) => (
                <tr key={item.id}>
                  <td>
                    <div className="product-meta">
                      <strong>
                        {item.orderNumber} · {item.customerName}
                      </strong>
                      <small>
                        {item.providerPaymentId
                          ? `Pay ID: ${item.providerPaymentId}`
                          : item.gatewayOrderId
                            ? `Gateway Order: ${item.gatewayOrderId}`
                            : item.provider === "cod"
                              ? item.codConfirmedAt
                                ? `COD confirmed ${dateFormatter.format(new Date(item.codConfirmedAt))}`
                                : "COD awaiting owner confirmation"
                              : "Awaiting gateway reference"}
                        {item.refundId ? ` · Refund: ${item.refundId}` : ""}
                      </small>
                    </div>
                  </td>
                  <td className="price-cell">
                    <span className="mobile-cell-label">Amount</span>
                    {formatInr(item.amount)}
                  </td>
                  <td>
                    <span className="mobile-cell-label">Method</span>
                    <div className="product-meta">
                      <strong>{item.paymentMethod.replaceAll("_", " ")}</strong>
                      <small>
                        {item.provider
                          ? `${item.provider}${item.methodDetail ? ` · ${item.methodDetail}` : ""}`
                          : item.methodDetail ?? "—"}
                      </small>
                    </div>
                  </td>
                  <td>
                    <span className="mobile-cell-label">Status</span>
                    <span className={`status-pill ${getPaymentStatusClass(item.status)}`}>
                      <i />
                      {item.paymentMethod === "CASH_ON_DELIVERY" && item.status === "PENDING"
                        ? "Unpaid (COD)"
                        : PAYMENT_STATUS_LABELS[item.status]}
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
                          setSelectedId(item.id);
                        }}
                      >
                        Reconcile / details
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {filtered.length === 0 && (
            <div className="empty-search">
              {payments.length === 0
                ? "No payment records yet. Place an order in /checkout to see it here."
                : "No payment records match your search or filters."}
            </div>
          )}
        </div>
      </section>

      {selected && (
        <div
          className="dialog-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !busy) {
              setSelectedId(null);
            }
          }}
        >
          <section
            className="product-dialog product-editor-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="payment-detail-title"
          >
            <div className="dialog-heading">
              <div>
                <div className="section-kicker">PAYMENT RECONCILIATION</div>
                <h2 id="payment-detail-title">
                  {selected.orderNumber} · {formatInr(selected.amount)}
                </h2>
              </div>
              <button
                type="button"
                className="icon-button"
                aria-label="Close"
                onClick={() => setSelectedId(null)}
                disabled={busy}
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
                  <div className="section-kicker">GATEWAY &amp; STATUS</div>
                  <strong>
                    {PAYMENT_STATUS_LABELS[selected.status]} ({PAYMENT_METHOD_LABELS[selected.paymentMethod]})
                  </strong>
                  <p>
                    Provider: {selected.provider ?? "—"} · Detail: {selected.methodDetail ?? "—"}
                    <br />
                    Verified signature: {selected.gatewaySignatureVerified ? "Yes" : "No"}
                  </p>
                  <small>
                    Gateway Order: {selected.gatewayOrderId ?? "—"} · Payment ID:{" "}
                    {selected.providerPaymentId ?? "—"}
                  </small>
                </div>

                <div className="review-box">
                  <div className="section-kicker">TIMESTAMPS &amp; EXCEPTIONS</div>
                  <strong>
                    Created {dateFormatter.format(new Date(selected.createdAt))}
                  </strong>
                  <p>
                    {selected.paidAt
                      ? `Paid: ${dateFormatter.format(new Date(selected.paidAt))}`
                      : "Not yet paid"}
                    {selected.codConfirmedAt
                      ? ` · COD confirmed by ${selected.codConfirmedBy ?? "admin"}`
                      : ""}
                  </p>
                  {selected.failureReason && (
                    <small className="field-error">Failure: {selected.failureReason}</small>
                  )}
                  {selected.refundId && (
                    <small>
                      Refund {selected.refundId}
                      {selected.refundAmount !== null
                        ? ` (${formatInr(selected.refundAmount)})`
                        : ""}
                      {selected.refundedAt
                        ? ` · ${dateFormatter.format(new Date(selected.refundedAt))}`
                        : ""}
                    </small>
                  )}
                </div>
              </div>

              <div className="editor-section">
                <div className="editor-section-head">
                  <div>
                    <h3>Owner actions</h3>
                    <p className="editor-hint">
                      Confirm COD orders before dispatch, mark COD collected on delivery, or query
                      the gateway API for live status.
                    </p>
                  </div>
                </div>

                <div className="order-transition-actions">
                  {selected.paymentMethod === "CASH_ON_DELIVERY" &&
                    selected.orderStatus !== "CANCELLED" &&
                    selected.orderStatus !== "RETURNED" && (
                      <>
                        {!selected.codConfirmedAt && (
                          <button
                            type="button"
                            className="secondary-button"
                            disabled={busy}
                            onClick={() =>
                              runAction(
                                () => confirmCodOrderAction(selected.orderId),
                                `COD confirmed for ${selected.orderNumber} (remains unpaid awaiting collection).`
                              )
                            }
                          >
                            {busy ? <LoaderCircle size={14} className="auth-spinner" /> : null}
                            Confirm COD order
                          </button>
                        )}
                        {selected.status !== "PAID" && (
                          <button
                            type="button"
                            className="primary-button"
                            disabled={busy}
                            onClick={() =>
                              runAction(
                                () => markCodCollectedAction(selected.orderId),
                                `COD payment marked collected & paid for ${selected.orderNumber}.`
                              )
                            }
                          >
                            {busy ? <LoaderCircle size={14} className="auth-spinner" /> : null}
                            Mark COD collected (Paid)
                          </button>
                        )}
                      </>
                    )}

                  {((selected.provider === "razorpay" &&
                    selected.providerPaymentId &&
                    gatewayStatus.razorpay.configured) ||
                    (selected.provider === "phonepe" && gatewayStatus.phonepe.configured)) && (
                    <button
                      type="button"
                      className="secondary-button"
                      disabled={busy}
                      onClick={() =>
                        runAction(
                          () => reconcilePaymentAction(selected.id),
                          `Checked latest status from ${selected.provider === "phonepe" ? "PhonePe" : "Razorpay"}.`
                        )
                      }
                    >
                      <RefreshCw size={14} /> Re-check{" "}
                      {selected.provider === "phonepe" ? "PhonePe" : "Razorpay"} status
                    </button>
                  )}
                </div>
              </div>

              <div className="review-items-list">
                <div className="section-kicker">RECENT PAYMENT &amp; WEBHOOK EVENTS</div>
                {selected.events.length > 0 ? (
                  selected.events.map((ev) => (
                    <div key={ev.id} className="review-item-row">
                      <div>
                        <strong>
                          {ev.eventType}
                          {ev.statusAfter ? ` → ${PAYMENT_STATUS_LABELS[ev.statusAfter]}` : ""}
                        </strong>
                        <span>
                          {ev.payloadSummary ?? "—"} · Event ID: {ev.externalEventId}
                        </span>
                      </div>
                      <small>{dateFormatter.format(new Date(ev.receivedAt))}</small>
                    </div>
                  ))
                ) : (
                  <div className="empty-images-box">
                    No webhook or manual payment events recorded for this order yet.
                  </div>
                )}
              </div>

              <div className="dialog-actions">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => setSelectedId(null)}
                  disabled={busy}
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
