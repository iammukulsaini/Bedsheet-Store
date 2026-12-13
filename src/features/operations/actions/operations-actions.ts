"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  createReturnRequestSchema,
  processReturnRequestSchema,
  recordRefundSchema,
  type CreateReturnRequestInput,
  type ProcessReturnRequestInput,
  type RecordRefundInput,
} from "@/features/operations/schemas/operations";
import type {
  CustomerDetailDTO,
  NotificationOutboxDTO,
  OperationsActionResult,
  OperationsSummaryReportDTO,
  ReturnRequestDTO,
} from "@/features/operations/types";
import { requireAdmin } from "@/lib/auth/guards";
import { ADMIN_ROUTES } from "@/lib/routes";
import {
  getMockNotificationProvider,
  type MockNotificationScenario,
} from "@/server/notifications/notification-provider";
import { retryNotificationOutbox } from "@/server/notifications/outbox-service";
import {
  formatOperationsSummaryCsv,
  getCustomerDetail,
  getOperationsSummaryReport,
} from "@/server/operations/customers-summary-service";
import {
  CouponServiceError,
  createCouponAdmin,
  toggleCouponAdmin,
} from "@/server/orders/coupon-service";
import type { CouponAdminDTO } from "@/features/orders/coupons";
import {
  createReturnRequest,
  processReturnRequest,
  recordStandaloneOrderRefund,
  ReturnsServiceError,
} from "@/server/operations/returns-service";

function revalidateOperationsRoutes() {
  revalidatePath(ADMIN_ROUTES.overview);
  revalidatePath(ADMIN_ROUTES.operations);
  revalidatePath(ADMIN_ROUTES.orders);
  revalidatePath(ADMIN_ROUTES.payments);
  revalidatePath(ADMIN_ROUTES.inventory);
  revalidatePath(ADMIN_ROUTES.customers);
  revalidatePath("/", "layout");
}

function formatZodIssues(error: z.ZodError): Record<string, string> {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "_form";
    if (!fieldErrors[key]) {
      fieldErrors[key] = issue.message;
    }
  }
  return fieldErrors;
}

export async function retryOutboxMessageAction(
  outboxId: string
): Promise<OperationsActionResult<{ outcome: string; outbox: NotificationOutboxDTO }>> {
  const session = await requireAdmin();
  if (!outboxId.trim()) {
    return { ok: false, error: "Outbox message ID is required." };
  }

  try {
    const res = await retryNotificationOutbox(outboxId, session.user.email);
    revalidateOperationsRoutes();
    return { ok: true, data: res };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Could not retry outbox message.",
    };
  }
}

export async function setMockNotificationScenarioAction(
  scenario: MockNotificationScenario
): Promise<OperationsActionResult<{ scenario: MockNotificationScenario }>> {
  await requireAdmin();
  const provider = getMockNotificationProvider();
  provider.setScenario(scenario);
  return { ok: true, data: { scenario } };
}

export async function createAdminReturnRequestAction(
  rawInput: CreateReturnRequestInput
): Promise<OperationsActionResult<{ request: ReturnRequestDTO; deduplicated: boolean }>> {
  const session = await requireAdmin();
  const parsed = createReturnRequestSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Check return request details.",
      fieldErrors: formatZodIssues(parsed.error),
    };
  }

  try {
    const res = await createReturnRequest({
      orderId: parsed.data.orderId,
      type: parsed.data.type,
      reason: parsed.data.reason,
      customerNote: parsed.data.customerNote,
      items: parsed.data.items,
      requestedBy: session.user.email,
      enforceWindow: false,
      idempotencyKey: parsed.data.idempotencyKey,
    });
    revalidateOperationsRoutes();
    return { ok: true, data: res };
  } catch (error) {
    if (error instanceof ReturnsServiceError) {
      return { ok: false, error: error.message };
    }
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Could not create return request.",
    };
  }
}

export async function processReturnRequestAction(
  rawInput: ProcessReturnRequestInput
): Promise<OperationsActionResult<ReturnRequestDTO>> {
  const session = await requireAdmin();
  const parsed = processReturnRequestSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Check return transition & refund fields.",
      fieldErrors: formatZodIssues(parsed.error),
    };
  }

  try {
    const updated = await processReturnRequest(parsed.data, session.user.email);
    revalidateOperationsRoutes();
    return { ok: true, data: updated };
  } catch (error) {
    if (error instanceof ReturnsServiceError) {
      return { ok: false, error: error.message };
    }
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Could not update return request.",
    };
  }
}

export async function recordStandaloneRefundAction(
  rawInput: RecordRefundInput
): Promise<OperationsActionResult<{ nextStatus: string; totalRefunded: number }>> {
  const session = await requireAdmin();
  const parsed = recordRefundSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Check refund amount and method.",
      fieldErrors: formatZodIssues(parsed.error),
    };
  }

  try {
    const data = await recordStandaloneOrderRefund(parsed.data, session.user.email);
    revalidateOperationsRoutes();
    return { ok: true, data };
  } catch (error) {
    if (error instanceof ReturnsServiceError) {
      return { ok: false, error: error.message };
    }
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Could not record refund.",
    };
  }
}

export async function getCustomerDetailAction(
  customerId: string
): Promise<OperationsActionResult<CustomerDetailDTO>> {
  await requireAdmin();
  if (!customerId.trim()) {
    return { ok: false, error: "Customer ID is required." };
  }

  const detail = await getCustomerDetail(customerId);
  if (!detail) {
    return { ok: false, error: "Customer not found." };
  }

  return { ok: true, data: detail };
}

export async function getOperationsSummaryAction(range: {
  fromDate?: string;
  toDate?: string;
}): Promise<OperationsActionResult<OperationsSummaryReportDTO>> {
  await requireAdmin();
  const report = await getOperationsSummaryReport(range);
  return { ok: true, data: report };
}

export async function exportOperationsSummaryCsvAction(range: {
  fromDate?: string;
  toDate?: string;
}): Promise<OperationsActionResult<{ filename: string; csv: string }>> {
  await requireAdmin();
  const report = await getOperationsSummaryReport(range);
  const csv = formatOperationsSummaryCsv(report);
  return {
    ok: true,
    data: {
      filename: `store-summary-${report.fromDate}-to-${report.toDate}.csv`,
      csv,
    },
  };
}

export async function createCouponAction(rawInput: {
  code: string;
  type: "FLAT" | "PERCENT";
  value: number;
  minOrderInr?: number;
  maxDiscountInr?: number | null;
  maxUses?: number | null;
  expiresAt?: string;
  description?: string;
}): Promise<OperationsActionResult<CouponAdminDTO>> {
  const session = await requireAdmin();
  try {
    const coupon = await createCouponAdmin(rawInput, session.user.email);
    revalidateOperationsRoutes();
    revalidatePath("/checkout");
    return { ok: true, data: coupon };
  } catch (error) {
    if (error instanceof CouponServiceError) {
      return { ok: false, error: error.message };
    }
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Could not create coupon.",
    };
  }
}

export async function toggleCouponStatusAction(
  couponId: string,
  isActive: boolean
): Promise<OperationsActionResult<void>> {
  const session = await requireAdmin();
  if (!couponId.trim()) {
    return { ok: false, error: "Coupon ID is required." };
  }
  try {
    await toggleCouponAdmin(couponId, isActive, session.user.email);
    revalidateOperationsRoutes();
    revalidatePath("/checkout");
    return { ok: true, data: undefined };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Could not update coupon status.",
    };
  }
}
