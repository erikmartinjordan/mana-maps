const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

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

async function boot(page, opts) {
  const withUndo = !!(opts && opts.undo);
  const mobile = !!(opts && opts.mobile);
  await page.route(EXTERNAL, (route) => route.abort());
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });

  if (mobile) {
    await page.addStyleTag({ url: '/css/main.css' });
  }

  // Elementos que chat.js cablea al cargar.
  await page.evaluate((useMobile) => {
    if (useMobile) {
      document.body.innerHTML =
        '<div id="topbar">' +
          '<button class="mobile-toggle" id="mobile-sidebar-toggle" aria-label="Abrir panel"></button>' +
          '<button class="mobile-toggle" id="mobile-chat-toggle" aria-label="Abrir chat" aria-controls="chat-panel" aria-expanded="false"></button>' +
        '</div>' +
        '<div id="app">' +
          '<div id="sidebar"></div>' +
          '<div id="chat-panel">' +
            '<div id="chat-messages" role="log" aria-live="polite"></div>' +
            '<textarea id="chat-input"></textarea>' +
            '<button id="chat-send"></button>' +
            '<span id="ai-status-badge"></span>' +
          '</div>' +
        '</div>' +
        '<div id="mobile-backdrop"></div>';
      return;
    }
    for (const id of ['chat-send', 'chat-input', 'chat-messages', 'ai-status-badge']) {
      if (!document.getElementById(id)) {
        const el = document.createElement(id === 'chat-input' ? 'textarea' : 'div');
        el.id = id;
        document.body.appendChild(el);
      }
    }
  }, mobile);

  await page.addScriptTag({ url: '/js/i18n.js' });

  await page.evaluate(() => {
    LANG = 'es';
    window.drawColor = '#e8b86d';
    window.markerType = 'circle';
    window.__added = [];
    window.__queries = [];
    window.__events = [];
    window.__undo = 0;
    window.__stats = 0;
    window.__saves = 0;
    window.__base = 'map';
    window.__tool = null;
    window._manaGroupMeta = {};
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
    window.exportAs = function (fmt) { window.__exported = fmt; return { ok: true, format: fmt, count: 1 }; };
    window.clearAll = function () {};
    window.pushUndo = function () { window.__undo++; window.__events.push('undo'); };
    window.stats = function () { window.__stats++; window.__events.push('stats'); };
    window.saveState = function () { window.__saves++; window.__events.push('save'); };

    function FakeMarker(latlng, opts) {
      this.latlng = latlng;
      this.opts = opts || {};
      this.options = opts || {};
    }
    FakeMarker.prototype.bindPopup = function (content) { this.popupContent = content; return this; };
    FakeMarker.prototype.getBounds = function () { return {}; };
    FakeMarker.prototype.addTo = function (group) { group.addLayer(this); return this; };
    FakeMarker.prototype.setLatLng = function (ll) { this.latlng = ll; return this; };
    FakeMarker.prototype.setIcon = function (icon) { this.opts.icon = icon; this.options.icon = icon; return this; };
    FakeMarker.prototype.setOpacity = function (op) { this.opts.opacity = op; return this; };
    FakeMarker.prototype.toGeoJSON = function () {
      return { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [this.latlng[1], this.latlng[0]] } };
    };

    function FakePolyline(coords, opts) {
      this.coords = coords;
      this.opts = opts || {};
      this.options = opts || {};
    }
    FakePolyline.prototype.getBounds = function () { return {}; };
    FakePolyline.prototype.addTo = function (group) { group.addLayer(this); return this; };
    FakePolyline.prototype.setStyle = function (style) { Object.assign(this.opts, style); Object.assign(this.options, style); return this; };
    FakePolyline.prototype.toGeoJSON = function () {
      const coords = (this.coords || []).map(c => [c[1], c[0]]);
      const type = this.geometryType || 'LineString';
      return {
        type: 'Feature',
        properties: {},
        geometry: { type: type, coordinates: type === 'Polygon' ? [coords] : coords },
      };
    };

    function FakePolygon(coords, opts) {
      FakePolyline.call(this, coords, opts);
      this.geometryType = 'Polygon';
    }
    FakePolygon.prototype = Object.create(FakePolyline.prototype);
    FakePolygon.prototype.constructor = FakePolygon;

    function FakeCircle(latlng, opts) {
      this.latlng = latlng;
      this.opts = opts || {};
      this.options = opts || {};
    }
    FakeCircle.prototype.getBounds = function () { return {}; };
    FakeCircle.prototype.addTo = function (group) { group.addLayer(this); return this; };
    FakeCircle.prototype.toGeoJSON = function () {
      const lat = this.latlng[0], lng = this.latlng[1];
      return {
        type: 'Feature',
        properties: {},
        geometry: {
          type: 'Polygon',
          coordinates: [[[lng, lat], [lng + 0.01, lat], [lng + 0.01, lat + 0.01], [lng, lat]]],
        },
      };
    };

    window.L = {
      Marker: FakeMarker,
      Polyline: FakePolyline,
      Polygon: FakePolygon,
      Circle: FakeCircle,
      marker: function (latlng, opts) { return new FakeMarker(latlng, opts); },
      polyline: function (coords, opts) { return new FakePolyline(coords, opts); },
      polygon: function (coords, opts) { return new FakePolygon(coords, opts); },
      circle: function (latlng, opts) { return new FakeCircle(latlng, opts); },
      divIcon: function (o) { return o; },
    };
    window.map = {
      setView: function () {},
      fitBounds: function () {},
      getCenter: function () { return { lat: 0, lng: 0 }; },
      getZoom: function () { return 6; },
      zoomIn: function () {},
      zoomOut: function () {},
      on: function () {},
      off: function () {},
      once: function () {},
      hasLayer: function () { return false; },
      removeLayer: function () {},
      closePopup: function () {},
    };
    window.L.Draw = {
      Event: { DRAWVERTEX: 'draw:drawvertex', CREATED: 'draw:created' },
      Polyline: function () { this.enable = function () {}; this.disable = function () {}; },
      Polygon: function () { this.enable = function () {}; this.disable = function () {}; },
    };
    window.drawnItems = {
      layers: [],
      addLayer: function (l) { this.layers.push(l); },
      removeLayer: function (l) { this.layers = this.layers.filter((x) => x !== l); },
      clearLayers: function () { this.layers = []; },
      getBounds: function () { return {}; },
      eachLayer: function (cb) { this.layers.forEach(cb); },
    };
    window.addDrawnLayerToGroup = function (layer) {
      layer._added = true;
      window.__added.push(layer);
      window.__events.push('add');
      drawnItems.addLayer(layer);
    };
  });

  await page.addScriptTag({ url: '/js/chat.js' });
  if (withUndo) await page.addScriptTag({ url: '/js/undo-redo.js' });
  if (mobile) await page.addScriptTag({ url: '/js/responsive.js' });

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


test('AI mutations push undo before adding and refresh stats/save after', async ({ page }) => {
  await boot(page);

  const r = await page.evaluate(async () => {
    const run = async (name, fn) => {
      window.__events = [];
      window.__undo = 0;
      window.__stats = 0;
      window.__saves = 0;
      const result = await fn();
      return {
        name,
        ok: result.ok,
        events: window.__events.slice(),
        undo: window.__undo,
        stats: window.__stats,
        saves: window.__saves,
        added: window.__added.length,
      };
    };
    const point = await run('add_point', () => processRegex('añade un punto en Madrid'));
    const line = await run('draw_line', () => processRegex('dibuja una línea de Madrid a Roma'));
    const area = await run('draw_polygon', () => processRegex('dibuja un área de 10 km en París'));
    const multi = await run('add_multiple_points', () => toolActions.add_multiple_points({ places: ['Madrid', 'Roma'] }));
    const notFound = await run('not_found', () => processRegex('añade un punto en Nope'));
    return { point, line, area, multi, notFound };
  });

  for (const key of ['point', 'line', 'area', 'multi']) {
    const r0 = r[key];
    expect(r0.ok, key).toBe(true);
    expect(r0.undo, key).toBe(1);
    expect(r0.stats, key).toBeGreaterThanOrEqual(1);
    expect(r0.saves, key).toBeGreaterThanOrEqual(1);
    expect(r0.events.indexOf('undo'), key).toBeGreaterThanOrEqual(0);
    expect(r0.events.indexOf('add'), key).toBeGreaterThan(-1);
    expect(r0.events.indexOf('undo'), key).toBeLessThan(r0.events.indexOf('add'));
    expect(r0.events.lastIndexOf('stats'), key).toBeGreaterThan(r0.events.indexOf('add'));
    expect(r0.events.lastIndexOf('save'), key).toBeGreaterThan(r0.events.indexOf('add'));
  }
  expect(r.multi.events.filter(e => e === 'add')).toHaveLength(2);
  expect(r.notFound.ok).toBe(false);
  expect(r.notFound.undo).toBe(0);
  expect(r.notFound.events).toEqual([]);
});

test('«borra todo» asks confirmation, cancels without changes and cleans up when accepted', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => {
    window.__confirmMsgs = [];
    window.__confirmAnswer = false;
    window.manaConfirm = function (msg) {
      window.__confirmMsgs.push(msg);
      return Promise.resolve(window.__confirmAnswer);
    };
    window.closeCtx = function () {};
    window.__removedLabels = 0;
    window.removeLabelsFromLayer = function () { window.__removedLabels++; };
    window.setProjectName = function (name) { window.__projectName = name; };
    window.refreshGlobeLayers = function () { window.__globeRefreshed = (window.__globeRefreshed || 0) + 1; };
    window._activeGroupId = 1;
    window._manaGroupCounter = 2;
    window._manaLayerNameCounter = 2;
    window._groupOrder = [1, 2];
    window._expandedGroups = { 1: true, 2: true };
    window._filterOpen = { 1: true };
    window.__removedMapLayers = [];
    window._wmsOverlays = [{ layer: { id: 'wms1' } }, { layer: { id: 'wms2' } }];
    window.map.hasLayer = function () { return true; };
    window.map.removeLayer = function (layer) { window.__removedMapLayers.push(layer.id); };
    const proj = document.createElement('input');
    proj.id = 'project-name-input';
    proj.value = 'Mi proyecto';
    document.body.appendChild(proj);
  });
  await page.addScriptTag({ url: '/js/tools.js' });

  const r = await page.evaluate(async () => {
    drawnItems.layers = [{}, {}];
    window._manaGroupMeta = { 1: { id: 1 }, 2: { id: 2 } };

    // Cancelar: no se toca el mapa.
    window.__confirmAnswer = false;
    const cancelled = await processRegex('borra todo');
    const afterCancel = {
      layers: drawnItems.layers.length,
      groups: Object.keys(window._manaGroupMeta).length,
      activeGroup: window._activeGroupId,
      counter: window._manaGroupCounter,
      nameCounter: window._manaLayerNameCounter,
      order: window._groupOrder.slice(),
      expanded: Object.keys(window._expandedGroups),
      filter: Object.keys(window._filterOpen),
      wms: window._wmsOverlays.length,
      project: document.getElementById('project-name-input').value,
      undo: window.__undo,
      stats: window.__stats,
      saves: window.__saves,
    };

    // Confirmar: 0 features, 0 grupos y limpieza completa.
    window.__confirmAnswer = true;
    window.__events = [];
    const accepted = await processRegex('borra todo');
    const afterConfirm = {
      layers: drawnItems.layers.length,
      groups: Object.keys(window._manaGroupMeta).length,
      activeGroup: window._activeGroupId,
      counter: window._manaGroupCounter,
      nameCounter: window._manaLayerNameCounter,
      order: window._groupOrder.slice(),
      expanded: Object.keys(window._expandedGroups),
      filter: Object.keys(window._filterOpen),
      wms: window._wmsOverlays.length,
      removedMapLayers: window.__removedMapLayers.slice(),
      project: document.getElementById('project-name-input').value,
      projectNameArg: window.__projectName,
      removedLabels: window.__removedLabels,
      globeRefreshed: window.__globeRefreshed,
      undo: window.__undo,
      stats: window.__stats,
      saves: window.__saves,
      events: window.__events.slice(),
    };

    return { cancelled, accepted, afterCancel, afterConfirm, confirmMsgs: window.__confirmMsgs };
  });

  expect(r.confirmMsgs).toHaveLength(2);
  expect(r.confirmMsgs[0]).toContain('borrar todo');
  expect(r.cancelled.ok).toBe(false);
  expect(r.cancelled.msg).toContain('cancelado');
  expect(r.afterCancel).toEqual({
    layers: 2,
    groups: 2,
    activeGroup: 1,
    counter: 2,
    nameCounter: 2,
    order: [1, 2],
    expanded: ['1', '2'],
    filter: ['1'],
    wms: 2,
    project: 'Mi proyecto',
    undo: 0,
    stats: 0,
    saves: 0,
  });

  expect(r.accepted.ok).toBe(true);
  expect(r.accepted.msg).toContain('limpiado');
  expect(r.afterConfirm.layers).toBe(0);
  expect(r.afterConfirm.groups).toBe(0);
  expect(r.afterConfirm.activeGroup).toBeNull();
  expect(r.afterConfirm.counter).toBe(0);
  expect(r.afterConfirm.nameCounter).toBe(0);
  expect(r.afterConfirm.order).toEqual([]);
  expect(r.afterConfirm.expanded).toEqual([]);
  expect(r.afterConfirm.filter).toEqual([]);
  expect(r.afterConfirm.wms).toBe(0);
  expect(r.afterConfirm.removedMapLayers).toEqual(['wms1', 'wms2']);
  expect(r.afterConfirm.project).toBe('');
  expect(r.afterConfirm.projectNameArg).toBe('');
  expect(r.afterConfirm.removedLabels).toBe(2);
  expect(r.afterConfirm.globeRefreshed).toBeGreaterThanOrEqual(1);
  expect(r.afterConfirm.undo).toBe(1);
  expect(r.afterConfirm.stats).toBe(1);
  expect(r.afterConfirm.saves).toBe(1);
  expect(r.afterConfirm.events.indexOf('undo')).toBeGreaterThanOrEqual(0);
  expect(r.afterConfirm.events.indexOf('undo')).toBeLessThan(r.afterConfirm.events.indexOf('stats'));
});

