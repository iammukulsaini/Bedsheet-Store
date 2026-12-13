import type { Metadata } from "next";
import { LegalPolicyPage } from "@/features/storefront/components/legal-policy-page";

export const metadata: Metadata = {
  title: "Terms of Service",
  description: "Terms of Service placeholder (replace before launch).",
  alternates: { canonical: "/terms" },
};

export default function TermsPage() {
  return (
    <LegalPolicyPage
      eyebrow="LEGAL PLACEHOLDER · TERMS"
      title="Terms of Service"
      summary="REPLACE BEFORE LAUNCH: Storefront terms governing orders, pricing currency (INR), availability, and dispute jurisdiction."
      sections={[
        {
          heading: "1. Orders & Acceptance (REPLACE BEFORE LAUNCH)",
          body: "Placeholder: Explain that product availability, prices in INR, and order totals are verified on the server at checkout; orders may be cancelled prior to dispatch with full stock/payment reconciliation.",
        },
        {
          heading: "2. Cash on Delivery & Online Payments (REPLACE BEFORE LAUNCH)",
          body: "Placeholder: Insert final owner-approved terms for prepaid UPI/card orders and Cash on Delivery limits.",
        },
        {
          heading: "3. Governing Law & Jurisdiction (REPLACE BEFORE LAUNCH)",
          body: "Placeholder: Specify registered Indian business entity name, GST details (as confirmed by your accountant), and jurisdiction.",
        },
      ]}
    />
  );
}
