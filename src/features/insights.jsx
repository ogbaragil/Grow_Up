import React, { useMemo, useState } from "react";
import { ArrowLeft, ChevronRight, Lock } from "lucide-react";
import { buildInsightsReport, overviewInsights, signedMoney } from "../lib/insightsEngine";
import { AppIcon } from "../components/AppIcon";
import { money } from "../lib/money";
import { addMonths } from "../lib/dates";
import "./insights.css";

// ── Insights card on Overview ──────────────────────────────────────────────
// Pro: the top things to act on, then what's going well. Free: a count of
// what needs attention, and the free "what changed" sentence.
export function InsightsStrip({ state, openInsights, isPro = true, exclude = [] }) {
  const { report, items } = useMemo(() => overviewInsights(state, { exclude }), [state, exclude.join("|")]);

  let cards;
  if (isPro) {
    cards = items.slice(0, 3).map(i => ({ key: i.key, label: i.tone === "risk" ? "Needs attention" : "Going well", title: i.title, body: i.body, icon: i.icon, tone: i.tone || "gain" }));
    if (!cards.length && report.lastMonth.available && report.lastMonth.drivers.length) {
      cards = [{ key: "why", label: "Why it changed", title: `${signedMoney(report.lastMonth.delta)} ${report.lastMonth.sinceLabel}`, body: report.lastMonth.summary, icon: report.lastMonth.delta >= 0 ? "↗" : "↘", tone: report.lastMonth.delta >= 0 ? "gain" : "risk" }];
    }
  } else if (report.nextCount || report.lastMonth.available) {
    cards = [{
      key: "teaser",
      label: "Insights",
      title: report.nextCount ? `${report.nextCount} ${report.nextCount === 1 ? "thing needs" : "things need"} attention` : "See what changed this month",
      body: report.lastMonth.available ? report.lastMonth.summary : "What changed, why, and what to do next.",
      icon: report.nextCount ? "!" : "↗",
      tone: report.nextCount ? "risk" : "gain",
    }];
  } else cards = [];

  if (!cards.length) return null;

  return (
    <section className="growup-insights-strip scrollable-insights-strip" aria-label="Insights">
      <div className="insights-strip-scroll" tabIndex={cards.length > 1 ? 0 : undefined} aria-label={cards.length > 1 ? "Insights, scroll sideways" : undefined}>
        {cards.map((item, index) => (
          <article
            className={`insight-dashboard-card ${item.tone}`}
            key={item.key}
            role="button"
            tabIndex={0}
            onClick={openInsights}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openInsights?.(); } }}
          >
            <div className="insights-strip-head">
              <div>
                <p>{item.label}{index === 0 && !isPro && <span className="pro-tag">PRO</span>}</p>
                <h2>{item.title}</h2>
              </div>
              <span><AppIcon icon={item.icon} /></span>
            </div>
            <p>{item.body}</p>
          </article>
        ))}
      </div>
    </section>
  );
}

