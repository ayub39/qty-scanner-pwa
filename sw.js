const CACHE = "qty-scanner-v3";
const ASSETS = [
  "./",
  "./index.html",
  "./gemini-client.js",
  "./manifest.json",
  "./icons/icon-192.png",
  "./icons/icon-512.png"
];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  // Never cache calls to the Gemini API - always go to network
  if (e.request.url.includes("generativelanguage.googleapis.com")) return;
  if (e.request.method !== "GET") return;

  // Network-first: always try to get the freshest app files.
  // Only fall back to cache when offline. This guarantees updates
  // pushed to GitHub are picked up on next load instead of being
  // stuck forever on whatever was cached on first install.
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) {
          const clone = res.clone();
          caches.open(CACHE).then((cache) => cache.put(e.request, clone));
        }
        return res;
      })
      .catch(() => caches.match(e.request))
  );
});
