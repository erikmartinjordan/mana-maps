const { test, expect } = require('@playwright/test');
const { buildReport, markdownSkeleton, trafficKind } = require('../../scripts/tools/monthly-report-metrics');

// Regresión de la prioridad 1 de la directiva 2026-12: el +124,9 % de
// noviembre era casi todo «directo», así que el informe no puede seguir
// contando cada sessionstart como lector. tracking.js añade un bloque `ua`
// derivado (webdriver/headless/navegador/móvil, sin user-agent completo) y
// enriquece `location` con ASN, organización y flags de ipwho.is. El generador
// del informe clasifica cada sesión y publica `traffic_quality` + `shares`.

const IPWHO = {
  success: true,
  country: 'Spain',
  city: 'Barcelona',
  latitude: 41.3874,
  longitude: 2.1686,
  connection: { asn: 16509, org: 'Amazon.com, Inc.', isp: 'Amazon', domain: 'amazon.com' },
  security: { anonymous: false, proxy: false, vpn: false, tor: false, hosting: true },
};

function decodeField(v) {
  if (!v) return undefined;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('mapValue' in v) {
    const out = {};
    for (const [k, value] of Object.entries(v.mapValue.fields || {})) out[k] = decodeField(value);
    return out;
  }
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(decodeField);
  return undefined;
}

function decodeEvent(post) {
  const out = {};
  for (const [k, v] of Object.entries(post.fields || {})) out[k] = decodeField(v);
  return out;
}

async function bootTracking(page, { queue = [] } = {}) {
  const written = [];
  await page.route(/^https:\/\/ipwho\.is\/?/, (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(IPWHO),
  }));
  await page.route(/^https:\/\/firestore\.googleapis\.com\//, async (route) => {
    if (route.request().method() === 'POST') written.push(route.request().postDataJSON());
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{"name":"projects/x/databases/(default)/documents/events/1"}' });
  });
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });
  await page.evaluate((q) => {
    localStorage.removeItem('mana-notrack');
    window.__manaTrackQueue = q;
    // Sin SDK de Firebase en /404.html: se usa el fallback REST, que es lo que
    // interesa capturar para ver el payload real.
    window.MANA_FIREBASE_ENV = 'pro';
    window.MANA_FIREBASE_CONFIGS = { pro: { projectId: 'demo', apiKey: 'test-key' } };
  }, queue);
  await page.addScriptTag({ url: '/js/tracking.js' });
  return { written: () => written.map(decodeEvent) };
}

test('sessionstart sends derived user-agent signals and network classification', async ({ page }) => {
  const { written } = await bootTracking(page);
  await expect.poll(() => written().some((e) => e.name === 'sessionstart')).toBe(true);
  const session = written().find((e) => e.name === 'sessionstart');
  expect(session.params.path).toBe('/404.html');
  // Playwright usa Chromium headless: webdriver y el UA de automatización se
  // detectan, pero no se guarda el user-agent completo.
  expect(session.params.ua).toEqual({ webdriver: true, headless: true, mobile: false, browser: 'Chrome' });
  expect(JSON.stringify(session.params.ua)).not.toContain('Mozilla');
  expect(session.params.location).toMatchObject({
    country: 'Spain',
    city: 'Barcelona',
    asn: 16509,
    org: 'Amazon.com, Inc.',
    hosting: true,
  });
  expect(trafficKind({ name: 'sessionstart', params: session.params })).toBe('automated');
});

test('events fired before tracking.js loads are queued and flushed', async ({ page }) => {
  const { written } = await bootTracking(page, {
    queue: [{ name: 'share', params: { source: 'gallery_card' } }],
  });
  await expect.poll(() => written().some((e) => e.name === 'share')).toBe(true);
  const share = written().find((e) => e.name === 'share');
  expect(share.params.source).toBe('gallery_card');
});

