import { Suspense } from "react";
import type { Metadata } from "next";
import { AdminCustomersView } from "@/features/operations/components/admin-customers-view";
import { requireAdmin } from "@/lib/auth/guards";
import { listCustomersMasked } from "@/server/operations/customers-summary-service";

export const metadata: Metadata = {
  title: "Customers",
  robots: { index: false, follow: false },
};

export default function StoreDeskCustomersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  return (
    <Suspense fallback={<div className="empty-search">Loading customers…</div>}>
      <StoreDeskCustomersContent searchParams={searchParams} />
    </Suspense>
  );
}

async function StoreDeskCustomersContent({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  await requireAdmin();
  const params = await searchParams;
  const q = Array.isArray(params.q) ? params.q[0] : params.q;
  const customers = await listCustomersMasked(q);

  return <AdminCustomersView customers={customers} initialQuery={q ?? ""} />;
}
