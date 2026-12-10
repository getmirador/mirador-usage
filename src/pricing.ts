import type { TurnSample, TurnUsage } from "../mirador/api.ts";

/** Per-million-token API rates in USD. */
export interface ModelPricing {
  input: number;
  output: number;
  cacheRead: number;
  /** 5-minute cache write rate (0 for implicit-cache providers). */
  cacheWrite5m: number;
  /** 1-hour cache write rate (falls back to cacheWrite5m if provider has no 1h tier). */
  cacheWrite1h?: number;
  /** Higher-context pricing tier applied when contextUsed exceeds inputTokensAbove. */
  longContext?: {
    above: number;
    input: number;
    output: number;
    cacheRead: number;
    cacheWrite5m: number;
    cacheWrite1h?: number;
  };
}

export type UsdSource = "reported" | "estimated" | "mixed";

interface PricingRule {
  pattern: RegExp;
  pricing: ModelPricing;
}

const PRICING_RULES: PricingRule[] = [
  // Local / explicitly free models — never estimate paid API pricing
  { pattern: /(?:^|\/)(?:gemma-4-|.*-q[48](?:$|[-_]))/i, pricing: { input: 0, output: 0, cacheRead: 0, cacheWrite5m: 0 } },

  // Anthropic Claude
  { pattern: /\bclaude-fable-5[.-]2\b/i, pricing: { input: 8, output: 40, cacheRead: 0.2, cacheWrite5m: 10, cacheWrite1h: 16 } },
  { pattern: /\bclaude-fable-5[.-]1\b/i, pricing: { input: 10, output: 50, cacheRead: 0.25, cacheWrite5m: 12.5, cacheWrite1h: 20 } },
  { pattern: /\bclaude-fable-5\b/i, pricing: { input: 10, output: 50, cacheRead: 1, cacheWrite5m: 12.5, cacheWrite1h: 20 } },
  { pattern: /\bclaude-opus-5[.-]5\b/i, pricing: { input: 4, output: 20, cacheRead: 0.2, cacheWrite5m: 5, cacheWrite1h: 8 } },
  { pattern: /\bclaude-opus(?:-[45](?:[.-]\d+)?)?\b/i, pricing: { input: 5, output: 25, cacheRead: 0.5, cacheWrite5m: 6.25, cacheWrite1h: 10 } },
  { pattern: /\bclaude-sonnet-5[.-]5\b/i, pricing: { input: 2, output: 10, cacheRead: 0.1, cacheWrite5m: 2.5, cacheWrite1h: 4 } },
  { pattern: /\bclaude-sonnet-5\b/i, pricing: { input: 2, output: 10, cacheRead: 0.2, cacheWrite5m: 2.5, cacheWrite1h: 4 } },
  { pattern: /\bclaude-sonnet(?:-[34](?:[.-]\d+)?)?\b/i, pricing: { input: 3, output: 15, cacheRead: 0.3, cacheWrite5m: 3.75, cacheWrite1h: 6 } },
  {
    pattern: /\bclaude-haiku-5[.-]5\b/i,
    pricing: {
      input: 0.1,
      output: 0.5,
      cacheRead: 0.01,
      cacheWrite5m: 0.125,
      cacheWrite1h: 0.2,
      longContext: { above: 100_000, input: 0.5, output: 2.5, cacheRead: 0.05, cacheWrite5m: 0.625, cacheWrite1h: 1.0 },
    },
  },
  { pattern: /\bclaude-haiku(?:-[34](?:[.-]\d+)?)?\b/i, pricing: { input: 1, output: 5, cacheRead: 0.1, cacheWrite5m: 1.25, cacheWrite1h: 2 } },

  // Google Gemini (implicit prompt caching -> cacheWrite = 0)
  { pattern: /\bgemini-4-(?:argon|carbon)\b/i, pricing: { input: 4, output: 20, cacheRead: 0.2, cacheWrite5m: 0 } },
  { pattern: /\bgemini-4-neon\b/i, pricing: { input: 3, output: 15, cacheRead: 0.15, cacheWrite5m: 0 } },
  { pattern: /\bgemini-4-hydrogen\b/i, pricing: { input: 1.5, output: 7.5, cacheRead: 0.075, cacheWrite5m: 0 } },
  { pattern: /\bgemini-3[.-][678]-flash\b/i, pricing: { input: 0.75, output: 3.75, cacheRead: 0.075, cacheWrite5m: 0 } },
  { pattern: /\bgemini-3[.-]5-flash-lite\b/i, pricing: { input: 0.3, output: 2.5, cacheRead: 0.03, cacheWrite5m: 0 } },
  { pattern: /\bgemini-3[.-]5-flash\b/i, pricing: { input: 1.5, output: 9, cacheRead: 0.15, cacheWrite5m: 0 } },
  { pattern: /\bgemini-3[.-]1-flash-lite\b/i, pricing: { input: 0.25, output: 1.5, cacheRead: 0.025, cacheWrite5m: 0 } },
  {
    pattern: /\bgemini-(?:3[.-]1-pro|pro-latest)\b/i,
    pricing: {
      input: 2,
      output: 12,
      cacheRead: 0.2,
      cacheWrite5m: 0,
      longContext: { above: 200_000, input: 4, output: 18, cacheRead: 0.4, cacheWrite5m: 0 },
    },
  },
  { pattern: /\bgemini-3-flash\b/i, pricing: { input: 0.5, output: 3, cacheRead: 0.05, cacheWrite5m: 0 } },
  { pattern: /\bgemini-2[.-]5-pro\b/i, pricing: { input: 0.75, output: 3.75, cacheRead: 0.075, cacheWrite5m: 0 } },
  { pattern: /\bgemini-2[.-]5-flash-lite\b/i, pricing: { input: 0.1, output: 0.4, cacheRead: 0.01, cacheWrite5m: 0 } },
  { pattern: /\bgemini-2[.-]5-flash\b/i, pricing: { input: 0.3, output: 2.5, cacheRead: 0.03, cacheWrite5m: 0 } },

  // OpenAI GPT / Codex / o-series (allow missing hyphen like "gpt6.1-sol")
  {
    pattern: /\bgpt-?6[.-]2-astra\b/i,
    pricing: {
      input: 8,
      output: 40,
      cacheRead: 0.4,
      cacheWrite5m: 10,
      longContext: { above: 272_000, input: 16, output: 60, cacheRead: 0.8, cacheWrite5m: 20 },
    },
  },
  {
    pattern: /\bgpt-?6-astra\b/i,
    pricing: {
      input: 10,
      output: 50,
      cacheRead: 1,
      cacheWrite5m: 12.5,
      longContext: { above: 272_000, input: 20, output: 75, cacheRead: 2, cacheWrite5m: 25 },
    },
  },
  {
    pattern: /\bgpt-?6[.-][12]-sol\b/i,
    pricing: {
      input: 2,
      output: 10,
      cacheRead: 0.1,
      cacheWrite5m: 2.5,
      longContext: { above: 272_000, input: 4, output: 15, cacheRead: 0.2, cacheWrite5m: 5 },
    },
  },
  {
    pattern: /\bgpt-?6-sol\b/i,
    pricing: {
      input: 2,
      output: 10,
      cacheRead: 0.2,
      cacheWrite5m: 2.5,
      longContext: { above: 272_000, input: 4, output: 15, cacheRead: 0.4, cacheWrite5m: 5 },
    },
  },
  {
    pattern: /\bgpt-?6[.-]1-terra\b/i,
    pricing: {
      input: 1,
      output: 5,
      cacheRead: 0.05,
      cacheWrite5m: 1.25,
      longContext: { above: 272_000, input: 2, output: 7.5, cacheRead: 0.1, cacheWrite5m: 2.5 },
    },
  },
  {
    pattern: /\bgpt-?6-luna\b/i,
    pricing: {
      input: 0.1,
      output: 0.5,
      cacheRead: 0.01,
      cacheWrite5m: 0.125,
      longContext: { above: 272_000, input: 0.2, output: 0.75, cacheRead: 0.02, cacheWrite5m: 0.25 },
    },
  },
  {
    pattern: /\bgpt-?5[.-]6-sol\b/i,
    pricing: {
      input: 4,
      output: 20,
      cacheRead: 0.4,
      cacheWrite5m: 5,
      longContext: { above: 272_000, input: 8, output: 30, cacheRead: 0.8, cacheWrite5m: 10 },
    },
  },
  {
    pattern: /\bgpt-?5[.-]6-terra\b/i,
    pricing: {
      input: 2,
      output: 12,
      cacheRead: 0.2,
      cacheWrite5m: 2.5,
      longContext: { above: 272_000, input: 4, output: 18, cacheRead: 0.4, cacheWrite5m: 5 },
    },
  },
  {
    pattern: /\bgpt-?5[.-]6-luna\b/i,
    pricing: {
      input: 0.2,
      output: 1.2,
      cacheRead: 0.02,
      cacheWrite5m: 0.25,
      longContext: { above: 272_000, input: 0.4, output: 1.8, cacheRead: 0.04, cacheWrite5m: 0.5 },
    },
  },
  {
    pattern: /\bgpt-?5[.-]5\b/i,
    pricing: {
      input: 5,
      output: 30,
      cacheRead: 0.5,
      cacheWrite5m: 0,
      longContext: { above: 272_000, input: 10, output: 45, cacheRead: 1, cacheWrite5m: 0 },
    },
  },
  { pattern: /\bgpt-?5[.-]4-mini\b/i, pricing: { input: 0.75, output: 4.5, cacheRead: 0.075, cacheWrite5m: 0 } },
  { pattern: /\bgpt-?5[.-]4-nano\b/i, pricing: { input: 0.2, output: 1.25, cacheRead: 0.02, cacheWrite5m: 0 } },
  {
    pattern: /\bgpt-?5[.-]4\b/i,
    pricing: {
      input: 2.5,
      output: 15,
      cacheRead: 0.25,
      cacheWrite5m: 0,
      longContext: { above: 272_000, input: 5, output: 22.5, cacheRead: 0.5, cacheWrite5m: 0 },
    },
  },
  { pattern: /\bgpt-?5[.-](?:3-codex|2)\b/i, pricing: { input: 1.75, output: 14, cacheRead: 0.175, cacheWrite5m: 0 } },
  { pattern: /\bgpt-?5-mini\b/i, pricing: { input: 0.25, output: 2, cacheRead: 0.025, cacheWrite5m: 0 } },
  { pattern: /\bgpt-?5-nano\b/i, pricing: { input: 0.05, output: 0.4, cacheRead: 0.005, cacheWrite5m: 0 } },
  { pattern: /\bgpt-?5(?:[.-]1)?\b/i, pricing: { input: 1.25, output: 10, cacheRead: 0.125, cacheWrite5m: 0 } },
  { pattern: /\bgpt-?4[.-]1-mini\b/i, pricing: { input: 0.4, output: 1.6, cacheRead: 0.1, cacheWrite5m: 0 } },
  { pattern: /\bgpt-?4[.-]1\b/i, pricing: { input: 2, output: 8, cacheRead: 0.5, cacheWrite5m: 0 } },
  { pattern: /\bgpt-?4o-mini\b/i, pricing: { input: 0.15, output: 0.6, cacheRead: 0.075, cacheWrite5m: 0 } },
  { pattern: /\bgpt-?4o\b/i, pricing: { input: 2.5, output: 10, cacheRead: 1.25, cacheWrite5m: 0 } },
  { pattern: /\bo3\b/i, pricing: { input: 2, output: 8, cacheRead: 0.5, cacheWrite5m: 0 } },

  // DeepSeek
  { pattern: /\bdeepseek-v4-pro\b/i, pricing: { input: 1.32, output: 3.96, cacheRead: 0.044, cacheWrite5m: 0 } },
  { pattern: /\bdeepseek-(?:v4(?:[.-]\d+)?-)?flash\b/i, pricing: { input: 0.3, output: 1.2, cacheRead: 0.006, cacheWrite5m: 0 } },

  // Grok
  {
    pattern: /\bgrok-4[.-][567]\b/i,
    pricing: {
      input: 2,
      output: 6,
      cacheRead: 0.5,
      cacheWrite5m: 0,
      longContext: { above: 200_000, input: 4, output: 12, cacheRead: 1, cacheWrite5m: 0 },
    },
  },
];

