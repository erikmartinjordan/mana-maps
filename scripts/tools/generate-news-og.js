#!/usr/bin/env node
// ── generate-news-og.js ────────────────────────────────────────────────
// Genera tarjetas OG/Twitter (1200x630) propias para cada artículo de News:
//   site/og-cards/news/<lang>/<slug>.png
// El diseño replica la tarjeta social de la marca: fondo #080909, acento
// dorado, DM Sans, logo vectorial, titular del artículo, entradilla e
// ilustración pixel art recortada (sharp) dentro de un panel a la derecha.
//
// Uso:
//   node scripts/tools/generate-news-og.js [--slug=<slug>] [--lang=es|en]
//   node scripts/tools/generate-news-og.js --list
//
// Solo depende de datos locales (site/news/posts.json, HTML de artículos,
// site/assets/news/*.png); no toca Firestore ni las páginas públicas.

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright-core');
const { logoHTML, buildMapSVG, loadWorldLandPath } = require('../lib/map-card');

const ROOT = path.resolve(__dirname, '..', '..');
const SITE_ROOT = path.join(ROOT, 'site');
const POSTS_PATH = path.join(SITE_ROOT, 'news', 'posts.json');
const OUT_ROOT = path.join(SITE_ROOT, 'og-cards', 'news');
const SITE_IMAGE_BASE = 'https://xn--maa-8ma.com/og-cards/news';

// Catálogo de fuentes pixel art de Google Fonts. `widthFactor` aproxima el
// ancho medio de carácter respecto al tamaño para estimar el ajuste inicial.
const FONTS = {
  silkscreen: {
    label: 'Silkscreen', family: "'Silkscreen', monospace", weight: 700, letterSpacing: '0',
    google: 'Silkscreen:wght@400;700', transform: 'uppercase', widthFactor: 0.78,
  },
  pressstart: {
    label: 'Press Start 2P', family: "'Press Start 2P', monospace", weight: 400, letterSpacing: '-0.02em',
    google: 'Press+Start+2P', transform: 'uppercase', widthFactor: 1.0,
  },
  vt323: {
    label: 'VT323', family: "'VT323', monospace", weight: 400, letterSpacing: '0.01em',
    google: 'VT323', transform: 'uppercase', widthFactor: 0.45,
  },
  pixelify: {
    label: 'Pixelify Sans', family: "'Pixelify Sans', monospace", weight: 700, letterSpacing: '0',
    google: 'Pixelify+Sans:wght@400..700', transform: 'uppercase', widthFactor: 0.56,
  },
  jersey20: {
    label: 'Jersey 20', family: "'Jersey 20', monospace", weight: 400, letterSpacing: '0.01em',
    google: 'Jersey+20', transform: 'uppercase', widthFactor: 0.5,
  },
  dotgothic: {
    label: 'DotGothic16', family: "'DotGothic16', monospace", weight: 400, letterSpacing: '0',
    google: 'DotGothic16', transform: 'uppercase', widthFactor: 0.66,
  },
  sixtyfour: {
    label: 'Sixtyfour', family: "'Sixtyfour', monospace", weight: 400, letterSpacing: '-0.02em',
    google: 'Sixtyfour', transform: 'uppercase', widthFactor: 0.86,
  },
  jacquard24: {
    label: 'Jacquard 24', family: "'Jacquard 24', monospace", weight: 400, letterSpacing: '0.01em',
    google: 'Jacquard+24', transform: 'uppercase', widthFactor: 0.58,
  },
  rubikpixels: {
    label: 'Rubik Pixels', family: "'Rubik Pixels', monospace", weight: 400, letterSpacing: '0',
    google: 'Rubik+Pixels', transform: 'uppercase', widthFactor: 0.62,
  },
};
const DEFAULT_FONT = 'jersey20';
const FONT_FILTER = (process.argv.find((a) => a.startsWith('--font=')) || '').split('=')[1] || null;

const SLUG_FILTER = (process.argv.find((a) => a.startsWith('--slug=')) || '').split('=')[1] || null;
const LANG_FILTER = (process.argv.find((a) => a.startsWith('--lang=')) || '').split('=')[1] || null;
const LIST_ONLY = process.argv.includes('--list');
const WIRE = process.argv.includes('--wire');

const LEGACY_CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const CHROME_PATH = process.env.PLAYWRIGHT_CHROME_PATH ||
  ((process.platform === 'darwin' && os.release().startsWith('19.') && fs.existsSync(LEGACY_CHROME)) ? LEGACY_CHROME : '');

