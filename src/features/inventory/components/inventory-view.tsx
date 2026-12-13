"use client";

import { useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  Box,
  CheckCircle2,
  Download,
  History,
  PackagePlus,
  Search,
  SlidersHorizontal,
} from "lucide-react";
import type { InventoryReason } from "@/generated/prisma/enums";
import {
  INVENTORY_REASON_META,
  LOW_STOCK_THRESHOLD,
  STOCK_RESERVATION_WINDOW_MINUTES,
} from "@/features/inventory/constants";
import { StockAdjustmentModal } from "@/features/inventory/components/stock-adjustment-modal";
import type {
  InventoryDashboardData,
  InventoryVariantRowDTO,
} from "@/features/inventory/types";

type InventoryTab = "stock" | "movements";
type StockFilter = "ALL" | "LOW_STOCK" | "OUT_OF_STOCK" | "IN_STOCK" | "UNRECONCILED";

function parseStockFilter(raw: string | null): StockFilter {
  if (
    raw === "LOW_STOCK" ||
    raw === "OUT_OF_STOCK" ||
    raw === "IN_STOCK" ||
    raw === "UNRECONCILED"
  ) {
    return raw;
  }
  return "ALL";
}

function parseReasonFilter(raw: string | null): "ALL" | InventoryReason {
  if (
    raw === "PURCHASE" ||
    raw === "SALE" ||
    raw === "RETURN" ||
    raw === "ADJUSTMENT" ||
    raw === "DAMAGED"
  ) {
    return raw;
  }
  return "ALL";
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replaceAll('"', '""')}"`;
}

