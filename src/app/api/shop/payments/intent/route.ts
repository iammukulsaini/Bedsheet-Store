import { NextResponse } from "next/server";
import { z } from "zod";
import {
  createOnlinePaymentAttempt,
  PaymentServiceError,
} from "@/server/payments/payment-service";

const intentSchema = z.object({
  orderNumber: z.string().trim().min(1),
  receiptToken: z.string().trim().min(1),
  provider: z.enum(["phonepe", "razorpay"]).optional(),
});

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = intentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Missing order or receipt token." }, { status: 400 });
  }

  try {
    const gatewaySession = await createOnlinePaymentAttempt(parsed.data);
    return NextResponse.json(gatewaySession, { status: 200 });
  } catch (error) {
    if (error instanceof PaymentServiceError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    return NextResponse.json(
      { error: "Unable to initialize gateway payment right now." },
      { status: 500 }
    );
  }
}
