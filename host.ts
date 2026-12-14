import type {
  CanvasHost,
  ModelRequestSample,
  PluginWindowContext,
  UsageOverview,
  UsageStatsQuery,
} from "./mirador/api.ts";
import { adviceOf, hintOf, reportedAdviceOf, reportOf, WEEK } from "./src/advice.ts";
import { heavyContextOf } from "./src/heavy-context.ts";
import { inspectDataOf, inspectSummaryText, type InspectViewData } from "./src/inspect.ts";
import { DAY, oneHourWriteShareOf } from "./src/turns.ts";
import {
  buildUsageWindowState,
  periodStartOf,
  PERIODS,
  statsSinceOf,
  type PeriodKey,
  type UsageWindowState,
  type WindowTab,
} from "./src/window-state.ts";

const REQUESTS_TTL_MS = 120_000;
const STATS_TTL_MS = 60_000;

const profileKey = (id: string | null) => id ?? "__default__";

interface WindowController {
  tab: WindowTab;
  period: PeriodKey;
  workspaceFilter: string;
  profileFilter: string;
  compareStats: boolean;
  conversationId: string | null;
  selectedTool: string | null;
  requestsByProfile: Map<string, { at: number; data: ModelRequestSample[]; inFlight?: Promise<void> }>;
  statsCache: Map<string, { at: number; report: unknown | null; error: string | null; loading: boolean }>;
  toolCache: Map<string, { at: number; report: unknown | null; error: string | null; loading: boolean }>;
  detailCache: Map<string, { at: number; detail: InspectViewData | null; error: string | null; loading: boolean }>;
  hasOpenWindow: boolean;
}

const ctrl: WindowController = {
  tab: "overview",
  period: "7d",
  workspaceFilter: "all",
  profileFilter: "all",
  compareStats: false,
  conversationId: null,
  selectedTool: null,
  requestsByProfile: new Map(),
  statsCache: new Map(),
  toolCache: new Map(),
  detailCache: new Map(),
  hasOpenWindow: false,
};

function statsQueryOf(overview: UsageOverview, now: number): UsageStatsQuery {
  const wsName =
    ctrl.workspaceFilter === "all"
      ? "all"
      : (overview.workspaces.find((w) => w.id === ctrl.workspaceFilter)?.name ?? "all");
  const profName =
    ctrl.profileFilter === "all"
      ? "all"
      : (overview.profiles.find((p) => profileKey(p.id) === ctrl.profileFilter)?.name ?? "all");
  return {
    since: statsSinceOf(ctrl.period, now),
    workspace: wsName,
    profile: profName,
    compare: ctrl.compareStats,
  };
}

function ensureProfileRequests(overview: UsageOverview, context: PluginWindowContext, now: number, force = false): boolean {
  let loading = false;
  const sevenDaysAgo = now - 7 * DAY;
  const activeProfileKeys = new Set(overview.turns.filter((t) => t.endedAt >= sevenDaysAgo).map((t) => profileKey(t.profileId)));
  for (const prof of overview.profiles) {
    if (prof.agent !== "claude") continue;
    const key = profileKey(prof.id);
    if (!activeProfileKeys.has(key)) continue;
    const cached = ctrl.requestsByProfile.get(key);
    if (!force && cached && (cached.inFlight || now - cached.at < REQUESTS_TTL_MS)) {
      if (cached.inFlight) loading = true;
      continue;
    }
    const entry = cached ?? { at: 0, data: [] };
    loading = true;
    entry.inFlight = context.usage
      .profileRequests(prof.id, sevenDaysAgo)
      .then((data) => {
        entry.data = data;
        entry.at = Date.now();
      })
      .catch(() => {
        entry.at = Date.now();
      })
      .finally(() => {
        entry.inFlight = undefined;
        context.windowChanged();
      });
    ctrl.requestsByProfile.set(key, entry);
  }
  return loading;
}

