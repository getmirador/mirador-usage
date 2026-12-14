# Usage

A [Mirador](https://github.com/getmirador/mirador) plugin for understanding where your tokens, dollars and plan limits go across every agent, workspace, model, room and conversation — and where you can spend less.

It combines:
- **The Usage window** (open **Usage** from the command palette): an all-profiles dashboard with **Overview** (reported spend & weighted tokens, Worth a look advice cards, 5-hour & weekly plan-limit pace with sparklines, daily activity chart, breakdowns by profile / workspace / model / conversation kind, and top conversations) plus an **Insights** tab rendering Mirador's `usage_stats` report (tool health, failure examples, slowest calls, repeated permission prompts, response times, model speed, and period-over-period comparisons).
- **Per-conversation drill-down** (`/usage:usage_inspect`, the `usage_inspect` tool, or clicking any conversation in the Usage window): turn-by-turn context growth and compaction chart, biggest tool-output bloaters, cache & keep-warm telemetry, main-thread vs subagent share, real spend (including LiteLLM gateway spend where tracked), and one-click **Compact now**.
- **Calibrated token-saving advice** on the context meter, in `/usage:usage_advice`, and via the `usage_advice` tool. It never speaks up by itself with toasts or extra statusline chips.

![The context meter's advice, with Compact now](screenshots/context-advice-light.png)

## What it looks for

- **Heavy context (calibrated).** Every model request re-reads the whole context. Rather than assuming every model compacts to 30K, the plugin learns each profile's median post-compaction context from observed compactions (defaulting to ~30K on 200K–450K windows and ~85K on 1M-class windows) and scales its trigger threshold accordingly. Free/local profiles are skipped for cost alarms.
- **Cache expired after breaks (explicit & implicit, room-aware).** Detects contexts rewritten to the cache (Claude, gateway GPT) *or* re-sent uncached on implicit-cache providers (Antigravity/Gemini, Codex, DeepSeek) after breaks of 5 minutes or more. Notes when most rewrites happen in rooms (which Mirador doesn't keep warm).
- **Cache misses inside active bursts.** Flags profiles where 10 or more consecutive turns starting within 4 minutes on the same model read under 50% from the prompt cache, costing 5% or more of profile spend.
- **Prompt cache lifetime & Keep-warm ROI.** For Claude Code profiles, replays the last 7 days of per-request transcripts across the 5-minute cache, 1-hour cache, and 5-minute cache kept warm. For other agents (Pi, Antigravity, opencode, Codex), simulates 5-minute vs kept-warm at turn granularity across normal (non-room) turns.
- **Plan-limit pace.** Reads Mirador's recorded 5-hour and weekly quota samples for Claude Code, Codex and Antigravity, computes recent burn pace (`%/hr`), warns when you're projected to hit 100% before reset, and names the conversations driving the burn.

Costs are tokens weighed by price (with real USD shown alongside wherever reported by the agent or a spend plugin like LiteLLM). A cache read counts as 0.1 of an uncached input token (0.05 on Opus 5.5 and Sonnet 5.5, 0.025 on Fable 5.1 and 5.2), a cache write as 1.25 (2 for the one-hour cache), and an output token as 5 (6 Gemini, 4 GPT, 2 DeepSeek).

## Where it shows

- **The Usage window.** Open **Usage** from the command palette (`⌘K` / `Ctrl+K`) for **Overview**, **Plan limits & burn pace**, **Insights** (`usage_stats`), and per-conversation drill-down.
- **The context meter.** While a conversation's context exceeds its calibrated threshold, the meter's tooltip ends with the top finding. Where the agent has `/compact`, a click on the meter opens the advice with **Compact now** (on the phone, tap the context meter for the same advice with **Compact now**).
- **`/usage:usage_inspect` & `usage_inspect`.** Opens an interactive visual breakdown of the current conversation on the canvas (context growth chart, tool-output bloaters, cache & keep-warm summary, subagent tokens, and turn-by-turn table).
- **`/usage:usage_advice` & `usage_advice`.** Runs from the slash menu without the agent hearing of it, or on demand by the agent, returning the full plain-text advice report.

![The report /usage:usage_advice shows above the composer](screenshots/usage-advice-light.png)

## Agents

| Agent | Heavy context | Breaks & bursts | Cache lifetime / keep-warm | Plan-limit pace |
|---|---|---|---|---|
| Claude Code | Yes | Yes (explicit) | Yes (per-request transcript replay: 5m / 1h / kept-warm) | Yes (5h & weekly) |
| Codex | Yes | Yes (implicit) | Yes (turn-level: 5m / kept-warm) | Yes (5h & weekly) |
| Antigravity | Yes | Yes (implicit) | Yes (turn-level: 5m / kept-warm) | Yes (per model group) |
| opencode | Yes | Yes (explicit or implicit) | Yes (turn-level: 5m / kept-warm) | No |
| pi | Yes | Yes (explicit or implicit) | Yes (turn-level: 5m / kept-warm) | No |

Needs Mirador's plugin API 29, which brought recorded plan-quota history, cross-profile usage overviews, conversation detail inspection, and `usage_stats` access for plugin windows.

## Develop

```bash
bun install
bun run typecheck
bun run test     # unit tests of the rules, inspection payload and window state
scripts/e2e.sh   # e2e in a Mirador test host from MIRADOR_DIR, with Mirador's Playwright
MIRADOR_SCREENSHOTS=1 scripts/e2e.sh e2e/screenshots.spec.ts                            # retakes the light screenshots
MIRADOR_SCREENSHOTS=1 SCREENSHOT_SCHEME=dark scripts/e2e.sh e2e/screenshots.spec.ts     # and the dark ones
```

`MIRADOR_DIR` is Mirador's checkout, by default `../visualized-claude-sessions`.
