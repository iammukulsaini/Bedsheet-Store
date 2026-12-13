function normalizeOrigin(raw: string | null | undefined): string | null {
  if (!raw?.trim()) return null;
  try {
    return new URL(raw).origin;
  } catch {
    return null;
  }
}

/**
 * Verifies same-origin requests on mutating browser API routes to defend against CSRF.
 * Explicitly rejects `sec-fetch-site: cross-site` or mismatched `Origin` headers.
 */
export function verifySameOriginRequest(
  request: Request,
  configuredBaseUrl: string | undefined = process.env.BETTER_AUTH_URL
): { ok: true } | { ok: false; reason: string } {
  const fetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (fetchSite === "cross-site") {
    return { ok: false, reason: "Cross-site state-changing request rejected." };
  }

  const originHeader = normalizeOrigin(request.headers.get("origin"));
  const refererOrigin = originHeader ?? normalizeOrigin(request.headers.get("referer"));
  if (!refererOrigin) {
    // Non-browser curl/API invocations without Origin/Referer/cross-site headers are permitted
    // unless Origin was required by browser; browsers always send Origin or Sec-Fetch-Site on POST.
    return { ok: true };
  }

  const allowedOrigins = new Set<string>();
  const configuredOrigin = normalizeOrigin(configuredBaseUrl);
  if (configuredOrigin) allowedOrigins.add(configuredOrigin);

  const host =
    request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
    request.headers.get("host")?.trim();
  const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || "http";

  if (host) {
    allowedOrigins.add(`${proto}://${host}`);
    if (proto !== "https") allowedOrigins.add(`https://${host}`);
  }

  try {
    allowedOrigins.add(new URL(request.url).origin);
  } catch {
    // ignore malformed request.url
  }

  if (allowedOrigins.has(refererOrigin)) {
    return { ok: true };
  }

  return { ok: false, reason: "Origin mismatch on state-changing request." };
}
