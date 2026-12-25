// ── import-export.js ─ File import, export & drag-and-drop ──

// ── LAYER GROUP COUNTER ──

// ── DRAG & DROP ──
(function () {
  const mapWrap = document.getElementById('map-wrap');
  const overlay = document.getElementById('drop-overlay');
  let dragCounter = 0;

  mapWrap.addEventListener('dragenter', e => {
    e.preventDefault(); dragCounter++;
    overlay.classList.add('active');
  });
  mapWrap.addEventListener('dragleave', e => {
    dragCounter--;
    if (dragCounter <= 0) { dragCounter = 0; overlay.classList.remove('active'); }
  });
  mapWrap.addEventListener('dragover', e => {
    e.preventDefault(); e.dataTransfer.dropEffect = 'copy';
  });
  mapWrap.addEventListener('drop', async e => {
    e.preventDefault(); dragCounter = 0; overlay.classList.remove('active');
    const file = e.dataTransfer.files[0];
    if (!file) return;
    await processFile(file);
  });
})();

// ── IMPORT ──
function importTrigger(accept) {
  document.querySelectorAll('.drop-menu').forEach(x => x.classList.remove('open'));
  const inp = document.getElementById('file-import');
  inp.accept = accept; inp.value = ''; inp.click();
}

async function handleImport(e) {
  const file = e.target.files[0];
  if (!file) return;
  await processFile(file);
}

// ── Derive a clean layer name from a filename ──
function layerNameFromFile(filename) {
  return filename
    .replace(/\.[^/.]+$/, '')          // strip extension
    .replace(/[_\-]+/g, ' ')           // dashes/underscores → spaces
    .replace(/\b\w/g, c => c.toUpperCase()); // title-case
}

async function processFile(file) {
  const name = file.name.toLowerCase();
  const layerName = layerNameFromFile(file.name);
  try {
    if (name.endsWith('.csv') || name.endsWith('.tsv') || name.endsWith('.txt')) {
      const res = await importDataFromInput(await file.text(), { name: layerName, format: 'csv' });
      if (!res.ok) manaAlert(res.msg || t('import_error'), 'error');
      return;
    }
    if (name.endsWith('.geojson') || name.endsWith('.json')) {
      const geo = JSON.parse(await file.text());
      if (geo && Array.isArray(geo.features) && geo.features.length) {
        const groups = {};
        const ungrouped = [];
        geo.features.forEach(function(f) {
          var gn = f.properties && f.properties._manaGroupName;
          if (gn) { if (!groups[gn]) groups[gn] = []; groups[gn].push(f); }
          else { ungrouped.push(f); }
        });
        var keys = Object.keys(groups);
        keys.forEach(function(gn) { loadGeoJSON({ type:'FeatureCollection', features:groups[gn] }, gn); });
        if (ungrouped.length) loadGeoJSON({ type:'FeatureCollection', features:ungrouped }, layerName);
        return;
      }
      loadGeoJSON(geo, layerName);
      return;
    } else if (name.endsWith('.kml')) {
      loadGeoJSON(kmlToGeoJSON(new DOMParser().parseFromString(await file.text(), 'text/xml')), layerName);
    } else if (name.endsWith('.gpx')) {
      loadGeoJSON(gpxToGeoJSON(new DOMParser().parseFromString(await file.text(), 'text/xml')), layerName);
    } else if (name.endsWith('.kmz')) {
      const zip = await JSZip.loadAsync(await file.arrayBuffer());
      const kmlFile = Object.keys(zip.files).find(n => n.endsWith('.kml'));
      if (!kmlFile) throw new Error(t('import_no_kml'));
      loadGeoJSON(kmlToGeoJSON(new DOMParser().parseFromString(
        await zip.files[kmlFile].async('string'), 'text/xml'
      )), layerName);
    } else if (name.endsWith('.zip')) {
      const buf = await file.arrayBuffer();
      let geo;
      try { geo = await shp(buf); } catch (shpErr) {
        const zip = await JSZip.loadAsync(buf);
        const geoFile = Object.keys(zip.files).find(n => n.endsWith('.geojson') || n.endsWith('.json'));
        if (geoFile) { geo = JSON.parse(await zip.files[geoFile].async('string')); }
        else throw new Error(t('import_shapefile_error'));
      }
      // For shapefiles: use the shapefile's internal name if available, else the zip filename
      if (Array.isArray(geo)) {
        geo.forEach(g => {
          const shpName = (g.fileName) ? layerNameFromFile(g.fileName) : layerName;
          loadGeoJSON(g, shpName);
        });
      } else {
        loadGeoJSON(geo, layerName);
      }
    } else {
      manaAlert(t('import_format_error'), 'warning');
    }
  } catch (err) { manaAlert(t('import_error') + err.message, 'error'); }
}

// ── Build attribute popup HTML ──
function buildAttrPopup(properties, geomType) {
  if (!properties || Object.keys(properties).length === 0) {
    return '<div class="attr-popup"><p class="attr-empty">' + t('attr_no_attrs') + '</p></div>';
  }
  let html = '<div class="attr-popup"><table class="attr-table">';
  for (const [key, val] of Object.entries(properties)) {
    if (val === null || val === undefined || val === '') continue;
    // Skip internal/geometry fields
    if (key.startsWith('_') || key === 'bbox') continue;
    const safeKey = String(key).replace(/</g, '&lt;');
    let safeVal = String(val).replace(/</g, '&lt;');
    // Truncate very long values
    if (safeVal.length > 120) safeVal = safeVal.substring(0, 117) + '...';
    html += '<tr><td class="attr-key">' + safeKey + '</td><td class="attr-val">' + safeVal + '</td></tr>';
  }
  html += '</table></div>';
  return html;
}

function cloneFeatureProperties(properties) {
  if (!properties || typeof properties !== 'object') return {};
  return { ...properties };
}

