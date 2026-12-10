/**
 * Mirador's canvas plugin API, version 29, as this plugin uses it. Mirador doesn't publish these types yet, so this is a
 * copy of its shared/canvas-plugins.ts, with the turn usage type of its shared/model.ts.
 */

/** The tokens of a turn's own model requests, as its agent reported them; inputTokens are those not read from the cache. */
export interface TurnUsage {
  inputTokens: number;
  outputTokens: number;
  cachedReadTokens: number;
  cachedWriteTokens: number;
}

export type PluginItemPlacement = "page" | "tab";
export type ItemRoom = "fullscreen" | "beside";

export interface PluginItemType<Data = unknown> {
  icon: string;
  placement: PluginItemPlacement;
  count?(data: Data): string;
  outcome?(data: Data): string | undefined;
  opensWithRoom?: boolean | { setting: string };
  listed?(item: PluginItem<Data>): Data;
}

export interface PluginItem<Data = unknown> {
  id: string;
  type: string;
  title: string;
  data: Data;
  createdAt: number;
  dismissed: boolean;
  agentEditedAt: number | null;
}

export interface CanvasPluginStorage {
  get(key: string): unknown;
  set(key: string, value: unknown): void;
}

export interface PluginWorkspace {
  id: string;
  name: string;
  folder: string;
}

export interface PluginProfile {
  id: string;
  name: string;
  agent: string;
  model: { id: string; name: string } | null;
  effort: string | null;
  keepCacheWarm?: boolean;
  freeModel?: boolean;
}

export interface ConversationUsage {
  inputTokens: number;
  outputTokens: number;
  cachedReadTokens: number;
  cachedWriteTokens: number;
  cost: { amount: number; currency: string } | null;
  turns: number;
}

export interface SpendEntry {
  at: number;
  amount: number;
  currency: string;
}

export interface ConversationSpend {
  entries?: SpendEntry[];
  total?: { amount: number; currency: string };
}

export type ConversationKind = "normal" | "room" | "delegated" | "side-chat";

export interface TurnSample {
  conversationId: string;
  startedAt: number | null;
  endedAt: number;
  model: string | null;
  tokens: TurnUsage | null;
  toolCalls: number | null;
  context: { used: number; size: number } | null;
  costSoFar: { amount: number; currency: string } | null;
  conversationKind?: ConversationKind;
  endedBy?: string;
}

export interface ModelRequestSample {
  conversationId: string;
  startedAt: number;
  model: string;
  inputTokens: number;
  cachedReadTokens: number;
  cachedWriteTokens: { fiveMinutes: number; oneHour: number };
  outputTokens: number;
  keptWarm: boolean;
}

export type PlanQuotaWindowKind = "five-hour" | "seven-day";

export interface PlanQuotaSample {
  window: PlanQuotaWindowKind;
  group?: string;
  usedPercent: number;
  resetsAt: number | null;
  at: number;
}

export interface CurrentPlanLimits {
  group?: string;
  models?: string[];
  fiveHour: { usedPercent: number; resetsAt: number | null; reportedAt: number } | null;
  sevenDay: { usedPercent: number; resetsAt: number | null; reportedAt: number } | null;
}

export interface ConversationToolBloat {
  tool: string;
  kind: string;
  calls: number;
  failed: number;
  outputChars: number;
  durationMs: number;
}

export interface ConversationTurnDetail extends TurnSample {
  promptPreview: string | null;
  topTools: ConversationToolBloat[];
}

export interface ConversationSubagentSummary {
  count: number;
  inputTokens: number;
  outputTokens: number;
  cachedReadTokens: number;
  cachedWriteTokens: number;
}

export interface ConversationUsageDetail {
  conversationId: string;
  title: string;
  workspaceId: string;
  workspaceName: string;
  agent: string;
  profileId: string | null;
  profileName: string | null;
  kind: ConversationKind;
  createdAt: number;
  keepCacheWarm: boolean;
  freeModel: boolean;
  canCompact: boolean;
  turns: ConversationTurnDetail[];
  subagents: ConversationSubagentSummary;
  requests: ModelRequestSample[];
  realSpend: ConversationSpend | null;
}

export interface UsageConversationSummary {
  id: string;
  title: string;
  workspaceId: string;
  workspaceName: string;
  profileId: string | null;
  profileName: string | null;
  agent: string;
  kind: ConversationKind;
  lastActivityAt: number;
  turns: number;
  toolCalls: number;
  context: { used: number; size: number } | null;
  tokens: TurnUsage;
  reportedCost: { amount: number; currency: string } | null;
  keepCacheWarm: boolean;
  freeModel: boolean;
}

export interface UsageProfileOverview {
  id: string | null;
  name: string;
  agent: string;
  keepCacheWarm: boolean;
  freeModel: boolean;
  currentPlanLimits: CurrentPlanLimits[];
  planLimitSamples: PlanQuotaSample[];
}

