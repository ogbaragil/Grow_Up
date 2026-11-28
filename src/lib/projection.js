// ── One projection engine for the whole app ────────────────────────────────
// Compound Wealth and the Wealth Timeline both project from here, so a date
// in one agrees with a date in the other.
//
// The model, in today's dollars:
//   investable(m) = investable(m-1) × (1 + real monthly return) + monthly saving
//   net worth(m)  = investable(m) + other assets − debts(m)
// Other assets (a home, a car) are held at today's value. Debts fall by the
// measured monthly paydown, before interest, or stay where they are.
// Investment growth comes only from the return; "saving" is new money in.

import { getAccountsForSelectedMonth, calculateGoalProgress, estimateGoalCompletion, refineDebtPayoffCalcWithHistory, goalAccent, goalIconForType } from "./goals";
import { computeTotals, getProfileMonthlyExpenses, getProfileMonthlyIncome, latestDashboardState } from "./insights";
import { getCurrentAge } from "./user";
import { currencySign, shortMoney } from "./money";
import { openingsBetween } from "./newAccounts";

export const INFLATION_RATE = 2.5;
export const DEFAULT_RETURN = 7;
export const INVESTABLE = new Set(["savings", "investment", "super", "emergency"]);
const MAX_MONTHS = 720;

// Monthly contributions at the end of each month, compounded monthly at the
// equivalent of the annual rate. With `inflation` set, the rate is converted
// to a real rate so every value is in today's dollars.
export function projectWealth({ start, monthly, years, rate, startYear, age, inflation = 0 }) {
  const s = Math.max(0, Number(start) || 0);
  const m = Math.max(0, Number(monthly) || 0);
  const yrs = Math.max(0, Math.round(Number(years) || 0));
  const monthlyRate = monthlyRealRate(rate, inflation);
  const sy = Number(startYear) || new Date().getFullYear();
  const a0 = age == null || age === "" ? null : Number(age);

  const rows = [{ year: sy, age: a0, contributions: s, growth: 0, value: s }];
  let value = s;
  for (let y = 1; y <= yrs; y++) {
    for (let k = 0; k < 12; k++) value = value * (1 + monthlyRate) + m;
    const contributions = s + m * 12 * y;
    // Growth is cumulative (value minus everything put in), like the other columns.
    rows.push({ year: sy + y, age: a0 == null ? null : a0 + y, contributions, growth: value - contributions, value });
  }
  const futureValue = value;
  const totalContributions = s + m * 12 * yrs;
  const totalGrowth = Math.max(0, futureValue - totalContributions);
  return { rows, futureValue, totalContributions, totalGrowth, endYear: sy + yrs };
}

export function monthlyRealRate(ratePct, inflationPct = 0) {
  const nominal = (Number(ratePct) || 0) / 100;
  const infl = (Number(inflationPct) || 0) / 100;
  const annual = (1 + nominal) / (1 + infl) - 1;
  return Math.pow(1 + annual, 1 / 12) - 1;
}

const isInvestable = (a) => a.kind === "asset" && INVESTABLE.has(a.subtype);
const sumBy = (list, pick) => list.reduce((s, a) => s + Math.max(0, Number(a.balance) || 0) * (pick(a) ? 1 : 0), 0);

export function splitAccounts(accounts = []) {
  return {
    investable: sumBy(accounts, isInvestable),
    other: sumBy(accounts, (a) => a.kind === "asset" && !isInvestable(a)),
    debts: sumBy(accounts, (a) => a.kind === "debt"),
  };
}

export function investableAssets(state) {
  try {
    return splitAccounts(getAccountsForSelectedMonth(latestDashboardState(state)) || []).investable;
  } catch {
    return 0;
  }
}

const monthKeyOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

// Monthly balances, oldest first, with this month's live accounts as the last point.
function balanceHistory(state, latest) {
  const nowKey = monthKeyOf(new Date());
  const rows = Object.entries(state.monthSnapshots || {})
    .filter(([key]) => key <= nowKey)
    .map(([key, snap]) => ({ key, ...splitAccounts(snap.accounts || []) }))
    .sort((a, b) => a.key.localeCompare(b.key));
  const live = getAccountsForSelectedMonth(latest) || [];
  if (live.length) {
    const key = latest.selectedMonth || nowKey;
    const point = { key, ...splitAccounts(live) };
    const i = rows.findIndex((r) => r.key === key);
    if (i >= 0) rows[i] = point; else rows.push(point);
    rows.sort((a, b) => a.key.localeCompare(b.key));
  }
  return rows;
}

