import { NextResponse } from "next/server";
import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/lib/auth";
import { verifySameOriginRequest } from "@/lib/csrf";
import { checkPersistentRateLimit } from "@/server/security/rate-limit";

const handler = toNextJsHandler(auth);

export const GET = handler.GET;

export async function POST(request: Request) {
  const originCheck = verifySameOriginRequest(request);
  if (!originCheck.ok) {
    return NextResponse.json({ error: originCheck.reason }, { status: 403 });
  }

  const pathname = new URL(request.url).pathname;
  if (pathname.includes("/sign-in") || pathname.includes("/sign-up")) {
    const rate = await checkPersistentRateLimit(request, "auth-signin", 10 * 60 * 1000, 15);
    if (rate.limited) {
      return NextResponse.json(
        { error: "Too many sign-in attempts. Please wait a few minutes and try again." },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }
  }

  return handler.POST(request);
}
