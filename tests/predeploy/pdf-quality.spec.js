const { test, expect } = require('@playwright/test');
const fs = require('fs');

// Regresión de «Raster de respaldo de alta calidad» (BACKLOG): el estudio
// ofrece tres modos. «Vectorial» mantiene el pipeline jsPDF + svg2pdf y el JPEG
// histórico como respaldo; «Alta calidad (300 DPI)» escribe las zonas
// rasterizadas sin pérdida (FlateDecode, equivalente a PNG) a 300 DPI; y
// «Borrador» evita el vector y usa 96 DPI JPEG para el archivo más ligero.

const EXTERNAL = /^https?:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)/;

const GEO = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: {
        _manaName: 'Europa',
        _manaColor: '#7fb3d5',
        Superficie: 42,
        Dato: 'Zona de prueba',
        _manaGroupName: 'Regiones',
        _manaGroupId: 'regiones',
        _manaLabelStyle: { enabled: true, field: '_manaName', haloWidth: 2 },
      },
      geometry: { type: 'Polygon', coordinates: [[[-10, 36], [30, 36], [30, 58], [-10, 58], [-10, 36]]] },
    },
    {
      type: 'Feature',
      properties: {
        _manaName: 'África',
        _manaColor: '#f0a868',
        Superficie: 31,
        Dato: 'Zona de prueba',
        _manaGroupName: 'Regiones',
        _manaGroupId: 'regiones',
      },
      geometry: { type: 'Polygon', coordinates: [[[-15, -30], [40, -30], [40, 30], [-15, 30], [-15, -30]]] },
    },
  ],
};

async function bootStudio(page, { raster = false } = {}) {
  await page.route(EXTERNAL, (route) => route.abort());
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ url: '/css/pdf-export.css' });
  await page.evaluate((data) => {
    window.__events = [];
    window.trackEvent = (name, params) => window.__events.push({ name, params });
    window.LANG = 'es';
    window.getProjectName = () => 'Mapa de prueba';
    window.getEnrichedGeoJSON = () => JSON.parse(JSON.stringify(data));
  }, GEO);
  await page.addScriptTag({ url: '/js/markers.js' });
  if (!raster) {
    await page.addScriptTag({ url: '/js/vendor/jspdf.umd.min.js' });
    await page.addScriptTag({ url: '/js/vendor/svg2pdf.umd.min.js' });
  }
  await page.addScriptTag({ url: '/js/pdf-export.js' });
  await page.evaluate(() => window.openPdfExport());
  await expect(page.locator('#pdfx-modal')).toBeVisible();
  await expect(page.locator('#pdfx-preview img')).toHaveCount(1, { timeout: 15_000 });
}

function readPdf(file) {
  const bytes = fs.readFileSync(file);
  return { bytes, text: bytes.toString('latin1') };
}

test('the studio offers vector, 300/150 DPI and draft quality modes', async ({ page }) => {
  await bootStudio(page);
  await page.locator('#pdfx-more').click();

  const seg = page.locator('.pdfx-quality-seg');
  await expect(seg.getByRole('button')).toHaveCount(4);
  await expect(seg).toContainText('Vectorial');
  await expect(seg).toContainText('Alta calidad (300 DPI)');
  await expect(seg).toContainText('150 DPI');
  await expect(seg).toContainText('Borrador');
  await expect(page.locator('[data-quality="vector"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#pdfx-quality-hint')).toContainText('vectoriales');
  await expect(page.locator('.pdfx-quality .pdfx-ico')).toHaveCount(4);
});

