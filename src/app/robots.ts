import type { MetadataRoute } from "next";

function resolveBaseUrl(): string {
  return (process.env.BETTER_AUTH_URL?.trim() || "http://localhost:3000").replace(/\/+$/, "");
}

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: ["/", "/products", "/track-order"],
      disallow: ["/api/", "/cart", "/checkout", "/orders/"],
    },
    sitemap: `${resolveBaseUrl()}/sitemap.xml`,
  };
}
