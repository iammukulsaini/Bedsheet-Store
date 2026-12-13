"use client";

import { useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  Box,
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  LoaderCircle,
  PackageCheck,
  Printer,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Truck,
  X,
} from "lucide-react";
import type { ShipmentStatus } from "@/generated/prisma/enums";
import { ORDER_STATUS_LABELS, PAYMENT_METHOD_LABELS } from "@/features/orders/constants";
import { PAYMENT_STATUS_LABELS } from "@/features/payments/constants";
import {
  carrierDispatchOrderAction,
  checkOrderServiceabilityAction,
  manualDispatchOrderAction,
  packOrderAction,
  setMockShippingScenarioAction,
  syncCarrierTrackingAction,
  updateShipmentStatusAction,
} from "@/features/shipping/actions/shipping-actions";
import { buildConsolidatedPickList } from "@/features/shipping/batch-picking";
import {
  getNextShipmentStatuses,
  SHIPMENT_STATUS_LABELS,
  SHIPPING_FULFILMENT_DEFAULTS,
} from "@/features/shipping/constants";
import type {
  FulfilmentOrderDTO,
  FulfilmentSummaryDTO,
  ServiceabilityCheckDTO,
} from "@/features/shipping/types";
import { formatInr } from "@/lib/money";
import type { MockScenarioMode } from "@/server/shipping/mock-shipping-provider";
import type { ShippingProviderPublicStatus } from "@/server/shipping/shipping-provider";

type QueueTab = "READY" | "PACKED" | "DISPATCHED" | "DELIVERED" | "EXCEPTIONS" | "ALL";

interface AdminFulfilmentViewProps {
  orders: FulfilmentOrderDTO[];
  summary: FulfilmentSummaryDTO;
  providerStatus: ShippingProviderPublicStatus;
  batchPickingEnabled?: boolean;
}

function parseQueueTab(raw: string | null): QueueTab {
  if (
    raw === "READY" ||
    raw === "PACKED" ||
    raw === "DISPATCHED" ||
    raw === "DELIVERED" ||
    raw === "EXCEPTIONS" ||
    raw === "ALL"
  ) {
    return raw;
  }
  return "READY";
}

function getShipmentBadgeClass(status: ShipmentStatus): string {
  if (status === "DELIVERED") return "status-in-stock";
  if (status === "EXCEPTION" || status === "RETURNED") return "status-out-of-stock";
  return "status-low-stock";
}

