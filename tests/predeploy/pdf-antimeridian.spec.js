const { test, expect } = require('@playwright/test');
const { openArea, chooseArea, chooseLayer } = require('./helpers/pdf-area');

// Regresión del antimeridiano y de los mapas oceánicos/polares en el estudio
// PDF: un mapa de puntos del Pacífico no debe encuadrarse como el mundo entero,
// un encuadre 175 → 185 debe incluir lo que está a −179, la «Vista actual» con
// el mapa dado la vuelta (west > east) debe conservar la franja, y el selector
// de zona no puede crear un rectángulo de 360° al elegir cerca del borde.

const EXTERNAL = /^https?:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)/;

function island(name, group, color, lon, lat) {
  return {
    type: 'Feature',
    properties: {
      _manaName: name,
      _manaColor: color,
      Dato: 'Isla de prueba',
      _manaGroupName: group,
      _manaGroupId: group.toLowerCase(),
      _manaEmojiSize: 30,
      markerType: 'emoji_mountain',
      _manaMarkerType: 'emoji_mountain',
      _manaLabelStyle: { enabled: true, field: '_manaName', haloWidth: 2 },
    },
    geometry: { type: 'Point', coordinates: [lon, lat] },
  };
}

// Dos islas a ambos lados de ±180: la caja plana de las dos abarca 359°, así
// que el encuadre debe compactarse a la franja real de poco más de un grado.
const PACIFIC = {
  type: 'FeatureCollection',
  features: [
    island('Isla Este', 'Pacífico', '#7fb3d5', 179.4, 8),
    island('Isla Oeste', 'Pacífico', '#f0a868', -179.6, 12),
    // En el centro de la franja: da holgura para que su etiqueta quepa.
    island('Isla Centro', 'Pacífico', '#9fb98a', 180, 10),
  ],
};

// Mismo mapa con una isla lejana que sí queda fuera de una vista 170 → −170.
const PACIFIC_WIDE = {
  type: 'FeatureCollection',
  features: PACIFIC.features.concat([island('Isla Lejana', 'Pacífico', '#c98474', -160, 10)]),
};

// Mapa mundial: puntos repartidos por todo el círculo, incluidos ambos lados
// del antimeridiano. No debe compactarse a una franja.
const WORLD = {
  type: 'FeatureCollection',
  features: [
    island('Norte', 'Mundo', '#7fb3d5', 0, 40),
    island('Este', 'Mundo', '#f0a868', 90, 0),
    island('Oeste', 'Mundo', '#c98474', -90, 0),
    island('Antimeridiano', 'Mundo', '#9fb98a', 180, -40),
    island('Antimeridiano Oeste', 'Mundo', '#7fb3d5', -180, 40),
  ],
};

// Un poliedro partido en dos por el antimeridiano, como lo publican las
// fuentes reales (Fiyi): la caja plana abarca 359,2° y debe compactarse.
const FIJI = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: {
        _manaName: 'Fiyi',
        _manaColor: '#7fb3d5',
        Dato: 'Archipiélago',
        _manaGroupName: 'Oceanía',
        _manaGroupId: 'oceania',
        _manaLabelStyle: { enabled: true, field: '_manaName', haloWidth: 2 },
      },
      geometry: {
        type: 'MultiPolygon',
        coordinates: [
          [[[179.2, -18], [180, -18], [180, -16], [179.2, -16], [179.2, -18]]],
          [[[-180, -18], [-179.2, -18], [-179.2, -16], [-180, -16], [-180, -18]]],
        ],
      },
    },
  ],
};

// Puntos polares: el límite de Mercator (±85,05°) debe recortar la latitud y
// no producir un encuadre inválido (NaN/Infinity) ni una hoja en blanco.
const POLAR = {
  type: 'FeatureCollection',
  features: [
    island('Polo Norte', 'Ártico', '#7fb3d5', 20, 90),
    island('Polo Sur', 'Antártida', '#c98474', -60, -90),
    island('Círculo Polar', 'Ártico', '#f0a868', 100, 66.5),
  ],
};

