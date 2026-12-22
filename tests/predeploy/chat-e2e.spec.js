const { test, expect } = require('@playwright/test');

// Regresión de BACKLOG «AI-01 · Parser de intención con precedencia correcta»:
// los comandos de estilo (color, marcador, mapa base) solo se activan cuando la
// frase es explícitamente un comando; una intención de creación como «añade un
// punto rojo en Madrid» o «añade un punto en Tokio y pon el globo 3d» crea la
// feature con el color pedido y, si toca, activa también la vista.

const EXTERNAL = /^https?:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com|cdn\.jsdelivr\.net)/;

const PLACES = {
  madrid: [40.4168, -3.7038],
  roma: [41.9028, 12.4964],
  rome: [41.9028, 12.4964],
  tokio: [35.6762, 139.6503],
  tokyo: [35.6762, 139.6503],
  barcelona: [41.3874, 2.1686],
  paris: [48.8566, 2.3522],
  parís: [48.8566, 2.3522],
};

async function boot(page) {
  await page.route(EXTERNAL, (route) => route.abort());
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });

  // Elementos que chat.js cablea al cargar.
  await page.evaluate(() => {
    for (const id of ['chat-send', 'chat-input', 'chat-messages', 'ai-status-badge']) {
      if (!document.getElementById(id)) {
        const el = document.createElement(id === 'chat-input' ? 'textarea' : 'div');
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
    window.__added = [];
    window.__queries = [];
    window.__base = 'map';
    window.__tool = null;
    window.setDrawColor = function (color, el) {
      window.drawColor = color;
      if (el) el.classList.add('active');
    };
    window.setMarkerType = function (type, el) {
      window.markerType = type;
      window.__marker = type;
    };
    window.makeMarkerIcon = function (color, type) { return { color: color, type: type }; };
    window.setBaseLayer = function (type) { window.__base = type; };
    window.setTool = function (tool) { window.__tool = tool; };
    window.stats = function () {};
    window.exportAs = function (fmt) { window.__exported = fmt; };
    window.clearAll = function () {};
    window.L = {
      marker: function (latlng, opts) {
        return { latlng: latlng, opts: opts, bindPopup: function () { return this; }, getBounds: function () { return {}; } };
      },
      polyline: function (coords, opts) {
        return { coords: coords, opts: opts, getBounds: function () { return {}; } };
      },
      circle: function (latlng, opts) {
        return { latlng: latlng, opts: opts, getBounds: function () { return {}; } };
      },
      divIcon: function (o) { return o; },
    };
    window.map = {
      setView: function () {},
      fitBounds: function () {},
      getCenter: function () { return { lat: 0, lng: 0 }; },
      getZoom: function () { return 6; },
      zoomIn: function () {},
      zoomOut: function () {},
    };
    window.drawnItems = {
      layers: [],
      addLayer: function (l) { this.layers.push(l); },
      clearLayers: function () { this.layers = []; },
      getBounds: function () { return {}; },
      eachLayer: function (cb) { this.layers.forEach(cb); },
    };
    window.addDrawnLayerToGroup = function (layer) {
      layer._added = true;
      window.__added.push(layer);
    };
  });

  await page.addScriptTag({ url: '/js/chat.js' });

  // Sustituye el geocoder real por un doble local y registra las consultas.
  await page.evaluate((places) => {
    window.geocode = async function (q) {
      const key = String(q || '').toLowerCase().trim();
      window.__queries.push(key);
      const hit = places[key];
      if (!hit) return [];
      return [{ lat: hit[0], lon: hit[1], display_name: String(q) }];
    };
  }, PLACES);
}

test('«añade un punto rojo en Madrid» creates a red point instead of only changing the color', async ({ page }) => {
  await boot(page);

  const r = await page.evaluate(async () => {
    const local = parseLocalCommand('añade un punto rojo en Madrid');
    const result = await processRegex('añade un punto rojo en Madrid');
    return {
      local,
      result,
      added: window.__added.map((l) => ({
        name: l._manaName,
        color: l._manaColor,
        latlng: l.latlng,
      })),
      queries: window.__queries.slice(),
      drawColor: window.drawColor,
    };
  });

  expect(r.local).toBe(null);
  expect(r.result.ok).toBe(true);
  expect(r.added).toHaveLength(1);
  expect(r.added[0].name).toBe('Madrid');
  expect(r.added[0].color).toBe('#ef4444');
  expect(r.added[0].latlng).toEqual([40.4168, -3.7038]);
  expect(r.queries).toEqual(['madrid']);
});

test('«dibuja un punto azul en Roma» creates a blue point in Rome', async ({ page }) => {
  await boot(page);

  const r = await page.evaluate(async () => {
    const local = parseLocalCommand('dibuja un punto azul en Roma');
    const result = await processRegex('dibuja un punto azul en Roma');
    return {
      local,
      result,
      added: window.__added.map((l) => ({ name: l._manaName, color: l._manaColor, latlng: l.latlng })),
      queries: window.__queries.slice(),
    };
  });

  expect(r.local).toBe(null);
  expect(r.result.ok).toBe(true);
  expect(r.added).toHaveLength(1);
  expect(r.added[0].name).toBe('Roma');
  expect(r.added[0].color).toBe('#0ea5e9');
  expect(r.added[0].latlng).toEqual([41.9028, 12.4964]);
  expect(r.queries).toEqual(['roma']);
});

test('«añade un punto en Tokio y pon el globo 3d» creates the point and activates the globe', async ({ page }) => {
  await boot(page);

  const r = await page.evaluate(async () => {
    const local = parseLocalCommand('añade un punto en Tokio y pon el globo 3d');
    const result = await processRegex('añade un punto en Tokio y pon el globo 3d');
    return {
      local,
      result,
      added: window.__added.map((l) => ({ name: l._manaName, latlng: l.latlng })),
      base: window.__base,
      queries: window.__queries.slice(),
    };
  });

  expect(r.local).toBe(null);
  expect(r.result.ok).toBe(true);
  expect(r.added).toHaveLength(1);
  expect(r.added[0].name).toBe('Tokio');
  expect(r.added[0].latlng).toEqual([35.6762, 139.6503]);
  expect(r.base).toBe('globe');
  expect(r.queries).toEqual(['tokio']);
  expect(r.result.msg).toContain('Tokio');
  expect(r.result.msg).toContain('Globo 3D');
});

test('English creation intents keep colour and compound view (ES/EN)', async ({ page }) => {
  await boot(page);

  const r = await page.evaluate(async () => {
    LANG = 'en';
    const r1 = await processRegex('add a red point in Madrid');
    const r2 = await processRegex('add a point in Tokyo and switch to satellite');
    return {
      r1,
      r2,
      added: window.__added.map((l) => ({ name: l._manaName, color: l._manaColor, latlng: l.latlng })),
      base: window.__base,
      queries: window.__queries.slice(),
    };
  });

  expect(r.r1.ok).toBe(true);
  expect(r.r2.ok).toBe(true);
  expect(r.added).toHaveLength(2);
  expect(r.added[0]).toMatchObject({ name: 'Madrid', color: '#ef4444', latlng: [40.4168, -3.7038] });
  expect(r.added[1]).toMatchObject({ name: 'Tokyo', latlng: [35.6762, 139.6503] });
  expect(r.base).toBe('satellite');
  expect(r.queries).toEqual(['madrid', 'tokyo']);
});

test('explicit style commands (color, view, marker) still work anchored in ES/EN', async ({ page }) => {
  await boot(page);

  const r = await page.evaluate(() => {
    LANG = 'es';
    if (!document.querySelector('[data-mtype="star"]')) {
      const opt = document.createElement('div');
      opt.dataset.mtype = 'star';
      document.body.appendChild(opt);
    }
    const colorEs = parseLocalCommand('color rojo');
    const afterColor = window.drawColor;
    const viewEs = parseLocalCommand('pon la vista satélite');
    const afterSat = window.__base;
    const globeEs = parseLocalCommand('cambia a globo 3d');
    const afterGlobe = window.__base;
    const markerEs = parseLocalCommand('cambia el marcador a estrella');
    const afterMarker = window.markerType;

    LANG = 'en';
    const colorEn = parseLocalCommand('set color to blue');
    const afterColorEn = window.drawColor;
    const satEn = parseLocalCommand('switch to satellite');
    const afterSatEn = window.__base;

    return {
      colorEs, viewEs, globeEs, markerEs, colorEn, satEn,
      afterColor, afterSat, afterGlobe, afterMarker, afterColorEn, afterSatEn,
    };
  });

  expect(r.colorEs.ok).toBe(true);
  expect(r.afterColor).toBe('#ef4444');
  expect(r.viewEs.ok).toBe(true);
  expect(r.afterSat).toBe('satellite');
  expect(r.globeEs.ok).toBe(true);
  expect(r.afterGlobe).toBe('globe');
  expect(r.markerEs.ok).toBe(true);
  expect(r.afterMarker).toBe('star');
  expect(r.colorEn.ok).toBe(true);
  expect(r.afterColorEn).toBe('#0ea5e9');
  expect(r.satEn.ok).toBe(true);
  expect(r.afterSatEn).toBe('satellite');
});

test('creation phrases are never intercepted as style commands', async ({ page }) => {
  await boot(page);

  const r = await page.evaluate(() => ({
    redPoint: parseLocalCommand('añade un punto rojo en Madrid'),
    bluePoint: parseLocalCommand('añade un punto azul en Roma'),
    tokioGlobe: parseLocalCommand('añade un punto en Tokio y pon el globo 3d'),
    safePlace: parseLocalCommand('añade un punto en Cabo Verde'),
  }));

  expect(r.redPoint).toBe(null);
  expect(r.bluePoint).toBe(null);
  expect(r.tokioGlobe).toBe(null);
  expect(r.safePlace).toBe(null);
});

test('creation preserves a place name that contains a color word (Cabo Verde)', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => {
    window.geocode = async function (q) {
      window.__queries.push(String(q || '').toLowerCase().trim());
      return [{ lat: 15.12, lon: -23.6, display_name: String(q) }];
    };
  });

  const r = await page.evaluate(async () => {
    const result = await processRegex('añade un punto en Cabo Verde');
    return {
      result,
      added: window.__added.map((l) => ({ name: l._manaName, latlng: l.latlng })),
      queries: window.__queries.slice(),
    };
  });

  expect(r.result.ok).toBe(true);
  expect(r.added).toHaveLength(1);
  expect(r.added[0].name).toBe('Cabo Verde');
  expect(r.queries).toEqual(['cabo verde']);
});
