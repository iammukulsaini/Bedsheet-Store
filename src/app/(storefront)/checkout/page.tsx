import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { CheckoutPageView } from "@/features/orders/components/checkout-page-view";
import { getPhase11FeatureFlags } from "@/lib/feature-flags";
import { getPaymentGatewaysPublicStatus } from "@/server/payments/gateway-registry";

export const metadata: Metadata = {
  title: "Guest Checkout",
  description:
    "Enter your Indian delivery address, review server-calculated totals, and place your order.",
  robots: { index: false, follow: false },
};

export default function StorefrontCheckoutPage() {
  return (
    <Suspense fallback={<div className="shop-container empty-search">Loading checkout…</div>}>
      <StorefrontCheckoutContent />
    </Suspense>
  );
}

async function StorefrontCheckoutContent() {
  await connection();
  const gatewayStatus = getPaymentGatewaysPublicStatus();
  const flags = getPhase11FeatureFlags();
  return <CheckoutPageView gatewayStatus={gatewayStatus} couponsEnabled={flags.couponsEnabled} />;
}
