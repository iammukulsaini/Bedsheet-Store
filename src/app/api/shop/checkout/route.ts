import { NextResponse } from "next/server";
import { checkoutSubmitSchema } from "@/features/orders/schemas/checkout";
import { verifySameOriginRequest } from "@/lib/csrf";
import { logError } from "@/lib/logger";
import { OrderServiceError, placeGuestOrder } from "@/server/orders/order-service";
import { checkPersistentRateLimit } from "@/server/security/rate-limit";

export async function POST(request: Request) {
  const originCheck = verifySameOriginRequest(request);
  if (!originCheck.ok) {
    return NextResponse.json({ error: originCheck.reason }, { status: 403 });
  }

  const rate = await checkPersistentRateLimit(request, "checkout", 10 * 60 * 1000, 20);
  if (rate.limited) {
    return NextResponse.json(
      { error: "Too many checkout attempts. Please wait a moment before trying again." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = checkoutSubmitSchema.safeParse(body);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path.join(".") || "_form";
      if (!fieldErrors[key]) {
        fieldErrors[key] = issue.message;
      }
    }

    return NextResponse.json(
      {
        error: parsed.error.issues[0]?.message ?? "Please review your delivery details.",
        fieldErrors,
      },
      { status: 400 }
    );
  }

  try {
    const result = await placeGuestOrder(parsed.data);
    return NextResponse.json(result, { status: result.deduplicated ? 200 : 201 });
  } catch (error) {
    if (error instanceof OrderServiceError) {
      return NextResponse.json(
        { error: error.message, fieldErrors: error.fieldErrors },
        { status: error.statusCode }
      );
    }

    logError("checkout.unexpected_error", error);
    return NextResponse.json(
      { error: "Unable to place order right now. Please try again." },
      { status: 500 }
    );
  }
}
