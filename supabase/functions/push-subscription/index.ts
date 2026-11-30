// Grow UP — phone notifications (Web Push) for the signed-in user.
//
// POST { action, ... } with the user's access token (Authorization: Bearer).
//   "key"          → { ok, publicKey }      VAPID public key (created on first use)
//   "subscribe"    { subscription, device } → { ok }   saves/refreshes this device
//   "unsubscribe"  { endpoint }            → { ok }    removes this device
//   "test"         { endpoint }            → { ok }    sends a test to this device
//
// Every action needs a signed-in user (checked against Supabase Auth, the same
// /auth/v1/user check as request-account-deletion). Subscriptions are written
// with the service role, always for that user, and "unsubscribe"/"test" only
// touch a row that belongs to that user.
//
// Secrets used (already set): SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.
// Optional: PUSH_SUBJECT (default mailto:support@ogbara.com.au).
// No VAPID secret to set: the key pair lives in public.growup_push_keys.
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { getVapidKeys, isAllowedPushEndpoint, sendPush } from "../_shared/webpush.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const PUSH_SUBJECT = Deno.env.get("PUSH_SUBJECT") || "mailto:support@ogbara.com.au";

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

async function signedInUser(authHeader: string | null) {
  if (!authHeader?.startsWith("Bearer ")) return null;
  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { apikey: SERVICE_ROLE_KEY, Authorization: authHeader },
    });
    if (!res.ok) return null;
    const user = await res.json();
    return user?.id ? { id: String(user.id) } : null;
  } catch {
    return null;
  }
}

const clip = (value: unknown, max: number) => String(value ?? "").slice(0, max);

async function findOwnRow(userId: string, endpoint: string) {
  const res = await rest(
    `growup_push_subscriptions?user_id=eq.${encodeURIComponent(userId)}&endpoint=eq.${encodeURIComponent(endpoint)}&select=id,endpoint,p256dh,auth`,
  );
  if (!res.ok) throw new Error(`lookup failed: ${await res.text()}`);
  const rows = await res.json();
  return rows?.[0] || null;
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ ok: false, code: "method_not_allowed" }, 405);

  const user = await signedInUser(req.headers.get("Authorization"));
  if (!user) return json({ ok: false, code: "unauthorized" }, 401);

  const body = await req.json().catch(() => ({}));
  const action = String(body?.action || "");

  try {
    if (action === "key") {
      const keys = await getVapidKeys(SUPABASE_URL, SERVICE_ROLE_KEY);
      return json({ ok: true, publicKey: keys.publicKey });
    }

    if (action === "subscribe") {
      const sub = body?.subscription || {};
      const endpoint = String(sub.endpoint || "");
      const p256dh = String(sub.keys?.p256dh || "");
      const auth = String(sub.keys?.auth || "");
      if (!endpoint || endpoint.length > 1000 || !isAllowedPushEndpoint(endpoint)) {
        return json({ ok: false, code: "invalid_subscription" }, 400);
      }
      if (!/^[A-Za-z0-9_-]{80,100}$/.test(p256dh) || !/^[A-Za-z0-9_-]{16,44}$/.test(auth)) {
        return json({ ok: false, code: "invalid_subscription" }, 400);
      }
      // One row per device (endpoint). If someone else was signed in on this
      // device before, the device now belongs to this user.
      const res = await rest("growup_push_subscriptions?on_conflict=endpoint", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({
          user_id: user.id,
          endpoint,
          p256dh,
          auth,
          device_label: clip(body?.device, 60) || null,
          user_agent: clip(req.headers.get("user-agent"), 300) || null,
          updated_at: new Date().toISOString(),
          failure_count: 0,
        }),
      });
      if (!res.ok) {
        console.error("push subscribe failed:", await res.text());
        return json({ ok: false, code: "save_failed" }, 500);
      }
      return json({ ok: true });
    }

    if (action === "unsubscribe") {
      const endpoint = String(body?.endpoint || "");
      if (!endpoint) return json({ ok: false, code: "invalid_subscription" }, 400);
      const res = await rest(
        `growup_push_subscriptions?user_id=eq.${encodeURIComponent(user.id)}&endpoint=eq.${encodeURIComponent(endpoint)}`,
        { method: "DELETE", headers: { Prefer: "return=minimal" } },
      );
      if (!res.ok) {
        console.error("push unsubscribe failed:", await res.text());
        return json({ ok: false, code: "save_failed" }, 500);
      }
      return json({ ok: true });
    }

    if (action === "test") {
      const endpoint = String(body?.endpoint || "");
      const row = endpoint ? await findOwnRow(user.id, endpoint) : null;
      if (!row) return json({ ok: false, code: "not_subscribed" }, 404);
      const keys = await getVapidKeys(SUPABASE_URL, SERVICE_ROLE_KEY);
      const result = await sendPush(row, {
        title: "Grow UP",
        body: "Phone notifications are working. Your reminders will arrive like this.",
        url: "/?tab=settings#email-reminders",
        tag: "growup-test",
      }, keys, PUSH_SUBJECT, 10 * 60);
      if (result.ok) {
        await rest(`growup_push_subscriptions?id=eq.${row.id}`, {
          method: "PATCH",
          headers: { Prefer: "return=minimal" },
          body: JSON.stringify({ last_success_at: new Date().toISOString(), failure_count: 0 }),
        });
        return json({ ok: true });
      }
      console.error("push test failed:", result.status, result.error);
      if (result.gone) {
        await rest(`growup_push_subscriptions?id=eq.${row.id}`, { method: "DELETE", headers: { Prefer: "return=minimal" } });
        return json({ ok: false, code: "gone" }, 410);
      }
      return json({ ok: false, code: "send_failed", status: result.status }, 502);
    }

    return json({ ok: false, code: "unknown_action" }, 400);
  } catch (err) {
    console.error("push-subscription error:", err);
    return json({ ok: false, code: "error" }, 500);
  }
});
