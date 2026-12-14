const { test, expect } = require('@playwright/test');
const { openArea, chooseArea, chooseLayer } = require('./helpers/pdf-area');

// Regresión de «Capturar vista actual»: el estudio se minimiza para poder
// mover y ampliar el mapa del editor y el encuadre se fija con lo que se ve en
// ese momento, sin cerrar el modal ni depender del zoom previo a abrirlo.

const EXTERNAL = /^https?:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)/;

const GEO = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { _manaName: 'Europa', _manaColor: '#7fb3d5', Superficie: 42, Dato: 'Zona de prueba', _manaGroupName: 'Regiones Europa', _manaGroupId: 'europa' },
      geometry: { type: 'Polygon', coordinates: [[[-10, 36], [30, 36], [30, 58], [-10, 58], [-10, 36]]] },
    },
    {
      type: 'Feature',
      properties: { _manaName: 'África', _manaColor: '#f0a868', Superficie: 31, Dato: 'Zona de prueba', _manaGroupName: 'Regiones África', _manaGroupId: 'africa' },
      geometry: { type: 'Polygon', coordinates: [[[-15, -30], [40, -30], [40, 30], [-15, 30], [-15, -30]]] },
    },
  ],
};

const BOTH = [-30, -40, 60, 65];
const EUROPE_ONLY = [-14, 32, 32, 60];

async function bootEditor(page, lang) {
  await page.route(EXTERNAL, (route) => route.abort());
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ url: '/css/ui-controls.css' });
  await page.addStyleTag({ url: '/css/pdf-export.css' });
  await page.evaluate(({ data, bounds, language }) => {
    if (typeof window.applyTranslations === 'function') window.applyTranslations(language);
    else window.LANG = language;
    window.__mapBounds = bounds.slice();
    // Doble mínimo de Leaflet con bounds mutables: simula mover el mapa.
    window.map = {
      getBounds: () => {
        const b = window.__mapBounds;
        return {
          getWest: () => b[0],
          getSouth: () => b[1],
          getEast: () => b[2],
          getNorth: () => b[3],
        };
      },
    };
    window.getProjectName = () => 'Mapa de prueba';
    window.getEnrichedGeoJSON = () => JSON.parse(JSON.stringify(data));
  }, { data: GEO, bounds: BOTH, language: lang || 'es' });
  await page.addScriptTag({ url: '/js/pdf-export.js' });
  await page.evaluate(() => window.openPdfExport());
  await expect(page.locator('#pdfx-modal')).toBeVisible();
  await expect(page.locator('#pdfx-preview img')).toHaveCount(1, { timeout: 15_000 });
}

async function bootPublic(page, lang, withViewBounds) {
  await page.route(EXTERNAL, (route) => route.abort());
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ url: '/css/ui-controls.css' });
  await page.addStyleTag({ url: '/css/pdf-export.css' });
  await page.evaluate(({ data, bounds, language }) => {
    if (typeof window.applyTranslations === 'function') window.applyTranslations(language);
    else window.LANG = language;
    window.__mapBounds = bounds.slice();
    window.__publicViewBounds = () => {
      const b = window.__mapBounds;
      return { west: b[0], south: b[1], east: b[2], north: b[3] };
    };
    window.__publicGeo = data;
  }, { data: GEO, bounds: BOTH, language: lang || 'es' });
  await page.addScriptTag({ url: '/js/pdf-export.js' });
  await page.evaluate((withBounds) => window.ManaPdfExport.openPublic({
    geo: window.__publicGeo,
    title: 'Mapa publicado',
    source: 'Fuente de prueba',
    date: '2026',
    viewBounds: withBounds ? window.__publicViewBounds : undefined,
  }), withViewBounds !== false);
  await expect(page.locator('#pdfx-modal')).toBeVisible();
  await expect(page.locator('#pdfx-preview img')).toHaveCount(1, { timeout: 15_000 });
}

async function previewSvg(page) {
  return page.evaluate(async () => {
    const img = document.querySelector('#pdfx-preview img');
    if (!img || !img.src) return '';
    try { return await (await fetch(img.src)).text(); } catch (e) { return ''; }
  });
}

