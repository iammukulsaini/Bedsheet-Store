import { NextResponse } from "next/server";
import { applyNormalizedCarrierWebhook } from "@/server/shipping/fulfilment-service";
import {
  parseShiprocketWebhookPayload,
  verifyShiprocketWebhookApiKey,
} from "@/server/shipping/shiprocket-webhook";

type SupportedWebhookProvider = "carrier" | "shiprocket" | "mock";

function parseProviderParam(raw: string): SupportedWebhookProvider | null {
  const normalized = raw.trim().toLowerCase();
  if (normalized === "carrier" || normalized === "shiprocket" || normalized === "mock") {
    return normalized;
  }
  return null;
}

export async function POST(
  request: Request,
  context: { params: Promise<{ provider: string }> }
) {
  const { provider: rawProvider } = await context.params;
  const provider = parseProviderParam(rawProvider);
  if (!provider) {
    return NextResponse.json({ error: "Unknown shipping webhook provider." }, { status: 404 });
  }

  const configuredSecret =
    provider === "mock"
      ? process.env.MOCK_SHIPPING_WEBHOOK_SECRET?.trim() ||
        process.env.SHIPROCKET_WEBHOOK_SECRET?.trim()
      : process.env.SHIPROCKET_WEBHOOK_SECRET?.trim();

  const verification = verifyShiprocketWebhookApiKey(
    request.headers.get("x-api-key"),
    configuredSecret
  );

  if (!verification.ok) {
    if (verification.reason === "unconfigured") {
      return NextResponse.json(
        { error: "Shipping webhook secret is not configured." },
        { status: 503 }
      );
    }
    return NextResponse.json({ error: "Invalid shipping webhook secret." }, { status: 401 });
  }

  const rawBody = await request.text();
  let normalized;
  try {
    normalized = parseShiprocketWebhookPayload(rawBody);
  } catch {
    return NextResponse.json({ error: "Malformed shipping webhook JSON." }, { status: 400 });
  }

  if (!normalized) {
    return NextResponse.json({ success: true, outcome: "ignored_unrecognized" }, { status: 200 });
  }

  const result = await applyNormalizedCarrierWebhook({
    ...normalized,
    provider: provider === "mock" ? "mock" : "shiprocket",
  });

  return NextResponse.json({ success: true, ...result }, { status: 200 });
}
