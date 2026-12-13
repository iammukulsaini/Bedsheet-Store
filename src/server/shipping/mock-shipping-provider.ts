import {
  ShippingProviderError,
  type CarrierTrackingResult,
  type CreateCarrierShipmentRequest,
  type CreateCarrierShipmentResult,
  type NormalizedShippingWebhookEvent,
  type ServiceabilityRequest,
  type ServiceabilityResult,
  type ShippingProvider,
} from "./shipping-provider.ts";
import { parseShiprocketWebhookPayload } from "./shiprocket-webhook.ts";

export type MockScenarioMode =
  | "success"
  | "transient_failure_then_success"
  | "permanent_failure"
  | "unserviceable";

/**
 * In-memory mock ShippingProvider for Phase 7B verification.
 * Exercises serviceability, idempotent shipment creation, retry recovery,
 * tracking, and duplicate/out-of-order webhook normalization with zero network calls.
 */
export class MockShippingProvider implements ShippingProvider {
  readonly providerId = "mock" as const;

  private readonly createdByOrderNumber = new Map<string, CreateCarrierShipmentResult>();
  private readonly processedWebhookIds = new Set<string>();
  private readonly attemptCounts = new Map<string, number>();
  private scenarioMode: MockScenarioMode = "success";

  setScenarioMode(mode: MockScenarioMode) {
    this.scenarioMode = mode;
  }

  isConfigured(): boolean {
    return true;
  }

  async checkServiceability(request: ServiceabilityRequest): Promise<ServiceabilityResult> {
    if (
      this.scenarioMode === "unserviceable" ||
      request.deliveryPostcode.startsWith("999")
    ) {
      return {
        serviceable: false,
        couriers: [],
        reason: "Mock courier does not service this PIN code.",
      };
    }

    return {
      serviceable: true,
      couriers: [
        {
          courierId: "mock-delhivery-surface",
          courierName: "Mock Surface Express",
          estimatedDays: 4,
          rateInr: request.isCod ? 95 : 70,
          codSupported: true,
        },
        {
          courierId: "mock-bluedart-air",
          courierName: "Mock Air Priority",
          estimatedDays: 2,
          rateInr: 120,
          codSupported: !request.isCod,
        },
      ],
    };
  }

  async createShipmentOrder(
    request: CreateCarrierShipmentRequest
  ): Promise<CreateCarrierShipmentResult> {
    const existing = this.createdByOrderNumber.get(request.orderNumber);
    if (existing) {
      return { ...existing, deduplicated: true };
    }

    const attempts = (this.attemptCounts.get(request.orderNumber) ?? 0) + 1;
    this.attemptCounts.set(request.orderNumber, attempts);

    if (this.scenarioMode === "permanent_failure") {
      throw new ShippingProviderError(
        "validation",
        "Mock permanent error: invalid pickup warehouse configuration.",
        false,
        422
      );
    }

    if (this.scenarioMode === "transient_failure_then_success" && attempts === 1) {
      throw new ShippingProviderError(
        "timeout",
        "Mock transient timeout on first attempt; safe to retry.",
        true,
        504
      );
    }

    const suffix = request.orderNumber.replace(/[^A-Z0-9]/gi, "").slice(-8).toUpperCase();
    const result: CreateCarrierShipmentResult = {
      provider: "mock",
      carrierOrderId: `MOCK-ORD-${suffix}`,
      carrierShipmentId: `MOCK-SHP-${suffix}`,
      awbCode: `MOCKAWB${suffix}`,
      courierName: "Mock Surface Express",
      labelUrl: `https://mock-carrier.invalid/labels/${suffix}.pdf`,
      deduplicated: false,
    };

    this.createdByOrderNumber.set(request.orderNumber, result);
    return result;
  }

  async getTrackingByAwb(awbCode: string): Promise<CarrierTrackingResult> {
    return {
      provider: "mock",
      awbCode,
      normalizedStatus: "IN_TRANSIT",
      rawStatusLabel: "In Transit",
      courierName: "Mock Surface Express",
      trackingUrl: `https://mock-carrier.invalid/track/${encodeURIComponent(awbCode)}`,
      events: [
        {
          status: "Picked up from studio",
          location: "Bengaluru Hub",
          timestampIso: "2026-12-11T09:00:00.000Z",
        },
        {
          status: "In Transit",
          location: "Destination Hub",
          timestampIso: "2026-12-11T15:30:00.000Z",
        },
      ],
    };
  }

  processMockWebhook(rawBody: string): {
    outcome: "applied" | "deduplicated" | "ignored";
    event: NormalizedShippingWebhookEvent | null;
  } {
    const event = parseShiprocketWebhookPayload(rawBody);
    if (!event) {
      return { outcome: "ignored", event: null };
    }

    if (this.processedWebhookIds.has(event.externalEventId)) {
      return { outcome: "deduplicated", event };
    }

    this.processedWebhookIds.add(event.externalEventId);
    return { outcome: "applied", event };
  }
}
