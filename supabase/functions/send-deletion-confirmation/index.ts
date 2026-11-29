// Grow UP — account deletion confirmation
//
// Support calls this once they've deleted someone's account (the last step in
// the request-account-deletion support email). It emails that person to say
// their Grow UP account and its data are gone.
//
// Not public: every call must send the header
//   x-deletion-secret: <DELETION_CONFIRM_SECRET>
// Anything else gets 401 and nothing is sent. Deploy with --no-verify-jwt so
// that header is the only thing the caller needs (see the deploy note).
//
// Safety check: before sending, it looks the address up in Supabase Auth. If
// an account with that email still exists, it refuses (409
// account_still_exists), so nobody is told their account is gone while it
// isn't.
//
// Request:  POST { "email": "person@example.com" }
// Response: { ok: true, email, recorded } or { ok: false, code }
//   recorded = whether confirmation_sent_at was stamped on their
//   account_deletion_requests row(s). Best effort: false if there's no row or
//   the column hasn't been added yet; the email is still sent.
//
// The email holds no net worth, balances or account figures (Gilbert rule).
//
// Secrets: DELETION_CONFIRM_SECRET (new), plus the existing RESEND_API_KEY,
// FROM_EMAIL (optional), SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.
// Optional: SUPPORT_EMAIL (defaults to support@ogbara.com.au), APP_URL.
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
const FROM_EMAIL = Deno.env.get("FROM_EMAIL") || "Grow UP <reminders@growupapp.app>";
const SUPPORT_EMAIL = Deno.env.get("SUPPORT_EMAIL") || "support@ogbara.com.au";
const APP_URL = Deno.env.get("APP_URL") || "https://growupapp.app";
const SECRET = Deno.env.get("DELETION_CONFIRM_SECRET") || "";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const adminHeaders = {
  apikey: SERVICE_ROLE_KEY,
  Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
  "Content-Type": "application/json",
};

// Constant-time string compare, so the secret can't be guessed by timing.
function safeEqual(a: string, b: string) {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  let diff = ea.length ^ eb.length;
  for (let i = 0; i < Math.max(ea.length, eb.length); i++) diff |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return diff === 0;
}

// Does a Supabase Auth user with this email still exist? Pages through the
// admin user list (Grow UP's user count makes this a handful of calls).
// Returns null if the check itself failed.
async function accountStillExists(email: string): Promise<boolean | null> {
  const perPage = 1000;
  try {
    for (let page = 1; page <= 100; page++) {
      const res = await fetch(`${SUPABASE_URL}/auth/v1/admin/users?page=${page}&per_page=${perPage}`, {
        headers: adminHeaders,
      });
      if (!res.ok) {
        console.error("send-deletion-confirmation: user lookup failed", res.status, await res.text());
        return null;
      }
      const data = await res.json();
      const users: { email?: string }[] = Array.isArray(data?.users) ? data.users : [];
      if (users.some((u) => String(u.email || "").trim().toLowerCase() === email)) return true;
      if (users.length < perPage) return false;
    }
    return null;
  } catch (e) {
    console.error("send-deletion-confirmation: user lookup threw", e);
    return null;
  }
}

// Stamp the request row(s) so there's a record the person was told.
async function markConfirmed(email: string): Promise<boolean> {
  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/account_deletion_requests?email=eq.${encodeURIComponent(email)}&confirmation_sent_at=is.null`,
      {
        method: "PATCH",
        headers: { ...adminHeaders, Prefer: "return=representation" },
        body: JSON.stringify({ confirmation_sent_at: new Date().toISOString() }),
      },
    );
    if (!res.ok) {
      console.error("send-deletion-confirmation: marking request failed", res.status, await res.text());
      return false;
    }
    const rows = await res.json().catch(() => []);
    return Array.isArray(rows) && rows.length > 0;
  } catch (e) {
    console.error("send-deletion-confirmation: marking request threw", e);
    return false;
  }
}

function confirmationText() {
  return [
    "Hi,",
    "",
    "Your Grow UP account has been deleted.",
    "",
    "Your account and all the data that went with it, including your balances, goals, cash flow and history, have been permanently removed. There's nothing else you need to do.",
    "",
    "Thank you for using Grow UP. We're glad we could be part of your journey.",
    "",
    `You're welcome back any time. You can sign up again at ${APP_URL} whenever you like, and you'll start fresh.`,
    "",
    `If you have any questions, contact us at ${SUPPORT_EMAIL}.`,
    "",
    "The Grow UP team",
  ].join("\n");
}

function confirmationHtml() {
  return `
  <div style="font-family:Inter,Arial,sans-serif;line-height:1.65;color:#101214;max-width:620px;margin:0 auto;padding:28px">
    <h1 style="font-size:24px;letter-spacing:-0.03em;margin:0 0 18px">Your account has been deleted</h1>
    <p>Hi,</p>
    <p>Your Grow UP account has been deleted.</p>
    <p>Your account and all the data that went with it, including your balances, goals, cash flow and history, have been permanently removed. There's nothing else you need to do.</p>
    <p>Thank you for using Grow UP. We're glad we could be part of your journey.</p>
    <p>You're welcome back any time. You can <a href="${APP_URL}" style="color:#2F8F5B;font-weight:700">sign up again</a> whenever you like, and you'll start fresh.</p>
    <p>If you have any questions, contact us at <a href="mailto:${SUPPORT_EMAIL}" style="color:#2F8F5B;font-weight:700">${SUPPORT_EMAIL}</a>.</p>
    <p>The Grow UP team</p>
  </div>`;
}

serve(async (req) => {
  if (req.method !== "POST") return json({ ok: false, code: "method_not_allowed" }, 405);

  if (!SECRET) {
    console.error("send-deletion-confirmation: DELETION_CONFIRM_SECRET is not set");
    return json({ ok: false, code: "not_configured" }, 500);
  }
  if (!safeEqual(req.headers.get("x-deletion-secret") || "", SECRET)) {
    return json({ ok: false, code: "unauthorized" }, 401);
  }
  if (!RESEND_API_KEY) {
    console.error("send-deletion-confirmation: RESEND_API_KEY is not set");
    return json({ ok: false, code: "not_configured" }, 500);
  }

  const body = await req.json().catch(() => ({}));
  const email = String(body?.email || "").trim().toLowerCase();
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return json({ ok: false, code: "invalid_email" }, 400);
  }

  // Never tell someone their account is gone while it still exists.
  const exists = await accountStillExists(email);
  if (exists === null) return json({ ok: false, code: "lookup_failed" }, 502);
  if (exists) return json({ ok: false, code: "account_still_exists" }, 409);

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: FROM_EMAIL,
        to: email,
        reply_to: SUPPORT_EMAIL,
        subject: "Your Grow UP account has been deleted",
        text: confirmationText(),
        html: confirmationHtml(),
      }),
    });
    if (!res.ok) {
      console.error("send-deletion-confirmation: Resend failed", res.status, await res.text());
      return json({ ok: false, code: "email_failed" }, 502);
    }
  } catch (e) {
    console.error("send-deletion-confirmation: Resend threw", e);
    return json({ ok: false, code: "email_failed" }, 502);
  }

  const recorded = await markConfirmed(email);
  return json({ ok: true, email, recorded });
});
