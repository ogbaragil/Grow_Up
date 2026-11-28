// Data for the Overview carousel (Momentum, Coming up, Monthly plan).
// Pure functions: no React, no styling.
import { historyRows } from "./history";
import { addMonths } from "./dates";
import { upcomingTransactionsForDashboard } from "./insights";
import { openingsBetween } from "./newAccounts";

const monthIndex = (key) => {
  const [y, m] = String(key).split("-").map(Number);
  return y * 12 + (m - 1);
};

// Month-end net worth series up to the dashboard month, oldest first.
// The dashboard month uses the live net worth (what the hero shows), so the
// carousel and the hero always agree on "now".
export function netWorthSeries(state, currentNet) {
  const selected = state.selectedMonth;
  const rows = historyRows(state)
    .filter(r => r.key <= selected && Number.isFinite(Number(r.net)))
    .map(r => ({ key: r.key, net: Number(r.net) }))
    .sort((a, b) => a.key.localeCompare(b.key));
  const now = { key: selected, net: Number(currentNet ?? rows.at(-1)?.net ?? 0) };
  const withoutNow = rows.filter(r => r.key !== selected);
  return [...withoutNow, now];
}

// Plain change in net worth over (up to) the last three months.
// Returns null until there are two months of balances.
export function threeMonthChange(state, currentNet) {
  const series = netWorthSeries(state, currentNet);
  if (series.length < 2) return null;
  const now = series.at(-1);
  const earliestAllowed = addMonths(now.key, -3);
  // Prefer exactly three months back; otherwise the oldest month in that window;
  // otherwise the most recent earlier month we have.
  const earlier = series.slice(0, -1);
  const base =
    earlier.find(r => r.key === earliestAllowed) ||
    earlier.find(r => r.key >= earliestAllowed) ||
    earlier.at(-1);
  const months = Math.max(1, monthIndex(now.key) - monthIndex(base.key));
  // Accounts added since the base month start at their balance: not growth.
  const change = now.net - base.net - openingsBetween(state, base.key, now.key).net;
  // A percentage of a tiny or negative base is meaningless (e.g. +900%).
  const pct = base.net >= 1000 ? (change / base.net) * 100 : null;
  return { change, pct, months, fromKey: base.key, toKey: now.key };
}

// Month-on-month net worth change for the last `count` months (oldest first).
export function monthlyChanges(state, currentNet, count = 6) {
  const series = netWorthSeries(state, currentNet).slice(-(count + 1));
  const out = [];
  for (let i = 1; i < series.length; i++) {
    out.push({ key: series[i].key, change: series[i].net - series[i - 1].net - openingsBetween(state, series[i - 1].key, series[i].key).net });
  }
  return out;
}

// Items due in the next `days` days (each item once, at its next date).
export function upcomingWithin(state, days = 30, show = 3) {
  const today = new Date();
  const end = new Date(today.getFullYear(), today.getMonth(), today.getDate() + days, 23, 59, 59);
  const all = upcomingTransactionsForDashboard(state, 200).filter(t => t.dateObj <= end);
  return { items: all.slice(0, show), more: Math.max(0, all.length - show), total: all.length };
}
