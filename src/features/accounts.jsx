import React, { useEffect, useRef, useState } from "react";
import { Plus, Pencil, Check, ChevronRight, CalendarDays, NotebookPen, CalendarPlus } from "lucide-react";
import { ResponsiveContainer, PieChart, Pie, Cell } from "recharts";
import { Card, EmptyState, MonthBar, ScreenTitle } from "../components/ui";
import { addMonths, currentMonthKey, isFutureMonth, monthLabel } from "../lib/dates";
import { money, shortMoney } from "../lib/money";
import { isCash } from "../lib/insightsEngine";
import { newAccountIds } from "../lib/newAccounts";
import { readOnlyDemoAlert } from "../state/demo";
import { PRO_LIMITS } from "../config";
import { AppIcon } from "../components/AppIcon";
import { BalanceInput } from "../components/BalanceInput";
import {
  commitMonth, monthUpdateProgress, referenceMonth,
  sameAsLastMonth, setMonthBalance, setMonthNote
} from "../state/monthBalances";
import "./accounts.css";

const monthName = (key) => monthLabel(key).split(" ")[0];
const MINUS = "−";
const COMMIT_DELAY = 700;

// Balances save as you type (see state/monthBalances.js). There is no edit
// mode and no save button: "Update balances" only shows the input boxes.
export function AssetsDebts({ state, setState, totals, setEditor, setMenuOpen, setHistoryMetric, isDemo=false, isPro=false, showUpgrade, requestBackupSoon }) {
  const month = state.selectedMonth;
  const isCurrent = month === currentMonthKey();
  const isPastMonth = !isFutureMonth(month) && !isCurrent;
  const selectedSnapshot = state.monthSnapshots?.[month];
  const hasSaved = !!selectedSnapshot?.accounts;
  const prevKey = addMonths(month, -1);
  const prevSnapshot = state.monthSnapshots?.[prevKey];
  const refKey = referenceMonth(state, month);
  const refSnapshot = refKey ? state.monthSnapshots[refKey] : null;
  const progress = isDemo ? null : monthUpdateProgress(state, month);
  const needsUpdate = !!progress && !progress.complete;
  const reviewedIds = Array.isArray(selectedSnapshot?.reviewedIds) ? selectedSnapshot.reviewedIds : null;

  const [updating, setUpdating] = useState(false);
  const [saveStatus, setSaveStatus] = useState(null); // null | "saving" | "saved"
  const [noteOpen, setNoteOpen] = useState(false);
  const returnToCurrentRef = useRef(false);
  const commitTimerRef = useRef(null);
  const savedTimerRef = useRef(null);
  const pendingMonthRef = useRef(null);

  // Writes land in state immediately; this follow-up refreshes the month's
  // goal progress (as the old ✓ save did) and asks for a cloud backup soon.
  const flushCommit = () => {
    clearTimeout(commitTimerRef.current);
    const m = pendingMonthRef.current;
    if (!m) return;
    pendingMonthRef.current = null;
    setState(s => commitMonth(s, m));
    requestBackupSoon?.();
    setSaveStatus("saved");
    clearTimeout(savedTimerRef.current);
    savedTimerRef.current = setTimeout(() => setSaveStatus(null), 2200);
  };

  const scheduleCommit = () => {
    if (pendingMonthRef.current && pendingMonthRef.current !== month) flushCommit();
    pendingMonthRef.current = month;
    setSaveStatus("saving");
    clearTimeout(commitTimerRef.current);
    commitTimerRef.current = setTimeout(flushCommit, COMMIT_DELAY);
  };

  useEffect(() => () => { flushCommit(); clearTimeout(savedTimerRef.current); }, []);

  // Changing month: finish any pending save, then open the inputs if this
  // month is waiting to be updated (or the user came here to log it).
  useEffect(() => {
    flushCommit();
    setNoteOpen(false);
    const past = !isFutureMonth(month) && month !== currentMonthKey();
    if (past && state.backfillIntent && !isDemo) {
      setState(s => ({ ...s, backfillIntent: false }));
      if (state.accounts.length === 0) { setUpdating(false); setEditor({ type:"account", defaultKind:"asset" }); return; }
      returnToCurrentRef.current = true;
      setUpdating(true);
      return;
    }
    if (!past) returnToCurrentRef.current = false;
    setUpdating(needsUpdate);
  }, [month]);

  useEffect(() => { if (needsUpdate) setUpdating(true); }, [needsUpdate]);

  const displayedAccounts = (hasSaved ? selectedSnapshot.accounts : state.accounts) || [];
  // Added this month (earlier months only hold a $0 placeholder, or nothing):
  // "New this month", never a gain or a loss.
  const newIds = newAccountIds(state, month, displayedAccounts);
  const rows = displayedAccounts.map(account => {
    const prevAccount = prevSnapshot?.accounts?.find(a => a.id === account.id);
    const refAccount = refSnapshot?.accounts?.find(a => a.id === account.id);
    const isNew = newIds.has(account.id);
    return {
      ...account,
      previous: prevAccount ? Number(prevAccount.balance || 0) : 0,
      noPrevious: !prevAccount || isNew,
      refBalance: refAccount && !isNew ? Number(refAccount.balance || 0) : null,
      reviewed: !!reviewedIds && reviewedIds.includes(account.id)
    };
  });
  const assets = rows.filter(a => a.kind === "asset");
  const debts = rows.filter(a => a.kind === "debt");
  const groupTotal = (list) => list.reduce((s, a) => s + Number(a.balance || 0), 0);

  const updateBalance = (id, value) => {
    if (isDemo) return readOnlyDemoAlert();
    setState(s => setMonthBalance(s, month, id, value));
    scheduleCommit();
  };

  const markSame = (id) => {
    if (isDemo) return readOnlyDemoAlert();
    setState(s => sameAsLastMonth(s, month, id));
    scheduleCommit();
  };

  const updateNote = (value) => {
    if (isDemo) return readOnlyDemoAlert();
    setState(s => setMonthNote(s, month, value));
    scheduleCommit();
  };

  const openAccount = (account) => {
    if (isDemo) return readOnlyDemoAlert();
    flushCommit();
    const live = state.accounts.find(a => a.id === account.id) || account;
    // Name, icon and type from the live account; balance from the month on screen.
    setEditor({ type:"account", item:{ ...live, balance:account.balance }, defaultKind:account.kind, month });
  };

  const startUpdating = () => {
    if (isDemo) return readOnlyDemoAlert();
    if (state.accounts.length === 0) { setEditor({ type:"account", defaultKind:"asset" }); return; }
    setUpdating(true);
  };

  const finishUpdating = () => {
    flushCommit();
    setUpdating(false);
    // Logged a past month from the current one: take them back to "now".
    if (returnToCurrentRef.current && isPastMonth) {
      returnToCurrentRef.current = false;
      setState(s => ({ ...s, selectedMonth: currentMonthKey() }));
    }
  };

  const logPastMonth = () => {
    if (isDemo) return readOnlyDemoAlert();
    if (state.accounts.length === 0) { setEditor({ type:"account", defaultKind:"asset" }); return; }
    flushCommit();
    // Same path as the Overview backfill prompt, so there's no second question.
    setState(s => ({ ...s, selectedMonth: addMonths(s.selectedMonth, -1), backfillIntent: true }));
  };

  const openAddAccount = () => {
    if (isDemo) return readOnlyDemoAlert();
    flushCommit();
    setEditor({ type:"account", defaultKind:"asset" });
  };

  const showInputs = updating && !isDemo && state.accounts.length > 0;
  const firstMonth = !prevSnapshot;
  const refLabel = refKey === prevKey ? "last month" : monthName(refKey || prevKey);
  const groupSub = firstMonth
    ? (isCurrent && !refKey ? "First month, so nothing to compare yet" : `Nothing saved for ${monthName(prevKey)} to compare with`)
    : `Compared with ${monthName(prevKey)}`;
  const hasAnything = state.accounts.length > 0 || displayedAccounts.length > 0;

  return (
    <div className="screen acc-page">
      <ScreenTitle title="Accounts" sub="Assets and debts" setMenuOpen={setMenuOpen} />
      <MonthBar state={state} setState={setState} thin />

      {state.accounts.length > 0 && !isDemo && (
        <div className="acc-actions">
          {showInputs ? (
            <button type="button" className="acc-btn acc-btn-primary" onClick={finishUpdating}><Check size={17} strokeWidth={2.6} aria-hidden="true" />Done</button>
          ) : (
            <button type="button" className="acc-btn acc-btn-primary" onClick={startUpdating}><Pencil size={16} aria-hidden="true" />Update balances</button>
          )}
          {isCurrent && !showInputs && (
            <button type="button" className="acc-btn acc-btn-ghost" onClick={logPastMonth}><CalendarPlus size={16} aria-hidden="true" />Log past month</button>
          )}
          <span className={`acc-save ${saveStatus || ""}`} role="status" aria-live="polite">
            {saveStatus === "saving" ? "Saving…" : saveStatus === "saved" ? <><Check size={13} strokeWidth={3} aria-hidden="true" />Saved</> : ""}
          </span>
        </div>
      )}

      {/* New month: the page's main job, said plainly. */}
      {isCurrent && progress && showInputs && (reviewedIds || !hasSaved) && (
        <div className={`acc-prompt ${progress.complete ? "done" : ""}`}>
          <div className="acc-prompt-head">
            <strong>{progress.complete ? `${monthName(month)} is up to date` : `Time to update ${monthName(month)}`}</strong>
            <span>{progress.done} of {progress.total} updated</span>
          </div>
          <div className="acc-progress" aria-hidden="true"><i style={{ width:`${Math.round(progress.done / progress.total * 100)}%` }} /></div>
          <p>{progress.complete
            ? "All saved. History, Insights and your goals now use these balances."
            : `Change any balance that moved, or tap “Same as ${refLabel}”. Each change saves as you go.`}</p>
        </div>
      )}

      {isPastMonth && !hasSaved && !showInputs && state.accounts.length > 0 && !isDemo && (
        <div className="acc-inline-card">
          <CalendarDays size={20} aria-hidden="true" />
          <div>
            <strong>No balances saved for {monthLabel(month)}</strong>
            <p>The figures below are today's balances.</p>
          </div>
          <button type="button" className="acc-btn acc-btn-primary small" onClick={startUpdating}>Add them</button>
        </div>
      )}

      {isPastMonth && showInputs && (
        <p className="acc-hint">Enter balances as they were at the end of {monthLabel(month)}. Each change saves as you go{hasSaved ? "." : ", and today's balances stay as they are."}</p>
      )}

      {!hasAnything ? (
        <EmptyState icon="💼" title="No accounts yet" text="Add assets and debts to calculate net worth." action="Add account" onClick={openAddAccount}/>
      ) : (
        <>
          <AccountGroup title="Assets" sub={groupSub} total={groupTotal(assets)} accounts={assets} showInputs={showInputs}
            firstMonth={firstMonth} refLabel={refLabel} onOpen={openAccount} onBalance={updateBalance} onSame={markSame} monthKey={month} />
          <AccountGroup title="Debts" sub={groupSub} total={groupTotal(debts)} accounts={debts} showInputs={showInputs}
            firstMonth={firstMonth} refLabel={refLabel} onOpen={openAccount} onBalance={updateBalance} onSame={markSame} monthKey={month} />

          {!isPro && !isDemo && state.accounts.length >= PRO_LIMITS.accounts - 2 && (
            <div className="free-usage-row">
              <span>
                <strong>{Math.min(state.accounts.length, PRO_LIMITS.accounts)} of {PRO_LIMITS.accounts}</strong> free accounts used
                <small> · assets and debts count together</small>
              </span>
              <button type="button" onClick={() => showUpgrade?.("accounts")}>Get more</button>
            </div>
          )}

          <section className="card acc-totals">
            <button type="button" onClick={()=>setHistoryMetric("assets")}><span>Assets in {monthName(month)}</span><strong>{money(totals.assets)}</strong><ChevronRight size={16} aria-hidden="true" /></button>
            <button type="button" onClick={()=>setHistoryMetric("debts")}><span>Debts in {monthName(month)}</span><strong>{money(totals.debts)}</strong><ChevronRight size={16} aria-hidden="true" /></button>
            <button type="button" className="net" onClick={()=>setHistoryMetric("net")}>
              <span>Net worth</span>
              <strong className={totals.net < 0 ? "neg" : ""}>{totals.net < 0 ? `${MINUS}${money(Math.abs(totals.net))}` : money(totals.net)}</strong>
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </section>

          {isDemo ? (selectedSnapshot?.note ? (
            <div className="acc-note"><NotebookPen size={16} aria-hidden="true" /><span className="has-note">{selectedSnapshot.note}</span></div>
          ) : null) : noteOpen ? (
            <div className="acc-note open">
              <div className="acc-note-head">
                <span><NotebookPen size={15} aria-hidden="true" /> Note for {monthName(month)}</span>
                <button type="button" onClick={() => { flushCommit(); setNoteOpen(false); }}>Done</button>
              </div>
              <textarea
                key={month}
                autoFocus
                aria-label={`Note for ${monthLabel(month)}`}
                placeholder="A bonus, a big purchase, a market dip…"
                defaultValue={selectedSnapshot?.note || ""}
                onChange={e => updateNote(e.target.value)}
              />
            </div>
          ) : (
            <button type="button" className="acc-note" onClick={() => setNoteOpen(true)}>
              <NotebookPen size={16} aria-hidden="true" />
              <span className={selectedSnapshot?.note ? "has-note" : ""}>{selectedSnapshot?.note || `Add a note for ${monthName(month)}`}</span>
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          )}
        </>
      )}

      {state.accounts.length > 0 && !showInputs && (
        <button className="fab" onClick={openAddAccount} aria-label="Add an asset or debt">
          <Plus size={34}/>
        </button>
      )}
    </div>
  );
}

