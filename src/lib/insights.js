import { getCurrentAge } from "./user";
import { historyRows } from "./history";
import { addMonths, currentMonthKey, isFutureMonth, monthLabel } from "./dates";
import { calculateGoalProgress, deadlineEnd, estimateGoalCompletion, getAccountsForSelectedMonth, goalIconForType, goalStatus, refineDebtPayoffCalcWithHistory } from "./goals";
import { currencySign, money } from "./money";
import { monthlyEquivalent, upcomingTransactions } from "./transactions";
import { openingsBetween } from "./newAccounts";

export function buildGrowUpInsights(state, totals) {
  const latest = latestDashboardState(state);
  const latestTotals = computeTotals(latest);
  const accounts = getAccountsForSelectedMonth(latest);
  const assetAccounts = accounts.filter(a => a.kind === "asset" && Number(a.balance || 0) > 0);
  const debtAccounts = accounts.filter(a => a.kind === "debt" && Number(a.balance || 0) > 0);
  const topAsset = assetAccounts.slice().sort((a,b)=>Number(b.balance||0)-Number(a.balance||0))[0];

  const insights = [];

  const netChange = latestTotals.net - latestTotals.prevNet;
  if (latestTotals.prevNet) {
    insights.push({
      key: "net",
      icon: netChange >= 0 ? "↗" : "↘",
      label: "Net worth",
      title: `${netChange >= 0 ? "Up" : "Down"} ${money(Math.abs(netChange))}`,
      body: `${netChange >= 0 ? "Growth" : "Drop"} versus the previous month.`,
      tone: netChange >= 0 ? "gain" : "risk"
    });
  }

  if (topAsset && latestTotals.assets) {
    const pct = Math.round((Number(topAsset.balance || 0) / Math.max(1, latestTotals.assets)) * 100);
    insights.push({
      key: "concentration",
      icon: "◔",
      label: "Concentration",
      title: `${topAsset.name} is ${pct}%`,
      body: "Your largest asset currently drives the biggest share of your wealth.",
      tone: "gold"
    });
  }

  if (debtAccounts.length) {
    const totalDebt = debtAccounts.reduce((s,a)=>s+Number(a.balance||0),0);
    const debtRatio = latestTotals.assets ? Math.round((totalDebt / Math.max(1, latestTotals.assets)) * 100) : 0;
    insights.push({
      key: "debt",
      icon: "!",
      label: "Debt pressure",
      title: `${debtRatio}% debt ratio`,
      body: debtRatio <= 35 ? "Debt looks controlled relative to assets." : "Debt is taking a meaningful share of your balance sheet.",
      tone: debtRatio <= 35 ? "gain" : "risk"
    });
  }

  const activeGoals = (latest.goals || []).filter(g => !g.archived);
  if (activeGoals.length) {
    const accountsForMonth = getAccountsForSelectedMonth(latest);
    const goalScores = activeGoals.map(g => {
      let calc = calculateGoalProgress(g, latestTotals, accountsForMonth);
      calc = refineDebtPayoffCalcWithHistory(g, latest, calc);
      const forecast = estimateGoalCompletion(g, latest, calc, latestTotals);
      return { goal:g, calc, forecast };
    }).sort((a,b)=>Number(b.calc.progress||0)-Number(a.calc.progress||0));

    const best = goalScores[0];
    if (best) {
      insights.push({
        key: "goal",
        icon: "◎",
        label: "Goal pace",
        title: `${best.goal.name} leads`,
        body: `${Math.round(best.calc.progress || 0)}% complete${best.forecast?.label ? ` · ${best.forecast.label}` : ""}.`,
        tone: "forecast"
      });
    }
  }

  const cashIn = latestTotals.income;
  const cashOut = latestTotals.expenses;
  if (cashIn || cashOut) {
    const surplus = cashIn - cashOut;
    insights.push({
      key: "cashflow",
      icon: surplus >= 0 ? "+" : "−",
      label: "Cash flow",
      title: `${surplus >= 0 ? "Surplus" : "Shortfall"} ${money(Math.abs(surplus))}`,
      body: "Based on recurring and upcoming transactions currently entered.",
      tone: surplus >= 0 ? "gain" : "risk"
    });
  }

  return insights.slice(0, 5);
}


