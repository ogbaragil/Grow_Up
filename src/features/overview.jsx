import { historyRows } from "../lib/history";
import { useScrollLock } from "../hooks/useScrollLock";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Repeat2, Menu, ChevronDown, TrendingUp, LogOut, CalendarDays, Check, ArrowRight, PieChart, Lock } from "lucide-react";
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip } from "recharts";
import { Card, EmptyState } from "../components/ui";
import { CompactTxn } from "./cashflow";
import { InsightsStrip } from "./insights";
import { WealthTimelineBriefCard } from "./timeline";
import { addMonths, monthLabel, shortMonthLabel } from "../lib/dates";
import { calculateGoalProgress, estimateGoalCompletion, getAccountsForSelectedMonth, goalAccent, goalIconForType, refineDebtPayoffCalcWithHistory } from "../lib/goals";
import { computeTotals, latestDashboardState, selectSmartDashboardGoal, sixMonthAnimationStart } from "../lib/insights";
import { monthlyChanges, threeMonthChange, upcomingWithin } from "../lib/overviewCarousel";
import "./overview-carousel.css";
import { money, signedMoney } from "../lib/money";
import { upcomingTransactions } from "../lib/transactions";
import { AppIcon } from "../components/AppIcon";

export function useAnimatedNumber(targetValue, startValue = 0, duration = 1100) {
  const [value, setValue] = useState(startValue);

  useEffect(() => {
    let frame;
    const startTime = performance.now();
    const from = Number(startValue || 0);
    const to = Number(targetValue || 0);
    const diff = to - from;

    const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);

    const tick = (now) => {
      const progress = Math.min(1, (now - startTime) / duration);
      const eased = easeOutCubic(progress);
      setValue(from + diff * eased);

      if (progress < 1) {
        frame = requestAnimationFrame(tick);
      }
    };

    setValue(from);
    frame = requestAnimationFrame(tick);

    return () => cancelAnimationFrame(frame);
  }, [targetValue, startValue, duration]);

  return value;
}

export function CompactOverviewHeader({ title, sub, isDemo=false, setMenuOpen }) {
  return (
    <div className="compact-overview-header">
      <div className="compact-title-block">
        <div className="compact-title-line">
          <h1>{title}</h1>
          <span className={isDemo ? "mode-pill demo-mode-pill" : "mode-pill real-mode-pill"}>
            {isDemo ? "Demo Mode" : "Real Mode"}
          </span>
        </div>
        {sub && <p>{sub}</p>}
      </div>

      <button className="top-menu-btn compact-menu-btn" onClick={()=>setMenuOpen(true)} aria-label="Open menu">
        <Menu size={26}/>
      </button>
    </div>
  );
}




// ── Overview carousel ────────────────────────────────────────────────────
// Three equal, fixed-height cards (Momentum, Coming up, Monthly plan) in a
// full-bleed, swipeable track. No autoplay: the first time the carousel is
// on screen it nudges once to show it swipes, then stays where the user
// leaves it. Styles live in ./overview-carousel.css (ovc-* classes).

const CAROUSEL_NUDGE_KEY = "growup_overview_carousel_nudged_v1";

function prefersReducedMotion() {
  try { return window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true; } catch { return false; }
}

