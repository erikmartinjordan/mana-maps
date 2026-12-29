#!/usr/bin/env node
// ── gen-bibliotecas-barcelona.js ─
// Genera los dos GeoJSON del tema de bibliotecas de Barcelona:
//   1. data/maps/bibliotecas-barcelona.geojson
//      41 puntos (emoji_library) de la red municipal, coloreados con una rampa
//      secuencial monocromática según el número de bibliotecas de su distrito.
//      La leyenda de la ficha usa la única clave numérica del documento:
//      «Bibliotecas en su distrito» (2–6).
//   2. data/maps/bibliotecas-por-distrito-barcelona.geojson
//      10 distritos en coropletas con la misma rampa y su propia clave
//      «Bibliotecas en distrito» (2–6), más el término municipal de referencia.
// Separa las capas en dos documentos: la leyenda de cada ficha describe
// exactamente lo que se ve al abrir el mapa y no hay claves paralelas.
//
// Fuente: Ajuntament de Barcelona — Opèndata (xarxa de biblioteques de la
// ciutat de Barcelona). Direcciones cruzadas con el inventario «Espais amb
// biblioteca o sala d'estudi i museístics». Límites: barcelona-boundaries.geojson.
'use strict';

const https = require('https');
const fs = require('fs');
const path = require('path');

const OUT_POINTS = path.join(__dirname, '..', '..', 'data', 'maps', 'bibliotecas-barcelona.geojson');
const OUT_DISTRICTS = path.join(__dirname, '..', '..', 'data', 'maps', 'bibliotecas-por-distrito-barcelona.geojson');
const BOUNDARIES = path.join(__dirname, '..', '..', 'data', 'maps', 'barcelona-boundaries.geojson');

// District population data (for density calculation, Barcelona 2024).
const DISTRICT_POP = {
  'Ciutat Vella': 103000,
  'Eixample': 266000,
  'Les Corts': 82000,
  'Sarrià-Sant Gervasi': 149000,
  'Sants-Montjuïc': 184000,
  'Horta-Guinardó': 164000,
  'Sant Martí': 237000,
  'Gràcia': 123000,
  'Sant Andreu': 151000,
  'Nou Barris': 165000,
};

// Sequential monochromatic ramp (light → dark) by number of libraries.
const CHORO_RAMP = ['#eff6ff', '#bfdbfe', '#60a5fa', '#2563eb', '#1e3a8a'];
function choroColor(value, min, max) {
  if (max <= min) return CHORO_RAMP[CHORO_RAMP.length - 1];
  const t = (value - min) / (max - min);
  const idx = Math.max(0, Math.min(CHORO_RAMP.length - 1, Math.round(t * (CHORO_RAMP.length - 1))));
  return CHORO_RAMP[idx];
}

function fetchJson(url) {
  return new Promise((resolve, reject) => {
    https.get(url, res => {
      if (res.statusCode === 301 || res.statusCode === 302) {
        return fetchJson(res.headers.location).then(resolve, reject);
      }
      res.setEncoding('utf8');
      let d = '';
      res.on('data', c => d += c);
      res.on('end', () => { try { resolve(JSON.parse(d)); } catch (e) { reject(e); } });
    }).on('error', reject);
  });
}

function extractStreetAddress(r) {
  const road = (r.addresses_road_name || '').trim();
  const num = r.addresses_start_street_number;
  if (road && num) return `${road}, ${num}`;
  if (road) return road;
  return '';
}

// Cleans the network's equipment name and fixes the known "J.V. Foix" entry.
function normalizeLibraryName(name) {
  const clean = String(name || 'Biblioteca')
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return clean.replace(/^Biblioteca Sarrià J\.?\s*V\.?\s*Foix$/i, 'Biblioteca Sarrià - J. V. Foix');
}

// Barcelona postal codes are 5 digits and start with 08. The inventory stores
// some without the leading zero and a couple are truncated, so normalize and
// drop the invalid ones.
function normalizeZip(zip) {
  const digits = String(zip == null ? '' : zip).replace(/\D/g, '');
  let code = '';
  if (digits.length === 4) code = '0' + digits;
  else if (digits.length === 5) code = digits;
  if (!/^08\d{3}$/.test(code) || code === '08000') return '';
  return code;
}