// Wealth Timeline projections live in lib/projection.js.

export function getProfileMonthlyExpenses(state, totals) {
  if (totals && totals.expenses > 0) return totals.expenses;
  const profileExpenses = (state.profile?.expenses || []);
  return profileExpenses.reduce((s, e) => s + Number(e.amount || 0), 0);
}

export function getProfileMonthlyIncome(state, totals) {
  if (totals && totals.income > 0) return totals.income;
  return Number(state.profile?.income || 0);
}

// ── Onboarding Wizard ────────────────────────────────────────────────────────
export function latestDashboardState(state) {
  const snapshotKeys = Object.keys(state.monthSnapshots || {}).filter(key => !isFutureMonth(key));
  const latestSnapshotKey = snapshotKeys.length ? snapshotKeys.sort().at(-1) : null;
  // Live accounts always describe the present, so the dashboard should show
  // the current month whenever they exist. Only fall back to the most recent
  // snapshot when there are no live accounts (e.g. restored history only) —
  // otherwise a backfilled past month would masquerade as "now".
  const hasLiveAccounts = (state.accounts || []).length > 0;
  const selectedMonth = hasLiveAccounts ? currentMonthKey() : (latestSnapshotKey || currentMonthKey());
  return { ...state, selectedMonth };
}

export function computeTotals(state) {
  const current = state.monthSnapshots?.[state.selectedMonth];
  const prevKey = addMonths(state.selectedMonth, -1);
  const prev = state.monthSnapshots?.[prevKey];

  const accountSource = current?.accounts || state.accounts;
  const assets = accountSource.filter(a => a.kind === "asset").reduce((s,a)=>s+Number(a.balance || 0),0);
  const debts = accountSource.filter(a => a.kind === "debt").reduce((s,a)=>s+Number(a.balance || 0),0);

  // Rule: if a previous month was not entered and saved, previous balances are zero.
  // An account added this month starts at its balance: it counts in this
  // month's totals but not in the change, so last month's figures are made
  // comparable by including its opening balance (see lib/newAccounts.js).
  const added = prev ? openingsBetween(state, prevKey, state.selectedMonth, accountSource) : { assets:0, debts:0, accounts:[] };
  const prevAssets = prev ? Number(prev.assets || 0) + added.assets : 0;
  const prevDebts = prev ? Number(prev.debts || 0) + added.debts : 0;

  const income = state.transactions
    .filter(t => t.type === "income" && t.recurring)
    .reduce((s,t)=>s+monthlyEquivalent(t),0);

  const expenses = state.transactions
    .filter(t => t.type === "expense" && t.recurring)
    .reduce((s,t)=>s+monthlyEquivalent(t),0);

  return { assets, debts, net: assets-debts, prevAssets, prevDebts, prevNet: prevAssets-prevDebts, newAccounts: added.accounts, income, expenses };
}

export function sixMonthAnimationStart(state, fallbackValue) {
  const rows = historyRows(state).sort((a, b) => a.key.localeCompare(b.key));
  const selectedIndex = rows.findIndex(r => r.key === state.selectedMonth);

  if (selectedIndex >= 0) {
    const startIndex = Math.max(0, selectedIndex - 5);
    return Number(rows[startIndex]?.net || 0);
  }

  const latestSix = rows.slice(-6);
  if (latestSix.length) return Number(latestSix[0].net || 0);

  return Number(fallbackValue || 0);
}



