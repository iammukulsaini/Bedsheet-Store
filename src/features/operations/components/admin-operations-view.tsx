"use client";

import { useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Download,
  LoaderCircle,
  MailWarning,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  X,
} from "lucide-react";
import type { ReturnRequestStatus, ReturnStockOutcome } from "@/generated/prisma/enums";
import {
  NOTIFICATION_CHANNEL_LABELS,
  OUTBOX_STATUS_LABELS,
  RETURN_STATUS_LABELS,
  RETURN_STOCK_OUTCOME_LABELS,
  RETURN_TYPE_LABELS,
  SUPPORT_PLACEHOLDERS,
} from "@/features/operations/constants";
import {
  createAdminReturnRequestAction,
  createCouponAction,
  exportOperationsSummaryCsvAction,
  getOperationsSummaryAction,
  processReturnRequestAction,
  retryOutboxMessageAction,
  setMockNotificationScenarioAction,
  toggleCouponStatusAction,
} from "@/features/operations/actions/operations-actions";
import type { CouponAdminDTO } from "@/features/orders/coupons";
import { ALLOWED_RETURN_TRANSITIONS } from "@/features/operations/rules";
import type {
  AuditLogDTO,
  NotificationOutboxDTO,
  OperationsSummaryReportDTO,
  ReturnRequestDTO,
} from "@/features/operations/types";
import { ORDER_STATUS_LABELS } from "@/features/orders/constants";
import { PAYMENT_STATUS_LABELS } from "@/features/payments/constants";
import { formatInr } from "@/lib/money";

type OpsTab = "returns" | "outbox" | "audit" | "reports" | "coupons";

interface AdminOperationsViewProps {
  outbox: {
    items: NotificationOutboxDTO[];
    summary: { total: number; sentCount: number; failedCount: number; queuedCount: number };
  };
  returnsData: {
    requests: ReturnRequestDTO[];
    deliveredOrdersForReturn: {
      orderId: string;
      orderNumber: string;
      customerName: string;
      items: {
        id: string;
        sku: string;
        productName: string;
        variantLabel: string;
        quantity: number;
      }[];
    }[];
  };
  auditLogs: AuditLogDTO[];
  initialReport: OperationsSummaryReportDTO;
  coupons?: CouponAdminDTO[];
  couponsEnabled?: boolean;
}

function parseTab(raw: string | null): OpsTab {
  if (raw === "outbox" || raw === "audit" || raw === "reports" || raw === "coupons") return raw;
  return "returns";
}

