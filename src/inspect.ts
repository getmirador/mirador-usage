import type { ConversationSpend, ConversationUsageDetail } from "../mirador/api.ts";
import { findingsOf, type Advice, type Finding } from "./advice.ts";
import { cacheLifetimeOf } from "./cache-lifetime.ts";
import { mergeUsdSource, type UsdSource } from "./pricing.ts";
import { compacted, hasContext, oneHourWriteShareOf, promptTokens, resolvedTurnUsdOf, switchedStream, weightedTokens } from "./turns.ts";

export interface InspectTurnRow {
  index: number;
  startedAt: number | null;
  endedAt: number;
  durationMs: number | null;
  gapBeforeMs: number | null;
  model: string | null;
  endedBy: string | null;
  promptPreview: string | null;
  contextBefore: number | null;
  contextUsed: number | null;
  contextSize: number | null;
  compacted: boolean;
  inputTokens: number;
  cachedReadTokens: number;
  cachedWriteTokens: number;
  outputTokens: number;
  cacheHitPercent: number | null;
  weightedTokens: number;
  costUsd: number | null;
  toolCalls: number;
  topTools: { tool: string; kind: string; calls: number; failed: number; outputChars: number; durationMs: number }[];
}

export interface InspectToolBloater {
  tool: string;
  kind: string;
  calls: number;
  failed: number;
  outputChars: number;
  sharePercent: number;
  durationMs: number;
}

export interface InspectKeepWarmSummary {
  pings: number;
  pingWeightedTokens: number;
  regularRequests: number;
  cheapestPolicy: string | null;
}

export interface InspectViewData {
  generatedAt: number;
  conversationId: string;
  title: string;
  workspaceName: string;
  agent: string;
  profileName: string | null;
  kind: "normal" | "room" | "delegated" | "side-chat";
  keepCacheWarm: boolean;
  freeModel: boolean;
  canCompact: boolean;
  totals: {
    turns: number;
    toolCalls: number;
    inputTokens: number;
    cachedReadTokens: number;
    cachedWriteTokens: number;
    outputTokens: number;
    weightedTokens: number;
    cacheHitPercent: number | null;
    reportedUsd: number | null;
    usdSource: UsdSource | null;
    realSpendUsd: number | null;
    realSpendSource: "gateway" | "reported" | "estimated" | "mixed" | null;
    contextUsed: number | null;
    contextSize: number | null;
    compactions: number;
  };
  subagents: {
    count: number;
    inputTokens: number;
    outputTokens: number;
    cachedReadTokens: number;
    cachedWriteTokens: number;
    weightedTokens: number;
  };
  keepWarm: InspectKeepWarmSummary | null;
  findings: Finding[];
  toolBloaters: InspectToolBloater[];
  turns: InspectTurnRow[];
}

function spendUsdOf(spend: ConversationSpend | null): number | null {
  if (!spend) return null;
  if (spend.entries && spend.entries.length > 0) {
    const usd = spend.entries.filter((e) => e.currency === "USD");
    if (usd.length > 0) return usd.reduce((sum, e) => sum + e.amount, 0);
  }
  if (spend.total && spend.total.currency === "USD") return spend.total.amount;
  return null;
}