export function useCarouselTrack(count) {
  const ref = useRef(null);
  const [index, setIndex] = useState(0);
  const [nudging, setNudging] = useState(false);

  // Keep the active dot in step with the user's swipe.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const cards = Array.from(el.children);
        if (!cards.length) return;
        const pad = parseFloat(getComputedStyle(el).paddingLeft) || 0;
        const atEnd = el.scrollLeft + el.clientWidth >= el.scrollWidth - 2;
        let nearest = 0;
        let best = Infinity;
        cards.forEach((card, i) => {
          const d = Math.abs(card.offsetLeft - pad - el.scrollLeft);
          if (d < best) { best = d; nearest = i; }
        });
        setIndex(atEnd ? cards.length - 1 : nearest);
      });
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => { el.removeEventListener("scroll", onScroll); cancelAnimationFrame(frame); };
  }, [count]);

  // One gentle nudge, once per device, the first time the carousel is in view.
  useEffect(() => {
    const el = ref.current;
    if (!el || count < 2 || prefersReducedMotion() || typeof IntersectionObserver === "undefined") return;
    try { if (localStorage.getItem(CAROUSEL_NUDGE_KEY)) return; } catch { return; }
    let timer = 0;
    const io = new IntersectionObserver((entries) => {
      if (!entries.some(e => e.isIntersecting)) return;
      io.disconnect();
      timer = window.setTimeout(() => {
        if (el.scrollLeft > 4) return; // the user already swiped
        setNudging(true);
        try { localStorage.setItem(CAROUSEL_NUDGE_KEY, "1"); } catch {}
        timer = window.setTimeout(() => setNudging(false), 1100);
      }, 600);
    }, { threshold: 0.6 });
    io.observe(el);
    return () => { io.disconnect(); window.clearTimeout(timer); };
  }, [count]);

  const scrollToIndex = useCallback((i) => {
    const el = ref.current;
    const card = el?.children?.[i];
    if (!card) return;
    const pad = parseFloat(getComputedStyle(el).paddingLeft) || 0;
    el.scrollTo({ left: card.offsetLeft - pad, behavior: prefersReducedMotion() ? "auto" : "smooth" });
    setIndex(i);
  }, []);

  return { ref, index, nudging, scrollToIndex };
}

function CarouselCard({ className = "", eyebrow, title, onOpen, openLabel, children }) {
  return (
    <article className={`ovc-card ${className}`} onClick={onOpen || undefined} data-clickable={onOpen ? "true" : undefined}>
      <header className="ovc-head">
        <div>
          <p className="ovc-eyebrow">{eyebrow}</p>
          <h2 className="ovc-title">{title}</h2>
        </div>
        {onOpen && (
          <button type="button" className="ovc-open" onClick={(e) => { e.stopPropagation(); onOpen(); }} aria-label={openLabel}>
            <ArrowRight size={16} aria-hidden="true" />
          </button>
        )}
      </header>
      {children}
    </article>
  );
}

function MomentumBars({ changes }) {
  // Ups grow from a shared baseline, downs hang below it. The baseline sits
  // where the biggest rise and biggest fall split the height, so one small
  // dip doesn't waste half the chart.
  const maxUp = Math.max(0, ...changes.map(c => c.change));
  const maxDown = Math.max(0, ...changes.map(c => -c.change));
  const total = Math.max(1, maxUp + maxDown);
  const split = maxUp + maxDown > 0 ? maxUp / total : 1;
  return (
    <div className="ovc-bars" style={{ "--ovc-split": split }} aria-hidden="true">
      {changes.map(c => {
        const h = Math.max(4, (Math.abs(c.change) / total) * 100);
        const kind = c.change < 0 ? "down" : c.change > 0 ? "up" : "flat";
        return (
          <div className="ovc-bar-col" key={c.key}>
            <div className="ovc-bar-area">
              <span className={`ovc-bar ${kind}`} style={{ "--h": `${h}%` }} />
            </div>
            <small>{shortMonthLabel(c.key).split(" ")[0]}</small>
          </div>
        );
      })}
    </div>
  );
}

