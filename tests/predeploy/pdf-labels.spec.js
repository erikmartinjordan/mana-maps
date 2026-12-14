const { test, expect } = require('@playwright/test');
const { openArea, chooseArea, chooseLayer } = require('./helpers/pdf-area');

// Regresión de la fidelidad de las etiquetas y del estilo por feature:
// - `_manaLabelStyle.enabled:false` no se pinta y `field` decide el texto.
// - color, halo, peso y tamaño del estilo llegan al SVG de la hoja.
// - las etiquetas solo describen features del encuadre activo.
// - la densidad (Ninguna / Automática / Todas) limita cuántas se pintan.
// - `_manaBorderColor`, `_manaWeight` y `_manaFillOpacity` se respetan.

const EXTERNAL = /^https?:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)/;

function square(name, color, x, y, extra, size) {
  const s = size || 20;
  return {
    type: 'Feature',
    properties: Object.assign({
      _manaName: name,
      _manaColor: color,
      Dato: 'Zona de prueba',
      _manaGroupName: 'Regiones',
      _manaGroupId: 'regiones',
    }, extra || {}),
    geometry: {
      type: 'Polygon',
      coordinates: [[[x, y], [x + s, y], [x + s, y + s], [x, y + s], [x, y]]],
    },
  };
}

const GEO = {
  type: 'FeatureCollection',
  features: [
    square('Grande', '#7fb3d5', -30, 30, {
      _manaLabelStyle: { enabled: true, field: '_manaName', fontSize: 14, fontWeight: 700, color: '#123456', haloColor: '#fedcba', haloWidth: 3 },
      _manaBorderColor: '#c98474',
      _manaWeight: 2.5,
      _manaFillOpacity: 0.35,
    }),
    square('Apagada', '#f0a868', 10, 30, {
      _manaLabelStyle: { enabled: false, field: '_manaName' },
    }),
    square('Con campo', '#8fbf9f', 10, 0, {
      _manaLabelStyle: { enabled: true, field: 'Poblacion', fontSize: 11 },
      Poblacion: '1.234 hab.',
    }),
  ],
};

// Mapa grande para distinguir «Automática» (tope de 80) de «Todas».
function crowdedGeo() {
  const features = [];
  for (let row = 0; row < 10; row++) {
    for (let col = 0; col < 12; col++) {
      const n = row * 12 + col;
      features.push(square('N' + n, '#7fb3d5', -170 + col * 28, -50 + row * 12, {
        _manaLabelStyle: { enabled: true, fontSize: 9 },
      }, 3));
    }
  }
  return { type: 'FeatureCollection', features };
}

async function boot(page, { geo = GEO, title = 'Mapa de prueba', mapBounds } = {}) {
  await page.route(EXTERNAL, (route) => route.abort());
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ url: '/css/pdf-export.css' });
  await page.evaluate(({ geo, title, mapBounds }) => {
    window.__events = [];
    window.trackEvent = (name, params) => window.__events.push({ name, params });
    window.LANG = 'es';
    window.getProjectName = () => title;
    window.getEnrichedGeoJSON = () => JSON.parse(JSON.stringify(geo));
    if (mapBounds) {
      window.map = {
        getBounds: () => ({
          getWest: () => mapBounds[0],
          getSouth: () => mapBounds[1],
          getEast: () => mapBounds[2],
          getNorth: () => mapBounds[3],
        }),
      };
    }
  }, { geo, title, mapBounds });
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

function labelCount(svg) {
  return (svg.match(/paint-order="stroke"/g) || []).length;
}

test('label styles decide the text, the color and which features are labeled', async ({ page }) => {
  await boot(page);
  await expect(page.locator('#pdfx-opt-labels')).toBeChecked();
  const svg = await previewSvg(page);

  // `enabled:false` se respeta y `field` decide el texto.
  expect(svg).toContain('Grande');
  expect(svg).not.toContain('Apagada');
  expect(svg).toContain('1.234 hab.');
  expect(svg).not.toContain('>Con campo<');
  // Color, halo, peso y tamaño del estilo llegan a la hoja.
  expect(svg).toContain('fill="#123456"');
  expect(svg).toContain('stroke="#fedcba"');
  expect(svg).toContain('font-weight="700"');
  // 14 × 0.95 = 13.3 unidades ≈ 10 pt en A4: tamaño de papel legible.
  expect(svg).toContain('font-size="13.3"');
});

