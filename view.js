const mirador = window.mirador;
const SVG_NS = "http://www.w3.org/2000/svg";
const AGENT_MARKS = { claude: "C", pi: "π", codex: "Cx", opencode: "O", antigravity: "Ag" };
const PERIOD_BUTTONS = [["24h", "24h"], ["7d", "7d"], ["14d", "14d"], ["30d", "30d"], ["mtd", "MTD", "Month to date"]];
const periodLabel = (period) => (period === "mtd" ? "month to date" : period);

const style = document.createElement("style");
style.textContent = `
:root { --c1: #5b5bd6; --c2: #1baf7a; --c3: #eb6834; --c4: #eda100; }
:root[data-theme="dark"] { --c1: #7272ea; --c2: #22c58b; --c3: #e06d3d; --c4: #d99b18; }
:root {
  --grid: color-mix(in srgb, var(--mirador-border) 55%, transparent);
  --wash: color-mix(in srgb, var(--mirador-accent) 11%, transparent);
  --warn-soft: color-mix(in srgb, var(--mirador-warn) 12%, transparent);
  --danger-soft: color-mix(in srgb, var(--mirador-danger) 10%, transparent);
  --ok-soft: color-mix(in srgb, var(--mirador-ok) 12%, transparent);
}
* { box-sizing: border-box; }
html { background: var(--mirador-bg); min-height: 100%; }
body {
  margin: 0;
  font: calc(13px * var(--mirador-font-scale, 1)) / 1.45 var(--mirador-font, system-ui);
  color: var(--mirador-text);
  background: var(--mirador-bg);
}
main { max-width: 1120px; margin: 0 auto; padding: 18px 24px 28px; display: grid; gap: 22px; }
h1, h2, h3 { margin: 0; font-weight: 600; }
h1 { font-size: 1.25em; letter-spacing: -0.015em; }
h2 { font-size: 1.02em; letter-spacing: -0.01em; }
h3 { font-size: 0.94em; color: var(--mirador-muted); }
p { margin: 0; }
.muted { color: var(--mirador-muted); }
.faint { color: var(--mirador-faint); }
.num { font-variant-numeric: tabular-nums; white-space: nowrap; }

button, select {
  font: inherit;
  color: var(--mirador-text);
  background: var(--mirador-panel);
  border: 1px solid var(--mirador-border);
  border-radius: 7px;
  padding: 5px 10px;
  cursor: pointer;
}
button:hover, select:hover { border-color: var(--mirador-faint); }
button:focus-visible, select:focus-visible, [tabindex]:focus-visible { outline: 2px solid var(--mirador-accent); outline-offset: 2px; }
button.primary { background: var(--mirador-accent); border-color: var(--mirador-accent); color: #fff; font-weight: 500; }
button.primary:hover { filter: brightness(1.06); }
button.link { border: 0; background: none; padding: 0; color: var(--mirador-accent); }
button.link:hover { text-decoration: underline; }
button.back { border: 0; background: none; padding: 2px 0; color: var(--mirador-muted); display: inline-flex; align-items: center; gap: 6px; }
button.back:hover { color: var(--mirador-text); }

.topbar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.topbar-left, .topbar-right { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.seg { display: inline-flex; gap: 2px; padding: 2px; border-radius: 8px; background: var(--mirador-panel-2); }
.seg button { border: 0; background: none; padding: 3px 10px; border-radius: 6px; color: var(--mirador-muted); }
.seg button[aria-pressed="true"] { background: var(--mirador-panel); color: var(--mirador-text); box-shadow: 0 0 0 1px var(--mirador-border); font-weight: 500; }
.seg.small button { padding: 2px 8px; font-size: 0.9em; }

.status-dot { display: inline-flex; align-items: center; gap: 6px; color: var(--mirador-muted); font-size: 0.9em; }
.status-dot i { width: 7px; height: 7px; border-radius: 50%; background: var(--mirador-ok); display: inline-block; }
.status-dot.busy i { background: var(--mirador-accent); animation: pulse 1.2s ease-in-out infinite; }
@keyframes pulse { 50% { opacity: 0.3; } }

.tiles { display: grid; grid-template-columns: repeat(var(--cols, 4), minmax(0, 1fr)); border: 1px solid var(--mirador-border); border-radius: 10px; background: var(--mirador-panel); }
.tile { padding: 13px 16px; min-width: 0; }
.tile + .tile { border-left: 1px solid var(--mirador-border); }
.tile .label { color: var(--mirador-muted); font-size: 0.92em; }
.tile .value { font-size: 1.75em; font-weight: 600; letter-spacing: -0.025em; margin: 2px 0; font-variant-numeric: proportional-nums; }
.tile .note { color: var(--mirador-muted); font-size: 0.88em; }
.tile .note.ok { color: var(--mirador-ok); }
.tile .note.warn { color: var(--mirador-warn); }
.tile .note.danger { color: var(--mirador-danger); }

.section { display: grid; gap: 10px; align-content: start; }
.section-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.card { background: var(--mirador-panel); border: 1px solid var(--mirador-border); border-radius: 10px; padding: 14px 16px; min-width: 0; }
.split { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 18px; }
.split-wide { display: grid; grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr); gap: 18px; }

.alert-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 10px; }
.alert-card {
  background: var(--mirador-panel);
  border: 1px solid var(--mirador-border);
  border-left: 3px solid var(--mirador-accent);
  border-radius: 9px;
  padding: 11px 13px;
  display: grid;
  gap: 5px;
  align-content: start;
}
.alert-card.warn { border-left-color: var(--mirador-warn); background: color-mix(in srgb, var(--mirador-panel) 94%, var(--mirador-warn)); }
.alert-card.danger { border-left-color: var(--mirador-danger); background: color-mix(in srgb, var(--mirador-panel) 94%, var(--mirador-danger)); }
.alert-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.alert-title { font-weight: 600; }
.alert-body { color: var(--mirador-muted); font-size: 0.92em; line-height: 1.45; }
.alert-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 2px; font-size: 0.88em; color: var(--mirador-muted); }

.pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 7px;
  border-radius: 999px;
  border: 1px solid var(--mirador-border);
  color: var(--mirador-muted);
  font-size: 0.85em;
  white-space: nowrap;
}
.pill.warn { color: var(--mirador-warn); border-color: color-mix(in srgb, var(--mirador-warn) 45%, transparent); background: var(--warn-soft); }
.pill.danger { color: var(--mirador-danger); border-color: color-mix(in srgb, var(--mirador-danger) 45%, transparent); background: var(--danger-soft); }
.pill.ok { color: var(--mirador-ok); border-color: color-mix(in srgb, var(--mirador-ok) 45%, transparent); background: var(--ok-soft); }
.pill.accent { color: var(--mirador-accent); border-color: color-mix(in srgb, var(--mirador-accent) 45%, transparent); background: var(--wash); }

.pace-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 12px; }
.pace-card { display: grid; gap: 10px; }
.pace-win { display: grid; gap: 4px; }
.pace-win + .pace-win { padding-top: 8px; border-top: 1px solid var(--mirador-border); }
.pace-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.meter { position: relative; height: 7px; border-radius: 4px; background: var(--mirador-panel-2); overflow: hidden; }
.meter > i { position: absolute; inset: 0 auto 0 0; border-radius: 4px; background: var(--mirador-accent); }
.meter.warn > i { background: var(--mirador-warn); }
.meter.danger > i { background: var(--mirador-danger); }
.spark { width: 96px; height: 24px; overflow: visible; flex: none; }

.chart-wrap { position: relative; min-width: 0; }
.chart-wrap svg { display: block; width: 100%; overflow: visible; }
.chart-wrap text { fill: var(--mirador-faint); font-size: 0.82em; font-variant-numeric: tabular-nums; }
.chart-wrap .gridline { stroke: var(--grid); stroke-width: 1; }
.chart-wrap .baseline { stroke: var(--mirador-border); stroke-width: 1; }
.chart-wrap .bar { fill: var(--mirador-accent); opacity: 0.85; transition: opacity 120ms; }
.chart-wrap .bar:hover { opacity: 1; }
.tooltip {
  position: absolute;
  pointer-events: none;
  z-index: 10;
  min-width: 170px;
  max-width: 300px;
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--mirador-panel);
  border: 1px solid var(--mirador-border);
  box-shadow: 0 8px 24px rgb(0 0 0 / 0.16);
  font-size: 0.88em;
  display: none;
}
.tooltip b { font-weight: 600; }

.ranked { display: grid; gap: 10px; }
.ranked-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 2px 10px; align-items: baseline; padding: 3px 4px; border-radius: 6px; }
.ranked-row.clickable { cursor: pointer; }
.ranked-row.clickable:hover { background: var(--mirador-panel-2); }
.ranked-name { display: flex; align-items: center; gap: 7px; min-width: 0; font-weight: 500; }
.ranked-name span.txt { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ranked-track { grid-column: 1 / -1; height: 5px; border-radius: 3px; background: var(--mirador-panel-2); position: relative; margin-top: 3px; }
.ranked-track i { position: absolute; inset: 0 auto 0 0; border-radius: 3px; background: var(--mirador-accent); }
.ranked-detail { grid-column: 1 / -1; color: var(--mirador-muted); font-size: 0.86em; font-variant-numeric: tabular-nums; display: flex; justify-content: space-between; gap: 8px; }

.segbar { display: flex; gap: 2px; height: 8px; margin: 10px 0 8px; }
.segbar i { display: block; height: 100%; border-radius: 4px; }
.legend { display: flex; flex-wrap: wrap; gap: 6px 14px; font-size: 0.88em; color: var(--mirador-muted); }
.legend span { display: inline-flex; align-items: center; gap: 6px; }
.swatch { width: 9px; height: 9px; border-radius: 2px; display: inline-block; flex: none; }

.table-wrap { overflow-x: auto; max-width: 100%; }
table { width: 100%; border-collapse: collapse; }
th { text-align: left; font-weight: 500; color: var(--mirador-muted); font-size: 0.88em; padding: 0 8px 7px; border-bottom: 1px solid var(--mirador-border); white-space: nowrap; }
td { padding: 8px 8px; border-bottom: 1px solid var(--mirador-border); vertical-align: middle; }
tr:last-child td { border-bottom: 0; }
th.r, td.r { text-align: right; }
tbody tr.opens { cursor: pointer; }
tbody tr.opens:hover td { background: var(--mirador-panel-2); }
.convo { display: flex; align-items: center; gap: 8px; min-width: 0; }
.agent { flex: none; width: 24px; height: 24px; border-radius: 6px; display: grid; place-items: center; font-size: 0.84em; font-weight: 600; background: var(--mirador-panel-2); color: var(--mirador-muted); border: 1px solid var(--mirador-border); }
.convo-text { min-width: 0; }
.convo-title { font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 240px; }
.convo-meta { color: var(--mirador-muted); font-size: 0.86em; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.mini-meter { display: inline-flex; align-items: center; gap: 6px; }
.mini-meter .meter { width: 54px; height: 6px; }

.problem { padding: 10px 12px; border-radius: 8px; color: var(--mirador-danger); border: 1px solid color-mix(in srgb, var(--mirador-danger) 40%, transparent); background: var(--danger-soft); }
.empty { border: 1px dashed var(--mirador-border); border-radius: 10px; padding: 18px; color: var(--mirador-muted); text-align: center; }
footer.note { color: var(--mirador-muted); font-size: 0.88em; border-top: 1px solid var(--mirador-border); padding-top: 14px; line-height: 1.5; }
.prompt-preview { max-width: 280px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--mirador-text); }
.code-inline { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.88em; padding: 1px 4px; border-radius: 4px; background: var(--mirador-panel-2); }
.tool-drawer { margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--mirador-border); display: grid; gap: 10px; }
.example-box { padding: 8px 10px; border-radius: 7px; background: var(--mirador-panel-2); font-size: 0.86em; display: grid; gap: 3px; overflow-wrap: anywhere; }

@media (max-width: 820px) {
  main { padding: 14px 14px 22px; gap: 18px; }
  .tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .tile + .tile { border-left: 0; }
  .tile:nth-child(even) { border-left: 1px solid var(--mirador-border); }
  .tile:nth-child(n + 3) { border-top: 1px solid var(--mirador-border); }
  .split, .split-wide { grid-template-columns: minmax(0, 1fr); }
}
`;
document.head.append(style);

