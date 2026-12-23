#!/usr/bin/env node
// ── gen-robotaxis-world.js ─
// Genera data/maps/robotaxis-world.geojson a partir del extracto curado
// data/sources/robotaxis-world/cities-2026.json (ciudades y territorios con
// robotaxis comerciales, servicio por invitación, pruebas o plan 2027; datos
// cerrados a 22-12-2026).
// Una feature Point por ciudad, markerType emoji_car, icono escalado por la
// cifra declarada (_manaEmojiSize, escala logarítmica) y rampa monocromática
// ámbar ordenada por el dato (AGENTS.md §3).
//
// Uso: node scripts/maps/gen-robotaxis-world.js

'use strict';

const fs = require('fs');
const path = require('path');

const SLUG = 'robotaxis-world';
const SRC_JSON = path.join(__dirname, '..', '..', 'data', 'sources', SLUG, 'cities-2026.json');
const OUT_PATH = path.join(__dirname, '..', '..', 'data', 'maps', `${SLUG}.geojson`);
const MARKER_TYPE = 'emoji_car';
const LEGEND_KEY = 'Robotaxis declarados';

function hslToHex(h, s, l) {
  const S = s / 100, L = l / 100;
  const k = (n) => (n + h / 30) % 12;
  const a = S * Math.min(L, 1 - L);
  const f = (n) => L - a * Math.max(-1, Math.min(Math.min(k(n) - 3, 9 - k(n)), 1));
  const hx = (v) => Math.round(255 * v).toString(16).padStart(2, '0');
  return `#${hx(f(0))}${hx(f(8))}${hx(f(4))}`;
}

// Rampa monocromática ámbar (claro → oscuro), ordenada por el dato.
function monoAmberRamp(steps = 7) {
  const HUE = 36;
  const out = [];
  for (let i = 0; i < steps; i++) {
    const t = steps === 1 ? 0 : i / (steps - 1);
    const l = 86 - t * 48; // 86% → 38% luminosidad
    const s = 48 + t * 32; // 48% → 80% saturación
    out.push(hslToHex(HUE, s, l));
  }
  return out;
}

function emojiSizeForCount(v, maxV) {
  const lo = 0;
  const hi = Math.log1p(maxV);
  const t = hi === lo ? 0 : Math.log1p(v) / hi;
  return Math.round(22 + Math.max(0, Math.min(1, t)) * 44);
}

function buildFeatures(rows) {
  const sorted = rows.slice().sort((a, b) => (b.count - a.count) || a.city.localeCompare(b.city, 'es'));
  const ramp = monoAmberRamp(7);
  const maxV = Math.max(...sorted.map((r) => r.count), 0);
  const values = sorted.map((r) => r.count);

  function colorForValue(v) {
    const below = values.filter((x) => x <= v).length;
    const t = values.length <= 1 ? 1 : (below - 1) / (values.length - 1);
    const idx = Math.max(0, Math.min(ramp.length - 1, Math.round(t * (ramp.length - 1))));
    return ramp[idx];
  }

  const statusId = { commercial: 1, operator: 2, testing: 3 };

  return sorted.map((r) => {
    const count = Number(r.count);
    const valueText = count === 0
      ? '0 robotaxis comerciales'
      : `${r.countLabel} robotaxis declarados (${r.statusLabel.toLowerCase()})`;
    const description = `${r.city} (${r.country}): ${r.detail} ${r.fleet}`.replace(/\s+/g, ' ').trim();
    return {
      type: 'Feature',
      properties: {
        _manaName: r.city,
        name: r.city,
        _manaColor: colorForValue(count),
        _manaFillOpacity: 0.9,
        _manaWeight: 1.2,
        _manaBorderColor: '#ffffff',
        _manaGeometryType: 'point',
        _manaGroupName: r.statusLabel,
        _manaGroupId: statusId[r.status] || 3,
        markerType: MARKER_TYPE,
        _manaMarkerType: MARKER_TYPE,
        _manaEmojiSize: emojiSizeForCount(count, maxV),
        _manaLabelStyle: {
          enabled: true,
          field: 'Etiqueta',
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
        [LEGEND_KEY]: count,
        Etiqueta: r.countLabel,
        País: r.country,
        Estado: r.statusLabel,
        Operadores: r.operators,
        Inicio: r.start,
        Flota: r.fleet,
        Dato: valueText,
        Description: description,
        Fuente: r.source,
      },
      geometry: { type: 'Point', coordinates: [Number(r.lon), Number(r.lat)] },
    };
  });
}

function main() {
  if (!fs.existsSync(SRC_JSON)) {
    console.error('ERROR: no existe el dataset', SRC_JSON);
    process.exit(1);
  }
  const raw = JSON.parse(fs.readFileSync(SRC_JSON, 'utf8'));
  const rows = raw.cities || [];
  if (!Array.isArray(rows) || rows.length === 0) {
    console.error('ERROR: dataset sin cities');
    process.exit(1);
  }
  const features = buildFeatures(rows);
  const geo = { type: 'FeatureCollection', features };

  const hexOk = features.every((f) => /^#[0-9a-fA-F]{6}$/.test(f.properties._manaColor));
  const haloOk = features.every((f) => f.properties._manaLabelStyle && f.properties._manaLabelStyle.haloWidth >= 2);
  const markerOk = features.every((f) => f.properties.markerType === MARKER_TYPE && f.properties._manaMarkerType === MARKER_TYPE);
  const scaleOk = features.every((f) => Number.isFinite(f.properties._manaEmojiSize) && f.properties._manaEmojiSize >= 22 && f.properties._manaEmojiSize <= 66);
  const coordsOk = features.every((f) => {
    const [x, y] = f.geometry.coordinates;
    return x >= -180 && x <= 180 && y >= -90 && y <= 90;
  });
  const names = new Set(features.map((f) => f.properties._manaName));
  const uniqueOk = names.size === features.length;
  const popupOk = features.every((f) =>
    [LEGEND_KEY, 'Etiqueta', 'País', 'Estado', 'Operadores', 'Inicio', 'Flota', 'Dato', 'Description', 'Fuente']
      .every((k) => f.properties[k] != null && f.properties[k] !== '')
  );
  const countsOk = features.every((f) => Number.isFinite(f.properties[LEGEND_KEY]) && f.properties[LEGEND_KEY] >= 0);
  const lums = features.map((f) => {
    const r = parseInt(f.properties._manaColor.slice(1, 3), 16) / 255;
    const g = parseInt(f.properties._manaColor.slice(3, 5), 16) / 255;
    const b = parseInt(f.properties._manaColor.slice(5, 7), 16) / 255;
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  });
  let ordered = 0;
  for (let i = 1; i < lums.length; i++) if (lums[i] >= lums[i - 1] - 1e-6) ordered++;
  const rampOrdered = ordered >= lums.length - 2;

  console.log(`features: ${features.length} | KB: ${(JSON.stringify(geo).length / 1024).toFixed(1)}`);
  console.log(`hex: ${hexOk} | halo: ${haloOk} | marker: ${markerOk} | escala: ${scaleOk}`);
  console.log(`coords: ${coordsOk} | nombres únicos: ${uniqueOk} | popups: ${popupOk} | cifras: ${countsOk} | rampa: ${rampOrdered}`);
  if (!hexOk || !haloOk || !markerOk || !scaleOk || !coordsOk || !uniqueOk || !popupOk || !countsOk || !rampOrdered) {
    console.error('VALIDATION FAILED');
    process.exit(1);
  }

  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  fs.writeFileSync(OUT_PATH, JSON.stringify(geo));
  console.log('GeoJSON guardado en', OUT_PATH);
}

main();
