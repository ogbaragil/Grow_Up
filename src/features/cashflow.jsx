import React, { useState } from "react";
import { Plus, Pencil, Trash2, ChevronDown, ChevronUp, ArrowDown, ArrowUp } from "lucide-react";
import { Card, ScreenTitle } from "../components/ui";
import { formatDate, relativeDate } from "../lib/dates";
import { money, signedMoney } from "../lib/money";
import { frequencyLabel, monthlyEquivalent, recurringCashflowTransactions, upcomingTransactions } from "../lib/transactions";
import { AppIcon } from "../components/AppIcon";

export const ENVELOPE_COLORS = [
  "#3fa463","#5cb85c","#8bc34a","#cddc39",
  "#ffc107","#ff9800","#ff5722","#f44336",
  "#e91e63","#9c27b0","#42a5f5","#607d8b"
];

export function SpendingEnvelopeCard({ recurringExpenses, totalExpenses, totalIncome }) {
  const surplus = Math.max(0, totalIncome - totalExpenses);

  // Ranked list, biggest first. Surplus isn't spending, so it isn't a row.
  const envelopes = recurringExpenses
    .map(t => ({ name: t.name, icon: t.icon || "💳", amount: monthlyEquivalent(t) }))
    .filter(e => e.amount > 0)
    .sort((a, b) => b.amount - a.amount);

  if (envelopes.length < 1) return null;

  const total = envelopes.reduce((s, e) => s + e.amount, 0);
  const top = envelopes[0].amount || 1;

  return (
    <Card className="cf-spend-card">
      <div className="cf-spend-head">
        <h2>Where your money goes</h2>
        <p>{money(total)} a month across {envelopes.length} {envelopes.length === 1 ? "bill" : "bills"}</p>
      </div>
      <ol className="cf-spend-list">
        {envelopes.map((e, i) => {
          const pct = Math.round((e.amount / total) * 100);
          return (
            <li key={`${e.name}-${i}`} className="cf-spend-row">
              <span className="cf-spend-icon"><AppIcon icon={e.icon} fallback="💳" /></span>
              <div className="cf-spend-main">
                <div className="cf-spend-line">
                  <strong>{e.name}</strong>
                  <b>{money(e.amount)}</b>
                </div>
                <div className="cf-spend-bar" aria-hidden="true"><i style={{ width: `${Math.max(3, (e.amount / top) * 100)}%` }} /></div>
                <small>{pct}% of spending</small>
              </div>
            </li>
          );
        })}
      </ol>
      {surplus > 0 && <p className="cf-spend-foot">{money(surplus)} a month is left over after these.</p>}
    </Card>
  );
}

export function CashFlow({ state, setState, totals, setEditor, setMenuOpen }) {
  const [lookAhead, setLookAhead] = useState(7);
  const next = upcomingTransactions(state.transactions, lookAhead);
  const recurringIncome = recurringCashflowTransactions(state.transactions, "income");
  const recurringExpenses = recurringCashflowTransactions(state.transactions, "expense");

  // Income vs expenses summary
  const income = Number(totals.income || 0);
  const expenses = Number(totals.expenses || 0);

  if (state.transactions.length === 0) {
    return (
      <div className="screen">
        <ScreenTitle title="Cash Flow" sub="See what's coming in and what's going out." setMenuOpen={setMenuOpen} />
        <Card>
          <h2>Your cash flow, at a glance</h2>
          <p className="muted">Add recurring income and expenses to see your monthly surplus, upcoming bills, and a breakdown of where your money goes.</p>
          <div style={{margin:"18px 0 6px"}}>
            {[
              { icon:"💵", name:"Salary", sub:"monthly · income", amount:"+$5,000", income:true },
              { icon:"🏡", name:"Rent", sub:"monthly · expense", amount:"-$1,800", income:false },
              { icon:"📱", name:"Phone plan", sub:"monthly · expense", amount:"-$45", income:false }
            ].map(ex => (
              <div key={ex.name} className="transaction-row" style={{opacity:0.6}}>
                <div className={`round-icon ${ex.income ? "asset" : "debt"}`}><AppIcon icon={ex.icon} /></div>
                <div className="row-main">
                  <strong>{ex.name}</strong>
                  <span>{ex.sub}</span>
                </div>
                <strong className={ex.income ? "success" : "danger"}>{ex.amount}</strong>
              </div>
            ))}
          </div>
          <div style={{textAlign:"center"}}><button className="empty-state-btn" onClick={()=>setEditor({ type:"transaction" })}><Plus size={18}/>Add income or a bill</button></div>
        </Card>
      </div>
    );
  }

  return (
    <div className="screen">
      <ScreenTitle title="Cash Flow" sub="See what's coming in and what's going out." setMenuOpen={setMenuOpen} />

      {(income > 0 || expenses > 0) && (() => {
        const left = income - expenses;
        const spentPct = income > 0 ? Math.min(100, Math.round((expenses / income) * 100)) : 100;
        return (
          <Card className="cf-summary">
            <div className="cf-income-header">
              <span className="cf-income-label">Monthly income</span>
              <strong className="cf-income-value">{money(income)}</strong>
            </div>
            <div className="cf-split-bar" role="img" aria-label={`${spentPct}% of income goes to expenses`}>
              <i className="spent" style={{ width: `${spentPct}%` }} />
              {left > 0 && <i className="left" style={{ width: `${100 - spentPct}%` }} />}
            </div>
            <div className="cf-split-legend">
              <div><span><i className="spent" />Expenses · {spentPct}%</span><b>-{money(expenses)}</b></div>
              <div><span><i className="left" />{left >= 0 ? "Left over" : "Shortfall"}{income > 0 && left > 0 ? ` · ${100 - spentPct}%` : ""}</span><b className={left >= 0 ? "success" : "danger"}>{signedMoney(left)}</b></div>
            </div>
          </Card>
        );
      })()}

      <Card>
        <div className="lookahead-pills">
          {[7, 14, 30].map(d => (
            <button
              key={d}
              className={lookAhead === d ? "lookahead-pill active" : "lookahead-pill"}
              onClick={() => setLookAhead(d)}
            >{d} days</button>
          ))}
        </div>
        <div className="section-title"><h2>Next {lookAhead} days</h2><b>{next.length} upcoming</b></div>
        {next.length ? next.map(t => <TransactionRow key={t.id + (t.occurrenceDate||"")} t={t} setEditor={setEditor}/>) : <p className="muted">Nothing due in this window.</p>}
      </Card>

      <TransactionGroup title={`Recurring income (${recurringIncome.length})`} total={totals.income} color="success" txns={recurringIncome} setEditor={setEditor} setState={setState}/>
      <TransactionGroup title={`Recurring expenses (${recurringExpenses.length})`} total={totals.expenses} color="danger" txns={recurringExpenses} setEditor={setEditor} setState={setState}/>

      {recurringExpenses.length >= 1 && (
        <SpendingEnvelopeCard
          recurringExpenses={recurringExpenses}
          totalExpenses={totals.expenses}
          totalIncome={totals.income}
        />
      )}

      <button className="fab" aria-label="Add cash flow item" onClick={()=>setEditor({ type:"transaction" })}><Plus size={34}/></button>
    </div>
  );
}

