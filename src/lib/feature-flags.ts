export interface Phase11FeatureFlags {
  batchPickingEnabled: boolean;
  quickReorderEnabled: boolean;
  couponsEnabled: boolean;
}

function isEnabledFlag(raw: string | undefined): boolean {
  const normalized = raw?.trim().toLowerCase();
  return normalized !== "false" && normalized !== "0" && normalized !== "off";
}

export function getPhase11FeatureFlags(
  env: Record<string, string | undefined> = process.env
): Phase11FeatureFlags {
  return {
    batchPickingEnabled: isEnabledFlag(env.FEATURE_BATCH_PICKING_ENABLED),
    quickReorderEnabled: isEnabledFlag(env.FEATURE_QUICK_REORDER_ENABLED),
    couponsEnabled: isEnabledFlag(env.FEATURE_COUPONS_ENABLED),
  };
}