// ── Insights page ──────────────────────────────────────────────────────────
export function InsightsPage({ state, setInsightsOpen, setTab, setHistoryMetric, isPro = true, showUpgrade }) {
  const [period, setPeriod] = useState(1);
  const report = useMemo(() => buildInsightsReport(state, { period }), [state, period]);
  const { change } = report;

  const go = (to) => {
    setInsightsOpen(false);
    if (to.startsWith("history:")) setHistoryMetric?.(to.split(":")[1]);
    else setTab?.(to);
  };
  const unlock = () => showUpgrade?.("insights");
  const anyPeriods = report.periods.filter(p => p.available).length > 1;

  return (
    <div className="screen ins-page">
      <div className="compound-header">
        <button className="round-nav-btn" onClick={() => setInsightsOpen(false)} aria-label="Back">
          <ArrowLeft size={24} />
        </button>
        <div>
          <h1>Insights</h1>
          <p>What changed, why, and what to do next.</p>
        </div>
      </div>

      {/* 1 · What changed */}
      <section className="ins-hero" aria-labelledby="ins-what">
        <div className="ins-hero-top">
          <span className="ins-eyebrow" id="ins-what">What changed · {report.monthLabel}</span>
          {anyPeriods && (
            <div className="ins-periods" role="radiogroup" aria-label="Compare with">
              {report.periods.filter(p => p.available).map(p => (
                <button key={p.months} type="button" role="radio" aria-checked={period === p.months} className={period === p.months ? "on" : ""} onClick={() => setPeriod(p.months)}>{p.label}</button>
              ))}
            </div>
          )}
        </div>

        {change.available ? (
          <>
            <h2 aria-live="polite">
              <b className={change.delta >= 0 ? "up" : "down"}>{change.delta >= 0 ? "Up" : "Down"} {money(Math.abs(change.delta))}</b> {change.sinceLabel}
              {change.pct != null && Math.abs(change.pct) >= 0.1 && <span className="ins-pct">{change.delta >= 0 ? "+" : "−"}{Math.abs(change.pct).toFixed(1)}%</span>}
            </h2>
            <p className="ins-cause">{change.summary}</p>
            <DriverBar drivers={change.drivers} />
            <ul className="ins-drivers">
              {change.drivers.slice(0, 4).map((d, i) => (
                <li key={d.id}>
                  <i className={`ins-dot ${d.contribution >= 0 ? "pos" : "neg"} s${Math.min(i, 3)}`} aria-hidden="true" />
                  <span>{d.name}{d.kind === "debt" && <small>{d.contribution >= 0 ? "paid down" : "owed more"}</small>}{d.isNew && <small>new</small>}{d.removed && <small>removed</small>}</span>
                  <strong className={d.contribution >= 0 ? "up" : "down"}>{signedMoney(d.contribution)}</strong>
                </li>
              ))}
              {change.drivers.length > 4 && (
                <li className="ins-more">
                  <i className="ins-dot rest" aria-hidden="true" />
                  <span>{change.drivers.length - 4} smaller {change.drivers.length - 4 === 1 ? "change" : "changes"}</span>
                  <strong>{signedMoney(change.drivers.slice(4).reduce((s, d) => s + d.contribution, 0))}</strong>
                </li>
              )}
            </ul>
            {change.drivers.length ? (
              <button type="button" className="ins-hero-action" onClick={() => go("history:net")}>See net worth history <ChevronRight size={16} aria-hidden="true" /></button>
            ) : (
              // No balance moved: usually balances that haven't been updated, so send them where that happens.
              <button type="button" className="ins-hero-action" onClick={() => go("assets")}>Update accounts <ChevronRight size={16} aria-hidden="true" /></button>
            )}
          </>
        ) : (
          <>
            <h2><b>Your starting point</b></h2>
            <p className="ins-cause">Save your balances again in {new Date(Number(addMonths(report.monthKey, 1).slice(0, 4)), Number(addMonths(report.monthKey, 1).slice(5)) - 1, 1).toLocaleDateString("en-AU", { month: "long" })}, and this shows what changed and which accounts caused it.</p>
            <button type="button" className="ins-hero-action" onClick={() => go("assets")}>Open Accounts <ChevronRight size={16} aria-hidden="true" /></button>
          </>
        )}
      </section>

      {/* 2 · Why it changed */}
      <WhySection report={report} go={go} />

      {isPro ? (
        <>
          {/* 3 · What to do next */}
          <NextSection report={report} go={go} />
          <GoalsSection report={report} go={go} />
          <DebtSection report={report} go={go} />
          <MoneyDateSection report={report} go={go} />
        </>
      ) : (
        <section className="ins-lock">
          <Lock size={18} aria-hidden="true" />
          <div>
            <strong>{report.nextCount ? `${report.nextCount} ${report.nextCount === 1 ? "thing needs" : "things need"} your attention` : "Three more insights with Pro"}</strong>
            <ul>
              <li>Goal pace check: which goals are slipping, and by how much a month</li>
              <li>What your debt costs: interest by account, home loan kept separate</li>
              <li>Your money date: when your cash would run out, and how to move it</li>
            </ul>
          </div>
          <button type="button" className="primary" onClick={unlock}>Unlock with Pro</button>
        </section>
      )}

      <footer className="ins-foot">
        {report.missing.length > 0 && (
          <ul className="ins-missing">
            {report.missing.map(m => (
              <li key={m.key}>
                {m.text}
                {m.action && <button type="button" className="ins-missing-action" onClick={() => go(m.action.to)}>{m.action.label}<ChevronRight size={14} aria-hidden="true" /></button>}
              </li>
            ))}
          </ul>
        )}
        <p>
          Based on {report.savedMonths} {report.savedMonths === 1 ? "month" : "months"} of balances and {report.itemCount} Cash Flow {report.itemCount === 1 ? "item" : "items"}.
          General information about your own numbers, not financial advice.
        </p>
      </footer>
    </div>
  );
}

