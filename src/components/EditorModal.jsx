import React, { useState } from "react";
import { useScrollLock } from "../hooks/useScrollLock";
import { Trash2, X } from "lucide-react";
import { AppIcon, ICON_CHOICES, iconFor, iconLabel } from "./AppIcon";
import { PRO_LIMITS } from "../config";
import { goalColorForType, goalIconForType } from "../lib/goals";
import { money } from "../lib/money";
import { monthKey, monthLabel } from "../lib/dates";
import { BalanceInput } from "./BalanceInput";
import { useConfirm } from "../context/ToastContext";
import { closeAccount, commitMonth, deleteAccountEverywhere, referenceMonth, setMonthBalance } from "../state/monthBalances";
import { ACCOUNT_SUBTYPE_OPTIONS, inferAccountSubtype, safeId, userInterestRate, validInterestRate } from "../state/normalize";

const EDITOR_NOUN = { account: "account", transaction: "cash flow item", goal: "goal" };

export const ACCOUNT_PRESETS = {
  asset: [
    { name:"Savings Account",    icon:"🏦", subtype:"savings" },
    { name:"Everyday Account",   icon:"💳", subtype:"savings" },
    { name:"Investment Account", icon:"📈", subtype:"investment" },
    { name:"Retirement fund",    icon:"🏛️", subtype:"super" },
    { name:"Property",           icon:"🏠", subtype:"property" },
    { name:"Emergency Fund",     icon:"🛡️", subtype:"emergency" },
    { name:"Crypto",             icon:"₿",  subtype:"investment" },
    { name:"Term Deposit",       icon:"🔒", subtype:"savings" },
  ],
  debt: [
    { name:"Credit Card",        icon:"💳", subtype:"credit_card" },
    { name:"Home Loan",          icon:"🏠", subtype:"loan" },
    { name:"Car Loan",           icon:"🚗", subtype:"loan" },
    { name:"Personal Loan",      icon:"📋", subtype:"loan" },
    { name:"Student Loan",       icon:"🎓", subtype:"loan" },
    { name:"Buy Now Pay Later",  icon:"🛍️", subtype:"credit_card" },
    { name:"Tax Debt",           icon:"🏛️", subtype:"other" },
    { name:"Medical Debt",       icon:"🏥", subtype:"other" },
  ]
};

export const TRANSACTION_PRESETS = {
  income: [
    { name:"Salary",           icon:"💵", frequency:"monthly" },
    { name:"Freelance",        icon:"💻", frequency:"monthly" },
    { name:"Rental Income",    icon:"🏠", frequency:"monthly" },
    { name:"Dividends",        icon:"📈", frequency:"quarterly" },
    { name:"Side Business",    icon:"🏪", frequency:"monthly" },
    { name:"Government Benefit",icon:"🏛️",frequency:"fortnightly" },
    { name:"Child Support",    icon:"👨‍👩‍👧", frequency:"monthly" },
    { name:"Interest",         icon:"🏦", frequency:"monthly" },
  ],
  expense: [
    { name:"Rent / Mortgage",  icon:"🏠", frequency:"monthly" },
    { name:"Groceries",        icon:"🛒", frequency:"weekly" },
    { name:"Car Insurance",    icon:"🚗", frequency:"monthly" },
    { name:"Health Insurance", icon:"🏥", frequency:"monthly" },
    { name:"Phone Plan",       icon:"📱", frequency:"monthly" },
    { name:"Internet",         icon:"🌐", frequency:"monthly" },
    { name:"Electricity",      icon:"⚡", frequency:"monthly" },
    { name:"Streaming",        icon:"📺", frequency:"monthly" },
    { name:"Gym",              icon:"🏋️", frequency:"monthly" },
    { name:"Fuel",             icon:"⛽", frequency:"weekly" },
    { name:"Subscriptions",    icon:"🔄", frequency:"monthly" },
    { name:"Childcare",        icon:"👶", frequency:"weekly" },
  ]
};

