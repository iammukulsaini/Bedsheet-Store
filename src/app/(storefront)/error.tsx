"use client";

import Link from "next/link";
import { RefreshCw } from "lucide-react";
import { STOREFRONT_ROUTES } from "@/lib/routes";

export default function StorefrontError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="shop-container">
      <div className="shop-empty-state" role="alert">
        <div className="eyebrow">
          <span className="eyebrow-line" /> TEMPORARY ISSUE
        </div>
        <h1>We couldn&apos;t load this page right now.</h1>
        <p>Please try again in a moment or return to the collection overview.</p>
        <div className="shop-empty-actions">
          <button type="button" className="primary-button" onClick={reset}>
            <RefreshCw size={15} /> Try again
          </button>
          <Link href={STOREFRONT_ROUTES.home} className="secondary-button">
            Back to collection
          </Link>
        </div>
      </div>
    </div>
  );
}
