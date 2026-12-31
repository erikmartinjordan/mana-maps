#!/usr/bin/env node
// ── gen-largest-stadiums-world.js ─
// Genera data/maps/largest-stadiums-world.geojson a partir del dataset curado
// ~/autopilot/strategy/data/largest-stadiums-world/stadiums.json
// (Wikipedia, «List of stadiums by capacity», con cifras oficiales/ISBC;
// coordenadas de cada estadio tomadas de Wikidata P625).
// Una feature Point por estadio real con aforo ≥ 80.000, markerType
// emoji_trophy escalado por el aforo (_manaEmojiSize) y rampa monocromática
// ámbar ordenada por capacidad (AGENTS.md §3).
//
// Uso: node scripts/maps/gen-largest-stadiums-world.js

'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

const SLUG = 'largest-stadiums-world';
const SRC_JSON = path.join(
  os.homedir(),
  'autopilot/strategy/data/largest-stadiums-world/stadiums.json'
);
const OUT_PATH = path.join(__dirname, '..', '..', 'data', 'maps', `${SLUG}.geojson`);

const GROUP_NAME = 'Estadios por aforo';
const GROUP_ID = 1;
const MARKER_TYPE = 'emoji_trophy';
const DATA_SOURCE =
  'Wikipedia, «List of stadiums by capacity» (cifras oficiales de cada estadio e ISBC); coordenadas de cada estadio en Wikidata (P625).';
const DATA_DATE = '2026-12-31';

function fmtEs(n, dec = 0) {
  if (n == null || !Number.isFinite(n)) return '—';
  const s = Number(n).toFixed(dec);
  const [i, d] = s.split('.');
  const ii = i.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return d ? `${ii},${d}` : ii;
}

// Rampa monocromática ámbar (claro→oscuro) ordenada por aforo.
function monoAmberRamp(steps = 6) {
  const out = [];
  for (let i = 0; i < steps; i++) {
    const t = steps === 1 ? 0 : i / (steps - 1);
    const l = 76 - t * 48; // 76% → 28% luminosidad
    const s = 78 + t * 12; // 78% → 90% saturación
    const h = 28; // matiz ámbar
    const c = (1 - Math.abs(2 * (l / 100) - 1)) * (s / 100);
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = l / 100 - c / 2;
    const r = Math.round((c + m) * 255);
    const g = Math.round((x + m) * 255);
    const b = Math.round((0 + m) * 255);
    const hx = (v) => v.toString(16).padStart(2, '0');
    out.push(`#${hx(r)}${hx(g)}${hx(b)}`);
  }
  return out;
}

function emojiSizeForCapacity(cap) {
  // 80.000 → 24 px ; 132.000 → 66 px (rango soportado 22-66)
  const t = Math.max(0, Math.min(1, (cap - 80000) / (132000 - 80000)));
  return Math.round(24 + t * 42);
}

function buildFeatures(rows) {
  const sorted = rows.slice().sort((a, b) => b.value - a.value);
  const caps = sorted.map((r) => r.value);
  const minCap = Math.min(...caps);
  const maxCap = Math.max(...caps);
  const ramp = monoAmberRamp(6);

  function colorForCapacity(cap) {
    const t = maxCap === minCap ? 1 : (cap - minCap) / (maxCap - minCap);
    const idx = Math.max(0, Math.min(ramp.length - 1, Math.round(t * (ramp.length - 1))));
    return ramp[idx];
  }

  const out = [];
  const seen = new Set();
  sorted.forEach((r, i) => {
    let unique = r.entidad, dup = 2;
    while (seen.has(unique)) { unique = `${r.entidad} (${dup})`; dup++; }
    seen.add(unique);

    const cap = r.value;
    const capTxt = `${fmtEs(cap)} espectadores`;
    const puesto = i + 1;
    const description =
      `Estadio de ${r.ciudad} (${r.pais}) con aforo para ${capTxt}. ` +
      `Uso principal: ${r.deporte.toLowerCase()}. ` +
      `Ocupa el puesto ${puesto} del mundo por capacidad y el ${puesto} de ${r.continente}.`;

    out.push({
      type: 'Feature',
      properties: {
        _manaName: unique,
        name: unique,
        _manaColor: colorForCapacity(cap),
        _manaFillOpacity: 0.9,
        _manaWeight: 1.2,
        _manaBorderColor: '#ffffff',
        _manaGeometryType: 'point',
        _manaGroupName: GROUP_NAME,
        _manaGroupId: GROUP_ID,
        markerType: MARKER_TYPE,
        _manaMarkerType: MARKER_TYPE,
        _manaEmojiSize: emojiSizeForCapacity(cap),
        _manaLabelStyle: {
          enabled: true,
          field: '_manaName',
          fontFamily: 'monospace',
          fontSize: 10,
          fontWeight: '600',
          color: '#0f172a',
          haloWidth: 3,
          haloColor: '#ffffff',
          opacity: 0.9,
          placement: 'auto',
        },
        // Datos concretos de popup (AGENTS.md §5) — claves en español
        Aforo: cap,
        Ciudad: r.ciudad,
        País: r.pais,
        Continente: r.continente,
        Deporte: r.deporte,
        'Puesto mundial': puesto,
        Dato: `${capTxt} · ${r.ciudad} (${r.pais})`,
        Description: description,
      },
      geometry: { type: 'Point', coordinates: [Number(r.lng), Number(r.lat)] },
    });
  });
  return out;
}

