import {
  collectLimitAccounts,
  collectLimitPools,
  displayLimitWindows,
  type LimitPool,
  type LimitPoolWindow,
  type LimitPresentations,
} from "@t3tools/shared/usageLimits";
import { mSource, msg } from "gt-react";

import type { MessageResolver } from "../../i18n/messages";

const USAGE_RING_WARNING_PERCENT = 75;
const USAGE_RING_CRITICAL_PERCENT = 90;

// Nominal spans for windows that report no duration; "other" sorts as the longest.
const KIND_SPAN_MINUTES: Record<LimitPoolWindow["kind"], number> = {
  session: 5 * 60,
  weekly: 7 * 24 * 60,
  monthly: 30 * 24 * 60,
  other: Number.POSITIVE_INFINITY,
};

export type UsageRingTone = "normal" | "warning" | "critical";

export interface UsageRingWindow {
  readonly key: string;
  readonly label: string;
  readonly usedPercent: number;
  readonly leftPercent: number;
  readonly tone: UsageRingTone;
}

export interface UsageRing {
  readonly driver: LimitPool["driver"];
  /** Outer (longest window) first; one entry when the provider reports one window. */
  readonly rings: readonly UsageRingWindow[];
  readonly windows: readonly UsageRingWindow[];
}

export function usageRingTone(usedPercent: number): UsageRingTone {
  if (usedPercent >= USAGE_RING_CRITICAL_PERCENT) return "critical";
  if (usedPercent >= USAGE_RING_WARNING_PERCENT) return "warning";
  return "normal";
}

function windowSpanMinutes(window: LimitPoolWindow): number {
  const durations = window.members.flatMap((member) => member.window.windowDurationMins ?? []);
  return durations.length > 0 ? Math.max(...durations) : KIND_SPAN_MINUTES[window.kind];
}

function ringWindow(window: LimitPoolWindow): UsageRingWindow {
  const usedPercent = Math.min(100, Math.max(0, window.usedPercent));
  return {
    key: `${window.kind}:${window.id}`,
    label: window.label,
    usedPercent,
    leftPercent: 100 - usedPercent,
    tone: usageRingTone(usedPercent),
  };
}

/** Per provider: an outer ring for its longest window and an inner ring for its shortest. */
export function collectUsageRings(presentations: LimitPresentations): readonly UsageRing[] {
  const accounts = collectLimitAccounts(presentations).filter(
    (account) => !account.limits.needsUsageAccess && account.limits.windows.length > 0,
  );
  const checkedAt = accounts.map((account) => Date.parse(account.limits.checkedAt));
  // The newest read stands in for "now" so the rings stay a pure function of pushed config.
  const now = Math.max(0, ...checkedAt.filter(Number.isFinite));
  return collectLimitPools(accounts, now).flatMap((pool) => {
    const windows = displayLimitWindows(pool);
    if (windows.length === 0) return [];
    // Among windows of equal span the more used one gets the ring.
    const bySpan = [...windows].sort(
      (left, right) =>
        windowSpanMinutes(right) - windowSpanMinutes(left) || right.usedPercent - left.usedPercent,
    );
    const outer = bySpan[0]!;
    const shortest = windowSpanMinutes(bySpan.at(-1)!);
    const inner = bySpan.find((window) => windowSpanMinutes(window) === shortest)!;
    const rings = shortest < windowSpanMinutes(outer) ? [outer, inner] : [outer];
    return [
      { driver: pool.driver, rings: rings.map(ringWindow), windows: windows.map(ringWindow) },
    ];
  });
}

/** Tooltip lines and screen reader label for one provider's rings, in the same numbers. */
export function usageRingText(
  ring: UsageRing,
  providerLabel: string,
  resolve: MessageResolver = mSource,
): { readonly lines: readonly string[]; readonly ariaLabel: string } {
  const lines = ring.windows.map((window) =>
    resolve(
      msg`${{ label: window.label }}: ${{ used: window.usedPercent }}% used (${{ left: window.leftPercent }}% left)`,
    ),
  );
  const windows = ring.windows
    .map((window) =>
      resolve(
        msg`${{ window: window.label.toLocaleLowerCase() }} ${{ used: window.usedPercent }}% used`,
      ),
    )
    .join(", ");
  return { lines, ariaLabel: resolve(msg`${{ provider: providerLabel }}: ${{ windows }}`) };
}
