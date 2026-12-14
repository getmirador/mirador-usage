import type {
  ConversationKind,
  ModelRequestSample,
  OverviewTurnSample,
  PlanQuotaSample,
  UsageConversationSummary,
  UsageOverview,
  UsageProfileOverview,
} from "../mirador/api.ts";
import { findingsOf, profileAdviceOf, type Finding } from "./advice.ts";
import { heavyContextOf } from "./heavy-context.ts";
import type { InspectViewData } from "./inspect.ts";
import { planPaceOf, type QuotaWindowPace } from "./plan-pace.ts";
import { mergeUsdSource, turnApiUsd, type UsdSource } from "./pricing.ts";
import { DAY, HOUR, hasContext, oneHourWriteShareOf, turnCostDeltas, weightedTokens } from "./turns.ts";

export type WindowTab = "overview" | "insights" | "conversation";
export const PERIODS = ["24h", "7d", "14d", "30d", "mtd"] as const;
export type PeriodKey = (typeof PERIODS)[number];

const PERIOD_MS: Record<Exclude<PeriodKey, "mtd">, number> = {
  "24h": 24 * HOUR,
  "7d": 7 * DAY,
  "14d": 14 * DAY,
  "30d": 30 * DAY,
};

const startOfMonth = (now: number) => {
  const d = new Date(now);
  return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
};

/** The period's first moment: month to date starts at local midnight on the 1st. */
export function periodStartOf(period: PeriodKey, now: number): number {
  return period === "mtd" ? startOfMonth(now) : now - PERIOD_MS[period];
}

/** How usage_stats reads the period: relative (`7d`), or month to date as the first day's date. */
export function statsSinceOf(period: PeriodKey, now: number): string {
  return period === "mtd" ? localDateKey(startOfMonth(now)) : period;
}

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
  usdSource: UsdSource | null;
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
  usdSource: UsdSource | null;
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
    usdSource: UsdSource | null;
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

/** Steps by calendar day, not by 24 hours, so a DST change neither skips nor repeats a date. */
function calendarDaysOf(period: PeriodKey, now: number): string[] {
  const today = new Date(now);
  const dayCount = period === "mtd" ? today.getDate() : Math.max(1, Math.round(PERIOD_MS[period] / DAY));
  return Array.from({ length: dayCount }, (_, index) =>
    localDateKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() - (dayCount - 1 - index)).getTime()),
  );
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

function cacheHitOf(input: number, read: number, write: number): number | null {
  const total = input + read + write;
  return total > 0 ? Math.round((read / total) * 1000) / 10 : null;
}