function main() {
  const src = JSON.parse(fs.readFileSync(SRC_JSON, 'utf8'));
  const rows = src.rows;
  const features = buildFeatures(rows);
  const geo = { type: 'FeatureCollection', features };

  // ── Validaciones AGENTS.md ──
  const hexOk = features.every((f) => /^#[0-9a-fA-F]{6}$/.test(f.properties._manaColor));
  const haloOk = features.every((f) => f.properties._manaLabelStyle && f.properties._manaLabelStyle.haloWidth >= 2);
  const markerOk = features.every((f) => f.properties.markerType === MARKER_TYPE && f.properties._manaMarkerType === MARKER_TYPE);
  const scaleOk = features.every((f) => Number.isFinite(f.properties._manaEmojiSize) && f.properties._manaEmojiSize >= 22 && f.properties._manaEmojiSize <= 66);
  const coordsOk = features.every((f) => {
    const [x, y] = f.geometry.coordinates;
    return Number.isFinite(x) && Number.isFinite(y) && x >= -180 && x <= 180 && y >= -90 && y <= 90;
  });
  const names = new Set(features.map((f) => f.properties._manaName));
  const uniqueOk = names.size === features.length;
  const popupOk = features.every((f) =>
    ['Aforo', 'Ciudad', 'País', 'Continente', 'Deporte', 'Dato', 'Description'].every((k) => f.properties[k] != null && f.properties[k] !== '')
  );
  const capsOk = features.every((f) => Number.isFinite(f.properties.Aforo) && f.properties.Aforo >= 80000);
  const AREA_RE = /(?:^|\s)(?:desiertos?|pa[ií]ses?|regi[oó]ns?|islas?|oc[eé]anos?|mar de|mares?|lagos?|bosques?|glaciares?|pen[ií]nsulas?|archipi[eé]lagos?|deltas?|arrecifes?|fiordos?)\b/i;
  const areaNameOk = features.every((f) => !AREA_RE.test(f.properties._manaName));
  // Rampa ordenada: mayor aforo → color más oscuro → canal R menor.
  // features va de mayor a menor aforo: R debe ser no decreciente.
  const rampOrdered = (() => {
    const rs = features.map((f) => parseInt(f.properties._manaColor.slice(1, 3), 16));
    let nonDec = 0;
    for (let i = 1; i < rs.length; i++) if (rs[i] >= rs[i - 1]) nonDec++;
    return nonDec >= rs.length - 2;
  })();
  const sortedOk = features.every((f, i) => i === 0 || features[i - 1].properties.Aforo >= f.properties.Aforo);

  console.log(`features: ${features.length} | KB: ${(JSON.stringify(geo).length / 1024).toFixed(1)}`);
  console.log(`hex: ${hexOk} | halo: ${haloOk} | marker: ${markerOk} | escala: ${scaleOk}`);
  console.log(`coords: ${coordsOk} | nombres únicos: ${uniqueOk} | popups: ${popupOk} | aforos: ${capsOk} | sin palabras de área: ${areaNameOk} | rampa ordenada: ${rampOrdered} | orden: ${sortedOk}`);
  const cs = features.map((f) => f.properties.Aforo);
  console.log(`aforo: min ${fmtEs(Math.min(...cs))} · max ${fmtEs(Math.max(...cs))}`);
  if (!hexOk || !haloOk || !markerOk || !scaleOk || !coordsOk || !uniqueOk || !popupOk || !capsOk || !areaNameOk || !rampOrdered || !sortedOk) {
    console.error('VALIDATION FAILED');
    process.exit(1);
  }

  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  fs.writeFileSync(OUT_PATH, JSON.stringify(geo));
  console.log('GeoJSON guardado en', OUT_PATH);

  console.log('\nTop 10:');
  for (const f of features.slice(0, 10)) {
    console.log(`  ${fmtEs(f.properties.Aforo)}  ${f.properties.País}  ${f.properties._manaName}`);
  }
}

main();
