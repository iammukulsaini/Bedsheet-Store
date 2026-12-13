import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { projectPublicShipment } from "../src/features/shipping/public-projection.ts";
import {
  buildValidatedOrderTransitionSteps,
  canTransitionShipmentStatusPure,
  evaluateCarrierShipmentTransition,
  isActiveOrCompletedShipmentStatus,
  resolveOrderTargetStatusForShipment,
} from "../src/features/shipping/transitions.ts";
import { MockShippingProvider } from "../src/server/shipping/mock-shipping-provider.ts";
import {
  parseShiprocketWebhookPayload,
  verifyShiprocketWebhookApiKey,
} from "../src/server/shipping/shiprocket-webhook.ts";

describe("Phase 8 — Shipment lifecycle state machine & order sync", () => {
  it("enforces valid shipment transitions and rejects invalid or terminal transitions", () => {
    assert.equal(canTransitionShipmentStatusPure("PENDING", "PACKED"), true);
    assert.equal(canTransitionShipmentStatusPure("PACKED", "PICKED_UP"), true);
    assert.equal(canTransitionShipmentStatusPure("PICKED_UP", "IN_TRANSIT"), true);
    assert.equal(canTransitionShipmentStatusPure("IN_TRANSIT", "OUT_FOR_DELIVERY"), true);
    assert.equal(canTransitionShipmentStatusPure("OUT_FOR_DELIVERY", "DELIVERED"), true);
    assert.equal(canTransitionShipmentStatusPure("DELIVERED", "RETURNED"), true);

    // Manual dispatch can go directly from PENDING -> PICKED_UP
    assert.equal(canTransitionShipmentStatusPure("PENDING", "PICKED_UP"), true);

    // Invalid shortcuts or backward transitions rejected
    assert.equal(canTransitionShipmentStatusPure("PENDING", "DELIVERED"), false);
    assert.equal(canTransitionShipmentStatusPure("PACKED", "DELIVERED"), false);
    assert.equal(canTransitionShipmentStatusPure("DELIVERED", "PICKED_UP"), false);
    assert.equal(canTransitionShipmentStatusPure("RETURNED", "DELIVERED"), false);
    assert.equal(canTransitionShipmentStatusPure("PACKED", "PACKED"), false);
  });

  it("identifies active/dispatched shipments so duplicate shipments for an order are blocked", () => {
    assert.equal(isActiveOrCompletedShipmentStatus("PENDING"), false);
    assert.equal(isActiveOrCompletedShipmentStatus("PACKED"), false);
    assert.equal(isActiveOrCompletedShipmentStatus("PICKED_UP"), true);
    assert.equal(isActiveOrCompletedShipmentStatus("IN_TRANSIT"), true);
    assert.equal(isActiveOrCompletedShipmentStatus("OUT_FOR_DELIVERY"), true);
    assert.equal(isActiveOrCompletedShipmentStatus("DELIVERED"), true);
    assert.equal(isActiveOrCompletedShipmentStatus("EXCEPTION"), true);
    assert.equal(isActiveOrCompletedShipmentStatus("RETURNED"), true);
  });

  it("syncs order status step-by-step along allowed transitions and ignores unconfirmed/cancelled orders", () => {
    const targetFromConfirmed = resolveOrderTargetStatusForShipment("CONFIRMED", "PICKED_UP");
    assert.equal(targetFromConfirmed, "SHIPPED");
    assert.deepEqual(
      buildValidatedOrderTransitionSteps("CONFIRMED", targetFromConfirmed),
      ["PROCESSING", "SHIPPED"]
    );

    const targetDelivered = resolveOrderTargetStatusForShipment("PROCESSING", "DELIVERED");
    assert.equal(targetDelivered, "DELIVERED");
    assert.deepEqual(
      buildValidatedOrderTransitionSteps("PROCESSING", targetDelivered),
      ["SHIPPED", "DELIVERED"]
    );

    // Unconfirmed PENDING orders and CANCELLED orders must not advance via shipment updates
    assert.equal(resolveOrderTargetStatusForShipment("PENDING", "PICKED_UP"), null);
    assert.equal(resolveOrderTargetStatusForShipment("CANCELLED", "DELIVERED"), null);
    assert.equal(resolveOrderTargetStatusForShipment("DELIVERED", "IN_TRANSIT"), null);
  });
});

