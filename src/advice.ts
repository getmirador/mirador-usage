import type { ContextHint, PlanQuotaSample, TurnSample, UsageHistory } from "../mirador/api.ts";
import {
  BURST_GAP,
  BURST_MISSES_WORTH_TELLING,
  BURST_SHARE_WORTH_TELLING,
  cacheBurstMissesOf,
  type CacheBurstMisses,
} from "./cache-burst.ts";
import {
  cacheLifetimeOf,
  KEEP_WARM_EVERY,
  POLICIES,
  REQUESTS_WORTH_COMPARING,
  savedBy,
  SHARE_WORTH_SWITCHING,
  turnCacheLifetimeOf,
  TURNS_WORTH_COMPARING,
  type CacheLifetime,
  type CachePolicy,
} from "./cache-lifetime.ts";
import { BREAK, cacheRewritesOf, REWRITES_WORTH_TELLING, SHARE_WORTH_TELLING, type CacheRewrites } from "./cache-rewrite.ts";
import { heavyContextOf, REQUESTS_WORTH_COMPACTING, SHARE_WORTH_COMPACTING, type HeavyContext } from "./heavy-context.ts";
import { planPaceOf, type PlanPace, type QuotaWindowPace } from "./plan-pace.ts";
import { DAY, HOUR, MINUTE, oneHourWriteShareOf, type Missing } from "./turns.ts";

export const WEEK = 7 * DAY;

export interface Advice {
  /** Over this conversation's turns. */
  heavyContext: HeavyContext | { missing: Missing };
  /** Over the last seven days of turns on this conversation's profile. */
  cacheRewrites: CacheRewrites | { missing: Missing };
  /** Turns inside a <4m burst that missed the cache over the last seven days. */
  cacheBurst?: CacheBurstMisses | { missing: Missing };
  /** Over the last seven days of model requests (or non-Claude turns) on this conversation's profile. */
  cacheLifetime?: CacheLifetime | { missing: Missing };
  /** Current plan-limit burn pace and forecast (Claude Code, Codex, Antigravity). */
  planPace?: PlanPace | { missing: Missing };
}

export interface Finding {
  kind: "heavy-context" | "cache-rewrites" | "cache-burst" | "cache-lifetime" | "plan-pace";
  severity: "info" | "warn" | "danger";
  share: number;
  title: string;
  hint: string;
  report: string;
}

/**
 * The advice the context meter shows, from this conversation's turns and its profile's. The conversation's own cache
 * writes tell how long its profile's last: its environment sets that.
 */
export async function adviceOf(history: UsageHistory, now: number): Promise<Advice> {
  const [requests] = await Promise.all([history.requests()]);
  const oneHourWriteShare = oneHourWriteShareOf(requests);
  const profileInfo = history.profileInfo?.() ?? null;
  const freeModel = profileInfo?.freeModel === true;
  const profileTurns = history.profileTurns(now - WEEK);
  const planSamples = history.planLimits ? history.planLimits(now - WEEK) : [];

  return {
    heavyContext: heavyContextOf(history.turns(), oneHourWriteShare, { profileTurns, freeModel }),
    cacheRewrites: cacheRewritesOf(profileTurns, oneHourWriteShare, { freeModel }),
    cacheBurst: cacheBurstMissesOf(profileTurns, oneHourWriteShare, { freeModel }),
    planPace: planPaceOf(planSamples, now, profileTurns),
  };
}

/** The advice the report gives: the meter's, and the profile's requests (or turns) replayed with each cache lifetime. */
export async function reportedAdviceOf(history: UsageHistory, now: number): Promise<Advice> {
  const [advice, requests] = await Promise.all([adviceOf(history, now), history.profileRequests(now - WEEK)]);
  const profileInfo = history.profileInfo?.() ?? null;
  const freeModel = profileInfo?.freeModel === true;
  const keepCacheWarm = profileInfo?.keepCacheWarm === true;
  const profileTurns = history.profileTurns(now - WEEK);

  let cacheLifetime: CacheLifetime | { missing: Missing };
  if (requests.length > 0) {
    cacheLifetime = cacheLifetimeOf(requests, { freeModel });
  } else {
    const fromTurns = turnCacheLifetimeOf(profileTurns, { keepCacheWarm, freeModel });
    cacheLifetime = fromTurns.missing === null ? fromTurns : { missing: "requests" };
  }
  return { ...advice, cacheLifetime };
}

