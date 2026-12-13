"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { ADMIN_SIGN_IN_PATH } from "@/lib/routes";

export async function signOutAction() {
  await auth.api.signOut({ headers: await headers() });
  redirect(ADMIN_SIGN_IN_PATH);
}
