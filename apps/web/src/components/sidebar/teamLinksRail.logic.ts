import {
  collectLimitAccounts,
  collectLimitPools,
  displayLimitWindows,
  type LimitPool,
  type LimitPoolWindow,
  type LimitPresentations,
} from "@t3tools/shared/usageLimits";

const USAGE_RING_WARNING_PERCENT = 75;
const USAGE_RING_CRITICAL_PERCENT = 90;

export type UsageRingTone = "normal" | "warning" | "critical";

export interface UsageRing {
  readonly driver: LimitPool["driver"];
  readonly usedPercent: number;
  readonly tone: UsageRingTone;
  readonly tightest: LimitPoolWindow;
  readonly windows: readonly LimitPoolWindow[];
}

export function usageRingTone(usedPercent: number): UsageRingTone {
  if (usedPercent >= USAGE_RING_CRITICAL_PERCENT) return "critical";
  if (usedPercent >= USAGE_RING_WARNING_PERCENT) return "warning";
  return "normal";
}

/** One ring per provider, filled by its most used window. */
export function collectUsageRings(presentations: LimitPresentations): readonly UsageRing[] {
  const accounts = collectLimitAccounts(presentations).filter(
    (account) => !account.limits.needsUsageAccess && account.limits.windows.length > 0,
  );
  const checkedAt = accounts.map((account) => Date.parse(account.limits.checkedAt));
  // The newest read stands in for "now" so the rings stay a pure function of pushed config.
  const now = Math.max(0, ...checkedAt.filter(Number.isFinite));
  return collectLimitPools(accounts, now).flatMap((pool) => {
    const windows = displayLimitWindows(pool);
    const tightest = windows.reduce<LimitPoolWindow | undefined>(
      (most, window) =>
        most === undefined || window.usedPercent > most.usedPercent ? window : most,
      undefined,
    );
    if (!tightest) return [];
    const usedPercent = Math.min(100, Math.max(0, tightest.usedPercent));
    return [
      { driver: pool.driver, usedPercent, tone: usageRingTone(usedPercent), tightest, windows },
    ];
  });
}
