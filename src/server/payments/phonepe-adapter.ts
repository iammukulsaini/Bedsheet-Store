import "server-only";

import type { GatewayPaymentStatus } from "@/features/payments/transitions";
import type { PhonePePublicStatus } from "@/features/payments/types";
import {
  mapPhonePeRefundState,
  normalizePhonePeOrderStatus,
  parsePhonePeWebhookPayload,
  verifyPhonePeWebhookAuthorization,
  type PhonePeStatusResponsePayload,
} from "@/server/payments/phonepe-crypto";
import type { NormalizedGatewayEvent } from "@/server/payments/razorpay-crypto";

export { parsePhonePeWebhookPayload };

const PHONEPE_TIMEOUT_MS = 10_000;

interface PhonePeConfig {
  env: "sandbox" | "production";
  clientId: string;
  clientSecret: string;
  clientVersion: string;
  oauthUrl: string;
  apiBaseUrl: string;
}

interface CachedToken {
  cacheKey: string;
  accessToken: string;
  expiresAtMs: number;
}

let cachedOAuthToken: CachedToken | null = null;

function resolvePhonePeEnv(): "sandbox" | "production" {
  return process.env.PHONEPE_ENV?.trim().toLowerCase() === "production"
    ? "production"
    : "sandbox";
}

function readPhonePeConfig(): PhonePeConfig | null {
  const env = resolvePhonePeEnv();
  const clientId =
    env === "production"
      ? process.env.PHONEPE_PROD_CLIENT_ID?.trim()
      : process.env.PHONEPE_SANDBOX_CLIENT_ID?.trim();
  const clientSecret =
    env === "production"
      ? process.env.PHONEPE_PROD_CLIENT_SECRET?.trim()
      : process.env.PHONEPE_SANDBOX_CLIENT_SECRET?.trim();
  const clientVersion =
    (env === "production"
      ? process.env.PHONEPE_PROD_CLIENT_VERSION?.trim()
      : process.env.PHONEPE_SANDBOX_CLIENT_VERSION?.trim()) || "1";

  if (!clientId || !clientSecret) {
    return null;
  }

  const oauthUrl =
    process.env.PHONEPE_OAUTH_URL?.trim() ||
    (env === "production"
      ? "https://api.phonepe.com/apis/identity-manager/v1/oauth/token"
      : "https://api-preprod.phonepe.com/apis/pg-sandbox/v1/oauth/token");

  const apiBaseUrl =
    process.env.PHONEPE_API_BASE_URL?.trim().replace(/\/+$/, "") ||
    (env === "production"
      ? "https://api.phonepe.com/apis/pg"
      : "https://api-preprod.phonepe.com/apis/pg-sandbox");

  return {
    env,
    clientId,
    clientSecret,
    clientVersion,
    oauthUrl,
    apiBaseUrl,
  };
}

export function getPhonePePublicStatus(): PhonePePublicStatus {
  const env = resolvePhonePeEnv();
  const prefix = env === "production" ? "PHONEPE_PROD" : "PHONEPE_SANDBOX";
  const missing: string[] = [];

  if (!process.env[`${prefix}_CLIENT_ID`]?.trim()) missing.push(`${prefix}_CLIENT_ID`);
  if (!process.env[`${prefix}_CLIENT_SECRET`]?.trim()) missing.push(`${prefix}_CLIENT_SECRET`);
  if (!process.env.PHONEPE_WEBHOOK_USERNAME?.trim()) missing.push("PHONEPE_WEBHOOK_USERNAME");
  if (!process.env.PHONEPE_WEBHOOK_PASSWORD?.trim()) missing.push("PHONEPE_WEBHOOK_PASSWORD");

  return {
    configured: missing.length === 0,
    env,
    missingEnvVars: missing,
  };
}

async function getPhonePeOAuthToken(config: PhonePeConfig, forceRefresh = false): Promise<string> {
  const cacheKey = `${config.env}:${config.clientId}:${config.clientVersion}`;
  const now = Date.now();
  if (
    !forceRefresh &&
    cachedOAuthToken &&
    cachedOAuthToken.cacheKey === cacheKey &&
    cachedOAuthToken.expiresAtMs - 60_000 > now
  ) {
    return cachedOAuthToken.accessToken;
  }

  const body = new URLSearchParams({
    client_id: config.clientId,
    client_secret: config.clientSecret,
    client_version: config.clientVersion,
    grant_type: "client_credentials",
  });

  const response = await fetch(config.oauthUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
    signal: AbortSignal.timeout(PHONEPE_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`PhonePe OAuth token request failed (${response.status}).`);
  }

  const data = (await response.json()) as {
    access_token?: string;
    expires_at?: number;
  };

  if (!data.access_token) {
    throw new Error("PhonePe OAuth response did not include an access token.");
  }

  const expiresAtMs =
    typeof data.expires_at === "number" && data.expires_at > 0
      ? data.expires_at * 1000
      : now + 15 * 60_000;

  cachedOAuthToken = {
    cacheKey,
    accessToken: data.access_token,
    expiresAtMs,
  };

  return data.access_token;
}

async function phonePeFetchWithAuth(
  config: PhonePeConfig,
  path: string,
  init: RequestInit
): Promise<Response> {
  const token = await getPhonePeOAuthToken(config);
  const url = `${config.apiBaseUrl}${path}`;

  const firstAttempt = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      Authorization: `O-Bearer ${token}`,
      ...(init.headers ?? {}),
    },
    signal: AbortSignal.timeout(PHONEPE_TIMEOUT_MS),
  });

  if (firstAttempt.status !== 401) {
    return firstAttempt;
  }

  const refreshedToken = await getPhonePeOAuthToken(config, true);
  return fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      Authorization: `O-Bearer ${refreshedToken}`,
      ...(init.headers ?? {}),
    },
    signal: AbortSignal.timeout(PHONEPE_TIMEOUT_MS),
  });
}

