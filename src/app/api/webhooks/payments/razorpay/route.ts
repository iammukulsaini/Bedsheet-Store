import { NextResponse } from "next/server";
import { applyNormalizedGatewayEvent } from "@/server/payments/payment-service";
import {
  parseRazorpayWebhookPayload,
  verifyRazorpayWebhookSignature,
} from "@/server/payments/razorpay-adapter";

export async function POST(request: Request) {
  const rawBody = await request.text();
  const signature = request.headers.get("x-razorpay-signature");
  const verification = verifyRazorpayWebhookSignature(rawBody, signature);

  if (!verification.ok) {
    if (verification.reason === "unconfigured") {
      return NextResponse.json(
        { error: "Webhook secret is not configured." },
        { status: 503 }
      );
    }
    return NextResponse.json({ error: "Invalid webhook signature." }, { status: 401 });
  }

  let normalized;
  try {
    normalized = parseRazorpayWebhookPayload(
      rawBody,
      request.headers.get("x-razorpay-event-id")
    );
  } catch {
    return NextResponse.json({ error: "Malformed webhook JSON." }, { status: 400 });
  }

  if (!normalized) {
    return NextResponse.json({ ok: true, outcome: "ignored_event_type" }, { status: 200 });
  }

  const result = await applyNormalizedGatewayEvent(normalized);
  return NextResponse.json({ ok: true, ...result }, { status: 200 });
}
