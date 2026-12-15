const { test, expect } = require('@playwright/test');
const fs = require('fs');

// Regresión de «Generar el PDF con geometría y texto vectoriales» (BACKLOG):
// con jsPDF + svg2pdf cargados, la descarga deja de ser un JPEG a página
// completa. El PDF debe contener fuentes embebidas y operadores de texto
// (seleccionable/buscable), no una única imagen DCT y pesar menos que el raster
// equivalente. El pipeline raster sigue siendo el respaldo cuando esos
// recursos no están presentes (lo cubre pdf-fallbacks.spec.js).

const EXTERNAL = /^https?:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)/;

const GEO = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: {
        _manaName: 'Europa',
        _manaColor: '#7fb3d5',
        Superficie: 42,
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
        Superficie: 31,
        Dato: 'Zona de prueba',
        _manaGroupName: 'Regiones',
        _manaGroupId: 'regiones',
      },
      geometry: { type: 'Polygon', coordinates: [[[-15, -30], [40, -30], [40, 30], [-15, 30], [-15, -30]]] },
    },
  ],
};

const POINT_GEO = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: {
        _manaName: 'Madrid',
        _manaColor: '#c98474',
        Dato: 'Capital',
        _manaGroupName: 'Ciudades',
        _manaGroupId: 'ciudades',
        _manaMarkerType: 'emoji_building',
        _manaEmojiSize: 34,
        _manaLabelStyle: { enabled: true, field: '_manaName', haloWidth: 2 },
      },
      geometry: { type: 'Point', coordinates: [-3.7038, 40.4168] },
    },
  ],
};

async function bootVector(page, geo, options) {
  const raster = !!(options && options.raster);
  await page.route(EXTERNAL, (route) => route.abort());
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ url: '/css/pdf-export.css' });
  await page.evaluate((data) => {
    window.__events = [];
    window.trackEvent = (name, params) => window.__events.push({ name, params });
    window.LANG = 'es';
    window.getProjectName = () => 'Mapa de prueba';
    window.getEnrichedGeoJSON = () => JSON.parse(JSON.stringify(data));
  }, geo);
  // El catálogo de marcadores aporta los emoji reales del mapa.
  await page.addScriptTag({ url: '/js/markers.js' });
  if (!raster) {
    await page.addScriptTag({ url: '/js/vendor/jspdf.umd.min.js' });
    await page.addScriptTag({ url: '/js/vendor/svg2pdf.umd.min.js' });
  }
  await page.addScriptTag({ url: '/js/pdf-export.js' });
  await page.evaluate(() => window.openPdfExport());
  await expect(page.locator('#pdfx-modal')).toBeVisible();
  await expect(page.locator('#pdfx-preview img')).toHaveCount(1, { timeout: 15_000 });
}

function readPdf(file) {
  const bytes = fs.readFileSync(file);
  const text = bytes.toString('latin1');
  return { bytes, text };
}

