const { test, expect } = require('@playwright/test');

// Regresión de BACKLOG «AI-12 · Capas, etiquetas, rampas y leyendas por IA»:
// rampa monocromática ordenada por el dato (claro→oscuro), etiquetas con
// `_manaLabelStyle` completo y haloWidth >= 2, capas creables/seleccionables y
// leyenda declarada con la forma que consume `buildLegendForKey`.

const EXTERNAL = /^https?:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com|cdn\.jsdelivr\.net)/;

async function boot(page) {
  await page.route(EXTERNAL, (route) => route.abort());
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });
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
    window.__undo = 0;
    window.__stats = 0;
    window.__saves = 0;
    window._manaGroupMeta = {};
    window._activeGroupId = null;
    window._manaGroupCounter = 0;
    window._manaLayerNameCounter = 0;
    window.pushUndo = function () { window.__undo++; };
    window.stats = function () { window.__stats++; };
    window.saveState = function () { window.__saves++; };
    window.setDrawColor = function (c) { window.drawColor = c; };
    window.showToast = function () {};
    window.makeMarkerIcon = function (color, type) { return { color: color, type: type }; };

    function FakeMarker(ll, opts) { this.latlng = ll; this.opts = opts || {}; this.options = this.opts; }
    FakeMarker.prototype.setIcon = function (icon) { this.opts.icon = icon; };
    FakeMarker.prototype.bindPopup = function () { return this; };
    FakeMarker.prototype.addTo = function (g) { g.addLayer(this); return this; };
    FakeMarker.prototype.toGeoJSON = function () { return { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [this.latlng[1], this.latlng[0]] } }; };

    function FakePolyline(coords, opts) { this.coords = coords; this.opts = opts || {}; this.options = this.opts; }
    FakePolyline.prototype.setStyle = function (style) { Object.assign(this.opts, style); Object.assign(this.options, style); return this; };
    FakePolyline.prototype.addTo = function (g) { g.addLayer(this); return this; };
    FakePolyline.prototype.toGeoJSON = function () { return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: this.coords || [] } }; };

    function FakePolygon(coords, opts) { FakePolyline.call(this, coords, opts); this.geometryType = 'Polygon'; }
    FakePolygon.prototype = Object.create(FakePolyline.prototype);
    FakePolygon.prototype.constructor = FakePolygon;
    FakePolygon.prototype.toGeoJSON = function () {
      return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] } };
    };

    window.L = {
      Marker: FakeMarker,
      Polyline: FakePolyline,
      Polygon: FakePolygon,
      marker: function (ll, opts) { return new FakeMarker(ll, opts); },
      polygon: function (coords, opts) { return new FakePolygon(coords, opts); },
      polyline: function (coords, opts) { return new FakePolyline(coords, opts); },
      divIcon: function (o) { return o; },
    };
    window.map = {
      setView: function () {}, fitBounds: function () {}, zoomIn: function () {}, zoomOut: function () {},
      getCenter: function () { return { lat: 0, lng: 0 }; }, getZoom: function () { return 5; },
      on: function () {}, off: function () {}, once: function () {}, hasLayer: function () { return false; },
      removeLayer: function () {}, closePopup: function () {},
    };
    window.drawnItems = {
      layers: [],
      addLayer: function (l) { this.layers.push(l); },
      removeLayer: function (l) { this.layers = this.layers.filter((x) => x !== l); },
      clearLayers: function () { this.layers = []; },
      getBounds: function () { return {}; },
      eachLayer: function (cb) { this.layers.forEach(cb); },
    };
    window.addDrawnLayerToGroup = function (l) { drawnItems.addLayer(l); };
    window.getCurrentGeoJSON = function () {
      return { type: 'FeatureCollection', features: drawnItems.layers.map((l) => ({ type: 'Feature', properties: Object.assign({}, l._manaProperties || {}), geometry: l.toGeoJSON().geometry })) };
    };
  });
  await page.addScriptTag({ url: '/js/chat.js' });
  await page.addScriptTag({ url: '/js/categorize.js' });
  await page.evaluate(() => {
    window.geocode = async function () { return []; };
  });
}