function MomentumCard({ state, totals, setHistoryMetric }) {
  const summary = threeMonthChange(state, totals.net);
  const changes = monthlyChanges(state, totals.net, 6);

  if (!summary) {
    const next = addMonths(state.selectedMonth, 1);
    const nextName = monthLabel(next).split(" ")[0];
    return (
      <CarouselCard className="ovc-momentum ovc-locked" eyebrow="3-month change" title="Momentum">
        <div className="ovc-locked-body">
          <span className="ovc-lock" aria-hidden="true"><Lock size={16} /></span>
          <div>
            <strong>Starts in {nextName}</strong>
            <p>Update your balances on 1 {nextName} to see your first trend.</p>
          </div>
        </div>
        <div className="ovc-bars ovc-bars-ghost" aria-hidden="true">
          {[38, 52, 30, 64, 46, 72].map((h, i) => (
            <div className="ovc-bar-col" key={i}><div className="ovc-bar-area"><span className="ovc-bar" style={{ "--h": `${h}%` }} /></div><small>&nbsp;</small></div>
          ))}
        </div>
      </CarouselCard>
    );
  }

  const down = summary.change < 0;
  const value = signedMoney(summary.change);
  const pct = summary.pct == null ? null : `${summary.pct >= 0 ? "+" : "-"}${Math.abs(summary.pct).toFixed(Math.abs(summary.pct) < 10 ? 1 : 0)}%`;
  const eyebrow = summary.months === 1 ? "1-month change" : `${summary.months}-month change`;
  const since = monthLabel(summary.fromKey).split(" ")[0];
  return (
    <CarouselCard className="ovc-momentum" eyebrow={eyebrow} title="Momentum" onOpen={() => setHistoryMetric("net")} openLabel="Open net worth history">
      <div className="ovc-figure">
        <strong className={`ovc-number ${down ? "down" : "up"} ${value.length > 9 ? "long" : ""}`}>{value}</strong>
        {pct && <span className={`ovc-chip ${down ? "down" : "up"}`}>{pct}</span>}
      </div>
      <span className="ovc-sr">Net worth {down ? "down" : "up"} {money(Math.abs(summary.change))}{pct ? ` (${pct})` : ""} since {since}.</span>
      <MomentumBars changes={changes} />
    </CarouselCard>
  );
}

function ComingUpCard({ state, setTab }) {
  const { items, more } = upcomingWithin(state, 30, 3);
  const open = () => setTab("cash");
  return (
    <CarouselCard className="ovc-upcoming" eyebrow="Next 30 days" title="Coming up" onOpen={open} openLabel="Open Cash Flow">
      {items.length ? (
        <ul className="ovc-list">
          {items.map(txn => (
            <li className="ovc-row" key={`${txn.id}-${txn.occurrenceDate || txn.dateObj?.toISOString?.() || ""}`}>
              <span className={`ovc-row-icon ${txn.type === "income" ? "income" : "expense"}`}>
                <AppIcon icon={txn.icon} fallback={txn.type === "income" ? "💵" : "💳"} />
              </span>
              <span className="ovc-row-text">
                <strong>{txn.name}</strong>
                <small>{txn.dateObj.toLocaleDateString("en-AU", { day: "numeric", month: "short" })}</small>
              </span>
              <b className={txn.type === "income" ? "up" : "down"}>
                {txn.type === "income" ? "+" : "-"}{money(txn.amount)}
              </b>
            </li>
          ))}
        </ul>
      ) : (
        <p className="ovc-empty">Nothing due in the next 30 days.</p>
      )}
      {more > 0 && (
        <button type="button" className="ovc-more" onClick={(e) => { e.stopPropagation(); open(); }}>
          +{more} more
        </button>
      )}
    </CarouselCard>
  );
}

function MonthlyPlanCard({ totals, setTab }) {
  const income = Math.max(0, Number(totals.income || 0));
  const expenses = Math.max(0, Number(totals.expenses || 0));
  const surplus = income - expenses;
  const open = () => setTab("cash");
  const empty = income === 0 && expenses === 0;
  const spentPct = income > 0 ? Math.min(100, (expenses / income) * 100) : (expenses > 0 ? 100 : 0);

  return (
    <CarouselCard className="ovc-plan" eyebrow="Cash flow" title="Monthly plan" onOpen={open} openLabel="Open Cash Flow">
      {empty ? (
        <p className="ovc-empty">Add your income and regular bills to see what's left each month.</p>
      ) : (
        <>
          <div className="ovc-figure">
            <strong className={`ovc-number ${surplus < 0 ? "down" : "neutral"} ${signedMoney(surplus).length > 9 ? "long" : ""}`}>{signedMoney(surplus)}</strong>
          </div>
          <p className="ovc-figure-sub">{surplus < 0 ? "short each month" : "left over each month"}</p>
          <div className="ovc-split" role="img" aria-label={`Income ${money(income)}, bills and spending ${money(expenses)}, ${surplus < 0 ? "short" : "left over"} ${money(Math.abs(surplus))}`}>
            {expenses > 0 && <span className="ovc-split-spent" style={{ width: `${spentPct}%` }} />}
            {surplus > 0 && <span className="ovc-split-left" style={{ width: `${100 - spentPct}%` }} />}
          </div>
          <div className="ovc-legend">
            {expenses > 0 && <span><i className="spent" />Bills &amp; spending <b>{money(expenses)}</b></span>}
            <span className="ovc-legend-income">of <b>{money(income)}</b> income</span>
          </div>
        </>
      )}
    </CarouselCard>
  );
}

