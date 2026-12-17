/* Hindsight is 2020 — static-only Service Worker */
const CACHE_NAME = "hindsight-static-v1";
const OFFLINE_URL = "/offline.html";
const DENY_PREFIXES = ["/api/", "/admin/", "/auth/", "/telemetry/", "/cdn-cgi/", "/.well-known/"];
const DENY_EXACT = new Set(["/sw.js", "/verified-release.json"]);

function isDeniedPath(pathname) {
  const norm = pathname.replace(/\/+/g, "/");
  if (DENY_EXACT.has(norm)) return true;
  for (const prefix of DENY_PREFIXES) {
    const bare = prefix.slice(0, -1);
    if (norm === bare || norm.startsWith(prefix)) return true;
  }
  return false;
}

function isCacheable(res) {
  if (!res || res.status !== 200 || res.redirected || res.type !== "basic") return false;
  if (res.headers.has("set-cookie")) return false;
  const cc = res.headers.get("cache-control");
  if (cc && /(?:^|,)\s*(no-store|private)\b/i.test(cc)) return false;
  const vary = res.headers.get("vary");
  if (vary && /(?:^|,)\s*(?:\*(?:\s*(?:,|$))|(?:authorization|cookie)\b)/i.test(vary)) return false;
  return true;
}

async function putIfCacheable(req, res) {
  if (!isCacheable(res)) return;
  const cache = await caches.open(CACHE_NAME);
  await cache.put(req, res.clone());
}

async function handleNavigate(req) {
  try {
    const res = await fetch(req);
    await putIfCacheable(req, res);
    return res;
  } catch {
    const cached = await caches.match(req);
    if (cached) return cached;
    const offline = await caches.match(OFFLINE_URL);
    return offline || Response.error();
  }
}

async function handleStatic(event, req) {
  const cached = await caches.match(req);
  const netPromise = fetch(req).then(async res => {
    await putIfCacheable(req, res);
    return res;
  });
  if (cached) {
    event.waitUntil(netPromise.catch(() => {}));
    return cached;
  }
  try {
    return await netPromise;
  } catch {
    return Response.error();
  }
}

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll([OFFLINE_URL]))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const req = event.request;
  if (!req || req.method !== "GET") return;
  if (req.cache === "no-store") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (isDeniedPath(url.pathname)) return;
  if (req.mode === "navigate") {
    event.respondWith(handleNavigate(req));
    return;
  }
  event.respondWith(handleStatic(event, req));
});