async function seedPopulationLayer(page) {
  await page.evaluate(() => {
    window._manaGroupMeta = {
      1: {
        name: 'Provincias',
        color: '#999999',
        geometryType: 'polygon',
        allLayers: [],
        attrs: { 'Población': { type: 'number', values: new Set(['100', '200', '300', '400']) } },
        filter: [],
        hiddenLayers: new Set(),
        visible: true,
        labelStyle: null,
        labelMarkers: [],
      },
    };
    window._activeGroupId = 1;
    window.drawnItems.layers = [];
    [
      ['Toledo', 100],
      ['Cuenca', 200],
      ['Albacete', 300],
      ['Madrid', 400],
    ].forEach(function (row, i) {
      const layer = new L.Polygon([[i, 0], [i + 1, 0], [i + 1, 1], [i, 1]], { color: '#111111', fillColor: '#111111' });
      layer._manaName = row[0];
      layer._manaGroupId = 1;
      layer._manaGroupName = 'Provincias';
      layer._manaProperties = { name: row[0], 'Población': row[1] };
      layer.feature = { properties: layer._manaProperties, geometry: { type: 'Polygon' } };
      window._manaGroupMeta[1].allLayers.push(layer);
      window.drawnItems.addLayer(layer);
    });
  });
}

test('«colorea por población de claro a oscuro y añade leyenda» aplica una rampa ordenada y una leyenda válida', async ({ page }) => {
  await boot(page);
  await seedPopulationLayer(page);

  const r = await page.evaluate(async () => {
    const res = await processRegex('colorea por población de claro a oscuro y añade leyenda');
    const meta = window._manaGroupMeta[1];
    const layers = meta.allLayers.map((l) => ({
      name: l._manaName,
      value: l._manaProperties['Población'],
      color: l._manaColor,
      fill: l.opts.fillColor,
      border: l.opts.color,
      weight: l.opts.weight,
    }));
    return {
      res,
      metaColor: meta.color,
      categorization: meta.categorization,
      legend: window.MANA_LOADED_LEGEND,
      layers,
      undo: window.__undo,
      saves: window.__saves,
      stats: window.__stats,
      rampApi: !!(window.ManaMonoRamp && typeof window.ManaMonoRamp.buildMonoRamp === 'function'),
    };
  });

  expect(r.res.ok).toBe(true);
  expect(r.rampApi).toBe(true);
  expect(r.legend).toMatchObject({ key: 'Población', legendKey: 'Población', title: 'Población', legendTitle: 'Población', format: 'number' });
  expect(r.categorization).toMatchObject({ field: 'Población', mode: 'graduated', direction: 'light-to-dark' });
  expect(r.undo).toBeGreaterThanOrEqual(1);
  expect(r.saves).toBeGreaterThanOrEqual(1);
  expect(r.stats).toBeGreaterThanOrEqual(1);

  // Orden monótono claro→oscuro por el dato.
  const byValue = r.layers.slice().sort((a, b) => a.value - b.value);
  expect(byValue[0].color).toBe(r.categorization.ramp[0]);
  expect(byValue[byValue.length - 1].color).toBe(r.categorization.ramp[r.categorization.ramp.length - 1]);
  expect(new Set(byValue.map((l) => l.color)).size).toBeGreaterThanOrEqual(3);
  expect(byValue.every((l) => l.color === l.fill)).toBe(true);
  // Borde blanco fino de coropleta.
  expect(byValue.every((l) => l.border === '#ffffff' && l.weight === 1)).toBe(true);
  // Luminancia decreciente con el valor.
  const lum = (hex) => {
    const h = hex.replace('#', '');
    return (parseInt(h.slice(0, 2), 16) * 0.299 + parseInt(h.slice(2, 4), 16) * 0.587 + parseInt(h.slice(4, 6), 16) * 0.114);
  };
  for (let i = 1; i < byValue.length; i++) {
    expect(lum(byValue[i].color)).toBeLessThanOrEqual(lum(byValue[i - 1].color));
  }
});

test('English phrase and aliases resolve the field and declare the legend', async ({ page }) => {
  await boot(page);
  await seedPopulationLayer(page);

  const r = await page.evaluate(async () => {
    const res = await processRegex('color by population from light to dark and add legend');
    return { res, legend: window.MANA_LOADED_LEGEND, cat: window._manaGroupMeta[1].categorization };
  });

  expect(r.res.ok).toBe(true);
  expect(r.cat.field).toBe('Población');
  expect(r.legend.key).toBe('Población');
  expect(r.legend.legendTitle).toBe('Población');
});

