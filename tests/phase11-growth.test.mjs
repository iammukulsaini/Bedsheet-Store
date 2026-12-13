import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { computePackingMetricsPure, computeRepeatBuyerMetricsPure } from "../src/features/operations/rules.ts";
import { createCouponSchema, evaluateCouponDiscountPure } from "../src/features/orders/coupons.ts";
import { buildReorderSelectionPure } from "../src/features/orders/reorder.ts";
import { evaluateCodOrderValue, getCodPolicy } from "../src/features/payments/cod-policy.ts";
import { buildConsolidatedPickList } from "../src/features/shipping/batch-picking.ts";
import { getPhase11FeatureFlags } from "../src/lib/feature-flags.ts";

describe("Phase 11 — Feature flag toggles", () => {
  it("enables all Phase 11 growth modules by default and allows instant rollback via 'false'", () => {
    const defaults = getPhase11FeatureFlags({});
    assert.deepEqual(defaults, {
      batchPickingEnabled: true,
      quickReorderEnabled: true,
      couponsEnabled: true,
    });

    const disabled = getPhase11FeatureFlags({
      FEATURE_BATCH_PICKING_ENABLED: "false",
      FEATURE_QUICK_REORDER_ENABLED: "0",
      FEATURE_COUPONS_ENABLED: "off",
    });
    assert.deepEqual(disabled, {
      batchPickingEnabled: false,
      quickReorderEnabled: false,
      couponsEnabled: false,
    });
  });
});

describe("Phase 11A — Consolidated batch picking & packing speed metrics", () => {
  it("aggregates SKUs across multiple open orders and lists order references cleanly", () => {
    const baseOrder = {
      orderStatus: "CONFIRMED",
      paymentMethod: "CASH_ON_DELIVERY",
      paymentStatus: "PENDING",
      total: 2400,
      customerName: "Guest",
      customerPhone: "9876543210",
      shippingAddress: "12 MG Road",
      shippingCity: "Bengaluru",
      shippingState: "Karnataka",
      shippingPostalCode: "560001",
      note: null,
      shipment: null,
      canPack: true,
      canDispatch: true,
      dispatchBlockReason: null,
      createdAt: "2026-12-10T08:00:00.000Z",
      updatedAt: "2026-12-10T08:00:00.000Z",
    };

    const result = buildConsolidatedPickList([
      {
        ...baseOrder,
        orderId: "o1",
        orderNumber: "ML-2001",
        items: [
          {
            id: "i1",
            productId: "p1",
            variantId: "v1",
            productName: "Cotton Sateen Sheet",
            variantLabel: "King · Ivory",
            sku: "BED-KNG-IVR",
            unitPrice: 2400,
            quantity: 2,
            lineTotal: 4800,
          },
          {
            id: "i2",
            productId: "p2",
            variantId: "v2",
            productName: "Percale Pillow Set",
            variantLabel: "Standard · Sage",
            sku: "PIL-STD-SAG",
            unitPrice: 750,
            quantity: 1,
            lineTotal: 750,
          },
        ],
      },
      {
        ...baseOrder,
        orderId: "o2",
        orderNumber: "ML-2002",
        items: [
          {
            id: "i3",
            productId: "p1",
            variantId: "v1",
            productName: "Cotton Sateen Sheet",
            variantLabel: "King · Ivory",
            sku: "BED-KNG-IVR",
            unitPrice: 2400,
            quantity: 1,
            lineTotal: 2400,
          },
        ],
      },
    ]);

    assert.equal(result.totalOrders, 2);
    assert.equal(result.totalUnits, 4);
    assert.equal(result.items[0].sku, "BED-KNG-IVR");
    assert.equal(result.items[0].totalQuantity, 3);
    assert.deepEqual(result.items[0].orderNumbers, ["ML-2001", "ML-2002"]);
    assert.equal(result.items[1].sku, "PIL-STD-SAG");
    assert.equal(result.items[1].totalQuantity, 1);
  });

  it("computes median packing-to-ship hours and <=24h SLA count accurately", () => {
    const summary = computePackingMetricsPure([
      { createdAt: "2026-12-10T00:00:00.000Z", shippedAt: "2026-12-10T06:00:00.000Z" }, // 6h
      { createdAt: "2026-12-10T00:00:00.000Z", shippedAt: "2026-12-10T18:00:00.000Z" }, // 18h
      { createdAt: "2026-12-10T00:00:00.000Z", shippedAt: "2026-12-11T12:00:00.000Z" }, // 36h
      { createdAt: "2026-12-10T00:00:00.000Z", shippedAt: null }, // unshipped ignored
    ]);

    assert.equal(summary.shippedCountInRange, 3);
    assert.equal(summary.medianPackingHours, 18);
    assert.equal(summary.within24hCount, 2);
  });
});