function DriverBar({ drivers }) {
  const total = drivers.reduce((s, d) => s + Math.abs(d.contribution), 0);
  if (!total) return null;
  const shown = drivers.slice(0, 4);
  const rest = drivers.slice(4).reduce((s, d) => s + Math.abs(d.contribution), 0);
  return (
    <div className="ins-bar" aria-hidden="true">
      {shown.map((d, i) => (
        <i key={d.id} className={`${d.contribution >= 0 ? "pos" : "neg"} s${Math.min(i, 3)}`} style={{ flexGrow: Math.abs(d.contribution) / total }} />
      ))}
      {rest > 0 && <i className="rest" style={{ flexGrow: rest / total }} />}
    </div>
  );
}

function SectionAction({ label, onClick }) {
  return <button type="button" className="ins-action" onClick={onClick}>{label}<ChevronRight size={16} aria-hidden="true" /></button>;
}

const out = (n) => (n > 0.5 ? `−${money(n)}` : money(0));

function WhySection({ report, go }) {
  const { flow, rate, planGap } = report;
  const has = flow.income > 0 || flow.spending > 0;
  const base = Math.max(flow.income, flow.spending, 1);
  return (
    <section className="ins-card" aria-labelledby="ins-why">
      <header>
        <h3 id="ins-why">Why it changed</h3>
        <span>{report.monthName} cash flow</span>
      </header>
      {has ? (
        <>
          <div className="ins-split" aria-hidden="true">
            <i className="bills" style={{ flexGrow: flow.bills / base }} />
            <i className="disc" style={{ flexGrow: flow.discretionary / base }} />
            {flow.kept > 0 && <i className="kept" style={{ flexGrow: flow.kept / base }} />}
          </div>
          <dl className="ins-rows">
            <div><dt>Income</dt><dd>{money(flow.income)}</dd></div>
            <div><dt><i className="ins-key bills" aria-hidden="true" />Bills and essentials</dt><dd>{out(flow.bills)}</dd></div>
            <div><dt><i className="ins-key disc" aria-hidden="true" />Discretionary</dt><dd>{out(flow.discretionary)}</dd></div>
            <div className="total"><dt><i className={`ins-key ${flow.kept >= 0 ? "kept" : "short"}`} aria-hidden="true" />{flow.kept >= 0 ? "Kept" : "Short"}</dt><dd className={flow.kept >= 0 ? "up" : "down"}>{money(Math.abs(flow.kept))}{flow.income > 0 && <small>{flow.kept >= 0 ? `${Math.round((flow.kept / flow.income) * 100)}% of income` : `${Math.round((-flow.kept / flow.income) * 100)}% more than income`}</small>}</dd></div>
          </dl>
          {rate.available && (
            <p className="ins-stat"><span>Savings rate, typical month</span><strong className={rate.rate >= 0 ? "" : "down"}>{rate.rate < 0 ? "−" : ""}{Math.abs(rate.rate)}%</strong></p>
          )}
          {planGap && (
            <p className="ins-note">Your plan kept {money(planGap.kept)} this month, but your balances, apart from property, {planGap.moved >= 0 ? `rose ${money(planGap.moved)}` : `fell ${money(-planGap.moved)}`}. Spending that isn't in Cash Flow is the usual reason.</p>
          )}
        </>
      ) : (
        <p className="ins-empty">Add your income and bills in Cash Flow to see where your money goes each month.</p>
      )}
      <SectionAction label="Open Cash Flow" onClick={() => go("cash")} />
    </section>
  );
}

