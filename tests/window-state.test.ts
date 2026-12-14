import { afterEach, describe, expect, test } from "bun:test";
import type { UsageOverview } from "../mirador/api.ts";
import { buildUsageWindowState, periodStartOf, statsSinceOf } from "../src/window-state.ts";
import { HOUR, K, MINUTE, turn } from "./samples.ts";

describe("Usage window state builder", () => {
  test("aggregates profiles, workspaces, models, kinds, daily series, plan limits and Worth a look", () => {
    const now = Date.UTC(2026, 11, 6, 12, 0, 0);
    const t1 = {
      ...turn({
        conversationId: "c1",
        endedAt: now - 10 * MINUTE,
        context: 300 * K,
        windowSize: 1_000 * K,
        model: "claude-opus-5-5",
        toolCalls: 15,
        tokens: { cachedReadTokens: 9_000 * K, cachedWriteTokens: 100 * K, outputTokens: 20 * K },
        costSoFar: { amount: 2.5, currency: "USD" },
      }),
      profileId: "p1",
      workspaceId: "w1",
    };
    const t2 = {
      ...turn({
        conversationId: "c2",
        endedAt: now - 2 * HOUR,
        context: 120 * K,
        windowSize: 1_000 * K,
        model: "gemini-4-neon",
        conversationKind: "room",
        toolCalls: 5,
        tokens: { inputTokens: 200 * K, cachedReadTokens: 800 * K, outputTokens: 10 * K },
      }),
      profileId: "p2",
      workspaceId: "w2",
    };

    const overview: UsageOverview = {
      since: now - 7 * 24 * HOUR,
      workspaces: [
        { id: "w1", name: "mirador" },
        { id: "w2", name: "cloudbreak" },
      ],
      profiles: [
        {
          id: "p1",
          name: "Claude Personal",
          agent: "claude",
          keepCacheWarm: true,
          freeModel: false,
          currentPlanLimits: [{ fiveHour: { usedPercent: 72, resetsAt: now + 3 * HOUR, reportedAt: now - MINUTE }, sevenDay: null }],
          planLimitSamples: [
            { window: "five-hour", usedPercent: 48, resetsAt: now + 3 * HOUR, at: now - 30 * MINUTE },
            { window: "five-hour", usedPercent: 60, resetsAt: now + 3 * HOUR, at: now - 15 * MINUTE },
            { window: "five-hour", usedPercent: 72, resetsAt: now + 3 * HOUR, at: now - MINUTE },
          ],
        },
        {
          id: "p2",
          name: "Antigravity",
          agent: "antigravity",
          keepCacheWarm: false,
          freeModel: false,
          currentPlanLimits: [],
          planLimitSamples: [],
        },
      ],
      conversations: [
        {
          id: "c1",
          title: "Refactor plugins",
          workspaceId: "w1",
          workspaceName: "mirador",
          profileId: "p1",
          profileName: "Claude Personal",
          agent: "claude",
          kind: "normal",
          lastActivityAt: t1.endedAt,
          turns: 1,
          toolCalls: 15,
          context: { used: 300 * K, size: 1_000 * K },
          tokens: t1.tokens!,
          reportedCost: { amount: 2.5, currency: "USD" },
          keepCacheWarm: true,
          freeModel: false,
        },
        {
          id: "c2",
          title: "Ops Room: Antigravity",
          workspaceId: "w2",
          workspaceName: "cloudbreak",
          profileId: "p2",
          profileName: "Antigravity",
          agent: "antigravity",
          kind: "room",
          lastActivityAt: t2.endedAt,
          turns: 1,
          toolCalls: 5,
          context: { used: 120 * K, size: 1_000 * K },
          tokens: t2.tokens!,
          reportedCost: null,
          keepCacheWarm: false,
          freeModel: false,
        },
      ],
      turns: [t1, t2],
    };

    const state = buildUsageWindowState({
      overview,
      tab: "overview",
      period: "7d",
      workspaceFilter: "all",
      profileFilter: "all",
      compareStats: false,
      now,
      profileRequestsByProfile: new Map(),
      loadingRequests: false,
      stats: { loading: false, error: null, report: null, selectedTool: null, toolLoading: false, toolError: null, toolReport: null },
      conversation: { id: null, loading: false, error: null, detail: null },
    });

    expect(state.totals.conversations).toBe(2);
    expect(state.totals.reportedUsd).toBe(2.5);
    expect(state.byProfile).toHaveLength(2);
    expect(state.byWorkspace).toHaveLength(2);
    expect(state.byKind.map((k) => k.key).sort()).toEqual(["normal", "room"]);
    expect(state.planLimits).toHaveLength(1);
    expect(state.planLimits[0]!.windows[0]!.willHitBeforeReset).toBe(true);
    // Both plan-pace AND heavy-context on c1 should surface in Worth a look!
    expect(state.worthALook.map((w) => w.finding.kind)).toContain("plan-pace");
    expect(state.worthALook.map((w) => w.finding.kind)).toContain("heavy-context");
    expect(state.conversations[0]!.heavyFinding).toContain("Heavy context");
  });

  const monthToDateAt = (now: number, turns: UsageOverview["turns"] = []) =>
    buildUsageWindowState({
      overview: {
        since: now - 40 * 24 * HOUR,
        workspaces: [{ id: "w1", name: "mirador" }],
        profiles: [{ id: "p1", name: "Claude", agent: "claude", keepCacheWarm: false, freeModel: false, currentPlanLimits: [], planLimitSamples: [] }],
        conversations: [],
        turns,
      },
      tab: "overview",
      period: "mtd",
      workspaceFilter: "all",
      profileFilter: "all",
      compareStats: false,
      now,
      profileRequestsByProfile: new Map(),
      loadingRequests: false,
      stats: { loading: false, error: null, report: null, selectedTool: null, toolLoading: false, toolError: null, toolReport: null },
      conversation: { id: null, loading: false, error: null, detail: null },
    });

  test("month to date starts at local midnight on the 1st and seeds one day per day of the month so far", () => {
    const now = new Date(2026, 11, 14, 12).getTime();
    const firstOfMonth = new Date(2026, 11, 1).getTime();
    const sample = (conversationId: string, endedAt: number) => ({
      ...turn({ conversationId, endedAt, model: "claude-opus-5-5", tokens: { inputTokens: 10 * K, outputTokens: 1 * K } }),
      profileId: "p1",
      workspaceId: "w1",
    });

    const state = monthToDateAt(now, [sample("old", firstOfMonth - MINUTE), sample("new", firstOfMonth + MINUTE)]);

    expect(periodStartOf("mtd", now)).toBe(firstOfMonth);
    expect(statsSinceOf("mtd", now)).toBe("2026-12-01");
    expect(statsSinceOf("7d", now)).toBe("7d");
    expect(state.totals.turns).toBe(1);
    expect(state.daily.map((d) => d.date)).toHaveLength(14);
    expect(state.daily[0]).toMatchObject({ date: "2026-12-01", turns: 1 });
    expect(state.daily.at(-1)!.date).toBe("2026-12-14");
  });

  describe("across a DST change, month to date seeds each calendar day once", () => {
    const zone = process.env.TZ;
    afterEach(() => {
      if (zone === undefined) delete process.env.TZ;
      else process.env.TZ = zone;
    });

    test("New York, just after midnight, after clocks went forward", () => {
      process.env.TZ = "America/New_York";
      const dates = monthToDateAt(new Date(2026, 2, 14, 0, 30).getTime()).daily.map((d) => d.date);
      expect(dates).toHaveLength(14);
      expect(dates[0]).toBe("2026-03-01");
      expect(dates).toContain("2026-03-08");
      expect(dates.at(-1)).toBe("2026-03-14");
    });

    test("Budapest, just before midnight, after clocks went back", () => {
      process.env.TZ = "Europe/Budapest";
      const dates = monthToDateAt(new Date(2026, 9, 28, 23, 30).getTime()).daily.map((d) => d.date);
      expect(dates).toHaveLength(28);
      expect(dates[0]).toBe("2026-10-01");
      expect(dates.at(-1)).toBe("2026-10-28");
    });
  });
});