export function inspectDataOf(detail: ConversationUsageDetail, advice: Advice | null, now: number): InspectViewData {
  const oneHourWriteShare = oneHourWriteShareOf(detail.requests);
  const resolvedUsd = resolvedTurnUsdOf(detail.turns, { oneHourWriteShare, freeModel: detail.freeModel });

  let totalIn = 0;
  let totalRead = 0;
  let totalWrite = 0;
  let totalOut = 0;
  let totalWeighted = 0;
  let totalTools = 0;
  let compactions = 0;
  let reportedUsdSum = 0;
  let usdSource: UsdSource | null = null;

  const toolTotals = new Map<string, { tool: string; kind: string; calls: number; failed: number; outputChars: number; durationMs: number }>();
  const turnRows: InspectTurnRow[] = [];

  let prevTurnWithCtx: (typeof detail.turns)[number] | null = null;
  for (let i = 0; i < detail.turns.length; i++) {
    const turn = detail.turns[i]!;
    const prev = i > 0 ? detail.turns[i - 1]! : null;
    const isCompacted = Boolean(
      prevTurnWithCtx && hasContext(prevTurnWithCtx) && hasContext(turn) && !switchedStream(prevTurnWithCtx, turn) && compacted(prevTurnWithCtx, turn),
    );
    if (isCompacted) compactions += 1;

    const inputTokens = turn.tokens?.inputTokens ?? 0;
    const cachedReadTokens = turn.tokens?.cachedReadTokens ?? 0;
    const cachedWriteTokens = turn.tokens?.cachedWriteTokens ?? 0;
    const outputTokens = turn.tokens?.outputTokens ?? 0;
    const prompt = turn.tokens ? promptTokens(turn.tokens) : 0;
    const cacheHitPercent = prompt > 0 ? Math.round((cachedReadTokens / prompt) * 1000) / 10 : null;
    const weighted = turn.tokens ? weightedTokens(turn.tokens, turn.model, oneHourWriteShare) : 0;
    const usdEntry = resolvedUsd[i] ?? null;
    const costUsd = usdEntry?.amount ?? null;

    totalIn += inputTokens;
    totalRead += cachedReadTokens;
    totalWrite += cachedWriteTokens;
    totalOut += outputTokens;
    totalWeighted += weighted;
    totalTools += turn.toolCalls ?? 0;
    if (usdEntry !== null) {
      reportedUsdSum += usdEntry.amount;
      usdSource = mergeUsdSource(usdSource, usdEntry.source);
    }

    for (const tool of turn.topTools) {
      const existing = toolTotals.get(tool.tool) ?? { tool: tool.tool, kind: tool.kind, calls: 0, failed: 0, outputChars: 0, durationMs: 0 };
      existing.calls += tool.calls;
      existing.failed += tool.failed;
      existing.outputChars += tool.outputChars;
      existing.durationMs += tool.durationMs;
      toolTotals.set(tool.tool, existing);
    }

    const gapBeforeMs = prev && turn.startedAt !== null ? Math.max(0, turn.startedAt - prev.endedAt) : null;
    const durationMs = turn.startedAt !== null ? Math.max(0, turn.endedAt - turn.startedAt) : null;

    turnRows.push({
      index: i + 1,
      startedAt: turn.startedAt,
      endedAt: turn.endedAt,
      durationMs,
      gapBeforeMs,
      model: turn.model,
      endedBy: turn.endedBy ?? null,
      promptPreview: turn.promptPreview,
      contextBefore: prevTurnWithCtx?.context?.used ?? null,
      contextUsed: turn.context?.used ?? null,
      contextSize: turn.context?.size ?? null,
      compacted: isCompacted,
      inputTokens,
      cachedReadTokens,
      cachedWriteTokens,
      outputTokens,
      cacheHitPercent,
      weightedTokens: weighted,
      costUsd,
      toolCalls: turn.toolCalls ?? 0,
      topTools: turn.topTools,
    });

    if (hasContext(turn)) prevTurnWithCtx = turn;
  }

  const totalPrompt = totalIn + totalRead + totalWrite;
  const cacheHitPercent = totalPrompt > 0 ? Math.round((totalRead / totalPrompt) * 1000) / 10 : null;
  const lastCtx = detail.turns.findLast(hasContext)?.context ?? null;

  const totalToolChars = [...toolTotals.values()].reduce((s, t) => s + t.outputChars, 0);
  const toolBloaters: InspectToolBloater[] = [...toolTotals.values()]
    .toSorted((a, b) => b.outputChars - a.outputChars || b.calls - a.calls)
    .slice(0, 15)
    .map((t) => ({
      ...t,
      sharePercent: totalToolChars > 0 ? Math.round((t.outputChars / totalToolChars) * 1000) / 10 : 0,
    }));

  const subWeighted = weightedTokens(
    {
      inputTokens: detail.subagents.inputTokens,
      outputTokens: detail.subagents.outputTokens,
      cachedReadTokens: detail.subagents.cachedReadTokens,
      cachedWriteTokens: detail.subagents.cachedWriteTokens,
    },
    null,
    oneHourWriteShare,
  );

  let keepWarm: InspectKeepWarmSummary | null = null;
  if (detail.requests.length > 0) {
    const pings = detail.requests.filter((r) => r.keptWarm);
    const regular = detail.requests.length - pings.length;
    const pingWeighted = pings.reduce(
      (sum, r) =>
        sum +
        weightedTokens(
          {
            inputTokens: r.inputTokens,
            outputTokens: r.outputTokens,
            cachedReadTokens: r.cachedReadTokens,
            cachedWriteTokens: r.cachedWriteTokens.fiveMinutes + r.cachedWriteTokens.oneHour,
          },
          r.model,
          r.cachedWriteTokens.oneHour > 0 ? 1 : 0,
        ),
      0,
    );
    const lifetime = cacheLifetimeOf(detail.requests, { freeModel: detail.freeModel });
    keepWarm = {
      pings: pings.length,
      pingWeightedTokens: pingWeighted,
      regularRequests: regular,
      cheapestPolicy: lifetime.missing === null ? lifetime.cheapest : null,
    };
  }

  const realSpendUsd = spendUsdOf(detail.realSpend);
  const reportedUsd = usdSource !== null ? reportedUsdSum : null;

  return {
    generatedAt: now,
    conversationId: detail.conversationId,
    title: detail.title,
    workspaceName: detail.workspaceName,
    agent: detail.agent,
    profileName: detail.profileName,
    kind: detail.kind,
    keepCacheWarm: detail.keepCacheWarm,
    freeModel: detail.freeModel,
    canCompact: detail.canCompact,
    totals: {
      turns: detail.turns.length,
      toolCalls: totalTools,
      inputTokens: totalIn,
      cachedReadTokens: totalRead,
      cachedWriteTokens: totalWrite,
      outputTokens: totalOut,
      weightedTokens: totalWeighted,
      cacheHitPercent,
      reportedUsd,
      usdSource,
      realSpendUsd,
      realSpendSource: realSpendUsd !== null ? "gateway" : usdSource,
      contextUsed: lastCtx?.used ?? null,
      contextSize: lastCtx?.size ?? null,
      compactions,
    },
    subagents: { ...detail.subagents, weightedTokens: subWeighted },
    keepWarm,
    findings: advice ? findingsOf(advice) : [],
    toolBloaters,
    turns: turnRows,
  };
}