function ItemRow({ item, go }) {
  return (
    <button type="button" className={`ins-item ${item.tone || "gain"}`} onClick={() => go(item.action.to)} aria-label={`${item.title}. ${item.body} ${item.action.label}`}>
      <span className="ins-item-icon"><AppIcon icon={item.icon} /></span>
      <span className="ins-item-text"><strong>{item.title}</strong><small>{item.body}</small></span>
      <ChevronRight size={16} aria-hidden="true" className="ins-chev" />
    </button>
  );
}

function NextSection({ report, go }) {
  return (
    <section className="ins-card" aria-labelledby="ins-next">
      <header>
        <h3 id="ins-next">What to do next</h3>
        {report.nextCount > report.next.length && <span>Top {report.next.length} of {report.nextCount}</span>}
      </header>
      {report.next.length ? (
        <div className="ins-items">{report.next.map(i => <ItemRow key={i.key} item={i} go={go} />)}</div>
      ) : (
        <p className="ins-empty">Nothing needs your attention this month.</p>
      )}
      {report.wins.length > 0 && (
        <>
          <h4>Going well</h4>
          <div className="ins-items">{report.wins.map(i => <ItemRow key={i.key} item={{ ...i, tone: "gain" }} go={go} />)}</div>
        </>
      )}
    </section>
  );
}

const PACE = {
  behind: ["Behind pace", "risk"], away: ["Moving away", "risk"], tracking: ["Tracking", "muted"], data: ["Needs data", "muted"],
  on: ["On track", "gain"], ahead: ["Ahead", "gain"], done: ["Reached", "gain"],
};

function goalLine(r) {
  if (r.pace === "done") return "Goal reached.";
  if (r.pace === "behind") {
    if (r.status.label === "Deadline passed") return `Deadline passed at ${r.pct}%.`;
    return r.need > 0 ? `Needs ${money(r.need)} a month, getting ${money(r.rate)}.` : `${r.pct}% there.`;
  }
  if ((r.pace === "on" || r.pace === "ahead") && r.forecast.kind === "active") return `${r.pct}% there, on course for ${r.forecast.label}.`;
  if (r.pace === "away") return `${r.pct}% there, and moving away from the target over recent months.`;
  if (r.pace === "data") return r.forecast.detail || "Needs more data for a forecast.";
  if (r.need > 0 && r.goal.deadline) return `${r.pct}% there. Needs ${money(r.need)} a month to make its deadline.`;
  return `${r.pct}% there.`;
}

