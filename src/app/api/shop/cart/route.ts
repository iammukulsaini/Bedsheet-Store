import { NextResponse } from "next/server";
import { cartPreviewSchema } from "@/features/orders/schemas/checkout";
import { hydrateCartFromServer } from "@/server/orders/order-service";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = cartPreviewSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid cart request." },
      { status: 400 }
    );
  }

  const summary = await hydrateCartFromServer(parsed.data.items, parsed.data.couponCode);
  return NextResponse.json(summary, { status: 200 });
}
