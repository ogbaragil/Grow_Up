import { historyRows } from "./history";
import { addMonths, currentMonthKey, monthDistance, monthLabel } from "./dates";

import { money } from "./money";
import { openingsBetween } from "./newAccounts";

export function goalPct(g) {
  // Backward-compatible fallback for simple/manual goals.
  if (!g.target) return 0;
  return Math.max(0, Math.min(100, Number(g.current || 0) / Number(g.target || 1) * 100));
}

export function getAccountsForSelectedMonth(state) {
  const snap = state.monthSnapshots?.[state.selectedMonth];
  return snap?.accounts || state.accounts || [];
}

export function findAccount(accounts, goal) {
  if (!goal.accountId && !goal.account) return null;
  return accounts.find(a => a.id === goal.accountId || a.name === goal.account) || null;
}

export function calculateGoalProgress(goal, totals, accounts) {
  const goalType = goal.goalType || inferGoalType(goal, accounts);
  const target = Number(goal.target || 0);
  const start = Number(goal.start || goal.startAmount || 0);
  const linkedAccount = findGoalAccountInSnapshot(accounts, goal);

  let current = Number(goal.current || 0);
  let sourceLabel = goal.account || "Manual";

  if (goalType === "netWorth") {
    current = Number(totals.net || 0);
    sourceLabel = "Net Worth";
  }

  if (goalType === "accountGrowth") {
    current = linkedAccount ? Number(linkedAccount.balance || 0) : Number(goal.current || 0);
    sourceLabel = linkedAccount?.name || goal.account || "Manual account";
  }

  if (goalType === "debtPayoff") {
    current = linkedAccount ? Number(linkedAccount.balance || 0) : Number(goal.current || 0);
    sourceLabel = linkedAccount?.name || goal.account || "Manual debt";

    // Debt payoff target is always zero debt.
    // If no starting debt was stored, use the largest known debt value from current/start fields.
    // Historical snapshot forecasting can refine this further in GoalCard.
    const originalDebt = Math.max(
      Number(start || 0),
      Number(goal.originalDebt || 0),
      Number(goal.target || 0),
      Number(current || 0)
    );

    const paidOff = Math.max(0, originalDebt - current);
    const progress = originalDebt > 0 ? clamp((paidOff / originalDebt) * 100) : 0;
    const remaining = Math.max(0, current);

    return {
      goalType,
      current,
      target: 0,
      start: originalDebt,
      progress,
      remaining,
      sourceLabel,
      monthlyNeeded: monthlyNeeded(remaining, goal.deadline)
    };
  }

  if (goalType === "savings") {
    current = linkedAccount ? Number(linkedAccount.balance || 0) : Number(goal.current || 0);
    sourceLabel = linkedAccount?.name || goal.account || "Manual account";
    const progress = target > 0 ? clamp((current / target) * 100) : 0;
    const remaining = Math.max(0, target - current);
    return { goalType, current, target, start, progress, remaining, sourceLabel, monthlyNeeded: monthlyNeeded(remaining, goal.deadline) };
  }

  if (goalType === "fire") {
    current = Number(totals.net || 0);
    // Use the user's manually set target. Fall back to 25× expenses only if
    // no target has been set and expenses exist. Show 0 progress if neither.
    const manualTarget = Number(goal.target || 0);
    const expenseBased = Number(totals.expenses || 0) * 12 * 25;
    const fireTarget = manualTarget > 0 ? manualTarget : expenseBased > 0 ? expenseBased : 0;
    sourceLabel = "Financial Independence";
    if (fireTarget <= 0) {
      return { goalType, current, target: 0, start, progress: 0, remaining: 0, sourceLabel, monthlyNeeded: 0, noTarget: true };
    }
    const progress = clamp((current / fireTarget) * 100);
    const remaining = Math.max(0, fireTarget - current);
    return { goalType, current, target: fireTarget, start, progress, remaining, sourceLabel, monthlyNeeded: monthlyNeeded(remaining, goal.deadline) };
  }

  const progress = target > 0 ? clamp((current / target) * 100) : 0;
  const remaining = Math.max(0, target - current);

  return {
    goalType,
    current,
    target,
    start,
    progress,
    remaining,
    sourceLabel,
    monthlyNeeded: monthlyNeeded(remaining, goal.deadline)
  };
}

export function inferGoalType(goal, accounts) {
  if (goal.account === "Net Worth" || goal.account === "NET_WORTH") return "netWorth";
  const linked = findAccount(accounts, goal);
  if (linked?.kind === "debt" || Number(goal.target || 0) === 0) return "debtPayoff";
  return "accountGrowth";
}

