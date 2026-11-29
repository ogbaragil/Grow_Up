// Grow UP — account deletion request
//
// Called by the public Delete Your Account page (/delete-account), which people
// often reach signed out from the App Store / Play Store listing. It:
//   1. records the request in public.account_deletion_requests, and
//   2. emails support so a person actions it (Resend, same setup as
//      send-welcome-email: RESEND_API_KEY + FROM_EMAIL).
//   3. emails the requester a confirmation (a courtesy copy: if it fails it's
//      logged, and the response still says ok:true with requesterEmailed:false).
// It only answers ok:true once the support email has been accepted by Resend,
// so the page never shows a success that didn't happen.
//
// Secrets used (all already set for send-welcome-email / send-reminders):
//   RESEND_API_KEY, FROM_EMAIL (optional), SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
// Optional: SUPPORT_EMAIL (defaults to support@ogbara.com.au)
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
const FROM_EMAIL = Deno.env.get("FROM_EMAIL") || "Grow UP <reminders@growupapp.app>";
const SUPPORT_EMAIL = Deno.env.get("SUPPORT_EMAIL") || "support@ogbara.com.au";

// At most this many requests per email address per hour, so the public page
// can't be used to flood the support inbox.
const MAX_PER_HOUR = 3;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...corsHeaders } });

const rest = (path: string, init: RequestInit = {}) =>
  fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
  });

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

// If the page sent a signed-in user's token, look the user up so support can
// see whether the request came from inside that account. Anyone signed out
// (or sending only the anon key) is simply "not signed in".
async function signedInUser(authHeader: string | null) {
  if (!authHeader?.startsWith("Bearer ")) return null;
  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { apikey: SERVICE_ROLE_KEY, Authorization: authHeader },
    });
    if (!res.ok) return null;
    const user = await res.json();
    return user?.id ? { id: String(user.id), email: String(user.email || "") } : null;
  } catch {
    return null;
  }
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ ok: false, code: "method_not_allowed" }, 405);

  const body = await req.json().catch(() => ({}));
  const email = String(body?.email || "").trim().toLowerCase();
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return json({ ok: false, code: "invalid_email" }, 400);
  }
  if (!RESEND_API_KEY) {
    console.error("request-account-deletion: RESEND_API_KEY is not set");
    return json({ ok: false, code: "not_configured" }, 500);
  }

  // Rate limit per address.
  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  try {
    const recent = await rest(
      `account_deletion_requests?select=email&email=eq.${encodeURIComponent(email)}&requested_at=gte.${encodeURIComponent(since)}`,
    );
    if (recent.ok) {
      const rows = await recent.json();
      if (Array.isArray(rows) && rows.length >= MAX_PER_HOUR) return json({ ok: false, code: "too_many" }, 429);
    }
  } catch (e) {
    console.error("request-account-deletion: rate-limit check failed", e);
  }

  const requestedAt = new Date();

  // 1) Record it. A failure here is logged but doesn't block the email,
  //    which is what actually gets the deletion done.
  let recorded = false;
  try {
    const ins = await rest("account_deletion_requests", {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ email, requested_at: requestedAt.toISOString() }),
    });
    recorded = ins.ok;
    if (!ins.ok) console.error("request-account-deletion: insert failed", ins.status, await ins.text());
  } catch (e) {
    console.error("request-account-deletion: insert threw", e);
  }

  // 2) Tell support.
  const user = await signedInUser(req.headers.get("Authorization"));
  const when = requestedAt.toLocaleString("en-AU", { timeZone: "Australia/Sydney", dateStyle: "full", timeStyle: "short" });
  const accountLine = user
    ? `Signed in as ${user.email || "(no email)"} (user id ${user.id})${user.email && user.email.toLowerCase() !== email ? " — different from the email entered" : ""}`
    : "Not signed in (verify the email owns an account before deleting)";

  const text = [
    "A Grow UP user has asked for their account to be deleted.",
    "",
    `Email: ${email}`,
    `Requested: ${when} (Sydney) · ${requestedAt.toISOString()}`,
    `Account: ${accountLine}`,
    `Recorded in account_deletion_requests: ${recorded ? "yes" : "NO (insert failed, see function logs)"}`,
    "",
    "What to do:",
    "1. Delete the account and all its data within 30 days.",
    `2. Then call send-deletion-confirmation for ${email} to confirm to the user.`,
  ].join("\n");

  const html = `
  <div style="font-family:Inter,Arial,sans-serif;line-height:1.6;color:#101214;max-width:620px;margin:0 auto;padding:24px">
    <h1 style="font-size:22px;margin:0 0 14px">Account deletion request</h1>
    <table style="border-collapse:collapse;font-size:15px">
      <tr><td style="padding:4px 14px 4px 0;color:#6D706F">Email</td><td><strong>${esc(email)}</strong></td></tr>
      <tr><td style="padding:4px 14px 4px 0;color:#6D706F">Requested</td><td>${esc(when)} (Sydney)<br/><span style="color:#6D706F">${requestedAt.toISOString()}</span></td></tr>
      <tr><td style="padding:4px 14px 4px 0;color:#6D706F">Account</td><td>${esc(accountLine)}</td></tr>
      <tr><td style="padding:4px 14px 4px 0;color:#6D706F">Recorded</td><td>${recorded ? "Yes" : "<strong>No</strong>, the insert failed (see function logs)"}</td></tr>
    </table>
    <p style="margin:18px 0 6px"><strong>What to do</strong></p>
    <ol style="margin:0;padding-left:22px">
      <li>Delete the account and all its data within 30 days.</li>
      <li>Then call <code>send-deletion-confirmation</code> for ${esc(email)} to confirm to the user.</li>
    </ol>
    <p style="margin-top:14px">Reply to this email to reach them.</p>
  </div>`;

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: FROM_EMAIL,
        to: SUPPORT_EMAIL,
        reply_to: email,
        subject: `Account deletion request: ${email}`,
        text,
        html,
      }),
    });
    if (!res.ok) {
      console.error("request-account-deletion: Resend failed", res.status, await res.text());
      return json({ ok: false, code: "email_failed" }, 502);
    }
  } catch (e) {
    console.error("request-account-deletion: Resend threw", e);
    return json({ ok: false, code: "email_failed" }, 502);
  }

  // 3) Courtesy confirmation to the requester. Support already has the
  //    request, so a failure here is logged and the call still succeeds.
  const requesterEmailed = await sendRequesterConfirmation(email);

  return json({ ok: true, recorded, requesterEmailed });
});

