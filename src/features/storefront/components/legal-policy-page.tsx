import Link from "next/link";
import { AlertTriangle, ArrowLeft } from "lucide-react";
import { STOREFRONT_ROUTES } from "@/lib/routes";

export interface PolicySection {
  heading: string;
  body: string;
}

export function LegalPolicyPage({
  eyebrow,
  title,
  summary,
  sections,
}: {
  eyebrow: string;
  title: string;
  summary: string;
  sections: readonly PolicySection[];
}) {
  return (
    <div className="shop-container">
      <section className="panel receipt-panel">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" /> {eyebrow}
          </div>
          <h1>{title}</h1>
          <p className="page-intro">{summary}</p>
        </div>

        <div className="gateway-status-banner gateway-status-pending" role="note">
          <AlertTriangle size={16} aria-hidden="true" />
          <span>
            <strong>REPLACE BEFORE LAUNCH:</strong> This page is a temporary template placeholder.
            Insert final business-approved and legal-reviewed copy before public launch.
          </span>
        </div>

        <div className="review-items-list">
          {sections.map((section) => (
            <div key={section.heading} className="review-box">
              <strong>{section.heading}</strong>
              <p>{section.body}</p>
            </div>
          ))}
        </div>

        <div className="shop-empty-actions">
          <Link href={STOREFRONT_ROUTES.home} className="secondary-button shop-cta-link">
            <ArrowLeft size={14} /> Back to collection
          </Link>
        </div>
      </section>
    </div>
  );
}
