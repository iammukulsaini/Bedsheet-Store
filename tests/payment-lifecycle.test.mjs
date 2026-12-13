import assert from "node:assert/strict";
import crypto from "node:crypto";
import { describe, it } from "node:test";
import { canTransitionPaymentStatusPure } from "../src/features/payments/transitions.ts";
import {
  DEFAULT_COD_MAX_ORDER_INR,
  evaluateCodOrderValue,
  getCodPolicy,
  parseCodMaxOrderInr,
} from "../src/features/payments/cod-policy.ts";
import {
  parseRazorpayWebhookPayload,
  verifyRazorpayCheckoutSignatureWithSecret,
  verifyRazorpayWebhookSignatureWithSecret,
} from "../src/server/payments/razorpay-crypto.ts";

describe("Razorpay signature verification", () => {
  it("fails closed when webhook secret is missing", () => {
    const res = verifyRazorpayWebhookSignatureWithSecret("{}", "abc", undefined);
    assert.deepEqual(res, { ok: false, reason: "unconfigured" });
  });

  it("rejects missing or tampered webhook signatures", () => {
    const body = JSON.stringify({ event: "payment.captured" });
    assert.deepEqual(
      verifyRazorpayWebhookSignatureWithSecret(body, null, "whsec_test"),
      { ok: false, reason: "invalid" }
    );
    assert.deepEqual(
      verifyRazorpayWebhookSignatureWithSecret(body, "0".repeat(64), "whsec_test"),
      { ok: false, reason: "invalid" }
    );
  });

  it("accepts valid HMAC-SHA256 webhook signatures", () => {
    const secret = "whsec_test_secret_123";
    const body = JSON.stringify({ event: "payment.captured" });
    const sig = crypto.createHmac("sha256", secret).update(body).digest("hex");
    assert.deepEqual(verifyRazorpayWebhookSignatureWithSecret(body, sig, secret), { ok: true });
  });

  it("verifies checkout payment signatures and rejects tampering", () => {
    const keySecret = "rzp_secret_abc";
    const orderId = "order_123";
    const paymentId = "pay_456";
    const sig = crypto
      .createHmac("sha256", keySecret)
      .update(`${orderId}|${paymentId}`)
      .digest("hex");

    assert.equal(
      verifyRazorpayCheckoutSignatureWithSecret({
        gatewayOrderId: orderId,
        gatewayPaymentId: paymentId,
        signature: sig,
        keySecret,
      }),
      true
    );

    assert.equal(
      verifyRazorpayCheckoutSignatureWithSecret({
        gatewayOrderId: orderId,
        gatewayPaymentId: "pay_tampered",
        signature: sig,
        keySecret,
      }),
      false
    );
  });
});

describe("Webhook payload normalization & state machine", () => {
  it("normalizes captured UPI webhook events", () => {
    const raw = JSON.stringify({
      event: "payment.captured",
      payload: {
        payment: {
          entity: {
            id: "pay_upi_1",
            order_id: "order_rzp_1",
            amount: 429000,
            currency: "INR",
            method: "upi",
            notes: { orderNumber: "ML-20261210-ABCD1234" },
          },
        },
      },
    });
    const ev = parseRazorpayWebhookPayload(raw, "evt_100");
    assert.ok(ev);
    assert.equal(ev.externalEventId, "evt_100");
    assert.equal(ev.targetStatus, "PAID");
    assert.equal(ev.methodDetail, "upi");
    assert.equal(ev.amountPaise, 429000);
    assert.equal(ev.orderNumberHint, "ML-20261210-ABCD1234");
  });

  it("normalizes refund_pending, refunded, and reversed events", () => {
    const refundCreated = parseRazorpayWebhookPayload(
      JSON.stringify({
        event: "refund.created",
        payload: { refund: { entity: { id: "rfnd_1", payment_id: "pay_1", amount: 429000 } } },
      }),
      "evt_r1"
    );
    assert.equal(refundCreated?.targetStatus, "REFUND_PENDING");

    const refundProcessed = parseRazorpayWebhookPayload(
      JSON.stringify({
        event: "refund.processed",
        payload: { refund: { entity: { id: "rfnd_1", payment_id: "pay_1", amount: 429000 } } },
      }),
      "evt_r2"
    );
    assert.equal(refundProcessed?.targetStatus, "REFUNDED");

    const disputeLost = parseRazorpayWebhookPayload(
      JSON.stringify({
        event: "payment.dispute.lost",
        payload: { payment: { entity: { id: "pay_1", order_id: "order_1" } } },
      }),
      "evt_d1"
    );
    assert.equal(disputeLost?.targetStatus, "REVERSED");
  });

  it("prevents out-of-order stale events from downgrading settled payments", () => {
    assert.equal(canTransitionPaymentStatusPure("PENDING", "AUTHORIZED"), true);
    assert.equal(canTransitionPaymentStatusPure("AUTHORIZED", "PAID"), true);
    assert.equal(canTransitionPaymentStatusPure("FAILED", "PAID"), true);
    assert.equal(canTransitionPaymentStatusPure("PAID", "AUTHORIZED"), false);
    assert.equal(canTransitionPaymentStatusPure("PAID", "FAILED"), false);
    assert.equal(canTransitionPaymentStatusPure("PAID", "REFUND_PENDING"), true);
    assert.equal(canTransitionPaymentStatusPure("REFUND_PENDING", "REFUNDED"), true);
    assert.equal(canTransitionPaymentStatusPure("REFUNDED", "PAID"), false);
    assert.equal(canTransitionPaymentStatusPure("REVERSED", "PAID"), false);
  });
});

describe("COD max order value env policy", () => {
  it("defaults to 15000 when COD_MAX_ORDER_INR is unset or invalid", () => {
    assert.deepEqual(parseCodMaxOrderInr(undefined), {
      value: DEFAULT_COD_MAX_ORDER_INR,
      configuredFromEnv: false,
    });
    assert.deepEqual(parseCodMaxOrderInr(""), {
      value: DEFAULT_COD_MAX_ORDER_INR,
      configuredFromEnv: false,
    });
    assert.deepEqual(parseCodMaxOrderInr("abc"), {
      value: DEFAULT_COD_MAX_ORDER_INR,
      configuredFromEnv: false,
    });
    assert.deepEqual(parseCodMaxOrderInr("-500"), {
      value: DEFAULT_COD_MAX_ORDER_INR,
      configuredFromEnv: false,
    });
  });

  it("reads valid COD_MAX_ORDER_INR limits and enforces threshold or disable (0)", () => {
    const custom = getCodPolicy("5000");
    assert.equal(custom.maxOrderInr, 5000);
    assert.equal(custom.configuredFromEnv, true);
    assert.equal(evaluateCodOrderValue(4999, custom).eligible, true);
    assert.equal(evaluateCodOrderValue(5001, custom).eligible, false);

    const disabled = getCodPolicy("0");
    assert.equal(disabled.maxOrderInr, 0);
    assert.equal(evaluateCodOrderValue(100, disabled).eligible, false);
  });
});
