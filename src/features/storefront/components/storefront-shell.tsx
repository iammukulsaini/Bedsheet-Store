"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Flower2, Menu, Search, ShoppingBag, Sparkles, X } from "lucide-react";
import { useCart } from "@/features/orders/components/cart-provider";
import { STOREFRONT_PLACEHOLDERS } from "@/features/storefront/placeholders";
import type { StorefrontCategoryDTO } from "@/features/storefront/types";
import { STOREFRONT_ROUTES } from "@/lib/routes";

interface StorefrontShellProps {
  categories: StorefrontCategoryDTO[];
  children: ReactNode;
}

export function StorefrontShell({ categories, children }: StorefrontShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { totalCount } = useCart();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchValue, setSearchValue] = useState("");

  useEffect(() => {
    if (!mobileMenuOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMobileMenuOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileMenuOpen]);

  function handleSearchSubmit(event: FormEvent) {
    event.preventDefault();
    const q = searchValue.trim();
    setMobileMenuOpen(false);
    router.push(
      q ? `${STOREFRONT_ROUTES.products}?q=${encodeURIComponent(q)}` : STOREFRONT_ROUTES.products
    );
  }

  return (
    <div className="shop-shell">
      <div className="shop-announcement" role="note">
        <Sparkles size={13} aria-hidden="true" />
        <span>{STOREFRONT_PLACEHOLDERS.brandNotice}</span>
      </div>

      <header className="shop-header">
        <div className="shop-header-inner">
          <button
            type="button"
            className="icon-button shop-menu-btn"
            aria-label="Open store navigation"
            aria-expanded={mobileMenuOpen}
            aria-controls="shop-mobile-nav"
            onClick={() => setMobileMenuOpen(true)}
          >
            <Menu size={20} />
          </button>

          <Link href={STOREFRONT_ROUTES.home} className="shop-brand">
            <span className="shop-brand-mark" aria-hidden="true">
              <Flower2 size={19} strokeWidth={1.5} />
            </span>
            <span>
              <strong>{STOREFRONT_PLACEHOLDERS.brandName}</strong>
              <small>BEDDING STUDIO · INDIA (PREVIEW)</small>
            </span>
          </Link>

          <nav className="shop-desktop-nav" aria-label="Storefront navigation">
            <Link
              href={STOREFRONT_ROUTES.home}
              className={`shop-nav-link ${
                pathname === STOREFRONT_ROUTES.home ? "shop-nav-link-active" : ""
              }`}
            >
              Collection
            </Link>
            <Link
              href={STOREFRONT_ROUTES.products}
              className={`shop-nav-link ${
                pathname.startsWith(STOREFRONT_ROUTES.products) ? "shop-nav-link-active" : ""
              }`}
            >
              All Bedding
            </Link>
            {categories.slice(0, 3).map((category) => (
              <Link
                key={category.id}
                href={`${STOREFRONT_ROUTES.products}?category=${encodeURIComponent(category.slug)}`}
                className="shop-nav-link"
              >
                {category.name}
              </Link>
            ))}
            <Link
              href={STOREFRONT_ROUTES.trackOrder}
              className={`shop-nav-link ${
                pathname.startsWith(STOREFRONT_ROUTES.trackOrder) ? "shop-nav-link-active" : ""
              }`}
            >
              Track Order
            </Link>
          </nav>

          <form className="shop-header-search" onSubmit={handleSearchSubmit} role="search">
            <Search size={15} aria-hidden="true" />
            <input
              type="search"
              value={searchValue}
              onChange={(event) => setSearchValue(event.target.value)}
              placeholder="Search sheets, weaves, sizes…"
              aria-label="Search bedsheets"
            />
          </form>

          <Link
            href={STOREFRONT_ROUTES.cart}
            className="shop-cart-link"
            aria-label={`Shopping cart (${totalCount} items)`}
          >
            <ShoppingBag size={16} aria-hidden="true" />
            <span className="shop-cart-label">Cart</span>
            <span className="shop-cart-badge">{totalCount}</span>
          </Link>
        </div>
      </header>

      {mobileMenuOpen && (
        <div className="shop-mobile-backdrop" onClick={() => setMobileMenuOpen(false)}>
          <nav
            id="shop-mobile-nav"
            className="shop-mobile-drawer"
            aria-label="Mobile storefront navigation"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="shop-mobile-drawer-head">
              <strong>{STOREFRONT_PLACEHOLDERS.brandName}</strong>
              <button
                type="button"
                className="icon-button"
                aria-label="Close navigation"
                onClick={() => setMobileMenuOpen(false)}
              >
                <X size={18} />
              </button>
            </div>

            <form className="shop-mobile-search" onSubmit={handleSearchSubmit} role="search">
              <Search size={15} aria-hidden="true" />
              <input
                type="search"
                value={searchValue}
                onChange={(event) => setSearchValue(event.target.value)}
                placeholder="Search bedsheets…"
                aria-label="Search bedsheets"
              />
            </form>

            <div className="shop-mobile-links">
              <Link href={STOREFRONT_ROUTES.home} onClick={() => setMobileMenuOpen(false)}>
                Collection Home
              </Link>
              <Link href={STOREFRONT_ROUTES.products} onClick={() => setMobileMenuOpen(false)}>
                All Bedding
              </Link>
              <Link href={STOREFRONT_ROUTES.cart} onClick={() => setMobileMenuOpen(false)}>
                Cart ({totalCount})
              </Link>
              <Link href={STOREFRONT_ROUTES.trackOrder} onClick={() => setMobileMenuOpen(false)}>
                Track Order
              </Link>
              {categories.map((category) => (
                <Link
                  key={category.id}
                  href={`${STOREFRONT_ROUTES.products}?category=${encodeURIComponent(category.slug)}`}
                  onClick={() => setMobileMenuOpen(false)}
                >
                  {category.name} ({category.productCount})
                </Link>
              ))}
            </div>
          </nav>
        </div>
      )}

      <main className="shop-main">{children}</main>

      <footer className="shop-footer">
        <div className="shop-footer-inner">
          <div>
            <div className="shop-footer-brand">{STOREFRONT_PLACEHOLDERS.brandName} (Preview)</div>
            <p className="shop-footer-copy">{STOREFRONT_PLACEHOLDERS.tagline}</p>
            <p className="shop-footer-note">{STOREFRONT_PLACEHOLDERS.brandNotice}</p>
          </div>
          <div>
            <h3>Delivery &amp; Policies</h3>
            <p>{STOREFRONT_PLACEHOLDERS.deliveryPromise}</p>
            <div className="shop-footer-links">
              <Link href={STOREFRONT_ROUTES.trackOrder} className="shop-footer-admin-link">
                Track order →
              </Link>
              <Link href={STOREFRONT_ROUTES.shippingPolicy} className="shop-footer-admin-link">
                Shipping policy
              </Link>
              <Link href={STOREFRONT_ROUTES.returnsPolicy} className="shop-footer-admin-link">
                Returns &amp; refunds
              </Link>
            </div>
          </div>
          <div>
            <h3>Contact &amp; Legal</h3>
            <p>{STOREFRONT_PLACEHOLDERS.contactNote}</p>
            <div className="shop-footer-links">
              <Link href={STOREFRONT_ROUTES.contact} className="shop-footer-admin-link">
                Contact us
              </Link>
              <Link href={STOREFRONT_ROUTES.privacy} className="shop-footer-admin-link">
                Privacy policy
              </Link>
              <Link href={STOREFRONT_ROUTES.terms} className="shop-footer-admin-link">
                Terms of service
              </Link>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
