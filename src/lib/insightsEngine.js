// ── Insights engine ─────────────────────────────────────────────────────────
// Everything the Insights page (and the Insights card on Overview) says is
// worked out here, from data the app already keeps:
//   • monthly snapshots, which store every account's balance, give the exact
//     cause of a change in net worth (which accounts moved, and by how much);
//   • Cash Flow items give this month's money in and out, split into bills
//     and essentials vs discretionary spending;
//   • goals use the same status and forecast as the Goals page, so the two
//     never disagree;
//   • debts are split into the home loan (judged against the home's value)
//     and other debt (judged by what it costs in interest).
// All functions are pure: same state in, same report out.

import { addMonths, currentMonthKey, monthLabel } from "./dates";
import { calculateGoalProgress, estimateGoalCompletion, getAccountsForSelectedMonth, goalStatus, refineDebtPayoffCalcWithHistory } from "./goals";
import { computeTotals, latestDashboardState } from "./insights";
import { money } from "./money";
import { addFrequency, normalizeFrequency } from "./transactions";
import { userInterestRate } from "../state/normalize";
import { openingsBetween } from "./newAccounts";

// ── Formatting helpers ─────────────────────────────────────────────────────
const MINUS = "−";
export const signedMoney = (n) => `${n < 0 ? MINUS : "+"}${money(Math.abs(n))}`;
const plainMoney = (n) => money(Math.abs(n));
const monthName = (key) => {
  const [y, m] = key.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("en-AU", { month: "long" });
};
const monthYearOf = (date) => date.toLocaleDateString("en-AU", { month: "long", year: "numeric" });
const roundUpTo = (n, step) => Math.max(step, Math.ceil(n / step) * step);
const pctOf = (part, whole) => (whole ? Math.round((part / whole) * 100) : 0);
const monthsBetween = (a, b) => {
  const [ay, am] = a.split("-").map(Number);
  const [by, bm] = b.split("-").map(Number);
  return (by - ay) * 12 + (bm - am);
};
const listNames = (names) => names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

// ── Account classification ────────────────────────────────────────────────
const isHomeLoan = (a) =>
  a.kind === "debt" && a.subtype !== "credit_card" &&
  (/home|mortgage|house|property|offset/i.test(a.name || "") || /🏠|🏡/.test(a.icon || ""));

export const isCash = (a) =>
  a.kind === "asset" && (
    a.subtype === "savings" || a.subtype === "emergency" ||
    (a.subtype === "other" && /cash|everyday|offset|transaction|bank|saving/i.test(a.name || ""))
  );

const assetGroup = (a) => {
  if (a.subtype === "investment" || a.subtype === "super") return "growth";
  if (isCash(a)) return "cash";
  if (a.subtype === "property") return "property";
  return "other";
};

// Typical Australian rates, used only when an account has no rate of its own.
export const TYPICAL_RATES = { card: 20, personal: 11, car: 9, student: 0, other: 10 };
export function debtRate(a) {
  const own = userInterestRate(a);
  if (own !== null) return { rate: own, assumed: false };
  if (a.subtype === "credit_card") return { rate: TYPICAL_RATES.card, assumed: true };
  const name = a.name || "";
  if (/student|hecs|help/i.test(name)) return { rate: TYPICAL_RATES.student, assumed: true };
  if (/car|vehicle|auto/i.test(name) || /🚗|🚙/.test(a.icon || "")) return { rate: TYPICAL_RATES.car, assumed: true };
  if (a.subtype === "loan") return { rate: TYPICAL_RATES.personal, assumed: true };
  return { rate: TYPICAL_RATES.other, assumed: true };
}

// Bills and essentials vs discretionary. Cash Flow items have no category
// field, so this reads the name and icon. Anything not recognised counts as
// discretionary.
const ESSENTIAL_WORDS = /rent|mortgage|loan|repay|insur|electric|power|energy|gas\b|water|internet|nbn|phone|mobile|child ?care|daycare|school|tuition|fees|rates|strata|council|tax|medical|doctor|pharm|dental|grocer|supermarket|food|fuel|petrol|transport|opal|myki|rego|registration|toll|parking|utilit|bill|super contribution|hecs|debt/i;
const ESSENTIAL_ICONS = /🏠|🏡|🏥|📱|🌐|⚡|👶|🎓|🧾|📋|🛡|🛒|⛽|🏛|🚗|🚙|💳/;
export function isEssential(txn) {
  return ESSENTIAL_WORDS.test(txn.name || "") || ESSENTIAL_WORDS.test(txn.category || "") || ESSENTIAL_ICONS.test(txn.icon || "");
}