test('set_layer_labels applies a complete _manaLabelStyle and enforces haloWidth >= 2', async ({ page }) => {
  await boot(page);
  await seedPopulationLayer(page);

  const r = await page.evaluate(() => {
    const res = toolActions.set_layer_labels({
      field: 'población',
      halo_width: 1,
      font_size: 15,
      font_weight: 'bold',
      font_style: 'italic',
      color: '#111111',
      halo_color: '#ffffff',
      opacity: 0.9,
      offset_x: 4,
      offset_y: -12,
      placement: 'always',
    });
    const style = window._manaGroupMeta[1].labelStyle;
    return { res, style };
  });

  expect(r.res.ok).toBe(true);
  expect(r.style).toMatchObject({
    enabled: true,
    field: 'Población',
    fontSize: 15,
    fontWeight: 'bold',
    fontStyle: 'italic',
    color: '#111111',
    haloColor: '#ffffff',
    opacity: 0.9,
    offsetX: 4,
    offsetY: -12,
    placement: 'always',
  });
  expect(r.style.haloWidth).toBeGreaterThanOrEqual(2);
  for (const key of ['enabled', 'field', 'fontFamily', 'fontSize', 'color', 'fontWeight', 'fontStyle', 'haloColor', 'haloWidth', 'opacity', 'offsetX', 'offsetY', 'placement']) {
    expect(r.style).toHaveProperty(key);
  }

  const off = await page.evaluate(() => toolActions.set_layer_labels({ enabled: false }));
  expect(off.ok).toBe(true);
  expect(off.enabled).toBe(false);
});

test('invalid field fails cleanly without mutating or pushing undo', async ({ page }) => {
  await boot(page);
  await seedPopulationLayer(page);

  const r = await page.evaluate(() => ({
    ramp: toolActions.apply_color_ramp({ field: 'no_existe' }),
    labels: toolActions.set_layer_labels({ field: 'no_existe' }),
    legend: toolActions.set_legend({ key: 'no_existe' }),
    undo: window.__undo,
    saves: window.__saves,
  }));

  expect(r.ramp.ok).toBe(false);
  expect(r.labels.ok).toBe(false);
  expect(r.legend.ok).toBe(false);
  expect(r.undo).toBe(0);
  expect(r.saves).toBe(0);
});

test('create_layer, select_layer and list_layers manage layers and the active layer', async ({ page }) => {
  await boot(page);

  const r = await page.evaluate(() => {
    const created = toolActions.create_layer({ name: 'Ciudades', geometry_type: 'point' });
    const created2 = toolActions.create_layer({ name: 'Rutas', geometry_type: 'line' });
    const selected = toolActions.select_layer({ layer: 'Ciudades' });
    const list = toolActions.list_layers();
    return {
      created, created2, selected, list,
      active: window._activeGroupId,
      groups: Object.keys(window._manaGroupMeta).map((gid) => ({ id: gid, name: window._manaGroupMeta[gid].name, type: window._manaGroupMeta[gid].geometryType })),
    };
  });

  expect(r.created.ok).toBe(true);
  expect(r.created2.ok).toBe(true);
  expect(r.groups).toEqual([
    { id: '1', name: 'Ciudades', type: 'point' },
    { id: '2', name: 'Rutas', type: 'line' },
  ]);
  expect(r.selected.ok).toBe(true);
  expect(String(r.active)).toBe('1');
  expect(r.list.total).toBe(2);
  expect(r.list.layers[0]).toMatchObject({ name: 'Ciudades', type: 'point', active: true });
  expect(r.list.layers[1]).toMatchObject({ name: 'Rutas', type: 'line', active: false });

  const missing = await page.evaluate(() => toolActions.select_layer({ layer: 'Nope' }));
  expect(missing.ok).toBe(false);
});