export const GOAL_PRESETS = [
  { name:"Pay off credit card",     icon:"💳", goalType:"debtPayoff",    color:"red" },
  { name:"Buy a home",              icon:"🏠", goalType:"accountGrowth", color:"green" },
  { name:"Emergency fund",          icon:"🛡️", goalType:"savings",       color:"blue" },
  { name:"Reach $100K",             icon:"💎", goalType:"netWorth",      color:"green" },
  { name:"Pay off car loan",        icon:"🚗", goalType:"debtPayoff",    color:"red" },
  { name:"Investment portfolio",    icon:"📈", goalType:"accountGrowth", color:"purple" },
  { name:"Holiday fund",            icon:"✈️", goalType:"savings",       color:"blue" },
  { name:"Financial independence",  icon:"🔥", goalType:"fire",          color:"gold" },
];

export const COMMON_EMOJIS = [
  "💵","💳","🏦","🏠","🚗","📈","🏛️","🛡️","💻","🎓","🏥","📱",
  "⚡","🌐","🛒","⛽","📺","🏋️","✈️","🔒","₿","🏪","👶","🔄",
  "💎","🚀","🎯","⚡","🌱","🧾","📋","🎁","🏆","💼","🏗️","🛍️",
];

export function QuickAddPicker({ presets, onSelect }) {
  return (
    <div className="quickadd-grid">
      {presets.map(p => (
        <button key={p.name} type="button" className="quickadd-chip" onClick={() => onSelect(p)}>
          <span className="quickadd-icon"><AppIcon icon={p.icon} /></span>
          <span>{p.name}</span>
        </button>
      ))}
    </div>
  );
}

