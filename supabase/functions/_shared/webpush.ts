// Grow UP — Web Push sender (shared by push-subscription and send-reminders).
//
// Pure WebCrypto, no npm packages: VAPID (RFC 8292) for the Authorization
// header and aes128gcm payload encryption (RFC 8291 / RFC 8188).
//
// The VAPID key pair is generated here on first use and kept in
// public.growup_push_keys (service role only, see sql/push_notifications.sql).
// Nobody ever creates, copies or pastes a key, and the private key never
// leaves the database and the edge function. Only the public key goes to the
// app, which needs it to subscribe.

const enc = new TextEncoder();

export function b64urlEncode(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function b64urlDecode(value: string): Uint8Array {
  const s = String(value || "").replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(s + "=".repeat((4 - (s.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let off = 0;
  for (const p of parts) { out.set(p, off); off += p.length; }
  return out;
}

// ── VAPID keys ──────────────────────────────────────────────────────────────
export type VapidKeys = { publicKey: string; privateJwk: JsonWebKey };

export async function generateVapidKeys(): Promise<VapidKeys> {
  const pair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"],
  ) as CryptoKeyPair;
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey) as JsonWebKey;
  return {
    publicKey: b64urlEncode(raw),
    privateJwk: { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, d: jwk.d },
  };
}

let cachedKeys: VapidKeys | null = null;

// Reads the key pair, creating it the first time. Two first calls at once
// can't make two pairs: the insert ignores the duplicate, then both re-read.
export async function getVapidKeys(supabaseUrl: string, serviceRoleKey: string): Promise<VapidKeys> {
  if (cachedKeys) return cachedKeys;
  const headers = {
    apikey: serviceRoleKey,
    Authorization: `Bearer ${serviceRoleKey}`,
    "Content-Type": "application/json",
  };
  const read = async () => {
    const res = await fetch(`${supabaseUrl}/rest/v1/growup_push_keys?id=eq.1&select=public_key,private_jwk`, { headers });
    if (!res.ok) throw new Error(`push keys read failed: ${res.status} ${await res.text()}`);
    const rows = await res.json();
    return rows?.[0] ? { publicKey: rows[0].public_key, privateJwk: rows[0].private_jwk } as VapidKeys : null;
  };
  let keys = await read();
  if (!keys) {
    const fresh = await generateVapidKeys();
    const res = await fetch(`${supabaseUrl}/rest/v1/growup_push_keys?on_conflict=id`, {
      method: "POST",
      headers: { ...headers, Prefer: "resolution=ignore-duplicates,return=minimal" },
      body: JSON.stringify({ id: 1, public_key: fresh.publicKey, private_jwk: fresh.privateJwk }),
    });
    if (!res.ok) throw new Error(`push keys insert failed: ${res.status} ${await res.text()}`);
    keys = await read();
    if (!keys) throw new Error("push keys missing after insert");
  }
  cachedKeys = keys;
  return keys;
}

// ── VAPID JWT (ES256) ───────────────────────────────────────────────────────
async function vapidAuthorization(endpoint: string, keys: VapidKeys, subject: string) {
  const aud = new URL(endpoint).origin;
  const header = b64urlEncode(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const payload = b64urlEncode(enc.encode(JSON.stringify({
    aud,
    exp: Math.floor(Date.now() / 1000) + 12 * 60 * 60,
    sub: subject,
  })));
  const signingKey = await crypto.subtle.importKey(
    "jwk", { ...keys.privateJwk, key_ops: ["sign"], ext: true }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"],
  );
  // WebCrypto returns the raw r||s signature, which is what JWS ES256 wants.
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, signingKey, enc.encode(`${header}.${payload}`)));
  return `vapid t=${header}.${payload}.${b64urlEncode(sig)}, k=${keys.publicKey}`;
}

// ── aes128gcm payload encryption (RFC 8291) ─────────────────────────────────
async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, bytes: number) {
  const key = await crypto.subtle.importKey("raw", ikm as BufferSource, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: salt as BufferSource, info: info as BufferSource }, key, bytes * 8,
  ));
}