/** Profile-level advice for the Usage window's "Worth a look" cards. */
export function profileAdviceOf({
  turns,
  requests = [],
  planSamples = [],
  keepCacheWarm = false,
  freeModel = false,
  now,
}: {
  turns: TurnSample[];
  requests?: Awaited<ReturnType<UsageHistory["profileRequests"]>>;
  planSamples?: PlanQuotaSample[];
  keepCacheWarm?: boolean;
  freeModel?: boolean;
  now: number;
}): {
  cacheRewrites: CacheRewrites | { missing: Missing };
  cacheBurst: CacheBurstMisses | { missing: Missing };
  cacheLifetime: CacheLifetime | { missing: Missing };
  planPace: PlanPace | { missing: Missing };
  findings: Finding[];
} {
  const oneHourWriteShare = oneHourWriteShareOf(requests);
  const cacheRewrites = cacheRewritesOf(turns, oneHourWriteShare, { freeModel });
  const cacheBurst = cacheBurstMissesOf(turns, oneHourWriteShare, { freeModel });
  const cacheLifetime =
    requests.length > 0
      ? cacheLifetimeOf(requests, { freeModel })
      : turnCacheLifetimeOf(turns, { keepCacheWarm, freeModel });
  const planPace = planPaceOf(planSamples, now, turns);
  const findings = findingsOf({ heavyContext: { missing: "turns" }, cacheRewrites, cacheBurst, cacheLifetime, planPace });
  return { cacheRewrites, cacheBurst, cacheLifetime, planPace, findings };
}

const tokens = (count: number) => (count >= 1_000_000 ? `${(count / 1_000_000).toFixed(1)}M` : `${Math.round(count / 1_000)}K`);
const percent = (share: number) => `${Math.round(share * 100)}%`;
const usd = (amount: number) => `$${amount >= 10 ? amount.toFixed(0) : amount.toFixed(2)}`;
const usdNote = (amount: number | null) => (amount !== null && amount >= 0.05 ? ` (about ${usd(amount)})` : "");
const turnsSinceCompaction = ({ compactedBefore }: HeavyContext) => (compactedBefore ? "the turns since it last compacted" : "its turns");
const counted = (count: number, thing: string) => `${count.toLocaleString("en-US")} ${thing}${count === 1 ? "" : "s"}`;
const requests = ({ requests }: HeavyContext) => counted(Math.round(requests), "model request");
const BREAK_WORDS = `a break of ${BREAK / MINUTE} minutes or more`;

export function durationWords(ms: number): string {
  if (ms < MINUTE) return "under a minute";
  if (ms < HOUR) return `${Math.round(ms / MINUTE)} min`;
  const hours = Math.floor(ms / HOUR);
  const mins = Math.round((ms % HOUR) / MINUTE);
  if (hours >= 24) {
    const days = Math.floor(hours / 24);
    const remHours = hours % 24;
    return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
  }
  return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
}

function heavyContextFinding(rule: HeavyContext): Finding {
  const rereads = `Each model request re-reads about ${tokens(rule.context)} tokens of context.`;
  const saving = `Compacted to about ${tokens(rule.targetContext)}, ${turnsSinceCompaction(rule)} would have cost about ${percent(rule.saved / rule.weighted)} less${usdNote(rule.usdSaved)}`;
  return {
    kind: "heavy-context",
    severity: rule.saved / rule.weighted >= 0.4 ? "warn" : "info",
    share: rule.saved / rule.weighted,
    title: `Heavy context (${tokens(rule.context)})`,
    hint: `${rereads} ${saving}.`,
    report: `${rereads} ${saving}, over about ${requests(rule)}. Compacting the conversation now saves most of that on the turns ahead.`,
  };
}

function cacheRewritesFinding(rule: CacheRewrites): Finding {
  const verb =
    rule.mode === "implicit"
      ? "re-sent a conversation's whole context uncached"
      : "wrote a conversation's whole context to the cache again";
  const what = `${counted(rule.rewrites, "message")} sent after ${BREAK_WORDS} ${verb}`;
  const share = `about ${percent(rule.wasted / rule.weighted)} of what this profile's turns cost${usdNote(rule.usdWasted)}`;
  const mostlyRooms = rule.roomRewrites > 0 && rule.roomRewrites >= rule.rewrites / 2;
  const advice = mostlyRooms
    ? `${rule.roomRewrites} of ${rule.rewrites} were in rooms (which Mirador doesn't keep warm). Compacting long room conversations before long pauses keeps that write small.`
    : "Compacting a conversation before you step away keeps that write small.";
  const hintAdvice = mostlyRooms
    ? "Most were in rooms (which aren't kept warm); compacting long room chats before breaks helps."
    : "Compacting before you step away keeps that write small.";
  return {
    kind: "cache-rewrites",
    severity: rule.wasted / rule.weighted >= 0.15 ? "warn" : "info",
    share: rule.wasted / rule.weighted,
    title: mostlyRooms ? "Room cache rewrites after breaks" : "Cache expired after breaks",
    hint: `In the last 7 days, ${what}: ${share}. ${hintAdvice}`,
    report: `In the last 7 days, ${what}, as the cache had expired: ${share}. ${advice}`,
  };
}

