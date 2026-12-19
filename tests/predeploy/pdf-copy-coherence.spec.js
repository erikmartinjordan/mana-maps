const { test, expect } = require('@playwright/test');
const { openArea, chooseArea, chooseLayer } = require('./helpers/pdf-area');
const fs = require('fs');
const path = require('path');

// Regresión de «Coherencia de copy, iconos y microinteracciones»: el estudio
// PDF comparte el glosario del producto (Plantilla / Encuadre / Zona / Vista
// actual), usa los iconos SVG del editor y anuncia pistas, selección y estados
// en regiones vivas. Los estados vacíos ofrecen la salida «Usar todo el mapa».

const repoRoot = path.resolve(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');
const js = read('site/js/pdf-export.js');
const css = read('site/css/pdf-export.css');
const doc = read('docs/pdf-studio-identity.md');

const EXTERNAL = /^https?:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)/;

const GEO = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { _manaName: 'Europa', _manaColor: '#7fb3d5', Superficie: 42, Dato: 'Zona de prueba', _manaGroupName: 'Regiones', _manaGroupId: 'regiones' },
      geometry: { type: 'Polygon', coordinates: [[[-10, 36], [30, 36], [30, 58], [-10, 58], [-10, 36]]] },
    },
    {
      type: 'Feature',
      properties: { _manaName: 'África', _manaColor: '#f0a868', Superficie: 31, Dato: 'Zona de prueba', _manaGroupName: 'Regiones', _manaGroupId: 'regiones' },
      geometry: { type: 'Polygon', coordinates: [[[-15, -30], [40, -30], [40, 30], [-15, 30], [-15, -30]]] },
    },
  ],
};

async function bootPdf(page, lang) {
  await page.route(EXTERNAL, (route) => route.abort());
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ url: '/css/ui-controls.css' });
  await page.addStyleTag({ url: '/css/pdf-export.css' });
  await page.evaluate(({ geo, lang }) => {
    // i18n.js declara `let LANG` en el ámbito global léxico: asignar
    // `window.LANG` crea una propiedad que ese binding sombrea y pdf-export.js
    // seguiría leyendo el idioma anterior. Usamos el mecanismo real de la app.
    if (typeof window.applyTranslations === 'function') window.applyTranslations(lang);
    else window.LANG = lang;
    window.getProjectName = () => 'Mapa de prueba';
    window.getEnrichedGeoJSON = () => JSON.parse(JSON.stringify(geo));
  }, { geo: GEO, lang });
  await page.addScriptTag({ url: '/js/pdf-export.js' });
  await page.evaluate(() => window.openPdfExport());
  await expect(page.locator('#pdfx-modal')).toBeVisible();
  await expect(page.locator('#pdfx-preview img')).toHaveCount(1, { timeout: 15_000 });
}

test('the chrome uses one glossary and no old synonyms', async () => {
  // Plantilla visible como rótulo del radiogroup y Área como control.
  expect(js).toContain('id="pdfx-templates-label"');
  expect(js).toContain('role="radiogroup" aria-labelledby="pdfx-templates-label"');
  expect(js).toContain("tr('Plantillas', 'Templates')");
  expect(js).toContain("tr('Área', 'Area')");
  // «Grupo» desaparece: la capa se llama capa, como en el panel del editor.
  expect(js).not.toContain("tr('Región'");
  expect(js).not.toContain("tr('Recorte'");
  expect(js).not.toContain("tr('Grupo");
  expect(js).toContain("tr('Capa: '");
  expect(js).toContain("tr('Dibujar una zona…', 'Draw an area…')");
  expect(js).toContain("tr('Todo el mapa', 'Whole map')");
  expect(js).toContain("tr('Vista actual', 'Current view')");
  expect(js).toContain("tr('Limpiar zona', 'Clear area')");
});