test('print quality rasterizes at 150 DPI with a lighter JPEG', async ({ page }) => {
  await bootStudio(page, { raster: true });
  await page.locator('#pdfx-more').click();

  await page.locator('[data-quality="print"]').click();
  await expect(page.locator('[data-quality="print"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#pdfx-quality-hint')).toContainText('150 DPI');

  const downloadPromise = page.waitForEvent('download');
  await page.locator('#pdfx-download').click();
  const download = await downloadPromise;
  const { text } = readPdf(await download.path());

  expect(text).toMatch(/DCTDecode/);
  // A4 a 150 DPI: 595,28 pt / 72 × 150 = 1240 px de ancho.
  expect(text).toMatch(/\/Width 1240 /);
  expect(text).toMatch(/\/Height 1754 /);

  const debug = await page.evaluate(() => JSON.parse(JSON.stringify(window.ManaPdfExport._debug.last)));
  expect(debug.quality).toBe('print');
  expect(debug.vector).not.toBe(true);
  expect(debug.rasterFormat).toBe('jpeg');
  expect(debug.rasterDpi).toBe(150);

  const events = await page.evaluate(() => window.__events);
  expect(events.some((e) => e.name === 'pdf_quality' && e.params.quality === 'print')).toBe(true);
  expect(events.some((e) => e.name === 'export' && e.params.quality === 'print')).toBe(true);
});

test('high quality raster is lossless at 300 DPI, without JPEG artifacts', async ({ page }) => {
  await bootStudio(page, { raster: true });
  await page.locator('#pdfx-more').click();

  await page.locator('[data-quality="high"]').click();
  await expect(page.locator('[data-quality="high"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#pdfx-quality-hint')).toContainText('300 DPI');

  const downloadPromise = page.waitForEvent('download');
  await page.locator('#pdfx-download').click();
  const download = await downloadPromise;
  const { text } = readPdf(await download.path());

  // La hoja viaja como RGB comprimido sin pérdida: ni DCTDecode ni artefactos.
  expect(text).not.toMatch(/DCTDecode/);
  expect(text).toMatch(/\/Filter \/FlateDecode/);
  // A4 a 300 DPI: 595,28 pt / 72 × 300 = 2480 px de ancho.
  expect(text).toMatch(/\/Width 2480 /);
  expect(text).toMatch(/\/Height 3508 /);

  const debug = await page.evaluate(() => JSON.parse(JSON.stringify(window.ManaPdfExport._debug.last)));
  expect(debug.quality).toBe('high');
  expect(debug.vector).not.toBe(true);
  expect(debug.rasterFormat).toBe('flate');
  expect(debug.rasterDpi).toBe(300);
  expect(debug.losslessFallback).toBe(false);

  const events = await page.evaluate(() => window.__events);
  expect(events.some((e) => e.name === 'pdf_quality' && e.params.quality === 'high')).toBe(true);
  expect(events.some((e) => e.name === 'export' && e.params.quality === 'high')).toBe(true);
});

test('draft raster is a lighter 96 DPI JPEG', async ({ page }) => {
  await bootStudio(page, { raster: true });
  await page.locator('#pdfx-more').click();

  await page.locator('[data-quality="draft"]').click();
  await expect(page.locator('[data-quality="draft"]')).toHaveAttribute('aria-pressed', 'true');

  const downloadPromise = page.waitForEvent('download');
  await page.locator('#pdfx-download').click();
  const download = await downloadPromise;
  const { text } = readPdf(await download.path());

  expect(text).toMatch(/DCTDecode/);
  // A4 a 96 DPI: 595,28 pt / 72 × 96 = 794 px de ancho.
  expect(text).toMatch(/\/Width 794 /);

  const debug = await page.evaluate(() => JSON.parse(JSON.stringify(window.ManaPdfExport._debug.last)));
  expect(debug.quality).toBe('draft');
  expect(debug.vector).not.toBe(true);
  expect(debug.rasterFormat).toBe('jpeg');
  expect(debug.rasterDpi).toBe(96);
});

test('high quality keeps the page vectorial when jsPDF is available', async ({ page }) => {
  await bootStudio(page);
  await page.locator('#pdfx-more').click();

  await page.locator('[data-quality="high"]').click();
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#pdfx-download').click();
  const download = await downloadPromise;
  const { text } = readPdf(await download.path());

  // Con las librerías cargadas no hay raster de página: sigue siendo vectorial.
  expect(text).not.toMatch(/DCTDecode/);
  expect(text).not.toMatch(/\/Subtype \/Image/);
  expect(text).toMatch(/\/BaseFont \/DM#20Sans/);

  const debug = await page.evaluate(() => JSON.parse(JSON.stringify(window.ManaPdfExport._debug.last)));
  expect(debug.quality).toBe('high');
  expect(debug.vector).toBe(true);
  expect(debug.rasterFormat).toBe(null);
});