function GoalsSection({ report, go }) {
  const { rows, behind } = report.goals;
  return (
    <section className="ins-card" aria-labelledby="ins-goals">
      <header>
        <h3 id="ins-goals">Goal pace</h3>
        {rows.length > 0 && <span>{behind.length ? `${behind.length} of ${rows.length} behind` : "All on course"}</span>}
      </header>
      {rows.length ? (
        <ul className="ins-goals">
          {rows.slice(0, 5).map(r => {
            const [label, tone] = PACE[r.pace];
            return (
              <li key={r.goal.id || r.goal.name}>
                <div className="ins-goal-head"><strong>{r.goal.name}</strong><span className={`ins-chip ${tone}`}>{label}</span></div>
                <div className="ins-goal-bar" aria-hidden="true"><i style={{ width: `${Math.min(100, Math.max(0, r.pct))}%` }} className={tone} /></div>
                <small>{goalLine(r)}</small>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="ins-empty">No goals yet. Add one to see whether you're on pace.</p>
      )}
      <SectionAction label={rows.length ? "Open Goals" : "Add a goal"} onClick={() => go("goals")} />
    </section>
  );
}

function DebtSection({ report, go }) {
  const { debt } = report;
  return (
    <section className="ins-card" aria-labelledby="ins-debt">
      <header>
        <h3 id="ins-debt">What your debt costs</h3>
        {debt.other.monthlyInterest >= 1 && <span>About {money(debt.other.monthlyInterest)} a month</span>}
      </header>
      {!debt.hasDebt && <p className="ins-empty">No debts recorded.</p>}

      {debt.home && (
        <div className="ins-home">
          <div className="ins-goal-head"><strong>Home loan</strong><span>{money(debt.home.balance)}</span></div>
          {debt.home.lvr != null ? (
            <>
              <div className="ins-lvr" aria-hidden="true">
                <i style={{ width: `${Math.min(100, debt.home.lvr)}%` }} className={debt.home.lvr > 80 ? "high" : ""} />
                <b style={{ left: "80%" }} />
              </div>
              <small>{debt.home.lvr}% of your home's {money(debt.home.value)} value. {debt.home.lvr <= 80 ? "Under the 80% lenders treat as high." : "Over the 80% lenders treat as high."}</small>
            </>
          ) : (
            <small>Add your home as a property in Accounts to see how much of it you own.</small>
          )}
        </div>
      )}

      {debt.other.rows.length > 0 && (
        <>
          {debt.home && <h4>Other debt</h4>}
          <ul className="ins-debts">
            {debt.other.rows.map(r => (
              <li key={r.account.id || r.name}>
                <span>{r.name}<small>{money(r.balance)}{r.rate > 0 ? ` at ${r.assumed ? "about " : ""}${Number(r.rate.toFixed(2))}%` : ", no interest"}</small></span>
                <strong>{r.monthlyInterest >= 1 ? `${money(r.monthlyInterest)}/mo` : "—"}</strong>
              </li>
            ))}
          </ul>
          {debt.other.change && Math.abs(debt.other.change.amount) >= 50 && (
            <p className={`ins-note ${debt.other.change.amount < 0 ? "good" : ""}`}>{debt.other.change.amount < 0 ? "Down" : "Up"} {money(Math.abs(debt.other.change.amount))} in the last {debt.other.change.months} {debt.other.change.months === 1 ? "month" : "months"}, not counting your home loan.</p>
          )}
          {debt.other.anyAssumed && <p className="ins-fine">Rates marked "about" are typical rates (cards 20%, personal loans 11%, car loans 9%), used where an account has no rate set. Add the rate in Accounts to use your own.</p>}
        </>
      )}
      <SectionAction label="Open Accounts" onClick={() => go("assets")} />
    </section>
  );
}

function MoneyDateSection({ report, go }) {
  const r = report.runway;
  const when = r.available && r.date ? r.date.toLocaleDateString("en-AU", { month: "long", year: "numeric" }) : null;
  return (
    <section className="ins-card" aria-labelledby="ins-money">
      <header>
        <h3 id="ins-money">Your money date</h3>
        {r.available && <span>{r.mode === "shortfall" ? "In a typical month" : "If your income stopped"}</span>}
      </header>
      {r.available ? (
        <>
          <p className={`ins-date ${r.months <= 12 && (r.mode === "shortfall" || r.months < 1) ? "down" : ""}`}>{r.cash <= 0 ? "Today" : r.far ? "10+ years" : when}</p>
          <p className="ins-sentence">{r.sentence}</p>
          {r.cash > 0 && <p className={`ins-topup ${r.gentle ? "calm" : ""}`}>{r.topUpLine}</p>}
          <p className="ins-fine">Counts cash in {r.cashNames.length ? r.cashNames.join(", ") : "savings accounts"} against a typical month from Cash Flow, with yearly and quarterly items spread across the year.</p>
        </>
      ) : (
        <p className="ins-empty">Add your bills and regular spending in Cash Flow to see your money date.</p>
      )}
      <SectionAction label="Open Cash Flow" onClick={() => go("cash")} />
    </section>
  );
}
