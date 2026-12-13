import { Suspense } from "react";
import { ProductsView } from "@/features/catalog/components/products-view";
import { requireAdmin } from "@/lib/auth/guards";
import { listAdminCatalog } from "@/server/catalog/catalog-service";

export default function StoreDeskProductsPage() {
  return (
    <Suspense fallback={<div className="empty-search">Loading catalog…</div>}>
      <StoreDeskProductsContent />
    </Suspense>
  );
}

async function StoreDeskProductsContent() {
  await requireAdmin();
  const catalog = await listAdminCatalog();

  return (
    <ProductsView
      products={catalog.products}
      categories={catalog.categories}
      storageMode={catalog.storageMode}
    />
  );
}