export function buildUsageWindowState(input: WindowBuildInput): UsageWindowState {
  const { overview, tab, period, workspaceFilter, profileFilter, compareStats, now, profileRequestsByProfile } = input;
  const profileByKey = new Map<string, UsageProfileOverview>(overview.profiles.map((p) => [profileKey(p.id), p]));
  const workspaceNameById = new Map(overview.workspaces.map((w) => [w.id, w.name]));
  for (const conv of overview.conversations) {
    if (!workspaceNameById.has(conv.workspaceId)) workspaceNameById.set(conv.workspaceId, conv.workspaceName);
  }

  const periodSince = periodStartOf(period, now);
  const matchesFilters = (workspaceId: string, profileId: string | null) =>
    (workspaceFilter === "all" || workspaceId === workspaceFilter) && (profileFilter === "all" || profileKey(profileId) === profileFilter);

  const convById = new Map<string, UsageConversationSummary>(overview.conversations.map((c) => [c.id, c]));

  // One-hour write shares from cached Claude requests per profile
  const oneHourShareByProfile = new Map<string, number>();
  for (const [key, reqs] of profileRequestsByProfile) {
    oneHourShareByProfile.set(key, oneHourWriteShareOf(reqs));
  }

  // Resolve exact per-turn USD (host costDelta -> fallback costSoFar diff -> estimated API price) across all turns
  const usdByTurn = new Map<OverviewTurnSample, { amount: number; source: "reported" | "estimated" } | null>();
  for (const convTurns of Map.groupBy(overview.turns, (t) => t.conversationId).values()) {
    const fallbackDeltas = turnCostDeltas(convTurns);
    for (let i = 0; i < convTurns.length; i++) {
      const turn = convTurns[i]!;
      const pKey = profileKey(turn.profileId);
      const prof = profileByKey.get(pKey);
      const share1h = oneHourShareByProfile.get(pKey) ?? 0;
      const reportedDelta =
        "costDelta" in turn && turn.costDelta !== undefined
          ? turn.costDelta && turn.costDelta.currency === "USD"
            ? turn.costDelta.amount
            : null
          : (fallbackDeltas[i] ?? null);
      usdByTurn.set(
        turn,
        turnApiUsd(turn, {
          reportedDelta,
          oneHourWriteShare: share1h,
          freeModel: prof?.freeModel === true,
        }),
      );
    }
  }

  const filteredTurns = overview.turns.filter((t) => t.endedAt >= periodSince && matchesFilters(t.workspaceId, t.profileId));
  const turnsByConv = Map.groupBy(filteredTurns, (t) => t.conversationId);
  const filteredConversations = [...turnsByConv.keys()].flatMap((id) => {
    const conv = convById.get(id);
    return conv ? [conv] : [];
  });

  // Totals & breakdowns
  let totalIn = 0;
  let totalRead = 0;
  let totalWrite = 0;
  let totalOut = 0;
  let totalWeighted = 0;
  let totalToolCalls = 0;
  let totalUsd = 0;
  let totalUsdSource: UsdSource | null = null;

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
    usdSource: UsdSource | null;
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
    usdSource: null,
    ...extra,
  });

  const byProfileAcc = new Map<string, Accum>();
  const byWorkspaceAcc = new Map<string, Accum>();
  const byModelAcc = new Map<string, Accum>();
  const byKindAcc = new Map<ConversationKind, Accum>();
  const byDayAcc = new Map<string, { turns: number; toolCalls: number; weighted: number; usd: number; input: number; read: number; write: number }>();

  for (const key of calendarDaysOf(period, now)) {
    byDayAcc.set(key, { turns: 0, toolCalls: 0, weighted: 0, usd: 0, input: 0, read: 0, write: 0 });
  }

  type ConvAccum = {
    turns: number;
    toolCalls: number;
    input: number;
    read: number;
    write: number;
    weighted: number;
    usd: number;
    usdSource: UsdSource | null;
    lastActivityAt: number;
    lastProfileId: string | null;
    lastContext: { used: number; size: number } | null;
  };
  const convAccMap = new Map<string, ConvAccum>();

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
    const usdEntry = usdByTurn.get(turn) ?? null;

    totalIn += tIn;
    totalRead += tRead;
    totalWrite += tWrite;
    totalOut += tOut;
    totalWeighted += w;
    totalToolCalls += tc;
    if (usdEntry) {
      totalUsd += usdEntry.amount;
      totalUsdSource = mergeUsdSource(totalUsdSource, usdEntry.source);
    }

    const cAcc = convAccMap.get(turn.conversationId) ?? {
      turns: 0,
      toolCalls: 0,
      input: 0,
      read: 0,
      write: 0,
      weighted: 0,
      usd: 0,
      usdSource: null,
      lastActivityAt: turn.endedAt,
      lastProfileId: turn.profileId,
      lastContext: null,
    };
    cAcc.turns += 1;
    cAcc.toolCalls += tc;
    cAcc.input += tIn;
    cAcc.read += tRead;
    cAcc.write += tWrite;
    cAcc.weighted += w;
    if (usdEntry) {
      cAcc.usd += usdEntry.amount;
      cAcc.usdSource = mergeUsdSource(cAcc.usdSource, usdEntry.source);
    }
    if (turn.endedAt >= cAcc.lastActivityAt) {
      cAcc.lastActivityAt = turn.endedAt;
      cAcc.lastProfileId = turn.profileId;
    }
    if (hasContext(turn)) cAcc.lastContext = turn.context;
    convAccMap.set(turn.conversationId, cAcc);

    const addTo = <K>(map: Map<K, Accum>, key: K, init: () => Accum) => {
      const acc = map.get(key) ?? init();
      acc.turns += 1;
      acc.toolCalls += tc;
      acc.input += tIn;
      acc.read += tRead;
      acc.write += tWrite;
      acc.weighted += w;
      if (usdEntry) {
        acc.usd += usdEntry.amount;
        acc.usdSource = mergeUsdSource(acc.usdSource, usdEntry.source);
      }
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
    if (usdEntry) day.usd += usdEntry.amount;
    day.input += tIn;
    day.read += tRead;
    day.write += tWrite;
    byDayAcc.set(dKey, day);
  }

  const toRows = (map: Map<string, Accum>): BreakdownRow[] => {
    const rows = [...map.entries()].map(([key, acc]) => ({
      key,
      label: acc.label,
      sublabel: acc.sublabel,
      turns: acc.turns,
      toolCalls: acc.toolCalls,
      weightedTokens: acc.weighted,
      reportedUsd: acc.usdSource !== null ? acc.usd : null,
      usdSource: acc.usdSource,
      cacheHitPercent: cacheHitOf(acc.input, acc.read, acc.write),
      sharePercent: totalWeighted > 0 ? Math.round((acc.weighted / totalWeighted) * 1000) / 10 : 0,
      freeModel: acc.freeModel,
      keepCacheWarm: acc.keepCacheWarm,
    }));
    const allHaveUsd = rows.length > 0 && rows.every((r) => r.reportedUsd !== null);
    return rows.toSorted((a, b) =>
      allHaveUsd
        ? (b.reportedUsd! - a.reportedUsd!) || (b.weightedTokens - a.weightedTokens)
        : b.weightedTokens - a.weightedTokens,
    );
  };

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
    const cAcc = convAccMap.get(conv.id);
    const activeProfileId = cAcc ? cAcc.lastProfileId : conv.profileId;
    const pKey = profileKey(activeProfileId);
    const prof = profileByKey.get(pKey);
    const share1h = oneHourShareByProfile.get(pKey) ?? 0;
    const freeModel = prof ? prof.freeModel : conv.freeModel;
    const hc = heavyContextOf(cTurns, share1h, { profileTurns: turnsByProfile7d.get(pKey) ?? [], freeModel });
    if (hc.missing === null && hc.found) {
      const [finding] = findingsOf({ heavyContext: hc, cacheRewrites: { missing: "turns" } });
      if (finding) {
        heavyByConv.set(conv.id, finding);
        if (conv.profileId === activeProfileId && (cAcc?.lastActivityAt ?? conv.lastActivityAt) >= recentCutoff) {
          worthALook.push({
            id: `conv:${conv.id}:heavy-context`,
            profileId: activeProfileId,
            profileName: prof?.name ?? conv.profileName ?? conv.agent,
            agent: prof?.agent ?? conv.agent,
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

  const rawConversations: WindowConversationRow[] = filteredConversations.map((c) => {
    const cAcc = convAccMap.get(c.id)!;
    const activeProfileId = cAcc.lastProfileId;
    const prof = profileByKey.get(profileKey(activeProfileId));
    const hit = cacheHitOf(cAcc.input, cAcc.read, cAcc.write);
    const ctx = cAcc.lastContext ?? c.context;
    const ctxPct = ctx && ctx.size > 0 ? Math.round((ctx.used / ctx.size) * 100) : null;
    return {
      id: c.id,
      title: c.title,
      workspaceId: c.workspaceId,
      workspaceName: workspaceNameById.get(c.workspaceId) ?? c.workspaceName,
      profileId: activeProfileId,
      profileName: prof?.name ?? c.profileName ?? c.agent,
      agent: prof?.agent ?? c.agent,
      kind: c.kind,
      lastActivityAt: cAcc.lastActivityAt,
      turns: cAcc.turns,
      toolCalls: cAcc.toolCalls,
      contextUsed: ctx?.used ?? null,
      contextSize: ctx?.size ?? null,
      contextPercent: ctxPct,
      cacheHitPercent: hit,
      weightedTokens: cAcc.weighted,
      reportedUsd: cAcc.usdSource !== null ? cAcc.usd : null,
      usdSource: cAcc.usdSource,
      heavyFinding: heavyByConv.get(c.id)?.title ?? null,
      freeModel: prof ? prof.freeModel : c.freeModel,
    };
  });
  const allConvsHaveUsd = rawConversations.length > 0 && rawConversations.every((c) => c.reportedUsd !== null);
  const conversations = rawConversations.toSorted((a, b) =>
    allConvsHaveUsd
      ? (b.reportedUsd! - a.reportedUsd!) || (b.weightedTokens - a.weightedTokens)
      : b.weightedTokens - a.weightedTokens,
  );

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
      reportedUsd: totalUsdSource !== null ? totalUsd : null,
      usdSource: totalUsdSource,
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