// Barcelona city bounding box (with margin) used to reject broken coordinates.
const BARCELONA_BBOX = { minLat: 41.2, maxLat: 41.6, minLon: 1.9, maxLon: 2.4 };

function insideBarcelona(lat, lon) {
  return !isNaN(lat) && !isNaN(lon)
    && lat >= BARCELONA_BBOX.minLat && lat <= BARCELONA_BBOX.maxLat
    && lon >= BARCELONA_BBOX.minLon && lon <= BARCELONA_BBOX.maxLon;
}

// Enriches a library with the closest address from the "biblioteques i museus"
// inventory (the network dataset has no street address). Only used when the
// nearest record is within 150 m so we never attach a wrong address.
function nearestAddressRecord(lon, lat, records) {
  let best = null, bestDist = Infinity;
  for (const r of records) {
    const rlon = parseFloat(r.geo_epgs_4326_lon);
    const rlat = parseFloat(r.geo_epgs_4326_lat);
    if (!insideBarcelona(rlat, rlon)) continue;
    const dx = (lon - rlon) * Math.cos((lat * Math.PI) / 180) * 111000;
    const dy = (lat - rlat) * 111000;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d < bestDist) { bestDist = d; best = r; }
  }
  return bestDist <= 150 ? best : null;
}

function computeBbox(features) {
  let bbox = [180, 90, -180, -90];
  const visit = (coords) => {
    if (!Array.isArray(coords)) return;
    if (typeof coords[0] === 'number') {
      const [x, y] = coords;
      if (x < bbox[0]) bbox[0] = x;
      if (y < bbox[1]) bbox[1] = y;
      if (x > bbox[2]) bbox[2] = x;
      if (y > bbox[3]) bbox[3] = y;
      return;
    }
    coords.forEach(visit);
  };
  features.forEach(f => visit(f.geometry && f.geometry.coordinates));
  const pad = 0.01;
  return [bbox[0] - pad, bbox[1] - pad, bbox[2] + pad, bbox[3] + pad];
}

