#!/usr/bin/env node
// ── publish-bibliotecas-barcelona.js ─
// Mapa de puntos: Bibliotecas públicas de Barcelona (41 puntos con emoji).
// Fuente: Ajuntament de Barcelona — Opèndata (xarxa de biblioteques).
// Lee data/maps/bibliotecas-barcelona.geojson (generado con
// scripts/maps/gen-bibliotecas-barcelona.js) y publica en Firestore.
// La leyenda usa la clave «Bibliotecas en su distrito» (2–6), la única clave
// numérica del documento, y colorea los puntos con la rampa clara→oscura.
// La coropleta de distritos vive en su propio documento:
// bibliotecas-por-distrito-barcelona.
'use strict';
const fs = require('fs'), path = require('path');
const { getAccessToken, firestoreRequest, COLLECTION, fsStr, fsInt, fsBool, fsArr, fsNull, fsMap } = require('../lib/publisher');

const SLUG = 'bibliotecas-barcelona';
const TITLE = 'Bibliotecas públicas de Barcelona';
const DESCRIPTION = 'Mapa de las 41 bibliotecas públicas de Barcelona (Biblioteques de Barcelona), puntos coloreados por el número de bibliotecas de su distrito (de 2 a 6). Fuente: Opèndata del Ayuntamiento.';
const DATA_SOURCE = 'Ajuntament de Barcelona — Opèndata: Dades de la xarxa de biblioteques de la ciutat de Barcelona (dades-xarxa-biblioteques-catalunya, 2025). Direcciones cruzadas con el inventario «Espais amb biblioteca o sala d\'estudi i museístics» (culturailleure-bibliotequesimuseus).';
const DATA_DATE = '2026-09-29';
const DATA_YEAR = 2026;
const LEGEND_KEY = 'Bibliotecas en su distrito';
const LEGEND_TITLE = 'Bibliotecas por distrito';
const LEGEND_FORMAT = 'number';
const DRY_RUN = process.argv.includes('--dry-run');

const PREVIEW_EMOJI = { emoji_library: '\u{1F4DA}' };
const PREVIEW_TOLERANCE = 0.0003;

function simplifyRingForPreview(ring, tol) {
  if (!Array.isArray(ring) || ring.length <= 4) return ring;
  const closed = ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1];
  const pts = closed ? ring.slice(0, -1) : ring;
  if (pts.length <= 3) return ring;
  const keep = new Array(pts.length).fill(false);
  keep[0] = keep[pts.length - 1] = true;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop();
    const [x1, y1] = pts[first], [x2, y2] = pts[last];
    const dx = x2 - x1, dy = y2 - y1;
    const norm = Math.hypot(dx, dy) || 1e-12;
    let maxD = -1, idx = -1;
    for (let i = first + 1; i < last; i++) {
      const [px, py] = pts[i];
      const d = Math.abs(dy * px - dx * py + x2 * y1 - y2 * x1) / norm;
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD > tol && idx > first) { keep[idx] = true; stack.push([first, idx], [idx, last]); }
  }
  const out = pts.filter((_, i) => keep[i]);
  if (closed) out.push(out[0]);
  return out;
}

function simplifyGeometryForPreview(geometry) {
  if (!geometry) return geometry;
  if (geometry.type === 'Polygon') {
    return { type: 'Polygon', coordinates: geometry.coordinates.map(r => simplifyRingForPreview(r, PREVIEW_TOLERANCE)) };
  }
  if (geometry.type === 'MultiPolygon') {
    return { type: 'MultiPolygon', coordinates: geometry.coordinates.map(poly => poly.map(r => simplifyRingForPreview(r, PREVIEW_TOLERANCE))) };
  }
  return geometry;
}

function buildMapPreview(geo) {
  const bbox = geo._bbox || [-180, -90, 180, 90];
  const previewFeatures = geo.features.map(f => {
    const props = f.properties || {};
    const simplified = simplifyGeometryForPreview(f.geometry);
    const entry = {
      geometry: { type: simplified.type, coordinatesText: JSON.stringify(simplified.coordinates) },
      color: props._manaColor || '#0ea5e9',
    };
    const markerType = props._manaMarkerType || props.markerType || '';
    if (markerType.indexOf('emoji_') === 0 && PREVIEW_EMOJI[markerType]) entry.emoji = PREVIEW_EMOJI[markerType];
    if (typeof props._manaFillOpacity === 'number') entry.fillOpacity = props._manaFillOpacity;
    return entry;
  });
  const preview = { bbox, kind: 'geometry', gridSize: null, cells: null, features: previewFeatures };
  if (geo.manaPreviewStyle === 'dark') preview.theme = 'dark';
  return preview;
}