function AccountGroup({ title, sub, total, accounts, showInputs, firstMonth, refLabel, onOpen, onBalance, onSame, monthKey }) {
  return (
    <section className="card acc-group">
      <header>
        <div>
          <h2>{title} <small>{accounts.length}</small></h2>
          <p>{sub}</p>
        </div>
        <strong className="acc-group-total">{money(total)}</strong>
      </header>
      {accounts.length === 0 && <p className="acc-empty">No {title.toLowerCase()} yet.</p>}
      {accounts.map(a => showInputs
        ? <AccountInputRow key={a.id} a={a} refLabel={refLabel} onBalance={onBalance} onSame={onSame} onOpen={onOpen} monthKey={monthKey} />
        : <AccountRow key={a.id} a={a} firstMonth={firstMonth} onOpen={onOpen} />)}
    </section>
  );
}

function deltaFor(a) {
  const delta = Number(a.balance || 0) - Number(a.previous || 0);
  // Colour by impact: a falling debt is good. Spending from a cash account
  // isn't bad news, so cash drops stay neutral.
  const isGood = a.kind === "debt" ? delta < 0 : delta > 0;
  const neutralDrop = a.kind === "asset" && delta < 0 && isCash(a);
  const cls = delta === 0 ? "flat" : isGood ? "up" : neutralDrop ? "flat" : "down";
  const text = delta === 0 ? "No change" : `${delta > 0 ? "+" : MINUS}${money(Math.abs(delta))}`;
  return { cls, text };
}

