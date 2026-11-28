import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const STRIPE_SECRET_KEY = Deno.env.get("STRIPE_SECRET_KEY")!;
const APP_URL = "https://growupapp.app";
const RETURN_URL = `${APP_URL}/?tab=settings`;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...corsHeaders } });

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return json({ error: "Missing auth header", code: "unauthorized" }, 401);
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } }
    );

    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return json({ error: "Unauthorized", code: "unauthorized" }, 401);
    }

    // The customer ID was stored by the stripe-webhook / verify-subscription
    // functions when the subscription was created. RLS lets the user read
    // only their own row, so this lookup can't leak anyone else's customer.
    // select("*") so this works before and after iap_migration.sql adds `provider`.
    const { data: sub } = await supabase
      .from("growup_subscriptions")
      .select("*")
      .eq("user_id", user.id)
      .maybeSingle();

    // Store-billed plans (Apple / Google) are managed in the store, not Stripe.
    if (sub?.provider && sub.provider !== "stripe") {
      return json({ error: "Managed by the app store", code: "managed_by_store", provider: sub.provider }, 409);
    }

    // No Stripe customer: Pro was granted some other way (e.g. set by hand).
    // 409, not 404, so it can't be confused with "function not found".
    if (!sub?.stripe_customer_id) {
      return json({ error: "No Stripe customer on file", code: "no_customer" }, 409);
    }

    const stripeRes = await fetch("https://api.stripe.com/v1/billing_portal/sessions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${STRIPE_SECRET_KEY}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        customer: sub.stripe_customer_id,
        return_url: RETURN_URL,
      }),
    });

    const portalSession = await stripeRes.json();

    if (!portalSession.url) {
      console.error("Stripe portal error:", JSON.stringify(portalSession));
      return json({ error: "Stripe error", code: "stripe_error" }, 502);
    }

    return json({ url: portalSession.url });

  } catch (err) {
    console.error("Unhandled error:", err);
    return json({ error: "Internal error", code: "internal" }, 500);
  }
});
