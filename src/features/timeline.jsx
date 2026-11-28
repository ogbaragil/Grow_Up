import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, ChevronDown, ChevronRight, Flag, Lock, X } from "lucide-react";
import { useScrollLock } from "../hooks/useScrollLock";
import { timelineModel, monthYear, yearRange, compoundHandoff, ageAt } from "../lib/projection";
import { money, shortMoney } from "../lib/money";
import { AppIcon } from "../components/AppIcon";

const GOLD = "#E6C277";
const shortDate = (d) => d.toLocaleDateString("en-AU", { month: "short", year: "numeric" });
const monthOnly = (d) => d.toLocaleDateString("en-AU", { month: "long" });

// ── Overview card ──────────────────────────────────────────────────────────
export function WealthTimelineBriefCard({ state, openTimeline, isPro = true, skipTitle = null }) {
  const { items } = useMemo(() => timelineModel(state), [state]);
  // When the goal card above already shows the next stop, point at the one after it.
  const next = (skipTitle && items[0]?.title === skipTitle ? items[1] : null) || items[0] || null;

  return (
    <section className="wealth-timeline-brief-card" onClick={openTimeline}>
      <div className="timeline-brief-copy">
        <p>Wealth Timeline{!isPro && <span className="pro-tag">PRO</span>}</p>
        <h2>{next ? next.title : "Build your path"}</h2>
        <span>{next ? `${monthYear(next.date)}${next.age != null ? ` · age ${next.age}` : ""}` : "Add your income and costs to see where you're headed."}</span>
      </div>

      <div className="timeline-brief-rail" aria-hidden="true">
        {items.slice(0, 4).map((item) => (
          <i key={item.id} className={item.kind === "goal" ? "wt-rail-goal" : "wt-rail-ms"} style={item.kind === "goal" ? { "--accent": item.accent } : undefined}>
            {item.kind === "goal" ? null : <Flag size={11} strokeWidth={2.6} />}
          </i>
        ))}
      </div>

      <button type="button" aria-label="Open Wealth Timeline"><ArrowRight size={18} aria-hidden="true" /></button>
    </section>
  );
}

// Measures a container's width (and keeps it current), so charts inside an
// animating sheet are drawn at their real width rather than mid-animation.
function useWidth() {
  const ref = useRef(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const read = () => setW(Math.round(el.getBoundingClientRect().width));
    read();
    const t = setTimeout(read, 260);
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(read) : null;
    ro?.observe(el);
    return () => { clearTimeout(t); ro?.disconnect(); };
  }, []);
  return [ref, w];
}

// ── The projected line, with goals and milestones placed on it ─────────────
function chartHorizon(plan) {
  if (plan.age != null && plan.retireAge > plan.age) return Math.max(120, Math.min(600, (plan.retireAge - plan.age) * 12));
  return 360;
}

function niceStep(max) {
  const raw = max / 3;
  const p = Math.pow(10, Math.floor(Math.log10(Math.max(1, raw))));
  return [1, 2, 2.5, 5, 10].map((k) => k * p).find((s) => s >= raw) || p * 10;
}