test('monthly report separates human, datacenter, automated and unclassified traffic', () => {
  const at = (day, hour) => new Date(Date.UTC(2026, 11, day, hour, 0, 0)).toISOString();
  const loc = (asn, org, extra = {}) => ({ asn, org, country: 'Spain', city: 'Barcelona', ...extra });
  const ua = (extra = {}) => ({ webdriver: false, headless: false, mobile: false, browser: 'Chrome', ...extra });
  const session = (day, params) => ({ name: 'sessionstart', timestamp: at(day, 9), params });
  const events = [];

  for (let i = 0; i < 4; i++) {
    events.push(session(2 + i, { referrer: 'https://www.google.com/', path: '/gallery/' + i, location: loc(3352, 'Telefonica'), ua: ua() }));
  }
  for (let i = 0; i < 3; i++) {
    events.push(session(6 + i, { referrer: '', path: '/', location: loc(3352, 'Telefonica'), ua: ua() }));
  }
  for (let i = 0; i < 2; i++) {
    events.push(session(9 + i, { referrer: '', path: '/gallery/', location: loc(16509, 'Amazon.com, Inc.', { hosting: true }), ua: ua() }));
  }
  events.push(session(11, { referrer: '', path: '/api', ua: ua({ headless: true }) }));
  // Evento antiguo sin ASN ni UA: no se puede clasificar, pero tampoco se
  // cuenta como humano verificado.
  events.push(session(12, { referrer: '', path: '/news/' }));
  events.push({ name: 'share', timestamp: at(13, 10), params: { source: 'gallery_card' } });
  events.push({ name: 'share', timestamp: at(14, 10), params: { source: 'static_map', network: 'copy_link' } });

  const previous = [
    { name: 'sessionstart', timestamp: new Date(Date.UTC(2026, 10, 10, 9, 0, 0)).toISOString(), params: { referrer: '', path: '/', location: loc(3352, 'Telefonica'), ua: ua() } },
    { name: 'share', timestamp: new Date(Date.UTC(2026, 10, 11, 9, 0, 0)).toISOString(), params: { source: 'static_map' } },
  ];

  const report = buildReport('2026-12', [...events, ...previous], []);

  expect(report.sessions.external).toBe(11);
  expect(report.traffic_quality).toMatchObject({
    automated: 1,
    datacenter: 2,
    suspect: 3,
    suspect_pct: 27.3,
    human_verified: 7,
    human_estimated: 8,
    unclassified: 1,
  });
  expect(report.sessions.human_estimated).toBe(8);
  expect(report.sessions.previous_human_estimated).toBe(1);
  expect(report.sessions.human_delta_pct).toBe(700);
  expect(report.traffic_quality.signals).toMatchObject({ with_asn: 9, with_ua: 10, with_hosting_flag: 2 });
  expect(report.traffic_quality.top_asns.find((r) => r.name === 'AS16509 Amazon.com, Inc.')).toEqual({ name: 'AS16509 Amazon.com, Inc.', count: 2 });

  // El directo se lee sobre tráfico humano: 4 de 8 sesiones atribuibles.
  expect(report.sources.human_direct_pct).toBe(50);
  expect(report.sources.human_search_pct).toBe(50);
  expect(report.sources.human_categories.find((c) => c.name === 'buscadores')).toMatchObject({ count: 4, pct: 50 });

  expect(report.shares).toMatchObject({ month: 2, previous_month: 1, all_time: 3 });
  expect(report.shares.this_month_by_source).toEqual([
    { name: 'gallery_card', count: 1 },
    { name: 'static_map', count: 1 },
  ]);
  expect(report.shares.previous_month_by_source).toEqual([{ name: 'static_map', count: 1 }]);
  // El desglose por red también viaja al JSON: copy_link y el share sin red.
  expect(report.shares.this_month_by_network).toEqual([
    { name: 'copy_link', count: 1 },
    { name: 'sin_dato', count: 1 },
  ]);
  expect(report.shares.previous_month_by_network).toEqual([{ name: 'sin_dato', count: 1 }]);

  // El esqueleto Markdown debe publicar ambos bloques para que el informe se
  // redacte sin volver a consultar Firestore.
  const md = markdownSkeleton(report);
  expect(md).toContain('| Sesiones humanas estimadas | 8 |');
  expect(md).toContain('## Calidad del tráfico');
  expect(md).toContain('| Centro de datos / proxy | 2 |');
  expect(md).toContain('Directo sobre tráfico humano: 50%');
  expect(md).toContain('## Compartir');
  expect(md).toContain('| Fuente | Este mes | Mes anterior |');
  expect(md).toContain('| static_map | 1 | 1 |');
  expect(md).toContain('| Red | Este mes | Mes anterior |');
  expect(md).toContain('| copy_link | 1 | 0 |');
});

