"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowRight,
  ArrowUpRight,
  Bell,
  Box,
  ChevronDown,
  CircleHelp,
  ClipboardList,
  CreditCard,
  Flower2,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Settings2,
  ShoppingBag,
  Sparkles,
  Truck,
  Users,
  X,
} from "lucide-react";
import { SignOutButton } from "@/features/auth/components/sign-out-button";
import { ADMIN_BASE_PATH, ADMIN_ROUTES, STOREFRONT_ROUTES } from "@/lib/routes";

interface AdminShellProps {
  ownerEmail: string;
  productCount: number;
  openOrderCount: number;
  storageMode: "s3" | "local";
  children: ReactNode;
}

const navigation = [
  { label: "Overview", href: ADMIN_ROUTES.overview, icon: LayoutDashboard },
  { label: "Products", href: ADMIN_ROUTES.products, icon: Package },
  { label: "Orders", href: ADMIN_ROUTES.orders, icon: ShoppingBag },
  { label: "Fulfilment", href: ADMIN_ROUTES.fulfilment, icon: Truck },
  { label: "Payments", href: ADMIN_ROUTES.payments, icon: CreditCard },
  { label: "Inventory", href: ADMIN_ROUTES.inventory, icon: Box },
  { label: "Customers", href: ADMIN_ROUTES.customers, icon: Users },
  { label: "Operations", href: ADMIN_ROUTES.operations, icon: ClipboardList },
] as const;

const routeTitles: { href: string; label: string }[] = [
  { href: ADMIN_ROUTES.products, label: "Products" },
  { href: ADMIN_ROUTES.orders, label: "Orders" },
  { href: ADMIN_ROUTES.fulfilment, label: "Fulfilment" },
  { href: ADMIN_ROUTES.payments, label: "Payments" },
  { href: ADMIN_ROUTES.inventory, label: "Inventory" },
  { href: ADMIN_ROUTES.customers, label: "Customers" },
  { href: ADMIN_ROUTES.operations, label: "Operations" },
  { href: ADMIN_ROUTES.settings, label: "Settings" },
  { href: ADMIN_ROUTES.overview, label: "Overview" },
];

function getActiveLabel(pathname: string): string {
  const match = routeTitles.find((item) =>
    item.href === ADMIN_BASE_PATH ? pathname === ADMIN_BASE_PATH : pathname.startsWith(item.href)
  );
  return match?.label ?? "Overview";
}

export function AdminShell({
  ownerEmail,
  productCount,
  openOrderCount,
  storageMode,
  children,
}: AdminShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const activeLabel = getActiveLabel(pathname);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (pathname.startsWith(ADMIN_ROUTES.products)) {
          const searchInput = document.getElementById("catalog-search-input");
          if (searchInput instanceof HTMLInputElement) {
            searchInput.focus();
          }
        } else {
          router.push(`${ADMIN_ROUTES.products}?focus=search`);
        }
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [pathname, router]);

  function isActive(href: string): boolean {
    return href === ADMIN_BASE_PATH ? pathname === ADMIN_BASE_PATH : pathname.startsWith(href);
  }

  return (
    <div className="admin-shell">
      {mobileMenuOpen && (
        <button
          className="mobile-scrim"
          aria-label="Close menu"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      <aside className={`sidebar ${mobileMenuOpen ? "sidebar-open" : ""}`}>
        <div className="brand-lockup">
          <div className="brand-mark">
            <Flower2 size={20} strokeWidth={1.5} />
          </div>
          <div>
            <div className="brand-name">Maison Loom</div>
            <div className="brand-caption">BED &amp; BATH STUDIO</div>
          </div>
          <button
            className="icon-button sidebar-close"
            aria-label="Close menu"
            onClick={() => setMobileMenuOpen(false)}
          >
            <X size={18} />
          </button>
        </div>

        <Link
          href={ADMIN_ROUTES.overview}
          className="store-switcher"
          onClick={() => setMobileMenuOpen(false)}
        >
          <span className="store-avatar">M</span>
          <span className="store-copy">
            <strong>Maison Loom</strong>
            <small>Online store</small>
          </span>
          <ChevronDown size={15} className="muted-icon" />
        </Link>

        <div className="nav-label">WORKSPACE</div>
        <nav className="primary-nav" aria-label="Admin navigation">
          {navigation.map(({ label, href, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              className={`nav-item ${isActive(href) ? "nav-item-active" : ""}`}
              onClick={() => setMobileMenuOpen(false)}
            >
              <Icon size={17} strokeWidth={1.8} />
              <span>{label}</span>
              {label === "Products" && <span className="nav-count">{productCount}</span>}
              {label === "Orders" && openOrderCount > 0 && (
                <span className="nav-count">{openOrderCount}</span>
              )}
            </Link>
          ))}
        </nav>

        <div className="nav-label nav-label-lower">PREFERENCES</div>
        <Link
          href={ADMIN_ROUTES.settings}
          className={`nav-item ${isActive(ADMIN_ROUTES.settings) ? "nav-item-active" : ""}`}
          onClick={() => setMobileMenuOpen(false)}
        >
          <Settings2 size={17} strokeWidth={1.8} />
          <span>Settings</span>
        </Link>

        <div className="sidebar-bottom">
          <div className="upgrade-card">
            <div className="upgrade-icon">
              <Sparkles size={16} />
            </div>
            <strong>Made for considered living.</strong>
            <p>Your catalog is now backed by PostgreSQL.</p>
            <Link href={ADMIN_ROUTES.products} onClick={() => setMobileMenuOpen(false)}>
              Open catalog <ArrowRight size={13} />
            </Link>
          </div>
          <div className="profile-button">
            <span className="profile-avatar">{ownerEmail.slice(0, 1).toUpperCase()}</span>
            <span className="profile-copy">
              <strong>{ownerEmail.split("@")[0]}</strong>
              <small>Store owner</small>
            </span>
            <LogOut size={16} className="muted-icon" />
          </div>
          <SignOutButton />
        </div>
      </aside>

      <main className="main-panel">
        <header className="topbar">
          <button
            className="icon-button mobile-menu-button"
            aria-label="Open menu"
            onClick={() => setMobileMenuOpen(true)}
          >
            <Menu size={20} />
          </button>
          <div className="breadcrumb">
            <span>Maison Loom</span>
            <span className="breadcrumb-slash">/</span>
            <strong>{activeLabel}</strong>
          </div>
          <div className="topbar-actions">
            <div className="preview-pill">
              <span className="preview-dot" />{" "}
              {storageMode === "s3" ? "S3 / R2 MEDIA" : "LOCAL DEV MEDIA"}
            </div>
            <button className="icon-button help-button" aria-label="Help" type="button">
              <CircleHelp size={18} />
            </button>
            <button
              className="icon-button notification-button"
              aria-label="Notifications"
              type="button"
            >
              <Bell size={18} />
              <span />
            </button>
            <span className="topbar-divider" />
            <Link href={STOREFRONT_ROUTES.home} className="storefront-link">
              View storefront <ArrowUpRight size={14} />
            </Link>
          </div>
        </header>

        <div className="page-content">
          {children}
          <footer className="page-footer">
            <span>Thoughtfully made for Maison Loom</span>
            <span>Phase 3A · Route-backed admin workspace</span>
          </footer>
        </div>
      </main>
    </div>
  );
}