function loadGeoJSON(geo, groupName) {
  if (!geo) return;
  if (geo.type === 'Feature') geo = { type: 'FeatureCollection', features: [geo] };
  if (!geo.features) { manaAlert(t('geojson_invalid'), 'error'); return; }
  const featureCount = geo.features.length;
  const useChunkedImport = featureCount > 1200;
  const batchSize = 250;
  const importColor = drawColor;

  // El color del grupo (punto de la leyenda/panel) debe salir de los datos
  // importados cuando los features ya traen su propia paleta; si no, todos los
  // mapas de la galería heredarían el color de dibujo actual (amarillo).
  let groupColor = importColor;
  if (Array.isArray(geo.features)) {
    for (const feature of geo.features) {
      const props = (feature && feature.properties) || {};
      const featureColor = props._manaColor || props.color;
      if (featureColor) { groupColor = String(featureColor); break; }
    }
  }

  // Assign a unique group ID for this imported layer
  const groupId = ++_manaGroupCounter;
  const gName = groupName || geo.fileName || t('geom_imported_layer');
  // Register group in metadata registry
  registerGroupMeta(groupId, gName, groupColor);
  if (geo.features && geo.features.length && geo.features[0].properties && geo.features[0].properties._manaLabelStyle && _manaGroupMeta[groupId]) {
    _manaGroupMeta[groupId].labelStyle = _normalizeLabelStyle(geo.features[0].properties._manaLabelStyle);
  }

  const layer = L.geoJSON(null, {
    style: (f) => {
      const p = (f && f.properties) || {};
      const rawColor = (p._manaColor || p.color) ? String(p._manaColor || p.color) : importColor;
      const geomType = f && f.geometry && f.geometry.type;
      const isLine = geomType === 'LineString' || geomType === 'MultiLineString';
      const c = isLine ? manaReadableLineColor(rawColor) : manaReadableColor(rawColor);
      // En líneas el trazo ES el dato: usar _manaColor, no el borde blanco de
      // los polígonos (si no, los mapas de cables/rios se pintan invisibles).
      const border = isLine ? c : manaReadableColor(p._manaBorderColor ? String(p._manaBorderColor) : c);
      const weight = (typeof p._manaWeight === 'number') ? p._manaWeight : 2;
      const fillOpacity = (typeof p._manaFillOpacity === 'number') ? p._manaFillOpacity : .8;
      return { color: border, weight: weight, fillColor: c, fillOpacity: isLine ? 0 : fillOpacity, bubblingMouseEvents: true };
    },
    pointToLayer: (f, ll) => {
      const fpProps = f.properties || {};
      const toponymApi = (typeof window !== 'undefined') ? window.ManaToponyms : null;
      const lang = (typeof LANG !== 'undefined') ? LANG : null;
      const resolved = (toponymApi && typeof toponymApi.featureLabel === 'function')
        ? toponymApi.featureLabel(fpProps, lang, { abbreviate: false })
        : '';
      const n = resolved || fpProps._manaName || fpProps['País'] || fpProps.name || fpProps.Name || fpProps.NAME || t('geom_imported');
      const importedColor = (f.properties && (f.properties._manaColor || f.properties.color)) ? String(f.properties._manaColor || f.properties.color) : importColor;
      const importedMarkerType = (f.properties && (f.properties._manaMarkerType || f.properties.markerType)) ? String(f.properties._manaMarkerType || f.properties.markerType) : markerType;
      const emojiSize = importedMarkerType.indexOf('emoji_') === 0 && f.properties
        ? (f.properties._manaEmojiSize || _emojiSizeFromArea(_parseArea(f.properties.Area)))
        : null;
      const icon = makeMarkerIcon(manaReadableColor(importedColor), importedMarkerType, emojiSize);
      const m = L.marker(ll, { icon, bubblingMouseEvents: true });
      m._manaName = n; m._manaColor = importedColor;
      m._manaMarkerType = importedMarkerType;
      if (emojiSize) m._manaEmojiSize = emojiSize;
      m._manaGroupId = groupId;
      m._manaGroupName = gName;
      m._manaProperties = cloneFeatureProperties(f.properties);
      m.bindPopup(() => buildAttrPopup(f.properties, 'Point'), { maxWidth: 360, className: 'attr-popup-wrapper' });
      return m;
    },
    onEachFeature: (f, l) => {
      l._manaGroupId = groupId;
      l._manaGroupName = gName;
      l._manaProperties = cloneFeatureProperties(f.properties);
      if (!(l instanceof L.Marker)) {
        const fp = f.properties || {};
        const fc = (fp._manaColor || fp.color) ? String(fp._manaColor || fp.color) : importColor;
        l._manaColor = fc;
        const toponymApi = (typeof window !== 'undefined') ? window.ManaToponyms : null;
        const lang = (typeof LANG !== 'undefined') ? LANG : null;
        const geomType = f.geometry && f.geometry.type;
        const isLine = /^Multi?LineString$/.test(geomType || '');
        const resolved = (toponymApi && typeof toponymApi.featureLabel === 'function')
          ? toponymApi.featureLabel(fp, lang, { line: isLine, abbreviate: false })
          : '';
        const n = resolved || fp._manaName || fp['País'] || fp.name || fp.Name || fp.NAME || '';
        if (n) l._manaName = n;
        l.bindPopup(() => buildAttrPopup(f.properties, f.geometry && f.geometry.type), { maxWidth: 360, className: 'attr-popup-wrapper' });
      }
    }
  });

  const finalizeImport = () => {
    // Add to map and register each layer in group meta
    layer.eachLayer(l => {
      drawnItems.addLayer(l);
      addLayerToGroupMeta(groupId, l);
    });

    const bounds = layer.getBounds();
    if (bounds.isValid()) map.fitBounds(bounds, { padding: [24, 24], maxZoom: 14 });
    refreshLabelsForLayer(groupId);
    stats();
    if (typeof refreshGlobeLayers === 'function') refreshGlobeLayers();
    if (typeof saveState === 'function') saveState();
    return layer;
  };

  if (!useChunkedImport) {
    layer.addData(geo);
    return Promise.resolve(finalizeImport());
  }

  manaAlert(t('importing_large_file'), 'info');
  return new Promise(resolve => {
    let idx = 0;
    const addChunk = () => {
      const end = Math.min(idx + batchSize, featureCount);
      for (; idx < end; idx++) layer.addData(geo.features[idx]);
      if (idx < featureCount) {
        requestAnimationFrame(addChunk);
      } else {
        resolve(finalizeImport());
      }
    };
    addChunk();
  });
}

// ═══════════════════════════════════════════════════════════════════════
// AI-10: PASTE DATA → MAP (CSV with lat/lng, GeoJSON or URL)
// Reused by the file picker (processFile), the chat (toolActions.import_data)
// and the paste-data modal. Returns explained errors instead of failing raw.
// ═══════════════════════════════════════════════════════════════════════
function _importT(key, params) {
  if (typeof t === 'function') return t(key, params);
  return key;
}

function _importError(code, params) {
  const err = new Error(_importT(code, params));
  err.code = code;
  err.params = params || null;
  return err;
}

function _stripBOM(text) {
  return String(text == null ? '' : text).replace(/^\uFEFF/, '');
}

function _normalizeCsvHeader(value) {
  return String(value == null ? '' : value)
    .trim()
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '');
}

function _detectCsvDelimiter(firstLine) {
  const candidates = [',', ';', '\t', '|'];
  let best = null, bestCount = 0;
  candidates.forEach(function (delim) {
    let count = 0, inQuotes = false;
    for (let i = 0; i < firstLine.length; i++) {
      const ch = firstLine[i];
      if (ch === '"') { inQuotes = !inQuotes; continue; }
      if (!inQuotes && ch === delim) count++;
    }
    if (count > bestCount) { bestCount = count; best = delim; }
  });
  return bestCount > 0 ? best : null;
}

function _splitCsvRows(text, delimiter) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  const src = String(text || '');
  const pushRow = function () {
    row.push(field);
    field = '';
    if (row.some(function (cell) { return String(cell).trim() !== ''; })) rows.push(row);
    row = [];
  };
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      pushRow();
    } else {
      field += ch;
    }
  }
  if (field !== '' || row.length) pushRow();
  return rows.map(function (cells) {
    return cells.map(function (cell) { return String(cell == null ? '' : cell).trim(); });
  });
}

const _CSV_LAT_ALIASES = ['lat', 'latitude', 'latitud', 'latdeg', 'latdd', 'y'];
const _CSV_LNG_ALIASES = ['lng', 'lon', 'long', 'longitude', 'longitud', 'lngdeg', 'londeg', 'longituddeg', 'x'];
const _CSV_NAME_ALIASES = ['name', 'nombre', 'title', 'titulo', 'label', 'etiqueta', 'place', 'lugar', 'city', 'ciudad'];

function _matchCsvColumn(headers, aliases, regex) {
  const normalized = headers.map(_normalizeCsvHeader);
  for (let i = 0; i < normalized.length; i++) {
    if (aliases.indexOf(normalized[i]) !== -1) return i;
  }
  if (regex) {
    for (let i = 0; i < normalized.length; i++) {
      if (regex.test(normalized[i])) return i;
    }
  }
  return -1;
}

