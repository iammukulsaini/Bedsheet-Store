import { NextResponse } from "next/server";
import { z } from "zod";
import {
  PaymentServiceError,
  verifyCheckoutOnlinePayment,
} from "@/server/payments/payment-service";

const verifySchema = z.object({
  orderNumber: z.string().trim().min(1),
  receiptToken: z.string().trim().min(1),
  gatewayOrderId: z.string().trim().min(1),
  gatewayPaymentId: z.string().trim().min(1),
  signature: z.string().trim().min(1),
});

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = verifySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid payment verification payload." }, { status: 400 });
  }

  try {
    const verified = await verifyCheckoutOnlinePayment(parsed.data);
    return NextResponse.json(verified, { status: 200 });
  } catch (error) {
    if (error instanceof PaymentServiceError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    return NextResponse.json(
      { error: "Unable to verify payment status from gateway." },
      { status: 502 }
    );
  }
}
