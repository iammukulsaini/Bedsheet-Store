import { Suspense } from "react";
import { OverviewView } from "@/features/catalog/components/overview-view";
import { requireAdmin } from "@/lib/auth/guards";
import { listAdminCatalog } from "@/server/catalog/catalog-service";

export default function StoreDeskOverviewPage() {
  return (
    <Suspense fallback={<div className="empty-search">Loading overview…</div>}>
      <StoreDeskOverviewContent />
    </Suspense>
  );
}

async function StoreDeskOverviewContent() {
  await requireAdmin();
  const catalog = await listAdminCatalog();

  return (
    <OverviewView
      products={catalog.products}
      categories={catalog.categories}
      storageMode={catalog.storageMode}
    />
  );
}