// ── Cash flow: what actually falls in a calendar month ─────────────────────
// A recurring item repeats on its own schedule (its date sets the day), so a
// weekly item lands four or five times depending on the month. One-off items
// count only in their own month. Items with no known day count once at their
// monthly equivalent.
function occurrencesInMonth(txn, key) {
  const [y, m] = key.split("-").map(Number);
  const start = new Date(y, m - 1, 1);
  const end = new Date(y, m, 1);
  const amount = Number(txn.amount || 0);
  if (!amount) return 0;
  const endsOn = txn.endsOn ? new Date(txn.endsOn) : null;
  const frequency = normalizeFrequency(txn.frequency || (txn.recurring ? "monthly" : "oneOff"));
  const anchor = txn.date ? new Date(txn.date) : null;

  if (frequency === "oneOff" || !txn.recurring) {
    return anchor && anchor >= start && anchor < end ? amount : 0;
  }
  if (endsOn && endsOn < start) return 0;
  if (txn.dateUnknown || !anchor || Number.isNaN(anchor.getTime())) {
    const perMonth = { weekly: 52 / 12, fortnightly: 26 / 12, monthly: 1, quarterly: 1 / 3, yearly: 1 / 12 }[frequency] ?? 1;
    return amount * perMonth;
  }

  // Step back from the anchor to before the month, then walk forward.
  let d = new Date(anchor);
  let guard = 0;
  while (d >= start && guard < 2000) {
    d = stepBack(d, frequency);
    guard += 1;
  }
  let total = 0;
  while (d < end && guard < 4000) {
    if (d >= start && (!endsOn || d <= endsOn)) total += amount;
    d = addFrequency(d, frequency);
    guard += 1;
  }
  return total;
}

function stepBack(date, frequency) {
  const d = new Date(date);
  switch (frequency) {
    case "weekly": d.setDate(d.getDate() - 7); return d;
    case "fortnightly": d.setDate(d.getDate() - 14); return d;
    case "monthly": d.setMonth(d.getMonth() - 1, Math.min(d.getDate(), 28)); return d;
    case "quarterly": d.setMonth(d.getMonth() - 3, Math.min(d.getDate(), 28)); return d;
    case "yearly": d.setFullYear(d.getFullYear() - 1); return d;
    default: d.setFullYear(d.getFullYear() - 100); return d;
  }
}

export function cashflowForMonth(transactions = [], key) {
  let income = 0, bills = 0, discretionary = 0, items = 0, expenseItems = 0;
  for (const t of transactions) {
    const value = occurrencesInMonth(t, key);
    if (!value) continue;
    items += 1;
    if (t.type === "income") income += value;
    else if (t.type === "expense") {
      expenseItems += 1;
      if (isEssential(t)) bills += value; else discretionary += value;
    }
  }
  const spending = bills + discretionary;
  return { key, income, bills, discretionary, spending, kept: income - spending, items, expenseItems };
}

// ── Balances for a month ────────────────────────────────────────────────────
function accountsFor(state, key, isCurrent) {
  const snap = state.monthSnapshots?.[key];
  if (isCurrent) return snap?.accounts?.length ? snap.accounts : (state.accounts || []);
  return snap?.accounts || null;
}
const netOf = (accounts) => accounts.reduce((s, a) => s + (a.kind === "debt" ? -1 : 1) * Number(a.balance || 0), 0);

