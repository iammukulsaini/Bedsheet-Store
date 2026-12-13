import assert from "node:assert/strict";
import crypto from "node:crypto";
import { describe, it } from "node:test";

import {
  mapPhonePeOrderState,
  normalizePhonePeOrderStatus,
  parsePhonePeWebhookPayload,
  verifyPhonePeWebhookAuthorization,
} from "../src/server/payments/phonepe-crypto.ts";
import { MockShippingProvider } from "../src/server/shipping/mock-shipping-provider.ts";
import {
  mapShiprocketStatusToNormalized,
  parseShiprocketWebhookPayload,
  verifyShiprocketWebhookApiKey,
} from "../src/server/shipping/shiprocket-webhook.ts";

describe("Phase 7A — PhonePe crypto and payload normalization", () => {
  it("fails closed when webhook credentials are missing", () => {
    const res = verifyPhonePeWebhookAuthorization("abc123", undefined, undefined);
    assert.deepEqual(res, { ok: false, reason: "unconfigured" });
  });

  it("verifies lowercase hex SHA-256 of username:password (with or without SHA256 prefix)", () => {
    const user = "wh_user";
    const pass = "wh_secret_pass";
    const expectedHex = crypto.createHash("sha256").update(`${user}:${pass}`).digest("hex");

    assert.deepEqual(verifyPhonePeWebhookAuthorization(expectedHex, user, pass), { ok: true });
    assert.deepEqual(verifyPhonePeWebhookAuthorization(`SHA256 ${expectedHex.toUpperCase()}`, user, pass), {
      ok: true,
    });
    assert.deepEqual(verifyPhonePeWebhookAuthorization("deadbeef", user, pass), {
      ok: false,
      reason: "invalid",
    });
  });

  it("maps PhonePe order states conservatively", () => {
    assert.equal(mapPhonePeOrderState("COMPLETED"), "PAID");
    assert.equal(mapPhonePeOrderState("FAILED"), "FAILED");
    assert.equal(mapPhonePeOrderState("PENDING"), "PENDING");
    assert.equal(mapPhonePeOrderState(undefined), "PENDING");
  });

  it("normalizes order status payload preferring COMPLETED attempt details", () => {
    const event = normalizePhonePeOrderStatus(
      {
        orderId: "OMO261211001",
        merchantOrderId: "ML-20261211-1001",
        state: "COMPLETED",
        amount: 249900,
        paymentDetails: [
          { transactionId: "TXN_FAIL", state: "FAILED", paymentMode: "CARD" },
          { transactionId: "TXN_OK", state: "COMPLETED", paymentMode: "UPI_INTENT" },
        ],
      },
      "ML-FALLBACK",
      "status_api"
    );

    assert.equal(event.provider, "phonepe");
    assert.equal(event.targetStatus, "PAID");
    assert.equal(event.gatewayOrderId, "OMO261211001");
    assert.equal(event.providerPaymentId, "TXN_OK");
    assert.equal(event.orderNumberHint, "ML-20261211-1001");
    assert.equal(event.amountPaise, 249900);
    assert.equal(event.methodDetail, "upi_intent");
  });

  it("normalizes checkout.order.completed, checkout.order.failed, and refund webhook events", () => {
    const completed = parsePhonePeWebhookPayload(
      JSON.stringify({
        event: "checkout.order.completed",
        payload: {
          orderId: "OMO999",
          merchantOrderId: "ML-20261211-9001",
          state: "COMPLETED",
          amount: 199900,
          paymentDetails: [{ transactionId: "TXN_UPI_1", state: "COMPLETED", paymentMode: "UPI_QR" }],
        },
      })
    );
    assert.equal(completed?.targetStatus, "PAID");
    assert.equal(completed?.providerPaymentId, "TXN_UPI_1");

    const failed = parsePhonePeWebhookPayload(
      JSON.stringify({
        event: "checkout.order.failed",
        payload: {
          orderId: "OMO999",
          merchantOrderId: "ML-20261211-9001",
          state: "FAILED",
          amount: 199900,
          errorCode: "PAYMENT_DECLINED",
          detailedErrorCode: "ZM",
        },
      })
    );
    assert.equal(failed?.targetStatus, "FAILED");
    assert.equal(failed?.failureReason, "ZM");

    const refunded = parsePhonePeWebhookPayload(
      JSON.stringify({
        event: "pg.refund.completed",
        payload: {
          originalMerchantOrderId: "ML-20261211-9001",
          refundId: "PPR_12345",
          state: "COMPLETED",
          amount: 199900,
        },
      })
    );
    assert.equal(refunded?.targetStatus, "REFUNDED");
    assert.equal(refunded?.refundId, "PPR_12345");
    assert.equal(refunded?.orderNumberHint, "ML-20261211-9001");
  });
});