test('the downloaded PDF is vector, embeds DM Sans and stays searchable', async ({ page }) => {
  await bootVector(page, GEO);

  const downloadPromise = page.waitForEvent('download');
  await page.locator('#pdfx-download').click();
  await expect(page.locator('#pdfx-status')).toHaveText('PDF descargado ✓');
  const download = await downloadPromise;
  const file = await download.path();

  expect(download.suggestedFilename()).toMatch(/-mana-maps\.pdf$/);
  const { bytes, text } = readPdf(file);

  // El PDF no es una página JPEG: hay texto real, fuentes embebidas y paths.
  expect(bytes.length).toBeGreaterThan(1_000);
  expect(text.startsWith('%PDF-')).toBe(true);
  expect(text).not.toMatch(/DCTDecode/);
  expect(text).not.toMatch(/\/Subtype \/Image/);
  expect(text).toMatch(/\/BaseFont \/DM#20Sans/);
  expect(text).toMatch(/\/BaseFont \/DM#20Mono/);
  expect(text).toMatch(/\/ToUnicode/);
  expect((text.match(/T[jJ]/g) || []).length).toBeGreaterThan(5);
  expect(text).toMatch(/\/MediaBox \[0 0 595\.28/);

  // La traza interna confirma que se usó la ruta vectorial, no el raster.
  const debug = await page.evaluate(() => JSON.parse(JSON.stringify(window.ManaPdfExport._debug.last)));
  expect(debug.vector).toBe(true);
  expect(debug.buildBytes).toBeGreaterThan(1_000);
});

test('emoji markers travel as catalog vector SVG, not images or system-font text', async ({ page }) => {
  await bootVector(page, POINT_GEO);

  // El preview ya sustituye el emoji por el SVG vectorial del catálogo.
  const preview = await page.evaluate(async () => {
    const img = document.querySelector('#pdfx-preview img');
    if (!img || !img.src) return '';
    const res = await fetch(img.src);
    return res.text();
  });
  expect(preview).toContain('data-marker-type="emoji_building"');
  expect(preview).not.toContain('🏢');
  expect(preview).not.toMatch(/font-family="[^"]*Emoji/);

  const downloadPromise = page.waitForEvent('download');
  await page.locator('#pdfx-download').click();
  const download = await downloadPromise;
  const { text } = readPdf(await download.path());

  // Ni imágenes ni texto con fuente emoji: el marcador es un grupo de paths
  // vectoriales del catálogo y el resto de la página sigue siendo vectorial.
  expect(text).not.toMatch(/\/Subtype \/Image/);
  expect(text).not.toMatch(/DCTDecode/);
  expect(text).toMatch(/\/BaseFont \/DM#20Sans/);
  expect((text.match(/T[jJ]/g) || []).length).toBeGreaterThan(3);
  expect((text.match(/\/MediaBox \[0 0 595\.28/) || []).length).toBe(1);
});

test('the vector PDF weighs less than the raster fallback for the same page', async ({ page }) => {
  await bootVector(page, GEO);
  const vectorPromise = page.waitForEvent('download');
  await page.locator('#pdfx-download').click();
  const vector = await vectorPromise;
  const vectorBytes = fs.readFileSync(await vector.path());

  // Misma hoja, pero sin jsPDF/svg2pdf: cae al pipeline raster JPEG.
  const rasterPage = await page.context().newPage();
  await bootVector(rasterPage, GEO, { raster: true });
  const rasterPromise = rasterPage.waitForEvent('download');
  await rasterPage.locator('#pdfx-download').click();
  const raster = await rasterPromise;
  const rasterBytes = fs.readFileSync(await raster.path());
  const rasterText = rasterBytes.toString('latin1');

  expect(rasterText).toMatch(/DCTDecode/);
  const rasterDebug = await rasterPage.evaluate(() => JSON.parse(JSON.stringify(window.ManaPdfExport._debug.last)));
  expect(rasterDebug.vector).not.toBe(true);
  // El criterio del BACKLOG: el vector no solo es nítido, también pesa menos.
  expect(vectorBytes.length).toBeLessThan(rasterBytes.length);
});

test('catalog shape and line markers are drawn as vector icons in the sheet', async ({ page }) => {
  const iconGeo = {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: {
          _manaName: 'Pin de prueba',
          _manaColor: '#c98474',
          Dato: 'Marcador de forma',
          _manaGroupName: 'Iconos',
          _manaGroupId: 'iconos',
          _manaMarkerType: 'pin',
        },
        geometry: { type: 'Point', coordinates: [-4, 40] },
      },
      {
        type: 'Feature',
        properties: {
          _manaName: 'Casa de prueba',
          _manaColor: '#7fb3d5',
          Dato: 'Icono de catálogo',
          _manaGroupName: 'Iconos',
          _manaGroupId: 'iconos',
          _manaMarkerType: 'home',
        },
        geometry: { type: 'Point', coordinates: [-2, 39] },
      },
      {
        type: 'Feature',
        properties: {
          _manaName: 'Sol de prueba',
          _manaColor: '#e8b86d',
          Dato: 'Emoji con círculos',
          _manaGroupName: 'Iconos',
          _manaGroupId: 'iconos',
          _manaMarkerType: 'emoji_sun',
          _manaEmojiSize: 30,
        },
        geometry: { type: 'Point', coordinates: [0, 41] },
      },
      {
        type: 'Feature',
        properties: {
          _manaName: 'Juego de prueba',
          _manaColor: '#9fb98a',
          Dato: 'Emoji con grupos',
          _manaGroupName: 'Iconos',
          _manaGroupId: 'iconos',
          _manaMarkerType: 'emoji_game',
          _manaEmojiSize: 44,
        },
        geometry: { type: 'Point', coordinates: [2, 41] },
      },
    ],
  };
  await bootVector(page, iconGeo);

  const preview = await page.evaluate(async () => {
    const img = document.querySelector('#pdfx-preview img');
    if (!img || !img.src) return '';
    const res = await fetch(img.src);
    return res.text();
  });
  expect(preview).toContain('data-marker-type="pin"');
  expect(preview).toContain('data-marker-type="home"');
  expect(preview).toContain('data-marker-type="emoji_sun"');
  expect(preview).toContain('data-marker-type="emoji_game"');
  expect(preview).not.toContain('☀️');
  expect(preview).not.toContain('🎮');
  expect(preview).not.toContain('pdfx-clip-dossier-dots-0');

  const downloadPromise = page.waitForEvent('download');
  await page.locator('#pdfx-download').click();
  const download = await downloadPromise;
  const { text } = readPdf(await download.path());
  expect(text).not.toMatch(/\/Subtype \/Image/);
  expect(text).not.toMatch(/DCTDecode/);
  expect(text).toMatch(/\/BaseFont \/DM#20Sans/);
});
