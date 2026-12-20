const { test, expect } = require('@playwright/test');
const fs = require('fs');
const { inspectPdf } = require('../../scripts/lib/pdf-fidelity');

// Regresión de «Modo B/N y alto contraste» (BACKLOG):
// - la casilla «B/N alto contraste» convierte la hoja a tinta negra sobre
//   papel blanco: mapa en una rampa de grises ordenada y acotada, sin colores
//   cromáticos, y texto en negro/blanco puro;
// - leyendas, tablas y pies cumplen WCAG AA en color y AAA en B/N;
// - la preferencia se recuerda por mapa y el PDF vectorial descargado es gris.

const EXTERNAL = /^https?:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)/;

const GEO = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: {
        _manaName: 'Territorio uno',
        _manaColor: '#dbe9f4',
        Superficie: 10,
        Dato: 'Zona de prueba',
        _manaLabelStyle: { enabled: true, field: '_manaName', haloWidth: 2 },
      },
      geometry: { type: 'Polygon', coordinates: [[[-12, 34], [12, 34], [12, 52], [-12, 52], [-12, 34]]] },
    },
    {
      type: 'Feature',
      properties: {
        _manaName: 'Territorio dos',
        _manaColor: '#9ecae1',
        Superficie: 20,
        Dato: 'Zona de prueba',
        _manaLabelStyle: { enabled: true, field: '_manaName', haloWidth: 2 },
      },
      geometry: { type: 'Polygon', coordinates: [[[20, 34], [44, 34], [44, 52], [20, 52], [20, 34]]] },
    },
    {
      type: 'Feature',
      properties: {
        _manaName: 'Territorio tres',
        _manaColor: '#3182bd',
        Superficie: 30,
        Dato: 'Zona de prueba',
        _manaLabelStyle: { enabled: true, field: '_manaName', haloWidth: 2 },
      },
      geometry: { type: 'Polygon', coordinates: [[[20, 12], [44, 12], [44, 30], [20, 30], [20, 12]]] },
    },
    {
      type: 'Feature',
      properties: {
        _manaName: 'Territorio cuatro',
        _manaColor: '#08519c',
        Superficie: 40,
        Dato: 'Zona de prueba',
        _manaLabelStyle: { enabled: true, field: '_manaName', haloWidth: 2 },
      },
      geometry: { type: 'Polygon', coordinates: [[[-12, 12], [12, 12], [12, 30], [-12, 30], [-12, 12]]] },
    },
  ],
};

async function bootStudio(page) {
  await page.route(EXTERNAL, (route) => route.abort());
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ url: '/css/pdf-export.css' });
  await page.evaluate((data) => {
    window.__events = [];
    window.trackEvent = (name, params) => window.__events.push({ name, params });
    window.LANG = 'es';
    window.getProjectName = () => 'Mapa de prueba';
    window.getEnrichedGeoJSON = () => JSON.parse(JSON.stringify(data));
  }, GEO);
  await page.addScriptTag({ url: '/js/markers.js' });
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

function parseColor(value) {
  const s = String(value || '').trim().toLowerCase();
  if (s === 'white') return { r: 255, g: 255, b: 255 };
  if (s === 'black') return { r: 0, g: 0, b: 0 };
  const hex = /^#(?:([0-9a-f])([0-9a-f])([0-9a-f])|([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2}))$/.exec(s);
  if (hex) {
    if (hex[1]) return { r: parseInt(hex[1] + hex[1], 16), g: parseInt(hex[2] + hex[2], 16), b: parseInt(hex[3] + hex[3], 16) };
    return { r: parseInt(hex[4], 16), g: parseInt(hex[5], 16), b: parseInt(hex[6], 16) };
  }
  const rgb = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/.exec(s);
  if (rgb) return { r: Math.round(Number(rgb[1])), g: Math.round(Number(rgb[2])), b: Math.round(Number(rgb[3])) };
  return null;
}

function channel(v) {
  const x = v / 255;
  return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
}

function luminance(color) {
  return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
}

