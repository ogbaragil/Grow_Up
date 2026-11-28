import React, { useState } from "react";
import { useScrollLock } from "../hooks/useScrollLock";
import { Check, X } from "lucide-react";
import { supabase, SUPABASE_URL, SUPABASE_ANON_KEY } from "../supabaseClient";
import { EDGE_FUNCTIONS, PRO_FEATURES, PRO_LIMITS, STRIPE_PRICES } from "../config";
import { isNativeIOS, purchasePro, restorePurchases } from "../lib/iap";

export function UpgradeSheet({ reason, onClose, session, notify, refreshSubscription }) {
  useScrollLock(true);
  const [plan, setPlan] = useState("annual");
  const [loading, setLoading] = useState(false);

  const monthly = 3.99;
  const annual = 39.99;
  const annualMonthly = (annual / 12).toFixed(2);
  const saving = Math.round((1 - annual / (monthly * 12)) * 100);

  const reasonMessages = {
    accounts: `You've used all ${PRO_LIMITS.accounts} free accounts (assets and debts count together). Pro gives you unlimited.`,
    goals: `You've used all ${PRO_LIMITS.goals} free goals. Pro gives you unlimited.`,
    transactions: `You've used all ${PRO_LIMITS.transactions} free cash flow items. Pro gives you unlimited.`,
    timeline: "Wealth Timeline is a Pro feature.",
    insights: "Pro Insights shows which goals are slipping, what your debt costs and your money date.",
    compound: "Compound Wealth calculator is a Pro feature.",
  };

  const handleUpgrade = async (skipTrial = false) => {
    if (!session) { notify("Please sign in first.", "error"); return; }
    setLoading(true);

    // ── iOS App Store build: must use StoreKit In-App Purchase (Apple 3.1.1) ──
    if (isNativeIOS()) {
      try {
        const { data: { session: freshSession } } = await supabase.auth.getSession();
        if (!freshSession?.access_token) {
          notify("Session expired — please sign out and sign in again.", "error");
          setLoading(false);
          return;
        }
        await purchasePro(plan, {
          token: freshSession.access_token,
          validateUrl: `${SUPABASE_URL}/functions/v1/iap-validate`,
          anonKey: SUPABASE_ANON_KEY,
        });
        await refreshSubscription?.();
        notify("✦ You're now on Grow UP Pro! Enjoy.", "success");
        onClose?.();
      } catch (err) {
        if (err?.message !== "cancelled") {
          notify("We couldn't complete the purchase. You haven't been charged. Please try again.", "error");
        }
      } finally {
        setLoading(false);
      }
      return;
    }

    // ── Web / PWA build: Stripe Checkout ──
    try {
      const { data: { session: freshSession } } = await supabase.auth.getSession();
      if (!freshSession?.access_token) {
        notify("Session expired — please sign out and sign in again.", "error");
        setLoading(false);
        return;
      }

      const priceId = STRIPE_PRICES[plan];

      // Call edge function directly via fetch so we can read non-2xx bodies
      const res = await fetch(`${SUPABASE_URL}/functions/v1/${EDGE_FUNCTIONS.checkout}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${freshSession.access_token}`,
          "apikey": SUPABASE_ANON_KEY,
        },
        body: JSON.stringify({ priceId, plan, skipTrial }),
      });

      if (res.status === 401 || res.status === 403) {
        notify("Your session has expired. Please sign out and sign in again, then try once more.", "error");
        setLoading(false);
        return;
      }

      let data = null;
      try { data = await res.json(); } catch { data = null; }

      if (res.ok && data?.url) {
        window.location.href = data.url;
        return;
      }

      notify("We couldn't open checkout just now. You haven't been charged. Please try again in a minute.", "error");
      setLoading(false);
    } catch {
      notify("We couldn't reach checkout. Check your connection and try again.", "error");
      setLoading(false);
    }
  };

  return (
    <div className="upgrade-backdrop" onClick={onClose}>
      <div className="upgrade-sheet" onClick={e => e.stopPropagation()}>
        <button className="upgrade-close" onClick={onClose} aria-label="Close"><X size={20}/></button>

        <div className="upgrade-hero">
          <div className="upgrade-pro-badge">✦ GROW UP PRO</div>
          <h2>Unlock everything</h2>
          <p>14-day free trial · no card charged today</p>
        </div>

        {reason && reasonMessages[reason] && (
          <div className="upgrade-reason">
            {reasonMessages[reason]}
          </div>
        )}

        <div className="upgrade-plan-toggle">
          <button className={plan === "monthly" ? "active" : ""} onClick={() => setPlan("monthly")}>
            <span className="upgrade-plan-name">Monthly</span>
            <span className="upgrade-plan-price">A${monthly}/mo</span>
          </button>
          <button className={plan === "annual" ? "active" : ""} onClick={() => setPlan("annual")}>
            <span className="upgrade-plan-name">Annual <span className="upgrade-save-badge">Save {saving}%</span></span>
            <span className="upgrade-plan-price">A${annualMonthly}/mo</span>
            <span className="upgrade-plan-billed">A${annual} billed once a year</span>
          </button>
        </div>

        <div className="upgrade-features">
          {PRO_FEATURES.map(f => (
            <div key={f} className="upgrade-feature-row">
              <span className="upgrade-check"><Check size={13} strokeWidth={3} aria-hidden="true" /></span>
              <span>{f}</span>
            </div>
          ))}
        </div>

        <div className="upgrade-cta-group">
          <button className="upgrade-cta" onClick={() => handleUpgrade(false)} disabled={loading}>
            {loading ? "Opening checkout…" : "Start 14-day free trial"}
          </button>
          <p className="upgrade-cta-then">
            Then {plan === "annual" ? `A$${annual} a year` : `A$${monthly} a month`}. Cancel before the trial ends and you pay nothing.
          </p>
          <button className="upgrade-cta-secondary upgrade-cta-link" onClick={() => handleUpgrade(true)} disabled={loading}>
            Skip the trial and subscribe now
          </button>
          {isNativeIOS() && (
            <button
              className="upgrade-restore"
              disabled={loading}
              onClick={async () => {
                setLoading(true);
                try {
                  const { data: { session: fresh } } = await supabase.auth.getSession();
                  await restorePurchases({
                    token: fresh?.access_token,
                    validateUrl: `${SUPABASE_URL}/functions/v1/iap-validate`,
                    anonKey: SUPABASE_ANON_KEY,
                  });
                  await refreshSubscription?.();
                  notify("Purchases restored.", "success");
                  onClose?.();
                } catch {
                  notify("No previous purchase found to restore.", "info");
                } finally {
                  setLoading(false);
                }
              }}
            >
              Restore purchases
            </button>
          )}
        </div>
        <p className="upgrade-fine">
          Subscriptions renew automatically unless cancelled at least 24 hours before the end of the current period. Manage or cancel anytime in your device's subscription settings.
        </p>
        <p className="upgrade-legal-links">
          <a href="/terms">Terms of Use (EULA)</a>
          <span aria-hidden="true"> · </span>
          <a href="/privacy">Privacy Policy</a>
        </p>
      </div>
    </div>
  );
}

