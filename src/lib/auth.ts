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

export const auth = betterAuth({
  appName: "Bedsheet Store Admin",
  baseURL: authUrl,
  secret: authSecret,
  trustedOrigins: [authUrl],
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
