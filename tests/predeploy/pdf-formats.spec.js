const { test, expect } = require('@playwright/test');
const fs = require('fs');
const { checkFidelity, hasFeatureColor } = require('../../scripts/lib/pdf-fidelity');
const { openArea, chooseArea } = require('./helpers/pdf-area');

// Regresión de «Más plantillas y formatos»: informe de dos páginas con
// portada, «solo mapa», A5, Carta/Tabloide y selector de orientación. El
// encuadre elegido sobrevive a cualquier cambio de formato/plantilla.

const EXTERNAL = /^https?:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)/;

const GEO = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: {
        _manaName: 'Europa', _manaColor: '#7fb3d5', Superficie: 42, Dato: 'Zona de prueba',
        _manaGroupName: 'Regiones', _manaGroupId: 'regiones',
        _manaLabelStyle: { enabled: true, field: '_manaName', haloWidth: 2 },
      },
      geometry: { type: 'Polygon', coordinates: [[[-10, 36], [30, 36], [30, 58], [-10, 58], [-10, 36]]] },
    },
    {
      type: 'Feature',
      properties: {
        _manaName: 'África', _manaColor: '#f0a868', Superficie: 31, Dato: 'Zona de prueba',
        _manaGroupName: 'Regiones', _manaGroupId: 'regiones',
      },
      geometry: { type: 'Polygon', coordinates: [[[-15, -30], [40, -30], [40, 30], [-15, 30], [-15, -30]]] },
    },
    {
      type: 'Feature',
      properties: {
        _manaName: 'Asia', _manaColor: '#c98474', Superficie: 27, Dato: 'Zona de prueba',
        _manaGroupName: 'Regiones', _manaGroupId: 'regiones',
      },
      geometry: { type: 'Polygon', coordinates: [[[45, -5], [140, -5], [140, 55], [45, 55], [45, -5]]] },
    },
  ],
};

async function bootStudio(page, lang = 'es') {
  await page.route(EXTERNAL, (route) => route.abort());
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ url: '/css/ui-controls.css' });
  await page.addStyleTag({ url: '/css/pdf-export.css' });
  await page.evaluate(({ geo, lang }) => {
    window.__events = [];
    window.trackEvent = (name, params) => window.__events.push({ name, params });
    if (typeof window.applyTranslations === 'function') window.applyTranslations(lang);
    else window.LANG = lang;
    window.getProjectName = () => 'Mapa de prueba';
    window.getEnrichedGeoJSON = () => JSON.parse(JSON.stringify(geo));
  }, { geo: GEO, lang });
  await page.addScriptTag({ url: '/js/markers.js' });
  await page.addScriptTag({ url: '/js/vendor/jspdf.umd.min.js' });
  await page.addScriptTag({ url: '/js/vendor/svg2pdf.umd.min.js' });
  await page.addScriptTag({ url: '/js/pdf-export.js' });
  await page.evaluate(() => window.openPdfExport());
  await expect(page.locator('#pdfx-modal')).toBeVisible();
  await expect(page.locator('#pdfx-preview img')).toHaveCount(1, { timeout: 15_000 });
}

