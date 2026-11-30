import { getCurrentAge } from "../lib/user";
import { CURRENCY_OPTIONS, currencySign, money } from "../lib/money";
import React, { useMemo, useState } from "react";
import { ArrowRight, Bell, Check, ChevronLeft, ChevronRight, Circle, CreditCard, Flame, House, Minus, PiggyBank, Plus, ShieldCheck, Target, TrendingUp, Wallet, X, Zap } from "lucide-react";
import { safeId } from "../state/normalize";
import { addMonths, monthKey, monthLabel } from "../lib/dates";
import { createMonthlySnapshotState } from "../state/snapshots";
import { PRO_LIMITS } from "../config";
import { AppIcon } from "../components/AppIcon";
import { resolveAvatarId } from "../components/Avatar";

export const PRIMARY_GOAL_OPTIONS = [
  { value: "debt",    icon: "⚡", label: "Pay off debt",              sub: "Get out of debt faster" },
  { value: "savings", icon: "🛡️", label: "Build savings",             sub: "Emergency fund or cash buffer" },
  { value: "house",   icon: "🏠", label: "Save for a house",          sub: "Home deposit or upgrade" },
  { value: "invest",  icon: "📈", label: "Grow investments",          sub: "Build a portfolio over time" },
  { value: "fire",    icon: "🔥", label: "Reach financial independence", sub: "Retire early or work optionally" },
];

export const COMMON_EXPENSE_PRESETS = [
  { name: "Rent / Mortgage", icon: "🏠" },
  { name: "Groceries",       icon: "🛒" },
  { name: "Car / Transport", icon: "🚗" },
  { name: "Insurance",       icon: "🛡️" },
  { name: "Childcare",       icon: "👶" },
  { name: "Subscriptions",   icon: "📺" },
  { name: "Utilities",       icon: "⚡" },
  { name: "Phone / Internet",icon: "📱" },
];

// Currency tiles show the currency's own sign in a brand tile instead of a
// flag emoji. Dollar currencies get their usual prefix so they stay distinct.
const CURRENCY_BADGES = { USD: "US$", AUD: "A$", CAD: "C$", NZD: "NZ$", SGD: "S$" };
// Longer Latin badges ("US$", "KSh") step the type down to fit the tile;
// non-Latin signs (د.إ) only need the middle size.
const badgeSize = (badge) => {
  if (badge.length < 2) return "";
  return badge.length > 2 && /^[\x20-\x7E]+$/.test(badge) ? " long" : " mid";
};

const num = (v) => Math.max(0, Number(v) || 0);

// Day-of-month pickers for payday and bills. Unknown days are saved with
// dateUnknown so the app doesn't invent "due today" for them.
const DAYS = Array.from({ length: 31 }, (_, i) => i + 1);
const ordinal = (n) => { const s = ["th","st","nd","rd"], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
function anchorDate(day) {
  const d = Number(day);
  const now = new Date();
  if (!d) return { date: now.toISOString(), dateUnknown: true };
  const last = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  return { date: new Date(now.getFullYear(), now.getMonth(), Math.min(d, last), 12).toISOString(), dateUnknown: false };
}

const GOAL_ICONS = { debt: Zap, savings: ShieldCheck, house: House, invest: TrendingUp, fire: Flame };
const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const BIRTH_YEARS = (() => {
  const now = new Date().getFullYear();
  return Array.from({ length: 76 }, (_, i) => now - 15 - i); // ages ~15 to ~90
})();

export function InfoBadge({ tip }) {
  // Hover shows the tooltip on desktop; tap/focus toggles it on touch devices.
  const [open, setOpen] = useState(false);
  return (
    <span
      className={`info-badge${open ? " open" : ""}`}
      role="button"
      tabIndex={0}
      aria-label={tip}
      onClick={(e) => { e.preventDefault(); setOpen(o => !o); }}
      onBlur={() => setOpen(false)}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setOpen(o => !o); } }}
    >
      i
      <span className="info-badge-tip">{tip}</span>
    </span>
  );
}

