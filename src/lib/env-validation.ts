export interface EnvValidationResult {
  ok: boolean;
  mode: "development" | "test" | "production";
  errors: string[];
  warnings: string[];
}

function isLocalhostUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return (
      parsed.hostname === "localhost" ||
      parsed.hostname === "127.0.0.1" ||
      parsed.hostname === "::1"
    );
  } catch {
    return false;
  }
}

export function validateEnvironment(
  env: Record<string, string | undefined> = process.env
): EnvValidationResult {
  const rawMode = env.NODE_ENV;
  const mode: EnvValidationResult["mode"] =
    rawMode === "production" ? "production" : rawMode === "test" ? "test" : "development";

  const errors: string[] = [];
  const warnings: string[] = [];

  const dbUrl = env.DATABASE_URL?.trim();
  const authUrl = env.BETTER_AUTH_URL?.trim();
  const authSecret = env.BETTER_AUTH_SECRET?.trim();

  if (!dbUrl) errors.push("DATABASE_URL is missing.");
  if (!authUrl) errors.push("BETTER_AUTH_URL is missing.");
  if (!authSecret) errors.push("BETTER_AUTH_SECRET is missing.");

  if (authSecret && authSecret.startsWith("generate-a-random-secret")) {
    errors.push("BETTER_AUTH_SECRET is still using the .env.example placeholder text.");
  }

  if (mode !== "production") {
    return { ok: errors.length === 0, mode, errors, warnings };
  }

  // Production-only strict fail-fast rules
  if (authSecret && authSecret.length < 32) {
    errors.push("BETTER_AUTH_SECRET must be at least 32 characters in production.");
  }

  if (dbUrl && isLocalhostUrl(dbUrl)) {
    errors.push("DATABASE_URL cannot point to localhost/127.0.0.1 in production.");
  }

  if (authUrl) {
    if (!authUrl.startsWith("https://")) {
      errors.push("BETTER_AUTH_URL must use https:// in production.");
    }
    if (isLocalhostUrl(authUrl)) {
      errors.push("BETTER_AUTH_URL cannot point to localhost in production.");
    }
  }

  const requiredStorageVars = [
    "STORAGE_BUCKET",
    "STORAGE_ENDPOINT",
    "STORAGE_ACCESS_KEY_ID",
    "STORAGE_SECRET_ACCESS_KEY",
    "STORAGE_PUBLIC_BASE_URL",
  ] as const;

  for (const key of requiredStorageVars) {
    if (!env[key]?.trim()) {
      errors.push(`${key} is required in production (local disk upload fallback is disabled).`);
    }
  }

  const shippingProvider = env.SHIPPING_PROVIDER?.trim().toLowerCase() || "manual";
  if (shippingProvider === "mock") {
    errors.push("SHIPPING_PROVIDER=mock is forbidden in production.");
  }
  if (env.SHIPROCKET_ISOLATED_SANDBOX?.trim() === "true") {
    errors.push("SHIPROCKET_ISOLATED_SANDBOX=true cannot be left enabled in production.");
  }

  const allowPlaceholderLaunch = env.ALLOW_PLACEHOLDER_LAUNCH?.trim() === "true";

  const notificationProvider = env.NOTIFICATION_PROVIDER?.trim().toLowerCase() || "mock";
  if (notificationProvider === "mock") {
    const msg =
      "NOTIFICATION_PROVIDER=mock is active in production; set a real provider before live launch.";
    if (allowPlaceholderLaunch) warnings.push(msg);
    else errors.push(msg);
  }

  const supportEmail = env.STORE_SUPPORT_EMAIL?.trim();
  if (!supportEmail || supportEmail.endsWith(".invalid")) {
    const msg =
      "STORE_SUPPORT_EMAIL is missing or still set to a .invalid placeholder for production.";
    if (allowPlaceholderLaunch) warnings.push(msg);
    else errors.push(msg);
  }

  const brandName = env.STORE_BRAND_NAME?.trim();
  if (!brandName || brandName.toLowerCase() === "maison loom") {
    const msg =
      "STORE_BRAND_NAME is unset or still set to the preview placeholder name.";
    if (allowPlaceholderLaunch) warnings.push(msg);
    else errors.push(msg);
  }

  if (env.PHONEPE_ENV?.trim().toLowerCase() === "sandbox" && env.PHONEPE_PROD_CLIENT_ID?.trim()) {
    errors.push("PHONEPE_ENV is still 'sandbox' while PHONEPE_PROD_CLIENT_ID is set.");
  }

  if (env.RAZORPAY_KEY_ID?.trim().startsWith("rzp_test_")) {
    const msg = "RAZORPAY_KEY_ID starts with rzp_test_ in production.";
    if (allowPlaceholderLaunch) warnings.push(msg);
    else errors.push(msg);
  }

  return {
    ok: errors.length === 0,
    mode,
    errors,
    warnings,
  };
}

export function assertValidProductionEnv(): EnvValidationResult {
  const result = validateEnvironment(process.env);
  if (
    process.env.NODE_ENV === "production" &&
    process.env.NEXT_PHASE !== "phase-production-build" &&
    !result.ok
  ) {
    throw new Error(
      `Production startup blocked due to invalid configuration:\n- ${result.errors.join("\n- ")}`
    );
  }
  return result;
}