async function downloadPdf(page) {
  const promise = page.waitForEvent('download');
  await page.locator('#pdfx-download').click();
  const download = await promise;
  return { bytes: fs.readFileSync(await download.path()), download };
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

test('paper size and orientation selectors drive the PDF and keep the region', async ({ page }) => {
  await bootStudio(page);

  // El selector de formato existe y arranca en el valor por defecto de la
  // plantilla (Dossier: A4 vertical).
  await expect(page.locator('#pdfx-paper')).toHaveValue('a4');
  await expect(page.locator('[data-orientation="portrait"]')).toHaveAttribute('aria-pressed', 'true');

  await chooseArea(page, 'region');
  await expect(page.locator('#pdfx-picker')).toBeVisible();
  const box = await page.locator('#pdfx-picker-map').boundingBox();
  await page.mouse.move(box.x + box.width * 0.28, box.y + box.height * 0.3);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.72, { steps: 12 });
  await page.mouse.up();
  await page.locator('[data-picker-apply]').click();
  await expect(page.locator('#pdfx-picker')).toBeHidden();
  const source = await regionSourceBounds(page);
  expect(source).not.toBeNull();
  const initialCenter = await regionBounds(page).then((b) => [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2]);

  // A5: el PDF cambia de tamaño fisico (419.53 x 595.28 pt) y el encuadre
  // conserva el centro y contiene entera la zona elegida.
  await page.locator('#pdfx-paper').selectOption('a5');
  await expect(page.locator('#pdfx-caption')).toHaveText('Dossier · A5 · vertical');
  await expect(page.locator('#pdfx-preview img')).toHaveCount(1);
  const a5 = await regionBounds(page);
  expectContains(a5, source);
  const centerA5 = [(a5.minX + a5.maxX) / 2, (a5.minY + a5.maxY) / 2];
  expect(Math.abs(centerA5[0] - initialCenter[0])).toBeLessThan(1e-6);
  expect(Math.abs(centerA5[1] - initialCenter[1])).toBeLessThan(1e-6);
  // Horizontal en A5: el marco cambia de proporcion y el encuadre se ajusta
  // a la nueva hoja sin perder el zoom.
  await page.locator('[data-orientation="landscape"]').click();
  await expect(page.locator('#pdfx-caption')).toHaveText('Dossier · A5 · horizontal');
  await expect(page.locator('[data-orientation="landscape"]')).toHaveAttribute('aria-pressed', 'true');
  const landscape = await regionBounds(page);
  expectContains(landscape, source);
  const centerLand = [(landscape.minX + landscape.maxX) / 2, (landscape.minY + landscape.maxY) / 2];
  expect(Math.abs(centerLand[0] - initialCenter[0])).toBeLessThan(1e-6);
  expect(Math.abs(centerLand[1] - initialCenter[1])).toBeLessThan(1e-6);
  await chooseArea(page, 'region');
  await expect(page.locator('#pdfx-picker')).toBeVisible();
  const frameAspect = await page.evaluate(() => window.ManaPdfExport._debug.last.frameAspect);
  await page.locator('[data-picker-cancel]').click();
  await expect(page.locator('#pdfx-picker')).toBeHidden();
  const regionAspect = (landscape.maxX - landscape.minX) / (landscape.maxY - landscape.minY);
  expect(Math.abs(regionAspect - frameAspect)).toBeLessThan(0.03);
  const landDownload = await downloadPdf(page);
  const landInspect = checkFidelity(landDownload.bytes, { pages: 1 });
  expect(landInspect.issues).toEqual([]);
  expect(landInspect.report.pages[0].width).toBeCloseTo(595.28, 2);
  expect(landInspect.report.pages[0].height).toBeCloseTo(419.53, 2);

  // La descarga cierra el estudio; se reabre para comprobar Carta y Tabloide
  // (el formato elegido se recuerda entre aperturas).
  await expect(page.locator('#pdfx-modal')).toBeHidden({ timeout: 4000 });
  async function reopen() {
    await page.evaluate(() => window.openPdfExport());
    await expect(page.locator('#pdfx-modal')).toBeVisible();
    await expect(page.locator('#pdfx-preview img')).toHaveCount(1, { timeout: 15_000 });
  }
  await reopen();
  await page.locator('#pdfx-paper').selectOption('letter');
  await page.locator('[data-orientation="portrait"]').click();
  await expect(page.locator('#pdfx-caption')).toHaveText('Dossier · Carta · vertical');
  const letter = await downloadPdf(page);
  const letterReport = checkFidelity(letter.bytes, { pages: 1 });
  expect(letterReport.issues).toEqual([]);
  expect(letterReport.report.pages[0].width).toBeCloseTo(612, 2);
  expect(letterReport.report.pages[0].height).toBeCloseTo(792, 2);

  await expect(page.locator('#pdfx-modal')).toBeHidden({ timeout: 4000 });
  await reopen();
  await page.locator('#pdfx-paper').selectOption('tabloid');
  await expect(page.locator('#pdfx-caption')).toHaveText('Dossier · Tabloide · vertical');
  const tabloid = await downloadPdf(page);
  const tabloidReport = checkFidelity(tabloid.bytes, { pages: 1 });
  expect(tabloidReport.issues).toEqual([]);
  expect(tabloidReport.report.pages[0].width).toBeCloseTo(792, 2);
  expect(tabloidReport.report.pages[0].height).toBeCloseTo(1224, 2);
});

