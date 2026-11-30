import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { getVapidKeys, sendPush } from "../_shared/webpush.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY")!;
const FROM_EMAIL = Deno.env.get("FROM_EMAIL") || "Grow UP <support@ogbara.com.au>";
const APP_URL = Deno.env.get("APP_URL") || "https://growupapp.app";
const PUSH_SUBJECT = Deno.env.get("PUSH_SUBJECT") || "mailto:support@ogbara.com.au";

const delay = () => new Promise((resolve) => setTimeout(resolve, 700));

const headers = {
  apikey: SERVICE_ROLE_KEY,
  Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
  "Content-Type": "application/json",
};

// Mirrors src/lib/money.js — keep these two lists in sync.
const CURRENCY_OPTIONS: [string, string, string][] = [
  ["USD", "US Dollar", "$"],
  ["AUD", "Australian Dollar", "$"],
  ["GBP", "British Pound", "£"],
  ["EUR", "Euro", "€"],
  ["NGN", "Nigerian Naira", "₦"],
  ["CAD", "Canadian Dollar", "$"],
  ["NZD", "New Zealand Dollar", "$"],
  ["JPY", "Japanese Yen", "¥"],
  ["CNY", "Chinese Yuan", "¥"],
  ["INR", "Indian Rupee", "₹"],
  ["ZAR", "South African Rand", "R"],
  ["GHS", "Ghanaian Cedi", "₵"],
  ["KES", "Kenyan Shilling", "KSh"],
  ["CHF", "Swiss Franc", "CHF"],
  ["SGD", "Singapore Dollar", "$"],
  ["AED", "UAE Dirham", "د.إ"],
];

const CURRENCY_SYMBOLS: Record<string, string> = Object.fromEntries(
  CURRENCY_OPTIONS.map(([code, , symbol]) => [code, symbol])
);

const isSupportedCurrency = (currency: string) =>
  CURRENCY_OPTIONS.some(([code]) => code === currency);

function userCurrency(state: any) {
  const currency = state?.currency;
  return isSupportedCurrency(currency) ? currency : "USD";
}

function money(value: number, currency = "USD") {
  const code = isSupportedCurrency(currency) ? currency : "USD";
  const formatter = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: code,
    maximumFractionDigits: 0,
  });

  // Intl falls back to ISO codes for currencies en-US has no symbol for
  // (e.g. "NGN 55"); substitute the currency part so users see ₦55 instead.
  const parts = formatter.formatToParts(Number(value || 0));
  return parts
    .map((part, i) => {
      if (part.type === "currency") return CURRENCY_SYMBOLS[code] || part.value;
      if (part.type === "literal") {
        const neighborIsCurrency =
          parts[i - 1]?.type === "currency" || parts[i + 1]?.type === "currency";
        if (neighborIsCurrency) return "";
      }
      return part.value;
    })
    .join("");
}

function todayKey() {
  return new Date().toISOString().slice(0, 10);
}