function decodeHtmlEntities(str) {
  return String(str == null ? '' : str)
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function plainText(html) {
  return decodeHtmlEntities(String(html || '').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function esc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Extrae los datos visibles del artículo: kicker, titular, entradilla e
// ilustración. El HTML es la fuente de verdad para lo que se ve en la página.
function parseArticle(html) {
  const kickerMatch = html.match(/<p[^>]*class="[^"]*\bkicker\b[^"]*"[^>]*>([\s\S]*?)<\/p>/i);
  const h1Match = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
  const standfirstMatch = html.match(/<p[^>]*class="[^"]*\bstandfirst\b[^"]*"[^>]*>([\s\S]*?)<\/p>/i);
  const figureMatch = html.match(/<figure[^>]*class="[^"]*\barticle-illustration\b[^"]*"[^>]*>([\s\S]*?)<\/figure>/i);
  const imgMatch = figureMatch && figureMatch[1].match(/<img\b[^>]*\bsrc="([^"]+)"/i);
  const altMatch = figureMatch && figureMatch[1].match(/<img\b[^>]*\balt="([^"]*)"/i);
  return {
    kicker: kickerMatch ? plainText(kickerMatch[1]) : '',
    title: h1Match ? plainText(h1Match[1]) : '',
    standfirst: standfirstMatch ? plainText(standfirstMatch[1]) : '',
    illustration: imgMatch ? decodeHtmlEntities(imgMatch[1]) : '',
    illustrationAlt: altMatch ? decodeHtmlEntities(altMatch[1]) : '',
  };
}

// GeoJSON de un mapa: primero el archivo versionado en data/maps; si falta
// (p. ej. gini-index-world), se reconstruye desde el preview.json de su landing.
const PREVIEW_TYPE_CODES = { 1: 'Point', 2: 'MultiPoint', 3: 'LineString', 4: 'MultiLineString', 5: 'Polygon', 6: 'MultiPolygon' };

function geoFromPreview(preview) {
  if (!preview || !Array.isArray(preview.f)) return null;
  const features = [];
  for (const entry of preview.f) {
    if (!Array.isArray(entry) || entry.length < 2) continue;
    const type = PREVIEW_TYPE_CODES[entry[0]];
    if (!type) continue;
    features.push({
      type: 'Feature',
      properties: { _manaColor: entry[2] || '#e8b86d' },
      geometry: { type, coordinates: entry[1] },
    });
  }
  return features.length ? { type: 'FeatureCollection', features } : null;
}

function loadMapGeo(mapSlug) {
  if (!mapSlug) return null;
  const geojsonPath = path.join(ROOT, 'data', 'maps', mapSlug + '.geojson');
  if (fs.existsSync(geojsonPath)) {
    try { return JSON.parse(fs.readFileSync(geojsonPath, 'utf8')); } catch (e) {}
  }
  const previewPath = path.join(SITE_ROOT, 'gallery', mapSlug, 'preview.json');
  if (fs.existsSync(previewPath)) {
    try { return geoFromPreview(JSON.parse(fs.readFileSync(previewPath, 'utf8'))); } catch (e) {}
  }
  return null;
}

// Icono pixel art mínimo para los artículos sin ilustración ni mapa (2 piezas).
// Se dibuja como rejilla de píxeles con contorno oscuro y borde blanco sticker.
const PIXEL_ICONS = {
  sp500: {
    palette: { A: '#e8b86d', B: '#d97757', W: '#ffffff', K: '#2b2b2b' },
    rows: [
      '................',
      '................',
      '..AA............',
      '..AA............',
      '..AA............',
      '..AA......BB....',
      '..AA......BB....',
      '..AA......BB....',
      '..AA.BB...BB....',
      '..AA.BB...BB....',
      '..AA.BB...BB.CC.',
      '..AA.BB...BB.CC.',
      '..AA.BB.CC.BB.CC',
      '..AA.BB.CC.BB.CC',
      '..AA.BB.CC.BB.CC',
      '..AA.BB.CC.BB.CC',
    ],
  },
  state: {
    palette: { A: '#e8b86d', B: '#d97757', W: '#ffffff', K: '#2b2b2b' },
    rows: [
      '................',
      '................',
      '............BB..',
      '............BB..',
      '............BB..',
      '.......AA...BB..',
      '.......AA...BB..',
      '.......AA...BB..',
      '..AA...AA...BB..',
      '..AA...AA...BB..',
      '..AA...AA...BB..',
      '..AA...AA...BB..',
      '..AA...AA...BB..',
      '..AA...AA...BB..',
      '..AA...AA...BB..',
      '..AA...AA...BB..',
    ],
  },
};

function pixelIconSvg(kind) {
  const icon = PIXEL_ICONS[kind];
  if (!icon) return '';
  const rows = icon.rows;
  const h = rows.length, w = rows[0].length;
  const cell = 26;
  let fill = '';
  for (let r = 0; r < h; r++) {
    for (let c = 0; c < w; c++) {
      const ch = rows[r][c];
      if (ch === '.') continue;
      fill += `<rect x="${c * cell}" y="${r * cell}" width="${cell}" height="${cell}" fill="${icon.palette[ch] || icon.palette.A}"/>`;
    }
  }
  const W = w * cell, H = h * cell;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" shape-rendering="crispEdges">${fill}</svg>`;
}

function articlePath(lang, slug) {
  return lang === 'es'
    ? path.join(SITE_ROOT, 'news', slug, 'index.html')
    : path.join(SITE_ROOT, 'en', 'news', slug, 'index.html');
}

function resolveSiteAsset(src) {
  if (!src) return '';
  if (/^https?:\/\//i.test(src)) return '';
  const rel = src.startsWith('/') ? src.slice(1) : src;
  const full = path.join(SITE_ROOT, rel);
  return fs.existsSync(full) ? full : '';
}

// Recorta los márgenes transparentes de la ilustración y la ajusta al hueco
// del panel. Devuelve un data URI PNG para incrustarla en el HTML.
let sharpLib = null;
function getSharp() {
  if (sharpLib === null) {
    try { sharpLib = require('sharp'); } catch (e) { sharpLib = false; }
  }
  return sharpLib || null;
}

async function illustrationDataUri(file, box) {
  const sharp = getSharp();
  if (!sharp) {
    const ext = path.extname(file).toLowerCase() === '.jpg' ? 'jpeg' : 'png';
    return `data:image/${ext};base64,${fs.readFileSync(file).toString('base64')}`;
  }
  // `trim` elimina el aire transparente para que el dibujo ocupe el panel.
  const trimmed = sharp(file).trim({ threshold: 1 });
  const buffer = await trimmed
    .resize(box, box, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png({ compressionLevel: 9 })
    .toBuffer();
  return `data:image/png;base64,${buffer.toString('base64')}`;
}

function fitTitleSize(title, fontKey) {
  const font = FONTS[fontKey] || FONTS[DEFAULT_FONT];
  const text = String(title || '');
  for (const size of [54, 50, 46, 42, 38, 34, 30, 27, 24, 22, 20]) {
    const charsPerLine = Math.floor(620 / (size * font.widthFactor));
    const lines = Math.ceil(text.length / Math.max(10, charsPerLine));
    if (lines <= 4) return size;
  }
  return 20;
}

function renderCardHTML({ lang, title, illustrationUri, illustrationAlt, mapSvg, pixelIcon, font: fontKey }) {
  const key = FONTS[fontKey] ? fontKey : DEFAULT_FONT;
  const font = FONTS[key];
  const titleSize = fitTitleSize(title, key);
  let plateContent = '';
  if (illustrationUri) {
    plateContent = `<img class="art" src="${illustrationUri}" alt="${esc(illustrationAlt || '')}">`;
  } else if (mapSvg) {
    plateContent = `<div class="map-art">${mapSvg}</div>`;
  } else if (pixelIcon) {
    plateContent = `<div class="pixel-art">${pixelIcon}</div>`;
  }

  return `<!DOCTYPE html>
<html lang="${esc(lang)}"><head><meta charset="utf-8">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=${font.google}&display=swap">
<style>
  html,body{margin:0;padding:0;width:1200px;height:630px;background:#080909;overflow:hidden;
    font-family:${font.family};-webkit-font-smoothing:none}
  .card{position:relative;width:1200px;height:630px;overflow:hidden;background:#080909;color:#f4f4f5}
  .vignette{position:absolute;inset:0;z-index:1;background:
    radial-gradient(900px 620px at 82% 46%, rgba(232,184,109,.12), transparent 66%),
    linear-gradient(180deg,#0a0b0c 0%,#080909 60%,#060707 100%)}
  .logo{position:absolute;left:52px;top:44px;z-index:3;width:52px;height:52px}
  .logo svg{width:100%;height:100%;display:block}
  .art-wrap{position:absolute;right:44px;top:50%;transform:translateY(-50%);z-index:2;
    width:470px;height:540px;display:flex;align-items:center;justify-content:center}
  .art-wrap .art{max-width:100%;max-height:100%;width:auto;height:auto;display:block}
  .art-wrap .map-art{width:100%;height:100%;display:flex;align-items:center;justify-content:center}
  .art-wrap .map-art svg{width:100%;height:auto;display:block}
  .art-wrap .pixel-art{width:100%;height:100%;display:flex;align-items:center;justify-content:center}
  .art-wrap .pixel-art svg{width:100%;height:auto;max-height:100%;display:block;image-rendering:pixelated}
  .title{position:absolute;left:56px;top:50%;transform:translateY(-50%);z-index:3;
    width:620px;margin:0;font-family:${font.family};font-size:${titleSize}px;line-height:1.2;font-weight:${font.weight};
    letter-spacing:${font.letterSpacing};color:#f4f4f5;overflow-wrap:break-word;text-transform:${font.transform}}
</style>
</head><body>
  <div class="card">
    <div class="vignette"></div>
    <div class="logo">${logoHTML}</div>
    <div class="art-wrap">${plateContent}</div>
    <h1 class="title" id="title">${esc(title)}</h1>
  </div>
  <script>
    (function(){
      function fit(){
        var el = document.getElementById('title');
        var size = ${titleSize};
        el.style.fontSize = size + 'px';
        var line = function(){ return parseFloat(getComputedStyle(el).lineHeight) || size * 1.2; };
        while (size > 14 && (el.scrollHeight > line() * 4.15 + 2 || el.scrollWidth > 620)) {
          size -= 2;
          el.style.fontSize = size + 'px';
        }
      }
      document.fonts.ready.then(function(){ fit(); window.__renderReady = true; });
    })();
  </script>
</body></html>`;
}

let sharpEncoder = null;
function getSharpEncoder() {
  if (sharpEncoder === null) {
    try { sharpEncoder = require('sharp'); } catch (e) { sharpEncoder = false; }
  }
  return sharpEncoder || null;
}

async function writeCard(file, buffer) {
  const sharp = getSharpEncoder();
  if (!sharp) {
    fs.writeFileSync(file, buffer);
    return;
  }
  try {
    const optimized = await sharp(buffer)
      .png({ palette: true, quality: 80, compressionLevel: 9, effort: 10, dither: 0.5 })
      .toBuffer();
    fs.writeFileSync(file, optimized.length < buffer.length ? optimized : buffer);
  } catch (e) {
    fs.writeFileSync(file, buffer);
  }
}

function collectArticles() {
  const posts = JSON.parse(fs.readFileSync(POSTS_PATH, 'utf8'));
  const out = [];
  for (const post of posts) {
    for (const lang of ['es', 'en']) {
      const tr = post.translations && post.translations[lang];
      if (!tr || !tr.slug) continue;
      if (LANG_FILTER && lang !== LANG_FILTER) continue;
      if (SLUG_FILTER && tr.slug !== SLUG_FILTER) continue;
      if (FONT_FILTER && !FONTS[FONT_FILTER]) {
        console.error(`Fuente desconocida: ${FONT_FILTER}. Opciones: ${Object.keys(FONTS).join(', ')}`);
        process.exit(1);
      }
      const file = articlePath(lang, tr.slug);
      if (!fs.existsSync(file)) continue;
      const html = fs.readFileSync(file, 'utf8');
      const parsed = parseArticle(html);
      const iconKind = /sp500|selloff/i.test(tr.slug) ? 'sp500'
        : /estado-mana-maps|mana-maps-state/i.test(tr.slug) ? 'state'
        : null;
      out.push({
        lang,
        slug: tr.slug,
        date: post.date,
        articleFile: file,
        mapSlug: post.mapSlug || null,
        pixelIconKind: iconKind,
        title: parsed.title || tr.title || '',
        description: tr.description || '',
        kicker: parsed.kicker,
        standfirst: parsed.standfirst || tr.description || '',
        illustration: resolveSiteAsset(parsed.illustration),
        illustrationAlt: parsed.illustrationAlt,
        outFile: path.join(OUT_ROOT, lang, tr.slug + '.png'),
        publicUrl: `${SITE_IMAGE_BASE}/${lang}/${tr.slug}.png`,
      });
    }
  }
  return out;
}

// Actualiza las etiquetas sociales del artículo (OG, Twitter y JSON-LD
// NewsArticle) para que apunten a su tarjeta propia.
function wireArticleMeta(file, imageUrl) {
  let html = fs.readFileSync(file, 'utf8');
  const before = html;
  html = html.replace(
    /(<meta\s+property="og:image"\s+content=")[^"]*(")/i,
    (_, a, b) => a + imageUrl + b
  );
  html = html.replace(
    /(<meta\s+name="twitter:image"\s+content=")[^"]*(")/i,
    (_, a, b) => a + imageUrl + b
  );
  html = html.replace(
    /(<script type="application\/ld\+json">)([\s\S]*?)(<\/script>)/gi,
    (full, open, body, close) => {
      try {
        const data = JSON.parse(body);
        const nodes = Array.isArray(data) ? data : [data];
        let changed = false;
        for (const node of nodes) {
          if (node && node['@type'] === 'NewsArticle' && node.image) {
            node.image = [imageUrl];
            changed = true;
          }
        }
        return changed ? open + JSON.stringify(data) + close : full;
      } catch (e) {
        return full;
      }
    }
  );
  if (html !== before) {
    fs.writeFileSync(file, html, 'utf8');
    return true;
  }
  return false;
}

async function main() {
  const articles = collectArticles();
  if (!articles.length) {
    console.error('No hay artículos que coincidan con el filtro.');
    process.exit(1);
  }
  if (LIST_ONLY) {
    for (const a of articles) {
      console.log(`${a.lang}\t${a.slug}\t${a.illustration ? 'ilustración' : 'sin ilustración'}\t${a.publicUrl}`);
    }
    return;
  }

  fs.mkdirSync(OUT_ROOT, { recursive: true });
  const browser = await chromium.launch({ headless: true, ...(CHROME_PATH ? { executablePath: CHROME_PATH } : {}) });
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  const worldLandPath = loadWorldLandPath(SITE_ROOT);
  const mapSvgCache = new Map();
  let ok = 0;
  try {
    for (const a of articles) {
      let uri = '';
      let mapSvg = '';
      let pixelIcon = '';
      if (a.illustration) {
        try {
          uri = await illustrationDataUri(a.illustration, 416);
        } catch (e) {
          console.warn(`  ilustración ilegible ${a.lang}/${a.slug}: ${e.message}`);
        }
      }
      if (!uri && a.mapSlug) {
        if (!mapSvgCache.has(a.mapSlug)) {
          const geo = loadMapGeo(a.mapSlug);
          mapSvgCache.set(a.mapSlug, geo ? buildMapSVG(geo, worldLandPath, { width: 520, height: 500, pad: 10 }).svg : '');
        }
        mapSvg = mapSvgCache.get(a.mapSlug);
      }
      if (!uri && !mapSvg && a.pixelIconKind) pixelIcon = pixelIconSvg(a.pixelIconKind);
      if (!uri && !mapSvg && !pixelIcon) {
        console.warn(`  omitido (sin imagen): ${a.lang}/${a.slug}`);
        continue;
      }
      const html = renderCardHTML({
        lang: a.lang,
        title: a.title,
        illustrationUri: uri,
        illustrationAlt: a.illustrationAlt,
        mapSvg,
        pixelIcon,
        font: FONT_FILTER || DEFAULT_FONT,
      });
      try {
        await page.setContent(html, { waitUntil: 'load' });
        await page.waitForFunction(() => window.__renderReady === true, null, { timeout: 15000 });
        await page.waitForTimeout(150);
        const shot = await page.screenshot({ clip: { x: 0, y: 0, width: 1200, height: 630 } });
        fs.mkdirSync(path.dirname(a.outFile), { recursive: true });
        await writeCard(a.outFile, shot);
        ok++;
        let wired = '';
        if (WIRE) wired = wireArticleMeta(a.articleFile, a.publicUrl) ? ' · meta actualizada' : ' · meta ya al día';
        console.log(`  OK ${a.lang}/${a.slug} → ${path.relative(ROOT, a.outFile)} (${fs.statSync(a.outFile).size} B)${wired}`);
      } catch (e) {
        console.warn(`  FAIL ${a.lang}/${a.slug}: ${e.message}`);
      }
    }
  } finally {
    await browser.close();
  }
  console.log(`Tarjetas News generadas: ${ok}/${articles.length}`);
}

if (require.main === module) {
  main().catch((e) => { console.error(e); process.exit(1); });
}

module.exports = { FONTS, DEFAULT_FONT, parseArticle, fitTitleSize, renderCardHTML, collectArticles, illustrationDataUri };