export interface CreatePhonePeCheckoutInput {
  orderNumber: string;
  amountInr: number;
  redirectUrl: string;
}

export interface PhonePeCheckoutSession {
  provider: "phonepe";
  gatewayOrderId: string;
  redirectUrl: string;
  amountPaise: number;
  currency: "INR";
  env: "sandbox" | "production";
}

export async function createPhonePeCheckoutOrder(
  input: CreatePhonePeCheckoutInput
): Promise<PhonePeCheckoutSession> {
  const config = readPhonePeConfig();
  if (!config) {
    throw new Error(
      "PhonePe credentials are not configured. Set PhonePe client ID, client secret, and webhook credentials in .env."
    );
  }

  const amountPaise = Math.round(input.amountInr * 100);
  const response = await phonePeFetchWithAuth(config, "/checkout/v2/pay", {
    method: "POST",
    body: JSON.stringify({
      merchantOrderId: input.orderNumber,
      amount: amountPaise,
      expireAfter: 900,
      paymentFlow: {
        type: "PG_CHECKOUT",
        message: `Order ${input.orderNumber}`,
        merchantUrls: {
          redirectUrl: input.redirectUrl,
        },
      },
      metaInfo: {
        udf1: input.orderNumber,
      },
    }),
  });

  if (!response.ok) {
    throw new Error(`PhonePe checkout initiation failed (${response.status}).`);
  }

  const data = (await response.json()) as {
    orderId?: string;
    redirectUrl?: string;
    state?: string;
  };

  if (!data.redirectUrl) {
    throw new Error("PhonePe checkout response did not return a redirectUrl.");
  }

  return {
    provider: "phonepe",
    gatewayOrderId: data.orderId?.trim() || input.orderNumber,
    redirectUrl: data.redirectUrl,
    amountPaise,
    currency: "INR",
    env: config.env,
  };
}

export async function fetchPhonePeOrderStatusNormalized(
  merchantOrderId: string
): Promise<NormalizedGatewayEvent> {
  const config = readPhonePeConfig();
  if (!config) {
    throw new Error("PhonePe credentials are not configured.");
  }

  const response = await phonePeFetchWithAuth(
    config,
    `/checkout/v2/order/${encodeURIComponent(merchantOrderId)}/status?details=true`,
    { method: "GET" }
  );

  if (!response.ok) {
    throw new Error(`PhonePe order status check failed (${response.status}).`);
  }

  const data = (await response.json()) as PhonePeStatusResponsePayload;
  return normalizePhonePeOrderStatus(data, merchantOrderId, "status");
}

export async function initiatePhonePeRefund(params: {
  merchantRefundId: string;
  originalMerchantOrderId: string;
  amountInr: number;
}): Promise<{ refundId: string; state: GatewayPaymentStatus }> {
  const config = readPhonePeConfig();
  if (!config) {
    throw new Error("PhonePe credentials are not configured.");
  }

  const amountPaise = Math.round(params.amountInr * 100);
  const response = await phonePeFetchWithAuth(config, "/payments/v2/refund", {
    method: "POST",
    body: JSON.stringify({
      merchantRefundId: params.merchantRefundId,
      originalMerchantOrderId: params.originalMerchantOrderId,
      amount: amountPaise,
    }),
  });

  if (!response.ok) {
    throw new Error(`PhonePe refund initiation failed (${response.status}).`);
  }

  const data = (await response.json()) as {
    refundId?: string;
    state?: string;
  };

  return {
    refundId: data.refundId?.trim() || params.merchantRefundId,
    state: mapPhonePeRefundState(data.state ?? "PENDING"),
  };
}

export async function fetchPhonePeRefundStatusNormalized(
  merchantRefundId: string,
  originalMerchantOrderId: string
): Promise<NormalizedGatewayEvent> {
  const config = readPhonePeConfig();
  if (!config) {
    throw new Error("PhonePe credentials are not configured.");
  }

  const response = await phonePeFetchWithAuth(
    config,
    `/payments/v2/refund/${encodeURIComponent(merchantRefundId)}/status`,
    { method: "GET" }
  );

  if (!response.ok) {
    throw new Error(`PhonePe refund status check failed (${response.status}).`);
  }

  const data = (await response.json()) as {
    refundId?: string;
    state?: string;
    amount?: number;
    errorCode?: string;
    detailedErrorCode?: string;
  };

  const targetStatus = mapPhonePeRefundState(data.state);
  const refundId = data.refundId?.trim() || merchantRefundId;

  return {
    provider: "phonepe",
    externalEventId: `phonepe:refund-status:${refundId}:${data.state ?? "UNKNOWN"}`,
    eventType: `phonepe.refund.status.${(data.state ?? "unknown").toLowerCase()}`,
    targetStatus,
    gatewayOrderId: null,
    providerPaymentId: null,
    orderNumberHint: originalMerchantOrderId,
    amountPaise: null,
    currency: "INR",
    methodDetail: null,
    failureReason: data.detailedErrorCode || data.errorCode || null,
    refundId,
    refundAmountPaise: typeof data.amount === "number" ? data.amount : null,
    payloadSummary: `PhonePe refund check: ${data.state ?? "UNKNOWN"} (${refundId})`,
  };
}

export function verifyPhonePeWebhookHeaders(authorizationHeader: string | null) {
  return verifyPhonePeWebhookAuthorization(
    authorizationHeader,
    process.env.PHONEPE_WEBHOOK_USERNAME,
    process.env.PHONEPE_WEBHOOK_PASSWORD
  );
}
