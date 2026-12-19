const { test, expect } = require('@playwright/test');
const { autoGeo, boot, previewSvg, previewGeometry, overlaps } = require('./helpers/pdf-auto-callouts');

// Regresión de «Callouts automáticos para los valores destacados»:
// - sin botón ni propuestas: al marcar «Callouts» aparecen por defecto los 5
//   valores más altos de la clave de leyenda con guías en L;
// - caben dentro del mapa y no pisan etiquetas ni se solapan entre sí;
// - un mapa sin variable numérica no inventa callouts.

test('automatic callouts pick the top five values with L-shaped guides and no overlaps', async ({ page }) => {
  await boot(page);

  await expect.poll(async () => (await previewSvg(page)).includes('pdfx-callout')).toBe(false);
  await page.locator('#pdfx-opt-callouts').check();
  await expect.poll(async () => (await previewGeometry(page)).callouts.length).toBe(5);
  const svg = await previewSvg(page);
  expect(svg).toContain('class="pdfx-callout pdfx-callout--auto"');
  expect(svg).toContain('data-callout-source="auto"');
  expect(svg).toContain('data-callout-line="elbow"');
  expect(svg).toMatch(/data-callout-side="(left|right)"/);
  expect(svg).toMatch(/<path d="M[^"]*L[^"]*L[^"]*"/);

  const geom = await previewGeometry(page);
  expect(geom.mapRect).toBeTruthy();
  expect(geom.callouts.map((c) => c.text)).toEqual(['Europa · 120', 'África · 80', 'Asia · 45', 'América · 30', 'Oceanía · 10']);
  for (const c of geom.callouts) {
    expect(c.x0).toBeGreaterThanOrEqual(geom.mapRect.x0 - 0.5);
    expect(c.y0).toBeGreaterThanOrEqual(geom.mapRect.y0 - 0.5);
    expect(c.x1).toBeLessThanOrEqual(geom.mapRect.x1 + 0.5);
    expect(c.y1).toBeLessThanOrEqual(geom.mapRect.y1 + 0.5);
    for (const label of geom.labels) expect(overlaps(c, label, 1)).toBe(false);
  }
  for (let i = 0; i < geom.callouts.length; i++) {
    for (let j = i + 1; j < geom.callouts.length; j++) {
      expect(overlaps(geom.callouts[i], geom.callouts[j], 1)).toBe(false);
    }
  }
});

test('maps without a numeric legend key render no callouts', async ({ page }) => {
  const geo = autoGeo();
  geo.features.forEach((f) => { delete f.properties.Población; });
  await boot(page, { geo });
  await page.locator('#pdfx-opt-callouts').check();
  await expect(page.locator('#pdfx-callouts-note')).toBeVisible();
  await expect(page.locator('#pdfx-callouts-mode')).toBeHidden();
  await expect.poll(async () => (await previewSvg(page)).includes('pdfx-callout')).toBe(false);
});