function makeAttemptKey(orderNumber: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${orderNumber}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${orderNumber}-${Date.now()}`;
}

const dateFormatter = new Intl.DateTimeFormat("en-IN", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export function AdminFulfilmentView({
  orders,
  summary,
  providerStatus,
  batchPickingEnabled = true,
}: AdminFulfilmentViewProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const activeTab = parseQueueTab(searchParams.get("queue"));
  const [query, setQuery] = useState(() => searchParams.get("q") ?? "");
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [batchPickOpen, setBatchPickOpen] = useState(false);
  const [slipOrderId, setSlipOrderId] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [canRetryCarrier, setCanRetryCarrier] = useState(false);

  const [weightKg, setWeightKg] = useState(String(SHIPPING_FULFILMENT_DEFAULTS.weightKg));
  const [lengthCm, setLengthCm] = useState(String(SHIPPING_FULFILMENT_DEFAULTS.lengthCm));
  const [breadthCm, setBreadthCm] = useState(String(SHIPPING_FULFILMENT_DEFAULTS.breadthCm));
  const [heightCm, setHeightCm] = useState(String(SHIPPING_FULFILMENT_DEFAULTS.heightCm));
  const [packNote, setPackNote] = useState("");

  const [carrierName, setCarrierName] = useState("");
  const [trackingNumber, setTrackingNumber] = useState("");
  const [trackingUrl, setTrackingUrl] = useState("");
  const [dispatchNote, setDispatchNote] = useState("");
  const [statusLocation, setStatusLocation] = useState("");
  const [statusNote, setStatusNote] = useState("");

  const [carrierAttemptKeys, setCarrierAttemptKeys] = useState<Record<string, string>>({});
  const [serviceability, setServiceability] = useState<ServiceabilityCheckDTO | null>(null);
  const [mockMode, setMockMode] = useState<MockScenarioMode>("success");

  function updateQueryParams(next: { queue?: QueueTab; q?: string }) {
    const params = new URLSearchParams(searchParams.toString());
    const tab = next.queue ?? activeTab;
    const text = next.q !== undefined ? next.q : query;

    if (tab === "READY") params.delete("queue");
    else params.set("queue", tab);

    if (text.trim()) params.set("q", text.trim());
    else params.delete("q");

    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return orders.filter((order) => {
      const shStatus = order.shipment?.status ?? "PENDING";
      if (activeTab === "READY") {
        const isReady =
          (order.orderStatus === "PENDING" ||
            order.orderStatus === "CONFIRMED" ||
            order.orderStatus === "PROCESSING") &&
          shStatus === "PENDING";
        if (!isReady) return false;
      } else if (activeTab === "PACKED") {
        if (shStatus !== "PACKED") return false;
      } else if (activeTab === "DISPATCHED") {
        if (
          shStatus !== "PICKED_UP" &&
          shStatus !== "IN_TRANSIT" &&
          shStatus !== "OUT_FOR_DELIVERY"
        ) {
          return false;
        }
      } else if (activeTab === "DELIVERED") {
        if (shStatus !== "DELIVERED") return false;
      } else if (activeTab === "EXCEPTIONS") {
        if (shStatus !== "EXCEPTION" && shStatus !== "RETURNED") return false;
      }

      if (!q) return true;
      return (
        order.orderNumber.toLowerCase().includes(q) ||
        order.customerName.toLowerCase().includes(q) ||
        order.customerPhone.includes(q) ||
        order.shippingCity.toLowerCase().includes(q) ||
        order.shippingPostalCode.includes(q) ||
        (order.shipment?.trackingNumber?.toLowerCase().includes(q) ?? false) ||
        order.items.some((item) => item.sku.toLowerCase().includes(q))
      );
    });
  }, [orders, activeTab, query]);

  const selectedOrder = useMemo(
    () => orders.find((o) => o.orderId === selectedOrderId) ?? null,
    [orders, selectedOrderId]
  );

  const slipOrder = useMemo(
    () => orders.find((o) => o.orderId === slipOrderId) ?? null,
    [orders, slipOrderId]
  );

  const batchPickList = useMemo(
    () =>
      buildConsolidatedPickList(
        orders.filter((order) => order.canPack || order.canDispatch)
      ),
    [orders]
  );

  useEffect(() => {
    if (!selectedOrder) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) {
        setSelectedOrderId(null);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedOrder, busy]);

  function openOrderModal(order: FulfilmentOrderDTO) {
    setSelectedOrderId(order.orderId);
    setActionError(null);
    setActionMessage(null);
    setCanRetryCarrier(false);
    setServiceability(null);
    setPackNote("");
    setDispatchNote("");
    setStatusLocation("");
    setStatusNote("");
    setWeightKg(
      String(order.shipment?.weightKg ?? SHIPPING_FULFILMENT_DEFAULTS.weightKg)
    );
    setLengthCm(
      String(order.shipment?.lengthCm ?? SHIPPING_FULFILMENT_DEFAULTS.lengthCm)
    );
    setBreadthCm(
      String(order.shipment?.breadthCm ?? SHIPPING_FULFILMENT_DEFAULTS.breadthCm)
    );
    setHeightCm(
      String(order.shipment?.heightCm ?? SHIPPING_FULFILMENT_DEFAULTS.heightCm)
    );
    setCarrierName(order.shipment?.carrier ?? "");
    setTrackingNumber(order.shipment?.trackingNumber ?? "");
    setTrackingUrl(order.shipment?.trackingUrl ?? "");
    setCarrierAttemptKeys((prev) => ({
      ...prev,
      [order.orderId]:
        order.shipment?.dispatchAttemptKey ??
        prev[order.orderId] ??
        makeAttemptKey(order.orderNumber),
    }));
  }

  async function handlePack(order: FulfilmentOrderDTO) {
    setBusy(true);
    setActionError(null);
    setActionMessage(null);
    const result = await packOrderAction({
      orderId: order.orderId,
      weightKg: Number(weightKg) || undefined,
      lengthCm: Number(lengthCm) || undefined,
      breadthCm: Number(breadthCm) || undefined,
      heightCm: Number(heightCm) || undefined,
      note: packNote || undefined,
    });
    setBusy(false);

    if (!result.ok) {
      setActionError(result.error);
      return;
    }

    setActionMessage(`Marked ${order.orderNumber} as Packed & ready for dispatch.`);
    router.refresh();
  }

  async function handleManualDispatch(order: FulfilmentOrderDTO) {
    setBusy(true);
    setActionError(null);
    setActionMessage(null);

    const attemptKey =
      carrierAttemptKeys[order.orderId] ?? makeAttemptKey(order.orderNumber);
    const result = await manualDispatchOrderAction({
      orderId: order.orderId,
      carrier: carrierName,
      trackingNumber,
      trackingUrl: trackingUrl || undefined,
      weightKg: Number(weightKg) || undefined,
      lengthCm: Number(lengthCm) || undefined,
      breadthCm: Number(breadthCm) || undefined,
      heightCm: Number(heightCm) || undefined,
      note: dispatchNote || undefined,
      idempotencyKey: attemptKey,
    });
    setBusy(false);

    if (!result.ok) {
      setActionError(result.error);
      return;
    }

    setActionMessage(
      result.data.deduplicated
        ? `Manual dispatch already recorded for ${order.orderNumber}.`
        : `Dispatched ${order.orderNumber} via ${result.data.shipment.carrier} (${result.data.shipment.trackingNumber}).`
    );
    router.refresh();
  }

  async function handleCheckServiceability(order: FulfilmentOrderDTO) {
    setBusy(true);
    setActionError(null);
    const result = await checkOrderServiceabilityAction(
      order.orderId,
      Number(weightKg) || SHIPPING_FULFILMENT_DEFAULTS.weightKg
    );
    setBusy(false);

    if (!result.ok) {
      setActionError(result.error);
      return;
    }
    setServiceability(result.data);
  }

  async function handleCarrierDispatch(order: FulfilmentOrderDTO) {
    setBusy(true);
    setActionError(null);
    setActionMessage(null);
    setCanRetryCarrier(false);

    // Keep the exact same attemptKey across retries on transient failure so
    // duplicate shipments can never be created.
    const attemptKey =
      carrierAttemptKeys[order.orderId] ?? makeAttemptKey(order.orderNumber);
    setCarrierAttemptKeys((prev) => ({ ...prev, [order.orderId]: attemptKey }));

    const result = await carrierDispatchOrderAction({
      orderId: order.orderId,
      idempotencyKey: attemptKey,
      weightKg: Number(weightKg) || undefined,
      lengthCm: Number(lengthCm) || undefined,
      breadthCm: Number(breadthCm) || undefined,
      heightCm: Number(heightCm) || undefined,
    });
    setBusy(false);

    if (!result.ok) {
      setActionError(result.error);
      setCanRetryCarrier(Boolean(result.retryable));
      router.refresh();
      return;
    }

    setActionMessage(
      result.data.deduplicated
        ? `Reused existing carrier shipment ${result.data.shipment.trackingNumber ?? ""} (no duplicate created).`
        : `Created carrier shipment (${result.data.shipment.carrier} · ${result.data.shipment.trackingNumber}).`
    );
    router.refresh();
  }

  async function handleShipmentStatusTransition(
    order: FulfilmentOrderDTO,
    nextStatus: ShipmentStatus
  ) {
    setBusy(true);
    setActionError(null);
    setActionMessage(null);

    const result = await updateShipmentStatusAction({
      orderId: order.orderId,
      nextStatus,
      location: statusLocation || undefined,
      note: statusNote || undefined,
    });
    setBusy(false);

    if (!result.ok) {
      setActionError(result.error);
      return;
    }

    setStatusLocation("");
    setStatusNote("");
    setActionMessage(
      `Shipment updated to ${SHIPMENT_STATUS_LABELS[result.data.status]} (order synced).`
    );
    router.refresh();
  }

  async function handleSyncCarrierTracking(order: FulfilmentOrderDTO) {
    setBusy(true);
    setActionError(null);
    setActionMessage(null);
    const result = await syncCarrierTrackingAction(order.orderId);
    setBusy(false);

    if (!result.ok) {
      setActionError(result.error);
      return;
    }

    setActionMessage(
      result.data.updated
        ? `Synced carrier tracking: ${SHIPMENT_STATUS_LABELS[result.data.shipment.status]}.`
        : `Tracking already up to date (${SHIPMENT_STATUS_LABELS[result.data.shipment.status]}).`
    );
    router.refresh();
  }

  async function handleMockScenarioChange(mode: MockScenarioMode) {
    setMockMode(mode);
    const result = await setMockShippingScenarioAction(mode);
    if (!result.ok) {
      setActionError(result.error);
    } else {
      setActionMessage(`Mock carrier scenario switched to "${mode}".`);
    }
  }

  const carrierActive = providerStatus.activeProvider === "mock" ||
    (providerStatus.activeProvider === "shiprocket" && providerStatus.liveCallsAllowed);

  return (
    <>
      <div className="welcome-row">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" /> FULFILMENT &amp; DISPATCH
          </div>
          <h1>
            Packing &amp; <em>shipments.</em>
          </h1>
          <p className="page-intro">
            Pick items, pack parcels, dispatch manually or via carrier adapter, and track every parcel update.
          </p>
        </div>
      </div>

      <div
        className={`gateway-status-banner ${
          providerStatus.activeProvider === "mock"
            ? "gateway-status-ready"
            : "gateway-status-pending"
        }`}
        role="note"
      >
        {providerStatus.activeProvider === "mock" ? (
          <>
            <ShieldCheck size={16} aria-hidden="true" />
            <span>
              <strong>Mock carrier adapter active (offline):</strong> Automated shipment creation,
              retry recovery, and tracking run against <code>MockShippingProvider</code> with zero
              external Shiprocket calls. Manual dispatch always remains available.
            </span>
          </>
        ) : (
          <>
            <Truck size={16} aria-hidden="true" />
            <span>
              <strong>
                Manual dispatch mode active (<code>SHIPPING_PROVIDER=&quot;{providerStatus.activeProvider}&quot;</code>):
              </strong>{" "}
              Enter courier &amp; tracking details manually on any eligible order.{" "}
              {providerStatus.activeProvider === "shiprocket" && !providerStatus.liveCallsAllowed
                ? "Live Shiprocket API calls stay blocked until SHIPROCKET_ALLOW_LIVE_CALLS=true in production or an isolated sandbox."
                : ""}
            </span>
          </>
        )}
      </div>

      <div className="metric-grid">
        <button
          type="button"
          className="metric-card metric-card-btn"
          onClick={() => updateQueryParams({ queue: "READY" })}
        >
          <div className="metric-top">
            <span className="metric-label">Ready to pack</span>
            <span className="metric-icon peach">
              <Box size={17} strokeWidth={1.7} />
            </span>
          </div>
          <div className="metric-value">{summary.readyToPackCount}</div>
          <div className="metric-foot">
            <span className="metric-note">Confirmed / processing awaiting pack</span>
          </div>
        </button>

        <button
          type="button"
          className="metric-card metric-card-btn"
          onClick={() => updateQueryParams({ queue: "PACKED" })}
        >
          <div className="metric-top">
            <span className="metric-label">Packed &amp; ready</span>
            <span className="metric-icon sage">
              <PackageCheck size={17} strokeWidth={1.7} />
            </span>
          </div>
          <div className="metric-value">{summary.packedReadyCount}</div>
          <div className="metric-foot">
            <span className="metric-note">Awaiting manual or carrier dispatch</span>
          </div>
        </button>

        <button
          type="button"
          className="metric-card metric-card-btn"
          onClick={() => updateQueryParams({ queue: "DISPATCHED" })}
        >
          <div className="metric-top">
            <span className="metric-label">In transit</span>
            <span className="metric-icon slate">
              <Truck size={17} strokeWidth={1.7} />
            </span>
          </div>
          <div className="metric-value">{summary.dispatchedCount}</div>
          <div className="metric-foot">
            <span className="metric-note">Picked up, in transit, or OFD</span>
          </div>
        </button>

        <button
          type="button"
          className="metric-card metric-card-btn"
          onClick={() => updateQueryParams({ queue: "EXCEPTIONS" })}
        >
          <div className="metric-top">
            <span className="metric-label">Exceptions / RTO</span>
            <span className="metric-icon rose">
              <AlertTriangle size={17} strokeWidth={1.7} />
            </span>
          </div>
          <div className="metric-value">{summary.exceptionCount}</div>
          <div className="metric-foot">
            <span className="metric-note">Delivered: {summary.deliveredCount}</span>
          </div>
        </button>
      </div>

      <section className="panel products-panel">
        <div className="panel-heading products-toolbar">
          <div className="catalog-tabs" role="tablist" aria-label="Fulfilment queues">
            {(
              [
                ["READY", "Ready to pack"],
                ["PACKED", "Packed"],
                ["DISPATCHED", "In transit"],
                ["DELIVERED", "Delivered"],
                ["EXCEPTIONS", "Exceptions / RTO"],
                ["ALL", "All orders"],
              ] as const
            ).map(([tabKey, label]) => (
              <button
                key={tabKey}
                type="button"
                role="tab"
                aria-selected={activeTab === tabKey}
                className={`catalog-tab ${activeTab === tabKey ? "catalog-tab-active" : ""}`}
                onClick={() => updateQueryParams({ queue: tabKey })}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="products-filter-row">
            {batchPickingEnabled && (
              <button
                type="button"
                className="secondary-button"
                disabled={batchPickList.totalOrders === 0}
                onClick={() => setBatchPickOpen(true)}
              >
                <Printer size={14} /> Batch Pick List ({batchPickList.totalOrders})
              </button>
            )}
            <label className="search-field" htmlFor="fulfilment-search">
              <Search size={15} />
              <input
                id="fulfilment-search"
                type="search"
                placeholder="Search order #, SKU, city, PIN, tracking…"
                value={query}
                onChange={(event) => {
                  const val = event.target.value;
                  setQuery(val);
                  updateQueryParams({ q: val });
                }}
              />
            </label>
          </div>
        </div>

        <p className="editor-hint">
          <strong>Temporary defaults:</strong> Parcel {SHIPPING_FULFILMENT_DEFAULTS.weightKg} kg ·{" "}
          {SHIPPING_FULFILMENT_DEFAULTS.lengthCm}×{SHIPPING_FULFILMENT_DEFAULTS.breadthCm}×
          {SHIPPING_FULFILMENT_DEFAULTS.heightCm} cm ·{" "}
          {SHIPPING_FULFILMENT_DEFAULTS.dispatchAddressPlaceholder}. COD orders remain unpaid
          awaiting collection at dispatch.
        </p>

        <div className="catalog-table-wrap">
          <table className="products-table">
            <thead>
              <tr>
                <th>Order</th>
                <th>Destination &amp; Payment</th>
                <th>Picking List</th>
                <th>Order / Shipment</th>
                <th>Courier &amp; Tracking</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {filtered.map((order) => {
                const shStatus: ShipmentStatus = order.shipment?.status ?? "PENDING";
                const units = order.items.reduce((sum, item) => sum + item.quantity, 0);

                return (
                  <tr key={order.orderId}>
                    <td>
                      <div className="product-cell-copy">
                        <strong>{order.orderNumber}</strong>
                        <span>{dateFormatter.format(new Date(order.createdAt))}</span>
                      </div>
                    </td>
                    <td>
                      <div className="product-cell-copy">
                        <strong>
                          {order.customerName} · {order.shippingCity} ({order.shippingPostalCode})
                        </strong>
                        <span>
                          {PAYMENT_METHOD_LABELS[order.paymentMethod]} ·{" "}
                          {order.paymentMethod === "CASH_ON_DELIVERY" &&
                          order.paymentStatus === "PENDING"
                            ? "COD awaiting collection"
                            : PAYMENT_STATUS_LABELS[order.paymentStatus]}{" "}
                          · {formatInr(order.total)}
                        </span>
                      </div>
                    </td>
                    <td>
                      <div className="product-cell-copy">
                        <strong>{units} {units === 1 ? "unit" : "units"}</strong>
                        <span>
                          {order.items
                            .slice(0, 2)
                            .map((i) => `${i.sku} ×${i.quantity}`)
                            .join(", ")}
                          {order.items.length > 2 ? ` +${order.items.length - 2}` : ""}
                        </span>
                      </div>
                    </td>
                    <td>
                      <div className="product-cell-copy">
                        <span className={`status-pill ${getShipmentBadgeClass(shStatus)}`}>
                          {SHIPMENT_STATUS_LABELS[shStatus]}
                        </span>
                        <span>Order: {ORDER_STATUS_LABELS[order.orderStatus]}</span>
                      </div>
                    </td>
                    <td>
                      {order.shipment?.trackingNumber ? (
                        <div className="product-cell-copy">
                          <strong>{order.shipment.carrier || order.shipment.provider}</strong>
                          <span>{order.shipment.trackingNumber}</span>
                        </div>
                      ) : order.shipment?.lastError ? (
                        <span className="field-error">Last error: {order.shipment.lastError}</span>
                      ) : (
                        <span className="sku-cell">Not dispatched yet</span>
                      )}
                    </td>
                    <td className="row-actions">
                      {batchPickingEnabled && (
                        <button
                          type="button"
                          className="secondary-button compact-button"
                          onClick={() => setSlipOrderId(order.orderId)}
                        >
                          <Printer size={14} /> Slip
                        </button>
                      )}
                      <button
                        type="button"
                        className="secondary-button compact-button"
                        onClick={() => openOrderModal(order)}
                      >
                        <ClipboardCheck size={14} /> Pack / Dispatch
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {filtered.length === 0 && (
            <div className="empty-search">
              No orders in this fulfilment view. Switch tabs above or confirm pending orders in
              Orders / Payments first.
            </div>
          )}
        </div>
      </section>

      {selectedOrder && (
        <div
          className="dialog-backdrop"
          role="presentation"
          onClick={() => !busy && setSelectedOrderId(null)}
        >
          <section
            className="product-dialog product-dialog-wide"
            role="dialog"
            aria-modal="true"
            aria-labelledby="fulfilment-modal-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="dialog-heading">
              <div>
                <div className="eyebrow">
                  <span className="eyebrow-line" /> FULFILMENT WORKSPACE
                </div>
                <h2 id="fulfilment-modal-title">
                  {selectedOrder.orderNumber} · {selectedOrder.customerName}
                </h2>
              </div>
              <button
                type="button"
                className="icon-button"
                aria-label="Close fulfilment panel"
                onClick={() => !busy && setSelectedOrderId(null)}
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
                  <div className="section-kicker">SHIP TO ADDRESS</div>
                  <strong>{selectedOrder.customerName}</strong>
                  <p>
                    {selectedOrder.shippingAddress}
                    <br />
                    {selectedOrder.shippingCity}, {selectedOrder.shippingState} —{" "}
                    {selectedOrder.shippingPostalCode}
                  </p>
                  <small>+91 {selectedOrder.customerPhone}</small>
                  {selectedOrder.note && <small>Buyer note: {selectedOrder.note}</small>}
                </div>

                <div className="review-box">
                  <div className="section-kicker">ORDER &amp; SHIPMENT STATE</div>
                  <strong>
                    Order: {ORDER_STATUS_LABELS[selectedOrder.orderStatus]} · Shipment:{" "}
                    {SHIPMENT_STATUS_LABELS[selectedOrder.shipment?.status ?? "PENDING"]}
                  </strong>
                  <p>
                    {PAYMENT_METHOD_LABELS[selectedOrder.paymentMethod]} ·{" "}
                    {selectedOrder.paymentMethod === "CASH_ON_DELIVERY" &&
                    selectedOrder.paymentStatus === "PENDING"
                      ? "COD Unpaid · Collect on delivery"
                      : PAYMENT_STATUS_LABELS[selectedOrder.paymentStatus]}
                  </p>
                  {selectedOrder.shipment?.trackingNumber && (
                    <small>
                      {selectedOrder.shipment.carrier} · Tracking:{" "}
                      <code>{selectedOrder.shipment.trackingNumber}</code>
                    </small>
                  )}
                  {selectedOrder.shipment?.labelUrl && (
                    <small>
                      <a
                        href={selectedOrder.shipment.labelUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-button"
                      >
                        Open carrier label <ExternalLink size={12} />
                      </a>
                    </small>
                  )}
                </div>
              </div>

              <div className="review-items-list">
                <div className="section-kicker">PICKING LIST (VERIFY BEFORE SEALING PARCEL)</div>
                {selectedOrder.items.map((item) => (
                  <div key={item.id} className="review-item-row">
                    <div>
                      <strong>{item.productName}</strong>
                      <span>
                        {item.variantLabel} · SKU <code>{item.sku}</code>
                      </span>
                    </div>
                    <strong>Qty {item.quantity}</strong>
                  </div>
                ))}
              </div>

              {selectedOrder.dispatchBlockReason && !selectedOrder.shipment?.trackingNumber && (
                <div className="form-alert" role="note">
                  {selectedOrder.dispatchBlockReason}
                </div>
              )}

              {(selectedOrder.canPack || selectedOrder.canDispatch) && (
                <div className="editor-section">
                  <div className="editor-section-head">
                    <div>
                      <h3>1. Parcel dimensions &amp; Pack step</h3>
                      <p className="editor-hint">
                        Defaults are temporary placeholders ({SHIPPING_FULFILMENT_DEFAULTS.weightKg} kg,{" "}
                        {SHIPPING_FULFILMENT_DEFAULTS.lengthCm}×
                        {SHIPPING_FULFILMENT_DEFAULTS.breadthCm}×
                        {SHIPPING_FULFILMENT_DEFAULTS.heightCm} cm).
                      </p>
                    </div>
                  </div>

                  <div className="form-row">
                    <label className="field-group">
                      <span>Weight (kg)</span>
                      <input
                        type="number"
                        step="0.1"
                        min="0.1"
                        max="50"
                        value={weightKg}
                        onChange={(e) => setWeightKg(e.target.value)}
                      />
                    </label>
                    <label className="field-group">
                      <span>Length (cm)</span>
                      <input
                        type="number"
                        min="1"
                        max="200"
                        value={lengthCm}
                        onChange={(e) => setLengthCm(e.target.value)}
                      />
                    </label>
                  </div>
                  <div className="form-row">
                    <label className="field-group">
                      <span>Breadth (cm)</span>
                      <input
                        type="number"
                        min="1"
                        max="200"
                        value={breadthCm}
                        onChange={(e) => setBreadthCm(e.target.value)}
                      />
                    </label>
                    <label className="field-group">
                      <span>Height (cm)</span>
                      <input
                        type="number"
                        min="1"
                        max="200"
                        value={heightCm}
                        onChange={(e) => setHeightCm(e.target.value)}
                      />
                    </label>
                  </div>
                  <label className="field-group">
                    <span>Packing note (optional)</span>
                    <input
                      type="text"
                      value={packNote}
                      placeholder="e.g. Verified 2 Queen sheets + cotton bag sealed"
                      onChange={(e) => setPackNote(e.target.value)}
                    />
                  </label>
                  {selectedOrder.canPack && (
                    <div>
                      <button
                        type="button"
                        className="secondary-button"
                        disabled={busy}
                        onClick={() => handlePack(selectedOrder)}
                      >
                        {busy ? <LoaderCircle size={14} className="auth-spinner" /> : <PackageCheck size={14} />}
                        Mark Packed (Ready to ship)
                      </button>
                    </div>
                  )}
                </div>
              )}

              {selectedOrder.canDispatch && (
                <>
                  <div className="editor-section">
                    <div className="editor-section-head">
                      <div>
                        <h3>2A. Manual dispatch (always available fallback)</h3>
                        <p className="editor-hint">
                          Works offline even when no carrier API is configured. Moves order to Shipped.
                        </p>
                      </div>
                    </div>

                    <div className="form-row">
                      <label className="field-group">
                        <span>Courier / carrier name</span>
                        <input
                          type="text"
                          value={carrierName}
                          placeholder="e.g. Delhivery, Blue Dart, India Post"
                          onChange={(e) => setCarrierName(e.target.value)}
                        />
                      </label>
                      <label className="field-group">
                        <span>Tracking / AWB number</span>
                        <input
                          type="text"
                          value={trackingNumber}
                          placeholder="e.g. DLV99201842"
                          onChange={(e) => setTrackingNumber(e.target.value)}
                        />
                      </label>
                    </div>

                    <div className="form-row">
                      <label className="field-group">
                        <span>Tracking URL (optional)</span>
                        <input
                          type="url"
                          value={trackingUrl}
                          placeholder="https://..."
                          onChange={(e) => setTrackingUrl(e.target.value)}
                        />
                      </label>
                      <label className="field-group">
                        <span>Dispatch note (optional)</span>
                        <input
                          type="text"
                          value={dispatchNote}
                          placeholder="Handed over at pickup desk"
                          onChange={(e) => setDispatchNote(e.target.value)}
                        />
                      </label>
                    </div>

                    <div>
                      <button
                        type="button"
                        className="primary-button"
                        disabled={busy}
                        onClick={() => handleManualDispatch(selectedOrder)}
                      >
                        {busy ? <LoaderCircle size={14} className="auth-spinner" /> : <Send size={14} />}
                        Dispatch order manually
                      </button>
                    </div>
                  </div>

                  <div className="editor-section">
                    <div className="editor-section-head">
                      <div>
                        <h3>2B. Carrier adapter dispatch ({providerStatus.activeProvider})</h3>
                        <p className="editor-hint">
                          Attempt key: <code>{carrierAttemptKeys[selectedOrder.orderId]}</code> (reused automatically on retry).
                        </p>
                      </div>
                    </div>

                    {providerStatus.activeProvider === "mock" && (
                      <label className="field-group">
                        <span>Mock provider test scenario</span>
                        <select
                          value={mockMode}
                          onChange={(e) =>
                            void handleMockScenarioChange(e.target.value as MockScenarioMode)
                          }
                        >
                          <option value="success">Success (instant AWB &amp; label)</option>
                          <option value="transient_failure_then_success">
                            Transient timeout on 1st attempt → succeed on retry
                          </option>
                          <option value="permanent_failure">
                            Permanent validation failure (non-retryable)
                          </option>
                          <option value="unserviceable">Unserviceable destination PIN</option>
                        </select>
                      </label>
                    )}

                    <div className="order-transition-actions">
                      <button
                        type="button"
                        className="secondary-button"
                        disabled={busy}
                        onClick={() => handleCheckServiceability(selectedOrder)}
                      >
                        Check serviceability ({selectedOrder.shippingPostalCode})
                      </button>
                      <button
                        type="button"
                        className="primary-button"
                        disabled={busy || !carrierActive}
                        onClick={() => handleCarrierDispatch(selectedOrder)}
                      >
                        {busy ? <LoaderCircle size={14} className="auth-spinner" /> : <Truck size={14} />}
                        {canRetryCarrier
                          ? "Retry carrier shipment (same attempt key)"
                          : "Create carrier shipment & label"}
                      </button>
                    </div>

                    {serviceability && (
                      <div className="review-box">
                        <div className="section-kicker">
                          SERVICEABILITY ({serviceability.providerId.toUpperCase()})
                        </div>
                        <strong>
                          {serviceability.serviceable
                            ? `${serviceability.couriers.length} courier option(s) available`
                            : "Not serviceable"}
                        </strong>
                        {serviceability.reason && <p>{serviceability.reason}</p>}
                        {serviceability.couriers.map((c) => (
                          <small key={c.courierId}>
                            {c.courierName} · {c.estimatedDays ?? "?"} days ·{" "}
                            {c.rateInr !== null ? formatInr(c.rateInr) : "Rate N/A"} ·{" "}
                            {c.codSupported ? "COD ok" : "Prepaid only"}
                          </small>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}

              {selectedOrder.shipment && (
                <div className="editor-section">
                  <div className="editor-section-head">
                    <div>
                      <h3>Shipment lifecycle &amp; immutable event log</h3>
                      <p className="editor-hint">
                        Advance shipment state manually or sync from active carrier provider.
                      </p>
                    </div>
                    {carrierActive && selectedOrder.shipment.trackingNumber && (
                      <button
                        type="button"
                        className="secondary-button compact-button"
                        disabled={busy}
                        onClick={() => handleSyncCarrierTracking(selectedOrder)}
                      >
                        <RefreshCw size={13} /> Sync carrier tracking
                      </button>
                    )}
                  </div>

                  {getNextShipmentStatuses(selectedOrder.shipment.status).length > 0 && (
                    <>
                      <div className="form-row">
                        <label className="field-group">
                          <span>Location (optional)</span>
                          <input
                            type="text"
                            value={statusLocation}
                            placeholder="e.g. Bengaluru Hub / Buyer Doorstep"
                            onChange={(e) => setStatusLocation(e.target.value)}
                          />
                        </label>
                        <label className="field-group">
                          <span>Update note (optional)</span>
                          <input
                            type="text"
                            value={statusNote}
                            placeholder="Courier scan or delivery update"
                            onChange={(e) => setStatusNote(e.target.value)}
                          />
                        </label>
                      </div>

                      <div className="order-transition-actions">
                        {getNextShipmentStatuses(selectedOrder.shipment.status).map((nextSt) => (
                          <button
                            key={nextSt}
                            type="button"
                            disabled={busy}
                            className={
                              nextSt === "EXCEPTION" || nextSt === "RETURNED"
                                ? "secondary-button order-cancel-btn"
                                : "secondary-button"
                            }
                            onClick={() => handleShipmentStatusTransition(selectedOrder, nextSt)}
                          >
                            {SHIPMENT_STATUS_LABELS[nextSt]}
                          </button>
                        ))}
                      </div>
                    </>
                  )}

                  {selectedOrder.shipment.events.length > 0 ? (
                    <div className="review-items-list">
                      {selectedOrder.shipment.events.map((ev) => (
                        <div key={ev.id} className="review-item-row">
                          <div>
                            <strong>
                              {ev.eventType}{" "}
                              {ev.statusAfter
                                ? `→ ${SHIPMENT_STATUS_LABELS[ev.statusAfter]}`
                                : ""}
                            </strong>
                            <span>
                              Source: {ev.source} ({ev.provider})
                              {ev.actor ? ` · By ${ev.actor}` : ""}
                              {ev.location ? ` · ${ev.location}` : ""}
                              {ev.note ? ` — ${ev.note}` : ""}
                            </span>
                          </div>
                          <span>
                            {dateFormatter.format(new Date(ev.occurredAt ?? ev.createdAt))}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="empty-images-box">No shipment events recorded yet.</div>
                  )}
                </div>
              )}

              <div className="dialog-actions">
                {batchPickingEnabled && (
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={busy}
                    onClick={() => setSlipOrderId(selectedOrder.orderId)}
                  >
                    <Printer size={14} /> Print Packing Slip
                  </button>
                )}
                <button
                  type="button"
                  className="secondary-button"
                  disabled={busy}
                  onClick={() => setSelectedOrderId(null)}
                >
                  Close
                </button>
              </div>
            </div>
          </section>
        </div>
      )}

      {batchPickingEnabled && batchPickOpen && (
        <div
          className="dialog-backdrop print-backdrop"
          role="presentation"
          onClick={() => setBatchPickOpen(false)}
        >
          <section
            className="product-dialog product-dialog-wide print-sheet-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="batch-pick-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="dialog-heading no-print">
              <div>
                <div className="eyebrow">
                  <span className="eyebrow-line" /> CONSOLIDATED BATCH PICK SHEET
                </div>
                <h2 id="batch-pick-title">
                  {batchPickList.totalOrders} open orders · {batchPickList.totalUnits} total units
                </h2>
              </div>
              <button
                type="button"
                className="icon-button"
                aria-label="Close batch pick list"
                onClick={() => setBatchPickOpen(false)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="catalog-form">
              <div className="print-only-header">
                <h2>Consolidated Batch Pick Sheet</h2>
                <p>
                  Orders: {batchPickList.orderNumbers.join(", ")} · Total Units:{" "}
                  {batchPickList.totalUnits}
                </p>
              </div>

              {batchPickList.items.length > 0 ? (
                <div className="catalog-table-wrap">
                  <table className="products-table">
                    <thead>
                      <tr>
                        <th>SKU</th>
                        <th>Product &amp; Variant</th>
                        <th>Total Qty</th>
                        <th>Order Numbers</th>
                      </tr>
                    </thead>
                    <tbody>
                      {batchPickList.items.map((item) => (
                        <tr key={item.sku}>
                          <td>
                            <code>{item.sku}</code>
                          </td>
                          <td>
                            <div className="product-cell-copy">
                              <strong>{item.productName}</strong>
                              <span>{item.variantLabel}</span>
                            </div>
                          </td>
                          <td>
                            <strong>×{item.totalQuantity}</strong>
                          </td>
                          <td>{item.orderNumbers.join(", ")}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="empty-images-box">
                  No open Confirmed / Packed orders currently require picking.
                </div>
              )}

              <div className="dialog-actions no-print">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => setBatchPickOpen(false)}
                >
                  Close
                </button>
                <button
                  type="button"
                  className="primary-button"
                  onClick={() => window.print()}
                >
                  <Printer size={14} /> Print Pick Sheet
                </button>
              </div>
            </div>
          </section>
        </div>
      )}

      {batchPickingEnabled && slipOrder && (
        <div
          className="dialog-backdrop print-backdrop"
          role="presentation"
          onClick={() => setSlipOrderId(null)}
        >
          <section
            className="product-dialog product-dialog-wide print-sheet-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="packing-slip-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="dialog-heading no-print">
              <div>
                <div className="eyebrow">
                  <span className="eyebrow-line" /> PACKING SLIP
                </div>
                <h2 id="packing-slip-title">Order {slipOrder.orderNumber}</h2>
              </div>
              <button
                type="button"
                className="icon-button"
                aria-label="Close packing slip"
                onClick={() => setSlipOrderId(null)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="catalog-form">
              <div className="review-box-grid">
                <div className="review-box">
                  <div className="section-kicker">DISPATCH FROM</div>
                  <strong>Store Dispatch Desk (Placeholder)</strong>
                  <p>{SHIPPING_FULFILMENT_DEFAULTS.dispatchAddressPlaceholder}</p>
                  <small>Order Date: {dateFormatter.format(new Date(slipOrder.createdAt))}</small>
                </div>
                <div className="review-box">
                  <div className="section-kicker">SHIP TO</div>
                  <strong>{slipOrder.customerName}</strong>
                  <p>
                    {slipOrder.shippingAddress}, {slipOrder.shippingCity},{" "}
                    {slipOrder.shippingState} — {slipOrder.shippingPostalCode}
                  </p>
                  <small>
                    Phone: +91 {slipOrder.customerPhone} · {PAYMENT_METHOD_LABELS[slipOrder.paymentMethod]} (
                    {slipOrder.paymentMethod === "CASH_ON_DELIVERY" &&
                    slipOrder.paymentStatus === "PENDING"
                      ? `Collect ${formatInr(slipOrder.total)} on delivery`
                      : PAYMENT_STATUS_LABELS[slipOrder.paymentStatus]}
                    )
                  </small>
                </div>
              </div>

              <div className="catalog-table-wrap">
                <table className="products-table">
                  <thead>
                    <tr>
                      <th>SKU</th>
                      <th>Item</th>
                      <th>Qty</th>
                    </tr>
                  </thead>
                  <tbody>
                    {slipOrder.items.map((item) => (
                      <tr key={item.id}>
                        <td>
                          <code>{item.sku}</code>
                        </td>
                        <td>
                          {item.productName} ({item.variantLabel})
                        </td>
                        <td>
                          <strong>×{item.quantity}</strong>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="dialog-actions no-print">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => setSlipOrderId(null)}
                >
                  Close
                </button>
                <button
                  type="button"
                  className="primary-button"
                  onClick={() => window.print()}
                >
                  <Printer size={14} /> Print Packing Slip
                </button>
              </div>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
