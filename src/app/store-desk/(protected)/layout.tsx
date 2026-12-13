import { Suspense, type ReactNode } from "react";
import type { Metadata } from "next";
import { AdminShell } from "@/components/layout/admin-shell";
import { requireAdmin } from "@/lib/auth/guards";
import { getAdminShellSummary } from "@/server/catalog/catalog-service";

export const metadata: Metadata = {
  title: {
    default: "Studio Workspace",
    template: "%s | Maison Loom Studio",
  },
  robots: { index: false, follow: false },
};

export default function StoreDeskLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<main className="admin-loading">Opening your studio…</main>}>
      <AuthenticatedStoreDeskLayout>{children}</AuthenticatedStoreDeskLayout>
    </Suspense>
  );
}

async function AuthenticatedStoreDeskLayout({ children }: { children: ReactNode }) {
  const [session, summary] = await Promise.all([requireAdmin(), getAdminShellSummary()]);

  return (
    <AdminShell
      ownerEmail={session.user.email}
      productCount={summary.productCount}
      openOrderCount={summary.openOrderCount}
      storageMode={summary.storageMode}
    >
      {children}
    </AdminShell>
  );
}