// ── What changed, and why ───────────────────────────────────────────────────
// Compares this month with `period` months ago (or the oldest saved month in
// that window) and splits the change by account.
export function netWorthChange(state, period = 1) {
  const cur = state.selectedMonth || currentMonthKey();
  const keys = Object.keys(state.monthSnapshots || {}).filter(k => k < cur && (state.monthSnapshots[k]?.accounts || []).length).sort();
  const target = addMonths(cur, -period);
  const fromKey = keys.includes(target) ? target : keys.find(k => k >= target) || null;
  if (!fromKey) return { available: false, period, monthsSaved: keys.length + 1 };

  const now = accountsFor(state, cur, true);
  const then = accountsFor(state, fromKey, false);
  const match = (a, list) => list.find(b => (a.id && b.id === a.id)) || list.find(b => b.kind === a.kind && (b.name || "").trim().toLowerCase() === (a.name || "").trim().toLowerCase());

  // Accounts added since fromKey start at their opening balance: that isn't
  // growth (or, for a debt, a loss), so only their change since then counts.
  const added = openingsBetween(state, fromKey, cur, now);
  const openingOf = new Map(added.accounts.map(a => [a.id, a]));

  const drivers = [];
  const seen = new Set();
  for (const a of now) {
    const b = match(a, then);
    if (b) seen.add(b);
    const opened = openingOf.get(a.id);
    const before = opened ? Number(opened.balance || 0) : Number(b?.balance || 0);
    const after = Number(a.balance || 0);
    const raw = after - before;
    const contribution = a.kind === "debt" ? -raw : raw;
    drivers.push({ id: a.id || a.name, name: a.name, icon: a.icon, kind: a.kind, subtype: a.subtype, before, after, contribution, isNew: !!opened || !b, addedIn: opened?.firstMonth || null, group: a.kind === "debt" ? "debt" : assetGroup(a) });
  }
  for (const b of then) {
    if (seen.has(b)) continue;
    const before = Number(b.balance || 0);
    drivers.push({ id: b.id || b.name, name: b.name, icon: b.icon, kind: b.kind, subtype: b.subtype, before, after: 0, contribution: b.kind === "debt" ? before : -before, removed: true, group: b.kind === "debt" ? "debt" : assetGroup(b) });
  }

  const fromNet = netOf(then);
  const toNet = netOf(now);
  const delta = toNet - fromNet - added.net;
  const moved = drivers.filter(d => Math.round(d.contribution) !== 0).sort((x, y) => Math.abs(y.contribution) - Math.abs(x.contribution));
  const months = Math.max(1, monthsBetween(fromKey, cur));
  const newThisMonth = added.accounts.filter(a => a.firstMonth === cur);

  return {
    available: true,
    period,
    months,
    fromKey,
    toKey: cur,
    fromNet,
    toNet,
    delta,
    pct: fromNet > 0 ? (delta / fromNet) * 100 : null,
    drivers: moved,
    added: added.accounts.map(a => ({ id: a.id, name: a.name, kind: a.kind, opening: a.balance, month: a.firstMonth })),
    summary: changeSentence(delta, moved) + newAccountsSentence(newThisMonth),
    sinceLabel: `since ${months >= 12 && fromKey.slice(0, 4) !== cur.slice(0, 4) ? monthLabel(fromKey) : monthName(fromKey)}`,
  };
}

function driverPhrase(d) {
  if (d.kind === "debt") {
    if (d.removed) return `clearing your ${d.name}`;
    return d.contribution > 0 ? `paying down your ${d.name}` : `more owed on your ${d.name}`;
  }
  if (d.isNew) return `adding ${d.name}`;
  if (d.removed) return `removing ${d.name}`;
  return d.contribution >= 0 ? `your ${d.name}` : `a lower ${d.name} balance`;
}

function newAccountsSentence(accounts) {
  if (!accounts.length) return "";
  const names = listNames(accounts.map(a => a.name));
  return accounts.length === 1
    ? ` ${names} is new this month, so its balance isn't counted as a change.`
    : ` ${names} are new this month, so their balances aren't counted as a change.`;
}