test('the icons follow the app SVG idiom and never use emoji', async () => {
  expect(js).toContain('var ICONS = {');
  expect(js).toContain('function icon(name)');
  expect(js).toContain('class="pdfx-ico"');
  expect(js).toContain('stroke="currentColor" stroke-width="2"');
  expect(js).toContain('aria-hidden="true" focusable="false"');
  // Los botones con texto llevan su icono; el cierre ya no es el glifo «×».
  expect(js).toContain("icon('pdf') + esc(tr('Descargar PDF'");
  expect(js).toContain("icon('download') + esc(tr('Descargar PDF'");
  expect(js).toContain("icon('share') + esc(tr('Compartir PDF'");
  expect(js).toContain("icon('close')");
  expect(js).not.toContain('>×</button>');
  // El copy del chrome no mete emojis.
  const chrome = js.slice(js.indexOf('function ensureModal'), js.indexOf('function frameBounds'));
  expect(chrome).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u);
});

test('hints, picker note and status are live regions', async () => {
  expect(js).toContain('id="pdfx-frame-hint" role="status" aria-live="polite" aria-atomic="true"');
  expect(js).toContain('id="pdfx-picker-note" role="status" aria-live="polite" aria-atomic="true"');
  expect(js).toContain('id="pdfx-status" role="status" aria-live="polite"');
  // Los estados vacíos ofrecen la salida y usan el tono de aviso/error.
  expect(js).toContain("tr('Usar todo el mapa', 'Use the whole map')");
  expect(js).toContain('setStatus(emptyDataMessage(state.ctx), \'warning\')');
  expect(js).toContain("tr('No hay mapa que encuadrar', 'No map to frame')");
  expect(css).toContain('.pdfx-status.is-warning');
  expect(css).toMatch(/--pdfx-warning:/);
});

test('microinteractions are soft and respect reduced motion', async () => {
  expect(css).toContain('@keyframes pdfx-paper-in');
  expect(css).toContain('@keyframes pdfx-rise');
  expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
  expect(css).toMatch(/\.pdfx-preview img,\.pdfx-picker,\.pdfx-fallback\{animation:none!important\}/);
  expect(doc).toContain('### 6.1 Glosario del chrome');
  expect(doc).toContain('### 6.2 Iconos y microinteracciones');
  expect(doc).toContain('`#pdfx-frame-hint`');
  expect(doc).toContain('`#pdfx-picker-note`');
});

test('the rendered modal speaks Spanish with icons and live hints', async ({ page }) => {
  await bootPdf(page, 'es');

  await expect(page.locator('#pdfx-title .pdfx-ico')).toHaveCount(1);
  await expect(page.locator('#pdfx-download .pdfx-ico')).toHaveCount(1);
  await expect(page.locator('#pdfx-share .pdfx-ico')).toHaveCount(1);
  await expect(page.locator('.pdfx-close .pdfx-ico')).toHaveCount(1);
  await expect(page.locator('.pdfx-close')).not.toHaveText('×');

  await expect(page.locator('#pdfx-templates-label')).toHaveText('Plantillas');
  await expect(page.locator('.pdfx-templates')).toHaveAttribute('aria-labelledby', 'pdfx-templates-label');

  await expect(page.locator('[data-area="fit"]')).toContainText('Todo el mapa');
  await expect(page.locator('[data-area="region"]')).toContainText('Dibujar una zona…');
  await expect(page.locator('[data-area="region"]')).not.toContainText('Región');
  for (const frame of ['fit', 'view', 'capture', 'region']) {
    await expect(page.locator('[data-area="' + frame + '"] .pdfx-ico')).toHaveCount(1);
  }
  for (const opt of ['legend', 'labels', 'table']) {
    await expect(page.locator('#pdfx-opt-' + opt + ' + .pdfx-check-label .pdfx-ico')).toHaveCount(1);
  }

  const hint = page.locator('#pdfx-frame-hint');
  await expect(hint).toHaveAttribute('role', 'status');
  await expect(hint).toHaveAttribute('aria-live', 'polite');
  await expect(hint).toHaveAttribute('aria-atomic', 'true');
  await expect(hint).toHaveText('Se usará todo el mapa.');

  await chooseArea(page, 'region');
  const note = page.locator('#pdfx-picker-note');
  await expect(note).toHaveAttribute('role', 'status');
  await expect(note).toHaveAttribute('aria-live', 'polite');
  await expect(note).toHaveText('Ninguna zona seleccionada');
  await expect(page.locator('[data-picker-reset]')).toHaveText('Limpiar zona');
});

