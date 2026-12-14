import { describe, expect, test } from "bun:test";
import type { UsageOverview } from "../mirador/api.ts";
import { buildUsageWindowState, periodStartOf, statsSinceOf, type PeriodKey } from "../src/window-state.ts";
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
    // $2.50 reported (Claude) + $0.87 estimated API value (Gemini 4 Neon)
    expect(state.totals.reportedUsd).toBeCloseTo(3.37, 2);
    expect(state.totals.usdSource).toBe("mixed");
    expect(state.byProfile).toHaveLength(2);
    expect(state.byProfile.find((p) => p.key === "p1")).toMatchObject({ reportedUsd: 2.5, usdSource: "reported" });
    const agProfile = state.byProfile.find((p) => p.key === "p2")!;
    expect(agProfile.reportedUsd).toBeCloseTo(0.87, 2);
    expect(agProfile.usdSource).toBe("estimated");
    expect(state.byModel.find((m) => m.key === "gemini-4-neon")?.reportedUsd).toBeCloseTo(0.87, 2);
    expect(state.byWorkspace).toHaveLength(2);
    expect(state.byKind.map((k) => k.key).sort()).toEqual(["normal", "room"]);
    expect(state.planLimits).toHaveLength(1);
    expect(state.planLimits[0]!.windows[0]!.willHitBeforeReset).toBe(true);
    // Both plan-pace AND heavy-context on c1 should surface in Worth a look!
    expect(state.worthALook.map((w) => w.finding.kind)).toContain("plan-pace");
    expect(state.worthALook.map((w) => w.finding.kind)).toContain("heavy-context");
    expect(state.conversations[0]!.heavyFinding).toContain("Heavy context");
  });

  test("attributes 24h USD strictly to in-period turns and isolates switched-profile turns per profile filter", () => {
    const now = Date.UTC(2026, 11, 10, 12, 0, 0);
    const oldTurn = {
      ...turn({
        conversationId: "c1",
        endedAt: now - 3 * 24 * HOUR,
        context: 100 * K,
        model: "claude-opus-5-5",
        tokens: { cachedReadTokens: 1_000 * K, outputTokens: 10 * K },
        costSoFar: { amount: 10.0, currency: "USD" },
      }),
      profileId: "p1",
      workspaceId: "w-brought",
      costDelta: { amount: 10.0, currency: "USD" },
    };
    const recentClaudeTurn = {
      ...turn({
        conversationId: "c1",
        endedAt: now - 2 * HOUR,
        context: 120 * K,
        model: "claude-opus-5-5",
        tokens: { cachedReadTokens: 500 * K, outputTokens: 5 * K },
        costSoFar: { amount: 11.2, currency: "USD" },
      }),
      profileId: "p1",
      workspaceId: "w-brought",
      costDelta: { amount: 1.2, currency: "USD" },
    };
    // Conversation c1 later switched to p2 (Antigravity)
    const recentAgTurn = {
      ...turn({
        conversationId: "c1",
        endedAt: now - HOUR,
        context: 60 * K,
        model: "gemini-4-neon",
        tokens: { inputTokens: 100 * K, cachedReadTokens: 400 * K, outputTokens: 10 * K },
      }),
      profileId: "p2",
      workspaceId: "w-brought",
      costDelta: null,
    };

    const overview: UsageOverview = {
      since: now - 7 * 24 * HOUR,
      // Deliberately omit w-brought from overview.workspaces to verify fallback from conversation metadata
      workspaces: [],
      profiles: [
        { id: "p1", name: "Claude Personal", agent: "claude", keepCacheWarm: false, freeModel: false, currentPlanLimits: [], planLimitSamples: [] },
        { id: "p2", name: "Antigravity", agent: "antigravity", keepCacheWarm: false, freeModel: false, currentPlanLimits: [], planLimitSamples: [] },
      ],
      conversations: [
        {
          id: "c1",
          title: "Switched chat",
          workspaceId: "w-brought",
          workspaceName: "radiance · home-server",
          profileId: "p2",
          profileName: "Antigravity",
          agent: "antigravity",
          kind: "normal",
          lastActivityAt: recentAgTurn.endedAt,
          turns: 3,
          toolCalls: 0,
          context: { used: 60 * K, size: 1_000 * K },
          tokens: { inputTokens: 100 * K, cachedReadTokens: 1_900 * K, cachedWriteTokens: 0, outputTokens: 25 * K },
          reportedCost: { amount: 11.2, currency: "USD" },
          keepCacheWarm: false,
          freeModel: false,
        },
      ],
      turns: [oldTurn, recentClaudeTurn, recentAgTurn],
    };

    const baseInput = {
      overview,
      tab: "overview" as const,
      period: "24h" as const,
      workspaceFilter: "all",
      compareStats: false,
      now,
      profileRequestsByProfile: new Map(),
      loadingRequests: false,
      stats: { loading: false, error: null, report: null, selectedTool: null, toolLoading: false, toolError: null, toolReport: null },
      conversation: { id: null, loading: false, error: null, detail: null },
    };

    // Filtering by p1 (Claude Personal) on 24h: only $1.20 from recentClaudeTurn (not $10 oldTurn, not p2's turn)
    const claudeState = buildUsageWindowState({ ...baseInput, profileFilter: "p1" });
    expect(claudeState.totals.turns).toBe(1);
    expect(claudeState.totals.conversations).toBe(1);
    expect(claudeState.totals.reportedUsd).toBeCloseTo(1.2, 6);
    expect(claudeState.totals.usdSource).toBe("reported");
    expect(claudeState.byWorkspace[0]!.label).toBe("radiance · home-server");

    // Filtering by p2 (Antigravity) on 24h: only estimated Gemini API price ($0.30 + $0.06 + $0.15 = $0.51), zero Claude USD!
    const agState = buildUsageWindowState({ ...baseInput, profileFilter: "p2" });
    expect(agState.totals.turns).toBe(1);
    expect(agState.totals.reportedUsd).toBeCloseTo(0.51, 6);
    expect(agState.totals.usdSource).toBe("estimated");
  });

  test("month to date starts at local midnight on the 1st and seeds one day per day of the month so far", () => {
    const now = new Date(2026, 11, 14, 12).getTime();
    const firstOfMonth = new Date(2026, 11, 1).getTime();
    const sample = (conversationId: string, endedAt: number) => ({
      ...turn({ conversationId, endedAt, model: "claude-opus-5-5", tokens: { inputTokens: 10 * K, outputTokens: 1 * K } }),
      profileId: "p1",
      workspaceId: "w1",
    });
    const lastMonth = sample("old", firstOfMonth - MINUTE);
    const thisMonth = sample("new", firstOfMonth + MINUTE);
    const overview: UsageOverview = {
      since: firstOfMonth - 7 * 24 * HOUR,
      workspaces: [{ id: "w1", name: "mirador" }],
      profiles: [{ id: "p1", name: "Claude", agent: "claude", keepCacheWarm: false, freeModel: false, currentPlanLimits: [], planLimitSamples: [] }],
      conversations: [],
      turns: [lastMonth, thisMonth],
    };

    const state = buildUsageWindowState({
      overview,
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

    expect(periodStartOf("mtd", now)).toBe(firstOfMonth);
    expect(statsSinceOf("mtd", now)).toBe("2026-12-01");
    expect(statsSinceOf("7d", now)).toBe("7d");
    expect(state.totals.turns).toBe(1);
    expect(state.daily.map((d) => d.date)).toHaveLength(14);
    expect(state.daily[0]).toMatchObject({ date: "2026-12-01", turns: 1 });
    expect(state.daily.at(-1)!.date).toBe("2026-12-14");
  });

  test("the daily chart has one bar per calendar day across a DST change", () => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    process.env.TZ = "America/New_York";
    try {
      const datesOf = (period: PeriodKey, now: number) =>
        buildUsageWindowState({
          overview: { since: 0, workspaces: [], profiles: [], conversations: [], turns: [] },
          tab: "overview",
          period,
          workspaceFilter: "all",
          profileFilter: "all",
          compareStats: false,
          now,
          profileRequestsByProfile: new Map(),
          loadingRequests: false,
          stats: { loading: false, error: null, report: null, selectedTool: null, toolLoading: false, toolError: null, toolReport: null },
          conversation: { id: null, loading: false, error: null, detail: null },
        }).daily.map((d) => d.date);
      const marchDays = Array.from({ length: 14 }, (_, index) => `2026-03-${String(index + 1).padStart(2, "0")}`);

      expect(datesOf("mtd", new Date(2026, 2, 14, 0, 30).getTime())).toEqual(marchDays);
      expect(datesOf("7d", new Date(2026, 10, 3, 23, 30).getTime())).toEqual([
        "2026-10-28",
        "2026-10-29",
        "2026-10-30",
        "2026-10-31",
        "2026-11-01",
        "2026-11-02",
        "2026-11-03",
      ]);
    } finally {
      process.env.TZ = zone;
    }
  });
});
