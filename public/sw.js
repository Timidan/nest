// Nest's service worker does one thing: when the phone has no connection, opening the app shows a page that says so
// instead of the browser's error. It never keeps a copy of your account or of the app's code, so nothing here can go stale.
const CACHE = "nest-offline-2"; // a new name when /offline changes, so installed apps fetch the new page
const KEEP = ["/offline", "/icons/icon-192.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(KEEP)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("nest-offline-") && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.mode !== "navigate") return; // pages only; data, code and images always come from the network
  event.respondWith(fetch(req).catch(() => caches.match("/offline", { ignoreSearch: true }).then((page) => page ?? Response.error())));
});
