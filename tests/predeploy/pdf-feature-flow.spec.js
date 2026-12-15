const { test, expect } = require('@playwright/test');
const { openArea, chooseArea, chooseLayer } = require('./helpers/pdf-area');
const fs = require('fs');

// Regresión del recorrido completo del estudio PDF (BACKLOG «Tests Playwright
// de la feature»): abrir, cambiar de plantilla, alternar Leyenda/Etiquetas/
// Tabla, aplicar una Región, usar la Vista actual y descargar comprobando el
// nombre y que el archivo no esté vacío. También cubre el caso de un mapa
// mixto con puntos con emoji y polígonos. Los casos de 0/1 feature, capas
// ocultas y cancelación ya viven en `pdf-robustness.spec.js` y
// `pdf-modal-cleanup.spec.js`.
//
// Todo se prueba con dobles de Leaflet y de `getEnrichedGeoJSON`: no se toca
// Firestore ni ningún servicio externo (las CDN se abortan).

const EXTERNAL = /^https?:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)/;

const POLYGON_GEO = {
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
        _manaLabelStyle: { enabled: true, field: '_manaName', haloWidth: 2 },
      },
      geometry: { type: 'Polygon', coordinates: [[[-15, -30], [40, -30], [40, 30], [-15, 30], [-15, -30]]] },
    },
    {
      type: 'Feature',
      properties: {
        _manaName: 'Asia',
        _manaColor: '#c98474',
        Dato: 'Zona de prueba',
        _manaGroupName: 'Regiones',
        _manaGroupId: 'regiones',
        _manaLabelStyle: { enabled: true, field: '_manaName', haloWidth: 2 },
      },
      geometry: { type: 'Polygon', coordinates: [[[45, -5], [140, -5], [140, 55], [45, 55], [45, -5]]] },
    },
  ],
};

// Mapa mixto: un polígono de contexto y tres puntos con emoji del catálogo.
const EMOJI_GEO = {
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
        name: 'Mont Blanc',
        _manaName: 'Mont Blanc',
        _manaColor: '#d97757',
        Altitud: 4808,
        Dato: 'Cumbre de los Alpes',
        _manaGroupName: 'Cumbres',
        _manaGroupId: 'cumbres',
        markerType: 'emoji_mountain',
        _manaMarkerType: 'emoji_mountain',
        _manaEmojiSize: 44,
        _manaLabelStyle: { enabled: true, field: '_manaName', haloWidth: 2 },
      },
      geometry: { type: 'Point', coordinates: [6.86, 45.83] },
    },
    {
      type: 'Feature',
      properties: {
        name: 'Teide',
        _manaName: 'Teide',
        _manaColor: '#e8b86d',
        Altitud: 3715,
        Dato: 'Cumbre de Tenerife',
        _manaGroupName: 'Cumbres',
        _manaGroupId: 'cumbres',
        markerType: 'emoji_mountain',
        _manaMarkerType: 'emoji_mountain',
        _manaEmojiSize: 36,
        _manaLabelStyle: { enabled: true, field: '_manaName', haloWidth: 2 },
      },
      geometry: { type: 'Point', coordinates: [-16.64, 28.27] },
    },
    {
      type: 'Feature',
      properties: {
        name: 'Oficina de prueba',
        _manaName: 'Oficina de prueba',
        _manaColor: '#8fbf9f',
        Visitantes: 1200,
        Dato: 'Punto de prueba',
        _manaGroupName: 'Lugares',
        _manaGroupId: 'lugares',
        markerType: 'emoji_home',
        _manaMarkerType: 'emoji_home',
        _manaEmojiSize: 30,
        _manaLabelStyle: { enabled: true, field: '_manaName', haloWidth: 2 },
      },
      geometry: { type: 'Point', coordinates: [2.17, 41.38] },
    },
  ],
};

const MAP_BOUNDS = [-12, 34, 34, 60];

