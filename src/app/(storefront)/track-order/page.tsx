import { Suspense } from "react";
import type { Metadata } from "next";
import { TrackOrderView } from "@/features/orders/components/track-order-view";
import { getPhase11FeatureFlags } from "@/lib/feature-flags";
import { STOREFRONT_ROUTES } from "@/lib/routes";

export const metadata: Metadata = {
  title: "Track Order",
  description:
    "Check the live status of your guest bedsheet order using your order number and checkout mobile number.",
  alternates: {
    canonical: STOREFRONT_ROUTES.trackOrder,
  },
};

export default function TrackOrderPage({
  searchParams,
}: {
  searchParams: Promise<{ order?: string | string[] }>;
}) {
  return (
    <Suspense fallback={<div className="shop-container empty-search">Loading order tracker…</div>}>
      <TrackOrderContent searchParams={searchParams} />
    </Suspense>
  );
}

async function TrackOrderContent({
  searchParams,
}: {
  searchParams: Promise<{ order?: string | string[] }>;
}) {
  const params = await searchParams;
  const raw = Array.isArray(params.order) ? params.order[0] : params.order;
  const flags = getPhase11FeatureFlags();
  return (
    <TrackOrderView
      initialOrderNumber={raw?.trim().toUpperCase() ?? ""}
      quickReorderEnabled={flags.quickReorderEnabled}
    />
  );
}
