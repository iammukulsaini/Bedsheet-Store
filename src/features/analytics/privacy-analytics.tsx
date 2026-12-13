import Script from "next/script";

/**
 * Privacy-respecting analytics integration hook (inactive by default).
 * Loads only when NEXT_PUBLIC_ANALYTICS_PROVIDER ("plausible" | "umami")
 * and required public domain/ID env vars are explicitly set.
 * Avoids ad trackers, third-party cookies, and PII collection.
 */
export function PrivacyAnalytics() {
  const provider = process.env.NEXT_PUBLIC_ANALYTICS_PROVIDER?.trim().toLowerCase();

  if (provider === "plausible") {
    const domain = process.env.NEXT_PUBLIC_PLAUSIBLE_DOMAIN?.trim();
    const src =
      process.env.NEXT_PUBLIC_PLAUSIBLE_SCRIPT_URL?.trim() ||
      "https://plausible.io/js/script.js";
    if (!domain) return null;
    return <Script defer data-domain={domain} src={src} strategy="afterInteractive" />;
  }

  if (provider === "umami") {
    const websiteId = process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID?.trim();
    const src = process.env.NEXT_PUBLIC_UMAMI_SCRIPT_URL?.trim();
    if (!websiteId || !src) return null;
    return <Script defer data-website-id={websiteId} src={src} strategy="afterInteractive" />;
  }

  return null;
}
