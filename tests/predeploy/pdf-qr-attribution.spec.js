const { test, expect } = require('@playwright/test');
const fs = require('fs');

// Regresión de «QR y atribución» (BACKLOG):
// - el QR apunta al mapa vivo (`/gallery/?slug=…` en modo público o con slug
//   en la URL; si no, a la URL actual) sin depender de escribirla;
// - la línea de crédito/fuente hereda los metadatos y se puede ocultar con
//   «Atribución» sin borrar la fuente del mapa ni el nombre del proyecto;
// - la preferencia de atribución y QR se recuerda por mapa.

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
        dataSource: 'Fuente original',
        year: '2025',
        _manaGroupName: 'Regiones',
        _manaGroupId: 'regiones',
      },
      geometry: { type: 'Polygon', coordinates: [[[-15, -30], [40, -30], [40, 30], [-15, 30], [-15, -30]]] },
    },
  ],
};

async function injectStudioScripts(page) {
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
}

async function bootEditor(page, url) {
  await page.route(EXTERNAL, (route) => route.abort());
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await injectStudioScripts(page);
  await page.evaluate(() => window.openPdfExport());
  await expect(page.locator('#pdfx-modal')).toBeVisible();
  await expect(page.locator('#pdfx-preview img')).toHaveCount(1, { timeout: 15_000 });
}

async function bootPublic(page, cfg) {
  await page.route(EXTERNAL, (route) => route.abort());
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });
  await injectStudioScripts(page);
  const opened = await page.evaluate((payload) => window.ManaPdfExport.openPublic(payload), cfg);
  expect(opened).toBe(true);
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

test('the QR points to the live gallery map using the slug in the URL', async ({ page }) => {
  await bootEditor(page, '/404.html?slug=mapa-vivo');

  // Por defecto el QR va apagado; al activarlo aparece vectorial y con destino.
  await expect(page.locator('#pdfx-opt-qr')).not.toBeChecked();
  await expect.poll(() => previewSvg(page)).not.toContain('class="pdfx-qr"');

  await page.locator('#pdfx-opt-qr').check();
  await expect.poll(() => previewSvg(page)).toContain('class="pdfx-qr"');
  const svg = await previewSvg(page);
  expect(svg).toContain('Escanea para abrir el mapa en vivo: https://maña.com/gallery/?slug=mapa-vivo');
  expect(svg).toMatch(/class="pdfx-qr"[\s\S]*?<path d="M/);
  expect(svg).not.toContain('404.html?slug=mapa-vivo');

  const downloadPromise = page.waitForEvent('download');
  await page.locator('#pdfx-download').click();
  await expect(page.locator('#pdfx-status')).toHaveText('PDF descargado ✓');
  const download = await downloadPromise;
  const bytes = fs.readFileSync(await download.path());
  expect(bytes.length).toBeGreaterThan(10_000);
  expect(bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-');
});

test('public PDF uses the document slug and keeps the source credit', async ({ page }) => {
  await bootPublic(page, {
    geo: GEO,
    slug: 'mi-mapa-publico',
    title: 'Mapa público',
    source: 'Fuente pública',
    date: '2026',
  });

  await page.locator('#pdfx-opt-qr').check();
  await expect.poll(() => previewSvg(page)).toContain('class="pdfx-qr"');
  let svg = await previewSvg(page);
  expect(svg).toContain('Escanea para abrir el mapa en vivo: https://maña.com/gallery/?slug=mi-mapa-publico');
  expect(svg).toContain('Fuente pública');

  // Ocultar la atribución quita la línea de crédito de la hoja, no del mapa.
  await page.locator('#pdfx-opt-credit').uncheck();
  await expect.poll(() => previewSvg(page)).not.toContain('Fuente pública');
  await expect(page.locator('#pdfx-meta-source')).toHaveValue('Fuente pública');

  // Volver a activarla restaura la fuente y el dominio de marca.
  await page.locator('#pdfx-opt-credit').check();
  await expect.poll(() => previewSvg(page)).toContain('Fuente pública');
});

test('without a slug the QR falls back to the current page URL', async ({ page }) => {
  await bootEditor(page, '/404.html?load=privado-7');
  await page.locator('#pdfx-opt-qr').check();
  await expect.poll(() => previewSvg(page)).toContain('class="pdfx-qr"');
  const href = await page.evaluate(() => window.location.href.split('#')[0]);
  const svg = await previewSvg(page);
  expect(svg).toContain('Escanea para abrir el mapa en vivo: ' + href);
});

test('attribution can be hidden across templates and is remembered per map', async ({ page }) => {
  await bootEditor(page, '/404.html');

  await expect(page.locator('#pdfx-opt-credit')).toBeChecked();
  let svg = await previewSvg(page);
  expect(svg).toContain('Fuente original');

  // Desactivar la atribución la quita también en plantillas con pie propio.
  await page.locator('#pdfx-opt-credit').uncheck();
  await expect.poll(() => previewSvg(page)).not.toContain('Fuente original');
  svg = await previewSvg(page);
  expect(svg).not.toContain('maña.com');

  await page.locator('.pdfx-card[data-id="cartel"]').click();
  await expect(page.locator('.pdfx-card[data-id="cartel"]')).toHaveAttribute('aria-checked', 'true');
  await expect.poll(() => previewSvg(page)).toContain('CARTEL');
  svg = await previewSvg(page);
  expect(svg).not.toContain('Fuente original');
  expect(svg).not.toContain('maña.com');

  // Preferencia persistida en el mismo mapa: QR activo y atribución oculta.
  await page.locator('#pdfx-opt-qr').check();
  await page.locator('.pdfx-close').click();
  await expect(page.locator('#pdfx-modal')).toBeHidden();
  await page.evaluate(() => window.openPdfExport());
  await expect(page.locator('#pdfx-modal')).toBeVisible();
  await expect(page.locator('#pdfx-preview img')).toHaveCount(1, { timeout: 15_000 });
  await expect(page.locator('#pdfx-opt-credit')).not.toBeChecked();
  await expect(page.locator('#pdfx-opt-qr')).toBeChecked();
  await expect.poll(() => previewSvg(page)).toContain('class="pdfx-qr"');
  expect(await previewSvg(page)).not.toContain('Fuente original');

  // El nombre del proyecto y el GeoJSON de origen siguen intactos.
  const state = await page.evaluate(() => ({
    projectName: window.getProjectName(),
    geo: JSON.stringify(window.getEnrichedGeoJSON()),
    original: JSON.stringify(window.__sourceGeo),
  }));
  expect(state.projectName).toBe('Mapa de prueba');
  expect(state.geo).toBe(state.original);
});