const CAROUSEL_CARD_NAMES = ["Momentum", "Coming up", "Monthly plan"];

export function OverviewCarousel({ state, totals, setTab, setHistoryMetric }) {
  const count = CAROUSEL_CARD_NAMES.length;
  const track = useCarouselTrack(count);
  return (
    <section className="ovc" aria-roledescription="carousel" aria-label="This month at a glance">
      <div className={`ovc-track${track.nudging ? " is-nudging" : ""}`} ref={track.ref}>
        <MomentumCard state={state} totals={totals} setHistoryMetric={setHistoryMetric} />
        <ComingUpCard state={state} setTab={setTab} />
        <MonthlyPlanCard totals={totals} setTab={setTab} />
      </div>
      <div className="ovc-dots">
        {CAROUSEL_CARD_NAMES.map((name, i) => (
          <button
            key={name}
            type="button"
            className={track.index === i ? "active" : ""}
            aria-label={`Show ${name}`}
            aria-current={track.index === i ? "true" : undefined}
            onClick={() => track.scrollToIndex(i)}
          />
        ))}
      </div>
    </section>
  );
}


export function buildShareMessage({ state, netWorth, prevNet, totals }) {
  const rows = historyRows(state); // newest first
  const snapshotCount = rows.length;

  // MoM growth % — only when there's real history, a meaningful positive base,
  // and positive growth (people don't share losses). Skip absurd percentages
  // from tiny starting balances.
  let pctStr = null;
  const mom = netWorth - (prevNet || 0);
  if (snapshotCount >= 2 && prevNet > 0 && mom > 0) {
    const pct = (mom / prevNet) * 100;
    if (pct <= 100) pctStr = pct < 10 ? pct.toFixed(1).replace(/\.0$/, "") : String(Math.round(pct));
  }

  // Consecutive months of net worth growth (newest backwards).
  let growthStreak = 0;
  for (let i = 0; i < rows.length - 1; i++) {
    if (rows[i].net > rows[i + 1].net) growthStreak++;
    else break;
  }

  // Consecutive calendar months tracked (newest backwards).
  let trackStreak = snapshotCount ? 1 : 0;
  for (let i = 0; i < rows.length - 1; i++) {
    if (addMonths(rows[i].key, -1) === rows[i + 1].key) trackStreak++;
    else break;
  }

  // Best in-progress goal, as a percentage — never the target amount.
  let goalMsg = null;
  const activeGoals = (state.goals || []).filter(g => g && !g.archived && g.name);
  if (activeGoals.length) {
    const accounts = getAccountsForSelectedMonth(state);
    let best = null;
    for (const g of activeGoals) {
      let progress = 0;
      try { progress = Math.round(calculateGoalProgress(g, totals, accounts)?.progress || 0); } catch {}
      if (progress > 0 && progress < 100 && (!best || progress > best.progress)) best = { name: g.name, progress };
    }
    if (best) goalMsg = `I'm ${best.progress}% of the way to my "${best.name}" goal 🎯`;
  }

  // Pick the strongest brag available. No dollar amounts, ever.
  let body;
  if (pctStr && growthStreak >= 2) body = `My net worth grew ${pctStr}% this month — that's ${growthStreak} months of growth in a row 📈`;
  else if (pctStr) body = `My net worth grew ${pctStr}% this month 📈`;
  else if (growthStreak >= 2) body = `${growthStreak} months of net worth growth in a row 📈`;
  else if (goalMsg) body = goalMsg;
  else if (trackStreak >= 2) body = `I've tracked my net worth ${trackStreak} months in a row 💪`;
  else body = `I'm tracking my net worth and building wealth, one month at a time`;

  return `${body} — tracked with Grow UP 🌱 growupapp.app`;
}