function changeSentence(delta, drivers) {
  if (!drivers.length) return "No account balance changed.";
  const sameWay = drivers.filter(d => (delta >= 0 ? d.contribution > 0 : d.contribution < 0));
  const top = (sameWay.length ? sameWay : drivers).slice(0, 2);
  const share = Math.abs(top.reduce((s, d) => s + d.contribution, 0)) / Math.max(1, sameWay.reduce((s, d) => s + Math.abs(d.contribution), 0));
  const lead = top.length === 1 || share >= 0.95 ? (top.length === 1 ? "All from" : "Almost all from") : "Mostly from";
  const phrase = top.map(driverPhrase).join(" and ");
  const sentence = `${lead} ${phrase}.`;
  return sentence.charAt(0).toUpperCase() + sentence.slice(1);
}

// ── Savings rate, 3-month rolling ───────────────────────────────────────────
// Savings rate for a typical month: the same monthly-normalised income and
// spending the Cash Flow page and the money date use (yearly items count a
// twelfth, quarterly a third), so a lumpy month doesn't swing it.
export function savingsRate(totals) {
  const income = Number(totals?.income || 0);
  const kept = income - Number(totals?.expenses || 0);
  return {
    available: income > 0,
    rate: income > 0 ? Math.round((kept / income) * 100) : null,
    income,
    kept,
    label: "typical month",
  };
}

// ── Goals, using the Goals page's own status ───────────────────────────────
export function goalPace(state, totals) {
  const accounts = getAccountsForSelectedMonth(state);
  const goals = (state.goals || []).filter(g => !g.archived);
  const rows = goals.map(goal => {
    let calc = calculateGoalProgress(goal, totals, accounts);
    calc = refineDebtPayoffCalcWithHistory(goal, state, calc);
    const forecast = estimateGoalCompletion(goal, state, calc, totals);
    const status = goalStatus({ ...calc, monthlyRate: forecast.monthlyRate || 0 }, goal, forecast);
    const pct = Math.round(Number(calc.progress || 0));
    const need = Number(calc.monthlyNeeded || 0);
    const rate = Math.max(0, Number(forecast.monthlyRate || 0));
    let state_ = "tracking";
    if (status.label === "Complete!" || pct >= 100) state_ = "done";
    else if (status.label === "Behind pace" || status.label === "Deadline passed") state_ = "behind";
    else if (status.label === "Moving away") state_ = "away";
    else if (status.label === "Ahead of pace") state_ = "ahead";
    else if (status.label === "On track" || status.label === "Nearly there") state_ = "on";
    else if (forecast.label === "Need more history" || forecast.label === "No forecast yet" || calc.noTarget) state_ = "data";
    return { goal, calc, forecast, status, pct, need, rate, gap: Math.max(0, need - rate), pace: state_ };
  });
  const order = { behind: 0, away: 0, tracking: 1, data: 2, on: 3, ahead: 4, done: 5 };
  rows.sort((a, b) => order[a.pace] - order[b.pace] || b.gap - a.gap || b.pct - a.pct);
  return {
    rows,
    behind: rows.filter(r => r.pace === "behind" || r.pace === "away"),
    ahead: rows.filter(r => r.pace === "ahead" || r.pace === "on"),
    done: rows.filter(r => r.pace === "done"),
  };
}

