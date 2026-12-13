import { betterAuth } from "better-auth/minimal";
import { prismaAdapter } from "@better-auth/prisma-adapter";
import { nextCookies } from "better-auth/next-js";
import { admin } from "better-auth/plugins";
import { prisma } from "@/lib/prisma-instance";

const authSecret = process.env.BETTER_AUTH_SECRET;
const authUrl = process.env.BETTER_AUTH_URL;

if (!authSecret) {
  throw new Error("BETTER_AUTH_SECRET is not set. Check your local .env file.");
}

if (!authUrl) {
  throw new Error("BETTER_AUTH_URL is not set. Check your local .env file.");
}

function normalizeOriginOrPattern(raw: string | undefined): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  if (trimmed.includes("*") || trimmed.includes("?")) {
    return trimmed.replace(/\/+$/, "");
  }
  try {
    const withProtocol = trimmed.includes("://") ? trimmed : `https://${trimmed}`;
    return new URL(withProtocol).origin;
  } catch {
    return null;
  }
}

const extraTrustedOrigins = (process.env.AUTH_TRUSTED_ORIGINS ?? "")
  .split(",")
  .map((entry) => normalizeOriginOrPattern(entry))
  .filter((origin): origin is string => Boolean(origin));

const normalizedAuthOrigin = normalizeOriginOrPattern(authUrl) ?? authUrl;
const trustedOrigins = Array.from(
  new Set(
    [
      normalizedAuthOrigin,
      normalizeOriginOrPattern(process.env.NEXT_PUBLIC_SITE_URL),
      ...extraTrustedOrigins,
    ].filter((origin): origin is string => Boolean(origin))
  )
);

export const auth = betterAuth({
  appName: "Bedsheet Store Admin",
  baseURL: normalizedAuthOrigin,
  secret: authSecret,
  trustedOrigins,
  database: prismaAdapter(prisma, { provider: "postgresql" }),
  emailAndPassword: {
    enabled: true,
    disableSignUp: true,
    minPasswordLength: 12,
    maxPasswordLength: 128,
  },
  plugins: [admin(), nextCookies()],
  advanced: {
    useSecureCookies: process.env.NODE_ENV === "production",
  },
});
