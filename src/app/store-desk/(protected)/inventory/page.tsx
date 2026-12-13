import { Suspense } from "react";
import { InventoryView } from "@/features/inventory/components/inventory-view";
import { requireAdmin } from "@/lib/auth/guards";
import { getInventoryDashboardData } from "@/server/inventory/inventory-service";

export default function StoreDeskInventoryPage() {
  return (
    <Suspense fallback={<div className="empty-search">Loading inventory…</div>}>
      <StoreDeskInventoryContent />
    </Suspense>
  );
}

async function StoreDeskInventoryContent() {
  await requireAdmin();
  const data = await getInventoryDashboardData();
  return <InventoryView data={data} />;
}
