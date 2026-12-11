// Morsel service worker — offline app-shell caching.
//
// Must be hosted as a real file in the same folder as index.html (never
// loaded via a blob: URL). A blob-URL worker caused a corrupted-render bug
// in the iOS home-screen app in an earlier version.
//
// Strategy:
//  - The app itself (index.html, js/, css/): network first, so you always
//    get the latest version online; falls back to the cache offline. Each
//    successful online load refreshes the cache. Scripts and styles are
//    revalidated with the server so they never lag behind the HTML.
//  - Icons, manifest, fonts and the ZXing barcode library: cache first,
//    refreshed in the background. These are precached on install, so the
//    scanner also works offline on a fresh install.
//  - Everything else (Supabase, Open Food Facts, USDA, Gemini) is left
//    alone: those need a live response and must never be cached.
//
// Bump CACHE_NAME only when this file's caching behaviour changes.

var CACHE_NAME = 'morsel-shell-v3';
var SHELL_URL  = './index.html';
var ZXING_URL  = 'https://cdn.jsdelivr.net/npm/@zxing/library@0.20.0/umd/index.min.js';
var APP_FILES  = [
  './css/app.css',
  './js/boot.js', './js/config.js', './js/core.js', './js/today.js', './js/calculators.js',
  './js/scanner.js', './js/barcode-lookup.js', './js/scan-form.js', './js/sync.js', './js/ui.js',
  './js/library.js', './js/ai.js', './js/meal-plan.js', './js/library-actions.js', './js/app.js'
];
var PRECACHE   = APP_FILES.concat([
  SHELL_URL,
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png'
]);

self.addEventListener('install', function(event) {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(function(cache) {
      // Each file on its own: one missing file must not abort the install.
      var local = PRECACHE.map(function(url) {
        return cache.add(new Request(url, { cache: 'no-cache' })).catch(function() {});
      });
      var zxing = fetch(ZXING_URL, { mode: 'no-cors' }).then(function(res) {
        return cache.put(ZXING_URL, res);
      }).catch(function() {});
      return Promise.all(local.concat([zxing]));
    })
  );
});

self.addEventListener('activate', function(event) {
  event.waitUntil(
    caches.keys().then(function(keys) {
      // Only Morsel's own old caches (and NutriScan's). Other apps on the
      // same site, such as Qorvexa, keep theirs.
      return Promise.all(keys.map(function(key) {
        if (key !== CACHE_NAME && /^(morsel|nutriscan)-/.test(key)) return caches.delete(key);
      }));
    }).then(function() {
      return self.clients.claim();
    })
  );
});

function isAppCode(url) {
  return url.origin === self.location.origin && /\/(js|css)\/[^/]+\.(js|css)$/.test(url.pathname);
}

function isStaticAsset(url) {
  if (url.origin === self.location.origin) {
    return /\/icons\/|\.webmanifest$/.test(url.pathname);
  }
  return url.hostname === 'fonts.googleapis.com' ||
         url.hostname === 'fonts.gstatic.com' ||
         url.href === ZXING_URL;
}

self.addEventListener('fetch', function(event) {
  var req = event.request;
  if (req.method !== 'GET') return;

  // App shell — network first, cache fallback
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).then(function(res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE_NAME).then(function(cache) { cache.put(SHELL_URL, copy); });
        }
        return res;
      }).catch(function() {
        return caches.match(SHELL_URL).then(function(cached) {
          return cached || caches.match(req);
        });
      })
    );
    return;
  }

  var url = new URL(req.url);

  // App code — network first (revalidated), cache fallback
  if (isAppCode(url)) {
    event.respondWith(
      fetch(req, { cache: 'no-cache' }).then(function(res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE_NAME).then(function(cache) { cache.put(req, copy); });
        }
        return res;
      }).catch(function() {
        return caches.match(req, { ignoreSearch: true });
      })
    );
    return;
  }

  // Static assets — cache first, refresh in the background
  if (isStaticAsset(url)) {
    event.respondWith(
      caches.match(req, { ignoreVary: true }).then(function(cached) {
        var network = fetch(req).then(function(res) {
          if (res && (res.ok || res.type === 'opaque')) {
            var copy = res.clone();
            caches.open(CACHE_NAME).then(function(cache) { cache.put(req, copy); });
          }
          return res;
        }).catch(function() { return cached; });
        if (cached) {
          event.waitUntil(network.catch(function() {}));
          return cached;
        }
        return network;
      })
    );
  }
});