test('local «limpiar» command also awaits confirmation before reporting success', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => {
    window.__confirmAnswer = false;
    window.manaConfirm = function () { return Promise.resolve(window.__confirmAnswer); };
    window.closeCtx = function () {};
    window.removeLabelsFromLayer = function () {};
    window.setProjectName = function () {};
    window._activeGroupId = null;
    window._manaGroupCounter = 0;
    window._manaLayerNameCounter = 0;
  });
  await page.addScriptTag({ url: '/js/tools.js' });

  const r = await page.evaluate(async () => {
    drawnItems.layers = [{}];
    window._manaGroupMeta = { 1: {} };
    const local = await parseLocalCommand('limpiar');
    return {
      ok: local.ok,
      msg: local.msg,
      layers: drawnItems.layers.length,
      groups: Object.keys(window._manaGroupMeta).length,
    };
  });

  expect(r.ok).toBe(false);
  expect(r.msg).toContain('cancelado');
  expect(r.layers).toBe(1);
  expect(r.groups).toBe(1);
});

test('chat escapes HTML output and popups, and rejects unsafe hex colors', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => {
    window.__pwned = false;
    window.geocode = async function () {
      return [{ lat: 1, lon: 2, display_name: '<img src=x onerror="window.__pwned=true">' }];
    };
  });

  const r = await page.evaluate(async () => {
    const payload = '<img src=x onerror="window.__pwned=true">';
    addMsg(payload + ' **negrita**', false);
    const msgEl = document.querySelector('#chat-messages .msg.bot');
    const point = await toolActions.add_point({ place: 'X', color: '#000;background:url(javascript:alert(1))' });
    const added = window.__added[window.__added.length - 1];
    const localColor = parseLocalCommand('color rojo');
    return {
      html: msgEl.innerHTML,
      text: msgEl.textContent,
      imgs: document.querySelectorAll('#chat-messages img').length,
      pwned: window.__pwned,
      pointOk: point.ok,
      popup: added.popupContent,
      color: added._manaColor,
      localColorMsg: localColor.msg,
    };
  });

  expect(r.pwned).toBe(false);
  expect(r.imgs).toBe(0);
  expect(r.text).toContain('<img src=x onerror=');
  expect(r.text).toContain('negrita');
  expect(r.html).toContain('&lt;img src=x onerror=');
  expect(r.html).toContain('<strong>negrita</strong>');
  expect(r.html).not.toContain('<img');
  expect(r.pointOk).toBe(true);
  expect(r.popup).toContain('&lt;img');
  expect(r.popup).not.toContain('<img');
  expect(r.color).toBe('#e8b86d');
  expect(r.localColorMsg).not.toContain('<span');
});

test('Ctrl+Z after an AI action removes the added feature', async ({ page }) => {
  await boot(page, { undo: true });

  const r = await page.evaluate(async () => {
    const before = drawnItems.layers.length;
    await processRegex('añade un punto en Madrid');
    const afterAdd = drawnItems.layers.length;
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
    const afterUndo = drawnItems.layers.length;
    return { before, afterAdd, afterUndo };
  });

  expect(r.before).toBe(0);
  expect(r.afterAdd).toBe(1);
  expect(r.afterUndo).toBe(0);
});

test('AI-05: invalid tool args return a clean tool error and never execute the tool', async ({ page }) => {
  await boot(page);

  const r = await page.evaluate(async () => {
    localStorage.setItem('mana_ai_settings', JSON.stringify({
      provider: 'openai',
      apiKey: btoa('test-key'),
      model: 'gpt-4o-mini',
      endpoint: 'https://api.openai.com/v1/chat/completions',
    }));

    const payloads = [];
    let call = 0;
    window.fetch = async function (url, opts) {
      payloads.push(JSON.parse(opts.body));
      call++;
      if (call === 1) {
        return {
          ok: true,
          json: async () => ({
            choices: [{
              message: {
                role: 'assistant',
                content: null,
                tool_calls: [{
                  id: 'call_bad',
                  type: 'function',
                  function: { name: 'add_point', arguments: '{bad json' },
                }],
              },
            }],
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          choices: [{ message: { role: 'assistant', content: 'Listo' } }],
        }),
      };
    };

    const result = await processAI('añade un punto roto');
    const toolMsg = payloads[1].messages.find((m) => m.role === 'tool');
    return {
      result,
      added: window.__added.length,
      queries: window.__queries.slice(),
      toolContent: toolMsg ? JSON.parse(toolMsg.content) : null,
    };
  });

  expect(r.result.ok).toBe(true);
  expect(r.result.msg).toBe('Listo');
  expect(r.added).toBe(0);
  expect(r.queries).toEqual([]);
  expect(r.toolContent.ok).toBe(false);
  expect(r.toolContent.msg).toMatch(/Argumentos inválidos/);
});

test('AI-05: Anthropic adapter groups tool results into one user message and tolerates bad args', async ({ page }) => {
  await boot(page);

  const r = await page.evaluate(() => {
    const converted = _anthropicConvertMessages([
      { role: 'system', content: 'sys' },
      { role: 'user', content: 'haz dos cosas' },
      {
        role: 'assistant',
        content: null,
        tool_calls: [
          { id: 'tu_1', type: 'function', function: { name: 'add_point', arguments: '{"place":"Madrid"}' } },
          { id: 'tu_2', type: 'function', function: { name: 'add_point', arguments: '{bad json' } },
        ],
      },
      { role: 'tool', tool_call_id: 'tu_1', content: '{"ok":true}' },
      { role: 'tool', tool_call_id: 'tu_2', content: '{"ok":false}' },
      { role: 'assistant', content: 'hecho' },
    ]);
    return converted;
  });

  expect(r.system).toBe('sys');
  expect(r.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant']);
  expect(r.messages[1].content).toHaveLength(2);
  expect(r.messages[1].content[0]).toMatchObject({ type: 'tool_use', id: 'tu_1', input: { place: 'Madrid' } });
  expect(r.messages[1].content[1]).toMatchObject({ type: 'tool_use', id: 'tu_2', input: {} });
  expect(r.messages[2].role).toBe('user');
  expect(r.messages[2].content).toHaveLength(2);
  expect(r.messages[2].content[0]).toMatchObject({ type: 'tool_result', tool_use_id: 'tu_1', content: '{"ok":true}' });
  expect(r.messages[2].content[1]).toMatchObject({ type: 'tool_result', tool_use_id: 'tu_2', content: '{"ok":false}' });
});

test('AI-07: compact map context keeps the system prompt bounded and still cites map state', async ({ page }) => {
  await boot(page);

  const r = await page.evaluate(async () => {
    const input = document.createElement('input');
    input.id = 'project-name-input';
    input.value = 'Mapa de prueba';
    document.body.appendChild(input);

    const features = [];
    for (let i = 0; i < 300; i++) {
      const type = i < 250 ? 'Point' : (i < 290 ? 'LineString' : 'Polygon');
      const geometry = type === 'Point'
        ? { type, coordinates: [i % 180 - 90, i % 80 - 40] }
        : { type, coordinates: [[[0, 0], [1, 1], [1, 0], [0, 0]]] };
      features.push({
        type: 'Feature',
        properties: { _manaName: 'Feature ' + i, name: 'Feature ' + i, Dato: i },
        geometry,
      });
    }
    window.getCurrentGeoJSON = () => ({ type: 'FeatureCollection', features: features });
    window._manaGroupMeta = {
      1: { name: 'Puntos', geometryType: 'point', allLayers: new Array(250).fill({}), visible: true },
      2: { name: 'Rutas', geometryType: 'line', allLayers: new Array(40).fill({}), visible: true },
      3: { name: 'Zonas', geometryType: 'polygon', allLayers: new Array(10).fill({}), visible: true },
    };
    window._activeGroupId = 2;

    localStorage.setItem('mana_ai_settings', JSON.stringify({
      provider: 'openai',
      apiKey: btoa('test-key'),
      model: 'gpt-4o-mini',
      endpoint: 'https://api.openai.com/v1/chat/completions',
    }));

    const payloads = [];
    let call = 0;
    window.fetch = async function (url, opts) {
      payloads.push(JSON.parse(opts.body));
      call++;
      if (call === 1) {
        return {
          ok: true,
          json: async () => ({
            choices: [{
              message: {
                role: 'assistant',
                content: null,
                tool_calls: [{
                  id: 'call_features',
                  type: 'function',
                  function: { name: 'get_map_features', arguments: '{"limit":2}' },
                }],
              },
            }],
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          choices: [{ message: { role: 'assistant', content: 'Hay 300 features en el mapa' } }],
        }),
      };
    };

    const result = await processAI('¿Qué hay en el mapa?');
    return {
      result,
      payloads,
      summary: buildCompactMapContext(),
    };
  });

  expect(r.result.ok, JSON.stringify(r.result)).toBe(true);
  expect(r.payloads.length).toBeGreaterThanOrEqual(2);

  const firstSystem = r.payloads[0].messages[0].content;
  const secondSystem = r.payloads[1].messages[0].content;
  expect(firstSystem.length).toBeLessThan(8000);
  expect(secondSystem.length).toBeLessThan(8000);
  expect(firstSystem).toContain('Mapa de prueba');
  expect(firstSystem).toContain('"total":300');
  expect(firstSystem).toContain('Puntos');
  expect(firstSystem).toContain('Rutas');
  expect(firstSystem).toContain('Zonas');
  expect(firstSystem).toContain('"activeLayer":"Rutas"');
  expect(firstSystem).toContain('Feature 0');
  expect(firstSystem).not.toContain('Feature 299');
  expect(firstSystem).not.toContain('"coordinates"');

  expect(r.summary.total).toBe(300);
  expect(r.summary.counts).toEqual({ point: 250, line: 40, polygon: 10 });
  expect(r.summary.types).toMatchObject({ Point: 250, LineString: 40, Polygon: 10 });
  expect(r.summary.activeLayer).toBe('Rutas');
  expect(r.summary.sample).toHaveLength(5);
  expect(r.summary.sampleTruncated).toBe(true);
  expect(r.summary.expandTool).toBe('get_map_features');
});

test('AI-07: get_map_features expands map detail on demand with filters and limit', async ({ page }) => {
  await boot(page);

  const r = await page.evaluate(() => {
    window.getCurrentGeoJSON = () => ({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { _manaName: 'Madrid', name: 'Madrid', Poblacion: 3.3, _manaGroupName: 'Ciudades' },
          geometry: { type: 'Point', coordinates: [-3.7, 40.4] },
        },
        {
          type: 'Feature',
          properties: { _manaName: 'Roma', name: 'Roma', Poblacion: 2.8, _manaGroupName: 'Ciudades' },
          geometry: { type: 'Point', coordinates: [12.5, 41.9] },
        },
        {
          type: 'Feature',
          properties: { _manaName: 'Ruta Madrid-Roma', name: 'Ruta Madrid-Roma', _manaGroupName: 'Rutas' },
          geometry: { type: 'LineString', coordinates: [[-3.7, 40.4], [12.5, 41.9]] },
        },
        {
          type: 'Feature',
          properties: { _manaName: 'Zona norte', name: 'Zona norte', _manaGroupName: 'Zonas' },
          geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 1], [1, 0], [0, 0]]] },
        },
      ],
    });

    return {
      hasTool: AI_TOOLS.some((tool) => tool.function && tool.function.name === 'get_map_features'),
      all: toolActions.get_map_features({}),
      byQuery: toolActions.get_map_features({ query: '2.8' }),
      byType: toolActions.get_map_features({ geometry_type: 'Polygon' }),
      byLayer: toolActions.get_map_features({ layer: 'Ciudades' }),
      limited: toolActions.get_map_features({ limit: 1 }),
      withGeometry: toolActions.get_map_features({ query: 'Roma', include_geometry: true }),
    };
  });

  expect(r.hasTool).toBe(true);
  expect(r.all.ok).toBe(true);
  expect(r.all.total).toBe(4);
  expect(r.all.returned).toBe(4);
  expect(r.all.features[0]).toMatchObject({ name: 'Madrid', type: 'Point', layer: 'Ciudades' });
  expect(r.all.features[0].properties).toMatchObject({ name: 'Madrid', Poblacion: 3.3 });
  expect(r.all.features[0].properties._manaName).toBeUndefined();

  expect(r.byQuery.total).toBe(4);
  expect(r.byQuery.matched).toBe(1);
  expect(r.byQuery.features[0].name).toBe('Roma');

  expect(r.byType.total).toBe(4);
  expect(r.byType.matched).toBe(1);
  expect(r.byType.features[0]).toMatchObject({ name: 'Zona norte', type: 'Polygon' });

  expect(r.byLayer.returned).toBe(2);
  expect(r.byLayer.features.map((f) => f.name)).toEqual(['Madrid', 'Roma']);

  expect(r.limited.returned).toBe(1);
  expect(r.limited.truncated).toBe(true);

  expect(r.withGeometry.features[0].geometry.type).toBe('Point');
});

