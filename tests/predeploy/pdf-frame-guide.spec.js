const { test, expect } = require('@playwright/test');
const { openArea, chooseArea, chooseLayer } = require('./helpers/pdf-area');

// Regresión de la «guía de aspecto y área segura»: el selector de zona muestra
// el marco real que ocupará el mapa en la plantilla (A4 vertical/horizontal,
// póster), avisa cuando el recorte no comparte su proporción y, al aplicar,
// ajusta el encuadre para que el PDF llene la hoja sin bandas vacías.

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

async function bootPdfModal(page) {
  await page.route(EXTERNAL, (route) => route.abort());
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ url: '/css/pdf-export.css' });
  await page.evaluate((geo) => {
    window.LANG = 'es';
    window.getProjectName = () => 'Mapa de prueba';
    window.getEnrichedGeoJSON = () => JSON.parse(JSON.stringify(geo));
  }, GEO);
  await page.addScriptTag({ url: '/js/pdf-export.js' });
  await page.evaluate(() => window.openPdfExport());
  await expect(page.locator('#pdfx-modal')).toBeVisible();
  await expect(page.locator('#pdfx-preview img')).toHaveCount(1, { timeout: 15_000 });
}

async function debugValue(page, key) {
  return page.evaluate((k) => window.ManaPdfExport._debug.last[k], key);
}

async function drawSelection(page, aspect) {
  const mapBox = await page.locator('#pdfx-picker-map').boundingBox();
  const cx = mapBox.x + mapBox.width / 2;
  const cy = mapBox.y + mapBox.height / 2;
  let w = mapBox.width * 0.5;
  let h = w / aspect;
  if (h > mapBox.height * 0.8) {
    h = mapBox.height * 0.8;
    w = h * aspect;
  }
  await page.mouse.move(cx - w / 2, cy - h / 2);
  await page.mouse.down();
  await page.mouse.move(cx + w / 2, cy + h / 2, { steps: 12 });
  await page.mouse.up();
}

test('the region picker shows the template frame and warns on proportion mismatch', async ({ page }) => {
  await bootPdfModal(page);
  await chooseArea(page, 'region');
  const picker = page.locator('#pdfx-picker');
  await expect(picker).toBeVisible();

  const guide = page.locator('#pdfx-picker-frame');
  const label = page.locator('#pdfx-picker-frame-label');
  const warning = page.locator('#pdfx-picker-warning');

  // La guía del marco aparece con la proporción real del mapa de la plantilla
  // y el área segura interior, rotulada con el formato de página.
  await expect(guide).toBeVisible();
  await expect(guide.locator('.pdfx-picker-safe')).toHaveCount(1);
  await expect(label).toContainText('Dossier');
  await expect(label).toContainText('A4');
  const dossierAspect = await debugValue(page, 'frameAspect');
  expect(dossierAspect).toBeGreaterThan(0.8);
  expect(dossierAspect).toBeLessThan(1.4);
  // Sin zona, el visor 16:10 no coincide con el marco: aviso de ajuste.
  await expect(warning).toHaveClass(/is-mismatch/);

  // Un recorte con la proporción del marco no deja bandas: coincide.
  await drawSelection(page, dossierAspect);
  await expect(page.locator('#pdfx-picker-note')).toHaveText('Zona seleccionada');
  await expect(warning).toHaveClass(/is-match/);
  await expect(warning).toContainText('coincide');

  // Un recorte muy ancho vuelve a avisar de que se ajustará al marco.
  const mapBox = await page.locator('#pdfx-picker-map').boundingBox();
  await page.mouse.move(mapBox.x + mapBox.width * 0.12, mapBox.y + mapBox.height * 0.4);
  await page.mouse.down();
  await page.mouse.move(mapBox.x + mapBox.width * 0.9, mapBox.y + mapBox.height * 0.55, { steps: 10 });
  await page.mouse.up();
  await expect(warning).toHaveClass(/is-mismatch/);
  await expect(warning).toContainText('ajustará al marco');

  // Al aplicar, el encuadre adopta la proporción del marco: el PDF llenará la
  // hoja y coincidirá con lo que mostraba la guía.
  await page.locator('[data-picker-apply]').click();
  await expect(picker).toBeHidden();
  const regionAspect = await debugValue(page, 'regionAspect');
  expect(Math.abs(regionAspect - dossierAspect)).toBeLessThan(0.02);

  // Cambiar a una plantilla apaisada o al póster actualiza el marco y su
  // rótulo sin cerrar el estudio.
  await page.locator('.pdfx-card[data-id="atlas"]').click();
  await chooseArea(page, 'region');
  await expect(picker).toBeVisible();
  await expect(label).toContainText('A4 · horizontal');
  const atlasAspect = await debugValue(page, 'frameAspect');
  expect(atlasAspect).toBeGreaterThan(1.2);

  await page.locator('[data-picker-cancel]').click();
  await expect(picker).toBeHidden();
  await page.locator('.pdfx-card[data-id="cartel"]').click();
  await chooseArea(page, 'region');
  await expect(picker).toBeVisible();
  await expect(label).toContainText('50×70 cm');
  await expect(guide).toBeVisible();
});
