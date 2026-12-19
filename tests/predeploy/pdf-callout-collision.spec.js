const { test, expect } = require('@playwright/test');
const { autoGeo, boot, previewSvg, previewGeometry, overlaps } = require('./helpers/pdf-auto-callouts');

// Regresión de «Anti-colisión y jerarquía de anotaciones» para callouts
// automáticos: ninguna etiqueta de callout tapa otra, una etiqueta del mapa o
// un marcador, y todas quedan dentro del área imprimible en todas las
// plantillas (incluida Atlas con sus zonas reservadas).

function geoWithMarker() {
  const geo = autoGeo();
  geo.features.push({
    type: 'Feature',
    properties: {
      _manaName: 'Pico central',
      name: 'Pico central',
      _manaColor: '#c2410c',
      _manaFillOpacity: 1,
      _manaGroupName: 'Puntos',
      _manaGroupId: 'puntos',
      markerType: 'emoji_mountain',
      _manaMarkerType: 'emoji_mountain',
      _manaEmojiSize: 38,
      _manaLabelStyle: { enabled: true, field: '_manaName', haloWidth: 2, fontSize: 14 },
    },
    geometry: { type: 'Point', coordinates: [20, 18] },
  });
  return geo;
}

async function setTemplate(page, id) {
  await page.locator(`.pdfx-card[data-id="${id}"]`).click();
  await expect(page.locator(`.pdfx-card[data-id="${id}"]`)).toHaveClass(/on/);
  await expect.poll(async () => (await previewSvg(page)).match(/class="pdfx-callout pdfx-callout--auto"/g)?.length || 0).toBe(5);
}

test('automatic callouts avoid labels, markers and each other', async ({ page }) => {
  await page.route(/^https?:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)/, (r) => r.abort());
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ url: '/css/ui-controls.css' });
  await page.addStyleTag({ url: '/css/pdf-export.css' });
  const geo = geoWithMarker();
  await page.evaluate((g) => {
    window.trackEvent = () => {};
    window.LANG = 'es';
    window.getProjectName = () => 'Mapa de prueba';
    window.getEnrichedGeoJSON = () => JSON.parse(JSON.stringify(g));
  }, geo);
  await page.addScriptTag({ url: '/js/vendor/jspdf.umd.min.js' });
  await page.addScriptTag({ url: '/js/vendor/svg2pdf.umd.min.js' });
  await page.addScriptTag({ url: '/js/markers.js' });
  await page.addScriptTag({ url: '/js/pdf-export.js' });
  await page.evaluate(() => window.openPdfExport());
  await expect(page.locator('#pdfx-modal')).toBeVisible();
  await expect(page.locator('#pdfx-preview img')).toHaveCount(1, { timeout: 15_000 });
  await expect.poll(async () => (await previewSvg(page)).includes('pdfx-callout')).toBe(false);
  await page.locator('#pdfx-opt-callouts').check();
  await expect.poll(async () => (await previewGeometry(page)).callouts.length).toBe(5);

  const geom = await previewGeometry(page);
  expect(geom.mapRect).toBeTruthy();
  expect(geom.labels.length).toBeGreaterThan(0);
  expect(geom.markers.length).toBe(1);
  for (const c of geom.callouts) {
    expect(c.x0).toBeGreaterThanOrEqual(geom.mapRect.x0 - 0.5);
    expect(c.y0).toBeGreaterThanOrEqual(geom.mapRect.y0 - 0.5);
    expect(c.x1).toBeLessThanOrEqual(geom.mapRect.x1 + 0.5);
    expect(c.y1).toBeLessThanOrEqual(geom.mapRect.y1 + 0.5);
    expect(c.d).toMatch(/^M[\d.\- ]+L/);
    for (const obstacle of geom.labels.concat(geom.markers)) {
      expect(overlaps(c, obstacle, 1), 'callout sobre etiqueta o marcador').toBe(false);
    }
  }
  for (let i = 0; i < geom.callouts.length; i++) {
    for (let j = i + 1; j < geom.callouts.length; j++) {
      expect(overlaps(geom.callouts[i], geom.callouts[j], 1), 'callouts solapados').toBe(false);
    }
  }
  await setTemplate(page, 'atlas');
  const atlas = await previewGeometry(page);
  const panel = await page.evaluate(async () => {
    const svgText = await (await fetch(document.querySelector('#pdfx-preview img').src)).text();
    const holder = document.createElement('div');
    holder.style.cssText = 'position:absolute;left:-9999px;top:0;visibility:hidden';
    holder.innerHTML = svgText;
    document.body.appendChild(holder);
    const svg = holder.querySelector('svg');
    const p = svg.querySelector('rect[fill="#ffffff"][fill-opacity="0.84"]');
    const out = p ? {
      x0: Number(p.getAttribute('x')), y0: Number(p.getAttribute('y')),
      x1: Number(p.getAttribute('x')) + Number(p.getAttribute('width')),
      y1: Number(p.getAttribute('y')) + Number(p.getAttribute('height')),
    } : null;
    holder.remove();
    return out;
  });
  expect(panel).toBeTruthy();
  for (const c of atlas.callouts) expect(overlaps(c, panel, 1), 'callout sobre panel reservado').toBe(false);
});