test('the feature border, weight and fill opacity are respected', async ({ page }) => {
  await boot(page);
  const svg = await previewSvg(page);
  expect(svg).toContain('stroke="#c98474"');
  expect(svg).toContain('stroke-width="2.5"');
  expect(svg).toContain('fill-opacity="0.35"');
});

test('labels only describe features inside the active frame', async ({ page }) => {
  // El editor mira solo el cuadrante oeste: la etiqueta del este no aparece.
  await boot(page, { mapBounds: [-60, 0, 0, 70] });
  await chooseArea(page, 'view');
  await expect(page.locator('[data-area="view"]')).toHaveClass(/on/);
  await expect.poll(() => previewSvg(page)).toContain('Grande');
  expect(await previewSvg(page)).not.toContain('1.234 hab.');
});

test('label density controls how many labels reach the sheet', async ({ page }) => {
  await boot(page, { geo: crowdedGeo() });

  await expect.poll(async () => labelCount(await previewSvg(page)), { timeout: 15_000 }).toBe(80);

  await page.locator('[data-density="all"]').click();
  await expect(page.locator('[data-density="all"]')).toHaveAttribute('aria-pressed', 'true');
  // Sin tope pasan más de las 80 de la densidad automática; el anti-solape y
  // los bordes de la hoja siguen descartando algunas.
  await expect.poll(async () => labelCount(await previewSvg(page)), { timeout: 15_000 }).toBeGreaterThan(80);

  await page.locator('[data-density="none"]').click();
  await expect(page.locator('#pdfx-opt-labels')).not.toBeChecked();
  await expect.poll(async () => labelCount(await previewSvg(page)), { timeout: 15_000 }).toBe(0);

  const events = await page.evaluate(() => window.__events);
  expect(events.some((e) => e.name === 'pdf_labels' && e.params.density === 'none')).toBe(true);
});

test('long titles are never silently cut in any template', async ({ page }) => {
  const title = 'Índice de civismo mundial: calidad de la vida pública por país';
  await boot(page, { title });
  for (const id of ['dossier', 'atlas', 'ficha', 'cartel', 'minimal']) {
    if (id !== 'dossier') {
      await page.locator(`.pdfx-card[data-id="${id}"]`).click();
      await expect(page.locator(`.pdfx-card[data-id="${id}"]`)).toHaveClass(/on/);
    }
    await expect.poll(() => previewSvg(page), { timeout: 15_000 }).toContain('país');
  }
});

test('labels paint fill over a halo copy and the sheet carries no letter-spacing', async ({ page }) => {
  await boot(page, { title: 'Índice de prueba mundial' });
  const svg = await previewSvg(page);
  // Dos copias por etiqueta: la silueta con halo (fill=halo) y el texto limpio
  // encima (fill=color, sin stroke). Con una sola copia y paint-order, los
  // conversores SVG→PDF pintaban el halo sobre el texto y la etiqueta se
  // convertía en una mancha blanca ilegible en el PDF final.
  expect(svg).toContain('fill="#fedcba" stroke="#fedcba"');
  expect(svg).toMatch(/fill="#123456">Grande<\/text>/);
  // `letter-spacing` desplazaba los diacríticos del primer carácter en
  // algunos lectores PDF («Índice» sin acento, kickers recortados).
  await page.locator('.pdfx-card[data-id="atlas"]').click();
  await expect(page.locator('.pdfx-card[data-id="atlas"]')).toHaveClass(/on/);
  // La «Í» inicial de Atlas viaja descompuesta (I + U+0301): se aserta el resto.
  await expect.poll(() => previewSvg(page), { timeout: 15_000 }).toContain('ndice de prueba');
  expect(await previewSvg(page)).not.toContain('letter-spacing');
});

test('density hides while labels are off', async ({ page }) => {
  await boot(page);
  await expect(page.locator('[data-density="auto"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#pdfx-density')).toBeVisible();
  await page.locator('#pdfx-opt-labels').uncheck();
  // Sin etiquetas no hay densidad que elegir: el control desaparece.
  await expect(page.locator('#pdfx-density')).toBeHidden();
  for (const d of ['none', 'auto', 'all']) {
    await expect(page.locator(`[data-density="${d}"]`)).toHaveAttribute('aria-pressed', 'false');
  }
  // Al volver a activar las etiquetas, el modo elegido sigue disponible.
  await page.locator('#pdfx-opt-labels').check();
  await page.locator('[data-density="all"]').click();
  await expect(page.locator('#pdfx-opt-labels')).toBeChecked();
  await expect(page.locator('[data-density="all"]')).toHaveAttribute('aria-pressed', 'true');
});

