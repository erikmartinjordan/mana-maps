const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

// Regresión de «Reutilizar componentes y patrones existentes»: el estudio PDF
// no debe reinventar botones, segmented control, checkboxes, tarjetas ni
// cabecera. `ui-controls.css` define esas piezas una sola vez con los tokens
// del editor y `pdf-export.css` solo aporta el papel y el mapeo `--ui-*`.

const repoRoot = path.resolve(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');
const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');

test('the gallery loads shared controls before opening the PDF studio', () => {
  const html = read('site/gallery/index.html');
  expect(html).toContain('/css/ui-controls.css');
});

test('the PDF studio markup uses the shared control classes', async () => {
  const js = read('site/js/pdf-export.js');
  expect(js).toContain('class="mana-btn mana-btn--ghost pdfx-btn" data-close');
  expect(js).toContain('class="mana-btn mana-btn--primary pdfx-btn" id="pdfx-download"');
  expect(js).toContain('class="mana-btn mana-btn--ghost mana-btn--sm pdfx-btn" data-picker-cancel');
  expect(js).toContain('class="mana-seg pdfx-seg');
  expect(js).toContain('class="mana-seg-btn pdfx-seg-btn');
  expect(js).toContain('class="mana-check pdfx-check');
  expect(js).toContain('class="mana-choice-card pdfx-card');
  expect(js).toContain('class="mana-modal-head pdfx-head"');
  expect(js).toContain('class="mana-icon-btn pdfx-close"');
  // Toda tarjeta y control conserva además su hook `pdfx-*` para tests/JS.
  expect(js).toContain('btn.className = \'mana-btn mana-btn--ghost mana-btn--xs pdfx-btn\'');
});

test('pdf-export.css no longer redefines the shared controls', async () => {
  const css = stripComments(read('site/css/pdf-export.css'));
  expect(css).toMatch(/--ui-ink:var\(--pdfx-ink\)/);
  expect(css).toMatch(/--ui-focus:var\(--pdfx-focus\)/);
  // Sin reglas base propias: solo quedan hooks y ajustes de papel.
  // Las reglas base no existen; los `@media` solo ajustan tamaños móviles.
  const baseCss = css.split(/@media/)[0];
  expect(baseCss).not.toMatch(/\.pdfx-btn\s*\{/);
  expect(baseCss).not.toMatch(/\.pdfx-seg\s*\{/);
  expect(baseCss).not.toMatch(/\.pdfx-seg-btn\s*\{/);
  expect(baseCss).not.toMatch(/\.pdfx-check\s*\{/);
  expect(baseCss).not.toMatch(/\.pdfx-card\s*\{/);
  expect(baseCss).not.toMatch(/\.pdfx-close\s*\{/);
  expect(baseCss).not.toMatch(/\.pdfx-head-main\s*\{/);
});

test('shared controls declare colors only in their token block', async () => {
  const css = stripComments(read('site/css/ui-controls.css'));
  const withoutTokens = css.replace(/^:root\{[\s\S]*?^\}/m, '');
  const rawColors = [...withoutTokens.matchAll(/#[0-9a-fA-F]{3,8}\b|(?:rgba?|hsla?)\([^)]*\)/g)].map((m) => m[0]);
  expect(rawColors).toEqual([]);
});

test('editor pages load ui-controls before the PDF studio sheet', async () => {
  for (const page of ['site/map/index.html', 'site/en/index.html']) {
    const html = read(page);
    const controls = html.indexOf('/css/ui-controls.css');
    const pdf = html.indexOf('/css/pdf-export.css');
    expect(controls, page).toBeGreaterThan(-1);
    expect(pdf, page).toBeGreaterThan(-1);
    expect(controls, page).toBeLessThan(pdf);
  }
});

async function boot(page) {
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ url: '/css/ui-controls.css' });
  await page.addStyleTag({ url: '/css/pdf-export.css' });
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-theme', 'dark');
    document.body.innerHTML =
      '<div class="pdfx-overlay" id="probe">' +
        '<div class="mana-modal-head pdfx-head" id="probe-head">' +
          '<h2 class="mana-modal-title">PDF</h2>' +
          '<button type="button" class="mana-icon-btn pdfx-close" id="probe-close">×</button>' +
        '</div>' +
        '<div class="mana-seg" id="probe-seg">' +
          '<button type="button" class="mana-seg-btn on" aria-pressed="true">Todo</button>' +
          '<button type="button" class="mana-seg-btn" aria-pressed="false">Región</button>' +
        '</div>' +
        '<label class="mana-check"><input type="checkbox" checked> Leyenda</label>' +
        '<button type="button" class="mana-btn mana-btn--primary" id="probe-primary">Descargar</button>' +
        '<button type="button" class="mana-btn mana-btn--ghost" id="probe-disabled" disabled>Cancelar</button>' +
        '<button type="button" class="mana-btn mana-btn--primary is-busy" id="probe-busy">Generando…</button>' +
        '<div class="pdfx-actions"><button type="button" class="mana-btn mana-btn--ghost" id="probe-a">A</button>' +
        '<button type="button" class="mana-btn mana-btn--ghost" id="probe-b">B</button></div>' +
      '</div>';
  });
}

test('shared controls keep focus, disabled, loading and mobile patterns', async ({ page }) => {
  await boot(page);

  const tokens = await page.evaluate(() => {
    const overlay = document.getElementById('probe');
    const styles = getComputedStyle(overlay);
    return {
      primary: styles.getPropertyValue('--ui-primary').trim(),
      accent: styles.getPropertyValue('--ui-accent').trim(),
      focus: styles.getPropertyValue('--ui-focus').trim(),
    };
  });
  expect(tokens.primary).toBe('#f0edf4');
  expect(tokens.accent).toBe('#e8b86d');

  const primary = await page.locator('#probe-primary').evaluate((el) => {
    const s = getComputedStyle(el);
    return { bg: s.backgroundColor, radius: s.borderRadius, weight: s.fontWeight };
  });
  expect(primary.bg).toBe('rgb(240, 237, 244)');
  expect(primary.radius).toBe('10px');
  expect(primary.weight).toBe('700');

  const disabled = await page.locator('#probe-disabled').evaluate((el) => {
    const s = getComputedStyle(el);
    return { opacity: s.opacity, cursor: s.cursor };
  });
  expect(disabled.opacity).toBe('0.5');
  expect(disabled.cursor).toBe('not-allowed');

  const busy = await page.locator('#probe-busy').evaluate((el) => {
    const s = getComputedStyle(el, '::before');
    return { content: s.content, animation: s.animationName };
  });
  expect(busy.content).not.toBe('none');
  expect(busy.animation).toBe('mana-ui-spin');

  await page.locator('#probe-close').focus();
  const focus = await page.locator('#probe-close').evaluate((el) => {
    const s = getComputedStyle(el);
    return { style: s.outlineStyle, width: s.outlineWidth, offset: s.outlineOffset };
  });
  expect(focus).toEqual({ style: 'solid', width: '2px', offset: '2px' });

  // El segmentado compartido marca el estado con `.on` y `aria-pressed`.
  const seg = await page.locator('#probe-seg .mana-seg-btn').first().evaluate((el) => {
    const s = getComputedStyle(el);
    return { bg: s.backgroundColor, color: s.color };
  });
  expect(seg.bg).toBe('rgb(23, 24, 24)');
  expect(seg.color).toBe('rgb(240, 237, 244)');

  const check = await page.locator('.mana-check input').evaluate((el) => getComputedStyle(el).accentColor);
  expect(check).toBe('rgb(232, 184, 109)');
});

test('mobile keeps the editor touch sizes and full-width footer actions', async ({ page }) => {
  await boot(page);
  await page.setViewportSize({ width: 390, height: 780 });

  const button = await page.locator('#probe-primary').evaluate((el) => {
    const s = getComputedStyle(el);
    return { top: s.paddingTop, side: s.paddingLeft };
  });
  expect(button).toEqual({ top: '11px', side: '16px' });

  const actions = await page.locator('.pdfx-actions').evaluate((el) => {
    const s = getComputedStyle(el);
    return { width: s.marginLeft, gap: s.gap };
  });
  expect(actions.width).toBe('0px');

  const firstAction = await page.locator('#probe-a').evaluate((el) => {
    const s = getComputedStyle(el);
    return { flexGrow: s.flexGrow, flexBasis: s.flexBasis };
  });
  expect(firstAction.flexGrow).toBe('1');

  // Con movimiento reducido, las tarjetas y botones no animan.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const card = await page.evaluate(() => {
    const el = document.createElement('button');
    el.className = 'mana-choice-card';
    document.getElementById('probe').appendChild(el);
    const s = getComputedStyle(el);
    return { property: s.transitionProperty, duration: s.transitionDuration };
  });
  expect(card.property).toBe('none');
  expect(card.duration).toBe('0s');
});