async function bootPdfModal(page, { geo = POLYGON_GEO, markers = false } = {}) {
  await page.route(EXTERNAL, (route) => route.abort());
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ url: '/css/pdf-export.css' });
  await page.evaluate(
    ({ geo, mapBounds }) => {
      window.__events = [];
      window.trackEvent = (name, params) => window.__events.push({ name, params });
      window.LANG = 'es';
      window.getProjectName = () => 'Mapa de prueba';
      // Doble mínimo de Leaflet: «Vista actual» necesita bounds reales.
      window.map = {
        getBounds: () => ({
          getWest: () => mapBounds[0],
          getSouth: () => mapBounds[1],
          getEast: () => mapBounds[2],
          getNorth: () => mapBounds[3],
        }),
      };
      window.getEnrichedGeoJSON = () => JSON.parse(JSON.stringify(geo));
    },
    { geo, mapBounds: MAP_BOUNDS }
  );
  if (markers) await page.addScriptTag({ url: '/js/markers.js' });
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

async function previewSrc(page) {
  return page.evaluate(() => {
    const img = document.querySelector('#pdfx-preview img');
    return img ? img.getAttribute('src') || '' : '';
  });
}

// El preview se repinta en dos pasos (rápido → detalle); esperamos a que la
// imagen ya cargada tenga píxeles y no sea una página en blanco.
async function expectPainted(page) {
  const stats = await page.evaluate(async () => {
    const img = document.querySelector('#pdfx-preview img');
    if (!img) return null;
    if (!img.complete || !img.naturalWidth) {
      await new Promise((resolve) => {
        img.addEventListener('load', resolve, { once: true });
        img.addEventListener('error', resolve, { once: true });
      });
    }
    const w = 180;
    const h = Math.max(1, Math.round((w * img.naturalHeight) / img.naturalWidth));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;
    const colors = new Set();
    let dark = 0;
    for (let i = 0; i < data.length; i += 4) {
      colors.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
      const l = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
      if (l < 220) dark++;
    }
    return { naturalWidth: img.naturalWidth, colors: colors.size, darkRatio: dark / (w * h) };
  });
  expect(stats, 'no hay imagen de vista previa').not.toBeNull();
  expect(stats.naturalWidth).toBeGreaterThan(0);
  expect(stats.colors, 'la vista previa parece una página en blanco').toBeGreaterThan(8);
  expect(stats.darkRatio, 'la vista previa no tiene tinta').toBeGreaterThan(0.01);
}

async function drawRegion(page) {
  const box = await page.locator('#pdfx-picker-map').boundingBox();
  await page.mouse.move(box.x + box.width * 0.15, box.y + box.height * 0.2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.85, box.y + box.height * 0.8, { steps: 10 });
  await page.mouse.up();
}

async function downloadPdf(page) {
  const downloadPromise = page.waitForEvent('download', { timeout: 30_000 });
  await page.locator('#pdfx-download').click();
  const download = await downloadPromise;
  const file = await download.path();
  expect(file).toBeTruthy();
  const bytes = fs.readFileSync(file);
  expect(bytes.length).toBeGreaterThan(1_000);
  expect(bytes.subarray(0, 4).toString('latin1')).toBe('%PDF');
  return { download, size: bytes.length };
}