const main = document.createElement("main");
document.body.append(main);

function el(tag, attrs = {}, ...children) {
  return applyNode(document.createElement(tag), attrs, children);
}
function svg(tag, attrs = {}, ...children) {
  return applyNode(document.createElementNS(SVG_NS, tag), attrs, children);
}
function applyNode(node, attrs, children) {
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, String(v));
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    node.append(typeof child === "string" || typeof child === "number" ? document.createTextNode(String(child)) : child);
  }
  return node;
}

const fmtTokens = (n) => {
  if (!n || n <= 0) return "0";
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}K`;
  return String(Math.round(n));
};
const fmtUsd = (n) => (n === null || n === undefined ? "—" : n >= 100 ? `$${Math.round(n).toLocaleString("en-US")}` : `$${n.toFixed(2)}`);
const fmtApiUsd = (n, source) => (n === null || n === undefined ? "—" : `${source === "estimated" || source === "mixed" ? "~" : ""}${fmtUsd(n)}`);
const fmtPaceRate = (rate) => (rate >= 10 ? `${Math.round(rate)}%/hr` : rate >= 0.05 ? `${rate.toFixed(1)}%/hr` : "<0.1%/hr");
const fmtInt = (n) => Math.round(n ?? 0).toLocaleString("en-US");
const fmtChars = (n) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M ch` : n >= 1_000 ? `${Math.round(n / 1_000)}K ch` : `${n} ch`);
const fmtSec = (s) => (s === null || s === undefined ? "—" : s >= 60 ? `${(s / 60).toFixed(1)}m` : `${s.toFixed(1)}s`);
const fmtDuration = (ms) => {
  if (ms === null || ms === undefined) return "—";
  if (ms < 60_000) return `${Math.max(1, Math.round(ms / 1_000))}s`;
  if (ms < 3_600_000) return `${Math.round(ms / 60_000)}m`;
  const h = Math.floor(ms / 3_600_000);
  const m = Math.round((ms % 3_600_000) / 60_000);
  if (h >= 24) {
    const d = Math.floor(h / 24);
    const rh = h % 24;
    return rh > 0 ? `${d}d ${rh}h` : `${d}d`;
  }
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
};
const fmtAgo = (ms) => {
  const diff = Math.max(0, Date.now() - ms);
  if (diff < 60_000) return "just now";
  if (diff < 3_600_000) return `${Math.round(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.round(diff / 3_600_000)}h ago`;
  return `${Math.round(diff / 86_400_000)}d ago`;
};
const fmtTime = (ms) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const agentMark = (agent) => AGENT_MARKS[agent] ?? (agent ? agent.slice(0, 2).toUpperCase() : "?");
const levelClass = (pct) => (pct >= 85 ? "danger" : pct >= 65 ? "warn" : "");

function send(action) {
  return mirador.send(action).catch((error) => {
    console.error("usage action failed:", error);
  });
}

// Local UI toggle for the Daily chart metric
let dailyMetric = "weighted";

function renderTiles(items) {
  return el(
    "div",
    { class: "tiles", style: `--cols:${items.length}` },
    items.map(({ label, value, note, tone }) =>
      el(
        "div",
        { class: "tile" },
        el("div", { class: "label" }, label),
        el("div", { class: "value num" }, value),
        note ? el("div", { class: `note ${tone || ""}` }, note) : null,
      ),
    ),
  );
}