test('AI-08: empty export reports no elements and shows an error chip instead of success', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => {
    for (const id of ['map-wrap', 'drop-overlay']) {
      if (!document.getElementById(id)) {
        const el = document.createElement('div');
        el.id = id;
        document.body.appendChild(el);
      }
    }
    window.__alerts = [];
    window.manaAlert = function (msg, type) { window.__alerts.push({ msg: msg, type: type }); };
    window.getEnrichedGeoJSON = function () { return { type: 'FeatureCollection', features: [] }; };
  });
  await page.addScriptTag({ url: '/js/import-export.js' });

  const r = await page.evaluate(async () => {
    window.__dl = [];
    window.dl = function (content, filename, mime) { window.__dl.push({ filename: filename, mime: mime }); };
    const direct = exportAs('geojson');
    const local = await parseLocalCommand('exporta como GeoJSON');
    const viaRegex = await processRegex('exporta como csv');
    document.getElementById('chat-input').value = 'exporta como GeoJSON';
    await sendMsg();
    const chips = Array.from(document.querySelectorAll('#chat-messages .chat-chip')).map((el) => ({ text: el.textContent, cls: el.className }));
    const botMsgs = Array.from(document.querySelectorAll('#chat-messages .msg.bot')).map((el) => el.textContent);
    LANG = 'en';
    const en = await parseLocalCommand('exporta como KML');
    return { direct, local, viaRegex, chips, botMsgs, en, dl: window.__dl, alerts: window.__alerts };
  });

  expect(r.direct).toMatchObject({ ok: false, reason: 'empty', count: 0 });
  expect(r.local.ok).toBe(false);
  expect(r.local.msg).toContain('No hay elementos para exportar.');
  expect(r.local.chips).toEqual([{ label: 'Sin elementos para exportar', tone: 'error' }]);
  expect(r.viaRegex.ok).toBe(false);
  expect(r.dl).toEqual([]);
  expect(r.alerts.length).toBeGreaterThanOrEqual(2);
  expect(r.alerts.every((a) => a.type === 'warning')).toBe(true);
  expect(r.chips.some((c) => c.text === 'Sin elementos para exportar' && c.cls.includes('is-error'))).toBe(true);
  expect(r.botMsgs[r.botMsgs.length - 1]).toContain('No hay elementos para exportar.');
  expect(r.en.ok).toBe(false);
  expect(r.en.msg).toContain('No elements to export.');
  expect(r.en.chips).toEqual([{ label: 'Nothing to export', tone: 'error' }]);
});

test('AI-08: export with features downloads the file and reports the real count', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => {
    for (const id of ['map-wrap', 'drop-overlay']) {
      if (!document.getElementById(id)) {
        const el = document.createElement('div');
        el.id = id;
        document.body.appendChild(el);
      }
    }
    window.manaAlert = function () {};
    window.getEnrichedGeoJSON = function () {
      return {
        type: 'FeatureCollection',
        features: [
          { type: 'Feature', properties: { name: 'A' }, geometry: { type: 'Point', coordinates: [0, 0] } },
          { type: 'Feature', properties: { name: 'B' }, geometry: { type: 'Point', coordinates: [1, 1] } },
        ],
      };
    };
    window.getProjectName = function () { return 'Mi mapa'; };
  });
  await page.addScriptTag({ url: '/js/import-export.js' });

  const r = await page.evaluate(async () => {
    window.__dl = [];
    window.dl = function (content, filename, mime) { window.__dl.push({ filename: filename, mime: mime }); };
    const res = await parseLocalCommand('exporta como CSV');
    const dlFirst = window.__dl.slice();
    window.__dl = [];
    document.getElementById('chat-input').value = 'exporta como CSV';
    await sendMsg();
    const chips = Array.from(document.querySelectorAll('#chat-messages .chat-chip')).map((el) => el.textContent);
    return { res, chips, dl: dlFirst, dlViaUi: window.__dl };
  });

  expect(r.res.ok).toBe(true);
  expect(r.res.count).toBe(2);
  expect(r.res.msg).toBe('Exportado como CSV (2 elementos) ✓');
  expect(r.res.chips).toEqual([{ label: 'CSV · 2 elementos', tone: 'ok' }]);
  expect(r.dl).toHaveLength(1);
  expect(r.dl[0].filename).toBe('Mi mapa.csv');
  expect(r.dlViaUi).toHaveLength(1);
  expect(r.chips).toContain('CSV · 2 elementos');
});

test('AI-08: each executed tool renders its real result as an action chip (ES/EN)', async ({ page }) => {
  await boot(page);
  const r = await page.evaluate(async () => {
    document.getElementById('chat-input').value = 'añade un punto en Madrid';
    await sendMsg();
    const pointChips = Array.from(document.querySelectorAll('#chat-messages .chat-chip')).map((el) => el.textContent);

    window.fetch = async function (url) {
      if (String(url).indexOf('router.project-osrm.org') !== -1) {
        return {
          ok: true,
          json: async () => ({
            routes: [{ distance: 530000, duration: 18000, geometry: { coordinates: [[-3.7, 40.4], [2.1, 41.4]] } }],
          }),
        };
      }
      throw new Error('unexpected ' + url);
    };
    const route = await processRegex('ruta de Madrid a Barcelona');
    document.getElementById('chat-input').value = 'ruta de Madrid a Barcelona';
    await sendMsg();
    const allChips = Array.from(document.querySelectorAll('#chat-messages .chat-chip')).map((el) => el.textContent);

    LANG = 'en';
    const enPoint = await toolActions.add_point({ place: 'Madrid' });
    const enRoute = await toolActions.draw_route({ from: 'Madrid', to: 'Barcelona' });
    return { pointChips, route, allChips, enPoint, enRoute };
  });

  expect(r.pointChips).toContain('+ Punto Madrid');
  expect(r.route.ok).toBe(true);
  expect(r.route.chips).toEqual([{ label: 'Ruta 530 km · 5 h', tone: 'ok' }]);
  expect(r.allChips).toContain('Ruta 530 km · 5 h');
  expect(r.enPoint.chips).toEqual([{ label: '+ Point Madrid', tone: 'ok' }]);
  expect(r.enRoute.chips).toEqual([{ label: 'Route 530 km · 5 h', tone: 'ok' }]);
});

test('AI-08: failed tools never report success and AI turns surface their chips', async ({ page }) => {
  await boot(page);
  const r = await page.evaluate(async () => {
    window.__events = []; window.__undo = 0; window.__stats = 0; window.__saves = 0;
    const none = await toolActions.add_multiple_points({ places: ['Nope', 'Nada'] });
    const statsAfterNone = { events: window.__events.slice(), undo: window.__undo, stats: window.__stats, saves: window.__saves };
    const notFound = await toolActions.add_point({ place: 'Nope' });

    window.exportAs = function () { return { ok: false, reason: 'empty', msg: 'No hay elementos para exportar.' }; };
    const emptyExport = await parseLocalCommand('exporta como GeoJSON');

    localStorage.setItem('mana_ai_settings', JSON.stringify({
      provider: 'openai',
      apiKey: btoa('test-key'),
      model: 'gpt-4o-mini',
      endpoint: 'https://api.openai.com/v1/chat/completions',
    }));

    let call = 0;
    window.fetch = async function () {
      call++;
      if (call === 1) {
        return {
          ok: true,
          json: async () => ({
            choices: [{
              message: {
                role: 'assistant',
                content: null,
                tool_calls: [{ id: 'c1', type: 'function', function: { name: 'add_point', arguments: '{"place":"Madrid"}' } }],
              },
            }],
          }),
        };
      }
      return { ok: true, json: async () => ({ choices: [{ message: { role: 'assistant', content: 'Punto listo' } }] }) };
    };
    const aiOk = await processAI('añade un punto en Madrid');

    call = 0;
    window.fetch = async function () {
      call++;
      if (call === 1) {
        return {
          ok: true,
          json: async () => ({
            choices: [{
              message: {
                role: 'assistant',
                content: null,
                tool_calls: [{ id: 'c2', type: 'function', function: { name: 'export_map', arguments: '{"format":"geojson"}' } }],
              },
            }],
          }),
        };
      }
      return { ok: true, json: async () => ({ choices: [{ message: { role: 'assistant', content: null } }] }) };
    };
    const aiFail = await processAI('exporta el mapa');

    return { none, statsAfterNone, notFound, emptyExport, aiOk, aiFail, added: window.__added.length };
  });

  expect(r.none.ok).toBe(false);
  expect(r.none.chips).toEqual([{ label: 'Ningún punto añadido', tone: 'error' }]);
  expect(r.statsAfterNone).toEqual({ events: [], undo: 0, stats: 0, saves: 0 });
  expect(r.notFound.ok).toBe(false);
  expect(r.notFound.chips).toEqual([{ label: 'No encontrado · Nope', tone: 'error' }]);
  expect(r.emptyExport.ok).toBe(false);
  expect(r.emptyExport.msg).toBe('No hay elementos para exportar.');
  expect(r.emptyExport.chips).toEqual([{ label: 'Sin elementos para exportar', tone: 'error' }]);

  expect(r.aiOk.ok).toBe(true);
  expect(r.aiOk.msg).toBe('Punto listo');
  expect(r.aiOk.chips).toEqual([{ label: '+ Punto Madrid', tone: 'ok' }]);
  expect(r.aiFail.ok).toBe(true);
  expect(r.aiFail.msg).toBe('No hay elementos para exportar.');
  expect(r.aiFail.msg).not.toContain('Hecho');
  expect(r.aiFail.chips).toEqual([{ label: 'Sin elementos para exportar', tone: 'error' }]);
  expect(r.added).toBe(1);
});

// ── AI-09: errores amigables, reintento con backoff, cancelar y streaming ──

async function installOpenAISettings(page, provider, endpoint) {
  await page.evaluate(({ provider, endpoint }) => {
    localStorage.setItem('mana_ai_settings', JSON.stringify({
      provider: provider || 'openai',
      apiKey: btoa('test-key'),
      model: provider === 'anthropic' ? 'claude-sonnet-4-20250514' : 'gpt-4o-mini',
      endpoint: endpoint || (provider === 'anthropic' ? 'https://api.anthropic.com/v1/messages' : 'https://api.openai.com/v1/chat/completions'),
    }));
  }, { provider, endpoint });
}

test('AI-09: retries 429/5xx with backoff and succeeds on the next attempt', async ({ page }) => {
  await boot(page);
  await installOpenAISettings(page);

  const r = await page.evaluate(async () => {
    window.MANA_AI_RETRY_BASE_MS = 0;
    let calls = 0;
    const bodies = [];
    window.fetch = async function (url, opts) {
      calls++;
      bodies.push(JSON.parse(opts.body));
      if (calls === 1) {
        return { ok: false, status: 429, headers: { get: (k) => (k.toLowerCase() === 'retry-after' ? '0' : null) } };
      }
      if (calls === 2) {
        return { ok: false, status: 503, headers: { get: () => null } };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ choices: [{ message: { role: 'assistant', content: 'Recuperado' } }] }),
      };
    };
    const result = await processAI('hola');
    return { result, calls, streamFlags: bodies.map((b) => b.stream) };
  });

  expect(r.calls).toBe(3);
  expect(r.streamFlags).toEqual([true, true, true]);
  expect(r.result.ok).toBe(true);
  expect(r.result.msg).toBe('Recuperado');
});

