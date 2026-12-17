const { test, expect } = require('@playwright/test');

// Regresión de «Anti-colisión y jerarquía de anotaciones»:
// - los callouts manuales tienen prioridad y se reservan antes que etiquetas y
//   automáticos;
// - ninguna etiqueta de callout tapa otra anotación, una etiqueta del mapa o un
//   marcador, ni se sale del área imprimible;
// - cuando el hueco cercano al punto está ocupado, la etiqueta se aleja y la
//   guía (leader line) sigue conectando el ancla con la caja.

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
      _manaLabelStyle: { enabled: true, field: '_manaName', haloWidth: 2, fontSize: 14 },
    },
    geometry: { type: 'Polygon', coordinates: [[...BOXES[i], BOXES[i][0]]] },
  })).concat([{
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
  }]),
};

async function boot(page, { geo = GEO } = {}) {
  await page.route(EXTERNAL, (route) => route.abort());
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ url: '/css/ui-controls.css' });
  await page.addStyleTag({ url: '/css/pdf-export.css' });
  await page.evaluate((g) => {
    window.__events = [];
    window.trackEvent = (name, params) => window.__events.push({ name, params });
    window.LANG = 'es';
    window.getProjectName = () => 'Mapa de prueba';
    window.__sourceGeo = JSON.parse(JSON.stringify(g));
    window.getEnrichedGeoJSON = () => JSON.parse(JSON.stringify(window.__sourceGeo));
  }, geo);
  await page.addScriptTag({ url: '/js/vendor/jspdf.umd.min.js' });
  await page.addScriptTag({ url: '/js/vendor/svg2pdf.umd.min.js' });
  await page.addScriptTag({ url: '/js/markers.js' });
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
        proposal: g.getAttribute('data-callout-proposal') === '1',
        side: g.getAttribute('data-callout-side'),
        text: texts.length ? texts.map((t) => t.textContent).join(' ') : '',
        x0: Math.min(...boxes.map((b) => b.x0)),
        y0: Math.min(...boxes.map((b) => b.y0)),
        x1: Math.max(...boxes.map((b) => b.x1)),
        y1: Math.max(...boxes.map((b) => b.y1)),
        anchor: circle ? { x: Number(circle.getAttribute('cx')), y: Number(circle.getAttribute('cy')) } : null,
        d: path ? path.getAttribute('d') : ''
      };
    });
    holder.remove();
    return { mapRect, labels, markers, callouts };
  });
}

function overlaps(a, b, pad = 0) {
  return a.x0 < b.x1 + pad && a.x1 > b.x0 - pad && a.y0 < b.y1 + pad && a.y1 > b.y0 - pad;
}

function assertInside(rect, callout) {
  expect(callout.x0).toBeGreaterThanOrEqual(rect.x0 - 0.5);
  expect(callout.y0).toBeGreaterThanOrEqual(rect.y0 - 0.5);
  expect(callout.x1).toBeLessThanOrEqual(rect.x1 + 0.5);
  expect(callout.y1).toBeLessThanOrEqual(rect.y1 + 0.5);
}

function assertNoOverlap(callouts, obstacles, pad = 0) {
  for (let i = 0; i < callouts.length; i++) {
    for (let j = i + 1; j < callouts.length; j++) {
      expect(overlaps(callouts[i], callouts[j], pad), 'callouts solapados').toBe(false);
    }
    for (const o of obstacles) {
      expect(overlaps(callouts[i], o, pad), 'callout sobre etiqueta o marcador').toBe(false);
    }
  }
}

async function addManual(page, index, text, side) {
  const before = await page.locator('#pdfx-callout-list .pdfx-callout-item').count();
  await page.locator('#pdfx-callout-feature').selectOption(String(index));
  await page.locator('#pdfx-callout-text').fill(text);
  if (side) await page.locator(`[data-callout-side="${side}"]`).click();
  await page.locator('#pdfx-callout-save').click();
  await expect(page.locator('#pdfx-callout-list .pdfx-callout-item')).toHaveCount(before + 1);
  await expect.poll(async () => (await previewGeometry(page)).callouts.length).toBe(before + 1);
}

