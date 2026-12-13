import type { Metadata } from "next";
import { LegalPolicyPage } from "@/features/storefront/components/legal-policy-page";

export const metadata: Metadata = {
  title: "Shipping Policy",
  description: "Shipping Policy placeholder (replace before launch).",
  alternates: { canonical: "/shipping-policy" },
};

export default function ShippingPolicyPage() {
  return (
    <LegalPolicyPage
      eyebrow="POLICY PLACEHOLDER · SHIPPING"
      title="Shipping Policy"
      summary="REPLACE BEFORE LAUNCH: Dispatch schedule, serviceable regions, shipping fees, and delivery timelines across India."
      sections={[
        {
          heading: "1. Dispatch & Transit Timelines (REPLACE BEFORE LAUNCH)",
          body: "Placeholder: Specify your confirmed studio dispatch turnaround (e.g., business days), courier partners, and metro vs non-metro India delivery estimates.",
        },
        {
          heading: "2. Shipping Fees & Serviceable PIN Codes (REPLACE BEFORE LAUNCH)",
          body: "Placeholder: Insert final shipping fee rules, any free-shipping threshold, and any PIN-code exclusions.",
        },
      ]}
    />
  );
}