function TimelineChart({ model, showRange, onPick }) {
  const [ref, W] = useWidth();
  const { plan, paths, items, canProject } = model;
  const H = 196, padT = 22, padB = 38, padL = 6, padR = 10;
  const horizon = chartHorizon(plan);
  const shown = items.filter((it) => it.months <= horizon);
  const now = new Date();

  const geo = useMemo(() => {
    if (!W) return null;
    const baseEnd = paths.base[horizon];
    const ends = [baseEnd, showRange ? Math.min(paths.high[horizon], baseEnd * 1.35) : 0, ...shown.map((it) => paths.base[it.months])];
    const yMax = Math.max(1, ...ends) * 1.06;
    const yMin = Math.min(0, paths.base[0], showRange ? Math.min(...Array.from(paths.low.slice(0, horizon + 1))) : 0);
    const x = (m) => padL + (m / horizon) * (W - padL - padR);
    const y = (v) => padT + (1 - (v - yMin) / (yMax - yMin)) * (H - padT - padB);
    const step = Math.max(1, Math.round(horizon / 120));
    const pts = (path) => { const out = []; for (let m = 0; m <= horizon; m += step) out.push([x(m), y(path[m])]); if ((horizon % step) !== 0) out.push([x(horizon), y(path[horizon])]); return out; };
    const line = (p) => p.map(([a, b], i) => `${i ? "L" : "M"}${a.toFixed(1)},${b.toFixed(1)}`).join("");
    const base = pts(paths.base);
    const band = showRange ? (() => { const hi = pts(paths.high), lo = pts(paths.low).reverse(); return `${line(hi)}${lo.map(([a, b]) => `L${a.toFixed(1)},${b.toFixed(1)}`).join("")}Z`; })() : null;
    const area = `${line(base)}L${x(horizon).toFixed(1)},${(H - padB).toFixed(1)}L${x(0).toFixed(1)},${(H - padB).toFixed(1)}Z`;

    const years = horizon / 12;
    const yStep = years <= 12 ? 2 : years <= 26 ? 5 : 10;
    const ticks = [];
    for (let yr = now.getFullYear() + 1; yr <= now.getFullYear() + years; yr++) {
      if (yr % yStep) continue;
      const m = (yr - now.getFullYear()) * 12 - now.getMonth();
      if (m <= 6 || m > horizon - 4) continue;
      ticks.push({ yr, x: x(m), age: ageAt(plan, new Date(yr, 6, 1)) });
    }
    const gStep = niceStep(yMax);
    const grid = [];
    for (let v = gStep; v < yMax; v += gStep) grid.push({ v, y: y(v) });
    return { x, y, line: line(base), band, area, ticks, grid: grid.slice(0, 3) };
  }, [W, paths, horizon, showRange, shown.length]);

  if (!canProject) return null;
  const next = shown[0];
  return (
    <div className="wt-chart" ref={ref}>
      {geo && canProject && (
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img"
          aria-label={`Projected net worth from ${shortMoney(plan.net)} today${next ? `, reaching ${next.title} in ${monthYear(next.date)}` : ""}.`}>
          <defs>
            <linearGradient id="wtFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#6FD39C" stopOpacity=".26" />
              <stop offset="100%" stopColor="#6FD39C" stopOpacity="0" />
            </linearGradient>
          </defs>
          {geo.grid.map((g) => (
            <g key={g.v} className="wt-grid">
              <line x1={padL} x2={W - padR} y1={g.y} y2={g.y} />
            </g>
          ))}
          <clipPath id="wtClip"><rect x="0" y={padT - 8} width={W} height={H - padB - padT + 8} /></clipPath>
          {geo.band && <path d={geo.band} className="wt-band" clipPath="url(#wtClip)" />}
          <path d={geo.area} fill="url(#wtFill)" className="wt-area" />
          <path d={geo.line} className="wt-line" pathLength="1" />
          {geo.ticks.map((t) => (
            <g key={t.yr} className="wt-tick">
              <line x1={t.x} x2={t.x} y1={H - padB} y2={H - padB + 4} />
              <text x={t.x} y={H - padB + 16} textAnchor="middle">{t.yr}</text>
              {t.age != null && <text x={t.x} y={H - padB + 30} textAnchor="middle" className="wt-age">{t === geo.ticks[0] ? `age ${t.age}` : t.age}</text>}
            </g>
          ))}
          <circle cx={geo.x(0)} cy={geo.y(paths.base[0])} r="4.5" className="wt-today" />
          {shown.map((it) => {
            const cx = geo.x(it.months), cy = geo.y(paths.base[it.months]);
            return it.kind === "goal" ? (
              <circle key={it.id} cx={cx} cy={cy} r="6" className="wt-mark-goal" style={{ fill: it.accent }} onClick={() => onPick(it)} />
            ) : (
              <g key={it.id} className="wt-mark-ms" onClick={() => onPick(it)}>
                <line x1={cx} x2={cx} y1={cy} y2={cy - 17} />
                <path d={`M${cx},${cy - 17}L${cx + 10},${cy - 13.5}L${cx},${cy - 10}Z`} fill={GOLD} />
                <circle cx={cx} cy={cy} r="2.6" fill={GOLD} />
                <rect x={cx - 12} y={cy - 22} width="24" height="28" fill="transparent" />
              </g>
            );
          })}
          {/* Scale labels go after the line and markers so the projection,
              which always ends top-right, can't cut through them. Each sits
              just above its grid line but never above the top of the chart. */}
          {geo.grid.map((g) => (
            <text key={g.v} className="wt-grid-label" x={W - padR} y={Math.max(g.y - 4, 13)} textAnchor="end">{shortMoney(g.v)}</text>
          ))}
          {next && (() => {
            const cx = geo.x(next.months), cy = geo.y(paths.base[next.months]);
            const anchor = cx > W * 0.7 ? "end" : cx < W * 0.2 ? "start" : "middle";
            return <text x={cx} y={cy - (next.kind === "goal" ? 12 : 24)} textAnchor={anchor} className="wt-next-label">{next.title}</text>;
          })()}
        </svg>
      )}
    </div>
  );
}