test('focus is trapped in the studio and returns to the opener on close', async ({ page }) => {
  await boot(page);
  await page.keyboard.press('Escape');
  await expect(page.locator('#pdfx-modal')).toBeHidden();
  // Un botón «Exportar» de mentira fuera del modal: al cerrar debe recuperar el foco.
  await page.evaluate(() => {
    const b = document.createElement('button');
    b.id = 'probe-opener';
    b.textContent = 'Exportar PDF';
    document.body.appendChild(b);
    b.focus();
    window.openPdfExport();
  });
  const inside = await page.evaluate(() => {
    const wrap = document.getElementById('pdfx-modal');
    return wrap.contains(document.activeElement);
  });
  expect(inside, 'al abrir, el foco debe entrar en el diálogo').toBe(true);
  // Tabular muchas veces nunca escapa del modal.
  for (let i = 0; i < 30; i++) await page.keyboard.press('Tab');
  const stillInside = await page.evaluate(() => document.getElementById('pdfx-modal').contains(document.activeElement));
  expect(stillInside, 'Tab no debe salir del diálogo').toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.locator('#pdfx-modal')).toBeHidden();
  await expect(page.locator('#probe-opener')).toBeFocused();
});

test('the region picker works fully from the keyboard', async ({ page }) => {
  await boot(page);
  await chooseArea(page, 'region');
  await expect(page.locator('#pdfx-picker-map')).toBeFocused();
  // Sin selección, «Limpiar zona» está deshabilitada: no finge una acción.
  await expect(page.locator('[data-picker-reset]')).toBeDisabled();
  await expect(page.locator('[data-picker-apply]')).toBeDisabled();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('[data-picker-apply]')).toBeEnabled();
  await expect(page.locator('[data-picker-reset]')).toBeEnabled();
  await expect(page.locator('#pdfx-picker-note')).toContainText('Zona seleccionada');
  await page.keyboard.press('Enter');
  await expect(page.locator('#pdfx-frame-hint')).toContainText('zona seleccionada');
  await expect(page.locator('[data-area="region"]')).toHaveAttribute('aria-pressed', 'true');
});

// Rejilla densa: filas a 2.2° con letra grande. A tamaño normal las cajas
// verticales se pisan y la mitad de las filas se descarta; en «Todas» la
// segunda pasada a letra menor sí encuentra hueco.
function denseGeo() {
  const features = [];
  for (let row = 0; row < 20; row++) {
    for (let col = 0; col < 6; col++) {
      features.push(square('N' + (row * 6 + col), '#7fb3d5', -40 + col * 16, -22 + row * 2.2, {
        _manaLabelStyle: { enabled: true, fontSize: 16 },
      }, 2));
    }
  }
  return { type: 'FeatureCollection', features };
}

test('density Todas retries unplaced labels at a smaller size', async ({ page }) => {
  await boot(page, { geo: denseGeo() });
  await expect(page.locator('#pdfx-opt-labels')).toBeChecked();
  const autoCount = await labelCount(await previewSvg(page));
  await page.locator('[data-density="all"]').click();
  await expect.poll(async () => labelCount(await previewSvg(page)), { timeout: 15_000 }).toBeGreaterThan(autoCount);
  // 16 × 0.95 × 0.82 = 12.46 → "12.5": la segunda pasada deja su firma.
  await expect.poll(async () => previewSvg(page), { timeout: 15_000 }).toContain('font-size="12.5"');
});

test('area labels anchor at an interior point of concave shapes', async ({ page }) => {
  await boot(page);
  // «U» invertida: el centroide de vértices (50, 57.5) cae en el hueco vacío.
  const result = await page.evaluate(() => {
    const pts = [[0, 0], [100, 0], [100, 100], [70, 100], [70, 30], [30, 30], [30, 100], [0, 100]];
    const pt = window.ManaPdfExport._ringInteriorPoint(pts);
    function inside(x, y) {
      let hit = false;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const a = pts[j], b = pts[i];
        if (((a[1] > y) !== (b[1] > y)) && (x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0])) hit = !hit;
      }
      return hit;
    }
    return { pt, hit: inside(pt[0], pt[1]), centroidHit: inside(50, 57.5) };
  });
  expect(result.centroidHit, 'el caso de prueba debe ser cóncavo').toBe(false);
  expect(result.hit, 'la etiqueta debe caer dentro del relleno').toBe(true);
});