test('trafficKind ignores consumer ISPs and flags hosting/VPN networks', () => {
  const base = { name: 'sessionstart' };
  expect(trafficKind({ ...base, params: { location: { asn: 3352, org: 'Telefonica de Espana' }, ua: { browser: 'Safari' } } })).toBe('human');
  expect(trafficKind({ ...base, params: { location: { asn: 24940, org: 'Hetzner Online GmbH' } } })).toBe('datacenter');
  expect(trafficKind({ ...base, params: { location: { asn: 9001, org: 'Cliente', vpn: true } } })).toBe('datacenter');
  expect(trafficKind({ ...base, params: { location: { asn: 9002, org: 'Cliente' }, ua: { webdriver: true } } })).toBe('automated');
  expect(trafficKind({ ...base, params: {} })).toBe('unclassified');
});

// ── Auditoría de mapview y share (prioridad 1 de la directiva 2026-12) ──
// `mapview` debe indicar su origen (ficha, landing, embed de News o editor) y
// `share` debe llegar a Analytics con el payload y la cola de tracking.js.

const EXTERNAL_CDN = /^https?:\/\/(unpkg\.com|www\.gstatic\.com|fonts\.googleapis\.com|fonts\.gstatic\.com|firestore\.googleapis\.com|www\.googleapis\.com)/;

function parseFirestoreFields(fields) {
  const out = {};
  for (const [k, v] of Object.entries(fields || {})) {
    if ('stringValue' in v) out[k] = v.stringValue;
    else if ('integerValue' in v) out[k] = Number(v.integerValue);
    else if ('doubleValue' in v) out[k] = v.doubleValue;
    else if ('booleanValue' in v) out[k] = v.booleanValue;
    else if ('mapValue' in v) out[k] = parseFirestoreFields(v.mapValue.fields);
    else if ('nullValue' in v) out[k] = null;
  }
  return out;
}

test('monthly report publishes mapview by origin with fallback for legacy events', () => {
  const at = (day) => new Date(Date.UTC(2026, 11, day, 10, 0, 0)).toISOString();
  const prevAt = new Date(Date.UTC(2026, 10, 10, 10, 0, 0)).toISOString();
  const events = [
    { name: 'mapview', timestamp: at(1), params: { slug: 'a', source: 'static_landing', placement: 'static_landing' } },
    { name: 'mapview', timestamp: at(2), params: { slug: 'b', source: 'gallery_slug', placement: 'gallery_slug' } },
    { name: 'mapview', timestamp: at(3), params: { slug: 'a', source: 'news_embed', placement: 'news_embed' } },
    { name: 'mapview', timestamp: at(4), params: { slug: 'c', source: 'editor', placement: 'editor' } },
    // Evento anterior a `placement`: cae a `source` sin perderse.
    { name: 'mapview', timestamp: at(5), params: { slug: 'b', source: 'gallery_slug' } },
    { name: 'mapview', timestamp: prevAt, params: { slug: 'a', source: 'static_landing' } },
  ];
  const report = buildReport('2026-12', events, []);
  expect(report.mapviews).toMatchObject({ month: 5, previous_month: 1, all_time: 6 });
  expect(report.mapviews.this_month_by_origin).toEqual([
    { name: 'gallery_slug', count: 2 },
    { name: 'editor', count: 1 },
    { name: 'news_embed', count: 1 },
    { name: 'static_landing', count: 1 },
  ]);
  expect(report.mapviews.previous_month_by_origin).toEqual([{ name: 'static_landing', count: 1 }]);
  expect(report.mapviews.this_month_by_slug.find((r) => r.name === 'a')).toEqual({ name: 'a', count: 2 });
  const md = markdownSkeleton(report);
  expect(md).toContain('## Vistas de mapa');
  expect(md).toContain('| news_embed | 1 | 0 |');
  expect(md).toContain('| static_landing | 1 | 1 |');
});