async function boot(page, geo, view) {
  await page.route(EXTERNAL, (route) => route.abort());
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ url: '/css/pdf-export.css' });
  await page.evaluate(({ geo: g, view: v }) => {
    window.LANG = 'es';
    window.getProjectName = () => 'Mapa de prueba';
    window.getEnrichedGeoJSON = () => JSON.parse(JSON.stringify(g));
    window.map = {
      getBounds: () => ({
        getWest: () => v.west,
        getSouth: () => v.south,
        getEast: () => v.east,
        getNorth: () => v.north,
      }),
    };
  }, { geo, view: view || { west: -20, south: -20, east: 20, north: 20 } });
  await page.addScriptTag({ url: '/js/pdf-export.js' });
  await page.evaluate(() => window.openPdfExport());
  await expect(page.locator('#pdfx-modal')).toBeVisible();
  await expect(page.locator('#pdfx-preview img')).toHaveCount(1, { timeout: 15_000 });
}

async function previewSvg(page) {
  return page.evaluate(async () => {
    const img = document.querySelector('#pdfx-preview img');
    if (!img || !img.src) return '';
    const res = await fetch(img.src);
    return res.text();
  });
}

async function frameBounds(page) {
  return page.evaluate(() => {
    const b = window.ManaPdfExport._debug.last.mapFrameBounds;
    return b ? JSON.parse(JSON.stringify(b)) : null;
  });
}

test('a Pacific point map frames the antimeridian strip, not the whole world', async ({ page }) => {
  await boot(page, PACIFIC);
  await expect.poll(() => frameBounds(page), { timeout: 15_000 }).not.toBeNull();
  const b = await frameBounds(page);

  // 179,4 → 180,4: poco más de un grado, no los 340° de la caja plana.
  expect(b.minX).toBeGreaterThan(179);
  expect(b.maxX).toBeLessThan(181.5);
  expect(b.maxX - b.minX).toBeLessThan(5);

  // Las islas se dibujan y se rotulan dentro de la franja.
  const svg = await previewSvg(page);
  expect(svg).not.toContain('Sin vista previa');
  expect(svg).toContain('Isla Centro');
  expect(svg).toContain('3 elementos');
});

test('a frame crossing ±180 includes the features on the far side', async ({ page }) => {
  await boot(page, PACIFIC_WIDE);
  const ctx = await page.evaluate(() => {
    const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * 180 / Math.PI;
    // 175 → 185 es la misma franja que 175 → −175; Isla Oeste vive en −179,6.
    const out = window.ManaPdfExport.buildContext({
      minX: 175, maxX: 185, minY: mercY(0), maxY: mercY(20),
    });
    return {
      count: out.stats.count,
      names: out.feats.map((f) => f.properties._manaName),
      rows: out.rows.map((r) => r.name),
      legend: out.legend.steps.map((s) => s.label),
      world: out.world,
      crossing: out.crossing,
    };
  });
  expect(ctx.names.sort()).toEqual(['Isla Centro', 'Isla Este', 'Isla Oeste']);
  expect(ctx.count).toBe(3);
  expect(ctx.rows.sort()).toEqual(['Pacífico']);
  expect(ctx.legend.sort()).toEqual(['Pacífico']);
  expect(ctx.world).toBe(false);
  expect(ctx.crossing).toBe(0);
});

test('the current view keeps a wrapped Leaflet rectangle (west > east)', async ({ page }) => {
  // El editor puede devolver la vista como 170 → −170 al dar la vuelta.
  await boot(page, PACIFIC_WIDE, { west: 170, south: 0, east: -170, north: 20 });
  await chooseArea(page, 'view');
  await expect(page.locator('[data-area="view"]')).toHaveClass(/on/);

  await expect.poll(() => frameBounds(page), { timeout: 15_000 }).not.toBeNull();
  const b = await frameBounds(page);
  expect(b.minX).toBeCloseTo(170, 3);
  expect(b.maxX).toBeCloseTo(190, 3);
  expect(b.maxX - b.minX).toBeCloseTo(20, 3);

  const svg = await previewSvg(page);
  expect(svg).toContain('Isla Este');
  expect(svg).toContain('Isla Oeste');
  expect(svg).not.toContain('Isla Lejana');
});

