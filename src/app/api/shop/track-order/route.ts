import { NextResponse } from "next/server";
import { trackOrderLookupSchema } from "@/features/orders/schemas/checkout";
import { verifySameOriginRequest } from "@/lib/csrf";
import { lookupGuestOrder } from "@/server/orders/order-service";
import { checkPersistentRateLimit } from "@/server/security/rate-limit";

export async function POST(request: Request) {
  const originCheck = verifySameOriginRequest(request);
  if (!originCheck.ok) {
    return NextResponse.json({ error: originCheck.reason }, { status: 403 });
  }

  const rate = await checkPersistentRateLimit(request, "track-order", 5 * 60 * 1000, 15);
  if (rate.limited) {
    return NextResponse.json(
      { error: "Too many lookup attempts. Please wait a few minutes and try again." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
  }

  const parsed = trackOrderLookupSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Check your order number and mobile number." },
      { status: 400 }
    );
  }

  const order = await lookupGuestOrder(parsed.data.orderNumber, parsed.data.customerPhone);
  if (!order) {
    return NextResponse.json(
      {
        error:
          "We couldn’t find an order matching those details. Check your order number and 10-digit mobile number.",
      },
      { status: 404 }
    );
  }

  return NextResponse.json({ order }, { status: 200 });
}
