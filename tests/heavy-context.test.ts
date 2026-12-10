import { describe, expect, test } from "bun:test";
import { heavyContextOf } from "../src/heavy-context.ts";
import { K, MINUTE, turn } from "./samples.ts";

/** About 31 requests re-reading 150K: 4.5M read from the cache, 150K written, 20K out. */
const heavyTurn = (endedAt: number, context = 150 * K) =>
  turn({ endedAt, context, tokens: { inputTokens: 1 * K, outputTokens: 20 * K, cachedReadTokens: 4_500 * K, cachedWriteTokens: 150 * K } });

describe("heavy context", () => {
  test("weighs what re-reading the context cost against reading one compacted to about 30K on a 200K window", () => {
    const rule = heavyContextOf([heavyTurn(MINUTE)]);
    expect(rule).toMatchObject({
      missing: null,
      context: 150 * K,
      windowSize: 200 * K,
      targetContext: 30 * K,
      threshold: 100 * K,
      requests: (1 * K + 4_500 * K + 150 * K) / (150 * K),
      weighted: 1 * K + 4_500 * K * 0.1 + 150 * K * 1.25 + 20 * K * 5,
      saved: 4_500 * K * (1 - 30 / 150) * 0.1,
      usdSaved: null,
      compactedBefore: false,
      freeModel: false,
      found: true,
    });
  });

  test("calibrates post-compaction target and threshold for 1M windows and observed compactions", () => {
    // 1M window at 130K doesn't nag (default 85K target -> 170K threshold)
    const mild1M = turn({
      endedAt: MINUTE,
      context: 130 * K,
      windowSize: 1_000 * K,
      tokens: { cachedReadTokens: 4_500 * K, cachedWriteTokens: 130 * K, outputTokens: 10 * K },
    });
    expect(heavyContextOf([mild1M])).toMatchObject({ targetContext: 85 * K, threshold: 170 * K, found: false });

    // Observed compactions at ~95K -> target 95K, threshold 190K; 280K chat fires with realistic savings + USD
    const observedHistory = [
      turn({ conversationId: "p1", endedAt: MINUTE, context: 300 * K, windowSize: 1_000 * K, tokens: { cachedReadTokens: 300 * K } }),
      turn({ conversationId: "p1", endedAt: 2 * MINUTE, context: 92 * K, windowSize: 1_000 * K, tokens: { cachedReadTokens: 92 * K } }),
      turn({ conversationId: "p2", endedAt: 3 * MINUTE, context: 320 * K, windowSize: 1_000 * K, tokens: { cachedReadTokens: 320 * K } }),
      turn({ conversationId: "p2", endedAt: 4 * MINUTE, context: 98 * K, windowSize: 1_000 * K, tokens: { cachedReadTokens: 98 * K } }),
    ];
    const bloated1M = turn({
      endedAt: 5 * MINUTE,
      context: 280 * K,
      windowSize: 1_000 * K,
      costSoFar: { amount: 4.0, currency: "USD" },
      tokens: { cachedReadTokens: 8_400 * K, cachedWriteTokens: 280 * K, outputTokens: 20 * K },
    });
    const calibrated = heavyContextOf([bloated1M], 0, { profileTurns: observedHistory });
    expect(calibrated).toMatchObject({ targetContext: 95 * K, threshold: 190 * K, found: true });
    expect(calibrated.missing === null && calibrated.usdSaved).toBeGreaterThan(1);

    // Free/local profiles never fire token-cost alarms
    expect(heavyContextOf([bloated1M], 0, { profileTurns: observedHistory, freeModel: true })).toMatchObject({ freeModel: true, found: false });
  });

  test("does not mistake Claude -> Antigravity profile/model handoffs for compactions", () => {
    const handoffs = [
      turn({ conversationId: "c1", endedAt: 1, context: 260 * K, windowSize: 1_000 * K, model: "claude-opus-5-5" }),
      turn({ conversationId: "c1", endedAt: 2, context: 55 * K, windowSize: 1_000 * K, model: "gemini-4-neon" }),
      turn({ conversationId: "c2", endedAt: 3, context: 280 * K, windowSize: 1_000 * K, model: "claude-opus-5-5" }),
      turn({ conversationId: "c2", endedAt: 4, context: 58 * K, windowSize: 1_000 * K, model: "gemini-4-neon" }),
    ];
    const target = turn({
      conversationId: "target",
      endedAt: 5,
      context: 250 * K,
      windowSize: 1_000 * K,
      model: "gemini-4-neon",
      tokens: { cachedReadTokens: 10_000 * K, outputTokens: 20 * K },
    });
    const rule = heavyContextOf([target], 0, { profileTurns: handoffs });
    expect(rule).toMatchObject({ missing: null, targetContext: 85 * K, threshold: 170 * K, found: true });
    expect(rule.missing === null && rule.usdSaved).toBeGreaterThan(0);
  });

  test("weighs the reads at the turn's model's price", () => {
    const onOpus = turn({ endedAt: MINUTE, context: 150 * K, model: "claude-opus-5-5", tokens: { inputTokens: 1 * K, outputTokens: 20 * K, cachedReadTokens: 4_500 * K, cachedWriteTokens: 150 * K } });
    expect(heavyContextOf([onOpus])).toMatchObject({
      weighted: 1 * K + 4_500 * K * 0.05 + 150 * K * 1.25 + 20 * K * 5,
      saved: 4_500 * K * (1 - 30 / 150) * 0.05,
    });
  });

  test("takes the context a turn re-read as between what the turn before left and what it did", () => {
    const rule = heavyContextOf([turn({ endedAt: MINUTE, context: 100 * K, tokens: {} }), heavyTurn(2 * MINUTE, 200 * K)]);
    expect(rule.missing === null && rule.saved).toBeCloseTo(4_500 * K * (1 - 30 / 150) * 0.1);
    expect(rule.missing === null && rule.context).toBe(200 * K);
  });

  test("counts only the turns after the last compaction, leaving out the turn that compacted", () => {
    const compacting = turn({ endedAt: 2 * MINUTE, context: 20 * K, tokens: { cachedReadTokens: 150 * K, outputTokens: 8 * K } });
    const after = turn({ endedAt: 3 * MINUTE, context: 40 * K, tokens: { cachedReadTokens: 300 * K } });
    const rule = heavyContextOf([heavyTurn(MINUTE), compacting, after]);
    expect(rule).toMatchObject({ context: 40 * K, weighted: 30 * K, saved: 0, compactedBefore: true, found: false });
  });

  test("reads the context and compactions of turns that reported no tokens, such as an agent's /compact", () => {
    const compactingWithoutTokens = turn({ endedAt: 2 * MINUTE, context: 20 * K });
    expect(heavyContextOf([heavyTurn(MINUTE), compactingWithoutTokens])).toMatchObject({ context: 20 * K, weighted: 0, compactedBefore: true, found: false });
  });

  test("skips turns that reported no tokens, such as one the user stopped", () => {
    const stopped = turn({ endedAt: 2 * MINUTE });
    expect(heavyContextOf([heavyTurn(MINUTE), stopped])).toMatchObject({ context: 150 * K, found: true });
  });

  test("finds nothing under a 100K context, under 20 requests, or saving under a fifth", () => {
    expect(heavyContextOf([heavyTurn(MINUTE, 90 * K)])).toMatchObject({ found: false });
    const fewRequests = turn({ endedAt: MINUTE, context: 150 * K, tokens: { cachedReadTokens: 1_500 * K, cachedWriteTokens: 150 * K } });
    expect(heavyContextOf([fewRequests])).toMatchObject({ requests: 11, found: false });
    const mostlyOutput = turn({ endedAt: MINUTE, context: 150 * K, tokens: { cachedReadTokens: 4_500 * K, outputTokens: 400 * K } });
    expect(heavyContextOf([mostlyOutput])).toMatchObject({ requests: 30, found: false });
  });

  test("says what it couldn't weigh: no turns, no tokens, or no context size", () => {
    expect(heavyContextOf([])).toEqual({ missing: "turns" });
    expect(heavyContextOf([turn({ endedAt: MINUTE, context: 150 * K })])).toEqual({ missing: "tokens" });
    expect(heavyContextOf([turn({ endedAt: MINUTE, context: 150 * K }), turn({ endedAt: 2 * MINUTE, tokens: {} })])).toMatchObject({ missing: null, weighted: 0 });
    expect(heavyContextOf([turn({ endedAt: MINUTE, tokens: { cachedReadTokens: 4_500 * K } })])).toEqual({ missing: "context" });
  });
});
