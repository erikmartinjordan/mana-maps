const { test, expect } = require('@playwright/test');
const fs = require('fs');

// Regresión de «Metadatos y preparación para imprenta» (BACKLOG): ambas rutas
// del estudio (vectorial con jsPDF y raster ensamblada a mano) escriben el
// diccionario /Info con título, autor, asunto, palabras clave y fecha. La
// página no lleva sangrado ni marcas de corte (TrimBox = BleedBox = MediaBox),
// así que «imprimir al 100 %» reproduce el arte sin recortes.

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

async function bootStudio(page, { raster = false, title = 'Mapa de prueba' } = {}) {
  await page.route(EXTERNAL, (route) => route.abort());
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ url: '/css/pdf-export.css' });
  await page.evaluate((data) => {
    window.__events = [];
    window.trackEvent = (name, params) => window.__events.push({ name, params });
    window.LANG = 'es';
    window.getProjectName = () => window.__title;
    window.getEnrichedGeoJSON = () => JSON.parse(JSON.stringify(data));
  }, GEO);
  await page.evaluate((t) => { window.__title = t; }, title);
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

function expectValidXref(text) {
  const match = text.match(/startxref\s+(\d+)\s+%%EOF\s*$/);
  expect(match).toBeTruthy();
  expect(text.slice(Number(match[1]), Number(match[1]) + 4)).toBe('xref');
}

test('the vector PDF carries title, author, subject, keywords and date', async ({ page }) => {
  await bootStudio(page);

  const downloadPromise = page.waitForEvent('download');
  await page.locator('#pdfx-download').click();
  const { text } = readPdf(await (await downloadPromise).path());

  expect(text).toMatch(/\/Title \(Mapa de prueba\)/);
  expect(text).toMatch(/\/Author \(Maña Maps\)|<FEFF004D006100F100610020004D006100700073>/);
  expect(text).toMatch(/\/Subject \(/);
  expect(text).toMatch(/\/Keywords \(/);
  expect(text).toMatch(/\/Creator \(/);
  expect(text).toMatch(/\/CreationDate \(D:\d{14}(Z|[+-]\d{2}'\d{2}')\)/);
  // A4 exacta y sin cajas de recorte distintas: imprimir al 100 % no escala.
  expect(text).toMatch(/\/MediaBox \[0 0 595\.28 841\.89\]/);
  expectValidXref(text);
});

test('the raster PDF writes an UTF-16 /Info dictionary and full-page trim boxes', async ({ page }) => {
  await bootStudio(page, { raster: true, title: 'Mapa de España' });

  const downloadPromise = page.waitForEvent('download');
  await page.locator('#pdfx-download').click();
  const { text } = readPdf(await (await downloadPromise).path());

  // «España» no es ASCII: título y autor van en UTF-16BE con BOM dentro de /Info.
  expect(text).toMatch(/\/Title <FEFF[0-9a-fA-F]+>/);
  expect(text).toMatch(/004500730070006100f1006100/); // "España"
  expect(text).toMatch(/\/Author <FEFF[0-9a-fA-F]+>/);
  expect(text).toMatch(/\/Subject <FEFF[0-9a-fA-F]+>|\/Subject \(/);
  expect(text).toMatch(/\/Keywords <FEFF[0-9a-fA-F]+>|\/Keywords \(/);
  expect(text).toMatch(/\/Producer <FEFF[0-9a-fA-F]+>/);
  expect(text).toMatch(/\/CreationDate \(D:\d{14}(Z|[+-]\d{2}'\d{2}')\)/);
  expect(text).toMatch(/\/ModDate \(D:\d{14}Z\)/);
  expect(text).toMatch(/\/Info \d+ 0 R/);
  // Sin sangrado ni marcas de corte: las tres cajas coinciden con el A4.
  expect(text).toMatch(/\/MediaBox \[0 0 595\.28 841\.89\] \/TrimBox \[0 0 595\.28 841\.89\] \/BleedBox \[0 0 595\.28 841\.89\]/);
  expectValidXref(text);
});

test('the poster template uses the exact 50x70 cm page size', async ({ page }) => {
  await bootStudio(page);
  await page.locator('[data-id="cartel"]').click();
  await expect(page.locator('[data-id="cartel"]')).toHaveAttribute('aria-checked', 'true');

  const downloadPromise = page.waitForEvent('download');
  await page.locator('#pdfx-download').click();
  const { text } = readPdf(await (await downloadPromise).path());

  // 50 cm = 1417,32 pt y 70 cm = 1984,25 pt (antes 1983,31: 0,33 mm de menos).
  expect(text).toMatch(/\/MediaBox \[0 0 1417\.32 1984\.25\]/);
});

test('the studio explains how to print at 100 % without bleed or crop marks', async ({ page }) => {
  await bootStudio(page);
  await page.locator('#pdfx-more').click();
  const hint = page.locator('#pdfx-print-hint');
  await expect(hint).toBeVisible();
  await expect(hint).toContainText('imprime al 100 %');
  await expect(hint).toContainText('no tiene sangrado ni marcas de corte');
});

test('optional bleed and crop marks expand the page and keep the exact trim box', async ({ page }) => {
  await bootStudio(page);
  await page.locator('#pdfx-more').click();
  await expect(page.locator('#pdfx-opt-bleed')).not.toBeChecked();
  await expect(page.locator('#pdfx-opt-cropmarks')).not.toBeChecked();

  await page.locator('#pdfx-opt-bleed').check();
  await page.locator('#pdfx-opt-cropmarks').check();
  await expect(page.locator('#pdfx-print-hint')).toContainText('sangrado de 3 mm');
  await expect(page.locator('#pdfx-print-hint')).toContainText('marcas de corte');

  const downloadPromise = page.waitForEvent('download');
  await page.locator('#pdfx-download').click();
  const { text } = readPdf(await (await downloadPromise).path());

  const media = /\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(text);
  const trim = /\/TrimBox \[([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+)\]/.exec(text);
  const bleed = /\/BleedBox \[([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+)\]/.exec(text);
  expect(media).toBeTruthy();
  expect(trim).toBeTruthy();
  expect(bleed).toBeTruthy();

  const mediaW = Number(media[1]), mediaH = Number(media[2]);
  const trimBox = trim.slice(1).map(Number);
  const bleedBox = bleed.slice(1).map(Number);
  const mm = (v) => v * 25.4 / 72;
  // El área de recorte conserva el A4 exacto (210 × 297 mm).
  expect(mm(trimBox[2] - trimBox[0])).toBeCloseTo(210, 1);
  expect(mm(trimBox[3] - trimBox[1])).toBeCloseTo(297, 1);
  // Sangrado de 3 mm alrededor del trim y margen exterior de 4 mm para marcas.
  expect(mm(trimBox[0] - bleedBox[0])).toBeCloseTo(3, 1);
  expect(mm(bleedBox[0])).toBeCloseTo(4, 1);
  expect(mm(mediaW - trimBox[2])).toBeCloseTo(7, 1);
  expect(mm(mediaH - trimBox[3])).toBeCloseTo(7, 1);
  // Las guías de corte viajan vectoriales (no son una imagen).
  expect(text).not.toMatch(/\/Subtype \/Image/);
  expectValidXref(text);
});