export function birthKnown(profile) {
  return typeof profile?.birth === "string" && /^\d{4}-\d{2}$/.test(profile.birth);
}

// Everything a projection needs about this user, worked out once.
export function wealthPlan(state) {
  const latest = latestDashboardState(state);
  const totals = computeTotals(latest);
  const accounts = getAccountsForSelectedMonth(latest) || [];
  const now = splitAccounts(accounts);
  const profile = state.profile || {};
  const rate = Number(profile.compoundInputs?.rate) || DEFAULT_RETURN;
  const inflation = INFLATION_RATE;

  const income = getProfileMonthlyIncome(state, totals);
  const expenses = getProfileMonthlyExpenses(state, totals);
  const surplus = Math.round(income - expenses);

  // Pace: measured from three or more months of balances; before that, the
  // planned surplus from Cash Flow. Growth is taken out of the measured
  // change, because the return adds it back in the projection.
  const history = balanceHistory(state, latest).slice(-7);
  let saving = null, source = "none", paydown = 0;
  if (history.length >= 3) {
    const nominalMonthly = monthlyRealRate(rate, 0);
    const adds = [], downs = [];
    for (let i = 1; i < history.length; i++) {
      // A newly added account's opening balance isn't saving or new debt.
      const added = splitAccounts(openingsBetween(latest, history[i - 1].key, history[i].key).accounts);
      adds.push(history[i].investable - added.investable - history[i - 1].investable * (1 + nominalMonthly));
      downs.push(history[i - 1].debts - (history[i].debts - added.debts));
    }
    saving = Math.max(0, Math.round(adds.reduce((s, v) => s + v, 0) / adds.length));
    paydown = Math.max(0, downs.reduce((s, v) => s + v, 0) / downs.length);
    source = "measured";
  } else if (surplus > 0) {
    saving = surplus;
    source = "planned";
  }

  const age = getCurrentAge(profile);
  const retireAge = Number(profile.retirementAge) || 65;
  return {
    ...now,
    net: Number(totals.net || 0),
    rate, inflation, saving, source, paydown, surplus, expenses,
    months: history.length,
    age, retireAge, birth: birthKnown(profile) ? profile.birth : null,
    sign: currencySign(state.currency),
  };
}

// Range: returns 2 points lower or higher, and saving 20% lower or higher.
export const RANGE = { low: { rate: -2, saving: 0.8 }, high: { rate: 2, saving: 1.2 } };

// Net worth for each month from now, in today's dollars.
export function netWorthPath(plan, variant = null) {
  const v = variant ? RANGE[variant] : { rate: 0, saving: 1 };
  const r = monthlyRealRate(plan.rate + v.rate, plan.inflation);
  const add = (plan.saving || 0) * v.saving;
  const out = new Float64Array(MAX_MONTHS + 1);
  const inv = new Float64Array(MAX_MONTHS + 1);
  let i = plan.investable;
  for (let m = 0; m <= MAX_MONTHS; m++) {
    if (m > 0) i = i * (1 + r) + add;
    const debt = Math.max(0, plan.debts - plan.paydown * m);
    inv[m] = i;
    out[m] = i + plan.other - debt;
  }
  out.invested = inv;
  return out;
}

export const firstMonth = (path, test) => {
  for (let m = 0; m < path.length; m++) if (test(path[m], m)) return m;
  return null;
};

export function dateAfter(months, from = new Date()) {
  return new Date(from.getFullYear(), from.getMonth() + months, 1);
}

export function ageAt(plan, date) {
  if (plan.birth) {
    const [by, bm] = plan.birth.split("-").map(Number);
    return date.getFullYear() - by - (date.getMonth() + 1 < bm ? 1 : 0);
  }
  if (plan.age == null) return null;
  const now = new Date();
  const months = (date.getFullYear() - now.getFullYear()) * 12 + date.getMonth() - now.getMonth();
  return plan.age + Math.floor(months / 12);
}