test('the region picker does not build a world-wide rectangle near ±180', async ({ page }) => {
  await boot(page, PACIFIC);
  await chooseArea(page, 'region');
  await expect(page.locator('#pdfx-picker')).toBeVisible();

  const mapBox = await page.locator('#pdfx-picker-map').boundingBox();
  await page.mouse.move(mapBox.x + mapBox.width * 0.1, mapBox.y + mapBox.height * 0.2);
  await page.mouse.down();
  await page.mouse.move(mapBox.x + mapBox.width * 0.9, mapBox.y + mapBox.height * 0.8, { steps: 10 });
  await page.mouse.up();
  await expect(page.locator('#pdfx-picker-note')).toHaveText('Zona seleccionada');
  await page.locator('[data-picker-apply]').click();
  await expect(page.locator('#pdfx-picker')).toBeHidden();

  const region = await page.evaluate(() => {
    const b = window.ManaPdfExport._debug.last.regionBounds;
    return b ? JSON.parse(JSON.stringify(b)) : null;
  });
  expect(region).not.toBeNull();
  expect(region.maxX - region.minX).toBeLessThan(6);
  expect(region.minX).toBeGreaterThan(178);
  expect(region.maxX).toBeLessThan(182);

  // Solo entra la isla central (las otras dos viven en los extremos verticales
  // del mapa), pero el encuadre es la franja elegida, no el mundo entero.
  const svg = await previewSvg(page);
  expect(svg).toContain('Isla Centro');
  expect(svg).toContain('1 elementos');
  expect(region.maxX - region.minX).toBeLessThan(10);
});

test('the published viewer normalizes a wrapped view rectangle', async ({ page }) => {
  await page.route(EXTERNAL, (route) => route.abort());
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ url: '/css/pdf-export.css' });
  await page.evaluate((geo) => {
    window.LANG = 'es';
    window.__publicGeo = geo;
  }, PACIFIC_WIDE);
  await page.addScriptTag({ url: '/js/pdf-export.js' });
  await page.evaluate(() => window.ManaPdfExport.openPublic({
    geo: window.__publicGeo,
    title: 'Pacífico',
    source: 'Fuente de prueba',
    date: '2026',
    // MapLibre devuelve el mismo rectángulo cruzado que Leaflet.
    viewBounds: () => ({ west: 170, south: 0, east: -170, north: 20 }),
  }));
  await expect(page.locator('#pdfx-modal')).toBeVisible();
  await expect(page.locator('#pdfx-preview img')).toHaveCount(1, { timeout: 15_000 });
  await chooseArea(page, 'view');
  await expect(page.locator('[data-area="view"]')).toHaveClass(/on/);

  await expect.poll(() => frameBounds(page), { timeout: 15_000 }).not.toBeNull();
  const b = await frameBounds(page);
  expect(b.minX).toBeCloseTo(170, 3);
  expect(b.maxX).toBeCloseTo(190, 3);

  const svg = await previewSvg(page);
  expect(svg).toContain('Isla Este');
  expect(svg).toContain('Isla Oeste');
  expect(svg).not.toContain('Isla Lejana');
});

test('a polygon split by the antimeridian stays in one compact frame', async ({ page }) => {
  await boot(page, FIJI);
  await expect.poll(() => frameBounds(page), { timeout: 15_000 }).not.toBeNull();
  const b = await frameBounds(page);
  expect(b.minX).toBeCloseTo(179.2, 2);
  expect(b.maxX).toBeCloseTo(180.8, 2);
  expect(b.maxX - b.minX).toBeLessThan(3);

  const svg = await previewSvg(page);
  expect(svg).not.toContain('Sin vista previa');
  expect(svg).toContain('Fiyi');
  expect(svg).not.toContain('NaN');
});

