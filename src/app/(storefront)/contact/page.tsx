import type { Metadata } from "next";
import { SUPPORT_PLACEHOLDERS } from "@/features/operations/constants";
import { LegalPolicyPage } from "@/features/storefront/components/legal-policy-page";

export const metadata: Metadata = {
  title: "Contact Us",
  description: "Store contact details placeholder (replace before launch).",
  alternates: { canonical: "/contact" },
};

export default function ContactPage() {
  return (
    <LegalPolicyPage
      eyebrow="SUPPORT PLACEHOLDER · CONTACT"
      title="Contact & Support"
      summary="REPLACE BEFORE LAUNCH: Verified owner support email, phone/WhatsApp number, support hours, and studio/returns address."
      sections={[
        {
          heading: "Support Channels (REPLACE BEFORE LAUNCH)",
          body: `Placeholder email: ${SUPPORT_PLACEHOLDERS.supportEmail} · Placeholder phone: ${SUPPORT_PLACEHOLDERS.supportPhone}`,
        },
        {
          heading: "Support Hours & Studio Address (REPLACE BEFORE LAUNCH)",
          body: "Placeholder: Add your official customer support days/hours (IST) and registered studio/returns address.",
        },
      ]}
    />
  );
}
