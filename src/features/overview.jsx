import { historyRows } from "../lib/history";
import { useScrollLock } from "../hooks/useScrollLock";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Repeat2, Menu, ChevronDown, TrendingUp, LogOut, CalendarDays, Check, ArrowRight, PieChart } from "lucide-react";
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip } from "recharts";
import { Card, EmptyState } from "../components/ui";
import { CompactTxn } from "./cashflow";
import { InsightsStrip } from "./insights";
import { WealthTimelineBriefCard } from "./timeline";
import { addMonths, monthLabel, shortMonthLabel } from "../lib/dates";
import { calculateGoalProgress, estimateGoalCompletion, getAccountsForSelectedMonth, goalAccent, goalIconForType, refineDebtPayoffCalcWithHistory } from "../lib/goals";
import { computeTotals, latestDashboardState, selectSmartDashboardGoal, sixMonthAnimationStart, upcomingTransactionsForDashboard, weightedThreeMonthMomentum } from "../lib/insights";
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




export function useAutoCarousel(itemCount = 3, intervalMs = 5200, resumeDelayMs = 5200) {
  const ref = React.useRef(null);
  const timerRef = React.useRef(null);
  const resumeRef = React.useRef(null);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  const scrollToIndex = React.useCallback((nextIndex) => {
    const el = ref.current;
    if (!el || itemCount <= 0) return;

    const clamped = ((nextIndex % itemCount) + itemCount) % itemCount;
    const child = el.children?.[clamped];

    if (child) {
      el.scrollTo({ left: child.offsetLeft, behavior: "smooth" });
    }

    setIndex(clamped);
  }, [itemCount]);

  const pauseThenResume = React.useCallback(() => {
    setPaused(true);
    window.clearTimeout(resumeRef.current);
    resumeRef.current = window.setTimeout(() => setPaused(false), resumeDelayMs);
  }, [resumeDelayMs]);

  useEffect(() => {
    if (paused || itemCount <= 1) return;

    timerRef.current = window.setInterval(() => {
      scrollToIndex(index + 1);
    }, intervalMs);

    return () => window.clearInterval(timerRef.current);
  }, [paused, index, itemCount, intervalMs, scrollToIndex]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const onScroll = () => {
      const children = Array.from(el.children || []);
      if (!children.length) return;

      const nearest = children.reduce((best, child, i) => {
        const distance = Math.abs(child.offsetLeft - el.scrollLeft);
        return distance < best.distance ? { index: i, distance } : best;
      }, { index: 0, distance: Infinity });

      setIndex(nearest.index);
    };

    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => () => {
    window.clearInterval(timerRef.current);
    window.clearTimeout(resumeRef.current);
  }, []);

  return { ref, index, scrollToIndex, pauseThenResume };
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
  const momentumScore = weightedThreeMonthMomentum(dashboardState, dashboardTotals.net);
  // A brand-new user has one month of data: no "last month" to compare with
  // and no trend yet. Show their starting point instead of fake deltas.
  const hasPrevMonth = Boolean(dashboardState.monthSnapshots?.[addMonths(dashboardState.selectedMonth, -1)]);
  const hasTrend = historyRows(dashboardState).length >= 2;
  const animatedMomentum = useAnimatedNumber(momentumScore, 0, 1100);

  const upcomingMiniTxns = upcomingTransactionsForDashboard(dashboardState, 4);
  // Momentum only joins the carousel once there's a trend to show.
  const carouselCount = hasTrend ? 3 : 2;
  const dashboardCarousel = useAutoCarousel(carouselCount, 5600, 5200);
  const chartRows = historyRows(dashboardState).slice().reverse().slice(-6);
  const chartValues = chartRows.map(r => Number(r.net || 0));
  const min = Math.min(...chartValues, dashboardTotals.net);
  const max = Math.max(...chartValues, dashboardTotals.net);
  const range = Math.max(1, max - min);
  const points = chartValues.length
    ? chartValues.map((v, i) => {
        const x = chartValues.length === 1 ? 0 : (i / (chartValues.length - 1)) * 300;
        const y = 128 - ((v - min) / range) * 104;
        return `${x},${y}`;
      }).join(" ")
    : "0,120 300,80";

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
                  {goalForecast?.label && goalForecast.label !== "Need more history" && (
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

      <section className="minimal-feature-carousel" aria-label="Dashboard highlights">
        <div
          className="feature-track"
          ref={dashboardCarousel.ref}
          onTouchStart={dashboardCarousel.pauseThenResume}
          onMouseDown={dashboardCarousel.pauseThenResume}
          onWheel={dashboardCarousel.pauseThenResume}
          onScroll={dashboardCarousel.pauseThenResume}
        >
          {/* Card 1 — Momentum (once there are two months of balances) */}
          {hasTrend && (
          <article className="minimal-chart-card feature-slide dark-momentum-card">
            <div className="minimal-row">
              <div>
                <p>3-month weighted trend</p>
                <h2>Momentum</h2>
              </div>
              <strong>{hasTrend ? `${animatedMomentum >= 0 ? "+" : ""}${Math.round(animatedMomentum)}%` : "—"}</strong>
            </div>
            {hasTrend ? (
              <svg viewBox="0 0 300 140" className="minimal-trend-svg" role="img" aria-label={`Net worth over the last ${chartValues.length} months, ${Math.round(animatedMomentum) >= 0 ? "up" : "down"} ${Math.abs(Math.round(animatedMomentum))}% weighted trend`} onClick={()=>setHistoryMetric("net")}>
                <polyline points={points} />
              </svg>
            ) : (
              <p className="momentum-empty">Update your balances next month and your trend will appear here.</p>
            )}
            <span className="feature-caption">
              {!hasTrend ? "Needs two months of balances" : animatedMomentum >= 10 ? "Strong positive trend" : animatedMomentum >= 0 ? "Positive trend" : "Negative trend — review your goals"}
            </span>
          </article>
          )}

          {/* Card 2 — Upcoming Transactions */}
          <article className="minimal-upcoming-card feature-slide">
            <div className="upcoming-card-head">
              <div>
                <p>Next 7 days</p>
                <h2>Coming up</h2>
              </div>
              <button type="button" className="carousel-nav-btn" onClick={()=>setTab("cash")} aria-label="Open Cash Flow"><ArrowRight size={18} aria-hidden="true" /></button>
            </div>
            <div className="upcoming-mini-list">
              {upcomingMiniTxns.length ? upcomingMiniTxns.map(txn => (
                <div className="upcoming-mini-item" key={`${txn.id}-${txn.occurrenceDate || txn.dateObj?.toISOString?.() || ""}`}>
                  <span className={`upcoming-icon ${txn.type === "income" ? "income" : "expense"}`}>
                    <AppIcon icon={txn.icon} fallback={txn.type === "income" ? "💵" : "💳"} />
                  </span>
                  <div>
                    <strong>{txn.name}</strong>
                    <small>{txn.dateObj.toLocaleDateString("en-AU", { month:"short", day:"numeric" })}</small>
                  </div>
                  <b className={txn.type === "income" ? "gain" : "risk"}>
                    {txn.type === "income" ? "+" : "-"}{money(txn.amount)}
                  </b>
                </div>
              )) : (
                <div className="upcoming-empty">No upcoming transactions in the next 7 days.</div>
              )}
            </div>
          </article>

          {/* Card 3 — Cash Flow (real data) */}
          <article className="minimal-cash-snapshot-card feature-slide">
            <div className="upcoming-card-head">
              <div>
                <p>Cash flow</p>
                <h2>This month</h2>
              </div>
              <button type="button" className="carousel-nav-btn" onClick={()=>setTab("cash")} aria-label="Open Cash Flow"><ArrowRight size={18} aria-hidden="true" /></button>
            </div>
            <div className="cash-snapshot-big">
              <strong className={dashboardTotals.income - dashboardTotals.expenses >= 0 ? "" : "danger"}>
                {signedMoney(dashboardTotals.income - dashboardTotals.expenses)}
              </strong>
              <span>monthly surplus</span>
            </div>
            <div className="cash-real-bars">
              <div className="cash-real-bar-row">
                <span>Income</span>
                <div className="cash-bar-track">
                  <div className="cash-bar-fill income" style={{width: dashboardTotals.income > 0 ? "100%" : "0%"}}/>
                </div>
                <b className="gain">{money(dashboardTotals.income)}</b>
              </div>
              <div className="cash-real-bar-row">
                <span>Expenses</span>
                <div className="cash-bar-track">
                  <div className="cash-bar-fill expense" style={{width: dashboardTotals.income > 0 ? `${Math.min(100, (dashboardTotals.expenses/dashboardTotals.income)*100)}%` : "100%"}}/>
                </div>
                <b className="risk">-{money(dashboardTotals.expenses)}</b>
              </div>
            </div>
          </article>
        </div>

        <div className="feature-dots">
          {Array.from({ length: carouselCount }, (_, i) => i).map(i => (
            <button
              key={i}
              type="button"
              className={dashboardCarousel.index === i ? "active" : ""}
              onClick={() => {
                dashboardCarousel.pauseThenResume();
                dashboardCarousel.scrollToIndex(i);
              }}
              aria-label={`Show dashboard card ${i + 1}`}
            />
          ))}
        </div>
      </section>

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