describe("Phase 7B — Shiprocket webhook & MockShippingProvider scenarios", () => {
  it("fails closed when SHIPROCKET_WEBHOOK_SECRET is unset and verifies x-api-key", () => {
    assert.deepEqual(verifyShiprocketWebhookApiKey("secret", undefined), {
      ok: false,
      reason: "unconfigured",
    });
    assert.deepEqual(verifyShiprocketWebhookApiKey("my-secret", "my-secret"), { ok: true });
    assert.deepEqual(verifyShiprocketWebhookApiKey("wrong", "my-secret"), {
      ok: false,
      reason: "invalid",
    });
  });

  it("maps representative Shiprocket status strings safely", () => {
    assert.equal(mapShiprocketStatusToNormalized("PICKED UP"), "PICKED_UP");
    assert.equal(mapShiprocketStatusToNormalized("IN TRANSIT"), "IN_TRANSIT");
    assert.equal(mapShiprocketStatusToNormalized("OUT FOR DELIVERY"), "OUT_FOR_DELIVERY");
    assert.equal(mapShiprocketStatusToNormalized("DELIVERED"), "DELIVERED");
    assert.equal(mapShiprocketStatusToNormalized("UNDELIVERED"), "EXCEPTION");
    assert.equal(mapShiprocketStatusToNormalized("RTO DELIVERED"), "RETURNED");
  });

  it("exercises serviceability, idempotent creation, transient retry, permanent failure, and duplicate webhooks offline", async () => {
    const mock = new MockShippingProvider();

    // 1. Serviceability & unserviceable PIN
    const okRate = await mock.checkServiceability({
      pickupPostcode: "560001",
      deliveryPostcode: "400001",
      weightKg: 1.2,
      isCod: false,
    });
    assert.equal(okRate.serviceable, true);
    assert.ok(okRate.couriers.length > 0);

    const badPin = await mock.checkServiceability({
      pickupPostcode: "560001",
      deliveryPostcode: "999001",
      weightKg: 1.2,
      isCod: false,
    });
    assert.equal(badPin.serviceable, false);

    // 2. Transient failure followed by idempotent success
    mock.setScenarioMode("transient_failure_then_success");
    const shipmentReq = {
      orderNumber: "ML-20261211-TEST1",
      orderDateIso: "2026-12-11T10:00:00.000Z",
      pickupLocation: "Primary",
      customerName: "Asha Rao",
      customerPhone: "9876543210",
      shippingAddress: "12 MG Road",
      shippingCity: "Bengaluru",
      shippingState: "Karnataka",
      shippingPostalCode: "560001",
      paymentMethod: "Prepaid",
      subtotalInr: 2499,
      lengthCm: 35,
      breadthCm: 28,
      heightCm: 8,
      weightKg: 1.2,
      items: [{ sku: "BS-KNG-01", name: "King Bedsheet", quantity: 1, unitPriceInr: 2499 }],
    };

    await assert.rejects(() => mock.createShipmentOrder(shipmentReq), (err) => {
      return err instanceof Error && "retryable" in err && err.retryable === true;
    });

    const created = await mock.createShipmentOrder(shipmentReq);
    assert.equal(created.deduplicated, false);
    assert.match(created.awbCode ?? "", /^MOCKAWB/);

    const retrySameOrder = await mock.createShipmentOrder(shipmentReq);
    assert.equal(retrySameOrder.deduplicated, true);
    assert.equal(retrySameOrder.awbCode, created.awbCode);

    // 3. Permanent failure does not claim retryable
    mock.setScenarioMode("permanent_failure");
    await assert.rejects(
      () => mock.createShipmentOrder({ ...shipmentReq, orderNumber: "ML-20261211-PERM" }),
      (err) => err instanceof Error && "retryable" in err && err.retryable === false
    );

    // 4. Webhook parsing & deduplication
    const webhookBody = JSON.stringify({
      awb: created.awbCode,
      order_id: created.carrierOrderId,
      current_status: "DELIVERED",
      courier_name: "Mock Surface Express",
      current_timestamp: "2026-12-12 14:15:00",
    });

    const firstDelivery = mock.processMockWebhook(webhookBody);
    assert.equal(firstDelivery.outcome, "applied");
    assert.equal(firstDelivery.event?.normalizedStatus, "DELIVERED");

    const duplicateDelivery = mock.processMockWebhook(webhookBody);
    assert.equal(duplicateDelivery.outcome, "deduplicated");

    const parsedDirect = parseShiprocketWebhookPayload(webhookBody);
    assert.equal(parsedDirect?.awbCode, created.awbCode);
  });
});
