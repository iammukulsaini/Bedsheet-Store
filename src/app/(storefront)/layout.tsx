import { Suspense, type ReactNode } from "react";
import type { Metadata } from "next";
import { CartProvider } from "@/features/orders/components/cart-provider";
import { StorefrontShell } from "@/features/storefront/components/storefront-shell";
import { STOREFRONT_PLACEHOLDERS } from "@/features/storefront/placeholders";
import { STOREFRONT_ROUTES } from "@/lib/routes";
import { listStorefrontCategories } from "@/server/storefront/storefront-service";

export const metadata: Metadata = {
  title: {
    default: `${STOREFRONT_PLACEHOLDERS.brandName} | Cotton & Linen Bedsheets`,
    template: `%s | ${STOREFRONT_PLACEHOLDERS.brandName}`,
  },
  description:
    "Explore breathable cotton sateen, organic cotton, linen blend, and hand block-printed bedsheets tailored for Indian homes.",
  alternates: {
    canonical: STOREFRONT_ROUTES.home,
  },
  openGraph: {
    type: "website",
    locale: "en_IN",
    siteName: STOREFRONT_PLACEHOLDERS.brandName,
    title: `${STOREFRONT_PLACEHOLDERS.brandName} | Cotton & Linen Bedsheets`,
    description:
      "Explore breathable cotton sateen, organic cotton, linen blend, and hand block-printed bedsheets tailored for Indian homes.",
  },
  twitter: {
    card: "summary_large_image",
    title: `${STOREFRONT_PLACEHOLDERS.brandName} | Cotton & Linen Bedsheets`,
    description:
      "Explore breathable cotton sateen, organic cotton, linen blend, and hand block-printed bedsheets tailored for Indian homes.",
  },
};

export default function StorefrontLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<main className="admin-loading">Loading collection…</main>}>
      <StorefrontLayoutContent>{children}</StorefrontLayoutContent>
    </Suspense>
  );
}

async function StorefrontLayoutContent({ children }: { children: ReactNode }) {
  const categories = await listStorefrontCategories();
  return (
    <CartProvider>
      <StorefrontShell categories={categories}>{children}</StorefrontShell>
    </CartProvider>
  );
}
