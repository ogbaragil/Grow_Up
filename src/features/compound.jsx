import React, { useEffect, useMemo, useRef, useState } from "react";
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid } from "recharts";
import { ArrowLeft, ChevronDown, ChevronUp, Flag, Lock, RotateCcw, Sparkles, Target } from "lucide-react";
import { getCurrentAge } from "../lib/user";
import { getAccountsForSelectedMonth } from "../lib/goals";
import { latestDashboardState } from "../lib/insights";
import { compactMoney, currencySign, money, shortMoney } from "../lib/money";

// ── Projection engine ──────────────────────────────────────────────────────
// Monthly contributions at the end of each month, compounded monthly at the
// equivalent of the annual rate. With `inflation` set, the rate is converted
// to a real rate so every value is in today's dollars.
export const INFLATION_RATE = 2.5;

export function projectWealth({ start, monthly, years, rate, startYear, age, inflation = 0 }) {
  const s = Math.max(0, Number(start) || 0);
  const m = Math.max(0, Number(monthly) || 0);
  const yrs = Math.max(0, Math.round(Number(years) || 0));
  const nominal = (Number(rate) || 0) / 100;
  const infl = (Number(inflation) || 0) / 100;
  const annual = (1 + nominal) / (1 + infl) - 1;
  const monthlyRate = Math.pow(1 + annual, 1 / 12) - 1;
  const sy = Number(startYear) || new Date().getFullYear();
  const a0 = age == null || age === "" ? null : Number(age);

  const rows = [{ year: sy, age: a0, contributions: s, growth: 0, value: s }];
  let value = s;
  for (let y = 1; y <= yrs; y++) {
    for (let k = 0; k < 12; k++) value = value * (1 + monthlyRate) + m;
    const contributions = s + m * 12 * y;
    // Growth is cumulative (value minus everything put in), like the other columns.
    rows.push({ year: sy + y, age: a0 == null ? null : a0 + y, contributions, growth: value - contributions, value });
  }
  const futureValue = value;
  const totalContributions = s + m * 12 * yrs;
  const totalGrowth = Math.max(0, futureValue - totalContributions);
  return { rows, futureValue, totalContributions, totalGrowth, endYear: sy + yrs };
}

const MILESTONE_LADDER = [100000, 250000, 500000, 1000000, 1500000, 2000000, 3000000, 5000000, 10000000];

// Input limits: sliders cover the common range; typed values may go further.
const LIMITS = {
  start:   { min: 0, max: 50000000, sliderMax: 2000000, step: 5000 },
  monthly: { min: 0, max: 100000,   sliderMax: 20000,   step: 50 },
  rate:    { min: 0, max: 20,       sliderMax: 15,      step: 0.5 },
  years:   { min: 1, max: 60,       sliderMax: 60,      step: 1 },
};
const clampTo = (key, v) => {
  const { min, max } = LIMITS[key];
  const n = Number(v);
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, key === "years" ? Math.round(n) : n));
};
const roundTo = (n, step) => Math.round((Number(n) || 0) / step) * step;
const roundMoney = (n) => (Math.abs(n) >= 100000 ? roundTo(n, 1000) : roundTo(n, 10));

const INVESTABLE = new Set(["savings", "investment", "super", "emergency"]);

function investableAssets(state) {
  try {
    const accounts = getAccountsForSelectedMonth(latestDashboardState(state)) || [];
    return accounts
      .filter((a) => a.kind === "asset" && INVESTABLE.has(a.subtype))
      .reduce((sum, a) => sum + Math.max(0, Number(a.balance) || 0), 0);
  } catch {
    return 0;
  }
}

