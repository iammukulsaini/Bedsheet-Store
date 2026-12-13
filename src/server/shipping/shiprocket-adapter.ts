import "server-only";

import {
  ShippingProviderError,
  type CarrierTrackingResult,
  type CreateCarrierShipmentRequest,
  type CreateCarrierShipmentResult,
  type ServiceabilityRequest,
  type ServiceabilityResult,
  type ShippingProvider,
} from "@/server/shipping/shipping-provider";
import { mapShiprocketStatusToNormalized } from "@/server/shipping/shiprocket-webhook";

const SHIPROCKET_TIMEOUT_MS = 10_000;
// Shiprocket JWT bearer tokens are documented as valid for 240 hours (10 days).
// Refresh conservatively at 9 days to avoid mid-request expiration.
const TOKEN_TTL_MS = 9 * 24 * 60 * 60 * 1000;

interface ShiprocketConfig {
  email: string;
  password: string;
  baseUrl: string;
  pickupLocation: string;
}

interface CachedShiprocketToken {
  cacheKey: string;
  token: string;
  expiresAtMs: number;
}

let cachedToken: CachedShiprocketToken | null = null;

function readShiprocketConfig(): ShiprocketConfig | null {
  const email = process.env.SHIPROCKET_API_EMAIL?.trim();
  const password = process.env.SHIPROCKET_API_PASSWORD?.trim();
  if (!email || !password) {
    return null;
  }

  return {
    email,
    password,
    baseUrl: (
      process.env.SHIPROCKET_API_BASE_URL?.trim() ||
      "https://apiv2.shiprocket.in/v1/external"
    ).replace(/\/+$/, ""),
    pickupLocation: process.env.SHIPROCKET_PICKUP_LOCATION?.trim() || "Primary",
  };
}

export function getShiprocketMissingEnvVars(): string[] {
  const missing: string[] = [];
  if (!process.env.SHIPROCKET_API_EMAIL?.trim()) missing.push("SHIPROCKET_API_EMAIL");
  if (!process.env.SHIPROCKET_API_PASSWORD?.trim()) missing.push("SHIPROCKET_API_PASSWORD");
  if (!process.env.SHIPROCKET_WEBHOOK_SECRET?.trim()) missing.push("SHIPROCKET_WEBHOOK_SECRET");
  return missing;
}

/**
 * Shiprocket's standard API affects real-time account data unless the merchant
 * explicitly holds an isolated sandbox. Guard live calls in code.
 */
export function areLiveShiprocketCallsAllowed(): boolean {
  const explicitOptIn = process.env.SHIPROCKET_ALLOW_LIVE_CALLS?.trim() === "true";
  if (!explicitOptIn) return false;

  const isIsolatedSandbox = process.env.SHIPROCKET_ISOLATED_SANDBOX?.trim() === "true";
  return process.env.NODE_ENV === "production" || isIsolatedSandbox;
}

export class ShiprocketProvider implements ShippingProvider {
  readonly providerId = "shiprocket" as const;

  isConfigured(): boolean {
    return readShiprocketConfig() !== null;
  }