describe("Phase 11B — Repeat-buyer quick reorder & repeat-order rate", () => {
  it("filters reorder items against live stock/availability and caps requested quantity cleanly", () => {
    const orderItems = [
      { variantId: "v1", productName: "Percale Queen", sku: "PER-QN", quantity: 3 },
      { variantId: "v2", productName: "Sateen King", sku: "SAT-KG", quantity: 1 },
      { variantId: null, productName: "Retired Throw", sku: "OLD-01", quantity: 1 },
    ];

    const liveCartLines = [
      {
        variantId: "v1",
        productId: "p1",
        productName: "Percale Queen",
        productSlug: "percale-queen",
        imageUrl: null,
        imageAlt: "Percale",
        size: "Queen",
        colour: "White",
        sku: "PER-QN",
        requestedQuantity: 3,
        acceptedQuantity: 2,
        stockOnHand: 2,
        unitPrice: 2800,
        lineTotal: 5600,
        isAvailable: true,
        issue: "Only 2 available right now",
      },
      {
        variantId: "v2",
        productId: "p2",
        productName: "Sateen King",
        productSlug: "sateen-king",
        imageUrl: null,
        imageAlt: "Sateen",
        size: "King",
        colour: "Ivory",
        sku: "SAT-KG",
        requestedQuantity: 1,
        acceptedQuantity: 0,
        stockOnHand: 0,
        unitPrice: 3400,
        lineTotal: 0,
        isAvailable: false,
        issue: "Out of stock",
      },
    ];

    const selection = buildReorderSelectionPure(orderItems, liveCartLines);
    assert.equal(selection.addableItems.length, 1);
    assert.equal(selection.addableItems[0].quantity, 2);
    assert.equal(selection.addableItems[0].cappedFromRequested, true);
    assert.equal(selection.addableItems[0].unitPrice, 2800);
    assert.equal(selection.skippedItems.length, 2);
    assert.equal(selection.skippedItems[0].sku, "SAT-KG");
    assert.equal(selection.skippedItems[1].sku, "OLD-01");
  });

  it("computes repeat buyer share accurately from non-cancelled per-customer counts", () => {
    const metrics = computeRepeatBuyerMetricsPure([1, 2, 4, 1, 0]);
    assert.equal(metrics.activeCustomerCount, 4);
    assert.equal(metrics.repeatCustomerCount, 2);
    assert.equal(metrics.repeatOrderRatePct, 50);
  });
});

describe("Phase 11C — Coupon evaluation, pricing safety & COD cap", () => {
  it("computes percentage discounts with max cap, minimum order check, and expiry/usage limits", () => {
    const coupon = {
      code: "WELCOME10",
      type: "PERCENT",
      value: 10,
      minOrderInr: 1500,
      maxDiscountInr: 400,
      maxUses: 5,
      usedCount: 2,
      startsAt: null,
      expiresAt: "2027-01-01T00:00:00.000Z",
      isActive: true,
    };

    const now = new Date("2026-12-12T10:00:00.000Z");

    const okSmall = evaluateCouponDiscountPure(coupon, 2000, now);
    assert.equal(okSmall.ok, true);
    if (okSmall.ok) assert.equal(okSmall.discountInr, 200);

    const okCapped = evaluateCouponDiscountPure(coupon, 8000, now);
    assert.equal(okCapped.ok, true);
    if (okCapped.ok) assert.equal(okCapped.discountInr, 400);

    const belowMin = evaluateCouponDiscountPure(coupon, 1200, now);
    assert.equal(belowMin.ok, false);

    const exhausted = evaluateCouponDiscountPure({ ...coupon, usedCount: 5 }, 3000, now);
    assert.equal(exhausted.ok, false);

    const expired = evaluateCouponDiscountPure(coupon, 3000, new Date("2027-02-01T00:00:00.000Z"));
    assert.equal(expired.ok, false);
  });

  it("caps flat discounts cleanly at item subtotal so payable total never goes negative", () => {
    const flatCoupon = {
      code: "FLAT1000",
      type: "FLAT",
      value: 1000,
      minOrderInr: 0,
      maxDiscountInr: null,
      maxUses: null,
      usedCount: 0,
      startsAt: null,
      expiresAt: null,
      isActive: true,
    };

    const res = evaluateCouponDiscountPure(flatCoupon, 650);
    assert.equal(res.ok, true);
    if (res.ok) assert.equal(res.discountInr, 650);
  });

  it("rejects percentage > 90% in coupon admin schema and checks COD cap on discounted payable amount", () => {
    const bad = createCouponSchema.safeParse({
      code: "crazy95",
      type: "PERCENT",
      value: 95,
      minOrderInr: 0,
    });
    assert.equal(bad.success, false);

    const good = createCouponSchema.safeParse({
      code: " festive15 ",
      type: "PERCENT",
      value: 15,
      minOrderInr: 1000,
    });
    assert.equal(good.success, true);
    if (good.success) assert.equal(good.data.code, "FESTIVE15");

    // Pre-discount ₹15,500 minus ₹1,000 flat coupon => ₹14,500 payable fits under default ₹15,000 COD cap
    const codCheck = evaluateCodOrderValue(14500, getCodPolicy(undefined));
    assert.equal(codCheck.eligible, true);
    const overCap = evaluateCodOrderValue(15500, getCodPolicy(undefined));
    assert.equal(overCap.eligible, false);
  });
});