test('AI-09: exhausted 500 shows a friendly message with a working «Reintentar» button and no raw traces', async ({ page }) => {
  await boot(page);
  await installOpenAISettings(page);

  const r = await page.evaluate(async () => {
    window.MANA_AI_RETRY_BASE_MS = 0;
    let calls = 0;
    window.fetch = async function () {
      calls++;
      return {
        ok: false,
        status: 500,
        text: async () => 'API 500: upstream exploded at line 42',
        headers: { get: () => null },
      };
    };
    const direct = await processAI('hola');

    let uiCalls = 0;
    window.fetch = async function () {
      uiCalls++;
      return {
        ok: false,
        status: 500,
        text: async () => 'API 500: upstream exploded at line 42',
        headers: { get: () => null },
      };
    };
    document.getElementById('chat-input').value = 'hola';
    await sendMsg();
    const retryBtn = document.querySelector('.chat-retry-btn');
    const botMsgs = Array.from(document.querySelectorAll('#chat-messages .msg.bot')).map((el) => el.textContent);
    const retryLabel = retryBtn ? retryBtn.textContent : null;

    let okCalls = 0;
    window.fetch = async function () {
      okCalls++;
      return {
        ok: true,
        status: 200,
        json: async () => ({ choices: [{ message: { role: 'assistant', content: 'Listo tras reintento' } }] }),
      };
    };
    if (retryBtn) retryBtn.click();
    for (let i = 0; i < 100 && !botMsgs.includes('Listo tras reintento'); i++) {
      await new Promise((res) => setTimeout(res, 10));
      const latest = Array.from(document.querySelectorAll('#chat-messages .msg.bot')).map((el) => el.textContent);
      if (latest.includes('Listo tras reintento')) break;
    }
    const finalMsgs = Array.from(document.querySelectorAll('#chat-messages .msg.bot')).map((el) => el.textContent);
    return { direct, calls, uiCalls, retryLabel, botMsgs, finalMsgs, okCalls };
  });

  expect(r.direct.ok).toBe(false);
  expect(r.direct.error).toBe('server');
  expect(r.direct.retryable).toBe(true);
  expect(r.direct.msg).toContain('Reintentar');
  expect(r.direct.msg).not.toContain('API 500');
  expect(r.direct.msg).not.toContain('upstream exploded');
  expect(r.calls).toBe(3); // 1 inicial + 2 reintentos automáticos

  expect(r.retryLabel).toBe('Reintentar');
  expect(r.uiCalls).toBe(3);
  expect(r.botMsgs.some((m) => m.includes('Reintentar'))).toBe(true);
  expect(r.botMsgs.join('\n')).not.toContain('API 500');
  expect(r.botMsgs.join('\n')).not.toContain('upstream exploded');
  expect(r.okCalls).toBe(1);
  expect(r.finalMsgs).toContain('Listo tras reintento');
});

test('AI-09: provider/parser errors never leak raw messages', async ({ page }) => {
  await boot(page);
  await installOpenAISettings(page);

  const r = await page.evaluate(async () => {
    window.MANA_AI_RETRY_BASE_MS = 0;
    window.fetch = async function () {
      return {
        ok: true,
        status: 200,
        json: async () => { throw new SyntaxError('Expected property name or } in JSON at position 1'); },
      };
    };
    const parse = await processAI('hola');

    window.fetch = async function () {
      return { ok: false, status: 401, headers: { get: () => null } };
    };
    const auth = await processAI('hola');

    LANG = 'en';
    window.fetch = async function () {
      return {
        ok: true,
        status: 200,
        json: async () => { throw new SyntaxError('Expected property name or } in JSON at position 1'); },
      };
    };
    const parseEn = await processAI('hello');
    LANG = 'es';
    return { parse, auth, parseEn };
  });

  expect(r.parse.ok).toBe(false);
  expect(r.parse.error).toBe('parse');
  expect(r.parse.msg).not.toContain('Expected property name');
  expect(r.parse.msg).not.toMatch(/SyntaxError/);
  expect(r.parse.msg).toContain('respuesta no válida');

  expect(r.auth.ok).toBe(false);
  expect(r.auth.error).toBe('auth');
  expect(r.auth.retryable).toBe(false);
  expect(r.auth.msg).not.toContain('401');

  expect(r.parseEn.msg).toContain('invalid response');
  expect(r.parseEn.msg).not.toContain('Expected property name');
});

test('AI-09: response can be cancelled with the Detener button', async ({ page }) => {
  await boot(page);
  await installOpenAISettings(page);

  const r = await page.evaluate(async () => {
    let fetchCalls = 0;
    let aborted = false;
    window.fetch = function (url, opts) {
      fetchCalls++;
      return new Promise(function (resolve, reject) {
        if (opts && opts.signal) {
          opts.signal.addEventListener('abort', function () {
            aborted = true;
            reject(new DOMException('Aborted', 'AbortError'));
          });
        }
      });
    };
    document.getElementById('chat-input').value = 'hola';
    const pending = sendMsg();
    for (let i = 0; i < 100 && !fetchCalls; i++) await new Promise((res) => setTimeout(res, 5));
    const stop = document.getElementById('chat-stop');
    const visibleDuring = !!stop && !stop.hidden && stop.classList.contains('is-visible') && stop.textContent === 'Detener';
    if (stop) stop.click();
    await pending;
    const botMsgs = Array.from(document.querySelectorAll('#chat-messages .msg.bot')).map((el) => el.textContent);
    return {
      visibleDuring,
      aborted,
      fetchCalls,
      busy: chatBusy,
      stopHiddenAfter: stop ? stop.hidden : null,
      botMsgs,
    };
  });

  expect(r.visibleDuring).toBe(true);
  expect(r.aborted).toBe(true);
  expect(r.fetchCalls).toBe(1);
  expect(r.busy).toBe(false);
  expect(r.stopHiddenAfter).toBe(true);
  expect(r.botMsgs.some((m) => m.includes('Respuesta cancelada.'))).toBe(true);
});

test('AI-09: OpenAI-compatible streaming renders text deltas and accumulates streamed tool calls', async ({ page }) => {
  await boot(page);
  await installOpenAISettings(page);

  const r = await page.evaluate(async () => {
    function streamResponse(pieces) {
      const stream = new ReadableStream({
        start(controller) {
          const enc = new TextEncoder();
          pieces.forEach((p) => controller.enqueue(enc.encode(p)));
          controller.close();
        },
      });
      return {
        ok: true,
        status: 200,
        headers: { get: (k) => (String(k).toLowerCase() === 'content-type' ? 'text/event-stream' : null) },
        body: stream,
      };
    }
    const payloads = [];
    let call = 0;
    window.fetch = async function (url, opts) {
      call++;
      payloads.push(JSON.parse(opts.body));
      if (call === 1) {
        return streamResponse([
          'data: {"choices":[{"delta":{"content":"Hola"}}]}\n\n',
          'data: {"choices":[{"delta":{"content":" mundo"}}]}\n\n',
          'data: [DONE]\n\n',
        ]);
      }
      return streamResponse([
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","type":"function","function":{"name":"add_point","arguments":"{\\"place\\":"}}]}}]}\n\n',
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\\"Madrid\\"}"}}]}}]}\n\n',
        'data: [DONE]\n\n',
      ]);
    };
    const deltas = [];
    const first = await processAI('dime hola', { onText: (txt) => deltas.push(txt) });
    // Segunda llamada simulada: stream de tool_call y luego respuesta final.
    call = 0;
    window.fetch = async function (url, opts) {
      call++;
      payloads.push(JSON.parse(opts.body));
      if (call === 1) {
        return streamResponse([
          'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_2","type":"function","function":{"name":"add_point","arguments":"{\\"place\\":"}}]}}]}\n\n',
          'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\\"Madrid\\"}"}}]}}]}\n\n',
          'data: [DONE]\n\n',
        ]);
      }
      return streamResponse([
        'data: {"choices":[{"delta":{"content":"Punto"}}]}\n\n',
        'data: [DONE]\n\n',
      ]);
    };
    const toolDeltas = [];
    const withTool = await processAI('añade un punto en Madrid', { onText: (txt) => toolDeltas.push(txt) });
    return { first, deltas, withTool, toolDeltas, added: window.__added.map((l) => l._manaName), payloads };
  });

  expect(r.first.ok).toBe(true);
  expect(r.first.msg).toBe('Hola mundo');
  expect(r.deltas).toEqual(['Hola', 'Hola mundo']);
  expect(r.payloads[0].stream).toBe(true);

  expect(r.withTool.ok).toBe(true);
  expect(r.added).toEqual(['Madrid']);
  expect(r.withTool.msg).toBe('Punto');
  expect(r.toolDeltas).toContain('Punto');
});

test('AI-09: Anthropic streaming parses text deltas and sends stream: true', async ({ page }) => {
  await boot(page);
  await installOpenAISettings(page, 'anthropic');

  const r = await page.evaluate(async () => {
    const payloads = [];
    window.fetch = async function (url, opts) {
      payloads.push(JSON.parse(opts.body));
      const stream = new ReadableStream({
        start(controller) {
          const enc = new TextEncoder();
          [
            'event: message_start\ndata: {"type":"message_start"}\n\n',
            'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hola"}}\n\n',
            'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":" desde Claude"}}\n\n',
            'event: message_stop\ndata: {"type":"message_stop"}\n\n',
          ].forEach((p) => controller.enqueue(enc.encode(p)));
          controller.close();
        },
      });
      return {
        ok: true,
        status: 200,
        headers: { get: (k) => (String(k).toLowerCase() === 'content-type' ? 'text/event-stream' : null) },
        body: stream,
      };
    };
    const deltas = [];
    const result = await processAI('hola', { onText: (txt) => deltas.push(txt) });
    return { result, deltas, stream: payloads[0].stream };
  });

  expect(r.stream).toBe(true);
  expect(r.result.ok).toBe(true);
  expect(r.result.msg).toBe('Hola desde Claude');
  expect(r.deltas).toEqual(['Hola', 'Hola desde Claude']);
});

// ═══════════════════════════════════════════════════════════════
// AI-10: pegar datos (CSV / GeoJSON / URL) y convertirlos en mapa
// ═══════════════════════════════════════════════════════════════
async function bootImport(page) {
  await boot(page);
  await page.evaluate(() => {
    for (const id of ['map-wrap', 'drop-overlay']) {
      if (!document.getElementById(id)) {
        const el = document.createElement('div');
        el.id = id;
        document.body.appendChild(el);
      }
    }
    window.__alerts = [];
    window.manaAlert = function (msg, type) { window.__alerts.push({ msg: msg, type: type }); };
    window._manaGroupMeta = {};
    window._manaGroupCounter = 0;
    window.registerGroupMeta = function (gid, name, color) {
      window._manaGroupMeta[gid] = { name: name, color: color, allLayers: [], attrs: {}, labelStyle: null, visible: true };
    };
    window.addLayerToGroupMeta = function (gid, layer) {
      if (window._manaGroupMeta[gid]) window._manaGroupMeta[gid].allLayers.push(layer);
    };
    window.refreshLabelsForLayer = function () {};
    window._normalizeLabelStyle = function (s) { return s || {}; };
    window.manaReadableColor = function (c) { return c; };
    window.manaReadableLineColor = function (c) { return c; };
    window.makeMarkerIcon = function (c, t) { return { color: c, type: t }; };
    window._parseArea = function () { return 0; };
    window._emojiSizeFromArea = function () { return null; };
    window.L.geoJSON = function (data, opts) {
      const obj = {
        _layers: [],
        addData: function (geo) {
          (geo.features || []).forEach(function (f) {
            let layer;
            const coords = f.geometry && f.geometry.coordinates;
            if (f.geometry && f.geometry.type === 'Point') {
              layer = opts.pointToLayer
                ? opts.pointToLayer(f, [coords[1], coords[0]])
                : new L.Marker([coords[1], coords[0]]);
            } else {
              layer = {
                geometry: f.geometry,
                properties: f.properties,
                bindPopup: function () { return this; },
                toGeoJSON: function () { return f; },
                getBounds: function () { return { isValid: function () { return true; } }; },
              };
            }
            if (opts.style) { try { opts.style(f); } catch (e) {} }
            if (opts.onEachFeature) opts.onEachFeature(f, layer);
            obj._layers.push(layer);
          });
        },
        eachLayer: function (cb) { obj._layers.forEach(cb); },
        getBounds: function () { return { isValid: function () { return true; } }; },
      };
      if (data) obj.addData(data);
      return obj;
    };
  });
  await page.addScriptTag({ url: '/js/import-export.js' });
}