export function OnboardingWizard({ state, setState, onComplete, avatarSeed }) {
  const [step, setStep] = useState(0);
  const [profile, setProfile] = useState({
    firstName: state.firstName || "",
    birth: state.profile?.birth || "",
    retirementAge: state.profile?.retirementAge || 65,
    income: state.profile?.income || "",
    payday: "",
    currency: state.currency || "AUD",
    expenses: state.profile?.expenses?.length ? state.profile.expenses : [],
    primaryGoal: state.profile?.primaryGoal || null,
    cashBalance: "",
    investBalance: "",
    debtBalance: "",
    goalTarget: "",
    // Pre-picked, so skipping keeps a sensible default: the same character
    // the app would show anyway for this account.
    // No avatar step in onboarding: everyone starts on their default (hash of
    // the user id) and can change it in Settings.
    avatar: resolveAvatarId(state.profile?.avatar, avatarSeed),
  });

  const set = (k, v) => setProfile(p => ({ ...p, [k]: v }));
  // Month and year are picked separately; profile.birth ("YYYY-MM") is only
  // set once both are chosen.
  const [birthMonth, setBirthMonth] = useState(() => (profile.birth || "").slice(5, 7));
  const [birthYear, setBirthYear] = useState(() => (profile.birth || "").slice(0, 4));
  const setBirth = (m, y) => {
    setBirthMonth(m); setBirthYear(y);
    set("birth", m && y ? `${y}-${m}` : "");
  };
  const setExpense = (i, k, v) => setProfile(p => {
    const expenses = [...p.expenses];
    expenses[i] = { ...expenses[i], [k]: v };
    return { ...p, expenses };
  });

  // Fixed flow: 0 welcome · 1 currency · 2 goal · 3 income · 4 expenses · 5 balances · 6 summary
  const SCREENS = 7;
  const LAST = SCREENS - 1;

  const next = () => setStep(s => Math.min(LAST, s + 1));
  const back = () => setStep(s => Math.max(0, s - 1));

  const currentAge = getCurrentAge({ birth: profile.birth });
  const retirementTooLow = currentAge != null && Number(profile.retirementAge) <= currentAge;

  // ── Derived numbers shared by the summary screen and finish() ──
  const derived = useMemo(() => {
    const monthlyExpenses = profile.expenses.reduce((s, e) => s + num(e.amount), 0);
    const income = num(profile.income);
    const surplus = income > 0 ? income - monthlyExpenses : 0;
    const assets = num(profile.cashBalance) + num(profile.investBalance);
    const debts = num(profile.debtBalance);
    const net = assets - debts;
    const fireNumber = monthlyExpenses > 0 ? Math.round(monthlyExpenses * 12 * 25) : 0;

    // Simple 10-year projection at 7% p.a. on net worth + monthly surplus
    let projected = Math.max(0, net);
    const annualContribution = Math.max(0, surplus) * 12;
    for (let i = 0; i < 10; i++) projected = (projected + annualContribution) * 1.07;

    return { monthlyExpenses, income, surplus, assets, debts, net, fireNumber, projected: Math.round(projected) };
  }, [profile]);

  const finish = () => {
    const cur = profile.currency || "AUD";

    // ── Starter accounts from balances ──
    const starterAccounts = [];
    if (num(profile.cashBalance) > 0) starterAccounts.push({
      id: safeId(), name: "Savings", icon: "🏦", kind: "asset", subtype: "savings",
      balance: num(profile.cashBalance), previous: 0
    });
    if (num(profile.investBalance) > 0) starterAccounts.push({
      id: safeId(), name: "Investments", icon: "📈", kind: "asset", subtype: "investment",
      balance: num(profile.investBalance), previous: 0
    });
    let debtAccountId = null;
    if (num(profile.debtBalance) > 0) {
      debtAccountId = safeId();
      starterAccounts.push({
        id: debtAccountId, name: "Debt", icon: "💳", kind: "debt", subtype: "loan",
        balance: num(profile.debtBalance), previous: 0
      });
    }

    // ── Starter transactions from income + expenses ──
    const starterTransactions = [
      ...(num(profile.income) > 0 ? [{
        id: safeId(), type: "income", name: "Salary", icon: "💵",
        amount: num(profile.income), frequency: "monthly", recurring: true,
        ...anchorDate(profile.payday), endsOn: null
      }] : []),
      ...profile.expenses
        .filter(e => e.name && num(e.amount) > 0)
        .map(e => ({
          id: safeId(), type: "expense", name: e.name, icon: e.icon || "💳",
          amount: num(e.amount), frequency: "monthly", recurring: true,
          ...anchorDate(e.day), endsOn: null
        }))
    ];

    // ── Starter goal — only created when it can actually track something ──
    const starterGoals = [];
    const goalBase = { current: "", start: "", accountId: "", account: "", deadline: "", open: false, archived: false };

    if (profile.primaryGoal === "fire" && derived.fireNumber > 0) {
      starterGoals.push({
        ...goalBase, id: safeId(), name: "Financial Independence", icon: "🔥",
        goalType: "fire", color: "gold", target: derived.fireNumber
      });
    } else if (profile.primaryGoal === "debt" && num(profile.debtBalance) > 0) {
      starterGoals.push({
        ...goalBase, id: safeId(), name: "Debt free", icon: "⚡",
        goalType: "debtPayoff", color: "red", target: 0,
        start: num(profile.debtBalance), current: num(profile.debtBalance),
        accountId: debtAccountId || "", account: debtAccountId ? "Debt" : ""
      });
    } else if (profile.primaryGoal === "house" && num(profile.goalTarget) > 0) {
      starterGoals.push({
        ...goalBase, id: safeId(), name: "Home deposit", icon: "🏠",
        goalType: "savings", color: "blue", target: num(profile.goalTarget),
        accountId: starterAccounts.find(a => a.subtype === "savings")?.id || "",
        account: starterAccounts.find(a => a.subtype === "savings") ? "Savings" : ""
      });
    } else if (profile.primaryGoal === "savings") {
      const target = num(profile.goalTarget) > 0
        ? num(profile.goalTarget)
        : derived.monthlyExpenses > 0
          // Three months is the usual first target. If savings already cover
          // that, aim for six so the first goal doesn't start out complete.
          ? Math.round(derived.monthlyExpenses * (num(profile.cashBalance) >= derived.monthlyExpenses * 3 ? 6 : 3))
          : 0;
      if (target > 0) starterGoals.push({
        ...goalBase, id: safeId(), name: "Emergency fund", icon: "🛡️",
        goalType: "savings", color: "blue", target,
        accountId: starterAccounts.find(a => a.subtype === "savings")?.id || "",
        account: starterAccounts.find(a => a.subtype === "savings") ? "Savings" : ""
      });
    } else if (profile.primaryGoal === "invest" && num(profile.goalTarget) > 0) {
      starterGoals.push({
        ...goalBase, id: safeId(), name: "Investment portfolio", icon: "📈",
        goalType: "accountGrowth", color: "green", target: num(profile.goalTarget),
        accountId: starterAccounts.find(a => a.subtype === "investment")?.id || "",
        account: starterAccounts.find(a => a.subtype === "investment") ? "Investments" : ""
      });
    }

    setState(s => {
      let nextState = {
        ...s,
        firstName: profile.firstName || s.firstName,
        currency: cur,
        profileComplete: true,
        selectedMonth: monthKey(),
        profile: {
          ...(s.profile || {}),
          birth: profile.birth || null,
          age: currentAge,
          retirementAge: Number(profile.retirementAge) || 65,
          income: num(profile.income) || null,
          expenses: profile.expenses.filter(e => e.name && num(e.amount) > 0),
          primaryGoal: profile.primaryGoal,
          roughDebt: num(profile.debtBalance) || null,
          avatar: profile.avatar,
        },
        accounts: s.accounts?.length ? s.accounts : starterAccounts,
        transactions: s.transactions?.length ? s.transactions : starterTransactions,
        goals: s.goals?.length ? s.goals : starterGoals,
      };

      // Save the first month snapshot so the dashboard shows a real net worth
      // (and the trend chart has its first data point) immediately.
      if (!s.accounts?.length && starterAccounts.length) {
        try { nextState = createMonthlySnapshotState(nextState); } catch (e) { console.error(e); }
      }

      return nextState;
    });
    onComplete();
  };

  const sign = currencySign(profile.currency);
  const fmt = (n) => money(n, profile.currency);
  const screenProps = { total: SCREENS };

  // ── Step 0 — Welcome + name + birth + retirement age ──
  if (step === 0) {
    const yearsToRetire = currentAge != null ? Number(profile.retirementAge) - currentAge : null;
    const minRetire = currentAge != null ? currentAge + 1 : 30;
    const bumpRetire = (d) => set("retirementAge", Math.min(85, Math.max(minRetire, (Number(profile.retirementAge) || 65) + d)));
    return (
      <WizardScreen {...screenProps} step={0} onNext={next} nextLabel="Let's go" nextDisabled={retirementTooLow}>
        <div className="ob-hero">
          <img className="ob-logo" src="/icons/growup-logo.png" alt="Grow UP" />
          <h1>Welcome to Grow UP</h1>
          <p>Two minutes to your personal financial picture.</p>
        </div>

        <div className="ob-card ob-form">
          <label className="ob-field">
            <span className="ob-label">What should we call you?</span>
            <input className="ob-input" placeholder="First name" autoComplete="given-name" value={profile.firstName} onChange={e => set("firstName", e.target.value)} />
          </label>

          <div className="ob-field">
            <span className="ob-label" id="ob-born">Born {currentAge != null && <em>· age {currentAge}</em>}</span>
            <div className="ob-row" role="group" aria-labelledby="ob-born">
              <select className="ob-input ob-select" aria-label="Birth month" value={birthMonth} onChange={e => setBirth(e.target.value, birthYear)}>
                <option value="">Month</option>
                {MONTHS.map((m, i) => <option key={m} value={String(i + 1).padStart(2, "0")}>{m}</option>)}
              </select>
              <select className="ob-input ob-select" aria-label="Birth year" value={birthYear} onChange={e => setBirth(birthMonth, e.target.value)}>
                <option value="">Year</option>
                {BIRTH_YEARS.map(y => <option key={y} value={String(y)}>{y}</option>)}
              </select>
            </div>
          </div>

          <div className="ob-field">
            <span className="ob-label" id="ob-retire">I'd like to retire at</span>
            <div className="ob-stepper" role="group" aria-labelledby="ob-retire">
              <button type="button" aria-label="Retire earlier" onClick={() => bumpRetire(-1)}><Minus size={18} /></button>
              <strong aria-live="polite">{profile.retirementAge || 65}</strong>
              <button type="button" aria-label="Retire later" onClick={() => bumpRetire(1)}><Plus size={18} /></button>
            </div>
            <small className={`ob-hint${retirementTooLow ? " bad" : ""}`}>
              {retirementTooLow
                ? `Pick an age above ${currentAge}.`
                : yearsToRetire != null
                  ? `That's ${yearsToRetire} ${yearsToRetire === 1 ? "year" : "years"} from now.`
                  : "Add your birth year to see how far away that is."}
            </small>
          </div>
        </div>

        <div className="ob-dark-card ob-preview" aria-hidden="true">
          <p className="ob-eyebrow light">What you'll get</p>
          <ul>
            <li><span><TrendingUp size={16} /></span>Your net worth, tracked month by month</li>
            <li><span><Target size={16} /></span>Goals that update themselves</li>
            <li><span><Flame size={16} /></span>Your FIRE number and 10-year outlook</li>
          </ul>
        </div>
      </WizardScreen>
    );
  }

  // ── Step 1 — Currency ──
  if (step === 1) return (
    <WizardScreen {...screenProps} step={1} onBack={back} onNext={next}>
      <StepHead eyebrow="Currency" title="Which currency do you use?" sub="Every balance and goal will show in this currency." />
      <div className="ob-currency-grid">
        {CURRENCY_OPTIONS.map(([code, name, symbol]) => {
          const selected = profile.currency === code;
          const badge = CURRENCY_BADGES[code] || symbol || code;
          return (
            <button key={code} type="button" aria-pressed={selected}
              className={`ob-currency${selected ? " selected" : ""}`}
              onClick={() => set("currency", code)}>
              <span className={`ob-currency-sign${badgeSize(badge)}`} aria-hidden="true">{badge}</span>
              <span className="ob-currency-text"><strong>{code}</strong><small>{name}</small></span>
              {selected && <span className="ob-check" aria-hidden="true"><Check size={13} strokeWidth={3} /></span>}
            </button>
          );
        })}
      </div>
    </WizardScreen>
  );

  // ── Step 2 — Primary goal ──
  if (step === 2) return (
    <WizardScreen {...screenProps} step={2} onBack={back} onNext={next} nextDisabled={!profile.primaryGoal}>
      <StepHead eyebrow="Your focus" title="What matters most right now?" sub="Pick one. You can add more goals later." />
      <div className="ob-options">
        {PRIMARY_GOAL_OPTIONS.map(opt => {
          const selected = profile.primaryGoal === opt.value;
          const Icon = GOAL_ICONS[opt.value] || Target;
          return (
            <button key={opt.value} type="button" aria-pressed={selected}
              className={`ob-option tone-${opt.value}${selected ? " selected" : ""}`}
              onClick={() => set("primaryGoal", opt.value)}>
              <span className="ob-option-icon" aria-hidden="true"><Icon size={20} /></span>
              <span className="ob-option-text"><strong>{opt.label}</strong><small>{opt.sub}</small></span>
              <span className="ob-radio" aria-hidden="true">{selected && <Check size={13} strokeWidth={3} />}</span>
            </button>
          );
        })}
      </div>
    </WizardScreen>
  );

  // ── Step 3 — Income ──
  if (step === 3) return (
    <WizardScreen {...screenProps} step={3} onBack={back} onNext={next} onSkip={next}>
      <StepHead eyebrow="Income" title="What's your monthly take-home pay?" sub="After tax. Rough is fine." />
      <div className="ob-card ob-amount-card">
        <label className="ob-amount">
          <span className="ob-amount-sign">{sign}</span>
          <input className="ob-amount-input" type="number" inputMode="decimal" min="0" placeholder="5,000"
            aria-label="Monthly take-home income" value={profile.income} onChange={e => set("income", e.target.value)} />
        </label>
        <span className="ob-pill">per month</span>
      </div>
      <label className="ob-card ob-payday">
        <span className="ob-row-text"><strong>Payday</strong><small>Day of the month you get paid</small></span>
        <select className="ob-input ob-select ob-day" value={profile.payday} onChange={e => set("payday", e.target.value)} aria-label="Payday, day of the month">
          <option value="">Not sure</option>
          {DAYS.map(d => <option key={d} value={d}>The {ordinal(d)}</option>)}
        </select>
      </label>
      <p className="ob-note"><Wallet size={16} aria-hidden="true" />We'll add this to Cash Flow as your salary. You can change it any time.</p>
    </WizardScreen>
  );

  // ── Step 4 — Expenses ──
  if (step === 4) {
    // Income + expenses all become cash flow items, so keep the total within
    // the free plan's limit rather than creating more items than it allows.
    const MAX_EXPENSES = Math.max(1, PRO_LIMITS.transactions - (num(profile.income) > 0 ? 1 : 0));
    const atCap = profile.expenses.length >= MAX_EXPENSES;
    const usedNames = new Set(profile.expenses.map(e => e.name));

    const addPreset = (p) => {
      if (atCap || usedNames.has(p.name)) return;
      setProfile(prev => ({ ...prev, expenses: [...prev.expenses, { name: p.name, icon: p.icon, amount: "" }] }));
    };
    const addCustom = () => {
      if (atCap) return;
      setProfile(prev => ({ ...prev, expenses: [...prev.expenses, { name: "", icon: "💳", amount: "", custom: true }] }));
    };
    const removeExpense = (i) => setProfile(prev => ({ ...prev, expenses: prev.expenses.filter((_, idx) => idx !== i) }));

    return (
      <WizardScreen {...screenProps} step={4} onBack={back} onNext={next} onSkip={next}>
        <StepHead eyebrow="Spending" title="Your biggest monthly costs" sub="Tap your top three and add rough amounts. They power your FIRE number." />

        <div className="ob-chips">
          {COMMON_EXPENSE_PRESETS.map(p => {
            const used = usedNames.has(p.name);
            return (
              <button key={p.name} type="button"
                className={`ob-chip${used ? " used" : ""}`}
                disabled={used || atCap}
                onClick={() => addPreset(p)}>
                <span aria-hidden="true">{used ? <Check size={14} strokeWidth={3} /> : <AppIcon icon={p.icon} />}</span>{p.name}
              </button>
            );
          })}
          <button type="button" className="ob-chip ghost" disabled={atCap} onClick={addCustom}><Plus size={14} aria-hidden="true" />Other</button>
        </div>
        {atCap && <p className="ob-hint center">The free plan includes {PRO_LIMITS.transactions} cash flow items, including your income.</p>}

        {profile.expenses.length > 0 && (
          <div className="ob-card ob-list">
            {profile.expenses.map((exp, i) => (
              <div key={i} className="ob-expense-row">
                <span className="ob-tile" aria-hidden="true"><AppIcon icon={exp.icon} fallback="💳" size={18} /></span>
                <span className="ob-row-text">
                    {exp.custom ? (
                      <input className="ob-inline-name" placeholder="Expense name" autoFocus value={exp.name}
                        aria-label="Expense name" onChange={e => setExpense(i, "name", e.target.value)} />
                    ) : (
                      <strong className="ob-row-name">{exp.name}</strong>
                    )}
                    <select className="ob-due" value={exp.day || ""} onChange={e => setExpense(i, "day", e.target.value)} aria-label={`${exp.name || "Expense"} due day`}>
                      <option value="">Due day?</option>
                      {DAYS.map(d => <option key={d} value={d}>Due on the {ordinal(d)}</option>)}
                    </select>
                  </span>
                <label className="ob-money">
                  <span>{sign}</span>
                  <input type="number" inputMode="decimal" min="0" placeholder="0" autoFocus={!exp.custom}
                    aria-label={`${exp.name || "Expense"} per month`} value={exp.amount}
                    onChange={e => setExpense(i, "amount", e.target.value)} />
                </label>
                <button type="button" className="ob-remove" aria-label={`Remove ${exp.name || "expense"}`} onClick={() => removeExpense(i)}><X size={16} /></button>
              </div>
            ))}
            <div className="ob-total">
              <span>Monthly total</span>
              <strong>{fmt(derived.monthlyExpenses)}</strong>
            </div>
          </div>
        )}
      </WizardScreen>
    );
  }

  // ── Step 5 — Balances (seeds accounts + first snapshot = real net worth) ──
  if (step === 5) {
    const goalTargetMeta =
      profile.primaryGoal === "house" ? {
        label: "Home deposit target",
        tip: "How much you need saved for your deposit. Progress tracks your Savings balance automatically as it grows."
      } :
      profile.primaryGoal === "invest" ? {
        label: "Portfolio target",
        tip: "The total value you want your investments to reach. Progress tracks your Investments balance automatically."
      } :
      profile.primaryGoal === "savings" ? {
        label: "Emergency fund target",
        hint: derived.monthlyExpenses > 0
          ? (num(profile.cashBalance) >= derived.monthlyExpenses * 3
              ? `Suggested: ${fmt(Math.round(derived.monthlyExpenses * 6))}, six months of costs (you already cover three)`
              : `Suggested: ${fmt(Math.round(derived.monthlyExpenses * 3))}, three months of costs`)
          : null,
        tip: "A cash buffer for surprises. Three months of expenses is a common starting point. Progress tracks your Savings balance."
      } :
      null;

    const rows = [
      { key: "cashBalance",   label: "Cash & savings",                    Icon: PiggyBank,  tone: "green" },
      { key: "investBalance", label: "Investments & retirement",          Icon: TrendingUp, tone: "blue" },
      { key: "debtBalance",   label: "Total debt",                        Icon: CreditCard, tone: "red",
        hint: profile.primaryGoal === "debt" ? "Powers your debt-free goal" : "Loans, cards, mortgage" },
    ];

    return (
      <WizardScreen {...screenProps} step={5} onBack={back} onNext={next} onSkip={next}>
        <StepHead eyebrow="Net worth" title="What do you own and owe?" sub="Rough balances are fine. You can split them into accounts later." />

        <div className="ob-dark-card ob-live-net" aria-live="polite">
          <p className="ob-eyebrow light">Net worth today</p>
          <strong className={derived.net < 0 ? "neg" : ""}>{fmt(derived.net)}</strong>
          <span>{fmt(derived.assets)} assets · {fmt(derived.debts)} debt</span>
        </div>

        <div className="ob-card ob-list">
          {rows.map(({ key, label, Icon, tone, hint }) => (
            <label key={key} className="ob-balance-row">
              <span className={`ob-tile tone-${tone}`} aria-hidden="true"><Icon size={18} /></span>
              <span className="ob-row-text"><strong>{label}</strong>{hint && <small>{hint}</small>}</span>
              <span className="ob-money">
                <span>{sign}</span>
                <input type="number" inputMode="decimal" min="0" placeholder="0" aria-label={label}
                  value={profile[key]} onChange={e => set(key, e.target.value)} />
              </span>
            </label>
          ))}
        </div>

        {goalTargetMeta && (
          <div className="ob-card ob-list">
            <label className="ob-balance-row">
              <span className="ob-tile tone-gold" aria-hidden="true"><Target size={18} /></span>
              <span className="ob-row-text">
                <strong>{goalTargetMeta.label} <InfoBadge tip={goalTargetMeta.tip} /></strong>
                {goalTargetMeta.hint && <small>{goalTargetMeta.hint}</small>}
              </span>
              <span className="ob-money">
                <span>{sign}</span>
                <input type="number" inputMode="decimal" min="0" placeholder="0" aria-label={goalTargetMeta.label}
                  value={profile.goalTarget} onChange={e => set("goalTarget", e.target.value)} />
              </span>
            </label>
          </div>
        )}
      </WizardScreen>
    );
  }

  // ── Step 6 — Your financial picture (summary + finish) ──
  const hasAnything = derived.net !== 0 || derived.income > 0 || derived.monthlyExpenses > 0;
  return (
    <WizardScreen {...screenProps} step={6} onBack={back} onNext={finish} nextLabel="Open my dashboard">
      <StepHead eyebrow="All set" title={profile.firstName ? `${profile.firstName}, here's your starting point` : "Here's your starting point"}
        sub={hasAnything ? "Built from your answers. It's live on your dashboard as soon as you continue." : "Add balances and cash flow any time. Your dashboard is ready when you are."} />

      <div className="ob-dark-card ob-summary-hero">
        <p className="ob-eyebrow light">Net worth today</p>
        <strong>{fmt(derived.net)}</strong>
        {derived.debts > 0 && <span>{fmt(derived.assets)} assets · {fmt(derived.debts)} debt</span>}
        {hasAnything && derived.projected > Math.max(0, derived.net) && (
          <svg className="ob-spark" viewBox="0 0 300 70" preserveAspectRatio="none" aria-hidden="true">
            <defs>
              <linearGradient id="obSparkFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="rgba(134,239,172,.28)" />
                <stop offset="100%" stopColor="rgba(134,239,172,0)" />
              </linearGradient>
            </defs>
            <path d={`${PROJECTION_PATH} L300,70 L0,70 Z`} fill="url(#obSparkFill)" />
            <path d={PROJECTION_PATH} fill="none" stroke="#86efac" strokeWidth="2.5" strokeLinecap="round" />
          </svg>
        )}
      </div>

      <div className="ob-stats">
        <div className="ob-stat">
          <small>Monthly surplus</small>
          <strong className={derived.surplus >= 0 ? "good" : "bad"}>{derived.income > 0 ? fmt(derived.surplus) : "—"}</strong>
          <span>{derived.income > 0 ? "income minus costs" : "add income to unlock"}</span>
        </div>
        <div className="ob-stat">
          <small>FIRE number</small>
          <strong>{derived.fireNumber > 0 ? fmt(derived.fireNumber) : "—"}</strong>
          <span>{derived.fireNumber > 0 ? "25× yearly costs" : "add costs to unlock"}</span>
        </div>
        <div className="ob-stat wide">
          <small>In 10 years*</small>
          <strong className="good">{hasAnything ? fmt(derived.projected) : "—"}</strong>
          <span>at 7% growth, if you keep your current habits</span>
        </div>
      </div>
      {hasAnything && <p className="ob-footnote">*A projection, not a promise. Try other scenarios in the Compound calculator.</p>}
      <p className="ob-note"><Bell size={16} aria-hidden="true" />We'll email you a short daily update on your goals, plus a heads-up before bills and paydays. You can turn this off in Settings.</p>
    </WizardScreen>
  );
}

