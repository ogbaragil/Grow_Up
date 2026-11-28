import React, { useEffect, useRef, useState } from "react";
import { Plus, Pencil, Trash2, X, Check, ChevronRight, CalendarDays, NotebookPen } from "lucide-react";
import { ResponsiveContainer, PieChart, Pie, Cell } from "recharts";
import { Card, EmptyState, MonthBar, ScreenTitle } from "../components/ui";
import { addMonths, currentMonthKey, isFutureMonth, monthLabel } from "../lib/dates";
import { money, shortMoney } from "../lib/money";
import { readOnlyDemoAlert } from "../state/demo";
import { PRO_LIMITS } from "../config";
import { useScrollLock } from "../hooks/useScrollLock";
import { AppIcon } from "../components/AppIcon";

export function AssetsDebts({ state, setState, totals, setEditor, setMenuOpen, setHistoryMetric, saveSnapshot, autoSaveMonthSnapshot, isDemo=false, showConfirm, isPro=false, showUpgrade }) {
  const [editingBalances, setEditingBalances] = useState(false);
  const [assetMenuOpen, setAssetMenuOpen] = useState(false);
  const [hasUnsavedBalances, setHasUnsavedBalances] = useState(false);
  const [noteStatus, setNoteStatus] = useState(null); // null | "saving" | "saved"
  const [showNoDataPopup, setShowNoDataPopup] = useState(false);
  useScrollLock(showNoDataPopup);
  const noteDebounceRef = useRef(null);
  const noteSavedTimerRef = useRef(null);
  const selectedSnapshot = state.monthSnapshots?.[state.selectedMonth];
  const prevSnapshot = state.monthSnapshots?.[addMonths(state.selectedMonth, -1)];

  const isPastMonth = !isFutureMonth(state.selectedMonth) && state.selectedMonth !== currentMonthKey();

  useEffect(() => {
    const snap = state.monthSnapshots?.[state.selectedMonth];
    const past = !isFutureMonth(state.selectedMonth) && state.selectedMonth !== currentMonthKey();

    // Arriving via the backfill prompt: the user already said yes, so skip
    // the redundant "no saved data" popup and go straight to the right mode.
    if (past && state.backfillIntent && !isDemo) {
      setShowNoDataPopup(false);
      setState(s => ({ ...s, backfillIntent: false }));
      if (state.accounts.length === 0) {
        setEditor({ type:"account", defaultKind:"asset" });
      } else {
        setEditingBalances(true);
      }
      return;
    }

    if (past && !snap && !isDemo) {
      setShowNoDataPopup(true);
      setEditingBalances(false);
    } else {
      setShowNoDataPopup(false);
    }
  }, [state.selectedMonth]);

  const displayedAccounts = selectedSnapshot?.accounts || state.accounts;
  const accountsWithPrev = displayedAccounts.map(account => {
    const prevAccount = prevSnapshot?.accounts?.find(a => a.id === account.id);
    const previous = prevAccount ? Number(prevAccount.balance || 0) : 0;
    // No saved balance last month: nothing to compare against, so the row
    // says "Starting balance" instead of showing the whole balance as a gain.
    return { ...account, previous, noPrevious: !prevAccount };
  });

  const assets = accountsWithPrev.filter(a => a.kind === "asset");
  const debts = accountsWithPrev.filter(a => a.kind === "debt");

  const updateBalance = (id, value) => {
    const numericValue = Number(value || 0);
    setHasUnsavedBalances(true);

    setState(s => {
      const existingSnapshot = s.monthSnapshots?.[s.selectedMonth];

      if (existingSnapshot) {
        const updatedAccounts = (existingSnapshot.accounts || s.accounts).map(a =>
          a.id === id ? { ...a, balance:numericValue } : a
        );

        const assets = updatedAccounts.filter(a => a.kind === "asset").reduce((sum, a) => sum + Number(a.balance || 0), 0);
        const debts = updatedAccounts.filter(a => a.kind === "debt").reduce((sum, a) => sum + Number(a.balance || 0), 0);

        return {
          ...s,
          monthSnapshots: {
            ...s.monthSnapshots,
            [s.selectedMonth]: {
              ...existingSnapshot,
              accounts: updatedAccounts,
              assets,
              debts,
              net: assets - debts,
              updatedAt: new Date().toISOString()
            }
          }
        };
      }

      const priorSnapshot = s.monthSnapshots?.[addMonths(s.selectedMonth, -1)];
      const editingPastMonth = s.selectedMonth !== currentMonthKey();

      // Past month with no snapshot yet (the backfill case): create the
      // snapshot on first edit, seeded from current accounts. Never write
      // historical values into live `accounts`.
      if (editingPastMonth) {
        const seededAccounts = s.accounts.map(a =>
          a.id === id ? { ...a, balance:numericValue } : { ...a }
        );
        const assets = seededAccounts.filter(a => a.kind === "asset").reduce((sum, a) => sum + Number(a.balance || 0), 0);
        const debts = seededAccounts.filter(a => a.kind === "debt").reduce((sum, a) => sum + Number(a.balance || 0), 0);
        return {
          ...s,
          monthSnapshots: {
            ...s.monthSnapshots,
            [s.selectedMonth]: {
              accounts: seededAccounts,
              assets,
              debts,
              net: assets - debts,
              note: "",
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString()
            }
          }
        };
      }

      return {
        ...s,
        accounts: s.accounts.map(a => {
          if (a.id !== id) return a;
          const priorAccount = priorSnapshot?.accounts?.find(pa => pa.id === a.id);
          return {
            ...a,
            previous: priorAccount ? Number(priorAccount.balance || 0) : 0,
            balance:numericValue
          };
        })
      };
    });
  };

  const updateNote = (value) => {
    setNoteStatus("saving");
    if (noteDebounceRef.current) clearTimeout(noteDebounceRef.current);
    if (noteSavedTimerRef.current) clearTimeout(noteSavedTimerRef.current);
    noteDebounceRef.current = setTimeout(() => {
      setState(s => {
        const snap = s.monthSnapshots?.[s.selectedMonth];
        if (!snap) return s;
        return {
          ...s,
          monthSnapshots: {
            ...s.monthSnapshots,
            [s.selectedMonth]: { ...snap, note: value }
          }
        };
      });
      setNoteStatus("saved");
      noteSavedTimerRef.current = setTimeout(() => setNoteStatus(null), 2000);
    }, 600);
  };

  const openAddAccount = (kind) => {
    if (isDemo) return readOnlyDemoAlert();
    setAssetMenuOpen(false);
    setEditor({ type:"account", defaultKind:kind });
  };

  const toggleBalanceEdit = () => {
    if (isDemo) return readOnlyDemoAlert();
    setAssetMenuOpen(false);
    if (state.accounts.length === 0) {
      setEditor({ type:"account", defaultKind:"asset" });
      return;
    }
    setEditingBalances(value => !value);
  };

  const openLogHistory = () => {
    if (isDemo) return readOnlyDemoAlert();
    setAssetMenuOpen(false);
    setState(s => ({ ...s, selectedMonth: addMonths(s.selectedMonth, -1) }));
    setEditingBalances(true);
  };

  const saveAndClose = async () => {
    if (isDemo) return readOnlyDemoAlert();
    // Flush any pending note debounce before saving so the note isn't lost
    if (noteDebounceRef.current) {
      clearTimeout(noteDebounceRef.current);
      noteDebounceRef.current = null;
    }
    setAssetMenuOpen(false);
    setEditingBalances(false);
    setHasUnsavedBalances(false);
    const wasPastMonth = state.selectedMonth !== currentMonthKey();
    await (autoSaveMonthSnapshot ? autoSaveMonthSnapshot(state) : saveSnapshot());
    // After backfilling a historical month, bring the user back to "now" so
    // any further edits apply to the present, not last month.
    if (wasPastMonth) {
      setState(s => ({ ...s, selectedMonth: currentMonthKey() }));
    }
  };

  return (
    <div className="screen">
      <ScreenTitle title="Accounts" sub="Update balances month-to-month. Changes feed your Overview." setMenuOpen={setMenuOpen} />
      <MonthBar state={state} setState={setState} thin hasUnsaved={hasUnsavedBalances} />

      {showNoDataPopup && (
        <div className="no-data-popup-backdrop" onClick={() => setShowNoDataPopup(false)}>
          <div className="no-data-popup" onClick={e => e.stopPropagation()}>
            <div className="no-data-popup-icon"><CalendarDays size="1em" strokeWidth={1.8} aria-hidden="true" /></div>
            <h3>No saved data for<br />{monthLabel(state.selectedMonth)}</h3>
            <p>Do you want to log what your balances were this month?</p>
            <div className="no-data-popup-actions">
              <button
                className="primary"
                onClick={() => {
                  setShowNoDataPopup(false);
                  if (state.accounts.length === 0) {
                    setEditor({ type:"account", defaultKind:"asset" });
                    return;
                  }
                  setEditingBalances(true);
                }}
              >Log entry</button>
              <button
                className="ghost"
                onClick={() => setShowNoDataPopup(false)}
              >Skip</button>
            </div>
          </div>
        </div>
      )}

      {isPastMonth && !selectedSnapshot && !editingBalances && (
        <div className="snapshot-banner info">
          No saved data for {monthLabel(state.selectedMonth)} — balances shown are your current values, not historical. Tap + to log this month's actual balances.
        </div>
      )}

      {isPastMonth && editingBalances && (
        <div className="snapshot-banner info">
          You're editing a past month — enter the balances as they were then and tap ✓ to save.
        </div>
      )}

      <div className={`snapshot-banner ${hasUnsavedBalances ? "unsaved" : "saved"}`}>
        {hasUnsavedBalances
          ? "Unsaved balance changes · tap the green check to save and back up"
          : selectedSnapshot
            ? `Snapshot saved for ${monthLabel(state.selectedMonth)} · ${editingBalances ? "editing enabled" : "locked"}`
            : isPastMonth
              ? `No snapshot saved for ${monthLabel(state.selectedMonth)}`
              : "Current month · changes save when you tap the green check"}
      </div>

      {selectedSnapshot && (
        <div className="month-note-card">
          <div className="month-note-label">
            <span className="month-note-label"><NotebookPen size={15} aria-hidden="true" /> Month note</span>
            {noteStatus && <span className={`note-save-status ${noteStatus}`}>{noteStatus === "saving" ? "Saving…" : <><Check size={13} strokeWidth={3} aria-hidden="true" /> Saved</>}</span>}
          </div>
          <textarea
            key={state.selectedMonth}
            className="snapshot-note-textarea"
            placeholder="Add a note — a bonus, big purchase, or market event…"
            defaultValue={selectedSnapshot.note || ""}
            onChange={e => updateNote(e.target.value)}
          />
        </div>
      )}

      {!isPro && !isDemo && state.accounts.length >= PRO_LIMITS.accounts - 2 && (
        <div className="free-usage-row">
          <span>
            <strong>{Math.min(state.accounts.length, PRO_LIMITS.accounts)} of {PRO_LIMITS.accounts}</strong> free accounts used
            <small> · assets and debts count together</small>
          </span>
          <button type="button" onClick={() => showUpgrade?.("accounts")}>Get more</button>
        </div>
      )}

      {state.accounts.length === 0 ? (
        <EmptyState icon="💼" title="No accounts yet" text="Add assets and debts to calculate net worth." action="Add account" onClick={()=>openAddAccount("asset")}/>
      ) : (
        <>
          <AccountGroup
            title={`Assets (${assets.length})`}
            sub={prevSnapshot ? "Compared to last month" : `Starting balances for ${monthLabel(state.selectedMonth)}`}
            accounts={assets}
            updateBalance={updateBalance}
            readOnly={!!selectedSnapshot && !editingBalances}
            editingBalances={editingBalances}
            setEditor={setEditor}
            setState={setState}
            showConfirm={showConfirm}
          />
          <AccountGroup
            title={`Debts (${debts.length})`}
            sub={prevSnapshot ? "Compared to last month" : `Starting balances for ${monthLabel(state.selectedMonth)}`}
            accounts={debts}
            updateBalance={updateBalance}
            readOnly={!!selectedSnapshot && !editingBalances}
            editingBalances={editingBalances}
            setEditor={setEditor}
            setState={setState}
            showConfirm={showConfirm}
          />
          <Card className="summary-list">
            <div onClick={()=>setHistoryMetric("assets")}><span>Assets (this month)</span><strong>{money(totals.assets)}</strong></div>
            <div onClick={()=>setHistoryMetric("debts")}><span>Debts (this month)</span><strong>{money(totals.debts)}</strong></div>
            <div className="bold" onClick={()=>setHistoryMetric("net")}><span>Net Worth</span><strong>{money(totals.net)}</strong></div>
          </Card>
          <button className="page-footer-link" onClick={()=>setHistoryMetric("net")}>
            <span>View your net worth history</span>
            <ChevronRight size={15} />
          </button>
        </>
      )}

      {assetMenuOpen && (
        <div className="asset-fab-menu">
          <button onClick={()=>openAddAccount("asset")}><span className="menu-icon green">+</span><b>Add asset</b></button>
          <button onClick={()=>openAddAccount("debt")}><span className="menu-icon red">+</span><b>Add debt</b></button>
          <button onClick={toggleBalanceEdit}><span className="menu-icon gray"><Pencil size={17} aria-hidden="true" /></span><b>{editingBalances ? "Done Editing" : "Edit Balances"}</b></button>
          <button onClick={openLogHistory}><span className="menu-icon gray"><CalendarDays size={17} aria-hidden="true" /></span><b>Log past month</b></button>
        </div>
      )}

      {(state.accounts.length > 0 || editingBalances) && <button
        className={editingBalances || assetMenuOpen ? "fab edit-active" : "fab"}
        onClick={() => {
          if (editingBalances) {
            saveAndClose();
            return;
          }
          if (isDemo) return readOnlyDemoAlert();
          setAssetMenuOpen(value => !value);
        }}
        aria-label={editingBalances ? "Finish editing balances" : assetMenuOpen ? "Close asset actions" : "Open asset actions"}
      >
        {editingBalances ? (
          <Check size={30}/>
        ) : assetMenuOpen ? (
          <X size={34}/>
        ) : (
          <Plus size={34}/>
        )}
      </button>}
    </div>
  );
}

