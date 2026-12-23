/* SILVEN TRADING — Progressive Web App Service Worker
 * Security policy:
 *  - NEVER cache /api/* routes, authenticated requests, Authorization headers,
 *    credentials, or any private investor/financial data.
 *  - Only cache public static app-shell assets (icons, manifest, versioned JS/CSS).
 *  - Supports controlled version updates via SKIP_WAITING message.
 */

const CACHE_VERSION = 'silven-shell-v2.0.0';
const SHELL_ASSETS = [
  '/manifest.webmanifest',
  '/icons/favicon.svg',
  '/icons/favicon-32.png',
  '/icons/apple-touch-icon.png',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-192.png',
  '/icons/icon-maskable-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION).then((cache) => cache.addAll(SHELL_ASSETS))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('silven-shell-') && key !== CACHE_VERSION)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

function isForbiddenToCache(request, url) {
  if (request.method !== 'GET') return true;
  if (url.origin !== self.location.origin) return true;
  if (url.pathname.startsWith('/api/')) return true;
  if (url.pathname.startsWith('/.netlify/functions/')) return true;
  if (request.headers.has('Authorization')) return true;
  return false;
}

function isCacheableStaticAsset(pathname) {
  if (pathname.startsWith('/assets/')) return true;
  if (pathname.startsWith('/icons/')) return true;
  if (pathname === '/manifest.webmanifest') return true;
  return false;
}

function hasPrivateCacheHeader(response) {
  const cc = (response.headers.get('Cache-Control') || '').toLowerCase();
  return cc.includes('no-store') || cc.includes('private');
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Strict security bypass: API calls, auth requests, and mutations always go straight to network
  if (isForbiddenToCache(request, url)) {
    return;
  }

  // Navigation requests: Network-first, never serve stale financial data; fallback to app shell offline
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok && !hasPrivateCacheHeader(response)) {
            const copy = response.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put('/', copy)).catch(() => {});
          }
          return response;
        })
        .catch(async () => {
          const cached = await caches.match('/');
          if (cached) return cached;
          return new Response(
            '<!doctype html><html lang="es-AR"><head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>SILVEN TRADING — Sin conexión</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0B1210;color:#F0F1EF;font-family:-apple-system,BlinkMacSystemFont,sans-serif;padding:24px;text-align:center}.card{max-width:360px;background:#131E1B;border:1px solid #2A3230;border-radius:20px;padding:24px}h1{font-size:18px;margin:0 0 8px}p{font-size:14px;color:#A5ADA9;margin:0 0 16px;line-height:1.5}button{background:#00C477;color:#002110;border:0;border-radius:999px;padding:10px 20px;font-weight:700;cursor:pointer}</style></head><body><div class="card"><h1>Sin conexión a internet</h1><p>Por seguridad, los saldos y datos financieros de SILVEN TRADING requieren conexión activa con el servidor.</p><button onclick="location.reload()">Reintentar</button></div></body></html>',
            { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
          );
        })
    );
    return;
  }

  // Static app-shell assets only: cache-first with background refresh
  if (isCacheableStaticAsset(url.pathname)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const networkFetch = fetch(request)
          .then((response) => {
            if (response.ok && !hasPrivateCacheHeader(response)) {
              const copy = response.clone();
              caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy)).catch(() => {});
            }
            return response;
          })
          .catch(() => cached);

        return cached || networkFetch;
      })
    );
  }
});
