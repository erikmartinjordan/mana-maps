const { test, expect } = require('@playwright/test');
const { openArea, chooseArea, chooseLayer } = require('./helpers/pdf-area');

// Regresión de «Región persistente y visible»: la zona elegida sobrevive a
// cambiar de plantilla u opciones, y el chip del encuadre activo la resume y
// ofrece limpiarla para volver a «Todo el mapa».

const EXTERNAL = /^https?:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)/;

const GEO = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { _manaName: 'Europa', _manaColor: '#7fb3d5', Superficie: 42, Dato: 'Zona de prueba', _manaGroupName: 'Regiones', _manaGroupId: 'regiones' },
      geometry: { type: 'Polygon', coordinates: [[[-10, 36], [30, 36], [30, 58], [-10, 58], [-10, 36]]] },
    },
    {
      type: 'Feature',
      properties: { _manaName: 'África', _manaColor: '#f0a868', Superficie: 31, Dato: 'Zona de prueba', _manaGroupName: 'Regiones', _manaGroupId: 'regiones' },
      geometry: { type: 'Polygon', coordinates: [[[-15, -30], [40, -30], [40, 30], [-15, 30], [-15, -30]]] },
    },
    {
      type: 'Feature',
      properties: { _manaName: 'Asia', _manaColor: '#c98474', Superficie: 27, Dato: 'Zona de prueba', _manaGroupName: 'Regiones', _manaGroupId: 'regiones' },
      geometry: { type: 'Polygon', coordinates: [[[45, -5], [140, -5], [140, 55], [45, 55], [45, -5]]] },
    },
  ],
};

async function bootPdfModal(page, lang = 'es') {
  await page.route(EXTERNAL, (route) => route.abort());
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ url: '/css/pdf-export.css' });
  await page.evaluate(({ geo, lang }) => {
    // i18n.js declara `let LANG` en el ámbito global léxico: `window.LANG`
    // quedaría sombreado y el chip seguiría en español. Se usa el mecanismo
    // real de la app para cambiar de idioma.
    if (typeof window.applyTranslations === 'function') window.applyTranslations(lang);
    else window.LANG = lang;
    window.getProjectName = () => 'Mapa de prueba';
    window.getEnrichedGeoJSON = () => JSON.parse(JSON.stringify(geo));
  }, { geo: GEO, lang });
  await page.addScriptTag({ url: '/js/pdf-export.js' });
  await page.evaluate(() => window.openPdfExport());
  await expect(page.locator('#pdfx-modal')).toBeVisible();
  await expect(page.locator('#pdfx-preview img')).toHaveCount(1, { timeout: 15_000 });
}

async function regionBounds(page) {
  return page.evaluate(() => window.ManaPdfExport._debug.last.regionBounds);
}

async function regionSourceBounds(page) {
  return page.evaluate(() => window.ManaPdfExport._debug.last.regionSourceBounds);
}

function expectContains(outer, inner) {
  expect(outer.minX).toBeLessThanOrEqual(inner.minX + 1e-6);
  expect(outer.maxX).toBeGreaterThanOrEqual(inner.maxX - 1e-6);
  expect(outer.minY).toBeLessThanOrEqual(inner.minY + 1e-6);
  expect(outer.maxY).toBeGreaterThanOrEqual(inner.maxY - 1e-6);
}

async function applyRegion(page, lang = 'es') {
  await chooseArea(page, 'region');
  await expect(page.locator('#pdfx-picker')).toBeVisible();
  const box = await page.locator('#pdfx-picker-map').boundingBox();
  const x1 = box.x + box.width * 0.28;
  const y1 = box.y + box.height * 0.3;
  const x2 = box.x + box.width * 0.7;
  const y2 = box.y + box.height * 0.72;
  await page.mouse.move(x1, y1);
  await page.mouse.down();
  await page.mouse.move(x2, y2, { steps: 12 });
  await page.mouse.up();
  await expect(page.locator('#pdfx-picker-note')).toHaveText(lang === 'en' ? 'Selected area' : 'Zona seleccionada');
  await page.locator('[data-picker-apply]').click();
  await expect(page.locator('#pdfx-picker')).toBeHidden();
}

