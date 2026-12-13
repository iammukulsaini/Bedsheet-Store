import "server-only";

import crypto from "node:crypto";

function getSigningKey(): string {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) {
    throw new Error("BETTER_AUTH_SECRET is required to sign order receipt links.");
  }
  return secret;
}

export function signOrderReceiptToken(orderId: string, orderNumber: string): string {
  return crypto
    .createHmac("sha256", getSigningKey())
    .update(`${orderId}:${orderNumber}`)
    .digest("hex")
    .slice(0, 32);
}

export function verifyOrderReceiptToken(
  orderId: string,
  orderNumber: string,
  candidateToken: string
): boolean {
  if (!candidateToken || !/^[a-f0-9]{32}$/.test(candidateToken)) {
    return false;
  }
  const expected = signOrderReceiptToken(orderId, orderNumber);
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(candidateToken));
}
