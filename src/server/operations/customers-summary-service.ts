import "server-only";

import { LOW_STOCK_THRESHOLD } from "@/features/inventory/constants";
import { maskEmail, maskPhone } from "@/features/operations/pii";
import { computePackingMetricsPure, computeRepeatBuyerMetricsPure } from "@/features/operations/rules";
import type {
  CustomerDetailDTO,
  CustomerListRowDTO,
  OperationsSummaryReportDTO,
} from "@/features/operations/types";
import { ORDER_STATUS_LABELS } from "@/features/orders/constants";
import { prisma } from "@/lib/prisma";

export async function listCustomersMasked(searchQuery?: string): Promise<CustomerListRowDTO[]> {
  const q = searchQuery?.trim();
  const digitsQuery = q ? q.replace(/\D/g, "") : "";

  const customers = await prisma.customer.findMany({
    where: q
      ? {
          OR: [
            { fullName: { contains: q, mode: "insensitive" } },
            { email: { contains: q, mode: "insensitive" } },
            { phone: { contains: q } },
            ...(digitsQuery ? [{ phone: { contains: digitsQuery } }] : []),
            {
              orders: {
                some: {
                  orderNumber: { contains: q.toUpperCase(), mode: "insensitive" },
                },
              },
            },
          ],
        }
      : undefined,
    orderBy: { updatedAt: "desc" },
    take: 150,
    include: {
      orders: {
        orderBy: { createdAt: "desc" },
        select: {
          orderNumber: true,
          status: true,
          total: true,
          createdAt: true,
        },
      },
    },
  });

  return customers.map((customer) => {
    const validOrders = customer.orders.filter((o) => o.status !== "CANCELLED");
    const totalSpentInr = validOrders.reduce((sum, o) => sum + Number(o.total.toString()), 0);
    const latestOrder = customer.orders[0] ?? null;

    return {
      id: customer.id,
      fullName: customer.fullName,
      phoneMasked: maskPhone(customer.phone),
      emailMasked: maskEmail(customer.email),
      orderCount: customer.orders.length,
      totalSpentInr: Math.round(totalSpentInr * 100) / 100,
      lastOrderNumber: latestOrder?.orderNumber ?? null,
      lastOrderAt: latestOrder?.createdAt.toISOString() ?? null,
    };
  });
}

export async function getCustomerDetail(customerId: string): Promise<CustomerDetailDTO | null> {
  const customer = await prisma.customer.findUnique({
    where: { id: customerId },
    include: {
      addresses: {
        orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
      },
      orders: {
        orderBy: { createdAt: "desc" },
        take: 50,
        select: {
          id: true,
          orderNumber: true,
          status: true,
          paymentStatus: true,
          total: true,
          createdAt: true,
        },
      },
    },
  });

  if (!customer) return null;

  return {
    id: customer.id,
    fullName: customer.fullName,
    phone: customer.phone,
    email: customer.email,
    addresses: customer.addresses.map((addr) => ({
      id: addr.id,
      label: addr.label,
      addressLine1: addr.addressLine1,
      addressLine2: addr.addressLine2,
      city: addr.city,
      state: addr.state,
      postalCode: addr.postalCode,
    })),
    orders: customer.orders.map((order) => ({
      id: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      paymentStatus: order.paymentStatus,
      total: Number(order.total.toString()),
      createdAt: order.createdAt.toISOString(),
    })),
  };
}

function parseDateBound(raw: string | undefined, endOfDay: boolean, fallbackDaysAgo: number): Date {
  if (raw?.trim()) {
    const parsed = new Date(
      endOfDay ? `${raw.trim()}T23:59:59.999Z` : `${raw.trim()}T00:00:00.000Z`
    );
    if (!Number.isNaN(parsed.getTime())) {
      return parsed;
    }
  }
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - fallbackDaysAgo);
  if (endOfDay) {
    d.setUTCHours(23, 59, 59, 999);
  } else {
    d.setUTCHours(0, 0, 0, 0);
  }
  return d;
}