const dateFormatter = new Intl.DateTimeFormat("en-IN", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export function AdminOperationsView({
  outbox,
  returnsData,
  auditLogs,
  initialReport,
  coupons = [],
  couponsEnabled = true,
}: AdminOperationsViewProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const activeTab = parseTab(searchParams.get("tab"));
  const [busy, setBusy] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);

  // Returns state
  const [selectedReturnId, setSelectedReturnId] = useState<string | null>(null);
  const [createReturnOrderId, setCreateReturnOrderId] = useState(
    returnsData.deliveredOrdersForReturn[0]?.orderId ?? ""
  );
  const [createReturnType, setCreateReturnType] = useState<"RETURN" | "EXCHANGE">("RETURN");
  const [createReturnReason, setCreateReturnReason] = useState("");
  const [showCreateReturn, setShowCreateReturn] = useState(false);

  const [processOutcome, setProcessOutcome] = useState<ReturnStockOutcome>("RESTOCK");
  const [processNote, setProcessNote] = useState("");
  const [refundAmount, setRefundAmount] = useState("");
  const [refundMethod, setRefundMethod] = useState<
    "manual_cod" | "gateway_razorpay" | "gateway_phonepe" | "none"
  >("none");
  const [refundRef, setRefundRef] = useState("");

  // Audit filter state
  const [auditQuery, setAuditQuery] = useState("");
  const [auditActionFilter, setAuditActionFilter] = useState("ALL");

  // Reports date range state
  const [fromDate, setFromDate] = useState(initialReport.fromDate);
  const [toDate, setToDate] = useState(initialReport.toDate);
  const [report, setReport] = useState<OperationsSummaryReportDTO>(initialReport);

  // Coupons state (Phase 11C)
  const [couponCode, setCouponCode] = useState("");
  const [couponType, setCouponType] = useState<"FLAT" | "PERCENT">("PERCENT");
  const [couponValue, setCouponValue] = useState("10");
  const [couponMinOrder, setCouponMinOrder] = useState("1500");
  const [couponMaxDiscount, setCouponMaxDiscount] = useState("500");
  const [couponMaxUses, setCouponMaxUses] = useState("");
  const [couponExpiresAt, setCouponExpiresAt] = useState("");
  const [couponDescription, setCouponDescription] = useState("");

  function switchTab(tab: OpsTab) {
    const params = new URLSearchParams(searchParams.toString());
    if (tab === "returns") params.delete("tab");
    else params.set("tab", tab);
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  const selectedReturn = useMemo(
    () => returnsData.requests.find((r) => r.id === selectedReturnId) ?? null,
    [returnsData.requests, selectedReturnId]
  );

  const auditActionOptions = useMemo(() => {
    const set = new Set(auditLogs.map((l) => l.action));
    return Array.from(set).sort();
  }, [auditLogs]);

  const filteredAuditLogs = useMemo(() => {
    const q = auditQuery.trim().toLowerCase();
    return auditLogs.filter((entry) => {
      if (auditActionFilter !== "ALL" && entry.action !== auditActionFilter) return false;
      if (!q) return true;
      return (
        entry.actor.toLowerCase().includes(q) ||
        entry.action.toLowerCase().includes(q) ||
        entry.entityType.toLowerCase().includes(q) ||
        entry.entityId.toLowerCase().includes(q) ||
        (entry.beforeSummary?.toLowerCase().includes(q) ?? false) ||
        (entry.afterSummary?.toLowerCase().includes(q) ?? false) ||
        (entry.note?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [auditLogs, auditQuery, auditActionFilter]);

  function openReturnModal(req: ReturnRequestDTO) {
    setSelectedReturnId(req.id);
    setBannerError(null);
    setBannerMessage(null);
    setProcessOutcome(req.stockOutcome === "PENDING" ? "RESTOCK" : req.stockOutcome);
    setProcessNote(req.adminNote ?? "");
    setRefundAmount("");
    setRefundMethod(req.paymentMethod === "CASH_ON_DELIVERY" ? "manual_cod" : "none");
    setRefundRef("");
  }

  async function handleCreateReturn() {
    const targetOrder = returnsData.deliveredOrdersForReturn.find(
      (o) => o.orderId === createReturnOrderId
    );
    if (!targetOrder) {
      setBannerError("Select an eligible Delivered order first.");
      return;
    }

    setBusy(true);
    setBannerError(null);
    setBannerMessage(null);
    const res = await createAdminReturnRequestAction({
      orderId: targetOrder.orderId,
      type: createReturnType,
      reason: createReturnReason,
      items: targetOrder.items.map((item) => ({
        orderItemId: item.id,
        quantity: item.quantity,
      })),
    });
    setBusy(false);

    if (!res.ok) {
      setBannerError(res.error);
      return;
    }

    setCreateReturnReason("");
    setShowCreateReturn(false);
    setBannerMessage(`Created ${res.data.request.type} request for ${res.data.request.orderNumber}.`);
    router.refresh();
  }

  async function handleProcessReturn(nextStatus: ReturnRequestStatus) {
    if (!selectedReturn) return;
    setBusy(true);
    setBannerError(null);
    setBannerMessage(null);

    const parsedRefund = refundAmount.trim() ? Number(refundAmount.trim()) : undefined;
    const res = await processReturnRequestAction({
      returnRequestId: selectedReturn.id,
      nextStatus,
      stockOutcome: processOutcome,
      adminNote: processNote || undefined,
      refundAmount: parsedRefund,
      refundMethod,
      refundReference: refundRef || undefined,
    });
    setBusy(false);

    if (!res.ok) {
      setBannerError(res.error);
      return;
    }

    setBannerMessage(
      `Updated return ${res.data.orderNumber} to ${RETURN_STATUS_LABELS[res.data.status]}.`
    );
    router.refresh();
  }

  async function handleRetryOutbox(outboxId: string) {
    setBusy(true);
    setBannerError(null);
    setBannerMessage(null);
    const res = await retryOutboxMessageAction(outboxId);
    setBusy(false);

    if (!res.ok) {
      setBannerError(res.error);
      return;
    }

    setBannerMessage(
      `Outbox retry outcome: ${res.data.outcome} (attempts: ${res.data.outbox.attempts}).`
    );
    router.refresh();
  }

  async function handleMockScenario(mode: "success" | "fail_next" | "fail_always") {
    const res = await setMockNotificationScenarioAction(mode);
    if (res.ok) {
      setBannerMessage(`Mock notification provider set to "${mode}".`);
    }
  }

  async function handleCreateCoupon() {
    setBusy(true);
    setBannerError(null);
    setBannerMessage(null);
    const res = await createCouponAction({
      code: couponCode,
      type: couponType,
      value: Number(couponValue),
      minOrderInr: Number(couponMinOrder) || 0,
      maxDiscountInr:
        couponType === "PERCENT" && couponMaxDiscount.trim()
          ? Number(couponMaxDiscount)
          : null,
      maxUses: couponMaxUses.trim() ? Number(couponMaxUses) : null,
      expiresAt: couponExpiresAt.trim() || undefined,
      description: couponDescription.trim() || undefined,
    });
    setBusy(false);

    if (!res.ok) {
      setBannerError(res.error);
      return;
    }

    setCouponCode("");
    setCouponDescription("");
    setBannerMessage(`Created promo coupon ${res.data.code}.`);
    router.refresh();
  }

  async function handleToggleCoupon(coupon: CouponAdminDTO) {
    setBusy(true);
    setBannerError(null);
    setBannerMessage(null);
    const res = await toggleCouponStatusAction(coupon.id, !coupon.isActive);
    setBusy(false);

    if (!res.ok) {
      setBannerError(res.error);
      return;
    }

    setBannerMessage(
      `${coupon.code} is now ${!coupon.isActive ? "Active" : "Paused"}.`
    );
    router.refresh();
  }

  async function handleRefreshReport() {
    setBusy(true);
    setBannerError(null);
    const res = await getOperationsSummaryAction({ fromDate, toDate });
    setBusy(false);
    if (!res.ok) {
      setBannerError(res.error);
      return;
    }
    setReport(res.data);
  }

  async function handleDownloadCsv() {
    setBusy(true);
    const res = await exportOperationsSummaryCsvAction({ fromDate, toDate });
    setBusy(false);
    if (!res.ok) {
      setBannerError(res.error);
      return;
    }
    const blob = new Blob([res.data.csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = res.data.filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <>
      <div className="welcome-row">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" /> STORE OPERATIONS &amp; EXCEPTIONS
          </div>
          <h1>
            Returns, messages <em>&amp; audit.</em>
          </h1>
          <p className="page-intro">
            Manage returns &amp; capped refunds, retry failed outbox messages safely, inspect immutable audit logs, and export stock &amp; sales summaries.
          </p>
        </div>
      </div>

      <div className="gateway-status-banner gateway-status-pending" role="note">
        <MailWarning size={16} aria-hidden="true" />
        <span>
          <strong>Mock notification mode:</strong> {SUPPORT_PLACEHOLDERS.notificationModeNote}{" "}
          Support placeholders: <code>{SUPPORT_PLACEHOLDERS.supportEmail}</code> /{" "}
          <code>{SUPPORT_PLACEHOLDERS.supportPhone}</code>.
        </span>
      </div>

      {bannerError && (
        <div className="form-alert table-alert" role="alert">
          {bannerError}
        </div>
      )}
      {bannerMessage && (
        <div className="order-success-banner table-alert" role="status">
          <CheckCircle2 size={15} aria-hidden="true" />
          <span>{bannerMessage}</span>
        </div>
      )}

      <div className="metric-grid">
        <button type="button" className="metric-card metric-card-btn" onClick={() => switchTab("returns")}>
          <div className="metric-top">
            <span className="metric-label">Open returns / exchanges</span>
            <span className="metric-icon peach">
              <RotateCcw size={17} />
            </span>
          </div>
          <div className="metric-value">
            {returnsData.requests.filter((r) => r.status === "REQUESTED" || r.status === "APPROVED").length}
          </div>
          <div className="metric-foot">
            <span className="metric-note">{returnsData.requests.length} total requests</span>
          </div>
        </button>

        <button type="button" className="metric-card metric-card-btn" onClick={() => switchTab("outbox")}>
          <div className="metric-top">
            <span className="metric-label">Failed messages</span>
            <span className="metric-icon rose">
              <AlertTriangle size={17} />
            </span>
          </div>
          <div className="metric-value">{outbox.summary.failedCount}</div>
          <div className="metric-foot">
            <span className="metric-note">Sent: {outbox.summary.sentCount}</span>
          </div>
        </button>

        <button type="button" className="metric-card metric-card-btn" onClick={() => switchTab("audit")}>
          <div className="metric-top">
            <span className="metric-label">Audit entries</span>
            <span className="metric-icon slate">
              <ShieldAlert size={17} />
            </span>
          </div>
          <div className="metric-value">{auditLogs.length}</div>
          <div className="metric-foot">
            <span className="metric-note">Append-only admin &amp; return actions</span>
          </div>
        </button>

        <button type="button" className="metric-card metric-card-btn" onClick={() => switchTab("reports")}>
          <div className="metric-top">
            <span className="metric-label">Range paid revenue</span>
            <span className="metric-icon sage">
              <BarChart3 size={17} />
            </span>
          </div>
          <div className="metric-value">{formatInr(report.paidRevenueInr)}</div>
          <div className="metric-foot">
            <span className="metric-note">{report.fromDate} → {report.toDate}</span>
          </div>
        </button>
      </div>

      <section className="panel products-panel">
        <div className="panel-heading products-toolbar">
          <div className="catalog-tabs" role="tablist" aria-label="Operations sections">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "returns"}
              className={`catalog-tab ${activeTab === "returns" ? "catalog-tab-active" : ""}`}
              onClick={() => switchTab("returns")}
            >
              Returns &amp; Refunds
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "outbox"}
              className={`catalog-tab ${activeTab === "outbox" ? "catalog-tab-active" : ""}`}
              onClick={() => switchTab("outbox")}
            >
              Message Outbox ({outbox.summary.failedCount} failed)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "audit"}
              className={`catalog-tab ${activeTab === "audit" ? "catalog-tab-active" : ""}`}
              onClick={() => switchTab("audit")}
            >
              Audit Log
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "reports"}
              className={`catalog-tab ${activeTab === "reports" ? "catalog-tab-active" : ""}`}
              onClick={() => switchTab("reports")}
            >
              Stock &amp; Sales Summary
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "coupons"}
              className={`catalog-tab ${activeTab === "coupons" ? "catalog-tab-active" : ""}`}
              onClick={() => switchTab("coupons")}
            >
              Promo Coupons ({coupons.filter((c) => c.isActive).length})
            </button>
          </div>
        </div>

        {activeTab === "returns" && (
          <div className="catalog-form">
            <div className="order-transition-actions">
              <button
                type="button"
                className="primary-button compact-button"
                disabled={returnsData.deliveredOrdersForReturn.length === 0}
                onClick={() => setShowCreateReturn((v) => !v)}
              >
                {showCreateReturn ? "Cancel new request" : "Create Return / Exchange"}
              </button>
            </div>

            {showCreateReturn && (
              <div className="review-box">
                <div className="form-row">
                  <label className="field-group">
                    <span>Delivered order</span>
                    <select
                      value={createReturnOrderId}
                      onChange={(e) => setCreateReturnOrderId(e.target.value)}
                    >
                      {returnsData.deliveredOrdersForReturn.map((o) => (
                        <option key={o.orderId} value={o.orderId}>
                          {o.orderNumber} · {o.customerName}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field-group">
                    <span>Request type</span>
                    <select
                      value={createReturnType}
                      onChange={(e) =>
                        setCreateReturnType(e.target.value as "RETURN" | "EXCHANGE")
                      }
                    >
                      <option value="RETURN">Return &amp; Refund</option>
                      <option value="EXCHANGE">Exchange</option>
                    </select>
                  </label>
                </div>
                <label className="field-group">
                  <span>Reason</span>
                  <input
                    type="text"
                    value={createReturnReason}
                    placeholder="e.g. Size mismatch / weave defect"
                    onChange={(e) => setCreateReturnReason(e.target.value)}
                  />
                </label>
                <div>
                  <button
                    type="button"
                    className="primary-button"
                    disabled={busy}
                    onClick={() => void handleCreateReturn()}
                  >
                    Submit request
                  </button>
                </div>
              </div>
            )}

            <div className="catalog-table-wrap">
              <table className="products-table">
                <thead>
                  <tr>
                    <th>Order</th>
                    <th>Type &amp; Reason</th>
                    <th>Status</th>
                    <th>Stock Outcome</th>
                    <th>Refund</th>
                    <th aria-label="Manage" />
                  </tr>
                </thead>
                <tbody>
                  {returnsData.requests.map((req) => (
                    <tr key={req.id}>
                      <td>
                        <div className="product-cell-copy">
                          <strong>{req.orderNumber}</strong>
                          <span>
                            {req.customerName} · {dateFormatter.format(new Date(req.createdAt))}
                          </span>
                        </div>
                      </td>
                      <td>
                        <div className="product-cell-copy">
                          <strong>{RETURN_TYPE_LABELS[req.type]}</strong>
                          <span>{req.reason}</span>
                        </div>
                      </td>
                      <td>
                        <span className="status-pill status-low-stock">
                          {RETURN_STATUS_LABELS[req.status]}
                        </span>
                      </td>
                      <td>{RETURN_STOCK_OUTCOME_LABELS[req.stockOutcome]}</td>
                      <td>
                        {req.refundAmount !== null ? (
                          <div className="product-cell-copy">
                            <strong>{formatInr(req.refundAmount)}</strong>
                            <span>{req.refundMethod ?? "recorded"}</span>
                          </div>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="row-actions">
                        <button
                          type="button"
                          className="secondary-button compact-button"
                          onClick={() => openReturnModal(req)}
                        >
                          Manage
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {returnsData.requests.length === 0 && (
                <div className="empty-search">No return or exchange requests yet.</div>
              )}
            </div>
          </div>
        )}

        {activeTab === "outbox" && (
          <div className="catalog-form">
            <div className="order-transition-actions">
              <button
                type="button"
                className="secondary-button compact-button"
                onClick={() => void handleMockScenario("fail_next")}
              >
                Simulate next mock send FAIL (to test retry)
              </button>
              <button
                type="button"
                className="secondary-button compact-button"
                onClick={() => void handleMockScenario("success")}
              >
                Reset mock send to SUCCESS
              </button>
            </div>

            <div className="catalog-table-wrap">
              <table className="products-table">
                <thead>
                  <tr>
                    <th>Event &amp; Order</th>
                    <th>Recipient &amp; Channel</th>
                    <th>Status</th>
                    <th>Attempts / Error</th>
                    <th aria-label="Retry" />
                  </tr>
                </thead>
                <tbody>
                  {outbox.items.map((msg) => (
                    <tr key={msg.id}>
                      <td>
                        <div className="product-cell-copy">
                          <strong>{msg.subject}</strong>
                          <span>
                            {msg.eventType} {msg.orderNumber ? `· ${msg.orderNumber}` : ""}
                          </span>
                        </div>
                      </td>
                      <td>
                        <div className="product-cell-copy">
                          <code>{msg.recipientMasked}</code>
                          <span>{NOTIFICATION_CHANNEL_LABELS[msg.channel]}</span>
                        </div>
                      </td>
                      <td>
                        <span
                          className={`status-pill ${
                            msg.status === "SENT"
                              ? "status-in-stock"
                              : msg.status === "FAILED"
                                ? "status-out-of-stock"
                                : "status-low-stock"
                          }`}
                        >
                          {OUTBOX_STATUS_LABELS[msg.status]}
                        </span>
                      </td>
                      <td>
                        <div className="product-cell-copy">
                          <strong>{msg.attempts} attempt(s)</strong>
                          <span>{msg.lastError ?? dateFormatter.format(new Date(msg.createdAt))}</span>
                        </div>
                      </td>
                      <td className="row-actions">
                        {msg.status !== "SENT" && (
                          <button
                            type="button"
                            className="secondary-button compact-button"
                            disabled={busy}
                            onClick={() => void handleRetryOutbox(msg.id)}
                          >
                            <RefreshCw size={13} /> Retry send
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {outbox.items.length === 0 && (
                <div className="empty-search">Notification outbox is empty.</div>
              )}
            </div>
          </div>
        )}

        {activeTab === "audit" && (
          <div className="catalog-form">
            <div className="products-filter-row">
              <label className="search-field" htmlFor="audit-search-input">
                <Search size={15} />
                <input
                  id="audit-search-input"
                  type="search"
                  placeholder="Search actor, entity, reason, summary…"
                  value={auditQuery}
                  onChange={(e) => setAuditQuery(e.target.value)}
                />
              </label>
              <select
                aria-label="Filter by audit action"
                className="select-button"
                value={auditActionFilter}
                onChange={(e) => setAuditActionFilter(e.target.value)}
              >
                <option value="ALL">All actions</option>
                {auditActionOptions.map((act) => (
                  <option key={act} value={act}>
                    {act}
                  </option>
                ))}
              </select>
            </div>

            <div className="catalog-table-wrap">
              <table className="products-table">
                <thead>
                  <tr>
                    <th>When &amp; Actor</th>
                    <th>Action &amp; Entity</th>
                    <th>Before → After</th>
                    <th>Note</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredAuditLogs.map((entry) => (
                    <tr key={entry.id}>
                      <td>
                        <div className="product-cell-copy">
                          <strong>{entry.actor}</strong>
                          <span>{dateFormatter.format(new Date(entry.createdAt))}</span>
                        </div>
                      </td>
                      <td>
                        <div className="product-cell-copy">
                          <code>{entry.action}</code>
                          <span>
                            {entry.entityType} · {entry.entityId}
                          </span>
                        </div>
                      </td>
                      <td>
                        <div className="product-cell-copy">
                          <span>Before: {entry.beforeSummary ?? "—"}</span>
                          <strong>After: {entry.afterSummary ?? "—"}</strong>
                        </div>
                      </td>
                      <td>{entry.note ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {filteredAuditLogs.length === 0 && (
                <div className="empty-search">No audit entries match your filters.</div>
              )}
            </div>
          </div>
        )}

        {activeTab === "reports" && (
          <div className="catalog-form">
            <div className="form-row">
              <label className="field-group">
                <span>From date</span>
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                />
              </label>
              <label className="field-group">
                <span>To date</span>
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                />
              </label>
            </div>

            <div className="order-transition-actions">
              <button
                type="button"
                className="secondary-button"
                disabled={busy}
                onClick={() => void handleRefreshReport()}
              >
                {busy ? <LoaderCircle size={14} className="auth-spinner" /> : <RefreshCw size={14} />}
                Refresh summary
              </button>
              <button
                type="button"
                className="primary-button"
                disabled={busy}
                onClick={() => void handleDownloadCsv()}
              >
                <Download size={14} /> Export CSV
              </button>
            </div>

            <div className="review-box-grid">
              <div className="review-box">
                <div className="section-kicker">REVENUE &amp; ORDERS ({report.fromDate} → {report.toDate})</div>
                <strong>Gross (ex-cancelled): {formatInr(report.grossRevenueInr)}</strong>
                <p>Verified paid: {formatInr(report.paidRevenueInr)}</p>
                <small>
                  Orders: {report.totalOrdersInRange} (Cancelled: {report.cancelledCountInRange})
                </small>
                {report.ordersByStatus.map((s) => (
                  <small key={s.status}>
                    {ORDER_STATUS_LABELS[s.status]}: {s.count}
                  </small>
                ))}
                <small>
                  Packing speed:{" "}
                  {report.packingMetrics.medianPackingHours !== null
                    ? `${report.packingMetrics.medianPackingHours}h median (${report.packingMetrics.within24hCount}/${report.packingMetrics.shippedCountInRange} shipped ≤24h)`
                    : "No shipped orders in range yet"}
                </small>
                <small>
                  Repeat buyers:{" "}
                  {report.repeatBuyerMetrics.repeatCustomerCount}/
                  {report.repeatBuyerMetrics.activeCustomerCount} customers (
                  {report.repeatBuyerMetrics.repeatOrderRatePct}%)
                </small>
              </div>

              <div className="review-box">
                <div className="section-kicker">LOW STOCK ALERTS (≤ 5 UNITS)</div>
                {report.lowStockItems.length > 0 ? (
                  report.lowStockItems.map((low) => (
                    <small key={low.sku}>
                      {low.sku} · {low.productName} ({low.size} · {low.colour}) —{" "}
                      <strong>{low.stockOnHand} left</strong>
                    </small>
                  ))
                ) : (
                  <small>No active low-stock variants right now.</small>
                )}
              </div>
            </div>

            <div className="review-items-list">
              <div className="section-kicker">TOP SELLERS IN RANGE</div>
              {report.topSellers.length > 0 ? (
                report.topSellers.map((seller) => (
                  <div key={seller.sku} className="review-item-row">
                    <div>
                      <strong>{seller.productName}</strong>
                      <span>
                        {seller.variantLabel} · SKU {seller.sku} · {seller.unitsSold} units
                      </span>
                    </div>
                    <strong>{formatInr(seller.revenueInr)}</strong>
                  </div>
                ))
              ) : (
                <div className="empty-images-box">No non-cancelled orders in this date range.</div>
              )}
            </div>
          </div>
        )}

        {activeTab === "coupons" && (
          <div className="catalog-form">
            <div
              className={`gateway-status-banner ${
                couponsEnabled ? "gateway-status-ready" : "gateway-status-pending"
              }`}
            >
              <span>
                Feature flag <code>FEATURE_COUPONS_ENABLED</code> is{" "}
                <strong>{couponsEnabled ? "ENABLED" : "DISABLED"}</strong>. Server-side coupon
                discounts apply to item subtotal only, enforce COD cap on the final payable
                amount, and cap refunds at paid amount.
              </span>
            </div>

            <div className="review-box">
              <div className="section-kicker">CREATE PROMO CODE</div>
              <div className="form-row">
                <label className="field-group">
                  <span>Code (uppercase)</span>
                  <input
                    type="text"
                    value={couponCode}
                    placeholder="WELCOME10"
                    onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                  />
                </label>
                <label className="field-group">
                  <span>Discount type</span>
                  <select
                    value={couponType}
                    onChange={(e) => setCouponType(e.target.value as "FLAT" | "PERCENT")}
                  >
                    <option value="PERCENT">Percentage off subtotal (%)</option>
                    <option value="FLAT">Flat INR off subtotal (₹)</option>
                  </select>
                </label>
              </div>
              <div className="form-row">
                <label className="field-group">
                  <span>{couponType === "PERCENT" ? "Percent (1–90%)" : "Flat amount (INR)"}</span>
                  <input
                    type="number"
                    min={1}
                    value={couponValue}
                    onChange={(e) => setCouponValue(e.target.value)}
                  />
                </label>
                <label className="field-group">
                  <span>Min subtotal (INR)</span>
                  <input
                    type="number"
                    min={0}
                    value={couponMinOrder}
                    onChange={(e) => setCouponMinOrder(e.target.value)}
                  />
                </label>
              </div>
              <div className="form-row">
                {couponType === "PERCENT" && (
                  <label className="field-group">
                    <span>Max discount cap (INR, optional)</span>
                    <input
                      type="number"
                      min={1}
                      value={couponMaxDiscount}
                      onChange={(e) => setCouponMaxDiscount(e.target.value)}
                    />
                  </label>
                )}
                <label className="field-group">
                  <span>Max total redemptions (optional)</span>
                  <input
                    type="number"
                    min={1}
                    placeholder="Unlimited"
                    value={couponMaxUses}
                    onChange={(e) => setCouponMaxUses(e.target.value)}
                  />
                </label>
                <label className="field-group">
                  <span>Expiry date (UTC, optional)</span>
                  <input
                    type="date"
                    value={couponExpiresAt}
                    onChange={(e) => setCouponExpiresAt(e.target.value)}
                  />
                </label>
              </div>
              <label className="field-group">
                <span>Internal note / description (optional)</span>
                <input
                  type="text"
                  placeholder="First-launch welcome offer"
                  value={couponDescription}
                  onChange={(e) => setCouponDescription(e.target.value)}
                />
              </label>
              <div>
                <button
                  type="button"
                  className="primary-button"
                  disabled={busy || !couponCode.trim()}
                  onClick={handleCreateCoupon}
                >
                  Create Coupon
                </button>
              </div>
            </div>

            <div className="catalog-table-wrap">
              <table className="products-table">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Rule</th>
                    <th>Uses</th>
                    <th>Attributed Sales</th>
                    <th>Status</th>
                    <th aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {coupons.map((coupon) => (
                    <tr key={coupon.id}>
                      <td>
                        <div className="product-cell-copy">
                          <strong>
                            <code>{coupon.code}</code>
                          </strong>
                          {coupon.description && <span>{coupon.description}</span>}
                        </div>
                      </td>
                      <td>
                        <div className="product-cell-copy">
                          <strong>
                            {coupon.type === "FLAT"
                              ? `₹${coupon.value} off`
                              : `${coupon.value}% off${coupon.maxDiscountInr ? ` (max ₹${coupon.maxDiscountInr})` : ""}`}
                          </strong>
                          <span>
                            Min ₹{coupon.minOrderInr}
                            {coupon.expiresAt
                              ? ` · Exp ${new Date(coupon.expiresAt).toLocaleDateString("en-IN")}`
                              : ""}
                          </span>
                        </div>
                      </td>
                      <td>
                        {coupon.usedCount}
                        {coupon.maxUses !== null ? ` / ${coupon.maxUses}` : ""}
                      </td>
                      <td>
                        <div className="product-cell-copy">
                          <strong>{formatInr(coupon.attributedRevenueInr)}</strong>
                          <span>{coupon.attributedOrders} active order(s)</span>
                        </div>
                      </td>
                      <td>
                        <span
                          className={`status-pill ${
                            coupon.isActive ? "status-in-stock" : "status-out-of-stock"
                          }`}
                        >
                          {coupon.isActive ? "Active" : "Paused"}
                        </span>
                      </td>
                      <td className="row-actions">
                        <button
                          type="button"
                          className="secondary-button compact-button"
                          disabled={busy}
                          onClick={() => handleToggleCoupon(coupon)}
                        >
                          {coupon.isActive ? "Pause" : "Enable"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {coupons.length === 0 && (
                <div className="empty-search">
                  No promo codes created yet. Create one above to test or launch discounts.
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {selectedReturn && (
        <div
          className="dialog-backdrop"
          role="presentation"
          onClick={() => !busy && setSelectedReturnId(null)}
        >
          <section
            className="product-dialog product-dialog-wide"
            role="dialog"
            aria-modal="true"
            aria-labelledby="return-modal-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="dialog-heading">
              <div>
                <div className="eyebrow">
                  <span className="eyebrow-line" /> PROCESS RETURN / REFUND
                </div>
                <h2 id="return-modal-title">
                  {selectedReturn.orderNumber} · {RETURN_TYPE_LABELS[selectedReturn.type]}
                </h2>
              </div>
              <button
                type="button"
                className="icon-button"
                aria-label="Close return panel"
                onClick={() => !busy && setSelectedReturnId(null)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="catalog-form">
              <div className="review-box-grid">
                <div className="review-box">
                  <div className="section-kicker">REQUEST DETAILS</div>
                  <strong>{RETURN_STATUS_LABELS[selectedReturn.status]}</strong>
                  <p>Reason: {selectedReturn.reason}</p>
                  {selectedReturn.customerNote && <small>Buyer note: {selectedReturn.customerNote}</small>}
                  <small>
                    Stock outcome: {RETURN_STOCK_OUTCOME_LABELS[selectedReturn.stockOutcome]}
                    {selectedReturn.restockedAt ? " (already restocked once)" : ""}
                  </small>
                </div>

                <div className="review-box">
                  <div className="section-kicker">PAYMENT &amp; REFUND CAP</div>
                  <strong>
                    {PAYMENT_STATUS_LABELS[selectedReturn.paymentStatus]} ({selectedReturn.paymentMethod})
                  </strong>
                  <p>Order total: {formatInr(selectedReturn.orderTotalInr)}</p>
                  <small>
                    Already refunded: {formatInr(selectedReturn.alreadyRefundedInr)} · Remaining
                    cap:{" "}
                    {formatInr(
                      Math.max(0, selectedReturn.orderTotalInr - selectedReturn.alreadyRefundedInr)
                    )}
                  </small>
                </div>
              </div>

              <div className="review-items-list">
                <div className="section-kicker">ITEMS IN REQUEST</div>
                {selectedReturn.items.map((item) => (
                  <div key={item.id} className="review-item-row">
                    <div>
                      <strong>{item.productName}</strong>
                      <span>
                        {item.variantLabel} · SKU {item.sku}
                      </span>
                    </div>
                    <strong>Qty {item.quantity}</strong>
                  </div>
                ))}
              </div>

              {ALLOWED_RETURN_TRANSITIONS[selectedReturn.status].length > 0 && (
                <>
                  <div className="form-row">
                    <label className="field-group">
                      <span>Stock outcome on receipt / completion</span>
                      <select
                        value={processOutcome}
                        onChange={(e) => setProcessOutcome(e.target.value as ReturnStockOutcome)}
                      >
                        <option value="RESTOCK">Restock (+sellable stock, exact once)</option>
                        <option value="DAMAGED">Damaged (no restock)</option>
                        <option value="DISCARD">Discard (no restock)</option>
                        <option value="PENDING">Pending inspection</option>
                      </select>
                    </label>
                    <label className="field-group">
                      <span>Admin note</span>
                      <input
                        type="text"
                        value={processNote}
                        placeholder="Inspection note / payout details"
                        onChange={(e) => setProcessNote(e.target.value)}
                      />
                    </label>
                  </div>

                  <div className="form-row">
                    <label className="field-group">
                      <span>Refund amount INR (optional, capped at paid)</span>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={refundAmount}
                        placeholder="Leave blank if no refund now"
                        onChange={(e) => setRefundAmount(e.target.value)}
                      />
                    </label>
                    <label className="field-group">
                      <span>Refund method</span>
                      <select
                        value={refundMethod}
                        onChange={(e) =>
                          setRefundMethod(
                            e.target.value as
                              | "manual_cod"
                              | "gateway_razorpay"
                              | "gateway_phonepe"
                              | "none"
                          )
                        }
                      >
                        <option value="none">Auto / None</option>
                        <option value="manual_cod">Manual COD refund (bank / UPI payout)</option>
                        <option value="gateway_razorpay">Razorpay refund reference</option>
                        <option value="gateway_phonepe">PhonePe refund reference</option>
                      </select>
                    </label>
                  </div>

                  <label className="field-group">
                    <span>Refund reference / transaction ID (optional)</span>
                    <input
                      type="text"
                      value={refundRef}
                      placeholder="e.g. UTR or gateway refund ID"
                      onChange={(e) => setRefundRef(e.target.value)}
                    />
                  </label>

                  <div className="order-transition-actions">
                    {ALLOWED_RETURN_TRANSITIONS[selectedReturn.status].map((nextSt) => (
                      <button
                        key={nextSt}
                        type="button"
                        disabled={busy}
                        className={
                          nextSt === "REJECTED" || nextSt === "CANCELLED"
                            ? "secondary-button order-cancel-btn"
                            : "primary-button"
                        }
                        onClick={() => void handleProcessReturn(nextSt)}
                      >
                        {RETURN_STATUS_LABELS[nextSt]}
                      </button>
                    ))}
                  </div>
                </>
              )}

              <div className="dialog-actions">
                <button
                  type="button"
                  className="secondary-button"
                  disabled={busy}
                  onClick={() => setSelectedReturnId(null)}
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