function AccountRow({ a, firstMonth, onOpen }) {
  const d = a.noPrevious ? null : deltaFor(a);
  return (
    <button type="button" className="acc-row" onClick={() => onOpen(a)} aria-label={`${a.name}, ${money(a.balance)}. Open account`}>
      <span className={`round-icon ${a.kind === "debt" ? "debt" : "asset"}`}><AppIcon icon={a.icon} fallback={a.kind==="debt" ? "💳" : "💼"} /></span>
      <span className="acc-row-main">
        <strong>{a.name}</strong>
        {d ? <span className={`acc-delta ${d.cls}`}>{d.text}</span> : !firstMonth && <span className="acc-delta flat">New this month</span>}
      </span>
      <span className="acc-row-balance">{money(a.balance)}</span>
      <ChevronRight className="acc-row-chev" size={16} aria-hidden="true" />
    </button>
  );
}

function AccountInputRow({ a, refLabel, onBalance, onSame, onOpen, monthKey }) {
  const hasRef = a.refBalance !== null;
  const same = hasRef && Number(a.balance || 0) === a.refBalance;
  return (
    <div className={`acc-row editing ${a.reviewed ? "reviewed" : ""}`}>
      <button type="button" className={`round-icon ${a.kind === "debt" ? "debt" : "asset"}`} onClick={() => onOpen(a)} aria-label={`Open ${a.name}`}>
        <AppIcon icon={a.icon} fallback={a.kind==="debt" ? "💳" : "💼"} />
      </button>
      <strong className="acc-edit-name">{a.name}</strong>
      <BalanceInput value={a.balance} onChange={v => onBalance(a.id, v)} label={`${a.name} balance for ${monthLabel(monthKey)}`} />
      <span className="acc-ref">
        {!hasRef ? (
          <span>New account</span>
        ) : a.reviewed ? (
          <span className="acc-done"><Check size={13} strokeWidth={3} aria-hidden="true" />{same ? `Same as ${refLabel}` : `Updated · was ${money(a.refBalance)}`}</span>
        ) : (
          <>
            <span>{refLabel === "last month" ? "Was" : `${refLabel}:`} {money(a.refBalance)}</span>
            <button type="button" className="acc-same" onClick={() => onSame(a.id)}>Same as {refLabel}</button>
          </>
        )}
      </span>
    </div>
  );
}

