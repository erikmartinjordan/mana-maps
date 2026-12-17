const { test, expect } = require('@playwright/test');

// Regresión de «Persistencia y plantillas de anotación» (BACKLOG):
// - los callouts y la configuración de exportación se guardan por mapa y
//   sobreviven a cerrar y reabrir el modal (y a recargar la página);
// - un set de callouts se puede guardar como plantilla, aplicar tras borrar
//   los actuales y eliminar; las plantillas persisten entre sesiones.

const EXTERNAL = /^https?:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)/;

const GEO = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: {
        _manaName: 'Europa', _manaColor: '#7fb3d5', Dato: 'Zona de prueba',
        _manaGroupName: 'Regiones', _manaGroupId: 'regiones',
        _manaLabelStyle: { enabled: true, field: '_manaName', haloWidth: 2 },
      },
      geometry: { type: 'Polygon', coordinates: [[[-10, 36], [30, 36], [30, 58], [-10, 58], [-10, 36]]] },
    },
    {
      type: 'Feature',
      properties: {
        _manaName: 'África', _manaColor: '#f0a868', Dato: 'Zona de prueba',
        _manaGroupName: 'Regiones', _manaGroupId: 'regiones',
        _manaLabelStyle: { enabled: true, field: '_manaName', haloWidth: 2 },
      },
      geometry: { type: 'Polygon', coordinates: [[[-15, -30], [40, -30], [40, 30], [-15, 30], [-15, -30]]] },
    },
    {
      type: 'Feature',
      properties: {
        _manaName: 'Asia', _manaColor: '#c98474', Dato: 'Zona de prueba',
        _manaGroupName: 'Regiones', _manaGroupId: 'regiones',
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
    window.trackEvent = () => {};
    window.LANG = 'es';
    window.getProjectName = () => 'Mapa de prueba';
    window.getEnrichedGeoJSON = () => JSON.parse(JSON.stringify(geo));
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
}

async function previewSvg(page) {
  return page.evaluate(async () => {
    const img = document.querySelector('#pdfx-preview img');
    if (!img || !img.src) return '';
    const res = await fetch(img.src);
    return res.text();
  });
}

async function addCallout(page, featureIndex, text) {
  await page.locator('#pdfx-callout-feature').selectOption(String(featureIndex));
  await page.locator('#pdfx-callout-text').fill(text);
  await page.locator('#pdfx-callout-save').click();
}

test('callouts and export configuration survive closing and reopening the modal', async ({ page }) => {
  await boot(page);

  await addCallout(page, 0, 'Capitán de Europa');
  await addCallout(page, 1, 'Desierto del sur');
  await expect(page.locator('#pdfx-callout-list .pdfx-callout-item')).toHaveCount(2);

  // Configuración de exportación distinta de la inicial.
  await page.locator('.pdfx-card[data-id="atlas"]').click();
  await page.locator('#pdfx-opt-table').uncheck();
  await page.locator('#pdfx-opt-labels').check();
  await page.locator('[data-density="all"]').click();

  // Cerrar y reabrir: los callouts y la configuración siguen ahí.
  await page.locator('.pdfx-close').click();
  await expect(page.locator('#pdfx-modal')).toBeHidden();
  await openModal(page);

  await expect(page.locator('#pdfx-callout-list .pdfx-callout-item')).toHaveCount(2);
  await expect(page.locator('#pdfx-callout-list')).toContainText('Capitán de Europa');
  await expect(page.locator('#pdfx-callout-list')).toContainText('Desierto del sur');
  await expect(page.locator('.pdfx-card[data-id="atlas"]')).toHaveClass(/on/);
  await expect(page.locator('#pdfx-opt-table')).not.toBeChecked();
  await expect(page.locator('#pdfx-opt-labels')).toBeChecked();
  await expect(page.locator('[data-density="all"]')).toHaveClass(/on/);
  await expect.poll(() => previewSvg(page)).toContain('Capitán de Europa');

  // Recargar la página también conserva el estado local del mapa.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ url: '/css/ui-controls.css' });
  await page.addStyleTag({ url: '/css/pdf-export.css' });
  await page.evaluate((geo) => {
    window.trackEvent = () => {};
    window.LANG = 'es';
    window.getProjectName = () => 'Mapa de prueba';
    window.getEnrichedGeoJSON = () => JSON.parse(JSON.stringify(geo));
  }, GEO);
  await page.addScriptTag({ url: '/js/vendor/jspdf.umd.min.js' });
  await page.addScriptTag({ url: '/js/vendor/svg2pdf.umd.min.js' });
  await page.addScriptTag({ url: '/js/pdf-export.js' });
  await openModal(page);
  await expect(page.locator('#pdfx-callout-list .pdfx-callout-item')).toHaveCount(2);
  await expect.poll(() => previewSvg(page)).toContain('Desierto del sur');
});

test('saves a callout set as a template and reapplies or deletes it', async ({ page }) => {
  await boot(page);

  await addCallout(page, 0, 'Ruta comercial');
  await addCallout(page, 2, 'Cumbre asiática');
  await expect(page.locator('#pdfx-callout-list .pdfx-callout-item')).toHaveCount(2);

  await page.locator('#pdfx-callout-template-name').fill('Portada editorial');
  await page.locator('#pdfx-callout-template-save').click();
  await expect(page.locator('#pdfx-callout-template-hint')).toContainText('Portada editorial');
  await expect(page.locator('#pdfx-callout-template-select option')).toHaveCount(1);

  // Borrar los callouts actuales y aplicar la plantilla.
  while (await page.locator('#pdfx-callout-list .pdfx-callout-item').count()) {
    await page.locator('#pdfx-callout-list .pdfx-callout-item').first().locator('[data-callout-delete]').click();
  }
  await expect(page.locator('#pdfx-callout-list .pdfx-callout-item')).toHaveCount(0);
  await page.locator('#pdfx-callout-template-apply').click();
  await expect(page.locator('#pdfx-callout-list .pdfx-callout-item')).toHaveCount(2);
  await expect(page.locator('#pdfx-callout-list')).toContainText('Ruta comercial');
  await expect(page.locator('#pdfx-callout-list')).toContainText('Cumbre asiática');
  await expect.poll(() => previewSvg(page)).toContain('Cumbre asiática');

  // La plantilla persiste al reabrir aunque se borren los callouts actuales.
  await page.locator('.pdfx-close').click();
  await expect(page.locator('#pdfx-modal')).toBeHidden();
  await openModal(page);
  await expect(page.locator('#pdfx-callout-template-select option')).toHaveCount(1);
  while (await page.locator('#pdfx-callout-list .pdfx-callout-item').count()) {
    await page.locator('#pdfx-callout-list .pdfx-callout-item').first().locator('[data-callout-delete]').click();
  }
  await page.locator('#pdfx-callout-template-apply').click();
  await expect(page.locator('#pdfx-callout-list .pdfx-callout-item')).toHaveCount(2);

  // Eliminar la plantilla la saca de la lista.
  await page.locator('#pdfx-callout-template-delete').click();
  await expect(page.locator('#pdfx-callout-template-hint')).toContainText('eliminada');
  await expect(page.locator('#pdfx-callout-template-select')).toHaveValue('');
});

test('restores map-level pdfConfig when no local state exists', async ({ page }) => {
  await boot(page);
  await page.locator('.pdfx-close').click();
  await expect(page.locator('#pdfx-modal')).toBeHidden();

  await page.evaluate((geo) => {
    localStorage.clear();
    window.MANA_LOADED_PDF_CONFIG = {
      version: 1,
      template: 'atlas',
      quality: 'high',
      includeLegend: false,
      includeLabels: false,
      includeTable: false,
      labelDensity: 'auto',
      autoLimit: 5,
      autoMode: 'bottom',
      callouts: [
        {
          featureIndex: 0,
          featureName: 'Europa',
          text: 'Callout del mapa',
          side: 'left',
          lineStyle: 'dashed',
          color: '#c2410c',
          size: 16,
          halo: true,
        },
      ],
    };
    window.getEnrichedGeoJSON = () => JSON.parse(JSON.stringify(geo));
  }, GEO);
  await openModal(page);
  await expect(page.locator('.pdfx-card[data-id="atlas"]')).toHaveClass(/on/);
  await expect(page.locator('#pdfx-opt-legend')).not.toBeChecked();
  await expect(page.locator('#pdfx-callout-list .pdfx-callout-item')).toHaveCount(1);
  await expect(page.locator('#pdfx-callout-list')).toContainText('Callout del mapa');
  await expect.poll(() => previewSvg(page)).toContain('Callout del mapa');
});
