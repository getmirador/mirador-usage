import type { TurnSample } from "../mirador/api.ts";
import {
  compacted,
  compactedTargetFor,
  DEFAULT_COMPACTED_CONTEXT,
  hasContext,
  isMeasured,
  K,
  missingContextOf,
  observedCompactionTargetOf,
  priceRatioOf,
  promptTokens,
  resolvedTurnUsdOf,
  weightedTokens,
  type MeasuredTurn,
  type Missing,
  type TurnWithContext,
} from "./turns.ts";

/** About what a compacted conversation's context comes to on a standard 200K window. */
export const COMPACTED_CONTEXT = DEFAULT_COMPACTED_CONTEXT;
export const HEAVY_CONTEXT = 100 * K;
export const REQUESTS_WORTH_COMPACTING = 20;
export const SHARE_WORTH_COMPACTING = 0.2;

/** Threshold above which compacting to `targetContext` saves enough to recommend. */
export const heavyThresholdFor = (targetContext: number) => Math.max(HEAVY_CONTEXT, Math.round((targetContext * 2) / (10 * K)) * (10 * K));

export interface HeavyContextOptions {
  /** Recent turns on the same profile, used to learn actual post-compaction size. */
  profileTurns?: TurnSample[];
  /** Free/local profile: skip token-cost alarms. */
  freeModel?: boolean;
}

/**
 * Every model request re-reads the whole context. Over the turns since the conversation last compacted: what they cost,
 * price-weighted, and how much of it reading a compacted context would have saved.
 */
export interface HeavyContext {
  missing: null;
  /** The context the last turn left. */
  context: number;
  /** The model's context window size. */
  windowSize: number;
  /** Expected context after compacting (learned from observed compactions, or scaled to window size). */
  targetContext: number;
  /** Minimum context before flagging this conversation. */
  threshold: number;
  /** About how many model requests the turns made: what they sent, over the context each re-read. */
  requests: number;
  weighted: number;
  saved: number;
  /** Estimated USD saved since last compaction when reported cost is available, else null. */
  usdSaved: number | null;
  compactedBefore: boolean;
  freeModel: boolean;
  found: boolean;
}

export function heavyContextOf(turns: TurnSample[], oneHourWriteShare = 0, options: HeavyContextOptions = {}): HeavyContext | { missing: Missing } {
  const missing = missingContextOf(turns);
  if (missing) return { missing };
  const withContext = turns.filter(hasContext);
  const last = withContext.at(-1)!;
  const windowSize = last.context.size;
  const observed = options.profileTurns ? observedCompactionTargetOf(options.profileTurns) : null;
  const targetContext = compactedTargetFor(windowSize, observed);
  const threshold = heavyThresholdFor(targetContext);
  const freeModel = options.freeModel === true;

  const resolvedUsd = resolvedTurnUsdOf(turns, { oneHourWriteShare, freeModel });
  const deltaByTurn = new Map<TurnSample, number | null>(turns.map((turn, index) => [turn, resolvedUsd[index]?.amount ?? null]));

  const lastCompaction = withContext.findLastIndex((turn, index) => index > 0 && compacted(withContext[index - 1]!, turn));
  const sinceCompaction = withContext.slice(lastCompaction + 1).map((turn, index) => ({ turn, before: withContext[lastCompaction + index] }));
  const weighed = sinceCompaction.flatMap(({ turn, before }) =>
    isMeasured(turn) ? [weighedTurn(turn, before, oneHourWriteShare, targetContext, deltaByTurn.get(turn) ?? null)] : [],
  );
  const sum = (of: (turn: (typeof weighed)[number]) => number) => weighed.reduce((total, turn) => total + of(turn), 0);
  const context = last.context.used;
  const requests = sum(({ requests }) => requests);
  const weighted = sum(({ weighted }) => weighted);
  const saved = sum(({ saved }) => saved);
  const sawUsd = weighed.some(({ usd }) => usd !== null);
  const usdTotal = sawUsd ? weighed.reduce((total, { usd }) => total + (usd ?? 0), 0) : null;
  const usdSaved = usdTotal !== null && weighted > 0 ? usdTotal * (saved / weighted) : null;

  return {
    missing: null,
    context,
    windowSize,
    targetContext,
    threshold,
    requests,
    weighted,
    saved,
    usdSaved,
    compactedBefore: lastCompaction >= 0,
    freeModel,
    found: !freeModel && context >= threshold && requests >= REQUESTS_WORTH_COMPACTING && weighted > 0 && saved / weighted >= SHARE_WORTH_COMPACTING,
  };
}

/** The context a turn's requests re-read: between what the turn before left and what this one did. */
function weighedTurn(turn: MeasuredTurn, before: TurnWithContext | undefined, oneHourWriteShare: number, targetContext: number, usd: number | null) {
  const reread = before ? (before.context.used + turn.context.used) / 2 : turn.context.used;
  const weighted = weightedTokens(turn.tokens, turn.model, oneHourWriteShare);
  if (reread === 0) return { requests: 0, weighted, saved: 0, usd };
  const shareCompactingSaves = Math.max(0, 1 - targetContext / reread);
  return {
    requests: promptTokens(turn.tokens) / reread,
    weighted,
    saved: turn.tokens.cachedReadTokens * shareCompactingSaves * priceRatioOf(turn.model).cachedRead,
    usd,
  };
}