function cacheBurstFinding(rule: CacheBurstMisses): Finding {
  const share = rule.wasted / rule.weighted;
  const report = `In the last 7 days, ${counted(rule.misses, "turn")} starting within ${BURST_GAP / MINUTE} minutes of the previous turn missed most of the prompt cache (under 50% cache hit): about ${percent(share)} of this profile's turn cost. Check whether tools, system prompts or gateway routing are invalidating the prefix mid-conversation.`;
  return {
    kind: "cache-burst",
    severity: "warn",
    share,
    title: "Cache misses inside active bursts",
    hint: report,
    report,
  };
}

const POLICY_WORDS: Record<CachePolicy, string> = {
  "one-hour": "the one-hour prompt cache",
  "five-minutes": "the five-minute prompt cache",
  "kept-warm": "the five-minute prompt cache kept warm",
};

const SWITCH_WORDS: Record<CachePolicy, string> = {
  "one-hour": "set ENABLE_PROMPT_CACHING_1H=1 in the profile's environment",
  "five-minutes": "set CLAUDE_CODE_PROMPT_CACHE_TTL=5m in the profile's environment",
  "kept-warm": "turn on Keep the prompt cache warm in the profile's settings",
};

const sentence = (words: string) => `${words[0]!.toUpperCase()}${words.slice(1)}.`;

function switchWords(rule: CacheLifetime) {
  if (rule.source === "turns") {
    return sentence(
      rule.cheapest === "kept-warm"
        ? "turn on Keep the prompt cache warm in the profile's settings"
        : "turn off Keep the prompt cache warm in the profile's settings",
    );
  }
  return sentence(
    rule.current === "kept-warm"
      ? `turn off Keep the prompt cache warm in the profile's settings, and ${SWITCH_WORDS[rule.cheapest]}`
      : SWITCH_WORDS[rule.cheapest],
  );
}

const KEEP_WARM_WORDS = `a request every ${Math.floor(KEEP_WARM_EVERY / MINUTE)} minutes ${(KEEP_WARM_EVERY % MINUTE) / 1_000} seconds while you're away`;

function cacheLifetimeFinding(rule: CacheLifetime): Finding {
  const keptWarm = rule.cheapest === "kept-warm" ? `, with ${KEEP_WARM_WORDS} (about ${rule.keepAlives.toLocaleString("en-US")} of them),` : "";
  const unit = rule.source === "requests" ? "model request" : "measured turn";
  const share = savedBy(rule.cheapest, rule);
  const report = `In the last 7 days, this profile's ${counted(rule.requests, unit)} would have cost about ${percent(share)} less on ${POLICY_WORDS[rule.cheapest]}${keptWarm} than on ${POLICY_WORDS[rule.current]} it uses. ${switchWords(rule)}`;
  return {
    kind: "cache-lifetime",
    severity: share >= 0.12 ? "warn" : "info",
    share,
    title: rule.cheapest === "kept-warm" ? "Keep prompt cache warm" : "Switch prompt cache lifetime",
    hint: report,
    report,
  };
}

function windowName(w: QuotaWindowPace) {
  const base = w.window === "five-hour" ? "five-hour" : "weekly";
  return w.group ? `${w.group} ${base}` : base;
}

export function formatPaceRate(rate: number): string {
  if (rate >= 10) return `${Math.round(rate)}%/hr`;
  if (rate >= 0.05) return `${rate.toFixed(1)}%/hr`;
  return "<0.1%/hr";
}

function planPaceFinding(rule: PlanPace): Finding {
  const urgent = rule.urgent!;
  const rate = formatPaceRate(urgent.percentPerHour ?? 0);
  const used = Math.round(urgent.usedPercent);
  const eta = durationWords(urgent.msToLimit ?? 0);
  const ahead = urgent.msToReset !== null && urgent.msToLimit !== null ? `, ${durationWords(Math.max(0, urgent.msToReset - urgent.msToLimit))} before it resets` : "";
  const report = `At about ${rate}, this profile's ${windowName(urgent)} limit (${used}% used) is projected to hit 100% in ${eta}${ahead}. Compacting heavy conversations or switching to a lighter model stretches what's left.`;
  return {
    kind: "plan-pace",
    severity: used >= 80 || (urgent.msToLimit ?? Infinity) < 30 * MINUTE ? "danger" : "warn",
    share: Math.min(1, urgent.usedPercent / 100),
    title: `${windowName(urgent)} limit pace (${used}%)`,
    hint: report,
    report,
  };
}

