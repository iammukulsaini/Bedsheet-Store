"use client";

import { useState, type FormEvent } from "react";
import { ArrowDown, ArrowUp, LoaderCircle, PackagePlus, SlidersHorizontal, X } from "lucide-react";
import type { InventoryReason } from "@/generated/prisma/enums";
import { adjustInventoryAction } from "@/features/inventory/actions/inventory-actions";
import { INVENTORY_REASON_META } from "@/features/inventory/constants";
import type { InventoryVariantRowDTO } from "@/features/inventory/types";

interface StockAdjustmentModalProps {
  variant: InventoryVariantRowDTO;
  initialMode: "restock" | "adjust";
  onClose: () => void;
  onSaved: () => void;
}

const ALL_REASONS: InventoryReason[] = [
  "PURCHASE",
  "ADJUSTMENT",
  "RETURN",
  "DAMAGED",
  "SALE",
];

export function StockAdjustmentModal({
  variant,
  initialMode,
  onClose,
  onSaved,
}: StockAdjustmentModalProps) {
  const [reason, setReason] = useState<InventoryReason>(
    initialMode === "restock" ? "PURCHASE" : "ADJUSTMENT"
  );
  const [direction, setDirection] = useState<"add" | "subtract">(
    initialMode === "restock" ? "add" : "add"
  );
  const [quantityInput, setQuantityInput] = useState("");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const meta = INVENTORY_REASON_META[reason];
  const effectiveDirection: "add" | "subtract" =
    meta.direction === "in" ? "add" : meta.direction === "out" ? "subtract" : direction;

  const parsedUnits = Number.parseInt(quantityInput, 10);
  const validUnits = Number.isInteger(parsedUnits) && parsedUnits > 0 ? parsedUnits : 0;
  const signedDelta = effectiveDirection === "add" ? validUnits : -validUnits;
  const projectedStock = variant.stockOnHand + signedDelta;
  const goesNegative = validUnits > 0 && projectedStock < 0;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setFieldErrors({});

    if (validUnits <= 0) {
      setFieldErrors({ quantity: "Enter a whole number greater than 0." });
      return;
    }

    if (projectedStock < 0) {
      setFieldErrors({
        quantity: `Stock cannot go below zero (current stock: ${variant.stockOnHand}).`,
      });
      return;
    }

    setSaving(true);
    const result = await adjustInventoryAction({
      variantId: variant.variantId,
      reason,
      quantity: signedDelta,
      reference: reference.trim() || null,
      note: note.trim() || null,
    });
    setSaving(false);

    if (!result.ok) {
      setError(result.error);
      setFieldErrors(result.fieldErrors ?? {});
      return;
    }

    onSaved();
  }

  return (
    <div
      className="dialog-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) onClose();
      }}
    >
      <section
        className="product-dialog stock-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="stock-dialog-title"
      >
        <div className="dialog-heading">
          <div>
            <div className="section-kicker">
              {initialMode === "restock" ? "RECEIVE INVENTORY" : "STOCK ADJUSTMENT"}
            </div>
            <h2 id="stock-dialog-title">{variant.productName}</h2>
            <p className="stock-dialog-sub">
              {variant.size} · {variant.colour} · SKU <strong>{variant.sku}</strong>
            </p>
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label="Close"
            onClick={onClose}
            disabled={saving}
          >
            <X size={18} />
          </button>
        </div>

        <form className="catalog-form" onSubmit={handleSubmit}>
          {error && (
            <div className="form-alert" role="alert">
              {error}
            </div>
          )}

          <div className="stock-balance-preview">
            <div>
              <span className="stock-preview-label">Current on hand</span>
              <strong>{variant.stockOnHand}</strong>
            </div>
            <div className="stock-preview-arrow">→</div>
            <div>
              <span className="stock-preview-label">After update</span>
              <strong className={goesNegative ? "stock-negative" : ""}>
                {validUnits > 0 ? projectedStock : variant.stockOnHand}
              </strong>
            </div>
            <div className="stock-ledger-note">
              Ledger: {variant.ledgerBalance}
            </div>
          </div>

          <label className="field-group">
            <span>Movement reason</span>
            <select
              value={reason}
              onChange={(event) => {
                const nextReason = event.target.value as InventoryReason;
                setReason(nextReason);
                setError(null);
                setFieldErrors({});
              }}
            >
              {ALL_REASONS.map((item) => (
                <option key={item} value={item}>
                  {INVENTORY_REASON_META[item].label}
                </option>
              ))}
            </select>
            <small className="editor-hint">{meta.description}</small>
          </label>

          {meta.direction === "either" && (
            <div className="field-group">
              <span>Adjustment direction</span>
              <div className="direction-toggle">
                <button
                  type="button"
                  className={`direction-btn ${direction === "add" ? "direction-btn-active" : ""}`}
                  onClick={() => setDirection("add")}
                >
                  <ArrowUp size={14} /> Add units
                </button>
                <button
                  type="button"
                  className={`direction-btn ${
                    direction === "subtract" ? "direction-btn-subtract" : ""
                  }`}
                  onClick={() => setDirection("subtract")}
                >
                  <ArrowDown size={14} /> Deduct units
                </button>
              </div>
            </div>
          )}

          <div className="form-row">
            <label className="field-group">
              <span>
                Quantity ({effectiveDirection === "add" ? "adding" : "deducting"})
              </span>
              <input
                type="number"
                min={1}
                step={1}
                value={quantityInput}
                onChange={(event) => setQuantityInput(event.target.value)}
                placeholder="e.g. 12"
                required
                autoFocus
              />
              {fieldErrors.quantity && (
                <small className="field-error">{fieldErrors.quantity}</small>
              )}
            </label>

            <label className="field-group">
              <span>Reference (optional)</span>
              <input
                value={reference}
                onChange={(event) => setReference(event.target.value)}
                placeholder="e.g. PO-2026-08 or Cycle count"
                maxLength={100}
              />
              {fieldErrors.reference && (
                <small className="field-error">{fieldErrors.reference}</small>
              )}
            </label>
          </div>

          <label className="field-group">
            <span>
              Note{" "}
              {reason === "ADJUSTMENT" || reason === "DAMAGED"
                ? "(required)"
                : "(optional)"}
            </span>
            <textarea
              rows={2}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Explain the supplier shipment, count discrepancy, or damage…"
              required={reason === "ADJUSTMENT" || reason === "DAMAGED"}
              maxLength={500}
            />
            {fieldErrors.note && <small className="field-error">{fieldErrors.note}</small>}
          </label>

          <div className="dialog-actions">
            <button
              type="button"
              className="secondary-button"
              onClick={onClose}
              disabled={saving}
            >
              Cancel
            </button>
            <button type="submit" className="primary-button" disabled={saving || goesNegative}>
              {saving ? (
                <>
                  <LoaderCircle size={15} className="auth-spinner" /> Recording…
                </>
              ) : effectiveDirection === "add" ? (
                <>
                  <PackagePlus size={15} /> Record +{validUnits || 0} units
                </>
              ) : (
                <>
                  <SlidersHorizontal size={15} /> Record -{validUnits || 0} units
                </>
              )}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