async function moveMap(page, bounds) {
  await page.evaluate((b) => { window.__mapBounds = b.slice(); }, bounds);
}

test('capture current view reads the map bounds while the studio is minimized', async ({ page }) => {
  await bootEditor(page);

  await openArea(page);
  const capture = page.locator('[data-area="capture"]');
  await expect(capture).toBeVisible();
  await expect(capture).toHaveText(/Ajustar la vista/);
  await capture.click();

  // El encuadre inicial muestra ambas capas.
  expect(await previewSvg(page)).toContain('Regiones África');

  // Estudio minimizado: manda el mapa y solo la barra de captura es interactiva.
  await expect(page.locator('.pdfx-dialog')).toBeHidden();
  await expect(page.locator('#pdfx-capture-bar')).toBeVisible();
  await expect(page.locator('#pdfx-modal')).toHaveClass(/is-capturing/);
  await expect(page.locator('html')).toHaveClass(/pdfx-capturing/);
  await expect(page.locator('#pdfx-capture-note')).toHaveText('Mueve y amplía el mapa; después pulsa «Capturar vista».');

  // El usuario mueve el mapa con el modal minimizado.
  await moveMap(page, EUROPE_ONLY);
  await page.locator('[data-capture-apply]').click();

  // Vuelve el estudio, con «Vista actual» fijada a lo que se veía al capturar.
  await expect(page.locator('.pdfx-dialog')).toBeVisible();
  await expect(page.locator('#pdfx-capture-bar')).toBeHidden();
  await expect(page.locator('#pdfx-modal')).not.toHaveClass(/is-capturing/);
  await expect(page.locator('html')).not.toHaveClass(/pdfx-capturing/);
  await expect(page.locator('[data-area="view"]')).toHaveClass(/on/);
  await expect(page.locator('#pdfx-frame-hint')).toHaveText('Se usará la zona visible en el editor.');

  // Los datos se filtran por el rectángulo capturado: solo Europa.
  await expect.poll(async () => (await previewSvg(page)).includes('Regiones Europa')).toBe(true);
  const svg = await previewSvg(page);
  expect(svg).not.toContain('Regiones África');
  expect(svg).not.toContain('África');
});

test('cancelling capture restores the previous frame and the map stays usable', async ({ page }) => {
  await bootEditor(page);

  await chooseLayer(page, 'Regiones África');
  await expect(page.locator('#pdfx-frame-hint')).toHaveText('Se usará solo la capa «Regiones África».');

  await chooseArea(page, 'capture');
  await moveMap(page, EUROPE_ONLY);
  await page.locator('[data-capture-cancel]').click();

  // Cancelar no aplica el nuevo rectángulo: sigue mandando la capa elegida.
  await expect(page.locator('.pdfx-dialog')).toBeVisible();
  await expect(page.locator('#pdfx-capture-bar')).toBeHidden();
  await expect(page.locator('#pdfx-area-value')).toHaveText('Capa: Regiones África');
  await expect(page.locator('#pdfx-frame-hint')).toHaveText('Se usará solo la capa «Regiones África».');
  expect(await previewSvg(page)).not.toContain('Regiones Europa');
});

test('Escape leaves capture mode before closing the studio', async ({ page }) => {
  await bootEditor(page);

  await chooseArea(page, 'capture');
  await expect(page.locator('#pdfx-capture-bar')).toBeVisible();
  await page.keyboard.press('Escape');

  await expect(page.locator('#pdfx-capture-bar')).toBeHidden();
  await expect(page.locator('#pdfx-modal')).toBeVisible();
  await expect(page.locator('#pdfx-modal')).not.toHaveClass(/is-capturing/);

  // Un segundo Escape sí cierra el modal, sin dejar clases colgadas.
  await page.keyboard.press('Escape');
  await expect(page.locator('#pdfx-modal')).toBeHidden();
  await expect(page.locator('html')).not.toHaveClass(/pdfx-capturing/);
});