test('the whole journey: template, toggles, region, current view and a real PDF', async ({ page }) => {
  await bootPdfModal(page);

  // 1. Abrir: Dossier por defecto, pintado y con leyenda y tabla.
  await expect(page.locator('#pdfx-caption')).toHaveText('Dossier · A4 · vertical');
  await expectPainted(page);
  const svg = await previewSvg(page);
  expect(svg).toContain('ELEMENTOS DEL MAPA'); // leyenda categórica por capa
  expect(svg).toContain('LUGAR'); // cabecera de la tabla de datos
  expect(svg).toContain('Europa'); // las etiquetas se activan si el mapa las trae
  const dossierSrc = await previewSrc(page);

  // 2. Alternar Leyenda: desaparece del SVG y vuelve al reactivarla.
  await page.locator('#pdfx-opt-legend').uncheck();
  await expect.poll(() => previewSvg(page)).not.toContain('ELEMENTOS DEL MAPA');
  await page.locator('#pdfx-opt-legend').check();
  await expect.poll(() => previewSvg(page)).toContain('ELEMENTOS DEL MAPA');

  // 3. Alternar Tabla: su cabecera sale y entra del documento.
  await page.locator('#pdfx-opt-table').uncheck();
  await expect.poll(() => previewSvg(page)).not.toContain('LUGAR');
  await page.locator('#pdfx-opt-table').check();
  await expect.poll(() => previewSvg(page)).toContain('LUGAR');

  // 4. Alternar Etiquetas: los nombres salen y vuelven al mapa.
  await page.locator('#pdfx-opt-labels').uncheck();
  await expect.poll(() => previewSvg(page)).not.toContain('Europa');
  await page.locator('#pdfx-opt-labels').check();
  await expect.poll(() => previewSvg(page)).toContain('Europa');
  await expect.poll(() => previewSvg(page)).toContain('África');
  await expectPainted(page);

  // 5. Cambiar plantilla: el preview se vuelve a pintar con el nuevo tamaño.
  await page.locator('.pdfx-card[data-id="atlas"]').click();
  await expect(page.locator('.pdfx-card[data-id="atlas"]')).toHaveClass(/on/);
  await expect(page.locator('#pdfx-caption')).toHaveText('Atlas · A4 · horizontal');
  await expect.poll(() => previewSrc(page)).not.toBe(dossierSrc);
  await expectPainted(page);

  // 6. Aplicar una Región: se elige el rectángulo y el encuadre se recorta.
  await chooseArea(page, 'region');
  await expect(page.locator('#pdfx-picker')).toBeVisible();
  await expectPainted(page); // la miniatura sigue visible durante el encuadre
  await drawRegion(page);
  await expect(page.locator('[data-picker-apply]')).toBeEnabled();
  await page.locator('[data-picker-apply]').click();
  await expect(page.locator('#pdfx-picker')).toBeHidden();
  await expect(page.locator('[data-area="region"]')).toHaveClass(/on/);
  await expect(page.locator('#pdfx-frame-hint')).toHaveText('Se usará la zona seleccionada.');
  await expectPainted(page);

  // 7. Usar la Vista actual: vuelve a los bounds del editor.
  await chooseArea(page, 'view');
  await expect(page.locator('[data-area="view"]')).toHaveClass(/on/);
  await expect(page.locator('#pdfx-frame-hint')).toHaveText('Se usará la zona visible en el editor.');
  await expectPainted(page);

  // 8. Descargar: nombre estable y PDF real, no un archivo vacío.
  const { download, size } = await downloadPdf(page);
  expect(download.suggestedFilename()).toBe('mapa-de-prueba-mana-maps.pdf');
  expect(size).toBeGreaterThan(10_000);
  await expect(page.locator('#pdfx-status')).toHaveText('PDF descargado ✓');
  await expect(page.locator('#pdfx-download')).toBeEnabled();
});

test('a map mixing polygons and emoji points keeps the icons and downloads', async ({ page }) => {
  await bootPdfModal(page, { geo: EMOJI_GEO, markers: true });

  await expect(page.locator('#pdfx-modal')).toBeVisible();
  await expectPainted(page);

  // Los tres puntos usan iconos vectoriales del catálogo (no el punto genérico
  // ni texto con la fuente emoji del sistema).
  const svg = await previewSvg(page);
  expect((svg.match(/data-marker-type="emoji_mountain"/g) || []).length).toBe(2);
  expect(svg).toContain('data-marker-type="emoji_home"');
  expect(svg).not.toContain('🏔️');
  expect(svg).not.toContain('🏠');
  expect(svg).not.toMatch(/font-family="[^"]*Emoji/);
  expect(svg).not.toContain('pdfx-clip-dossier-dots-0');

  // Las etiquetas se activan solas en mapas pequeños y conviven con los iconos.
  expect(svg).toContain('Mont Blanc');
  await page.locator('#pdfx-opt-labels').uncheck();
  await expect.poll(() => previewSvg(page)).not.toContain('Mont Blanc');
  expect(await previewSvg(page)).toContain('data-marker-type="emoji_mountain"');
  await page.locator('#pdfx-opt-labels').check();
  await expect.poll(() => previewSvg(page)).toContain('Mont Blanc');
  const labeled = await previewSvg(page);
  expect(labeled).toContain('data-marker-type="emoji_mountain"');
  expect(labeled).toContain('Oficina de prueba');

  await expectPainted(page);
  const { download, size } = await downloadPdf(page);
  expect(download.suggestedFilename()).toBe('mapa-de-prueba-mana-maps.pdf');
  expect(size).toBeGreaterThan(10_000);
});
