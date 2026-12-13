import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { verifySameOriginRequest } from "../src/lib/csrf.ts";
import { validateEnvironment } from "../src/lib/env-validation.ts";
import { redactString, sanitizeLogValue } from "../src/lib/logger.ts";

describe("Phase 10 — Startup environment validation", () => {
  it("allows standard local development defaults without cloud storage or live providers", () => {
    const res = validateEnvironment({
      NODE_ENV: "development",
      DATABASE_URL: "postgresql://user:pass@localhost:5432/bedsheet_store",
      BETTER_AUTH_URL: "http://localhost:3000",
      BETTER_AUTH_SECRET: "local-dev-secret-string-at-least-32-chars",
    });

    assert.equal(res.ok, true);
    assert.equal(res.errors.length, 0);
  });

  it("rejects placeholder secret, localhost DB, http auth URL, missing R2, and mock providers in production", () => {
    const res = validateEnvironment({
      NODE_ENV: "production",
      DATABASE_URL: "postgresql://user:pass@localhost:5432/bedsheet_store",
      BETTER_AUTH_URL: "http://shop.example.com",
      BETTER_AUTH_SECRET: "short",
      SHIPPING_PROVIDER: "mock",
      SHIPROCKET_ISOLATED_SANDBOX: "true",
      NOTIFICATION_PROVIDER: "mock",
      STORE_SUPPORT_EMAIL: "support@example.invalid",
      STORE_BRAND_NAME: "Maison Loom",
      RAZORPAY_KEY_ID: "rzp_test_12345",
    });

    assert.equal(res.ok, false);
    assert.ok(res.errors.some((e) => e.includes("32 characters")));
    assert.ok(res.errors.some((e) => e.includes("localhost/127.0.0.1")));
    assert.ok(res.errors.some((e) => e.includes("https://")));
    assert.ok(res.errors.some((e) => e.includes("STORAGE_BUCKET")));
    assert.ok(res.errors.some((e) => e.includes("SHIPPING_PROVIDER=mock")));
    assert.ok(res.errors.some((e) => e.includes("SHIPROCKET_ISOLATED_SANDBOX")));
    assert.ok(res.errors.some((e) => e.includes("NOTIFICATION_PROVIDER=mock")));
    assert.ok(res.errors.some((e) => e.includes("STORE_SUPPORT_EMAIL")));
    assert.ok(res.errors.some((e) => e.includes("STORE_BRAND_NAME")));
    assert.ok(res.errors.some((e) => e.includes("rzp_test_")));
  });

  it("passes cleanly in production when all real production dependencies and brand values are configured", () => {
    const res = validateEnvironment({
      NODE_ENV: "production",
      DATABASE_URL: "postgresql://produser:strongpass@db.internal:5432/bedsheet_store",
      BETTER_AUTH_URL: "https://shop.example.com",
      BETTER_AUTH_SECRET: "0123456789abcdef0123456789abcdef0123456789abcdef",
      STORAGE_BUCKET: "bedsheet-media-prod",
      STORAGE_ENDPOINT: "https://acct.r2.cloudflarestorage.com",
      STORAGE_ACCESS_KEY_ID: "r2_access_key",
      STORAGE_SECRET_ACCESS_KEY: "r2_secret_key",
      STORAGE_PUBLIC_BASE_URL: "https://cdn.example.com",
      SHIPPING_PROVIDER: "manual",
      NOTIFICATION_PROVIDER: "resend",
      STORE_SUPPORT_EMAIL: "care@example.com",
      STORE_BRAND_NAME: "Approved Cotton House",
    });

    assert.equal(res.ok, true);
    assert.equal(res.errors.length, 0);
    assert.equal(res.warnings.length, 0);
  });
});

describe("Phase 10 — Structured log redaction", () => {
  it("redacts Bearer/O-Bearer tokens, email addresses, and Indian phone numbers in strings", () => {
    const input =
      "Auth failed with Bearer eyJhbGciOi.payload.sig for aarav.sharma@gmail.com (+91 9876543210)";
    const sanitized = redactString(input);

    assert.ok(!sanitized.includes("eyJhbGciOi"));
    assert.ok(!sanitized.includes("aarav.sharma@gmail.com"));
    assert.ok(!sanitized.includes("9876543210"));
    assert.ok(sanitized.includes("Bearer [REDACTED]"));
    assert.ok(sanitized.includes("a***@gmail.com"));
    assert.ok(sanitized.includes("+91 ••••••3210"));
  });

  it("redacts sensitive keys recursively in structured metadata objects", () => {
    const sanitized = sanitizeLogValue({
      orderNumber: "ML-1009",
      webhookSecret: "whsec_live_supersecret",
      headers: {
        authorization: "O-Bearer secret-token-123",
        xApiKey: "shiprocket-key",
        contentType: "application/json",
      },
      customerEmail: "buyer@example.com",
    });

    assert.deepEqual(sanitized, {
      orderNumber: "ML-1009",
      webhookSecret: "[REDACTED]",
      headers: {
        authorization: "[REDACTED]",
        xApiKey: "[REDACTED]",
        contentType: "application/json",
      },
      customerEmail: "b***@example.com",
    });
  });
});

describe("Phase 10 — API route CSRF / same-origin guard", () => {
  it("rejects cross-site Sec-Fetch-Site requests", () => {
    const req = new Request("https://shop.example.com/api/shop/checkout", {
      method: "POST",
      headers: {
        "sec-fetch-site": "cross-site",
        origin: "https://evil.example.net",
      },
    });

    const result = verifySameOriginRequest(req, "https://shop.example.com");
    assert.equal(result.ok, false);
  });

  it("rejects mismatched Origin headers on POST API routes", () => {
    const req = new Request("https://shop.example.com/api/shop/checkout", {
      method: "POST",
      headers: {
        host: "shop.example.com",
        origin: "https://attacker.example.net",
      },
    });

    const result = verifySameOriginRequest(req, "https://shop.example.com");
    assert.equal(result.ok, false);
  });

  it("allows matching same-origin POST requests", () => {
    const req = new Request("https://shop.example.com/api/shop/checkout", {
      method: "POST",
      headers: {
        host: "shop.example.com",
        origin: "https://shop.example.com",
        "sec-fetch-site": "same-origin",
      },
    });

    const result = verifySameOriginRequest(req, "https://shop.example.com");
    assert.equal(result.ok, true);
  });
});
