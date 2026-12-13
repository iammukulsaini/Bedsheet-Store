import { NextResponse } from "next/server";
import {
  parsePhonePeWebhookPayload,
  verifyPhonePeWebhookHeaders,
} from "@/server/payments/phonepe-adapter";
import { applyNormalizedGatewayEvent } from "@/server/payments/payment-service";

export async function POST(request: Request) {
  const authHeader = request.headers.get("authorization");
  const verification = verifyPhonePeWebhookHeaders(authHeader);

  if (!verification.ok) {
    if (verification.reason === "unconfigured") {
      return NextResponse.json(
        { error: "PhonePe webhook credentials are not configured." },
        { status: 503 }
      );
    }
    return NextResponse.json({ error: "Invalid PhonePe webhook authorization." }, { status: 401 });
  }

  const rawBody = await request.text();
  let normalized;
  try {
    normalized = parsePhonePeWebhookPayload(rawBody);
  } catch {
    return NextResponse.json({ error: "Malformed PhonePe webhook JSON." }, { status: 400 });
  }

  if (!normalized) {
    return NextResponse.json({ success: true, outcome: "ignored_event_type" }, { status: 200 });
  }

  const result = await applyNormalizedGatewayEvent(normalized);
  return NextResponse.json({ success: true, ...result }, { status: 200 });
}
