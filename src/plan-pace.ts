import type { PlanQuotaSample, PlanQuotaWindowKind, TurnSample } from "../mirador/api.ts";
import { DAY, HOUR, MINUTE, weightedTokens, type Missing } from "./turns.ts";

export const PACE_MIN_USED_PERCENT = 50;
export const PACE_MIN_SAMPLES = 3;
export const FIVE_HOUR_LOOKBACK = 60 * MINUTE;
export const FIVE_HOUR_MIN_SPAN = 10 * MINUTE;
export const SEVEN_DAY_LOOKBACK = 24 * HOUR;
export const SEVEN_DAY_MIN_SPAN = 60 * MINUTE;
/** Ignore stale readings if the latest sample is older than 45 min for 5h window or 12h for 7d window. */
const STALE_AFTER: Record<PlanQuotaWindowKind, number> = { "five-hour": 45 * MINUTE, "seven-day": 12 * HOUR };

export interface QuotaWindowPace {
  window: PlanQuotaWindowKind;
  group?: string;
  usedPercent: number;
  resetsAt: number | null;
  latestAt: number;
  /** Burn rate in percentage points per hour; null when too few samples or flat/zero. */
  percentPerHour: number | null;
  /** Milliseconds from `now` until hitting 100% at current pace; null when not projected to hit. */
  msToLimit: number | null;
  /** Milliseconds from `now` until window reset; null when unknown. */
  msToReset: number | null;
  /** True when >=50% used and current burn pace will hit 100% before reset. */
  willHitBeforeReset: boolean;
  /** Samples inside the current window cycle (for sparklines). */
  samples: { at: number; usedPercent: number }[];
}

export interface PlanPace {
  missing: null;
  windows: QuotaWindowPace[];
  /** Most urgent window projected to hit before reset, if any. */
  urgent: QuotaWindowPace | null;
  /** Top burning conversation IDs on this profile during the urgent window's lookback. */
  topConversationIds: string[];
  found: boolean;
}

/** Keeps only the samples belonging to the latest window cycle (same resetsAt or after the last reset drop). */
function currentCycleOf(samples: PlanQuotaSample[]): PlanQuotaSample[] {
  if (samples.length === 0) return [];
  const last = samples.at(-1)!;
  let start = 0;
  for (let i = samples.length - 1; i > 0; i--) {
    const cur = samples[i]!;
    const prev = samples[i - 1]!;
    const resetChanged = cur.resetsAt !== null && prev.resetsAt !== null && Math.abs(cur.resetsAt - prev.resetsAt) > 5 * MINUTE;
    const dropped = prev.usedPercent - cur.usedPercent > 5;
    if (resetChanged || dropped) {
      start = i;
      break;
    }
  }
  const cycle = samples.slice(start);
  return last.resetsAt !== null ? cycle.filter((s) => s.resetsAt === null || Math.abs(s.resetsAt - last.resetsAt!) <= 5 * MINUTE) : cycle;
}

function paceOfWindow(window: PlanQuotaWindowKind, group: string | undefined, samples: PlanQuotaSample[], now: number): QuotaWindowPace | null {
  const sorted = samples.toSorted((a, b) => a.at - b.at);
  const latest = sorted.at(-1);
  if (!latest) return null;
  if (latest.resetsAt !== null && latest.resetsAt <= now) return null;
  if (latest.resetsAt === null && now - latest.at > STALE_AFTER[window]) return null;

  const cycle = currentCycleOf(sorted);
  const lookback = window === "five-hour" ? FIVE_HOUR_LOOKBACK : SEVEN_DAY_LOOKBACK;
  const minSpan = window === "five-hour" ? FIVE_HOUR_MIN_SPAN : SEVEN_DAY_MIN_SPAN;
  const cutoff = Math.max(latest.at - lookback, cycle[0]?.at ?? 0);
  const recent = cycle.filter((s) => s.at >= cutoff);

  let percentPerHour: number | null = null;
  let msToLimit: number | null = null;
  const fresh = now - latest.at <= STALE_AFTER[window];

  if (fresh && recent.length >= PACE_MIN_SAMPLES) {
    const first = recent[0]!;
    const spanMs = latest.at - first.at;
    const delta = latest.usedPercent - first.usedPercent;
    if (spanMs >= minSpan && delta > 0) {
      percentPerHour = (delta / spanMs) * HOUR;
      const remaining = Math.max(0, 100 - latest.usedPercent);
      msToLimit = remaining === 0 ? 0 : (remaining / percentPerHour) * HOUR;
    }
  }

  const msToReset = latest.resetsAt !== null ? Math.max(0, latest.resetsAt - now) : null;
  const willHitBeforeReset =
    fresh &&
    latest.usedPercent >= PACE_MIN_USED_PERCENT &&
    msToLimit !== null &&
    (msToReset === null ? msToLimit < (window === "five-hour" ? 4 * HOUR : 5 * DAY) : msToLimit < msToReset);

  return {
    window,
    ...(group ? { group } : {}),
    usedPercent: latest.usedPercent,
    resetsAt: latest.resetsAt,
    latestAt: latest.at,
    percentPerHour,
    msToLimit,
    msToReset,
    willHitBeforeReset,
    samples: cycle.slice(-30).map(({ at, usedPercent }) => ({ at, usedPercent })),
  };
}

export function planPaceOf(samples: PlanQuotaSample[], now: number, profileTurns: TurnSample[] = []): PlanPace | { missing: Missing } {
  if (samples.length === 0) return { missing: "plan-limits" };

  const grouped = new Map<string, { window: PlanQuotaWindowKind; group?: string; items: PlanQuotaSample[] }>();
  for (const sample of samples) {
    const key = `${sample.window}\n${sample.group ?? ""}`;
    const bucket = grouped.get(key) ?? { window: sample.window, ...(sample.group ? { group: sample.group } : {}), items: [] };
    bucket.items.push(sample);
    grouped.set(key, bucket);
  }

  const windows: QuotaWindowPace[] = [];
  for (const { window, group, items } of grouped.values()) {
    const evaluated = paceOfWindow(window, group, items, now);
    if (evaluated) windows.push(evaluated);
  }
  if (windows.length === 0) return { missing: "plan-limits" };

  // Sort five-hour before seven-day, then alphabetically by group
  windows.sort((a, b) => (a.window === b.window ? (a.group ?? "").localeCompare(b.group ?? "") : a.window === "five-hour" ? -1 : 1));

  const urgent =
    windows
      .filter((w) => w.willHitBeforeReset)
      .toSorted((a, b) => (a.msToLimit ?? Infinity) - (b.msToLimit ?? Infinity))[0] ?? null;

  let topConversationIds: string[] = [];
  if (urgent && profileTurns.length > 0) {
    const lookback = urgent.window === "five-hour" ? FIVE_HOUR_LOOKBACK : SEVEN_DAY_LOOKBACK;
    const byConv = new Map<string, number>();
    for (const turn of profileTurns) {
      if (turn.endedAt < now - lookback || !turn.tokens) continue;
      byConv.set(turn.conversationId, (byConv.get(turn.conversationId) ?? 0) + weightedTokens(turn.tokens, turn.model, 0));
    }
    topConversationIds = [...byConv.entries()]
      .toSorted((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([id]) => id);
  }

  return {
    missing: null,
    windows,
    urgent,
    topConversationIds,
    found: urgent !== null,
  };
}