async function build() {
  const resourceUrl = 'https://opendata-ajuntament.barcelona.cat/data/api/3/action/datastore_search';

  // 1. Authoritative public-library network of Barcelona (Biblioteques de
  // Barcelona). The generic "library or study room" inventory also contains
  // museums, associations, churches and clubs, so we use the official network.
  console.log('Fetching Biblioteques de Barcelona network from Opèndata...');
  const xarxaFields = 'Latitud,Longitud,Nom_Equipament,Titularitat,Nom_Districte,Nom_Barri,Tipus_Us';
  const xarxaUrl = `${resourceUrl}?resource_id=9dbd5010-970d-4308-89ec-4088a90ea9d8&limit=500&fields=${xarxaFields}`;
  const xarxa = await fetchJson(xarxaUrl);
  if (!xarxa.success) throw new Error('Libraries network API request failed');

  const byName = new Map();
  for (const r of xarxa.result.records) {
    if (r.Tipus_Us !== 'Biblioteques de Barcelona' || !r.Nom_Equipament) continue;
    if (!byName.has(r.Nom_Equipament)) byName.set(r.Nom_Equipament, r);
  }
  const records = [...byName.values()];
  console.log(`Fetched ${xarxa.result.records.length} rows -> ${records.length} libraries`);

  // 2. Address inventory (the network dataset has no street). Used only to
  // enrich popups by matching the closest record.
  const addrFields = 'addresses_road_name,addresses_start_street_number,addresses_district_name,addresses_neighborhood_name,addresses_zip_code,geo_epgs_4326_lat,geo_epgs_4326_lon,institution_name,name';
  const addrFilter = encodeURIComponent(JSON.stringify({ secondary_filters_name: 'Biblioteques' }));
  const addrUrl = `${resourceUrl}?resource_id=d4803f9b-5f01-48d5-aeef-4ebbd76c5fd7&filters=${addrFilter}&limit=300&fields=${addrFields}`;
  let addressRecords = [];
  try {
    const addr = await fetchJson(addrUrl);
    if (addr.success) addressRecords = addr.result.records;
  } catch (e) {
    console.warn('address inventory unavailable:', e.message);
  }

  // 3. Count libraries per district.
  const districtCounts = {};
  for (const r of records) {
    const d = (r.Nom_Districte || '').trim();
    districtCounts[d] = (districtCounts[d] || 0) + 1;
  }
  const countValues = Object.values(districtCounts);
  const minCount = Math.min(...countValues);
  const maxCount = Math.max(...countValues);
  console.log('Libraries per district:');
  for (const [d, c] of Object.entries(districtCounts).sort((a, b) => b[1] - a[1])) {
    console.log(`  ${d || '(sin distrito)'}: ${c}`);
  }

  // 4. Build the 41 library points (main document).
  const pointFeatures = [];
  const seenNames = new Set();

  for (const r of records) {
    const lat = parseFloat(r.Latitud);
    const lon = parseFloat(r.Longitud);
    if (!insideBarcelona(lat, lon)) {
      console.warn(`  skipped library outside Barcelona: ${r.Nom_Equipament}`);
      continue;
    }

    const displayName = normalizeLibraryName(r.Nom_Equipament);
    let uniqueName = displayName;
    let dup = 1;
    while (seenNames.has(uniqueName)) {
      dup++;
      uniqueName = `${displayName} (${dup})`;
    }
    seenNames.add(uniqueName);

    const district = (r.Nom_Districte || '').trim();
    const neighborhood = (r.Nom_Barri || '').trim();
    const holder = (r.Titularitat || '').trim();

    const addr = nearestAddressRecord(lon, lat, addressRecords) || {};
    const street = extractStreetAddress(addr);
    const zip = normalizeZip(addr.addresses_zip_code);

    const districtCount = districtCounts[district] || 0;
    const districtPop = DISTRICT_POP[district] || 150000;
    const density = districtCount > 0 ? (districtCount / (districtPop / 100000)).toFixed(1) : '0';
    const color = choroColor(districtCount, minCount, maxCount);

    const addressParts = [street, district ? `Dist. ${district}` : '', neighborhood].filter(Boolean).join(', ');
    const description = `Biblioteca pública ${displayName}${addressParts ? '. ' + addressParts : ''}${zip ? ' (' + zip + ')' : ''}. ${districtCount} bibliotecas de la red en ${district || 'Barcelona'}.`;

    pointFeatures.push({
      type: 'Feature',
      properties: {
        _manaName: uniqueName,
        name: displayName,
        _manaColor: color,
        _manaFillOpacity: 0.85,
        _manaWeight: 1.5,
        _manaBorderColor: '#ffffff',
        _manaGroupName: 'Bibliotecas de Barcelona',
        _manaGroupId: 1,
        _manaGeometryType: 'point',
        markerType: 'emoji_library',
        _manaMarkerType: 'emoji_library',
        _manaEmojiSize: 24,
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
        'Biblioteca': uniqueName,
        'Dirección': street || '—',
        'Distrito': district || '—',
        'Barrio': neighborhood || '—',
        'Código Postal': zip || '—',
        'Titularidad': holder || '—',
        'Bibliotecas en su distrito': districtCount,
        'Bibliotecas por 100k hab.': parseFloat(density),
        'Description': description,
        'Superficie': district || 'Barcelona',
        'Dato': `${districtCount} en ${district || 'Barcelona'}`,
      },
      geometry: {
        type: 'Point',
        coordinates: [Math.round(lon * 1000000) / 1000000, Math.round(lat * 1000000) / 1000000],
      },
    });
  }

  const pointsGeo = {
    type: 'FeatureCollection',
    features: pointFeatures,
    _libraryCount: pointFeatures.length,
  };
  pointsGeo._bbox = computeBbox(pointFeatures);

  // 5. Build the district choropleth document (10 districts + city boundary).
  if (!fs.existsSync(BOUNDARIES)) {
    throw new Error(`Boundaries not found: ${BOUNDARIES} (run scripts/tools/build-barcelona-boundaries.py)`);
  }
  const boundaries = JSON.parse(fs.readFileSync(BOUNDARIES, 'utf8'));
  const districtFeatures = (boundaries.features || []).map(f => JSON.parse(JSON.stringify(f)));

  for (const d of districtFeatures) {
    const p = d.properties;
    if (p._manaGroupName === 'Distritos de Barcelona') {
      const count = districtCounts[p.name] || 0;
      p['Bibliotecas en distrito'] = count;
      p['Dato'] = `${count} en ${p.name}`;
      p['Description'] = `Distrito de ${p.name} (Barcelona). ${count} biblioteca${count === 1 ? '' : 's'} pública${count === 1 ? '' : 's'}.`;
      p._manaColor = choroColor(count, minCount, maxCount);
      p._manaBorderColor = '#ffffff';
      p._manaFillOpacity = 0.55;
      p._manaWeight = 1.4;
    } else if (p._manaGroupName === 'Límite de Barcelona') {
      p.Description = `Término municipal de Barcelona, con ${pointFeatures.length} bibliotecas públicas de la red municipal.`;
      p.Dato = `${pointFeatures.length} bibliotecas en Barcelona`;
    }
  }

  const districtsGeo = {
    type: 'FeatureCollection',
    features: districtFeatures,
    _libraryCount: pointFeatures.length,
  };
  districtsGeo._bbox = computeBbox(districtFeatures);

  return { pointsGeo, districtsGeo, minCount, maxCount };
}

