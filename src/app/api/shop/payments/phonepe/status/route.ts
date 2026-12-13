import { NextResponse } from "next/server";
import { z } from "zod";
import {
  PaymentServiceError,
  verifyPhonePeOrderStatusAndSync,
} from "@/server/payments/payment-service";

const phonePeStatusSchema = z.object({
  orderNumber: z.string().trim().min(1),
  receiptToken: z.string().trim().min(1),
});

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = phonePeStatusSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Missing order or receipt token." }, { status: 400 });
  }

  try {
    const result = await verifyPhonePeOrderStatusAndSync(parsed.data);
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    if (error instanceof PaymentServiceError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    return NextResponse.json(
      { error: "Unable to verify payment status with PhonePe right now." },
      { status: 502 }
    );
  }
}
