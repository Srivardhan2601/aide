// Aide's service worker: notifications, and opening the app shell when the laptop can't be reached.
// Your messages (/api) are never stored on the phone.
const CACHE = "aide2-shell-1";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(
  caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim())));

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api")) return;
  const key = e.request.mode === "navigate" ? "/" : e.request;
  e.respondWith(fetch(e.request).then((res) => {
    if (res.ok) {
      const copy = res.clone();
      e.waitUntil(caches.open(CACHE).then((c) => c.put(key, copy)));
      return res;
    }
    // Tailscale answers 502 when the laptop is on but Aide isn't running.
    return res.status >= 500 ? caches.match(key).then((hit) => hit || res) : res;
  }).catch(async (err) => {
    const hit = await caches.match(key);
    if (hit) return hit;
    throw err;
  }));
});

self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data.json(); } catch { /* still show something: browsers require it */ }
  e.waitUntil(self.registration.showNotification(d.title || "Aide", {
    body: d.body || "Something needs you.", icon: "/icons/icon-192.png", data: { route: d.route || "home" },
  }));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const route = e.notification.data.route;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
    if (!list[0]) return self.clients.openWindow(`/#/${route}`);
    list[0].postMessage({ type: "go", route });
    return list[0].focus();
  }));
});
