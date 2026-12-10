import { describe, expect, test } from "bun:test";
import { cacheRewritesOf } from "../src/cache-rewrite.ts";
import { K, MINUTE, turn } from "./samples.ts";

const working = (conversationId: string, endedAt: number, context = 150 * K) =>
  turn({ conversationId, endedAt, context, tokens: { cachedReadTokens: 1_000 * K, cachedWriteTokens: 5 * K, outputTokens: 4 * K } });

/** A message `breakMinutes` after a turn that ended at `after`, whose 150K context the agent wrote to the cache again. */
function afterBreak(conversationId: string, after: number, breakMinutes: number, { written = 152 * K, context = 152 * K } = {}) {
  const startedAt = after + breakMinutes * MINUTE;
  return turn({ conversationId, startedAt, endedAt: startedAt + MINUTE, context, tokens: { cachedWriteTokens: written, outputTokens: 1 * K } });
}

/** Conversations that each worked, took a break of `breakMinutes` and came back to a cache written again. */
const breaks = (count: number, breakMinutes = 6) =>
  Array.from({ length: count }, (_, index) => {
    const start = index * 100 * MINUTE;
    return [working(`c${index}`, start), afterBreak(`c${index}`, start, breakMinutes)];
  }).flat();

describe("cache written again after breaks", () => {
  test("counts what a message after a break wrote to the cache again, beyond what the context grew by", () => {
    const rule = cacheRewritesOf(breaks(5));
    expect(rule).toMatchObject({ missing: null, rewrites: 5, found: true });
    expect(rule.missing === null && rule.weighted).toBeCloseTo(5 * (1_000 * K * 0.1 + 5 * K * 1.25 + 4 * K * 5) + 5 * (152 * K * 1.25 + 1 * K * 5));
    expect(rule.missing === null && rule.wasted).toBeCloseTo(5 * 150 * K * 1.15);
  });

  test("weighs what a rewrite wasted at the price of the turn that wrote it", () => {
    const onFable = (index: number) => {
      const start = index * 100 * MINUTE;
      const back = afterBreak(`c${index}`, start, 6);
      return [working(`c${index}`, start), { ...back, model: "claude-fable-5-2" }];
    };
    const rule = cacheRewritesOf([0, 1, 2, 3, 4].flatMap(onFable));
    expect(rule.missing === null && rule.wasted).toBeCloseTo(5 * 150 * K * (1.25 - 0.025));
  });

  test("leaves out breaks under 5 minutes, contexts under 100K, writes of less than half the context, and compactions", () => {
    expect(cacheRewritesOf([working("c1", 0), afterBreak("c1", 0, 4)])).toMatchObject({ rewrites: 0 });
    expect(cacheRewritesOf([working("c1", 0, 90 * K), afterBreak("c1", 0, 9)])).toMatchObject({ rewrites: 0 });
    expect(cacheRewritesOf([working("c1", 0), afterBreak("c1", 0, 9, { written: 70 * K })])).toMatchObject({ rewrites: 0 });
    expect(cacheRewritesOf([working("c1", 0), afterBreak("c1", 0, 9, { written: 230 * K, context: 230 * K })])).toMatchObject({ rewrites: 1 });
    expect(cacheRewritesOf([working("c1", 0), afterBreak("c1", 0, 9, { written: 200 * K, context: 300 * K })])).toMatchObject({ rewrites: 0 });
    expect(cacheRewritesOf([working("c1", 0), afterBreak("c1", 0, 9, { written: 150 * K, context: 30 * K })])).toMatchObject({ rewrites: 0 });
    // Mid-turn compaction shrinks context (150K -> 105K) without crossing <50% threshold
    expect(cacheRewritesOf([working("c1", 0), afterBreak("c1", 0, 20, { written: 200 * K, context: 105 * K })])).toMatchObject({ rewrites: 0 });
    // Model switch after a break is a fresh model cache, not expiry
    expect(cacheRewritesOf([{ ...working("c1", 0), model: "claude-opus-5-5" }, { ...afterBreak("c1", 0, 20), model: "gemini-4-neon" }])).toMatchObject({ rewrites: 0 });
  });

  test("pairs each turn with the one before it in its own conversation", () => {
    const interleaved = [working("c1", 0), working("c2", 8 * MINUTE), afterBreak("c1", 0, 9)];
    expect(cacheRewritesOf(interleaved)).toMatchObject({ rewrites: 1 });
    expect(cacheRewritesOf([working("c1", 0), afterBreak("c2", 0, 9)])).toMatchObject({ rewrites: 0 });
  });

  test("tells of it from 5 times on, once it is 5% of what the turns cost", () => {
    expect(cacheRewritesOf(breaks(4))).toMatchObject({ rewrites: 4, found: false });
    const busy = turn({ conversationId: "busy", endedAt: 0, context: 50 * K, tokens: { outputTokens: 4_000 * K } });
    expect(cacheRewritesOf([busy, ...breaks(5)])).toMatchObject({ rewrites: 5, found: false });
  });

  test("detects cold implicit-cache misses after breaks (Antigravity/Codex/DeepSeek) and distinguishes room rewrites", () => {
    const implicitBreaks = Array.from({ length: 5 }, (_, index) => {
      const start = index * 100 * MINUTE;
      const before = turn({
        conversationId: `ag-${index}`,
        endedAt: start,
        context: 150 * K,
        model: "gemini-4-neon",
        tokens: { cachedReadTokens: 1_000 * K, inputTokens: 10 * K, outputTokens: 3 * K },
      });
      const back = turn({
        conversationId: `ag-${index}`,
        startedAt: start + 10 * MINUTE,
        endedAt: start + 11 * MINUTE,
        context: 152 * K,
        model: "gemini-4-neon",
        tokens: { inputTokens: 152 * K, outputTokens: 2 * K },
      });
      return [before, back];
    }).flat();
    const implicitRule = cacheRewritesOf(implicitBreaks);
    expect(implicitRule).toMatchObject({ missing: null, rewrites: 5, mode: "implicit", found: true });

    const roomBreaks = breaks(5).map((t) => ({ ...t, conversationKind: "room" as const }));
    expect(cacheRewritesOf(roomBreaks)).toMatchObject({ missing: null, rewrites: 5, roomRewrites: 5, found: true });
    expect(cacheRewritesOf(roomBreaks, 0, { freeModel: true })).toMatchObject({ freeModel: true, found: false });
  });

  test("says what it couldn't weigh: no context size, or no cache activity", () => {
    expect(cacheRewritesOf([])).toEqual({ missing: "turns" });
    expect(cacheRewritesOf([turn({ endedAt: 0, tokens: { cachedWriteTokens: 5 * K } })])).toEqual({ missing: "context" });
    expect(cacheRewritesOf([turn({ endedAt: 0, context: 150 * K, tokens: { inputTokens: 150 * K } })])).toEqual({ missing: "cache-writes" });
  });
});
