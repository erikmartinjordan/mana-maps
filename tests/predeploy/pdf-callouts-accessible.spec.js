const { test, expect } = require('@playwright/test');
const fs = require('fs');
const { inspectPdf } = require('../../scripts/lib/pdf-fidelity');

// Regresión de «Callouts vectoriales y accesibles» (BACKLOG):
// - las líneas, el punto de ancla y el texto del callout viajan como vectores
//   (paths, círculos y texto real seleccionable), no como imágenes;
// - cada callout lleva nombre accesible (role/aria-label y <title>) y el halo
//   visual queda oculto a lectores de pantalla;
// - las asas de la vista previa son botones enfocables que se mueven con las
//   flechas (Mayús = paso mayor) y anuncian el estado en el modal;
// - el PDF declara su idioma (`/Lang`) y conserva el texto del callout.

const EXTERNAL = /^https?:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)/;

const GEO = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: {
        _manaName: 'Europa',
        _manaColor: '#7fb3d5',
        Dato: 'Zona de prueba',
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
        Dato: 'Zona de prueba',
        _manaGroupName: 'Regiones',
        _manaGroupId: 'regiones',
      },
      geometry: { type: 'Polygon', coordinates: [[[-15, -30], [40, -30], [40, 30], [-15, 30], [-15, -30]]] },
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

async function calloutGeometry(page) {
  return page.evaluate(async () => {
    const img = document.querySelector('#pdfx-preview img');
    if (!img || !img.src) return null;
    const svgText = await (await fetch(img.src)).text();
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
}

async function addCallout(page) {
  await page.locator('#pdfx-callout-feature').selectOption('0');
  await page.locator('#pdfx-callout-text').fill('Capitán de Europa');
  await page.locator('#pdfx-callout-save').click();
  await expect(page.locator('#pdfx-callout-list .pdfx-callout-item')).toHaveCount(1);
  await expect.poll(async () => (await previewSvg(page)).includes('Capitán de Europa')).toBe(true);
}

test('callouts travel as vector lines, point and selectable text with accessible names', async ({ page }) => {
  await boot(page);
  await addCallout(page);

  const svg = await previewSvg(page);
  expect(svg).toContain('class="pdfx-callout"');
  expect(svg).toContain('role="group"');
  expect(svg).toContain('aria-label="Anotación: Capitán de Europa"');
  expect(svg).toMatch(/<title>Capitán de Europa<\/title>/);
  // El halo visual (trazo/punto/texto blanco) se oculta a lectores de pantalla.
  expect(svg).toMatch(/<text[^>]*aria-hidden="true"[^>]*fill="#ffffff"/);
  expect(svg).not.toMatch(/<image\b[^>]*pdfx/);
  // Línea (path), ancla (circle) y texto real, no una imagen.
  const geom = await calloutGeometry(page);
  expect(geom).toBeTruthy();
  expect(geom.d).toMatch(/^M[\d.\- ]+L/);
  expect(geom.anchor).toBeTruthy();
  expect(geom.text).toBe('Capitán de Europa');
  expect(geom.aria).toContain('Capitán de Europa');
  expect(geom.title).toBe('Capitán de Europa');

  const downloadPromise = page.waitForEvent('download');
  await page.locator('#pdfx-download').click();
  await expect(page.locator('#pdfx-status')).toHaveText('PDF descargado ✓');
  const download = await downloadPromise;
  const bytes = fs.readFileSync(await download.path());
  const report = inspectPdf(bytes);
  const raw = bytes.toString('latin1');

  expect(report.pdf.valid).toBe(true);
  expect(report.embeddedFont).toBe(true);
  expect(report.text).toContain('Capitán de Europa');
  expect(report.pathOps).toBeGreaterThan(6);
  // Sin imágenes: la hoja y los callouts son vectoriales y nítidos al ampliar.
  expect(report.images).toHaveLength(0);
  expect(raw).not.toMatch(/DCTDecode/);
  expect(raw).toMatch(/\/Lang \(es\)/);
});

test('callout handles are focusable buttons that move with the keyboard and announce state', async ({ page }) => {
  await boot(page);
  await addCallout(page);

  const row = page.locator('.pdfx-callout-item', { hasText: 'Capitán de Europa' });
  await row.locator('.pdfx-callout-edit').click();

  // El overlay ya no está oculto a tecnologías de asistencia y las asas son
  // botones con nombre accesible e instrucciones asociadas.
  const overlay = page.locator('#pdfx-callout-overlay');
  await expect(overlay).not.toHaveAttribute('aria-hidden', 'true');
  const labelHandle = page.locator('#pdfx-callout-overlay [data-callout-handle="label"]');
  const anchorHandle = page.locator('#pdfx-callout-overlay [data-callout-handle="anchor"]');
  await expect(labelHandle).toHaveCount(1);
  await expect(anchorHandle).toHaveCount(1);
  await expect(labelHandle).toHaveJSProperty('tagName', 'BUTTON');
  await expect(labelHandle).toHaveAttribute('aria-label', /Mover etiqueta: Capitán de Europa/);
  await expect(anchorHandle).toHaveAttribute('aria-label', /Mover ancla: Capitán de Europa/);
  await expect(labelHandle).toHaveAttribute('aria-describedby', 'pdfx-callout-kbd-hint');
  await expect(page.locator('#pdfx-callout-kbd-hint')).toContainText('flechas');
  await expect(labelHandle).toBeFocused();
  await expect(page.locator('#pdfx-callout-hint')).toHaveAttribute('role', 'status');

  const before = await calloutGeometry(page);
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await calloutGeometry(page)).d).not.toBe(before.d);
  await expect(page.locator('#pdfx-callout-hint')).toContainText('Etiqueta movida');
  await expect(labelHandle).toBeFocused();
  const movedLabel = await calloutGeometry(page);

  // Mayús + flecha da un paso mayor.
  await page.keyboard.press('Shift+ArrowDown');
  await expect.poll(async () => (await calloutGeometry(page)).d).not.toBe(movedLabel.d);
  await expect(page.locator('#pdfx-callout-hint')).toContainText('Etiqueta movida');
  await expect(labelHandle).toBeFocused();

  // El ancla también se mueve con las flechas y conserva el foco tras repintar.
  await anchorHandle.focus();
  const beforeAnchor = await calloutGeometry(page);
  await page.keyboard.press('ArrowLeft');
  await expect.poll(async () => (await calloutGeometry(page)).anchor.x).not.toBe(beforeAnchor.anchor.x);
  await expect(page.locator('#pdfx-callout-hint')).toContainText('Ancla movida');
  await expect(anchorHandle).toBeFocused();

  // Revisable sin ratón: el PDF conserva el callout movido como texto real.
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#pdfx-download').click();
  const download = await downloadPromise;
  const report = inspectPdf(fs.readFileSync(await download.path()));
  expect(report.text).toContain('Capitán de Europa');
  expect(report.images).toHaveLength(0);
});