// ── Drawer: one template for every item ────────────────────────────────────
export function TimelineDrawerShell({ children, title, icon, onClose }) {
  useScrollLock(true);
  const titleId = useId();
  const closeRef = useRef(null);
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="tl-drawer-backdrop" onClick={onClose}>
      <div className="tl-drawer wt-drawer" role="dialog" aria-modal="true" aria-labelledby={titleId} onClick={(e) => e.stopPropagation()}>
        <div className="tl-drawer-head">
          <span className="tl-drawer-icon"><AppIcon icon={icon} /></span>
          <h2 id={titleId}>{title}</h2>
          <button ref={closeRef} type="button" className="tl-drawer-close" onClick={onClose} aria-label="Close"><X size={20} aria-hidden="true" /></button>
        </div>
        <div className="tl-drawer-body">{children}</div>
      </div>
    </div>
  );
}

function paceWords(plan) {
  if (plan.source === "planned") return `planned saving of ${money(plan.saving)} a month`;
  if (plan.saving > 0) return `recent saving of ${money(plan.saving)} a month`;
  return "current balances, with no new saving";
}

function itemSentence(it, plan, showRange) {
  if (!it.date) return `This can't be dated yet. ${it.fix}`;
  const when = monthYear(it.date);
  const range = showRange && it.lowDate && it.highDate && yearRange(it).includes("–") ? ` If returns and saving vary, somewhere in ${yearRange(it)}.` : "";
  switch (it.type) {
    case "debtGoal": return `At this debt's recent paydown of ${money(it.monthlyRate)} a month, it's cleared by ${when}, before interest.`;
    case "ownGoal": return `At this goal's recent pace of ${money(it.monthlyRate)} a month, you reach it in ${when}.`;
    case "debt": return `At today's paydown of ${money(it.paydown)} a month, your debts are cleared by ${when}, before interest.`;
    case "coast": return `From ${when}, you could stop saving and growth alone would take you to your FIRE number of ${money(it.fire)} by age ${plan.retireAge}.${range}`;
    case "fire": return `Financial independence is 25 times a year's spending. At your ${paceWords(plan)}, you reach it in ${when}.${range}`;
    default: return `At your ${paceWords(plan)}, your net worth reaches ${money(it.target)} in ${when}.${range}`;
  }
}