// ── Debt: home loan vs everything else ─────────────────────────────────────
export function debtPicture(state, accounts) {
  const debts = accounts.filter(a => a.kind === "debt" && Number(a.balance || 0) > 0);
  const homeLoans = debts.filter(isHomeLoan);
  const other = debts.filter(a => !isHomeLoan(a));
  const homeValue = accounts.filter(a => a.kind === "asset" && a.subtype === "property").reduce((s, a) => s + Number(a.balance || 0), 0);
  const homeLoanTotal = homeLoans.reduce((s, a) => s + Number(a.balance || 0), 0);

  // A rate the user set on the live account wins over an older snapshot copy.
  const live = new Map((state.accounts || []).map(a => [a.id, a]));
  const otherRows = other.map(a => {
    const src = live.get(a.id);
    const { rate, assumed } = debtRate(src && userInterestRate(src) !== null ? src : a);
    const balance = Number(a.balance || 0);
    return { account: a, name: a.name, balance, rate, assumed, monthlyInterest: (balance * rate) / 100 / 12 };
  }).sort((a, b) => b.monthlyInterest - a.monthlyInterest || b.balance - a.balance);

  // Change in other debt over the last 3 saved months.
  const cur = state.selectedMonth || currentMonthKey();
  const pastKey = [3, 2, 1].map(n => addMonths(cur, -n)).find(k => state.monthSnapshots?.[k]?.accounts?.length);
  let otherChange = null;
  if (pastKey) {
    const past = state.monthSnapshots[pastKey].accounts.filter(a => a.kind === "debt" && !isHomeLoan(a)).reduce((s, a) => s + Number(a.balance || 0), 0);
    const nowTotal = otherRows.reduce((s, r) => s + r.balance, 0);
    // A debt added since then isn't "more owed": leave its opening balance out.
    const addedDebt = openingsBetween(state, pastKey, cur, accounts).accounts
      .filter(a => a.kind === "debt" && !isHomeLoan(a)).reduce((s, a) => s + Number(a.balance || 0), 0);
    otherChange = { since: pastKey, months: monthsBetween(pastKey, cur), amount: nowTotal - past - addedDebt };
  }

  const lvr = homeLoanTotal && homeValue ? Math.round((homeLoanTotal / homeValue) * 100) : null;
  return {
    hasDebt: debts.length > 0,
    home: homeLoanTotal ? { balance: homeLoanTotal, value: homeValue, lvr, names: homeLoans.map(a => a.name) } : null,
    other: {
      total: otherRows.reduce((s, r) => s + r.balance, 0),
      monthlyInterest: otherRows.reduce((s, r) => s + r.monthlyInterest, 0),
      rows: otherRows,
      anyAssumed: otherRows.some(r => r.assumed && r.rate > 0),
      change: otherChange,
    },
  };
}

// ── Money date ─────────────────────────────────────────────────────────────
// When your cash would run out. With a shortfall, at today's plan; with a
// surplus, if your income stopped today. Then how much a monthly top-up moves
// that date. `flow` is a typical month ({ income, spending }), the same
// monthly-normalised figures the Cash Flow page shows (yearly items count a
// twelfth, quarterly a third), so a lumpy month doesn't move the date.
const LONG_MONTHS = 120; // beyond 10 years, show "10+ years" instead of a date
export const FLAG_MONTHS = 12; // only a runway of 12 months or less is flagged
export function moneyDate(accounts, flow, today = new Date()) {
  const cashAccounts = accounts.filter(isCash);
  const cash = cashAccounts.reduce((s, a) => s + Math.max(0, Number(a.balance || 0)), 0);
  const out = flow.spending;
  if (!out) return { available: false, reason: "noSpending", cash };

  const at = (months) => {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    d.setDate(d.getDate() + Math.round(months * 30.44));
    return d;
  };

  if (flow.income < out) {
    const burn = out - flow.income;
    const months = cash / burn;
    const far = months > LONG_MONTHS;
    // Small gaps: the top-up that closes the gap. Larger: half of it.
    const closes = burn <= 100;
    const topUp = closes ? roundUpTo(burn, 10) : roundUpTo(burn / 2, 50);
    const newBurn = burn - topUp;
    const later = newBurn > 0 ? Math.round(cash / newBurn - months) : null;
    return {
      // More than 12 months of cash: a gentle nudge in this block only. It's
      // never raised as an attention item (see FLAG_MONTHS).
      available: true, mode: "shortfall", cash, burn, months, far, gentle: cash > 0 && months > FLAG_MONTHS, date: far ? null : at(months),
      sentence: cash <= 0
        ? `In a typical month you spend ${plainMoney(burn)} more than you earn, and no cash is recorded to cover it.`
        : far
          ? `In a typical month you spend a little more than you earn (${plainMoney(burn)}). Your cash covers that comfortably for now.`
          : months > FLAG_MONTHS
            ? `In a typical month you spend ${plainMoney(burn)} more than you earn. Your cash covers that for now, until about ${monthYearOf(at(months))}.`
            : `In a typical month you spend ${plainMoney(burn)} more than you earn, so your cash runs out around ${monthYearOf(at(months))}.`,
      topUp, moveBy: later,
      topUpLine: newBurn <= 0
        ? `Top up ${money(topUp)} a month to close the gap, and your cash stops running down.`
        : `Top up ${money(topUp)} a month to move it ${later} ${later === 1 ? "month" : "months"} later.`,
      cashNames: cashAccounts.map(a => a.name),
    };
  }

  const months = cash / out;
  const topUp = roundUpTo(out / 4, 50); // a year of this adds about 3 months
  const later = Math.round((topUp * 12) / out);
  return {
    available: true, mode: "runway", cash, monthlyOut: out, months, date: at(months),
    sentence: cash > 0
      ? `If your income stopped today, your cash would cover your spending until about ${monthYearOf(at(months))}.`
      : "If your income stopped today, you have no cash recorded to cover your spending.",
    topUp, moveBy: later,
    topUpLine: `Top up ${money(topUp)} a month for a year to move it ${later} ${later === 1 ? "month" : "months"} later.`,
    cashNames: cashAccounts.map(a => a.name),
  };
}