export function TransactionGroup({ title, total, color, txns, setEditor, setState }) {
  const [open, setOpen] = useState(false);
  return (
    <Card>
      <div className="section-title" style={{cursor:"pointer"}} onClick={() => setOpen(v => !v)}>
        <div>
          <h2>{title}</h2>
          <p className={color} style={{margin:"2px 0 0",fontSize:"14px"}}>Total monthly: {money(total)}</p>
        </div>
        {open ? <ChevronUp size={20}/> : <ChevronDown size={20}/>}
      </div>
      {open && (
        <div style={{marginTop:"12px"}}>
          {txns.length ? txns.map(t => <TransactionRow key={t.id} t={t} setEditor={setEditor} setState={setState} controls />) : <p className="muted">None yet.</p>}
        </div>
      )}
    </Card>
  );
}

// "Today", "Tomorrow", "In 3 days" for the coming week; a short date after that.
function shortWhen(iso) {
  const rel = relativeDate(iso);
  if (rel === "today" || rel === "tomorrow") return rel[0].toUpperCase() + rel.slice(1);
  const m = /^in (\d+) days$/.exec(rel);
  if (m && Number(m[1]) <= 6) return `In ${m[1]} days`;
  const d = new Date(iso);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString("en-AU", sameYear ? { weekday: "short", day: "numeric", month: "short" } : { day: "numeric", month: "short", year: "numeric" });
}

export function TransactionRow({ t, setEditor, setState, controls=false }) {
  const del = () => {
    if (setState) setState(s => ({ ...s, transactions: s.transactions.filter(x => x.id !== t.id) }));
  };
  return (
    <div className="transaction-row">
      <div className={`round-icon ${t.type === "income" ? "asset" : "debt"}`}><AppIcon icon={t.icon} fallback={t.type==="income" ? "💵" : "💳"} /></div>
      <div className="row-main">
        <strong>{t.name}</strong>
        <span>{t.dateUnknown ? "Date not set" : shortWhen(t.occurrenceDate || t.date)} · {frequencyLabel(t.frequency || (t.recurring ? "monthly" : "oneOff"))}{t.endsOn ? ` · ends ${formatDate(t.endsOn)}` : ""}</span>
      </div>
      <strong className={t.type === "income" ? "success" : "danger"}>{t.type === "income" ? "+" : "-"}{money(t.amount)}</strong>
      {controls && (
        <div className="txn-row-actions">
          <button className="icon-btn" aria-label={`Edit ${t.name}`} onClick={()=>setEditor({ type:"transaction", item:t })}><Pencil size={18}/></button>
          <button className="icon-btn danger" aria-label={`Delete ${t.name}`} onClick={del}><Trash2 size={18}/></button>
        </div>
      )}
    </div>
  );
}

export function CompactTxn({ t }) {
  const d = new Date(t.occurrenceDate || t.displayDate || t.date);
  return (
    <div className="compact-txn">
      <strong>{d.toLocaleString("en-AU", { weekday:"short", day:"numeric", month:"short" })}</strong>
      <span><AppIcon icon={t.icon} fallback="💳" /></span>
      <p>{t.name}</p>
      <b className={t.type === "income" ? "success" : "danger"}>{money(t.amount)} {t.type === "expense" ? <ArrowDown size={13} strokeWidth={2.6} aria-hidden="true" /> : <ArrowUp size={13} strokeWidth={2.6} aria-hidden="true" />}</b>
    </div>
  );
}



