'use strict';

// Inspector de fidelidad de los PDF del estudio.
//
// El estudio puede entregar un PDF vectorial (texto y geometría reales) o caer
// al respaldo raster (una o varias imágenes que cubren la hoja). A simple vista
// ambos abren bien, pero al 400–800 % el raster se ve borroso y en impresión
// pierde nitidez. Este módulo lee el PDF sin dependencias externas y resume lo
// que hace falta para detectarlo: número de páginas, tamaño exacto de cada una,
// fuentes incrustadas, texto extraído (vía /ToUnicode), imágenes, operadores de
// dibujo y un mínimo de tinta vectorial que demuestra que el mapa no está vacío.
//
// Lo consumen `tests/predeploy/pdf-fidelity.spec.js` (regresión) y
// `scripts/tools/check-pdf-fidelity.js` (verificación manual de un PDF
// descargado antes de dar por buena una plantilla).

const zlib = require('zlib');

// Tamaños exactos que declara `site/js/pdf-export.js` en TEMPLATES. Se repiten
// aquí a propósito: si una plantilla cambia de tamaño, el test de fidelidad
// debe fallar hasta que se actualice la expectativa.
const TEMPLATES = {
  dossier: { pw: 595.28, ph: 841.89, size: 'A4 · vertical' },
  atlas: { pw: 841.89, ph: 595.28, size: 'A4 · horizontal' },
  ficha: { pw: 595.28, ph: 841.89, size: 'A4 · vertical' },
  cartel: { pw: 1417.32, ph: 1984.25, size: '50×70 cm' },
  minimal: { pw: 595.28, ph: 841.89, size: 'A4 · vertical' },
  informe: { pw: 595.28, ph: 841.89, size: 'A4 · vertical' },
  mapa: { pw: 595.28, ph: 841.89, size: 'A4 · vertical' },
};

// Un texto por debajo de este cuerpo no se lee bien ni siquiera al 400 %: el
// estudio usa 7,5 pt como mínimo en sus notas y 8,5–10,5 pt en leyendas/tablas.
const MIN_FONT_SIZE = 6;

// Una imagen de más de 2× el ancho/alto de la página en píxeles solo puede ser
// una hoja rasterizada (los emoji congelados rondan 100–200 px).
const MAX_IMAGE_FACTOR = 2;

function parseObjects(text) {
  const objects = new Map();
  const re = /(\d+) 0 obj\b([\s\S]*?)endobj/g;
  let m;
  while ((m = re.exec(text))) objects.set(Number(m[1]), m[2]);
  return objects;
}

function objectStream(body) {
  const match = /stream\r?\n([\s\S]*?)\r?\nendstream/.exec(body) || /stream\r?\n([\s\S]*?)endstream/.exec(body);
  if (!match) return '';
  let data = Buffer.from(match[1], 'latin1');
  if (/\/FlateDecode/.test(body)) {
    try { data = zlib.inflateSync(data); } catch (e) {
      try { data = zlib.inflateRawSync(data); } catch (e2) { return ''; }
    }
  }
  return data.toString('latin1');
}

function unicodeFromHex(hex) {
  let out = '';
  for (let i = 0; i + 4 <= hex.length; i += 4) out += String.fromCharCode(parseInt(hex.slice(i, i + 4), 16));
  return out;
}

// /ToUnicode de las fuentes Type0 que incrusta jsPDF/svg2pdf: mapa glifo→texto.
function parseToUnicode(body) {
  const map = new Map();
  const cmap = objectStream(body);
  for (const block of cmap.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const pair of block[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) {
      map.set(parseInt(pair[1], 16), unicodeFromHex(pair[2]));
    }
  }
  for (const block of cmap.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const range of block[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(?:<([0-9a-fA-F]+)>|\[([^\]]*)\])/g)) {
      const start = parseInt(range[1], 16);
      const end = parseInt(range[2], 16);
      if (range[3]) {
        const base = parseInt(range[3], 16);
        for (let code = start; code <= end; code++) map.set(code, String.fromCharCode(base + (code - start)));
      } else {
        const list = range[4].match(/<([0-9a-fA-F]+)>/g) || [];
        list.forEach((item, i) => map.set(start + i, unicodeFromHex(item.replace(/[<>]/g, ''))));
      }
    }
  }
  return map;
}

function fontHasFile(objects, body) {
  if (/\/FontFile2| \/FontFile3| \/FontFile\b/.test(body)) return true;
  const descriptor = /\/FontDescriptor\s+(\d+) 0 R/.exec(body);
  if (descriptor && /\/FontFile2| \/FontFile3| \/FontFile\b/.test(objects.get(Number(descriptor[1])) || '')) return true;
  return false;
}

