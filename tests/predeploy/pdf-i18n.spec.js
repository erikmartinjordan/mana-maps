const { test, expect } = require('@playwright/test');

// Regresión de «i18n completa» del estudio PDF: fechas, números, tamaños de
// papel, nombres de plantillas y textos de estado en ES/EN; los topónimos
// siguen el idioma del mapa publicado. Criterio: no se mezclan idiomas en el
// PDF ni en el modal.

const EXTERNAL = /^https?:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)/;

function feature(name, color, value, x) {
  return {
    type: 'Feature',
    properties: {
      _manaName: name,
      _manaColor: color,
      Poblacion: value,
      fecha: '2026-10-30',
      Dato: 'Zona de prueba',
      _manaGroupName: 'Regiones',
      _manaGroupId: 'regiones',
      _manaLabelStyle: { enabled: true, field: '_manaName', haloWidth: 2 },
    },
    geometry: {
      type: 'Polygon',
      coordinates: [[[x, 10], [x + 18, 10], [x + 18, 28], [x, 28], [x, 10]]],
    },
  };
}

const GEO = {
  type: 'FeatureCollection',
  features: [
    feature('Europa', '#7fb3d5', 12345, -20),
    feature('África', '#f0a868', 23456, 10),
    feature('Asia', '#c98474', 34567, 40),
  ],
};

async function boot(page, lang) {
  await page.route(EXTERNAL, (route) => route.abort());
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ url: '/css/ui-controls.css' });
  await page.addStyleTag({ url: '/css/pdf-export.css' });
  await page.evaluate(({ geo, lang }) => {
    window.__events = [];
    window.trackEvent = (name, params) => window.__events.push({ name, params });
    if (typeof window.applyTranslations === 'function') window.applyTranslations(lang);
    else window.LANG = lang;
    window.getProjectName = () => (lang === 'en' ? 'Test map' : 'Mapa de prueba');
    window.getEnrichedGeoJSON = () => JSON.parse(JSON.stringify(geo));
  }, { geo: GEO, lang });
  await page.addScriptTag({ url: '/js/markers.js' });
  await page.addScriptTag({ url: '/js/toponyms.js' });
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

test('English studio shows English templates, paper sizes, numbers, dates and status copy', async ({ page }) => {
  await boot(page, 'en');

  await expect(page.locator('#pdfx-title')).toContainText('Download PDF');
  await expect(page.locator('#pdfx-templates-label')).toHaveText('Templates');
  await expect(page.locator('#pdfx-paper-label')).toHaveText('Size');
  await expect(page.locator('#pdfx-orientation-label')).toHaveText('Orientation');
  await expect(page.locator('[data-orientation="portrait"]')).toHaveText('Portrait');
  await expect(page.locator('[data-orientation="landscape"]')).toHaveText('Landscape');
  await expect(page.locator('#pdfx-area-label')).toHaveText('Area');
  await expect(page.locator('#pdfx-area-value')).toHaveText('Whole map');

  const cards = await page.locator('.pdfx-card b').allTextContents();
  expect(cards).toEqual(['Dossier', 'Atlas', 'Executive', 'Poster', 'Minimal', 'Report', 'Map']);
  const papers = await page.locator('#pdfx-paper option').allTextContents();
  expect(papers).toEqual(['A4', 'A5', 'Letter', 'Tabloid', '50×70 cm']);
  await expect(page.locator('#pdfx-caption')).toHaveText('Dossier · A4 · portrait');

  await page.locator('#pdfx-more').click();
  await expect(page.locator('#pdfx-quality-label')).toHaveText('Quality');
  await expect(page.locator('.pdfx-quality-seg')).toContainText('Vector');
  await expect(page.locator('.pdfx-quality-seg')).toContainText('High quality (300 DPI)');
  await expect(page.locator('.pdfx-quality-seg')).toContainText('Print (150 DPI)');
  await expect(page.locator('.pdfx-quality-seg')).toContainText('Draft');
  await expect(page.locator('#pdfx-more-sum')).toHaveText('Vector · 100 %');
  await expect(page.locator('#pdfx-print-hint')).toContainText('print at 100%');

  await page.locator('#pdfx-opt-bw').check();
  await expect(page.locator('#pdfx-more-sum')).toHaveText('Vector · 100 % · B&W');
  await expect(page.locator('#pdfx-opt-bw').locator('..')).toContainText('B&W high contrast');

  await page.locator('#pdfx-meta-wrap summary').click();
  await expect(page.locator('#pdfx-meta-year')).toHaveValue('10/30/2026');

  const svg = await previewSvg(page);
  // Fecha ISO localizada en EN y números con separador de miles inglés.
  expect(svg).toContain('10/30/2026');
  expect(svg).not.toContain('2026-10-30');
  expect(svg).toContain('12,345');
  expect(svg).toContain('34,567');
  // Nada de copy español del chrome en la hoja inglesa.
  for (const spanish of ['Elementos', 'Media', 'Leyenda', 'Lugar', 'Valor', 'Atlas de datos', 'Informe de una hoja', 'Páginas']) {
    expect(svg).not.toContain('>' + spanish + '<');
  }
});