// An account that has fallen three or more saved months in a row.
function fallingAccounts(state, nowAccounts) {
  const cur = state.selectedMonth || currentMonthKey();
  const out = [];
  for (const a of nowAccounts.filter(x => x.kind === "asset" && (isCash(x) || x.subtype === "investment"))) {
    const series = [3, 2, 1].map(n => {
      const acc = state.monthSnapshots?.[addMonths(cur, -n)]?.accounts?.find(b => b.id === a.id || b.name === a.name);
      return acc ? Number(acc.balance || 0) : null;
    });
    if (series.some(v => v === null)) continue;
    const all = [...series, Number(a.balance || 0)];
    if (all[1] < all[0] && all[2] < all[1] && all[3] < all[2]) out.push({ account: a, drop: all[0] - all[3] });
  }
  return out.sort((x, y) => y.drop - x.drop);
}

// ── The report ─────────────────────────────────────────────────────────────
export function buildInsightsReport(rawState, { period = 1 } = {}) {
  const state = latestDashboardState(rawState);
  const totals = computeTotals(state);
  const cur = state.selectedMonth;
  const accounts = accountsFor(state, cur, true);
  const savedMonths = Object.keys(state.monthSnapshots || {}).filter(k => k <= cur && (state.monthSnapshots[k]?.accounts || []).length).length;

  const change = netWorthChange(state, period);
  const lastMonth = period === 1 ? change : netWorthChange(state, 1);
  const flow = cashflowForMonth(state.transactions || [], cur);
  const rate = savingsRate(totals);
  const goals = goalPace(state, totals);
  const debt = debtPicture(state, accounts);
  // Typical month, as on the Cash Flow page (not this calendar month).
  const runway = moneyDate(accounts, { income: totals.income, spending: totals.expenses });
  const falling = fallingAccounts(state, accounts);

  // Balances vs plan: if the plan kept a lot more than balances grew, the
  // usual reason is spending that isn't in Cash Flow.
  let planGap = null;
  if (lastMonth.available && flow.income > 0) {
    const nonGrowth = lastMonth.drivers.filter(d => d.group !== "property").reduce((s, d) => s + d.contribution, 0);
    const gap = flow.kept - nonGrowth;
    if (flow.kept > 0 && gap > Math.max(300, flow.kept * 0.35)) planGap = { kept: flow.kept, moved: nonGrowth, gap };
  }

  // What to do next: ranked, three at most.
  const next = [];
  // Gilbert's rule: more than 12 months of runway is not flagged.
  if (runway.available && runway.mode === "shortfall" && runway.months <= FLAG_MONTHS) {
    next.push({ key: "money-date", severity: 5, tone: "risk", icon: "⚠", title: runway.cash > 0 ? `Your cash runs out around ${monthYearOf(runway.date)}` : `You're ${money(runway.burn)} a month short in a typical month`, body: runway.topUpLine, action: { label: "Open Cash Flow", to: "cash" } });
  }
  if (goals.behind.length) {
    const worst = goals.behind[0];
    const body = worst.pace === "away"
      ? (goals.behind.length === 1 ? "Its balance has gone the wrong way over recent months." : `${worst.goal.name} has moved away from its target over recent months.`)
      : worst.status.label === "Deadline passed"
      ? `${worst.goal.name} passed its deadline at ${worst.pct}%.`
      : worst.need > 0
        ? `${worst.goal.name} needs ${money(worst.need)} a month and is getting ${money(worst.rate)}.`
        : `${worst.goal.name} is ${worst.pct}% of the way there.`;
    next.push({ key: "goal", severity: 4, tone: "risk", icon: "◎", title: goals.behind.length === 1 ? (worst.pace === "away" ? `${worst.goal.name} is moving away from its target` : `${worst.goal.name} is behind pace`) : `${goals.behind.length} goals are behind pace`, body, action: { label: "Open Goals", to: "goals" } });
  }
  const pricey = debt.other.rows.filter(r => r.monthlyInterest >= 20);
  if (pricey.length) {
    const top = pricey[0];
    next.push({ key: "debt", severity: top.account.subtype === "credit_card" ? 4 : 3, tone: "risk", icon: "💳", title: `${top.name} costs about ${money(top.monthlyInterest)} a month`, body: `That's ${money(top.balance)} at ${top.assumed ? "a typical " : ""}${Number(top.rate.toFixed(2))}% interest.${pricey.length > 1 ? ` Your other debts add about ${money(pricey.slice(1).reduce((s, r) => s + r.monthlyInterest, 0))}.` : ""}`, action: { label: "Open Accounts", to: "assets" } });
  }
  if (runway.available && runway.mode === "runway" && runway.months < 1) {
    next.push({ key: "money-date", severity: 3, tone: "risk", icon: "🛡", title: runway.cash > 0 ? `Your cash covers about ${Math.max(1, Math.round(runway.months * 4.35))} weeks of spending` : "No cash buffer recorded", body: runway.topUpLine, action: { label: "Open Cash Flow", to: "cash" } });
  }
  if (falling.length) {
    const f = falling[0];
    next.push({ key: "falling", severity: 2, tone: "risk", icon: "↘", title: `${f.account.name} has fallen 3 months in a row`, body: `Down ${money(f.drop)} since ${monthName(addMonths(cur, -3))}.`, action: { label: "See history", to: "history:assets" } });
  }
  // A typical-month shortfall is already the money-date item above, so only
  // a low (but positive) savings rate gets its own item.
  if (rate.available && rate.rate < 10 && !(rate.kept < 0 && runway.available && runway.mode === "shortfall")) {
    next.push({ key: "savings", severity: rate.rate < 0 ? 4 : 2, tone: "risk", icon: "💰", title: rate.rate < 0 ? "You spend more than you earn in a typical month" : `You keep ${rate.rate}% of your income in a typical month`, body: `${money(Math.abs(rate.kept))} a month ${rate.kept < 0 ? "more out than in" : "left over"}, from your Cash Flow items.`, action: { label: "Open Cash Flow", to: "cash" } });
  }
  if (debt.home?.lvr != null && debt.home.lvr > 80) {
    next.push({ key: "home-loan", severity: 1, tone: "gold", icon: "🏠", title: `Your home loan is ${debt.home.lvr}% of your home's value`, body: "Lenders treat over 80% as high. Each repayment brings it down.", action: { label: "Open Accounts", to: "assets" } });
  }
  next.sort((a, b) => b.severity - a.severity);

  // Going well: three at most.
  const wins = [];
  if (goals.done.length) wins.push({ key: "goal-done", icon: "🏆", title: goals.done.length === 1 ? `${goals.done[0].goal.name} is reached` : `${goals.done.length} goals reached`, body: "Archive it in Goals when you're ready, or raise the target.", action: { label: "Open Goals", to: "goals" } });
  const ahead = goals.rows.filter(r => r.pace === "ahead");
  if (ahead.length) wins.push({ key: "goal-ahead", icon: "🚀", title: ahead.length === 1 ? `${ahead[0].goal.name} is ahead of pace` : `${ahead.length} goals are ahead of pace`, body: ahead[0].forecast.label && ahead[0].forecast.kind === "active" ? `${ahead[0].goal.name} is on course for ${ahead[0].forecast.label}.` : `${ahead[0].pct}% of the way there.`, action: { label: "Open Goals", to: "goals" } });
  if (debt.other.change && debt.other.change.amount < -50) wins.push({ key: "debt-down", icon: "✓", title: `Other debt down ${money(-debt.other.change.amount)}`, body: `Since ${monthName(debt.other.change.since)}, not counting your home loan.`, action: { label: "Open Accounts", to: "assets" } });
  if (rate.available && rate.rate >= 20) wins.push({ key: "savings-good", icon: "💰", title: `You keep ${rate.rate}% of your income`, body: "In a typical month, from your Cash Flow items.", action: { label: "Open Cash Flow", to: "cash" } });
  if (runway.available && runway.mode === "runway" && runway.months >= 6) wins.push({ key: "runway-good", icon: "🛡", title: `${Math.floor(runway.months)} months of cash in reserve`, body: "Enough to cover your spending if your income stopped.", action: { label: "Open Accounts", to: "assets" } });
  const streak = netStreak(state);
  if (streak >= 3) wins.push({ key: "streak", icon: "↗", title: `Net worth up ${streak} months in a row`, body: "Every saved month since " + monthName(addMonths(cur, -streak)) + " has been higher than the one before.", action: { label: "See history", to: "history:net" } });

  // What's missing, said plainly.
  const missing = [];
  if (!lastMonth.available) missing.push({ key: "balances", text: `Save your balances again next month to see what changed and why.`, action: { label: "Update accounts", to: "assets" } });
  if (!flow.income) missing.push({ key: "income", text: "Add your income in Cash Flow to see your savings rate and money date." });
  if (!flow.spending) missing.push({ key: "spending", text: "Add your bills and regular spending in Cash Flow to see where your money goes." });
  else if (flow.expenseItems < 4) missing.push({ key: "few-items", text: `Only ${flow.expenseItems} spending ${flow.expenseItems === 1 ? "item is" : "items are"} in Cash Flow, so your real spending is probably higher than shown.` });
  if (!(state.goals || []).filter(g => !g.archived).length) missing.push({ key: "goals", text: "Add a goal to see whether you're on pace." });

  return {
    monthKey: cur,
    monthName: monthName(cur),
    monthLabel: monthLabel(cur),
    savedMonths,
    itemCount: (state.transactions || []).length,
    change,
    lastMonth,
    flow,
    rate,
    planGap,
    goals,
    debt,
    runway,
    next: next.slice(0, 3),
    nextCount: next.length,
    wins: wins.slice(0, 3),
    missing,
    periods: periodOptions(state),
  };
}