export interface OverviewTurnSample extends TurnSample {
  profileId: string | null;
  workspaceId: string;
  costDelta?: { amount: number; currency: string } | null;
}

export interface UsageOverview {
  since: number;
  profiles: UsageProfileOverview[];
  workspaces: { id: string; name: string }[];
  conversations: UsageConversationSummary[];
  turns: OverviewTurnSample[];
}

export interface UsageStatsQuery {
  since?: string;
  until?: string;
  workspace?: string;
  profile?: string;
  tool?: string;
  compare?: boolean;
}

export interface PluginUsageAccess {
  overview(since: number): UsageOverview;
  profileRequests(profileId: string | null, since: number): Promise<ModelRequestSample[]>;
  conversationDetail(conversationId: string): Promise<ConversationUsageDetail | null>;
  stats(query?: UsageStatsQuery): Promise<unknown>;
}

export interface UsageHistory {
  turns(since?: number): TurnSample[];
  profileTurns(since: number): TurnSample[];
  requests(since?: number): Promise<ModelRequestSample[]>;
  profileRequests(since: number): Promise<ModelRequestSample[]>;
  planLimits(since: number): PlanQuotaSample[];
  conversationDetail(): Promise<ConversationUsageDetail | null>;
  profileInfo(): { id: string | null; name: string | null; agent: string; keepCacheWarm: boolean; freeModel: boolean } | null;
}

export interface ProfilesSettings {
  profiles(): PluginProfile[];
  settingOfProfile(profile: string, id: string): string | null;
}

export interface PluginWindowContext extends ProfilesSettings {
  storage: CanvasPluginStorage;
  windowChanged(): void;
  usage: PluginUsageAccess;
}

export interface PluginActivityContext extends PluginWindowContext {
  profileSetting(id: string): string | null;
}

export interface PluginWindow<State = unknown> {
  state(context: PluginWindowContext): State;
  action?(action: unknown, context: PluginWindowContext): unknown;
}

export type PluginActivity =
  | { kind: "user-message" }
  | { kind: "turn-started" }
  | { kind: "turn-ended"; ended: "finished" | "stopped" | "failed" }
  | { kind: "tool-started"; toolCallId: string; toolKind: string | null }
  | { kind: "tool-ended"; toolCallId: string; failed: boolean };

export type PluginActivityEvent = PluginActivity & {
  conversationId: string;
  conversationTitle: string;
  sessionId: string | null;
  at: number;
};

export interface CanvasPluginContext<Data = unknown> {
  conversationId: string;
  workspace: PluginWorkspace;
  items(): PluginItem<Data>[];
  change(itemId: string, change: { title?: string; data?: Data }): PluginItem<Data>;
  storage: CanvasPluginStorage;
  profileSetting(id: string): string | null;
  profiles(): PluginProfile[];
  usageOf(conversationId: string): ConversationUsage;
  usageHistory: UsageHistory;
}

export interface CanvasActionContext<Data = unknown> extends CanvasPluginContext<Data> {
  prompt(text: string, options?: { afterTurn?: boolean }): Promise<void>;
  openInEditor(file: string, line: number): void;
}

export type ToolCaller = "agent" | "user";

export interface CanvasToolContext<Data = unknown> extends CanvasPluginContext<Data> {
  caller: ToolCaller;
  publish(item: { type: string; title: string; data: Data }): PluginItem<Data>;
  prompt(text: string, options?: { afterTurn?: boolean }): Promise<void>;
}

export interface StatuslineContext {
  conversationId: string;
  conversationTitle: string;
  sessionId: string | null;
  agent: string;
  profile: string | null;
  createdAt: number;
  profileSetting(id: string): string | null;
  storage: CanvasPluginStorage;
  usageHistory: UsageHistory;
}

export interface ContextHint {
  text: string;
  action?: "compact";
}

export interface StatuslineChip {
  text: string;
  hint?: string;
  level?: "warn" | "danger";
  stale?: boolean;
  cost?: { amount: number; currency: string };
  opensWindow?: true | { action: unknown };
}

export interface CanvasTool<Data = unknown> {
  description: string;
  input: Record<string, unknown>;
  run(input: unknown, context: CanvasToolContext<Data>): string | Promise<string>;
  onDemand?: boolean;
  command?: { description: string };
  rebuiltFromInput?: boolean;
}

export interface CanvasHost<Data = unknown> {
  items: Record<string, PluginItemType<Data>>;
  tools: Record<string, CanvasTool<Data>>;
  guidance?: { instructions?: string; often?: string; summary?: string };
  action?(item: PluginItem<Data>, action: unknown, context: CanvasActionContext<Data>): unknown;
  statusline?(context: StatuslineContext): StatuslineChip[];
  contextHint?(context: StatuslineContext): ContextHint | null | Promise<ContextHint | null>;
  activity?(event: PluginActivityEvent, context: PluginActivityContext): void | Promise<void>;
  window?: PluginWindow;
}