test('the chosen region survives template and option changes and the area menu clears it', async ({ page }) => {
  await bootPdfModal(page);

  const area = page.locator('#pdfx-area-value');
  const hint = page.locator('#pdfx-frame-hint');

  // Sin encuadre especial el menú resume «Todo el mapa».
  await expect(area).toHaveText('Todo el mapa');

  await applyRegion(page);
  await expect(hint).toHaveText('Se usará la zona seleccionada.');
  await expect(area).toHaveText('Zona seleccionada');
  await expect(page.locator('[data-area="region"]')).toHaveAttribute('aria-checked', 'true');
  const initial = await regionBounds(page);
  expect(initial).not.toBeNull();
  const source = await regionSourceBounds(page);
  expect(source).not.toBeNull();
  expectContains(initial, source);

  // Cambiar de Dossier (vertical) a Atlas (horizontal) conserva el centro y
  // contiene toda el área elegida: el zoom no se pierde.
  await page.locator('.pdfx-card[data-id="atlas"]').click();
  await expect(page.locator('[data-area="region"]')).toHaveAttribute('aria-checked', 'true');
  await expect(hint).toHaveText('Se usará la zona seleccionada.');
  await expect(area).toHaveText('Zona seleccionada');
  const atlas = await regionBounds(page);
  expect(atlas).not.toBeNull();
  expectContains(atlas, source);
  const center = (b) => [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2];
  expect(Math.abs(center(atlas)[0] - center(source)[0])).toBeLessThan(1e-6);
  expect(Math.abs(center(atlas)[1] - center(source)[1])).toBeLessThan(1e-6);
  const atlasAspect = (atlas.maxX - atlas.minX) / (atlas.maxY - atlas.minY);
  expect(atlasAspect).toBeGreaterThan(1.2);
  await expect(page.locator('#pdfx-preview img')).toHaveCount(1);

  // Cambiar opciones (leyenda, etiquetas, tabla y densidad) tampoco reinicia
  // el encuadre.
  await page.locator('#pdfx-opt-legend').setChecked(false);
  await page.locator('#pdfx-opt-labels').setChecked(true);
  await page.locator('[data-density="all"]').click();
  await page.locator('#pdfx-opt-table').setChecked(false);
  await expect(area).toHaveText('Zona seleccionada');
  await expect(hint).toHaveText('Se usará la zona seleccionada.');
  const afterOptions = await regionBounds(page);
  expect(afterOptions).toEqual(atlas);
  await expect(page.locator('#pdfx-preview img')).toHaveCount(1);

  // «Todo el mapa» limpia la zona: vuelve al encuadre completo.
  await chooseArea(page, 'fit');
  await expect(area).toHaveText('Todo el mapa');
  await expect(hint).toHaveText('Se usará todo el mapa.');
  await expect(page.locator('[data-area="fit"]')).toHaveAttribute('aria-checked', 'true');
  expect(await regionBounds(page)).toBeNull();

  // Y al reabrir Zona no queda ninguna selección antigua pendiente.
  await chooseArea(page, 'region');
  await expect(page.locator('#pdfx-picker')).toBeVisible();
  await expect(page.locator('#pdfx-picker-note')).toHaveText('Ninguna zona seleccionada');
  await expect(page.locator('[data-picker-apply]')).toBeDisabled();
});

test('the area menu speaks English', async ({ page }) => {
  await bootPdfModal(page, 'en');
  await applyRegion(page, 'en');
  await expect(page.locator('#pdfx-area-value')).toHaveText('Selected area');
  await expect(page.locator('#pdfx-frame-hint')).toHaveText('The selected area will be used.');
  await chooseArea(page, 'fit');
  await expect(page.locator('#pdfx-area-value')).toHaveText('Whole map');
  await expect(page.locator('#pdfx-frame-hint')).toHaveText('The whole map will be used.');
});

test('the area menu also summarises and clears a layer frame', async ({ page }) => {
  await bootPdfModal(page);

  await chooseLayer(page, 'Regiones');
  await expect(page.locator('[data-area="fit"]')).toHaveAttribute('aria-checked', 'false');
  await expect(page.locator('#pdfx-area-value')).toHaveText('Capa: Regiones');
  await expect(page.locator('#pdfx-frame-hint')).toHaveText('Se usará solo la capa «Regiones».');

  await chooseArea(page, 'fit');
  await expect(page.locator('#pdfx-area-value')).toHaveText('Todo el mapa');
  await expect(page.locator('#pdfx-frame-hint')).toHaveText('Se usará todo el mapa.');
  await expect(page.locator('[data-area="fit"]')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('[data-area-group="Regiones"]')).toHaveAttribute('aria-checked', 'false');
});