test('AI-10: pegar un CSV con lat/lng crea features con atributos sin clave API', async ({ page }) => {
  await bootImport(page);

  const r = await page.evaluate(async () => {
    const csv = 'nombre;lat;lng;poblacion\nMadrid;40,4168;-3,7038;3300000\nBarcelona;41.3874;2.1686;1600000';
    document.getElementById('chat-input').value = csv;
    await sendMsg();
    const groups = Object.keys(window._manaGroupMeta).map((gid) => ({
      id: gid,
      name: window._manaGroupMeta[gid].name,
      layers: window._manaGroupMeta[gid].allLayers.map((l) => ({
        name: l._manaName,
        props: l._manaProperties,
        latlng: l.latlng,
      })),
    }));
    return {
      hasKey: hasAIKey(),
      groups: groups,
      queries: window.__queries.slice(),
      alerts: window.__alerts,
      bot: Array.from(document.querySelectorAll('#chat-messages .msg.bot')).map((el) => el.textContent),
      chips: Array.from(document.querySelectorAll('#chat-messages .chat-chip')).map((el) => el.textContent),
      userMsgs: Array.from(document.querySelectorAll('#chat-messages .msg.user')).map((el) => el.textContent),
    };
  });

  expect(r.hasKey).toBe(false);
  expect(r.queries).toEqual([]);
  expect(r.alerts).toEqual([]);
  expect(r.groups).toHaveLength(1);
  expect(r.groups[0].name).toBe('Datos pegados');
  expect(r.groups[0].layers).toHaveLength(2);
  expect(r.groups[0].layers[0].name).toBe('Madrid');
  expect(r.groups[0].layers[0].props).toMatchObject({
    nombre: 'Madrid', lat: '40,4168', lng: '-3,7038', poblacion: '3300000',
  });
  expect(r.groups[0].layers[0].latlng).toEqual([40.4168, -3.7038]);
  expect(r.groups[0].layers[1].latlng).toEqual([41.3874, 2.1686]);
  expect(r.bot.some((m) => m.includes('Importados 2 elementos'))).toBe(true);
  expect(r.chips).toContain('CSV · 2 elementos');
  expect(r.userMsgs[r.userMsgs.length - 1]).toBe('Datos pegados');
});

test('AI-10: pegar un GeoJSON conserva atributos y geometrías', async ({ page }) => {
  await bootImport(page);

  const r = await page.evaluate(async () => {
    const geo = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { name: 'Pico Almanzor', altura: 2592 },
          geometry: { type: 'Point', coordinates: [-5.0368, 40.2575] },
        },
        {
          type: 'Feature',
          properties: { Nombre: 'Parque Natural', superficie: '1200' },
          geometry: { type: 'Polygon', coordinates: [[[-5.2, 40.1], [-5.0, 40.1], [-5.0, 40.3], [-5.2, 40.1]]] },
        },
      ],
    };
    const res = await processRegex(JSON.stringify(geo));
    const group = Object.keys(window._manaGroupMeta).map((gid) => window._manaGroupMeta[gid])[0];
    const layers = (group ? group.allLayers : []).map((l) => ({
      name: l._manaName,
      props: l._manaProperties,
      geom: l.geometry ? l.geometry.type : 'Point',
      latlng: l.latlng || null,
    }));
    return { res, layers, alerts: window.__alerts, queries: window.__queries.slice() };
  });

  expect(r.res.ok).toBe(true);
  expect(r.res.count).toBe(2);
  expect(r.queries).toEqual([]);
  expect(r.alerts).toEqual([]);
  expect(r.layers).toHaveLength(2);
  expect(r.layers[0].name).toBe('Pico Almanzor');
  expect(r.layers[0].props).toMatchObject({ name: 'Pico Almanzor', altura: 2592 });
  expect(r.layers[0].latlng).toEqual([40.2575, -5.0368]);
  expect(r.layers[1].name).toBe('Parque Natural');
  expect(r.layers[1].geom).toBe('Polygon');
  expect(r.res.chips).toEqual([{ label: 'GeoJSON · 2 elementos', tone: 'ok' }]);
});

test('AI-10: los errores de formato se explican sin caer en el geocoder', async ({ page }) => {
  await bootImport(page);

  const r = await page.evaluate(async () => {
    const jsonErr = await processRegex('{"type":"FeatureCollection","features":[');
    const noFeatures = await processRegex('{"type":"FeatureCollection","features":[]}');
    const outOfRange = await processRegex('{"type":"Feature","properties":{"name":"X"},"geometry":{"type":"Point","coordinates":[200,10]}}');
    const csvNoCoords = await processRegex('nombre,ciudad\nMadrid,España');
    const csvRange = await processRegex('nombre,lat,lng\nMal,95,-3.7');
    const csvBad = await processRegex('nombre,lat,lng\nMal,abc,-3.7');
    const sideEffects = {
      queries: window.__queries.slice(),
      alerts: window.__alerts.slice(),
      groups: Object.keys(window._manaGroupMeta).length,
    };
    LANG = 'en';
    const enErr = await processRegex('nombre,lat,lng\nMal,abc,-3.7');
    return { jsonErr, noFeatures, outOfRange, csvNoCoords, csvRange, csvBad, sideEffects, enErr };
  });

  expect(r.jsonErr.ok).toBe(false);
  expect(r.jsonErr.msg).toContain('no es un JSON válido');
  expect(r.jsonErr.chips).toEqual([{ label: 'Importación · error', tone: 'error' }]);
  expect(r.noFeatures.ok).toBe(false);
  expect(r.noFeatures.msg).toContain('no contiene features');
  expect(r.outOfRange.ok).toBe(false);
  expect(r.outOfRange.msg).toContain('coordenadas no válidas');
  expect(r.csvNoCoords.ok).toBe(false);
  expect(r.csvNoCoords.msg).toContain('columnas de latitud y longitud');
  expect(r.csvRange.ok).toBe(false);
  expect(r.csvRange.msg).toContain('fila 2');
  expect(r.csvRange.msg).toContain('95');
  expect(r.csvBad.ok).toBe(false);
  expect(r.csvBad.msg).toContain('«abc»');
  expect(r.sideEffects.queries).toEqual([]);
  expect(r.sideEffects.alerts).toEqual([]);
  expect(r.sideEffects.groups).toBe(0);
  expect(r.enErr.ok).toBe(false);
  expect(r.enErr.msg).toContain('Invalid coordinate on row 2');
});

test('AI-10: importar una URL (GeoJSON/CSV) y explicar los fallos HTTP', async ({ page }) => {
  await page.route('https://example.test/datos.csv', (route) => route.fulfill({
    status: 200,
    contentType: 'text/csv; charset=utf-8',
    body: 'nombre,lat,lng\nQuito,-0.1807,-78.4678\nCuenca,-2.9001,-79.0059',
  }));
  await page.route('https://example.test/missing.geojson', (route) => route.fulfill({ status: 404, body: 'not found' }));
  await page.route('https://down.test/**', (route) => route.abort());

  await bootImport(page);

  const r = await page.evaluate(async () => {
    const ok = await processRegex('pega https://example.test/datos.csv');
    const notFound = await processRegex('importa https://example.test/missing.geojson');
    const down = await processRegex('https://down.test/datos.geojson');
    const badScheme = await processRegex('ftp://example.test/datos.csv');
    const group = Object.keys(window._manaGroupMeta).map((gid) => window._manaGroupMeta[gid])[0];
    return {
      ok,
      notFound,
      down,
      badScheme,
      groupName: group ? group.name : null,
      layers: group ? group.allLayers.map((l) => ({ name: l._manaName, props: l._manaProperties, latlng: l.latlng })) : [],
    };
  });

  expect(r.ok.ok).toBe(true);
  expect(r.ok.count).toBe(2);
  expect(r.ok.layer).toBe('Datos');
  expect(r.groupName).toBe('Datos');
  expect(r.layers).toHaveLength(2);
  expect(r.layers[0].name).toBe('Quito');
  expect(r.layers[0].props).toMatchObject({ nombre: 'Quito', lat: '-0.1807', lng: '-78.4678' });
  expect(r.layers[0].latlng).toEqual([-0.1807, -78.4678]);
  expect(r.notFound.ok).toBe(false);
  expect(r.notFound.msg).toContain('HTTP 404');
  expect(r.down.ok).toBe(false);
  expect(r.down.msg).toContain('No se pudo descargar la URL');
  expect(r.badScheme.ok).toBe(false);
  expect(r.badScheme.msg).toContain('http:// o https://');
});

test('AI-10: la herramienta import_data existe para el chat con clave y acepta name/format', async ({ page }) => {
  await bootImport(page);

  const r = await page.evaluate(async () => {
    const tool = AI_TOOLS.find((item) => item.function && item.function.name === 'import_data');
    const res = await toolActions.import_data({
      data: '{"type":"Feature","properties":{"name":"Sol"},"geometry":{"type":"Point","coordinates":[-3.7,40.4]}}',
      name: 'Astros',
      format: 'geojson',
    });
    const csv = await toolActions.import_data({ data: 'name,lat,lng\nLuna,10,20', name: 'Lugares' });
    return { tool, res, csv, groups: Object.keys(window._manaGroupMeta).map((gid) => window._manaGroupMeta[gid].name) };
  });

  expect(r.tool).toBeTruthy();
  expect(r.tool.function.parameters.properties.data).toBeTruthy();
  expect(r.res.ok).toBe(true);
  expect(r.res.count).toBe(1);
  expect(r.res.layer).toBe('Astros');
  expect(r.csv.ok).toBe(true);
  expect(r.csv.layer).toBe('Lugares');
  expect(r.groups).toEqual(['Astros', 'Lugares']);
});

test('AI-10: el modal Pegar datos convierte CSV en capa y muestra errores', async ({ page }) => {
  test.setTimeout(120000);
  await page.goto('/map/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(
    () => typeof openPasteData === 'function' && typeof loadGeoJSON === 'function' && typeof map !== 'undefined',
    null,
    { timeout: 60000 }
  );

  // Error visible dentro del modal cuando no hay datos.
  await page.evaluate(() => openPasteData());
  await expect(page.locator('#paste-data-modal')).toHaveClass(/open/);
  await page.evaluate(() => submitPasteData());
  await expect(page.locator('#paste-data-error')).toBeVisible();
  await expect(page.locator('#paste-data-error')).toContainText('Pega un CSV');

  await page.fill('#paste-data-input', 'nombre,lat,lng\nMadrid,40.4168,-3.7038\nBarcelona,41.3874,2.1686');
  await page.evaluate(() => submitPasteData());
  await expect(page.locator('#paste-data-modal')).not.toHaveClass(/open/);
  await page.waitForFunction(() => {
    for (const id in _manaGroupMeta) {
      const m = _manaGroupMeta[id];
      if (m && m.name === 'Datos pegados' && m.allLayers && m.allLayers.length >= 2) return true;
    }
    return false;
  }, null, { timeout: 15000 });

  const r = await page.evaluate(() => {
    let found = null;
    for (const id in _manaGroupMeta) {
      const m = _manaGroupMeta[id];
      if (m && m.name === 'Datos pegados') {
        found = { name: m.name, layers: m.allLayers.map((l) => ({ name: l._manaName, props: l._manaProperties })) };
      }
    }
    return {
      found,
      chat: document.getElementById('chat-messages').textContent,
      hasPasteBtn: !!document.getElementById('chat-paste-data'),
    };
  });
  expect(r.hasPasteBtn).toBe(true);
  expect(r.found).not.toBeNull();
  expect(r.found.layers).toHaveLength(2);
  expect(r.found.layers[0].name).toBe('Madrid');
  expect(r.found.layers[0].props).toMatchObject({ nombre: 'Madrid', lat: '40.4168', lng: '-3.7038' });
  expect(r.chat).toContain('Importados 2 elementos');
});