export async function encryptPayload(
  plaintext: Uint8Array,
  p256dh: string,
  authSecret: string,
  // For tests only: fixed sender key pair and salt.
  fixed?: { senderKeys?: CryptoKeyPair; salt?: Uint8Array },
): Promise<Uint8Array> {
  const uaPublic = b64urlDecode(p256dh);
  const auth = b64urlDecode(authSecret);
  if (uaPublic.length !== 65 || auth.length < 16) throw new Error("bad subscription keys");

  const sender = fixed?.senderKeys || await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"],
  ) as CryptoKeyPair;
  const asPublic = new Uint8Array(await crypto.subtle.exportKey("raw", sender.publicKey));
  const uaKey = await crypto.subtle.importKey("raw", uaPublic as BufferSource, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdhSecret = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, sender.privateKey, 256));

  const keyInfo = concat(enc.encode("WebPush: info\0"), uaPublic, asPublic);
  const ikm = await hkdf(auth, ecdhSecret, keyInfo, 32);
  const salt = fixed?.salt || crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);

  // One record: plaintext + 0x02 delimiter (last record), no padding.
  const record = concat(plaintext, new Uint8Array([2]));
  const aesKey = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce as BufferSource }, aesKey, record as BufferSource));

  const rs = 4096;
  const header = new Uint8Array(16 + 4 + 1 + asPublic.length);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, rs);
  header[20] = asPublic.length;
  header.set(asPublic, 21);
  return concat(header, cipher);
}

// ── Sending ────────────────────────────────────────────────────────────────
export type PushSubscriptionRow = { endpoint: string; p256dh: string; auth: string };
export type PushMessage = { title: string; body: string; url?: string; tag?: string };
export type PushResult = { ok: boolean; status: number; gone: boolean; error?: string };

// Only real browser push services. Stops a crafted "endpoint" from making
// the function POST to an arbitrary address.
const PUSH_HOST_SUFFIXES = [
  ".googleapis.com",          // Chrome, Edge on Android, Android app (TWA)
  ".push.apple.com",          // Safari, iPhone/iPad Home Screen apps
  ".mozilla.com",             // Firefox
  ".mozaws.net",              // Firefox (older endpoints)
  ".notify.windows.com",      // Edge on Windows
];

export function isAllowedPushEndpoint(endpoint: string): boolean {
  try {
    const url = new URL(endpoint);
    if (url.protocol !== "https:") return false;
    const host = `.${url.hostname.toLowerCase()}`;
    return PUSH_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix));
  } catch {
    return false;
  }
}

export async function sendPush(
  sub: PushSubscriptionRow,
  message: PushMessage,
  keys: VapidKeys,
  subject: string,
  ttlSeconds = 12 * 60 * 60,
): Promise<PushResult> {
  if (!isAllowedPushEndpoint(sub.endpoint)) return { ok: false, status: 0, gone: true, error: "endpoint_not_allowed" };
  try {
    const body = await encryptPayload(enc.encode(JSON.stringify(message)), sub.p256dh, sub.auth);
    const res = await fetch(sub.endpoint, {
      method: "POST",
      headers: {
        Authorization: await vapidAuthorization(sub.endpoint, keys, subject),
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: String(ttlSeconds),
        Urgency: "normal",
      },
      body: body as BodyInit,
    });
    const ok = res.status >= 200 && res.status < 300;
    const text = ok ? "" : await res.text().catch(() => "");
    // 404/410: the device unsubscribed or the app was removed. Delete the row.
    return { ok, status: res.status, gone: res.status === 404 || res.status === 410, error: ok ? undefined : text.slice(0, 300) };
  } catch (err) {
    return { ok: false, status: 0, gone: false, error: String(err).slice(0, 300) };
  }
}