function itemFigures(it, plan) {
  if (it.type === "debtGoal") {
    return [["Owed", money(it.current)], ["Paid off a month", it.monthlyRate ? money(it.monthlyRate) : "—"], ["Months to go", it.months != null ? String(it.months) : "—"]];
  }
  if (it.type === "debt") {
    return [["Owed", money(it.target)], ["Paid off a month", it.paydown ? money(it.paydown) : "—"], ["Months to go", it.months != null ? String(it.months) : "—"]];
  }
  if (it.type === "coast") {
    return [["Coast number", money(it.target)], ["Today", money(plan.net)], ["FIRE number", money(it.fire)]];
  }
  return [["Target", money(it.target)], ["Today", money(it.current)], ["To go", money(Math.max(0, it.target - it.current))]];
}

function itemAssumptions(it, plan) {
  if (!it.date) return null;
  if (it.type === "ownGoal") return "Based on this goal's own balance history.";
  if (it.type === "debtGoal") return "Based on this debt's balance over recent months. Interest isn't included, so the real date may be later.";
  if (it.type === "debt") return "Based on your balances over recent months. Interest isn't included, so the real date may be later.";
  const debts = plan.paydown > 0 ? `debts fall by ${money(plan.paydown)} a month` : "debts stay where they are";
  return `In today's dollars: ${plan.rate}% returns less ${plan.inflation}% inflation. Your home and other assets stay at today's value, and ${debts}. A projection, not a promise.`;
}

