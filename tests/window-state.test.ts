import { describe, expect, test } from "bun:test";
import type { TurnSample, UsageConversationSummary, UsageOverview } from "../mirador/api.ts";
import { buildUsageWindowState } from "../src/window-state.ts";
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

  test("24h counts only the cost, turns and tool calls of the last 24 hours, though the overview covers 7 days", () => {
    const now = Date.UTC(2026, 11, 6, 12, 0, 0);
    const placed = (sample: TurnSample) => ({ ...sample, profileId: "p1", workspaceId: "w1" });
    const tokens = { cachedReadTokens: 900 * K, cachedWriteTokens: 100 * K, outputTokens: 5 * K };
    const earlier = placed(turn({ conversationId: "c1", endedAt: now - 3 * 24 * HOUR, toolCalls: 4, tokens: { inputTokens: 1_000 * K }, costSoFar: { amount: 1, currency: "USD" } }));
    const lately = placed(turn({ conversationId: "c1", endedAt: now - HOUR, toolCalls: 2, tokens, costSoFar: { amount: 1.6, currency: "USD" } }));
    const onlyLately = placed(turn({ conversationId: "c2", endedAt: now - 2 * HOUR, toolCalls: 1, tokens, costSoFar: { amount: 5.3, currency: "USD" } }));
    const conversation = (id: string, lastActivityAt: number, turns: number, toolCalls: number, usd: number): UsageConversationSummary => ({
      id,
      title: id,
      workspaceId: "w1",
      workspaceName: "mirador",
      profileId: "p1",
      profileName: "Claude Personal",
      agent: "claude",
      kind: "normal",
      lastActivityAt,
      turns,
      toolCalls,
      context: null,
      tokens: { inputTokens: 0, outputTokens: 0, cachedReadTokens: 0, cachedWriteTokens: 0 },
      reportedCost: { amount: usd, currency: "USD" },
      keepCacheWarm: false,
      freeModel: false,
    });

    const state = buildUsageWindowState({
      overview: {
        since: now - 7 * 24 * HOUR,
        workspaces: [{ id: "w1", name: "mirador" }],
        profiles: [{ id: "p1", name: "Claude Personal", agent: "claude", keepCacheWarm: false, freeModel: false, currentPlanLimits: [], planLimitSamples: [] }],
        // Mirador's costs run from the overview's start: c1's $1.60 since 7 days ago, and c2's $0.30 since its cost before then.
        conversations: [conversation("c1", lately.endedAt, 2, 6, 1.6), conversation("c2", onlyLately.endedAt, 1, 1, 0.3)],
        turns: [earlier, onlyLately, lately],
      },
      tab: "overview",
      period: "24h",
      workspaceFilter: "all",
      profileFilter: "all",
      compareStats: false,
      now,
      profileRequestsByProfile: new Map(),
      loadingRequests: false,
      stats: { loading: false, error: null, report: null, selectedTool: null, toolLoading: false, toolError: null, toolReport: null },
      conversation: { id: null, loading: false, error: null, detail: null },
    });

    expect(state.totals.reportedUsd).toBeCloseTo(0.9);
    expect(state.byProfile[0]!.reportedUsd).toBeCloseTo(0.9);
    expect(state.daily.reduce((sum, d) => sum + d.reportedUsd, 0)).toBeCloseTo(0.9);
    const c1 = state.conversations.find((c) => c.id === "c1")!;
    expect(c1.reportedUsd).toBeCloseTo(0.6);
    expect(c1.turns).toBe(1);
    expect(c1.toolCalls).toBe(2);
    expect(c1.cacheHitPercent).toBe(90);
    expect(state.conversations.find((c) => c.id === "c2")!.reportedUsd).toBeCloseTo(0.3);
  });
});
