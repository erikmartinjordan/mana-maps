const { test, expect } = require('@playwright/test');

// Regresión de «Miniaturas y peso estimado» (BACKLOG): el estudio abre con
// esqueletos en la vista previa y las tarjetas, las miniaturas reales llegan
// de forma perezosa sin bloquear y el pie anticipa páginas, peso y tiempo
// antes de descargar.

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
    window.trackEvent = () => {};
    window.LANG = 'es';
    window.getProjectName = () => 'Mapa de prueba';
    window.getEnrichedGeoJSON = () => JSON.parse(JSON.stringify(geo));
  }, GEO);
  await page.addScriptTag({ url: '/js/pdf-export.js' });
}

test('the studio shows skeletons and estimates pages and weight before download', async ({ page }) => {
  await bootPdfModal(page);

  const initial = await page.evaluate(() => {
    window.openPdfExport();
    const modal = document.getElementById('pdfx-modal');
    const est = document.getElementById('pdfx-estimate');
    return {
      previewSkeleton: modal.querySelectorAll('#pdfx-preview .pdfx-skeleton').length,
      thumbSkeletons: modal.querySelectorAll('.pdfx-thumb-skeleton').length,
      loadingThumbs: modal.querySelectorAll('.pdfx-thumb.is-loading').length,
      estimate: est.textContent,
      pages: est.getAttribute('data-pages'),
      bytes: Number(est.getAttribute('data-bytes')),
      seconds: Number(est.getAttribute('data-seconds')),
    };
  });
  expect(initial.previewSkeleton).toBe(1);
  expect(initial.thumbSkeletons).toBe(7);
  expect(initial.loadingThumbs).toBe(7);
  expect(initial.estimate).toMatch(/1 página/);
  expect(initial.estimate).toMatch(/Peso estimado/);
  expect(initial.estimate).toMatch(/KB/);
  expect(initial.estimate).toMatch(/ s$/);
  expect(initial.pages).toBe('1');
  expect(initial.bytes).toBeGreaterThan(0);
  expect(initial.seconds).toBeGreaterThan(0);

  await expect(page.locator('#pdfx-preview img')).toHaveCount(1, { timeout: 15_000 });

  // Las miniaturas reales se revelan de forma perezosa y retiran su skeleton.
  await expect.poll(async () => page.locator('.pdfx-thumb.has-img').count(), { timeout: 10_000 }).toBe(7);
  await expect(page.locator('.pdfx-thumb-skeleton')).toHaveCount(0);
  await expect(page.locator('.pdfx-thumb.is-loading')).toHaveCount(0);

  // El informe de dos páginas declara páginas y un peso estimado mayor.
  await page.locator('.pdfx-card[data-id="informe"]').click();
  await expect(page.locator('#pdfx-estimate')).toContainText('2 páginas');
  await expect(page.locator('#pdfx-estimate')).toHaveAttribute('data-pages', '2');
  const twoPages = await page.evaluate(() => Number(document.getElementById('pdfx-estimate').getAttribute('data-bytes')));
  expect(twoPages).toBeGreaterThan(initial.bytes);

  await page.locator('.pdfx-close').click();
  await expect(page.locator('#pdfx-modal')).toBeHidden();
  await expect(page.locator('#pdfx-estimate')).toHaveText('');
});