test('AI-11: «pon un punto en 41.38, 2.17 llamado Port» creates the exact point without geocoding', async ({ page }) => {
  await boot(page);

  const r = await page.evaluate(async () => {
    window.__events = []; window.__undo = 0; window.__stats = 0; window.__saves = 0;
    const local = await parseLocalCommand('pon un punto en 41.38, 2.17 llamado Port');
    const afterLocal = {
      added: window.__added.map((l) => ({ name: l._manaName, latlng: l.latlng, popup: l.popupContent })),
      queries: window.__queries.slice(),
      undo: window.__undo,
      stats: window.__stats,
      saves: window.__saves,
      events: window.__events.slice(),
    };
    const en = await processRegex('add a red point at 48.8566, 2.3522 named Paris');
    const direct = await toolActions.add_point({ lat: 35.6762, lng: 139.6503, name: 'Tokio' });
    const bad = await toolActions.add_point({ lat: 120, lng: 10, name: 'Nope' });
    return {
      local,
      afterLocal,
      en,
      direct,
      bad,
      added: window.__added.map((l) => ({ name: l._manaName, latlng: l.latlng, color: l._manaColor, popup: l.popupContent })),
      queries: window.__queries.slice(),
    };
  });

  expect(r.local.ok).toBe(true);
  expect(r.local.msg).toContain('Port');
  expect(r.afterLocal.added).toHaveLength(1);
  expect(r.afterLocal.added[0].latlng).toEqual([41.38, 2.17]);
  expect(r.afterLocal.added[0].name).toBe('Port');
  expect(r.afterLocal.added[0].popup).toContain('Port');
  expect(r.afterLocal.queries).toEqual([]);
  expect(r.afterLocal.undo).toBe(1);
  expect(r.afterLocal.stats).toBeGreaterThanOrEqual(1);
  expect(r.afterLocal.saves).toBeGreaterThanOrEqual(1);

  expect(r.en.ok).toBe(true);
  expect(r.direct.ok).toBe(true);
  expect(r.direct.coords).toEqual([35.6762, 139.6503]);
  expect(r.bad.ok).toBe(false);
  expect(r.bad.chips[0].tone).toBe('error');
  expect(r.added).toHaveLength(3);
  expect(r.added[1]).toMatchObject({ name: 'Paris', color: '#ef4444', latlng: [48.8566, 2.3522] });
  expect(r.added[2]).toMatchObject({ name: 'Tokio', latlng: [35.6762, 139.6503] });
  expect(r.queries).toEqual([]);
});

test('AI-11: rename, move, restyle and delete only the feature named in ES/EN', async ({ page }) => {
  await boot(page);

  const r = await page.evaluate(async () => {
    await processRegex('añade un punto en Madrid');
    await processRegex('pon un punto en 41.38, 2.17 llamado Port');
    const start = drawnItems.layers.map((l) => ({ name: l._manaName, latlng: l.latlng }));
    window.__events = []; window.__undo = 0; window.__stats = 0; window.__saves = 0;

    const renamed = await processRegex('renombra Port a Puerto');
    const afterRename = drawnItems.layers.map((l) => l._manaName);
    const styled = await processRegex('pinta Puerto de rojo');
    const styledLayer = drawnItems.layers.find((l) => l._manaName === 'Puerto');
    const afterStyleColor = styledLayer._manaColor;
    const afterStyleIcon = styledLayer.opts && styledLayer.opts.icon;
    const moved = await processRegex('mueve Puerto a 41.9, 2.9');
    const afterMove = drawnItems.layers.map((l) => ({ name: l._manaName, latlng: l.latlng }));
    const enStyled = await processRegex('paint Madrid blue');
    const madrid = drawnItems.layers.find((l) => l._manaName === 'Madrid');
    const enMoved = await processRegex('move Madrid to 40.5, -3.6');
    const deleted = await processRegex('borra Puerto');
    const afterDelete = drawnItems.layers.map((l) => ({ name: l._manaName, latlng: l.latlng }));
    const undos = window.__undo;
    const missing = await processRegex('borra Nope');
    return {
      start, renamed, afterRename, styled, afterStyleColor, afterStyleIcon,
      moved, afterMove, enStyled, enMoved, madridColor: madrid && madrid._manaColor,
      deleted, afterDelete, undos, missing,
      undoAfterMissing: window.__undo,
      events: window.__events.slice(),
    };
  });

  expect(r.start).toHaveLength(2);
  expect(r.renamed.ok).toBe(true);
  expect(r.afterRename).toEqual(['Madrid', 'Puerto']);
  expect(r.styled.ok).toBe(true);
  expect(r.afterStyleColor).toBe('#ef4444');
  expect(r.afterStyleIcon).toMatchObject({ color: '#ef4444', type: 'circle' });
  expect(r.moved.ok).toBe(true);
  expect(r.afterMove.find((l) => l.name === 'Puerto').latlng).toEqual([41.9, 2.9]);
  expect(r.afterMove.find((l) => l.name === 'Madrid').latlng).toEqual([40.4168, -3.7038]);
  expect(r.enStyled.ok).toBe(true);
  expect(r.madridColor).toBe('#0ea5e9');
  expect(r.enMoved.ok).toBe(true);
  expect(r.afterDelete).toHaveLength(1);
  expect(r.afterDelete[0].name).toBe('Madrid');
  expect(r.afterDelete[0].latlng).toEqual([40.5, -3.6]);
  expect(r.deleted.ok).toBe(true);
  expect(r.missing.ok).toBe(false);
  expect(r.missing.msg).toContain('Nope');
  expect(r.undoAfterMissing).toBe(r.undos);
  expect(r.undos).toBeGreaterThanOrEqual(6);
  expect(r.events.filter((e) => e === 'undo').length).toBeGreaterThanOrEqual(6);
  expect(r.events.indexOf('undo')).toBeLessThan(r.events.indexOf('save'));
});

test('AI-11: deleting a named feature is reversible with Ctrl+Z (AI-02)', async ({ page }) => {
  await boot(page, { undo: true });

  const r = await page.evaluate(async () => {
    await processRegex('pon un punto en 41.38, 2.17 llamado Port');
    await processRegex('pon un punto en 40.42, -3.71 llamado Madrid');
    const before = drawnItems.layers.map((l) => l._manaName);
    await processRegex('borra Port');
    const afterDelete = drawnItems.layers.map((l) => l._manaName);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
    const afterUndo = drawnItems.layers.map((l) => l._manaName);
    return { before, afterDelete, afterUndo };
  });

  expect(r.before).toEqual(['Port', 'Madrid']);
  expect(r.afterDelete).toEqual(['Madrid']);
  expect(r.afterUndo).toEqual(['Port', 'Madrid']);
});

test('AI-11: edit tools are exposed to the AI and style/move work on polygons', async ({ page }) => {
  await boot(page);

  const r = await page.evaluate(async () => {
    const names = AI_TOOLS.map((t) => t.function && t.function.name);
    const addTool = AI_TOOLS.find((t) => t.function && t.function.name === 'add_point');
    const polygon = L.polygon([[0, 0], [1, 0], [1, 1], [0, 1]], { color: '#111111' });
    polygon._manaName = 'Zona norte';
    polygon._manaColor = '#111111';
    window.__added.push(polygon);
    drawnItems.addLayer(polygon);
    const styled = await processRegex('pinta Zona norte de azul');
    const moved = await processRegex('mueve Zona norte a 10, 20');
    const beforeDirect = { color: polygon._manaColor, fill: polygon.opts.fillColor, border: polygon.opts.color };
    const direct = await toolActions.style_feature({ name: 'Zona norte', fill: '#10b981', border: '#ffffff', weight: 3, fill_opacity: 0.5 });
    const afterDirect = { color: polygon._manaColor, fill: polygon.opts.fillColor, border: polygon.opts.color, weight: polygon.opts.weight, fillOpacity: polygon.opts.fillOpacity };
    return {
      names,
      addProps: Object.keys(addTool.function.parameters.properties),
      styled,
      moved,
      beforeDirect,
      afterDirect,
      coords: polygon.coords,
      direct,
    };
  });

  expect(r.names).toEqual(expect.arrayContaining(['rename_feature', 'move_feature', 'delete_feature', 'style_feature']));
  expect(r.addProps).toEqual(expect.arrayContaining(['lat', 'lng', 'name']));
  expect(r.styled.ok).toBe(true);
  expect(r.moved.ok).toBe(true);
  expect(r.beforeDirect).toEqual({ color: '#0ea5e9', fill: '#0ea5e9', border: '#0ea5e9' });
  expect(r.direct.ok).toBe(true);
  expect(r.afterDirect).toEqual({ color: '#10b981', fill: '#10b981', border: '#ffffff', weight: 3, fillOpacity: 0.5 });
  expect(r.coords[0]).toEqual([10, 20]);
});

// ═══════════════════════════════════════════════════════════════
// AI-14: i18n completo, accesibilidad y ayuda única
// ═══════════════════════════════════════════════════════════════
test('AI-14: help lists commands once and is translated in ES/EN', async ({ page }) => {
  await boot(page);

  const r = await page.evaluate(async () => {
    const count = (text, needle) => String(text).split(needle).length - 1;
    LANG = 'es';
    const es = await processRegex('ayuda');
    const esExpected = t('ai_help');
    LANG = 'en';
    const en = await processRegex('help');
    return {
      es,
      en,
      esCommand: count(es.msg, 'añade un punto en Barcelona'),
      esFooter: count(es.msg, 'Con clave API configurada'),
      esHeading: count(es.msg, 'Comandos disponibles'),
      enCommand: count(en.msg, 'add a point in Paris'),
      enFooter: count(en.msg, 'With API key configured'),
      enHeading: count(en.msg, 'Available commands'),
      esExpected,
    };
  });

  expect(r.es.ok).toBe(true);
  expect(r.esCommand).toBe(1);
  expect(r.esFooter).toBe(1);
  expect(r.esHeading).toBe(1);
  expect(r.es.msg).toBe(r.esExpected);
  expect(r.es.msg).not.toContain('Available commands');

  expect(r.en.ok).toBe(true);
  expect(r.enCommand).toBe(1);
  expect(r.enFooter).toBe(1);
  expect(r.enHeading).toBe(1);
  expect(r.en.msg).not.toContain('Comandos disponibles');
  expect(r.en.msg).not.toContain('añade un punto en Barcelona');
  expect(r.en.msg).not.toContain('Con clave API configurada');
});

test('AI-14: search, location info and export messages follow i18n ES/EN', async ({ page }) => {
  await boot(page);

  const r = await page.evaluate(async () => {
    window.searchPlaces = async function () {
      return [{ display_name: 'Museo de Roma, Italia', lat: 41.9028, lon: 12.4964 }];
    };
    window.geocode = async function () {
      return [{ display_name: 'Tokio, Japón', lat: 35.6762, lon: 139.6503, type: 'city', class: 'place' }];
    };
    window.exportAs = function (fmt) { return { ok: true, format: fmt, count: 2 }; };

    LANG = 'es';
    const searchEs = await toolActions.search_places({ query: 'museos en Roma' });
    const locEs = await toolActions.get_location_info({ place: 'Tokio' });
    const expEs = toolActions.export_map({ format: 'csv' });

    LANG = 'en';
    const searchEn = await toolActions.search_places({ query: 'museums in Rome' });
    const locEn = await toolActions.get_location_info({ place: 'Tokyo' });
    const expEn = toolActions.export_map({ format: 'csv' });

    return { searchEs, locEs, expEs, searchEn, locEn, expEn };
  });

  expect(r.searchEs.msg.startsWith('Resultados:')).toBe(true);
  expect(r.searchEn.msg.startsWith('Results:')).toBe(true);
  expect(r.searchEn.msg).not.toContain('Resultados:');

  expect(r.locEs.msg).toContain('Tipo: city');
  expect(r.locEs.msg).toContain('Tokio, Japón');
  expect(r.locEn.msg).toContain('Type: city');
  expect(r.locEn.msg).not.toContain('Tipo:');

  expect(r.expEs.msg).toBe('Exportado como CSV (2 elementos) ✓');
  expect(r.expEn.msg).toBe('Exported as CSV (2 elements) ✓');
});

test('AI-14: chat log is aria-live and typing indicator is announced in ES/EN', async ({ page }) => {
  const repoRoot = path.resolve(__dirname, '..', '..');
  const esEditor = fs.readFileSync(path.join(repoRoot, 'site/map/index.html'), 'utf8');
  const enEditor = fs.readFileSync(path.join(repoRoot, 'site/en/index.html'), 'utf8');
  [esEditor, enEditor].forEach((html) => {
    expect(html).toMatch(/id="chat-messages"[^>]*role="log"/);
    expect(html).toMatch(/id="chat-messages"[^>]*aria-live="polite"/);
  });

  await boot(page);
  const r = await page.evaluate(() => {
    const read = () => {
      const el = document.getElementById('typing-indicator');
      if (!el) return null;
      return {
        role: el.getAttribute('role'),
        live: el.getAttribute('aria-live'),
        text: el.textContent,
        srOnly: Array.from(el.querySelectorAll('.sr-only')).map((n) => n.textContent),
        dotsHidden: Array.from(el.querySelectorAll('.dot')).every((d) => d.getAttribute('aria-hidden') === 'true'),
      };
    };
    LANG = 'es';
    showTyping();
    const es = read();
    removeTyping();
    const removed = document.getElementById('typing-indicator') === null;
    LANG = 'en';
    showTyping();
    const en = read();
    removeTyping();
    return { es, en, removed };
  });

  expect(r.es).not.toBeNull();
  expect(r.es.role).toBe('status');
  expect(r.es.live).toBe('polite');
  expect(r.es.text).toContain('Escribiendo');
  expect(r.es.srOnly).toContain('Escribiendo…');
  expect(r.es.dotsHidden).toBe(true);
  expect(r.removed).toBe(true);

  expect(r.en).not.toBeNull();
  expect(r.en.text).toContain('Typing');
  expect(r.en.srOnly).toContain('Typing…');
  expect(r.en.text).not.toContain('Escribiendo');
});


