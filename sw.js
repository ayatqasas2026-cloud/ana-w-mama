'use strict';

const CACHE_NAME = 'anawmama-static-v3';

const PRECACHE_URLS = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './apple-touch-icon.png'
];

const OFFLINE_HTML = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <meta name="theme-color" content="#FFFFFF" />
  <title>Ana w Mama | أنا وماما — غير متصل</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      background-color: #F7F7F7;
      color: #1F242E;
      font-family: system-ui, -apple-system, "Segoe UI", Tahoma, Arial, sans-serif;
      text-align: center;
      padding: 24px;
    }
    .card {
      max-width: 420px;
      width: 100%;
      padding: 36px 28px;
      background-color: #FFFFFF;
      border: 1px solid #E5E7EB;
      border-top: 4px solid #F68B1E;
      border-radius: 16px;
      box-shadow: 0 8px 24px rgba(31, 36, 46, 0.06);
    }
    h1 {
      margin: 0 0 12px;
      font-size: 22px;
      font-weight: 700;
      color: #1F242E;
    }
    p {
      margin: 0 0 24px;
      font-size: 15px;
      line-height: 1.7;
      color: #595959;
    }
    button {
      width: 100%;
      background-color: #C45000;
      color: #FFFFFF;
      border: none;
      border-radius: 10px;
      padding: 13px 24px;
      font-size: 15px;
      font-weight: 700;
      cursor: pointer;
    }
    button:hover { background-color: #A94400; }
    button:focus-visible { outline: 3px solid #F68B1E; outline-offset: 2px; }
  </style>
</head>
<body>
  <main class="card">
    <h1>Ana w Mama | أنا وماما</h1>
    <p>لا يوجد اتصال بالإنترنت حالياً</p>
    <button type="button" onclick="location.reload()">إعادة المحاولة</button>
  </main>
</body>
</html>`;

function getExpectedKind_(urlOrPath) {
  const clean = String(urlOrPath || '').toLowerCase().split('?')[0].split('#')[0];
  if (clean.endsWith('.png')) {
    return 'image';
  }
  if (clean.endsWith('manifest.json')) {
    return 'json';
  }
  return 'html';
}

function isCacheableResponse_(response, expectedKind) {
  if (
    !response ||
    !response.ok ||
    response.status !== 200 ||
    response.type !== 'basic' ||
    response.redirected
  ) {
    return false;
  }

  const cacheControl = (response.headers.get('Cache-Control') || '').toLowerCase();
  if (cacheControl.includes('no-store')) {
    return false;
  }

  const contentType = (response.headers.get('Content-Type') || '').toLowerCase();
  if (expectedKind === 'html') {
    return contentType.includes('text/html');
  }
  if (expectedKind === 'json') {
    return contentType.includes('json') || contentType.includes('manifest');
  }
  if (expectedKind === 'image') {
    return contentType.startsWith('image/');
  }

  return false;
}

async function buildSafeNavigationResponse_(res, fallbackType) {
  const body = await res.text();
  const contentType =
    fallbackType === 'json'
      ? 'application/manifest+json; charset=utf-8'
      : 'text/html; charset=utf-8';

  const headers = new Headers();
  headers.set('Content-Type', contentType);

  return new Response(body, {
    status: res.status,
    statusText: res.statusText,
    headers
  });
}

function createOfflineResponse_() {
  return new Response(OFFLINE_HTML, {
    status: 503,
    statusText: 'Service Unavailable',
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store'
    }
  });
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      try {
        const cache = await caches.open(CACHE_NAME);
        await Promise.allSettled(
          PRECACHE_URLS.map(async (url) => {
            try {
              const req = new Request(url, {
                cache: 'reload',
                credentials: 'same-origin'
              });
              const res = await fetch(req);
              if (isCacheableResponse_(res, getExpectedKind_(url))) {
                await cache.put(url, res);
              }
            } catch (_err) {
              // Ignore individual precache failures so install never aborts
            }
          })
        );
      } catch (_err) {
        // Ignore cache open failures during install
      }
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      try {
        const keys = await caches.keys();
        await Promise.all(
          keys
            .filter((k) => k !== CACHE_NAME)
            .map((k) => caches.delete(k))
        );
      } catch (_err) {
        // Ignore cache cleanup errors during activate
      }
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;

  if (request.method !== 'GET') {
    return;
  }

  let url;
  try {
    url = new URL(request.url);
  } catch (_err) {
    return;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return;
  }

  if (url.origin !== self.location.origin) {
    return;
  }

  const scopeHref = self.registration && self.registration.scope
    ? self.registration.scope
    : self.location.origin + '/';

  if (!url.href.startsWith(scopeHref)) {
    return;
  }

  if (
    /admin\.html/i.test(url.pathname) ||
    /robots\.txt/i.test(url.pathname) ||
    /\/sw\.js$/i.test(url.pathname) ||
    url.searchParams.has('action')
  ) {
    return;
  }

  if (
    request.headers.has('Range') ||
    (request.cache === 'only-if-cached' && request.mode !== 'same-origin')
  ) {
    return;
  }

  let scopeUrl;
  try {
    scopeUrl = new URL(scopeHref);
  } catch (_err) {
    return;
  }

  const isNavigationOrIndex =
    request.mode === 'navigate' ||
    url.pathname === scopeUrl.pathname ||
    /\/index\.html$/i.test(url.pathname);

  if (isNavigationOrIndex) {
    event.respondWith(
      (async () => {
        try {
          const res = await fetch(request.url, {
            method: 'GET',
            credentials: 'same-origin',
            cache: 'no-store',
            redirect: 'follow'
          });

          if (res.redirected === true && res.ok && res.status === 200) {
            return await buildSafeNavigationResponse_(res, 'html');
          }

          if (res.status === 200 && isCacheableResponse_(res, 'html')) {
            try {
              const cache = await caches.open(CACHE_NAME);
              await cache.put('./index.html', res.clone());
            } catch (_cacheErr) {
              // Ignore cache storage write errors
            }
          }

          return res;
        } catch (_err) {
          try {
            const cache = await caches.open(CACHE_NAME);
            const cached =
              (await cache.match('./index.html')) ||
              (await cache.match('./'));
            if (cached) {
              return cached;
            }
          } catch (_cacheErr) {
            // Fall through to Arabic offline page
          }
          return createOfflineResponse_();
        }
      })()
    );
    return;
  }

  if (/\/manifest\.json$/i.test(url.pathname)) {
    event.respondWith(
      (async () => {
        try {
          const res = await fetch(request.url, {
            method: 'GET',
            credentials: 'same-origin',
            cache: 'no-store',
            redirect: 'follow'
          });

          if (res.redirected === true && res.ok && res.status === 200) {
            return await buildSafeNavigationResponse_(res, 'json');
          }

          if (res.status === 200 && isCacheableResponse_(res, 'json')) {
            try {
              const cache = await caches.open(CACHE_NAME);
              await cache.put('./manifest.json', res.clone());
            } catch (_cacheErr) {
              // Ignore cache storage write errors
            }
          }

          return res;
        } catch (_err) {
          try {
            const cache = await caches.open(CACHE_NAME);
            const cached =
              (await cache.match('./manifest.json')) ||
              (await cache.match(request));
            if (cached) {
              return cached;
            }
          } catch (_cacheErr) {
            // Fall through to 503 response
          }
          return new Response('Offline', {
            status: 503,
            statusText: 'Service Unavailable',
            headers: { 'Content-Type': 'text/plain; charset=utf-8' }
          });
        }
      })()
    );
    return;
  }

  if (/\.png$/i.test(url.pathname)) {
    const revalidatePromise = (async () => {
      try {
        const res = await fetch(request);
        if (isCacheableResponse_(res, 'image')) {
          const cache = await caches.open(CACHE_NAME);
          await cache.put(request, res.clone());
        }
        return res;
      } catch (_err) {
        return null;
      }
    })();

    event.waitUntil(revalidatePromise);

    event.respondWith(
      (async () => {
        try {
          const cache = await caches.open(CACHE_NAME);
          const cached = await cache.match(request);
          if (cached) {
            return cached;
          }
        } catch (_cacheErr) {
          // Fall through to network promise
        }

        try {
          const res = await revalidatePromise;
          if (res) {
            return res;
          }
        } catch (_netErr) {
          // Fall through to 503 Offline response
        }

        return new Response('Offline', {
          status: 503,
          statusText: 'Service Unavailable',
          headers: { 'Content-Type': 'text/plain; charset=utf-8' }
        });
      })()
    );
  }
});
