"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  LoaderCircle,
  LockKeyhole,
  ShoppingBag,
} from "lucide-react";
import type { PaymentMethod } from "@/generated/prisma/enums";
import {
  CHECKOUT_PLACEHOLDERS,
  INDIAN_STATES_AND_UTS,
  PAYMENT_METHOD_LABELS,
  validateDeliveryPincode,
} from "@/features/orders/constants";
import { useCart } from "@/features/orders/components/cart-provider";
import { normalizeIndianPhone } from "@/features/orders/schemas/checkout";
import type { OrderDTO, ServerCartSummary } from "@/features/orders/types";
import type {
  OnlineGatewayProvider,
  PaymentGatewayPublicStatus,
} from "@/features/payments/types";
import { formatInr } from "@/lib/money";

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => {
      open: () => void;
      on: (event: string, handler: (response: { error?: { description?: string } }) => void) => void;
    };
  }
}

function newIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `chk-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

function loadRazorpayScript(): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  if (window.Razorpay) return Promise.resolve(true);

  return new Promise((resolve) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

export function CheckoutPageView({
  gatewayStatus,
  couponsEnabled = true,
}: {
  gatewayStatus: PaymentGatewayPublicStatus;
  couponsEnabled?: boolean;
}) {
  const router = useRouter();
  const { items, clearCart } = useCart();

  const [summary, setSummary] = useState<ServerCartSummary | null>(null);
  const [loadingCart, setLoadingCart] = useState(true);
  const [cartError, setCartError] = useState<string | null>(null);
  const [couponInput, setCouponInput] = useState("");
  const [activeCouponCode, setActiveCouponCode] = useState("");

  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [addressLine1, setAddressLine1] = useState("");
  const [addressLine2, setAddressLine2] = useState("");
  const [shippingCity, setShippingCity] = useState("");
  const [shippingState, setShippingState] = useState<string>(INDIAN_STATES_AND_UTS[13]);
  const [shippingPostalCode, setShippingPostalCode] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("CASH_ON_DELIVERY");
  const [gatewayProvider, setGatewayProvider] = useState<OnlineGatewayProvider | undefined>(
    gatewayStatus.defaultProvider ?? undefined
  );
  const [note, setNote] = useState("");

  const [step, setStep] = useState<"details" | "review">("details");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const idempotencyKeyRef = useRef<string>("");

  useEffect(() => {
    idempotencyKeyRef.current = newIdempotencyKey();
  }, [items]);

  useEffect(() => {
    let cancelled = false;

    async function hydrate() {
      if (items.length === 0) {
        setSummary(null);
        setLoadingCart(false);
        return;
      }

      setLoadingCart(true);
      setCartError(null);
      try {
        const res = await fetch("/api/shop/cart", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            items,
            ...(couponsEnabled && activeCouponCode ? { couponCode: activeCouponCode } : {}),
          }),
        });
        const data = (await res.json()) as ServerCartSummary & { error?: string };
        if (cancelled) return;
        if (!res.ok) {
          setCartError(data.error ?? "Could not recalculate your cart on the server.");
          setLoadingCart(false);
          return;
        }
        setSummary(data);
        setLoadingCart(false);
      } catch {
        if (!cancelled) {
          setCartError("Network error while verifying prices and stock.");
          setLoadingCart(false);
        }
      }
    }

    void hydrate();
    return () => {
      cancelled = true;
    };
  }, [items, activeCouponCode, couponsEnabled]);

  const { codPolicy } = gatewayStatus;
  const codDisabledByConfig = codPolicy.maxOrderInr <= 0;
  const codExceedsLimit =
    codDisabledByConfig || (summary ? summary.total > codPolicy.maxOrderInr : false);

  function validateFormDetails(): boolean {
    const errors: Record<string, string> = {};
    if (customerName.trim().length < 2) {
      errors.customerName = "Enter recipient full name.";
    }
    const normalizedPhone = normalizeIndianPhone(customerPhone);
    if (!/^[6-9]\d{9}$/.test(normalizedPhone)) {
      errors.customerPhone = "Enter a valid 10-digit Indian mobile number.";
    }
    if (customerEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail.trim())) {
      errors.customerEmail = "Enter a valid email address.";
    }
    if (addressLine1.trim().length < 5) {
      errors.addressLine1 = "Enter house/flat number, building, and street.";
    }
    if (shippingCity.trim().length < 2) {
      errors.shippingCity = "Enter your city or town.";
    }
    const pinCheck = validateDeliveryPincode(shippingPostalCode);
    if (!pinCheck.valid) {
      errors.shippingPostalCode = pinCheck.reason ?? "Enter a valid 6-digit Indian PIN code.";
    }

    if (paymentMethod !== "CASH_ON_DELIVERY" && !gatewayStatus.configured) {
      errors.paymentMethod =
        "Online / UPI gateway is not configured yet. Please select Cash on Delivery.";
    }

    if (paymentMethod === "CASH_ON_DELIVERY" && codExceedsLimit) {
      errors.paymentMethod = codDisabledByConfig
        ? "Cash on Delivery is currently disabled. Please choose online payment."
        : `Cash on Delivery is available up to ₹${codPolicy.maxOrderInr.toLocaleString("en-IN")}.`;
    }

    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      setSubmitError("Please fix the highlighted details before reviewing your order.");
      return false;
    }

    setSubmitError(null);
    return true;
  }

  function handleContinueToReview(event: FormEvent) {
    event.preventDefault();
    if (!validateFormDetails()) return;
    idempotencyKeyRef.current = newIdempotencyKey();
    setStep("review");
  }

  async function releaseFailedOnlineAttempt(
    orderNumber: string,
    receiptToken: string,
    reason: string
  ) {
    await fetch("/api/shop/payments/cancel", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderNumber, receiptToken, reason }),
    }).catch(() => undefined);
    idempotencyKeyRef.current = newIdempotencyKey();
  }

  async function handlePlaceOrder() {
    if (submitting || !summary || summary.hasIssues) return;
    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = newIdempotencyKey();
    }

    setSubmitting(true);
    setSubmitError(null);
    setFieldErrors({});

    try {
      const response = await fetch("/api/shop/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          idempotencyKey: idempotencyKeyRef.current,
          items,
          customerName: customerName.trim(),
          customerPhone: customerPhone.trim(),
          customerEmail: customerEmail.trim(),
          addressLine1: addressLine1.trim(),
          addressLine2: addressLine2.trim(),
          shippingCity: shippingCity.trim(),
          shippingState,
          shippingPostalCode: shippingPostalCode.trim(),
          paymentMethod,
          gatewayProvider: paymentMethod === "CASH_ON_DELIVERY" ? undefined : gatewayProvider,
          couponCode:
            couponsEnabled && summary.appliedCouponCode ? summary.appliedCouponCode : undefined,
          note: note.trim(),
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        order?: OrderDTO;
        receiptToken?: string;
        error?: string;
        fieldErrors?: Record<string, string>;
      };

      if (!response.ok || !payload.order || !payload.receiptToken) {
        setSubmitError(payload.error ?? "Unable to place order. Please review your details.");
        if (payload.fieldErrors) {
          setFieldErrors(payload.fieldErrors);
          setStep("details");
        }
        setSubmitting(false);
        return;
      }

      const { order, receiptToken } = payload;

      // Cash on Delivery finishes immediately as Unpaid / Awaiting Collection
      if (paymentMethod === "CASH_ON_DELIVERY") {
        clearCart();
        router.replace(
          `/orders/${encodeURIComponent(order.orderNumber)}?token=${encodeURIComponent(receiptToken)}`
        );
        return;
      }

      // Online / UPI: initialize gateway order and verify on server before clearing cart
      const intentRes = await fetch("/api/shop/payments/intent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderNumber: order.orderNumber,
          receiptToken,
          provider: gatewayProvider,
        }),
      });

      const intentData = (await intentRes.json().catch(() => ({}))) as {
        flow?: "redirect" | "razorpay_modal";
        provider?: OnlineGatewayProvider;
        redirectUrl?: string;
        gatewayOrderId?: string;
        amountPaise?: number;
        currency?: string;
        publicKeyId?: string;
        error?: string;
      };

      if (!intentRes.ok || !intentData.gatewayOrderId) {
        await releaseFailedOnlineAttempt(
          order.orderNumber,
          receiptToken,
          "Gateway order initialization failed"
        );
        setSubmitError(
          intentData.error ??
            "Could not start online payment. Your cart has been preserved."
        );
        setSubmitting(false);
        return;
      }

      if (intentData.flow === "redirect" && intentData.redirectUrl) {
        // PhonePe Standard Checkout redirect; cart is cleared only after server status verification
        window.location.assign(intentData.redirectUrl);
        return;
      }

      if (!intentData.publicKeyId) {
        await releaseFailedOnlineAttempt(
          order.orderNumber,
          receiptToken,
          "Missing gateway public key"
        );
        setSubmitError(
          "Could not start online payment. Your cart has been preserved."
        );
        setSubmitting(false);
        return;
      }

      const sdkLoaded = await loadRazorpayScript();
      if (!sdkLoaded || !window.Razorpay) {
        await releaseFailedOnlineAttempt(
          order.orderNumber,
          receiptToken,
          "Razorpay checkout script failed to load"
        );
        setSubmitError(
          "Payment modal could not load. Your cart is preserved—please retry or choose COD."
        );
        setSubmitting(false);
        return;
      }

      let settled = false;
      const razorpay = new window.Razorpay({
        key: intentData.publicKeyId,
        amount: intentData.amountPaise,
        currency: intentData.currency ?? "INR",
        name: "Maison Loom (Preview)",
        description: `Order ${order.orderNumber}`,
        order_id: intentData.gatewayOrderId,
        prefill: {
          name: customerName.trim(),
          contact: normalizeIndianPhone(customerPhone),
          email: customerEmail.trim() || undefined,
        },
        theme: { color: "#667c62" },
        handler: async (rzpResponse: {
          razorpay_order_id?: string;
          razorpay_payment_id?: string;
          razorpay_signature?: string;
        }) => {
          settled = true;
          const verifyRes = await fetch("/api/shop/payments/verify", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              orderNumber: order.orderNumber,
              receiptToken,
              gatewayOrderId: rzpResponse.razorpay_order_id ?? intentData.gatewayOrderId,
              gatewayPaymentId: rzpResponse.razorpay_payment_id ?? "",
              signature: rzpResponse.razorpay_signature ?? "",
            }),
          });

          const verifyPayload = (await verifyRes.json().catch(() => ({}))) as {
            error?: string;
          };

          if (!verifyRes.ok) {
            setSubmitError(
              verifyPayload.error ??
                "Payment verification is still pending. Do not pay twice; check Track Order in a moment."
            );
            setSubmitting(false);
            return;
          }

          clearCart();
          router.replace(
            `/orders/${encodeURIComponent(order.orderNumber)}?token=${encodeURIComponent(receiptToken)}`
          );
        },
        modal: {
          ondismiss: async () => {
            if (settled) return;
            await releaseFailedOnlineAttempt(
              order.orderNumber,
              receiptToken,
              "Customer closed payment modal before completing payment"
            );
            setSubmitError(
              "Payment was cancelled before completion. Your cart items are still saved so you can retry or switch to Cash on Delivery."
            );
            setSubmitting(false);
          },
        },
      });

      razorpay.on("payment.failed", async (failedEvent) => {
        if (settled) return;
        settled = true;
        await releaseFailedOnlineAttempt(
          order.orderNumber,
          receiptToken,
          failedEvent.error?.description ?? "Online payment failed"
        );
        setSubmitError(
          `${failedEvent.error?.description ?? "Payment failed."} Your cart items are still saved—please try again or choose Cash on Delivery.`
        );
        setSubmitting(false);
      });

      razorpay.open();
    } catch {
      setSubmitError(
        "Network error while placing your order. Your cart is preserved—duplicate protection is active."
      );
      setSubmitting(false);
    }
  }

  if (!loadingCart && items.length === 0) {
    return (
      <div className="shop-container">
        <div className="shop-empty-state">
          <div className="empty-view-icon">
            <ShoppingBag size={22} />
          </div>
          <h1>Your cart is empty.</h1>
          <p>Add published bedsheets to your cart before starting guest checkout.</p>
          <div className="shop-empty-actions">
            <Link href="/products" className="primary-button shop-cta-link">
              Browse bedding <ArrowRight size={15} />
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="shop-container">
      <div className="shop-plp-header">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" /> GUEST CHECKOUT · INDIA
          </div>
          <h1>
            {step === "details" ? (
              <>
                Delivery &amp; <em>details.</em>
              </>
            ) : (
              <>
                Review &amp; <em>confirm.</em>
              </>
            )}
          </h1>
          <p className="page-intro">
            Final prices and stock are verified on the server inside a database transaction.
          </p>
        </div>
        <Link href="/cart" className="secondary-button shop-cta-link compact-button">
          <ArrowLeft size={14} /> Edit cart
        </Link>
      </div>

      {cartError && (
        <div className="form-alert" role="alert">
          {cartError}
        </div>
      )}

      {loadingCart && !summary ? (
        <div className="shop-empty-state">Verifying live prices and stock…</div>
      ) : summary ? (
        <div className="cart-layout">
          <div className="cart-items-col">
            {summary.hasIssues && (
              <div className="form-alert" role="alert">
                Some items in your cart are unavailable or exceed current stock.{" "}
                <Link href="/cart">Return to cart</Link> to update them before placing an
                order.
              </div>
            )}

            {submitError && (
              <div className="form-alert" role="alert">
                {submitError}
              </div>
            )}

            {step === "details" ? (
              <form className="panel checkout-form-panel" onSubmit={handleContinueToReview}>
                <h2>1. Contact &amp; shipping address</h2>
                <div className="catalog-form">
                  <div className="form-row">
                    <label className="field-group">
                      <span>Full name</span>
                      <input
                        value={customerName}
                        onChange={(event) => setCustomerName(event.target.value)}
                        autoComplete="name"
                        placeholder="e.g. Ananya Sharma"
                        required
                      />
                      {fieldErrors.customerName && (
                        <small className="field-error">{fieldErrors.customerName}</small>
                      )}
                    </label>

                    <label className="field-group">
                      <span>Indian mobile number</span>
                      <input
                        type="tel"
                        value={customerPhone}
                        onChange={(event) => setCustomerPhone(event.target.value)}
                        autoComplete="tel"
                        placeholder="10-digit mobile (e.g. 9876543210)"
                        required
                      />
                      {fieldErrors.customerPhone && (
                        <small className="field-error">{fieldErrors.customerPhone}</small>
                      )}
                    </label>
                  </div>

                  <label className="field-group">
                    <span>Email address (optional, for future order updates)</span>
                    <input
                      type="email"
                      value={customerEmail}
                      onChange={(event) => setCustomerEmail(event.target.value)}
                      autoComplete="email"
                      placeholder="you@example.com"
                    />
                    {fieldErrors.customerEmail && (
                      <small className="field-error">{fieldErrors.customerEmail}</small>
                    )}
                  </label>

                  <label className="field-group">
                    <span>Address line 1 (Flat / House no., Building, Street)</span>
                    <input
                      value={addressLine1}
                      onChange={(event) => setAddressLine1(event.target.value)}
                      autoComplete="address-line1"
                      placeholder="e.g. Flat 402, Palm Grove Residency, Indiranagar"
                      required
                    />
                    {fieldErrors.addressLine1 && (
                      <small className="field-error">{fieldErrors.addressLine1}</small>
                    )}
                  </label>

                  <label className="field-group">
                    <span>Address line 2 / Landmark (optional)</span>
                    <input
                      value={addressLine2}
                      onChange={(event) => setAddressLine2(event.target.value)}
                      autoComplete="address-line2"
                      placeholder="Near Metro Pillar 45"
                    />
                  </label>

                  <div className="form-row three-col">
                    <label className="field-group">
                      <span>City / Town</span>
                      <input
                        value={shippingCity}
                        onChange={(event) => setShippingCity(event.target.value)}
                        autoComplete="address-level2"
                        placeholder="Bengaluru"
                        required
                      />
                      {fieldErrors.shippingCity && (
                        <small className="field-error">{fieldErrors.shippingCity}</small>
                      )}
                    </label>

                    <label className="field-group">
                      <span>State / Union Territory</span>
                      <select
                        value={shippingState}
                        onChange={(event) => setShippingState(event.target.value)}
                        autoComplete="address-level1"
                      >
                        {INDIAN_STATES_AND_UTS.map((stateName) => (
                          <option key={stateName} value={stateName}>
                            {stateName}
                          </option>
                        ))}
                      </select>
                      {fieldErrors.shippingState && (
                        <small className="field-error">{fieldErrors.shippingState}</small>
                      )}
                    </label>

                    <label className="field-group">
                      <span>6-digit PIN code</span>
                      <input
                        value={shippingPostalCode}
                        onChange={(event) => setShippingPostalCode(event.target.value)}
                        autoComplete="postal-code"
                        inputMode="numeric"
                        maxLength={6}
                        placeholder="560038"
                        required
                      />
                      {fieldErrors.shippingPostalCode && (
                        <small className="field-error">{fieldErrors.shippingPostalCode}</small>
                      )}
                    </label>
                  </div>

                  <div className="field-group">
                    <span>Payment method</span>
                    <div className="payment-method-list">
                      <label
                        className={`payment-method-card ${
                          paymentMethod === "CASH_ON_DELIVERY" ? "payment-method-active" : ""
                        } ${codExceedsLimit ? "payment-method-disabled" : ""}`}
                      >
                        <input
                          type="radio"
                          name="paymentMethod"
                          value="CASH_ON_DELIVERY"
                          disabled={codExceedsLimit}
                          checked={paymentMethod === "CASH_ON_DELIVERY"}
                          onChange={() => setPaymentMethod("CASH_ON_DELIVERY")}
                        />
                        <span>
                          {PAYMENT_METHOD_LABELS.CASH_ON_DELIVERY}
                          {codDisabledByConfig
                            ? " — Disabled by store configuration"
                            : codExceedsLimit
                              ? ` — Unavailable above ₹${codPolicy.maxOrderInr.toLocaleString("en-IN")}`
                              : " — Unpaid / awaiting collection"}
                        </span>
                      </label>

                      {(["UPI", "ONLINE"] as const).map((method) => (
                        <label
                          key={method}
                          className={`payment-method-card ${
                            paymentMethod === method ? "payment-method-active" : ""
                          } ${!gatewayStatus.configured ? "payment-method-disabled" : ""}`}
                        >
                          <input
                            type="radio"
                            name="paymentMethod"
                            value={method}
                            disabled={!gatewayStatus.configured}
                            checked={paymentMethod === method}
                            onChange={() => setPaymentMethod(method)}
                          />
                          <span>
                            {PAYMENT_METHOD_LABELS[method]}
                            {!gatewayStatus.configured
                              ? " (Requires owner gateway keys in .env)"
                              : ""}
                          </span>
                        </label>
                      ))}
                    </div>
                    {paymentMethod !== "CASH_ON_DELIVERY" &&
                      gatewayStatus.activeProviders.length > 1 && (
                        <div className="field-group">
                          <span>Select payment gateway</span>
                          <select
                            value={gatewayProvider ?? ""}
                            onChange={(event) =>
                              setGatewayProvider(event.target.value as OnlineGatewayProvider)
                            }
                          >
                            {gatewayStatus.activeProviders.map((providerId) => (
                              <option key={providerId} value={providerId}>
                                {providerId === "phonepe"
                                  ? `PhonePe Standard Checkout (${gatewayStatus.phonepe.env})`
                                  : "Razorpay Checkout"}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    <small className="editor-hint">{codPolicy.policyNote}</small>
                    {fieldErrors.paymentMethod && (
                      <small className="field-error">{fieldErrors.paymentMethod}</small>
                    )}
                  </div>

                  <label className="field-group">
                    <span>Delivery instructions (optional)</span>
                    <textarea
                      rows={2}
                      value={note}
                      onChange={(event) => setNote(event.target.value)}
                      placeholder="Gate code, preferred delivery window, or gift note…"
                      maxLength={400}
                    />
                  </label>

                  <div className="dialog-actions">
                    <button
                      type="submit"
                      className="primary-button"
                      disabled={summary.hasIssues}
                    >
                      Review order <ArrowRight size={15} />
                    </button>
                  </div>
                </div>
              </form>
            ) : (
              <section className="panel checkout-form-panel">
                <h2>2. Final order review</h2>
                <div className="review-box-grid">
                  <div className="review-box">
                    <div className="section-kicker">DELIVER TO (INDIA)</div>
                    <strong>{customerName}</strong>
                    <p>
                      {addressLine1}
                      {addressLine2 ? `, ${addressLine2}` : ""}
                      <br />
                      {shippingCity}, {shippingState} — {shippingPostalCode}
                    </p>
                    <small>
                      Mobile: +91 {normalizeIndianPhone(customerPhone)}
                      {customerEmail ? ` · ${customerEmail}` : ""}
                    </small>
                  </div>

                  <div className="review-box">
                    <div className="section-kicker">PAYMENT &amp; NOTES</div>
                    <strong>{PAYMENT_METHOD_LABELS[paymentMethod]}</strong>
                    <p>
                      {paymentMethod === "CASH_ON_DELIVERY"
                        ? "Order will be created as Unpaid / Awaiting Collection and confirmed by the store owner."
                        : "You will complete UPI / card payment in the gateway window. Your cart stays saved if payment fails or is cancelled."}
                    </p>
                    {note.trim() && <small>Note: {note.trim()}</small>}
                  </div>
                </div>

                <div className="review-items-list">
                  <div className="section-kicker">ITEMS TO RESERVE</div>
                  {summary.items.map((line) => (
                    <div key={line.variantId} className="review-item-row">
                      <div>
                        <strong>{line.productName}</strong>
                        <span>
                          {line.size} · {line.colour} × {line.acceptedQuantity} (
                          {formatInr(line.unitPrice)} each)
                        </span>
                      </div>
                      <strong>{formatInr(line.lineTotal)}</strong>
                    </div>
                  ))}
                </div>

                <div className="dialog-actions">
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => setStep("details")}
                    disabled={submitting}
                  >
                    <ArrowLeft size={14} /> Edit details
                  </button>
                  <button
                    type="button"
                    className="primary-button"
                    onClick={handlePlaceOrder}
                    disabled={submitting || summary.hasIssues}
                  >
                    {submitting ? (
                      <>
                        <LoaderCircle size={15} className="auth-spinner" />{" "}
                        {paymentMethod === "CASH_ON_DELIVERY"
                          ? "Placing order…"
                          : "Opening payment…"}
                      </>
                    ) : paymentMethod === "CASH_ON_DELIVERY" ? (
                      <>
                        <CheckCircle2 size={15} /> Confirm &amp; place COD order
                      </>
                    ) : (
                      <>
                        <CheckCircle2 size={15} /> Proceed to payment
                      </>
                    )}
                  </button>
                </div>
              </section>
            )}
          </div>

          <aside className="panel cart-summary-panel" aria-label="Server-calculated order total">
            <h2>Server total</h2>
            {couponsEnabled && (
              <div className="catalog-form" style={{ marginBottom: "14px" }}>
                <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                  <input
                    type="text"
                    value={couponInput}
                    placeholder="Promo code (e.g. WELCOME10)"
                    aria-label="Promo coupon code"
                    onChange={(event) => setCouponInput(event.target.value.toUpperCase())}
                  />
                  <button
                    type="button"
                    className="secondary-button compact-button"
                    onClick={() => setActiveCouponCode(couponInput.trim())}
                    disabled={loadingCart}
                  >
                    Apply
                  </button>
                  {activeCouponCode && (
                    <button
                      type="button"
                      className="secondary-button compact-button"
                      onClick={() => {
                        setCouponInput("");
                        setActiveCouponCode("");
                      }}
                    >
                      Clear
                    </button>
                  )}
                </div>
                {summary.couponError && <small className="field-error">{summary.couponError}</small>}
                {summary.appliedCouponCode && summary.discount > 0 && (
                  <small style={{ color: "#425b40", fontWeight: 600 }}>
                    Applied {summary.appliedCouponCode}: saved {formatInr(summary.discount)}
                  </small>
                )}
              </div>
            )}
            <div className="summary-rows">
              <div>
                <span>Items ({summary.itemCount})</span>
                <strong>{formatInr(summary.subtotal)}</strong>
              </div>
              {summary.discount > 0 && (
                <div>
                  <span>
                    Discount ({summary.appliedCouponCode ?? "Promo"})
                  </span>
                  <strong>−{formatInr(summary.discount)}</strong>
                </div>
              )}
              <div>
                <span>Shipping (placeholder)</span>
                <strong>{formatInr(summary.shippingFee)}</strong>
              </div>
              <div className="summary-total-row">
                <span>Total payable</span>
                <strong>{formatInr(summary.total)}</strong>
              </div>
            </div>

            <div className="checkout-security-note">
              <LockKeyhole size={14} aria-hidden="true" />
              <span>
                {gatewayStatus.configured
                  ? `Payments (${gatewayStatus.activeProviders.map((p) => (p === "phonepe" ? "PhonePe" : "Razorpay")).join(" / ")}) are verified server-side via signed gateway responses and webhooks.`
                  : "Online/UPI gateway awaits owner selection and .env credentials (PhonePe or Razorpay). COD checkout is active."}
              </span>
            </div>

            <p className="summary-policy-note">{CHECKOUT_PLACEHOLDERS.shippingPolicyNote}</p>
            <p className="summary-policy-note">{CHECKOUT_PLACEHOLDERS.taxPolicyNote}</p>
          </aside>
        </div>
      ) : null}
    </div>
  );
}