/** API pricing in USD per million tokens for a model name (with or without provider prefix), or null when unknown/free. */
export function modelPricingOf(model: string | null): ModelPricing | null {
  if (!model) return null;
  const bare = model.includes("/") ? model.slice(model.lastIndexOf("/") + 1) : model;
  const hit = PRICING_RULES.find(({ pattern }) => pattern.test(bare));
  if (!hit) return null;
  const p = hit.pricing;
  if (p.input === 0 && p.output === 0 && p.cacheRead === 0 && p.cacheWrite5m === 0) return null;
  return p;
}

/** Estimated API cost in USD for one turn's tokens on a known paid model, or null when unpriced. */
export function estimatedApiUsd(
  tokens: TurnUsage,
  model: string | null,
  options: { oneHourWriteShare?: number; contextUsed?: number | null } = {},
): number | null {
  const pricing = modelPricingOf(model);
  if (!pricing) return null;
  const useLong = Boolean(pricing.longContext && options.contextUsed != null && options.contextUsed > pricing.longContext.above);
  const tier = useLong ? pricing.longContext! : pricing;
  const share1h = options.oneHourWriteShare ?? 0;
  const write1h = tier.cacheWrite1h ?? tier.cacheWrite5m;
  const writeRate = tier.cacheWrite5m + (write1h - tier.cacheWrite5m) * share1h;
  return (
    (tokens.inputTokens * tier.input +
      tokens.outputTokens * tier.output +
      tokens.cachedReadTokens * tier.cacheRead +
      tokens.cachedWriteTokens * writeRate) /
    1_000_000
  );
}

/** Unified USD cost for a single turn: reported delta when present, else estimated API cost for non-free profiles. */
export function turnApiUsd(
  turn: Pick<TurnSample, "tokens" | "model" | "context">,
  options: { reportedDelta?: number | null; oneHourWriteShare?: number; freeModel?: boolean } = {},
): { amount: number; source: "reported" | "estimated" } | null {
  if (options.reportedDelta !== undefined && options.reportedDelta !== null) {
    return { amount: options.reportedDelta, source: "reported" };
  }
  if (options.freeModel || !turn.tokens) return null;
  const est = estimatedApiUsd(turn.tokens, turn.model, {
    oneHourWriteShare: options.oneHourWriteShare ?? 0,
    contextUsed: turn.context?.used ?? null,
  });
  return est !== null ? { amount: est, source: "estimated" } : null;
}

export function mergeUsdSource(current: UsdSource | null, next: "reported" | "estimated"): UsdSource {
  if (current === null) return next;
  return current === next ? current : "mixed";
}