function contrast(a, b) {
  const la = luminance(a), lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

// Misma fórmula que `bwFeatureColor()` del estudio: rampa acotada ≈6 %–56 %.
function expectedGrey(hex) {
  const c = parseColor(hex);
  const v = Math.round(255 * (0.06 + luminance(c) * 0.50));
  return '#' + [v, v, v].map((n) => n.toString(16).padStart(2, '0')).join('');
}

function colorAttrs(svg) {
  return [...svg.matchAll(/\b(?:fill|stroke|stop-color)="([^"]+)"/g)].map((m) => m[1]);
}

function isChromatic(value) {
  if (/^(none|transparent|currentcolor)$/i.test(value) || /^url\(/i.test(value)) return false;
  const c = parseColor(value);
  return !!c && !(c.r === c.g && c.g === c.b);
}

// Texto visible (sin los halos `aria-hidden` que se pintan detrás de las
// etiquetas del mapa).
function visibleTextFills(svg) {
  const fills = [];
  for (const m of svg.matchAll(/<text\b([^>]*)>([\s\S]*?)<\/text>/g)) {
    if (/aria-hidden="true"/.test(m[1]) || /paint-order="stroke"/.test(m[1])) continue;
    const fill = /\bfill="([^"]+)"/.exec(m[1]);
    if (fill) fills.push(fill[1].toLowerCase());
  }
  return fills;
}

