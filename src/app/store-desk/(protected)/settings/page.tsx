import { Suspense } from "react";
import type { Metadata } from "next";
import { SUPPORT_PLACEHOLDERS } from "@/features/operations/constants";
import { SHIPPING_FULFILMENT_DEFAULTS } from "@/features/shipping/constants";
import { requireAdmin } from "@/lib/auth/guards";
import { getPaymentGatewaysPublicStatus } from "@/server/payments/gateway-registry";
import { getShippingProviderPublicStatus } from "@/server/shipping";

export const metadata: Metadata = {
  title: "Settings",
  robots: { index: false, follow: false },
};

export default function StoreDeskSettingsPage() {
  return (
    <Suspense fallback={<div className="empty-search">Loading studio settings…</div>}>
      <StoreDeskSettingsContent />
    </Suspense>
  );
}

async function StoreDeskSettingsContent() {
  await requireAdmin();
  const paymentStatus = getPaymentGatewaysPublicStatus();
  const shippingStatus = getShippingProviderPublicStatus();

  return (
    <>
      <div className="welcome-row">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" /> STUDIO SETTINGS &amp; PLACEHOLDERS
          </div>
          <h1>
            Storefront &amp; ops <em>configuration.</em>
          </h1>
          <p className="page-intro">
            Review temporary policy defaults and active provider readiness. Secrets always remain server-side in <code>.env</code>.
          </p>
        </div>
      </div>

      <div className="review-box-grid">
        <div className="review-box">
          <div className="section-kicker">CUSTOMER SUPPORT &amp; RETURNS (TEMPORARY)</div>
          <strong>{SUPPORT_PLACEHOLDERS.supportEmail}</strong>
          <p>Phone: {SUPPORT_PLACEHOLDERS.supportPhone}</p>
          <p>{SUPPORT_PLACEHOLDERS.returnPolicyNote}</p>
          <small>{SUPPORT_PLACEHOLDERS.notificationModeNote}</small>
        </div>

        <div className="review-box">
          <div className="section-kicker">PAYMENTS &amp; COD POLICY</div>
          <strong>Mode: {paymentStatus.configuredMode}</strong>
          <p>
            Active online gateways:{" "}
            {paymentStatus.activeProviders.length > 0
              ? paymentStatus.activeProviders.join(", ")
              : "None configured (COD active)"}
          </p>
          <p>{paymentStatus.codPolicy.policyNote}</p>
          <small>
            COD Max: ₹{paymentStatus.codPolicy.maxOrderInr.toLocaleString("en-IN")} (
            {paymentStatus.codPolicy.configuredFromEnv ? "from COD_MAX_ORDER_INR" : "default"})
          </small>
        </div>

        <div className="review-box">
          <div className="section-kicker">FULFILMENT &amp; CARRIER ADAPTER</div>
          <strong>Active provider: {shippingStatus.activeProvider}</strong>
          <p>
            Default parcel: {SHIPPING_FULFILMENT_DEFAULTS.weightKg} kg ·{" "}
            {SHIPPING_FULFILMENT_DEFAULTS.lengthCm}×{SHIPPING_FULFILMENT_DEFAULTS.breadthCm}×
            {SHIPPING_FULFILMENT_DEFAULTS.heightCm} cm
          </p>
          <p>{SHIPPING_FULFILMENT_DEFAULTS.dispatchAddressPlaceholder}</p>
          <small>
            Shiprocket live calls allowed: {shippingStatus.liveCallsAllowed ? "Yes" : "Blocked (safe dev default)"}
          </small>
        </div>
      </div>
    </>
  );
}
