import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import {
  type CouponAdminDTO,
  createCouponSchema,
  evaluateCouponDiscountPure,
  normalizeCouponCode,
} from "@/features/orders/coupons";
import { getPhase11FeatureFlags } from "@/lib/feature-flags";
import { prisma } from "@/lib/prisma";
import { recordAuditLogTx } from "@/server/operations/audit-service";

export class CouponServiceError extends Error {
  constructor(
    message: string,
    public readonly statusCode = 400
  ) {
    super(message);
    this.name = "CouponServiceError";
  }
}

export async function listCouponsWithMetrics(): Promise<CouponAdminDTO[]> {
  const [coupons, orderGroups] = await Promise.all([
    prisma.coupon.findMany({
      orderBy: [{ isActive: "desc" }, { createdAt: "desc" }],
    }),
    prisma.order.groupBy({
      by: ["couponId"],
      where: {
        couponId: { not: null },
        status: { not: "CANCELLED" },
      },
      _count: { _all: true },
      _sum: { total: true },
    }),
  ]);

  const metricsByCoupon = new Map<string, { count: number; revenueInr: number }>();
  for (const group of orderGroups) {
    if (!group.couponId) continue;
    metricsByCoupon.set(group.couponId, {
      count: group._count._all,
      revenueInr: Math.round(Number(group._sum.total?.toString() ?? "0") * 100) / 100,
    });
  }

  return coupons.map((coupon) => {
    const metrics = metricsByCoupon.get(coupon.id);
    return {
      id: coupon.id,
      code: coupon.code,
      description: coupon.description,
      type: coupon.type,
      value: coupon.value,
      minOrderInr: coupon.minOrderInr,
      maxDiscountInr: coupon.maxDiscountInr,
      maxUses: coupon.maxUses,
      usedCount: coupon.usedCount,
      attributedOrders: metrics?.count ?? 0,
      attributedRevenueInr: metrics?.revenueInr ?? 0,
      startsAt: coupon.startsAt?.toISOString() ?? null,
      expiresAt: coupon.expiresAt?.toISOString() ?? null,
      isActive: coupon.isActive,
      createdAt: coupon.createdAt.toISOString(),
    };
  });
}

export async function createCouponAdmin(
  rawInput: unknown,
  actorEmail: string
): Promise<CouponAdminDTO> {
  const parsed = createCouponSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new CouponServiceError(parsed.error.issues[0]?.message ?? "Invalid coupon fields.", 400);
  }

  const data = parsed.data;
  const expiresAtDate = data.expiresAt
    ? new Date(`${data.expiresAt}T23:59:59.999Z`)
    : null;
  if (expiresAtDate && Number.isNaN(expiresAtDate.getTime())) {
    throw new CouponServiceError("Enter a valid expiry date.", 400);
  }

  try {
    const created = await prisma.$transaction(async (tx) => {
      const coupon = await tx.coupon.create({
        data: {
          code: data.code,
          description: data.description || null,
          type: data.type,
          value: data.value,
          minOrderInr: data.minOrderInr,
          maxDiscountInr: data.type === "PERCENT" ? data.maxDiscountInr ?? null : null,
          maxUses: data.maxUses ?? null,
          expiresAt: expiresAtDate,
          isActive: true,
        },
      });

      await recordAuditLogTx(tx, {
        actor: actorEmail,
        action: "coupon.created",
        entityType: "Coupon",
        entityId: coupon.id,
        afterSummary: `code=${coupon.code} type=${coupon.type} value=${coupon.value} minOrderInr=${coupon.minOrderInr}`,
      });

      return coupon;
    });

    return {
      id: created.id,
      code: created.code,
      description: created.description,
      type: created.type,
      value: created.value,
      minOrderInr: created.minOrderInr,
      maxDiscountInr: created.maxDiscountInr,
      maxUses: created.maxUses,
      usedCount: created.usedCount,
      attributedOrders: 0,
      attributedRevenueInr: 0,
      startsAt: created.startsAt?.toISOString() ?? null,
      expiresAt: created.expiresAt?.toISOString() ?? null,
      isActive: created.isActive,
      createdAt: created.createdAt.toISOString(),
    };
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (error as { code?: string }).code === "P2002"
    ) {
      throw new CouponServiceError(`Coupon code "${data.code}" already exists.`, 409);
    }
    throw error;
  }
}

