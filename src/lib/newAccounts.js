// New accounts: an account's balance in the month it first appears is where
// it starts, not growth (or, for a debt, a loss). Every month-to-month change
// in the app leaves it out of the month it was added; from the next month it
// counts like any other account.
//
// No stored data changes. An account's first month is worked out from the
// saved months: the first month it has a balance other than $0. That covers
// the $0 placeholders the app writes into earlier months when an account is
// added (so they can be backfilled), and accounts that simply aren't there in
// earlier months. A month only counts as an account's "first" when an earlier
// month is saved: in the very first saved month there's nothing to compare.

const signed = (a) => (a.kind === "debt" ? -1 : 1) * Number(a.balance || 0);

// Accounts shown for `key`: that month's saved accounts, or the live accounts
// for the month on screen when it isn't saved yet (what computeTotals uses).
export function accountsAt(state, key) {
  const snap = state?.monthSnapshots?.[key];
  if (snap?.accounts?.length) return snap.accounts;
  if (key === state?.selectedMonth) return state?.accounts || [];
  return null;
}

function monthIndex(state, override) {
  const map = {};
  for (const [key, snap] of Object.entries(state?.monthSnapshots || {})) {
    if (snap?.accounts?.length) map[key] = snap.accounts;
  }
  if (override?.key && override.accounts) map[override.key] = override.accounts;
  const keys = Object.keys(map).sort();
  const first = new Map(); // id -> { key, balance (signed) }
  for (const key of keys) {
    for (const a of map[key]) {
      if (!a?.id || first.has(a.id) || Number(a.balance || 0) === 0) continue;
      first.set(a.id, { key, opening: signed(a), account: a });
    }
  }
  return { keys, first };
}

// The month each account first had a balance (id -> month key).
export function accountFirstMonths(state, override) {
  const { first } = monthIndex(state, override);
  return new Map([...first].map(([id, f]) => [id, f.key]));
}

// Opening balances of accounts that first appear after `fromKey` and up to
// `toKey`, among the accounts held at `toKey` (`toAccounts`, defaulting to
// that month's accounts). Subtract `.net` from a net worth change over the
// same months to leave new accounts out of it.
export function openingsBetween(state, fromKey, toKey, toAccounts) {
  const accounts = toAccounts || accountsAt(state, toKey) || [];
  const empty = { assets: 0, debts: 0, net: 0, accounts: [] };
  if (!fromKey || !toKey || fromKey >= toKey || !accounts.length) return empty;
  const { keys, first } = monthIndex(state, { key: toKey, accounts });
  const earliest = keys[0];
  const out = { assets: 0, debts: 0, net: 0, accounts: [] };
  for (const a of accounts) {
    const f = first.get(a.id);
    if (!f || f.key <= fromKey || f.key > toKey || f.key === earliest) continue;
    const opening = Math.abs(f.opening);
    if (a.kind === "debt") out.debts += opening; else out.assets += opening;
    out.net += f.opening;
    out.accounts.push({ ...a, balance: opening, firstMonth: f.key });
  }
  return out;
}

// Ids of accounts that are new in `key` (first month with a balance, and an
// earlier month is saved).
export function newAccountIds(state, key, accounts) {
  const prev = Object.keys(state?.monthSnapshots || {}).filter(k => k < key && state.monthSnapshots[k]?.accounts?.length).sort().at(-1);
  if (!prev) return new Set();
  return new Set(openingsBetween(state, prev, key, accounts).accounts.filter(a => a.firstMonth === key).map(a => a.id));
}