test('Spanish studio keeps Spanish chrome, dates and number separators', async ({ page }) => {
  await boot(page, 'es');

  await expect(page.locator('#pdfx-title')).toContainText('Descargar PDF');
  await expect(page.locator('#pdfx-templates-label')).toHaveText('Plantillas');
  await expect(page.locator('#pdfx-paper-label')).toHaveText('Tamaño');
  await expect(page.locator('[data-orientation="portrait"]')).toHaveText('Vertical');
  const cards = await page.locator('.pdfx-card b').allTextContents();
  expect(cards).toEqual(['Dossier', 'Atlas', 'Ficha', 'Cartel', 'Minimal', 'Informe', 'Mapa']);
  const papers = await page.locator('#pdfx-paper option').allTextContents();
  expect(papers).toEqual(['A4', 'A5', 'Carta', 'Tabloide', '50×70 cm']);
  await expect(page.locator('#pdfx-caption')).toHaveText('Dossier · A4 · vertical');
  await page.locator('#pdfx-paper').selectOption('letter');
  await expect(page.locator('#pdfx-caption')).toHaveText('Dossier · Carta · vertical');

  await page.locator('#pdfx-meta-wrap summary').click();
  await expect(page.locator('#pdfx-meta-year')).toHaveValue('30/10/2026');

  const svg = await previewSvg(page);
  expect(svg).toContain('30/10/2026');
  expect(svg).not.toContain('2026-10-30');
  expect(svg).toContain('12.345');
  expect(svg).toContain('34.567');
  for (const english of ['Items', 'Average', 'Place', 'Data atlas', 'One-page report', 'portrait']) {
    expect(svg).not.toContain('>' + english + '<');
  }
});

test('QR and callout copy follow the interface language', async ({ page }) => {
  await boot(page, 'en');
  await page.locator('#pdfx-opt-qr').check();
  await expect.poll(() => previewSvg(page)).toContain('Scan to open the live map:');
  let svg = await previewSvg(page);
  expect(svg).not.toContain('Escanea para abrir');

  await page.locator('.pdfx-close').click();
  await page.evaluate(() => window.applyTranslations('es'));
  await page.evaluate(() => window.openPdfExport());
  await expect(page.locator('#pdfx-modal')).toBeVisible();
  await expect(page.locator('#pdfx-preview img')).toHaveCount(1, { timeout: 15_000 });
  await expect(page.locator('#pdfx-opt-qr')).toBeChecked();
  await expect.poll(() => previewSvg(page)).toContain('Escanea para abrir el mapa en vivo:');
  svg = await previewSvg(page);
  expect(svg).not.toContain('Scan to open');
});

test('reopening after a language change rebuilds static modal labels', async ({ page }) => {
  await boot(page, 'es');
  await expect(page.locator('#pdfx-title')).toContainText('Descargar PDF');
  await page.locator('.pdfx-close').click();
  await expect(page.locator('#pdfx-modal')).toBeHidden();

  await page.evaluate(() => window.applyTranslations('en'));
  await page.evaluate(() => window.openPdfExport());
  await expect(page.locator('#pdfx-modal')).toBeVisible();
  await expect(page.locator('#pdfx-preview img')).toHaveCount(1, { timeout: 15_000 });
  await expect(page.locator('#pdfx-title')).toContainText('Download PDF');
  await expect(page.locator('#pdfx-paper-label')).toHaveText('Size');
  await expect(page.locator('#pdfx-paper option')).toHaveText(['A4', 'A5', 'Letter', 'Tabloid', '50×70 cm']);
  await expect(page.locator('.pdfx-card b')).toHaveText(['Dossier', 'Atlas', 'Executive', 'Poster', 'Minimal', 'Report', 'Map']);
  await expect(page.locator('#pdfx-caption')).toHaveText('Dossier · A4 · portrait');
});

test('switching language while the studio is open updates chrome and sheet', async ({ page }) => {
  await boot(page, 'es');
  await expect(page.locator('#pdfx-title')).toContainText('Descargar PDF');
  await page.evaluate(() => window.applyTranslations('en'));
  await expect(page.locator('#pdfx-title')).toContainText('Download PDF');
  await expect(page.locator('#pdfx-paper option')).toHaveText(['A4', 'A5', 'Letter', 'Tabloid', '50×70 cm']);
  await expect(page.locator('.pdfx-card b')).toHaveText(['Dossier', 'Atlas', 'Executive', 'Poster', 'Minimal', 'Report', 'Map']);
  await expect(page.locator('#pdfx-caption')).toHaveText('Dossier · A4 · portrait');
  await expect.poll(() => previewSvg(page)).toContain('10/30/2026');
  const svg = await previewSvg(page);
  expect(svg).not.toContain('30/10/2026');
});

test('published map language drives toponyms even when the studio UI is Spanish', async ({ page }) => {
  const geo = {
    type: 'FeatureCollection',
    features: [
      feature('Europa', '#7fb3d5', 10, -10),
      feature('Asia', '#f0a868', 20, 20),
      feature('África', '#c98474', 30, 50),
    ],
  };
  geo.features[0].properties._manaName = null;
  geo.features[0].properties.name = 'Germany';
  geo.features[0].properties._manaLabelStyle = { enabled: true, field: 'name' };

  await page.route(EXTERNAL, (route) => route.abort());
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ url: '/css/pdf-export.css' });
  await page.evaluate(() => {
    window.trackEvent = () => {};
    if (typeof window.applyTranslations === 'function') window.applyTranslations('es');
    else window.LANG = 'es';
  });
  await page.addScriptTag({ url: '/js/markers.js' });
  await page.addScriptTag({ url: '/js/toponyms.js' });
  await page.addScriptTag({ url: '/js/pdf-export.js' });
  const opened = await page.evaluate((payload) => window.ManaPdfExport.openPublic({
    geo: payload,
    title: 'Public map',
    lang: 'en',
  }), geo);
  expect(opened).toBe(true);
  await expect(page.locator('#pdfx-preview img')).toHaveCount(1, { timeout: 15_000 });
  const svg = await previewSvg(page);
  expect(svg).toContain('Germany');
  expect(svg).not.toContain('Alemania');
});