function validate(label, geo, expectedFeatures) {
  const hexOk = geo.features.every(f => /^#[0-9a-fA-F]{6}$/.test(f.properties._manaColor));
  const haloOk = geo.features.every(f => f.properties._manaLabelStyle && f.properties._manaLabelStyle.haloWidth >= 2);
  const validCoord = (coords) => {
    if (!Array.isArray(coords)) return true;
    if (typeof coords[0] === 'number') {
      const [x, y] = coords;
      return x >= -180 && x <= 180 && y >= -90 && y <= 90;
    }
    return coords.every(validCoord);
  };
  const coordsOk = geo.features.every(f => validCoord(f.geometry && f.geometry.coordinates));
  const uniqueNames = new Set(geo.features.map(f => f.properties._manaName));
  console.log(`${label}: features=${geo.features.length} hex=${hexOk} halo=${haloOk} coords=${coordsOk} uniqueNames=${uniqueNames.size === geo.features.length}`);
  if (geo.features.length !== expectedFeatures) throw new Error(`${label}: expected ${expectedFeatures} features, got ${geo.features.length}`);
  if (!hexOk || !haloOk || !coordsOk) throw new Error(`${label}: validation failed`);
  if (uniqueNames.size !== geo.features.length) throw new Error(`${label}: duplicate _manaName`);
  const text = JSON.stringify(geo);
  if (text.length > 1048576) throw new Error(`${label}: GeoJSON > 1 MiB`);
  console.log(`${label}: ${(text.length / 1024).toFixed(1)} KB`);
  return text;
}

async function main() {
  const { pointsGeo, districtsGeo, minCount, maxCount } = await build();
  console.log(`District choropleth range: ${minCount}–${maxCount}`);

  const pointsText = validate('bibliotecas-barcelona', pointsGeo, 41);
  const districtsText = validate('bibliotecas-por-distrito-barcelona', districtsGeo, 11);

  fs.writeFileSync(OUT_POINTS, pointsText + '\n');
  fs.writeFileSync(OUT_DISTRICTS, districtsText + '\n');
  console.log(`Wrote ${path.relative(process.cwd(), OUT_POINTS)}`);
  console.log(`Wrote ${path.relative(process.cwd(), OUT_DISTRICTS)}`);
}

main().catch(e => { console.error('Fatal:', e.message); process.exit(1); });
