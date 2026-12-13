import { NextResponse } from "next/server";
import { z } from "zod";
import {
  cancelAbandonedOnlineAttempt,
  PaymentServiceError,
} from "@/server/payments/payment-service";

const cancelSchema = z.object({
  orderNumber: z.string().trim().min(1),
  receiptToken: z.string().trim().min(1),
  reason: z.string().trim().max(240).optional(),
});

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = cancelSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid cancellation request." }, { status: 400 });
  }

  try {
    const result = await cancelAbandonedOnlineAttempt(parsed.data);
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    if (error instanceof PaymentServiceError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    return NextResponse.json(
      { error: "Could not release payment attempt." },
      { status: 500 }
    );
  }
}
