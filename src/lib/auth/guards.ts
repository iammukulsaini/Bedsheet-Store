import "server-only";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { ADMIN_SIGN_IN_PATH } from "@/lib/routes";

export async function requireAdmin() {
  const session = await auth.api.getSession({ headers: await headers() });

  if (!session || session.user.role !== "admin") {
    redirect(ADMIN_SIGN_IN_PATH);
  }

  return session;
}

/** Validates admin session for API Route Handlers without redirecting. */
export async function requireAdminApi() {
  const session = await auth.api.getSession({ headers: await headers() });

  if (!session) {
    return {
      session: null,
      errorResponse: NextResponse.json({ error: "Authentication required." }, { status: 401 }),
    };
  }

  if (session.user.role !== "admin") {
    return {
      session: null,
      errorResponse: NextResponse.json({ error: "Admin access required." }, { status: 403 }),
    };
  }

  return { session, errorResponse: null };
}
