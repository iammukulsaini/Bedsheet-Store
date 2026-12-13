import { Suspense } from "react";
import type { Metadata } from "next";
import { AdminFulfilmentView } from "@/features/shipping/components/admin-fulfilment-view";
import { requireAdmin } from "@/lib/auth/guards";
import { getPhase11FeatureFlags } from "@/lib/feature-flags";
import { getShippingProviderPublicStatus } from "@/server/shipping";
import { listFulfilmentQueue } from "@/server/shipping/fulfilment-service";

export const metadata: Metadata = {
  title: "Fulfilment & Shipping",
  robots: { index: false, follow: false },
};

export default function StoreDeskFulfilmentPage() {
  return (
    <Suspense fallback={<div className="empty-search">Loading fulfilment queue…</div>}>
      <StoreDeskFulfilmentContent />
    </Suspense>
  );
}

async function StoreDeskFulfilmentContent() {
  await requireAdmin();
  const [queue, providerStatus] = await Promise.all([
    listFulfilmentQueue(),
    Promise.resolve(getShippingProviderPublicStatus()),
  ]);
  const flags = getPhase11FeatureFlags();

  return (
    <AdminFulfilmentView
      orders={queue.orders}
      summary={queue.summary}
      providerStatus={providerStatus}
      batchPickingEnabled={flags.batchPickingEnabled}
    />
  );
}
