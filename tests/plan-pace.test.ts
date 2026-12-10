import { describe, expect, test } from "bun:test";
import type { PlanQuotaSample } from "../mirador/api.ts";
import { planPaceOf } from "../src/plan-pace.ts";
import { HOUR, K, MINUTE, turn } from "./samples.ts";

describe("plan-limit pace forecasting", () => {
  test("projects when a 5-hour window >=50% used will hit 100% before reset and names top burning conversations", () => {
    const now = 10 * HOUR;
    const resetsAt = now + 3 * HOUR;
    const samples: PlanQuotaSample[] = [
      { window: "five-hour", usedPercent: 40, resetsAt, at: now - 30 * MINUTE },
      { window: "five-hour", usedPercent: 52, resetsAt, at: now - 15 * MINUTE },
      { window: "five-hour", usedPercent: 64, resetsAt, at: now - 2 * MINUTE },
    ];
    const turns = [
      turn({ conversationId: "hot", endedAt: now - 10 * MINUTE, tokens: { outputTokens: 80 * K, cachedReadTokens: 2_000 * K } }),
      turn({ conversationId: "small", endedAt: now - 5 * MINUTE, tokens: { outputTokens: 2 * K } }),
    ];
    const res = planPaceOf(samples, now, turns);
    expect(res.missing).toBeNull();
    if (res.missing === null) {
      expect(res.found).toBe(true);
      expect(res.urgent?.window).toBe("five-hour");
      expect(res.urgent?.percentPerHour).toBeGreaterThan(45);
      expect(res.urgent?.msToLimit).toBeLessThan(HOUR);
      expect(res.topConversationIds[0]).toBe("hot");
    }
  });

  test("stays quiet under 50% used or when reset arrives before hitting 100%", () => {
    const now = 10 * HOUR;
    const resetsAt = now + 30 * MINUTE;
    const slow: PlanQuotaSample[] = [
      { window: "five-hour", usedPercent: 55, resetsAt, at: now - 30 * MINUTE },
      { window: "five-hour", usedPercent: 58, resetsAt, at: now - 15 * MINUTE },
      { window: "five-hour", usedPercent: 60, resetsAt, at: now - 1 * MINUTE },
    ];
    const res = planPaceOf(slow, now);
    expect(res).toMatchObject({ missing: null, found: false, urgent: null });
  });

  test("handles multi-group Antigravity windows and ignores samples from prior cycles", () => {
    const now = 10 * HOUR;
    const oldReset = now - HOUR;
    const newReset = now + 4 * HOUR;
    const samples: PlanQuotaSample[] = [
      { window: "five-hour", group: "Gemini", usedPercent: 90, resetsAt: oldReset, at: now - 90 * MINUTE },
      { window: "five-hour", group: "Gemini", usedPercent: 50, resetsAt: newReset, at: now - 30 * MINUTE },
      { window: "five-hour", group: "Gemini", usedPercent: 62, resetsAt: newReset, at: now - 15 * MINUTE },
      { window: "five-hour", group: "Gemini", usedPercent: 75, resetsAt: newReset, at: now - 1 * MINUTE },
      { window: "five-hour", group: "Claude", usedPercent: 10, resetsAt: newReset, at: now - 5 * MINUTE },
    ];
    const res = planPaceOf(samples, now);
    expect(res.missing).toBeNull();
    if (res.missing === null) {
      expect(res.windows).toHaveLength(2);
      expect(res.urgent?.group).toBe("Gemini");
      expect(res.found).toBe(true);
    }
  });

  test("drops stale null-reset quota windows while keeping active ones", () => {
    const now = 10 * 24 * HOUR;
    const pace = planPaceOf(
      [
        { window: "five-hour", group: "Claude and GPT models", usedPercent: 0, resetsAt: null, at: now - 3 * 24 * HOUR },
        { window: "seven-day", group: "Claude and GPT models", usedPercent: 0, resetsAt: null, at: now - 3 * 24 * HOUR },
        { window: "seven-day", group: "Gemini Models", usedPercent: 76, resetsAt: now + 2 * 24 * HOUR, at: now - HOUR },
      ],
      now,
    );
    expect(pace.missing).toBeNull();
    if (pace.missing !== null) return;
    expect(pace.windows.map((w) => `${w.group}:${w.window}`)).toEqual(["Gemini Models:seven-day"]);
  });
});
