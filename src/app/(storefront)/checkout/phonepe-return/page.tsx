import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PhonePeReturnView } from "@/features/orders/components/phonepe-return-view";

export const metadata: Metadata = {
  title: "Verifying Payment",
  description: "Server-side payment verification for PhonePe checkout.",
  robots: { index: false, follow: false },
};

export default function PhonePeReturnPage({
  searchParams,
}: {
  searchParams: Promise<{ orderNumber?: string | string[]; token?: string | string[] }>;
}) {
  return (
    <Suspense fallback={<div className="shop-container empty-search">Verifying payment…</div>}>
      <PhonePeReturnContent searchParams={searchParams} />
    </Suspense>
  );
}

async function PhonePeReturnContent({
  searchParams,
}: {
  searchParams: Promise<{ orderNumber?: string | string[]; token?: string | string[] }>;
}) {
  const params = await searchParams;
  const orderNumber = Array.isArray(params.orderNumber)
    ? params.orderNumber[0]
    : params.orderNumber;
  const token = Array.isArray(params.token) ? params.token[0] : params.token;

  if (!orderNumber?.trim() || !token?.trim()) {
    notFound();
  }

  return (
    <PhonePeReturnView
      orderNumber={orderNumber.trim()}
      receiptToken={token.trim()}
    />
  );
}