test('real editor: ramp renders the legend and exports complete _manaLabelStyle', async ({ page }) => {
  test.setTimeout(120000);
  // El editor real carga Leaflet/MapLibre desde unpkg: no se aborta esa CDN.
  await page.route(/^https?:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|cdn\.jsdelivr\.net)/, (route) => route.abort());
  await page.goto('/map/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(
    () => typeof map !== 'undefined' && typeof loadGeoJSON === 'function' &&
      typeof processRegex === 'function' && typeof _manaGroupMeta !== 'undefined',
    null,
    { timeout: 60000 }
  );

  const r = await page.evaluate(async () => {
    manaAlert = function () {};
    const features = [
      ['Toledo', 100], ['Cuenca', 200], ['Albacete', 300], ['Madrid', 400],
    ].map(function (row, i) {
      const x = -4 + i;
      return {
        type: 'Feature',
        properties: {
          name: row[0], _manaName: row[0], 'Población': row[1],
          _manaColor: '#999999', _manaGroupName: 'ProvinciasTest',
        },
        geometry: { type: 'Polygon', coordinates: [[[x, 40], [x + 0.5, 40], [x + 0.5, 40.5], [x, 40], [x, 40]]] },
      };
    });
    await loadGeoJSON({ type: 'FeatureCollection', features: features }, 'ProvinciasTest');
    const gid = Object.keys(_manaGroupMeta).find((id) => _manaGroupMeta[id].name === 'ProvinciasTest');
    _activeGroupId = gid;
    const rampRes = await processRegex('colorea por población de claro a oscuro y añade leyenda');
    const labelsRes = toolActions.set_layer_labels({ field: 'población' });
    const legendEl = document.getElementById('map-legend');
    const geo = getEnrichedGeoJSON();
    return {
      gid: gid,
      rampRes: rampRes,
      labelsRes: labelsRes,
      legend: window.MANA_LOADED_LEGEND,
      legendHtml: legendEl ? legendEl.innerHTML : '',
      cat: _manaGroupMeta[gid].categorization,
      labelStyle: _manaGroupMeta[gid].labelStyle,
      geoLegend: { key: geo.legendKey, title: geo.legendTitle, format: geo.legendFormat },
      featureLabelStyles: geo.features.map((f) => f.properties._manaLabelStyle),
      featureNames: geo.features.map((f) => f.properties._manaName),
      colors: geo.features.map((f) => f.properties._manaColor),
    };
  });

  expect(r.rampRes.ok).toBe(true);
  expect(r.labelsRes.ok).toBe(true);
  expect(r.legend).toMatchObject({ key: 'Población', title: 'Población', format: 'number' });
  expect(r.legendHtml).toContain('Población');
  expect(r.legendHtml).toMatch(/map-legend-ramp|featured-legend|map-legend-item/);
  expect(r.cat.field).toBe('Población');
  expect(r.labelStyle.haloWidth).toBeGreaterThanOrEqual(2);
  expect(r.geoLegend).toEqual({ key: 'Población', title: 'Población', format: 'number' });
  expect(r.featureLabelStyles.length).toBe(4);
  expect(r.featureLabelStyles.every((s) => s && s.enabled && s.haloWidth >= 2)).toBe(true);
  expect(r.featureNames).toEqual(['Toledo', 'Cuenca', 'Albacete', 'Madrid']);
  expect(new Set(r.colors).size).toBeGreaterThanOrEqual(3);
});

test('tools are exposed to the AI with schemas', async ({ page }) => {
  await boot(page);
  const r = await page.evaluate(() => {
    const byName = {};
    AI_TOOLS.forEach((t) => { if (t.function) byName[t.function.name] = t.function; });
    return {
      names: Object.keys(byName),
      rampProps: Object.keys(byName.apply_color_ramp.parameters.properties),
      labelProps: Object.keys(byName.set_layer_labels.parameters.properties),
      legendProps: Object.keys(byName.set_legend.parameters.properties),
    };
  });
  expect(r.names).toEqual(expect.arrayContaining(['create_layer', 'select_layer', 'list_layers', 'set_layer_labels', 'apply_color_ramp', 'set_legend']));
  expect(r.rampProps).toEqual(expect.arrayContaining(['field', 'direction', 'color', 'legend']));
  expect(r.labelProps).toEqual(expect.arrayContaining(['enabled', 'field', 'halo_width', 'halo_color', 'font_size', 'placement']));
  expect(r.legendProps).toEqual(expect.arrayContaining(['key', 'title', 'format']));
});
