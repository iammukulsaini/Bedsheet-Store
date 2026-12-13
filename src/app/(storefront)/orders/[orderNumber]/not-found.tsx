import Link from "next/link";
import { STOREFRONT_ROUTES } from "@/lib/routes";

export default function OrderReceiptNotFound() {
  return (
    <div className="shop-container">
      <div className="shop-empty-state">
        <div className="eyebrow">
          <span className="eyebrow-line" /> ORDER LINK UNAVAILABLE
        </div>
        <h1>We could not verify this order confirmation link.</h1>
        <p>
          Order confirmation pages require a valid receipt token so customer address and contact
          details stay private.
        </p>
        <div className="shop-empty-actions">
          <Link href={STOREFRONT_ROUTES.home} className="primary-button shop-cta-link">
            Back to collection
          </Link>
        </div>
      </div>
    </div>
  );
}
