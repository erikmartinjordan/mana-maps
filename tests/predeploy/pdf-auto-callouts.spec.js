const { test, expect } = require('@playwright/test');
const fs = require('fs');
const { inspectPdf } = require('../../scripts/lib/pdf-fidelity');

// Regresión de «Callouts automáticos para los valores destacados»:
// - propone los N valores más altos (o más bajos) de la clave de leyenda;
// - límite configurable y guías en L con colocación izquierda/derecha;
// - aceptar, editar y descartar cada propuesta;
// - los callouts manuales tienen prioridad y el PDF solo incluye los aceptados.

const EXTERNAL = /^https?:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)/;

const NAMES = ['Europa', 'África', 'Asia', 'América', 'Oceanía'];
const VALUES = [120, 80, 45, 30, 10];
const COLORS = ['#543005', '#8c510a', '#bf812d', '#dfc27d', '#f6e8c3'];
const BOXES = [
  [[-10, 36], [30, 36], [30, 58], [-10, 58]],
  [[-15, -30], [40, -30], [40, 30], [-15, 30]],
  [[45, -5], [140, -5], [140, 55], [45, 55]],
  [[-110, 10], [-40, 10], [-40, 50], [-110, 50]],
  [[115, -40], [155, -40], [155, -10], [115, -10]],
];
const GEO = {
  type: 'FeatureCollection',
  features: NAMES.map((name, i) => ({
    type: 'Feature',
    properties: {
      _manaName: name,
      name,
      Población: VALUES[i],
      _manaColor: COLORS[i],
      _manaFillOpacity: 0.9,
      _manaGroupName: 'Regiones',
      _manaGroupId: 'regiones',
      _manaLabelStyle: { enabled: true, field: '_manaName', haloWidth: 2, fontSize: 11 },
    },
    geometry: { type: 'Polygon', coordinates: [[...BOXES[i], BOXES[i][0]]] },
  })),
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

async function previewGeometry(page) {
  return page.evaluate(async () => {
    const img = document.querySelector('#pdfx-preview img');
    if (!img || !img.src) return null;
    const svgText = await (await fetch(img.src)).text();
    const holder = document.createElement('div');
    holder.style.cssText = 'position:absolute;left:-9999px;top:0;visibility:hidden';
    holder.innerHTML = svgText;
    document.body.appendChild(holder);
    const svg = holder.querySelector('svg');
    const boxOf = (el) => {
      const r = el.getBBox();
      return { x0: r.x, y0: r.y, x1: r.x + r.width, y1: r.y + r.height };
    };
    const clip = svg.querySelector('clipPath rect');
    const mapRect = clip ? {
      x0: Number(clip.getAttribute('x')), y0: Number(clip.getAttribute('y')),
      x1: Number(clip.getAttribute('x')) + Number(clip.getAttribute('width')),
      y1: Number(clip.getAttribute('y')) + Number(clip.getAttribute('height'))
    } : null;
    const labels = Array.from(svg.querySelectorAll('g[clip-path] text')).map((t) => {
      const b = boxOf(t);
      return { ...b, text: t.textContent };
    });
    const callouts = Array.from(svg.querySelectorAll('.pdfx-callout--proposal, .pdfx-callout--auto')).map((g) => {
      const texts = Array.from(g.querySelectorAll('text'));
      const boxes = texts.map(boxOf);
      return {
        id: g.getAttribute('data-callout-id'),
        text: texts.length ? texts[texts.length - 1].textContent : '',
        x0: Math.min(...boxes.map((b) => b.x0)),
        y0: Math.min(...boxes.map((b) => b.y0)),
        x1: Math.max(...boxes.map((b) => b.x1)),
        y1: Math.max(...boxes.map((b) => b.y1)),
      };
    });
    holder.remove();
    return { mapRect, labels, callouts };
  });
}

function overlaps(a, b, pad = 0) {
  return a.x0 < b.x1 + pad && a.x1 > b.x0 - pad && a.y0 < b.y1 + pad && a.y1 > b.y0 - pad;
}

test('proposes top and bottom highlights with configurable limit and L-shaped guides', async ({ page }) => {
  await boot(page);

  await expect(page.locator('#pdfx-auto-callouts')).toBeVisible();
  await expect(page.locator('#pdfx-auto-callout-limit')).toHaveValue('3');
  await page.locator('#pdfx-auto-callout-generate').click();
  await expect(page.locator('#pdfx-auto-callout-list .pdfx-auto-callout-item')).toHaveCount(3);
  await expect(page.locator('#pdfx-auto-callout-list')).toContainText('Europa · 120');
  await expect(page.locator('#pdfx-auto-callout-list')).toContainText('Asia · 45');
  await expect(page.locator('#pdfx-auto-callout-list')).not.toContainText('Oceanía');

  await expect.poll(async () => (await previewSvg(page)).match(/data-callout-proposal="1"/g)?.length || 0).toBe(3);
  let svg = await previewSvg(page);
  expect(svg).toContain('class="pdfx-callout pdfx-callout--proposal"');
  expect(svg).toContain('data-callout-source="auto"');
  expect(svg).toContain('data-callout-line="elbow"');
  expect(svg).toMatch(/data-callout-side="(left|right)"/);
  // Guía en L: dos tramos (M… L… L…).
  expect(svg).toMatch(/<path d="M[^"]*L[^"]*L[^"]*"/);
  // La leyenda sigue presente y el mapa conserva sus etiquetas.
  expect(svg).toContain('POBLACIÓN');

  // Los callouts caben dentro del mapa y no pisan etiquetas ni entre sí.
  const geom = await previewGeometry(page);
  expect(geom.mapRect).toBeTruthy();
  expect(geom.callouts).toHaveLength(3);
  expect(geom.labels.length).toBeGreaterThan(0);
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

  // Límite configurable y valores más bajos.
  await page.locator('#pdfx-auto-callout-limit').fill('2');
  await page.locator('[data-auto-mode="bottom"]').click();
  await expect(page.locator('[data-auto-mode="bottom"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#pdfx-auto-callout-generate').click();
  await expect(page.locator('#pdfx-auto-callout-list .pdfx-auto-callout-item')).toHaveCount(2);
  await expect(page.locator('#pdfx-auto-callout-list')).toContainText('Oceanía · 10');
  await expect(page.locator('#pdfx-auto-callout-list')).toContainText('América · 30');
  await expect(page.locator('#pdfx-auto-callout-list')).not.toContainText('Europa');
});

test('accept, edit and discard proposals; manual callouts keep priority and PDF includes accepted only', async ({ page }) => {
  await boot(page);

  // Callout manual primero: su trazado no debe cambiar al proponer automáticos.
  await page.locator('#pdfx-callout-feature').selectOption('0');
  await page.locator('#pdfx-callout-text').fill('Manual fijo');
  await page.locator('#pdfx-callout-save').click();
  await expect(page.locator('#pdfx-callout-list .pdfx-callout-item')).toHaveCount(1);
  await expect.poll(() => previewSvg(page)).toContain('Manual fijo');
  const manualPath = (await previewSvg(page)).match(/<path d="M[^"]*"[^>]*stroke="#111214"/);

  await page.locator('#pdfx-auto-callout-generate').click();
  await expect(page.locator('#pdfx-auto-callout-list .pdfx-auto-callout-item')).toHaveCount(3);
  await expect.poll(async () => (await previewSvg(page)).match(/data-callout-proposal="1"/g)?.length || 0).toBe(3);
  const after = await previewSvg(page);
  if (manualPath) expect(after).toContain(manualPath[0]);

  // Editar la primera propuesta: sigue siendo propuesta hasta aceptarla.
  const first = page.locator('.pdfx-auto-callout-item', { hasText: 'Europa' });
  await first.locator('[data-auto-edit]').click();
  await expect(page.locator('#pdfx-callout-text')).toHaveValue('Europa · 120');
  await expect(page.locator('#pdfx-callout-save')).toContainText('Guardar cambios');
  await page.locator('#pdfx-callout-text').fill('Europa líder');
  await page.locator('#pdfx-callout-save').click();
  await expect(page.locator('.pdfx-auto-callout-item', { hasText: 'Europa líder' })).toHaveCount(1);
  await expect(page.locator('#pdfx-callout-list .pdfx-callout-item')).toHaveCount(1);
  await expect.poll(() => previewSvg(page)).toContain('Europa líder');

  // Aceptar la propuesta editada.
  await page.locator('.pdfx-auto-callout-item', { hasText: 'Europa líder' }).locator('[data-auto-accept]').click();
  await expect(page.locator('#pdfx-callout-list .pdfx-callout-item')).toHaveCount(2);
  await expect(page.locator('#pdfx-auto-callout-list .pdfx-auto-callout-item')).toHaveCount(2);
  await expect(page.locator('#pdfx-callout-list')).toContainText('Europa líder');
  const acceptedSvg = await previewSvg(page);
  expect(acceptedSvg).toContain('class="pdfx-callout pdfx-callout--auto"');
  expect(acceptedSvg).toContain('data-callout-source="auto"');

  // Descartar una propuesta.
  await page.locator('.pdfx-auto-callout-item', { hasText: 'Asia' }).locator('[data-auto-discard]').click();
  await expect(page.locator('#pdfx-auto-callout-list .pdfx-auto-callout-item')).toHaveCount(1);
  await expect(page.locator('#pdfx-auto-callout-list')).not.toContainText('Asia');

  // Descargar: el PDF vectorial lleva el callout aceptado y no las propuestas.
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#pdfx-download').click();
  await expect(page.locator('#pdfx-status')).toHaveText('PDF descargado ✓');
  const download = await downloadPromise;
  const report = inspectPdf(fs.readFileSync(await download.path()));
  expect(report.pdf.valid).toBe(true);
  expect(report.text).toContain('Manual fijo');
  expect(report.text).toContain('Europa líder');
  expect(report.text).not.toContain('Asia · 45');
  expect(report.text).not.toContain('África · 80');
});