// Picks one goal for the Overview card, the same one every time for the same
// data, and says why it was picked. Order: a goal behind its deadline pace,
// then the next deadline within a year, then the goal closest to done.
export function selectSmartDashboardGoal(goals, dashboardState, dashboardTotals, accounts) {
  const activeGoals = (goals || []).filter(g => !g.archived);
  if (!activeGoals.length) return null;

  const DAY = 1000 * 60 * 60 * 24;
  const enriched = activeGoals.map((goal, index) => {
    let calc = calculateGoalProgress(goal, dashboardTotals, accounts);
    calc = refineDebtPayoffCalcWithHistory(goal, dashboardState, calc);
    const forecast = estimateGoalCompletion(goal, dashboardState, calc, dashboardTotals);
    const progress = Number(calc.progress || 0);
    const end = deadlineEnd(goal.deadline);
    const deadlineMs = end ? end.getTime() - Date.now() : null;
    const status = goalStatus(calc, goal, forecast);
    return { goal, calc, forecast, index, progress, deadlineMs, status };
  });

  const open = enriched.filter(e => e.progress < 100 && !e.calc.noTarget);
  const pool = open.length ? open : enriched;
  const byDeadline = (a, b) => (a.deadlineMs ?? Infinity) - (b.deadlineMs ?? Infinity) || a.index - b.index;

  const behind = pool
    .filter(e => e.deadlineMs != null && e.deadlineMs > 0 && (e.status.label === "Behind pace" || e.forecast.kind === "warning"))
    .sort(byDeadline)[0];
  if (behind) return { ...behind, mode: "attention", modeLabel: "Needs attention" };

  const soon = pool
    .filter(e => e.deadlineMs != null && e.deadlineMs > 0 && e.deadlineMs <= 365 * DAY)
    .sort(byDeadline)[0];
  if (soon) return { ...soon, mode: "deadline", modeLabel: "Closest deadline" };

  const top = pool.slice().sort((a, b) => b.progress - a.progress || a.index - b.index)[0];
  if (top.progress >= 100) return { ...top, mode: "done", modeLabel: "Goal reached" };
  const label = top.progress >= 75 ? "Nearly there" : pool.length > 1 ? "Most progress" : "Your goal";
  return { ...top, mode: "progress", modeLabel: label };
}


export function weightedThreeMonthMomentum(state, currentNet) {
  const rows = historyRows(state)
    .slice()
    .sort((a, b) => a.key.localeCompare(b.key))
    .filter(r => Number.isFinite(Number(r.net)));

  if (rows.length < 2) return 0;

  const latest = Number(currentNet ?? rows.at(-1)?.net ?? 0);
  const comparisons = rows.slice(-4, -1).map((row, index, arr) => {
    const previous = Number(row.net || 0);
    if (!previous) return 0;
    const growth = ((latest - previous) / Math.abs(previous)) * 100;
    // Heavier weight on more recent months.
    const weights = [0.2, 0.3, 0.5];
    return growth * weights[Math.max(0, 3 - arr.length + index)];
  });

  const usedWeights = comparisons.length === 1 ? 0.5 : comparisons.length === 2 ? 0.8 : 1;
  const score = comparisons.reduce((sum, value) => sum + value, 0) / usedWeights;

  return Math.round(score);
}



export function upcomingTransactionsForDashboard(state, limit = 4) {
  // Show each item once, at its next date, so a weekly item (e.g. Gym)
  // can't fill every slot. upcomingTransactions returns occurrences sorted by
  // date, so the first one kept per item is its next occurrence.
  const seen = new Set();
  return upcomingTransactions(state.transactions || [], 365)
    .map(txn => ({
      ...txn,
      dateObj: new Date(txn.occurrenceDate || txn.date)
    }))
    .filter(txn => txn.dateObj && !Number.isNaN(txn.dateObj.getTime()))
    .filter(txn => {
      const key = txn.id ?? `${txn.name}|${txn.type}|${txn.amount}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, limit);
}