// Editable value: select-all on focus, commit on blur or Enter, Esc cancels.
// The first key typed after focusing replaces the old value, even where the
// browser drops the selection (a tap's mouseup can collapse it).
function CwValue({ id, label, value, onCommit, format, disabled }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const fresh = useRef(false);
  const shown = useRef("");
  const timer = useRef(null);
  const stopSelect = () => { clearTimeout(timer.current); timer.current = null; };
  const commit = () => {
    stopSelect();
    setEditing(false);
    fresh.current = false;
    const d = draft.replace(/[^0-9.]/g, "");
    if (d !== "" && Number(d) !== Number(value)) onCommit(Number(d));
  };
  return (
    <input
      id={id}
      className="cx-value"
      aria-label={label}
      inputMode="decimal"
      enterKeyHint="done"
      autoComplete="off"
      disabled={disabled}
      value={editing ? draft : format(value)}
      onFocus={(e) => {
        const el = e.target;
        fresh.current = true;
        shown.current = el.value;
        setEditing(true);
        setDraft(String(value ?? ""));
        stopSelect();
        timer.current = setTimeout(() => { try { el.select(); } catch { /* ignore */ } }, 0);
      }}
      onMouseUp={(e) => { if (fresh.current) e.preventDefault(); }}
      onKeyDown={(e) => {
        if (e.key === "Enter") { e.currentTarget.blur(); return; }
        if (e.key === "Escape") { setDraft(String(value ?? "")); fresh.current = false; setEditing(false); e.currentTarget.blur(); return; }
        if (fresh.current && /^[0-9.]$/.test(e.key)) {
          // First digit replaces the whole value.
          e.preventDefault(); stopSelect(); fresh.current = false; setDraft(e.key); return;
        }
        if (fresh.current && (e.key === "Backspace" || e.key === "Delete")) {
          e.preventDefault(); stopSelect(); fresh.current = false; setDraft(""); return;
        }
      }}
      onChange={(e) => {
        let v = e.target.value;
        if (fresh.current) {
          // Keyboards that don't report keys: drop the old value if the new
          // text was added after it.
          for (const old of [String(value ?? ""), shown.current]) {
            if (old && v.startsWith(old) && v.length > old.length) { v = v.slice(old.length); break; }
          }
          stopSelect();
          fresh.current = false;
        }
        setDraft(v.replace(/[^0-9.]/g, ""));
      }}
      onBlur={commit}
    />
  );
}

function CwField({ k, label, hint, value, onCommit, format, disabled }) {
  const { min, sliderMax, step } = LIMITS[k];
  const id = `cx-${k}`;
  return (
    <div className="cx-field">
      <div className="cx-field-row">
        <label htmlFor={id}>{label}</label>
        <CwValue id={id} label={label} value={value} onCommit={(v) => onCommit(k, v)} format={format} disabled={disabled} />
      </div>
      {hint && <p className="cx-hint">{hint}</p>}
      <CwSlider label={label} min={min} max={sliderMax} step={step} disabled={disabled}
        value={value} onChange={(v) => onCommit(k, v)} />
    </div>
  );
}

// Slider that scrolling can never move.
// The native range input stays for keyboard and screen-reader use (arrow
// keys, focus ring), but it ignores the pointer: touches and the mouse wheel
// pass straight through to the page. A value only changes when:
//   - a touch moves sideways first (more than 8px, more horizontal than
//     vertical) — a vertical swipe is left to the browser as a scroll;
//   - the mouse is pressed on the slider and dragged, or clicked on it;
//   - the slider has keyboard focus and an arrow/Home/End/Page key is used.
const DRAG_START_PX = 8;
const THUMB_PX = 24;

