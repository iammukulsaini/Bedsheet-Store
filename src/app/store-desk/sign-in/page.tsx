import { Suspense } from "react";
import type { Metadata } from "next";
import { SignInForm } from "@/features/auth/components/sign-in-form";
import { ADMIN_BASE_PATH, sanitizeAdminCallbackUrl } from "@/lib/routes";

export const metadata: Metadata = {
  title: "Admin Sign In",
  robots: { index: false, follow: false },
};

export default function StoreDeskSignInPage({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: string | string[] }>;
}) {
  return (
    <Suspense fallback={<SignInForm callbackUrl={ADMIN_BASE_PATH} />}>
      <SignInWithCallback searchParams={searchParams} />
    </Suspense>
  );
}

async function SignInWithCallback({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: string | string[] }>;
}) {
  const params = await searchParams;
  return <SignInForm callbackUrl={sanitizeAdminCallbackUrl(params.callbackUrl)} />;
}
