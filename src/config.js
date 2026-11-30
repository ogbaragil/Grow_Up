import { supabase, SUPABASE_URL, SUPABASE_ANON_KEY } from "./supabaseClient";

export const SUPPORT_EMAIL = "support@ogbara.com.au";

// ── Stripe / Monetisation ─────────────────────────────────────────────────
// Live values come from env (.env.production / hosting provider settings);
// the literals below are TEST-mode fallbacks so local dev keeps working.
// Publishable keys and price IDs are safe to expose client-side; secret keys
// (sk_...) and webhook secrets (whsec_...) must ONLY live in Supabase
// function secrets — never in this file.
export const STRIPE_PUBLISHABLE_KEY = import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY
  || "pk_test_51TeU2SHnS0FyPv2zbuDTqMA1bYWUZdiFVBEa6X3LN51VQ5YmryfKot1MFUkQ5iCfk60lK7jokAAUNl3M5M7FcRWc00Dp1bLA3v";
export const STRIPE_PRICES = {
  monthly: import.meta.env.VITE_STRIPE_PRICE_MONTHLY || "price_1TeUDkHnS0FyPv2zI0oBKPEj",  // A$3.99/month
  annual:  import.meta.env.VITE_STRIPE_PRICE_ANNUAL  || "price_1TeUFAHnS0FyPv2z8H92AS7S",  // A$39.99/year
};
// ── Edge function URL slugs ───────────────────────────────────────────────
// The URL slug of a deployed Supabase function can differ from the folder name
// and from the name shown in the dashboard. create-checkout-session is
// deployed at /functions/v1/swift-worker, for example. Check each function's
// URL in Supabase → Edge Functions and set the env var if a slug differs.
export const EDGE_FUNCTIONS = {
  checkout: import.meta.env.VITE_FN_CHECKOUT || "swift-worker",
  portal:   import.meta.env.VITE_FN_PORTAL   || "create-portal-session",
  deletion: import.meta.env.VITE_FN_DELETION || "request-account-deletion",
  push:     import.meta.env.VITE_FN_PUSH     || "push-subscription",
};

// Sends a Delete Your Account request: the function records it and emails
// support. Works signed out (anon key); a signed-in user's token is sent so
// support can see the request came from inside the account.
// Returns { ok: true } only when the support email was accepted, otherwise
// { ok: false, reason } with one of:
//   "invalid_email" · "too_many" · "not_deployed" · "offline" · "error"
export async function requestAccountDeletion(email) {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return { ok: false, reason: "error" };
  let token = SUPABASE_ANON_KEY;
  try {
    const { data } = await supabase.auth.getSession();
    if (data?.session?.access_token) token = data.session.access_token;
  } catch { /* signed out is fine */ }
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/${EDGE_FUNCTIONS.deletion}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, apikey: SUPABASE_ANON_KEY },
      body: JSON.stringify({ email }),
    });
    let data = null;
    try { data = await res.json(); } catch { data = null; }
    if (res.ok && data?.ok) return { ok: true };
    if (data?.code === "invalid_email") return { ok: false, reason: "invalid_email" };
    if (data?.code === "too_many" || res.status === 429) return { ok: false, reason: "too_many" };
    if (res.status === 404) return { ok: false, reason: "not_deployed" };
    return { ok: false, reason: "error" };
  } catch {
    return { ok: false, reason: "offline" };
  }
}

export const PRO_LIMITS = { accounts: 6, goals: 2, transactions: 5, snapshotMonths: 3 };
export const PRO_FEATURES = [
  "Unlimited accounts, goals & cash flow items",
  "Wealth Timeline & scenarios",
  "Insights: what changed, why, and what to do next",
  "Compound Wealth calculator",
];

export async function createCheckoutSession(plan, session) {
  if (!supabase || !session) return null;
  try {
    // Get fresh access token to ensure it's passed correctly
    const { data: { session: freshSession } } = await supabase.auth.getSession();
    const token = freshSession?.access_token;
    if (!token) return null;

    const { data, error } = await supabase.functions.invoke("create-checkout-session", {
      body: { priceId: STRIPE_PRICES[plan], plan },
      headers: { Authorization: `Bearer ${token}` },
    });

    if (error) {
      console.error("Checkout function error:", error);
      return null;
    }
    if (data?.error) {
      console.error("Checkout session error:", data.error, data.detail);
      return null;
    }
    return data?.url || null;
  } catch (err) {
    console.error("Checkout error:", err);
    return null;
  }
}

// Opens a Stripe billing portal session.
// Returns { url } on success, or { url: null, reason } where reason is one of:
//   "not_signed_in"   – no session
//   "not_deployed"    – Supabase has no function at EDGE_FUNCTIONS.portal (gateway 404)
//   "no_customer"     – the user has no Stripe customer (Pro not bought via web checkout)
//   "managed_by_store"– the subscription is billed by Apple / Google
//   "error"           – anything else
export async function createPortalSession(session) {
  if (!supabase || !session || !SUPABASE_URL) return { url: null, reason: "not_signed_in" };
  try {
    const { data: { session: freshSession } } = await supabase.auth.getSession();
    const token = freshSession?.access_token;
    if (!token) return { url: null, reason: "not_signed_in" };

    // Plain fetch (not functions.invoke) so we can read the status and body
    // of non-2xx responses and tell a missing function from a missing customer.
    const res = await fetch(`${SUPABASE_URL}/functions/v1/${EDGE_FUNCTIONS.portal}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        apikey: SUPABASE_ANON_KEY,
      },
      body: "{}",
    });

    let data = null;
    try { data = await res.json(); } catch { data = null; }

    if (res.ok && data?.url) return { url: data.url };
    if (data?.code === "no_customer") return { url: null, reason: "no_customer" };
    if (data?.code === "managed_by_store") return { url: null, reason: "managed_by_store", provider: data.provider };
    // The Supabase gateway answers 404 { code: "NOT_FOUND", message: "Requested function was not found" }
    // when nothing is deployed at that slug. Older deploys of our function
    // answered 404 "No subscription on file" for a missing customer.
    if (res.status === 404) {
      const msg = String(data?.message || data?.error || "").toLowerCase();
      if (msg.includes("no subscription")) return { url: null, reason: "no_customer" };
      return { url: null, reason: "not_deployed" };
    }
    return { url: null, reason: "error" };
  } catch {
    return { url: null, reason: "error" };
  }
}
