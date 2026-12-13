import "server-only";

import { MockShippingProvider } from "@/server/shipping/mock-shipping-provider";
import {
  areLiveShiprocketCallsAllowed,
  getShiprocketMissingEnvVars,
  ShiprocketProvider,
} from "@/server/shipping/shiprocket-adapter";
import type {
  ShippingProvider,
  ShippingProviderId,
  ShippingProviderPublicStatus,
} from "@/server/shipping/shipping-provider";

const sharedMockProvider = new MockShippingProvider();

function readConfiguredShippingProvider(): ShippingProviderId {
  const raw = process.env.SHIPPING_PROVIDER?.trim().toLowerCase();
  if (raw === "mock" || raw === "shiprocket") {
    return raw;
  }
  return "manual";
}

export function getShippingProviderPublicStatus(): ShippingProviderPublicStatus {
  const activeProvider = readConfiguredShippingProvider();
  const missingEnvVars = getShiprocketMissingEnvVars();
  const liveCallsAllowed = areLiveShiprocketCallsAllowed();
  const isolatedSandboxConfigured =
    process.env.SHIPROCKET_ISOLATED_SANDBOX?.trim() === "true";

  const configured =
    activeProvider === "manual" || activeProvider === "mock"
      ? true
      : missingEnvVars.length === 0;

  return {
    activeProvider,
    configured,
    liveCallsAllowed,
    isolatedSandboxConfigured,
    missingEnvVars,
  };
}

export function getShippingProvider(): ShippingProvider | null {
  const active = readConfiguredShippingProvider();
  if (active === "mock") {
    return sharedMockProvider;
  }
  if (active === "shiprocket") {
    return new ShiprocketProvider();
  }
  // "manual": Phase 8 manual dispatch fallback (no external carrier provider)
  return null;
}
