import type { Metadata } from "next";
import { LegalPolicyPage } from "@/features/storefront/components/legal-policy-page";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: "Privacy Policy placeholder (replace before launch).",
  alternates: { canonical: "/privacy" },
};

export default function PrivacyPolicyPage() {
  return (
    <LegalPolicyPage
      eyebrow="LEGAL PLACEHOLDER · PRIVACY"
      title="Privacy Policy"
      summary="REPLACE BEFORE LAUNCH: Owner-approved privacy notice explaining how checkout contact details, cookies, and order records are handled."
      sections={[
        {
          heading: "1. Information Collected (REPLACE BEFORE LAUNCH)",
          body: "Placeholder: Describe what customer name, delivery address, mobile number, and optional email address are collected strictly to process and deliver guest orders.",
        },
        {
          heading: "2. Payment & Cookies (REPLACE BEFORE LAUNCH)",
          body: "Placeholder: Note that online payments are processed via third-party payment gateways and card/UPI credentials are never stored on store servers; local cart storage persists your shopping bag.",
        },
        {
          heading: "3. Data Contact & Deletion Requests (REPLACE BEFORE LAUNCH)",
          body: "Placeholder: Add final registered business entity name, grievance officer name, and verified support email/phone for customer data requests.",
        },
      ]}
    />
  );
}
