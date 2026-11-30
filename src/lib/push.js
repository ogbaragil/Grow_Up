// Phone notifications (Web Push) for this device.
//
// The device is "on" when it has a push subscription and notification
// permission. That lives in the browser, not in app state, because it is per
// device: turning it on on a phone doesn't turn it on on a laptop. The server
// keeps one row per device (see supabase/functions/push-subscription).
//
// iPhone/iPad: Safari only allows push for an app added to the Home Screen
// and opened from its icon (iOS 16.4+). The App Store app (native wrapper)
// has no Web Push at all.
import { supabase, SUPABASE_URL, SUPABASE_ANON_KEY } from "../supabaseClient";
import { EDGE_FUNCTIONS } from "../config";
import { isNativeIOS } from "./iap";

const KEY_CACHE = "growup_push_key";      // VAPID public key (public, safe to cache)
const SYNC_KEY = "growup_push_synced";    // "<userId>:<YYYY-MM-DD>" of the last refresh

function detectIOS() {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  return /iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function isStandalone() {
  return window.matchMedia?.("(display-mode: standalone)")?.matches === true || window.navigator.standalone === true;
}

/**
 * What this device can do:
 *   "native-ios"  App Store app (no Web Push in the wrapper)
 *   "ios-install" iPhone/iPad Safari tab: add to Home Screen first
 *   "ios-update"  Home Screen app on iOS older than 16.4
 *   "unsupported" browser without Web Push
 *   "blocked"     notifications denied for this site/app
 *   "ok"          can turn on
 */
export function pushSupport() {
  if (typeof window === "undefined") return "unsupported";
  if (isNativeIOS()) return "native-ios";
  const ios = detectIOS();
  const capable = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  if (ios && !isStandalone()) return "ios-install";
  if (!capable) return ios ? "ios-update" : "unsupported";
  if (Notification.permission === "denied") return "blocked";
  return "ok";
}

export function isIOSDevice() { return detectIOS(); }

function deviceLabel() {
  const ua = navigator.userAgent || "";
  const device = /iPad/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1) ? "iPad"
    : /iPhone|iPod/.test(ua) ? "iPhone"
    : /Android/.test(ua) ? "Android"
    : /Mac/.test(ua) ? "Mac"
    : /Windows/.test(ua) ? "Windows"
    : "Device";
  const browser = /EdgA?\//.test(ua) ? "Edge" : /Firefox|FxiOS/.test(ua) ? "Firefox"
    : /SamsungBrowser/.test(ua) ? "Samsung Internet" : /Chrome|CriOS/.test(ua) ? "Chrome"
    : /Safari/.test(ua) ? "Safari" : "";
  return isStandalone() ? `${device} · Home Screen app` : browser ? `${device} · ${browser}` : device;
}

function urlB64ToUint8Array(base64) {
  const s = String(base64).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(s + "=".repeat((4 - (s.length % 4)) % 4));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

function sameKey(sub, key) {
  try {
    const current = sub?.options?.applicationServerKey;
    if (!current) return true; // browser doesn't expose it: assume it matches
    const a = new Uint8Array(current);
    const b = urlB64ToUint8Array(key);
    return a.length === b.length && a.every((v, i) => v === b[i]);
  } catch {
    return true;
  }
}

async function registration(timeoutMs = 6000) {
  if (!("serviceWorker" in navigator)) return null;
  const existing = await navigator.serviceWorker.getRegistration();
  if (!existing) await navigator.serviceWorker.register("/service-worker.js").catch(() => null);
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise((resolve) => setTimeout(() => resolve(null), timeoutMs)),
  ]);
}

// Calls the push-subscription edge function as the signed-in user.
// Returns { ok, ...data } or { ok: false, reason } with reason one of:
//   "not_signed_in" · "not_deployed" · "gone" · "not_subscribed" · "offline" · "error"
async function callPush(action, payload = {}) {
  if (!supabase || !SUPABASE_URL) return { ok: false, reason: "not_signed_in" };
  let token = null;
  try {
    const { data } = await supabase.auth.getSession();
    token = data?.session?.access_token || null;
  } catch { /* fall through */ }
  if (!token) return { ok: false, reason: "not_signed_in" };
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/${EDGE_FUNCTIONS.push}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, apikey: SUPABASE_ANON_KEY },
      body: JSON.stringify({ action, ...payload }),
    });
    let data = null;
    try { data = await res.json(); } catch { data = null; }
    if (res.ok && data?.ok) return data;
    if (data?.code === "gone") return { ok: false, reason: "gone" };
    if (data?.code === "not_subscribed") return { ok: false, reason: "not_subscribed" };
    if (res.status === 401) return { ok: false, reason: "not_signed_in" };
    if (res.status === 404) return { ok: false, reason: "not_deployed" };
    return { ok: false, reason: "error" };
  } catch {
    return { ok: false, reason: "offline" };
  }
}