function rampStops(svg) {
  const stops = [...svg.matchAll(/<stop\b[^>]*stop-color="([^"]+)"/g)]
    .map((m) => m[1].toLowerCase())
    .filter((c) => /^#[0-9a-f]{6}$/.test(c));
  return stops;
}

async function openAdvanced(page) {
  const more = page.locator('#pdfx-more');
  if ((await more.getAttribute('aria-expanded')) !== 'true') await more.click();
  await expect(page.locator('#pdfx-opt-bw')).toBeVisible();
}

test('B/N high contrast turns the sheet into an ordered greyscale with AAA text', async ({ page }) => {
  await bootStudio(page);
  await openAdvanced(page);

  const checkbox = page.locator('#pdfx-opt-bw');
  await expect(checkbox).not.toBeChecked();
  await expect(page.locator('#pdfx-bw-hint')).toContainText('WCAG');
  await expect(page.locator('#pdfx-bw-hint')).toContainText('impresora láser');

  // En color, el mapa usa la paleta cromática de las features.
  let svg = await previewSvg(page);
  expect(svg).toContain('fill="#dbe9f4"');
  expect(svg).toContain('fill="#08519c"');

  await checkbox.check();
  await expect.poll(() => previewSvg(page)).not.toContain('#dbe9f4');
  svg = await previewSvg(page);

  // Ningún relleno, trazo o parada de gradiente conserva color cromático.
  const attrs = colorAttrs(svg);
  expect(attrs.length).toBeGreaterThan(10);
  expect(attrs.filter(isChromatic)).toEqual([]);

  // La rampa de leyenda conserva el orden claro→oscuro pero acotada [6 %, 56 %].
  const stops = rampStops(svg);
  expect(stops.length).toBeGreaterThanOrEqual(4);
  const greys = stops.map((hex) => parseInt(hex.slice(1, 3), 16));
  greys.forEach((g) => {
    expect(g).toBeGreaterThanOrEqual(15);
    expect(g).toBeLessThanOrEqual(143);
  });
  for (let i = 1; i < greys.length; i++) expect(greys[i]).toBeLessThan(greys[i - 1]);

  // Las features del mapa usan exactamente la misma rampa que la leyenda.
  expect(svg).toContain('fill="' + expectedGrey('#dbe9f4') + '"');
  expect(svg).toContain('fill="' + expectedGrey('#08519c') + '"');

  // Todo texto visible queda en negro puro o blanco puro (contraste AAA 21:1).
  const textFills = visibleTextFills(svg);
  expect(textFills.length).toBeGreaterThan(3);
  expect(textFills.every((f) => f === '#000000' || f === '#ffffff')).toBe(true);
  expect(textFills).toContain('#000000');
  for (const fill of textFills) {
    const bg = fill === '#000000' ? parseColor('#ffffff') : parseColor('#000000');
    expect(contrast(parseColor(fill), bg)).toBeGreaterThanOrEqual(7);
  }

  // Al desactivar, la hoja recupera los colores originales.
  await checkbox.uncheck();
  await expect.poll(() => previewSvg(page)).toContain('#dbe9f4');
});

test('colour legends and tables meet WCAG AA; B/N text meets AAA', async ({ page }) => {
  await bootStudio(page);

  let svg = await previewSvg(page);
  // Leyenda, tabla y pie comparten las tintas oscuras documentadas.
  expect(svg).toContain('fill="#5f6670"');
  expect(svg).toContain('fill="#6b6660"');
  expect(svg).toContain('fill="#26282d"');

  const paper = parseColor('#fcf9f2');
  const white = parseColor('#ffffff');
  const colourFills = [...new Set(visibleTextFills(svg))];
  expect(colourFills.length).toBeGreaterThan(2);
  for (const fill of colourFills) {
    const c = parseColor(fill);
    expect(c, fill).toBeTruthy();
    expect(contrast(c, paper), fill + ' sobre papel').toBeGreaterThanOrEqual(4.5);
    expect(contrast(c, white), fill + ' sobre blanco').toBeGreaterThanOrEqual(4.5);
  }

  await openAdvanced(page);
  await page.locator('#pdfx-opt-bw').check();
  await expect.poll(() => previewSvg(page)).not.toContain('#5f6670');
  svg = await previewSvg(page);
  for (const fill of [...new Set(visibleTextFills(svg))]) {
    expect(['#000000', '#ffffff']).toContain(fill);
    const bg = fill === '#000000' ? white : parseColor('#000000');
    expect(contrast(parseColor(fill), bg)).toBeGreaterThanOrEqual(7);
  }
});

test('the poster template inverts its gold band to black ink on white', async ({ page }) => {
  await bootStudio(page);
  await page.locator('.pdfx-card[data-id="cartel"]').click();
  await expect.poll(() => previewSvg(page)).toContain('CARTEL');

  let svg = await previewSvg(page);
  expect(svg).toContain('fill="#e8b86d"');

  await openAdvanced(page);
  await page.locator('#pdfx-opt-bw').check();
  await expect.poll(() => previewSvg(page)).not.toContain('#e8b86d');
  svg = await previewSvg(page);

  // La banda dorada pasa a negro puro y el título/banda usan blanco puro.
  expect(svg).toMatch(/<rect x="0" y="0" width="\d+" height="\d+" fill="#000000"\/>/);
  const textFills = visibleTextFills(svg);
  expect(textFills).toContain('#ffffff');
  expect(textFills.every((f) => f === '#000000' || f === '#ffffff')).toBe(true);
  expect(colorAttrs(svg).filter(isChromatic)).toEqual([]);
});

test('B/N preference is remembered per map and the downloaded vector PDF is greyscale', async ({ page }) => {
  await bootStudio(page);
  await openAdvanced(page);
  await page.locator('#pdfx-opt-bw').check();
  await expect.poll(() => previewSvg(page)).not.toContain('#dbe9f4');

  // Cerrar y reabrir conserva el modo B/N.
  await page.locator('.pdfx-close').click();
  await expect(page.locator('#pdfx-modal')).toBeHidden();
  await page.evaluate(() => window.openPdfExport());
  await expect(page.locator('#pdfx-modal')).toBeVisible();
  await expect(page.locator('#pdfx-preview img')).toHaveCount(1, { timeout: 15_000 });
  await expect(page.locator('#pdfx-opt-bw')).toBeChecked();
  await expect.poll(() => previewSvg(page)).not.toContain('#dbe9f4');

  const downloadPromise = page.waitForEvent('download');
  await page.locator('#pdfx-download').click();
  await expect(page.locator('#pdfx-status')).toHaveText('PDF descargado ✓');
  const download = await downloadPromise;
  const bytes = fs.readFileSync(await download.path());
  const report = inspectPdf(bytes);

  expect(report.pdf.valid).toBe(true);
  expect(report.pageCount).toBe(1);
  expect(report.text).toContain('Mapa de prueba');
  expect(report.images).toHaveLength(0);
  // jsPDF escribe el modo gris con los operadores `g`/`G` (DeviceGray): no
  // debe quedar ningún color RGB cromático y sí operadores de gris.
  const drawing = report.pages[0].content
    .replace(/BT[\s\S]*?ET/g, ' ')
    .replace(/<[0-9a-fA-F]*>/g, ' ');
  expect(drawing).toMatch(/(?:^|\s)[-\d.]+\s+g(?=\s|$)/);
  for (const colour of report.pages[0].colors) {
    const [r, g, b] = colour.rgb;
    expect(Math.abs(r - g), JSON.stringify(colour)).toBeLessThanOrEqual(0.002);
    expect(Math.abs(g - b), JSON.stringify(colour)).toBeLessThanOrEqual(0.002);
  }

  const events = await page.evaluate(() => window.__events.filter((e) => e.name === 'export'));
  expect(events).toHaveLength(1);
  expect(events[0].params.bw).toBe(true);
});