export function ShareNetWorthCard({ netWorth, prevNet, displayName, state, totals }) {
  const [copied, setCopied] = useState(false);
  const text = useMemo(
    () => buildShareMessage({ state, netWorth, prevNet, totals }),
    [state, netWorth, prevNet, totals]
  );

  const share = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ title: "My Progress — Grow UP", text });
        return;
      } catch {}
    }
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2200);
  };

  return (
    <div className="share-networth-card">
      <div className="share-networth-left">
        <span>Share your progress</span>
        <p>{text}</p>
      </div>
      <button className="share-networth-btn" onClick={share}>
        {copied ? <><Check size={14} strokeWidth={3} aria-hidden="true" /> Copied</> : "Share"}
      </button>
    </div>
  );
}

export function BackfillPrompt({ state, setState, setTab }) {
  useScrollLock(true);
  const prevMonth = addMonths(state.selectedMonth, -1);
  const prevLabel = monthLabel(prevMonth);
  const goBackfill = () => {
    setState(s => ({ ...s, showBackfillPrompt: false, backfillIntent: true, selectedMonth: prevMonth }));
    setTab("assets");
  };
  const dismiss = () => setState(s => ({ ...s, showBackfillPrompt: false }));
  return (
    <div className="backfill-backdrop">
      <div className="backfill-card">
        <div className="backfill-icon"><CalendarDays size="1em" strokeWidth={1.8} aria-hidden="true" /></div>
        <h2>Add last month too?</h2>
        <p>Adding your <strong>{prevLabel}</strong> balances unlocks trends, forecasts, and momentum — the best parts of Grow UP.</p>
        <button className="backfill-cta" onClick={goBackfill}>Go to {prevLabel} →</button>
        <button className="backfill-skip" onClick={dismiss}>Skip for now</button>
      </div>
    </div>
  );
}