test('the rendered modal speaks English with the same structure', async ({ page }) => {
  await bootPdf(page, 'en');

  await expect(page.locator('#pdfx-templates-label')).toHaveText('Templates');
  await expect(page.locator('[data-area="fit"]')).toContainText('Whole map');
  await expect(page.locator('[data-area="region"]')).toContainText('Draw an area…');
  await expect(page.locator('[data-area="view"]')).toContainText('Current view');
  await chooseArea(page, 'region');
  await expect(page.locator('#pdfx-picker-note')).toHaveText('No area selected');
  await expect(page.locator('[data-picker-reset]')).toHaveText('Clear area');
});

test('warning and error states are visually distinct from the neutral status', async ({ page }) => {
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ url: '/css/ui-controls.css' });
  await page.addStyleTag({ url: '/css/pdf-export.css' });
  await page.evaluate(() => {
    document.body.innerHTML =
      '<div class="pdfx-overlay">' +
        '<span class="pdfx-status" id="neutral">Neutral</span>' +
        '<span class="pdfx-status is-warning" id="warning">Aviso</span>' +
        '<span class="pdfx-status is-error" id="error">Error</span>' +
      '</div>';
  });
  const colors = await page.evaluate(() => ({
    neutral: getComputedStyle(document.getElementById('neutral')).color,
    warning: getComputedStyle(document.getElementById('warning')).color,
    error: getComputedStyle(document.getElementById('error')).color,
  }));
  expect(colors.warning).not.toBe(colors.neutral);
  expect(colors.error).not.toBe(colors.neutral);
  expect(colors.warning).not.toBe(colors.error);
});

test('reduced motion disables the studio entrance animations', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await bootPdf(page, 'es');
  await chooseArea(page, 'region');
  const animations = await page.evaluate(() => ({
    picker: getComputedStyle(document.getElementById('pdfx-picker')).animationName,
    preview: getComputedStyle(document.querySelector('#pdfx-preview img')).animationName,
    hint: getComputedStyle(document.getElementById('pdfx-frame-hint')).transitionDuration,
  }));
  expect(animations.picker).toBe('none');
  expect(animations.preview).toBe('none');
  expect(animations.hint).toBe('0s');
});

test('the inspector keeps callouts automatic and hides secondary controls', async ({ page }) => {
  await bootPdf(page, 'es');

  // Ya no hay pestañas ni formulario de anotaciones: los callouts son una
  // casilla más de Contenido y el resto son ajustes plegados.
  await expect(page.locator('#pdfx-tab-document')).toHaveCount(0);
  await expect(page.locator('#pdfx-tab-callouts')).toHaveCount(0);
  await expect(page.locator('#pdfx-callout-feature')).toHaveCount(0);
  await expect(page.locator('#pdfx-auto-callout-generate')).toHaveCount(0);
  await expect(page.locator('#pdfx-opt-callouts')).toBeVisible();
  await expect(page.locator('#pdfx-opt-callouts')).not.toBeChecked();
  await expect(page.locator('#pdfx-callouts-config')).toBeHidden();

  await expect(page.locator('#pdfx-meta-title')).toBeHidden();
  await page.locator('#pdfx-meta-wrap summary').click();
  await expect(page.locator('#pdfx-meta-title')).toBeVisible();
  await expect(page.locator('#pdfx-meta-title')).toHaveValue('Mapa de prueba');

  await page.locator('.pdfx-close').click();
  await page.evaluate(() => window.openPdfExport());
  await expect(page.locator('#pdfx-meta-title')).toBeHidden();
});
