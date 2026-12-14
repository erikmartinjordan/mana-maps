const { test, expect } = require('@playwright/test');
const { openArea, chooseArea, chooseLayer } = require('./helpers/pdf-area');

// Regresión del «criterio de datos en el borde de la región»:
// - una feature que cruza el encuadre cuenta entera en leyenda, tabla y KPIs;
// - se excluyen las que no tocan el marco, sin recortar geometrías ni
//   prorratear valores;
// - las etiquetas usan el mismo conjunto;
// - el estudio y la hoja explican la regla para que los totales del PDF sean
//   explicables.

const EXTERNAL = /^https?:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)/;

function square(name, group, color, x, y, size) {
  const s = size || 20;
  return {
    type: 'Feature',
    properties: {
      _manaName: name,
      _manaColor: color,
      Dato: 'Zona de prueba',
      _manaGroupName: group,
      _manaGroupId: group.toLowerCase(),
      _manaLabelStyle: { enabled: true, field: '_manaName' },
    },
    geometry: {
      type: 'Polygon',
      coordinates: [[[x, y], [x + s, y], [x + s, y + s], [x, y + s], [x, y]]],
    },
  };
}

// Dentro queda completo; Cruce toca el borde oeste; Lejos ni se acerca.
const GEO = {
  type: 'FeatureCollection',
  features: [
    square('Dentro', 'Dentro', '#7fb3d5', -8, 10, 16),
    square('Cruce', 'Cruce', '#f0a868', -15, 40, 20),
    square('Lejos', 'Lejos', '#c98474', 40, 10, 20),
  ],
};

const VIEW = { west: -10, south: 0, east: 10, north: 60 };

async function boot(page) {
  await page.route(EXTERNAL, (route) => route.abort());
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ url: '/css/pdf-export.css' });
  await page.evaluate(({ geo, view }) => {
    window.__events = [];
    window.trackEvent = (name, params) => window.__events.push({ name, params });
    window.LANG = 'es';
    window.getProjectName = () => 'Mapa de prueba';
    window.getEnrichedGeoJSON = () => JSON.parse(JSON.stringify(geo));
    window.map = {
      getBounds: () => ({
        getWest: () => view.west,
        getSouth: () => view.south,
        getEast: () => view.east,
        getNorth: () => view.north,
      }),
    };
  }, { geo: GEO, view: VIEW });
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

async function contextForView(page) {
  return page.evaluate(() => {
    const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * 180 / Math.PI;
    const bounds = { minX: -10, maxX: 10, minY: mercY(0), maxY: mercY(60) };
    const ctx = window.ManaPdfExport.buildContext(bounds);
    return {
      frameActive: ctx.frameActive,
      crossing: ctx.crossing,
      count: ctx.stats.count,
      names: ctx.feats.map((f) => f.properties._manaName),
      rows: ctx.rows.map((r) => r.name),
      legend: ctx.legend.steps.map((s) => s.label),
      subtitle: ctx.subtitle,
      note: ctx.criterionNote,
    };
  });
}

test('totals count whole features that touch the frame and drop those that do not', async ({ page }) => {
  await boot(page);
  const ctx = await contextForView(page);

  expect(ctx.frameActive).toBe(true);
  // Cruce sobresale del marco pero su caja lo toca: entra entero.
  expect(ctx.names).toEqual(['Dentro', 'Cruce']);
  expect(ctx.crossing).toBe(1);
  expect(ctx.count).toBe(2);
  expect(ctx.subtitle).toContain('2 elementos');
  expect(ctx.rows).toEqual(expect.arrayContaining(['Dentro', 'Cruce']));
  expect(ctx.rows).not.toContain('Lejos');
  expect(ctx.legend).toEqual(expect.arrayContaining(['Dentro', 'Cruce']));
  expect(ctx.legend).not.toContain('Lejos');
  expect(ctx.note).toContain('cuentan enteros');
});

test('the info button explains the border rule', async ({ page }) => {
  await boot(page);
  const rule = page.locator('#pdfx-frame-rule');

  await expect(rule).toBeHidden();

  await chooseArea(page, 'view');
  await expect(page.locator('[data-area="view"]')).toHaveClass(/on/);
  // La explicación vive en el icono de información, no ocupa espacio fijo.
  await expect(rule).toBeHidden();
  await page.locator('#pdfx-area-info').click();
  await expect(rule).toBeVisible();
  await expect(rule).toContainText('cuentan enteros en leyenda, tabla y KPIs');
  await expect(rule).toContainText('Las etiquetas siguen el mismo criterio');

  await page.locator('#pdfx-area-info').click();
  await expect(rule).toBeHidden();
  await chooseArea(page, 'fit');
  await expect(rule).toBeHidden();
});

test('labels use the same frame criterion and the sheet explains the totals', async ({ page }) => {
  await boot(page);
  await chooseArea(page, 'view');
  await expect(page.locator('[data-area="view"]')).toHaveClass(/on/);

  // La hoja rotula el elemento que cruza el borde y el que queda dentro, pero
  // nunca el que no toca el marco.
  await expect.poll(() => previewSvg(page), { timeout: 15_000 }).toContain('Cruce');
  const svg = await previewSvg(page);
  expect(svg).toContain('Dentro');
  expect(svg).not.toContain('Lejos');
  // Nota de método para que las cifras de la hoja sean explicables.
  expect(svg).toContain('cuentan enteros');
});
