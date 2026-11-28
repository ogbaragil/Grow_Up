// Month balances: the one place the Accounts page writes balances.
//
// Every write lands straight in state.monthSnapshots[month] in the same shape
// the app has always saved ({ accounts, assets, debts, net, note, createdAt,
// updatedAt, goalProgress }), so History, Momentum, Timeline and Insights read
// it with no changes. There is no separate "save" step any more: a change is
// the save.
//
// One optional field is new: `reviewedIds` on the CURRENT month's snapshot,
// listing the accounts the user has updated (or marked "same as last month")
// this month. It only drives the "Time to update" card. Snapshots without it
// (everything saved before this change, onboarding, account adds) count as
// fully updated, so existing data needs no migration.

import { addMonths, currentMonthKey } from "../lib/dates";
import { enrichStateWithGoalSnapshotProgress } from "./snapshots";

export function sumAccounts(accounts = []) {
  const assets = accounts.filter(a => a.kind === "asset").reduce((s, a) => s + Number(a.balance || 0), 0);
  const debts = accounts.filter(a => a.kind === "debt").reduce((s, a) => s + Number(a.balance || 0), 0);
  return { assets, debts, net: assets - debts };
}

const withTotals = (snap, accounts, now) => ({ ...snap, accounts, ...sumAccounts(accounts), updatedAt: now });

// The latest saved month before `month` that has accounts: the "last month"
// a balance is compared with in the update flow.
export function referenceMonth(state, month) {
  const keys = Object.keys(state.monthSnapshots || {})
    .filter(k => k < month && (state.monthSnapshots[k]?.accounts || []).length)
    .sort();
  return keys.at(-1) || null;
}

// A snapshot for `month`, created on first write if it doesn't exist yet.
// New snapshots are seeded from the live accounts (as backfill always was),
// and never write historical values into live accounts.
function ensureSnapshot(state, month, now) {
  const existing = state.monthSnapshots?.[month];
  if (existing?.accounts) return existing;
  const seeded = (state.accounts || []).map(a => ({ ...a }));
  return {
    note: "",
    createdAt: now,
    ...(existing || {}),
    ...sumAccounts(seeded),
    accounts: seeded,
    // Only the current month tracks progress; past months are "done" once saved.
    ...(month === currentMonthKey() && !existing?.reviewedIds ? { reviewedIds: [] } : {}),
    updatedAt: now
  };
}

const markReviewed = (snap, id) =>
  Array.isArray(snap.reviewedIds) && !snap.reviewedIds.includes(id)
    ? { ...snap, reviewedIds: [...snap.reviewedIds, id] }
    : snap;

export function setMonthBalance(state, month, id, value) {
  const now = new Date().toISOString();
  const balance = Number.isFinite(Number(value)) ? Number(value) : 0;
  const snap = ensureSnapshot(state, month, now);
  let accounts = snap.accounts;
  if (accounts.some(a => a.id === id)) {
    accounts = accounts.map(a => (a.id === id ? { ...a, balance } : a));
  } else {
    // Account exists live but is missing from this month (older data): add it.
    const live = (state.accounts || []).find(a => a.id === id);
    if (!live) return state;
    accounts = [...accounts, { ...live, balance }];
  }
  const nextSnap = markReviewed(withTotals(snap, accounts, now), id);
  const isCurrent = month === currentMonthKey();
  return {
    ...state,
    // Live balances mirror the current month only.
    accounts: isCurrent ? (state.accounts || []).map(a => (a.id === id ? { ...a, balance } : a)) : state.accounts,
    monthSnapshots: { ...(state.monthSnapshots || {}), [month]: nextSnap }
  };
}

// "Same as last month": copy the reference month's balance (and count the
// account as updated even when the number doesn't move).
export function sameAsLastMonth(state, month, id) {
  const ref = referenceMonth(state, month);
  const prev = ref && state.monthSnapshots[ref].accounts.find(a => a.id === id);
  if (!prev) return state;
  return setMonthBalance(state, month, id, Number(prev.balance || 0));
}

