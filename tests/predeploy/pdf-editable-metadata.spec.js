const { test, expect } = require('@playwright/test');
const fs = require('fs');
const { inspectPdf } = require('../../scripts/lib/pdf-fidelity');

// Regresión de «Metadatos editables en el modal» (BACKLOG):
// - título, subtítulo, descripción, fuente, año y autor se editan solo para la
//   hoja exportada (el nombre del proyecto y el GeoJSON no cambian);
// - los interruptores de logo, leyenda, tabla, notas, QR y escala se reflejan
//   en la vista previa y en el PDF;
// - preferencias y metadatos se recuerdan por mapa al cerrar/reabrir y al
//   recargar, y «Restablecer» devuelve los valores heredados del mapa.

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
        description: 'Descripcion original',
        dataSource: 'Fuente original',
        year: '2025',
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
        description: 'Descripcion original',
        dataSource: 'Fuente original',
        year: '2025',
        _manaGroupName: 'Regiones',
        _manaGroupId: 'regiones',
      },
      geometry: { type: 'Polygon', coordinates: [[[-15, -30], [40, -30], [40, 30], [-15, 30], [-15, -30]]] },
    },
  ],
};

async function preparePage(page) {
  await page.route(EXTERNAL, (route) => route.abort());
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ url: '/css/ui-controls.css' });
  await page.addStyleTag({ url: '/css/pdf-export.css' });
  await page.evaluate((geo) => {
    window.trackEvent = () => {};
    window.LANG = 'es';
    window.getProjectName = () => 'Mapa de prueba';
    window.__sourceGeo = JSON.parse(JSON.stringify(geo));
    window.getEnrichedGeoJSON = () => JSON.parse(JSON.stringify(window.__sourceGeo));
  }, GEO);
  await page.addScriptTag({ url: '/js/vendor/jspdf.umd.min.js' });
  await page.addScriptTag({ url: '/js/vendor/svg2pdf.umd.min.js' });
  await page.addScriptTag({ url: '/js/pdf-export.js' });
  await openModal(page);
}

async function openModal(page) {
  await page.evaluate(() => window.openPdfExport());
  await expect(page.locator('#pdfx-modal')).toBeVisible();
  await expect(page.locator('#pdfx-preview img')).toHaveCount(1, { timeout: 15_000 });
  await page.locator('#pdfx-meta-wrap summary').click();
}

async function previewSvg(page) {
  return page.evaluate(async () => {
    const img = document.querySelector('#pdfx-preview img');
    if (!img || !img.src) return '';
    const res = await fetch(img.src);
    return res.text();
  });
}

async function downloadPdf(page) {
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#pdfx-download').click();
  await expect(page.locator('#pdfx-status')).toHaveText('PDF descargado ✓');
  const download = await downloadPromise;
  const bytes = fs.readFileSync(await download.path());
  return { bytes, raw: bytes.toString('latin1'), filename: download.suggestedFilename() };
}

test('metadata fields rewrite the PDF without touching the project or the map data', async ({ page }) => {
  await preparePage(page);

  // Los campos heredan los valores del mapa al abrir.
  await expect(page.locator('#pdfx-meta-title')).toHaveValue('Mapa de prueba');
  await expect(page.locator('#pdfx-meta-subtitle')).toHaveValue(/2025/);
  await expect(page.locator('#pdfx-meta-description')).toHaveValue('Descripcion original');
  await expect(page.locator('#pdfx-meta-source')).toHaveValue('Fuente original');
  await expect(page.locator('#pdfx-meta-year')).toHaveValue('2025');
  await expect(page.locator('#pdfx-meta-author')).toHaveValue('Maña Maps');

  await page.locator('#pdfx-meta-title').fill('Mapa curado');
  await page.locator('#pdfx-meta-subtitle').fill('Version impresa');
  await page.locator('#pdfx-meta-description').fill('Descripcion curada');
  await page.locator('#pdfx-meta-source').fill('Fuente curada');
  await page.locator('#pdfx-meta-year').fill('2031');
  await page.locator('#pdfx-meta-author').fill('Elena Prueba');
  await page.locator('#pdfx-meta-author').press('Tab');

  await expect.poll(() => previewSvg(page)).toContain('Mapa curado');
  const svg = await previewSvg(page);
  expect(svg).toContain('Version impresa');
  expect(svg).toContain('Descripcion curada');
  expect(svg).toContain('Fuente curada · Elena Prueba');
  expect(svg).toContain('2031');

  // Editar la hoja no toca el nombre del proyecto ni el GeoJSON de origen.
  const state = await page.evaluate(() => ({
    projectName: window.getProjectName(),
    geo: JSON.stringify(window.getEnrichedGeoJSON()),
    original: JSON.stringify(window.__sourceGeo),
  }));
  expect(state.projectName).toBe('Mapa de prueba');
  expect(state.geo).toBe(state.original);

  const { bytes, raw, filename } = await downloadPdf(page);
  expect(filename).toBe('mapa-curado-mana-maps.pdf');
  expect(raw).toMatch(/\/Title \(Mapa curado\)/);
  expect(raw).toMatch(/\/Author \(Elena Prueba\)/);
  expect(raw).toContain('Version impresa');
  expect(raw).toContain('Descripcion curada');
  const report = inspectPdf(bytes);
  expect(report.pdf.valid).toBe(true);
  expect(report.text).toContain('Mapa curado');
  expect(report.text).toContain('Descripcion curada');
});

