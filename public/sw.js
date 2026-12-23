// Fetch a fresh app document whenever the network is available. Never cache an API response.
const CACHE_NAME = "les-zouzous-v2";
const CACHE_PREFIX = "les-zouzous-";

self.addEventListener("install", event => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

async function networkFirstDocument(request, url) {
  try {
    const fresh = await fetch(request, { cache: "no-store" });
    // Cache only the public homepage for offline use. Do not store login,
    // API, query-string or error responses.
    if (fresh.ok && !fresh.redirected && url.pathname === "/" && !url.search &&
        (fresh.headers.get("content-type") || "").includes("text/html")) {
      try {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(request, fresh.clone());
      } catch { /* network response must still be served if cache storage is unavailable */ }
    }
    return fresh;
  } catch {
    const offline = await caches.match(request, { cacheName: CACHE_NAME }).catch(() => undefined);
    return offline || new Response("Les Zouzous is offline. Connect to the internet and refresh.", {
      status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" }
    });
  }
}

async function cacheStaticAsset(request) {
  const cache = await caches.open(CACHE_NAME).catch(() => null);
  const cached = await cache?.match(request).catch(() => undefined);
  if (cached) return cached;
  const response = await fetch(request);
  if (cache && response.ok && !response.redirected) await cache.put(request, response.clone()).catch(() => {});
  return response;
}

self.addEventListener("fetch", event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname === "/sw.js" || request.headers.has("RSC")) return;

  if (request.mode === "navigate") {
    event.respondWith(networkFirstDocument(request, url));
  } else if (url.pathname.startsWith("/_next/static/")) {
    // Next.js static assets have content-hashed URLs and can safely be reused.
    event.respondWith(cacheStaticAsset(request));
  }
});
