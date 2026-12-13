import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { prisma } from "@/lib/prisma";
import { STOREFRONT_ROUTES, storefrontProductPath } from "@/lib/routes";

function resolveBaseUrl(): string {
  return (
    process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
    process.env.BETTER_AUTH_URL?.trim() ||
    "http://localhost:3000"
  ).replace(/\/+$/, "");
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection();
  const baseUrl = resolveBaseUrl();
  const entries: MetadataRoute.Sitemap = [
    {
      url: `${baseUrl}${STOREFRONT_ROUTES.home}`,
      changeFrequency: "daily",
      priority: 1,
    },
    {
      url: `${baseUrl}${STOREFRONT_ROUTES.products}`,
      changeFrequency: "daily",
      priority: 0.9,
    },
    {
      url: `${baseUrl}${STOREFRONT_ROUTES.trackOrder}`,
      changeFrequency: "monthly",
      priority: 0.4,
    },
    { url: `${baseUrl}${STOREFRONT_ROUTES.shippingPolicy}`, changeFrequency: "monthly", priority: 0.3 },
    { url: `${baseUrl}${STOREFRONT_ROUTES.returnsPolicy}`, changeFrequency: "monthly", priority: 0.3 },
    { url: `${baseUrl}${STOREFRONT_ROUTES.privacy}`, changeFrequency: "monthly", priority: 0.3 },
    { url: `${baseUrl}${STOREFRONT_ROUTES.terms}`, changeFrequency: "monthly", priority: 0.3 },
    { url: `${baseUrl}${STOREFRONT_ROUTES.contact}`, changeFrequency: "monthly", priority: 0.3 },
  ];

  try {
    const publishedProducts = await prisma.product.findMany({
      where: {
        status: "ACTIVE",
        category: { isActive: true },
        variants: { some: { isActive: true } },
      },
      select: { slug: true, updatedAt: true },
      orderBy: { updatedAt: "desc" },
    });

    for (const product of publishedProducts) {
      entries.push({
        url: `${baseUrl}${storefrontProductPath(product.slug)}`,
        lastModified: product.updatedAt,
        changeFrequency: "weekly",
        priority: 0.8,
      });
    }
  } catch {
    // Fallback to core public pages if DB is unavailable at request/build time.
  }

  return entries;
}