function monthKey(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function isFutureMonth(key: string) {
  return key.localeCompare(monthKey(new Date())) > 0;
}

function latestDashboardState(state: any) {
  const snapshotKeys = Object.keys(state?.monthSnapshots || {}).filter((key) => !isFutureMonth(key));
  const latestSnapshotKey = snapshotKeys.length ? snapshotKeys.sort().at(-1) : null;
  const selectedMonth = latestSnapshotKey || state?.selectedMonth || monthKey(new Date());
  return { ...state, selectedMonth };
}

function getAccountsForSelectedMonth(state: any) {
  const selectedMonth = state?.selectedMonth || monthKey(new Date());
  return state?.monthSnapshots?.[selectedMonth]?.accounts || state?.accounts || [];
}

function computeTotals(state: any) {
  const current = state?.monthSnapshots?.[state?.selectedMonth];
  const accountSource = current?.accounts || state?.accounts || [];

  const assets = accountSource
    .filter((a: any) => a.kind === "asset")
    .reduce((sum: number, a: any) => sum + Number(a.balance || 0), 0);

  const debts = accountSource
    .filter((a: any) => a.kind === "debt")
    .reduce((sum: number, a: any) => sum + Number(a.balance || 0), 0);

  return {
    assets,
    debts,
    net: assets - debts,
  };
}

function normalizeAccountName(name: string) {
  return String(name || "")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function accountNameAliases(name: string) {
  const normalized = normalizeAccountName(name);
  const aliases = new Set([normalized]);

  const map: Record<string, string[]> = {
    super: ["hesta super", "retirement fund", "superannuation"],
    "hesta super": ["super", "retirement fund", "superannuation"],
    fire: ["investment portfolio", "investments", "portfolio"],
    "investment portfolio": ["fire", "investments", "portfolio"],
    "personal loan": ["loan", "debt"],
    loan: ["personal loan", "debt"],
    "net worth": ["networth", "net"],
  };

  for (const [key, values] of Object.entries(map)) {
    if (normalized === key || values.includes(normalized)) {
      aliases.add(key);
      values.forEach((value) => aliases.add(value));
    }
  }

  return aliases;
}

function findGoalAccountInSnapshot(accounts: any[], goal: any) {
  if (!accounts?.length) return null;

  if (goal.accountId) {
    const byId = accounts.find((a: any) => a.id === goal.accountId);
    if (byId) return byId;
  }

  const aliases = accountNameAliases(goal.account);
  return accounts.find((a: any) => aliases.has(normalizeAccountName(a.name))) || null;
}

function inferGoalType(goal: any, accounts: any[]) {
  if (
    goal.goalType === "netWorth" ||
    goal.goalType === "netWorthGoal" ||
    goal.account === "Net Worth" ||
    goal.account === "NET_WORTH"
  ) {
    return "netWorth";
  }

  const linked = findGoalAccountInSnapshot(accounts, goal);

  if (goal.goalType === "debtPayoff" || linked?.kind === "debt" || Number(goal.target || 0) === 0) {
    return "debtPayoff";
  }

  return "accountGrowth";
}

function clamp(value: number) {
  return Math.max(0, Math.min(100, Number(value || 0)));
}

function calculateGoalProgressLikeApp(goal: any, totals: any, accounts: any[]) {
  const explicitProgress =
    goal.progress ??
    goal.progressPercent ??
    goal.percent ??
    goal.percentage ??
    goal.progressPct ??
    goal.progressPercent;

  if (explicitProgress !== undefined && explicitProgress !== null && explicitProgress !== "") {
    return {
      goalType: goal.goalType || inferGoalType(goal, accounts),
      progress: clamp(Number(explicitProgress)),
      current: Number(goal.current || 0),
      target: Number(goal.target || 0),
      remaining: Math.max(0, Number(goal.target || 0) - Number(goal.current || 0)),
      sourceLabel: goal.account || "Manual",
    };
  }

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

  if (goalType === "accountGrowth" || goalType === "fire" || goalType === "savings") {
    current = linkedAccount ? Number(linkedAccount.balance || 0) : Number(goal.current || 0);
    sourceLabel = linkedAccount?.name || goal.account || "Manual account";
  }

  if (goalType === "debtPayoff") {
    current = linkedAccount ? Number(linkedAccount.balance || 0) : Number(goal.current || 0);
    sourceLabel = linkedAccount?.name || goal.account || "Manual debt";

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
    };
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
  };
}

function daysUntil(dateString: string) {
  const today = new Date();
  const target = new Date(dateString);
  if (Number.isNaN(target.getTime())) return null;

  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const end = new Date(target.getFullYear(), target.getMonth(), target.getDate());

  return Math.ceil((end.getTime() - start.getTime()) / 86400000);
}

function normalizeFrequency(frequency: string | null | undefined) {
  if (!frequency || frequency === "once") return "oneOff";
  return frequency;
}

function daysInMonth(year: number, monthIndex: number) {
  return new Date(year, monthIndex + 1, 0).getDate();
}

function addMonthsClamped(date: Date, months: number) {
  const original = new Date(date);
  const target = new Date(original);
  target.setDate(1);
  target.setMonth(original.getMonth() + months);
  target.setDate(Math.min(original.getDate(), daysInMonth(target.getFullYear(), target.getMonth())));
  return target;
}

function advanceDueDate(date: Date, frequency: string) {
  const next = new Date(date);
  if (frequency === "weekly") next.setDate(next.getDate() + 7);
  else if (frequency === "fortnightly") next.setDate(next.getDate() + 14);
  else if (frequency === "quarterly") return addMonthsClamped(next, 3);
  else if (frequency === "yearly") next.setFullYear(next.getFullYear() + 1);
  else if (frequency === "monthly") return addMonthsClamped(next, 1);
  return next;
}

function nextDueDate(txn: any) {
  if (!txn?.date) return null;

  let next = new Date(txn.date);
  if (Number.isNaN(next.getTime())) return null;

  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const frequency = normalizeFrequency(txn.frequency || (txn.recurring ? "monthly" : "oneOff"));

  if (frequency === "oneOff" || !txn.recurring) {
    return next >= start ? next.toISOString().slice(0, 10) : null;
  }

  let safety = 0;
  while (next < start && safety < 500) {
    next = advanceDueDate(next, frequency);
    safety += 1;
  }

  return next.toISOString().slice(0, 10);
}

function welcomeEmailHtml() {
  return `
    <div style="font-family:Inter,Arial,sans-serif;line-height:1.65;color:#101214;max-width:620px;margin:0 auto;padding:28px">
      <h1 style="font-size:28px;letter-spacing:-0.04em;margin:0 0 18px">Welcome to Grow UP</h1>

      <p>Hi,</p>

      <p>I'm Gil, founder of Grow UP.</p>

      <p>I built Grow UP to help people see their complete financial picture without spreadsheets, guesswork, or stress.</p>

      <p><strong>To help you get immediate value from the app, complete these 3 quick steps:</strong></p>

      <ol>
        <li>Add your assets and debts to see your net worth in one place.</li>
        <li>Add recurring transactions so you never miss important payments.</li>
        <li>Add a financial goal and track your progress automatically.</li>
      </ol>

      <p>Most users complete setup in under 5 minutes.</p>

      <p><strong>P.S.:</strong> What's the one thing you're hoping Grow UP helps you accomplish?</p>

      <p>Hit “Reply” and let me know. I read and respond to every email personally.</p>

      <p>Cheers,<br/>Gil</p>

      <p style="margin-top:28px">
        <a href="${APP_URL}" style="display:inline-block;background:#15181D;color:white;padding:12px 18px;border-radius:12px;text-decoration:none;font-weight:800">Open Grow UP</a>
      </p>
    </div>
  `;
}

// ── Daily update email (goals, plus bills when due) ──────────────────────
// Privacy rule (Gilbert): no net worth figure ever leaves the app by email,
// so this email has no net worth card and never shows a net worth goal's amounts.
// Table-based with inline styles so it renders in Gmail, Outlook and Apple Mail.
function esc(value: unknown) {
  return String(value ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function goalDetail(calc: any, currency: string) {
  if (calc.progress >= 100) return "Goal reached";
  // A net worth goal's dollar amounts would give away net worth: show no figures.
  if (calc.goalType === "netWorth") return "Open Grow UP to see the details";
  if (calc.goalType === "debtPayoff") return `${money(calc.remaining, currency)} left to pay`;
  if (calc.target > 0) return `${money(calc.remaining, currency)} to go of ${money(calc.target, currency)}`;
  return "Set a target in the app to track this";
}

function dailyUpdateSubject(firstName: string, due: any[], goalRows: any[]) {
  const who = firstName ? `${firstName}, ` : "";
  if (due.length) {
    const { txn, days } = due[0];
    const when = days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`;
    const more = due.length > 1 ? ` (+${due.length - 1} more)` : "";
    return `${who}${txn.name} is due ${when}${more}`;
  }
  const top = goalRows[0];
  if (top) return `${who}${top.goal.name} is ${Math.round(top.calc.progress)}% there`;
  return "Your Grow UP update";
}

function dailyUpdateHtml(opts: {
  firstName: string;
  due: any[];
  goalRows: any[];
  currency: string;
}) {
  const { firstName, due, goalRows, currency } = opts;
  const font = "Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif";
  const today = new Date().toLocaleDateString("en-AU", { weekday: "long", day: "numeric", month: "long" });

  const card = (inner: string) => `
    <tr><td style="padding:0 0 14px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FFFFFF;border:1px solid #E9E6E0;border-radius:20px">
        <tr><td style="padding:20px 22px">${inner}</td></tr>
      </table>
    </td></tr>`;

  const label = (text: string) =>
    `<div style="font-size:11px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#8A8D8B;margin:0 0 10px">${text}</div>`;

  const billRows = due.map(({ txn, days }: any, i: number) => {
    const when = days === 0 ? "Today" : days === 1 ? "Tomorrow" : `In ${days} days`;
    const isIncome = txn.type === "income";
    return `
      <tr>
        <td style="padding:${i ? "12px" : "0"} 0 12px;border-bottom:${i === due.length - 1 ? "0" : "1px solid #F0EEEA"}">
          <div style="font-size:15px;font-weight:800;color:#101214">${esc(txn.name)}</div>
          <div style="font-size:13px;color:#8A8D8B;font-weight:600">${when}</div>
        </td>
        <td align="right" style="padding:${i ? "12px" : "0"} 0 12px;border-bottom:${i === due.length - 1 ? "0" : "1px solid #F0EEEA"};font-size:15px;font-weight:900;color:${isIncome ? "#2F8F5B" : "#101214"};white-space:nowrap">
          ${isIncome ? "+" : "−"}${money(Number(txn.amount || 0), currency)}
        </td>
      </tr>`;
  }).join("");

  const billsCard = due.length ? card(`
    ${label("Coming up")}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${billRows}</table>`) : "";

  const goalBlocks = goalRows.map(({ goal, calc }: any, i: number) => {
    const pct = Math.round(Number(calc.progress || 0));
    const filled = Math.max(2, Math.min(100, pct));
    return `
      <div style="padding:${i ? "16px" : "0"} 0 0">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
          <tr>
            <td style="font-size:15px;font-weight:800;color:#101214">${esc(goal.icon ? `${goal.icon} ` : "")}${esc(goal.name)}</td>
            <td align="right" style="font-size:15px;font-weight:900;color:${pct >= 100 ? "#2F8F5B" : "#101214"}">${pct}%</td>
          </tr>
        </table>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 6px;border-radius:999px;background:#EEECE6">
          <tr>
            <td width="${filled}%" style="height:8px;line-height:8px;font-size:0;border-radius:999px;background:#2F8F5B">&nbsp;</td>
            ${filled < 100 ? `<td style="height:8px;line-height:8px;font-size:0">&nbsp;</td>` : ""}
          </tr>
        </table>
        <div style="font-size:13px;color:#8A8D8B;font-weight:600">${esc(goalDetail(calc, currency))}</div>
      </div>`;
  }).join("");

  const goalsCard = goalRows.length ? card(`${label("Your goals")}${goalBlocks}`) : "";

  return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"></head>
<body style="margin:0;padding:0;background:#F5F3EF">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F5F3EF;font-family:${font}">
    <tr><td align="center" style="padding:28px 14px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px">
        <tr><td style="padding:0 4px 18px">
          <div style="font-size:13px;font-weight:800;color:#2F8F5B">Grow UP</div>
          <div style="font-size:26px;line-height:1.15;font-weight:900;letter-spacing:-.04em;color:#101214;margin:6px 0 2px">${firstName ? `Hi ${esc(firstName)},` : "Hi there,"} here's your update</div>
          <div style="font-size:14px;color:#8A8D8B;font-weight:600">${today}</div>
        </td></tr>
        ${billsCard}
        ${goalsCard}
        <tr><td style="padding:6px 0 0">
          <a href="${APP_URL}" style="display:block;text-align:center;background:#2F8F5B;color:#FFFFFF;padding:15px 18px;border-radius:16px;text-decoration:none;font-weight:800;font-size:16px">Open Grow UP</a>
        </td></tr>
        <tr><td style="padding:22px 6px 0;font-size:12px;line-height:1.55;color:#8A8D8B;text-align:center">
          Numbers come from your last saved balances. Update them in the app any time.<br/>
          You're getting this because Grow UP reminder emails are on for your account.
          <a href="${APP_URL}/?tab=settings#email-reminders" style="color:#5F6561">Turn them off or change them</a> in Settings.
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
}

async function sendEmail(to: string, subject: string, html: string) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: FROM_EMAIL,
      to,
      subject,
      html,
    }),
  });

  if (!res.ok) {
    console.error("Resend failed:", await res.text());
    return false;
  }

  return true;
}

async function patchPreference(userId: string, patch: Record<string, unknown>) {
  const res = await fetch(
    `${SUPABASE_URL}/rest/v1/growup_email_preferences?user_id=eq.${userId}`,
    {
      method: "PATCH",
      headers,
      body: JSON.stringify({
        ...patch,
        updated_at: new Date().toISOString(),
      }),
    }
  );

  if (!res.ok) {
    console.error("Preference patch failed:", await res.text());
    return false;
  }

  return true;
}

async function getUserState(userId: string) {
  const res = await fetch(
    `${SUPABASE_URL}/rest/v1/growup_snapshots?user_id=eq.${userId}&order=created_at.desc&limit=1&select=app_state,state,created_at`,
    { headers }
  );

  if (!res.ok) {
    console.error("State fetch failed:", await res.text());
    return null;
  }

  const rows = await res.json();
  return rows?.[0]?.app_state || rows?.[0]?.state || null;
}

function dueTransactionsForUser(pref: any, state: any) {
  const reminderDays = Number(pref.transaction_reminder_days || 1);
  const transactions = state?.transactions || [];

  return transactions
    .filter((txn: any) => txn.recurring && !txn.dateUnknown && normalizeFrequency(txn.frequency) !== "oneOff")
    .map((txn: any) => {
      const due = nextDueDate(txn);
      const days = due ? daysUntil(due) : null;
      return { txn, due, days };
    })
    .filter((item: any) => item.days !== null && item.days >= 0 && item.days <= reminderDays)
    .slice(0, 5);
}

function goalSnapshotRows(state: any) {
  const latestState = latestDashboardState(state);
  const accounts = getAccountsForSelectedMonth(latestState);
  const totals = computeTotals(latestState);

  return (latestState.goals || [])
    .filter((goal: any) => !goal.archived)
    .map((goal: any) => ({
      goal,
      calc: calculateGoalProgressLikeApp(goal, totals, accounts),
    }))
    .sort((a: any, b: any) => Number(b.calc.progress || 0) - Number(a.calc.progress || 0))
    .slice(0, 5);
}

// ── Phone notifications (Web Push) ─────────────────────────────────────────
// Gilbert (2026-12-01): pushes are "just for bills, and when account updates
// are due". The daily goals update stays email-only.
//  • Bills/paydays: the same reminder window as the email.
//  • Account updates: the app's own "Time to update <Month>" rule on the
//    Accounts page (src/state/monthBalances.js monthUpdateProgress), checked
//    on the user's existing monthly balance reminder day
//    (growup_email_preferences.monthly_balance_day, default 28).
// A lock screen can be read by anyone nearby, so a push never carries a
// dollar figure, a balance, net worth or goal progress: names and timing only.
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"];

// Mirrors referenceMonth + monthUpdateProgress in src/state/monthBalances.js.
// Due when this month has an earlier saved month to update from and at least
// one current account hasn't been updated (or marked "same as") this month.
function accountUpdateDue(state: any, month = monthKey(new Date())) {
  const accounts = state?.accounts || [];
  if (!accounts.length) return false;
  const snaps = state?.monthSnapshots || {};
  const ref = Object.keys(snaps)
    .filter((k) => k < month && (snaps[k]?.accounts || []).length)
    .sort()
    .at(-1);
  if (!ref) return false;
  const snap = snaps[month];
  // Saved before progress tracking existed: counts as up to date.
  if (snap?.accounts && !Array.isArray(snap.reviewedIds)) return false;
  const reviewed = new Set(snap?.reviewedIds || []);
  const refIds = new Set(snaps[ref].accounts.map((a: any) => a.id));
  const done = accounts.filter((a: any) => reviewed.has(a.id) || !refIds.has(a.id)).length;
  return done < accounts.length;
}

// The user's balance reminder day, clamped to the month (e.g. 31 → 30 Nov).
function isBalanceReminderDay(pref: any, d = new Date()) {
  const day = Math.min(31, Math.max(1, Number(pref?.monthly_balance_day) || 28));
  const last = daysInMonth(d.getFullYear(), d.getMonth());
  return d.getDate() === Math.min(day, last);
}

function pushMessage(due: any[], accountsDue: boolean) {
  const month = MONTH_NAMES[new Date().getMonth()];
  if (due.length) {
    const { txn, days } = due[0];
    const when = days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`;
    const name = String(txn.name || "A bill").trim();
    const title = txn.type === "income" ? `${name} arrives ${when}` : `${name} is due ${when}`;
    const parts = [];
    if (due.length > 1) parts.push(`+${due.length - 1} more coming up.`);
    if (accountsDue) parts.push(`Also time to update your ${month} balances.`);
    return {
      title,
      body: parts.join(" ") || "Tap to see what's coming up.",
      url: "/?tab=cash",
      tag: "growup-reminder",
    };
  }
  if (accountsDue) {
    return {
      title: `Time to update ${month}`,
      body: "Change any balance that moved, or mark it the same as last month.",
      url: "/?tab=assets",
      tag: "growup-reminder",
    };
  }
  return null;
}

async function loadPushSubscriptions() {
  const byUser = new Map<string, any[]>();
  const res = await fetch(
    `${SUPABASE_URL}/rest/v1/growup_push_subscriptions?select=id,user_id,endpoint,p256dh,auth,failure_count`,
    { headers }
  );
  if (!res.ok) {
    // Table not created yet (SQL not run) or a read error: emails carry on.
    console.error("Push subscriptions fetch failed:", await res.text());
    return byUser;
  }
  for (const row of await res.json()) {
    const list = byUser.get(row.user_id) || [];
    list.push(row);
    byUser.set(row.user_id, list);
  }
  return byUser;
}

// Sends to every device of one user. Dead devices (404/410) are deleted;
// a device that keeps failing for 10 runs in a row is deleted too.
async function pushToDevices(subs: any[], message: any, keys: any) {
  let delivered = 0;
  for (const sub of subs) {
    const result = await sendPush(sub, message, keys, PUSH_SUBJECT);
    if (result.ok) {
      delivered++;
      await fetch(`${SUPABASE_URL}/rest/v1/growup_push_subscriptions?id=eq.${sub.id}`, {
        method: "PATCH",
        headers: { ...headers, Prefer: "return=minimal" },
        body: JSON.stringify({ last_success_at: new Date().toISOString(), failure_count: 0 }),
      });
      continue;
    }
    console.error("Push failed:", result.status, result.error);
    const failures = Number(sub.failure_count || 0) + 1;
    if (result.gone || failures >= 10) {
      await fetch(`${SUPABASE_URL}/rest/v1/growup_push_subscriptions?id=eq.${sub.id}`, {
        method: "DELETE",
        headers: { ...headers, Prefer: "return=minimal" },
      });
    } else {
      await fetch(`${SUPABASE_URL}/rest/v1/growup_push_subscriptions?id=eq.${sub.id}`, {
        method: "PATCH",
        headers: { ...headers, Prefer: "return=minimal" },
        body: JSON.stringify({ failure_count: failures }),
      });
    }
  }
  return delivered;
}

serve(async () => {
  const today = todayKey();

  const prefsRes = await fetch(
    `${SUPABASE_URL}/rest/v1/growup_email_preferences?select=*`,
    { headers }
  );

  if (!prefsRes.ok) {
    return new Response(
      JSON.stringify({ ok: false, error: await prefsRes.text() }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }

  const prefs = await prefsRes.json();
  const pushSubs = await loadPushSubscriptions();
  let vapidKeys: any = null;
  if (pushSubs.size) {
    try {
      vapidKeys = await getVapidKeys(SUPABASE_URL, SERVICE_ROLE_KEY);
    } catch (err) {
      console.error("Push keys unavailable, skipping pushes:", err);
    }
  }

  let welcomeSent = 0;
  let transactionEmailsSent = 0;
  let dailyEmailsSent = 0;
  let pushesSent = 0;
  let skipped = 0;

  const WELCOME_DELAY_MS = 5 * 60 * 1000; // hold the welcome ~5 min so it isn't confused with the verification email
  for (const pref of prefs) {
    const welcomeAgeOk = pref.created_at
      ? (Date.now() - new Date(pref.created_at).getTime() >= WELCOME_DELAY_MS)
      : true;
    if (pref.welcome_email_sent !== true && welcomeAgeOk) {
      const ok = await sendEmail(
        pref.email,
        "Welcome to Grow UP",
        welcomeEmailHtml()
      );

      if (ok) {
        welcomeSent++;

        await patchPreference(pref.user_id, {
          welcome_email_sent: true,
          last_welcome_sent_at: new Date().toISOString(),
        });

        await delay();
      }
    }

    // Email and phone notifications are switched separately: "Email
    // reminders" controls email, and a device with phone notifications turned
    // on gets pushes. Each is sent at most once a day.
    const devices = vapidKeys ? pushSubs.get(pref.user_id) || [] : [];
    const emailDue = Boolean(pref.enabled) && pref.last_sent_date !== today;
    const pushDue = devices.length > 0 && pref.last_push_date !== today;

    if (!emailDue && !pushDue) {
      skipped++;
      continue;
    }

    const state = await getUserState(pref.user_id);

    if (!state) {
      skipped++;
      continue;
    }

    const dueTransactions = dueTransactionsForUser(pref, state);
    const allGoalRows = goalSnapshotRows(state);

    // Push: bills/paydays, and account updates on the balance reminder day.
    let pushed = false;
    if (pushDue) {
      const accountsDue = isBalanceReminderDay(pref) && accountUpdateDue(state);
      const message = pushMessage(dueTransactions, accountsDue);
      if (message) {
        const delivered = await pushToDevices(devices, message, vapidKeys);
        if (delivered) {
          pushed = true;
          pushesSent += delivered;
          await patchPreference(pref.user_id, { last_push_date: today });
        }
      }
    }

    // Email rules (at most one email per user per day), unchanged:
    //  • Daily update ON (default) and the user has a goal → send every day.
    //  • Otherwise only send when a bill/payday is due in their window.
    //  • Bills and goals always share one email.
    const wantsDaily = pref.daily_goal_email !== false && allGoalRows.length > 0;
    if (!emailDue || (dueTransactions.length === 0 && !wantsDaily)) {
      if (!pushed) skipped++;
      continue;
    }

    const includeGoals = wantsDaily || pref.goal_reminders !== false;
    const goalRows = includeGoals ? allGoalRows : [];
    const firstName = String(state?.firstName || "").trim().split(/\s+/)[0] || "";
    const currency = userCurrency(state);

    const ok = await sendEmail(
      pref.email,
      dailyUpdateSubject(firstName, dueTransactions, goalRows),
      dailyUpdateHtml({
        firstName,
        due: dueTransactions,
        goalRows,
        currency,
      })
    );

    if (ok) {
      if (dueTransactions.length) transactionEmailsSent++;
      else dailyEmailsSent++;

      await patchPreference(pref.user_id, {
        last_sent_date: today,
      });

      await delay();
    }
  }

  return new Response(
    JSON.stringify({
      ok: true,
      welcomeSent,
      transactionEmailsSent,
      dailyEmailsSent,
      pushesSent,
      skipped,
    }),
    {
      headers: {
        "Content-Type": "application/json",
      },
    }
  );
});
