import type {
  ConversationKind,
  ModelRequestSample,
  OverviewTurnSample,
  PlanQuotaSample,
  TurnUsage,
  UsageConversationSummary,
  UsageOverview,
  UsageProfileOverview,
} from "../mirador/api.ts";
import { findingsOf, profileAdviceOf, type Finding } from "./advice.ts";
import { heavyContextOf } from "./heavy-context.ts";
import type { InspectViewData } from "./inspect.ts";
import { planPaceOf, type QuotaWindowPace } from "./plan-pace.ts";
import { DAY, HOUR, oneHourWriteShareOf, turnCostDeltas, weightedTokens } from "./turns.ts";

export type WindowTab = "overview" | "insights" | "conversation";
export type PeriodKey = "24h" | "7d" | "14d" | "30d";

export const PERIOD_MS: Record<PeriodKey, number> = {
  "24h": 24 * HOUR,
  "7d": 7 * DAY,
  "14d": 14 * DAY,
  "30d": 30 * DAY,
};

export interface WorthALookCard {
  id: string;
  profileId: string | null;
  profileName: string;
  agent: string;
  conversationId?: string;
  conversationTitle?: string;
  finding: Finding;
}

export interface ProfilePlanCard {
  profileId: string | null;
  profileName: string;
  agent: string;
  windows: QuotaWindowPace[];
  topConversations: { id: string; title: string }[];
}

export interface BreakdownRow {
  key: string;
  label: string;
  sublabel?: string;
  turns: number;
  toolCalls: number;
  weightedTokens: number;
  reportedUsd: number | null;
  cacheHitPercent: number | null;
  sharePercent: number;
  freeModel?: boolean;
  keepCacheWarm?: boolean;
}

export interface DaySeriesPoint {
  date: string;
  label: string;
  turns: number;
  toolCalls: number;
  weightedTokens: number;
  reportedUsd: number;
  cacheHitPercent: number | null;
}

export interface WindowConversationRow {
  id: string;
  title: string;
  workspaceId: string;
  workspaceName: string;
  profileId: string | null;
  profileName: string;
  agent: string;
  kind: ConversationKind;
  lastActivityAt: number;
  turns: number;
  toolCalls: number;
  contextUsed: number | null;
  contextSize: number | null;
  contextPercent: number | null;
  cacheHitPercent: number | null;
  weightedTokens: number;
  reportedUsd: number | null;
  heavyFinding: string | null;
  freeModel: boolean;
}

export interface UsageWindowState {
  tab: WindowTab;
  period: PeriodKey;
  workspaceFilter: string;
  profileFilter: string;
  compareStats: boolean;
  generatedAt: number;
  workspaces: { id: string; name: string }[];
  profiles: { id: string; name: string; agent: string; keepCacheWarm: boolean; freeModel: boolean }[];
  totals: {
    conversations: number;
    turns: number;
    toolCalls: number;
    weightedTokens: number;
    reportedUsd: number | null;
    inputTokens: number;
    cachedReadTokens: number;
    cachedWriteTokens: number;
    outputTokens: number;
    cacheHitPercent: number | null;
    alertsCount: number;
  };
  worthALook: WorthALookCard[];
  planLimits: ProfilePlanCard[];
  daily: DaySeriesPoint[];
  byProfile: BreakdownRow[];
  byWorkspace: BreakdownRow[];
  byModel: BreakdownRow[];
  byKind: BreakdownRow[];
  conversations: WindowConversationRow[];
  /** Async Claude request replay still loading for some profiles. */
  loadingRequests: boolean;
  /** Async usage_stats report for the Insights tab. */
  stats: {
    loading: boolean;
    error: string | null;
    report: unknown | null;
    selectedTool: string | null;
    toolLoading: boolean;
    toolError: string | null;
    toolReport: unknown | null;
  };
  /** Focused conversation drill-down when tab === "conversation". */
  conversation: {
    id: string | null;
    loading: boolean;
    error: string | null;
    detail: InspectViewData | null;
  };
}