export const findingsOf = ({ heavyContext, cacheRewrites, cacheBurst, cacheLifetime, planPace }: Advice): Finding[] =>
  [
    heavyContext.missing === null && heavyContext.found ? heavyContextFinding(heavyContext) : null,
    cacheRewrites.missing === null && cacheRewrites.found ? cacheRewritesFinding(cacheRewrites) : null,
    cacheBurst && cacheBurst.missing === null && cacheBurst.found ? cacheBurstFinding(cacheBurst) : null,
    cacheLifetime && cacheLifetime.missing === null && cacheLifetime.found ? cacheLifetimeFinding(cacheLifetime) : null,
    planPace && planPace.missing === null && planPace.found ? planPaceFinding(planPace) : null,
  ]
    .filter((finding): finding is Finding => finding !== null)
    .toSorted((a, b) => b.share - a.share);

/** The top finding, while this conversation's context is large enough for compacting it to help. */
export function hintOf(advice: Advice): ContextHint | null {
  const { heavyContext } = advice;
  if (heavyContext.missing !== null || heavyContext.freeModel || heavyContext.context < heavyContext.threshold) return null;
  const [top] = findingsOf(advice);
  return top ? { text: top.hint, action: "compact" } : null;
}

const MISSING_WORDS: Record<Missing, string> = {
  turns: "no turn has ended yet",
  tokens: "its agent reported no tokens for its turns",
  context: "its agent doesn't report the size of its context",
  "cache-writes": "its agent reports no prompt cache activity",
  requests: "Mirador has neither Claude Code transcripts nor enough measured turns to compare",
  "plan-limits": "its agent reports no plan usage limits",
};

function heavyContextQuiet(rule: HeavyContext) {
  const lead = "Heavy context (this conversation):";
  if (rule.freeModel) return `${lead} skipped for a free/local profile (context is ${tokens(rule.context)} tokens).`;
  if (rule.context < rule.threshold) return `${lead} the context is ${tokens(rule.context)} tokens, under ${tokens(rule.threshold)}.`;
  if (rule.requests < REQUESTS_WORTH_COMPACTING) {
    return `${lead} about ${requests(rule)} ${rule.compactedBefore ? "since it last compacted" : "so far"}, under ${REQUESTS_WORTH_COMPACTING}.`;
  }
  return `${lead} compacting to about ${tokens(rule.targetContext)} would have saved about ${percent(rule.weighted > 0 ? rule.saved / rule.weighted : 0)} of what ${turnsSinceCompaction(rule)} cost, under ${percent(SHARE_WORTH_COMPACTING)}.`;
}

function cacheLifetimeQuiet(rule: CacheLifetime) {
  const lead = "Prompt cache lifetime (this profile, last 7 days):";
  if (rule.freeModel) return `${lead} skipped for a free/local profile.`;
  const minCount = rule.source === "requests" ? REQUESTS_WORTH_COMPARING : TURNS_WORTH_COMPARING;
  const unit = rule.source === "requests" ? "model request" : "measured turn";
  if (rule.requests < minCount) return `${lead} ${counted(rule.requests, unit)}, under ${minCount}.`;
  const against = (policy: CachePolicy) => {
    const saved = savedBy(policy, rule);
    return `about ${percent(Math.abs(saved))} ${saved >= 0 ? "less" : "more"}`;
  };
  const others = rule.compared.filter((policy) => policy !== rule.current);
  if (others.length === 1) {
    const other = others[0]!;
    return `${lead} over ${counted(rule.requests, unit)}, ${POLICY_WORDS[other]} would have cost ${against(other)} than ${POLICY_WORDS[rule.current]} it uses, under ${percent(SHARE_WORTH_SWITCHING)}.`;
  }
  const [other, last] = POLICIES.filter((policy) => policy !== rule.current) as [CachePolicy, CachePolicy];
  return `${lead} over ${counted(rule.requests, unit)}, ${POLICY_WORDS[other]} would have cost ${against(other)} than ${POLICY_WORDS[rule.current]} it uses, and ${POLICY_WORDS[last]} ${against(last)}, under ${percent(SHARE_WORTH_SWITCHING)}.`;
}

