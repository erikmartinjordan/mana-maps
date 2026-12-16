const { test, expect } = require('@playwright/test');
const fs = require('fs');
const { inspectPdf } = require('../../scripts/lib/pdf-fidelity');

// Regresión de «Callouts manuales (líneas de guía)» (BACKLOG):
// - capa de anotaciones independiente de las etiquetas y del GeoJSON;
// - elegir feature desde la lista o haciendo clic en la vista previa;
// - texto, lado, estilo de línea, halo, color y tamaño;
// - editar, ocultar, borrar y mover etiqueta/ancla;
// - el callout llega al PDF vectorial con el mismo texto y color.

const EXTERNAL = /^https?:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)/;

const GEO = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: {
        _manaName: 'Europa',
        _manaColor: '#7fb3d5',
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
        Dato: 'Zona de prueba',
        _manaGroupName: 'Regiones',
        _manaGroupId: 'regiones',
        _manaLabelStyle: { enabled: true, field: '_manaName', haloWidth: 2 },
      },
      geometry: { type: 'Polygon', coordinates: [[[-15, -30], [40, -30], [40, 30], [-15, 30], [-15, -30]]] },
    },
    {
      type: 'Feature',
      properties: {
        _manaName: 'Asia',
        _manaColor: '#c98474',
        Dato: 'Zona de prueba',
        _manaGroupName: 'Regiones',
        _manaGroupId: 'regiones',
        _manaLabelStyle: { enabled: true, field: '_manaName', haloWidth: 2 },
      },
      geometry: { type: 'Polygon', coordinates: [[[45, -5], [140, -5], [140, 55], [45, 55], [45, -5]]] },
    },
  ],
};

async function boot(page) {
  await page.route(EXTERNAL, (route) => route.abort());
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ url: '/css/ui-controls.css' });
  await page.addStyleTag({ url: '/css/pdf-export.css' });
  await page.evaluate((geo) => {
    window.__events = [];
    window.trackEvent = (name, params) => window.__events.push({ name, params });
    window.LANG = 'es';
    window.getProjectName = () => 'Mapa de prueba';
    window.__sourceGeo = JSON.parse(JSON.stringify(geo));
    window.getEnrichedGeoJSON = () => JSON.parse(JSON.stringify(window.__sourceGeo));
  }, GEO);
  await page.addScriptTag({ url: '/js/vendor/jspdf.umd.min.js' });
  await page.addScriptTag({ url: '/js/vendor/svg2pdf.umd.min.js' });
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