export function AccountGroup({ title, sub, accounts, updateBalance, readOnly, editingBalances=false, setEditor, setState, showConfirm }) {
  const editAccount = (account) => {
    setEditor?.({ type:"account", item:account, defaultKind:account.kind });
  };

  const deleteAccount = async (account) => {
    if (!(await showConfirm?.(`Delete ${account.name}? This removes it from your account list and future live balances.`))) return;

    setState?.(s => {
      const nextAccounts = s.accounts.filter(a => a.id !== account.id);

      // Also remove from existing month snapshots so old reports stay consistent
      // with the user's explicit delete choice.
      const nextSnapshots = Object.fromEntries(
        Object.entries(s.monthSnapshots || {}).map(([key, snap]) => {
          const accounts = (snap.accounts || []).filter(a => a.id !== account.id);
          const assets = accounts.filter(a => a.kind === "asset").reduce((sum, a) => sum + Number(a.balance || 0), 0);
          const debts = accounts.filter(a => a.kind === "debt").reduce((sum, a) => sum + Number(a.balance || 0), 0);
          return [key, { ...snap, accounts, assets, debts, net:assets - debts, updatedAt:new Date().toISOString() }];
        })
      );

      return {
        ...s,
        accounts: nextAccounts,
        monthSnapshots: nextSnapshots
      };
    });
  };

  return (
    <Card className="account-group">
      <h2>{title}</h2>
      <p>{sub}</p>
      {accounts.map(a => {
        const delta = Number(a.balance || 0) - Number(a.previous || 0);
        const deltaAbs = Math.abs(delta);
        const isUp = delta > 0;
        // Colour by impact, not direction: for debts a decrease is good (green)
        // and an increase is bad (red) — the inverse of assets.
        const isGood = a.kind === "debt" ? delta < 0 : delta > 0;
        const deltaClass = a.noPrevious || delta === 0 ? "flat" : isGood ? "up" : "down";
        return (
          <div className="account-row-v2" key={a.id}>
            <div className={`round-icon ${a.kind === "debt" ? "debt" : "asset"}`}><AppIcon icon={a.icon} fallback={a.kind==="debt" ? "💳" : "💼"} /></div>
            <div className="account-row-v2-main">
              <strong className="account-row-v2-name">{a.name}</strong>
              <span className={`account-row-v2-delta ${deltaClass}`}>
                {a.noPrevious ? "Starting balance" : delta === 0 ? "— No change" : `${isUp ? "▲" : "▼"} ${isUp ? "+" : "-"}${money(deltaAbs)}`}
              </span>
            </div>
            <div className="account-actions-wrap">
              {readOnly ? (
                <div className="balance-display-v2"><strong>{money(a.balance)}</strong></div>
              ) : (
                <input className={editingBalances ? "balance-input editing" : "balance-input"} value={a.balance} type="number" onChange={(e)=>updateBalance(a.id, e.target.value)} />
              )}
              {editingBalances && (
                <div className="account-row-actions">
                  <button onClick={()=>editAccount(a)} aria-label={`Edit ${a.name}`}><Pencil size={16}/></button>
                  <button className="delete" onClick={()=>deleteAccount(a)} aria-label={`Delete ${a.name}`}><Trash2 size={16}/></button>
                </div>
              )}
            </div>
          </div>
        );
      })}
    </Card>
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

