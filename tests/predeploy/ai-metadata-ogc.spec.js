const { test, expect } = require('@playwright/test');

// Regresión de BACKLOG «AI-13 · Metadatos del mapa e import por URL/OGC»:
// fijar título/descripción/dataSource/dataDate desde el chat (comandos ES/EN y
// herramienta), guardarlos en el documento y exportarlos, e importar GeoJSON
// remoto y capas WMS/WFS/OGC visibles en el panel de capas.

const EXTERNAL = /^https?:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com|cdn\.jsdelivr\.net|api\.allorigins\.win)/;

const WMS_CAPS = `<?xml version="1.0" encoding="UTF-8"?>
<WMS_Capabilities version="1.3.0">
  <Service><Name>WMS</Name><Title>Demo</Title></Service>
  <Capability>
    <Layer>
      <Title>Root</Title>
      <Layer><Name>demo:parques</Name><Title>Parques</Title></Layer>
      <Layer><Name>demo:calles</Name><Title>Calles</Title></Layer>
    </Layer>
  </Capability>
</WMS_Capabilities>`;

const SAMPLE_GEOJSON = JSON.stringify({
  type: 'FeatureCollection',
  features: [
    { type: 'Feature', properties: { name: 'Pico Almanzor', altura: 2592 }, geometry: { type: 'Point', coordinates: [-5.0368, 40.2575] } },
    { type: 'Feature', properties: { name: 'Pico Veleta', altura: 3396 }, geometry: { type: 'Point', coordinates: [-3.3669, 37.0561] } },
  ],
});

async function bootChat(page) {
  await page.route(EXTERNAL, (route) => route.abort());
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => {
    const ids = {
      'chat-send': 'button',
      'chat-input': 'textarea',
      'chat-messages': 'div',
      'ai-status-badge': 'div',
      'project-name-input': 'input',
      'wms-layer-list': 'div',
      'ogc-url-input': 'input',
    };
    for (const id in ids) {
      if (!document.getElementById(id)) {
        const el = document.createElement(ids[id]);
        el.id = id;
        document.body.appendChild(el);
      }
    }
  });
  await page.addScriptTag({ url: '/js/i18n.js' });
  await page.evaluate(() => {
    LANG = 'es';
    window.drawColor = '#e8b86d';
    window.markerType = 'circle';
    window._manaGroupMeta = {};
    window.__saves = 0;
    window.__toasts = [];
    window.__alerts = [];
    window.__imported = [];
    window.__legendRenders = 0;
    window.__mapLayers = [];
    window.saveState = function () { window.__saves++; };
    window.showToast = function (msg) { window.__toasts.push(msg); };
    window.manaAlert = function (msg) { window.__alerts.push(msg); };
    window.renderLegend = function () { window.__legendRenders++; };
    window.loadGeoJSON = function (geo, name) {
      const layer = { name: name, features: geo.features || [] };
      window.__imported.push({ geo: geo, name: name });
      return layer;
    };
    window.map = {
      addLayer: function (layer) { window.__mapLayers.push(layer); return this; },
      removeLayer: function (layer) { window.__mapLayers = window.__mapLayers.filter((l) => l !== layer); return this; },
      hasLayer: function (layer) { return window.__mapLayers.indexOf(layer) !== -1; },
      setView: function () {},
      fitBounds: function () {},
      getCenter: function () { return { lat: 0, lng: 0 }; },
      getZoom: function () { return 5; },
      on: function () {}, off: function () {}, once: function () {},
    };
    window.L = {
      tileLayer: {
        wms: function (url, opts) {
          const layer = { url: url, options: opts, isWmsTile: true };
          layer.addTo = function (m) { m.addLayer(layer); return layer; };
          return layer;
        },
      },
    };
  });
  await page.addScriptTag({ url: '/js/ogc-loader.js' });
  await page.addScriptTag({ url: '/js/chat.js' });
}