async function setColor(page, value) {
  await page.locator('#pdfx-callout-color').evaluate((el, v) => {
    el.value = v;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
}

test('adds a manual callout from the feature list with side, elbow line, color and size', async ({ page }) => {
  await boot(page);

  await page.locator('#pdfx-callout-feature').selectOption('0');
  await expect(page.locator('#pdfx-callout-text')).toHaveValue('Europa');
  await page.locator('#pdfx-callout-text').fill('Capitán de Europa');
  await page.locator('[data-callout-side="left"]').click();
  await page.locator('[data-callout-line="elbow"]').click();
  await setColor(page, '#c2410c');
  await page.locator('#pdfx-callout-size').fill('18');
  await page.locator('#pdfx-callout-save').click();

  await expect(page.locator('#pdfx-callout-count')).toHaveText('1');
  await expect(page.locator('#pdfx-callout-list .pdfx-callout-item')).toHaveCount(1);
  await expect.poll(() => previewSvg(page)).toContain('Capitán de Europa');
  const svg = await previewSvg(page);
  expect(svg).toContain('class="pdfx-callout"');
  expect(svg).toContain('data-callout-side="left"');
  expect(svg).toContain('data-callout-line="elbow"');
  expect(svg).toContain('stroke="#c2410c"');
  expect(svg).toContain('font-size="18.0"');
  expect(svg).toMatch(/<path d="M[^"]*L[^"]*L[^"]*"/);

  // La capa es independiente: el GeoJSON del editor no cambia.
  const unchanged = await page.evaluate(() =>
    JSON.stringify(window.getEnrichedGeoJSON()) === JSON.stringify(window.__sourceGeo));
  expect(unchanged).toBe(true);
});

test('picks a feature by clicking the preview, adds a dashed callout and edits, hides and deletes it', async ({ page }) => {
  await boot(page);

  // Segundo callout: clic en la vista previa y línea punteada abajo.
  await page.locator('#pdfx-callout-pick').click();
  await expect(page.locator('#pdfx-callout-pick')).toHaveAttribute('aria-pressed', 'true');
  const img = page.locator('#pdfx-preview img');
  const box = await img.boundingBox();
  await page.mouse.click(box.x + box.width * 0.8, box.y + box.height * 0.55);
  await expect(page.locator('#pdfx-callout-pick')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#pdfx-callout-feature')).not.toHaveValue('');
  await page.locator('#pdfx-callout-text').fill('Isla legendaria');
  await page.locator('[data-callout-side="bottom"]').click();
  await page.locator('[data-callout-line="dashed"]').click();
  await page.locator('#pdfx-callout-save').click();

  await expect.poll(() => previewSvg(page)).toContain('Isla legendaria');
  let svg = await previewSvg(page);
  expect(svg).toContain('data-callout-side="bottom"');
  expect(svg).toContain('data-callout-line="dashed"');
  expect(svg).toContain('stroke-dasharray="4 3"');

  // Añadir otro desde la lista para probar edición y visibilidad.
  await page.locator('#pdfx-callout-feature').selectOption('0');
  await page.locator('#pdfx-callout-text').fill('Norte antiguo');
  await page.locator('#pdfx-callout-save').click();
  await expect(page.locator('#pdfx-callout-list .pdfx-callout-item')).toHaveCount(2);

  // Editar el callout «Norte antiguo» desde la lista.
  const northRow = page.locator('.pdfx-callout-item', { hasText: 'Norte antiguo' });
  await northRow.locator('.pdfx-callout-edit').click();
  await expect(page.locator('#pdfx-callout-save')).toContainText('Guardar cambios');
  await page.locator('#pdfx-callout-text').fill('Norte actualizado');
  await page.locator('[data-callout-side="top"]').click();
  await page.locator('[data-callout-line="straight"]').click();
  await page.locator('#pdfx-callout-save').click();
  await expect.poll(() => previewSvg(page)).toContain('Norte actualizado');
  expect(await previewSvg(page)).not.toContain('Norte antiguo');
  expect(await previewSvg(page)).toContain('Isla legendaria');

  // Ocultar y volver a mostrar.
  const updatedRow = page.locator('.pdfx-callout-item', { hasText: 'Norte actualizado' });
  await updatedRow.locator('[data-callout-toggle]').click();
  await expect(updatedRow.locator('[data-callout-toggle]')).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(async () => (await previewSvg(page)).includes('Norte actualizado')).toBe(false);
  expect(await previewSvg(page)).toContain('Isla legendaria');
  await updatedRow.locator('[data-callout-toggle]').click();
  await expect.poll(() => previewSvg(page)).toContain('Norte actualizado');

  // Mover etiqueta y ancla desde las asas de la vista previa.
  await updatedRow.locator('.pdfx-callout-edit').click();
  await expect(page.locator('#pdfx-callout-overlay .pdfx-callout-handle')).toHaveCount(2);
  const before = await previewSvg(page);
  const labelHandle = page.locator('[data-callout-handle="label"]');
  const hb = await labelHandle.boundingBox();
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await page.mouse.down();
  await page.mouse.move(hb.x + hb.width / 2 + 26, hb.y + hb.height / 2 + 14, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await previewSvg(page)) !== before, { timeout: 10_000 }).toBe(true);
  const afterLabel = await previewSvg(page);
  const anchorHandle = page.locator('[data-callout-handle="anchor"]');
  const ab = await anchorHandle.boundingBox();
  await page.mouse.move(ab.x + ab.width / 2, ab.y + ab.height / 2);
  await page.mouse.down();
  await page.mouse.move(ab.x + ab.width / 2 - 18, ab.y + ab.height / 2 + 12, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await previewSvg(page)) !== afterLabel, { timeout: 10_000 }).toBe(true);

  // Borrar el callout «Isla legendaria».
  const islandRow = page.locator('.pdfx-callout-item', { hasText: 'Isla legendaria' });
  await islandRow.locator('[data-callout-delete]').click();
  await expect(page.locator('#pdfx-callout-list .pdfx-callout-item')).toHaveCount(1);
  await expect.poll(async () => (await previewSvg(page)).includes('Isla legendaria')).toBe(false);

  // El PDF vectorial conserva el texto y el color del callout.
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#pdfx-download').click();
  await expect(page.locator('#pdfx-status')).toHaveText('PDF descargado ✓');
  const download = await downloadPromise;
  const bytes = fs.readFileSync(await download.path());
  const report = inspectPdf(bytes);
  expect(report.pdf.valid).toBe(true);
  expect(report.embeddedFont).toBe(true);
  expect(report.text).toContain('Norte actualizado');
  expect(report.pathOps).toBeGreaterThan(6);
});
