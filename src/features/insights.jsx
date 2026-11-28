import React, { useMemo } from "react";
import { ArrowLeft } from "lucide-react";
import { buildGrowUpInsights } from "../lib/insights";
import { AppIcon } from "../components/AppIcon";

export function InsightsStrip({ state, totals, openInsights, isPro = true, exclude = [] }) {
  const all = useMemo(() => buildGrowUpInsights(state, totals), [state, totals]);
  // Leave out signals the surrounding screen already shows (e.g. the hero's
  // month-on-month change), so the same number never appears twice.
  const insights = all.filter(i => !exclude.includes(i.key));

  if (!insights.length) return null;

  return (
    <section className="growup-insights-strip scrollable-insights-strip" aria-label="Insights">
      <div className="insights-strip-scroll" tabIndex={0} aria-label="Insights, scroll sideways">
        {insights.map((item, index) => (
          <article
            className={`insight-dashboard-card ${item.tone}`}
            key={`${item.title}-${index}`}
            onClick={openInsights}
          >
            <div className="insights-strip-head">
              <div>
                <p>{index === 0 ? "Insights" : item.label}{index === 0 && !isPro && <span className="pro-tag">PRO</span>}</p>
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




export function InsightsPage({ state, totals, setMenuOpen, setInsightsOpen }) {
  const insights = useMemo(() => buildGrowUpInsights(state, totals), [state, totals]);

  return (
    <div className="screen insights-page">
      <div className="compound-header">
        <button className="round-nav-btn" onClick={()=>setInsightsOpen(false)} aria-label="Back">
          <ArrowLeft size={24}/>
        </button>
        <div>
          <h1>Insights</h1>
          <p>Smart signals from your wealth data.</p>
        </div>
      </div>

      <section className="insight-hero-card">
        <span>Today’s read</span>
        <h2>{insights[0]?.title || "Add more data"}</h2>
        <p>{insights[0]?.body || "Save snapshots and goals to unlock richer insights."}</p>
      </section>

      <div className="insight-grid">
        {insights.slice(1).map((item, index) => (
          <article className={`insight-card ${item.tone}`} key={`${item.title}-${index}`}>
            <div className="insight-icon"><AppIcon icon={item.icon} /></div>
            <div>
              <span>{item.label}</span>
              <h3>{item.title}</h3>
              <p>{item.body}</p>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}