async function sendRequesterConfirmation(email: string): Promise<boolean> {
  const text = [
    "Hi,",
    "",
    "We've received your request to delete your Grow UP account.",
    "",
    "We'll permanently delete your account and all its data, including your balances, goals, cash flow and history, within 30 days. We'll email you again once it's done.",
    "",
    `If you didn't make this request, please contact us at ${SUPPORT_EMAIL} and we'll make sure nothing is deleted.`,
    "",
    "Thanks for using Grow UP.",
    "The Grow UP team",
  ].join("\n");

  const html = `
  <div style="font-family:Inter,Arial,sans-serif;line-height:1.65;color:#101214;max-width:620px;margin:0 auto;padding:28px">
    <h1 style="font-size:24px;letter-spacing:-0.03em;margin:0 0 18px">We've received your request</h1>
    <p>Hi,</p>
    <p>We've received your request to delete your Grow UP account.</p>
    <p>We'll permanently delete your account and all its data, including your balances, goals, cash flow and history, within 30 days. We'll email you again once it's done.</p>
    <p>If you didn't make this request, please contact us at <a href="mailto:${SUPPORT_EMAIL}" style="color:#2F8F5B;font-weight:700">${SUPPORT_EMAIL}</a> and we'll make sure nothing is deleted.</p>
    <p>Thanks for using Grow UP.<br/>The Grow UP team</p>
  </div>`;

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: FROM_EMAIL,
        to: email,
        reply_to: SUPPORT_EMAIL,
        subject: "We've received your Grow UP account deletion request",
        text,
        html,
      }),
    });
    if (!res.ok) {
      console.error("request-account-deletion: requester confirmation failed", res.status, await res.text());
      return false;
    }
    return true;
  } catch (e) {
    console.error("request-account-deletion: requester confirmation threw", e);
    return false;
  }
}
