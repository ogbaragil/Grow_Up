import { getCurrentAge } from "../lib/user";
import { timeAgo } from "../lib/dates";
import { createPortalSession, PRO_LIMITS, SUPPORT_EMAIL } from "../config";
import { isNativeIOS, openManageSubscriptions } from "../lib/iap";
import { CURRENCY_OPTIONS } from "../lib/money";
import React, { useEffect, useState } from "react";
import {
  Bell, Cake, ChevronRight, Cloud, Coins, DownloadCloud, FileText, FlaskConical, HelpCircle, Info, LogOut,
  Minus, Moon, Pencil, Plus, RotateCcw, Share, Shield, Smartphone, Sparkles, Sun, Target, Trash2, UploadCloud, X,
} from "lucide-react";
import { Avatar, AvatarPicker, avatarName, avatarSeed, resolveAvatarId } from "../components/Avatar";
import { useScrollLock } from "../hooks/useScrollLock";
import { ScreenTitle } from "../components/ui";
import { useConfirm, useToast } from "../context/ToastContext";
import { loadEmailReminderPreferences, saveEmailReminderPreferences } from "./notifications";
import { STORAGE_KEY, setResetSkip } from "../state/useGrowState";
import { isIOSDevice, isPushOn, prefetchPushKey, pushSupport, sendTestPush, turnOffPush, turnOnPush } from "../lib/push";
import "./settings-push.css";

const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const BIRTH_YEARS = (() => {
  const now = new Date().getFullYear();
  return Array.from({ length: 76 }, (_, i) => now - 15 - i);
})();
const REMINDER_TIMING = [
  { value: 0, label: "On the day" },
  { value: 1, label: "1 day before" },
  { value: 2, label: "2 days before" },
  { value: 7, label: "1 week before" },
];

function Switch({ checked, onChange, disabled, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className={`st-switch${checked ? " on" : ""}`}
      onClick={() => onChange(!checked)}
    >
      <span />
    </button>
  );
}

function Row({ icon: Icon, tone = "neutral", title, sub, children, onClick, href, danger, chevron, stack }) {
  const content = (
    <>
      {Icon && <span className={`st-tile tone-${tone}`} aria-hidden="true"><Icon size={18} /></span>}
      <span className="st-row-text">
        <strong>{title}</strong>
        {sub && <small>{sub}</small>}
      </span>
      {children}
      {chevron && <ChevronRight className="st-chev" size={18} aria-hidden="true" />}
    </>
  );
  const cls = `st-row${danger ? " danger" : ""}${onClick || href ? " tappable" : ""}${stack ? " stack" : ""}`;
  if (href) return <a className={cls} href={href}>{content}</a>;
  if (onClick) return <button type="button" className={cls} onClick={onClick}>{content}</button>;
  return <div className={cls}>{content}</div>;
}

function Group({ label, id, children, footer }) {
  return (
    <section className="st-group" id={id}>
      {label && <h2 className="st-group-label">{label}</h2>}
      <div className="st-card">{children}</div>
      {footer && <p className="st-group-footer">{footer}</p>}
    </section>
  );
}

// Bottom sheet with the avatar grid. A tap saves straight away (the hero
// behind updates live); Done, the backdrop or Escape closes it.
function AvatarSheet({ value, onPick, onClose }) {
  useScrollLock(true);
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <div className="more-backdrop" onClick={onClose}>
      <section className="more-sheet av-sheet" role="dialog" aria-modal="true" aria-label="Choose your avatar" onClick={(e) => e.stopPropagation()}>
        <div className="more-grabber" aria-hidden="true" />
        <div className="more-head">
          <h2>Your avatar</h2>
          <button type="button" className="more-close" onClick={onClose} aria-label="Close"><X size={20} /></button>
        </div>
        <p className="av-sheet-sub">Tap one to use it. Only you see it.</p>
        <AvatarPicker variant="grid" size={64} showNames value={value} onChange={onPick} label="Your avatar" />
        <button type="button" className="av-sheet-done" onClick={onClose}>Done</button>
      </section>
    </div>
  );
}


