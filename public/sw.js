/*
 * SaysTicks service worker.
 *  - /_next/static/*  : cache-first (files are content-hashed, so never stale)
 *  - page navigations : network-first, falling back to the last cached copy,
 *                       then to the cached chart shell, then to a small offline page
 *  - other same-origin GETs (icons, manifest): stale-while-revalidate
 *  - everything else (market-data APIs, cross-origin) goes straight to the network
 * Bump VERSION to drop old caches after changing this file's strategy.
 */
const VERSION = "v3"; // bump when icons or the app shell change
const STATIC_CACHE = `saysticks-static-${VERSION}`;
const PAGE_CACHE = `saysticks-pages-${VERSION}`;
const SHELL_URL = "/chart";

const OFFLINE_HTML = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Offline · SaysTicks</title>
<body style="margin:0;display:flex;min-height:100dvh;align-items:center;justify-content:center;flex-direction:column;gap:12px;background:#0b0e14;color:#e2e8f0;font-family:system-ui,sans-serif;text-align:center;padding:24px">
<h1 style="margin:0;font-size:20px;color:#38bdf8">You're offline</h1>
<p style="margin:0;color:#8b95a5">SaysTicks needs a connection the first time it opens. Reconnect and try again.</p>
<button onclick="location.reload()" style="padding:10px 18px;border:0;border-radius:8px;background:#38bdf8;color:#0b0e14;font-weight:600">Retry</button>`;

self.addEventListener("install", (event) => {
  event.waitUntil(precacheShell().then(() => self.skipWaiting()));
});

/** Cache the chart page and the JS/CSS it references so the app opens offline after one visit. */
async function precacheShell() {
  try {
    const res = await fetch(SHELL_URL, { cache: "reload" });
    if (!res.ok) return;
    const html = await res.clone().text();
    const pages = await caches.open(PAGE_CACHE);
    await pages.put(SHELL_URL, res);
    const assets = [...new Set(html.match(/\/_next\/static\/[^"'\\\s)]+/g) ?? [])];
    const statics = await caches.open(STATIC_CACHE);
    await Promise.allSettled(assets.map((url) => statics.add(url)));
  } catch {
    // Precaching is best-effort; runtime caching still fills in as the app is used.
  }
}

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([STATIC_CACHE, PAGE_CACHE]);
      for (const key of await caches.keys()) {
        // "backtrace-" caches are from before the app was renamed.
        if ((key.startsWith("saysticks-") || key.startsWith("backtrace-")) && !keep.has(key)) await caches.delete(key);
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // market data etc. is never cached here

  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(cacheFirst(request, STATIC_CACHE));
  } else if (request.mode === "navigate") {
    event.respondWith(networkFirstPage(request));
  } else if (!url.pathname.startsWith("/_next/") && !url.pathname.startsWith("/api/")) {
    event.respondWith(staleWhileRevalidate(request, STATIC_CACHE));
  }
});

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) cache.put(request, res.clone());
  return res;
}

async function networkFirstPage(request) {
  const cache = await caches.open(PAGE_CACHE);
  try {
    const res = await fetch(request);
    if (res.ok) cache.put(request, res.clone());
    return res;
  } catch {
    return (
      (await cache.match(request)) ??
      (await cache.match(SHELL_URL)) ??
      new Response(OFFLINE_HTML, { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } })
    );
  }
}

async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  const refresh = fetch(request)
    .then((res) => {
      if (res.ok) cache.put(request, res.clone());
      return res;
    })
    .catch(() => undefined);
  return hit ?? (await refresh) ?? Response.error();
}
