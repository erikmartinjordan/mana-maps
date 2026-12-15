const { test, expect } = require('@playwright/test');

// Regresión de topónimos en el PDF (BACKLOG «Topónimos en español»):
// - en mapas `lang:es`, la etiqueta visible es `_manaName` y, si falta, `País`;
//   nunca el `name` inglés de Natural Earth;
// - los nombres oficiales largos se abrevian con criterio editorial;
// - el diccionario EN→ES cubre los mapas que solo traen `name`.
// El idioma del mapa llega en el contexto público (galería) y, en el editor,
// coincide con el idioma de la interfaz.

const EXTERNAL = /^https?:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)/;

function square(name, color, x, y, extra) {
  return {
    type: 'Feature',
    properties: Object.assign({
      _manaName: name,
      _manaColor: color,
      Dato: 'Zona de prueba',
      _manaGroupName: 'Regiones',
      _manaGroupId: 'regiones',
    }, extra || {}),
    geometry: {
      type: 'Polygon',
      coordinates: [[[x, y], [x + 18, y], [x + 18, y + 18], [x, y + 18], [x, y]]],
    },
  };
}

async function boot(page, geo) {
  await page.route(EXTERNAL, (route) => route.abort());
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ url: '/css/pdf-export.css' });
  await page.evaluate((payload) => {
    window.__events = [];
    window.trackEvent = (name, params) => window.__events.push({ name, params });
    window.LANG = 'es';
    window.getProjectName = () => 'Mapa de topónimos';
    window.getEnrichedGeoJSON = () => JSON.parse(JSON.stringify(payload));
  }, geo);
  await page.addScriptTag({ url: '/js/toponyms.js' });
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

test('Spanish maps label with _manaName/País and abbreviate long toponyms', async ({ page }) => {
  const geo = {
    type: 'FeatureCollection',
    features: [
      // Marco invisible: da margen al encuadre para que la primera etiqueta
      // no caiga contra el borde de la hoja.
      square('Marco O', '#ffffff', -180, -60, {
        _manaLabelStyle: { enabled: false },
      }),
      square('Marco E', '#ffffff', 160, -60, {
        _manaLabelStyle: { enabled: false },
      }),
      square('Estados Unidos', '#7fb3d5', -100, 30, {
        name: 'United States of America',
        _manaLabelStyle: { enabled: true, field: 'name' },
      }),
      square('República Democrática del Congo', '#8fbf9f', -20, 30, {
        name: 'Democratic Republic of the Congo',
        _manaLabelStyle: { enabled: true, field: 'name' },
      }),
      square('Nueva York', '#f0a868', 60, -30, {
        name: 'New York',
        'País': 'Estados Unidos',
        _manaLabelStyle: { enabled: true, field: 'name' },
      }),
      // Sin `_manaName` ni `País`: el diccionario traduce la etiqueta fuente.
      square('Francia', '#c98474', 120, 30, {
        _manaName: null,
        name: 'France',
        _manaLabelStyle: { enabled: true, field: 'name' },
      }),
    ],
  };
  await boot(page, geo);
  const svg = await previewSvg(page);

  // `name` es la etiqueta fuente de Natural Earth: en un mapa lang:es manda
  // `_manaName` y nunca se pinta el topónimo inglés.
  expect(svg).toContain('Estados Unidos');
  expect(svg).not.toContain('United States of America');
  expect(svg).toContain('Nueva York');
  expect(svg).not.toContain('New York');
  expect(svg).toContain('Francia');
  expect(svg).not.toContain('>France<');

  // Los nombres oficiales largos se abrevian con criterio editorial.
  expect(svg).toContain('Rep. Dem. del Congo');
  expect(svg).not.toContain('República Democrática del Congo');
  expect(svg).not.toContain('Democratic Republic of the Congo');
});