test('AI-13: los metadatos se fijan por comandos ES/EN y por herramienta, y se exponen en info/contexto', async ({ page }) => {
  await bootChat(page);

  const r = await page.evaluate(async () => {
    const input = document.getElementById('project-name-input');
    const localTitle = parseLocalCommand('pon el título a «Mapa de incendios»');
    const localSource = await processRegex('añade la fuente EFFIS (2026)');
    const block = await processRegex('descripción: Datos satelitales de incendios\nfecha: 2026-08-31');
    const en = await processRegex('set the title to Wildfires 2026');
    const enSource = await processRegex('source: NASA FIRMS');
    const tool = await toolActions.set_map_metadata({
      description: 'Descripción de la herramienta',
      dataSource: 'Copernicus EFFIS',
      dataDate: '2026-09-01',
    });
    const missing = toolActions.set_map_metadata({});
    const info = toolActions.get_map_info();
    const summary = buildCompactMapContext();
    const tools = {};
    AI_TOOLS.forEach((item) => {
      if (item && item.function) tools[item.function.name] = Object.keys(item.function.parameters.properties);
    });
    return {
      localTitle,
      localSource,
      block,
      en,
      enSource,
      tool,
      missing,
      info,
      summary,
      tools,
      inputValue: input.value,
      store: Object.assign({}, window.MANA_MAP_META),
      saves: window.__saves,
      alerts: window.__alerts.slice(),
    };
  });

  expect(r.localTitle.ok).toBe(true);
  expect(r.localSource.ok).toBe(true);
  expect(r.block.ok).toBe(true);
  expect(r.en.ok).toBe(true);
  expect(r.enSource.ok).toBe(true);
  expect(r.tool.ok).toBe(true);
  expect(r.tool.metadata).toMatchObject({
    title: 'Wildfires 2026',
    description: 'Descripción de la herramienta',
    dataSource: 'Copernicus EFFIS',
    dataDate: '2026-09-01',
  });
  expect(r.inputValue).toBe('Wildfires 2026');
  expect(r.store).toMatchObject({
    description: 'Descripción de la herramienta',
    dataSource: 'Copernicus EFFIS',
    dataDate: '2026-09-01',
  });
  expect(r.missing.ok).toBe(false);
  expect(r.missing.chips[0].tone).toBe('error');
  expect(r.info.metadata).toMatchObject({
    title: 'Wildfires 2026',
    description: 'Descripción de la herramienta',
    dataSource: 'Copernicus EFFIS',
    dataDate: '2026-09-01',
  });
  expect(r.summary.title).toBe('Wildfires 2026');
  expect(r.summary.metadata).toMatchObject({
    description: 'Descripción de la herramienta',
    dataSource: 'Copernicus EFFIS',
    dataDate: '2026-09-01',
  });
  expect(r.tools.set_map_metadata).toEqual(expect.arrayContaining(['title', 'description', 'dataSource', 'dataDate']));
  expect(r.tools.add_ogc_layer).toEqual(expect.arrayContaining(['url', 'layers', 'type', 'name']));
  expect(r.saves).toBeGreaterThanOrEqual(5);
  expect(r.alerts).toEqual([]);
});