// ═══════════════════════════════════════════════════════════════
// AI-15: probar conexión, clave de sesión y privacidad
// ═══════════════════════════════════════════════════════════════
async function bootSettings(page) {
  await boot(page);
  await page.evaluate(() => {
    const make = (tag, id, cls) => {
      if (document.getElementById(id)) return document.getElementById(id);
      const el = document.createElement(tag);
      el.id = id;
      if (cls) el.className = cls;
      document.body.appendChild(el);
      return el;
    };
    const modal = make('div', 'ai-settings-modal', 'ai-modal');
    const provider = make('select', 'ai-provider');
    ['mana', 'openai', 'anthropic', 'groq', 'together', 'custom'].forEach((v) => {
      const o = document.createElement('option');
      o.value = v;
      o.textContent = v;
      provider.appendChild(o);
    });
    make('input', 'ai-key');
    make('input', 'ai-model');
    make('input', 'ai-endpoint');
    const row = make('div', 'ai-endpoint-row');
    row.style.display = 'none';
    const session = make('input', 'ai-session-only');
    session.type = 'checkbox';
    make('button', 'ai-test-btn');
    make('div', 'ai-test-result');
    return modal;
  });
  await page.evaluate(() => {
    localStorage.removeItem('mana_ai_settings');
    sessionStorage.removeItem('mana_ai_settings');
  });
}

test('AI-15: session-only key lives in sessionStorage, is plain (not base64) and never persists', async ({ page }) => {
  await bootSettings(page);

  const r = await page.evaluate(() => {
    document.getElementById('ai-provider').value = 'openai';
    document.getElementById('ai-key').value = 'sk-session-plain-123';
    document.getElementById('ai-model').value = 'gpt-4o-mini';
    document.getElementById('ai-endpoint').value = 'https://api.openai.com/v1/chat/completions';
    document.getElementById('ai-session-only').checked = true;
    saveAISettings();

    const localAfter = localStorage.getItem('mana_ai_settings');
    const sessionRaw = sessionStorage.getItem('mana_ai_settings');
    const sessionStored = JSON.parse(sessionRaw || '{}');
    const settings = manaSettings();

    // Clear sessionStorage as if the tab had been closed.
    sessionStorage.removeItem('mana_ai_settings');
    const afterClose = manaSettings();

    // Permanent save stores plain text in localStorage and clears sessionStorage.
    document.getElementById('ai-session-only').checked = false;
    document.getElementById('ai-key').value = 'sk-persistent-456';
    saveAISettings();
    const localStored = JSON.parse(localStorage.getItem('mana_ai_settings') || '{}');
    const sessionCleared = sessionStorage.getItem('mana_ai_settings');

    // Legacy base64 entries remain readable.
    localStorage.setItem('mana_ai_settings', JSON.stringify({
      provider: 'openai', apiKey: btoa('legacy-key'), model: 'gpt-4o-mini',
      endpoint: 'https://api.openai.com/v1/chat/completions',
    }));
    const legacy = manaSettings();

    return { localAfter, sessionStored, settings, afterClose, localStored, sessionCleared, legacy };
  });

  expect(r.localAfter).toBeNull();
  expect(r.sessionStored.apiKey).toBe('sk-session-plain-123');
  expect(r.sessionStored.apiKey).not.toBe(Buffer.from('sk-session-plain-123').toString('base64'));
  expect(r.sessionStored.keyEncoding).toBe('plain');
  expect(r.settings.apiKey).toBe('sk-session-plain-123');
  expect(r.settings.sessionOnly).toBe(true);

  expect(r.afterClose.apiKey).toBe('');
  expect(r.afterClose.sessionOnly).toBe(false);

  expect(r.localStored.apiKey).toBe('sk-persistent-456');
  expect(r.localStored.keyEncoding).toBe('plain');
  expect(r.sessionCleared).toBeNull();

  expect(r.legacy.apiKey).toBe('legacy-key');
});

test('AI-15: «Probar conexión» pings with 1 token and detects an invalid key before chatting', async ({ page }) => {
  await bootSettings(page);

  const r = await page.evaluate(async () => {
    document.getElementById('ai-provider').value = 'openai';
    document.getElementById('ai-key').value = 'sk-invalid';
    document.getElementById('ai-model').value = 'gpt-4o-mini';
    document.getElementById('ai-endpoint').value = 'https://api.openai.com/v1/chat/completions';

    const calls = [];
    let mode = 'auth';
    window.fetch = async function (url, opts) {
      calls.push({ url, body: JSON.parse(opts.body), headers: opts.headers });
      if (mode === 'auth') return { ok: false, status: 401 };
      if (mode === 'ok') return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'ok' } }] }) };
      throw new TypeError('network down');
    };

    const invalid = await testAIConnection();
    const invalidText = document.getElementById('ai-test-result').textContent;
    const invalidClass = document.getElementById('ai-test-result').className;

    mode = 'ok';
    const okRes = await testAIConnection();
    const okText = document.getElementById('ai-test-result').textContent;

    mode = 'network';
    const netRes = await testAIConnection();
    const netText = document.getElementById('ai-test-result').textContent;

    // Empty key: rejected without touching the network.
    const before = calls.length;
    document.getElementById('ai-key').value = '   ';
    const empty = await testAIConnection();
    const emptyText = document.getElementById('ai-test-result').textContent;

    return { calls, invalid, invalidText, invalidClass, okRes, okText, netRes, netText, empty, emptyText, emptyCalls: calls.length - before };
  });

  expect(r.calls).toHaveLength(3);
  expect(r.calls[0].body.max_tokens).toBe(1);
  expect(r.calls[0].body.messages).toEqual([{ role: 'user', content: 'ping' }]);
  expect(r.calls[0].body.tools).toBeUndefined();
  expect(r.calls[0].body.stream).toBe(false);

  expect(r.invalid.ok).toBe(false);
  expect(r.invalid.error).toBe('auth');
  expect(r.invalidText).toContain('Clave inválida');
  expect(r.invalidClass).toContain('error');

  expect(r.okRes.ok).toBe(true);
  expect(r.okText).toContain('Conexión correcta');

  expect(r.netRes.ok).toBe(false);
  expect(r.netText).toContain('No se pudo conectar');

  expect(r.empty.ok).toBe(false);
  expect(r.empty.error).toBe('empty');
  expect(r.emptyCalls).toBe(0);
  expect(r.emptyText).toContain('Introduce una clave API');
});

test('AI-15: settings modals show a visible privacy notice, session option and test button (ES/EN)', async ({ page }) => {
  const repoRoot = path.resolve(__dirname, '..', '..');
  const esEditor = fs.readFileSync(path.join(repoRoot, 'site/map/index.html'), 'utf8');
  const enEditor = fs.readFileSync(path.join(repoRoot, 'site/en/index.html'), 'utf8');
  [esEditor, enEditor].forEach((html) => {
    expect(html).toMatch(/id="ai-session-only"/);
    expect(html).toMatch(/id="ai-test-btn"[^>]*onclick="testAIConnection\(\)"/);
    expect(html).toMatch(/class="ai-privacy"[^>]*data-i18n="ai_privacy_notice"/);
  });
  expect(esEditor).toContain('los datos del mapa');
  expect(esEditor).toContain('se envían al proveedor');
  expect(enEditor).toContain('map data');
  expect(enEditor).toContain('sent to the AI provider');
  expect(esEditor).not.toContain('localStorage)');
  expect(enEditor).not.toContain('(localStorage)');
});

// ═══════════════════════════════════════════════════════════════
// AI-17: proxy de IA y cuotas con Firebase Functions
// ═══════════════════════════════════════════════════════════════
test('AI-17: proxy mode never stores or sends an API key, authenticates with Firebase ID token and streams', async ({ page }) => {
  await bootSettings(page);

  const r = await page.evaluate(async () => {
    window.MANA_AI_PROXY_URL = 'https://proxy.test/aiProxy';
    window.firebase = {
      auth: function () {
        return {
          currentUser: {
            getIdToken: async function () { return 'firebase-id-token-123'; },
          },
        };
      },
    };
    document.getElementById('ai-provider').value = 'mana';
    document.getElementById('ai-key').value = 'sk-must-not-be-saved';
    document.getElementById('ai-model').value = '';

    saveAISettings();
    const stored = JSON.parse(localStorage.getItem('mana_ai_settings') || '{}');
    const hasKey = hasAIKey();

    function streamResponse(pieces) {
      const stream = new ReadableStream({
        start(controller) {
          const enc = new TextEncoder();
          pieces.forEach((p) => controller.enqueue(enc.encode(p)));
          controller.close();
        },
      });
      return {
        ok: true,
        status: 200,
        headers: { get: (k) => (String(k).toLowerCase() === 'content-type' ? 'text/event-stream' : null) },
        body: stream,
      };
    }

    const calls = [];
    window.fetch = async function (url, opts) {
      calls.push({
        url: url,
        headers: opts.headers,
        body: opts.body ? JSON.parse(opts.body) : null,
      });
      return streamResponse([
        'data: {"choices":[{"delta":{"content":"Hola"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":" desde proxy"}}]}\n\n',
        'data: [DONE]\n\n',
      ]);
    };

    const deltas = [];
    const result = await processAI('hola', { onText: (txt) => deltas.push(txt) });

    // «Probar conexión» en modo proxy también usa el token y no la clave.
    window.fetch = async function (url, opts) {
      calls.push({ url: url, headers: opts.headers, body: opts.body ? JSON.parse(opts.body) : null });
      return { ok: true, status: 200, json: async () => ({ ok: true, choices: [{ message: { role: 'assistant', content: 'pong' } }] }) };
    };
    document.getElementById('ai-provider').value = 'mana';
    const pingRes = await testAIConnection();
    const pingText = document.getElementById('ai-test-result').textContent;

    return { stored, hasKey, result, deltas, calls, pingRes, pingText };
  });

  expect(r.stored.provider).toBe('mana');
  expect(r.stored.apiKey).toBe('');
  expect(r.stored.keyEncoding).toBeUndefined();
  expect(r.hasKey).toBe(true);

  expect(r.result.ok).toBe(true);
  expect(r.result.msg).toBe('Hola desde proxy');
  expect(r.deltas).toEqual(['Hola', 'Hola desde proxy']);

  const aiCall = r.calls[0];
  expect(aiCall.url).toBe('https://proxy.test/aiProxy');
  expect(aiCall.headers.Authorization).toBe('Bearer firebase-id-token-123');
  expect(aiCall.headers['x-api-key']).toBeUndefined();
  expect(aiCall.headers['anthropic-dangerous-direct-browser-access']).toBeUndefined();
  expect(JSON.stringify(aiCall)).not.toContain('sk-must-not-be-saved');
  expect(aiCall.body.apiKey).toBeUndefined();
  expect(aiCall.body.endpoint).toBeUndefined();
  expect(aiCall.body.stream).toBe(true);
  expect(Array.isArray(aiCall.body.messages)).toBe(true);
  expect(Array.isArray(aiCall.body.tools)).toBe(true);

  const pingCall = r.calls[1];
  expect(pingCall.url).toBe('https://proxy.test/aiProxy');
  expect(pingCall.headers.Authorization).toBe('Bearer firebase-id-token-123');
  expect(pingCall.body).toEqual({ ping: true, stream: false });
  expect(JSON.stringify(pingCall)).not.toContain('sk-must-not-be-saved');
  expect(r.pingRes.ok).toBe(true);
  expect(r.pingText).toContain('Conexión correcta');
});

