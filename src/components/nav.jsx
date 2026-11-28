import React, { useEffect } from "react";
import { useScrollLock } from "../hooks/useScrollLock";
import { Home, CreditCard, Repeat2, Target, TrendingUp, X, UploadCloud, DownloadCloud, SlidersHorizontal, Shield, FileText, FlaskConical, LogOut, Lightbulb, Calculator, Moon, ChevronRight, CheckCircle2, History, CloudOff } from "lucide-react";
import { timeAgo } from "../lib/dates";
import { Goals } from "../features/goals";
import { Settings } from "../features/settings";
import { Avatar, avatarSeed } from "./Avatar";

export function BottomNav({ tab, setTab }) {
  const items = [
    ["overview", Home, "Overview"],
    ["assets", CreditCard, "Accounts"],
    ["cash", Repeat2, "Cash Flow"],
    ["goals", Target, "Goals"],
  ];
  return (
    <nav className="bottom-nav">
      {items.map(([id, Icon, label]) => (
        <button key={id} className={tab === id ? "active" : ""} onClick={()=>setTab(id)}>
          <Icon size={26}/><span>{label}</span>
        </button>
      ))}
    </nav>
  );
}


export function MenuSheet({ state, setMenuOpen, setTab, update, saveSnapshot, restoreSnapshot, session, displayName, signOut, isDemo=false, enterDemoMode, exitDemoMode, setTimelineOpen, setInsightsOpen, setCompoundOpen, setHistoryMetric, tab, isPro=false }) {
  useScrollLock(true);
  // "More" bottom sheet: account card, the analysis tools, preview mode and
  // Settings. Backup, theme, legal and sign out live in Settings only.
  const close = () => setMenuOpen(false);
  // Clear any full-screen overlay page (History / Timeline / Insights / Compound)
  // so that navigating from the sheet actually takes effect instead of being
  // shadowed by an overlay that's still open.
  const closeOverlays = () => { setTimelineOpen?.(false); setInsightsOpen?.(false); setCompoundOpen?.(false); setHistoryMetric?.(null); };
  const go = (fn) => { closeOverlays(); fn(); close(); };
  const openSettings = () => go(() => setTab("settings"));

  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const backupAgo = state?.lastBackupAt ? timeAgo(state.lastBackupAt) : null;
  const backupLine = isDemo
    ? "Sample data · nothing is saved"
    : !session
      ? "Sign in to back up your data"
      : backupAgo ? `Backed up ${backupAgo}` : "Not backed up yet";
  const backupOk = !isDemo && session && backupAgo;

  const tools = [
    { key: "history",  title: "History",         sub: "Month by month",      Icon: History,    tone: "green",  pro: false, open: () => setHistoryMetric?.("net") },
    { key: "insights", title: "Insights",        sub: "What changed and why",   Icon: Lightbulb,  tone: "gold",   pro: true,  open: () => setInsightsOpen(true) },
    { key: "timeline", title: "Wealth Timeline", sub: "Where you're headed", Icon: TrendingUp, tone: "blue",   pro: true,  open: () => setTimelineOpen(true) },
    { key: "compound", title: "Compound Wealth", sub: "Try scenarios",       Icon: Calculator, tone: "purple", pro: true,  open: () => setCompoundOpen(true) },
  ];

  return (
    <div className="more-backdrop" onClick={close}>
      <section className="more-sheet" role="dialog" aria-modal="true" aria-label="More" onClick={(e) => e.stopPropagation()}>
        <div className="more-grabber" aria-hidden="true" />
        <div className="more-head">
          <h2>More</h2>
          <button type="button" className="more-close" onClick={close} aria-label="Close"><X size={20} /></button>
        </div>

        <button type="button" className="more-account" onClick={openSettings}>
          <Avatar className="more-avatar" size={48} id={isDemo ? null : state?.profile?.avatar} seed={avatarSeed(session, isDemo)} />
          <span className="more-id">
            <strong>{displayName || "Your account"}</strong>
            <small>{session?.user?.email || (isDemo ? "Demo mode" : "Not signed in")}</small>
          </span>
          <span className={`more-plan${isPro ? " pro" : ""}`}>{isDemo ? "Demo" : isPro ? "✦ Pro" : "Free"}</span>
          <span className={`more-backup${backupOk ? " ok" : ""}`}>
            {backupOk ? <CheckCircle2 size={14} aria-hidden="true" /> : <CloudOff size={14} aria-hidden="true" />}
            {backupLine}
          </span>
        </button>

        <h3 className="more-label">Analysis</h3>
        <div className="more-tools">
          {tools.map(({ key, title, sub, Icon, tone, pro, open }) => (
            <button type="button" key={key} className="more-tool" onClick={() => go(open)}>
              <span className={`more-tool-icon tone-${tone}`} aria-hidden="true"><Icon size={20} /></span>
              {pro && !isPro && <span className="more-pro">PRO</span>}
              <strong>{title}</strong>
              <small>{sub}</small>
            </button>
          ))}
        </div>

        <div className="more-rows">
          <button type="button" className="more-row" onClick={() => { closeOverlays(); (isDemo ? exitDemoMode : enterDemoMode)(); }}>
            <span className="more-row-icon" aria-hidden="true"><FlaskConical size={18} /></span>
            <span className="more-row-text">
              <strong>{isDemo ? "Exit preview" : "Preview with sample data"}</strong>
              <small>{isDemo ? "Back to your own numbers" : "Explore without touching your data"}</small>
            </span>
            <ChevronRight size={18} className="more-chev" aria-hidden="true" />
          </button>
          <button type="button" className="more-row" onClick={openSettings}>
            <span className="more-row-icon" aria-hidden="true"><SlidersHorizontal size={18} /></span>
            <span className="more-row-text">
              <strong>Settings</strong>
              <small>Reminders, backup and account</small>
            </span>
            <ChevronRight size={18} className="more-chev" aria-hidden="true" />
          </button>
        </div>
      </section>
    </div>
  );
}


// ── Quick-add presets ────────────────────────────────────────────────────────