test('AI-13: una URL WMS/WFS desde el chat añade la capa y la muestra en el panel; una URL inválida explica el error', async ({ page }) => {
  await page.route('https://example.test/**', (route) => {
    const url = route.request().url();
    if (url.includes('GetCapabilities')) {
      return route.fulfill({ status: 200, contentType: 'text/xml', body: WMS_CAPS });
    }
    if (url.includes('/wfs') || url.includes('service=WFS')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: SAMPLE_GEOJSON });
    }
    if (url.includes('/geojson') || url.includes('datos.geojson')) {
      return route.fulfill({ status: 200, contentType: 'application/geo+json', body: SAMPLE_GEOJSON });
    }
    return route.fulfill({ status: 404, contentType: 'text/plain', body: 'not found' });
  });

  await bootChat(page);

  const r = await page.evaluate(async () => {
    const wmsCaps = await processRegex('añade el WMS https://example.test/geoserver/wms?service=WMS&request=GetCapabilities');
    const afterCaps = {
      services: _wmsServices.map((s) => ({ id: s.id, host: s.hostname, layers: s.layers.map((l) => l.name), active: Object.keys(s.activeLayers) })),
      panel: document.getElementById('wms-layer-list').innerHTML,
      mapLayers: window.__mapLayers.length,
    };
    const direct = await toolActions.add_ogc_layer({ url: 'https://example.test/wms?service=WMS&request=GetMap&layers=demo:rios' });
    const afterDirect = {
      panel: document.getElementById('wms-layer-list').innerHTML,
      mapLayers: window.__mapLayers.length,
    };
    const wfs = await processRegex('importa https://example.test/wfs?service=WFS&request=GetFeature');
    const afterWfs = {
      panel: document.getElementById('wms-layer-list').innerHTML,
      imported: window.__imported.map((i) => ({ name: i.name, count: i.geo.features.length })),
      mapLayers: window.__mapLayers.length,
      legendRenders: window.__legendRenders,
    };
    const invalid = await toolActions.add_ogc_layer({ url: 'ftp://example.test/wms' });
    const unreachable = await toolActions.add_ogc_layer({ url: 'https://example.test/missing-wms' });
    const tools = AI_TOOLS.map((item) => item && item.function && item.function.name);
    return { wmsCaps, afterCaps, direct, afterDirect, wfs, afterWfs, invalid, unreachable, tools, alerts: window.__alerts.slice() };
  });

  expect(r.wmsCaps.ok).toBe(true);
  expect(r.wmsCaps.type).toBe('wms');
  expect(r.wmsCaps.count).toBe(2);
  expect(r.wmsCaps.layers.map((l) => l.name)).toEqual(['demo:parques', 'demo:calles']);
  expect(r.afterCaps.services).toHaveLength(1);
  expect(r.afterCaps.services[0].layers).toEqual(['demo:parques', 'demo:calles']);
  expect(r.afterCaps.services[0].active).toEqual(['demo:parques']);
  expect(r.afterCaps.panel).toContain('example.test');
  expect(r.afterCaps.panel).toContain('Parques');
  expect(r.afterCaps.panel).toContain('Calles');
  expect(r.afterCaps.mapLayers).toBe(1);

  expect(r.direct.ok).toBe(true);
  expect(r.direct.type).toBe('wms');
  expect(r.direct.count).toBe(1);
  expect(r.afterDirect.panel).toContain('demo:rios');
  expect(r.afterDirect.mapLayers).toBe(2);

  expect(r.wfs.ok).toBe(true);
  expect(r.wfs.type).toBe('wfs');
  expect(r.wfs.count).toBe(2);
  expect(r.wfs.layer).toContain('WFS:');
  expect(r.afterWfs.imported).toEqual([{ name: 'WFS: example.test', count: 2 }]);
  expect(r.afterWfs.legendRenders).toBeGreaterThanOrEqual(1);

  expect(r.invalid.ok).toBe(false);
  expect(r.invalid.msg).toContain('http://');
  expect(r.unreachable.ok).toBe(false);
  expect(r.unreachable.msg).toContain('WMS');
  expect(r.tools).toEqual(expect.arrayContaining(['set_map_metadata', 'add_ogc_layer']));
  expect(r.alerts).toEqual([]);
});