test('the public viewer can also capture its visible map area', async ({ page }) => {
  await bootPublic(page);

  await chooseArea(page, 'capture');
  await moveMap(page, EUROPE_ONLY);
  await page.locator('[data-capture-apply]').click();

  await expect(page.locator('[data-area="view"]')).toHaveClass(/on/);
  await expect(page.locator('#pdfx-frame-hint')).toHaveText('Se usará la zona visible del mapa.');
  await expect.poll(async () => (await previewSvg(page)).includes('Regiones Europa')).toBe(true);
  expect(await previewSvg(page)).not.toContain('Regiones África');
});

test('capture copy speaks English', async ({ page }) => {
  await bootEditor(page, 'en');

  await openArea(page);
  const capture = page.locator('[data-area="capture"]');
  await expect(capture).toHaveText(/Adjust the view/);
  await capture.click();
  await expect(page.locator('#pdfx-capture-note')).toHaveText('Move and zoom the map, then press “Capture view”.');
  await expect(page.locator('[data-capture-apply]')).toHaveText(/Capture view/);
  await page.locator('[data-capture-apply]').click();
  await expect(page.locator('#pdfx-frame-hint')).toHaveText('The visible editor area will be used.');
});

test('a failed capture keeps the previous frame and explains why', async ({ page }) => {
  await bootEditor(page);

  // El encuadre previo es una capa: si la captura falla debe seguir mandando.
  await chooseLayer(page, 'Regiones África');
  await expect(page.locator('#pdfx-frame-hint')).toHaveText('Se usará solo la capa «Regiones África».');

  await page.evaluate(() => {
    window.map.getBounds = () => { throw new Error('map unavailable'); };
  });
  await chooseArea(page, 'capture');
  await page.locator('[data-capture-apply]').click();

  await expect(page.locator('#pdfx-capture-bar')).toBeHidden();
  await expect(page.locator('#pdfx-modal')).not.toHaveClass(/is-capturing/);
  await expect(page.locator('html')).not.toHaveClass(/pdfx-capturing/);
  await expect(page.locator('#pdfx-area-value')).toHaveText('Capa: Regiones África');
  await expect(page.locator('#pdfx-frame-hint')).toHaveText('Se usará solo la capa «Regiones África».');
  await expect(page.locator('#pdfx-status')).toContainText('No se pudo leer la vista actual; se mantiene el encuadre anterior.');
  await expect(page.locator('#pdfx-area-trigger')).toBeFocused();

  // El estudio sigue operativo: la vista previa mantiene solo el grupo.
  expect(await previewSvg(page)).not.toContain('Regiones Europa');
});

test('capture works with the keyboard and returns focus to the shortcut', async ({ page }) => {
  await bootEditor(page);

  const trigger = page.locator('#pdfx-area-trigger');
  await trigger.focus();
  await page.keyboard.press('Enter');
  const capture = page.locator('[data-area="capture"]');
  await capture.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#pdfx-capture-bar')).toBeVisible();
  // El foco entra en la acción principal para poder capturar sin ratón.
  await expect(page.locator('[data-capture-apply]')).toBeFocused();

  // Escape cancela y devuelve el foco al menú de área, sin cerrar el estudio.
  await page.keyboard.press('Escape');
  await expect(page.locator('#pdfx-capture-bar')).toBeHidden();
  await expect(page.locator('#pdfx-modal')).toBeVisible();
  await expect(trigger).toBeFocused();

  // Camino completo por teclado: abrir, mover, aplicar.
  await page.keyboard.press('Enter');
  await capture.focus();
  await page.keyboard.press('Enter');
  await moveMap(page, EUROPE_ONLY);
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-area="view"]')).toHaveClass(/on/);
  await expect(trigger).toBeFocused();
});

test('the public viewer without visible bounds hides the capture shortcut', async ({ page }) => {
  await bootPublic(page, 'es', false);

  // Sin mapa interactivo detrás no se ofrece ni «Vista actual» ni capturar.
  await expect(page.locator('[data-area="view"]')).toBeHidden();
  await expect(page.locator('[data-area="capture"]')).toBeHidden();
  await expect(page.locator('#pdfx-frame-hint')).toHaveText('Se usará todo el mapa publicado.');
});
