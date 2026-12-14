const { test, expect } = require('@playwright/test');
const { openArea, chooseArea, chooseLayer } = require('./helpers/pdf-area');

// Regresión de «Robustez de datos de entrada» (BACKLOG): un GeoJSON importado
// puede traer coordenadas fuera de rango, colores inválidos, capas ocultas,
// elementos sin geometría o etiquetas a medio configurar. La exportación nunca
// debe producir un PDF en blanco sin explicación: limpia los datos, avisa en el
// pie de lo corregido y, si el encuadre se queda sin elementos, ofrece volver al
// mapa completo.

const EXTERNAL = /^https?:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)/;

const LABEL_OK = { enabled: true, field: '_manaName', haloWidth: 2 };

// GeoJSON con todos los casos del BACKLOG mezclados.
const DIRTY_GEO = {
  type: 'FeatureCollection',
  features: [
    // 1. Válida: polígono con etiqueta completa.
    {
      type: 'Feature',
      properties: {
        _manaName: 'Europa',
        _manaColor: '#7fb3d5',
        Superficie: 42,
        Dato: 'Zona de prueba',
        _manaGroupName: 'Regiones',
        _manaGroupId: 'regiones',
        _manaLabelStyle: LABEL_OK,
      },
      geometry: { type: 'Polygon', coordinates: [[[-10, 36], [30, 36], [30, 58], [-10, 58], [-10, 36]]] },
    },
    // 2. Punto fuera de rango (latitud 95): se omite.
    {
      type: 'Feature',
      properties: { _manaName: 'Fuera de rango', _manaColor: '#f0a868', Dato: 'Punto roto' },
      geometry: { type: 'Point', coordinates: [200, 95] },
    },
    // 3. Color inválido: se corrige al color de marca en el render.
    {
      type: 'Feature',
      properties: { _manaName: 'Color roto', _manaColor: 'rgb(', Dato: 'Punto con color inválido' },
      geometry: { type: 'Point', coordinates: [10, 10] },
    },
    // 4. Sin geometría: se omite.
    {
      type: 'Feature',
      properties: { _manaName: 'Sin geometría', _manaColor: '#7fb3d5', Dato: 'Vacío' },
      geometry: null,
    },
    // 5. Capa oculta: no se exporta y se avisa.
    {
      type: 'Feature',
      properties: {
        _manaName: 'Capa oculta',
        _manaColor: '#c98474',
        Dato: 'Oculta',
        _manaGroupName: 'Ocultas',
        _manaGroupId: 'ocultas',
        _manaGroupHidden: true,
        _manaLabelStyle: LABEL_OK,
      },
      geometry: { type: 'Polygon', coordinates: [[[50, 10], [60, 10], [60, 20], [50, 20], [50, 10]]] },
    },
    // 6. Sin `_manaLabelStyle`: se avisa y se usan valores por defecto.
    {
      type: 'Feature',
      properties: { _manaName: 'Sin estilo', _manaColor: '#8fbf9f', Dato: 'Punto importado', _manaGroupName: 'Importados', _manaGroupId: 'importados' },
      geometry: { type: 'Point', coordinates: [20, 20] },
    },
    // 7. Anillo con un vértice inválido: se sanea y se conserva el resto.
    {
      type: 'Feature',
      properties: { _manaName: 'Anillo sucio', _manaColor: '#b39ddb', Dato: 'Polígono saneado', _manaGroupName: 'Importados', _manaGroupId: 'importados' },
      geometry: { type: 'Polygon', coordinates: [[[-30, -20], [999, 999], [-20, -30], [-10, -20], [-30, -20]]] },
    },
    // 8. Sin `_manaName` pero con `name`: se avisa del nombre ausente y se usa.
    {
      type: 'Feature',
      properties: { name: 'Solo name', _manaColor: '#d4a373', Dato: 'Punto sin nombre canónico', _manaGroupName: 'Importados', _manaGroupId: 'importados' },
      geometry: { type: 'Point', coordinates: [-40, 15] },
    },
  ],
};

const POINT_GEO = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: {
        _manaName: 'Madrid',
        _manaColor: '#7fb3d5',
        Dato: 'Único elemento',
        _manaGroupName: 'Ciudades',
        _manaGroupId: 'ciudades',
        _manaLabelStyle: LABEL_OK,
      },
      geometry: { type: 'Point', coordinates: [-3.7038, 40.4168] },
    },
  ],
};