test('logo, legend, table, notes, QR and scale toggles drive the preview', async ({ page }) => {
  await preparePage(page);

  // Ficha muestra logo, leyenda, tabla, notas de metodología y escala.
  await page.locator('.pdfx-card[data-id="ficha"]').click();
  await expect.poll(() => previewSvg(page)).toContain('ELEMENTOS DEL MAPA');
  let svg = await previewSvg(page);
  expect(svg).toContain('Maps</tspan>');
  expect(svg).toContain('>TOP<');
  expect(svg).toContain('METODOLOGÍA');
  expect(svg).toContain('class="pdfx-scale"');
  expect(svg).not.toContain('class="pdfx-qr"');

  // Apagar contenido y encender QR.
  await page.locator('#pdfx-opt-legend').uncheck();
  await page.locator('#pdfx-opt-table').uncheck();
  await page.locator('#pdfx-opt-logo').uncheck();
  await page.locator('#pdfx-opt-notes').uncheck();
  await page.locator('#pdfx-opt-scale').uncheck();
  await page.locator('#pdfx-opt-qr').check();

  await expect.poll(() => previewSvg(page)).toContain('class="pdfx-qr"');
  svg = await previewSvg(page);
  expect(svg).not.toContain('ELEMENTOS DEL MAPA');
  expect(svg).not.toContain('>TOP<');
  expect(svg).not.toContain('Maps</tspan>');
  expect(svg).not.toContain('METODOLOGÍA');
  expect(svg).not.toContain('class="pdfx-scale"');

  // Encender de nuevo logo y escala los devuelve a la hoja.
  await page.locator('#pdfx-opt-logo').check();
  await page.locator('#pdfx-opt-scale').check();
  await expect.poll(() => previewSvg(page)).toContain('Maps</tspan>');
  await expect.poll(() => previewSvg(page)).toContain('class="pdfx-scale"');

  const { raw } = await downloadPdf(page);
  expect(raw).toMatch(/\/Title \(Mapa de prueba\)/);
});

test('preferences are remembered per map and Reset restores inherited metadata', async ({ page }) => {
  await preparePage(page);

  await page.locator('#pdfx-meta-title').fill('Mapa recordado');
  await page.locator('#pdfx-meta-description').fill('Descripcion guardada');
  await page.locator('#pdfx-opt-logo').uncheck();
  await page.locator('#pdfx-opt-qr').check();
  await page.locator('#pdfx-opt-table').uncheck();
  await expect.poll(() => previewSvg(page)).toContain('class="pdfx-qr"');

  // Cerrar y reabrir conserva metadatos e interruptores.
  await page.locator('.pdfx-close').click();
  await expect(page.locator('#pdfx-modal')).toBeHidden();
  await openModal(page);
  await expect(page.locator('#pdfx-meta-title')).toHaveValue('Mapa recordado');
  await expect(page.locator('#pdfx-meta-description')).toHaveValue('Descripcion guardada');
  await expect(page.locator('#pdfx-opt-logo')).not.toBeChecked();
  await expect(page.locator('#pdfx-opt-qr')).toBeChecked();
  await expect(page.locator('#pdfx-opt-table')).not.toBeChecked();
  await expect.poll(() => previewSvg(page)).toContain('Mapa recordado');
  const reopened = await previewSvg(page);
  expect(reopened).toContain('class="pdfx-qr"');
  expect(reopened).not.toContain('Maps</tspan>');

  // Recargar la página también respeta las preferencias guardadas del mapa.
  await preparePage(page);
  await expect(page.locator('#pdfx-meta-title')).toHaveValue('Mapa recordado');
  await expect(page.locator('#pdfx-meta-description')).toHaveValue('Descripcion guardada');
  await expect(page.locator('#pdfx-opt-logo')).not.toBeChecked();
  await expect(page.locator('#pdfx-opt-qr')).toBeChecked();
  await expect(page.locator('#pdfx-opt-table')).not.toBeChecked();

  // «Restablecer» vuelve a heredar los metadatos del mapa, sin tocar el origen.
  await page.locator('#pdfx-meta-reset').click();
  await expect(page.locator('#pdfx-meta-title')).toHaveValue('Mapa de prueba');
  await expect(page.locator('#pdfx-meta-subtitle')).toHaveValue(/2025/);
  await expect(page.locator('#pdfx-meta-description')).toHaveValue('Descripcion original');
  await expect(page.locator('#pdfx-meta-source')).toHaveValue('Fuente original');
  await expect(page.locator('#pdfx-meta-year')).toHaveValue('2025');
  await expect(page.locator('#pdfx-meta-author')).toHaveValue('Maña Maps');
  await expect.poll(() => previewSvg(page)).toContain('Mapa de prueba');
  expect(await previewSvg(page)).not.toContain('Mapa recordado');
  const state = await page.evaluate(() => ({
    projectName: window.getProjectName(),
    geo: JSON.stringify(window.getEnrichedGeoJSON()),
    original: JSON.stringify(window.__sourceGeo),
  }));
  expect(state.projectName).toBe('Mapa de prueba');
  expect(state.geo).toBe(state.original);
});