function renderRankedList(rows, { onSelect, emptyText = "No data in this period." } = {}) {
  if (!rows || rows.length === 0) return el("div", { class: "empty" }, emptyText);
  const scaleByUsd = rows.every((r) => r.reportedUsd !== null);
  const maxVal = Math.max(...rows.map((r) => (scaleByUsd ? r.reportedUsd : r.weightedTokens)), 1e-9);
  return el(
    "div",
    { class: "ranked" },
    rows.map((row) => {
      const val = scaleByUsd ? row.reportedUsd : row.weightedTokens;
      const pct = Math.max(2, Math.round((val / maxVal) * 100));
      const attrs = onSelect
        ? { class: "ranked-row clickable", tabindex: "0", onclick: () => onSelect(row), onkeydown: (e) => e.key === "Enter" && onSelect(row) }
        : { class: "ranked-row" };
      const primary = row.reportedUsd !== null ? fmtApiUsd(row.reportedUsd, row.usdSource) : fmtTokens(row.weightedTokens);
      const secondary = row.reportedUsd !== null ? `${fmtTokens(row.weightedTokens)} w-tok` : `${row.sharePercent}% share`;
      return el(
        "div",
        attrs,
        el(
          "div",
          { class: "ranked-name" },
          el("span", { class: "txt" }, row.label),
          row.sublabel ? el("span", { class: "pill" }, row.sublabel) : null,
          row.keepCacheWarm ? el("span", { class: "pill accent" }, "warm") : null,
          row.freeModel ? el("span", { class: "pill ok" }, "free") : null,
        ),
        el("div", { class: "num", style: "font-weight:600" }, primary),
        el("div", { class: "ranked-track" }, el("i", { style: `width:${pct}%` })),
        el(
          "div",
          { class: "ranked-detail" },
          el("span", {}, `${fmtInt(row.turns)} turns · ${fmtInt(row.toolCalls)} tools${row.cacheHitPercent !== null ? ` · ${row.cacheHitPercent}% cache` : ""}`),
          el("span", {}, secondary),
        ),
      );
    }),
  );
}

function renderDailyChart(daily, hasUsd) {
  const wrap = el("div", { class: "chart-wrap" });
  const tip = el("div", { class: "tooltip" });
  if (dailyMetric === "usd" && !hasUsd) dailyMetric = "weighted";

  const metricOf = (d) => (dailyMetric === "usd" ? d.reportedUsd : dailyMetric === "turns" ? d.turns : d.weightedTokens);
  const fmtMetric = (v) => (dailyMetric === "usd" ? fmtUsd(v) : dailyMetric === "turns" ? `${fmtInt(v)} turns` : `${fmtTokens(v)} w-tok`);

  const maxVal = Math.max(...daily.map(metricOf), 1);
  const W = 720;
  const H = 156;
  const padL = 54;
  const padR = 12;
  const padT = 12;
  const padB = 26;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;
  const step = innerW / Math.max(daily.length, 1);
  const barW = Math.max(6, Math.min(28, step * 0.68));

  const chartSvg = svg("svg", { viewBox: `0 0 ${W} ${H}`, height: String(H) });
  // Gridlines
  for (const frac of [0, 0.5, 1]) {
    const y = padT + innerH * (1 - frac);
    chartSvg.append(svg("line", { x1: padL, x2: W - padR, y1: y, y2: y, class: frac === 0 ? "baseline" : "gridline" }));
    const labelVal = dailyMetric === "usd" ? fmtUsd(maxVal * frac) : dailyMetric === "turns" ? fmtInt(maxVal * frac) : fmtTokens(maxVal * frac);
    chartSvg.append(svg("text", { x: padL - 8, y: y + 4, "text-anchor": "end" }, labelVal));
  }

  const labelEvery = daily.length > 18 ? 4 : daily.length > 9 ? 2 : 1;
  daily.forEach((d, idx) => {
    const val = metricOf(d);
    const barH = val > 0 ? Math.max(2, (val / maxVal) * innerH) : 0;
    const x = padL + idx * step + (step - barW) / 2;
    const y = padT + innerH - barH;
    const g = svg("g", { tabindex: "0" });
    if (barH > 0) g.append(svg("rect", { x, y, width: barW, height: barH, rx: 3, class: "bar" }));
    g.append(svg("rect", { x: padL + idx * step, y: padT, width: step, height: innerH, fill: "transparent" }));
    if (idx % labelEvery === 0 || idx === daily.length - 1) {
      chartSvg.append(svg("text", { x: padL + idx * step + step / 2, y: H - 6, "text-anchor": "middle" }, d.label));
    }
    const showTip = (ev) => {
      tip.textContent = "";
      tip.append(
        el("div", { class: "muted", style: "margin-bottom:4px" }, d.date),
        el("div", { style: "font-weight:600;margin-bottom:4px" }, fmtMetric(val)),
        el("div", {}, `${fmtInt(d.turns)} turns · ${fmtInt(d.toolCalls)} tool calls`),
        el("div", { class: "muted" }, `${fmtTokens(d.weightedTokens)} w-tok${d.reportedUsd > 0 ? ` · ${fmtUsd(d.reportedUsd)}` : ""}${d.cacheHitPercent !== null ? ` · ${d.cacheHitPercent}% cache` : ""}`),
      );
      tip.style.display = "block";
      const rect = wrap.getBoundingClientRect();
      const left = ev ? ev.clientX - rect.left + 12 : Math.min(rect.width - 190, x);
      tip.style.left = `${Math.max(4, Math.min(rect.width - 210, left))}px`;
      tip.style.top = "6px";
    };
    g.addEventListener("mouseenter", showTip);
    g.addEventListener("mousemove", showTip);
    g.addEventListener("focus", () => showTip(null));
    g.addEventListener("mouseleave", () => (tip.style.display = "none"));
    g.addEventListener("blur", () => (tip.style.display = "none"));
    chartSvg.append(g);
  });

  wrap.append(chartSvg, tip);
  return wrap;
}

