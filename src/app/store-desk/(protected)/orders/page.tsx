import { Suspense } from "react";
import { AdminOrdersView } from "@/features/orders/components/admin-orders-view";
import { requireAdmin } from "@/lib/auth/guards";
import { listAdminOrders } from "@/server/orders/order-service";

export default function StoreDeskOrdersPage() {
  return (
    <Suspense fallback={<div className="empty-search">Loading orders…</div>}>
      <StoreDeskOrdersContent />
    </Suspense>
  );
}

async function StoreDeskOrdersContent() {
  await requireAdmin();
  const data = await listAdminOrders();
  return <AdminOrdersView orders={data.orders} summary={data.summary} />;
}
