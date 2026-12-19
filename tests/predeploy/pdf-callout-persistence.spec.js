const { test, expect } = require('@playwright/test');
const { autoGeo, boot, previewSvg } = require('./helpers/pdf-auto-callouts');

// Regresión de «Persistencia»: los callouts ya no se guardan a mano; se
// derivan del mapa y la leyenda cada vez que se abre el estudio. La casilla
// «Callouts» de Contenido sí recuerda la preferencia por mapa.

async function openModal(page) {
  await page.evaluate(() => window.openPdfExport());
  await expect(page.locator('#pdfx-modal')).toBeVisible();
  await expect(page.locator('#pdfx-preview img')).toHaveCount(1, { timeout: 15_000 });
}

test('callouts start off and the enabled choice and config are remembered per map', async ({ page }) => {
  await boot(page);
  await expect(page.locator('#pdfx-opt-callouts')).not.toBeChecked();
  await expect(page.locator('#pdfx-callouts-config')).toBeHidden();
  await expect.poll(async () => (await previewSvg(page)).includes('pdfx-callout')).toBe(false);

  await page.locator('#pdfx-opt-callouts').check();
  await page.locator('#pdfx-callouts-count').selectOption('3');
  await page.locator('#pdfx-callouts-mode').selectOption('bottom');
  await expect.poll(async () => (await previewSvg(page)).includes('Oceanía · 10')).toBe(true);

  await page.locator('.pdfx-close').click();
  await expect(page.locator('#pdfx-modal')).toBeHidden();
  await openModal(page);
  await expect(page.locator('#pdfx-opt-callouts')).toBeChecked();
  await expect(page.locator('#pdfx-callouts-mode')).toHaveValue('bottom');
  await expect(page.locator('#pdfx-callouts-count')).toHaveValue('3');
  const svg = await previewSvg(page);
  expect(svg.match(/class="pdfx-callout pdfx-callout--auto"/g)?.length || 0).toBe(3);
  expect(svg).toContain('Oceanía · 10');
});

test('turning callouts off is remembered per map and they stay off after reopening', async ({ page }) => {
  await boot(page);
  await page.locator('#pdfx-opt-callouts').check();
  await expect.poll(async () => (await previewSvg(page)).includes('Europa · 120')).toBe(true);
  await page.locator('#pdfx-opt-callouts').uncheck();
  await expect.poll(async () => (await previewSvg(page)).includes('pdfx-callout')).toBe(false);

  await page.locator('.pdfx-close').click();
  await expect(page.locator('#pdfx-modal')).toBeHidden();
  await openModal(page);
  await expect(page.locator('#pdfx-opt-callouts')).not.toBeChecked();
  await expect.poll(async () => (await previewSvg(page)).includes('pdfx-callout')).toBe(false);
});
