import type { Metadata } from "next";
import { CartPageView } from "@/features/orders/components/cart-page-view";

export const metadata: Metadata = {
  title: "Shopping Cart",
  description: "Review your selected bedsheets, quantities, and live availability before checkout.",
  robots: { index: false, follow: false },
};

export default function StorefrontCartPage() {
  return <CartPageView />;
}