function _parseCsvNumber(value) {
  const raw = String(value == null ? '' : value).trim();
  if (!raw) return null;
  const normalized = /^-?\d+,\d+$/.test(raw) ? raw.replace(',', '.') : raw;
  const num = Number(normalized);
  return isFinite(num) ? num : null;
}

function parseCSVToGeoJSON(text) {
  const raw = _stripBOM(text).trim();
  if (!raw) throw _importError('import_paste_empty');
  const firstLine = raw.split(/\r?\n/).find(function (line) { return line.trim() !== ''; }) || '';
  const delimiter = _detectCsvDelimiter(firstLine);
  if (!delimiter) throw _importError('import_csv_no_delimiter');
  const rows = _splitCsvRows(raw, delimiter);
  if (rows.length < 2) throw _importError('import_csv_no_rows');

  const rawHeaders = rows[0].map(function (h, i) { return String(h || '').trim() || ('col' + (i + 1)); });
  const used = {};
  const headers = rawHeaders.map(function (h) {
    let key = h;
    if (used[key]) {
      let n = used[key] + 1;
      while (used[key + '_' + n]) n++;
      used[key] = n;
      key = key + '_' + n;
    } else {
      used[key] = 1;
    }
    return key;
  });

  let latCol = _matchCsvColumn(headers, _CSV_LAT_ALIASES, /^(?:lat|latitude|latitud)(?:deg|dd|wgs84)?$/);
  let lngCol = _matchCsvColumn(headers, _CSV_LNG_ALIASES, /^(?:lng|lon|long|longitude|longitud)(?:deg|dd|wgs84)?$/);
  if (latCol === -1 || lngCol === -1) throw _importError('import_csv_missing_coords');
  if (latCol === lngCol) throw _importError('import_csv_missing_coords');
  const nameCol = _matchCsvColumn(headers, _CSV_NAME_ALIASES, null);

  const features = [];
  for (let r = 1; r < rows.length; r++) {
    const cells = rows[r];
    if (!cells || !cells.some(function (c) { return c !== ''; })) continue;
    const rowNumber = r + 1;
    const latRaw = cells[latCol];
    const lngRaw = cells[lngCol];
    if ((latRaw == null || latRaw === '') && (lngRaw == null || lngRaw === '')) {
      continue; // empty trailing row
    }
    const lat = _parseCsvNumber(latRaw);
    if (lat == null) throw _importError('import_csv_bad_coord', { row: rowNumber, value: latRaw || '' });
    const lng = _parseCsvNumber(lngRaw);
    if (lng == null) throw _importError('import_csv_bad_coord', { row: rowNumber, value: lngRaw || '' });
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      throw _importError('import_csv_out_of_range', { row: rowNumber, lat: lat, lng: lng });
    }
    const props = {};
    headers.forEach(function (key, i) {
      props[key] = cells[i] == null ? '' : cells[i];
    });
    const label = (nameCol >= 0 && props[headers[nameCol]]) || _importT('import_csv_row_default', { n: features.length + 1 });
    props._manaName = String(label);
    features.push({
      type: 'Feature',
      properties: props,
      geometry: { type: 'Point', coordinates: [lng, lat] },
    });
  }
  if (!features.length) throw _importError('import_csv_no_rows');
  return { type: 'FeatureCollection', features: features };
}

function _validGeoCoords(coords) {
  if (!Array.isArray(coords)) return false;
  if (coords.length && typeof coords[0] === 'number') {
    const lng = Number(coords[0]);
    const lat = Number(coords[1]);
    return isFinite(lng) && isFinite(lat) && lng >= -180 && lng <= 180 && lat >= -90 && lat <= 90;
  }
  return coords.every(_validGeoCoords);
}

const _GEO_GEOM_TYPES = /^(?:Point|MultiPoint|LineString|MultiLineString|Polygon|MultiPolygon|GeometryCollection)$/;

function _validateGeoGeometry(geometry) {
  if (!geometry || typeof geometry !== 'object') return false;
  if (!_GEO_GEOM_TYPES.test(String(geometry.type || ''))) return false;
  if (geometry.type === 'GeometryCollection') {
    return Array.isArray(geometry.geometries) && geometry.geometries.every(_validateGeoGeometry);
  }
  if (!_validGeoCoords(geometry.coordinates)) throw _importError('import_geojson_bad_coords');
  return true;
}

function _geoNameValue(props) {
  if (!props || typeof props !== 'object') return '';
  if (props._manaName != null && String(props._manaName).trim() !== '') return String(props._manaName);
  const keys = Object.keys(props);
  for (let i = 0; i < keys.length; i++) {
    const norm = _normalizeCsvHeader(keys[i]);
    if (_CSV_NAME_ALIASES.indexOf(norm) !== -1 || norm === 'pais' || norm === 'country') {
      const v = props[keys[i]];
      if (v != null && String(v).trim() !== '') return String(v);
    }
  }
  return '';
}

function normalizeGeoJSONData(geo) {
  if (!geo || typeof geo !== 'object' || Array.isArray(geo)) throw _importError('geojson_invalid');
  let collection;
  if (geo.type === 'Feature') {
    collection = { type: 'FeatureCollection', features: [geo] };
  } else if (geo.type === 'FeatureCollection') {
    collection = geo;
  } else if (_GEO_GEOM_TYPES.test(String(geo.type || ''))) {
    collection = { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: geo }] };
  } else {
    throw _importError('geojson_invalid');
  }
  if (!Array.isArray(collection.features) || !collection.features.length) {
    throw _importError('import_geojson_no_features');
  }
  const features = [];
  collection.features.forEach(function (feature, index) {
    if (!feature || feature.type !== 'Feature') return;
    if (!feature.geometry) return;
    if (!_validateGeoGeometry(feature.geometry)) return;
    const props = (feature.properties && typeof feature.properties === 'object' && !Array.isArray(feature.properties))
      ? Object.assign({}, feature.properties)
      : {};
    const geoLabel = _geoNameValue(props);
    if (geoLabel) {
      if (!props._manaName) props._manaName = geoLabel;
    } else if (!props._manaName) {
      props._manaName = _importT('import_csv_row_default', { n: features.length + 1 });
    }
    features.push({ type: 'Feature', properties: props, geometry: feature.geometry });
  });
  if (!features.length) throw _importError('import_geojson_no_features');
  return { type: 'FeatureCollection', features: features };
}

function parseGeoJSONData(text) {
  let geo;
  try {
    geo = JSON.parse(_stripBOM(text));
  } catch (e) {
    throw _importError('import_geojson_invalid_json');
  }
  return normalizeGeoJSONData(geo);
}