export async function getOperationsSummaryReport(params?: {
  fromDate?: string;
  toDate?: string;
}): Promise<OperationsSummaryReportDTO> {
  const from = parseDateBound(params?.fromDate, false, 30);
  const to = parseDateBound(params?.toDate, true, 0);

  const [ordersInRange, lowStockVariants, customerOrderGroups] = await Promise.all([
    prisma.order.findMany({
      where: {
        createdAt: { gte: from, lte: to },
      },
      include: {
        items: true,
        shipment: {
          select: {
            shippedAt: true,
          },
        },
      },
    }),
    prisma.productVariant.findMany({
      where: {
        isActive: true,
        stockOnHand: { lte: LOW_STOCK_THRESHOLD },
      },
      orderBy: [{ stockOnHand: "asc" }, { sku: "asc" }],
      take: 30,
      include: {
        product: { select: { name: true } },
      },
    }),
    prisma.order.groupBy({
      by: ["customerId"],
      where: {
        status: { not: "CANCELLED" },
        customerId: { not: null },
      },
      _count: { _all: true },
    }),
  ]);

  const byStatusMap = new Map<OperationsSummaryReportDTO["ordersByStatus"][number]["status"], number>();
  const topSellerMap = new Map<
    string,
    { sku: string; productName: string; variantLabel: string; unitsSold: number; revenueInr: number }
  >();

  let grossRevenueInr = 0;
  let paidRevenueInr = 0;
  let cancelledCountInRange = 0;

  for (const order of ordersInRange) {
    byStatusMap.set(order.status, (byStatusMap.get(order.status) ?? 0) + 1);
    if (order.status === "CANCELLED") {
      cancelledCountInRange += 1;
      continue;
    }

    const total = Number(order.total.toString());
    grossRevenueInr += total;
    if (order.paymentStatus === "PAID") {
      paidRevenueInr += total;
    }

    for (const item of order.items) {
      const existing = topSellerMap.get(item.sku) ?? {
        sku: item.sku,
        productName: item.productName,
        variantLabel: item.variantLabel,
        unitsSold: 0,
        revenueInr: 0,
      };
      existing.unitsSold += item.quantity;
      existing.revenueInr += Number(item.lineTotal.toString());
      topSellerMap.set(item.sku, existing);
    }
  }

  const topSellers = Array.from(topSellerMap.values())
    .sort((a, b) => b.unitsSold - a.unitsSold || b.revenueInr - a.revenueInr)
    .slice(0, 15)
    .map((s) => ({ ...s, revenueInr: Math.round(s.revenueInr * 100) / 100 }));

  const packingMetrics = computePackingMetricsPure(
    ordersInRange
      .filter((order) => order.status !== "CANCELLED")
      .map((order) => ({
        createdAt: order.createdAt,
        shippedAt: order.shipment?.shippedAt ?? null,
      }))
  );

  const repeatBuyerMetrics = computeRepeatBuyerMetricsPure(
    customerOrderGroups.map((group) => group._count._all)
  );

  return {
    fromDate: from.toISOString().slice(0, 10),
    toDate: to.toISOString().slice(0, 10),
    totalOrdersInRange: ordersInRange.length,
    grossRevenueInr: Math.round(grossRevenueInr * 100) / 100,
    paidRevenueInr: Math.round(paidRevenueInr * 100) / 100,
    cancelledCountInRange,
    ordersByStatus: Array.from(byStatusMap.entries()).map(([status, count]) => ({
      status,
      count,
    })),
    topSellers,
    lowStockItems: lowStockVariants.map((v) => ({
      sku: v.sku,
      productName: v.product.name,
      size: v.size,
      colour: v.colour,
      stockOnHand: v.stockOnHand,
    })),
    packingMetrics,
    repeatBuyerMetrics,
  };
}

function escapeCsvCell(raw: string | number): string {
  const s = String(raw);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  if (safe.includes(",") || safe.includes('"') || safe.includes("\n")) {
    return `"${safe.replaceAll('"', '""')}"`;
  }
  return safe;
}

export function formatOperationsSummaryCsv(report: OperationsSummaryReportDTO): string {
  const lines: string[] = [
    ["Section", "Key / SKU", "Label", "Count / Units", "Amount INR / Stock"].join(","),
    [
      "Range Summary",
      `${report.fromDate}..${report.toDate}`,
      "Total Orders",
      report.totalOrdersInRange,
      report.grossRevenueInr.toFixed(2),
    ]
      .map(escapeCsvCell)
      .join(","),
    [
      "Range Summary",
      "PAID",
      "Verified Paid Revenue",
      "",
      report.paidRevenueInr.toFixed(2),
    ]
      .map(escapeCsvCell)
      .join(","),
    [
      "Packing Speed",
      "MEDIAN_HOURS",
      "Median Hours to Ship",
      report.packingMetrics.shippedCountInRange,
      report.packingMetrics.medianPackingHours !== null
        ? report.packingMetrics.medianPackingHours.toFixed(1)
        : "N/A",
    ]
      .map(escapeCsvCell)
      .join(","),
    [
      "Repeat Buyers",
      "REPEAT_RATE",
      "Customers with 2+ non-cancelled orders",
      `${report.repeatBuyerMetrics.repeatCustomerCount}/${report.repeatBuyerMetrics.activeCustomerCount}`,
      `${report.repeatBuyerMetrics.repeatOrderRatePct.toFixed(1)}%`,
    ]
      .map(escapeCsvCell)
      .join(","),
  ];

  for (const row of report.ordersByStatus) {
    lines.push(
      ["Order Status", row.status, ORDER_STATUS_LABELS[row.status], row.count, ""]
        .map(escapeCsvCell)
        .join(",")
    );
  }

  for (const seller of report.topSellers) {
    lines.push(
      [
        "Top Seller",
        seller.sku,
        `${seller.productName} (${seller.variantLabel})`,
        seller.unitsSold,
        seller.revenueInr.toFixed(2),
      ]
        .map(escapeCsvCell)
        .join(",")
    );
  }

  for (const low of report.lowStockItems) {
    lines.push(
      [
        "Low Stock",
        low.sku,
        `${low.productName} (${low.size} · ${low.colour})`,
        "",
        low.stockOnHand,
      ]
        .map(escapeCsvCell)
        .join(",")
    );
  }

  return lines.join("\n");
}