export function clamp(n) {
  return Math.max(0, Math.min(100, Number(n || 0)));
}

// A goal deadline is a calendar day ("2026-12-31" from the date picker). It
// runs to the END of that day in the person's own time zone. new Date("2026-12-31")
// would be midnight UTC instead: the start of the day, and the day before in
// the Americas. Every deadline comparison goes through here.
export function deadlineDate(deadline) {
  if (!deadline) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(deadline));
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(deadline);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function deadlineEnd(deadline) {
  const d = deadlineDate(deadline);
  return d ? new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999) : null;
}

export function isDeadlinePassed(deadline, now = new Date()) {
  const end = deadlineEnd(deadline);
  return !!end && end < now;
}

export function monthlyNeeded(remaining, deadline) {
  if (!deadline || remaining <= 0) return 0;
  const now = new Date();
  const end = deadlineEnd(deadline);
  if (!end) return 0;
  if (end <= now) return remaining;
  const months = Math.max(1, ((end.getFullYear() - now.getFullYear()) * 12) + (end.getMonth() - now.getMonth()));
  return Math.ceil(remaining / months);
}



export function normalizeAccountName(name) {
  return String(name || "")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function accountNameAliases(name) {
  const normalized = normalizeAccountName(name);
  const aliases = new Set([normalized]);

  const map = {
    "personal loan": ["loan", "debt loan"],
    "credit card balance": ["credit card", "income tax debt", "tax debt"],
    "income tax debt": ["credit card balance", "tax debt"],
    "retirement fund": ["hesta super", "super", "retirement"],
    "investment portfolio": ["fire", "stocks", "investments"],
    "vehicle savings": ["tesla model 3", "car", "vehicle"],
    "emergency fund": ["lgds", "business asset", "cash reserve"]
  };

  Object.entries(map).forEach(([key, values]) => {
    if (normalized === key || values.includes(normalized)) {
      aliases.add(key);
      values.forEach(v => aliases.add(v));
    }
  });

  return aliases;
}

export function findGoalAccountInSnapshot(accounts, goal) {
  if (!accounts?.length) return null;

  if (goal.accountId) {
    const byId = accounts.find(a => a.id === goal.accountId);
    if (byId) return byId;
  }

  const normalizedGoalAccount = normalizeAccountName(goal.account);
  const byExactName = accounts.find(a => normalizeAccountName(a.name) === normalizedGoalAccount);
  if (byExactName) return byExactName;

  // Migration fallback for older saved goals/accounts that predate explicit account.subtype.
  const aliases = accountNameAliases(goal.account);
  return accounts.find(a => aliases.has(normalizeAccountName(a.name))) || null;
}

export function goalValueForSnapshot(goal, snapshot) {
  const accounts = snapshot?.accounts || [];
  const totals = {
    assets: Number(snapshot?.assets || 0),
    debts: Number(snapshot?.debts || 0),
    net: Number(snapshot?.net || 0)
  };

  const goalType = goal.goalType || inferGoalType(goal, accounts);

  // FIRE goals track net worth too (see calculateGoalProgress), not an account.
  if (goalType === "netWorth" || goalType === "fire") return totals.net;

  const account = findGoalAccountInSnapshot(accounts, goal);
  if (!account) return null;

  return Number(account.balance || 0);
}

// A goal's value in each saved month, oldest first. New accounts aren't
// progress: for an account goal, months before the account first had a
// balance (the $0 placeholders written when it was added) are left out, and
// with `forPace` a net worth goal's months leave out new accounts' opening
// balances, so the pace only counts real change (see lib/newAccounts.js).
export function goalHistory(goal, state, { forPace = false } = {}) {
  let rows = historyRows(state)
    .slice()
    .sort((a, b) => a.key.localeCompare(b.key))
    .map(row => ({
      key: row.key,
      accounts: row.accounts,
      value: goalValueForSnapshot(goal, state.monthSnapshots?.[row.key])
    }))
    .filter(row => row.value !== null && Number.isFinite(row.value));

  const goalType = goal.goalType || inferGoalType(goal, rows.at(-1)?.accounts || state.accounts || []);
  const tracksNet = goalType === "netWorth" || goalType === "fire";
  if (!tracksNet) {
    const firstWithBalance = rows.findIndex(r => Number(r.value) !== 0);
    if (firstWithBalance > 0) rows = rows.slice(firstWithBalance);
  } else if (forPace) {
    let added = 0;
    rows = rows.map((r, i) => {
      if (i > 0) added += openingsBetween(state, rows[i - 1].key, r.key, r.accounts).net;
      return { ...r, value: r.value - added };
    });
  }
  return rows.map(({ key, value }) => ({ key, value }));
}

export function estimateGoalCompletion(goal, state, currentCalc, totals) {
  const rows = goalHistory(goal, state, { forPace: true });

  if (rows.length < 2) {
    // A goal with no linked account has no history at all, however many
    // months are saved: say so instead of asking for more snapshots.
    const goalType = currentCalc?.goalType || goal.goalType;
    const tracksTotals = goalType === "netWorth" || goalType === "fire";
    const latestKey = Object.keys(state.monthSnapshots || {}).sort().pop();
    const latestAccounts = latestKey ? state.monthSnapshots[latestKey]?.accounts : state.accounts;
    const linked = tracksTotals || !!findGoalAccountInSnapshot(latestAccounts || state.accounts || [], goal);
    return linked
      ? { label: "Need more history", detail: "Add next month's balances to get a forecast.", monthlyRate: 0, kind: "neutral" }
      : { label: "No forecast yet", detail: "Link this goal to an account (Edit) to get a forecast.", monthlyRate: 0, kind: "neutral" };
  }

  const recent = rows.slice(-12);
  const first = recent[0];
  const last = recent[recent.length - 1];
  const monthSpan = Math.max(1, monthDistance(first.key, last.key));
  const goalType = currentCalc.goalType || goal.goalType;

  let monthlyRate = 0;
  let remaining = Number(currentCalc.remaining || 0);

  if (goalType === "debtPayoff") {
    monthlyRate = (Number(first.value || 0) - Number(last.value || 0)) / monthSpan;

    if (monthlyRate <= 0) {
      const bestOlder = recent
        .slice(0, -1)
        .map(row => ({ ...row, drop: Number(row.value || 0) - Number(last.value || 0) }))
        .sort((a, b) => b.drop - a.drop)[0];

      if (bestOlder?.drop > 0) {
        monthlyRate = bestOlder.drop / Math.max(1, monthDistance(bestOlder.key, last.key));
      }
    }

    remaining = Number(currentCalc.remaining || 0);
  } else {
    monthlyRate = (Number(last.value || 0) - Number(first.value || 0)) / monthSpan;

    if (monthlyRate <= 0) {
      const bestOlder = recent
        .slice(0, -1)
        .map(row => ({ ...row, gain: Number(last.value || 0) - Number(row.value || 0) }))
        .sort((a, b) => b.gain - a.gain)[0];

      if (bestOlder?.gain > 0) {
        monthlyRate = bestOlder.gain / Math.max(1, monthDistance(bestOlder.key, last.key));
      }
    }

    remaining = Number(currentCalc.remaining || 0);
  }

  // Historical pace only — no surplus blending
  if (currentCalc.progress >= 100 || remaining <= 0) {
    return {
      label: "Already complete",
      detail: "Goal has been reached.",
      monthlyRate,
      kind: "complete"
    };
  }

  if (monthlyRate <= 0) {
    return {
      label: "No clear ETA",
      detail: "Historical data is flat or moving away from this goal.",
      monthlyRate,
      kind: "warning"
    };
  }

  const monthsToFinish = Math.ceil(remaining / monthlyRate);
  const completionKey = addMonths(state.selectedMonth || currentMonthKey(), monthsToFinish);

  const [ey, em] = completionKey.split("-").map(Number);
  return {
    label: monthLabel(completionKey),
    etaDate: new Date(ey, em - 1, 1).toISOString(),
    detail: `Based on ${money(monthlyRate)}/mo historical pace`,
    monthlyRate,
    monthsToFinish,
    kind: "active"
  };
}

export function refineDebtPayoffCalcWithHistory(goal, state, calc) {
  if ((calc.goalType || goal.goalType) !== "debtPayoff") return calc;

  const historicalValues = historyRows(state)
    .map(row => goalValueForSnapshot(goal, state.monthSnapshots?.[row.key]))
    .filter(value => value !== null && Number.isFinite(value))
    .map(Number);

  if (!historicalValues.length) return calc;

  const historicalStart = Math.max(...historicalValues, Number(calc.start || 0), Number(calc.current || 0));
  const current = Number(calc.current || historicalValues.at(-1) || 0);
  const paidOff = Math.max(0, historicalStart - current);
  const progress = historicalStart > 0 ? clamp((paidOff / historicalStart) * 100) : 0;

  return {
    ...calc,
    start: historicalStart,
    progress,
    remaining: Math.max(0, current),
    monthlyNeeded: monthlyNeeded(Math.max(0, current), goal.deadline)
  };
}

// A goal whose balance has gone the wrong way over its recent history (the
// forecast found no month it was worse off than now, and the trend is
// negative). Goals, Overview and Insights all use this, so they agree.
export function isMovingAway(forecast) {
  return forecast?.label === "No clear ETA" && Number(forecast.monthlyRate) < 0;
}

export function goalStatus(calc, goal, forecast = null) {
  if (calc.progress >= 100) {
    return { kind:"complete", icon:"🎉", label:"Complete!", detail:"Goal reached" };
  }
  if (calc.noTarget) {
    return { kind:"active", icon:"⚙️", label:"Set a target", detail:"Enter a target to track progress" };
  }
  const deadlinePassed = isDeadlinePassed(goal.deadline);
  if (isMovingAway(forecast) && !deadlinePassed) {
    return { kind:"warning", icon:"↘", label:"Moving away", detail:"The balance has gone the wrong way recently" };
  }

  const pct = Math.round(calc.progress || 0);
  const hasDeadline = !!deadlineEnd(goal.deadline);
  const need = calc.monthlyNeeded;

  if (!hasDeadline) {
    if (pct >= 75) return { kind:"complete", icon:"🔥", label:"Nearly there", detail:`${pct}% complete` };
    if (pct >= 40) return { kind:"active", icon:"📈", label:"On track", detail:`${pct}% complete` };
    return { kind:"active", icon:"🎯", label:"Started", detail:`${pct}% complete` };
  }

  const now = new Date();
  const deadline = deadlineDate(goal.deadline);
  // Calendar months after this one. 0 = the deadline falls this month, which
  // is still open until the end of the deadline day.
  const monthsLeft = Math.max(0, (deadline.getFullYear()-now.getFullYear())*12+(deadline.getMonth()-now.getMonth()));

  if (deadlinePassed) {
    return pct >= 100
      ? { kind:"complete", icon:"🎉", label:"Complete!", detail:"Deadline reached" }
      : { kind:"warning", icon:"⚠️", label:"Deadline passed", detail:`${pct}% complete at deadline` };
  }

  if (need <= 0) {
    return { kind:"complete", icon:"✅", label:"Ahead of pace", detail:`On track for ${deadline.toLocaleDateString("en-AU",{month:"short",year:"numeric"})}` };
  }

  const monthlyRate = calc.monthlyRate || 0;
  if (monthlyRate > 0) {
    const ratio = monthlyRate / need;
    if (ratio >= 1.1) return { kind:"complete", icon:"🚀", label:"Ahead of pace", detail:`${Math.round(ratio*100-100)}% faster than needed` };
    if (ratio >= 0.8) return { kind:"active", icon:"✓", label:"On track", detail:`${money(need)}/mo needed` };
    return { kind:"warning", icon:"⚠️", label:"Behind pace", detail:`Need ${money(need)}/mo, tracking lower` };
  }

  return { kind:"active", icon:"⏳", label:"Tracking", detail:`${money(need)}/mo needed · ${monthsLeft > 0 ? `${monthsLeft}mo left` : "due this month"}` };
}

export function goalTypeLabel(type) {
  return {
    netWorth: "Net Worth Goal",
    accountGrowth: "Account Growth Goal",
    debtPayoff: "Debt Payoff Goal",
    savings: "Savings Goal",
    fire: "FIRE"
  }[type || "accountGrowth"] || "Goal";
}

export function goalIconForType(type) {
  return {
    netWorth: "🎯",
    accountGrowth: "💼",
    debtPayoff: "⚡",
    savings: "🏦",
    fire: "🔥"
  }[type || "accountGrowth"] || "🎯";
}

export function goalColorForType(type) {
  return {
    netWorth: "purple",
    accountGrowth: "green",
    debtPayoff: "red",
    savings: "blue",
    fire: "gold"
  }[type || "accountGrowth"] || "green";
}


// Goal cards share the graphite card style; a goal's colour is an accent
// (ring, bar and icon) from a muted set that reads on graphite in both themes.
const GOAL_ACCENTS = {
  green: "#6FD39C",
  blue: "#9DA8FF",
  purple: "#C3A6F2",
  gold: "#E6C277",
  red: "#F4A08C",
};
export function goalAccent(goal) {
  const key = goal?.color || goalColorForType(goal?.goalType);
  return GOAL_ACCENTS[key] || GOAL_ACCENTS.green;
}