function renderSparkline(samples, warn) {
  if (!samples || samples.length < 2) return null;
  const W = 96;
  const H = 24;
  const minT = samples[0].at;
  const spanT = Math.max(1, samples[samples.length - 1].at - minT);
  const points = samples
    .map((s) => {
      const x = 2 + ((s.at - minT) / spanT) * (W - 4);
      const y = H - 2 - (Math.min(100, Math.max(0, s.usedPercent)) / 100) * (H - 4);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  const color = warn ? "var(--mirador-danger)" : "var(--mirador-accent)";
  return svg(
    "svg",
    { class: "spark", viewBox: `0 0 ${W} ${H}` },
    svg("polyline", { points, fill: "none", stroke: color, "stroke-width": "1.8", "stroke-linejoin": "round", "stroke-linecap": "round" }),
  );
}

function renderPlanLimitsSection(planLimits) {
  if (!planLimits || planLimits.length === 0) return null;
  return el(
    "section",
    { class: "section" },
    el("div", { class: "section-head" }, el("h2", {}, "Plan limits & burn pace"), el("span", { class: "muted" }, "Projected from recorded quota samples")),
    el(
      "div",
      { class: "pace-grid" },
      planLimits.map((card) =>
        el(
          "div",
          { class: "card pace-card" },
          el(
            "div",
            { class: "pace-row" },
            el("div", { style: "display:flex;align-items:center;gap:8px;font-weight:600" }, el("span", { class: "agent" }, agentMark(card.agent)), card.profileName),
            el("span", { class: "pill" }, card.agent),
          ),
          card.windows.map((w) => {
            const label = `${w.group ? `${w.group} · ` : ""}${w.window === "five-hour" ? "5-hour" : "Weekly"}`;
            const pct = Math.round(w.usedPercent);
            const lvl = w.willHitBeforeReset ? "danger" : levelClass(pct);
            const rateTxt = w.percentPerHour !== null ? fmtPaceRate(w.percentPerHour) : "steady";
            const resetTxt = w.msToReset !== null ? `resets in ${fmtDuration(w.msToReset)}` : "";
            const forecastTxt = w.willHitBeforeReset
              ? `Hits 100% in ~${fmtDuration(w.msToLimit)} (${fmtDuration(Math.max(0, (w.msToReset ?? 0) - (w.msToLimit ?? 0)))} early)`
              : w.percentPerHour !== null
                ? `Pace ${rateTxt} · within limit`
                : "Collecting samples for pace";
            return el(
              "div",
              { class: "pace-win" },
              el(
                "div",
                { class: "pace-row" },
                el("div", {}, el("strong", {}, label), " ", el("span", { class: "num" }, `${pct}%`)),
                renderSparkline(w.samples, w.willHitBeforeReset),
              ),
              el("div", { class: `meter ${lvl}` }, el("i", { style: `width:${Math.min(100, pct)}%` })),
              el(
                "div",
                { class: "pace-row", style: "font-size:0.86em" },
                el("span", { class: w.willHitBeforeReset ? "pill danger" : "muted" }, forecastTxt),
                resetTxt ? el("span", { class: "muted num" }, resetTxt) : null,
              ),
            );
          }),
          card.topConversations.length > 0
            ? el(
                "div",
                { style: "display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:0.86em" },
                el("span", { class: "muted" }, "Driven by:"),
                card.topConversations.map((c) =>
                  el("button", { class: "link", onclick: () => send({ type: "open-conversation", conversationId: c.id }) }, c.title),
                ),
              )
            : null,
        ),
      ),
    ),
  );
}

function renderOverview(state) {
  const { totals } = state;
  const primarySpend = totals.reportedUsd !== null ? fmtApiUsd(totals.reportedUsd, totals.usdSource) : fmtTokens(totals.weightedTokens);
  const period = periodLabel(state.period);
  const spendLabel =
    totals.usdSource === "reported"
      ? `Reported spend (${period})`
      : totals.usdSource === "estimated"
        ? `Est. API value (${period})`
        : totals.usdSource === "mixed"
          ? `API value (${period})`
          : `Weighted tokens (${period})`;
  const spendNote =
    totals.usdSource === "reported"
      ? `${fmtTokens(totals.weightedTokens)} price-weighted tokens`
      : totals.usdSource === "estimated"
        ? `${fmtTokens(totals.weightedTokens)} w-tok · estimated at API rates`
        : totals.usdSource === "mixed"
          ? `${fmtTokens(totals.weightedTokens)} w-tok · reported + est. API rates`
          : "Price-weighted across all profiles";

  const nodes = [];
  nodes.push(
    renderTiles([
      { label: spendLabel, value: primarySpend, note: spendNote },
      { label: "Activity", value: `${fmtInt(totals.turns)} turns`, note: `${fmtInt(totals.toolCalls)} tool calls · ${fmtInt(totals.conversations)} chats` },
      {
        label: "Cache hit rate",
        value: totals.cacheHitPercent !== null ? `${totals.cacheHitPercent}%` : "—",
        note: `${fmtTokens(totals.cachedReadTokens)} read · ${fmtTokens(totals.cachedWriteTokens)} write · ${fmtTokens(totals.inputTokens)} uncached`,
      },
      {
        label: "Worth a look",
        value: totals.alertsCount > 0 ? `${totals.alertsCount}` : "All clear",
        note: totals.alertsCount > 0 ? "Actionable findings across profiles" : "No high-impact waste detected",
        tone: totals.alertsCount > 0 ? "warn" : "ok",
      },
    ]),
  );

  // Worth a look cards
  if (state.worthALook.length > 0) {
    nodes.push(
      el(
        "section",
        { class: "section" },
        el("div", { class: "section-head" }, el("h2", {}, "Worth a look"), el("span", { class: "muted" }, "Calibrated on your profiles and real compactions")),
        el(
          "div",
          { class: "alert-grid" },
          state.worthALook.map((item) =>
            el(
              "div",
              { class: `alert-card ${item.finding.severity}` },
              el(
                "div",
                { class: "alert-top" },
                el("span", { class: "alert-title" }, item.finding.title),
                el("span", { class: "pill" }, item.profileName),
              ),
              el("p", { class: "alert-body" }, item.finding.report),
              item.conversationId
                ? el(
                    "div",
                    { class: "alert-foot" },
                    el("span", {}, item.conversationTitle || item.conversationId),
                    el("button", { class: "link", onclick: () => send({ type: "open-conversation", conversationId: item.conversationId }) }, "Inspect →"),
                  )
                : null,
            ),
          ),
        ),
      ),
    );
  }

  // Plan limits & pace
  const paceSection = renderPlanLimitsSection(state.planLimits);
  if (paceSection) nodes.push(paceSection);

  // Daily chart
  const hasUsd = state.daily.some((d) => d.reportedUsd > 0);
  const dailyHead = el(
    "div",
    { class: "section-head" },
    el("h2", {}, `Daily activity (${period})`),
    el(
      "div",
      { class: "seg small" },
      [
        ["weighted", "Weighted tokens"],
        ...(hasUsd ? [["usd", totals.usdSource === "reported" ? "Reported USD" : "API USD"]] : []),
        ["turns", "Turns"],
      ].map(([key, label]) =>
        el(
          "button",
          {
            "aria-pressed": String(dailyMetric === key),
            onclick: () => {
              dailyMetric = key;
              renderWindow(state);
            },
          },
          label,
        ),
      ),
    ),
  );
  nodes.push(el("section", { class: "section card" }, dailyHead, renderDailyChart(state.daily, hasUsd)));

  // Breakdowns
  nodes.push(
    el(
      "div",
      { class: "split" },
      el(
        "div",
        { class: "card section" },
        el("h2", {}, "By profile"),
        renderRankedList(state.byProfile, {
          onSelect: (row) => send({ type: "filter", profile: state.profileFilter === row.key ? "all" : row.key }),
        }),
      ),
      el(
        "div",
        { class: "card section" },
        el("h2", {}, "By workspace"),
        renderRankedList(state.byWorkspace, {
          onSelect: (row) => send({ type: "filter", workspace: state.workspaceFilter === row.key ? "all" : row.key }),
        }),
      ),
    ),
  );

  nodes.push(
    el(
      "div",
      { class: "split" },
      el("div", { class: "card section" }, el("h2", {}, "By model"), renderRankedList(state.byModel)),
      el("div", { class: "card section" }, el("h2", {}, "By conversation kind"), renderRankedList(state.byKind)),
    ),
  );

  // Conversations table
  nodes.push(
    el(
      "section",
      { class: "section card" },
      el(
        "div",
        { class: "section-head" },
        el("h2", {}, "Top conversations"),
        el("span", { class: "muted" }, "Click any conversation to inspect context growth, tool bloat, cache and cost"),
      ),
      state.conversations.length === 0
        ? el("div", { class: "empty" }, "No conversations with recorded turns in this period.")
        : el(
            "div",
            { class: "table-wrap" },
            el(
              "table",
              {},
              el(
                "thead",
                {},
                el(
                  "tr",
                  {},
                  el("th", {}, "Conversation"),
                  el("th", { class: "r" }, "Turns"),
                  el("th", {}, "Context"),
                  el("th", { class: "r" }, "Cache"),
                  el("th", { class: "r" }, "Cost / tokens"),
                  el("th", { class: "r" }, "Last active"),
                ),
              ),
              el(
                "tbody",
                {},
                state.conversations.map((c) => {
                  const ctxCell =
                    c.contextUsed !== null && c.contextSize !== null
                      ? el(
                          "div",
                          { class: "mini-meter" },
                          el("div", { class: `meter ${levelClass(c.contextPercent ?? 0)}` }, el("i", { style: `width:${Math.min(100, c.contextPercent ?? 0)}%` })),
                          el("span", { class: "num muted" }, fmtTokens(c.contextUsed)),
                        )
                      : el("span", { class: "faint" }, "—");
                  return el(
                    "tr",
                    {
                      class: "opens",
                      tabindex: "0",
                      onclick: () => send({ type: "open-conversation", conversationId: c.id }),
                      onkeydown: (e) => e.key === "Enter" && send({ type: "open-conversation", conversationId: c.id }),
                    },
                    el(
                      "td",
                      {},
                      el(
                        "div",
                        { class: "convo" },
                        el("span", { class: "agent" }, agentMark(c.agent)),
                        el(
                          "div",
                          { class: "convo-text" },
                          el("div", { class: "convo-title" }, c.title),
                          el(
                            "div",
                            { class: "convo-meta" },
                            el("span", {}, `${c.profileName} · ${c.workspaceName}`),
                            c.kind !== "normal" ? el("span", { class: "pill" }, c.kind) : null,
                            c.heavyFinding ? el("span", { class: "pill warn" }, "Heavy context") : null,
                          ),
                        ),
                      ),
                    ),
                    el("td", { class: "r num" }, `${c.turns}`),
                    el("td", {}, ctxCell),
                    el("td", { class: "r num" }, c.cacheHitPercent !== null ? `${c.cacheHitPercent}%` : "—"),
                    el(
                      "td",
                      { class: "r num" },
                      el("div", { style: "font-weight:600" }, c.reportedUsd !== null ? fmtApiUsd(c.reportedUsd, c.usdSource) : fmtTokens(c.weightedTokens)),
                      c.reportedUsd !== null ? el("div", { class: "muted", style: "font-size:0.84em" }, `${fmtTokens(c.weightedTokens)} w`) : null,
                    ),
                    el("td", { class: "r num muted" }, fmtAgo(c.lastActivityAt)),
                  );
                }),
              ),
            ),
          ),
    ),
  );

  return nodes;
}

function deltaLabel(cur, prev, suffix = "") {
  if (cur === null || cur === undefined || prev === null || prev === undefined) return "";
  const diff = cur - prev;
  if (Math.abs(diff) < 0.05) return " (same)";
  return ` (${diff > 0 ? "+" : ""}${Math.round(diff * 10) / 10}${suffix} vs prior)`;
}

function renderInsights(state) {
  const { stats } = state;
  const comparedPeriod = state.compareStats ? stats.report?.previousPeriod : null;
  const nodes = [];
  nodes.push(
    el(
      "div",
      { class: "topbar" },
      el("div", { class: "muted" }, "Operational stats from Mirador's usage_stats engine: tool health, errors, permissions, latency and model speed."),
      el(
        "div",
        { class: "topbar-right", style: "font-size:0.92em" },
        el(
          "label",
          { style: "display:inline-flex;align-items:center;gap:6px;cursor:pointer" },
          el("input", {
            type: "checkbox",
            checked: state.compareStats || undefined,
            onchange: (e) => send({ type: "compare", compare: Boolean(e.target.checked) }),
          }),
          "Compare with previous period",
        ),
        comparedPeriod && el("span", { class: "muted compared-period" }, `vs ${comparedPeriod.from} – ${comparedPeriod.to}`),
      ),
    ),
  );

  if (stats.error) {
    nodes.push(el("div", { class: "problem" }, stats.error));
    return nodes;
  }
  if (!stats.report) {
    nodes.push(el("div", { class: "empty" }, stats.loading ? "Scanning Mirador's event log in background worker…" : "Waiting for usage_stats…"));
    return nodes;
  }

  const r = stats.report;
  const prev = r.previousPeriod?.totals ?? null;
  const t = r.totals;

  nodes.push(
    renderTiles([
      {
        label: "Turns & chats",
        value: `${fmtInt(t.turns)} turns`,
        note: `${fmtInt(t.conversations)} conversations${prev ? deltaLabel(t.turns, prev.turns) : ""}`,
      },
      {
        label: "Tool success",
        value: t.successPercent !== null ? `${t.successPercent}%` : "—",
        note: `${fmtInt(t.toolCalls)} calls · ${fmtInt(t.failedCalls)} failed${prev ? deltaLabel(t.successPercent, prev.successPercent, "pp") : ""}`,
        tone: t.successPercent !== null && t.successPercent < 90 ? "warn" : "ok",
      },
      {
        label: "Permissions",
        value: fmtInt(t.permissionPrompts),
        note: `${fmtInt(r.permissions.allowedOnce)} once · ${fmtInt(r.permissions.allowedAlways)} always · ${fmtInt(r.permissions.rejected)} rejected`,
      },
      {
        label: "Output speed",
        value: t.outputTokensPerSecond !== null ? `${t.outputTokensPerSecond} tok/s` : "—",
        note: `Median turn ${fmtSec(t.medianTurnSeconds)} · reply ${fmtSec(t.medianReplySeconds)}`,
      },
    ]),
  );

  // Findings from usage_stats
  if (r.findings && r.findings.length > 0) {
    nodes.push(
      el(
        "section",
        { class: "section" },
        el("h2", {}, "Findings"),
        el(
          "div",
          { class: "alert-grid" },
          r.findings.map((f) => {
            const sev = f.kind === "turn-errors" || f.kind === "failing-tool" || f.kind === "got-worse" ? "warn" : "info";
            return el(
              "div",
              { class: `alert-card ${sev}` },
              el(
                "div",
                { class: "alert-top" },
                el("span", { class: "alert-title" }, f.tool ? `${f.kind.replace(/-/g, " ")} · ${f.tool}` : f.kind.replace(/-/g, " ")),
                f.profile ? el("span", { class: "pill" }, f.profile) : null,
              ),
              el("p", { class: "alert-body" }, f.seen),
              el("p", { style: "font-size:0.88em" }, f.suggestion),
            );
          }),
        ),
      ),
    );
  }

  // Tools health table + click drill-down
  const toolDrawer = stats.selectedTool
    ? el(
        "div",
        { class: "tool-drawer" },
        el(
          "div",
          { class: "section-head" },
          el("h3", {}, `Tool detail: ${stats.selectedTool}`),
          el("button", { class: "link", onclick: () => send({ type: "select-tool", tool: null }) }, "Close"),
        ),
        stats.toolError
          ? el("div", { class: "problem" }, stats.toolError)
          : stats.toolLoading || !stats.toolReport
            ? el("div", { class: "muted" }, "Loading slowest calls and failure examples…")
            : renderToolDetail(stats.toolReport.tool),
      )
    : null;

  nodes.push(
    el(
      "section",
      { class: "section card" },
      el("div", { class: "section-head" }, el("h2", {}, "Tools health"), el("span", { class: "muted" }, "Click a tool to inspect failure examples and slowest calls")),
      !r.tools || r.tools.length === 0
        ? el("div", { class: "empty" }, "No tool calls in this period.")
        : el(
            "div",
            { class: "table-wrap" },
            el(
              "table",
              {},
              el(
                "thead",
                {},
                el(
                  "tr",
                  {},
                  el("th", {}, "Tool"),
                  el("th", {}, "Source"),
                  el("th", { class: "r" }, "Calls"),
                  el("th", { class: "r" }, "Success"),
                  el("th", { class: "r" }, "Median"),
                  el("th", { class: "r" }, "p90"),
                  el("th", {}, "Top failure"),
                ),
              ),
              el(
                "tbody",
                {},
                r.tools.slice(0, 20).map((tool) =>
                  el(
                    "tr",
                    {
                      class: "opens",
                      onclick: () => send({ type: "select-tool", tool: stats.selectedTool === tool.tool ? null : tool.tool }),
                    },
                    el("td", { style: "font-weight:500" }, tool.tool),
                    el("td", { class: "muted" }, tool.source),
                    el("td", { class: "r num" }, fmtInt(tool.calls)),
                    el(
                      "td",
                      { class: "r num" },
                      tool.successPercent !== null
                        ? el("span", { class: tool.successPercent < 90 ? "pill warn" : "" }, `${tool.successPercent}%`)
                        : "—",
                    ),
                    el("td", { class: "r num muted" }, fmtSec(tool.medianSeconds)),
                    el("td", { class: "r num muted" }, fmtSec(tool.p90Seconds)),
                    el("td", { class: "muted", style: "max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" }, tool.failureReasons?.[0] ? `${tool.failureReasons[0].reason} (${tool.failureReasons[0].calls})` : "—"),
                  ),
                ),
              ),
            ),
          ),
      toolDrawer,
    ),
  );

  // Permissions & Response times
  nodes.push(
    el(
      "div",
      { class: "split" },
      el(
        "div",
        { class: "card section" },
        el("h2", {}, "Repeated permission prompts"),
        r.permissions.allowedOnceRepeatedly && r.permissions.allowedOnceRepeatedly.length > 0
          ? el(
              "div",
              { class: "table-wrap" },
              el(
                "table",
                {},
                el("thead", {}, el("tr", {}, el("th", {}, "Profile"), el("th", {}, "Tool / command"), el("th", { class: "r" }, "Times"))),
                el(
                  "tbody",
                  {},
                  r.permissions.allowedOnceRepeatedly.map((p) =>
                    el("tr", {}, el("td", {}, p.profile), el("td", {}, p.command ? `${p.tool}: ${p.command}` : p.tool), el("td", { class: "r num" }, `${p.times}×`)),
                  ),
                ),
              ),
            )
          : el("div", { class: "empty" }, "No tool was allowed once repeatedly (3+ times)."),
      ),
      el(
        "div",
        { class: "card section" },
        el("h2", {}, "Response times & models"),
        el(
          "div",
          { style: "display:grid;gap:6px;font-size:0.92em" },
          el("div", {}, "After turns: ", el("strong", {}, `${fmtInt(r.responses.afterTurns.replies)} replies`), ` · median ${fmtSec(r.responses.afterTurns.medianSeconds)} · p90 ${fmtSec(r.responses.afterTurns.p90Seconds)} · ${fmtInt(r.responses.afterTurns.cameBackLater)} came back later`),
          el("div", {}, "To questions: ", el("strong", {}, `${fmtInt(r.responses.toQuestions.answered)}/${fmtInt(r.responses.toQuestions.asked)}`), ` answered · median ${fmtSec(r.responses.toQuestions.medianSeconds)} · p90 ${fmtSec(r.responses.toQuestions.p90Seconds)}`),
        ),
        r.models && r.models.length > 0
          ? el(
              "div",
              { class: "table-wrap", style: "margin-top:6px" },
              el(
                "table",
                {},
                el("thead", {}, el("tr", {}, el("th", {}, "Model"), el("th", { class: "r" }, "Turns"), el("th", { class: "r" }, "Cache"), el("th", { class: "r" }, "Speed"))),
                el(
                  "tbody",
                  {},
                  r.models.slice(0, 8).map((m) =>
                    el(
                      "tr",
                      {},
                      el("td", { style: "font-weight:500" }, m.model),
                      el("td", { class: "r num" }, fmtInt(m.turns)),
                      el("td", { class: "r num" }, m.cacheHitPercent !== null ? `${m.cacheHitPercent}%` : "—"),
                      el("td", { class: "r num" }, m.outputTokensPerSecond !== null ? `${m.outputTokensPerSecond} tok/s` : "—"),
                    ),
                  ),
                ),
              ),
            )
          : null,
      ),
    ),
  );

  return nodes;
}

function renderToolDetail(detail) {
  if (!detail) return el("div", { class: "empty" }, "No detail available.");
  return el(
    "div",
    { class: "split" },
    el(
      "div",
      { class: "section" },
      el("h3", {}, "Slowest calls"),
      detail.slowestCalls && detail.slowestCalls.length > 0
        ? detail.slowestCalls.slice(0, 5).map((c) =>
            el("div", { class: "example-box" }, el("div", { style: "display:flex;justify-content:space-between;gap:8px" }, el("strong", {}, fmtSec(c.seconds)), el("span", { class: "muted" }, c.at)), el("div", { class: "code-inline" }, c.input || "(no input)")),
          )
        : el("div", { class: "muted" }, "None recorded."),
    ),
    el(
      "div",
      { class: "section" },
      el("h3", {}, "Failure examples"),
      detail.failureExamples && detail.failureExamples.length > 0
        ? detail.failureExamples.slice(0, 5).map((f) =>
            el("div", { class: "example-box" }, el("div", { class: "muted" }, f.at), el("div", { class: "code-inline" }, f.input || "(no input)"), el("div", { style: "color:var(--mirador-danger)" }, f.result)),
          )
        : el("div", { class: "muted" }, "No failures recorded."),
    ),
  );
}

function renderContextChart(turns) {
  const withCtx = turns.filter((t) => t.contextUsed !== null);
  if (withCtx.length === 0) return el("div", { class: "empty" }, "This agent didn't report context size for these turns.");

  const wrap = el("div", { class: "chart-wrap" });
  const tip = el("div", { class: "tooltip" });
  const W = 720;
  const H = 165;
  const padL = 54;
  const padR = 16;
  const padT = 14;
  const padB = 26;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;
  const maxCtx = Math.max(...withCtx.map((t) => t.contextUsed), 100_000);

  const chartSvg = svg("svg", { viewBox: `0 0 ${W} ${H}`, height: String(H) });
  for (const frac of [0, 0.5, 1]) {
    const y = padT + innerH * (1 - frac);
    chartSvg.append(svg("line", { x1: padL, x2: W - padR, y1: y, y2: y, class: frac === 0 ? "baseline" : "gridline" }));
    chartSvg.append(svg("text", { x: padL - 8, y: y + 4, "text-anchor": "end" }, fmtTokens(maxCtx * frac)));
  }

  const xOf = (idx) => (withCtx.length === 1 ? padL + innerW / 2 : padL + (idx / (withCtx.length - 1)) * innerW);
  const yOf = (val) => padT + innerH - (val / maxCtx) * innerH;

  const pts = withCtx.map((t, i) => [xOf(i), yOf(t.contextUsed)]);
  if (pts.length >= 2) {
    const areaD = `M ${pts[0][0]},${padT + innerH} ` + pts.map(([x, y]) => `L ${x.toFixed(1)},${y.toFixed(1)}`).join(" ") + ` L ${pts[pts.length - 1][0]},${padT + innerH} Z`;
    const lineD = pts.map(([x, y], i) => `${i === 0 ? "M" : "L"} ${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
    chartSvg.append(svg("path", { d: areaD, fill: "var(--wash)" }));
    chartSvg.append(svg("path", { d: lineD, fill: "none", stroke: "var(--mirador-accent)", "stroke-width": "2", "stroke-linejoin": "round" }));
  }

  withCtx.forEach((t, i) => {
    const [x, y] = pts[i];
    if (t.compacted) {
      chartSvg.append(svg("line", { x1: x, x2: x, y1: padT, y2: padT + innerH, stroke: "var(--mirador-ok)", "stroke-width": "1.2", "stroke-dasharray": "3 3" }));
    }
    const afterBreak = t.gapBeforeMs !== null && t.gapBeforeMs >= 5 * 60_000;
    const dotColor = t.compacted ? "var(--mirador-ok)" : afterBreak ? "var(--mirador-warn)" : "var(--mirador-accent)";
    const dot = svg("circle", { cx: x, cy: y, r: t.compacted || afterBreak ? "4.5" : "3.2", fill: dotColor, stroke: "var(--mirador-panel)", "stroke-width": "1.5" });
    const hit = svg("circle", { cx: x, cy: y, r: "11", fill: "transparent", style: "cursor:pointer" });
    const show = (ev) => {
      tip.textContent = "";
      tip.append(
        el("div", { style: "font-weight:600" }, `Turn #${t.index} · ${fmtTokens(t.contextUsed)} tokens`),
        t.promptPreview ? el("div", { class: "muted", style: "margin:2px 0 4px" }, t.promptPreview) : null,
        el("div", {}, `${t.cacheHitPercent !== null ? `${t.cacheHitPercent}% cache` : "no cache"} · ${fmtInt(t.toolCalls)} tools${t.costUsd !== null ? ` · ${fmtUsd(t.costUsd)}` : ""}`),
        t.compacted ? el("div", { style: "color:var(--mirador-ok)" }, "Context compacted") : null,
        afterBreak ? el("div", { style: "color:var(--mirador-warn)" }, `After ${fmtDuration(t.gapBeforeMs)} break`) : null,
      );
      tip.style.display = "block";
      const rect = wrap.getBoundingClientRect();
      const left = ev ? ev.clientX - rect.left + 12 : x;
      tip.style.left = `${Math.max(4, Math.min(rect.width - 230, left))}px`;
      tip.style.top = "6px";
    };
    hit.addEventListener("mouseenter", show);
    hit.addEventListener("mousemove", show);
    hit.addEventListener("mouseleave", () => (tip.style.display = "none"));
    chartSvg.append(dot, hit);

    if (i === 0 || i === withCtx.length - 1 || (withCtx.length > 6 && i === Math.floor(withCtx.length / 2))) {
      chartSvg.append(svg("text", { x, y: H - 6, "text-anchor": "middle" }, `T${t.index}`));
    }
  });

  wrap.append(chartSvg, tip);
  return wrap;
}

