import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  ADMIN_BASE_PATH,
  ADMIN_SIGN_IN_PATH,
  resolveShopRedirectPath,
  sanitizeAdminCallbackUrl,
} from "../src/lib/routes.ts";

describe("Phase 7C — Storefront root & /store-desk routing helpers", () => {
  it("redirects /shop and /shop/* to root paths while normalizing repeated slashes", () => {
    assert.equal(resolveShopRedirectPath("/shop"), "/");
    assert.equal(resolveShopRedirectPath("/shop/"), "/");
    assert.equal(resolveShopRedirectPath("/shop/products"), "/products");
    assert.equal(
      resolveShopRedirectPath("/shop/products/cotton-sateen-ivory"),
      "/products/cotton-sateen-ivory"
    );
    assert.equal(resolveShopRedirectPath("/shop/cart"), "/cart");
    assert.equal(resolveShopRedirectPath("/shop/checkout"), "/checkout");
    assert.equal(
      resolveShopRedirectPath("/shop/checkout/phonepe-return"),
      "/checkout/phonepe-return"
    );
    assert.equal(resolveShopRedirectPath("/shop/track-order"), "/track-order");
    assert.equal(resolveShopRedirectPath("/shop/orders/ML-20261211-001"), "/orders/ML-20261211-001");
    assert.equal(resolveShopRedirectPath("/shop//evil.com"), "/evil.com");
    assert.equal(resolveShopRedirectPath("/shopfront"), null);
    assert.equal(resolveShopRedirectPath("/products"), null);
  });

  it("sanitizes admin callbackUrl and restricts to /store-desk", () => {
    assert.equal(ADMIN_BASE_PATH, "/store-desk");
    assert.equal(ADMIN_SIGN_IN_PATH, "/store-desk/sign-in");
    assert.equal(sanitizeAdminCallbackUrl(undefined), "/store-desk");
    assert.equal(sanitizeAdminCallbackUrl("/store-desk/sign-in"), "/store-desk");
    assert.equal(sanitizeAdminCallbackUrl("/store-desk/sign-in?callbackUrl=/x"), "/store-desk");
    assert.equal(sanitizeAdminCallbackUrl("/"), "/store-desk");
    assert.equal(sanitizeAdminCallbackUrl("/products"), "/store-desk");
    assert.equal(sanitizeAdminCallbackUrl("https://evil.com"), "/store-desk");
    assert.equal(sanitizeAdminCallbackUrl("//evil.com/store-desk"), "/store-desk");
    assert.equal(sanitizeAdminCallbackUrl("/\\evil.com"), "/store-desk");
    assert.equal(sanitizeAdminCallbackUrl("/store-deskevil"), "/store-desk");
    assert.equal(sanitizeAdminCallbackUrl("/store-desk"), "/store-desk");
    assert.equal(sanitizeAdminCallbackUrl("/store-desk/orders"), "/store-desk/orders");
    assert.equal(
      sanitizeAdminCallbackUrl("/store-desk/products?status=DRAFT"),
      "/store-desk/products?status=DRAFT"
    );
  });
});