const EUROPE_GEO = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { _manaName: 'Europa', _manaColor: '#7fb3d5', Superficie: 42, Dato: 'Zona de prueba', _manaGroupName: 'Regiones', _manaGroupId: 'regiones', _manaLabelStyle: LABEL_OK },
      geometry: { type: 'Polygon', coordinates: [[[-10, 36], [30, 36], [30, 58], [-10, 58], [-10, 36]]] },
    },
    {
      type: 'Feature',
      properties: { _manaName: 'África', _manaColor: '#f0a868', Superficie: 31, Dato: 'Zona de prueba', _manaGroupName: 'Regiones', _manaGroupId: 'regiones', _manaLabelStyle: LABEL_OK },
      geometry: { type: 'Polygon', coordinates: [[[-15, -30], [40, -30], [40, 30], [-15, 30], [-15, -30]]] },
    },
  ],
};

// `mapBounds` permite simular que el editor está mirando otra zona del mundo.
async function bootPage(page, geo, { mapBounds } = {}) {
  await page.route(EXTERNAL, (route) => route.abort());
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ url: '/css/pdf-export.css' });
  await page.evaluate(
    ({ geo, mapBounds }) => {
      window.__events = [];
      window.__toasts = [];
      window.trackEvent = (name, params) => window.__events.push({ name, params });
      window.showToast = (msg, level) => window.__toasts.push({ msg, level });
      window.LANG = 'es';
      window.getProjectName = () => 'Mapa de prueba';
      window.getEnrichedGeoJSON = () => JSON.parse(JSON.stringify(geo));
      if (mapBounds) {
        window.map = {
          getBounds: () => ({
            getWest: () => mapBounds[0],
            getSouth: () => mapBounds[1],
            getEast: () => mapBounds[2],
            getNorth: () => mapBounds[3],
          }),
        };
      }
    },
    { geo, mapBounds }
  );
  await page.addScriptTag({ url: '/js/pdf-export.js' });
}

// Dibuja la vista previa y devuelve métricas de sus píxeles: una página en
// blanco tendría pocos colores y ningún píxel oscuro.
async function previewStats(page) {
  return page.evaluate(async () => {
    const img = document.querySelector('#pdfx-preview img');
    if (!img) return null;
    if (!img.complete || !img.naturalWidth) {
      await new Promise((resolve) => {
        img.addEventListener('load', resolve, { once: true });
        img.addEventListener('error', resolve, { once: true });
      });
    }
    const w = 180;
    const h = Math.max(1, Math.round((w * img.naturalHeight) / img.naturalWidth));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;
    const colors = new Set();
    let dark = 0;
    for (let i = 0; i < data.length; i += 4) {
      colors.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
      const l = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
      if (l < 220) dark++;
    }
    return { naturalWidth: img.naturalWidth, colors: colors.size, darkRatio: dark / (w * h) };
  });
}

async function previewSvg(page) {
  return page.evaluate(async () => {
    const img = document.querySelector('#pdfx-preview img');
    if (!img) return '';
    const res = await fetch(img.src);
    return res.text();
  });
}

async function expectPainted(page) {
  const stats = await previewStats(page);
  expect(stats, 'no hay imagen de vista previa').not.toBeNull();
  expect(stats.naturalWidth).toBeGreaterThan(0);
  expect(stats.colors, 'la vista previa parece una página en blanco').toBeGreaterThan(8);
  expect(stats.darkRatio, 'la vista previa no tiene tinta').toBeGreaterThan(0.01);
}

test('dirty GeoJSON is sanitized, reported and still painted', async ({ page }) => {
  await bootPage(page, DIRTY_GEO);

  const ctx = await page.evaluate(() => {
    const out = window.ManaPdfExport.buildContext(null);
    return JSON.parse(JSON.stringify({ issues: out.issues, count: out.geo.features.length, names: out.geo.features.map((f) => f.properties._manaName || f.properties.name) }));
  });
  expect(ctx.issues.hidden).toBe(1);
  expect(ctx.issues.invalidGeometry).toBe(2);
  expect(ctx.issues.invalidCoords).toBeGreaterThanOrEqual(2);
  expect(ctx.issues.invalidColors).toBe(1);
  expect(ctx.issues.missingLabelStyle).toBeGreaterThanOrEqual(3);
  expect(ctx.issues.grouped).toBeGreaterThanOrEqual(4);
  expect(ctx.count).toBe(5);
  expect(ctx.names).not.toContain('Fuera de rango');
  expect(ctx.names).not.toContain('Capa oculta');
  expect(ctx.names).not.toContain('Sin geometría');

  await page.evaluate(() => window.openPdfExport());
  await expect(page.locator('#pdfx-modal')).toBeVisible();
  await expect(page.locator('#pdfx-preview img')).toHaveCount(1, { timeout: 15_000 });
  await expect(page.locator('#pdfx-status')).toContainText('Datos corregidos');
  await expect(page.locator('#pdfx-status')).toContainText('elemento oculto');
  await expect(page.locator('#pdfx-status')).toContainText('coordenada');
  await expect(page.locator('#pdfx-status')).toContainText('color inválido');
  await expect(page.locator('#pdfx-status')).toContainText('sin estilo de etiqueta');
  await expectPainted(page);

  // El color roto nunca llega al SVG (se pinta en negro) y la geometría
  // saneada no deja NaN en las coordenadas.
  const svg = await previewSvg(page);
  expect(svg).not.toContain('rgb(');
  expect(svg).toContain('#e8b86d');
  expect(svg).not.toContain('NaN');
});