function ensureStats(overview: UsageOverview, context: PluginWindowContext, now: number, force = false) {
  const query = statsQueryOf(overview, now);
  const key = JSON.stringify(query);
  const cached = ctrl.statsCache.get(key);
  if (ctrl.tab === "insights" && (force || !cached || (!cached.loading && now - cached.at >= STATS_TTL_MS))) {
    const entry: { at: number; report: unknown; error: string | null; loading: boolean } = {
      at: cached?.at ?? 0,
      report: cached?.report ?? null,
      error: null,
      loading: true,
    };
    ctrl.statsCache.set(key, entry);
    context.usage
      .stats(query)
      .then((report) => {
        entry.report = report;
        entry.error = null;
        entry.at = Date.now();
      })
      .catch((error: unknown) => {
        entry.error = error instanceof Error ? error.message : String(error);
        entry.at = Date.now();
      })
      .finally(() => {
        entry.loading = false;
        context.windowChanged();
      });
  }

  let toolLoading = false;
  let toolError: string | null = null;
  let toolReport: unknown | null = null;
  if (ctrl.tab === "insights" && ctrl.selectedTool) {
    const tQuery: UsageStatsQuery = { ...query, tool: ctrl.selectedTool };
    const tKey = JSON.stringify(tQuery);
    const tCached = ctrl.toolCache.get(tKey);
    if (force || !tCached || (!tCached.loading && now - tCached.at >= STATS_TTL_MS)) {
      const entry: { at: number; report: unknown; error: string | null; loading: boolean } = {
        at: tCached?.at ?? 0,
        report: tCached?.report ?? null,
        error: null,
        loading: true,
      };
      ctrl.toolCache.set(tKey, entry);
      context.usage
        .stats(tQuery)
        .then((report) => {
          entry.report = report;
          entry.error = null;
          entry.at = Date.now();
        })
        .catch((error: unknown) => {
          entry.error = error instanceof Error ? error.message : String(error);
          entry.at = Date.now();
        })
        .finally(() => {
          entry.loading = false;
          context.windowChanged();
        });
    }
    const curTool = ctrl.toolCache.get(tKey);
    toolLoading = curTool?.loading ?? false;
    toolError = curTool?.error ?? null;
    toolReport = curTool?.report ?? null;
  }

  const current = ctrl.statsCache.get(key);
  return {
    loading: current?.loading ?? false,
    error: current?.error ?? null,
    report: current?.report ?? null,
    selectedTool: ctrl.selectedTool,
    toolLoading,
    toolError,
    toolReport,
  };
}

function ensureConversationDetail(overview: UsageOverview, context: PluginWindowContext, now: number, force = false) {
  const id = ctrl.conversationId;
  if (!id || ctrl.tab !== "conversation") {
    return { id: null, loading: false, error: null, detail: null };
  }
  const cached = ctrl.detailCache.get(id);
  if (force || !cached || (!cached.loading && now - cached.at >= STATS_TTL_MS)) {
    const entry = { at: cached?.at ?? 0, detail: cached?.detail ?? null, error: null as string | null, loading: true };
    ctrl.detailCache.set(id, entry);
    context.usage
      .conversationDetail(id)
      .then((detail) => {
        if (!detail) {
          entry.detail = null;
          entry.error = "This conversation is no longer available or Usage is turned off for its profile.";
        } else {
          const pKey = profileKey(detail.profileId);
          const sevenDaysAgo = Date.now() - WEEK;
          const pTurns = overview.turns.filter((t) => profileKey(t.profileId) === pKey && t.endedAt >= sevenDaysAgo);
          const share1h = oneHourWriteShareOf(detail.requests);
          const hc = heavyContextOf(detail.turns, share1h, { profileTurns: pTurns, freeModel: detail.freeModel });
          entry.detail = inspectDataOf(detail, { heavyContext: hc, cacheRewrites: { missing: "turns" } }, Date.now());
          entry.error = null;
        }
        entry.at = Date.now();
      })
      .catch((error: unknown) => {
        entry.error = error instanceof Error ? error.message : String(error);
        entry.at = Date.now();
      })
      .finally(() => {
        entry.loading = false;
        context.windowChanged();
      });
  }
  const cur = ctrl.detailCache.get(id);
  return {
    id,
    loading: cur?.loading ?? false,
    error: cur?.error ?? null,
    detail: cur?.detail ?? null,
  };
}

function windowStateOf(context: PluginWindowContext, force = false): UsageWindowState {
  ctrl.hasOpenWindow = true;
  const now = Date.now();
  const fetchSince = Math.min(periodStartOf(ctrl.period, now), now - WEEK);
  const overview = context.usage.overview(fetchSince);
  const loadingRequests = ensureProfileRequests(overview, context, now, force);
  const profileRequestsByProfile = new Map<string, ModelRequestSample[]>();
  for (const [key, entry] of ctrl.requestsByProfile) {
    profileRequestsByProfile.set(key, entry.data);
  }
  const stats = ensureStats(overview, context, now, force);
  const conversation = ensureConversationDetail(overview, context, now, force);
  return buildUsageWindowState({
    overview,
    tab: ctrl.tab,
    period: ctrl.period,
    workspaceFilter: ctrl.workspaceFilter,
    profileFilter: ctrl.profileFilter,
    compareStats: ctrl.compareStats,
    now,
    profileRequestsByProfile,
    loadingRequests,
    stats,
    conversation,
  });
}

