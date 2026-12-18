const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

// Regresión de «Definir y documentar la identidad del estudio PDF».
// `docs/pdf-studio-identity.md` es la referencia para replicar el diseño. Este
// test compara el documento con las fuentes de verdad (constantes de la hoja,
// tokens del chrome y catálogo de plantillas) para que no derive en silencio.

const repoRoot = path.resolve(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');
const doc = read('docs/pdf-studio-identity.md');
const css = read('site/css/pdf-export.css');
const js = read('site/js/pdf-export.js');

function cssTokens(blockStart) {
  const start = css.indexOf(blockStart);
  expect(start, blockStart).toBeGreaterThan(-1);
  const open = css.indexOf('{', start);
  const close = css.indexOf('\n}', open);
  return css.slice(open, close);
}

test('the PDF studio identity document exists and covers every section', async () => {
  for (const heading of [
    '## 1. Dos superficies',
    '## 2. Paleta',
    '## 3. Tipografía',
    '## 4. Logo',
    '## 5. Retícula',
    '## 6. Tono de los textos',
    '## 7. Claro y oscuro',
    '## 8. Controles compartidos',
    '## 9. Antipatrones',
    '## 10. Cómo replicar'
  ]) {
    expect(doc, heading).toContain(heading);
  }
  // La hoja y el chrome son superficies distintas: el documento debe nombrar
  // ambos papeles y no confundirlos.
  expect(doc).toContain('#f7f1e5');
  expect(doc).toContain('#fcf9f2');
  expect(doc).toContain(':root[data-theme="dark"]');
  expect(doc).toContain('prefers-reduced-motion');
});

test('the document lists the printed-page palette exactly as the code declares it', async () => {
  const constants = {};
  for (const m of js.matchAll(/var ([A-Z][A-Z0-9]*) = '(#[0-9a-fA-F]{6})';/g)) {
    constants[m[1]] = m[2].toLowerCase();
  }
  for (const name of ['INK', 'MUTED', 'FAINT', 'LINE', 'PAPER', 'SOFT', 'MAPBG', 'ACC', 'ACC2']) {
    expect(constants[name], name).toBeTruthy();
    expect(doc.toLowerCase(), name).toContain(constants[name]);
    expect(doc, name).toContain(name);
  }
});

test('the document lists the chrome tokens with their light and dark values', async () => {
  const light = cssTokens('.pdfx-overlay{');
  const dark = cssTokens(':root[data-theme="dark"] .pdfx-overlay{');
  for (const token of ['--pdfx-paper', '--pdfx-ink', '--pdfx-muted', '--pdfx-faint',
    '--pdfx-line', '--pdfx-gold', '--pdfx-primary', '--pdfx-primary-text',
    '--pdfx-page', '--pdfx-focus']) {
    expect(light, token).toContain(token + ':');
    expect(dark, token).toContain(token + ':');
    expect(doc, token).toContain(token);
  }
  for (const value of ['#f7f1e5', '#232017', '#6c6252', '#9b8f7b', '#b8873c',
    '#fffdf8', '#ffffff', '#0e0f0f', '#f0edf4', '#b9b6c0', '#8a8790', '#e8b86d',
    '#171719', '#fafafa']) {
    expect(doc, value).toContain(value);
  }
});

test('the document documents every template with its canvas, PDF size and margin', async () => {
  const templates = [...js.matchAll(
    /\{ id: '([^']+)', w: (\d+), h: (\d+), scale: [\d.]+, pw: [\d.]+, ph: [\d.]+, name: '([^']+)', nameEn: '[^']*', size: '([^']+)' \}/g
  )].map((m) => ({ id: m[1], w: m[2], h: m[3], name: m[4], size: m[5] }));
  expect(templates).toHaveLength(7);
  const rows = {
    dossier: '44 px ≈ 11.6 mm',
    atlas: '60 px en textos, panel a 40 px',
    ficha: '44 px',
    cartel: '54 px ≈ 27 mm',
    minimal: '44 px',
    informe: '56 px portada, 44 px interior',
    mapa: '34 px'
  };
  for (const t of templates) {
    expect(doc, t.id).toContain('| ' + t.id[0].toUpperCase() + t.id.slice(1));
    expect(doc, t.id).toContain(t.w + '×' + t.h);
    expect(doc, t.id).toContain(t.size);
    expect(doc, t.id).toContain(t.name);
    if (rows[t.id]) expect(doc, t.id).toContain(rows[t.id]);
  }
});

test('the document fixes the logo and copy rules that a newcomer cannot guess', async () => {
  expect(doc).toContain('/assets/brand/mana-logo.svg');
  expect(doc).toContain('brand(x,y,height)');
  // Títulos en minúscula tipo oración y copy bilingüe.
  expect(doc).toContain('minúscula tipo oración');
  expect(doc).toContain("tr('es','en')");
  // El documento vive en docs/, no se publica en site/.
  expect(fs.existsSync(path.join(repoRoot, 'site', 'docs', 'pdf-studio-identity.md'))).toBe(false);
});