test('manual callouts have priority and never overlap labels, markers or each other', async ({ page }) => {
  await boot(page);
  const before = await previewGeometry(page);
  expect(before.labels.length).toBeGreaterThan(0);
  expect(before.markers.length).toBe(1);

  const texts = [
    'Europa occidental ampliada',
    'Frontera norte de África',
    'Asia central y oriental',
    'América del norte',
    'Oceanía insular'
  ];
  for (let i = 0; i < texts.length; i++) await addManual(page, 0, texts[i]);
  await expect(page.locator('#pdfx-callout-list .pdfx-callout-item')).toHaveCount(5);

  let geom = await previewGeometry(page);
  expect(geom.callouts).toHaveLength(5);
  expect(geom.mapRect).toBeTruthy();
  for (const c of geom.callouts) {
    assertInside(geom.mapRect, c);
    expect(c.d).toMatch(/^M[\d.\- ]+L[\d.\- ]+/);
  }
  assertNoOverlap(geom.callouts, geom.labels.concat(geom.markers), 1);

  const manualPaths = Object.fromEntries(geom.callouts.map((c) => [c.id, c.d]));

  // Las propuestas automáticas respetan a los manuales y al resto de capas.
  await page.locator('#pdfx-auto-callout-limit').fill('5');
  await page.locator('#pdfx-auto-callout-generate').click();
  await expect.poll(async () => (await previewGeometry(page)).callouts.filter((c) => c.proposal).length).toBe(5);
  geom = await previewGeometry(page);
  expect(geom.callouts).toHaveLength(10);
  for (const c of geom.callouts) {
    assertInside(geom.mapRect, c);
    expect(c.d).toMatch(/^M[\d.\- ]+L[\d.\- ]+/);
    if (!c.proposal) expect(c.d).toBe(manualPaths[c.id]);
  }
  assertNoOverlap(geom.callouts, geom.labels.concat(geom.markers), 1);
});

test('the printable frame keeps callouts inside and away from reserved Atlas areas', async ({ page }) => {
  await boot(page);
  // Atlas a sangre: el panel de título y la tarjeta de leyenda son zonas reservadas.
  await page.locator('.pdfx-card[data-id="atlas"]').click();
  await expect(page.locator('.pdfx-card[data-id="atlas"]')).toHaveClass(/on/);
  await expect.poll(async () => (await previewSvg(page)).includes('Población')).toBe(true);

  // Feature en la esquina noroeste: su callout cae sobre el panel si no se evita.
  await addManual(page, 0, 'Noroeste atlántico', 'right');
  await page.locator('#pdfx-auto-callout-generate').click();
  await expect.poll(async () => (await previewGeometry(page)).callouts.length).toBeGreaterThanOrEqual(2);

  const info = await page.evaluate(async () => {
    const img = document.querySelector('#pdfx-preview img');
    const svgText = await (await fetch(img.src)).text();
    const holder = document.createElement('div');
    holder.style.cssText = 'position:absolute;left:-9999px;top:0;visibility:hidden';
    holder.innerHTML = svgText;
    document.body.appendChild(holder);
    const svg = holder.querySelector('svg');
    const panel = svg.querySelector('rect[fill="#ffffff"][fill-opacity="0.84"]');
    const pr = panel ? {
      x0: Number(panel.getAttribute('x')), y0: Number(panel.getAttribute('y')),
      x1: Number(panel.getAttribute('x')) + Number(panel.getAttribute('width')),
      y1: Number(panel.getAttribute('y')) + Number(panel.getAttribute('height'))
    } : null;
    holder.remove();
    return pr;
  });
  expect(info).toBeTruthy();

  const geom = await previewGeometry(page);
  expect(geom.mapRect).toEqual({ x0: 0, y0: 0, x1: 1123, y1: 794 });
  for (const c of geom.callouts) {
    assertInside(geom.mapRect, c);
    expect(overlaps(c, info, 1), 'callout sobre el panel reservado').toBe(false);
  }
  assertNoOverlap(geom.callouts, geom.labels.concat(geom.markers), 1);
});

test('a label moved far from its point keeps a visible leader line', async ({ page }) => {
  await boot(page);
  // Muchas anotaciones grandes sobre el mismo punto obligan a las últimas a
  // buscar hueco lejos; todas deben conservar la guía hasta el ancla.
  const longTexts = [
    'Anotación extensa uno del pico central',
    'Anotación extensa dos del pico central',
    'Anotación extensa tres del pico central',
    'Anotación extensa cuatro del pico central',
    'Anotación extensa cinco del pico central',
    'Anotación extensa seis del pico central'
  ];
  await page.locator('#pdfx-callout-size').fill('24');
  for (const t of longTexts) await addManual(page, 5, t);
  await expect(page.locator('#pdfx-callout-list .pdfx-callout-item')).toHaveCount(longTexts.length);
  const geom = await previewGeometry(page);
  expect(geom.callouts).toHaveLength(longTexts.length);
  assertNoOverlap(geom.callouts, geom.labels.concat(geom.markers), 1);
  let farCount = 0;
  for (const c of geom.callouts) {
    assertInside(geom.mapRect, c);
    // La caja se queda donde está el texto y la guía sale del ancla (círculo).
    const cx = (c.x0 + c.x1) / 2, cy = (c.y0 + c.y1) / 2;
    const dist = Math.hypot(cx - c.anchor.x, cy - c.anchor.y);
    if (dist > 180) farCount++;
    const m = c.d.match(/^M([\d.\-]+) ([\d.\-]+)L/);
    expect(m, 'la guía debe empezar en el ancla').toBeTruthy();
    expect(Math.abs(Number(m[1]) - c.anchor.x)).toBeLessThan(0.3);
    expect(Math.abs(Number(m[2]) - c.anchor.y)).toBeLessThan(0.3);
  }
  expect(farCount, 'al menos una etiqueta debe alejarse con leader line').toBeGreaterThan(0);
});
