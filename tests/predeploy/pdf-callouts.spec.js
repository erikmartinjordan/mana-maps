const { test, expect } = require('@playwright/test');
const { autoGeo, boot, previewSvg } = require('./helpers/pdf-auto-callouts');

// Regresión de «Callouts automáticos a partir de las etiquetas»:
// - el mapa ya no tiene formulario, propuestas ni plantillas de callouts;
// - al exportar el PDF sale sin callouts por defecto;
// - al marcar la casilla «Callouts» de Contenido aparecen los 5 valores más
//   altos de la leyenda con el texto de la etiqueta del mapa y su valor
//   formateado, y el inspector permite elegir criterio y cantidad (1–12).

test('callouts are off by default and appear automatically when enabled', async ({ page }) => {
  await boot(page);

  await expect(page.locator('#pdfx-tab-callouts')).toHaveCount(0);
  await expect(page.locator('#pdfx-callout-feature')).toHaveCount(0);
  await expect(page.locator('#pdfx-auto-callout-generate')).toHaveCount(0);
  await expect(page.locator('#pdfx-opt-callouts')).not.toBeChecked();
  await expect(page.locator('#pdfx-callouts-config')).toBeHidden();
  await expect.poll(async () => (await previewSvg(page)).includes('pdfx-callout')).toBe(false);

  await page.locator('#pdfx-opt-callouts').check();
  await expect(page.locator('#pdfx-callouts-config')).toBeVisible();
  await expect(page.locator('#pdfx-callouts-mode')).toHaveValue('top');
  await expect(page.locator('#pdfx-callouts-count')).toHaveValue('5');
  await expect.poll(async () => (await previewSvg(page)).match(/class="pdfx-callout pdfx-callout--auto"/g)?.length || 0).toBe(5);
  const svg = await previewSvg(page);
  expect(svg).toContain('Europa · 120');
  expect(svg).toContain('África · 80');
  expect(svg).toContain('Asia · 45');
  expect(svg).toContain('América · 30');
  expect(svg).toContain('Oceanía · 10');
});

test('the inspector controls how many callouts and which extreme they show', async ({ page }) => {
  await boot(page);
  await page.locator('#pdfx-opt-callouts').check();
  await expect.poll(async () => (await previewSvg(page)).match(/class="pdfx-callout pdfx-callout--auto"/g)?.length || 0).toBe(5);

  await page.locator('#pdfx-callouts-count').selectOption('3');
  await expect.poll(async () => (await previewSvg(page)).match(/class="pdfx-callout pdfx-callout--auto"/g)?.length || 0).toBe(3);
  let svg = await previewSvg(page);
  expect(svg).toContain('Europa · 120');
  expect(svg).toContain('África · 80');
  expect(svg).toContain('Asia · 45');
  expect(svg).not.toContain('América · 30');

  await page.locator('#pdfx-callouts-mode').selectOption('bottom');
  await expect.poll(async () => (await previewSvg(page)).includes('Oceanía · 10')).toBe(true);
  svg = await previewSvg(page);
  expect(svg.match(/class="pdfx-callout pdfx-callout--auto"/g)?.length || 0).toBe(3);
  expect(svg).toContain('Oceanía · 10');
  expect(svg).toContain('América · 30');
  expect(svg).toContain('Asia · 45');
  expect(svg).not.toContain('Europa · 120');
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