test('the two-page report exports a cover and a content page with real vectors', async ({ page }) => {
  await bootStudio(page);
  await page.locator('.pdfx-card[data-id="informe"]').click();
  await expect(page.locator('.pdfx-card[data-id="informe"]')).toHaveClass(/on/);
  await expect(page.locator('#pdfx-template-size')).toContainText('2 páginas');
  await expect(page.locator('#pdfx-caption')).toContainText('Informe');
  await expect(page.locator('#pdfx-caption')).toContainText('2 páginas');

  const { bytes } = await downloadPdf(page);
  const { report, issues } = checkFidelity(bytes, { pages: 2 });
  expect(issues).toEqual([]);
  expect(report.pageCount).toBe(2);
  for (const sheet of report.pages) {
    expect(sheet.width).toBeCloseTo(595.28, 2);
    expect(sheet.height).toBeCloseTo(841.89, 2);
  }
  // Portada: titulo y numeracion 01 / 02. Interior: titulo, leyenda y fuente.
  expect(report.pages[0].text).toContain('Mapa de prueba');
  expect(report.pages[0].text).toContain('01 / 02');
  expect(report.pages[1].text).toContain('Mapa de prueba');
  expect(report.pages[1].text).toContain('Europa');
  expect(report.pages[1].text).toContain('Superficie');
  expect(report.pages[1].text).toContain('02');
  expect(bytes.toString('latin1')).not.toMatch(/DCTDecode/);
  expect(hasFeatureColor(report, '#7fb3d5')).toBe(true);
  expect(hasFeatureColor(report, '#f0a868')).toBe(true);

  // El formato tambien se aplica al informe: A5 produce dos paginas A5.
  await page.locator('#pdfx-paper').selectOption('a5');
  await expect(page.locator('#pdfx-caption')).toContainText('A5');
  const a5 = await downloadPdf(page);
  const a5Report = checkFidelity(a5.bytes, { pages: 2 });
  expect(a5Report.issues).toEqual([]);
  expect(a5Report.report.pages[1].width).toBeCloseTo(419.53, 2);
  expect(a5Report.report.pages[1].height).toBeCloseTo(595.28, 2);
});

test('the map-only template fills the page and keeps its vector fidelity', async ({ page }) => {
  await bootStudio(page);
  await page.locator('.pdfx-card[data-id="mapa"]').click();
  await expect(page.locator('.pdfx-card[data-id="mapa"]')).toHaveClass(/on/);
  await expect(page.locator('#pdfx-caption')).toContainText('Solo mapa');
  await expect(page.locator('#pdfx-preview img')).toHaveCount(1);

  // Cambia a horizontal y exporta: el mapa sangra en toda la hoja.
  await page.locator('[data-orientation="landscape"]').click();
  await expect(page.locator('#pdfx-caption')).toContainText('horizontal');
  const { bytes } = await downloadPdf(page);
  const { report, issues } = checkFidelity(bytes, { pages: 1 });
  expect(issues).toEqual([]);
  expect(report.pages[0].width).toBeCloseTo(841.89, 2);
  expect(report.pages[0].height).toBeCloseTo(595.28, 2);
  expect(report.text).toContain('Mapa de prueba');
  expect(report.text).toContain('Europa');
  expect(report.text).toContain('Superficie');
  expect(bytes.toString('latin1')).not.toMatch(/DCTDecode/);
  expect(hasFeatureColor(report, '#c98474')).toBe(true);
});

test('template cards keep the user format when explicitly chosen', async ({ page }) => {
  await bootStudio(page);
  await page.locator('#pdfx-paper').selectOption('a5');
  await page.locator('[data-orientation="landscape"]').click();
  await page.locator('.pdfx-card[data-id="atlas"]').click();
  await expect(page.locator('#pdfx-caption')).toHaveText('Atlas · A5 · horizontal');
  await expect(page.locator('#pdfx-paper')).toHaveValue('a5');
  // Sin personalizar, cada plantilla recupera su formato por defecto.
  await page.locator('.pdfx-card[data-id="cartel"]').click();
  await expect(page.locator('#pdfx-caption')).toHaveText('Cartel · A5 · horizontal');
  await page.locator('.pdfx-card[data-id="dossier"]').click();
  await page.locator('.pdfx-card[data-id="atlas"]').click();
  await expect(page.locator('#pdfx-caption')).toHaveText('Atlas · A5 · horizontal');
});
