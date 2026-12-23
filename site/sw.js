// Keeps the site opening on a bad connection. Always asks the network first, so nobody sees yesterday's numbers while
// online; the last copy is used only when the network fails.
const CACHE = "ice-__V__", MAX = 120;
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== "GET" || u.origin !== location.origin || u.pathname.startsWith("/go/")) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // fonts and versioned files never change under the same address
    if (/\.woff2$/.test(u.pathname) || u.search.startsWith("?v=")) { const hit = await cache.match(r); if (hit) return hit; }
    try {
      const res = await fetch(r);
      if (res.ok) { cache.put(r, res.clone()).then(async () => { const ks = await cache.keys(); if (ks.length > MAX) for (const k of ks.slice(10, 10 + ks.length - MAX)) cache.delete(k); }).catch(() => {}); }
      return res;
    } catch (err) {
      const hit = await cache.match(r) || (r.mode === "navigate" && await cache.match("/"));
      if (hit) return hit;
      throw err;
    }
  })());
});
