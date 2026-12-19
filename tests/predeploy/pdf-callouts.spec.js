const { test, expect } = require('@playwright/test');
const { autoGeo, boot, previewSvg } = require('./helpers/pdf-auto-callouts');

// Regresión de «Callouts automáticos a partir de las etiquetas»:
// - el mapa ya no tiene formulario, propuestas ni plantillas de callouts;
// - al exportar el PDF sale sin callouts por defecto;
// - al marcar la casilla «Callouts» de Contenido aparecen solos los 3 valores
//   más altos de la leyenda con el texto de la etiqueta del mapa y su valor
//   formateado.

test('callouts are off by default and appear automatically when enabled', async ({ page }) => {
  await boot(page);

  await expect(page.locator('#pdfx-tab-callouts')).toHaveCount(0);
  await expect(page.locator('#pdfx-callout-feature')).toHaveCount(0);
  await expect(page.locator('#pdfx-auto-callout-generate')).toHaveCount(0);
  await expect(page.locator('#pdfx-opt-callouts')).not.toBeChecked();
  await expect.poll(async () => (await previewSvg(page)).includes('pdfx-callout')).toBe(false);

  await page.locator('#pdfx-opt-callouts').check();
  await expect.poll(async () => (await previewSvg(page)).match(/class="pdfx-callout pdfx-callout--auto"/g)?.length || 0).toBe(3);
  const svg = await previewSvg(page);
  expect(svg).toContain('Europa · 120');
  expect(svg).toContain('África · 80');
  expect(svg).toContain('Asia · 45');
  expect(svg).not.toContain('América · 30');
  expect(svg).not.toContain('Oceanía · 10');
});

test('callouts use the map label field when enabled and can be turned off again', async ({ page }) => {
  const geo = autoGeo({
    properties: {
      0: { Etiqueta: 'Territorio Europa' },
      1: { Etiqueta: 'Territorio África' },
      2: { Etiqueta: 'Territorio Asia' },
    },
  });
  geo.features.forEach((f) => { f.properties._manaLabelStyle.field = 'Etiqueta'; });
  await boot(page, { geo });

  await expect.poll(async () => (await previewSvg(page)).includes('pdfx-callout')).toBe(false);

  await page.locator('#pdfx-opt-callouts').check();
  await expect.poll(async () => (await previewSvg(page)).includes('Territorio Europa · 120')).toBe(true);

  await page.locator('#pdfx-opt-callouts').uncheck();
  await expect.poll(async () => (await previewSvg(page)).includes('pdfx-callout')).toBe(false);
});