export function DonutCard({ title, kind, accounts }) {
  const total = accounts.reduce((s,a)=>s+Number(a.balance||0),0);
  const colors = kind === "asset" ? ["#3fa463","#63b77c","#91cda3","#c0e2ca"] : ["#e5292f","#ea5358","#f07d82","#f6a6a9"];
  const data = accounts.map((a, i)=>({ name:a.name, value:Number(a.balance||0), color:colors[i%colors.length] })).filter(d=>d.value>0);

  return (
    <Card className="donut-card">
      <h2>{title}</h2>
      {data.length ? (
        <div className="donut-layout">
          <div className="donut-wrap">
            {/* The legend beside it carries the same numbers for screen readers. */}
            <div aria-hidden="true">
            <ResponsiveContainer width="100%" height={170}>
              <PieChart>
                <Pie data={data} dataKey="value" innerRadius={48} outerRadius={78} paddingAngle={0} rootTabIndex={-1}>
                  {data.map((d,i)=><Cell key={d.name} fill={d.color}/>)}
                </Pie>
              </PieChart>
            </ResponsiveContainer>
            </div>
            <div className="donut-center" role="img" aria-label={`Total ${kind==="debt" ? "-" : ""}${money(total)}`}><b className={kind==="debt"?"danger":""} aria-hidden="true">{kind==="debt" ? "-" : ""}{shortMoney(total)}</b><span aria-hidden="true">total</span></div>
          </div>
          <div className="donut-legend">
            {data.map(d=>(
              <div key={d.name}><i style={{background:d.color}}></i><span>{d.name}</span><b className={kind==="debt"?"danger":""}>{kind==="debt" ? "-" : ""}{money(d.value)}</b></div>
            ))}
          </div>
        </div>
      ) : <p className="muted">No {kind === "asset" ? "assets" : "debts"} in this snapshot.</p>}
    </Card>
  );
}
