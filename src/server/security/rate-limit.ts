import "server-only";

import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { getClientIpFromRequest } from "@/lib/rate-limit";

export interface RateLimitCheckResult {
  limited: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

/**
 * Persistent PostgreSQL rate limiter stored in `RateLimitBucket` so limits
 * survive restarts and multi-instance deployments.
 */
export async function checkPersistentRateLimit(
  request: Request,
  namespace: string,
  windowMs: number,
  maxAttempts: number
): Promise<RateLimitCheckResult> {
  const ip = getClientIpFromRequest(request);
  const bucketKey = `${namespace}:${ip}`;
  const now = new Date();
  const nextExpiry = new Date(now.getTime() + windowMs);

  try {
    return await prisma.$transaction(async (tx) => {
      const existing = await tx.rateLimitBucket.findUnique({
        where: { key: bucketKey },
      });

      if (!existing || existing.windowExpiresAt <= now) {
        await tx.rateLimitBucket.upsert({
          where: { key: bucketKey },
          create: {
            key: bucketKey,
            count: 1,
            windowExpiresAt: nextExpiry,
          },
          update: {
            count: 1,
            windowExpiresAt: nextExpiry,
          },
        });
        return {
          limited: false,
          remaining: Math.max(0, maxAttempts - 1),
          retryAfterSeconds: Math.ceil(windowMs / 1000),
        };
      }

      if (existing.count >= maxAttempts) {
        const msLeft = Math.max(1000, existing.windowExpiresAt.getTime() - now.getTime());
        return {
          limited: true,
          remaining: 0,
          retryAfterSeconds: Math.ceil(msLeft / 1000),
        };
      }

      const updated = await tx.rateLimitBucket.update({
        where: { key: bucketKey },
        data: { count: { increment: 1 } },
      });

      return {
        limited: false,
        remaining: Math.max(0, maxAttempts - updated.count),
        retryAfterSeconds: Math.ceil(
          Math.max(1000, updated.windowExpiresAt.getTime() - now.getTime()) / 1000
        ),
      };
    });
  } catch (error) {
    logError("rate_limit.db_error", error, { namespace });
    return {
      limited: false,
      remaining: 1,
      retryAfterSeconds: 60,
    };
  }
}
