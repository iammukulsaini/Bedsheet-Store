"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowLeft, CheckCircle2, LoaderCircle, RefreshCw } from "lucide-react";
import type { OrderStatus, PaymentStatus } from "@/generated/prisma/enums";
import { useCart } from "@/features/orders/components/cart-provider";

interface PhonePeReturnViewProps {
  orderNumber: string;
  receiptToken: string;
}

export function PhonePeReturnView({
  orderNumber,
  receiptToken,
}: PhonePeReturnViewProps) {
  const router = useRouter();
  const { clearCart } = useCart();

  const [checking, setChecking] = useState(true);
  const [statusState, setStatusState] = useState<{
    orderStatus: OrderStatus;
    paymentStatus: PaymentStatus;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const verifyWithServer = useCallback(async () => {
    setChecking(true);
    setError(null);

    try {
      const response = await fetch("/api/shop/payments/phonepe/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderNumber, receiptToken }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        order?: { orderNumber: string; status: OrderStatus; paymentStatus: PaymentStatus };
        error?: string;
      };

      if (!response.ok || !payload.order) {
        setError(
          payload.error ?? "Unable to confirm payment status with PhonePe right now."
        );
        setChecking(false);
        return;
      }

      setStatusState({
        orderStatus: payload.order.status,
        paymentStatus: payload.order.paymentStatus,
      });

      if (payload.order.paymentStatus === "PAID") {
        clearCart();
        router.replace(
          `/orders/${encodeURIComponent(orderNumber)}?token=${encodeURIComponent(receiptToken)}`
        );
        return;
      }

      if (payload.order.paymentStatus === "FAILED") {
        await fetch("/api/shop/payments/cancel", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            orderNumber,
            receiptToken,
            reason: "PhonePe order returned FAILED state",
          }),
        }).catch(() => undefined);
      }

      setChecking(false);
    } catch {
      setError("Network error while verifying your PhonePe payment.");
      setChecking(false);
    }
  }, [clearCart, orderNumber, receiptToken, router]);

  useEffect(() => {
    let cancelled = false;
    async function runInitialCheck() {
      if (cancelled) return;
      await verifyWithServer();
    }
    void runInitialCheck();
    return () => {
      cancelled = true;
    };
  }, [verifyWithServer]);

  async function handleCancelAndReturn() {
    setCancelling(true);
    await fetch("/api/shop/payments/cancel", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        orderNumber,
        receiptToken,
        reason: "Customer cancelled pending PhonePe payment",
      }),
    }).catch(() => undefined);
    router.replace("/checkout");
  }

  return (
    <div className="shop-container">
      <div className="shop-empty-state">
        {checking ? (
          <>
            <div className="empty-view-icon">
              <LoaderCircle size={22} className="auth-spinner" />
            </div>
            <h1>Verifying PhonePe payment…</h1>
            <p>
              Confirming payment status directly with PhonePe servers for order{" "}
              <strong>{orderNumber}</strong>. Please do not close this tab.
            </p>
          </>
        ) : statusState?.paymentStatus === "PAID" ? (
          <>
            <div className="empty-view-icon">
              <CheckCircle2 size={22} />
            </div>
            <h1>Payment confirmed</h1>
            <p>Redirecting you to your order receipt…</p>
          </>
        ) : statusState?.paymentStatus === "FAILED" || error ? (
          <>
            <div className="empty-view-icon">
              <AlertTriangle size={22} />
            </div>
            <h1>Payment was not completed</h1>
            <p>
              {error ??
                "Your PhonePe payment failed or was cancelled. Your cart items are still preserved so you can retry or switch to Cash on Delivery."}
            </p>
            <div className="shop-empty-actions">
              <Link href="/checkout" className="primary-button shop-cta-link">
                <ArrowLeft size={15} /> Return to checkout
              </Link>
              <button
                type="button"
                className="secondary-button"
                onClick={() => void verifyWithServer()}
              >
                <RefreshCw size={14} /> Check status again
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="empty-view-icon">
              <LoaderCircle size={22} />
            </div>
            <h1>Payment confirmation pending</h1>
            <p>
              PhonePe has not marked order <strong>{orderNumber}</strong> as completed yet. Your
              cart remains saved. You can re-check status in a few seconds or cancel this attempt
              and return to checkout.
            </p>
            <div className="shop-empty-actions">
              <button
                type="button"
                className="primary-button"
                onClick={() => void verifyWithServer()}
                disabled={cancelling}
              >
                <RefreshCw size={14} /> Re-check PhonePe status
              </button>
              <button
                type="button"
                className="secondary-button"
                onClick={handleCancelAndReturn}
                disabled={cancelling}
              >
                Cancel attempt &amp; return to checkout
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
