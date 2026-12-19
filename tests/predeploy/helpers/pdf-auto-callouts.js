// Utilidades para las regresiones de callouts automáticos del estudio PDF.
const { expect } = require('@playwright/test');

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

function autoGeo(extra) {
  return {
    type: 'FeatureCollection',
    features: NAMES.map((name, i) => ({
      type: 'Feature',
      properties: Object.assign({
        _manaName: name,
        name,
        Población: VALUES[i],
        _manaColor: COLORS[i],
        _manaFillOpacity: 0.9,
        _manaGroupName: 'Regiones',
        _manaGroupId: 'regiones',
        _manaLabelStyle: { enabled: true, field: '_manaName', haloWidth: 2, fontSize: 11 },
      }, (extra && extra.properties && extra.properties[i]) || {}),
      geometry: {
        type: 'Polygon',
        coordinates: [[...BOXES[i], BOXES[i][0]]],
      },
    })),
  };
}

async function boot(page, { geo = autoGeo(), lang = 'es' } = {}) {
  await page.route(EXTERNAL, (route) => route.abort());
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ url: '/css/ui-controls.css' });
  await page.addStyleTag({ url: '/css/pdf-export.css' });
  await page.evaluate(({ geo, lang }) => {
    window.__events = [];
    window.trackEvent = (name, params) => window.__events.push({ name, params });
    window.LANG = lang;
    window.getProjectName = () => 'Mapa de prueba';
    window.__sourceGeo = JSON.parse(JSON.stringify(geo));
    window.getEnrichedGeoJSON = () => JSON.parse(JSON.stringify(window.__sourceGeo));
  }, { geo, lang });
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
    return (await fetch(img.src)).text();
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
    const root = svg.getScreenCTM();
    const pageBox = (el) => {
      const bb = el.getBBox();
      const m = el.getScreenCTM();
      if (!m || !root) return { x0: bb.x, y0: bb.y, x1: bb.x + bb.width, y1: bb.y + bb.height };
      const inv = root.inverse();
      const pts = [[bb.x, bb.y], [bb.x + bb.width, bb.y], [bb.x, bb.y + bb.height], [bb.x + bb.width, bb.y + bb.height]]
        .map(([x, y]) => new DOMPoint(x, y).matrixTransform(m).matrixTransform(inv));
      const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
      return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
    };
    const clip = svg.querySelector('clipPath rect');
    const mapRect = clip ? {
      x0: Number(clip.getAttribute('x')), y0: Number(clip.getAttribute('y')),
      x1: Number(clip.getAttribute('x')) + Number(clip.getAttribute('width')),
      y1: Number(clip.getAttribute('y')) + Number(clip.getAttribute('height'))
    } : null;
    const labels = Array.from(svg.querySelectorAll('g[clip-path] text'))
      .filter((t) => !t.hasAttribute('stroke'))
      .map((t) => ({ ...pageBox(t), text: t.textContent }));
    const markers = Array.from(svg.querySelectorAll('.pdfx-marker')).map((el) => pageBox(el));
    const callouts = Array.from(svg.querySelectorAll('.pdfx-callout')).map((g) => {
      const texts = Array.from(g.querySelectorAll('text')).filter((t) => !t.hasAttribute('stroke'));
      const boxes = (texts.length ? texts : Array.from(g.querySelectorAll('text'))).map(pageBox);
      const circle = g.querySelector('circle:last-of-type');
      const path = g.querySelector('path');
      return {
        id: g.getAttribute('data-callout-id'),
        classes: g.getAttribute('class') || '',
        source: g.getAttribute('data-callout-source'),
        side: g.getAttribute('data-callout-side'),
        line: g.getAttribute('data-callout-line'),
        text: texts.length ? texts.map((t) => t.textContent).join(' ') : '',
        x0: Math.min(...boxes.map((b) => b.x0)),
        y0: Math.min(...boxes.map((b) => b.y0)),
        x1: Math.max(...boxes.map((b) => b.x1)),
        y1: Math.max(...boxes.map((b) => b.y1)),
        anchor: circle ? { x: Number(circle.getAttribute('cx')), y: Number(circle.getAttribute('cy')) } : null,
        d: path ? path.getAttribute('d') : '',
      };
    });
    holder.remove();
    return { mapRect, labels, markers, callouts };
  });
}

function overlaps(a, b, pad = 0) {
  return a.x0 < b.x1 + pad && a.x1 > b.x0 - pad && a.y0 < b.y1 + pad && a.y1 > b.y0 - pad;
}

module.exports = { EXTERNAL, NAMES, VALUES, COLORS, BOXES, autoGeo, boot, previewSvg, previewGeometry, overlaps };
