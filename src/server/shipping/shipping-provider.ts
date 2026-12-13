export type ShippingProviderId = "manual" | "mock" | "shiprocket";

export type NormalizedShipmentStatus =
  | "PENDING"
  | "PACKED"
  | "PICKED_UP"
  | "IN_TRANSIT"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "EXCEPTION"
  | "RETURNED";

export type ShippingErrorCode =
  | "unconfigured"
  | "live_blocked"
  | "auth_failed"
  | "timeout"
  | "rate_limited"
  | "validation"
  | "provider_error";

export class ShippingProviderError extends Error {
  readonly code: ShippingErrorCode;
  readonly retryable: boolean;
  readonly statusCode?: number;

  constructor(
    code: ShippingErrorCode,
    message: string,
    retryable = false,
    statusCode?: number
  ) {
    super(message);
    this.name = "ShippingProviderError";
    this.code = code;
    this.retryable = retryable;
    this.statusCode = statusCode;
  }
}

export interface ServiceabilityRequest {
  pickupPostcode: string;
  deliveryPostcode: string;
  weightKg: number;
  isCod: boolean;
}

export interface CourierOption {
  courierId: string;
  courierName: string;
  estimatedDays: number | null;
  rateInr: number | null;
  codSupported: boolean;
}

export interface ServiceabilityResult {
  serviceable: boolean;
  couriers: CourierOption[];
  reason?: string;
}

export interface CreateCarrierShipmentItem {
  name: string;
  sku: string;
  quantity: number;
  unitPriceInr: number;
}

export interface CreateCarrierShipmentRequest {
  orderNumber: string;
  orderDateIso: string;
  pickupLocation: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string | null;
  shippingAddress: string;
  shippingCity: string;
  shippingState: string;
  shippingPostalCode: string;
  paymentMethod: "Prepaid" | "COD";
  subtotalInr: number;
  lengthCm: number;
  breadthCm: number;
  heightCm: number;
  weightKg: number;
  items: CreateCarrierShipmentItem[];
}

export interface CreateCarrierShipmentResult {
  provider: ShippingProviderId;
  carrierOrderId: string;
  carrierShipmentId: string;
  awbCode: string | null;
  courierName: string | null;
  labelUrl: string | null;
  deduplicated: boolean;
}

export interface CarrierTrackingEvent {
  status: string;
  location: string | null;
  timestampIso: string | null;
}

export interface CarrierTrackingResult {
  provider: ShippingProviderId;
  awbCode: string;
  normalizedStatus: NormalizedShipmentStatus;
  rawStatusLabel: string;
  courierName: string | null;
  trackingUrl: string | null;
  events: CarrierTrackingEvent[];
}

export interface NormalizedShippingWebhookEvent {
  provider: ShippingProviderId;
  externalEventId: string;
  awbCode: string | null;
  orderNumberHint: string | null;
  normalizedStatus: NormalizedShipmentStatus;
  rawStatusLabel: string;
  courierName: string | null;
  trackingUrl: string | null;
  occurredAtIso: string | null;
  summary: string;
}

export interface ShippingProviderPublicStatus {
  activeProvider: ShippingProviderId;
  configured: boolean;
  liveCallsAllowed: boolean;
  isolatedSandboxConfigured: boolean;
  missingEnvVars: string[];
}

export interface ShippingProvider {
  readonly providerId: ShippingProviderId;
  isConfigured(): boolean;
  checkServiceability(request: ServiceabilityRequest): Promise<ServiceabilityResult>;
  createShipmentOrder(
    request: CreateCarrierShipmentRequest
  ): Promise<CreateCarrierShipmentResult>;
  getTrackingByAwb(awbCode: string): Promise<CarrierTrackingResult>;
}