test('gallery ficha queues mapview and share and flushes them when tracking.js loads', async ({ page }) => {
  await page.route(EXTERNAL_CDN, (route) => route.abort());
  await page.route('**/js/firebase-config.local.js', (route) => route.fulfill({
    status: 404, contentType: 'text/javascript', body: '',
  }));

  const map = {
    slug: 'mapa-cola',
    title: 'Mapa cola',
    isPublished: true,
    shareMode: 'view',
    createdAtMs: 1000,
    featureCount: 1,
    geojsonText: JSON.stringify({
      type: 'FeatureCollection',
      features: [{
        type: 'Feature',
        properties: { _manaName: 'Punto', _manaColor: '#7fb3d5', Dato: 1 },
        geometry: { type: 'Point', coordinates: [0, 0] },
      }],
    }),
  };

  await page.addInitScript((m) => {
    window.__trackedEvents = [];
    window.MANA_FIREBASE_ENV = 'pro';
    window.MANA_FIREBASE_CONFIGS = {
      pro: { apiKey: 'test-key', authDomain: 'demo.firebaseapp.com', projectId: 'demo', appId: '1:1:web:demo' },
    };
    // Retén la inyección de tracking.js (window.load + requestIdleCallback)
    // para simular un «Compartir» anterior a su carga.
    window.__idleCallbacks = [];
    window.requestIdleCallback = (cb) => { window.__idleCallbacks.push(cb); return window.__idleCallbacks.length; };
    window.cancelIdleCallback = () => {};

    const docSnap = (data) => ({ id: data.slug, exists: true, data: () => data });
    const listSnap = { docs: [docSnap(m)], empty: false, forEach: (fn) => fn(docSnap(m)) };
    const query = {
      where: () => query,
      orderBy: () => query,
      limit: () => query,
      get: async () => listSnap,
      onSnapshot: (cb) => { if (typeof cb === 'function') cb(listSnap); return () => {}; },
    };
    const mapsCollection = {
      where: () => query,
      orderBy: () => query,
      limit: () => query,
      doc: (id) => ({ get: async () => (id === m.slug ? docSnap(m) : { exists: false, data: () => null }) }),
    };
    const eventsCollection = {
      add: async (doc) => { window.__trackedEvents.push(doc); return { id: 'evt-' + window.__trackedEvents.length }; },
    };
    const mockAuth = () => ({
      currentUser: null,
      onAuthStateChanged: (cb) => { if (typeof cb === 'function') cb(null); return () => {}; },
      signInWithEmailAndPassword: async () => { throw new Error('mock-auth'); },
      createUserWithEmailAndPassword: async () => { throw new Error('mock-auth'); },
      signInAnonymously: async () => { throw new Error('mock-auth'); },
      signInWithPopup: async () => { throw new Error('mock-auth'); },
      signOut: async () => {},
    });
    mockAuth.GoogleAuthProvider = function GoogleAuthProvider() {};
    window.firebase = {
      apps: [{}],
      initializeApp: () => ({}),
      auth: mockAuth,
      firestore: () => ({
        collection: (name) => (name === 'events' ? eventsCollection : mapsCollection),
      }),
    };
    window.firebase.firestore.FieldValue = { serverTimestamp: () => 'SERVER_TS' };
  }, map);

  await page.goto('/gallery/?slug=mapa-cola', { waitUntil: 'domcontentloaded' });
  const shareBtn = page.locator('#slug-map-meta .slug-share-btn[data-url]');
  await expect(shareBtn).toBeVisible({ timeout: 20_000 });

  // Antes de tracking.js: los dos eventos deben quedar encolados. Esperamos a
  // que la página termine de cargar y el listener de `load` programe su idle.
  await page.waitForLoadState('load');
  await expect.poll(() => page.evaluate(() => window.__idleCallbacks.length)).toBeGreaterThan(0);
  expect(await page.evaluate(() => typeof window.trackEvent)).toBe('undefined');
  await shareBtn.click({ force: true });
  const queued = await page.evaluate(() => window.__manaTrackQueue || []);
  expect(queued.some((e) => e.name === 'mapview' && e.params.placement === 'gallery_slug')).toBe(true);
  expect(queued.some((e) => e.name === 'share' && e.params.source === 'gallery_slug')).toBe(true);

  // Al cargar tracking.js se vacían con el payload real.
  await page.evaluate(() => {
    const cbs = window.__idleCallbacks.splice(0);
    cbs.forEach((cb) => cb());
  });
  await expect.poll(() => page.evaluate(() => typeof window.trackEvent)).toBe('function');
  await expect.poll(() => page.evaluate(() => window.__trackedEvents.length)).toBeGreaterThanOrEqual(2);
  const events = await page.evaluate(() => window.__trackedEvents.map((e) => ({ name: e.name, params: e.params })));
  const mapview = events.find((e) => e.name === 'mapview');
  const share = events.find((e) => e.name === 'share');
  expect(mapview.params).toMatchObject({ slug: 'mapa-cola', source: 'gallery_slug', placement: 'gallery_slug' });
  expect(share.params).toMatchObject({ source: 'gallery_slug' });
});

