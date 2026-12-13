import type { Instrumentation } from "next";
import { assertValidProductionEnv } from "@/lib/env-validation";
import { logError } from "@/lib/logger";

export function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    assertValidProductionEnv();
  }
}

export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  logError("next.request_error", err, {
    method: request.method,
    path: request.path,
    routeType: context.routeType,
    routePath: context.routePath,
  });
};