test('AI-17: quota errors are friendly and non-retryable, while BYO-key mode keeps working', async ({ page }) => {
  await bootSettings(page);

  const r = await page.evaluate(async () => {
    window.MANA_AI_PROXY_URL = 'https://proxy.test/aiProxy';
    window.MANA_AI_AUTH_TOKEN = 'token-for-quota';
    document.getElementById('ai-provider').value = 'mana';
    document.getElementById('ai-key').value = '';
    saveAISettings();

    let quotaCalls = 0;
    window.fetch = async function () {
      quotaCalls++;
      return {
        ok: false,
        status: 429,
        headers: { get: (k) => (String(k).toLowerCase() === 'x-ai-error' ? 'quota_exceeded' : null) },
      };
    };
    const quota = await processAI('hola');
    const quotaCallsAfter = quotaCalls;

    // El modo BYO-key sigue disponible: clave propia en localStorage y sin proxy.
    localStorage.setItem('mana_ai_settings', JSON.stringify({
      provider: 'openai',
      apiKey: 'sk-own-key-123',
      model: 'gpt-4o-mini',
      endpoint: 'https://api.openai.com/v1/chat/completions',
    }));
    const byoCalls = [];
    window.fetch = async function (url, opts) {
      byoCalls.push({ url, headers: opts.headers, body: JSON.parse(opts.body) });
      return { ok: true, status: 200, json: async () => ({ choices: [{ message: { role: 'assistant', content: 'BYO ok' } }] }) };
    };
    const byo = await processAI('hola');

    LANG = 'en';
    window.MANA_AI_PROXY_URL = 'https://proxy.test/aiProxy';
    window.MANA_AI_AUTH_TOKEN = 'token-for-quota';
    localStorage.setItem('mana_ai_settings', JSON.stringify({ provider: 'mana', apiKey: '', model: '', endpoint: '' }));
    window.fetch = async function () {
      return {
        ok: false,
        status: 429,
        headers: { get: (k) => (String(k).toLowerCase() === 'x-ai-error' ? 'quota_exceeded' : null) },
      };
    };
    const quotaEn = await processAI('hello');

    return { quota, quotaCallsAfter, byo, byoCalls, quotaEn };
  });

  expect(r.quota.ok).toBe(false);
  expect(r.quota.error).toBe('quota');
  expect(r.quota.retryable).toBe(false);
  expect(r.quota.msg).toContain('cuota diaria');
  expect(r.quotaCallsAfter).toBe(1);

  expect(r.byo.ok).toBe(true);
  expect(r.byo.msg).toBe('BYO ok');
  expect(r.byoCalls).toHaveLength(1);
  expect(r.byoCalls[0].url).toBe('https://api.openai.com/v1/chat/completions');
  expect(r.byoCalls[0].headers.Authorization).toBe('Bearer sk-own-key-123');
  expect(r.byoCalls[0].body.model).toBe('gpt-4o-mini');

  expect(r.quotaEn.ok).toBe(false);
  expect(r.quotaEn.error).toBe('quota');
  expect(r.quotaEn.msg).toContain('daily AI quota');
});

test('AI-16: search results are clickable, add features and disambiguate (ES/EN)', async ({ page }) => {
  await boot(page);

  const es = await page.evaluate(async () => {
    window.searchPlaces = async function (q) {
      window.__queries.push(String(q || '').toLowerCase().trim());
      return [
        { display_name: 'Museo Vaticano, Città del Vaticano, Italia', name: 'Museo Vaticano', lat: 41.9065, lon: 12.4536, type: 'museum' },
        { display_name: 'Museos Capitolinos, Roma, Lazio, Italia', name: 'Museos Capitolinos', lat: 41.8931, lon: 12.4828, type: 'museum' },
      ];
    };
    LANG = 'es';
    await sendMsg('busca museos en Roma');

    const box = document.querySelector('.chat-results');
    const rows = Array.from(document.querySelectorAll('.chat-results .chat-result'));
    const addButtons = Array.from(document.querySelectorAll('.chat-result-add'));
    const before = {
      count: rows.length,
      ambiguous: !!(box && box.classList.contains('is-ambiguous')),
      hint: (document.querySelector('.chat-results-hint') || {}).textContent || '',
      addLabel: addButtons[0] ? addButtons[0].textContent : '',
      aria: addButtons[1] ? addButtons[1].getAttribute('aria-label') : '',
      names: Array.from(document.querySelectorAll('.chat-result-name')).map((n) => n.textContent),
      details: Array.from(document.querySelectorAll('.chat-result-detail')).map((n) => n.textContent),
    };

    if (addButtons[1]) addButtons[1].click();
    await new Promise((r) => setTimeout(r, 30));

    const after = {
      added: window.__added.map((l) => ({ name: l._manaName, latlng: l.latlng })),
      addedClass: rows[1] ? rows[1].classList.contains('is-added') : false,
      disabled: addButtons[1] ? addButtons[1].disabled : false,
      labelAfter: addButtons[1] ? addButtons[1].textContent : '',
      chips: Array.from(document.querySelectorAll('.chat-chip')).map((c) => c.textContent),
    };
    return { before, after, queries: window.__queries.slice() };
  });

  expect(es.before.count).toBe(2);
  expect(es.before.ambiguous).toBe(true);
  expect(es.before.hint).toContain('Varias coincidencias');
  expect(es.before.addLabel).toBe('Añadir al mapa');
  expect(es.before.aria).toContain('Museos Capitolinos');
  expect(es.before.names).toEqual(['Museo Vaticano', 'Museos Capitolinos']);
  expect(es.before.details[1]).toContain('Roma');
  expect(es.queries).toEqual(['museos en roma']);
  expect(es.after.added).toHaveLength(1);
  expect(es.after.added[0]).toEqual({ name: 'Museos Capitolinos', latlng: [41.8931, 12.4828] });
  expect(es.after.addedClass).toBe(true);
  expect(es.after.disabled).toBe(true);
  expect(es.after.labelAfter).toBe('Añadido ✓');
  expect(es.after.chips.join(' ')).toContain('Museos Capitolinos');

  const en = await page.evaluate(async () => {
    LANG = 'en';
    window.searchPlaces = async function () {
      return [{ display_name: 'British Museum, London, United Kingdom', name: 'British Museum', lat: 51.5194, lon: -0.127, type: 'museum' }];
    };
    await sendMsg('find museums in London');
    const box = document.querySelectorAll('.chat-results')[1];
    const btn = box ? box.querySelector('.chat-result-add') : null;
    if (btn) btn.click();
    await new Promise((r) => setTimeout(r, 30));
    return {
      rows: box ? box.querySelectorAll('.chat-result').length : 0,
      ambiguous: box ? box.classList.contains('is-ambiguous') : null,
      hint: box ? box.querySelector('.chat-results-hint') : null,
      labelBefore: box ? box.querySelector('.chat-result-name').textContent : '',
      labelAfter: btn ? btn.textContent : '',
      added: window.__added.map((l) => ({ name: l._manaName, latlng: l.latlng })),
    };
  });

  expect(en.rows).toBe(1);
  expect(en.ambiguous).toBe(false);
  expect(en.hint).toBe(null);
  expect(en.labelBefore).toBe('British Museum');
  expect(en.labelAfter).toBe('Added ✓');
  expect(en.added).toHaveLength(2);
  expect(en.added[1]).toEqual({ name: 'British Museum', latlng: [51.5194, -0.127] });
});

// ═══════════════════════════════════════════════════════════════
// AI-18: suite E2E de regresión (Anthropic con dos tools y móvil 390 px)
// ═══════════════════════════════════════════════════════════════
test('AI-18: Anthropic runs two tool_use blocks in one turn and sends both tool_results in a single user message', async ({ page }) => {
  await bootSettings(page);

  const r = await page.evaluate(async () => {
    localStorage.setItem('mana_ai_settings', JSON.stringify({
      provider: 'anthropic',
      apiKey: 'sk-ant-test-key',
      model: 'claude-sonnet-4-20250514',
      endpoint: 'https://api.anthropic.com/v1/messages',
    }));

    const payloads = [];
    let call = 0;
    window.fetch = async function (url, opts) {
      payloads.push({
        url,
        headers: opts.headers,
        body: JSON.parse(opts.body),
      });
      call++;
      if (call === 1) {
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'application/json' },
          json: async () => ({
            content: [
              { type: 'text', text: 'Voy a añadir los dos puntos.' },
              { type: 'tool_use', id: 'toolu_1', name: 'add_point', input: { place: 'Madrid' } },
              { type: 'tool_use', id: 'toolu_2', name: 'add_point', input: { place: 'Roma' } },
            ],
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({
          content: [{ type: 'text', text: 'Dos puntos añadidos.' }],
        }),
      };
    };

    const result = await processAI('añade un punto en Madrid y otro en Roma');
    return {
      result,
      payloads,
      added: window.__added.map((l) => ({ name: l._manaName, latlng: l.latlng })),
    };
  });

  expect(r.result.ok).toBe(true);
  expect(r.result.msg).toBe('Dos puntos añadidos.');
  expect(r.added).toEqual([
    { name: 'Madrid', latlng: [40.4168, -3.7038] },
    { name: 'Roma', latlng: [41.9028, 12.4964] },
  ]);

  expect(r.payloads).toHaveLength(2);
  const second = r.payloads[1];
  expect(second.url).toBe('https://api.anthropic.com/v1/messages');
  expect(second.headers['x-api-key']).toBe('sk-ant-test-key');
  expect(second.body.stream).toBe(true);

  // Un turno de assistant con dos tool_use y un ÚNICO mensaje user con dos
  // tool_result: los roles deben alternar (sin user,user consecutivos).
  expect(second.body.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
  const toolUses = second.body.messages[1].content.filter((b) => b.type === 'tool_use');
  expect(toolUses.map((b) => b.id)).toEqual(['toolu_1', 'toolu_2']);
  const toolResults = second.body.messages[2].content;
  expect(toolResults).toHaveLength(2);
  expect(toolResults.every((b) => b.type === 'tool_result')).toBe(true);
  expect(toolResults.map((b) => b.tool_use_id)).toEqual(['toolu_1', 'toolu_2']);
  expect(toolResults.every((b) => JSON.parse(b.content).ok === true)).toBe(true);
});

test('AI-18: at 390px the chat opens from the topbar toggle, works, and closes with overlay/Escape', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await boot(page, { mobile: true });

  const initial = await page.evaluate(() => {
    const toggle = document.getElementById('mobile-chat-toggle');
    const panel = document.getElementById('chat-panel');
    const t = toggle.getBoundingClientRect();
    const p = panel.getBoundingClientRect();
    return {
      toggleDisplay: getComputedStyle(toggle).display,
      toggleInView: t.width > 0 && t.height > 0 && t.left >= 0 && t.right <= window.innerWidth,
      panelX: p.x,
      expanded: toggle.getAttribute('aria-expanded'),
      overflow: document.documentElement.scrollWidth > window.innerWidth,
    };
  });

  expect(initial.toggleDisplay).not.toBe('none');
  expect(initial.toggleInView).toBe(true);
  // Cerrado: el panel queda fuera de la pantalla (translateX(100%)).
  expect(initial.panelX).toBeGreaterThanOrEqual(390);
  expect(initial.expanded).toBe('false');
  expect(initial.overflow).toBe(false);

  await page.locator('#mobile-chat-toggle').click();
  await expect(page.locator('#chat-panel')).toHaveClass(/mobile-open/);
  await expect(page.locator('#mobile-chat-toggle')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#mobile-backdrop')).toHaveClass(/active/);

  // Abierto: entra completo en el viewport de 390 px y sin scroll horizontal.
  await expect.poll(async () => page.evaluate(() => {
    const r = document.getElementById('chat-panel').getBoundingClientRect();
    return r.width > 0 && r.left >= -0.5 && r.right <= window.innerWidth + 0.5 &&
      document.documentElement.scrollWidth <= window.innerWidth;
  })).toBe(true);

  // El chat funciona en móvil: un comando local crea el punto y responde.
  await page.fill('#chat-input', 'añade un punto en Madrid');
  await page.click('#chat-send');
  await page.waitForFunction(() => window.__added.length === 1);
  await expect(page.locator('#chat-messages')).toContainText('Madrid');

  // Cierre tocando el overlay y de nuevo con Escape.
  await page.locator('#mobile-backdrop').click({ position: { x: 5, y: 300 } });
  await expect(page.locator('#chat-panel')).not.toHaveClass(/mobile-open/);
  await expect(page.locator('#mobile-chat-toggle')).toHaveAttribute('aria-expanded', 'false');

  await page.locator('#mobile-chat-toggle').click();
  await expect(page.locator('#chat-panel')).toHaveClass(/mobile-open/);
  await page.keyboard.press('Escape');
  await expect(page.locator('#chat-panel')).not.toHaveClass(/mobile-open/);
  await expect(page.locator('#mobile-chat-toggle')).toHaveAttribute('aria-expanded', 'false');
});