// What Compound Wealth needs to show the same projection: today's
// investable assets, the same saving and return, and the amount the
// investments must reach for net worth to hit `target` at that point.
export function compoundHandoff(plan, target, months) {
  const debtThen = Math.max(0, plan.debts - plan.paydown * (months || 0));
  return {
    amount: Math.max(0, Math.round(target - plan.other + debtThen)),
    netTarget: target,
    inputs: { start: Math.round(plan.investable), monthly: Math.round(plan.saving || 0), rate: plan.rate },
  };
}

const MILESTONES = [100000, 250000, 500000, 1000000];
const MILESTONE_ICONS = { 100000: "💎", 250000: "🏛️", 500000: "🚀", 1000000: "👑" };

// The whole timeline: dated items (goals and milestones) and the ones that
// need more data, all from the one engine.
export function timelineModel(state) {
  const plan = wealthPlan(state);
  const latest = latestDashboardState(state);
  const totals = computeTotals(latest);
  const accounts = getAccountsForSelectedMonth(latest) || [];
  const base = netWorthPath(plan);
  const low = netWorthPath(plan, "low");
  const high = netWorthPath(plan, "high");
  const canProject = plan.saving !== null;
  const items = [];
  const needs = [];

  const reach = (target) => {
    if (!canProject) return null;
    const m = firstMonth(base, (v) => v >= target);
    return m === null ? null : {
      months: m,
      low: firstMonth(low, (v) => v >= target),
      high: firstMonth(high, (v) => v >= target),
    };
  };
  const fixNoPace = "Add your income and costs in Cash Flow, or next month's balances.";

  const goals = (latest.goals || []).filter((g) => !g.archived);
  goals.forEach((goal) => {
    let calc = calculateGoalProgress(goal, totals, accounts);
    calc = refineDebtPayoffCalcWithHistory(goal, latest, calc);
    const common = {
      id: `goal-${goal.id || goal.name}`, kind: "goal", goal, title: goal.name,
      icon: goal.icon || goalIconForType(goal.goalType), accent: goalAccent(goal),
      progress: Math.max(0, Math.min(100, Number(calc.progress) || 0)),
      current: Number(calc.current ?? calc.value ?? 0), target: Number(goal.target) || 0,
    };
    if ((calc.progress || 0) >= 100) return; // reached: not ahead of you any more
    const tracksNet = goal.goalType === "netWorth" || goal.goalType === "fire";
    if (tracksNet) {
      const hit = common.target > 0 ? reach(common.target) : null;
      if (hit) items.push({ ...common, current: plan.net, type: "netGoal", ...hit });
      else needs.push({ ...common, type: "netGoal", fix: canProject ? "Beyond 60 years at this pace." : fixNoPace });
      return;
    }
    const f = estimateGoalCompletion(goal, latest, calc, totals);
    if (f?.etaDate) {
      const d = new Date(f.etaDate);
      const now = new Date();
      const months = Math.max(0, (d.getFullYear() - now.getFullYear()) * 12 + d.getMonth() - now.getMonth());
      items.push({ ...common, type: goal.goalType === "debtPayoff" ? "debtGoal" : "ownGoal", months, low: months, high: months, monthlyRate: f.monthlyRate });
    } else {
      const fix = f?.label === "No forecast yet" ? "Link this goal to an account (Edit in Goals)."
        : f?.kind === "warning" ? "Update this goal's balance in Goals: it hasn't moved lately."
        : "Add next month's balances.";
      needs.push({ ...common, type: "ownGoal", fix });
    }
  });

  const netGoalTargets = goals.filter((g) => (g.goalType === "netWorth" || g.goalType === "fire") && Number(g.target) > 0).map((g) => Number(g.target));
  const covered = (amount) => netGoalTargets.some((t) => Math.abs(t - amount) <= amount * 0.1);

  MILESTONES.filter((a) => plan.net < a && !covered(a)).forEach((amount) => {
    const common = {
      id: `ms-${amount}`, kind: "milestone", type: "netMilestone", icon: MILESTONE_ICONS[amount],
      title: amount === 100000 ? `First ${shortMoney(amount)}` : shortMoney(amount),
      target: amount, current: plan.net, progress: Math.max(0, Math.min(100, (plan.net / amount) * 100)),
    };
    const hit = reach(amount);
    if (hit) items.push({ ...common, ...hit });
    else needs.push({ ...common, fix: canProject ? "Beyond 60 years at this pace." : fixNoPace });
  });

  // FIRE: 25 times a year's spending. Coast FIRE only once a birth date is set.
  const hasFireGoal = goals.some((g) => g.goalType === "fire");
  if (plan.expenses > 0) {
    const fire = Math.round(plan.expenses * 12 * 25);
    if (!hasFireGoal && !covered(fire) && plan.net < fire) {
      const common = { id: "ms-fire", kind: "milestone", type: "fire", icon: "🔥", title: "Financial independence", target: fire, current: plan.net, progress: Math.max(0, Math.min(100, (plan.net / fire) * 100)) };
      const hit = reach(fire);
      if (hit) items.push({ ...common, ...hit });
      else needs.push({ ...common, fix: canProject ? "Beyond 60 years at this pace." : fixNoPace });
    }
    if (plan.birth && plan.age != null && plan.retireAge > plan.age) {
      const r = monthlyRealRate(plan.rate, plan.inflation);
      const monthsLeft = (plan.retireAge - plan.age) * 12;
      const coastNow = fire / Math.pow(1 + r, monthsLeft);
      if (plan.net < coastNow) {
        // The first month when growth alone, from then on, gets you to FIRE by retirement age.
        const coastAt = (path) => firstMonth(path, (v, m) => m < monthsLeft && v * Math.pow(1 + r, monthsLeft - m) >= fire);
        const m = canProject ? coastAt(base) : null;
        const common = { id: "ms-coast", kind: "milestone", type: "coast", icon: "🌤️", title: "Coast FIRE", target: Math.round(coastNow), fire, current: plan.net, progress: Math.max(0, Math.min(100, (plan.net / coastNow) * 100)) };
        if (m !== null) items.push({ ...common, months: m, low: coastAt(low), high: coastAt(high), target: Math.round(fire / Math.pow(1 + r, monthsLeft - m)) });
        else needs.push({ ...common, fix: canProject ? `Not before age ${plan.retireAge} at this pace.` : fixNoPace });
      }
    }
  }

  // All debts paid off, unless a debt goal already covers it.
  const hasDebtGoal = goals.some((g) => g.goalType === "debtPayoff");
  if (plan.debts > 0 && !hasDebtGoal) {
    const common = { id: "ms-debt", kind: "milestone", type: "debt", icon: "⚡", title: "All debts paid off", target: plan.debts, current: 0, progress: 0, paydown: plan.paydown };
    if (plan.paydown > 0) {
      const months = Math.ceil(plan.debts / plan.paydown);
      items.push({ ...common, months, low: months, high: months });
    } else {
      needs.push({ ...common, fix: plan.source === "measured" ? "Your debts haven't gone down lately." : "Add next month's balances." });
    }
  }

  const start = new Date();
  items.forEach((it) => {
    it.date = dateAfter(it.months, start);
    it.age = ageAt(plan, it.date);
    it.lowDate = it.low == null ? null : dateAfter(it.low, start);
    it.highDate = it.high == null ? null : dateAfter(it.high, start);
  });
  items.sort((a, b) => a.months - b.months || (a.kind === "goal" ? -1 : 1));
  return { plan, items, needs, paths: { base, low, high }, canProject };
}

export function monthYear(d) {
  return d.toLocaleDateString("en-AU", { month: "long", year: "numeric" });
}

// "2029–2032" when the range spans years, else the single year.
export function yearRange(item) {
  // The low case is later (fewer savings, lower returns); high is sooner.
  const a = item.highDate?.getFullYear() ?? item.date.getFullYear();
  const b = item.lowDate?.getFullYear() ?? null;
  if (b == null) return `${a}+`;
  return a === b ? String(a) : `${a}–${b}`;
}
