import { Suspense } from "react";
import type { Metadata } from "next";
import { AdminOperationsView } from "@/features/operations/components/admin-operations-view";
import { requireAdmin } from "@/lib/auth/guards";
import { getPhase11FeatureFlags } from "@/lib/feature-flags";
import { listNotificationOutbox } from "@/server/notifications/outbox-service";
import { listAuditLogs } from "@/server/operations/audit-service";
import { getOperationsSummaryReport } from "@/server/operations/customers-summary-service";
import { listReturnRequests } from "@/server/operations/returns-service";
import { listCouponsWithMetrics } from "@/server/orders/coupon-service";

export const metadata: Metadata = {
  title: "Operations, Returns & Audit",
  robots: { index: false, follow: false },
};

export default function StoreDeskOperationsPage() {
  return (
    <Suspense fallback={<div className="empty-search">Loading operations console…</div>}>
      <StoreDeskOperationsContent />
    </Suspense>
  );
}

async function StoreDeskOperationsContent() {
  await requireAdmin();
  const [outbox, returnsData, auditLogs, initialReport, coupons] = await Promise.all([
    listNotificationOutbox(),
    listReturnRequests(),
    listAuditLogs(),
    getOperationsSummaryReport(),
    listCouponsWithMetrics(),
  ]);
  const flags = getPhase11FeatureFlags();

  return (
    <AdminOperationsView
      outbox={outbox}
      returnsData={returnsData}
      auditLogs={auditLogs}
      initialReport={initialReport}
      coupons={coupons}
      couponsEnabled={flags.couponsEnabled}
    />
  );
}
