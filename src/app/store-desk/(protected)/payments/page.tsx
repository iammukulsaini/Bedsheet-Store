import { Suspense } from "react";
import { AdminPaymentsView } from "@/features/payments/components/admin-payments-view";
import { requireAdmin } from "@/lib/auth/guards";
import { getPaymentGatewaysPublicStatus } from "@/server/payments/gateway-registry";
import { listPaymentsForReconciliation } from "@/server/payments/payment-service";

export default function StoreDeskPaymentsPage() {
  return (
    <Suspense fallback={<div className="empty-search">Loading payment reconciliation…</div>}>
      <StoreDeskPaymentsContent />
    </Suspense>
  );
}

async function StoreDeskPaymentsContent() {
  await requireAdmin();
  const [data, gatewayStatus] = await Promise.all([
    listPaymentsForReconciliation(),
    Promise.resolve(getPaymentGatewaysPublicStatus()),
  ]);

  return (
    <AdminPaymentsView
      payments={data.payments}
      summary={data.summary}
      gatewayStatus={gatewayStatus}
    />
  );
}