function renderConversationDrilldown(data, { inWindow = false } = {}) {
  const { totals } = data;
  const spendVal =
    totals.realSpendUsd !== null
      ? fmtUsd(totals.realSpendUsd)
      : totals.reportedUsd !== null
        ? fmtApiUsd(totals.reportedUsd, totals.usdSource)
        : fmtTokens(totals.weightedTokens);
  const spendNote =
    totals.realSpendSource === "gateway"
      ? `Gateway spend · ${fmtTokens(totals.weightedTokens)} w-tok`
      : totals.realSpendSource === "reported"
        ? `Agent estimate · ${fmtTokens(totals.weightedTokens)} w-tok`
        : totals.realSpendSource === "estimated"
          ? `Est. API value · ${fmtTokens(totals.weightedTokens)} w-tok`
          : totals.realSpendSource === "mixed"
            ? `Reported + est. API · ${fmtTokens(totals.weightedTokens)} w-tok`
            : "Price-weighted tokens";
  const ctxPct = totals.contextUsed !== null && totals.contextSize ? Math.round((totals.contextUsed / totals.contextSize) * 100) : null;

  const nodes = [];

  // Header
  nodes.push(
    el(
      "div",
      { class: "topbar" },
      el(
        "div",
        { style: "display:grid;gap:4px" },
        inWindow ? el("button", { class: "back", onclick: () => send({ type: "back" }) }, "← Back to overview") : null,
        el(
          "div",
          { style: "display:flex;align-items:center;gap:8px;flex-wrap:wrap" },
          el("span", { class: "agent" }, agentMark(data.agent)),
          el("h1", {}, data.title),
          data.kind !== "normal" ? el("span", { class: "pill" }, data.kind) : null,
          data.keepCacheWarm ? el("span", { class: "pill accent" }, "keep warm") : null,
          data.freeModel ? el("span", { class: "pill ok" }, "free") : null,
        ),
        el("div", { class: "muted" }, `${data.profileName || data.agent} · ${data.workspaceName} · Updated ${fmtTime(data.generatedAt)}`),
      ),
      el(
        "div",
        { class: "topbar-right" },
        !inWindow && data.canCompact
          ? el("button", { class: "primary", onclick: () => send({ type: "compact" }) }, "Compact now")
          : null,
        el("button", { onclick: () => send({ type: "refresh" }) }, "Refresh"),
      ),
    ),
  );

  // Active findings
  if (data.findings && data.findings.length > 0) {
    nodes.push(
      el(
        "div",
        { class: "alert-grid" },
        data.findings.map((f) =>
          el(
            "div",
            { class: `alert-card ${f.severity}` },
            el("div", { class: "alert-title" }, f.title),
            el("p", { class: "alert-body" }, f.report),
          ),
        ),
      ),
    );
  }

  // Summary tiles
  nodes.push(
    renderTiles([
      { label: "Spend", value: spendVal, note: spendNote },
      {
        label: "Context",
        value: totals.contextUsed !== null ? `${fmtTokens(totals.contextUsed)}${ctxPct !== null ? ` (${ctxPct}%)` : ""}` : "—",
        note: `${totals.contextSize ? `of ${fmtTokens(totals.contextSize)} window · ` : ""}${totals.compactions} compaction${totals.compactions === 1 ? "" : "s"}`,
        tone: ctxPct !== null && ctxPct >= 75 ? "warn" : "",
      },
      {
        label: "Cache hit rate",
        value: totals.cacheHitPercent !== null ? `${totals.cacheHitPercent}%` : "—",
        note: `${fmtTokens(totals.cachedReadTokens)} read · ${fmtTokens(totals.cachedWriteTokens)} write · ${fmtTokens(totals.inputTokens)} in`,
      },
      {
        label: "Activity",
        value: `${fmtInt(totals.turns)} turns`,
        note: `${fmtInt(totals.toolCalls)} tool calls${data.subagents.count > 0 ? ` · ${data.subagents.count} subagents` : ""}`,
      },
    ]),
  );

  // Context growth chart
  nodes.push(
    el(
      "section",
      { class: "section card" },
      el(
        "div",
        { class: "section-head" },
        el("h2", {}, "Context growth across turns"),
        el(
          "div",
          { class: "legend" },
          el("span", {}, el("i", { class: "swatch", style: "background:var(--mirador-accent)" }), "Turn"),
          el("span", {}, el("i", { class: "swatch", style: "background:var(--mirador-warn)" }), "After 5m+ break"),
          el("span", {}, el("i", { class: "swatch", style: "background:var(--mirador-ok)" }), "Compacted"),
        ),
      ),
      renderContextChart(data.turns),
    ),
  );

  // Split: Tool output bloaters + Cache / Keep-warm / Subagents
  const totalTok = Math.max(1, totals.cachedReadTokens + totals.cachedWriteTokens + totals.inputTokens + totals.outputTokens);
  const seg = (n) => `${Math.max(n > 0 ? 1 : 0, (n / totalTok) * 100)}%`;

  const cacheCard = el(
    "div",
    { class: "card section" },
    el("h2", {}, "Tokens, cache & keep-warm"),
    el(
      "div",
      { class: "segbar" },
      el("i", { style: `width:${seg(totals.cachedReadTokens)};background:var(--c1)` }),
      el("i", { style: `width:${seg(totals.cachedWriteTokens)};background:var(--c3)` }),
      el("i", { style: `width:${seg(totals.inputTokens)};background:var(--c4)` }),
      el("i", { style: `width:${seg(totals.outputTokens)};background:var(--c2)` }),
    ),
    el(
      "div",
      { class: "legend" },
      el("span", {}, el("i", { class: "swatch", style: "background:var(--c1)" }), `Cached read: ${fmtTokens(totals.cachedReadTokens)}`),
      el("span", {}, el("i", { class: "swatch", style: "background:var(--c3)" }), `Cache write: ${fmtTokens(totals.cachedWriteTokens)}`),
      el("span", {}, el("i", { class: "swatch", style: "background:var(--c4)" }), `Uncached in: ${fmtTokens(totals.inputTokens)}`),
      el("span", {}, el("i", { class: "swatch", style: "background:var(--c2)" }), `Output: ${fmtTokens(totals.outputTokens)}`),
    ),
    data.keepWarm
      ? el(
          "div",
          { style: "padding-top:10px;border-top:1px solid var(--mirador-border);font-size:0.92em" },
          el("strong", {}, "Keep-warm telemetry: "),
          `${fmtInt(data.keepWarm.pings)} keep-alive ping${data.keepWarm.pings === 1 ? "" : "s"} (${fmtTokens(data.keepWarm.pingWeightedTokens)} w-tok) alongside ${fmtInt(data.keepWarm.regularRequests)} model requests.`,
          data.keepWarm.cheapestPolicy ? ` Cheapest policy here: ${data.keepWarm.cheapestPolicy}.` : "",
        )
      : null,
    data.subagents.count > 0
      ? el(
          "div",
          { style: "padding-top:10px;border-top:1px solid var(--mirador-border);font-size:0.92em" },
          el("strong", {}, `Subagents (${data.subagents.count}): `),
          `${fmtTokens(data.subagents.weightedTokens)} w-tok (${fmtTokens(data.subagents.cachedReadTokens)} cached read, ${fmtTokens(data.subagents.outputTokens)} output).`,
        )
      : null,
  );

  const maxChars = Math.max(...(data.toolBloaters || []).map((b) => b.outputChars), 1);
  const bloatCard = el(
    "div",
    { class: "card section" },
    el("h2", {}, "Biggest tool-output bloaters"),
    !data.toolBloaters || data.toolBloaters.length === 0
      ? el("div", { class: "empty" }, "No tool output recorded for this conversation.")
      : el(
          "div",
          { class: "ranked" },
          data.toolBloaters.slice(0, 8).map((b) =>
            el(
              "div",
              { class: "ranked-row" },
              el("div", { class: "ranked-name" }, el("span", { class: "txt" }, b.tool), b.failed > 0 ? el("span", { class: "pill danger" }, `${b.failed} failed`) : null),
              el("div", { class: "num", style: "font-weight:600" }, fmtChars(b.outputChars)),
              el("div", { class: "ranked-track" }, el("i", { style: `width:${Math.max(2, Math.round((b.outputChars / maxChars) * 100))}%` })),
              el("div", { class: "ranked-detail" }, el("span", {}, `${fmtInt(b.calls)} calls · ${fmtDuration(b.durationMs)}`), el("span", {}, `${b.sharePercent}% of tool output`)),
            ),
          ),
        ),
  );

  nodes.push(el("div", { class: "split" }, bloatCard, cacheCard));

  // Turn-by-turn table
  nodes.push(
    el(
      "section",
      { class: "section card" },
      el("h2", {}, "Turn-by-turn breakdown"),
      data.turns.length === 0
        ? el("div", { class: "empty" }, "No completed turns yet.")
        : el(
            "div",
            { class: "table-wrap" },
            el(
              "table",
              {},
              el(
                "thead",
                {},
                el(
                  "tr",
                  {},
                  el("th", {}, "#"),
                  el("th", {}, "Prompt"),
                  el("th", {}, "Context"),
                  el("th", { class: "r" }, "Cache"),
                  el("th", {}, "Heaviest tools"),
                  el("th", { class: "r" }, "Cost / tokens"),
                ),
              ),
              el(
                "tbody",
                {},
                data.turns.slice().reverse().map((t) => {
                  const afterBreak = t.gapBeforeMs !== null && t.gapBeforeMs >= 5 * 60_000;
                  const toolsText = t.topTools
                    .slice(0, 2)
                    .map((tool) => `${tool.tool} (${fmtChars(tool.outputChars)})`)
                    .join(", ");
                  return el(
                    "tr",
                    {},
                    el("td", { class: "num muted" }, `#${t.index}`),
                    el(
                      "td",
                      {},
                      el("div", { class: "prompt-preview", title: t.promptPreview || "" }, t.promptPreview || "(no prompt text)"),
                      el(
                        "div",
                        { class: "convo-meta" },
                        t.model ? el("span", {}, t.model) : null,
                        t.durationMs !== null ? el("span", {}, fmtDuration(t.durationMs)) : null,
                        afterBreak ? el("span", { class: "pill warn" }, `after ${fmtDuration(t.gapBeforeMs)}`) : null,
                        t.compacted ? el("span", { class: "pill ok" }, "compacted") : null,
                      ),
                    ),
                    el("td", { class: "num" }, t.contextUsed !== null ? fmtTokens(t.contextUsed) : "—"),
                    el("td", { class: "r num" }, t.cacheHitPercent !== null ? `${t.cacheHitPercent}%` : "—"),
                    el("td", { class: "muted", style: "font-size:0.88em" }, toolsText || (t.toolCalls > 0 ? `${t.toolCalls} calls` : "—")),
                    el(
                      "td",
                      { class: "r num" },
                      el("div", { style: "font-weight:600" }, t.costUsd !== null ? fmtUsd(t.costUsd) : fmtTokens(t.weightedTokens)),
                      t.costUsd !== null ? el("div", { class: "muted", style: "font-size:0.84em" }, `${fmtTokens(t.weightedTokens)} w`) : null,
                    ),
                  );
                }),
              ),
            ),
          ),
    ),
  );

  return nodes;
}