function cachedKey() {
  try { return localStorage.getItem(KEY_CACHE) || null; } catch { return null; }
}

/** Fetches the public key ahead of time, so "Turn on" needs no network
 *  call between the tap and the permission prompt (iPhone requires the
 *  prompt to come straight from a tap). */
export async function prefetchPushKey() {
  const res = await callPush("key");
  if (res.ok && res.publicKey) {
    try { localStorage.setItem(KEY_CACHE, res.publicKey); } catch { /* ignore */ }
    return res.publicKey;
  }
  return cachedKey();
}

/** True when this device is subscribed and allowed to show notifications. */
export async function isPushOn() {
  if (pushSupport() !== "ok" || Notification.permission !== "granted") return false;
  const reg = await registration();
  const sub = await reg?.pushManager?.getSubscription().catch(() => null);
  return Boolean(sub);
}

async function saveSubscription(sub) {
  return callPush("subscribe", { subscription: sub.toJSON(), device: deviceLabel() });
}

/**
 * Turn on for this device. Call straight from a tap.
 * Returns { ok: true } or { ok: false, reason } where reason is one of the
 * callPush reasons plus "blocked" (denied), "dismissed" (prompt closed),
 * "unsupported".
 */
export async function turnOnPush() {
  if (pushSupport() !== "ok") return { ok: false, reason: pushSupport() === "blocked" ? "blocked" : "unsupported" };
  // Permission first, before anything else is awaited.
  let permission = Notification.permission;
  if (permission !== "granted") {
    try { permission = await Notification.requestPermission(); } catch { permission = "default"; }
  }
  if (permission === "denied") return { ok: false, reason: "blocked" };
  if (permission !== "granted") return { ok: false, reason: "dismissed" };

  const key = cachedKey() || await prefetchPushKey();
  if (!key) return { ok: false, reason: "not_deployed" };

  const reg = await registration();
  if (!reg?.pushManager) return { ok: false, reason: "unsupported" };
  let sub = await reg.pushManager.getSubscription().catch(() => null);
  if (sub && !sameKey(sub, key)) { await sub.unsubscribe().catch(() => {}); sub = null; }
  if (!sub) {
    try {
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToUint8Array(key) });
    } catch (err) {
      console.error("Push subscribe failed:", err);
      return { ok: false, reason: "error" };
    }
  }
  const saved = await saveSubscription(sub);
  if (!saved.ok) {
    // Don't leave a subscription the server doesn't know about.
    await sub.unsubscribe().catch(() => {});
    return saved;
  }
  return { ok: true };
}

/** Turn off for this device (server row and browser subscription). */
export async function turnOffPush() {
  const reg = await registration();
  const sub = await reg?.pushManager?.getSubscription().catch(() => null);
  if (!sub) return { ok: true };
  const res = await callPush("unsubscribe", { endpoint: sub.endpoint });
  if (!res.ok && res.reason !== "not_signed_in") return res;
  await sub.unsubscribe().catch(() => {});
  return { ok: true };
}

/** Sends a test notification to this device. */
export async function sendTestPush() {
  const reg = await registration();
  const sub = await reg?.pushManager?.getSubscription().catch(() => null);
  if (!sub) return { ok: false, reason: "not_subscribed" };
  const res = await callPush("test", { endpoint: sub.endpoint });
  if (!res.ok && (res.reason === "gone" || res.reason === "not_subscribed")) {
    // The server no longer has this device: save it again and retry once.
    const saved = await saveSubscription(sub);
    if (saved.ok) return callPush("test", { endpoint: sub.endpoint });
  }
  return res;
}

/**
 * On app open: keep this device's server row fresh (once a day per user),
 * so a browser that rotated its subscription keeps getting notifications.
 */
export async function refreshPushSubscription(userId) {
  try {
    if (!userId || pushSupport() !== "ok" || Notification.permission !== "granted") return;
    const stamp = `${userId}:${new Date().toISOString().slice(0, 10)}`;
    if (localStorage.getItem(SYNC_KEY) === stamp) return;
    const reg = await registration();
    const sub = await reg?.pushManager?.getSubscription().catch(() => null);
    if (!sub) return;
    const res = await saveSubscription(sub);
    if (res.ok) localStorage.setItem(SYNC_KEY, stamp);
  } catch { /* best effort */ }
}

/**
 * Before signing out: stop this device getting the account's notifications,
 * so the next person to sign in here doesn't see them. Best effort, ~4s max.
 */
export async function releasePushOnSignOut() {
  try {
    if (pushSupport() !== "ok") return;
    await Promise.race([turnOffPush(), new Promise((resolve) => setTimeout(resolve, 4000))]);
    localStorage.removeItem(SYNC_KEY);
  } catch { /* best effort */ }
}
