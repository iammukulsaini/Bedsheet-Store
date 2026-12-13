import Link from "next/link";
import { STOREFRONT_ROUTES } from "@/lib/routes";

export default function ProductNotFound() {
  return (
    <div className="shop-container">
      <div className="shop-empty-state">
        <div className="eyebrow">
          <span className="eyebrow-line" /> NOT FOUND
        </div>
        <h1>This bedsheet is unavailable.</h1>
        <p>
          It may have moved, been archived, or is still a private draft. Browse our published
          collection instead.
        </p>
        <div className="shop-empty-actions">
          <Link href={STOREFRONT_ROUTES.products} className="primary-button shop-cta-link">
            Browse all bedding
          </Link>
          <Link href={STOREFRONT_ROUTES.home} className="secondary-button shop-cta-link">
            Back to collection home
          </Link>
        </div>
      </div>
    </div>
  );
}
