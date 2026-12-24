const CACHE_NAME = 'mana-maps-pwa-v107';
const PRECACHE_URLS = [
  '/',
  '/map/',
  '/map/index.html',
  '/js/pwa.js?v=1790832006',
  'https://fonts.googleapis.com/css2?family=DM+Sans:wght@300;400;500;600;700;900&family=DM+Mono:wght@400;500&display=swap',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
  'https://unpkg.com/leaflet-draw@1.0.4/dist/leaflet.draw.css',
  'https://unpkg.com/maplibre-gl@5/dist/maplibre-gl.css',
  '/css/main.css?v=20261223',
  '/css/editor-dark.css',
  '/css/home-dark.css',
  '/css/public-theme.css',
  '/css/tutorial.css?v=1',
  '/basemaps/mana-positron.json?v=1776927833',
  '/basemaps/mana-graphite-dark.json?v=1794000000',
  '/basemaps/mana-openfreemap-alt.json?v=1776927833',
  '/css/auth-gallery.css',
  '/css/site-footer.css',
  '/css/site-navbar.css',
  'https://unpkg.com/shpjs@4.0.4/dist/shp.js',
  'https://unpkg.com/jszip@3.10.1/dist/jszip.min.js',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',
  'https://unpkg.com/leaflet-draw@1.0.4/dist/leaflet.draw.js',
  'https://unpkg.com/maplibre-gl@5/dist/maplibre-gl.js',
  'https://unpkg.com/@maplibre/maplibre-gl-leaflet@0.1.3/leaflet-maplibre-gl.js',
  '/js/firebase-config.local.js',
  '/js/firebase.js',
  '/js/i18n.js?v=20261204c',
  '/js/basemap-config.js?v=1794000000',
  '/js/markers.js?v=20261215',
  '/js/modal.js?v=1776927826',
  '/js/map-core.js?v=20261206',
  '/js/ui-tooltip.js?v=20261202',
  '/js/layer-rename.js?v=20261204',
  '/js/layer-create.js?v=20261204',
  '/js/map-preview.js?v=1791708010',
  '/js/vector-renderer.js?v=1791708010',
  '/js/stats.js?v=1776927826',
  '/js/wave-effect.js?v=20261218',
  '/js/globe.js?v=20261218',
  '/js/globe-hand-variants.js?v=2',
  '/js/globe-hand-3d.js?v=24',
  '/assets/hand.glb',
  '/js/globe-hand.js?v=16',
  'https://unpkg.com/three@0.128.0/build/three.min.js',
  '/js/tools.js?v=20261218',
  '/js/context-menu.js?v=20261218',
  '/js/import-export.js?v=20261204',
  '/js/chat.js?v=1776927827',
  '/js/undo-redo.js?v=1776927827',
  '/js/persistence.js?v=1792740000',
  '/js/gallery.js?v=1776927826',
  '/js/gallery-layers.js?v=20261125',
  '/js/ogc-loader.js?v=1776927826',
  '/js/responsive.js?v=20261223',
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js',
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth-compat.js',
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore-compat.js',
  '/js/auth.js?v=1776927826',
  '/js/user-maps.js?v=1776927826',
  '/js/tracking.js?v=20261202',
  '/js/collab.js?v=1776927826',
  '/js/plans.js?v=1776927826',
  '/js/upsell.js?v=1776927826',
  '/js/categorize.js?v=20261206',
  '/js/shortcuts.js?v=1776927826',
  '/js/tutorial.js?v=1'
];

const PRECACHE_KEYS = new Set(PRECACHE_URLS.map((url) => new URL(url, self.location.origin).href));

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => Promise.allSettled(PRECACHE_URLS.map((url) => {
        const absoluteUrl = new URL(url, self.location.origin);
        const request = new Request(absoluteUrl.href, {
          cache: 'reload',
          mode: absoluteUrl.origin === self.location.origin ? 'same-origin' : 'no-cors'
        });

        return fetch(request).then((response) => {
          if (!response || (!response.ok && response.type !== 'opaque')) {
            throw new Error(`Unable to precache ${absoluteUrl.href}`);
          }

          return cache.put(absoluteUrl.href, response);
        });
      })))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((cacheNames) => Promise.all(cacheNames
        .filter((cacheName) => cacheName !== CACHE_NAME)
        .map((cacheName) => caches.delete(cacheName))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') {
    return;
  }

  const requestUrl = new URL(event.request.url);
  const isNavigation = event.request.mode === 'navigate';
  const isPrecached = PRECACHE_KEYS.has(requestUrl.href);

  // Same-origin scripts/styles are never served cache-first: a stale copy (e.g.
  // when an asset changes but its ?v= cache-buster is not bumped) would strand
  // users on old code forever. Stale-while-revalidate serves the cached file but
  // refreshes it in the background so the next load always gets the update.
  if (isScriptOrStyle(requestUrl)) {
    event.respondWith(staleWhileRevalidate(event.request));
    return;
  }

  // Navigations are network-first so a fresh build is picked up on the next
  // load (falling back to cache offline). Serving precached HTML cache-first
  // would otherwise pin an old document that references old ?v= assets.
  if (isNavigation) {
    event.respondWith(networkFirst(event.request, true));
    return;
  }

  if (isPrecached) {
    event.respondWith(cacheFirst(event.request));
    return;
  }

  event.respondWith(networkFirst(event.request, isNavigation));
});

function isScriptOrStyle(url) {
  return url.origin === self.location.origin && /\.(?:js|css)$/.test(url.pathname);
}

function staleWhileRevalidate(request) {
  return caches.open(CACHE_NAME).then((cache) =>
    cache.match(request).then((cachedResponse) => {
      const networkResponse = fetch(request)
        .then((response) => {
          if (response && (response.ok || response.type === 'opaque')) {
            cache.put(request, response.clone());
          }
          return response;
        })
        .catch(() => cachedResponse);
      return cachedResponse || networkResponse;
    }));
}

function cacheFirst(request) {
  return caches.match(request.url)
    .then((cachedResponse) => cachedResponse || fetch(request));
}

function networkFirst(request, isNavigation) {
  // Bypass the HTTP cache for navigations so a fresh HTML build is never
  // hidden by a stale document cached by the browser.
  const fetchRequest = isNavigation ? new Request(request, { cache: 'no-store' }) : request;
  return caches.open(CACHE_NAME).then((cache) => fetch(fetchRequest)
    .then((response) => {
      if (response && (response.ok || response.type === 'opaque')) {
        cache.put(request, response.clone());
      }

      return response;
    })
    .catch(() => caches.match(request)
      .then((cachedResponse) => cachedResponse || (isNavigation && caches.match('/map/index.html')))
      .then((response) => response || Response.error())));
}