function fontResources(objects, resourcesNum) {
  const resources = objects.get(resourcesNum) || '';
  const block = /\/Font\s*<<([\s\S]*?)>>/.exec(resources);
  const fonts = new Map();
  if (!block) return fonts;
  for (const entry of block[1].matchAll(/\/(F\d+)\s+(\d+) 0 R/g)) {
    const body = objects.get(Number(entry[2])) || '';
    const descendant = /\/DescendantFonts\s*\[\s*(\d+) 0 R/.exec(body);
    const fonts2 = descendant ? (objects.get(Number(descendant[1])) || '') : '';
    fonts.set(entry[1], {
      baseFont: (/\/BaseFont\s+\/([^\s/]+)/.exec(body) || [])[1] || '',
      embedded: fontHasFile(objects, body) || fontHasFile(objects, fonts2),
      toUnicode: /\/ToUnicode\s+(\d+) 0 R/.test(body)
        ? parseToUnicode(objects.get(Number(/\/ToUnicode\s+(\d+) 0 R/.exec(body)[1])) || '')
        : new Map(),
    });
  }
  return fonts;
}

// Extrae el texto real del content stream. Cada bloque BT…ET declara su fuente
// con `Tf` y muestra glifos como cadenas hex; se resuelven con el ToUnicode de
// esa fuente. Devuelve además el cuerpo mínimo y opAC.
function decodeText(content, fonts) {
  let text = '';
  let minFontSize = null;
  let maxFontSize = null;
  const usedFonts = new Set();
  for (const block of content.matchAll(/BT([\s\S]*?)ET/g)) {
    const tf = /(\/F\d+)\s+([\d.]+)\s+Tf/.exec(block[1]);
    if (!tf) continue;
    const font = fonts.get(tf[1].replace(/^\//, ''));
    const size = parseFloat(tf[2]);
    if (Number.isFinite(size)) {
      minFontSize = minFontSize === null ? size : Math.min(minFontSize, size);
      maxFontSize = maxFontSize === null ? size : Math.max(maxFontSize, size);
    }
    if (!font) continue;
    usedFonts.add(font.baseFont || tf[1]);
    for (const glyph of block[1].matchAll(/<([0-9a-fA-F]+)>/g)) {
      const hex = glyph[1];
      for (let i = 0; i + 4 <= hex.length; i += 4) {
        const code = parseInt(hex.slice(i, i + 4), 16);
        text += font.toUnicode.get(code) || '';
      }
    }
  }
  return { text, minFontSize, maxFontSize, usedFonts: Array.from(usedFonts) };
}

// Operadores de dibujo fuera de los bloques de texto y de las cadenas hex: así
// `F` o `f` de un glifo no se confunden con un operador de relleno.
function drawStats(content) {
  const drawing = content.replace(/BT[\s\S]*?ET/g, ' ').replace(/<[0-9a-fA-F]*>/g, ' ');
  const pathOps = (drawing.match(/(?:^|\s)[-\d.]+[ \t]+[-\d.]+[ \t]+(?:m|l)(?=\s|$)|(?:^|\s)[-\d.]+[ \t]+[-\d.]+[ \t]+[-\d.]+[ \t]+[-\d.]+[ \t]+re(?=\s|$)/g) || []).length;
  const paintOps = (drawing.match(/(?:^|\s)(?:f\*?|B\*?|S|b\*?|n)(?=\s|$)/g) || []).length;
  const colors = [];
  for (const color of drawing.matchAll(/([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+(rg|RG)(?=\s|$)/g)) {
    colors.push({ rgb: [Number(color[1]), Number(color[2]), Number(color[3])], stroke: color[4] === 'RG' });
  }
  return { pathOps, paintOps, colors };
}

function inspectPdf(bytes) {
  const text = bytes.toString('latin1');
  const objects = parseObjects(text);
  const pages = [];
  for (const [num, body] of objects) {
    if (!/\/Type\s*\/Page(?!s)/.test(body)) continue;
    const media = /\/MediaBox\s*\[\s*([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s*\]/.exec(body);
    const contents = [];
    const list = /\/Contents\s*\[([^\]]*)\]/.exec(body);
    if (list) {
      for (const ref of list[1].matchAll(/(\d+) 0 R/g)) contents.push(objectStream(objects.get(Number(ref[1])) || ''));
    } else {
      const ref = /\/Contents\s+(\d+) 0 R/.exec(body);
      if (ref) contents.push(objectStream(objects.get(Number(ref[1])) || ''));
    }
    const resources = Number((/\/Resources\s+(\d+) 0 R/.exec(body) || [])[1]) || null;
    const info = {
      number: num,
      x: media ? Number(media[1]) : null,
      y: media ? Number(media[2]) : null,
      width: media ? Number(media[3]) : null,
      height: media ? Number(media[4]) : null,
      trimBox: /\/TrimBox\s*\[([^\]]+)\]/.exec(body),
      bleedBox: /\/BleedBox\s*\[([^\]]+)\]/.exec(body),
      content: contents.join('\n'),
    };
    info.fonts = resources ? fontResources(objects, resources) : new Map();
    const decoded = decodeText(info.content, info.fonts);
    info.text = decoded.text;
    info.minFontSize = decoded.minFontSize;
    info.maxFontSize = decoded.maxFontSize;
    info.fontsUsed = decoded.usedFonts;
    const draw = drawStats(info.content);
    info.pathOps = draw.pathOps;
    info.paintOps = draw.paintOps;
    info.colors = draw.colors;
    pages.push(info);
  }

  const images = [];
  for (const body of objects.values()) {
    if (!/\/Subtype\s*\/Image/.test(body)) continue;
    const width = Number((/\/Width\s+(\d+)/.exec(body) || [])[1]) || 0;
    const height = Number((/\/Height\s+(\d+)/.exec(body) || [])[1]) || 0;
    images.push({ width, height, filter: (/\/Filter\s*\/(\w+)/.exec(body) || [])[1] || '' });
  }

  const fonts = new Set();
  let embeddedFont = false;
  pages.forEach((page) => {
    page.fontsUsed.forEach((name) => fonts.add(name));
    page.fonts.forEach((font) => { if (font.embedded) embeddedFont = true; });
  });

  return {
    pdf: { valid: text.startsWith('%PDF-'), bytes: bytes.length, eof: /%%EOF\s*$/.test(text) },
    pageCount: pages.length,
    pages,
    images,
    fonts: Array.from(fonts),
    embeddedFont,
    text: pages.map((page) => page.text).join('\n'),
    pathOps: pages.reduce((sum, page) => sum + page.pathOps, 0),
    paintOps: pages.reduce((sum, page) => sum + page.paintOps, 0),
    colors: pages.flatMap((page) => page.colors),
  };
}

function round(n) { return Math.round(n * 100) / 100; }

function sizeMatches(page, expected) {
  return Math.abs(page.width - expected.pw) <= 0.02 && Math.abs(page.height - expected.ph) <= 0.02;
}

function templateFor(page) {
  return Object.keys(TEMPLATES).find((id) => sizeMatches(page, TEMPLATES[id])) || null;
}

// Reglas de fidelidad. Devuelve la lista de problemas; vacía = el PDF es
// nítido al ampliar e imprimir (texto vectorial, fuentes incrustadas y mapa
// con tinta real). El respaldo raster aparecerá aquí como «full-page-raster» y
// «no-text»: es correcto que falle, porque su nitidez no depende de vectores.
function checkFidelity(bytes, expected) {
  const report = inspectPdf(bytes);
  const issues = [];
  if (!report.pdf.valid) issues.push('not-a-pdf');
  if (!report.pdf.eof) issues.push('missing-eof');
  if (report.pageCount === 0) issues.push('no-page');
  if (expected && report.pageCount !== (expected.pages || 1)) {
    issues.push(`page-count:${report.pageCount}`);
  }
  if (expected && expected.template && TEMPLATES[expected.template]) {
    const page = report.pages[0];
    if (page && !sizeMatches(page, TEMPLATES[expected.template])) {
      issues.push(`page-size:${round(page.width)}x${round(page.height)}`);
    }
  }
  report.pages.forEach((page, index) => {
    if (!page.width || !page.height) issues.push(`page-${index + 1}:no-size`);
    if (!page.text.trim()) issues.push(`page-${index + 1}:no-text`);
    if (page.text.trim() && !report.embeddedFont) issues.push(`page-${index + 1}:text-without-embedded-font`);
    if (page.minFontSize !== null && page.minFontSize < MIN_FONT_SIZE) issues.push(`page-${index + 1}:text-too-small`);
    if (page.pathOps < 6) issues.push(`page-${index + 1}:empty-map`);
    const fullPage = report.images.some((image) =>
      image.width > (page.width || 0) * MAX_IMAGE_FACTOR || image.height > (page.height || 0) * MAX_IMAGE_FACTOR);
    if (fullPage) issues.push(`page-${index + 1}:full-page-raster`);
  });
  return { report, issues };
}

// Compara el color de relleno de una feature con un operador `rg` del PDF.
// jsPDF escribe los canales sin decimales de relleno (0.5 en vez de 0.498…).
function hasFeatureColor(report, hex, tolerance) {
  const clean = String(hex || '').replace('#', '');
  if (clean.length !== 6) return false;
  const want = [0, 2, 4].map((i) => parseInt(clean.slice(i, i + 2), 16) / 255);
  const limit = tolerance == null ? 0.02 : tolerance;
  return report.colors.some((entry) => entry.rgb.every((value, i) => Math.abs(value - want[i]) <= limit));
}

module.exports = {
  TEMPLATES,
  MIN_FONT_SIZE,
  inspectPdf,
  checkFidelity,
  hasFeatureColor,
  templateFor,
};