test('a map without items explains itself instead of opening a blank PDF', async ({ page }) => {
  await bootPage(page, { type: 'FeatureCollection', features: [] });

  await page.evaluate(() => window.openPdfExport());

  await expect(page.locator('#pdfx-modal')).toBeHidden();
  const state = await page.evaluate(() => ({ toasts: window.__toasts, events: window.__events }));
  expect(state.toasts).toHaveLength(1);
  expect(state.toasts[0].msg).toBe('El mapa no tiene elementos para exportar.');
  expect(state.toasts[0].level).toBe('warning');
  expect(state.events.some((e) => e.name === 'pdf_error' && e.params.reason === 'no-features')).toBe(true);
});

test('a map with every layer hidden asks to show them before exporting', async ({ page }) => {
  const hidden = {
    type: 'FeatureCollection',
    features: DIRTY_GEO.features.filter((f) => f.properties && f.properties._manaGroupHidden),
  };
  await bootPage(page, hidden);

  await page.evaluate(() => window.openPdfExport());

  await expect(page.locator('#pdfx-modal')).toBeHidden();
  const state = await page.evaluate(() => ({ toasts: window.__toasts, events: window.__events }));
  expect(state.toasts[0].msg).toBe('Todas las capas están ocultas. Muéstralas en el editor para exportar.');
  expect(state.events.some((e) => e.name === 'pdf_error' && e.params.reason === 'all-hidden')).toBe(true);
});

test('a map whose items are all invalid explains what is missing', async ({ page }) => {
  const invalid = {
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', properties: { _manaName: 'Fuera', _manaColor: '#7fb3d5' }, geometry: { type: 'Point', coordinates: [400, 120] } },
      { type: 'Feature', properties: { _manaName: 'Roto', _manaColor: '#7fb3d5' }, geometry: { type: 'Polygon', coordinates: [] } },
    ],
  };
  await bootPage(page, invalid);

  await page.evaluate(() => window.openPdfExport());

  await expect(page.locator('#pdfx-modal')).toBeHidden();
  const state = await page.evaluate(() => ({ toasts: window.__toasts, events: window.__events }));
  expect(state.toasts[0].msg).toBe('No hay elementos visibles para exportar.');
  expect(state.events.some((e) => e.name === 'pdf_error' && e.params.reason === 'no-visible-features')).toBe(true);
});

test('a single feature still renders a painted page and a real PDF', async ({ page }) => {
  await bootPage(page, POINT_GEO);

  await page.evaluate(() => window.openPdfExport());
  await expect(page.locator('#pdfx-modal')).toBeVisible();
  await expect(page.locator('#pdfx-preview img')).toHaveCount(1, { timeout: 15_000 });
  await expect(page.locator('#pdfx-status')).toHaveText('');
  await expectPainted(page);

  const downloadPromise = page.waitForEvent('download', { timeout: 30_000 });
  await page.locator('#pdfx-download').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.pdf$/);
  const file = await download.path();
  expect(file).toBeTruthy();
  expect(require('fs').statSync(file).size).toBeGreaterThan(1_000);
});

test('an empty frame warns and offers the whole map as fallback', async ({ page }) => {
  // El editor mira Australia; los datos están en Europa y África.
  await bootPage(page, EUROPE_GEO, { mapBounds: [113, -44, 154, -10] });

  await page.evaluate(() => window.openPdfExport());
  await expect(page.locator('#pdfx-modal')).toBeVisible();
  await expect(page.locator('#pdfx-preview img')).toHaveCount(1, { timeout: 15_000 });

  await chooseArea(page, 'view');
  await expect(page.locator('#pdfx-status')).toHaveText('No hay elementos en este encuadre. Usa todo el mapa o cambia la zona.');

  // Descargar en ese estado no produce un PDF vacío: explica y ofrece volver.
  await page.locator('#pdfx-download').click();
  await expect(page.locator('#pdfx-status')).toContainText('Prueba otra alternativa');
  const fallback = page.locator('#pdfx-fallback').getByRole('button', { name: 'Usar todo el mapa' });
  await expect(fallback).toBeVisible();

  await fallback.click();
  await expect(page.locator('[data-area="fit"]')).toHaveClass(/on/);
  await expect(page.locator('#pdfx-status')).toHaveText('');
  await expectPainted(page);
});