// Gentle compounding curve for the summary card (purely decorative).
const PROJECTION_PATH = (() => {
  const pts = Array.from({ length: 11 }, (_, i) => {
    const x = i * 30;
    const y = 62 - (Math.pow(1.07, i * 1.6) - 1) / (Math.pow(1.07, 16) - 1) * 52;
    return `${x},${y.toFixed(1)}`;
  });
  return `M${pts.join(" L")}`;
})();

function StepHead({ eyebrow, title, sub }) {
  return (
    <div className="ob-head">
      {eyebrow && <p className="ob-eyebrow">{eyebrow}</p>}
      <h2>{title}</h2>
      {sub && <p className="ob-sub">{sub}</p>}
    </div>
  );
}

export function WizardScreen({ children, step, total, onBack, onNext, onSkip, nextLabel, nextDisabled }) {
  return (
    <div className="ob-screen">
      <header className="ob-top">
        {onBack ? (
          <button type="button" className="ob-icon-btn" onClick={onBack} aria-label="Back"><ChevronLeft size={22} /></button>
        ) : (
          <span className="ob-icon-btn placeholder" aria-hidden="true" />
        )}
        <div className="ob-progress" role="progressbar" aria-label="Setup progress"
          aria-valuemin={1} aria-valuemax={total} aria-valuenow={step + 1} aria-valuetext={`Step ${step + 1} of ${total}`}>
          {Array.from({ length: total }).map((_, i) => (
            <span key={i} className={i < step ? "done" : i === step ? "current" : ""} />
          ))}
        </div>
        <span className="ob-count">{step + 1}/{total}</span>
      </header>

      <div className="ob-body" key={step}>
        {children}
      </div>

      <footer className="ob-footer">
        <button type="button" className="ob-cta" disabled={nextDisabled} onClick={onNext}>
          {nextLabel || "Continue"} <ArrowRight size={19} aria-hidden="true" />
        </button>
        {onSkip && <button type="button" className="ob-skip" onClick={onSkip}>Skip for now</button>}
      </footer>
    </div>
  );
}