// Period chips: a chip shows only when it reaches further back than the one
// before it, so 3M never repeats 1M on a short history.
function periodOptions(state) {
  let reach = 0;
  return [1, 3, 6, 12].map(p => {
    const c = netWorthChange(state, p);
    const available = c.available && c.months > reach;
    if (available) reach = c.months;
    return { months: p, available, label: p === 12 ? "1Y" : `${p}M` };
  });
}

function netStreak(state) {
  const keys = Object.keys(state.monthSnapshots || {}).filter(k => k <= state.selectedMonth).sort();
  let streak = 0;
  for (let i = keys.length - 1; i > 0; i--) {
    if (monthsBetween(keys[i - 1], keys[i]) !== 1) break;
    const a = state.monthSnapshots[keys[i - 1]];
    const b = state.monthSnapshots[keys[i]];
    const na = a.accounts?.length ? netOf(a.accounts) : Number(a.net || 0);
    const nb = keys[i] === state.selectedMonth ? netOf(accountsFor(state, keys[i], true)) : (b.accounts?.length ? netOf(b.accounts) : Number(b.net || 0));
    const added = openingsBetween(state, keys[i - 1], keys[i], keys[i] === state.selectedMonth ? accountsFor(state, keys[i], true) : b.accounts).net;
    if (nb - added > na) streak += 1; else break;
  }
  return streak;
}

// ── For the Insights card on Overview ──────────────────────────────────────
// One ranked list: things to act on first, then things going well. Overview
// passes `exclude` keys for what its own cards already show.
export function overviewInsights(state, { exclude = [] } = {}) {
  const r = buildInsightsReport(state);
  const ex = new Set(exclude);
  return {
    report: r,
    items: [...r.next, ...r.wins].filter(i => !ex.has(i.key)),
  };
}

export { listNames };
