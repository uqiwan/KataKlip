/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * KataKlip App-Shell Service Worker (Web Production Only)
 * - Cache-first for immutable hashed /assets/* bundles
 * - Network-first with cached shell fallback for HTML navigations
 * - Stale-while-revalidate for static icons, manifest, and Google Fonts
 * - Strict network-only bypass for /api/*, Gemini API, and Firebase/Auth endpoints
 */

const CACHE_NAME = 'kataklip-shell-v5';
const MAX_ASSET_CACHE_ENTRIES = 60;
const SHELL_PRECACHE_URLS = [
  '/',
  '/manifest.json',
  '/favicon.png',
  '/icon-192.png',
  '/apple-touch-icon.png',
];

function isBypassHost(hostname) {
  return (
    hostname === 'generativelanguage.googleapis.com' ||
    (hostname.endsWith('.googleapis.com') && hostname !== 'fonts.googleapis.com') ||
    hostname.endsWith('.firebaseapp.com') ||
    hostname.endsWith('.firebaseio.com')
  );
}

async function pruneAssetCache(cache) {
  try {
    const keys = await cache.keys();
    const assetKeys = keys.filter((req) => {
      try {
        return new URL(req.url).pathname.startsWith('/assets/');
      } catch {
        return false;
      }
    });
    if (assetKeys.length <= MAX_ASSET_CACHE_ENTRIES) return;
    const overflow = assetKeys.length - MAX_ASSET_CACHE_ENTRIES;
    await Promise.allSettled(assetKeys.slice(0, overflow).map((req) => cache.delete(req)));
  } catch {
    // ignore cache pruning failures
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.allSettled(
          SHELL_PRECACHE_URLS.map((url) =>
            fetch(new Request(url, { cache: 'reload' })).then((res) => {
              if (res && res.ok) {
                return cache.put(url, res);
              }
            })
          )
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) =>
                (key.startsWith('gagaswara-shell-') || key.startsWith('kataklip-shell-')) &&
                key !== CACHE_NAME
            )
            .map((oldKey) => caches.delete(oldKey))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  if (request.headers.has('range')) return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  const isSameOrigin = url.origin === self.location.origin;
  const isGoogleFonts =
    url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';

  // Never cache dynamic backend endpoints, Gemini API, Firebase, or third-party scripts
  if (isSameOrigin && (url.pathname.startsWith('/api/') || url.pathname === '/sw.js')) {
    return;
  }
  if (!isSameOrigin && !isGoogleFonts) {
    return;
  }
  if (isBypassHost(url.hostname)) {
    return;
  }

  // HTML document navigation: network-first so new deployments appear immediately
  if (request.mode === 'navigate' && isSameOrigin) {
    event.respondWith(
      fetch(request)
        .then((networkRes) => {
          if (networkRes && networkRes.ok && networkRes.status === 200) {
            const copy = networkRes.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('/', copy)).catch(() => {});
          }
          return networkRes;
        })
        .catch(() => caches.match('/').then((cached) => cached || Response.error()))
    );
    return;
  }

  // Immutable hashed Vite bundles: cache-first for instant startup
  if (isSameOrigin && url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((networkRes) => {
          const contentType = (networkRes.headers.get('content-type') || '').toLowerCase();
          const isValidAssetResponse =
            networkRes &&
            networkRes.ok &&
            networkRes.status === 200 &&
            !contentType.includes('text/html');
          if (isValidAssetResponse) {
            const copy = networkRes.clone();
            caches
              .open(CACHE_NAME)
              .then((cache) => cache.put(request, copy).then(() => pruneAssetCache(cache)))
              .catch(() => {});
          }
          return networkRes;
        });
      })
    );
    return;
  }

  // Static app icons, manifest, and Google Fonts: stale-while-revalidate
  event.respondWith(
    caches.match(request).then((cached) => {
      const fetchPromise = fetch(request)
        .then((networkRes) => {
          if (networkRes && (networkRes.ok || networkRes.type === 'opaque')) {
            const copy = networkRes.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return networkRes;
        })
        .catch(() => cached || Response.error());

      return cached || fetchPromise;
    })
  );
});