test('a genuinely worldwide map keeps its −180 → 180 frame', async ({ page }) => {
  await boot(page, WORLD);
  await expect.poll(() => frameBounds(page), { timeout: 15_000 }).not.toBeNull();
  const b = await frameBounds(page);
  expect(b.minX).toBeCloseTo(-180, 3);
  expect(b.maxX).toBeCloseTo(180, 3);
  expect(b.maxX - b.minX).toBeCloseTo(360, 3);
});

test('polar points render with a valid Mercator frame instead of a blank sheet', async ({ page }) => {
  await boot(page, POLAR);
  await expect.poll(() => frameBounds(page), { timeout: 15_000 }).not.toBeNull();
  const b = await frameBounds(page);
  for (const v of [b.minX, b.maxX, b.minY, b.maxY]) expect(Number.isFinite(v)).toBe(true);
  // La latitud vive en el límite de Mercator: 90° se recorta a ±85,05°.
  expect(b.minY).toBeGreaterThanOrEqual(-180.1);
  expect(b.maxY).toBeLessThanOrEqual(180.1);

  const svg = await previewSvg(page);
  expect(svg).not.toContain('Sin vista previa');
  expect(svg).toContain('Círculo Polar');
  expect(svg).toContain('3 elementos');
  expect(svg).not.toContain('NaN');
});

// Un mapamundi real repartido por todo el círculo. En una hoja apaisada el
// mundo cabe a lo ancho con holgura; debe pintarse UNA vez, no replicado en
// los márgenes por las copias de envolvimiento del antimeridiano.
function worldBox(name, color, lon0, lon1, lat0, lat1) {
  return {
    type: 'Feature',
    properties: {
      _manaName: name,
      _manaColor: color,
      Dato: 'Zona de prueba',
      _manaGroupName: 'Mundo',
      _manaGroupId: 'mundo',
      _manaLabelStyle: { enabled: true, field: '_manaName', haloWidth: 2 },
    },
    geometry: {
      type: 'Polygon',
      coordinates: [[[lon0, lat0], [lon1, lat0], [lon1, lat1], [lon0, lat1], [lon0, lat0]]],
    },
  };
}
const WORLD_WIDE = {
  type: 'FeatureCollection',
  features: [
    worldBox('América', '#7fb3d5', -180, -100, 10, 60),
    worldBox('Europa', '#f0a868', -20, 40, 30, 65),
    worldBox('África', '#543005', -10, 50, -35, 10),
    worldBox('Asia', '#c98474', 60, 140, 10, 60),
    worldBox('Oceanía', '#9fb98a', 145, 180, -30, 10),
  ],
};

test('a world map fitted to a landscape sheet is drawn once, not repeated', async ({ page }) => {
  await boot(page, WORLD_WIDE);
  await page.locator('[data-orientation="landscape"]').click();
  await expect(page.locator('#pdfx-caption')).toContainText('horizontal');

  const subpaths = await page.evaluate(async () => {
    const img = document.querySelector('#pdfx-preview img');
    const text = await (await fetch(img.src)).text();
    const holder = document.createElement('div');
    holder.style.cssText = 'position:absolute;left:-9999px;top:0;visibility:hidden';
    holder.innerHTML = text;
    document.body.appendChild(holder);
    const colors = ['#7fb3d5', '#f0a868', '#543005', '#c98474', '#9fb98a'];
    const out = {};
    colors.forEach(function (color) {
      const path = Array.from(holder.querySelectorAll('path')).find(function (p) {
        return (p.getAttribute('fill') || '').toLowerCase() === color;
      });
      out[color] = path ? (path.getAttribute('d').match(/M/g) || []).length : 0;
    });
    holder.remove();
    return out;
  });
  // Cada país/región es un único polígono: una sola subruta «M» por color.
  expect(subpaths).toEqual({ '#7fb3d5': 1, '#f0a868': 1, '#543005': 1, '#c98474': 1, '#9fb98a': 1 });
});