export interface WindowBuildInput {
  overview: UsageOverview;
  tab: WindowTab;
  period: PeriodKey;
  workspaceFilter: string;
  profileFilter: string;
  compareStats: boolean;
  now: number;
  profileRequestsByProfile: Map<string, ModelRequestSample[]>;
  loadingRequests: boolean;
  stats: UsageWindowState["stats"];
  conversation: UsageWindowState["conversation"];
}

const profileKey = (id: string | null) => id ?? "__default__";

function localDateKey(ms: number): string {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function shortDayLabel(dateKey: string): string {
  const [, m, d] = dateKey.split("-");
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${months[Number(m) - 1] ?? m} ${Number(d)}`;
}

const KIND_LABELS: Record<ConversationKind, string> = {
  normal: "Conversations",
  room: "Rooms",
  delegated: "Delegated",
  "side-chat": "Side chats",
};

/**
 * USD a conversation reported in the period. Mirador's reportedCost runs from the overview's start, which comes before
 * the period's when the window fetches 7 days for a shorter period, so then sum the deltas of the period's own turns.
 */
function periodUsdOf(conv: UsageConversationSummary, convTurns: OverviewTurnSample[], periodSince: number): number | null {
  const sorted = convTurns.toSorted((a, b) => a.endedAt - b.endedAt);
  if (!sorted.some((t) => t.endedAt < periodSince && t.costSoFar)) {
    return conv.reportedCost?.currency === "USD" ? conv.reportedCost.amount : null;
  }
  const deltas = turnCostDeltas(sorted);
  return sorted.reduce<number | null>((sum, turn, i) => {
    const delta = deltas[i] ?? null;
    return turn.endedAt < periodSince || delta === null ? sum : (sum ?? 0) + delta;
  }, null);
}

function cacheHitOf(input: number, read: number, write: number): number | null {
  const total = input + read + write;
  return total > 0 ? Math.round((read / total) * 1000) / 10 : null;
}

export function buildUsageWindowState(input: WindowBuildInput): UsageWindowState {
  const { overview, tab, period, workspaceFilter, profileFilter, compareStats, now, profileRequestsByProfile } = input;
  const profileByKey = new Map<string, UsageProfileOverview>(overview.profiles.map((p) => [profileKey(p.id), p]));
  const workspaceNameById = new Map(overview.workspaces.map((w) => [w.id, w.name]));

  const periodSince = now - PERIOD_MS[period];
  const matchesFilters = (workspaceId: string, profileId: string | null) =>
    (workspaceFilter === "all" || workspaceId === workspaceFilter) && (profileFilter === "all" || profileKey(profileId) === profileFilter);

  const filteredTurns = overview.turns.filter((t) => t.endedAt >= periodSince && matchesFilters(t.workspaceId, t.profileId));
  const activeConvIds = new Set(filteredTurns.map((t) => t.conversationId));
  const filteredConversations = overview.conversations.filter(
    (c) => (c.lastActivityAt >= periodSince || activeConvIds.has(c.id)) && matchesFilters(c.workspaceId, c.profileId),
  );
  const convById = new Map<string, UsageConversationSummary>(overview.conversations.map((c) => [c.id, c]));

  // One-hour write shares from cached Claude requests per profile
  const oneHourShareByProfile = new Map<string, number>();
  for (const [key, reqs] of profileRequestsByProfile) {
    oneHourShareByProfile.set(key, oneHourWriteShareOf(reqs));
  }

  // Totals & breakdowns
  let totalIn = 0;
  let totalRead = 0;
  let totalWrite = 0;
  let totalOut = 0;
  let totalWeighted = 0;
  let totalToolCalls = 0;

  type Accum = {
    label: string;
    sublabel?: string;
    turns: number;
    toolCalls: number;
    input: number;
    read: number;
    write: number;
    weighted: number;
    usd: number;
    sawUsd: boolean;
    freeModel?: boolean;
    keepCacheWarm?: boolean;
  };
  const makeAccum = (label: string, extra: Partial<Accum> = {}): Accum => ({
    label,
    turns: 0,
    toolCalls: 0,
    input: 0,
    read: 0,
    write: 0,
    weighted: 0,
    usd: 0,
    sawUsd: false,
    ...extra,
  });

  const byProfileAcc = new Map<string, Accum>();
  const byWorkspaceAcc = new Map<string, Accum>();
  const byModelAcc = new Map<string, Accum>();
  const byKindAcc = new Map<ConversationKind, Accum>();
  const byDayAcc = new Map<string, { turns: number; toolCalls: number; weighted: number; usd: number; input: number; read: number; write: number }>();

  // Pre-seed all days in the selected window (up to 30 days)
  const dayCount = Math.max(1, Math.min(30, Math.round(PERIOD_MS[period] / DAY)));
  for (let offset = dayCount - 1; offset >= 0; offset--) {
    const key = localDateKey(now - offset * DAY);
    byDayAcc.set(key, { turns: 0, toolCalls: 0, weighted: 0, usd: 0, input: 0, read: 0, write: 0 });
  }

  const turnsByConv = Map.groupBy(filteredTurns, (t) => t.conversationId);
  const convWeighted = new Map<string, number>();

  for (const turn of filteredTurns) {
    const pKey = profileKey(turn.profileId);
    const prof = profileByKey.get(pKey);
    const share1h = oneHourShareByProfile.get(pKey) ?? 0;
    const tIn = turn.tokens?.inputTokens ?? 0;
    const tRead = turn.tokens?.cachedReadTokens ?? 0;
    const tWrite = turn.tokens?.cachedWriteTokens ?? 0;
    const tOut = turn.tokens?.outputTokens ?? 0;
    const w = turn.tokens ? weightedTokens(turn.tokens, turn.model, share1h) : 0;
    const tc = turn.toolCalls ?? 0;

    totalIn += tIn;
    totalRead += tRead;
    totalWrite += tWrite;
    totalOut += tOut;
    totalWeighted += w;
    totalToolCalls += tc;
    convWeighted.set(turn.conversationId, (convWeighted.get(turn.conversationId) ?? 0) + w);

    const addTo = <K>(map: Map<K, Accum>, key: K, init: () => Accum) => {
      const acc = map.get(key) ?? init();
      acc.turns += 1;
      acc.toolCalls += tc;
      acc.input += tIn;
      acc.read += tRead;
      acc.write += tWrite;
      acc.weighted += w;
      map.set(key, acc);
    };

    addTo(byProfileAcc, pKey, () =>
      makeAccum(prof?.name ?? "Default", { sublabel: prof?.agent ?? "", freeModel: prof?.freeModel, keepCacheWarm: prof?.keepCacheWarm }),
    );
    addTo(byWorkspaceAcc, turn.workspaceId, () => makeAccum(workspaceNameById.get(turn.workspaceId) ?? turn.workspaceId));
    addTo(byModelAcc, turn.model ?? "not reported", () => makeAccum(turn.model ?? "not reported"));
    const kind = turn.conversationKind ?? "normal";
    addTo(byKindAcc, kind, () => makeAccum(KIND_LABELS[kind]));

    const dKey = localDateKey(turn.endedAt);
    const day = byDayAcc.get(dKey) ?? { turns: 0, toolCalls: 0, weighted: 0, usd: 0, input: 0, read: 0, write: 0 };
    day.turns += 1;
    day.toolCalls += tc;
    day.weighted += w;
    day.input += tIn;
    day.read += tRead;
    day.write += tWrite;
    byDayAcc.set(dKey, day);
  }

  const allTurnsByConv = Map.groupBy(overview.turns, (t) => t.conversationId);
  const periodUsdByConv = new Map<string, number | null>(
    filteredConversations.map((c) => [c.id, periodUsdOf(c, allTurnsByConv.get(c.id) ?? [], periodSince)]),
  );

  let totalUsd = 0;
  let sawAnyUsd = false;
  for (const conv of filteredConversations) {
    const amount = periodUsdByConv.get(conv.id) ?? null;
    if (amount === null) continue;
    totalUsd += amount;
    sawAnyUsd = true;

    const pAcc = byProfileAcc.get(profileKey(conv.profileId));
    if (pAcc) {
      pAcc.usd += amount;
      pAcc.sawUsd = true;
    }
    const wAcc = byWorkspaceAcc.get(conv.workspaceId);
    if (wAcc) {
      wAcc.usd += amount;
      wAcc.sawUsd = true;
    }
    const kAcc = byKindAcc.get(conv.kind);
    if (kAcc) {
      kAcc.usd += amount;
      kAcc.sawUsd = true;
    }

    // Spread conversation USD onto days proportional to weighted tokens of its turns
    const cTurns = turnsByConv.get(conv.id) ?? [];
    const cWeighted = convWeighted.get(conv.id) ?? 0;
    if (cWeighted > 0) {
      const pKey = profileKey(conv.profileId);
      const share1h = oneHourShareByProfile.get(pKey) ?? 0;
      for (const turn of cTurns) {
        if (!turn.tokens) continue;
        const d = byDayAcc.get(localDateKey(turn.endedAt));
        if (d) d.usd += amount * (weightedTokens(turn.tokens, turn.model, share1h) / cWeighted);
      }
    }
  }

  const toRows = (map: Map<string, Accum>): BreakdownRow[] =>
    [...map.entries()]
      .map(([key, acc]) => ({
        key,
        label: acc.label,
        sublabel: acc.sublabel,
        turns: acc.turns,
        toolCalls: acc.toolCalls,
        weightedTokens: acc.weighted,
        reportedUsd: acc.sawUsd ? acc.usd : null,
        cacheHitPercent: cacheHitOf(acc.input, acc.read, acc.write),
        sharePercent: totalWeighted > 0 ? Math.round((acc.weighted / totalWeighted) * 1000) / 10 : 0,
        freeModel: acc.freeModel,
        keepCacheWarm: acc.keepCacheWarm,
      }))
      .toSorted((a, b) => b.weightedTokens - a.weightedTokens);

  // Worth a look cards & plan limits across profiles (using last 7 days of turns per profile)
  const sevenDaysAgo = now - 7 * DAY;
  const turnsByProfile7d = new Map<string, OverviewTurnSample[]>();
  for (const turn of overview.turns) {
    if (turn.endedAt < sevenDaysAgo) continue;
    const key = profileKey(turn.profileId);
    const list = turnsByProfile7d.get(key) ?? [];
    list.push(turn);
    turnsByProfile7d.set(key, list);
  }

  const worthALook: WorthALookCard[] = [];
  const planLimits: ProfilePlanCard[] = [];

  for (const prof of overview.profiles) {
    const pKey = profileKey(prof.id);
    if (profileFilter !== "all" && profileFilter !== pKey) continue;
    const pTurns = turnsByProfile7d.get(pKey) ?? [];
    const pReqs = profileRequestsByProfile.get(pKey) ?? [];

    const advice = profileAdviceOf({
      turns: pTurns,
      requests: pReqs,
      planSamples: prof.planLimitSamples,
      keepCacheWarm: prof.keepCacheWarm,
      freeModel: prof.freeModel,
      now,
    });

    for (const finding of advice.findings) {
      worthALook.push({
        id: `profile:${pKey}:${finding.kind}`,
        profileId: prof.id,
        profileName: prof.name,
        agent: prof.agent,
        finding,
      });
    }

    const pace = planPaceOf(prof.planLimitSamples, now, pTurns);
    if (pace.missing === null && pace.windows.length > 0) {
      planLimits.push({
        profileId: prof.id,
        profileName: prof.name,
        agent: prof.agent,
        windows: pace.windows,
        topConversations: pace.topConversationIds
          .map((id) => ({ id, title: convById.get(id)?.title ?? id }))
          .slice(0, 3),
      });
    }
  }

  // Evaluate Heavy Context on recent conversations (active in last 24h) for Worth a look + table badges
  const heavyByConv = new Map<string, Finding>();
  const recentCutoff = now - 24 * HOUR;
  for (const conv of filteredConversations) {
    const cTurns = turnsByConv.get(conv.id) ?? [];
    if (cTurns.length === 0) continue;
    const pKey = profileKey(conv.profileId);
    const share1h = oneHourShareByProfile.get(pKey) ?? 0;
    const hc = heavyContextOf(cTurns, share1h, { profileTurns: turnsByProfile7d.get(pKey) ?? [], freeModel: conv.freeModel });
    if (hc.missing === null && hc.found) {
      const [finding] = findingsOf({ heavyContext: hc, cacheRewrites: { missing: "turns" } });
      if (finding) {
        heavyByConv.set(conv.id, finding);
        if (conv.lastActivityAt >= recentCutoff) {
          worthALook.push({
            id: `conv:${conv.id}:heavy-context`,
            profileId: conv.profileId,
            profileName: conv.profileName ?? conv.agent,
            agent: conv.agent,
            conversationId: conv.id,
            conversationTitle: conv.title,
            finding,
          });
        }
      }
    }
  }

  const severityRank = { danger: 3, warn: 2, info: 1 };
  worthALook.sort((a, b) => severityRank[b.finding.severity] - severityRank[a.finding.severity] || b.finding.share - a.finding.share);

  const conversations: WindowConversationRow[] = filteredConversations
    .map((c) => {
      const cTurns = turnsByConv.get(c.id) ?? [];
      const tokensOf = (pick: (tokens: TurnUsage) => number) => cTurns.reduce((sum, t) => sum + (t.tokens ? pick(t.tokens) : 0), 0);
      const hit = cacheHitOf(
        tokensOf((t) => t.inputTokens),
        tokensOf((t) => t.cachedReadTokens),
        tokensOf((t) => t.cachedWriteTokens),
      );
      const ctxPct = c.context && c.context.size > 0 ? Math.round((c.context.used / c.context.size) * 100) : null;
      return {
        id: c.id,
        title: c.title,
        workspaceId: c.workspaceId,
        workspaceName: c.workspaceName,
        profileId: c.profileId,
        profileName: c.profileName ?? c.agent,
        agent: c.agent,
        kind: c.kind,
        lastActivityAt: c.lastActivityAt,
        turns: cTurns.length,
        toolCalls: cTurns.reduce((sum, t) => sum + (t.toolCalls ?? 0), 0),
        contextUsed: c.context?.used ?? null,
        contextSize: c.context?.size ?? null,
        contextPercent: ctxPct,
        cacheHitPercent: hit,
        weightedTokens: convWeighted.get(c.id) ?? 0,
        reportedUsd: periodUsdByConv.get(c.id) ?? null,
        heavyFinding: heavyByConv.get(c.id)?.title ?? null,
        freeModel: c.freeModel,
      };
    })
    .toSorted((a, b) => b.weightedTokens - a.weightedTokens);

  const daily: DaySeriesPoint[] = [...byDayAcc.entries()]
    .toSorted((a, b) => a[0].localeCompare(b[0]))
    .map(([date, d]) => ({
      date,
      label: shortDayLabel(date),
      turns: d.turns,
      toolCalls: d.toolCalls,
      weightedTokens: d.weighted,
      reportedUsd: d.usd,
      cacheHitPercent: cacheHitOf(d.input, d.read, d.write),
    }));

  return {
    tab,
    period,
    workspaceFilter,
    profileFilter,
    compareStats,
    generatedAt: now,
    workspaces: overview.workspaces,
    profiles: overview.profiles.map((p) => ({
      id: profileKey(p.id),
      name: p.name,
      agent: p.agent,
      keepCacheWarm: p.keepCacheWarm,
      freeModel: p.freeModel,
    })),
    totals: {
      conversations: filteredConversations.length,
      turns: filteredTurns.length,
      toolCalls: totalToolCalls,
      weightedTokens: totalWeighted,
      reportedUsd: sawAnyUsd ? totalUsd : null,
      inputTokens: totalIn,
      cachedReadTokens: totalRead,
      cachedWriteTokens: totalWrite,
      outputTokens: totalOut,
      cacheHitPercent: cacheHitOf(totalIn, totalRead, totalWrite),
      alertsCount: worthALook.length,
    },
    worthALook: worthALook.slice(0, 12),
    planLimits,
    daily,
    byProfile: toRows(byProfileAcc),
    byWorkspace: toRows(byWorkspaceAcc),
    byModel: toRows(byModelAcc).slice(0, 12),
    byKind: toRows(byKindAcc),
    conversations: conversations.slice(0, 60),
    loadingRequests: input.loadingRequests,
    stats: input.stats,
    conversation: input.conversation,
  };
}