function CwSlider({ label, min, max, step, value, onChange, disabled }) {
  const wrapRef = useRef(null);
  const drag = useRef(null);
  const shown = Math.min(Math.max(Number(value) || 0, min), max);
  const fill = ((shown - min) / (max - min)) * 100;

  const valueAt = (clientX) => {
    const r = wrapRef.current.getBoundingClientRect();
    const usable = Math.max(1, r.width - THUMB_PX);
    const t = Math.min(1, Math.max(0, (clientX - r.left - THUMB_PX / 2) / usable));
    const raw = min + t * (max - min);
    const snapped = Math.round(raw / step) * step;
    return Number(Math.min(max, Math.max(min, snapped)).toFixed(4));
  };
  const set = (clientX) => {
    const v = valueAt(clientX);
    if (v !== shown) onChange(v);
  };

  const onPointerDown = (e) => {
    if (disabled || (e.pointerType === "mouse" && e.button !== 0)) return;
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, active: false, mouse: e.pointerType === "mouse" };
    if (drag.current.mouse) {
      // A mouse press is always deliberate: start dragging straight away.
      e.preventDefault();
      drag.current.active = true;
      wrapRef.current.setPointerCapture?.(e.pointerId);
      wrapRef.current.querySelector("input")?.focus({ preventScroll: true });
      set(e.clientX);
    }
  };
  const onPointerMove = (e) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    if (!d.active) {
      const dx = Math.abs(e.clientX - d.x), dy = Math.abs(e.clientY - d.y);
      if (dy > DRAG_START_PX && dy >= dx) { drag.current = null; return; } // it's a scroll
      if (dx < DRAG_START_PX || dx < dy) return; // not decided yet
      d.active = true;
      wrapRef.current.setPointerCapture?.(e.pointerId);
    }
    set(e.clientX);
  };
  const end = (e) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    wrapRef.current?.releasePointerCapture?.(e.pointerId);
  };

  return (
    <div
      ref={wrapRef}
      className={`cx-slider-wrap${disabled ? " disabled" : ""}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
    >
      <input
        type="range" className="cx-slider" aria-label={`${label} slider`} tabIndex={disabled ? -1 : 0}
        min={min} max={max} step={step} disabled={disabled}
        value={shown}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{ "--fill": `${fill}%` }}
      />
    </div>
  );
}

function CwTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const row = payload[0]?.payload;
  if (!row) return null;
  return (
    <div className="cx-tooltip">
      <div className="cx-tooltip-year">{row.year}{row.age != null ? ` · age ${row.age}` : ""}</div>
      <div className="cx-tooltip-line"><span className="cx-dot value" />Value<b>{money(roundMoney(row.value))}</b></div>
      <div className="cx-tooltip-line"><span className="cx-dot contrib" />Put in<b>{money(roundMoney(row.contributions))}</b></div>
    </div>
  );
}

function Switch({ checked, onChange, label }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label}
      className={`st-switch cx-switch${checked ? " on" : ""}`} onClick={() => onChange(!checked)}>
      <span />
    </button>
  );
}

function signedCompact(n) {
  const v = Number(n) || 0;
  if (Math.abs(v) < 1) return "Same";
  return `${v > 0 ? "+" : "−"}${shortMoney(Math.abs(v))}`;
}

export function CompoundWealthPage({ setCompoundOpen, state, setState, totals, setEditor, readOnly = false, showUpgrade, target = null }) {
  const sign = currencySign(state.currency);
  const age = getCurrentAge(state.profile);
  const retireAge = Number(state.profile?.retirementAge) || 65;
  const surplus = totals ? Math.max(0, Math.round((totals.income || 0) - (totals.expenses || 0))) : 0;
  const investable = Math.round(investableAssets(state));

  // Defaults come from the user's own numbers: investable assets (not the
  // home or debts), and half the monthly surplus rounded to $50.
  const defaults = {
    start: investable || 10000,
    monthly: surplus ? Math.max(50, roundTo(surplus / 2, 50)) : 500,
    years: age != null && retireAge > age ? Math.min(60, retireAge - age) : 20,
    rate: 7,
    startYear: new Date().getFullYear(),
  };
  const saved = readOnly ? null : state.profile?.compoundInputs;
  const initial = {
    start: clampTo("start", saved?.start ?? defaults.start),
    monthly: clampTo("monthly", saved?.monthly ?? defaults.monthly),
    years: clampTo("years", readOnly ? 10 : saved?.years ?? defaults.years),
    rate: clampTo("rate", saved?.rate ?? defaults.rate),
    startYear: Number(saved?.startYear) || defaults.startYear,
  };

  // `plan` = the user's own saved inputs (what the input card edits).
  // `scenario` = a what-if previewed on top of the plan; never saved.
  const [plan, setPlan] = useState(initial);
  const [scenarioKey, setScenarioKey] = useState(null);
  const [real, setReal] = useState(state.profile?.compoundReal !== false);
  const [showTable, setShowTable] = useState(false);

  const commit = (key, value) => {
    if (readOnly) return;
    const next = { ...plan, [key]: clampTo(key, value) };
    setPlan(next);
    setScenarioKey(null); // an edit always applies to your plan, never on top of a preview
    setState((s) => ({ ...s, profile: { ...(s.profile || {}), compoundInputs: next } }));
  };
  const setRealMode = (on) => {
    setReal(on);
    if (!readOnly) setState((s) => ({ ...s, profile: { ...(s.profile || {}), compoundReal: on } }));
  };
  const usePlanDefaults = () => {
    setPlan(defaults);
    setScenarioKey(null);
    setState((s) => ({ ...s, profile: { ...(s.profile || {}), compoundInputs: null } }));
  };

  const inflation = real ? INFLATION_RATE : 0;
  const withAge = { age, inflation };

  const scenarioDefs = useMemo(() => {
    const list = [
      { key: "m500", label: "+$500 a month", patch: { monthly: clampTo("monthly", plan.monthly + 500) } },
      { key: "m1000", label: "+$1,000 a month", patch: { monthly: clampTo("monthly", plan.monthly + 1000) } },
      { key: "r2", label: "+2% return", patch: { rate: clampTo("rate", plan.rate + 2) } },
      { key: "rm2", label: "−2% return", patch: { rate: clampTo("rate", plan.rate - 2) } },
      { key: "y5", label: "5 more years", patch: { years: clampTo("years", plan.years + 5) } },
    ];
    if (age != null && retireAge > age && retireAge - age !== plan.years) {
      list.splice(4, 0, { key: "ret", label: `To age ${retireAge}`, patch: { years: clampTo("years", retireAge - age) } });
    }
    return list;
  }, [plan, age, retireAge]);

  const planProj = useMemo(() => projectWealth({ ...plan, ...withAge }), [plan, age, inflation]);
  const active = scenarioDefs.find((s) => s.key === scenarioKey) || null;
  const view = active ? { ...plan, ...active.patch } : plan;
  const proj = useMemo(() => projectWealth({ ...view, ...withAge }), [JSON.stringify(view), age, inflation]);
  const { rows, futureValue, totalContributions, totalGrowth, endYear } = proj;
  const delta = futureValue - planProj.futureValue;
  const growthShare = futureValue > 0 ? Math.round((totalGrowth / futureValue) * 100) : 0;
  const endAge = age != null ? age + Number(view.years) : null;

  // Count-up of the hero number when it changes (respects reduced motion).
  const [shown, setShown] = useState(futureValue);
  const shownRef = useRef(futureValue);
  useEffect(() => {
    const from = shownRef.current, to = futureValue;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches || Math.abs(to - from) < 1) {
      shownRef.current = to; setShown(to); return;
    }
    let raf; const t0 = performance.now();
    const tick = (t) => {
      const p = Math.min(1, (t - t0) / 420), e = 1 - Math.pow(1 - p, 3);
      const v = from + (to - from) * e; shownRef.current = v; setShown(v);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [futureValue]);

  const milestones = useMemo(() => {
    const reached = MILESTONE_LADDER
      .filter((t) => t > rows[0].value && t <= futureValue)
      .map((t) => {
        const hit = rows.find((r) => r.value >= t);
        return hit ? { amount: t, year: hit.year, age: hit.age } : null;
      })
      .filter(Boolean);
    // Up to six, always keeping $1M when it's reached.
    let pick = reached.slice(0, 6);
    const million = reached.find((m) => m.amount === 1000000);
    if (million && !pick.includes(million)) pick = [...pick.slice(0, 5), million];
    return pick;
  }, [rows, futureValue]);

  const spark = useMemo(() => {
    const vals = rows.map((r) => r.value);
    const minV = Math.min(...vals), maxV = Math.max(...vals);
    const span = maxV - minV || 1;
    const pts = rows.map((r, i) => [(i / (rows.length - 1 || 1)) * 100, 96 - ((r.value - minV) / span) * 88]);
    const line = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(2)},${p[1].toFixed(2)}`).join(" ");
    return { line, area: `${line} L100,100 L0,100 Z` };
  }, [rows]);

  const kMoney = (v) => {
    const n = Number(v) || 0, a = Math.abs(n);
    if (a >= 1e9) return `${sign}${(n / 1e9).toFixed(1)}B`;
    if (a >= 1e6) return `${sign}${(n / 1e6).toFixed(a >= 1e7 ? 0 : 1)}M`;
    if (a >= 1000) return `${sign}${Math.round(n / 1000)}K`;
    return `${sign}${Math.round(n)}`;
  };
  const fmtMoney = (v) => money(v);

  const goalTarget = futureValue >= 1e6 ? roundTo(futureValue, 10000) : roundTo(futureValue, 1000);
  const makeGoal = () => {
    if (!setEditor) return;
    const target = goalTarget;
    setCompoundOpen(false);
    setEditor({
      type: "goal",
      prefilled: true,
      item: {
        name: `${money(target)} by ${endYear}`,
        icon: "📈",
        goalType: "netWorth",
        account: "Net Worth",
        target,
        deadline: `${endYear}-12-31`,
        color: "green",
      },
    });
  };

  return (
    <div className={`screen cx-screen${readOnly ? " cx-readonly" : ""}`}>
      <header className="cx-header">
        <button className="round-nav-btn" onClick={() => setCompoundOpen(false)} aria-label="Back"><ArrowLeft size={22} /></button>
        <div>
          <h1>Compound Wealth</h1>
          <p>See how today's habits compound.</p>
        </div>
      </header>

      {/* Hero */}
      <section className="cx-hero" aria-live="polite">
        <div className="cx-hero-label">
          {active ? active.label : readOnly ? "Your next 10 years" : "Your plan"} · by {endYear}{endAge != null ? ` · age ${endAge}` : ""}
        </div>
        <div className="cx-hero-value">{money(roundMoney(shown))}</div>
        <div className="cx-hero-sub">
          {active
            ? <span className={`cx-delta ${delta >= 0 ? "up" : "down"}`}>{signedCompact(delta)} vs your plan</span>
            : totalGrowth > 0 ? <span>Growth does {growthShare}% of the work</span> : <span>Add a return to see growth</span>}
        </div>
        <div className="cx-hero-spark" aria-hidden="true">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none">
            <defs>
              <linearGradient id="cxHeroFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#4FC98A" stopOpacity="0.35" />
                <stop offset="100%" stopColor="#4FC98A" stopOpacity="0" />
              </linearGradient>
            </defs>
            <path d={spark.area} fill="url(#cxHeroFill)" />
            <path d={spark.line} fill="none" stroke="#6FD39C" strokeWidth="2.2" vectorEffect="non-scaling-stroke" />
          </svg>
        </div>
        {target > 0 && (() => {
          const hit = rows.find((r) => r.value >= target);
          return (
            <div className="cx-target" role="status">
              <Flag size={15} aria-hidden="true" />
              <span>{hit
                ? `This plan reaches ${shortMoney(target)} in ${hit.year}${hit.age != null ? `, at age ${hit.age}` : ""}.`
                : `This plan doesn't reach ${shortMoney(target)} in ${view.years} years. Try a what-if below.`}</span>
            </div>
          );
        })()}
        <div className="cx-hero-stats">
          <div><small>You put in</small><strong>{compactMoney(totalContributions)}</strong></div>
          <div><small>Growth adds</small><strong className="grow">{compactMoney(totalGrowth)}</strong></div>
        </div>
      </section>

      {/* What-if, right under the result it changes */}
      {!readOnly && (
        <section className="cx-whatif" aria-label="What-if scenarios">
          <div className="cx-section-head">
            <h2>What-if</h2>
            {active && <button type="button" className="cx-link" onClick={() => setScenarioKey(null)}>Back to your plan</button>}
          </div>
          <div className="cx-chips">
            {scenarioDefs.map((sc) => {
              const fv = projectWealth({ ...plan, ...sc.patch, ...withAge }).futureValue;
              const on = sc.key === scenarioKey;
              return (
                <button key={sc.key} type="button" className={`cx-chip${on ? " active" : ""}`} aria-pressed={on}
                  onClick={() => setScenarioKey(on ? null : sc.key)}>
                  <span>{sc.label}</span>
                  <b>{signedCompact(fv - planProj.futureValue)}</b>
                </button>
              );
            })}
          </div>
          <p className="cx-hint">Previews only. Your plan stays as you set it.</p>
        </section>
      )}

      {/* Plan inputs */}
      <section className="cx-card cx-plan">
        <div className="cx-section-head">
          <h2>Your plan</h2>
          {!readOnly && <button type="button" className="cx-link" onClick={usePlanDefaults}><RotateCcw size={14} aria-hidden="true" /> Use my numbers</button>}
        </div>
        <CwField k="start" label="Starting amount" value={plan.start} onCommit={commit} format={(v) => money(v)} disabled={readOnly}
          hint={investable ? `Your savings, investments and super come to ${money(investable)}. Your home isn't included.` : "What you have invested today."} />
        <CwField k="monthly" label="Monthly investing" value={plan.monthly} onCommit={commit} format={(v) => `${money(v)}`} disabled={readOnly}
          hint={surplus ? `Your monthly surplus is ${money(surplus)}. Use what you'll actually invest.` : "What you'll add each month."} />
        <CwField k="rate" label="Return per year" value={plan.rate} onCommit={commit} format={(v) => `${Number(v)}%`} disabled={readOnly}
          hint="Before inflation, after fees. Diversified funds have averaged 6–8% over long periods." />
        <CwField k="years" label="Years" value={plan.years} onCommit={commit} format={(v) => `${v} ${Number(v) === 1 ? "year" : "years"}`} disabled={readOnly}
          hint={age != null ? `From age ${age} to ${age + Number(plan.years)}.` : "Add your birth year in Settings to see ages."} />

        <div className="cx-toggle-row">
          <div>
            <strong>Show in today's dollars</strong>
            <p className="cx-hint">Takes off {INFLATION_RATE}% inflation a year, so amounts match today's prices.</p>
          </div>
          <Switch checked={real} onChange={setRealMode} label="Show in today's dollars" />
        </div>

        {readOnly && (
          <div className="cx-lock">
            <Lock size={16} aria-hidden="true" />
            <p>This is your own 10-year projection. Change the numbers and try what-ifs with Pro.</p>
            <button type="button" className="primary" onClick={() => showUpgrade?.("compound")}>Try Pro free</button>
          </div>
        )}
      </section>

      {/* Chart */}
      <section className="cx-card">
        <div className="cx-section-head"><h2>Growth over time</h2></div>
        <div className="cx-legend">
          <span><i className="cx-dot value" /> Value</span>
          <span><i className="cx-dot contrib" /> What you put in</span>
        </div>
        <ResponsiveContainer width="100%" height={220}>
          <AreaChart data={rows} margin={{ top: 8, right: 6, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id="cxChartFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#2F8F5B" stopOpacity="0.22" />
                <stop offset="100%" stopColor="#2F8F5B" stopOpacity="0" />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="3 3" />
            <XAxis dataKey="year" tick={{ fontSize: 11, fill: "var(--muted)" }} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={36} />
            <YAxis tickFormatter={kMoney} tick={{ fontSize: 11, fill: "var(--muted)" }} tickLine={false} axisLine={false} width={48} />
            <Tooltip content={<CwTooltip />} />
            <Area type="monotone" dataKey="contributions" stroke="var(--muted)" strokeWidth={1.5} strokeDasharray="5 4" fill="none" dot={false} isAnimationActive={false} />
            <Area type="monotone" dataKey="value" stroke="#2F8F5B" strokeWidth={2.5} fill="url(#cxChartFill)" dot={false} activeDot={{ r: 4 }} isAnimationActive={false} />
          </AreaChart>
        </ResponsiveContainer>
        <p className="cx-note">
          {real ? `In today's dollars, after ${INFLATION_RATE}% yearly inflation.` : "Future dollars, before inflation."} A projection, not a promise: returns vary year to year.
        </p>
        <p className="cx-sr">Grows from {money(roundMoney(rows[0].value))} to {money(roundMoney(futureValue))} by {endYear}, with {money(roundMoney(totalContributions))} put in.</p>
      </section>

      {/* Milestones */}
      {milestones.length > 0 && (
        <section className="cx-card">
          <div className="cx-section-head"><h2>Milestones on the way</h2></div>
          <div className="cx-milestones">
            {milestones.map((m) => (
              <div className="cx-milestone" key={m.amount}>
                <span className="cx-milestone-icon"><Flag size={14} aria-hidden="true" /></span>
                <strong>{shortMoney(m.amount)}</strong>
                <small>{m.year}{m.age != null ? ` · age ${m.age}` : ""}</small>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Yearly table */}
      <section className="cx-card cx-table-card">
        <button type="button" className="cx-section-head cx-expand" aria-expanded={showTable} onClick={() => setShowTable((v) => !v)}>
          <h2>Year by year</h2>
          <span className="cx-link">{showTable ? "Hide" : "Show"} {showTable ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}</span>
        </button>
        {showTable && (
          <div className="cx-table" role="table" aria-label="Year by year">
            <div className={`cx-tr cx-th${age == null ? " no-age" : ""}`} role="row">
              <span role="columnheader">Year</span>
              {age != null && <span role="columnheader">Age</span>}
              <span role="columnheader">Put in</span>
              <span role="columnheader">Growth</span>
              <span role="columnheader">Value</span>
            </div>
            {rows.slice(1).map((row) => (
              <div className={`cx-tr${age == null ? " no-age" : ""}`} role="row" key={row.year}>
                <span role="cell">{row.year}</span>
                {age != null && <span role="cell">{row.age}</span>}
                <span role="cell">{kMoney(row.contributions)}</span>
                <span role="cell" className="grow">+{kMoney(row.growth)}</span>
                <span role="cell">{kMoney(row.value)}</span>
              </div>
            ))}
            <p className="cx-hint">Put in and Growth are running totals.</p>
          </div>
        )}
      </section>

      {!readOnly && setEditor && (
        <section className="cx-cta">
          <Target size={22} aria-hidden="true" />
          <div>
            <strong>Make this a goal</strong>
            <p>Track {money(goalTarget)} by {endYear} on your dashboard.</p>
          </div>
          <button type="button" className="primary" onClick={makeGoal}><Sparkles size={16} aria-hidden="true" /> Add goal</button>
        </section>
      )}
    </div>
  );
}
