// Grow UP — account deletion request
//
// Called by the public Delete Your Account page (/delete-account), which people
// often reach signed out from the App Store / Play Store listing. It:
//   1. records the request in public.account_deletion_requests, and
//   2. emails support so a person actions it (Resend, same setup as
//      send-welcome-email: RESEND_API_KEY + FROM_EMAIL).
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
    "Please delete the account and all its data within 30 days, then confirm to the user.",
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
    <p style="margin-top:18px">Please delete the account and all its data within 30 days, then confirm to the user. Reply to this email to reach them.</p>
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

  return json({ ok: true, recorded });
});