function cacheRewritesQuiet(rule: CacheRewrites) {
  const lead = `Cache written again after breaks (this profile, last 7 days): ${counted(rule.rewrites, "time")}`;
  if (rule.freeModel) return `${lead} (free/local profile).`;
  if (rule.rewrites < REWRITES_WORTH_TELLING) return `${lead}, under ${REWRITES_WORTH_TELLING}.`;
  return `${lead}, about ${percent(rule.weighted > 0 ? rule.wasted / rule.weighted : 0)} of what its turns cost, under ${percent(SHARE_WORTH_TELLING)}.`;
}

function cacheBurstQuiet(rule: CacheBurstMisses) {
  const lead = `Cache misses inside bursts (this profile, last 7 days): ${counted(rule.misses, "turn")} of ${rule.burstTurns}`;
  if (rule.freeModel) return `${lead} (free/local profile).`;
  if (rule.misses < BURST_MISSES_WORTH_TELLING) return `${lead}, under ${BURST_MISSES_WORTH_TELLING}.`;
  return `${lead}, about ${percent(rule.weighted > 0 ? rule.wasted / rule.weighted : 0)} of what its turns cost, under ${percent(BURST_SHARE_WORTH_TELLING)}.`;
}

function planPaceQuiet(rule: PlanPace) {
  const summary = rule.windows
    .map((w) => {
      const rate = w.percentPerHour !== null ? ` (~${formatPaceRate(w.percentPerHour)})` : "";
      const reset = w.msToReset !== null ? `, resets in ${durationWords(w.msToReset)}` : "";
      return `${windowName(w)} at ${Math.round(w.usedPercent)}%${rate}${reset}`;
    })
    .join("; ");
  return `Plan limits (this profile): ${summary} — pace stays within limits.`;
}

/** The report the usage_advice tool gives the agent, or the user from the slash menu. */
export function reportOf(advice: Advice): string {
  const { heavyContext, cacheRewrites, cacheBurst, cacheLifetime, planPace } = advice;
  const findings = findingsOf(advice).map(({ report }) => `- ${report}`);
  const quiet = [
    heavyContext.missing === null && !heavyContext.found ? heavyContextQuiet(heavyContext) : null,
    cacheRewrites.missing === null && !cacheRewrites.found ? cacheRewritesQuiet(cacheRewrites) : null,
    cacheBurst && cacheBurst.missing === null && !cacheBurst.found ? cacheBurstQuiet(cacheBurst) : null,
    cacheLifetime && cacheLifetime.missing === null && !cacheLifetime.found ? cacheLifetimeQuiet(cacheLifetime) : null,
    planPace && planPace.missing === null && !planPace.found ? planPaceQuiet(planPace) : null,
  ].flatMap((line) => (line ? [`- ${line}`] : []));
  const unmeasured = [
    heavyContext.missing === null ? null : `- Heavy context: not measured for this conversation, as ${MISSING_WORDS[heavyContext.missing]}.`,
    cacheRewrites.missing === null ? null : `- Cache written again after breaks: not measured for this profile, as ${MISSING_WORDS[cacheRewrites.missing]}.`,
    !cacheBurst || cacheBurst.missing === null ? null : `- Cache misses inside bursts: not measured for this profile, as ${MISSING_WORDS[cacheBurst.missing]}.`,
    !cacheLifetime || cacheLifetime.missing === null ? null : `- Prompt cache lifetime: not compared for this profile, as ${MISSING_WORDS[cacheLifetime.missing]}.`,
    !planPace || planPace.missing === null ? null : `- Plan-limit pace: not measured for this profile, as ${MISSING_WORDS[planPace.missing]}.`,
  ].flatMap((line) => line ?? []);
  return [
    "Usage advice, from the turns Mirador recorded, plan-limit samples and model requests. Costs are tokens weighed by price (and real USD where reported): a cache read counts as 0.1 of an uncached input token (0.05 on Opus 5.5 and Sonnet 5.5, 0.025 on Fable 5.1 and 5.2), a cache write as 1.25 (2 for the one-hour cache) and an output token as 5 (6 Gemini, 4 GPT, 2 DeepSeek).",
    findings.length > 0 ? ["Worth changing:", ...findings].join("\n") : "Nothing worth changing.",
    quiet.length > 0 ? ["Fine as it is:", ...quiet].join("\n") : null,
    unmeasured.length > 0 ? ["Not measured:", ...unmeasured].join("\n") : null,
  ]
    .filter((section) => section !== null)
    .join("\n\n");
}
