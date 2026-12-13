import "server-only";

import type {
  OnlineGatewayProvider,
  PaymentGatewayPublicStatus,
} from "@/features/payments/types";
import { getCodPolicy } from "@/features/payments/constants";
import { getPhonePePublicStatus } from "@/server/payments/phonepe-adapter";
import { getRazorpayPublicStatus } from "@/server/payments/razorpay-adapter";

function readConfiguredMode(): "auto" | "phonepe" | "razorpay" | "both" {
  const raw = process.env.PAYMENT_GATEWAY?.trim().toLowerCase();
  if (raw === "phonepe" || raw === "razorpay" || raw === "both") {
    return raw;
  }
  return "auto";
}

export function getPaymentGatewaysPublicStatus(): PaymentGatewayPublicStatus {
  const configuredMode = readConfiguredMode();
  const razorpay = getRazorpayPublicStatus();
  const phonepe = getPhonePePublicStatus();

  const activeProviders: OnlineGatewayProvider[] = [];

  if (configuredMode === "phonepe") {
    if (phonepe.configured) activeProviders.push("phonepe");
  } else if (configuredMode === "razorpay") {
    if (razorpay.configured) activeProviders.push("razorpay");
  } else {
    // "auto" or "both": expose whichever gateways have complete server credentials
    if (phonepe.configured) activeProviders.push("phonepe");
    if (razorpay.configured) activeProviders.push("razorpay");
  }

  return {
    configured: activeProviders.length > 0,
    activeProviders,
    defaultProvider: activeProviders[0] ?? null,
    configuredMode,
    razorpay,
    phonepe,
    codPolicy: getCodPolicy(),
  };
}

export function resolveOnlineGatewayProvider(
  requested?: OnlineGatewayProvider | null
): OnlineGatewayProvider | null {
  const status = getPaymentGatewaysPublicStatus();
  if (requested) {
    return status.activeProviders.includes(requested) ? requested : null;
  }
  return status.defaultProvider;
}
