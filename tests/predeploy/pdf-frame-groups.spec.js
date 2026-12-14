const { test, expect } = require('@playwright/test');
const { openArea, chooseArea, chooseLayer } = require('./helpers/pdf-area');

// Regresión del encuadre por capa: el menú «Área» lista los `_manaGroupName`
// visibles y encuadra el mapa sobre sus bounds, de modo que se puede exportar
// solo una capa (p. ej. los volcanes) sin dibujar la zona a mano.

const EXTERNAL = /^https?:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)/;

const GEO = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { _manaName: 'Teide', _manaColor: '#c98474', Dato: 'Volcán', _manaGroupName: 'Volcanes', _manaGroupId: 'volcanes' },
      geometry: { type: 'Point', coordinates: [-16.64, 28.27] },
    },
    {
      type: 'Feature',
      properties: { _manaName: 'Etna', _manaColor: '#c98474', Dato: 'Volcán', _manaGroupName: 'Volcanes', _manaGroupId: 'volcanes' },
      geometry: { type: 'Point', coordinates: [14.99, 37.75] },
    },
    {
      type: 'Feature',
      properties: { _manaName: 'Mallorca', _manaColor: '#7fb3d5', Dato: 'Isla', _manaGroupName: 'Islas', _manaGroupId: 'islas' },
      geometry: { type: 'Polygon', coordinates: [[[2.35, 39.27], [3.44, 39.27], [3.44, 39.96], [2.35, 39.96], [2.35, 39.27]]] },
    },
    {
      type: 'Feature',
      properties: { _manaName: 'Sin capa', _manaColor: '#e8b86d', Dato: 'Suelta' },
      geometry: { type: 'Polygon', coordinates: [[[-5, 40], [-4, 40], [-4, 41], [-5, 41], [-5, 40]]] },
    },
    {
      type: 'Feature',
      properties: { _manaName: 'Capa oculta', _manaColor: '#7fb3d5', _manaGroupName: 'Ocultos', _manaGroupId: 'ocultos', _manaGroupHidden: true },
      geometry: { type: 'Polygon', coordinates: [[[10, 45], [11, 45], [11, 46], [10, 46], [10, 45]]] },
    },
  ],
};

async function bootPdfModal(page, geo, lang) {
  await page.route(EXTERNAL, (route) => route.abort());
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ url: '/css/ui-controls.css' });
  await page.addStyleTag({ url: '/css/pdf-export.css' });
  await page.evaluate(({ data, language }) => {
    // `let LANG` de i18n.js sombrea window.LANG: se usa el mecanismo real.
    if (typeof window.applyTranslations === 'function') window.applyTranslations(language);
    else window.LANG = language;
    window.getProjectName = () => 'Mapa de prueba';
    window.getEnrichedGeoJSON = () => JSON.parse(JSON.stringify(data));
  }, { data: geo, language: lang || 'es' });
  await page.addScriptTag({ url: '/js/pdf-export.js' });
  await page.evaluate(() => window.openPdfExport());
  await expect(page.locator('#pdfx-modal')).toBeVisible();
  await expect(page.locator('#pdfx-preview img')).toHaveCount(1, { timeout: 15_000 });
}

// Texto del SVG de la vista previa (se comprueba qué grupos citan leyenda y
// tabla). Se lee junto a la URL para no confundirlo con un blob revocado.
async function previewSvg(page) {
  return page.evaluate(async () => {
    const img = document.querySelector('#pdfx-preview img');
    if (!img || !img.src) return '';
    try { return await (await fetch(img.src)).text(); } catch (e) { return ''; }
  });
}