export function MinimalOverview({ state, totals, setMenuOpen, setHistoryMetric, setTab, displayName, setInsightsOpen, setTimelineOpen, isDemo=false, isPro=false, showUpgrade, exitDemoMode, setupCard=null }) {
  const dashboardState = useMemo(() => latestDashboardState(state), [state]);
  const dashboardTotals = useMemo(() => computeTotals(dashboardState), [dashboardState]);
  const accounts = getAccountsForSelectedMonth(dashboardState);
  const topAsset = accounts
    .filter(a => a.kind === "asset" && Number(a.balance || 0) > 0)
    .sort((a, b) => Number(b.balance || 0) - Number(a.balance || 0))[0];
  const topAssetPercent = topAsset && dashboardTotals.assets
    ? Math.round((Number(topAsset.balance || 0) / Math.max(1, dashboardTotals.assets)) * 1000) / 10
    : 0;
  const topAssetCirc = 2 * Math.PI * 42;
  const goals = dashboardState.goals.filter(g => !g.archived);
  const smartGoal = selectSmartDashboardGoal(goals, dashboardState, dashboardTotals, accounts);
  const primaryGoal = smartGoal?.goal || goals[0] || null;

  const animatedStartNetWorth = sixMonthAnimationStart(dashboardState, dashboardTotals.prevNet || dashboardTotals.net);
  const animatedNetWorth = useAnimatedNumber(dashboardTotals.net, animatedStartNetWorth, 1300);
  // A brand-new user has one month of data: no "last month" to compare with
  // and no trend yet. Show their starting point instead of fake deltas.
  const hasPrevMonth = Boolean(dashboardState.monthSnapshots?.[addMonths(dashboardState.selectedMonth, -1)]);
  const chartRows = historyRows(dashboardState).slice().reverse().slice(-6);
  const chartValues = chartRows.map(r => Number(r.net || 0));
  const min = Math.min(...chartValues, dashboardTotals.net);
  const max = Math.max(...chartValues, dashboardTotals.net);
  const range = Math.max(1, max - min);

  let goalCalc = smartGoal?.calc || null;
  let goalForecast = smartGoal?.forecast || null;

  if (primaryGoal && !goalCalc) {
    goalCalc = calculateGoalProgress(primaryGoal, dashboardTotals, accounts);
    goalCalc = refineDebtPayoffCalcWithHistory(primaryGoal, dashboardState, goalCalc);
    goalForecast = estimateGoalCompletion(primaryGoal, dashboardState, goalCalc, dashboardTotals);
  }

  return (
    <div className="screen minimal-dashboard-screen">
      <div className="minimal-dashboard-head compact-minimal-head">
        <div className="minimal-title-block">
          <div className="minimal-greeting-line">
            <p>{hasPrevMonth || isDemo ? "Welcome back" : "Welcome"}</p>
            {isDemo ? (
              <button
                type="button"
                className="mode-pill demo-mode-pill demo-exit-pill"
                onClick={() => exitDemoMode?.()}
                aria-label="Exit demo mode"
                title="Exit demo mode"
              >
                Demo Mode
                <span className="demo-exit-sep" aria-hidden="true" />
                <LogOut size={13} aria-hidden="true" />
                Exit
              </button>
            ) : isPro ? (
              <span className="mode-pill pro-mode-pill">✦ Pro</span>
            ) : (
              <button className="mode-pill free-mode-pill" onClick={() => showUpgrade?.("general")}>
                Free · Upgrade
              </button>
            )}
          </div>
          <h1>{displayName || "there"}</h1>
        </div>
        <button className="mini-menu-btn" onClick={()=>setMenuOpen(true)} aria-label="Open menu">
          <Menu size={22}/>
        </button>
      </div>

      <section className="minimal-networth-card" onClick={()=>setHistoryMetric("net")}>
        <p>Net worth</p>
        <h2>{money(animatedNetWorth)}</h2>
        {hasPrevMonth ? (
          <span className={dashboardTotals.net - dashboardTotals.prevNet >= 0 ? "nw-mom gain" : "nw-mom loss"}>
            {signedMoney(dashboardTotals.net - dashboardTotals.prevNet)} over last month
          </span>
        ) : (
          <span className="nw-mom start">Your starting point · {monthLabel(dashboardState.selectedMonth)}</span>
        )}
        {chartValues.length >= 2 && (() => {
          const pts = chartValues.map((v,i) => {
            const x = (i/(chartValues.length-1))*300;
            const y = 68 - ((v-min)/range)*58;
            return `${x},${y}`;
          });
          const fillPath = `M${pts.map(p=>p).join(' L')} L300,80 L0,80 Z`;
          return (
            <svg viewBox="0 0 300 80" className="networth-hero-sparkline" preserveAspectRatio="none">
              <defs>
                <linearGradient id="nwFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="rgba(255,255,255,.22)"/>
                  <stop offset="100%" stopColor="rgba(255,255,255,.0)"/>
                </linearGradient>
              </defs>
              <path d={fillPath} fill="url(#nwFill)"/>
              <polyline
                points={pts.join(" ")}
                fill="none" stroke="rgba(255,255,255,.75)" strokeWidth="2.5"
                strokeLinecap="round" strokeLinejoin="round"
              />
              {pts.map((p, i) => {
                const [x, y] = p.split(",").map(Number);
                return i === pts.length - 1
                  ? <circle key={i} cx={x} cy={y} r={4} fill="white" opacity={0.9}/>
                  : null;
              })}
            </svg>
          );
        })()}
        {chartValues.length >= 2 && (
          <div className="nw-chart-labels">
            <span>{shortMonthLabel(chartRows[0]?.key)}</span>
            <span>{shortMonthLabel(chartRows[chartRows.length-1]?.key)}</span>
          </div>
        )}
        {/* Assets and debts live in the hero instead of a separate card below. */}
        <div className="nw-totals">
          <button type="button" onClick={(e)=>{ e.stopPropagation(); setHistoryMetric("assets"); }}><small>Assets</small><b>{money(dashboardTotals.assets)}</b></button>
          <button type="button" onClick={(e)=>{ e.stopPropagation(); setHistoryMetric("debts"); }}><small>Debts</small><b>{money(dashboardTotals.debts)}</b></button>
        </div>
      </section>

      {setupCard}

      <InsightsStrip state={dashboardState} totals={dashboardTotals} openInsights={()=>setInsightsOpen?.(true)} isPro={isPro || isDemo} exclude={["net", "cashflow", ...(topAsset ? ["concentration"] : []), ...(primaryGoal ? ["goal"] : [])]} />

      <WealthTimelineBriefCard state={dashboardState} openTimeline={()=>setTimelineOpen?.(true)} isPro={isPro || isDemo} skipTitle={primaryGoal?.name || null} />

      {primaryGoal && goalCalc && (() => {
        const accent = goalAccent(primaryGoal);
        const pct = Math.min(100, Math.max(0, goalCalc.progress));
        const r = 28; const circ = 2 * Math.PI * r;
        return (
          <div className="overview-goal-card-v2" style={{ "--goal-accent": accent }} role="button" tabIndex={0} aria-label={`${smartGoal?.modeLabel || "Your goal"}: ${primaryGoal.name}, ${Math.round(pct)}%. Open Goals`} onClick={()=>setTab("goals")} onKeyDown={(e)=>{ if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setTab("goals"); } }}>
            <div className="overview-goal-row">
              <div className="overview-goal-ring-wrap">
                <svg width={64} height={64} viewBox="0 0 64 64">
                  <circle cx={32} cy={32} r={r} fill="none" stroke="rgba(255,255,255,.18)" strokeWidth={5}/>
                  <circle cx={32} cy={32} r={r} fill="none" stroke={accent} strokeWidth={5}
                    strokeDasharray={`${circ * pct/100} ${circ}`} strokeLinecap="round"
                    transform="rotate(-90 32 32)" style={{transition:"stroke-dasharray .5s"}}/>
                </svg>
                <span className="overview-goal-emoji"><AppIcon icon={primaryGoal.icon || goalIconForType(primaryGoal.goalType)} /></span>
              </div>
              <div className="overview-goal-info">
                <p>{smartGoal?.modeLabel || "Your goal"}</p>
                <h2>{primaryGoal.name}</h2>
                <div className="overview-goal-status-row">
                  {goalForecast?.label && goalForecast.kind !== "neutral" && (
                    <span className="overview-goal-eta">→ {goalForecast.label}</span>
                  )}
                </div>
              </div>
              <strong className="overview-goal-pct">{Math.round(pct)}%</strong>
            </div>
            <div className="overview-goal-bar">
              <div className="overview-goal-bar-fill" style={{width:`${pct}%`}}/>
            </div>
            {goalForecast?.detail && goalForecast.kind !== "neutral" && (
              <p className="overview-goal-detail">{goalForecast.detail}</p>
            )}
          </div>
        );
      })()}

      <OverviewCarousel
        state={dashboardState}
        totals={dashboardTotals}
        setTab={setTab}
        setHistoryMetric={setHistoryMetric}
      />

      {topAsset && (
        <section className="minimal-top-asset-card" onClick={()=>setHistoryMetric("assets")}>
          <div className="minimal-top-asset-copy">
            <div className="top-asset-label">
              <span><PieChart size={16} aria-hidden="true" /></span>
              <b>Top asset</b>
            </div>
            <p>{topAsset.name}</p>
            <h2>{money(topAsset.balance)}</h2>
            <small>{topAssetPercent}% of total assets</small>
          </div>

          <div className="top-asset-ring" style={{ "--assetPercent": topAssetPercent }}>
            <svg viewBox="0 0 100 100">
              <circle className="ring-bg" cx="50" cy="50" r="42" />
              <circle
                className="ring-fill"
                cx="50"
                cy="50"
                r="42"
                strokeDasharray={topAssetCirc}
                strokeDashoffset={topAssetCirc - (topAssetCirc * topAssetPercent / 100)}
              />
            </svg>
            <strong>{topAssetPercent}%</strong>
          </div>
        </section>
      )}


      <ShareNetWorthCard netWorth={dashboardTotals.net} prevNet={dashboardTotals.prevNet} displayName={displayName} state={state} totals={dashboardTotals} />
    </div>
  );
}


