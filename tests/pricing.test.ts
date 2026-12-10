import { describe, expect, test } from "bun:test";
import { estimatedApiUsd, modelPricingOf, turnApiUsd } from "../src/pricing.ts";
import { K, turn } from "./samples.ts";

describe("model API pricing", () => {
  test("resolves known models with or without provider prefixes and ignores local/free models", () => {
    expect(modelPricingOf("claude-opus-5-5")).toMatchObject({ input: 4, output: 20, cacheRead: 0.2, cacheWrite5m: 5, cacheWrite1h: 8 });
    expect(modelPricingOf("google-ai-ultra/gemini-4-neon")).toMatchObject({ input: 3, output: 15, cacheRead: 0.15, cacheWrite5m: 0 });
    expect(modelPricingOf("gateway/gpt6.1-sol")).toMatchObject({ input: 2, output: 10, cacheRead: 0.1 });
    expect(modelPricingOf("sandbox/gpt-6.2-sol")).toMatchObject({ input: 2, output: 10, cacheRead: 0.1 });
    expect(modelPricingOf("qwen3.8-flash-next-q4")).toBeNull();
    expect(modelPricingOf("gemma-4-31b-it")).toBeNull();
    expect(modelPricingOf("unknown-model")).toBeNull();
  });

  test("calculates API-equivalent USD including 1h cache writes and long-context tiers", () => {
    // Gemini 4 Neon: 200K in ($0.60) + 800K read ($0.12) + 10K out ($0.15) = $0.87
    expect(
      estimatedApiUsd({ inputTokens: 200 * K, cachedReadTokens: 800 * K, cachedWriteTokens: 0, outputTokens: 10 * K }, "gemini-4-neon"),
    ).toBeCloseTo(0.87, 6);

    // Claude Opus 5.5 with 1h cache write ($8/M) vs 5m ($5/M)
    const claudeTokens = { inputTokens: 0, cachedReadTokens: 1_000 * K, cachedWriteTokens: 100 * K, outputTokens: 10 * K };
    expect(estimatedApiUsd(claudeTokens, "claude-opus-5-5", { oneHourWriteShare: 0 })).toBeCloseTo(0.2 + 0.5 + 0.2, 6);
    expect(estimatedApiUsd(claudeTokens, "claude-opus-5-5", { oneHourWriteShare: 1 })).toBeCloseTo(0.2 + 0.8 + 0.2, 6);

    // GPT 6.2 Sol long-context tier (>272K doubles input/cacheRead/cacheWrite and 1.5x output)
    const gptTokens = { inputTokens: 100 * K, cachedReadTokens: 1_000 * K, cachedWriteTokens: 0, outputTokens: 10 * K };
    expect(estimatedApiUsd(gptTokens, "gpt-6.2-sol", { contextUsed: 100 * K })).toBeCloseTo(0.2 + 0.1 + 0.1, 6);
    expect(estimatedApiUsd(gptTokens, "gpt-6.2-sol", { contextUsed: 300 * K })).toBeCloseTo(0.4 + 0.2 + 0.15, 6);
  });

  test("turnApiUsd prefers reported delta, falls back to estimated API price, and respects freeModel", () => {
    const sample = turn({
      endedAt: 0,
      model: "gemini-4-neon",
      tokens: { inputTokens: 200 * K, cachedReadTokens: 800 * K, outputTokens: 10 * K },
    });
    expect(turnApiUsd(sample, { reportedDelta: 1.25 })).toEqual({ amount: 1.25, source: "reported" });
    expect(turnApiUsd(sample, { reportedDelta: null })).toEqual({ amount: 0.87, source: "estimated" });
    expect(turnApiUsd(sample, { reportedDelta: null, freeModel: true })).toBeNull();
  });
});
