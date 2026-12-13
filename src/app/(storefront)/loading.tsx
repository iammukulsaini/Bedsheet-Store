export default function StorefrontLoading() {
  return (
    <div className="shop-container shop-loading-state" role="status" aria-live="polite">
      <div className="shop-skeleton-hero" />
      <div className="shop-product-grid">
        <div className="shop-skeleton-card" />
        <div className="shop-skeleton-card" />
        <div className="shop-skeleton-card" />
        <div className="shop-skeleton-card" />
      </div>
    </div>
  );
}
