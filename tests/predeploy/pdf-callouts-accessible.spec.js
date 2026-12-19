const { test, expect } = require('@playwright/test');
const fs = require('fs');
const { inspectPdf } = require('../../scripts/lib/pdf-fidelity');
const { autoGeo, boot, previewSvg } = require('./helpers/pdf-auto-callouts');

// Regresión de «Callouts vectoriales y accesibles»:
// - las guías, el ancla y el texto de los callouts automáticos viajan como
//   vectores (paths, círculos y texto real seleccionable), no como imágenes;
// - cada callout lleva nombre accesible (role/aria-label y <title>) y el halo
//   visual queda oculto a lectores de pantalla;
// - el PDF declara su idioma (`/Lang`) y conserva el texto del callout.

test('automatic callouts travel as vector lines, point and selectable text with accessible names', async ({ page }) => {
  await boot(page);
  await expect.poll(async () => (await previewSvg(page)).includes('pdfx-callout')).toBe(false);
  await page.locator('#pdfx-opt-callouts').check();
  await expect.poll(async () => (await previewSvg(page)).includes('pdfx-callout')).toBe(true);

  const svg = await previewSvg(page);
  expect(svg).toContain('class="pdfx-callout pdfx-callout--auto"');
  expect(svg).toContain('role="group"');
  expect(svg).toContain('aria-label="Anotación: Europa · 120"');
  expect(svg).toMatch(/<title>Europa · 120<\/title>/);
  expect(svg).toMatch(/<text[^>]*aria-hidden="true"[^>]*fill="#ffffff"/);
  expect(svg).not.toMatch(/<image\b/);

  const geom = await page.evaluate(async () => {
    const svgText = await (await fetch(document.querySelector('#pdfx-preview img').src)).text();
    const holder = document.createElement('div');
    holder.style.cssText = 'position:absolute;left:-9999px;top:0;visibility:hidden';
    holder.innerHTML = svgText;
    document.body.appendChild(holder);
    const g = holder.querySelector('.pdfx-callout');
    const out = g ? {
      title: (g.querySelector('title') || {}).textContent || '',
      aria: g.getAttribute('aria-label') || '',
      d: (g.querySelector('path') || {}).getAttribute ? g.querySelector('path').getAttribute('d') : '',
      anchor: g.querySelector('circle:last-of-type') ? {
        x: Number(g.querySelector('circle:last-of-type').getAttribute('cx')),
        y: Number(g.querySelector('circle:last-of-type').getAttribute('cy')),
      } : null,
      text: Array.from(g.querySelectorAll('text')).filter((t) => !t.hasAttribute('stroke'))
        .map((t) => t.textContent).join(' '),
    } : null;
    holder.remove();
    return out;
  });
  expect(geom).toBeTruthy();
  expect(geom.d).toMatch(/^M[\d.\- ]+L/);
  expect(geom.anchor).toBeTruthy();
  expect(geom.text).toBe('Europa · 120');
  expect(geom.aria).toContain('Europa · 120');
  expect(geom.title).toBe('Europa · 120');

  const downloadPromise = page.waitForEvent('download');
  await page.locator('#pdfx-download').click();
  await expect(page.locator('#pdfx-status')).toHaveText('PDF descargado ✓');
  const download = await downloadPromise;
  const bytes = fs.readFileSync(await download.path());
  const report = inspectPdf(bytes);
  const raw = bytes.toString('latin1');

  expect(report.pdf.valid).toBe(true);
  expect(report.embeddedFont).toBe(true);
  expect(report.text).toContain('Europa · 120');
  expect(report.pathOps).toBeGreaterThan(6);
  expect(report.images).toHaveLength(0);
  expect(raw).not.toMatch(/DCTDecode/);
  expect(raw).toMatch(/\/Lang \(es\)/);
});