// Icon picker. Values are still stored as emoji (see AppIcon.jsx) and drawn
// as Lucide icons. A custom value typed before this change still shows.
export function EmojiPicker({ value, onChange }) {
  const [open, setOpen] = useState(false);
  const known = !!iconFor(value);
  return (
    <div className="emoji-picker-wrap icon-picker">
      <div className="emoji-input-row">
        <span className="icon-picker-current" aria-hidden="true"><AppIcon icon={value} fallback="🎯" /></span>
        <span className="icon-picker-name">{value ? (known ? iconLabel(value) : "Custom") : "Default icon"}</span>
        <button type="button" className="emoji-grid-toggle" aria-expanded={open} onClick={() => setOpen(v => !v)}>
          {open ? "Close" : "Change"}
        </button>
      </div>
      {open && (
        <div className="emoji-grid icon-grid" role="listbox" aria-label="Choose an icon">
          {ICON_CHOICES.map(e => (
            <button key={e} type="button" role="option" aria-selected={e === value} aria-label={iconLabel(e)}
              className={e === value ? "selected" : ""} onClick={() => { onChange(e); setOpen(false); }}>
              <AppIcon icon={e} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function EditorModal({ editor, setEditor, state, setState, autoSaveMonthSnapshot, totals, isPro, showUpgrade, requestBackupSoon }) {
  useScrollLock(true);
  const showConfirm = useConfirm();
  const item = editor.item || {};
  const isNew = !item.id;
  const [presetPicked, setPresetPicked] = useState(!isNew || !!editor.prefilled);

  // Free tier limit check — block before showing form for new items
  if (isNew && !isPro) {
    if (editor.type === "account" && (state.accounts || []).length >= PRO_LIMITS.accounts) {
      showUpgrade?.("accounts");
      setEditor(null);
      return null;
    }
    if (editor.type === "goal" && (state.goals || []).filter(g => !g.archived).length >= PRO_LIMITS.goals) {
      showUpgrade?.("goals");
      setEditor(null);
      return null;
    }
    if (editor.type === "transaction" && (state.transactions || []).length >= PRO_LIMITS.transactions) {
      showUpgrade?.("transactions");
      setEditor(null);
      return null;
    }
  } // skip preset screen when editing
  const [form, setForm] = useState({
    name:item.name || "",
    icon:item.icon || "",
    kind:item.kind || editor.defaultKind || "asset",
    subtype:item.subtype || inferAccountSubtype(item),
    balance:item.balance || "",
    previous:item.previous || "",
    interestRate:userInterestRate(item) !== null ? String(userInterestRate(item)) : "",
    type:item.type || "expense",
    amount:item.amount || "",
    date:item.date ? item.date.slice(0,10) : new Date().toISOString().slice(0,10),
    recurring:item.recurring || false,
    frequency:item.frequency || (item.recurring ? "monthly" : "oneOff"),
    endsOn:item.endsOn || "",
    goalType:item.goalType || "netWorth",
    accountId:item.accountId || "",
    account:item.account || "",
    current:item.current || "",
    start:item.start || item.startAmount || "",
    target:item.target ?? "",
    deadline:item.deadline || "",
    color:item.color || "green"
  });

  const change = (k,v) => setForm(f => ({ ...f, [k]:v }));

  const applyPreset = (p) => {
    const expenseBased = p.goalType === "fire" && totals
      ? Math.round(Number(totals.expenses || 0) * 12 * 25)
      : 0;
    setForm(f => ({
      ...f,
      name: p.name || f.name,
      icon: p.icon || f.icon,
      ...(p.subtype   && { subtype:   p.subtype }),
      ...(p.frequency && { frequency: p.frequency, recurring: p.frequency !== "oneOff" }),
      ...(p.goalType  && { goalType:  p.goalType }),
      ...(p.color     && { color:     p.color }),
      ...(expenseBased > 0 && { target: expenseBased }),
    }));
    setPresetPicked(true);
  };

  const save = async () => {
    let nextStateForAutoSave = null;
    if (editor.type === "account") {
      const acct = {
        id:item.id || safeId(),
        name:form.name || "Account",
        icon:form.icon || (form.kind === "debt" ? "💳" : "💼"),
        kind:form.kind,
        subtype:form.subtype || "other",
        balance:Number(form.balance || 0),
        previous:Number(item.previous || 0),
        // Debts only. Blank (or an asset) clears it: undefined is dropped
        // when the state is saved, so the account falls back to a typical rate.
        interestRate:form.kind === "debt" && validInterestRate(form.interestRate) ? Math.round(Number(form.interestRate) * 100) / 100 : undefined,
        // Marks the rate as the user's own choice, so a typed 0 means "no
        // interest" rather than an old default.
        interestRateSet:form.kind === "debt" && validInterestRate(form.interestRate) ? true : undefined
      };
      const isNew = !item.id;
      // Editing: the sheet's balance belongs to the month on screen
      // (editor.month), so name/icon/type change everywhere and the balance
      // is written to that month only, below. Live balances never take a
      // past month's figure.
      const balanceMonth = editor.month || monthKey();
      const accounts = item.id
        ? state.accounts.map(a => a.id === item.id ? { ...a, ...acct, balance:a.balance, previous:a.previous } : a)
        : [...state.accounts, acct];

      // For new accounts, inject into PAST snapshots with balance 0 so users
      // can navigate back and fill in historical balances. The current (and
      // any future) month keeps the balance the user just entered — otherwise
      // the new balance is immediately overwritten by the zero placeholder.
      // For edits, only update snapshots that already contain that account.
      const nowKey = monthKey();
      let monthSnapshots = { ...(state.monthSnapshots || {}) };
      Object.keys(monthSnapshots).forEach(key => {
        const snap = monthSnapshots[key];
        const snapAccounts = snap.accounts || [];
        const alreadyExists = snapAccounts.some(a => a.id === acct.id);

        let updatedAccounts;
        if (isNew && !alreadyExists) {
          const injectBalance = key.localeCompare(nowKey) >= 0 ? acct.balance : 0;
          updatedAccounts = [...snapAccounts, { ...acct, balance: injectBalance, previous: 0 }];
        } else if (!isNew && alreadyExists) {
          // Propagate metadata (name, icon, type) everywhere, but only update
          // the balance from the current month forward — past months keep
          // their saved history.
          const isPast = key.localeCompare(nowKey) < 0;
          updatedAccounts = snapAccounts.map(a =>
            a.id === acct.id ? { ...a, ...acct, balance: a.balance, previous: a.previous } : a
          );
        } else {
          return; // nothing to change for this snapshot
        }

        const assets = updatedAccounts.filter(a => a.kind === "asset").reduce((sum, a) => sum + Number(a.balance || 0), 0);
        const debts  = updatedAccounts.filter(a => a.kind === "debt").reduce((sum, a) => sum + Number(a.balance || 0), 0);
        monthSnapshots[key] = {
          ...snap,
          accounts: updatedAccounts,
          assets,
          debts,
          net: assets - debts,
          updatedAt: snap.updatedAt // preserve original timestamp — this is a structural migration, not an edit
        };
      });

      nextStateForAutoSave = { ...state, accounts, monthSnapshots };

      if (!isNew) {
        const balanceChanged = Number(form.balance || 0) !== Number(item.balance || 0);
        let next = nextStateForAutoSave;
        if (balanceChanged) next = commitMonth(setMonthBalance(next, balanceMonth, acct.id, Number(form.balance || 0)), balanceMonth);
        setState(next);
        requestBackupSoon?.();
        nextStateForAutoSave = null; // saved directly; no snapshot re-save or toast needed
      } else {
        // First account added in a new month that already has history: start
        // this month's "Time to update" progress with the new account counted.
        // (It is injected into earlier months at $0, so it must not ask to be updated.)
        if (state.selectedMonth === nowKey && !monthSnapshots[nowKey] && referenceMonth(state, nowKey)) {
          nextStateForAutoSave = { ...nextStateForAutoSave, monthSnapshots: { ...monthSnapshots, [nowKey]: { reviewedIds: [acct.id] } } };
        } else if (Array.isArray(monthSnapshots[nowKey]?.reviewedIds)) {
          monthSnapshots[nowKey] = { ...monthSnapshots[nowKey], reviewedIds: [...monthSnapshots[nowKey].reviewedIds, acct.id] };
        }
        setState(nextStateForAutoSave);
      }
    }

    if (editor.type === "transaction") {
      const frequency = form.frequency || "oneOff";
      const tx = {
        id:item.id || safeId(),
        type:form.type,
        name:form.name || "Transaction",
        icon:form.icon || (form.type === "income" ? "💵" : "💳"),
        amount:Number(form.amount || 0),
        date:new Date(form.date).toISOString(),
        frequency,
        recurring:frequency !== "oneOff",
        endsOn: form.endsOn || null
      };
      setState(s => ({ ...s, transactions:item.id ? s.transactions.map(t => t.id === item.id ? tx : t) : [...s.transactions, tx] }));
    }

    if (editor.type === "goal") {
      const linkedAccount = state.accounts.find(a => a.id === form.accountId);
      const goal = {
        id:item.id || safeId(),
        name:form.name || "Goal",
        icon:form.icon || goalIconForType(form.goalType),
        goalType:form.goalType,
        accountId:form.accountId || "",
        account:linkedAccount?.name || form.account || (form.goalType === "netWorth" ? "Net Worth" : "Manual"),
        color:form.color || goalColorForType(form.goalType),
        current:Number(form.current || 0),
        start:Number(form.start || 0),
        target:Number(form.target || 0),
        deadline:form.deadline,
        open:item.open ?? true
      };
      setState(s => {
        nextStateForAutoSave = {
          ...s,
          goals:item.id
            ? (s.goals || []).map(g => g.id === item.id ? { ...g, ...goal, archived:g.archived, archivedAt:g.archivedAt } : g)
            : [...(s.goals || []), goal]
        };
        return nextStateForAutoSave;
      });
    }

    if (editor.type === "account" && autoSaveMonthSnapshot && nextStateForAutoSave) {
      await autoSaveMonthSnapshot(nextStateForAutoSave);
    }

    setEditor(null);
  };

  // ── Preset picker screen ───────────────────────────────────────────────────
  if (!presetPicked) {
    const presets =
      editor.type === "account"     ? ACCOUNT_PRESETS[form.kind === "debt" ? "debt" : "asset"] :
      editor.type === "transaction" ? TRANSACTION_PRESETS[form.type === "income" ? "income" : "expense"] :
      editor.type === "goal"        ? GOAL_PRESETS : [];
    return (
      <div className="modal-backdrop">
        <div className="editor-modal">
          <div className="modal-head">
            <h2>Add {EDITOR_NOUN[editor.type] || editor.type}</h2>
            <button onClick={() => setEditor(null)} aria-label="Close"><X/></button>
          </div>
          {editor.type === "account" && (
            <div className="preset-kind-toggle">
              <button type="button" className={form.kind === "asset" ? "active" : ""} onClick={() => change("kind","asset")}>Asset</button>
              <button type="button" className={form.kind === "debt"  ? "active" : ""} onClick={() => change("kind","debt")}>Debt</button>
            </div>
          )}
          {editor.type === "transaction" && (
            <div className="preset-kind-toggle">
              <button type="button" className={form.type === "income"  ? "active" : ""} onClick={() => change("type","income")}>Income</button>
              <button type="button" className={form.type === "expense" ? "active" : ""} onClick={() => change("type","expense")}>Expense</button>
            </div>
          )}
          <p className="quickadd-label">Choose a common one to get started:</p>
          <QuickAddPicker presets={presets} onSelect={applyPreset} />
          <button type="button" className="quickadd-custom" onClick={() => setPresetPicked(true)}>
            + Enter custom name instead
          </button>
        </div>
      </div>
    );
  }

  // ── Detail form ────────────────────────────────────────────────────────────
  return (
    <div className="modal-backdrop">
      <div className="editor-modal">
        <div className="modal-head"><h2>{item.id ? "Edit" : "Add"} {EDITOR_NOUN[editor.type] || editor.type}</h2><button onClick={()=>setEditor(null)} aria-label="Close"><X/></button></div>
        {isNew && (
          <button type="button" className="quickadd-back" onClick={() => setPresetPicked(false)}>
            ← Back to suggestions
          </button>
        )}
        <label>Name<input value={form.name} onChange={e=>change("name", e.target.value)} /></label>
        {editor.type === "account" && (
          <label>{isNew || !editor.month || editor.month === monthKey() ? "Balance" : `Balance in ${monthLabel(editor.month)}`}
            <BalanceInput className="" value={form.balance} onChange={v => change("balance", v)} label={isNew ? "Balance" : `${form.name || "Account"} balance`} />
          </label>
        )}
        <label>Icon<EmojiPicker value={form.icon} onChange={v => change("icon", v)} /></label>

        {editor.type === "account" && <>
          {/* Adding: Asset or Debt was already chosen on the first screen. */}
          {!isNew && <label>Asset or debt<select value={form.kind} onChange={e=>change("kind", e.target.value)}><option value="asset">Asset</option><option value="debt">Debt</option></select></label>}
          <label>Type<select value={form.subtype} onChange={e=>change("subtype", e.target.value)}>{ACCOUNT_SUBTYPE_OPTIONS.map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select><small className="field-caption">Helps with goal matching and insights.</small></label>
          {form.kind === "debt" && (
            <label>Interest rate (% a year, optional)
              <input type="number" inputMode="decimal" min="0" max="100" step="0.01" placeholder="e.g. 11.5" value={form.interestRate} onChange={e=>change("interestRate", e.target.value)} aria-invalid={form.interestRate !== "" && !validInterestRate(form.interestRate)} />
              <small className="field-caption">{form.interestRate !== "" && !validInterestRate(form.interestRate) ? "Enter a rate between 0 and 100, or leave it blank." : "Insights uses this to work out what the debt costs. Leave blank to use a typical rate."}</small>
            </label>
          )}
        </>}

        {editor.type === "transaction" && <>
          <label>Type<select value={form.type} onChange={e=>change("type", e.target.value)}><option value="income">Income</option><option value="expense">Expense</option></select></label>
          <label>Amount<input type="number" value={form.amount} onChange={e=>change("amount", e.target.value)} /></label>
          <label>Start / Next Date<input type="date" value={form.date} onChange={e=>change("date", e.target.value)} /></label>
          <label>Frequency
            <select value={form.frequency} onChange={e=>{
              change("frequency", e.target.value);
              change("recurring", e.target.value !== "oneOff");
            }}>
              <option value="oneOff">One-off</option>
              <option value="weekly">Weekly</option>
              <option value="fortnightly">Fortnightly</option>
              <option value="monthly">Monthly</option>
              <option value="quarterly">Quarterly</option>
              <option value="yearly">Yearly</option>
            </select>
          </label>
          {form.frequency !== "oneOff" && (
            <label>Ends on (optional)
              <input type="date" value={form.endsOn || ""} onChange={e => change("endsOn", e.target.value)} />
              <small className="field-caption">Leave blank for ongoing</small>
            </label>
          )}
        </>}

        {editor.type === "goal" && <>
          <label>Goal Type
            <select value={form.goalType} onChange={e=>change("goalType", e.target.value)}>
              <option value="netWorth">Net worth goal</option>
              <option value="accountGrowth">Account growth goal</option>
              <option value="debtPayoff">Debt payoff goal</option>
              <option value="savings">Savings goal</option>
              <option value="fire">FIRE / Financial Independence</option>
            </select>
          </label>
          {form.goalType === "netWorth" ? (
            <label>Metric<input value="Net Worth" disabled /></label>
          ) : form.goalType === "fire" ? (
            <>
              <label>
                Your FIRE number
                <input
                  type="number"
                  value={form.target}
                  onChange={e => change("target", e.target.value)}
                  placeholder="e.g. 1500000"
                />
                {(() => {
                  const expenseBased = Math.round(Number(totals?.expenses || 0) * 12 * 25);
                  return expenseBased > 0
                    ? <small className="field-caption">Suggested from your expenses: {money(expenseBased)} (25× annual spend). Edit to override.</small>
                    : <small className="field-caption">Enter your target net worth to reach financial independence. Add expenses in Cash Flow for an automatic suggestion.</small>;
                })()}
              </label>
            </>
          ) : (
            <label>Linked Account
              <select value={form.accountId} onChange={e=>change("accountId", e.target.value)}>
                <option value="">Manual / No linked account</option>
                {state.accounts
                  .filter(a => form.goalType === "debtPayoff" ? a.kind === "debt" : a.kind === "asset")
                  .map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </label>
          )}
          {form.goalType === "debtPayoff" ? (
            <>
              <label>Starting debt<input type="number" value={form.start} onChange={e=>change("start", e.target.value)} placeholder="Original debt amount" /></label>
              <label>Current debt override<input type="number" value={form.current} onChange={e=>change("current", e.target.value)} placeholder="Only used if no account linked" /></label>
            </>
          ) : form.goalType === "fire" || form.goalType === "netWorth" ? null : (
            <>
              <label>Current override<input type="number" value={form.current} onChange={e=>change("current", e.target.value)} placeholder="Only used if no account linked" /></label>
              <label>Target<input type="number" value={form.target} onChange={e=>change("target", e.target.value)} /></label>
            </>
          )}
          <label>Deadline<input type="date" value={form.deadline} onChange={e=>change("deadline", e.target.value)} /></label>
          <label>Color<select value={form.color} onChange={e=>change("color", e.target.value)}><option value="green">Green</option><option value="purple">Purple</option><option value="red">Red</option><option value="blue">Blue</option><option value="gold">Gold</option></select></label>
        </>}

        <button className="primary full" onClick={save}>Save</button>
        {item.id && editor.type === "account" && (
          <div className="acct-sheet-actions">
            <button type="button" className="acct-close" onClick={async () => {
              const from = monthLabel(monthKey());
              if (!(await showConfirm(
                `${item.name} drops to ${money(0)} from ${from} and leaves your list. Every earlier month keeps it, so your history stays the same.`,
                { title:`Close ${item.name}?`, confirmLabel:"Close account" }
              ))) return;
              setState(s => closeAccount(s, item.id));
              requestBackupSoon?.();
              setEditor(null);
            }}>Close account</button>
            <small>For an account you've paid off, sold or moved. History is kept.</small>
            <button type="button" className="acct-delete" onClick={async () => {
              if (!(await showConfirm(
                `This also removes ${item.name} from every past month, so your history and net worth trend will change. If you've paid it off or moved banks, close it instead.`,
                { title:`Delete ${item.name}?`, confirmLabel:"Delete", danger:true }
              ))) return;
              setState(s => deleteAccountEverywhere(s, item.id));
              requestBackupSoon?.();
              setEditor(null);
            }}><Trash2 size={15} aria-hidden="true" /> Delete account (added by mistake)</button>
          </div>
        )}
        {item.id && editor.type === "transaction" && (
          <button
            className="danger-full"
            onClick={() => {
              setState(s => ({ ...s, transactions: s.transactions.filter(t => t.id !== item.id) }));
              setEditor(null);
            }}
          >
            <Trash2 size={16}/> Delete item
          </button>
        )}
      </div>
    </div>
  );
}