const fmtTokens = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : `${Math.round(n / 1_000)}K`);
const fmtUsd = (n: number) => `$${n >= 10 ? n.toFixed(2) : n.toFixed(2)}`;

/** Short plain-text summary returned by the usage_inspect tool after publishing the canvas page. */
export function inspectSummaryText(data: InspectViewData): string {
  const spend =
    data.totals.realSpendUsd !== null
      ? `${fmtUsd(data.totals.realSpendUsd)} (gateway)`
      : data.totals.reportedUsd !== null
        ? data.totals.usdSource === "reported"
          ? `${fmtUsd(data.totals.reportedUsd)} reported`
          : `~${fmtUsd(data.totals.reportedUsd)} est. API`
        : `${fmtTokens(data.totals.weightedTokens)} price-weighted tokens`;
  const ctx =
    data.totals.contextUsed !== null && data.totals.contextSize !== null
      ? `Context ${fmtTokens(data.totals.contextUsed)} / ${fmtTokens(data.totals.contextSize)} (${Math.round((data.totals.contextUsed / data.totals.contextSize) * 100)}%)`
      : "Context size not reported";
  const cache = data.totals.cacheHitPercent !== null ? `cache hit ${data.totals.cacheHitPercent}%` : "cache hit n/a";
  const topBloater = data.toolBloaters[0] ? `Top output tool: ${data.toolBloaters[0].tool} (${Math.round(data.toolBloaters[0].outputChars / 1_000)}K chars across ${data.toolBloaters[0].calls} calls).` : "";
  const findingsLine = data.findings.length > 0 ? `Findings: ${data.findings.map((f) => f.title).join("; ")}.` : "No active token-saving findings.";
  return [`Opened usage breakdown for "${data.title}".`, `${data.totals.turns} turns, ${data.totals.toolCalls} tool calls · ${spend} · ${ctx} · ${cache}.`, topBloater, findingsLine]
    .filter(Boolean)
    .join(" ");
}