function downloadCsv(filename: string, headers: string[], rows: (string | number | null)[][]) {
  const lines = [
    headers.map(escapeCsvCell).join(","),
    ...rows.map((row) => row.map(escapeCsvCell).join(",")),
  ];
  const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

const dateFormatter = new Intl.DateTimeFormat("en-IN", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export function InventoryView({ data }: { data: InventoryDashboardData }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const activeTab: InventoryTab =
    searchParams.get("tab") === "movements" ? "movements" : "stock";
  const stockFilter = parseStockFilter(searchParams.get("filter"));
  const reasonFilter = parseReasonFilter(searchParams.get("reason"));

  const [query, setQuery] = useState(() => searchParams.get("q") ?? "");
  const [modalState, setModalState] = useState<{
    variant: InventoryVariantRowDTO;
    mode: "restock" | "adjust";
  } | null>(null);

  function updateQueryParams(updates: Record<string, string | null>) {
    const next = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(updates)) {
      if (!value || value === "ALL" || (key === "tab" && value === "stock")) {
        next.delete(key);
      } else {
        next.set(key, value);
      }
    }
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  const filteredVariants = useMemo(() => {
    const search = query.trim().toLowerCase();
    return data.variants.filter((row) => {
      if (stockFilter === "LOW_STOCK") {
        if (!row.isActive || row.stockOnHand === 0 || row.stockOnHand > LOW_STOCK_THRESHOLD) {
          return false;
        }
      } else if (stockFilter === "OUT_OF_STOCK") {
        if (!row.isActive || row.stockOnHand !== 0) return false;
      } else if (stockFilter === "IN_STOCK") {
        if (!row.isActive || row.stockOnHand <= LOW_STOCK_THRESHOLD) return false;
      } else if (stockFilter === "UNRECONCILED") {
        if (row.isReconciled) return false;
      }

      if (!search) return true;
      return `${row.productName} ${row.sku} ${row.size} ${row.colour} ${row.categoryName}`
        .toLowerCase()
        .includes(search);
    });
  }, [data.variants, query, stockFilter]);

  const filteredMovements = useMemo(() => {
    const search = query.trim().toLowerCase();
    return data.movements.filter((movement) => {
      if (reasonFilter !== "ALL" && movement.reason !== reasonFilter) return false;
      if (!search) return true;
      return `${movement.productName} ${movement.sku} ${movement.size} ${movement.colour} ${movement.reference ?? ""} ${movement.note ?? ""}`
        .toLowerCase()
        .includes(search);
    });
  }, [data.movements, query, reasonFilter]);

  function exportStockCsv() {
    downloadCsv(
      "maison-loom-stock-on-hand.csv",
      ["Product", "Category", "SKU", "Size", "Colour", "Active", "On Hand", "Ledger Balance", "Reconciled", "Last Movement"],
      filteredVariants.map((row) => [
        row.productName,
        row.categoryName,
        row.sku,
        row.size,
        row.colour,
        row.isActive ? "Yes" : "No",
        row.stockOnHand,
        row.ledgerBalance,
        row.isReconciled ? "Yes" : "Mismatch",
        row.lastMovementAt ?? "",
      ])
    );
  }

  function exportMovementsCsv() {
    downloadCsv(
      "maison-loom-inventory-movements.csv",
      ["Date", "Product", "SKU", "Size", "Colour", "Reason", "Quantity", "Reference / Actor", "Note"],
      filteredMovements.map((m) => [
        m.createdAt,
        m.productName,
        m.sku,
        m.size,
        m.colour,
        INVENTORY_REASON_META[m.reason].label,
        m.quantity,
        m.reference ?? "",
        m.note ?? "",
      ])
    );
  }

  return (
    <>
      <div className="welcome-row">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" /> INVENTORY &amp; STOCK LEDGER
          </div>
          <h1>
            Stock &amp; <em>movements.</em>
          </h1>
          <p className="page-intro">
            Every stock update writes an immutable movement entry. Checkout reservations hold stock atomically for {STOCK_RESERVATION_WINDOW_MINUTES} minutes.
          </p>
        </div>
        <button
          type="button"
          className="secondary-button"
          onClick={activeTab === "stock" ? exportStockCsv : exportMovementsCsv}
        >
          <Download size={15} /> Export CSV
        </button>
      </div>

      <div className="metric-grid">
        <article className="metric-card">
          <div className="metric-top">
            <span className="metric-label">Total units on hand</span>
            <span className="metric-icon sage">
              <Box size={17} strokeWidth={1.7} />
            </span>
          </div>
          <div className="metric-value">{data.summary.totalUnitsOnHand}</div>
          <div className="metric-foot">
            <span className="metric-note">Across {data.summary.totalVariants} variants</span>
          </div>
        </article>

        <button
          type="button"
          className="metric-card metric-card-btn"
          onClick={() => updateQueryParams({ tab: "stock", filter: "LOW_STOCK" })}
        >
          <div className="metric-top">
            <span className="metric-label">Low stock (≤ {LOW_STOCK_THRESHOLD})</span>
            <span className="metric-icon peach">
              <AlertTriangle size={17} strokeWidth={1.7} />
            </span>
          </div>
          <div className="metric-value">{data.summary.lowStockCount}</div>
          <div className="metric-foot">
            <span className="metric-note">Click to filter low stock</span>
          </div>
        </button>

        <button
          type="button"
          className="metric-card metric-card-btn"
          onClick={() => updateQueryParams({ tab: "stock", filter: "OUT_OF_STOCK" })}
        >
          <div className="metric-top">
            <span className="metric-label">Out of stock</span>
            <span className="metric-icon lavender">
              <AlertTriangle size={17} strokeWidth={1.7} />
            </span>
          </div>
          <div className="metric-value">{data.summary.outOfStockCount}</div>
          <div className="metric-foot">
            <span className="metric-note">Active variants at 0 units</span>
          </div>
        </button>

        <button
          type="button"
          className="metric-card metric-card-btn"
          onClick={() =>
            updateQueryParams({
              tab: "stock",
              filter: data.summary.unreconciledCount > 0 ? "UNRECONCILED" : "ALL",
            })
          }
        >
          <div className="metric-top">
            <span className="metric-label">Ledger reconciliation</span>
            <span className="metric-icon blue">
              <CheckCircle2 size={17} strokeWidth={1.7} />
            </span>
          </div>
          <div className="metric-value">
            {data.summary.unreconciledCount === 0
              ? "100%"
              : `${data.summary.unreconciledCount} off`}
          </div>
          <div className="metric-foot">
            <span className="metric-note">
              {data.summary.unreconciledCount === 0
                ? "Balances match movement history"
                : "Click to inspect mismatches"}
            </span>
          </div>
        </button>
      </div>

      <div className="catalog-subtabs inventory-tabs" role="tablist" aria-label="Inventory sections">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "stock"}
          className={`catalog-tab ${activeTab === "stock" ? "catalog-tab-active" : ""}`}
          onClick={() => updateQueryParams({ tab: "stock" })}
        >
          <Box size={15} /> Stock on hand ({data.variants.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "movements"}
          className={`catalog-tab ${activeTab === "movements" ? "catalog-tab-active" : ""}`}
          onClick={() => updateQueryParams({ tab: "movements" })}
        >
          <History size={15} /> Movement history ({data.movements.length})
        </button>
      </div>

      <section className="panel products-panel products-page-panel">
        <div className="products-toolbar">
          <div className="products-count">
            {activeTab === "stock" ? (
              <>
                <strong>{filteredVariants.length}</strong> of {data.variants.length} variants
              </>
            ) : (
              <>
                <strong>{filteredMovements.length}</strong> of {data.movements.length} movements
              </>
            )}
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
              placeholder={
                activeTab === "stock"
                  ? "Search product, SKU, size, colour…"
                  : "Search SKU, reference, note…"
              }
              aria-label="Search inventory"
            />
          </label>

          {activeTab === "stock" ? (
            <select
              className="select-button"
              aria-label="Filter stock level"
              value={stockFilter}
              onChange={(event) => updateQueryParams({ filter: event.target.value })}
            >
              <option value="ALL">All stock levels</option>
              <option value="IN_STOCK">Healthy (&gt; {LOW_STOCK_THRESHOLD})</option>
              <option value="LOW_STOCK">Low stock (1–{LOW_STOCK_THRESHOLD})</option>
              <option value="OUT_OF_STOCK">Out of stock (0)</option>
              <option value="UNRECONCILED">Ledger mismatch</option>
            </select>
          ) : (
            <select
              className="select-button"
              aria-label="Filter movement reason"
              value={reasonFilter}
              onChange={(event) => updateQueryParams({ reason: event.target.value })}
            >
              <option value="ALL">All reasons</option>
              <option value="PURCHASE">Restock / Purchase</option>
              <option value="SALE">Sale / Order</option>
              <option value="RETURN">Customer Return</option>
              <option value="ADJUSTMENT">Stock Correction</option>
              <option value="DAMAGED">Damaged / Spoilage</option>
            </select>
          )}
        </div>

        {activeTab === "stock" ? (
          <div className="table-scroll">
            <table className="product-table inventory-table">
              <thead>
                <tr>
                  <th>VARIANT</th>
                  <th>ON HAND</th>
                  <th>LEDGER</th>
                  <th>STATUS</th>
                  <th>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredVariants.map((row) => {
                  const statusClass = !row.isActive
                    ? "status-out-of-stock"
                    : row.stockOnHand === 0
                      ? "status-out-of-stock"
                      : row.stockOnHand <= LOW_STOCK_THRESHOLD
                        ? "status-low-stock"
                        : "status-in-stock";
                  const statusLabel = !row.isActive
                    ? "Inactive"
                    : row.stockOnHand === 0
                      ? "Out of stock"
                      : row.stockOnHand <= LOW_STOCK_THRESHOLD
                        ? "Low stock"
                        : "In stock";

                  return (
                    <tr key={row.variantId}>
                      <td>
                        <div className="product-meta">
                          <strong>
                            {row.productName} · {row.size} / {row.colour}
                          </strong>
                          <small>
                            SKU {row.sku} · {row.categoryName}
                            {row.lastMovementAt
                              ? ` · Updated ${dateFormatter.format(new Date(row.lastMovementAt))}`
                              : ""}
                          </small>
                        </div>
                      </td>
                      <td className="price-cell">
                        <span className="mobile-cell-label">On hand</span>
                        {row.stockOnHand} <span className="stock-unit">units</span>
                      </td>
                      <td>
                        <span className="mobile-cell-label">Ledger</span>
                        <span
                          className={`ledger-pill ${
                            row.isReconciled ? "ledger-ok" : "ledger-warn"
                          }`}
                        >
                          {row.ledgerBalance} {row.isReconciled ? "· Matched" : "· Mismatch"}
                        </span>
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
                            className="secondary-button compact-button"
                            onClick={() => setModalState({ variant: row, mode: "restock" })}
                          >
                            <PackagePlus size={14} /> Restock
                          </button>
                          <button
                            type="button"
                            className="secondary-button compact-button"
                            onClick={() => setModalState({ variant: row, mode: "adjust" })}
                          >
                            <SlidersHorizontal size={14} /> Adjust
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {filteredVariants.length === 0 && (
              <div className="empty-search">
                {data.variants.length === 0
                  ? "No product variants yet. Add a product in Catalog first."
                  : "No variants match your current filter."}
              </div>
            )}
          </div>
        ) : (
          <div className="table-scroll">
            <table className="product-table movements-table">
              <thead>
                <tr>
                  <th>WHEN &amp; VARIANT</th>
                  <th>REASON</th>
                  <th>CHANGE</th>
                  <th>ACTOR / REFERENCE</th>
                  <th>NOTE</th>
                </tr>
              </thead>
              <tbody>
                {filteredMovements.map((movement) => {
                  const positive = movement.quantity > 0;
                  return (
                    <tr key={movement.id}>
                      <td>
                        <div className="product-meta">
                          <strong>
                            {movement.productName} · {movement.size} / {movement.colour}
                          </strong>
                          <small>
                            {movement.sku} · {dateFormatter.format(new Date(movement.createdAt))}
                          </small>
                        </div>
                      </td>
                      <td>
                        <span className="mobile-cell-label">Reason</span>
                        <span className="coming-soon-tag">
                          {INVENTORY_REASON_META[movement.reason].label}
                        </span>
                      </td>
                      <td>
                        <span className="mobile-cell-label">Change</span>
                        <span
                          className={`qty-delta-pill ${
                            positive ? "qty-delta-in" : "qty-delta-out"
                          }`}
                        >
                          {positive ? `+${movement.quantity}` : movement.quantity}
                        </span>
                      </td>
                      <td>
                        <span className="mobile-cell-label">Reference</span>
                        <span className="movement-ref">{movement.reference ?? "—"}</span>
                      </td>
                      <td>
                        <span className="mobile-cell-label">Note</span>
                        <span className="movement-note">{movement.note ?? "—"}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {filteredMovements.length === 0 && (
              <div className="empty-search">
                No inventory movements match your current filter.
              </div>
            )}
          </div>
        )}
      </section>

      {modalState && (
        <StockAdjustmentModal
          variant={modalState.variant}
          initialMode={modalState.mode}
          onClose={() => setModalState(null)}
          onSaved={() => {
            setModalState(null);
            router.refresh();
          }}
        />
      )}
    </>
  );
}