let lastWindowSig = "";

function renderWindow(state, forceRender = false) {
  if (!state) {
    lastWindowSig = "";
    main.textContent = "";
    main.append(el("div", { class: "empty" }, "Loading usage data…"));
    return;
  }
  const { generatedAt: _ignore, ...rest } = state;
  const sig = `${dailyMetric}:${JSON.stringify(rest)}`;
  if (!forceRender && sig === lastWindowSig) return;
  lastWindowSig = sig;
  main.textContent = "";

  if (state.tab === "conversation") {
    if (state.conversation.error) {
      main.append(
        el("button", { class: "back", onclick: () => send({ type: "back" }) }, "← Back to overview"),
        el("div", { class: "problem" }, state.conversation.error),
      );
      return;
    }
    if (!state.conversation.detail) {
      main.append(
        el("button", { class: "back", onclick: () => send({ type: "back" }) }, "← Back to overview"),
        el("div", { class: "empty" }, "Loading conversation breakdown…"),
      );
      return;
    }
    main.append(...renderConversationDrilldown(state.conversation.detail, { inWindow: true }));
    return;
  }

  const busy = state.loadingRequests || (state.tab === "insights" && state.stats.loading);
  const topbar = el(
    "header",
    { class: "topbar" },
    el(
      "div",
      { class: "topbar-left" },
      el("h1", {}, "Usage"),
      el(
        "div",
        { class: "seg" },
        [
          ["overview", "Overview"],
          ["insights", "Insights"],
        ].map(([tabKey, label]) =>
          el("button", { "aria-pressed": String(state.tab === tabKey), onclick: () => send({ type: "tab", tab: tabKey }) }, label),
        ),
      ),
      el("span", { class: `status-dot ${busy ? "busy" : ""}` }, el("i"), busy ? "Updating…" : `Updated ${fmtTime(state.generatedAt)}`),
    ),
    el(
      "div",
      { class: "topbar-right" },
      el(
        "select",
        { "aria-label": "Workspace", onchange: (e) => send({ type: "filter", workspace: e.target.value }) },
        el("option", { value: "all", selected: state.workspaceFilter === "all" || undefined }, "All workspaces"),
        state.workspaces.map((w) => el("option", { value: w.id, selected: state.workspaceFilter === w.id || undefined }, w.name)),
      ),
      el(
        "select",
        { "aria-label": "Profile", onchange: (e) => send({ type: "filter", profile: e.target.value }) },
        el("option", { value: "all", selected: state.profileFilter === "all" || undefined }, "All profiles"),
        state.profiles.map((p) => el("option", { value: p.id, selected: state.profileFilter === p.id || undefined }, p.name)),
      ),
      el(
        "div",
        { class: "seg small" },
        PERIOD_BUTTONS.map(([p, text, title]) =>
          el("button", { "aria-pressed": String(state.period === p), title, onclick: () => send({ type: "period", period: p }) }, text),
        ),
      ),
      el("button", { onclick: () => send({ type: "refresh" }) }, "Refresh"),
    ),
  );

  const footer = el(
    "footer",
    { class: "note" },
    "Weighted tokens (w-tok) price cache reads at 0.1×, cache writes at 1.25×, and output by model price ratio so profiles stay comparable even without dollar pricing. Reported USD shows what agents or gateways report directly.",
  );

  main.append(topbar, ...(state.tab === "insights" ? renderInsights(state) : renderOverview(state)), footer);
}

if (mirador.place === "window") {
  mirador.onState((state) => renderWindow(state));
} else {
  mirador.onItem((item) => {
    main.textContent = "";
    if (!item || !item.data) {
      main.append(el("div", { class: "empty" }, "No usage inspection data."));
      return;
    }
    main.append(...renderConversationDrilldown(item.data, { inWindow: false }));
  });
}