export async function toggleCouponAdmin(
  couponId: string,
  isActive: boolean,
  actorEmail: string
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const existing = await tx.coupon.findUnique({ where: { id: couponId } });
    if (!existing) {
      throw new CouponServiceError("Coupon not found.", 404);
    }

    await tx.coupon.update({
      where: { id: existing.id },
      data: { isActive },
    });

    await recordAuditLogTx(tx, {
      actor: actorEmail,
      action: "coupon.toggled",
      entityType: "Coupon",
      entityId: existing.id,
      beforeSummary: `code=${existing.code} isActive=${existing.isActive}`,
      afterSummary: `code=${existing.code} isActive=${isActive}`,
    });
  });
}

export async function resolveCouponPreview(
  rawCode: string | undefined,
  subtotalInr: number
): Promise<{
  appliedCouponCode: string | null;
  discountInr: number;
  couponError: string | null;
}> {
  const cleanCode = rawCode ? normalizeCouponCode(rawCode) : "";
  if (!cleanCode) {
    return { appliedCouponCode: null, discountInr: 0, couponError: null };
  }

  if (!getPhase11FeatureFlags().couponsEnabled) {
    return {
      appliedCouponCode: null,
      discountInr: 0,
      couponError: "Promo codes are currently disabled.",
    };
  }

  const coupon = await prisma.coupon.findUnique({
    where: { code: cleanCode },
  });
  if (!coupon) {
    return {
      appliedCouponCode: null,
      discountInr: 0,
      couponError: `Coupon code "${cleanCode}" was not found.`,
    };
  }

  const check = evaluateCouponDiscountPure(coupon, subtotalInr);
  if (!check.ok) {
    return {
      appliedCouponCode: null,
      discountInr: 0,
      couponError: check.error,
    };
  }

  return {
    appliedCouponCode: check.code,
    discountInr: check.discountInr,
    couponError: null,
  };
}

export async function consumeCouponTx(
  tx: Prisma.TransactionClient,
  rawCode: string,
  subtotalInr: number
): Promise<{ couponId: string; couponCode: string; discountInr: number }> {
  if (!getPhase11FeatureFlags().couponsEnabled) {
    throw new CouponServiceError("Promo codes are currently disabled.", 400);
  }

  const cleanCode = normalizeCouponCode(rawCode);
  const coupon = await tx.coupon.findUnique({ where: { code: cleanCode } });
  if (!coupon) {
    throw new CouponServiceError(`Coupon code "${cleanCode}" is invalid.`, 400);
  }

  const check = evaluateCouponDiscountPure(coupon, subtotalInr);
  if (!check.ok) {
    throw new CouponServiceError(check.error, 400);
  }

  const reserved = await tx.coupon.updateMany({
    where: {
      id: coupon.id,
      isActive: true,
      ...(coupon.maxUses !== null ? { usedCount: { lt: coupon.maxUses } } : {}),
    },
    data: {
      usedCount: { increment: 1 },
    },
  });

  if (reserved.count === 0) {
    throw new CouponServiceError(
      `Coupon ${coupon.code} is no longer available or just reached its usage limit.`,
      409
    );
  }

  return {
    couponId: coupon.id,
    couponCode: coupon.code,
    discountInr: check.discountInr,
  };
}

export async function releaseCouponUsageTx(
  tx: Prisma.TransactionClient,
  couponId: string
): Promise<void> {
  await tx.coupon.updateMany({
    where: {
      id: couponId,
      usedCount: { gt: 0 },
    },
    data: {
      usedCount: { decrement: 1 },
    },
  });
}
