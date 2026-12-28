/* NextWeather service worker.
   - App shell: cache-first with background refresh, only successful
     responses with a plausible content type are cached (never the SPA
     HTML shell under an icon/asset URL).
   - Weather API GETs (same-origin /api/* and provider data hosts):
     network-first, only res.ok cached, fall back to the last cached
     response offline. Entries carry a cached-at stamp; data older
     than 24h is pruned and caches are size-capped. */
const SHELL_CACHE = 'nw-shell-v2';
const DATA_CACHE = 'nw-data-v2';
const SHELL = [
  '/',
  '/index.html',
  '/theme-init.js',
  '/manifest.webmanifest',
  '/icons/icon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
];
const DATA_HOSTS = new Set([
  'api.open-meteo.com',
  'air-quality-api.open-meteo.com',
  'geocoding-api.open-meteo.com',
  'api.weather.gov',
  'api.rainviewer.com',
  'api.librewxr.net',
]);
const DATA_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_DATA_ENTRIES = 60;
const MAX_SHELL_ENTRIES = 120;

function isDataRequest(url) {
  if (url.origin === self.location.origin) return url.pathname.startsWith('/api/');
  if (!DATA_HOSTS.has(url.hostname)) return false;
  if (url.hostname === 'api.librewxr.net' || url.hostname === 'api.rainviewer.com') {
    return url.pathname.endsWith('weather-maps.json');
  }
  return true;
}

async function trimCache(cacheName, maxEntries) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  for (const key of keys.slice(0, Math.max(0, keys.length - maxEntries))) {
    await cache.delete(key);
  }
}

async function putData(request, response) {
  const headers = new Headers(response.headers);
  headers.set('x-nw-cached-at', String(Date.now()));
  const stamped = new Response(await response.clone().arrayBuffer(), {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
  const cache = await caches.open(DATA_CACHE);
  await cache.put(request, stamped);
  await trimCache(DATA_CACHE, MAX_DATA_ENTRIES);
}

async function matchData(request) {
  const cache = await caches.open(DATA_CACHE);
  const hit = await cache.match(request);
  if (!hit) return null;
  const cachedAt = Number(hit.headers.get('x-nw-cached-at') ?? 0);
  if (cachedAt && Date.now() - cachedAt > DATA_TTL_MS) {
    await cache.delete(request);
    return null;
  }
  return hit;
}

async function pruneData() {
  const cache = await caches.open(DATA_CACHE);
  for (const key of await cache.keys()) {
    const hit = await cache.match(key);
    const cachedAt = Number(hit?.headers.get('x-nw-cached-at') ?? 0);
    if (!cachedAt || Date.now() - cachedAt > DATA_TTL_MS) await cache.delete(key);
  }
  await trimCache(DATA_CACHE, MAX_DATA_ENTRIES);
}

function cacheableShell(url, response) {
  if (!response.ok) return false;
  const type = response.headers.get('content-type') ?? '';
  if (/\.(png|jpe?g|webp|gif|ico)$/i.test(url.pathname)) return type.startsWith('image/');
  if (/\.svg$/i.test(url.pathname)) return type.includes('svg') || type.startsWith('image/');
  if (/\.js$/i.test(url.pathname)) return type.includes('javascript') || type.includes('ecmascript');
  if (/\.css$/i.test(url.pathname)) return type.includes('css');
  if (/\.webmanifest$/i.test(url.pathname)) return type.includes('json') || type.includes('manifest');
  return true;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then(async (cache) => {
        await Promise.all(
          SHELL.map(async (path) => {
            try {
              const res = await fetch(path);
              if (cacheableShell(new URL(path, self.location.origin), res)) {
                await cache.put(path, res);
              }
            } catch {
              // shell asset unavailable; app still installs
            }
          }),
        );
      })
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== SHELL_CACHE && k !== DATA_CACHE).map((k) => caches.delete(k))),
      )
      .then(() => pruneData())
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (isDataRequest(url)) {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok) event.waitUntil(putData(request, res.clone()).catch(() => undefined));
          return res;
        })
        .catch(async () => (await matchData(request)) || Response.error()),
    );
    return;
  }

  if (url.origin === self.location.origin) {
    if (request.mode === 'navigate') {
      event.respondWith(
        fetch(request)
          .then((res) => {
            if (res.ok) {
              const copy = res.clone();
              event.waitUntil(
                caches.open(SHELL_CACHE).then((cache) => cache.put('/index.html', copy)),
              );
            }
            return res;
          })
          .catch(() => caches.match('/index.html')),
      );
      return;
    }
    event.respondWith(
      caches.match(request).then((hit) => {
        const network = fetch(request)
          .then((res) => {
            if (cacheableShell(url, res)) {
              const copy = res.clone();
              event.waitUntil(
                caches
                  .open(SHELL_CACHE)
                  .then((cache) => cache.put(request, copy))
                  .then(() => trimCache(SHELL_CACHE, MAX_SHELL_ENTRIES))
                  .catch(() => undefined),
              );
            }
            return res;
          })
          .catch(() => hit);
        return hit || network;
      }),
    );
  }
});