function isPeriod(value: unknown): value is PeriodKey {
  return (PERIODS as readonly unknown[]).includes(value);
}

function actInWindow(action: unknown, context: PluginWindowContext) {
  const asked = (typeof action === "object" && action !== null ? action : {}) as Record<string, unknown>;
  let force = false;
  if (asked.type === "tab" && (asked.tab === "overview" || asked.tab === "insights")) {
    ctrl.tab = asked.tab;
    if (asked.tab !== "insights") ctrl.selectedTool = null;
  } else if (asked.type === "period" && isPeriod(asked.period)) {
    ctrl.period = asked.period;
  } else if (asked.type === "filter") {
    if (typeof asked.workspace === "string") ctrl.workspaceFilter = asked.workspace;
    if (typeof asked.profile === "string") ctrl.profileFilter = asked.profile;
  } else if (asked.type === "compare" && typeof asked.compare === "boolean") {
    ctrl.compareStats = asked.compare;
  } else if (asked.type === "open-conversation" && typeof asked.conversationId === "string") {
    ctrl.conversationId = asked.conversationId;
    ctrl.tab = "conversation";
    force = true;
  } else if (asked.type === "back") {
    ctrl.tab = "overview";
    ctrl.conversationId = null;
  } else if (asked.type === "select-tool") {
    ctrl.selectedTool = typeof asked.tool === "string" ? asked.tool : null;
  } else if (asked.type === "refresh") {
    ctrl.statsCache.clear();
    ctrl.toolCache.clear();
    ctrl.detailCache.clear();
    force = true;
  }
  windowStateOf(context, force);
  context.windowChanged();
  return null;
}

const usage: CanvasHost<InspectViewData> = {
  items: {
    inspect: {
      icon: "◔",
      placement: "page",
    },
  },
  tools: {
    usage_advice: {
      description:
        "Where this conversation and its profile could spend fewer tokens: calibrated heavy-context savings, cache rewrites (explicit and implicit, including rooms), in-burst cache misses, prompt cache lifetime / keep-warm ROI, and plan-limit pace. usage_stats has raw activity figures.",
      input: { type: "object", properties: {}, additionalProperties: false },
      onDemand: true,
      command: { description: "Where this conversation and its profile could spend fewer tokens" },
      run: async (_input, { usageHistory }) => reportOf(await reportedAdviceOf(usageHistory, Date.now())),
    },
    usage_inspect: {
      description:
        "Opens a visual breakdown of this conversation on the canvas: turn-by-turn context growth and compactions, biggest tool-output bloaters, cache hits and keep-alive ROI, subagent share, real spend and token-saving findings.",
      input: { type: "object", properties: {}, additionalProperties: false },
      onDemand: true,
      command: { description: "Inspect this conversation's context growth, tool bloat, cache and cost on the canvas" },
      run: async (_input, context) => {
        const now = Date.now();
        const [detail, advice] = await Promise.all([
          context.usageHistory.conversationDetail(),
          reportedAdviceOf(context.usageHistory, now),
        ]);
        if (!detail) return "This conversation has no recorded usage data yet.";
        const data = inspectDataOf(detail, advice, now);
        context.publish({ type: "inspect", title: `Usage · ${detail.title}`, data });
        return inspectSummaryText(data);
      },
    },
  },
  guidance: {
    instructions:
      "- usage_advice: when the user asks how to spend fewer tokens, why a conversation costs so much, or whether they'll hit plan limits.\n- usage_inspect: when the user asks to see what is bloating this conversation's context, which tools or turns cost the most, or a visual breakdown of this chat's usage.",
  },
  async action(item, action, context) {
    const asked = (typeof action === "object" && action !== null ? action : {}) as Record<string, unknown>;
    if (asked.type === "refresh" && item.type === "inspect") {
      const now = Date.now();
      const [detail, advice] = await Promise.all([
        context.usageHistory.conversationDetail(),
        reportedAdviceOf(context.usageHistory, now),
      ]);
      if (detail) {
        const data = inspectDataOf(detail, advice, now);
        context.change(item.id, { title: `Usage · ${detail.title}`, data });
      }
      return { ok: true };
    }
    if (asked.type === "compact") {
      await context.prompt("/compact", { afterTurn: true });
      return { ok: true };
    }
    return null;
  },
  contextHint: async ({ usageHistory }) => hintOf(await adviceOf(usageHistory, Date.now())),
  activity(event, context) {
    if (event.kind !== "turn-ended") return;
    ctrl.detailCache.delete(event.conversationId);
    if (ctrl.hasOpenWindow) context.windowChanged();
  },
  window: {
    state: (context) => windowStateOf(context),
    action: (action, context) => actInWindow(action, context),
  },
};

export default usage;