export function setMonthNote(state, month, note) {
  const now = new Date().toISOString();
  const snap = ensureSnapshot(state, month, now);
  return { ...state, monthSnapshots: { ...(state.monthSnapshots || {}), [month]: { ...snap, note } } };
}

// Progress of this month's update. Only applies to the current month, when
// there's an earlier saved month to update from.
export function monthUpdateProgress(state, month) {
  const accounts = state.accounts || [];
  const ref = referenceMonth(state, month);
  if (month !== currentMonthKey() || !ref || !accounts.length) return null;
  const snap = state.monthSnapshots?.[month];
  const refIds = new Set(state.monthSnapshots[ref].accounts.map(a => a.id));
  // Legacy/complete snapshot: saved before progress tracking existed.
  if (snap?.accounts && !Array.isArray(snap.reviewedIds)) return { total: accounts.length, done: accounts.length, complete: true, ref };
  const reviewed = new Set(snap?.reviewedIds || []);
  // An account that wasn't around last month has nothing to update from.
  const done = accounts.filter(a => reviewed.has(a.id) || !refIds.has(a.id)).length;
  return { total: accounts.length, done, complete: done >= accounts.length, ref };
}

export const isReviewed = (state, month, id) => {
  const snap = state.monthSnapshots?.[month];
  if (!snap?.accounts) return false;
  return !Array.isArray(snap.reviewedIds) || snap.reviewedIds.includes(id);
};

// After a burst of edits: refresh the snapshot's goalProgress, exactly as the
// old ✓ save did. Live goals are only refreshed for the current month.
export function commitMonth(state, month) {
  if (!state.monthSnapshots?.[month]?.accounts) return state;
  const enriched = enrichStateWithGoalSnapshotProgress({ ...state, selectedMonth: month });
  return {
    ...state,
    goals: month === currentMonthKey() ? enriched.goals : state.goals,
    monthSnapshots: enriched.monthSnapshots
  };
}

// Close: the account leaves the list and counts as $0 from the current month.
// Every earlier month keeps it exactly as saved, so history doesn't change.
export function closeAccount(state, id) {
  const month = currentMonthKey();
  const now = new Date().toISOString();
  const account = (state.accounts || []).find(a => a.id === id);
  if (!account) return state;
  const monthSnapshots = { ...(state.monthSnapshots || {}) };
  for (const key of Object.keys(monthSnapshots)) {
    if (key < month) continue;
    const snap = monthSnapshots[key];
    if (!(snap.accounts || []).some(a => a.id === id)) continue;
    const accounts = snap.accounts.filter(a => a.id !== id);
    monthSnapshots[key] = {
      ...withTotals(snap, accounts, now),
      ...(Array.isArray(snap.reviewedIds) ? { reviewedIds: snap.reviewedIds.filter(x => x !== id) } : {})
    };
  }
  return {
    ...state,
    accounts: state.accounts.filter(a => a.id !== id),
    monthSnapshots,
    closedAccounts: [
      ...(state.closedAccounts || []),
      { id, name: account.name, kind: account.kind, icon: account.icon, subtype: account.subtype, closedMonth: month, lastBalance: Number(account.balance || 0) }
    ]
  };
}

// Delete (for mistakes): removes the account from every month, as before.
export function deleteAccountEverywhere(state, id) {
  const monthSnapshots = Object.fromEntries(
    Object.entries(state.monthSnapshots || {}).map(([key, snap]) => {
      if (!(snap.accounts || []).some(a => a.id === id)) return [key, snap];
      const accounts = snap.accounts.filter(a => a.id !== id);
      return [key, {
        ...withTotals(snap, accounts, new Date().toISOString()),
        ...(Array.isArray(snap.reviewedIds) ? { reviewedIds: snap.reviewedIds.filter(x => x !== id) } : {})
      }];
    })
  );
  return { ...state, accounts: (state.accounts || []).filter(a => a.id !== id), monthSnapshots };
}

export const previousMonthKey = (month) => addMonths(month, -1);
