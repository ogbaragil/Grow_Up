const CACHE_NAME = "growup-v3";
const PRECACHE = ["/", "/manifest.webmanifest"];

// Install — precache shell
self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(PRECACHE))
  );
  self.skipWaiting();
});

// Activate — clean old caches
self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
    )
  );
  self.clients.claim();
});

// Fetch — network first, cache fallback
self.addEventListener("fetch", event => {
  if (event.request.method !== "GET") return;
  if (!event.request.url.startsWith("http")) return;

  event.respondWith(
    fetch(event.request)
      .then(response => {
        // Cache successful GET responses for app shell
        if (response.ok && response.type === "basic") {
          const clone = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(event.request, clone));
        }
        return response;
      })
      .catch(() => caches.match(event.request))
  );
});

// ── Phone notifications (Web Push) ──────────────────────────────────────────
// Payload from send-reminders / push-subscription: { title, body, url, tag }.
// Every push must show a notification (iPhone revokes push otherwise).
self.addEventListener("push", event => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  const title = data.title || "Grow UP";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || "",
      icon: "/icons/growup-logo.png",
      tag: data.tag || undefined,
      data: { url: data.url || "/" },
    })
  );
});

// Tap → open Grow UP on the right tab, reusing an open window if there is one.
self.addEventListener("notificationclick", event => {
  event.notification.close();
  let target = new URL("/", self.location.origin);
  try {
    const url = new URL(event.notification.data?.url || "/", self.location.origin);
    if (url.origin === self.location.origin) target = url;
  } catch { /* keep "/" */ }

  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const existing = windows.find(client => new URL(client.url).origin === self.location.origin);
    if (existing) {
      await existing.focus();
      if ("navigate" in existing) {
        try { await existing.navigate(target.href); return; } catch { /* fall through */ }
      }
      return;
    }
    await self.clients.openWindow(target.href);
  })());
});