test('the layer menu frames only the chosen layer', async ({ page }) => {
  await bootPdfModal(page, GEO);

  await openArea(page);
  await expect(page.locator('#pdfx-area-menu')).toBeVisible();
  await expect(page.locator('#pdfx-area-layers-head')).toHaveText('Capas');

  // Solo las capas visibles, ordenadas: la capa oculta no aparece.
  await expect(page.locator('#pdfx-area-layers [data-area-group]')).toHaveText(['Islas', 'Volcanes']);
  await expect(page.locator('[data-area-group="Ocultos"]')).toHaveCount(0);

  // Estado inicial: todo el mapa (leyenda/tabla citan ambas capas).
  const whole = await previewSvg(page);
  expect(whole).toContain('Volcanes');
  expect(whole).toContain('Islas');

  await chooseLayer(page, 'Volcanes');
  await expect(page.locator('#pdfx-area-value')).toHaveText('Capa: Volcanes');
  await expect(page.locator('#pdfx-frame-hint')).toHaveText('Se usará solo la capa «Volcanes».');
  await expect(page.locator('[data-area-group="Volcanes"]')).toHaveAttribute('aria-checked', 'true');
  for (const frame of ['fit', 'view', 'region']) {
    await expect(page.locator('[data-area="' + frame + '"]')).toHaveAttribute('aria-checked', 'false');
  }
  await expect.poll(async () => (await previewSvg(page)).includes('Volcanes')).toBe(true);
  const onlyLayer = await previewSvg(page);
  expect(onlyLayer).not.toContain('Islas');
  expect(onlyLayer).not.toContain('Mallorca');

  // Volver a «Todo el mapa» limpia la selección y recupera ambas capas.
  await chooseArea(page, 'fit');
  await expect(page.locator('#pdfx-area-value')).toHaveText('Todo el mapa');
  await expect(page.locator('#pdfx-frame-hint')).toHaveText('Se usará todo el mapa.');
  await expect.poll(async () => (await previewSvg(page)).includes('Islas')).toBe(true);
});

test('a layer exports only its own features even when they share bounds', async ({ page }) => {
  const overlap = {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { _manaName: 'Distrito', _manaColor: '#7fb3d5', Dato: '10', _manaGroupName: 'Distritos', _manaGroupId: 'distritos' },
        geometry: { type: 'Polygon', coordinates: [[[2.0, 41.0], [2.4, 41.0], [2.4, 41.4], [2.0, 41.4], [2.0, 41.0]]] },
      },
      {
        type: 'Feature',
        properties: { _manaName: 'Biblioteca', _manaColor: '#c98474', Dato: '1', _manaGroupName: 'Bibliotecas', _manaGroupId: 'bibliotecas' },
        geometry: { type: 'Point', coordinates: [2.2, 41.2] },
      },
    ],
  };
  await bootPdfModal(page, overlap);
  await chooseLayer(page, 'Distritos');
  await expect(page.locator('#pdfx-area-value')).toHaveText('Capa: Distritos');
  await expect.poll(async () => (await previewSvg(page)).includes('Distrito')).toBe(true);
  const svg = await previewSvg(page);
  expect(svg).not.toContain('Biblioteca');
});

test('the layer frame survives cancelling the area picker', async ({ page }) => {
  await bootPdfModal(page, GEO);
  await chooseLayer(page, 'Islas');
  await expect(page.locator('#pdfx-frame-hint')).toHaveText('Se usará solo la capa «Islas».');

  await chooseArea(page, 'region');
  await expect(page.locator('#pdfx-picker')).toBeVisible();
  await page.locator('[data-picker-cancel]').click();
  await expect(page.locator('#pdfx-picker')).toBeHidden();

  // Cancelar restaura el encuadre por capa previo, no «Todo el mapa».
  await expect(page.locator('#pdfx-area-value')).toHaveText('Capa: Islas');
  await expect(page.locator('[data-area-group="Islas"]')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('#pdfx-frame-hint')).toHaveText('Se usará solo la capa «Islas».');
});

test('the layers section is hidden when the map has no layers', async ({ page }) => {
  const plain = {
    type: 'FeatureCollection',
    features: [{
      type: 'Feature',
      properties: { _manaName: 'Única', _manaColor: '#7fb3d5', Dato: 'Suelta' },
      geometry: { type: 'Polygon', coordinates: [[[-5, 40], [-4, 40], [-4, 41], [-5, 41], [-5, 40]]] },
    }],
  };
  await bootPdfModal(page, plain);
  await openArea(page);
  await expect(page.locator('#pdfx-area-layers-head')).toBeHidden();
  await expect(page.locator('#pdfx-area-layers [data-area-group]')).toHaveCount(0);
});

test('the layer menu speaks English', async ({ page }) => {
  await bootPdfModal(page, GEO, 'en');
  await openArea(page);
  await expect(page.locator('#pdfx-area-layers-head')).toHaveText('Layers');
  await expect(page.locator('#pdfx-area-layers [data-area-group]')).toHaveText(['Islas', 'Volcanes']);
  await chooseLayer(page, 'Volcanes');
  await expect(page.locator('#pdfx-area-value')).toHaveText('Layer: Volcanes');
  await expect(page.locator('#pdfx-frame-hint')).toHaveText('Only the layer “Volcanes” will be used.');
});