test('static landing sends mapview with placement and share payload to Analytics', async ({ page }) => {
  const writes = [];
  await page.route('**/js/firebase-config.local.js', (route) => route.fulfill({
    status: 404, contentType: 'text/javascript', body: '',
  }));
  await page.addInitScript(() => {
    window.MANA_FIREBASE_CONFIGS = {
      pre: { apiKey: 'test-key', projectId: 'demo', authDomain: 'demo.firebaseapp.com', appId: '1:1:web:demo' },
    };
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
    window.__copied = null;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (text) => { window.__copied = text; } },
    });
  });
  await page.route('**/firestore.googleapis.com/**', async (route) => {
    const request = route.request();
    if (request.method() === 'POST') writes.push(request.postDataJSON());
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{"writeResults":[]}' });
  });
  await page.route('**/ipwho.is/**', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: '{"success":false}',
  }));

  await page.goto('/gallery/gdp-per-capita-world/');
  await page.waitForFunction(() => typeof window.trackEvent === 'function');

  // La landing emite mapview con su placement.
  await expect.poll(() => writes.length).toBeGreaterThan(0);
  const events = writes
    .map((w) => (w && w.fields ? { name: w.fields.name && w.fields.name.stringValue, params: parseFirestoreFields(w.fields.params && w.fields.params.mapValue && w.fields.params.mapValue.fields) } : null))
    .filter((e) => e && ['mapview', 'share'].includes(e.name));
  const mapview = events.find((e) => e.name === 'mapview');
  expect(mapview.params).toMatchObject({
    slug: 'gdp-per-capita-world',
    source: 'static_landing',
    placement: 'static_landing',
  });

  await page.click('[data-share-native]');
  await expect.poll(() => writes.some((w) => JSON.stringify(w).includes('"share"'))).toBe(true);
  const share = writes
    .map((w) => (w && w.fields ? { name: w.fields.name && w.fields.name.stringValue, params: parseFirestoreFields(w.fields.params && w.fields.params.mapValue && w.fields.params.mapValue.fields) } : null))
    .filter((e) => e && e.name === 'share')
    .pop();
  expect(share.params).toMatchObject({ network: 'copy_link', source: 'static_map' });
});

test('persistence emits news_embed and editor mapview placements once per session', async ({ page }) => {
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });
  await page.addScriptTag({ url: '/js/persistence.js' });
  const result = await page.evaluate(() => {
    sessionStorage.clear();
    window.__events = [];
    window.trackEvent = (name, params) => window.__events.push({ name, params });
    if (typeof window.trackMapViewPlacement !== 'function') return { missing: true };
    window.trackMapViewPlacement('mapa-embed', 'news_embed');
    // Misma sesión y mismo mapa: el segundo origen no duplica la vista.
    window.trackMapViewPlacement('mapa-embed', 'editor');
    window.trackMapViewPlacement('mapa-editor', 'editor');
    // Sin emisor cargado, cae a la cola compartida de tracking.js.
    delete window.trackEvent;
    window.trackMapViewPlacement('mapa-cola', 'news_embed');
    return { events: window.__events, queue: window.__manaTrackQueue || [] };
  });
  expect(result.missing).toBeUndefined();
  expect(result.events).toEqual([
    { name: 'mapview', params: { slug: 'mapa-embed', source: 'news_embed', placement: 'news_embed' } },
    { name: 'mapview', params: { slug: 'mapa-editor', source: 'editor', placement: 'editor' } },
  ]);
  expect(result.queue).toEqual([
    { name: 'mapview', params: { slug: 'mapa-cola', source: 'news_embed', placement: 'news_embed' } },
  ]);
});