function validate(geo) {
  const features = geo.features || [];
  const errors = [];
  if (!features.length) errors.push('sin features');
  if (features.some(f => !f.geometry || f.geometry.type !== 'Point')) errors.push('el documento solo puede contener Point');
  const hexOk = features.every(f => /^#[0-9a-fA-F]{6}$/.test(f.properties._manaColor));
  if (!hexOk) errors.push('color hex inválido');
  const haloOk = features.every(f => f.properties._manaLabelStyle && f.properties._manaLabelStyle.haloWidth >= 2);
  if (!haloOk) errors.push('_manaLabelStyle incompleto');
  const validCoord = (coords) => {
    if (!Array.isArray(coords)) return true;
    if (typeof coords[0] === 'number') {
      const [x, y] = coords;
      return x >= -180 && x <= 180 && y >= -90 && y <= 90;
    }
    return coords.every(validCoord);
  };
  if (!features.every(f => validCoord(f.geometry && f.geometry.coordinates))) errors.push('coords fuera de ±180/±90');
  const names = new Set(features.map(f => f.properties._manaName));
  if (names.size !== features.length) errors.push('_manaName duplicado');
  if (features.some(f => !f.properties._manaName || !f.properties._manaName === undefined)) errors.push('Point sin nombre');
  const keyOk = features.every(f => Number.isFinite(Number(f.properties[LEGEND_KEY])));
  if (!keyOk) errors.push(`clave de leyenda «${LEGEND_KEY}» ausente`);
  if (features.some(f => 'Bibliotecas en distrito' in f.properties)) errors.push('clave duplicada «Bibliotecas en distrito»');
  const markersOk = features.every(f => (f.properties._manaMarkerType || f.properties.markerType) && f.properties._manaEmojiSize != null);
  if (!markersOk) errors.push('Point sin emoji/escala');
  const geojsonText = JSON.stringify(geo);
  if (geojsonText.length > 1048576) errors.push(`geojsonText >1MiB (${geojsonText.length})`);
  return { errors, geojsonText };
}

async function main() {
  const geoPath = path.join(__dirname, '..', '..', 'data', 'maps', 'bibliotecas-barcelona.geojson');
  if (!fs.existsSync(geoPath)) { console.error('ERROR: no existe', geoPath); process.exit(1); }
  const geo = JSON.parse(fs.readFileSync(geoPath, 'utf8'));
  const { errors, geojsonText } = validate(geo);
  console.log(`features: ${geo.features.length} | KB: ${(geojsonText.length / 1024).toFixed(1)} | legendKey: ${LEGEND_KEY}`);
  if (errors.length) { console.error('VALIDATION FAILED:\n - ' + errors.join('\n - ')); process.exit(1); }
  if (geo.features.length !== 41) { console.error(`ERROR: se esperaban 41 bibliotecas, hay ${geo.features.length}`); process.exit(1); }

  const preview = buildMapPreview(geo);
  const now = Date.now();
  const serverNow = { timestampValue: new Date().toISOString() };
  const fields = {
    id: fsStr(SLUG), slug: fsStr(SLUG),
    title: fsStr(TITLE), name: fsStr(TITLE),
    description: fsStr(DESCRIPTION),
    lang: fsStr('es'),
    featureCount: fsInt(geo.features.length),
    mapPreview: fsMap({
      bbox: preview.bbox,
      kind: preview.kind,
      theme: preview.theme || null,
      gridSize: preview.gridSize,
      cells: preview.cells,
      features: preview.features.map(pf => fsMap({
        geometry: fsMap({ type: pf.geometry.type, coordinatesText: pf.geometry.coordinatesText }),
        color: fsStr(pf.color),
        emoji: pf.emoji ? fsStr(pf.emoji) : fsNull(),
        fillOpacity: typeof pf.fillOpacity === 'number' ? pf.fillOpacity : fsNull(),
      })),
    }),
    visibility: fsStr('public'), shareMode: fsStr('view'),
    allowPublicEdit: fsBool(false), isPublished: fsBool(true),
    shareUrl: fsStr(`https://xn--maa-8ma.com/gallery/?slug=${SLUG}`),
    geojsonText: fsStr(geojsonText), geojsonChunked: fsNull(),
    dataSource: fsStr(DATA_SOURCE),
    dataDate: fsStr(DATA_DATE),
    dataYear: fsInt(DATA_YEAR),
    tags: fsArr(['Cultura', 'Educación', 'Barcelona']),
    legendKey: fsStr(LEGEND_KEY),
    legendTitle: fsStr(LEGEND_TITLE),
    legendFormat: fsStr(LEGEND_FORMAT),
    authorHandle: fsStr('maña-maps'), createdBy: fsStr('maña-maps'), ownerUid: fsStr('maña-maps'),
    createdAtMs: fsInt(now), updatedAtMs: fsInt(now), createdAt: serverNow, updatedAt: serverNow,
    views: fsInt(0), likes: fsInt(0),
  };

  if (DRY_RUN) {
    console.log('\n=== DRY RUN ===');
    for (const fn of Object.keys(fields)) {
      const v = fields[fn];
      if ('stringValue' in v) console.log(`  ${fn}: "${v.stringValue.substring(0, 120)}${v.stringValue.length > 120 ? '...' : ''}"`);
      else if ('integerValue' in v) console.log(`  ${fn}: ${v.integerValue}`);
      else if ('booleanValue' in v) console.log(`  ${fn}: ${v.booleanValue}`);
      else if ('nullValue' in v) console.log(`  ${fn}: null`);
      else if ('mapValue' in v) console.log(`  ${fn}: [map]`);
      else if ('arrayValue' in v) console.log(`  ${fn}: [array ${v.arrayValue.values.length} items]`);
    }
    return;
  }

  console.log('Authenticating...');
  const { token, uid } = await getAccessToken();
  if (uid) { fields.createdBy = fsStr(uid); fields.ownerUid = fsStr(uid); }
  console.log(`Checking /maps/${SLUG}...`);
  const existing = await firestoreRequest(token, 'GET', `/${COLLECTION}/${SLUG}`);
  if (existing.status === 200) {
    console.log('Updating document...');
    // Keep the original creation metadata and engagement counters on updates.
    ['views', 'likes', 'createdAt', 'createdAtMs'].forEach(f => { delete fields[f]; });
    const fieldPaths = Object.keys(fields).map(f => `updateMask.fieldPaths=${encodeURIComponent(f)}`).join('&');
    const res = await firestoreRequest(token, 'PATCH', `/${COLLECTION}/${SLUG}?${fieldPaths}`, { fields });
    if (res.status >= 400) { console.error('Update failed', res.status, JSON.stringify(res.data).slice(0, 600)); process.exit(1); }
    console.log('Updated!');
  } else {
    console.log('Creating...');
    const res = await firestoreRequest(token, 'POST', `/${COLLECTION}?documentId=${SLUG}`, { fields });
    if (res.status >= 400) { console.error('Create failed', res.status, JSON.stringify(res.data).slice(0, 600)); process.exit(1); }
    console.log('Created!');
  }
  const verify = await firestoreRequest(token, 'GET', `/${COLLECTION}/${SLUG}`);
  if (verify.status === 200) {
    const f = verify.data.fields;
    console.log(`✓ isPublished ${f?.isPublished?.booleanValue}, featureCount ${f?.featureCount?.integerValue}`);
    console.log(`✓ legendKey: ${f?.legendKey?.stringValue}, legendTitle: ${f?.legendTitle?.stringValue}, legendFormat: ${f?.legendFormat?.stringValue}`);
    console.log(`✓ Gallery https://xn--maa-8ma.com/gallery/?slug=${SLUG}`);
  } else {
    console.error('VERIFY FAILED', verify.status, JSON.stringify(verify.data).slice(0, 300));
    process.exit(1);
  }
}

main().catch(e => { console.error('Fatal', e); process.exit(1); });
