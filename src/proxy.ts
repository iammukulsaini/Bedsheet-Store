import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";
import {
  ADMIN_BASE_PATH,
  ADMIN_SIGN_IN_PATH,
  resolveShopRedirectPath,
} from "@/lib/routes";

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  const shopTarget = resolveShopRedirectPath(pathname);
  if (shopTarget) {
    const redirectUrl = new URL(shopTarget, request.url);
    redirectUrl.search = request.nextUrl.search;
    return NextResponse.redirect(redirectUrl, 308);
  }

  if (
    (pathname === ADMIN_BASE_PATH || pathname.startsWith(`${ADMIN_BASE_PATH}/`)) &&
    pathname !== ADMIN_SIGN_IN_PATH &&
    !pathname.startsWith(`${ADMIN_SIGN_IN_PATH}/`)
  ) {
    if (!getSessionCookie(request)) {
      const signInUrl = new URL(ADMIN_SIGN_IN_PATH, request.url);
      const target = `${pathname}${request.nextUrl.search}`;
      signInUrl.searchParams.set("callbackUrl", target);
      return NextResponse.redirect(signInUrl);
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/store-desk", "/store-desk/:path*", "/shop", "/shop/:path*"],
};
