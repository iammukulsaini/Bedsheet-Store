import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { maskEmail, maskPhone } from "../src/features/operations/pii.ts";
import {
  canTransitionReturnStatusPure,
  evaluateReturnRestockPure,
  isWithinReturnWindow,
  validateRefundCapPure,
} from "../src/features/operations/rules.ts";
import { MockNotificationProvider } from "../src/server/notifications/notification-provider.ts";

describe("Phase 9 — Notification outbox idempotency & retry safety", () => {
  it("keeps notification sends deterministic by idempotency key and returns non-throwing failures ready for retry", async () => {
    const provider = new MockNotificationProvider();

    const sentA = await provider.send({
      channel: "EMAIL",
      recipientMasked: "as***@example.com",
      subject: "Order ML-1001 confirmed",
      body: "Confirmed",
      idempotencyKey: "notify:order.status:ML-1001:CONFIRMED",
    });
    const sentB = await provider.send({
      channel: "EMAIL",
      recipientMasked: "as***@example.com",
      subject: "Order ML-1001 confirmed",
      body: "Confirmed",
      idempotencyKey: "notify:order.status:ML-1001:CONFIRMED",
    });

    assert.equal(sentA.ok, true);
    assert.equal(sentB.ok, true);
    if (sentA.ok && sentB.ok) {
      assert.equal(sentA.externalId, sentB.externalId);
    }

    // Transient failure never throws or touches payment/order state, and succeeding retry recovers
    provider.setScenario("fail_next");
    const failed = await provider.send({
      channel: "SMS",
      recipientMasked: "+91 ••••••3210",
      subject: "Shipped",
      body: "Shipped",
      idempotencyKey: "notify:shipment:ML-1001:PICKED_UP:ev1",
    });
    assert.equal(failed.ok, false);
    if (!failed.ok) {
      assert.equal(failed.retryable, true);
    }

    const retried = await provider.send({
      channel: "SMS",
      recipientMasked: "+91 ••••••3210",
      subject: "Shipped",
      body: "Shipped",
      idempotencyKey: "notify:shipment:ML-1001:PICKED_UP:ev1",
    });
    assert.equal(retried.ok, true);
  });
});

describe("Phase 9 — Return transitions, exact-once restock & refund caps", () => {
  it("validates return request transitions and 7-day delivery window", () => {
    assert.equal(canTransitionReturnStatusPure("REQUESTED", "APPROVED"), true);
    assert.equal(canTransitionReturnStatusPure("APPROVED", "RECEIVED"), true);
    assert.equal(canTransitionReturnStatusPure("RECEIVED", "COMPLETED"), true);
    assert.equal(canTransitionReturnStatusPure("REJECTED", "APPROVED"), false);
    assert.equal(canTransitionReturnStatusPure("COMPLETED", "CANCELLED"), false);

    const now = new Date("2026-12-12T12:00:00.000Z");
    assert.equal(isWithinReturnWindow("2026-12-08T12:00:00.000Z", now, 7), true);
    assert.equal(isWithinReturnWindow("2026-12-01T12:00:00.000Z", now, 7), false);
    assert.equal(isWithinReturnWindow(null, now, 7), false);
  });

  it("ensures return restock executes at most once and skips damaged/discard outcomes", () => {
    assert.equal(
      evaluateReturnRestockPure({
        nextStatus: "RECEIVED",
        stockOutcome: "RESTOCK",
        alreadyRestockedAt: null,
      }),
      "restock_now"
    );

    // Second transition or retry when alreadyRestockedAt is set must NOT restock twice
    assert.equal(
      evaluateReturnRestockPure({
        nextStatus: "COMPLETED",
        stockOutcome: "RESTOCK",
        alreadyRestockedAt: "2026-12-12T10:00:00.000Z",
      }),
      "already_restocked"
    );

    assert.equal(
      evaluateReturnRestockPure({
        nextStatus: "RECEIVED",
        stockOutcome: "DAMAGED",
        alreadyRestockedAt: null,
      }),
      "skip"
    );

    assert.equal(
      evaluateReturnRestockPure({
        nextStatus: "RECEIVED",
        stockOutcome: "DISCARD",
        alreadyRestockedAt: null,
      }),
      "skip"
    );
  });

  it("enforces server-side refund cap against paid amount and blocks unpaid COD refunds", () => {
    const unpaidCod = validateRefundCapPure({
      paymentMethod: "CASH_ON_DELIVERY",
      paymentStatus: "PENDING",
      paidAmountInr: 2500,
      alreadyRefundedInr: 0,
      requestedRefundInr: 1000,
    });
    assert.equal(unpaidCod.ok, false);

    const overRefund = validateRefundCapPure({
      paymentMethod: "UPI",
      paymentStatus: "PAID",
      paidAmountInr: 2500,
      alreadyRefundedInr: 1500,
      requestedRefundInr: 1200,
    });
    assert.equal(overRefund.ok, false);

    const partialOk = validateRefundCapPure({
      paymentMethod: "CASH_ON_DELIVERY",
      paymentStatus: "PAID",
      paidAmountInr: 2500,
      alreadyRefundedInr: 1500,
      requestedRefundInr: 1000,
    });
    assert.equal(partialOk.ok, true);
    if (partialOk.ok) {
      assert.equal(partialOk.nextTotalRefundedInr, 2500);
      assert.equal(partialOk.remainingAfterInr, 0);
    }
  });
});

describe("Phase 9 — PII masking for directory lists", () => {
  it("masks phone numbers and emails consistently while retaining operator search clues", () => {
    assert.equal(maskPhone("9876543210"), "+91 ••••••3210");
    assert.equal(maskPhone("+91 98765 43210"), "+91 ••••••3210");
    assert.equal(maskPhone("12"), "••••");

    assert.equal(maskEmail("asha.rao@example.com"), "as***@example.com");
    assert.equal(maskEmail("a@example.com"), "a***@example.com");
    assert.equal(maskEmail(null), null);
  });
});