test('shared toponym helper resolves _manaName/País and abbreviates long names', async ({ page }) => {
  await page.route(EXTERNAL, (route) => route.abort());
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });
  await page.addScriptTag({ url: '/js/toponyms.js' });

  const labels = await page.evaluate(() => {
    const api = window.ManaToponyms;
    return {
      manaNameWins: api.featureLabel({ _manaName: 'Estados Unidos', name: 'United States of America' }, 'es'),
      paisFallback: api.featureLabel({ 'País': 'Estados Unidos', name: 'United States of America' }, 'es'),
      sourceTranslation: api.featureLabel({ name: 'Germany' }, 'es'),
      abbreviation: api.featureLabel({ _manaName: 'República Democrática del Congo' }, 'es'),
      fullName: api.featureLabel({ _manaName: 'República Democrática del Congo' }, 'es', { abbreviate: false }),
      englishMap: api.featureLabel({ name: 'Germany' }, 'en'),
      river: api.featureLabel({ _manaName: 'Congo' }, 'es', { line: true }),
      city: api.featureLabel({ _manaName: 'Nueva York', name: 'New York' }, 'es'),
      localizedField: api.localizeToponym('Netherlands', 'es'),
    };
  });

  // El editor, el globo, la galería, la imagen para compartir y el PDF usan el
  // mismo resolvedor: `_manaName` manda, `País` es el respaldo y el `name`
  // inglés solo se usa si no hay etiqueta visible.
  expect(labels.manaNameWins).toBe('Estados Unidos');
  expect(labels.paisFallback).toBe('Estados Unidos');
  expect(labels.sourceTranslation).toBe('Alemania');
  expect(labels.abbreviation).toBe('Rep. Dem. del Congo');
  expect(labels.fullName).toBe('República Democrática del Congo');
  expect(labels.englishMap).toBe('Germany');
  // «Congo» es el nombre propio de un río: no se traduce ni se abrevia.
  expect(labels.river).toBe('Congo');
  expect(labels.city).toBe('Nueva York');
  expect(labels.localizedField).toBe('Países Bajos');
});

test('share card labels honour the published map language', async ({ page }) => {
  await page.route(EXTERNAL, (route) => route.abort());
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => { window.LANG = 'en'; });
  await page.addScriptTag({ url: '/js/toponyms.js' });
  await page.addScriptTag({ url: '/js/share-card.js' });

  const svg = await page.evaluate(() => {
    const feat = (name, x, value, extra) => ({
      type: 'Feature',
      properties: Object.assign({
        _manaName: name,
        _manaColor: '#7fb3d5',
      }, extra || {}, { Superficie: value }),
      geometry: {
        type: 'Polygon',
        coordinates: [[[x, 0], [x + 15, 0], [x + 15, 12], [x, 12], [x, 0]]],
      },
    });
    return window.ManaShareCard.build({
      title: 'Mapa de prueba',
      valueKey: 'Superficie',
      legendFormat: 'number',
      lang: 'es',
      geojson: {
        type: 'FeatureCollection',
        features: [
          feat('Estados Unidos', -100, 300, { name: 'United States of America' }),
          feat('República Democrática del Congo', -20, 200, { name: 'Democratic Republic of the Congo' }),
          feat('Alemania', 60, 100, { name: 'Germany' }),
        ],
      },
    });
  });

  expect(svg).toContain('Estados Unidos ·');
  expect(svg).toContain('Rep. Dem. del Congo ·');
  expect(svg).toContain('Alemania ·');
  expect(svg).not.toContain('United States of America');
  expect(svg).not.toContain('Democratic Republic of the Congo');
  expect(svg).not.toContain('Germany ·');
});

test('public PDF honours the published map language', async ({ page }) => {
  // Un mapa publicado `lang:es` con solo etiqueta fuente inglesa: el contexto
  // público entrega el idioma del documento y el PDF traduce el topónimo.
  const geo = {
    type: 'FeatureCollection',
    features: [
      square(null, '#8fbf9f', -30, 0, {
        _manaName: null,
        name: 'Germany',
        _manaLabelStyle: { enabled: true, field: 'name' },
      }),
    ],
  };
  await page.route(EXTERNAL, (route) => route.abort());
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ url: '/css/pdf-export.css' });
  await page.evaluate((payload) => {
    window.__events = [];
    window.trackEvent = (name, params) => window.__events.push({ name, params });
    window.LANG = 'en';
  }, geo);
  await page.addScriptTag({ url: '/js/toponyms.js' });
  await page.addScriptTag({ url: '/js/pdf-export.js' });
  const opened = await page.evaluate((payload) => window.ManaPdfExport.openPublic({
    geo: payload,
    title: 'Mapa publicado',
    lang: 'es',
  }), geo);
  expect(opened).toBe(true);
  await expect(page.locator('#pdfx-preview img')).toHaveCount(1, { timeout: 15_000 });
  const svg = await previewSvg(page);
  expect(svg).toContain('Alemania');
  expect(svg).not.toContain('Germany');
});