  private async authenticate(
    config: ShiprocketConfig,
    forceRefresh = false
  ): Promise<string> {
    const cacheKey = `${config.baseUrl}:${config.email}`;
    const now = Date.now();
    if (
      !forceRefresh &&
      cachedToken &&
      cachedToken.cacheKey === cacheKey &&
      cachedToken.expiresAtMs > now
    ) {
      return cachedToken.token;
    }

    let response: Response;
    try {
      response = await fetch(`${config.baseUrl}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: config.email,
          password: config.password,
        }),
        signal: AbortSignal.timeout(SHIPROCKET_TIMEOUT_MS),
      });
    } catch (err) {
      if (err instanceof Error && err.name === "TimeoutError") {
        throw new ShippingProviderError(
          "timeout",
          "Shiprocket authentication timed out.",
          true
        );
      }
      throw new ShippingProviderError(
        "provider_error",
        "Unable to reach Shiprocket authentication API.",
        true
      );
    }

    if (response.status === 401 || response.status === 403) {
      throw new ShippingProviderError(
        "auth_failed",
        "Shiprocket API credentials were rejected.",
        false,
        response.status
      );
    }

    if (!response.ok) {
      throw new ShippingProviderError(
        "provider_error",
        `Shiprocket authentication failed (${response.status}).`,
        response.status >= 500,
        response.status
      );
    }

    const data = (await response.json()) as { token?: string };
    if (!data.token) {
      throw new ShippingProviderError(
        "auth_failed",
        "Shiprocket authentication response did not include a token."
      );
    }

    cachedToken = {
      cacheKey,
      token: data.token,
      expiresAtMs: now + TOKEN_TTL_MS,
    };

    return data.token;
  }

  private async requestWithAuth(
    path: string,
    init: RequestInit
  ): Promise<Response> {
    const config = readShiprocketConfig();
    if (!config) {
      throw new ShippingProviderError(
        "unconfigured",
        "Shiprocket API credentials are not configured in .env."
      );
    }

    const token = await this.authenticate(config);
    const url = `${config.baseUrl}${path}`;

    let response: Response;
    try {
      response = await fetch(url, {
        ...init,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          ...(init.headers ?? {}),
        },
        signal: AbortSignal.timeout(SHIPROCKET_TIMEOUT_MS),
      });
    } catch (err) {
      if (err instanceof Error && err.name === "TimeoutError") {
        throw new ShippingProviderError("timeout", "Shiprocket API request timed out.", true);
      }
      throw new ShippingProviderError("provider_error", "Network error calling Shiprocket.", true);
    }

    if (response.status === 401) {
      const refreshed = await this.authenticate(config, true);
      response = await fetch(url, {
        ...init,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${refreshed}`,
          ...(init.headers ?? {}),
        },
        signal: AbortSignal.timeout(SHIPROCKET_TIMEOUT_MS),
      });
    }

    if (response.status === 429) {
      throw new ShippingProviderError("rate_limited", "Shiprocket API rate limit reached.", true, 429);
    }

    return response;
  }

  async checkServiceability(request: ServiceabilityRequest): Promise<ServiceabilityResult> {
    if (!areLiveShiprocketCallsAllowed()) {
      throw new ShippingProviderError(
        "live_blocked",
        "Live Shiprocket API calls are blocked in this environment. Use the mock shipping provider or explicitly opt in with SHIPROCKET_ALLOW_LIVE_CALLS=true."
      );
    }

    const params = new URLSearchParams({
      pickup_postcode: request.pickupPostcode,
      delivery_postcode: request.deliveryPostcode,
      weight: String(request.weightKg),
      cod: request.isCod ? "1" : "0",
    });

    const response = await this.requestWithAuth(
      `/courier/serviceability/?${params.toString()}`,
      { method: "GET" }
    );

    if (!response.ok) {
      throw new ShippingProviderError(
        "provider_error",
        `Shiprocket serviceability check failed (${response.status}).`,
        response.status >= 500,
        response.status
      );
    }

    const data = (await response.json()) as {
      data?: {
        available_courier_companies?: {
          courier_company_id?: number;
          courier_name?: string;
          estimated_delivery_days?: string | number;
          rate?: number;
          cod?: number;
        }[];
      };
    };

    const couriers = (data.data?.available_courier_companies ?? []).map((item) => ({
      courierId: String(item.courier_company_id ?? ""),
      courierName: item.courier_name ?? "Courier",
      estimatedDays:
        item.estimated_delivery_days !== undefined
          ? Number.parseInt(String(item.estimated_delivery_days), 10) || null
          : null,
      rateInr: typeof item.rate === "number" ? item.rate : null,
      codSupported: item.cod === 1,
    }));

    return {
      serviceable: couriers.length > 0,
      couriers,
      reason: couriers.length === 0 ? "No Shiprocket courier serves this PIN code." : undefined,
    };
  }

  async createShipmentOrder(
    request: CreateCarrierShipmentRequest
  ): Promise<CreateCarrierShipmentResult> {
    if (!areLiveShiprocketCallsAllowed()) {
      throw new ShippingProviderError(
        "live_blocked",
        "Creating real Shiprocket orders/shipments is blocked unless SHIPROCKET_ALLOW_LIVE_CALLS=true and production/isolated sandbox is configured. Use MockShippingProvider for development."
      );
    }

    const config = readShiprocketConfig();
    const [firstName, ...rest] = request.customerName.trim().split(/\s+/);
    const lastName = rest.join(" ") || "-";

    const response = await this.requestWithAuth("/orders/create/adhoc", {
      method: "POST",
      body: JSON.stringify({
        order_id: request.orderNumber,
        order_date: request.orderDateIso.slice(0, 19).replace("T", " "),
        pickup_location: request.pickupLocation || config?.pickupLocation || "Primary",
        billing_customer_name: firstName || request.customerName,
        billing_last_name: lastName,
        billing_address: request.shippingAddress,
        billing_city: request.shippingCity,
        billing_pincode: request.shippingPostalCode,
        billing_state: request.shippingState,
        billing_country: "India",
        billing_email: request.customerEmail || "no-reply@example.invalid",
        billing_phone: request.customerPhone,
        shipping_is_billing: true,
        order_items: request.items.map((item) => ({
          name: item.name,
          sku: item.sku,
          units: item.quantity,
          selling_price: item.unitPriceInr,
        })),
        payment_method: request.paymentMethod,
        sub_total: request.subtotalInr,
        length: request.lengthCm,
        breadth: request.breadthCm,
        height: request.heightCm,
        weight: request.weightKg,
      }),
    });

    if (!response.ok) {
      throw new ShippingProviderError(
        response.status === 422 ? "validation" : "provider_error",
        `Shiprocket ad-hoc order creation failed (${response.status}).`,
        response.status >= 500,
        response.status
      );
    }

    const data = (await response.json()) as {
      order_id?: number | string;
      shipment_id?: number | string;
      awb_code?: string | null;
      courier_name?: string | null;
    };

    if (!data.order_id || !data.shipment_id) {
      throw new ShippingProviderError(
        "provider_error",
        "Shiprocket returned an incomplete order/shipment response."
      );
    }

    return {
      provider: "shiprocket",
      carrierOrderId: String(data.order_id),
      carrierShipmentId: String(data.shipment_id),
      awbCode: data.awb_code || null,
      courierName: data.courier_name || null,
      labelUrl: null,
      deduplicated: false,
    };
  }

  async getTrackingByAwb(awbCode: string): Promise<CarrierTrackingResult> {
    if (!areLiveShiprocketCallsAllowed()) {
      throw new ShippingProviderError(
        "live_blocked",
        "Live Shiprocket tracking lookup is blocked in this environment."
      );
    }

    const response = await this.requestWithAuth(
      `/courier/track/awb/${encodeURIComponent(awbCode)}`,
      { method: "GET" }
    );

    if (!response.ok) {
      throw new ShippingProviderError(
        "provider_error",
        `Shiprocket tracking lookup failed (${response.status}).`,
        response.status >= 500,
        response.status
      );
    }

    const data = (await response.json()) as {
      tracking_data?: {
        track_url?: string;
        shipment_track?: {
          current_status?: string;
          courier_name?: string;
        }[];
        shipment_track_activities?: {
          activity?: string;
          location?: string;
          date?: string;
        }[];
      };
    };

    const current = data.tracking_data?.shipment_track?.[0];
    const rawLabel = current?.current_status || "PENDING";
    const events = (data.tracking_data?.shipment_track_activities ?? []).map((act) => ({
      status: act.activity ?? "Update",
      location: act.location ?? null,
      timestampIso: act.date ?? null,
    }));

    return {
      provider: "shiprocket",
      awbCode,
      normalizedStatus: mapShiprocketStatusToNormalized(rawLabel),
      rawStatusLabel: rawLabel,
      courierName: current?.courier_name ?? null,
      trackingUrl: data.tracking_data?.track_url ?? null,
      events,
    };
  }
}