describe("Phase 8 — Webhook signature failure, duplicate, and out-of-order safety", () => {
  it("fails closed when webhook secret is missing or invalid", () => {
    assert.deepEqual(verifyShiprocketWebhookApiKey("secret", undefined), {
      ok: false,
      reason: "unconfigured",
    });
    assert.deepEqual(verifyShiprocketWebhookApiKey(null, "whsec"), {
      ok: false,
      reason: "invalid",
    });
    assert.deepEqual(verifyShiprocketWebhookApiKey("wrong-key", "whsec"), {
      ok: false,
      reason: "invalid",
    });
    assert.deepEqual(verifyShiprocketWebhookApiKey("whsec", "whsec"), { ok: true });
  });

  it("ignores duplicate and out-of-order stale carrier transitions while allowing recovery from EXCEPTION", () => {
    assert.equal(
      evaluateCarrierShipmentTransition("IN_TRANSIT", "IN_TRANSIT").action,
      "ignore_duplicate"
    );
    assert.equal(
      evaluateCarrierShipmentTransition("IN_TRANSIT", "PICKED_UP").action,
      "ignore_stale"
    );
    assert.equal(
      evaluateCarrierShipmentTransition("DELIVERED", "OUT_FOR_DELIVERY").action,
      "ignore_stale"
    );
    assert.equal(
      evaluateCarrierShipmentTransition("RETURNED", "DELIVERED").action,
      "ignore_stale"
    );

    assert.equal(
      evaluateCarrierShipmentTransition("IN_TRANSIT", "OUT_FOR_DELIVERY").action,
      "apply"
    );
    assert.equal(
      evaluateCarrierShipmentTransition("EXCEPTION", "DELIVERED").action,
      "apply"
    );
  });

  it("normalizes out-for-delivery webhooks and deduplicates repeated payloads", () => {
    const mock = new MockShippingProvider();
    const body = JSON.stringify({
      awb: "MOCKAWB123",
      order_id: "ML-20261212-1001",
      current_status: "OUT FOR DELIVERY",
      courier_name: "Mock Express",
      current_timestamp: "2026-12-12 10:30:00",
    });

    const parsed = parseShiprocketWebhookPayload(body);
    assert.equal(parsed?.normalizedStatus, "OUT_FOR_DELIVERY");

    assert.equal(mock.processMockWebhook(body).outcome, "applied");
    assert.equal(mock.processMockWebhook(body).outcome, "deduplicated");
  });
});

describe("Phase 8 — Retry-safe carrier creation & buyer privacy projection", () => {
  it("recovers from transient carrier failures on retry without creating duplicate shipments", async () => {
    const mock = new MockShippingProvider();
    mock.setScenarioMode("transient_failure_then_success");

    const req = {
      orderNumber: "ML-20261212-RETRY1",
      orderDateIso: "2026-12-12T10:00:00.000Z",
      pickupLocation: "Primary",
      customerName: "Meera Nair",
      customerPhone: "9876543210",
      shippingAddress: "14 Indiranagar",
      shippingCity: "Bengaluru",
      shippingState: "Karnataka",
      shippingPostalCode: "560038",
      paymentMethod: "COD",
      subtotalInr: 3200,
      lengthCm: 35,
      breadthCm: 28,
      heightCm: 8,
      weightKg: 1.2,
      items: [{ sku: "BS-QN-01", name: "Queen Percale", quantity: 1, unitPriceInr: 3200 }],
    };

    // Attempt 1 fails with retryable timeout
    await assert.rejects(
      () => mock.createShipmentOrder(req),
      (err) => err instanceof Error && "retryable" in err && err.retryable === true
    );

    // Retry succeeds with single shipment creation
    const firstSuccess = await mock.createShipmentOrder(req);
    assert.equal(firstSuccess.deduplicated, false);

    // Subsequent duplicate retry returns exact same shipment with deduplicated=true
    const secondRetry = await mock.createShipmentOrder(req);
    assert.equal(secondRetry.deduplicated, true);
    assert.equal(secondRetry.awbCode, firstSuccess.awbCode);
    assert.equal(secondRetry.carrierShipmentId, firstSuccess.carrierShipmentId);
  });

  it("strips admin actors, internal error notes, and failure events from public tracker projection", () => {
    const rawShipmentWithSecrets = {
      carrier: "Delhivery",
      trackingNumber: "DLV123456",
      trackingUrl: "https://track.example.invalid/DLV123456",
      status: "IN_TRANSIT",
      packedAt: new Date("2026-12-12T08:00:00.000Z"),
      shippedAt: new Date("2026-12-12T10:00:00.000Z"),
      deliveredAt: null,
      packedBy: "owner@secret.invalid",
      dispatchedBy: "staff@secret.invalid",
      dispatchAttemptKey: "attempt-secret-key",
      lastError: "Internal timeout stack",
      events: [
        {
          id: "ev_fail",
          eventType: "carrier.create_failed",
          statusAfter: null,
          actor: "owner@secret.invalid",
          location: null,
          note: "Secret error note",
          occurredAt: null,
          createdAt: new Date("2026-12-12T07:50:00.000Z"),
        },
        {
          id: "ev_transit",
          eventType: "webhook.in_transit",
          statusAfter: "IN_TRANSIT",
          actor: "carrier-webhook",
          location: "Bengaluru Hub",
          note: "Internal hub scan",
          occurredAt: new Date("2026-12-12T11:00:00.000Z"),
          createdAt: new Date("2026-12-12T11:01:00.000Z"),
        },
      ],
    };

    const publicView = projectPublicShipment(rawShipmentWithSecrets);
    assert.ok(publicView);
    const json = JSON.stringify(publicView);

    assert.equal(publicView.events.length, 1);
    assert.equal(publicView.events[0].label, "In transit");
    assert.equal(publicView.events[0].location, "Bengaluru Hub");
    assert.equal(json.includes("owner@secret.invalid"), false);
    assert.equal(json.includes("staff@secret.invalid"), false);
    assert.equal(json.includes("attempt-secret-key"), false);
    assert.equal(json.includes("Secret error note"), false);
    assert.equal(json.includes("Internal hub scan"), false);
  });
});