function ItemDrawer({ item, model, showRange, onClose, actions }) {
  const { plan } = model;
  const pct = Math.round(item.progress || 0);
  const figures = itemFigures(item, plan);
  const when = item.date ? `${monthYear(item.date)}${item.age != null ? ` · age ${item.age}` : ""}` : "Needs more data";
  const act = actions(item);

  return (
    <TimelineDrawerShell title={item.title} icon={item.icon} onClose={onClose}>
      <p className="wt-d-when">{when}</p>
      <p className="wt-d-sentence">{itemSentence(item, plan, showRange)}</p>
      {item.type !== "debt" && (
        <>
          <div className="wt-d-progress"><span>{pct}% there</span></div>
          <div className="tl-bar"><div className="tl-bar-fill" style={{ width: `${pct}%`, ...(item.kind === "goal" ? { background: item.accent } : {}) }} /></div>
        </>
      )}
      <dl className="wt-d-figures">
        {figures.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
      </dl>
      {itemAssumptions(item, plan) && <p className="wt-d-small">{itemAssumptions(item, plan)}</p>}
      {act && (
        <div className="tl-drawer-actions">
          <button type="button" className="primary" onClick={act.primary.run}>{act.primary.label}</button>
          {act.secondary && <button type="button" className="wt-d-link" onClick={act.secondary.run}>{act.secondary.label}</button>}
        </div>
      )}
    </TimelineDrawerShell>
  );
}

// ── The page ───────────────────────────────────────────────────────────────
function Switch({ checked, onChange, label }) {
  return (
    <button type="button" role="switch" aria-checked={checked} className={`st-switch cx-switch${checked ? " on" : ""}`} onClick={() => onChange(!checked)} aria-label={label}>
      <span />
    </button>
  );
}

function groupByYear(items, plan) {
  const now = new Date().getFullYear();
  const near = [], later = [];
  items.forEach((it) => (it.date.getFullYear() > now + 10 ? later : near).push(it));
  const groups = [];
  near.forEach((it) => {
    const y = it.date.getFullYear();
    let g = groups.at(-1);
    if (!g || g.year !== y) { g = { year: y, age: it.age, items: [] }; groups.push(g); }
    g.items.push(it);
  });
  return { groups, later };
}

function RowMark({ item }) {
  if (item.kind === "goal") return <span className="wt-mark goal" style={{ "--accent": item.accent }} aria-hidden="true" />;
  return <span className="wt-mark ms" aria-hidden="true"><Flag size={12} strokeWidth={2.6} /></span>;
}

function Row({ item, showRange, onPick, label }) {
  const when = showRange && item.lowDate ? yearRange(item) : label;
  return (
    <button type="button" className="wt-row" onClick={() => onPick(item)}>
      <RowMark item={item} />
      <span className="wt-row-title">{item.title}</span>
      <span className="wt-row-when">{when}</span>
      <ChevronRight size={16} className="wt-row-chev" aria-hidden="true" />
    </button>
  );
}

export function WealthTimelinePage({ state, setTimelineOpen, setCompoundOpen, openCompoundFor, setEditor, setTab, readOnly = false, showUpgrade }) {
  const model = useMemo(() => timelineModel(state), [state]);
  const { plan, items, needs, canProject } = model;
  const [active, setActive] = useState(null);
  const [showRange, setShowRange] = useState(false);
  const [laterOpen, setLaterOpen] = useState(false);
  const { groups, later } = useMemo(() => groupByYear(items, plan), [items, plan]);

  // The drawer's scroll lock restores the old position as it closes, so go
  // to the top of the next page just after that.
  const leave = () => { setActive(null); setTimelineOpen(false); setTimeout(() => window.scrollTo(0, 0), 30); };
  const goTab = (tab) => { leave(); setTab?.(tab); };
  const toCompound = (it) => {
    const handoff = compoundHandoff(plan, it.target, it.months);
    leave();
    if (openCompoundFor) openCompoundFor({ ...handoff, label: it.title });
    else setCompoundOpen?.(true);
  };
  const makeGoal = (it, extra) => {
    setActive(null);
    if (!setEditor) { goTab("goals"); return; }
    setEditor({ type: "goal", prefilled: true, item: { name: it.title, target: it.target, ...extra } });
  };

  const actions = (it) => {
    const compound = { label: "Try it in Compound Wealth", run: () => toCompound(it) };
    if (it.kind === "goal") {
      if (it.fix && /Cash Flow/.test(it.fix)) return { primary: { label: "Open Cash Flow", run: () => goTab("cash") } };
      return { primary: { label: "Open in Goals", run: () => goTab("goals") } };
    }
    if (!it.date) {
      if (/Cash Flow/.test(it.fix)) return { primary: { label: "Open Cash Flow", run: () => goTab("cash") } };
      if (/balances/.test(it.fix)) return { primary: { label: "Update balances", run: () => goTab("assets") } };
      return null;
    }
    if (it.type === "debt") return { primary: { label: "See your debts", run: () => goTab("assets") } };
    if (it.type === "coast") return { primary: compound };
    if (it.type === "fire") return { primary: { label: `Make FIRE a goal (${shortMoney(it.target)})`, run: () => makeGoal(it, { name: "Financial independence", icon: "🔥", goalType: "fire", account: "Financial Independence", color: "gold" }) }, secondary: compound };
    return { primary: { label: "Make this a goal", run: () => makeGoal(it, { icon: "💎", goalType: "netWorth", account: "Net Worth", color: "green", deadline: `${it.date.getFullYear()}-12-31` }) }, secondary: compound };
  };

  const pick = (it) => (readOnly ? showUpgrade?.("timeline") : setActive(it));
  const [first, second] = items;
  const firstWhen = first ? (showRange && first.lowDate && yearRange(first).includes("–") ? yearRange(first) : monthYear(first.date)) : null;
  const previewGroups = readOnly ? groups.slice(0, 1) : groups;

  return (
    <div className="screen wealth-timeline-page wt-page">
      <div className="compound-header">
        <button className="round-nav-btn" onClick={() => setTimelineOpen(false)} aria-label="Back"><ArrowLeft size={24} /></button>
        <div>
          <h1>Wealth Timeline</h1>
          <p>When you'll get there.</p>
        </div>
      </div>

      <section className="wt-hero" aria-live="polite">
        <span className="wt-eyebrow">In today's dollars</span>
        {first ? (
          <>
            <h2><b>{first.title} by {firstWhen}</b>{first.age != null ? `, age ${first.age}.` : "."}</h2>
            {second && <p className="wt-then">Then {second.title} in {second.date.getFullYear()}.</p>}
          </>
        ) : (
          <>
            <h2><b>Where are you headed?</b></h2>
            <p className="wt-then">{canProject ? "Add a goal to see when you'll reach it." : "Add your income and costs in Cash Flow, and we'll project your path."}</p>
          </>
        )}
        <TimelineChart model={model} showRange={showRange} onPick={pick} />
        <div className="wt-hero-stats">
          <div><small>Today</small><strong>{money(plan.net)}</strong></div>
          <div><small>{plan.source === "measured" ? "Recent saving" : plan.source === "planned" ? "Planned saving" : "Saving"}</small><strong>{plan.saving === null ? "Not set" : `${money(plan.saving)}/mo`}</strong></div>
        </div>
      </section>

      {canProject && (
        <div className="wt-range">
          <div className="wt-range-row">
            <span>Show range</span>
            <Switch checked={showRange} onChange={setShowRange} label="Show range" />
          </div>
          <p>
            {plan.source === "measured"
              ? `Your recent saving of ${money(plan.saving)}/mo, from your last ${plan.months} months of balances`
              : `Your planned ${money(plan.saving)}/mo surplus from Cash Flow, until you have three months of balances`}
            {`, with ${plan.rate}% returns less ${plan.inflation}% inflation.`}
            {showRange && " The shaded range is returns 2 points lower or higher, and saving 20% lower or higher."}
          </p>
        </div>
      )}

      <section className="wt-list" aria-label="Timeline by year">
        {previewGroups.map((g) => (
          <div key={g.year} className="wt-year">
            <h3><strong>{g.year}</strong>{g.age != null && <span>age {g.age}</span>}</h3>
            {g.items.map((it) => <Row key={it.id} item={it} showRange={showRange} onPick={pick} label={monthOnly(it.date)} />)}
          </div>
        ))}

        {!readOnly && later.length > 0 && (
          <div className="wt-year wt-later">
            <button type="button" className="wt-later-toggle" aria-expanded={laterOpen} onClick={() => setLaterOpen((v) => !v)}>
              <strong>{later[0].date.getFullYear()}{later.length > 1 && later.at(-1).date.getFullYear() !== later[0].date.getFullYear() ? `–${later.at(-1).date.getFullYear()}` : ""}</strong>
              <span>{later.length} more {later.length === 1 ? "stop" : "stops"}</span>
              <ChevronDown size={16} aria-hidden="true" className={laterOpen ? "open" : ""} />
            </button>
            {laterOpen && later.map((it) => <Row key={it.id} item={it} showRange={showRange} onPick={pick} label={`${it.date.getFullYear()}${it.age != null ? ` · age ${it.age}` : ""}`} />)}
          </div>
        )}

        {!readOnly && needs.length > 0 && (
          <div className="wt-year wt-needs">
            <h3><strong>Needs more data</strong></h3>
            {needs.map((it) => (
              <button key={it.id} type="button" className="wt-row two-line" onClick={() => pick(it)}>
                <RowMark item={it} />
                <span className="wt-row-title">{it.title}<small>{it.fix}</small></span>
                <ChevronRight size={16} className="wt-row-chev" aria-hidden="true" />
              </button>
            ))}
          </div>
        )}

        {!readOnly && !items.length && !needs.length && (
          <div className="wt-empty">You've passed every milestone we track. Add a new goal to plan the next one.</div>
        )}
      </section>

      {readOnly && (
        <section className="wt-lock">
          <Lock size={18} aria-hidden="true" />
          <div>
            <strong>See every goal and milestone, by year and age</strong>
            <p>{Math.max(0, items.length + needs.length - (previewGroups[0]?.items.length || 0))} more on your timeline with Pro.</p>
          </div>
          <button type="button" className="primary" onClick={() => showUpgrade?.("timeline")}>Unlock with Pro</button>
        </section>
      )}

      {active && <ItemDrawer item={active} model={model} showRange={showRange} onClose={() => setActive(null)} actions={actions} />}
    </div>
  );
}