// ── Phone notifications ──────────────────────────────────────────────────
// Row text stays short (Gilbert's rule from Cleared): the detail lives
// behind the small "i" button, in a sheet.
const PUSH_SUB = {
  "native-ios": "Not in the App Store app yet",
  "ios-install": "Add to Home Screen first",
  "ios-update": "Needs iOS 16.4 or later",
  unsupported: "Not available in this browser",
  blocked: "Blocked in your settings",
};
const PUSH_ERRORS = {
  dismissed: "Notifications weren't turned on.",
  not_deployed: "Phone notifications aren't available yet. Please try again later.",
  not_signed_in: "Please sign in again, then try once more.",
  offline: "You're offline. Try again when you're connected.",
  unsupported: "This browser can't show notifications.",
  not_subscribed: "This device isn't set up any more. Turn notifications on again.",
  gone: "This device isn't set up any more. Turn notifications on again.",
};

function PushInfoSheet({ support, on, onClose }) {
  useScrollLock(true);
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const ios = isIOSDevice();
  return (
    <div className="more-backdrop" onClick={onClose}>
      <section className="more-sheet pn-sheet" role="dialog" aria-modal="true" aria-labelledby="pn-sheet-title" onClick={(e) => e.stopPropagation()}>
        <div className="more-grabber" aria-hidden="true" />
        <div className="more-head">
          <h2 id="pn-sheet-title">Phone notifications</h2>
          <button type="button" className="more-close" onClick={onClose} aria-label="Close"><X size={20} /></button>
        </div>

        {support === "ios-install" && (
          <div className="pn-block">
            <h3>On iPhone or iPad</h3>
            <ol className="pn-steps">
              <li>In Safari, tap <span className="pn-inline"><Share size={15} aria-label="Share" /></span> Share.</li>
              <li>Tap <strong>Add to Home Screen</strong>.</li>
              <li>Open Grow UP from the new Home Screen icon.</li>
              <li>Go to Settings and tap <strong>Turn on</strong>, then <strong>Allow</strong>.</li>
            </ol>
          </div>
        )}
        {support === "blocked" && (
          <div className="pn-block">
            <h3>Allow notifications</h3>
            <p>{ios
              ? "Open iPhone Settings, tap Notifications, then Grow UP, and turn on Allow Notifications. Then come back and tap Turn on."
              : "Open your browser's site settings for growupapp.app (or the Grow UP app's notification settings) and allow notifications. Then come back and tap Turn on."}</p>
          </div>
        )}
        {support === "ios-update" && (
          <div className="pn-block">
            <h3>Update your iPhone</h3>
            <p>Phone notifications need iOS 16.4 or later. Update in Settings → General → Software Update.</p>
          </div>
        )}
        {support === "native-ios" && (
          <div className="pn-block">
            <h3>Not in the App Store app yet</h3>
            <p>Email reminders still work here. You can also open growupapp.app in Safari, add it to your Home Screen and turn notifications on there.</p>
          </div>
        )}
        {support === "unsupported" && (
          <div className="pn-block">
            <h3>Not available in this browser</h3>
            <p>Try Chrome, Edge, Firefox or Safari, or Grow UP on your phone.</p>
          </div>
        )}

        <div className="pn-block">
          <h3>What you'll get</h3>
          <ul className="pn-list">
            <li>A reminder before a bill or payday, and once a month when it's time to update your accounts.</li>
            <li>Names and dates only. No amounts, balances or net worth on your lock screen.</li>
            <li>Bill timing follows your Bill reminders setting. Your daily goals update stays in email.</li>
            <li>Each phone or browser is turned on separately. {on ? "Turn off stops them on this device only." : ""}</li>
          </ul>
        </div>
        <button type="button" className="av-sheet-done" onClick={onClose}>Done</button>
      </section>
    </div>
  );
}