export function OnboardingTips({ state, setState, setTab }) {
  // Inline setup card on the Overview (not a modal, so it never covers the
  // dashboard). "Hide for now" hides it until the next app launch; the ×
  // dismisses it permanently (state.onboardingDismissed).
  const [snoozed, setSnoozed] = useState(() => {
    try { return sessionStorage.getItem("growup_tips_snoozed") === "1"; } catch { return false; }
  });
  const snooze = () => {
    try { sessionStorage.setItem("growup_tips_snoozed", "1"); } catch {}
    setSnoozed(true);
  };
  const dismissForever = () => setState(s => ({ ...s, onboardingDismissed: true }));

  const prevMonth = addMonths(state.selectedMonth || monthKey(), -1);
  const prevLabel = monthLabel(prevMonth);
  // Same path as the backfill prompt: jump to last month on Accounts with the
  // balance editor already open.
  const goBackfill = () => {
    setState(s => ({ ...s, selectedMonth: prevMonth, backfillIntent: true, firstSnapshotCelebrationDismissed: true }));
    setTab("assets");
  };

  const accountsDone  = (state.accounts || []).length >= 2;
  const snapshotsDone = Object.keys(state.monthSnapshots || {}).length >= 2;
  const cashDone      = (state.transactions || []).length >= 2;
  const goalsDone     = (state.goals || []).filter(g => !g.archived).length >= 1;

  const steps = [
    { key:"accounts",  done: accountsDone,  title:"Add your accounts",           detail:"Start with the assets and debts that drive your net worth.", tab:"assets" },
    { key:"snapshots", done: snapshotsDone, title:"Add last month's balances", detail:`Your ${prevLabel} balances, roughly. You'll see your first trend straight away.`, action: goBackfill },
    { key:"cash",      done: cashDone,      title:"Add cash flow",               detail:"Salary, rent, subscriptions and recurring bills make your insights smarter.", tab:"cash" },
    { key:"goals",     done: goalsDone,     title:"Create one goal",             detail:"A single target gives the timeline something meaningful to project.", tab:"goals" },
  ];
  const completeCount = steps.filter(s => s.done).length;
  const remaining = steps.filter(s => !s.done);

  const showTips = !state.onboardingDismissed && !snoozed && remaining.length > 0;

  // After the setup card is gone, keep one small, actionable nudge for the
  // single most valuable step (a second month of balances).
  const snapshotCount = Object.keys(state.monthSnapshots || {}).length;
  const showBackfillNudge = !showTips && snapshotCount === 1 && !state.firstSnapshotCelebrationDismissed;

  if (!showTips && !showBackfillNudge) return null;

  if (showBackfillNudge) return (
    <div className="snapshot-celebration-banner">
      <span>See your first trend today: add your {prevLabel} balances.</span>
      <button type="button" className="snapshot-celebration-cta" onClick={goBackfill}>Add</button>
      <button type="button" aria-label="Dismiss" onClick={() => setState(s => ({ ...s, firstSnapshotCelebrationDismissed: true }))}><X size={18} strokeWidth={2.6} aria-hidden="true" /></button>
    </div>
  );

  const runStep = (step) => {
    if (step.action) step.action();
    else setTab(step.tab);
  };

  return (
    <section className="tips-modal tips-inline" aria-label="Recommended setup steps">
      <button type="button" className="tips-close" aria-label="Dismiss setup steps" onClick={dismissForever}><X size={16} strokeWidth={2.6} aria-hidden="true" /></button>
      <h2>{completeCount > 0 ? "You're almost set up" : "Get the best from Grow UP"}</h2>
      <p>{remaining.length === 1
        ? "One last recommended step to unlock the full picture."
        : `${remaining.length} recommended steps to unlock trends, forecasting and insights.`}</p>

      <div className="tips-progress"><i style={{ width: `${(completeCount / steps.length) * 100}%` }} /></div>
      <span className="tips-progress-label">{completeCount} of {steps.length} done</span>

      <div className="tips-steps">
        {remaining.map((step) => (
          <button type="button" key={step.key} onClick={() => runStep(step)}>
            <span aria-hidden="true"><Circle size={14} strokeWidth={2.6} /></span>
            <div>
              <strong>{step.title}</strong>
              <small>{step.detail}</small>
            </div>
            <em aria-hidden="true"><ChevronRight size={20} strokeWidth={2.4} /></em>
          </button>
        ))}
      </div>

      <button type="button" className="tips-later" onClick={snooze}>Hide for now</button>
    </section>
  );
}
