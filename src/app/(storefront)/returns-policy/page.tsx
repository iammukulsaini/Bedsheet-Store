import type { Metadata } from "next";
import { LegalPolicyPage } from "@/features/storefront/components/legal-policy-page";

export const metadata: Metadata = {
  title: "Returns & Refunds Policy",
  description: "Returns and Refunds Policy placeholder (replace before launch).",
  alternates: { canonical: "/returns-policy" },
};

export default function ReturnsPolicyPage() {
  return (
    <LegalPolicyPage
      eyebrow="POLICY PLACEHOLDER · RETURNS"
      title="Returns & Refunds Policy"
      summary="REPLACE BEFORE LAUNCH: Final return/exchange window, condition checks, pickup rules, and refund timelines."
      sections={[
        {
          heading: "1. Eligibility Window (REPLACE BEFORE LAUNCH)",
          body: "Placeholder: Confirm your final return/exchange window (currently configured with a temporary 7-day post-delivery placeholder on Track Order) and unused/unwashed packaging conditions.",
        },
        {
          heading: "2. Exchanges vs Refunds (REPLACE BEFORE LAUNCH)",
          body: "Placeholder: Confirm whether exchanges, prepaid gateway refunds, and manual COD bank/UPI payouts incur any reverse-pickup deductions.",
        },
        {
          heading: "3. How to Submit a Request (REPLACE BEFORE LAUNCH)",
          body: "Placeholder: Customers can submit return or exchange requests via Track Order using their order number and checkout mobile number, or contact store support.",
        },
      ]}
    />
  );
}
