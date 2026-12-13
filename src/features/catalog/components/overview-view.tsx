"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Box,
  ChevronDown,
  CreditCard,
  Package,
  Plus,
  Sparkles,
  Truck,
} from "lucide-react";
import type { ProductStatus } from "@/generated/prisma/enums";
import { updateProductStatusAction } from "@/features/catalog/actions/catalog-actions";
import { ProductEditorModal } from "@/features/catalog/components/product-editor-modal";
import { ProductPreviewModal } from "@/features/catalog/components/product-preview-modal";
import { ProductTable } from "@/features/catalog/components/product-table";
import type { CategoryDTO, ProductDTO } from "@/features/catalog/types";
import { ADMIN_ROUTES } from "@/lib/routes";

interface OverviewViewProps {
  products: ProductDTO[];
  categories: CategoryDTO[];
  storageMode: "s3" | "local";
}

export function OverviewView({
  products,
  categories,
  storageMode,
}: OverviewViewProps) {
  const router = useRouter();
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<ProductDTO | null>(null);
  const [previewProduct, setPreviewProduct] = useState<ProductDTO | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [busyProductId, setBusyProductId] = useState<string | null>(null);

  const stats = useMemo(() => {
    const publishedCount = products.filter((product) => product.status === "ACTIVE").length;
    const draftCount = products.filter((product) => product.status === "DRAFT").length;
    const lowStockVariants = products.reduce(
      (count, product) =>
        count +
        product.variants.filter((variant) => variant.isActive && variant.stockOnHand <= 5).length,
      0
    );
    return { publishedCount, draftCount, lowStockVariants };
  }, [products]);

  async function handleStatusChange(product: ProductDTO, nextStatus: ProductStatus) {
    setStatusError(null);
    setBusyProductId(product.id);
    const result = await updateProductStatusAction(product.id, nextStatus);
    setBusyProductId(null);

    if (!result.ok) {
      setStatusError(result.error);
      return;
    }

    router.refresh();
  }

  return (
    <>
      <div className="welcome-row">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" /> STUDIO OVERVIEW
          </div>
          <h1>
            A softer kind of <em>business.</em>
          </h1>
          <p className="page-intro">
            Catalog items below are saved in PostgreSQL; sales &amp; order figures remain sample placeholders until Phase 6.
          </p>
        </div>
        <button
          type="button"
          className="primary-button"
          onClick={() => {
            setEditingProduct(null);
            setEditorOpen(true);
          }}
        >
          <Plus size={16} /> Add a product
        </button>
      </div>

      <div className="metric-grid">
        <Metric
          label="Published products"
          value={String(stats.publishedCount)}
          change={`${stats.draftCount} drafts`}
          note="Live catalog count"
          icon={Package}
          tone="sage"
          positive
        />
        <Metric
          label="Low-stock variants"
          value={String(stats.lowStockVariants)}
          change="≤ 5 units"
          note="Active variants"
          icon={Box}
          tone="peach"
        />
        <Metric
          label="Sample gross sales"
          value="₹1,84,250"
          change="Demo preview"
          note="Orders launch in Phase 6"
          icon={CreditCard}
          tone="lavender"
          positive
        />
        <Metric
          label="Sample orders"
          value="48"
          change="Demo preview"
          note="Orders launch in Phase 6"
          icon={Truck}
          tone="blue"
        />
      </div>

      <div className="dashboard-grid">
        <section className="panel sales-panel">
          <div className="panel-heading">
            <div>
              <div className="section-kicker">SAMPLE PREVIEW · PHASE 6 WILL WIRE REAL ORDERS</div>
              <h2>Sales overview</h2>
            </div>
            <button className="select-button" type="button">
              Last 7 days <ChevronDown size={14} />
            </button>
          </div>
          <div className="sales-total">
            <strong>₹42,680</strong>
            <span className="trend-label">
              <ArrowUpRight size={14} /> 12.8%
            </span>
            <span className="sales-period">sample preview data</span>
          </div>
          <div className="chart-wrap" aria-label="Sample sales chart">
            <div className="chart-y-labels">
              <span>₹15k</span>
              <span>₹10k</span>
              <span>₹5k</span>
              <span>₹0</span>
            </div>
            <svg
              className="sales-chart"
              viewBox="0 0 700 200"
              preserveAspectRatio="none"
              role="img"
              aria-label="Sample sales curve"
            >
              <defs>
                <linearGradient id="areaFill" x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" stopColor="#8ea58e" stopOpacity=".25" />
                  <stop offset="100%" stopColor="#8ea58e" stopOpacity="0" />
                </linearGradient>
              </defs>
              <path
                d="M0 153 C45 145 55 118 100 127 S157 154 200 116 S260 80 300 101 S352 116 400 83 S463 98 500 67 S560 78 600 46 S655 56 700 22 L700 200 L0 200Z"
                fill="url(#areaFill)"
              />
              <path
                d="M0 153 C45 145 55 118 100 127 S157 154 200 116 S260 80 300 101 S352 116 400 83 S463 98 500 67 S560 78 600 46 S655 56 700 22"
                fill="none"
                stroke="#718b70"
                strokeWidth="3"
                strokeLinecap="round"
              />
              <circle cx="700" cy="22" r="5" fill="#fff" stroke="#718b70" strokeWidth="3" />
            </svg>
            <div className="chart-x-labels">
              <span>Wed</span>
              <span>Thu</span>
              <span>Fri</span>
              <span>Sat</span>
              <span>Sun</span>
              <span>Mon</span>
              <span>Tue</span>
            </div>
          </div>
        </section>

        <section className="panel fulfillment-panel">
          <div className="panel-heading">
            <div>
              <div className="section-kicker">CATALOG CHECKLIST</div>
              <h2>Needs your eye</h2>
            </div>
            <span className="attention-count">{stats.draftCount + stats.lowStockVariants}</span>
          </div>
          <Link href={`${ADMIN_ROUTES.products}?status=DRAFT`} className="attention-item attention-btn">
            <div className="attention-icon attention-warm">
              <Package size={17} />
            </div>
            <div className="attention-copy">
              <strong>{stats.draftCount} draft products</strong>
              <span>Add photos and publish when ready</span>
            </div>
            <ArrowRight size={15} className="muted-icon" />
          </Link>
          <Link href={`${ADMIN_ROUTES.inventory}?filter=LOW_STOCK`} className="attention-item attention-btn">
            <div className="attention-icon attention-cool">
              <Box size={17} />
            </div>
            <div className="attention-copy">
              <strong>{stats.lowStockVariants} low-stock variants</strong>
              <span>Variants with 5 or fewer units remaining</span>
            </div>
            <ArrowRight size={15} className="muted-icon" />
          </Link>
          <div className="fulfillment-note">
            <Sparkles size={14} /> Database-backed catalog is active.
          </div>
        </section>
      </div>

      <section className="panel products-panel">
        <div className="panel-heading">
          <div>
            <div className="section-kicker">THE COLLECTION</div>
            <h2>Recent products</h2>
          </div>
          <Link href={ADMIN_ROUTES.products} className="text-button">
            Manage all products <ArrowRight size={14} />
          </Link>
        </div>

        {statusError && (
          <div className="form-alert table-alert" role="alert">
            {statusError}
          </div>
        )}

        <ProductTable
          products={products.slice(0, 5)}
          busyProductId={busyProductId}
          emptyMessage="No products in your database yet. Click “Add a product” to create your first bedsheet."
          onEdit={(product) => {
            setEditingProduct(product);
            setEditorOpen(true);
          }}
          onPreview={setPreviewProduct}
          onStatusChange={handleStatusChange}
        />
      </section>

      {editorOpen && (
        <ProductEditorModal
          product={editingProduct}
          categories={categories}
          storageMode={storageMode}
          onClose={() => {
            setEditorOpen(false);
            setEditingProduct(null);
          }}
          onSaved={() => {
            setEditorOpen(false);
            setEditingProduct(null);
            router.refresh();
          }}
        />
      )}

      {previewProduct && (
        <ProductPreviewModal
          product={previewProduct}
          onClose={() => setPreviewProduct(null)}
          onEdit={(item) => {
            setEditingProduct(item);
            setEditorOpen(true);
          }}
        />
      )}
    </>
  );
}

function Metric({
  label,
  value,
  change,
  note,
  icon: Icon,
  tone,
  positive = false,
}: {
  label: string;
  value: string;
  change: string;
  note: string;
  icon: typeof CreditCard;
  tone: string;
  positive?: boolean;
}) {
  return (
    <article className="metric-card">
      <div className="metric-top">
        <span className="metric-label">{label}</span>
        <span className={`metric-icon ${tone}`}>
          <Icon size={17} strokeWidth={1.7} />
        </span>
      </div>
      <div className="metric-value">{value}</div>
      <div className="metric-foot">
        {positive ? (
          <span className="metric-change">
            <ArrowUpRight size={13} /> {change}
          </span>
        ) : (
          <span className="metric-neutral">
            <ArrowDownRight size={13} /> {change}
          </span>
        )}
        <span className="metric-note">{note}</span>
      </div>
    </article>
  );
}
