import type { TurnSample } from "../mirador/api.ts";
import {
  compacted,
  hasContext,
  isMeasured,
  K,
  MINUTE,
  missingContextOf,
  priceRatioOf,
  resolvedTurnUsdOf,
  switchedStream,
  weightedTokens,
  type Missing,
  type TurnWithContext,
} from "./turns.ts";

/** The prompt cache's shortest lifetime: a message after a longer break may find the cache gone. */
export const BREAK = 5 * MINUTE;
export const LARGE_CONTEXT = 100 * K;
export const REWRITES_WORTH_TELLING = 5;
export const SHARE_WORTH_TELLING = 0.05;

export interface CacheRewriteOptions {
  freeModel?: boolean;
}

/**
 * Messages sent after a break that rewrote a large context to the cache (or re-sent it uncached on implicit-cache
 * providers), and what that cost beyond reading the cache, against what every turn cost, price-weighted.
 */
export interface CacheRewrites {
  missing: null;
  rewrites: number;
  roomRewrites: number;
  mode: "explicit" | "implicit";
  weighted: number;
  wasted: number;
  usdWasted: number | null;
  freeModel: boolean;
  found: boolean;
}

export function cacheRewritesOf(turns: TurnSample[], oneHourWriteShare = 0, options: CacheRewriteOptions = {}): CacheRewrites | { missing: Missing } {
  const hasExplicitWrites = turns.some(({ tokens }) => (tokens?.cachedWriteTokens ?? 0) > 0);
  const hasAnyCache = hasExplicitWrites || turns.some(({ tokens }) => (tokens?.cachedReadTokens ?? 0) > 0);
  const missing = missingContextOf(turns) ?? (hasAnyCache ? null : "cache-writes");
  if (missing) return { missing };
  const freeModel = options.freeModel === true;

  const rewritten: { tokens: number; wastePerToken: number; inRoom: boolean; implicit: boolean }[] = [];
  for (const conversation of Map.groupBy(turns, ({ conversationId }) => conversationId).values()) {
    for (let index = 1; index < conversation.length; index++) {
      const hit = rewrittenAfterBreak(conversation[index - 1]!, conversation[index]!, oneHourWriteShare);
      if (hit) rewritten.push(hit);
    }
  }

  const weighted = turns.reduce((total, { tokens, model }) => total + (tokens ? weightedTokens(tokens, model, oneHourWriteShare) : 0), 0);
  const wasted = rewritten.reduce((total, { tokens, wastePerToken }) => total + tokens * wastePerToken, 0);
  const roomRewrites = rewritten.filter(({ inRoom }) => inRoom).length;
  const implicitHits = rewritten.filter(({ implicit }) => implicit).length;
  const mode: "explicit" | "implicit" = !hasExplicitWrites || (rewritten.length > 0 && implicitHits > rewritten.length / 2) ? "implicit" : "explicit";
  const resolved = resolvedTurnUsdOf(turns, { oneHourWriteShare, freeModel });
  let usdSum = 0;
  let sawUsd = false;
  for (const entry of resolved) {
    if (entry !== null) {
      usdSum += entry.amount;
      sawUsd = true;
    }
  }
  const usdTotal = sawUsd ? usdSum : null;
  const usdWasted = usdTotal !== null && weighted > 0 ? usdTotal * (wasted / weighted) : null;

  return {
    missing: null,
    rewrites: rewritten.length,
    roomRewrites,
    mode,
    weighted,
    wasted,
    usdWasted,
    freeModel,
    found: !freeModel && rewritten.length >= REWRITES_WORTH_TELLING && weighted > 0 && wasted / weighted >= SHARE_WORTH_TELLING,
  };
}

/** The tokens of the context before that the turn rewrote or re-sent uncached after a break; null when it didn't. */
function rewrittenAfterBreak(before: TurnSample, turn: TurnSample, oneHourWriteShare: number) {
  if (!hasContext(before) || !isMeasured(turn) || turn.startedAt === null) return null;
  if (switchedStream(before, turn)) return null;
  if (turn.startedAt - before.endedAt < BREAK || before.context.used < LARGE_CONTEXT || compacted(before, turn)) return null;
  // Mid-turn compaction shrinks context below before.context.used and writes a fresh compacted prefix; not a cache expiry.
  if (turn.context.used < before.context.used * 0.9) return null;
  const growth = Math.max(0, grownBy(before, turn));
  const ratio = priceRatioOf(turn.model, oneHourWriteShare);
  const inRoom = turn.conversationKind === "room";

  if (turn.tokens.cachedWriteTokens > 0) {
    const tokens = Math.min(before.context.used, turn.tokens.cachedWriteTokens - growth);
    if (tokens >= before.context.used / 2) {
      return { tokens, wastePerToken: ratio.cachedWrite - ratio.cachedRead, inRoom, implicit: false };
    }
  }
  if (turn.tokens.cachedWriteTokens === 0 && turn.tokens.inputTokens > 0) {
    const tokens = Math.min(before.context.used, turn.tokens.inputTokens - growth);
    if (tokens >= before.context.used / 2) {
      return { tokens, wastePerToken: ratio.input - ratio.cachedRead, inRoom, implicit: true };
    }
  }
  return null;
}

const grownBy = (before: TurnWithContext, turn: TurnWithContext) => turn.context.used - before.context.used;
