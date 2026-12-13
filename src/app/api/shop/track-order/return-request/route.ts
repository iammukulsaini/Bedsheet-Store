import { NextResponse } from "next/server";
import { guestReturnRequestSchema } from "@/features/operations/schemas/operations";
import { normalizeIndianPhone } from "@/features/orders/schemas/checkout";
import { verifySameOriginRequest } from "@/lib/csrf";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import {
  createReturnRequest,
  ReturnsServiceError,
} from "@/server/operations/returns-service";
import { checkPersistentRateLimit } from "@/server/security/rate-limit";

export async function POST(request: Request) {
  const originCheck = verifySameOriginRequest(request);
  if (!originCheck.ok) {
    return NextResponse.json({ error: originCheck.reason }, { status: 403 });
  }

  const rate = await checkPersistentRateLimit(request, "return-request", 10 * 60 * 1000, 10);
  if (rate.limited) {
    return NextResponse.json(
      { error: "Too many requests. Please wait a few minutes and try again." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
  }

  const parsed = guestReturnRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Review your return request details." },
      { status: 400 }
    );
  }

  const order = await prisma.order.findUnique({
    where: { orderNumber: parsed.data.orderNumber },
    include: { items: true },
  });

  if (!order || normalizeIndianPhone(order.customerPhone) !== parsed.data.customerPhone) {
    return NextResponse.json(
      {
        error:
          "We couldn’t find an order matching those details. Check your order number and 10-digit mobile number.",
      },
      { status: 404 }
    );
  }

  const requestedItems =
    parsed.data.items && parsed.data.items.length > 0
      ? parsed.data.items
      : order.items.map((item) => ({
          orderItemId: item.id,
          quantity: item.quantity,
        }));

  try {
    const result = await createReturnRequest({
      orderId: order.id,
      type: parsed.data.type,
      reason: parsed.data.reason,
      customerNote: parsed.data.customerNote,
      items: requestedItems,
      requestedBy: `guest:${order.orderNumber}`,
      enforceWindow: true,
      idempotencyKey: parsed.data.idempotencyKey,
    });

    return NextResponse.json(
      {
        deduplicated: result.deduplicated,
        returnRequest: {
          id: result.request.id,
          type: result.request.type,
          status: result.request.status,
          reason: result.request.reason,
          stockOutcome: result.request.stockOutcome,
          refundAmount: result.request.refundAmount,
          refundedAt: result.request.refundedAt,
          createdAt: result.request.createdAt,
        },
      },
      { status: result.deduplicated ? 200 : 201 }
    );
  } catch (error) {
    if (error instanceof ReturnsServiceError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    logError("return_request.unexpected_error", error, { orderId: order.id });
    return NextResponse.json(
      { error: "Could not submit return request right now. Please try again shortly." },
      { status: 500 }
    );
  }
}