test('AI-13: saveMap guarda los metadatos en el documento privado del mapa', async ({ page }) => {
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => {
    window.__saved = null;
    function makeDoc(path) {
      return {
        set: async function (payload, opts) { window.__saved = { path: path, payload: payload, opts: opts }; return; },
        collection: function (sub) {
          return { doc: function (id) { return makeDoc(path + '/' + sub + '/' + id); } };
        },
      };
    }
    function firestore() {
      return {
        collection: function (col) {
          return { doc: function (id) { return makeDoc(col + '/' + id); } };
        },
      };
    }
    firestore.FieldValue = { serverTimestamp: function () { return 'SERVER_TS'; } };
    window.firebase = { apps: [{}], firestore: firestore };
    window.ManaFirebase = { getConfig: function () { return {}; }, initializeApp: function () { return true; } };
    window.manaAuth = {
      getHandle: function () { return 'tester'; },
      getCurrentUser: function () { return { uid: 'uid-1' }; },
    };
  });
  await page.addScriptTag({ url: '/js/user-maps.js' });

  const r = await page.evaluate(async () => {
    const geojson = {
      type: 'FeatureCollection',
      title: 'Mapa remoto',
      description: 'Descripción del mapa',
      dataSource: 'IGN',
      dataDate: '2026-01-15',
      features: [
        { type: 'Feature', properties: { name: 'Madrid' }, geometry: { type: 'Point', coordinates: [-3.7038, 40.4168] } },
      ],
    };
    const res = await window.manaMaps.saveMap({
      title: 'Mapa remoto',
      description: 'Descripción del mapa',
      dataSource: 'IGN',
      dataDate: '2026-01-15',
      geojson: geojson,
    });
    const explicit = window.__saved;
    await window.manaMaps.saveMap({ title: 'Solo geojson', geojson: geojson });
    return { res: res, explicit: explicit, fallback: window.__saved };
  });

  expect(r.res.isNew).toBe(true);
  expect(r.explicit.path).toContain('/users/tester/maps/');
  expect(r.explicit.payload).toMatchObject({
    title: 'Mapa remoto',
    description: 'Descripción del mapa',
    dataSource: 'IGN',
    dataDate: '2026-01-15',
  });
  expect(r.explicit.opts).toEqual({ merge: true });
  expect(r.fallback.payload).toMatchObject({
    title: 'Solo geojson',
    description: 'Descripción del mapa',
    dataSource: 'IGN',
    dataDate: '2026-01-15',
  });
});

test('AI-13: en el editor real los metadatos se exportan con el GeoJSON y se restauran al cargar', async ({ page }) => {
  test.setTimeout(120000);
  // El editor real carga Leaflet/MapLibre desde unpkg: no se aborta esa CDN.
  await page.route(/^https?:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|cdn\.jsdelivr\.net|api\.allorigins\.win)/, (route) => route.abort());
  await page.goto('/map/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(
    () => typeof map !== 'undefined' && typeof loadGeoJSON === 'function' &&
      typeof processRegex === 'function' && typeof getEnrichedGeoJSON === 'function' &&
      typeof getMapMetadata === 'function' && typeof setMapMetadata === 'function',
    null,
    { timeout: 60000 }
  );

  const r = await page.evaluate(async () => {
    manaAlert = function () {};
    await loadGeoJSON({
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', properties: { name: 'Madrid' }, geometry: { type: 'Point', coordinates: [-3.7038, 40.4168] } },
      ],
    }, 'Capitales');
    await processRegex('título: Mapa exportado');
    await processRegex('descripción: Datos oficiales de prueba');
    await processRegex('fuente: IGN (2026)');
    await processRegex('fecha: 2026-02-01');
    const geo = getEnrichedGeoJSON();
    const exported = { title: geo.title, description: geo.description, dataSource: geo.dataSource, dataDate: geo.dataDate };
    const meta = getMapMetadata();
    const projectInput = document.getElementById('project-name-input').value;
    applyLoadedMapMetadata({ title: 'Cargado', description: 'Desc cargada', dataSource: 'INE', dataDate: '2025-12-31' }, {});
    const restored = getMapMetadata();
    return { exported, meta, projectInput, restored, store: Object.assign({}, window.MANA_MAP_META) };
  });

  expect(r.exported).toMatchObject({
    title: 'Mapa exportado',
    description: 'Datos oficiales de prueba',
    dataSource: 'IGN (2026)',
    dataDate: '2026-02-01',
  });
  expect(r.meta).toMatchObject(r.exported);
  expect(r.projectInput).toBe('Mapa exportado');
  expect(r.restored).toMatchObject({
    title: 'Cargado',
    description: 'Desc cargada',
    dataSource: 'INE',
    dataDate: '2025-12-31',
  });
  expect(r.store.dataSource).toBe('INE');
});