function _detectImportFormat(text, hint) {
  const h = String(hint || '').trim().toLowerCase();
  if (h === 'csv' || h === 'tsv') return 'csv';
  if (h === 'geojson' || h === 'json' || h === 'geo+json') return 'geojson';
  const raw = _stripBOM(text).trim();
  if (/^[\[{]/.test(raw)) return 'geojson';
  return 'csv';
}

function parseImportText(text, opts) {
  const raw = _stripBOM(text).trim();
  if (!raw) throw _importError('import_paste_empty');
  const format = _detectImportFormat(raw, opts && opts.format);
  if (format === 'geojson') return { geo: parseGeoJSONData(raw), format: 'geojson' };
  return { geo: parseCSVToGeoJSON(raw), format: 'csv' };
}

// True when a pasted/typed blob is clearly CSV-like or GeoJSON, so the chat can
// import it locally without an API key (and without geocoding it as a place).
function looksLikeImportData(text) {
  const raw = _stripBOM(text).trim();
  if (!raw) return false;
  if (/^[\[{]/.test(raw)) return true;
  if (/^https?:\/\/\S+$/i.test(raw)) return true;
  // URL preceded by nothing else or an import verb is handled by the caller.
  const lines = raw.split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
  if (lines.length < 2) return false;
  const delimiter = _detectCsvDelimiter(lines[0]);
  if (!delimiter) return false;
  const rows = lines.slice(0, 3).map(function (line) {
    return _splitCsvRows(line, delimiter)[0] || [];
  });
  const width = rows[0].length;
  if (width < 2) return false;
  // A CSV table keeps a consistent column count; free text does not.
  if (!rows.every(function (row) { return row.length === width; })) return false;
  const headerCells = rows[0];
  const hasLat = _matchCsvColumn(headerCells, _CSV_LAT_ALIASES, /^(?:lat|latitude|latitud)(?:deg|dd|wgs84)?$/) !== -1;
  const hasLng = _matchCsvColumn(headerCells, _CSV_LNG_ALIASES, /^(?:lng|lon|long|longitude|longitud)(?:deg|dd|wgs84)?$/) !== -1;
  if (hasLat && hasLng) return true;
  // A real table missing lat/lng should still get the explained format error
  // (instead of being geocoded); require ≥2 lines with the same delimiter count.
  return rows.every(function (row) { return row.length >= 2; });
}

function _formatFromUrl(url) {
  try {
    const pathname = new URL(url, (typeof location !== 'undefined' ? location.href : 'https://example.invalid/')).pathname.toLowerCase();
    if (/\.csv$/.test(pathname) || /\.tsv$/.test(pathname)) return 'csv';
    if (/\.geojson$/.test(pathname) || /\.json$/.test(pathname)) return 'geojson';
  } catch (e) {}
  return undefined;
}

function _layerNameFromUrl(url) {
  let base = 'datos';
  try {
    const pathname = new URL(url, (typeof location !== 'undefined' ? location.href : 'https://example.invalid/')).pathname;
    const last = pathname.split('/').filter(Boolean).pop() || '';
    if (last) {
      try { base = decodeURIComponent(last); } catch (e) { base = last; }
    }
  } catch (e) {}
  return layerNameFromFile(base);
}

async function _commitImportedGeo(geo, format, opts) {
  if (typeof loadGeoJSON !== 'function') {
    return { ok: false, error: 'unavailable', msg: _importT('export_unavailable') };
  }
  const layerName = (opts && opts.name) || _importT('import_pasted_layer');
  let layer = null;
  try {
    layer = await loadGeoJSON(geo, layerName);
  } catch (err) {
    return { ok: false, error: 'failed', msg: (err && err.message) || _importT('geojson_invalid') };
  }
  if (!layer) return { ok: false, error: 'failed', msg: _importT('geojson_invalid') };
  return { ok: true, count: geo.features.length, format: format, layerName: layerName, layer: layer };
}

async function importDataFromText(text, opts) {
  opts = opts || {};
  const raw = _stripBOM(text).trim();
  if (!raw) return { ok: false, error: 'empty', msg: _importT('import_paste_empty') };
  if (/^https?:\/\/\S+$/i.test(raw)) return importDataFromURL(raw, opts);
  if (/^[a-z][a-z0-9+.-]*:\/\/\S+$/i.test(raw)) return importDataFromURL(raw, opts);
  try {
    const parsed = parseImportText(raw, opts);
    return await _commitImportedGeo(parsed.geo, parsed.format, opts);
  } catch (err) {
    return {
      ok: false,
      error: (err && err.code) || 'format',
      msg: (err && err.message) || _importT('import_error'),
    };
  }
}

async function importDataFromURL(url, opts) {
  opts = opts || {};
  const raw = String(url == null ? '' : url).trim();
  if (!/^https?:\/\/[^\s]+$/i.test(raw)) {
    return { ok: false, error: 'url', msg: _importT('import_url_invalid') };
  }
  let resp;
  try {
    resp = await fetch(raw, { credentials: 'omit' });
  } catch (e) {
    return { ok: false, error: 'network', msg: _importT('import_url_unreachable') };
  }
  if (!resp || !resp.ok) {
    return { ok: false, error: 'http', msg: _importT('import_url_error', { status: resp ? resp.status : 0, url: raw }) };
  }
  let text;
  try {
    text = await resp.text();
  } catch (e) {
    return { ok: false, error: 'network', msg: _importT('import_url_unreachable') };
  }
  let contentType = '';
  try { contentType = String((resp.headers && resp.headers.get && resp.headers.get('content-type')) || '').toLowerCase(); } catch (e) {}
  let format = opts.format || _formatFromUrl(raw);
  if (!format) {
    if (contentType.indexOf('csv') !== -1) format = 'csv';
    else if (contentType.indexOf('json') !== -1) format = 'geojson';
  }
  const layerName = opts.name || _layerNameFromUrl(raw);
  return importDataFromText(text, Object.assign({}, opts, { name: layerName, format: format }));
}

async function importDataFromInput(input, opts) {
  opts = opts || {};
  const raw = _stripBOM(input).trim();
  if (!raw) return { ok: false, error: 'empty', msg: _importT('import_paste_empty') };
  if (/^https?:\/\/\S+$/i.test(raw)) return importDataFromURL(raw, opts);
  if (/^[a-z][a-z0-9+.-]*:\/\/\S+$/i.test(raw)) return importDataFromURL(raw, opts);
  return importDataFromText(raw, opts);
}

// ── KML PARSER ──
function kmlToGeoJSON(xmlDoc) {
  const features = [];
  function readExtendedData(pm, props) {
    pm.querySelectorAll('ExtendedData Data').forEach(d => {
      const key = d.getAttribute('name');
      if (!key) return;
      const val = d.querySelector('value')?.textContent ?? '';
      props[key] = val;
    });
    pm.querySelectorAll('ExtendedData SchemaData SimpleData').forEach(d => {
      const key = d.getAttribute('name');
      if (!key) return;
      props[key] = d.textContent ?? '';
    });
  }
  xmlDoc.querySelectorAll('Placemark').forEach(pm => {
    const name = pm.querySelector('name')?.textContent || '';
    const props = { name };
    readExtendedData(pm, props);

    const pt = pm.querySelector('Point coordinates');
    if (pt) {
      const [lng, lat] = pt.textContent.trim().split(',').map(Number);
      features.push({ type: 'Feature', properties: props, geometry: { type: 'Point', coordinates: [lng, lat] } });
      return;
    }
    const ls = pm.querySelector('LineString coordinates');
    if (ls) {
      const coords = ls.textContent.trim().split(/\s+/).map(c => {
        const [lng, lat] = c.split(',').map(Number); return [lng, lat];
      });
      features.push({ type: 'Feature', properties: props, geometry: { type: 'LineString', coordinates: coords } });
      return;
    }
    const pg = pm.querySelector('Polygon outerBoundaryIs LinearRing coordinates');
    if (pg) {
      const coords = pg.textContent.trim().split(/\s+/).map(c => {
        const [lng, lat] = c.split(',').map(Number); return [lng, lat];
      });
      features.push({ type: 'Feature', properties: props, geometry: { type: 'Polygon', coordinates: [coords] } });
    }
  });
  return { type: 'FeatureCollection', features };
}

// ── GPX PARSER ──
function gpxToGeoJSON(xmlDoc) {
  const features = [];
  const text = (el, sel) => { const n = el.querySelector(sel); return n ? (n.textContent || '').trim() : ''; };
  const latLng = (el) => {
    const lat = parseFloat(el.getAttribute('lat'));
    const lon = parseFloat(el.getAttribute('lon'));
    return (isFinite(lat) && isFinite(lon)) ? [lon, lat] : null;
  };
  const propsFor = (el) => {
    const props = {};
    const name = text(el, 'name');
    if (name) props.name = name;
    const desc = text(el, 'desc');
    if (desc) props.Description = desc;
    const time = text(el, 'time');
    if (time) props.time = time;
    return props;
  };

  xmlDoc.querySelectorAll('wpt').forEach(wpt => {
    const coords = latLng(wpt);
    if (coords) features.push({ type: 'Feature', properties: propsFor(wpt), geometry: { type: 'Point', coordinates: coords } });
  });

  xmlDoc.querySelectorAll('rte').forEach(rte => {
    const coords = Array.from(rte.querySelectorAll('rtept')).map(latLng).filter(Boolean);
    if (coords.length >= 2) features.push({ type: 'Feature', properties: propsFor(rte), geometry: { type: 'LineString', coordinates: coords } });
  });

  xmlDoc.querySelectorAll('trk').forEach(trk => {
    const props = propsFor(trk);
    const segments = Array.from(trk.querySelectorAll('trkseg')).map(seg =>
      Array.from(seg.querySelectorAll('trkpt')).map(latLng).filter(Boolean)
    ).filter(seg => seg.length >= 2);
    if (segments.length === 1) {
      features.push({ type: 'Feature', properties: props, geometry: { type: 'LineString', coordinates: segments[0] } });
    } else if (segments.length > 1) {
      features.push({ type: 'Feature', properties: props, geometry: { type: 'MultiLineString', coordinates: segments } });
    }
  });

  return { type: 'FeatureCollection', features };
}

// ── EXPORT ──
function hexToKmlColor(hex, alpha) {
  alpha = alpha || "ff";
  var r = hex.slice(1, 3), g = hex.slice(3, 5), b = hex.slice(5, 7);
  return alpha + b + g + r;
}

function exportAs(fmt) {
  document.querySelectorAll(".drop-menu").forEach(function(x) { x.classList.remove("open"); });
  var geo = getEnrichedGeoJSON();
  if (!geo.features.length) {
    manaAlert(t('export_no_elements'), "warning");
    return { ok: false, reason: "empty", format: fmt, count: 0, msg: t('export_no_elements') };
  }
  var prefix = (typeof getProjectName === "function") ? getProjectName() : "mana-maps";
  var count = geo.features.length;
  if (fmt === "geojson") {
    // Strip internal _-prefixed keys from properties for clean GeoJSON export
    var cleanGeo = JSON.parse(JSON.stringify(geo));
    cleanGeo.features.forEach(function(f) {
      var p = f.properties || {};
      Object.keys(p).forEach(function(k) { if (k.charAt(0) === "_") delete p[k]; });
    });
    dl(JSON.stringify(cleanGeo, null, 2), prefix + ".geojson", "application/json");
    return { ok: true, format: fmt, count: count, filename: prefix + ".geojson" };
  }
  if (fmt === "csv") {
    exportCSV(geo, prefix);
    return { ok: true, format: fmt, count: count, filename: prefix + ".csv" };
  }
  if (fmt === "kml") {
    exportKMZ(geo, prefix);
    return { ok: true, format: fmt, count: count, filename: prefix + ".kmz" };
  }
  if (fmt === "shapefile") {
    exportShapefile(geo, prefix);
    return { ok: true, format: fmt, count: count, filename: prefix + ".zip" };
  }
  return { ok: false, reason: "format", format: fmt, count: count, msg: t('export_unavailable') };
}

function dl(content, filename, mime, isBlob) {
  var blob = isBlob ? content : new Blob([content], { type: mime });
  var a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = filename; a.click();
  setTimeout(function() { URL.revokeObjectURL(a.href); }, 5000);
}

// ===================== CSV =====================
function _csvCentroid(geometry) {
  if (!geometry || !geometry.coordinates) return [null, null];
  if (geometry.type === "Point") {
    return [geometry.coordinates[0], geometry.coordinates[1]];
  }
  var points = [];
  (function walk(coords) {
    if (!Array.isArray(coords)) return;
    if (typeof coords[0] === "number" && typeof coords[1] === "number") {
      points.push(coords);
      return;
    }
    coords.forEach(walk);
  })(geometry.coordinates);
  if (!points.length) return [null, null];
  var lng = 0, lat = 0;
  points.forEach(function(p) { lng += p[0]; lat += p[1]; });
  return [lng / points.length, lat / points.length];
}

function exportCSV(geo, prefix) {
  prefix = prefix || "mana-maps";
  var allKeys = {};
  geo.features.forEach(function(f) {
    var p = f.properties || {};
    Object.keys(p).forEach(function(k) { if (k !== "color" && k !== "geometry" && k.charAt(0) !== "_") allKeys[k] = true; });
  });
  var keys = Object.keys(allKeys);
  var header = ["id", "type", "latitude", "longitude"].concat(keys).concat(["geometry"]);
  var rows = [header.map(function(h) { return '"' + h + '"'; }).join(",")];
  geo.features.forEach(function(f, i) {
    var g = f.geometry, p = f.properties || {};
    var center = _csvCentroid(g);
    var lat = center[1] == null ? "" : center[1];
    var lng = center[0] == null ? "" : center[0];
    var geometryJson = "";
    try { geometryJson = g ? JSON.stringify(g) : ""; } catch (e) { geometryJson = ""; }
    var row = [i + 1, g ? g.type : "", lat, lng];
    keys.forEach(function(k) {
      var v = p[k]; if (v === null || v === undefined) v = "";
      row.push(v);
    });
    row.push(geometryJson);
    rows.push(row.map(function(v) { return '"' + String(v).replace(/"/g, '""') + '"'; }).join(","));
  });
  dl(rows.join("\n"), prefix + ".csv", "text/csv");
}

// ===================== KML / KMZ =====================
function _coordsToKml(coords) {
  return coords.map(function(p) { return p[0] + "," + p[1] + ",0"; }).join(" ");
}

function _geomToKml(g) {
  if (!g) return "";
  switch (g.type) {
    case "Point":
      return "<Point><coordinates>" + g.coordinates[0] + "," + g.coordinates[1] + ",0</coordinates></Point>";
    case "MultiPoint":
      return "<MultiGeometry>" + g.coordinates.map(function(c) {
        return "<Point><coordinates>" + c[0] + "," + c[1] + ",0</coordinates></Point>";
      }).join("") + "</MultiGeometry>";
    case "LineString":
      return "<LineString><coordinates>" + _coordsToKml(g.coordinates) + "</coordinates></LineString>";
    case "MultiLineString":
      return "<MultiGeometry>" + g.coordinates.map(function(line) {
        return "<LineString><coordinates>" + _coordsToKml(line) + "</coordinates></LineString>";
      }).join("") + "</MultiGeometry>";
    case "Polygon":
      var outer = "<outerBoundaryIs><LinearRing><coordinates>" + _coordsToKml(g.coordinates[0]) + "</coordinates></LinearRing></outerBoundaryIs>";
      var inner = g.coordinates.slice(1).map(function(ring) {
        return "<innerBoundaryIs><LinearRing><coordinates>" + _coordsToKml(ring) + "</coordinates></LinearRing></innerBoundaryIs>";
      }).join("");
      return "<Polygon>" + outer + inner + "</Polygon>";
    case "MultiPolygon":
      return "<MultiGeometry>" + g.coordinates.map(function(poly) {
        var o = "<outerBoundaryIs><LinearRing><coordinates>" + _coordsToKml(poly[0]) + "</coordinates></LinearRing></outerBoundaryIs>";
        var inn = poly.slice(1).map(function(ring) {
          return "<innerBoundaryIs><LinearRing><coordinates>" + _coordsToKml(ring) + "</coordinates></LinearRing></innerBoundaryIs>";
        }).join("");
        return "<Polygon>" + o + inn + "</Polygon>";
      }).join("") + "</MultiGeometry>";
    default: return "";
  }
}

function geoToKML(geo) {
  var iconAssets = {};

  function _mkSvgForKmz(type, color) {
    var safeColor = /^#[0-9a-fA-F]{6}$/.test(color || "") ? color : "#0ea5e9";
    var def = (typeof _mkFind === "function") ? _mkFind(type) : null;
    var safeType = def ? type : "pin";
    var shapeType = safeType;
    var isShape = !!(def && def.shape);

    if (isShape) {
      switch (shapeType) {
        case "pin":
          return '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="32" viewBox="0 0 24 32"><path d="M12 0C7.13 0 3 4.13 3 9c0 7.25 9 23 9 23s9-15.75 9-23c0-4.87-4.13-9-9-9z" fill="' + safeColor + '" stroke="white" stroke-width="1.5"/><circle cx="12" cy="9" r="3.5" fill="white"/></svg>';
        case "circle":
          return '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="' + safeColor + '" stroke="white" stroke-width="2"/></svg>';
        case "square":
          return '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="3" fill="' + safeColor + '" stroke="white" stroke-width="2"/></svg>';
        case "diamond":
          return '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="2" transform="rotate(45 12 12)" fill="' + safeColor + '" stroke="white" stroke-width="2"/></svg>';
        case "triangle":
          return '<svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" viewBox="0 0 24 24"><polygon points="12,3 22,21 2,21" fill="' + safeColor + '" stroke="white" stroke-width="1.5"/></svg>';
        case "star":
          return '<svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" viewBox="0 0 24 24"><polygon points="12,2 15,9 22,9 17,14 19,21 12,17 5,21 7,14 2,9 9,9" fill="' + safeColor + '" stroke="white" stroke-width="1.2"/></svg>';
        case "hexagon":
          return '<svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" viewBox="0 0 24 24"><polygon points="12,2 21,7 21,17 12,22 3,17 3,7" fill="' + safeColor + '" stroke="white" stroke-width="1.5"/></svg>';
        case "cross":
          return '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M9 2h6v7h7v6h-7v7H9v-7H2V9h7z" fill="' + safeColor + '" stroke="white" stroke-width="1.2"/></svg>';
        case "drop":
          return '<svg xmlns="http://www.w3.org/2000/svg" width="22" height="28" viewBox="0 0 22 28"><path d="M11 0C11 0 0 12 0 18a11 11 0 0022 0C22 12 11 0 11 0z" fill="' + safeColor + '" stroke="white" stroke-width="1.5"/></svg>';
        case "flag":
          return '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="28" viewBox="0 0 24 28"><line x1="4" y1="2" x2="4" y2="27" stroke="white" stroke-width="3" stroke-linecap="round"/><line x1="4" y1="2" x2="4" y2="27" stroke="' + safeColor + '" stroke-width="1.5" stroke-linecap="round"/><path d="M4 3L20 7L4 14Z" fill="' + safeColor + '" stroke="white" stroke-width="1.2"/></svg>';
        case "bolt":
          return '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="26" viewBox="0 0 24 26"><polygon points="13,1 4,15 11,15 9,25 20,10 13,10" fill="' + safeColor + '" stroke="white" stroke-width="1.3"/></svg>';
        case "heart":
          return '<svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" viewBox="0 0 24 24"><path d="M12 21C12 21 3 14 3 8.5A4.5 4.5 0 017.5 4c1.74 0 3.41 1 4.5 2.09C13.09 5 14.76 4 16.5 4A4.5 4.5 0 0121 8.5C21 14 12 21 12 21z" fill="' + safeColor + '" stroke="white" stroke-width="1.3"/></svg>';
        default:
          return _mkSvgForKmz("pin", safeColor);
      }
    }

    var path = (def && def.p) ? def.p : "";
    if (!path) return _mkSvgForKmz("pin", safeColor);
    return '<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28"><circle cx="14" cy="14" r="13" fill="' + safeColor + '" stroke="white" stroke-width="2"/><g transform="translate(4.5,4.5) scale(0.79)" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="' + path + '"/></g></svg>';
  }

  function _extractSvgSize(svg) {
    var widthMatch = /width="([0-9.]+)"/i.exec(svg || "");
    var heightMatch = /height="([0-9.]+)"/i.exec(svg || "");
    var width = widthMatch ? Math.max(16, Math.round(parseFloat(widthMatch[1]) || 28)) : 28;
    var height = heightMatch ? Math.max(16, Math.round(parseFloat(heightMatch[1]) || 28)) : 28;
    return { width: width, height: height };
  }

  function markerTypeToKmzIcon(type, color) {
    var colorKey = (color || "#0ea5e9").replace("#", "").toLowerCase();
    var typeKey = (type || "pin").replace(/[^a-z0-9_-]/gi, "").toLowerCase() || "pin";
    var fileName = "icons/" + typeKey + "-" + colorKey + ".png";
    if (!iconAssets[fileName]) {
      var svg = _mkSvgForKmz(type, color);
      var size = _extractSvgSize(svg);
      iconAssets[fileName] = { svg: svg, width: size.width, height: size.height };
    }
    return fileName;
  }
  var parts = [];
  geo.features.forEach(function(f, i) {
    var g = f.geometry;
    var kmlProps = f.properties || {};
    var kmlToponymApi = (typeof window !== 'undefined') ? window.ManaToponyms : null;
    var kmlLang = (typeof LANG !== 'undefined') ? LANG : null;
    var kmlResolved = (kmlToponymApi && typeof kmlToponymApi.featureLabel === 'function')
      ? kmlToponymApi.featureLabel(kmlProps, kmlLang, { abbreviate: false })
      : '';
    var name = kmlResolved || kmlProps._manaName || kmlProps['País'] || kmlProps.name || (t('geom_element') + " " + (i + 1));
    var hex = (f.properties && f.properties.color) || "#0ea5e9";
    var kmlColor = hexToKmlColor(hex);
    var fillColor = "66" + hex.slice(5, 7) + hex.slice(3, 5) + hex.slice(1, 3);
    var sid = "s" + i;
    var isPoint = (g.type === "Point" || g.type === "MultiPoint");
    var markerTypeValue = (f.properties && f.properties.markerType) || "pin";
    var markerHref = markerTypeToKmzIcon(markerTypeValue, hex);
    var style = isPoint
      ? '<Style id="' + sid + '"><IconStyle><scale>1.1</scale><Icon><href>' + markerHref + '</href></Icon></IconStyle></Style>'
      : '<Style id="' + sid + '"><LineStyle><color>' + kmlColor + '</color><width>2</width></LineStyle><PolyStyle><color>' + fillColor + '</color></PolyStyle></Style>';

    var extData = "";
    var descTag = "";
    var props = f.properties || {};
    var propKeys = Object.keys(props).filter(function(k) { return k !== "name" && k.charAt(0) !== "_"; });
    if (propKeys.length) {
      extData = "<ExtendedData>" + propKeys.map(function(k) {
        var v = props[k]; if (v === null || v === undefined) v = "";
        return '<Data name="' + k.replace(/&/g,"&amp;").replace(/"/g,"&quot;") + '"><value>' + String(v).replace(/&/g,"&amp;").replace(/</g,"&lt;") + '</value></Data>';
      }).join("") + "</ExtendedData>";

      // Build styled HTML description table
      var rows = propKeys.map(function(k, ri) {
        var v = props[k];
        if (v === null || v === undefined) v = "";
        var esc = function(s) { return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;"); };
        var bg = ri % 2 === 0 ? "#f8fafc" : "#ffffff";
        return '<tr style="background:' + bg + ';">'
          + '<td style="padding:6px 12px;font-weight:600;color:#334155;border-bottom:1px solid #e2e8f0;white-space:nowrap;">' + esc(k) + '</td>'
          + '<td style="padding:6px 12px;color:#475569;border-bottom:1px solid #e2e8f0;word-break:break-word;">' + esc(v) + '</td>'
          + '</tr>';
      }).join("");

      descTag = '<description><![CDATA['
        + '<div style="font-family:\'Segoe UI\',system-ui,-apple-system,sans-serif;max-width:420px;">'
        + '<div style="background:linear-gradient(135deg,' + hex + ',' + hex + 'dd);padding:12px 16px;border-radius:10px 10px 0 0;">'
        + '<span style="font-size:15px;font-weight:700;color:#fff;text-shadow:0 1px 2px rgba(0,0,0,.2);">' + name.replace(/&/g,"&amp;").replace(/</g,"&lt;") + '</span>'
        + '</div>'
        + '<table style="width:100%;border-collapse:collapse;border:1px solid #e2e8f0;border-top:none;border-radius:0 0 10px 10px;overflow:hidden;">'
        + rows
        + '</table>'
        + '<div style="text-align:right;padding:6px 10px 2px;font-size:10px;color:#94a3b8;">Ma\u00f1a Maps</div>'
        + '</div>'
        + ']]></description>';
    }

    var geomTag = _geomToKml(g);
    if (geomTag) {
      parts.push(style + "\n<Placemark><name>" + name.replace(/&/g,"&amp;").replace(/</g,"&lt;") + "</name><styleUrl>#" + sid + "</styleUrl>" + descTag + extData + geomTag + "</Placemark>");
    }
  });
  return {
    kml: '<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Ma\u00f1a Maps</name>\n' + parts.join("\n") + "\n</Document></kml>",
    iconAssets: iconAssets
  };
}

async function _svgAssetToPngBytes(asset) {
  var svg = (asset && asset.svg) ? asset.svg : "";
  if (!svg) return null;
  var width = Math.max(16, Number(asset.width) || 28);
  var height = Math.max(16, Number(asset.height) || 28);

  return new Promise(function(resolve) {
    try {
      var img = new Image();
      var svgBlob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
      var url = URL.createObjectURL(svgBlob);
      img.onload = function() {
        try {
          var canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          var ctx = canvas.getContext("2d");
          ctx.clearRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);
          URL.revokeObjectURL(url);
          canvas.toBlob(async function(blob) {
            if (!blob) { resolve(null); return; }
            var buffer = await blob.arrayBuffer();
            resolve(new Uint8Array(buffer));
          }, "image/png");
        } catch (_err) {
          URL.revokeObjectURL(url);
          resolve(null);
        }
      };
      img.onerror = function() {
        URL.revokeObjectURL(url);
        resolve(null);
      };
      img.src = url;
    } catch (_e) {
      resolve(null);
    }
  });
}

async function exportKMZ(geo, prefix) {
  prefix = prefix || "mana-maps";
  var kmzData = geoToKML(geo);
  var zip = new JSZip();
  zip.file("doc.kml", kmzData.kml);
  var iconPaths = Object.keys(kmzData.iconAssets || {});
  for (var i = 0; i < iconPaths.length; i++) {
    var path = iconPaths[i];
    var asset = kmzData.iconAssets[path];
    if (asset && asset.svg) {
      var pngBytes = await _svgAssetToPngBytes(asset);
      if (pngBytes) zip.file(path, pngBytes);
    } else if (typeof asset === "string") {
      zip.file(path, asset);
    }
  }
  var blob = await zip.generateAsync({ type: "blob", compression: "DEFLATE" });
  dl(blob, prefix + ".kmz", "application/vnd.google-earth.kmz", true);
}

// ===================== SHAPEFILE =====================
function _flattenFeatures(features) {
  var out = [];
  features.forEach(function(f) {
    var g = f.geometry, p = f.properties;
    if (g.type === "MultiPoint") {
      g.coordinates.forEach(function(c) { out.push({ type: "Feature", properties: p, geometry: { type: "Point", coordinates: c } }); });
    } else if (g.type === "MultiLineString") {
      g.coordinates.forEach(function(line) { out.push({ type: "Feature", properties: p, geometry: { type: "LineString", coordinates: line } }); });
    } else if (g.type === "MultiPolygon") {
      g.coordinates.forEach(function(poly) { out.push({ type: "Feature", properties: p, geometry: { type: "Polygon", coordinates: poly } }); });
    } else {
      out.push(f);
    }
  });
  return out;
}

function _shpHeader(fileLen, shapeType, bb) {
  var hdr = new ArrayBuffer(100);
  var dv = new DataView(hdr);
  dv.setInt32(0, 9994, false);
  dv.setInt32(24, fileLen / 2, false);
  dv.setInt32(28, 1000, true);
  dv.setInt32(32, shapeType, true);
  dv.setFloat64(36, bb.xmin, true);
  dv.setFloat64(44, bb.ymin, true);
  dv.setFloat64(52, bb.xmax, true);
  dv.setFloat64(60, bb.ymax, true);
  return hdr;
}

function _calcBbox(feats, fn) {
  var xmin = Infinity, ymin = Infinity, xmax = -Infinity, ymax = -Infinity;
  feats.forEach(function(f) {
    fn(f).forEach(function(c) {
      if (c[0] < xmin) xmin = c[0]; if (c[0] > xmax) xmax = c[0];
      if (c[1] < ymin) ymin = c[1]; if (c[1] > ymax) ymax = c[1];
    });
  });
  return { xmin: xmin, ymin: ymin, xmax: xmax, ymax: ymax };
}

function _collectFields(feats) {
  var fields = [{ name: "NAME", width: 80 }];
  var seen = { name: 1, Name: 1, NAME: 1, color: 1, _skip: 1 };
  feats.forEach(function(f) {
    Object.keys(f.properties || {}).forEach(function(k) {
      if (seen[k] || k.charAt(0) === '_') return; seen[k] = 1;
      var maxW = 10;
      feats.forEach(function(f2) {
        var v = (f2.properties || {})[k];
        if (v !== null && v !== undefined) { var l = String(v).length; if (l > maxW) maxW = l; }
      });
      fields.push({ name: k.substring(0, 10).toUpperCase(), width: Math.min(Math.max(maxW, 10), 254) });
    });
  });
  return fields;
}

function _buildDBF(feats, fields) {
  var n = feats.length, nf = fields.length;
  var hs = 32 + nf * 32 + 1;
  var rs = 1; fields.forEach(function(fd) { rs += fd.width; });
  var buf = new ArrayBuffer(hs + n * rs);
  var dv = new DataView(buf);
  var enc = new TextEncoder();
  dv.setUint8(0, 3);
  dv.setInt32(4, n, true);
  dv.setUint16(8, hs, true);
  dv.setUint16(10, rs, true);
  fields.forEach(function(fd, fi) {
    var off = 32 + fi * 32;
    var nb = enc.encode(fd.name.substring(0, 10));
    for (var j = 0; j < nb.length && j < 11; j++) dv.setUint8(off + j, nb[j]);
    dv.setUint8(off + 11, 67);
    dv.setUint8(off + 16, fd.width);
  });
  dv.setUint8(hs - 1, 13);
  feats.forEach(function(f, ri) {
    var off = hs + ri * rs;
    dv.setUint8(off, 32);
    var pos = off + 1;
    fields.forEach(function(fd) {
      var p = f.properties || {};
      var val = "";
      if (fd.name === "NAME") val = p.name || p.Name || p.NAME || "";
      else {
        // Find original key (case-insensitive match)
        var origKey = Object.keys(p).find(function(k) { return k.substring(0,10).toUpperCase() === fd.name; });
        if (origKey) { var v = p[origKey]; val = (v !== null && v !== undefined) ? String(v) : ""; }
      }
      val = val.substring(0, fd.width);
      var vb = enc.encode(val);
      for (var j = 0; j < vb.length && j < fd.width; j++) dv.setUint8(pos + j, vb[j]);
      pos += fd.width;
    });
  });
  return buf;
}

function _buildPointShp(feats) {
  var bb = _calcBbox(feats, function(f) { return [f.geometry.coordinates]; });
  var recSize = 28; // header(8) + shpType(4) + x(8) + y(8)
  var fileLen = 100 + feats.length * recSize;
  var shp = new ArrayBuffer(fileLen);
  var shx = new ArrayBuffer(100 + feats.length * 8);
  var sd = new DataView(shp), xd = new DataView(shx);
  var h1 = _shpHeader(fileLen, 1, bb);
  new Uint8Array(shp).set(new Uint8Array(h1));
  var h2 = _shpHeader(100 + feats.length * 8, 1, bb);
  new Uint8Array(shx).set(new Uint8Array(h2));
  feats.forEach(function(f, i) {
    var off = 100 + i * recSize;
    sd.setInt32(off, i + 1, false);
    sd.setInt32(off + 4, 10, false); // content len in 16-bit words: 20/2=10
    sd.setInt32(off + 8, 1, true);
    sd.setFloat64(off + 12, f.geometry.coordinates[0], true);
    sd.setFloat64(off + 20, f.geometry.coordinates[1], true);
    xd.setInt32(100 + i * 8, off / 2, false);
    xd.setInt32(100 + i * 8 + 4, 10, false);
  });
  return { shp: shp, shx: shx };
}

function _buildPolyShp(feats, shapeType) {
  var bb = _calcBbox(feats, function(f) {
    var c = f.geometry.coordinates;
    return shapeType === 5 ? c[0] : c;
  });
  var recs = feats.map(function(f) {
    var rings = shapeType === 5 ? f.geometry.coordinates : [f.geometry.coordinates];
    var nParts = rings.length;
    var nPts = rings.reduce(function(s, r) { return s + r.length; }, 0);
    return { rings: rings, nParts: nParts, nPts: nPts, contentSize: 44 + nParts * 4 + nPts * 16 };
  });
  var fileLen = 100;
  recs.forEach(function(r) { fileLen += 8 + r.contentSize; });
  var shp = new ArrayBuffer(fileLen);
  var shx = new ArrayBuffer(100 + feats.length * 8);
  var sd = new DataView(shp), xd = new DataView(shx);
  new Uint8Array(shp).set(new Uint8Array(_shpHeader(fileLen, shapeType, bb)));
  new Uint8Array(shx).set(new Uint8Array(_shpHeader(100 + feats.length * 8, shapeType, bb)));
  var off = 100;
  recs.forEach(function(rec, i) {
    sd.setInt32(off, i + 1, false);
    sd.setInt32(off + 4, rec.contentSize / 2, false);
    var co = off + 8;
    sd.setInt32(co, shapeType, true); co += 4;
    var rxn = Infinity, ryn = Infinity, rxx = -Infinity, ryx = -Infinity;
    rec.rings.forEach(function(r) { r.forEach(function(p) {
      if (p[0]<rxn) rxn=p[0]; if (p[0]>rxx) rxx=p[0];
      if (p[1]<ryn) ryn=p[1]; if (p[1]>ryx) ryx=p[1];
    }); });
    sd.setFloat64(co, rxn, true); co+=8;
    sd.setFloat64(co, ryn, true); co+=8;
    sd.setFloat64(co, rxx, true); co+=8;
    sd.setFloat64(co, ryx, true); co+=8;
    sd.setInt32(co, rec.nParts, true); co+=4;
    sd.setInt32(co, rec.nPts, true); co+=4;
    var ptIdx = 0;
    rec.rings.forEach(function(ring) { sd.setInt32(co, ptIdx, true); co+=4; ptIdx += ring.length; });
    rec.rings.forEach(function(ring) { ring.forEach(function(p) {
      sd.setFloat64(co, p[0], true); co+=8;
      sd.setFloat64(co, p[1], true); co+=8;
    }); });
    xd.setInt32(100 + i * 8, off / 2, false);
    xd.setInt32(100 + i * 8 + 4, rec.contentSize / 2, false);
    off += 8 + rec.contentSize;
  });
  return { shp: shp, shx: shx };
}

var SHP_PRJ = 'GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137.0,298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]';

async function exportShapefile(geo, prefix) {
  prefix = prefix || "mana-maps";
  var flat = _flattenFeatures(geo.features);
  var pts = flat.filter(function(f) { return f.geometry.type === "Point"; });
  var lns = flat.filter(function(f) { return f.geometry.type === "LineString"; });
  var pgs = flat.filter(function(f) { return f.geometry.type === "Polygon"; });
  var zip = new JSZip();
  if (pts.length) {
    var ps = _buildPointShp(pts), pf = _collectFields(pts);
    zip.file("points.shp", ps.shp); zip.file("points.shx", ps.shx);
    zip.file("points.dbf", _buildDBF(pts, pf)); zip.file("points.prj", SHP_PRJ);
  }
  if (lns.length) {
    var ls = _buildPolyShp(lns, 3), lf = _collectFields(lns);
    zip.file("lines.shp", ls.shp); zip.file("lines.shx", ls.shx);
    zip.file("lines.dbf", _buildDBF(lns, lf)); zip.file("lines.prj", SHP_PRJ);
  }
  if (pgs.length) {
    var gs = _buildPolyShp(pgs, 5), gf = _collectFields(pgs);
    zip.file("polygons.shp", gs.shp); zip.file("polygons.shx", gs.shx);
    zip.file("polygons.dbf", _buildDBF(pgs, gf)); zip.file("polygons.prj", SHP_PRJ);
  }
  if (!pts.length && !lns.length && !pgs.length) {
    manaAlert("No hay geometr\u00EDas exportables.", "warning"); return;
  }
  var blob = await zip.generateAsync({ type: "blob", compression: "DEFLATE" });
  dl(blob, prefix + ".zip", "application/zip", true);
}