function PhoneNotificationsRow({ signedIn, isDemo, notify, onStatus }) {
  const [support, setSupport] = useState(() => pushSupport());
  const [on, setOn] = useState(false);
  const [checking, setChecking] = useState(true);
  const [busy, setBusy] = useState(null); // "on" | "off" | "test"
  const [infoOpen, setInfoOpen] = useState(false);

  const recheck = async () => {
    const next = pushSupport();
    setSupport(next);
    const isOn = next === "ok" ? await isPushOn().catch(() => false) : false;
    setOn(isOn);
    setChecking(false);
    onStatus?.(isOn);
    return next;
  };

  useEffect(() => {
    let alive = true;
    recheck().then((next) => {
      // Fetch the public key now so "Turn on" goes straight to the prompt.
      if (alive && signedIn && !isDemo && next === "ok") prefetchPushKey();
    });
    // Coming back from iPhone/browser settings: pick up a changed permission.
    const onVisible = () => { if (document.visibilityState === "visible") recheck(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { alive = false; document.removeEventListener("visibilitychange", onVisible); };
  }, [signedIn, isDemo]);

  const turnOn = async () => {
    if (busy) return;
    setBusy("on");
    const res = await turnOnPush();
    setBusy(null);
    if (res.ok) {
      setOn(true); onStatus?.(true);
      notify("Phone notifications are on for this device.", "success");
      return;
    }
    if (res.reason === "blocked") { setSupport("blocked"); setInfoOpen(true); return; }
    notify(PUSH_ERRORS[res.reason] || "Couldn't turn on notifications. Please try again.", res.reason === "dismissed" ? "info" : "error");
  };

  const turnOff = async () => {
    if (busy) return;
    setBusy("off");
    const res = await turnOffPush();
    setBusy(null);
    if (res.ok) {
      setOn(false); onStatus?.(false);
      notify("Phone notifications are off for this device.", "success");
      return;
    }
    notify(PUSH_ERRORS[res.reason] || "Couldn't turn them off. Please try again.", "error");
  };

  const test = async () => {
    if (busy) return;
    setBusy("test");
    const res = await sendTestPush();
    setBusy(null);
    if (res.ok) { notify("Test sent. It should arrive in a few seconds.", "success"); return; }
    if (res.reason === "not_subscribed" || res.reason === "gone") { setOn(false); onStatus?.(false); }
    notify(PUSH_ERRORS[res.reason] || "Couldn't send a test. Please try again.", "error");
  };

  const unavailable = !signedIn || isDemo;
  const sub = !signedIn ? "Sign in to turn on"
    : isDemo ? "Not in preview"
    : checking ? "Checking…"
    : PUSH_SUB[support] || (on ? "On for this device" : "Off");
  const showHow = !unavailable && (support === "ios-install" || support === "blocked");

  const title = (
    <span className="pn-title">
      Phone notifications
      <button type="button" className="pn-info" onClick={() => setInfoOpen(true)} aria-label="About phone notifications">
        <Info size={15} strokeWidth={2.4} aria-hidden="true" />
      </button>
    </span>
  );

  return (
    <>
      <Row icon={Smartphone} tone="green" title={title} sub={sub} stack={on && !unavailable}>
        {!unavailable && !checking && support === "ok" && !on && (
          <button type="button" className="st-pill pn-primary" disabled={Boolean(busy)} onClick={turnOn}>
            {busy === "on" ? "Turning on…" : "Turn on"}
          </button>
        )}
        {showHow && (
          <button type="button" className="st-pill" onClick={() => setInfoOpen(true)}>How</button>
        )}
        {!unavailable && on && (
          <span className="st-actions">
            <button type="button" className="st-pill" disabled={Boolean(busy)} onClick={test}>
              <Bell size={15} aria-hidden="true" />{busy === "test" ? "Sending…" : "Send a test"}
            </button>
            <button type="button" className="st-pill" disabled={Boolean(busy)} onClick={turnOff}>
              {busy === "off" ? "Turning off…" : "Turn off"}
            </button>
          </span>
        )}
      </Row>
      {infoOpen && <PushInfoSheet support={unavailable ? "ok" : support} on={on} onClose={() => setInfoOpen(false)} />}
    </>
  );
}

export function Settings({ state, update, saveSnapshot, restoreSnapshot, setMenuOpen, session, displayName, signOut, isDemo=false, enterDemoMode, exitDemoMode, isPro=false, showUpgrade}) {
  // Pulled from context instead of props: App's render site historically
  // omitted these, which made every handler below throw on undefined and
  // silently no-op (including Reset local data).
  const notify = useToast();
  const showConfirm = useConfirm();
  const [portalLoading, setPortalLoading] = useState(false);
  const [savingEmail, setSavingEmail] = useState(false);
  const currentAge = getCurrentAge(state.profile);
  const signedIn = Boolean(session?.user?.email);
  const [avatarOpen, setAvatarOpen] = useState(false);
  const seed = avatarSeed(session, isDemo);
  const avatarId = resolveAvatarId(isDemo ? null : state.profile?.avatar, seed);
  const openAvatar = () => {
    if (isDemo) { notify("Exit preview to change your avatar.", "info"); return; }
    setAvatarOpen(true);
  };
  const AvatarTile = () => <Avatar size={36} id={avatarId} />;
  const pickAvatar = (id) => update({ profile: { ...(state.profile || {}), avatar: id } });

  // The server row is the source of truth for reminders (they're on by
  // default there), so pull it in whenever Settings opens.
  useEffect(() => {
    if (!isDemo && session?.user?.id) loadEmailReminderPreferences({ session, update });
  }, [session?.user?.id, isDemo]);

  // Scroll to the reminders section when arriving from an email's
  // "turn them off" link (…/?tab=settings#email-reminders).
  useEffect(() => {
    if (window.location.hash === "#email-reminders") {
      document.getElementById("email-reminders")?.scrollIntoView({ block: "start" });
    }
  }, []);

  // Birth month/year. Users who onboarded before birth month existed only
  // have an age, so approximate their birth year from it.
  const birthDefault = state.profile?.birth
    || (currentAge ? `${new Date().getFullYear() - currentAge}-${String(new Date().getMonth() + 1).padStart(2, "0")}` : "");
  const [birthMonth, setBirthMonth] = useState(birthDefault.slice(5, 7));
  const [birthYear, setBirthYear] = useState(birthDefault.slice(0, 4));
  const setBirth = (m, y) => {
    setBirthMonth(m); setBirthYear(y);
    if (m && y) update({ profile: { ...(state.profile || {}), birth: `${y}-${m}`, age: null } });
  };

  const retireAge = Number(state.profile?.retirementAge) || 65;
  const setRetire = (n) => {
    const min = currentAge != null ? currentAge + 1 : 30;
    update({ profile: { ...(state.profile || {}), retirementAge: Math.min(85, Math.max(min, n)) } });
  };
  const yearsToRetire = currentAge != null ? retireAge - currentAge : null;

  const saveEmail = async (overrides, successMessage) => {
    if (isDemo || savingEmail) return;
    setSavingEmail(true);
    const ok = await saveEmailReminderPreferences({ session, state, update, overrides, notify });
    setSavingEmail(false);
    if (ok && successMessage) notify(successMessage, "success");
  };
  const remindersOn = Boolean(state.emailRemindersEnabled) && signedIn;
  const [pushOn, setPushOn] = useState(false);
  // Bill timing applies to email and phone notifications; the daily update
  // and goal progress are email only.
  const showReminderOptions = signedIn && (remindersOn || pushOn);

  const openBilling = async () => {
    if (isDemo) return;
    if (isNativeIOS()) { await openManageSubscriptions(); return; }
    setPortalLoading(true);
    const { url, reason, provider } = await createPortalSession(session);
    if (url) {
      // Navigate in place: a window.open after an await is blocked as a popup
      // in iOS PWAs and some Android browsers. Stripe returns to Settings.
      window.location.assign(url);
      return;
    }
    setPortalLoading(false);
    const messages = {
      not_signed_in: "Please sign in again to manage your plan.",
      no_customer: `Your Pro plan wasn't bought through Grow UP's checkout, so there's no billing to manage here. Questions? Email ${SUPPORT_EMAIL}.`,
      managed_by_store: provider === "apple"
        ? "Your plan is billed by Apple. Manage it in iPhone Settings → your name → Subscriptions."
        : "Your plan is billed by Google Play. Manage it in the Play Store → Payments & subscriptions.",
      not_deployed: `Plan management is unavailable right now. Please email ${SUPPORT_EMAIL} and we'll sort it out.`,
    };
    notify(messages[reason] || "Couldn't open plan management. Please try again in a minute.", reason === "managed_by_store" ? "info" : "error");
  };

  const resetLocal = async () => {
    if (!(await showConfirm("Reset local data? This cannot be undone."))) return;
    // Remove every app-owned key (state blob, demo flag, notification
    // dedupe keys, etc.) while leaving the auth session intact.
    Object.keys(localStorage)
      .filter(key => key.startsWith("growup_"))
      .forEach(key => localStorage.removeItem(key));
    // Stop the next boot's auto-restore from pulling the cloud backup straight
    // back down. Set after the wipe, in sessionStorage, so it survives both.
    // The cloud backup itself is never touched; Restore in Settings still works.
    if (session?.user?.id && !isDemo) setResetSkip(session.user.id);
    location.reload();
  };

  const backupAgo = state.lastBackupAt ? timeAgo(state.lastBackupAt) : null;

  return (
    <div className="screen st-screen">
      <ScreenTitle title="Settings" sub="Your account, reminders and data." setMenuOpen={setMenuOpen} />

      {/* ── Account hero ── */}
      <section className="st-hero">
        <div className="st-hero-top">
          <button type="button" className="st-avatar-btn" onClick={openAvatar} aria-label={`Avatar: ${avatarName(avatarId)}. Change avatar`}>
            <Avatar className="st-avatar" size={52} id={avatarId} />
            <span className="st-avatar-edit" aria-hidden="true"><Pencil size={11} strokeWidth={2.75} /></span>
          </button>
          <div className="st-hero-id">
            <strong>{displayName || "Your account"}</strong>
            <span>{session?.user?.email || (isDemo ? "Demo mode" : "Not signed in")}</span>
          </div>
          <span className={`st-plan${isPro ? " pro" : ""}`}>{isPro ? "✦ Pro" : "Free"}</span>
        </div>
        <div className="st-hero-plan">
          <p>
            {isPro
              ? "Grow UP Pro is active. Thanks for backing an independent app."
              : `Free plan · ${PRO_LIMITS.accounts} accounts, ${PRO_LIMITS.goals} goals, ${PRO_LIMITS.transactions} cash flow items`}
          </p>
          {isPro ? (
            <button type="button" className="st-hero-btn ghost" disabled={portalLoading || isDemo} onClick={openBilling}>
              {portalLoading ? "Opening…" : "Manage plan"}
            </button>
          ) : (
            <button type="button" className="st-hero-btn" onClick={() => showUpgrade?.("general")}>
              <Sparkles size={16} aria-hidden="true" /> Try Pro free
            </button>
          )}
        </div>
      </section>

      {/* ── Reminders ── */}
      <Group
        label="Reminders"
        id="email-reminders"
        footer={signedIn
          ? (pushOn
            ? (remindersOn ? "One email and one notification a day at most." : "One notification a day at most.")
            : "One email a day at most. Bills and goals arrive together.")
          : "Sign in to get reminders."}
      >
        <Row icon={Bell} tone="green" title="Email reminders"
          sub={signedIn ? (remindersOn ? `On · ${session.user.email}` : "Off") : "Sign in to turn on"}>
          <Switch
            label="Email reminders"
            checked={remindersOn}
            disabled={!signedIn || isDemo || savingEmail}
            onChange={(next) => saveEmail({ emailRemindersEnabled: next }, next ? "Emails are on." : pushOn ? "Emails are off. Phone notifications stay on." : "Emails are off. You won't get updates or reminders.")}
          />
        </Row>
        <PhoneNotificationsRow signedIn={signedIn} isDemo={isDemo} notify={notify} onStatus={setPushOn} />
        {showReminderOptions && (
          <>
            {remindersOn && <Row title="Daily update" sub="Your goals each morning">
              <Switch
                label="Daily update"
                checked={state.emailDailyGoals !== false}
                disabled={savingEmail}
                onChange={(next) => saveEmail({ emailDailyGoals: next }, next ? "Daily updates are on." : "Daily updates are off.")}
              />
            </Row>}
            <Row title="Bill reminders" sub="Before a bill or payday">
              <select
                className="st-select"
                aria-label="When to send bill reminders"
                value={state.emailReminderDays ?? 1}
                disabled={savingEmail}
                onChange={e => saveEmail({ emailReminderDays: Number(e.target.value) })}
              >
                {REMINDER_TIMING.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </Row>
            {remindersOn && state.emailDailyGoals === false && <Row title="Include goal progress" sub="Add your goals to bill reminders">
              <Switch
                label="Include goal progress"
                checked={state.emailGoalReminders !== false}
                disabled={savingEmail}
                onChange={(next) => saveEmail({ emailGoalReminders: next })}
              />
            </Row>}
          </>
        )}
      </Group>

      {/* ── About you ── */}
      <Group label="About you" footer="Used for your FIRE number and Wealth Timeline projections.">
        <Row icon={Cake} tone="gold" title="Born" sub={currentAge != null ? `Age ${currentAge}` : null}>
          <span className="st-pair">
            <select className="st-select" aria-label="Birth month" value={birthMonth} onChange={e => setBirth(e.target.value, birthYear)}>
              <option value="">Month</option>
              {MONTHS.map((m, i) => <option key={m} value={String(i + 1).padStart(2, "0")}>{m}</option>)}
            </select>
            <select className="st-select" aria-label="Birth year" value={birthYear} onChange={e => setBirth(birthMonth, e.target.value)}>
              <option value="">Year</option>
              {BIRTH_YEARS.map(y => <option key={y} value={String(y)}>{y}</option>)}
            </select>
          </span>
        </Row>
        <Row icon={Target} tone="blue" title="Retire at"
          sub={yearsToRetire != null && yearsToRetire > 0 ? `In ${yearsToRetire} years` : "Your target age"}>
          <span className="st-stepper" role="group" aria-label="Retirement age">
            <button type="button" aria-label="Retire earlier" onClick={() => setRetire(retireAge - 1)}><Minus size={15} /></button>
            <strong aria-live="polite">{retireAge}</strong>
            <button type="button" aria-label="Retire later" onClick={() => setRetire(retireAge + 1)}><Plus size={15} /></button>
          </span>
        </Row>
      </Group>

      {/* ── Preferences ── */}
      <Group label="Preferences">
        <Row icon={AvatarTile} tone="avatar" title="Avatar" sub={avatarName(avatarId)} onClick={openAvatar} chevron />
        <Row icon={Coins} tone="green" title="Currency" sub="For all balances and reports">
          <select
            className="st-select"
            aria-label="Display currency"
            value={state.currency || "AUD"}
            onChange={e => {
              const currency = e.target.value;
              localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...state, currency }));
              update({ currency });
            }}
          >
            {CURRENCY_OPTIONS.map(([code]) => <option key={code} value={code}>{code}</option>)}
          </select>
        </Row>
        <Row icon={state.theme === "dark" ? Moon : Sun} tone="purple" title="Appearance">
          <span className="st-segment" role="group" aria-label="Theme">
            <button type="button" className={state.theme !== "dark" ? "active" : ""} aria-pressed={state.theme !== "dark"} onClick={() => update({ theme: "light" })}>Light</button>
            <button type="button" className={state.theme === "dark" ? "active" : ""} aria-pressed={state.theme === "dark"} onClick={() => update({ theme: "dark" })}>Dark</button>
          </span>
        </Row>
      </Group>

      {/* ── Your data ── */}
      <Group label="Your data" footer="Grow UP backs up automatically as you make changes.">
        <Row icon={Cloud} tone="blue" title="Cloud backup" sub={backupAgo ? `Last backed up ${backupAgo}` : "No backup from this device yet"} stack>
          <span className="st-actions">
            <button type="button" className="st-pill" disabled={isDemo} onClick={saveSnapshot}><UploadCloud size={15} aria-hidden="true" />Back up</button>
            <button type="button" className="st-pill" disabled={isDemo} onClick={restoreSnapshot} aria-label="Restore from cloud backup"><DownloadCloud size={15} aria-hidden="true" />Restore</button>
          </span>
        </Row>
        <Row icon={FlaskConical} tone="purple" title={isDemo ? "Exit preview" : "Preview with sample data"}
          sub={isDemo ? "You're looking at sample data" : "Explore without touching your data"}
          onClick={isDemo ? exitDemoMode : enterDemoMode} chevron />
      </Group>

      {/* ── Help & legal ── */}
      <Group label="Help & legal">
        <Row icon={HelpCircle} title="Help & support" href="/support" chevron />
        <Row icon={Shield} title="Privacy policy" href="/privacy" chevron />
        <Row icon={FileText} title="Terms of service" href="/terms" chevron />
      </Group>

      {session && !isDemo && (
        <Group>
          <Row icon={LogOut} title="Sign out" onClick={signOut} />
        </Group>
      )}

      {/* ── Danger zone ── */}
      <Group label="Danger zone" footer="These can't be undone.">
        <Row icon={RotateCcw} tone="red" title="Reset data on this device" sub="Your cloud backup is kept"
          danger onClick={isDemo ? undefined : resetLocal} />
        <Row icon={Trash2} tone="red" title="Delete account" sub="Removes your account and all data"
          danger onClick={isDemo ? undefined : () => { window.location.href = "/delete-account"; }} />
      </Group>

      {avatarOpen && <AvatarSheet value={avatarId} onPick={pickAvatar} onClose={() => setAvatarOpen(false)} />}

      <footer className="settings-footer">
        Grow UP by <a href="https://ogbara.com.au" target="_blank" rel="noopener">Ogbara</a>
      </footer>
    </div>
  );
}
