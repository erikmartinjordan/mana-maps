// ── map-core.js ─ Map init, base layers, resize, stats, utilities ──

// ── BASE LAYERS ──
function isDarkMapTheme() {
  var rootTheme = document.documentElement.getAttribute('data-theme');
  return rootTheme === 'dark'
    || (!rootTheme && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
}

function getManaBasemapStyleUrl(isDark) {
  if (window.MANA_BASEMAPS && window.MANA_BASEMAPS.getStyleUrl) {
    return window.MANA_BASEMAPS.getStyleUrl(isDark);
  }
  return isDark
    ? 'https://tiles.openfreemap.org/styles/dark'
    : 'https://tiles.openfreemap.org/styles/positron';
}

function getManaSatelliteStyleUrl() {
  if (window.MANA_BASEMAPS && window.MANA_BASEMAPS.getSatelliteStyleUrl) {
    return window.MANA_BASEMAPS.getSatelliteStyleUrl();
  }
  return 'https://tiles.openfreemap.org/styles/liberty';
}

function getManaBasemapAttribution() {
  if (window.MANA_BASEMAPS && window.MANA_BASEMAPS.getAttribution) return window.MANA_BASEMAPS.getAttribution();
  return '<a href="https://openfreemap.org" target="_blank" rel="noopener noreferrer">OpenFreeMap</a>';
}

function createManaBaseLayer(isDark) {
  if (L.maplibreGL) {
    return L.maplibreGL({ style: getManaBasemapStyleUrl(isDark), renderWorldCopies: true });
  }
  console.warn('MapLibre Leaflet bridge is unavailable; falling back to OSM raster tiles.');
  return L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; OpenStreetMap contributors', maxZoom: 19
  });
}

function createManaSatelliteLayer() {
  var tileUrl = (window.MANA_BASEMAPS && window.MANA_BASEMAPS.getSatelliteTileUrl)
    ? window.MANA_BASEMAPS.getSatelliteTileUrl()
    : 'https://mt1.google.com/vt/lyrs=s&x={x}&y={y}&z={z}';
  var attr = (window.MANA_BASEMAPS && window.MANA_BASEMAPS.getSatelliteAttribution)
    ? window.MANA_BASEMAPS.getSatelliteAttribution()
    : 'Imagery &copy; <a href="https://www.google.com/help/terms_maps/" target="_blank" rel="noopener noreferrer">Google</a>';
  return L.tileLayer(tileUrl, {
    maxZoom: 22,
    attribution: attr
  });
}

let tileMap = createManaBaseLayer(isDarkMapTheme());
let currentMapAttribution = null;
let tileSat = createManaSatelliteLayer();

const map = L.map('map', { zoomAnimation: false, zoomControl: false, worldCopyJump: true, maxBounds: [[-86, -180], [86, 180]], maxBoundsViscosity: 0.4, minZoom: 0 }).setView([40.416, -3.703], 6);
tileMap.addTo(map);
let activeBase = 'map';
window._autoGlobeLock = false;

// ── World-copy duplication guard (2D → 3D) ──
// La vista 2D repite el mundo horizontalmente cuando el ancho del mundo en
// píxeles es menor que el del contenedor, mostrando regiones duplicadas. En
// cuanto eso ocurre, Maña Maps pasa al globo 3D, que nunca duplica el planeta.
function manaWorldWouldDuplicateAt(zoom) {
  if (typeof map === 'undefined' || !map || !map.getSize) return false;
  var size = map.getSize();
  if (!size || !size.x) return false;
  var worldWidth;
  try {
    worldWidth = map.getPixelWorldBounds(zoom).getSize().x;
  } catch (e) {
    worldWidth = 256 * Math.pow(2, zoom);
  }
  return worldWidth < size.x;
}

// Zoom mínimo de Leaflet en el que el mundo ya no se repite para el ancho
// actual del contenedor.
function manaMinZoomWithoutDuplication() {
  if (typeof map === 'undefined' || !map || !map.getSize) return 0;
  var size = map.getSize();
  if (!size || !size.x) return 0;
  return Math.max(0, Math.log(size.x / 256) / Math.LN2);
}

function mana2DWouldDuplicateWorld() {
  if (activeBase === 'globe') return false;
  return manaWorldWouldDuplicateAt(map.getZoom());
}

function maybeSwitchToGlobe() {
  if (window._autoGlobeLock || activeBase === 'globe') return;
  if (!mana2DWouldDuplicateWorld()) return;
  window._autoGlobeLock = true;
  setBaseLayer('globe');
  setTimeout(function(){ window._autoGlobeLock = false; }, 750);
}
map.on('zoomend', maybeSwitchToGlobe);
map.on('moveend', maybeSwitchToGlobe);
map.getContainer().addEventListener('wheel', function(e){
  if (e.deltaY <= 0 || activeBase === 'globe' || window._autoGlobeLock) return;
  if (!mana2DWouldDuplicateWorld()) return;
  window._autoGlobeLock = true;
  setBaseLayer('globe');
  setTimeout(function(){ window._autoGlobeLock = false; }, 750);
}, {passive: true});

function syncManaBasemapAttribution() {
  if (!map || !map.attributionControl) return;
  // MapLibre reads detailed attribution from the remote style. Maña Maps keeps
  // the visible signature intentionally compact in the Leaflet control.
  if (map.attributionControl._attributions) map.attributionControl._attributions = {};
  if (activeBase === 'map') {
    currentMapAttribution = getManaBasemapAttribution();
    map.attributionControl.addAttribution(currentMapAttribution);
  }
  map.attributionControl._update();
}

function scheduleManaBasemapAttributionSync() {
  syncManaBasemapAttribution();
  setTimeout(syncManaBasemapAttribution, 50);
  setTimeout(syncManaBasemapAttribution, 250);
  setTimeout(syncManaBasemapAttribution, 1000);
  setTimeout(syncManaBasemapAttribution, 2000);
  setTimeout(syncManaBasemapAttribution, 4000);
}

// ── Leaflet attribution prefix (integrated, minimal) ──
function setLeafletAttributionPrefix() {
  if (!map || !map.attributionControl) return;
  map.attributionControl.setPrefix(
    '<a class="leaflet-prefix-link" href="https://leafletjs.com" target="_blank" rel="noopener noreferrer">' +
      '<span class="leaflet-prefix-dot" aria-hidden="true"></span>Leaflet' +
    '</a>'
  );
}
setLeafletAttributionPrefix();
scheduleManaBasemapAttributionSync();

function setMapThemeTiles() {
  var isDark = isDarkMapTheme();

  // ── 2D Map tiles ──
  if (activeBase === 'map') {
    var replacement = createManaBaseLayer(isDark);
    map.removeLayer(tileMap);
    tileMap = replacement;
    tileMap.addTo(map);
    scheduleManaBasemapAttributionSync();
  }

  var mapEl = document.getElementById('map');
  if (mapEl) mapEl.classList.remove('sat-dark');

  // ── Globe 3D: swap vector style ──
  if (typeof updateGlobeBaseStyle === 'function') updateGlobeBaseStyle(isDark);
  if (typeof globeMap !== 'undefined' && globeMap && globeMap.isStyleLoaded && globeMap.isStyleLoaded()) {
    // El globo crea una capa por grupo y tipo de geometría; reconstruirlas con
    // syncToGlobe() aplica el tema oscuro/claro a todas sin listar ids fijos.
    if (typeof syncToGlobe === 'function') syncToGlobe();
  }
  if (typeof refreshAllLabels === 'function') refreshAllLabels();
  if (typeof applyBasemapTheme === 'function') applyBasemapTheme();
  if (typeof updateMinimapStyle === 'function') updateMinimapStyle();
}

const drawnItems = new L.FeatureGroup().addTo(map);

// ═══════════════════════════════════════════════════════════════
// ACTIVE LAYER SYSTEM (QGIS-style multi-feature layers)
// ═══════════════════════════════════════════════════════════════
let _manaGroupCounter = 0;
let _activeGroupId = null;
let _manaLayerNameCounter = 0;

// Create a new empty layer/group and set it as active
function createNewLayer(name, geometryType) {
  const gid = ++_manaGroupCounter;
  _manaLayerNameCounter++;
  const layerName = name || (t('layer_default_name') + ' ' + _manaLayerNameCounter);
  registerGroupMeta(gid, layerName, drawColor, geometryType || null);
  _activeGroupId = gid;
  _syncGroupOrder();
  renderLayers();
  if (typeof saveState === 'function') saveState();
  return gid;
}

// Set a group as the active layer
function setActiveGroup(gid) {
  if (_activeGroupId === gid) {
    // Deselect if clicking same one
    _activeGroupId = null;
  } else {
    _activeGroupId = gid;
  }
  renderLayers();
}

function _geometryTypeLabel(type) {
  if (type === 'point') return t('layer_geometry_point');
  if (type === 'line') return t('layer_geometry_line');
  if (type === 'polygon') return t('layer_geometry_polygon');
  return '';
}

// Explain why a drawing tool did not stay in the active (incompatible) layer.
function _notifyGeometryMismatch(meta, requestedType, otherGroupName) {
  if (typeof showToast !== 'function') return;
  const from = _geometryTypeLabel(meta && meta.geometryType);
  const to = _geometryTypeLabel(requestedType);
  if (!from || !to) return;
  const msg = otherGroupName
    ? t('layer_geometry_switch_existing', { from: from, to: to, name: otherGroupName })
    : t('layer_geometry_switch_new', { from: from, to: to });
  showToast(msg);
}

// Get the active group, or auto-create one if none exists
function getOrCreateActiveGroup(geometryType) {
  if (_activeGroupId && _manaGroupMeta[_activeGroupId]) {
    const meta = _manaGroupMeta[_activeGroupId];
    // If no geometryType requested, or group matches, or group is untyped → use it
    if (!geometryType || meta.geometryType === geometryType || meta.geometryType === null) {
      return _activeGroupId;
    }
    // Active group has a different type → find another compatible group (no active filter)
    for (const gid of _groupOrder) {
      const m = _manaGroupMeta[gid];
      if (m && m.geometryType === geometryType && m.filter.length === 0) {
        _activeGroupId = +gid;
        renderLayers();
        _notifyGeometryMismatch(meta, geometryType, m.name);
        return _activeGroupId;
      }
    }
    // No compatible group found → create a new one with the correct type
    const newGid = createNewLayer(null, geometryType);
    _notifyGeometryMismatch(meta, geometryType, null);
    return newGid;
  }
  // No active group or it was deleted — create a new one
  return createNewLayer(null, geometryType || null);
}

// Add a drawn layer (point, line, polygon) to the active group
// Inherits the group's attribute schema (QGIS-style)
function addDrawnLayerToGroup(layer) {
  // Detect the geometry type of the incoming layer
  let detectedType = null;
  if (layer instanceof L.Marker) detectedType = 'point';
  else if (layer instanceof L.Polygon) detectedType = 'polygon';
  else if (layer instanceof L.Polyline) detectedType = 'line';

  const gid = getOrCreateActiveGroup(detectedType);
  const meta = _manaGroupMeta[gid];

  // If group has no geometryType yet, assign it now
  if (meta.geometryType === null && detectedType) {
    meta.geometryType = detectedType;
  }

  layer._manaGroupId = gid;
  layer._manaGroupName = meta.name;

  // Initialize _manaProperties from group schema (all existing columns, empty values)
  if (!layer._manaProperties) layer._manaProperties = {};
  for (const key in meta.attrs) {
    if (!(key in layer._manaProperties)) {
      layer._manaProperties[key] = '';
    }
  }

  drawnItems.addLayer(layer);
  addLayerToGroupMeta(gid, layer);
  refreshLabelsForLayer(gid);
  stats();
  if (typeof saveState === 'function') saveState();
}


// ═══════════════════════════════════════════════════════════════
// GROUP META REGISTRY
// Stores all layers (visible & hidden), attribute schema, filters
// ═══════════════════════════════════════════════════════════════
const _manaGroupMeta = {};
// Format: _manaGroupMeta[gid] = {
//   name: string,
//   color: string,
//   allLayers: [leafletLayer, ...],
//   attrs: { fieldName: { type:'string'|'number', values: Set } },
//   filter: [ {field, op, value}, ... ],   // active filter rules
//   hiddenLayers: Set(leafletLayer),        // layers removed by filter
//   labelStyle: object,                     // per-layer cartographic label settings
//   labelMarkers: [leafletMarker, ...],     // rendered label overlays
// }

function registerGroupMeta(gid, name, color, geometryType) {
  if (!_manaGroupMeta[gid]) {
    _manaGroupMeta[gid] = {
      name: name,
      color: color,
      geometryType: geometryType || null,  // 'point', 'line', 'polygon', or null
      allLayers: [],
      attrs: {},
      filter: [],
      hiddenLayers: new Set(),
      visible: true,              // manual visibility toggle (eye button)
      labelStyle: _defaultLabelStyle(),
      labelMarkers: [],
    };
  }
}

function addLayerToGroupMeta(gid, layer) {
  const meta = _manaGroupMeta[gid];
  if (!meta) return;
  meta.allLayers.push(layer);
  _refreshGroupAttributeSchema(gid);
}

// ── Feature helpers by name (AI-11 / context menus) ──
function _manaFeatureNorm(value) {
  return String(value == null ? '' : value)
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

function _manaFeatureEscape(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function _manaFeatureLayerName(layer) {
  if (!layer) return '';
  if (layer._manaName != null && layer._manaName !== '') return String(layer._manaName);
  if (layer.feature && layer.feature.properties) {
    const p = layer.feature.properties;
    if (p._manaName) return String(p._manaName);
    if (p.name) return String(p.name);
  }
  if (layer._manaProperties && layer._manaProperties.name) return String(layer._manaProperties.name);
  return '';
}

function manaFindFeatureLayersByName(name) {
  const wanted = _manaFeatureNorm(name);
  if (!wanted) return [];
  const out = [];
  const seen = new Set();
  function add(layer) {
    if (!layer || seen.has(layer)) return;
    seen.add(layer);
    if (_manaFeatureNorm(_manaFeatureLayerName(layer)) === wanted) out.push(layer);
  }
  try {
    if (typeof drawnItems !== 'undefined' && drawnItems && typeof drawnItems.eachLayer === 'function') {
      drawnItems.eachLayer(add);
    }
  } catch (e) {}
  try {
    for (const gid in _manaGroupMeta) {
      const meta = _manaGroupMeta[gid];
      if (meta && Array.isArray(meta.allLayers)) meta.allLayers.forEach(add);
    }
  } catch (e) {}
  return out;
}

function manaDeleteFeatureLayer(layer) {
  if (!layer) return false;
  const gid = layer._manaGroupId;
  try {
    if (typeof drawnItems !== 'undefined' && drawnItems && typeof drawnItems.removeLayer === 'function') {
      drawnItems.removeLayer(layer);
    }
  } catch (e) {}
  if (gid != null && _manaGroupMeta[gid]) {
    _manaGroupMeta[gid].allLayers = _manaGroupMeta[gid].allLayers.filter(function (l) { return l !== layer; });
    if (_manaGroupMeta[gid].hiddenLayers && typeof _manaGroupMeta[gid].hiddenLayers.delete === 'function') {
      _manaGroupMeta[gid].hiddenLayers.delete(layer);
    }
    if (typeof refreshLabelsForLayer === 'function') refreshLabelsForLayer(gid);
  }
  return true;
}

function manaRenameFeatureLayer(layer, newName) {
  if (!layer) return false;
  layer._manaName = newName;
  const html = '<strong>' + _manaFeatureEscape(newName) + '</strong>';
  if (typeof layer.setPopupContent === 'function' && typeof layer.getPopup === 'function' && layer.getPopup()) {
    layer.setPopupContent(html);
  }
  if (layer._manaGroupId != null && typeof refreshLabelsForLayer === 'function') refreshLabelsForLayer(layer._manaGroupId);
  return true;
}

function manaMoveFeatureLayer(layer, lat, lng) {
  if (!layer) return false;
  if (typeof layer.setLatLng === 'function') {
    layer.setLatLng([lat, lng]);
    return true;
  }
  if (Array.isArray(layer.latlng)) {
    layer.latlng = [lat, lng];
    return true;
  }
  if (typeof layer.getLatLngs === 'function' && typeof layer.setLatLngs === 'function') {
    const latlngs = layer.getLatLngs();
    let ref = null;
    function findFirst(arr) {
      for (let i = 0; i < arr.length && !ref; i++) {
        const item = arr[i];
        if (Array.isArray(item)) findFirst(item);
        else if (item && typeof item.lat === 'number' && typeof item.lng === 'number') ref = item;
      }
    }
    findFirst(latlngs);
    if (!ref) return false;
    const dLat = lat - ref.lat, dLng = lng - ref.lng;
    function shift(item) {
      if (Array.isArray(item)) return item.map(shift);
      if (item && typeof item.lat === 'number' && typeof item.lng === 'number') {
        return (typeof L !== 'undefined' && L.latLng) ? L.latLng(item.lat + dLat, item.lng + dLng) : { lat: item.lat + dLat, lng: item.lng + dLng };
      }
      return item;
    }
    layer.setLatLngs(shift(latlngs));
    return true;
  }
  return false;
}

function manaStyleFeatureLayer(layer, style) {
  if (!layer || !style) return false;
  const isMarker = !!(typeof L !== 'undefined' && L.Marker && layer instanceof L.Marker);
  const isPolygon = !!(typeof L !== 'undefined' && L.Polygon && layer instanceof L.Polygon);
  if (isMarker) {
    if (style.color) layer._manaColor = style.color;
    if (style.marker_type) layer._manaMarkerType = style.marker_type;
    if ((style.color || style.marker_type) && typeof layer.setIcon === 'function' && typeof makeMarkerIcon === 'function') {
      layer.setIcon(makeMarkerIcon(layer._manaColor || drawColor, layer._manaMarkerType || markerType));
    }
    if (typeof style.opacity === 'number') {
      if (typeof layer.setOpacity === 'function') layer.setOpacity(style.opacity);
      else if (layer.options) layer.options.opacity = style.opacity;
    }
    return true;
  }
  const opts = {};
  if (style.color) {
    if (isPolygon) {
      opts.fillColor = style.color;
      opts.color = style.border || style.color;
      layer._manaColor = style.color;
    } else {
      opts.color = style.color;
      layer._manaColor = style.color;
    }
  }
  if (style.fill && isPolygon) {
    opts.fillColor = style.fill;
    opts.fill = true;
    layer._manaColor = style.fill;
  }
  if (style.border) opts.color = style.border;
  if (typeof style.fill_opacity === 'number' && isPolygon) {
    opts.fillOpacity = style.fill_opacity;
    opts.fill = true;
  }
  if (typeof style.weight === 'number') opts.weight = style.weight;
  if (typeof style.opacity === 'number') opts.opacity = style.opacity;
  if (Object.keys(opts).length && typeof layer.setStyle === 'function') layer.setStyle(opts);
  return true;
}

function _refreshGroupAttributeSchema(gid) {
  const meta = _manaGroupMeta[gid];
  if (!meta) return {};

  const attrs = {};
  meta.allLayers.forEach(layer => {
    const props = layer._manaProperties || {};
    for (const [key, val] of Object.entries(props)) {
      if (!key || key.startsWith('_') || key === 'bbox' || key === 'name' || key === 'color' || key === 'markerType') continue;
      if (!attrs[key]) attrs[key] = { type: 'string', values: new Set() };
      if (val !== null && val !== undefined && val !== '') {
        attrs[key].values.add(String(val));
      }
      if (val !== null && val !== undefined && typeof val === 'number') {
        attrs[key].type = 'number';
      }
    }
  });

  meta.attrs = attrs;
  meta.filter = (meta.filter || []).filter(rule => attrs[rule.field]);
  return attrs;
}

function _getGroupAttrValues(gid, field) {
  const meta = _manaGroupMeta[gid];
  if (!meta || !field) return [];
  const values = new Set();
  meta.allLayers.forEach(layer => {
    const props = layer._manaProperties || {};
    const val = props[field];
    if (val !== null && val !== undefined && val !== '') values.add(String(val));
  });
  return [...values].sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
}


// ═══════════════════════════════════════════════════════════════
// CARTOGRAPHIC LABELS (QGIS-style per layer)
// ═══════════════════════════════════════════════════════════════
function _defaultLabelStyle() {
  var dark = isDarkMapTheme();
  return {
    enabled: false,
    field: 'name',
    fontFamily: 'sans-serif',
    fontSize: 12,
    color: dark ? '#e8e6e3' : '#333333',
    fontWeight: 'normal',
    fontStyle: 'normal',
    haloColor: dark ? '#1a1a1a' : '#ffffff',
    haloWidth: 2,
    opacity: 1,
    offsetX: 0,
    offsetY: -10,
    placement: 'auto',
  };
}

function _normalizeLabelStyle(style) {
  const base = _defaultLabelStyle();
  const next = Object.assign({}, base, style || {});
  next.enabled = !!next.enabled;
  next.field = String(next.field || base.field);
  next.fontFamily = String(next.fontFamily || base.fontFamily).replace(/[;<>]/g, '');
  next.fontSize = Math.max(8, Math.min(32, parseInt(next.fontSize, 10) || base.fontSize));
  next.color = String(next.color || base.color).replace(/[;<>]/g, '');
  next.fontWeight = next.fontWeight === 'bold' ? 'bold' : 'normal';
  next.fontStyle = next.fontStyle === 'italic' ? 'italic' : 'normal';
  next.haloColor = String(next.haloColor || base.haloColor).replace(/[;<>]/g, '');
  next.haloWidth = Math.max(0, Math.min(10, parseFloat(next.haloWidth) || 0));
  next.opacity = Math.max(0, Math.min(1, parseFloat(next.opacity)));
  if (isNaN(next.opacity)) next.opacity = base.opacity;
  next.offsetX = Math.max(-80, Math.min(80, parseInt(next.offsetX, 10) || 0));
  next.offsetY = Math.max(-80, Math.min(80, parseInt(next.offsetY, 10) || 0));
  next.placement = next.placement === 'always' ? 'always' : 'auto';
  return next;
}

function _resolveLabelLayer(layer) {
  if (layer === null || layer === undefined) return null;
  if (typeof layer === 'number' || typeof layer === 'string') return _manaGroupMeta[layer] || null;
  if (layer.allLayers && layer.hiddenLayers) return layer;
  if (layer._manaGroupId && _manaGroupMeta[layer._manaGroupId]) return _manaGroupMeta[layer._manaGroupId];
  return layer;
}

function _labelLayersFor(layer, features) {
  if (features && Array.isArray(features)) return features;
  const target = _resolveLabelLayer(layer);
  if (!target) return [];
  if (target.allLayers) return target.allLayers.filter(function(l) {
    if (target.hiddenLayers && target.hiddenLayers.has(l)) return false;
    return typeof drawnItems === 'undefined' || drawnItems.hasLayer(l);
  });
  if (typeof target.eachLayer === 'function') {
    const out = [];
    target.eachLayer(function(l) { out.push(l); });
    return out;
  }
  return [target];
}

function _labelTextForLayer(layer, field) {
  const props = layer && (layer._manaProperties || (layer.feature && layer.feature.properties) || {});
  const api = (typeof window !== 'undefined' && window.ManaToponyms) ? window.ManaToponyms : null;
  const geomType = layer && layer.feature && layer.feature.geometry && layer.feature.geometry.type;
  const isLine = /^Multi?LineString$/.test(geomType || '');
  const lang = (typeof LANG !== 'undefined') ? LANG : null;
  let val = '';
  if (!field || field === 'name' || field === '_manaName') {
    // En un mapa en español manda `_manaName` y, si falta, `País`; el `name`
    // inglés de Natural Earth nunca llega a la etiqueta. Los nombres largos se
    // abrevian igual que en el PDF.
    const merged = Object.assign({}, props);
    if (layer && layer._manaName) merged._manaName = layer._manaName;
    if (api && typeof api.featureLabel === 'function') {
      const label = api.featureLabel(merged, lang, { line: isLine, abbreviate: !isLine });
      if (label) return label;
    }
    val = (layer && layer._manaName) || props.name || props.Name || props.NAME || '';
  } else if (field === 'País' || field === 'Pais') {
    val = props ? props[field] : '';
    if (api && typeof api.localizeToponym === 'function') val = api.localizeToponym(val, lang);
    if (api && typeof api.abbreviateToponym === 'function' && !isLine) val = api.abbreviateToponym(val);
  } else {
    val = props ? props[field] : '';
  }
  if (val === null || val === undefined) return '';
  return String(val).trim();
}

function _flattenLatLngs(latlngs) {
  const out = [];
  (function walk(arr) {
    if (!arr) return;
    if (arr.lat !== undefined && arr.lng !== undefined) { out.push(arr); return; }
    if (Array.isArray(arr)) arr.forEach(walk);
  })(latlngs);
  return out;
}

function _midpointForLine(latlngs) {
  const pts = _flattenLatLngs(latlngs);
  if (!pts.length) return null;
  if (pts.length === 1) return pts[0];
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += pts[i - 1].distanceTo ? pts[i - 1].distanceTo(pts[i]) : 0;
  if (!total) return pts[Math.floor(pts.length / 2)];
  let half = total / 2;
  for (let i = 1; i < pts.length; i++) {
    const seg = pts[i - 1].distanceTo(pts[i]);
    if (half <= seg) {
      const r = seg ? half / seg : 0;
      return L.latLng(pts[i - 1].lat + (pts[i].lat - pts[i - 1].lat) * r, pts[i - 1].lng + (pts[i].lng - pts[i - 1].lng) * r);
    }
    half -= seg;
  }
  return pts[pts.length - 1];
}

function _centroidForPolygon(latlngs) {
  const rings = Array.isArray(latlngs && latlngs[0]) ? latlngs : [latlngs];
  const ring = _flattenLatLngs(rings[0]);
  if (!ring.length) return null;
  let area = 0, cx = 0, cy = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const x0 = ring[j].lng, y0 = ring[j].lat;
    const x1 = ring[i].lng, y1 = ring[i].lat;
    const a = x0 * y1 - x1 * y0;
    area += a;
    cx += (x0 + x1) * a;
    cy += (y0 + y1) * a;
  }
  area *= 0.5;
  if (Math.abs(area) < 1e-12) {
    const sum = ring.reduce(function(acc, pt) { acc.lat += pt.lat; acc.lng += pt.lng; return acc; }, { lat: 0, lng: 0 });
    return L.latLng(sum.lat / ring.length, sum.lng / ring.length);
  }
  return L.latLng(cy / (6 * area), cx / (6 * area));
}

function _labelAnchorForLayer(layer) {
  if (!layer) return null;
  if (layer.getLatLng) return layer.getLatLng();
  if (layer instanceof L.Polygon) return _centroidForPolygon(layer.getLatLngs());
  if (layer instanceof L.Polyline) return _midpointForLine(layer.getLatLngs());
  if (layer.getBounds) return layer.getBounds().getCenter();
  return null;
}

// El halo se dibuja como contorno real (paint-order:stroke) en lugar de 8
// text-shadow desplazados. Con text-shadow, un haloWidth grande respecto al
// tamaño de fuente solapa las sombras y tapa el glifo: la etiqueta se ve como
// un bloque de color ilegible. Además se limita el halo al 18 % del tamaño de
// fuente para que un valor heredado del dato (p. ej. 3 px a 12 px) no rompa la
// legibilidad.
function _labelHaloWidth(style) {
  const w = Number(style.haloWidth) || 0;
  if (w <= 0) return 0;
  const fontSize = Number(style.fontSize) || 12;
  return Math.min(w, Math.max(1, fontSize * 0.18));
}

function _labelHaloCss(style) {
  const w = _labelHaloWidth(style);
  if (!w) return '';
  // paint-order pinta el trazo detrás del relleno: el trazo visible hacia
  // fuera es la mitad del grosor, así que se duplica para respetar haloWidth.
  return 'paint-order:stroke fill;-webkit-text-stroke:' + (w * 2).toFixed(2) + 'px ' + esc(style.haloColor) + ';';
}

function _labelHtml(text, style) {
  return '<span class="mana-map-label-text" style="' +
    'font-family:' + esc(style.fontFamily) + ';' +
    'font-size:' + style.fontSize + 'px;' +
    'color:' + esc(style.color) + ';' +
    'font-weight:' + style.fontWeight + ';' +
    'font-style:' + style.fontStyle + ';' +
    'opacity:' + style.opacity + ';' +
    _labelHaloCss(style) +
    '">' + esc(text) + '</span>';
}

function _labelPaneName() {
  const paneName = 'manaLabelsPane';
  if (!map.getPane(paneName)) {
    const pane = map.createPane(paneName);
    pane.style.zIndex = 650;
    pane.style.pointerEvents = 'none';
  }
  return paneName;
}

// Draw labels for a layer group (or a single Leaflet layer) using L.divIcon markers.
function addLabelsToLayer(layer, features, labelStyle) {
  const target = _resolveLabelLayer(layer);
  if (!target) return [];
  // El color/halo del propio mapa manda también en el embed: un halo inverso
  // al texto (texto oscuro + halo claro o al revés) mantiene la legibilidad
  // sobre cualquier relleno. El override fijo del tema oscuro pisaba estilos
  // ya pensados para el fondo real (p. ej. texto oscuro sobre coropleta claro)
  // y dejaba las etiquetas sin contraste. Si no hay estilo, _defaultLabelStyle
  // ya devuelve la paleta adecuada al tema.
  const style = _normalizeLabelStyle(labelStyle || target.labelStyle);
  target.labelStyle = style;
  removeLabelsFromLayer(target);
  if (!style.enabled || !style.field) return [];

  const labels = [];
  _labelLayersFor(target, features).forEach(function(featureLayer) {
    const text = _labelTextForLayer(featureLayer, style.field);
    if (!text) return;
    const anchor = _labelAnchorForLayer(featureLayer);
    if (!anchor) return;
    const icon = L.divIcon({
      className: 'mana-map-label-icon',
      html: _labelHtml(text, style),
      iconSize: null,
      iconAnchor: [-style.offsetX, -style.offsetY],
    });
    const marker = L.marker(anchor, { icon: icon, pane: _labelPaneName(), interactive: false, keyboard: false });
    marker._manaLabelFor = target;
    marker._manaLabelText = text;
    marker._manaLabelStyle = style;
    marker.addTo(map);
    labels.push(marker);
  });
  target.labelMarkers = labels;
  _updateLabelVisibility();
  _declutterLabels();
  _remeasureLabelsWhenFontsReady();
  return labels;
}

// Web fonts (e.g. DM Sans) can load after the first label layout, so cached
// widths are dropped once and the declutter pass runs again.
let _labelFontsReadyHooked = false;
function _remeasureLabelsWhenFontsReady() {
  if (_labelFontsReadyHooked || !document.fonts || !document.fonts.ready) return;
  _labelFontsReadyHooked = true;
  document.fonts.ready.then(function() {
    for (const gid in _manaGroupMeta) {
      const markers = _manaGroupMeta[gid].labelMarkers || [];
      for (let i = 0; i < markers.length; i++) {
        markers[i]._manaLabelWidth = 0;
        markers[i]._manaLabelHeight = 0;
      }
    }
    _declutterLabels();
  }).catch(function() {});
}

// Screen-space collision avoidance for cartographic labels. Labels whose style
// uses placement:"auto" are hidden when they would overlap another label; those
// with placement:"always" are kept. This keeps dense point layers readable
// instead of stacking all names on top of each other.
function _labelScreenRect(marker) {
  const style = marker._manaLabelStyle || {};
  const point = map.latLngToContainerPoint(marker.getLatLng());
  const text = marker._manaLabelText || '';
  const fontSize = Number(style.fontSize) || 12;
  const width = marker._manaLabelWidth || Math.max(10, text.length * fontSize * 0.55);
  const height = marker._manaLabelHeight || fontSize * 1.3;
  const cx = point.x + (Number(style.offsetX) || 0);
  const cy = point.y + (Number(style.offsetY) || 0);
  return { left: cx - width / 2, right: cx + width / 2, top: cy - height / 2, bottom: cy + height / 2 };
}

function _declutterLabels() {
  if (typeof map === 'undefined' || !map) return;
  const COLLISION_PAD = 2;
  const CELL = 48;
  const grid = new Map();

  function collides(rect) {
    const x0 = Math.floor((rect.left - COLLISION_PAD) / CELL);
    const x1 = Math.floor((rect.right + COLLISION_PAD) / CELL);
    const y0 = Math.floor((rect.top - COLLISION_PAD) / CELL);
    const y1 = Math.floor((rect.bottom + COLLISION_PAD) / CELL);
    for (let gx = x0; gx <= x1; gx++) {
      for (let gy = y0; gy <= y1; gy++) {
        const bucket = grid.get(gx + ',' + gy);
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const o = bucket[i];
          if (rect.left < o.right + COLLISION_PAD && rect.right > o.left - COLLISION_PAD &&
              rect.top < o.bottom + COLLISION_PAD && rect.bottom > o.top - COLLISION_PAD) return true;
        }
      }
    }
    return false;
  }

  function reserve(rect) {
    const x0 = Math.floor(rect.left / CELL), x1 = Math.floor(rect.right / CELL);
    const y0 = Math.floor(rect.top / CELL), y1 = Math.floor(rect.bottom / CELL);
    for (let gx = x0; gx <= x1; gx++) {
      for (let gy = y0; gy <= y1; gy++) {
        const key = gx + ',' + gy;
        let bucket = grid.get(key);
        if (!bucket) { bucket = []; grid.set(key, bucket); }
        bucket.push(rect);
      }
    }
  }

  const alwaysMarkers = [];
  const autoMarkers = [];
  for (const gid in _manaGroupMeta) {
    const meta = _manaGroupMeta[gid];
    if (!meta || meta.visible === false || !meta.labelMarkers || !meta.labelMarkers.length) continue;
    const style = meta.labelStyle || {};
    if (!style.enabled) continue;
    const bucket = style.placement === 'always' ? alwaysMarkers : autoMarkers;
    for (let i = 0; i < meta.labelMarkers.length; i++) bucket.push(meta.labelMarkers[i]);
  }

  function setVisible(marker, visible) {
    const el = marker.getElement && marker.getElement();
    if (el) el.style.display = visible ? '' : 'none';
  }

  // Show every label before measuring so hidden elements report real sizes,
  // then cache the measured box on the marker.
  const allMarkers = alwaysMarkers.concat(autoMarkers);
  allMarkers.forEach(function(marker) { setVisible(marker, true); });
  allMarkers.forEach(function(marker) {
    if (marker._manaLabelWidth) return;
    const el = marker.getElement && marker.getElement();
    const span = el && el.querySelector('.mana-map-label-text');
    if (!span) return;
    const rect = span.getBoundingClientRect();
    if (rect.width > 0) marker._manaLabelWidth = rect.width;
    if (rect.height > 0) marker._manaLabelHeight = rect.height;
  });

  alwaysMarkers.forEach(function(marker) {
    setVisible(marker, true);
    reserve(_labelScreenRect(marker));
  });
  autoMarkers.forEach(function(marker) {
    const rect = _labelScreenRect(marker);
    if (collides(rect)) { setVisible(marker, false); return; }
    setVisible(marker, true);
    reserve(rect);
  });
}

function removeLabelsFromLayer(layer) {
  const target = _resolveLabelLayer(layer);
  if (!target || !target.labelMarkers) return;
  target.labelMarkers.forEach(function(marker) {
    if (map.hasLayer(marker)) map.removeLayer(marker);
  });
  target.labelMarkers = [];
}

function updateLabelStyle(layer, features, newStyle) {
  const target = _resolveLabelLayer(layer);
  if (!target) return;
  target.labelStyle = _normalizeLabelStyle(Object.assign({}, target.labelStyle || {}, newStyle || {}));
  addLabelsToLayer(target, features, target.labelStyle);
  if (typeof saveState === 'function') saveState();
}

function refreshLabelsForLayer(layer) {
  const target = _resolveLabelLayer(layer);
  if (!target || !target.labelStyle) return;
  if (target.labelStyle.enabled) {
    // Re-normalize to pick up current theme colors
    const defaults = _defaultLabelStyle();
    target.labelStyle.color = defaults.color;
    target.labelStyle.haloColor = defaults.haloColor;
    addLabelsToLayer(target, null, target.labelStyle);
  } else removeLabelsFromLayer(target);
}

function refreshAllLabels() {
  for (const gid in _manaGroupMeta) refreshLabelsForLayer(_manaGroupMeta[gid]);
}

// ═══════════════════════════════════════════════════════════════
// FILTER ENGINE
// ═══════════════════════════════════════════════════════════════
function testFilter(props, rules) {
  // AND logic: all rules must pass
  for (const rule of rules) {
    const raw = props[rule.field];
    if (raw === undefined || raw === null) return false;
    const val = String(raw);
    const ruleVal = rule.value;
    const numRaw = parseFloat(raw);
    const numRule = parseFloat(ruleVal);
    const isNum = !isNaN(numRaw) && !isNaN(numRule);

    switch (rule.op) {
      case '=':
        if (val !== ruleVal) return false;
        break;
      case '!=':
        if (val === ruleVal) return false;
        break;
      case '>':
        if (!isNum || numRaw <= numRule) return false;
        break;
      case '<':
        if (!isNum || numRaw >= numRule) return false;
        break;
      case '>=':
        if (!isNum || numRaw < numRule) return false;
        break;
      case '<=':
        if (!isNum || numRaw > numRule) return false;
        break;
      case 'contains':
        if (!val.toLowerCase().includes(ruleVal.toLowerCase())) return false;
        break;
      case 'starts':
        if (!val.toLowerCase().startsWith(ruleVal.toLowerCase())) return false;
        break;
      default:
        break;
    }
  }
  return true;
}

function applyGroupFilter(gid) {
  const meta = _manaGroupMeta[gid];
  if (!meta) return;
  const rules = meta.filter;

  // First, restore all hidden layers
  meta.hiddenLayers.forEach(l => {
    if (!drawnItems.hasLayer(l)) drawnItems.addLayer(l);
  });
  meta.hiddenLayers.clear();

  if (!rules.length) { refreshLabelsForLayer(gid); stats(); refreshGlobeLayers(); return; }

  // Apply filter: hide non-matching
  let matched = 0;
  meta.allLayers.forEach(l => {
    const props = l._manaProperties || {};
    if (testFilter(props, rules)) {
      if (!drawnItems.hasLayer(l)) drawnItems.addLayer(l);
      matched++;
    } else {
      if (drawnItems.hasLayer(l)) drawnItems.removeLayer(l);
      meta.hiddenLayers.add(l);
    }
  });

  refreshLabelsForLayer(gid);
  stats();
  refreshGlobeLayers();
}

function clearGroupFilter(gid) {
  const meta = _manaGroupMeta[gid];
  if (!meta) return;
  meta.filter = [];
  meta.hiddenLayers.forEach(l => {
    if (!drawnItems.hasLayer(l)) drawnItems.addLayer(l);
  });
  meta.hiddenLayers.clear();
  delete _filterOpen[gid];
  refreshLabelsForLayer(gid);
  stats();
  refreshGlobeLayers();
}

function addFilterRule(gid) {
  const meta = _manaGroupMeta[gid];
  if (!meta) return;
  _refreshGroupAttributeSchema(gid);
  const attrKeys = Object.keys(meta.attrs).sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
  if (!attrKeys.length) return;
  meta.filter.push({ field: attrKeys[0], op: '=', value: '' });
  renderLayers();
}

function removeFilterRule(gid, idx) {
  const meta = _manaGroupMeta[gid];
  if (!meta) return;
  meta.filter.splice(idx, 1);
  renderLayers();
}

function updateFilterRule(gid, idx, prop, value) {
  const meta = _manaGroupMeta[gid];
  if (!meta || !meta.filter[idx]) return;
  meta.filter[idx][prop] = value;
  // If field changed, reset value and repaint so the datalist belongs to the new field.
  if (prop === 'field') {
    meta.filter[idx].value = '';
    _refreshGroupAttributeSchema(gid);
    renderLayers();
  }
}

function execFilter(gid) {
  applyGroupFilter(gid);
}

// ── BASEMAP SELECTOR (card stack over the map) ──
// Schematic SVG thumbnails (no external tiles/APIs). The 3D globe thumbnail
// follows the editor theme (light/dark).
function _bmThumbMap() {
  return '<svg viewBox="0 0 64 64" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">' +
    '<rect width="64" height="64" fill="#f3efe4"/>' +
    '<path d="M0 0h64v16c-10 2-18 8-22 16-4 9-10 14-22 16H0Z" fill="#cfe0bf"/>' +
    '<path d="M64 0v30c-9 1-15 6-19 13-3 6-7 11-15 13h34Z" fill="#b7d7ee"/>' +
    '<path d="M64 0v30c-9 1-15 6-19 13" fill="none" stroke="#9fc9e6" stroke-width="1"/>' +
    '<g stroke="#e6e0d1" stroke-width="1.4" fill="none" stroke-linecap="round"><path d="M0 22h64"/><path d="M0 42h64"/><path d="M20 0v64"/><path d="M42 0v64"/></g>' +
    '<g stroke="#ffffff" stroke-width="3.2" fill="none" stroke-linecap="round"><path d="M-2 30c13 0 18-11 31-11s20 9 37 6"/><path d="M30-2c3 14 1 27-6 39"/></g>' +
    '<path d="M-2 52c16-3 26-11 42-11" stroke="#efb526" stroke-width="2.1" fill="none" stroke-linecap="round"/>' +
  '</svg>';
}
function _bmThumbSat() {
  return '<svg viewBox="0 0 64 64" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">' +
    '<defs><linearGradient id="bm-sat-base" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#6b8a4f"/><stop offset="1" stop-color="#3a5533"/></linearGradient></defs>' +
    '<rect width="64" height="64" fill="url(#bm-sat-base)"/>' +
    '<path d="M2 6c12-5 22 3 22 14S14 42 4 36-2 11 2 6Z" fill="#496536" opacity=".85"/>' +
    '<path d="M40 0c8 6 16 4 24-2v22c-8 4-20 6-28-2-6-6-4-14 4-18Z" fill="#86994f" opacity=".9"/>' +
    '<path d="M26 46c10-7 24-4 32 5v13H30c-8-5-10-13-4-18Z" fill="#7c8f4a" opacity=".9"/>' +
    '<path d="M8 52c6-4 14-3 18 4v8H6c-4-5-3-9 2-12Z" fill="#5b7842" opacity=".8"/>' +
    '<path d="M-2 18c12 5 16 15 29 19s22-2 39 7" fill="none" stroke="#3d7ba1" stroke-width="4.2" stroke-linecap="round"/>' +
    '<path d="M-2 18c12 5 16 15 29 19s22-2 39 7" fill="none" stroke="#69abd2" stroke-width="1.4" stroke-linecap="round"/>' +
    '<circle cx="46" cy="24" r="6" fill="#caa96b" opacity=".55"/><circle cx="18" cy="30" r="5" fill="#caa96b" opacity=".4"/>' +
  '</svg>';
}
function _bmGlobeContinents() {
  return '<path d="M24 18C24 13 30 10 37 11c6 1 9 5 7 10-1 3 0 6-2 8-2 2-4 1-4-1 0-2-3-1-5 2-2 3-3 6-5 4-2-2-1-6-2-9-1-2-2-4-2-7z"/>' +
    '<path d="M30 34c2 1 3 2 4 3 1 1 1 2-1 2s-3-2-4-3z"/>' +
    '<path d="M37 37c4-2 9 1 8 7-1 6-4 11-7 13-3 2-4-2-2-7 2-4 0-8 1-10 .5-1 0-2 0-3z"/>' +
    '<path d="M29 11c3-2 7-1 7 1s-4 3-6 2z"/>' +
    '<path d="M44 46c2-1 4 0 4 2s-3 3-4 1z"/>';
}
function _bmThumbGlobe(isDark) {
  var defs, shadow, spot, dot;
  if (isDark) {
    defs = '<radialGradient id="bm-glo-o" cx=".36" cy=".28" r=".9"><stop offset="0" stop-color="#1d2c44"/><stop offset=".6" stop-color="#111a28"/><stop offset="1" stop-color="#080d15"/></radialGradient>' +
      '<radialGradient id="bm-glo-a" cx=".5" cy=".5" r=".5"><stop offset=".66" stop-color="#2f9bff" stop-opacity="0"/><stop offset=".83" stop-color="#2f9bff" stop-opacity=".4"/><stop offset=".95" stop-color="#5ab4ff" stop-opacity=".95"/><stop offset="1" stop-color="#7cc4ff" stop-opacity="0"/></radialGradient>' +
      '<radialGradient id="bm-glo-sp" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#ffffff" stop-opacity=".22"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></radialGradient>';
    shadow = '<ellipse cx="32" cy="53" rx="13.5" ry="3.6" fill="#000" opacity=".5"/>';
    spot = '<circle cx="22" cy="17" r="12" fill="url(#bm-glo-sp)"/>';
    dot = '#7cc4ff';
  } else {
    defs = '<radialGradient id="bm-glo-o" cx=".36" cy=".28" r=".9"><stop offset="0" stop-color="#ffffff"/><stop offset=".6" stop-color="#eef2f6"/><stop offset="1" stop-color="#cbd5e1"/></radialGradient>' +
      '<radialGradient id="bm-glo-a" cx=".5" cy=".5" r=".5"><stop offset=".68" stop-color="#2f9bff" stop-opacity="0"/><stop offset=".84" stop-color="#2f9bff" stop-opacity=".32"/><stop offset=".95" stop-color="#5ab4ff" stop-opacity=".85"/><stop offset="1" stop-color="#7cc4ff" stop-opacity="0"/></radialGradient>' +
      '<radialGradient id="bm-glo-sp" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#ffffff" stop-opacity=".6"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></radialGradient>';
    shadow = '<ellipse cx="32" cy="53" rx="13.5" ry="3.6" fill="#0b2740" opacity=".34"/>';
    spot = '<circle cx="22" cy="17" r="12" fill="url(#bm-glo-sp)"/>';
    dot = '#2b2f36';
  }
  return '<svg viewBox="0 0 64 64" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">' +
    '<defs>' + defs +
      '<pattern id="bm-glo-d" width="2.4" height="2.4" patternUnits="userSpaceOnUse"><circle cx="1.2" cy="1.2" r="0.57" fill="' + dot + '"/></pattern>' +
      '<clipPath id="bm-glo-c"><circle cx="32" cy="30" r="17"/></clipPath>' +
    '</defs>' +
    shadow +
    '<circle cx="32" cy="30" r="23" fill="url(#bm-glo-a)"/>' +
    '<circle cx="32" cy="30" r="17" fill="url(#bm-glo-o)"/>' +
    '<g clip-path="url(#bm-glo-c)">' + spot + '</g>' +
    '<g clip-path="url(#bm-glo-c)" transform="translate(32 30) scale(.829) translate(-32 -32)" fill="url(#bm-glo-d)">' + _bmGlobeContinents() + '</g>' +
    (isDark ? '' : '<g clip-path="url(#bm-glo-c)"><circle cx="32" cy="30" r="17" fill="none" stroke="#ffffff" stroke-opacity=".9" stroke-width="1.1"/></g>') +
  '</svg>';
}
function _bmCard(type, svg, key) {
  var label = (typeof t === 'function') ? (t(key) || key) : key;
  return '<button type="button" class="bm-card" data-basemap="' + type + '" aria-pressed="false"' +
    ' aria-label="' + label + '" data-i18n-aria-label="' + key + '">' +
    '<span class="bm-thumb">' + svg + '</span></button>';
}
var _bmThemeIsDark = null;
function applyBasemapTheme() {
  var isDark = (typeof isDarkMapTheme === 'function') ? isDarkMapTheme() : false;
  if (isDark === _bmThemeIsDark) return;
  _bmThemeIsDark = isDark;
  var thumb = document.querySelector('#basemap-stack .bm-card[data-basemap="globe"] .bm-thumb');
  if (thumb) thumb.innerHTML = _bmThumbGlobe(isDark);
}
function updateBasemapStack(type) {
  var stack = document.getElementById('basemap-stack');
  if (!stack) return;
  var order = ['map', 'satellite', 'globe'];
  var rest = order.filter(function (b) { return b !== type; });
  stack.querySelectorAll('.bm-card').forEach(function (c) {
    var b = c.getAttribute('data-basemap');
    c.classList.remove('front', 'back1', 'back2');
    if (b === type) c.classList.add('front');
    else if (b === rest[0]) c.classList.add('back1');
    else c.classList.add('back2');
    c.setAttribute('aria-pressed', b === type ? 'true' : 'false');
  });
  stack.setAttribute('data-active', type);
}
function buildBasemapStack() {
  var stack = document.getElementById('basemap-stack');
  if (!stack || stack.dataset.built === '1') return;
  stack.dataset.built = '1';
  stack.innerHTML =
    _bmCard('map', _bmThumbMap(), 'basemap_map') +
    _bmCard('satellite', _bmThumbSat(), 'basemap_satellite') +
    _bmCard('globe', _bmThumbGlobe((typeof isDarkMapTheme === 'function') && isDarkMapTheme()), 'basemap_globe');
  stack.querySelectorAll('.bm-card').forEach(function (c) {
    c.addEventListener('click', function (e) {
      e.stopPropagation();
      setBaseLayer(c.getAttribute('data-basemap'));
      stack.classList.remove('is-open');
    });
  });

  // Shared tooltip with the "tooltip open/close" motion: delayed in, travels
  // between cards, instant out.
  var tip = document.createElement('span');
  tip.className = 'bm-tip';
  tip.setAttribute('role', 'tooltip');
  tip.setAttribute('aria-hidden', 'true');
  stack.appendChild(tip);

  var hoverCapable = !(window.matchMedia && window.matchMedia('(hover: none)').matches);
  if (hoverCapable) {
    var hideTip = function () {
      tip.setAttribute('data-show', 'false');
      tip.setAttribute('aria-hidden', 'true');
    };
    var mapWrap = document.getElementById('map-wrap');
    var placeTip = function (card) {
      var label = card.getAttribute('aria-label') || card.getAttribute('data-basemap');
      tip.textContent = label;
      var sr = stack.getBoundingClientRect();
      var cr = card.getBoundingClientRect();
      var x = (cr.left - sr.left) + cr.width / 2 - tip.offsetWidth / 2;
      if (mapWrap) {
        var wr = mapWrap.getBoundingClientRect();
        var absLeft = sr.left + x;
        absLeft = Math.max(wr.left + 6, Math.min(wr.right - 6 - tip.offsetWidth, absLeft));
        x = absLeft - sr.left;
      }
      tip.style.setProperty('--bm-tip-x', x + 'px');
      tip.setAttribute('data-show', 'true');
      tip.setAttribute('aria-hidden', 'false');
    };
    stack.querySelectorAll('.bm-card').forEach(function (c) {
      c.addEventListener('pointerenter', function () { placeTip(c); });
    });
    stack.addEventListener('pointerleave', hideTip);
  }

  if (window.matchMedia && window.matchMedia('(hover: none)').matches) {
    stack.addEventListener('click', function () { stack.classList.toggle('is-open'); });
  }
  updateBasemapStack(typeof activeBase !== 'undefined' ? activeBase : 'map');
}
buildBasemapStack();
applyBasemapTheme();

// ── SET BASE LAYER ──
function setBaseLayer(type) {
  var mapEl = document.getElementById('map');
  var globeEl = document.getElementById('globe');
  var globeAtmo = document.getElementById('globe-atmo');

  // P2.9: Animated transition between 2D and 3D
  var previousBase = activeBase;
  var isGoing3D = (type === 'globe');
  var isLeaving3D = (previousBase === 'globe' && type !== 'globe');
  activeBase = type;

  if (isGoing3D) {
    // Fade out map, then show globe
    mapEl.style.transition = 'opacity 0.2s ease';
    mapEl.style.opacity = '0';
    setTimeout(function() {
      mapEl.style.display = 'none';
      globeEl.style.display = 'block';
      globeAtmo.style.display = 'block';
      document.getElementById('map-bottom-bar').style.display = 'none';
      globeEl.style.opacity = '0';
      globeEl.style.transition = 'opacity 0.2s ease';
      if (!globeMap) { requestAnimationFrame(function(){ initGlobe(); }); }
      else { requestAnimationFrame(function(){ 
        var c = map.getCenter();
        try{ globeMap.setCenter([c.lng, c.lat]); globeMap.setZoom(Math.max(1.2, Math.min(map.getZoom(), 2.2))); }catch(e){}
        globeMap.resize(); syncToGlobe(); 
      }); }
      requestAnimationFrame(function() { globeEl.style.opacity = '1'; });
    }, 200);
  } else if (isLeaving3D) {
    // Fade out globe, then show map
    globeEl.style.transition = 'opacity 0.2s ease';
    globeEl.style.opacity = '0';
    setTimeout(function() {
      globeEl.style.display = 'none';
      globeAtmo.style.display = 'none';
      if (spinActive) toggleSpin();
      if (typeof hideGlobeHand === 'function') hideGlobeHand();
      document.getElementById('globe-spin-indicator').style.display = 'none';
      mapEl.style.display = 'block';
      document.getElementById('map-bottom-bar').style.display = 'flex';
      mapEl.style.opacity = '0';
      mapEl.style.transition = 'opacity 0.2s ease';
      if (type === 'map') { map.removeLayer(tileSat); tileMap.addTo(map); }
      else { map.removeLayer(tileMap); tileSat.addTo(map); }
      scheduleManaBasemapAttributionSync();
      setTimeout(function(){ map.invalidateSize(); }, 50);
      if (globeMap) {
        var c = globeMap.getCenter();
        map.setView([c.lat, c.lng], Math.min(18, Math.round(globeMap.getZoom()) + 1));
      }
      requestAnimationFrame(function() { mapEl.style.opacity = '1'; });
    }, 200);
  } else {
    // Switching between map/satellite (no globe involved)
    if (type === 'map') { map.removeLayer(tileSat); tileMap.addTo(map); }
    else { map.removeLayer(tileMap); tileSat.addTo(map); }
    scheduleManaBasemapAttributionSync();
    setTimeout(function(){ map.invalidateSize(); }, 50);
  }
  setMapThemeTiles();
  updateBasemapStack(type);
  if (typeof updateMapPillbar === 'function') updateMapPillbar(type);
  if (typeof updateMinimapVisibility === 'function') updateMinimapVisibility();
  _tileLabelRetries = 0;
  _retryTileLabelHide();
}

// ── ENRICHED GEOJSON (shared utility) ──
function getEnrichedGeoJSON() {
  const features = [];
  // Export every layer on the map, plus the ones hidden manually with the eye
  // button (removed from the map but still part of the project). Hidden layers
  // are flagged with _manaGroupHidden so they can be restored on reload.
  const exportLayers = [];
  drawnItems.eachLayer(function(l) { exportLayers.push(l); });
  for (const gid in _manaGroupMeta) {
    const meta = _manaGroupMeta[gid];
    if (meta && meta.visible === false) {
      meta.allLayers.forEach(function(l) { if (!drawnItems.hasLayer(l)) exportLayers.push(l); });
    }
  }
  exportLayers.forEach(function(l) {
    const f = l.toGeoJSON();
    // Merge attribute table data (_manaProperties) into exported properties
    // Start from toGeoJSON() base (may have original import props), then overlay edits
    if (l._manaProperties) {
      const mp = l._manaProperties;
      for (const k in mp) {
        // Skip internal metadata keys
        if (k.startsWith('_') || k === 'bbox') continue;
        if (mp[k] !== null && mp[k] !== undefined) {
          f.properties[k] = mp[k];
        }
      }
    }
    // Set color and name last (these are Maña-specific display properties)
    const isMarkerLayer = (l instanceof L.Marker);
    const isAreaLayer = (l instanceof L.Polygon);
    const borderColor = (l.options && l.options.color) ? l.options.color : null;
    const fillColor = (l.options && l.options.fillColor) ? l.options.fillColor : null;
    // En polígonos `_manaColor` es el relleno (el borde va en `_manaBorderColor`);
    // en líneas el trazo ES el dato y en puntos el color del marcador.
    const layerColor = isAreaLayer
      ? (fillColor || l._manaColor || borderColor || '#e8b86d')
      : (l._manaColor || fillColor || borderColor || '#e8b86d');
    f.properties.color = layerColor;
    f.properties._manaColor = layerColor;
    if (!isMarkerLayer && borderColor) f.properties._manaBorderColor = borderColor;
    if (!isMarkerLayer && l.options && typeof l.options.fillOpacity === 'number') f.properties._manaFillOpacity = l.options.fillOpacity;
    if (l instanceof L.Marker) {
      f.properties.markerType = l._manaMarkerType || markerType || 'circle';
      f.properties._manaMarkerType = f.properties.markerType;
    }
    f.properties.name = l._manaName || f.properties.name || t('generic_element');
    f.properties._manaName = f.properties.name;
    if (l._manaGroupId) f.properties._manaGroupId = l._manaGroupId;
    if (l._manaGroupName) f.properties._manaGroupName = l._manaGroupName;
    if (l.options && typeof l.options.weight !== 'undefined') f.properties._manaWeight = l.options.weight;
    if (l.options && typeof l.options.opacity !== 'undefined') f.properties._manaOpacity = l.options.opacity;
    if (l._manaGroupId && _manaGroupMeta[l._manaGroupId] && _manaGroupMeta[l._manaGroupId].geometryType) {
      f.properties._manaGeometryType = _manaGroupMeta[l._manaGroupId].geometryType;
    }
    if (l._manaGroupId && _manaGroupMeta[l._manaGroupId] && _manaGroupMeta[l._manaGroupId].labelStyle) {
      f.properties._manaLabelStyle = _normalizeLabelStyle(_manaGroupMeta[l._manaGroupId].labelStyle);
    }
    if (l._manaGroupId && _manaGroupMeta[l._manaGroupId] && _manaGroupMeta[l._manaGroupId].visible === false) {
      // Clone properties: Leaflet's toGeoJSON() reuses layer.feature.properties
      // by reference, so mutating it would leak the flag onto the layer itself.
      f.properties = Object.assign({}, f.properties, { _manaGroupHidden: true });
    }
    features.push(f);
  });
  const out = { type: 'FeatureCollection', features: features };
  // AI-12: leyenda declarada (legendKey/legendTitle/legendFormat) como
  // miembro externo de GeoJSON, para que exportaciones y `buildLegendForKey`
  // puedan reconstruir la misma leyenda que el documento publicado.
  const legend = (typeof window !== 'undefined') ? window.MANA_LOADED_LEGEND : null;
  if (legend && (legend.key || legend.legendKey)) {
    const key = legend.key || legend.legendKey;
    out.legendKey = key;
    out.legendTitle = legend.title || legend.legendTitle || key;
    out.legendFormat = legend.format || legend.legendFormat || 'number';
  }
  // AI-13: metadatos del mapa (título, descripción, fuente y fecha) como
  // miembros externos del GeoJSON para que viajen en exportaciones y guarden
  // en el documento del mapa.
  let meta = null;
  if (typeof getMapMetadata === 'function') {
    try { meta = getMapMetadata(); } catch (e) { meta = null; }
  }
  if (!meta) {
    const store = (typeof window !== 'undefined' && window.MANA_MAP_META) ? window.MANA_MAP_META : {};
    const projInput = (typeof document !== 'undefined') ? document.getElementById('project-name-input') : null;
    meta = {
      title: (projInput && projInput.value ? projInput.value.trim() : '') || store.title || '',
      description: store.description || '',
      dataSource: store.dataSource || '',
      dataDate: store.dataDate || ''
    };
  }
  if (meta.title) out.title = String(meta.title);
  if (meta.description) out.description = String(meta.description);
  if (meta.dataSource) out.dataSource = String(meta.dataSource);
  if (meta.dataDate) out.dataDate = String(meta.dataDate);
  return out;
}

// ── P1.3: Get current GeoJSON for AI context ──
function getCurrentGeoJSON() {
  const features = [];
  drawnItems.eachLayer(function(l) {
    const f = l.toGeoJSON();
    f.properties.name = l._manaName || f.properties.name || t('generic_element');
    f.properties.color = (l instanceof L.Marker) ? (l._manaColor || '#e8b86d') : (l.options.color || '#e8b86d');
    features.push(f);
  });
  return { type: 'FeatureCollection', features: features };
}

// ── MOUSE COORDS WITH DMS TOGGLE ──
let _coordFormat = localStorage.getItem('mana-coords-format') || 'DD';

function _toDMS(deg, isLat) {
  const abs = Math.abs(deg);
  const d = Math.floor(abs);
  const mf = (abs - d) * 60;
  const m = Math.floor(mf);
  const s = ((mf - m) * 60).toFixed(1);
  const dir = isLat ? (deg >= 0 ? 'N' : 'S') : (deg >= 0 ? 'E' : 'W');
  return d + '\u00B0' + String(m).padStart(2, '0') + '\'' + String(s).padStart(4, '0') + '"' + dir;
}

function _formatCoords(lat, lng) {
  if (_coordFormat === 'DMS') {
    return _toDMS(lat, true) + '  ' + _toDMS(lng, false);
  }
  return lat.toFixed(5) + '\u00B0N  ' + lng.toFixed(5) + '\u00B0E';
}

function toggleCoordsFormat() {
  _coordFormat = _coordFormat === 'DD' ? 'DMS' : 'DD';
  localStorage.setItem('mana-coords-format', _coordFormat);
  const btn = document.getElementById('coords-format-btn');
  if (btn) btn.textContent = _coordFormat === 'DD' ? 'DMS' : 'DD';
}

map.on('mousemove', e => {
  document.getElementById('mouse-coords').textContent = _formatCoords(e.latlng.lat, e.latlng.lng);
});
map.on('mouseout', () => {
  document.getElementById('mouse-coords').textContent = '\u2014 , \u2014';
});

// ── MINIMAP (situational thumbnail below the coordinates) ──
const MINIMAP_MIN_ZOOM = 8;      // solo aparece a partir de esta escala
const MINIMAP_ZOOM_OFFSET = 4;   // cuánto se aleja respecto al mapa principal

let _minimap = null;
let _minimapGL = null;
let _minimapDrawn = null;
let _minimapDrawnRenderer = null;
let _minimapRaf = 0;
let _minimapFeatureRaf = 0;
let _minimapSyncing = false;
let _minimapStyleKey = '';
let _minimapZoomDelta = MINIMAP_ZOOM_OFFSET;

function _minimapZoomFor(mainZoom) {
  return Math.max(1, Math.min(11, Math.round(mainZoom - _minimapZoomDelta)));
}

function _minimapStepZoom(step) {
  if (!_minimap) return;
  var next = Math.max(1, Math.min(11, _minimap.getZoom() + step));
  if (next !== _minimap.getZoom()) _minimap.setZoom(next);
}

function _minimapShouldShow() {
  return typeof activeBase !== 'undefined'
    && activeBase !== 'globe'
    && map.getZoom() >= MINIMAP_MIN_ZOOM;
}

function _minimapStyleKeyFor() {
  if (activeBase === 'satellite') return 'satellite';
  return isDarkMapTheme() ? 'dark' : 'light';
}

function _minimapStyle() {
  if (activeBase === 'satellite') {
    var tileUrl = (window.MANA_BASEMAPS && window.MANA_BASEMAPS.getSatelliteTileUrl)
      ? window.MANA_BASEMAPS.getSatelliteTileUrl()
      : 'https://mt1.google.com/vt/lyrs=s&x={x}&y={y}&z={z}';
    return {
      version: 8,
      sources: { sat: { type: 'raster', tiles: [tileUrl], tileSize: 256 } },
      layers: [{ id: 'sat', type: 'raster', source: 'sat' }]
    };
  }
  return getManaBasemapStyleUrl(isDarkMapTheme());
}

function updateMinimapStyle() {
  if (!_minimapGL || !_minimapGL.getMaplibreMap) return;
  var key = _minimapStyleKeyFor();
  if (key === _minimapStyleKey) return;
  _minimapStyleKey = key;
  var gl = _minimapGL.getMaplibreMap();
  if (gl && gl.setStyle) gl.setStyle(_minimapStyle());
}

function refreshMinimapFeatures() {
  if (!_minimapDrawn || typeof drawnItems === 'undefined') return;
  _minimapDrawn.clearLayers();
  drawnItems.eachLayer(function(layer) {
    if (!layer || typeof layer.toGeoJSON !== 'function') return;
    var geo;
    try { geo = layer.toGeoJSON(); } catch (e) { return; }
    var opts = layer.options || {};
    var baseColor = layer._manaColor || opts.color || opts.fillColor || '#e8b86d';
    var geoLayer = L.geoJSON(geo, {
      pointToLayer: function(feature, latlng) {
        return L.circleMarker(latlng, {
          pane: 'minimapDrawnPane',
          renderer: _minimapDrawnRenderer,
          radius: 2.4,
          color: '#1a1a1a',
          weight: 0.8,
          fill: true,
          fillColor: baseColor,
          fillOpacity: 1,
          interactive: false
        });
      },
      style: function(feature) {
        var geomType = (feature && feature.geometry && feature.geometry.type) || '';
        var isArea = geomType.indexOf('Polygon') !== -1;
        return {
          pane: 'minimapDrawnPane',
          renderer: _minimapDrawnRenderer,
          color: opts.color || baseColor,
          weight: Math.max(1, Math.min(2.4, opts.weight || 2)),
          opacity: opts.opacity == null ? 0.9 : opts.opacity,
          fillColor: opts.fillColor || baseColor,
          fillOpacity: isArea ? Math.min(0.5, opts.fillOpacity == null ? 0.35 : opts.fillOpacity) : 0,
          dashArray: opts.dashArray || null,
          interactive: false
        };
      }
    });
    _minimapDrawn.addLayer(geoLayer);
  });
}

function _scheduleMinimapFeatures() {
  if (_minimapFeatureRaf) return;
  _minimapFeatureRaf = requestAnimationFrame(function() {
    _minimapFeatureRaf = 0;
    refreshMinimapFeatures();
  });
}

function updateMinimap() {
  if (!_minimap || typeof map === 'undefined' || !map) return;
  var el = document.getElementById('minimap');
  if (el && el.style.display === 'none') return;
  const center = map.getCenter();
  _minimapSyncing = true;
  _minimap.setView(center, _minimapZoomFor(map.getZoom()), { animate: false });
  _minimapSyncing = false;
}

function _scheduleMinimapUpdate() {
  if (_minimapRaf) return;
  _minimapRaf = requestAnimationFrame(function() {
    _minimapRaf = 0;
    updateMinimap();
  });
}

function updateMinimapVisibility() {
  var el = document.getElementById('minimap');
  if (!el) return;
  var show = _minimapShouldShow();
  el.style.display = show ? '' : 'none';
  el.setAttribute('aria-hidden', show ? 'false' : 'true');
  if (!show) return;
  if (!_minimap) initMinimap();
  else _scheduleMinimapUpdate();
}

function initMinimap() {
  const el = document.getElementById('minimap-canvas');
  if (!el || typeof L === 'undefined' || !L.map || !map) return;
  if (!L.maplibreGL) return;
  _minimap = L.map(el, {
    zoomControl: false,
    attributionControl: false,
    dragging: false,
    touchZoom: false,
    doubleClickZoom: false,
    scrollWheelZoom: false,
    boxZoom: false,
    keyboard: false,
    zoomAnimation: false,
    fadeAnimation: false,
    markerZoomAnimation: false,
    minZoom: 1,
    maxZoom: 11,
    maxBounds: [[-86, -180], [86, 180]],
    maxBoundsViscosity: 1,
    worldCopyJump: false
  }).setView(map.getCenter(), _minimapZoomFor(map.getZoom()));

  _minimap.createPane('minimapDrawnPane');
  _minimap.getPane('minimapDrawnPane').style.zIndex = 410;
  _minimapDrawnRenderer = L.svg({ pane: 'minimapDrawnPane' });

  _minimapStyleKey = _minimapStyleKeyFor();
  _minimapGL = L.maplibreGL({
    style: _minimapStyle(),
    renderWorldCopies: true,
    interactive: false
  }).addTo(_minimap);
  _minimapDrawn = L.layerGroup().addTo(_minimap);
  _minimap.on('zoomend', function() {
    if (_minimapSyncing) return;
    _minimapZoomDelta = Math.max(1, Math.min(9, Math.round(map.getZoom() - _minimap.getZoom())));
  });

  // Wheel/double-click zoom around the minimap center only: the yellow frame
  // stays fixed in the middle and the view never pans to the sides.
  var wheelLocked = false;
  el.addEventListener('wheel', function(e) {
    e.preventDefault();
    e.stopPropagation();
    if (wheelLocked) return;
    wheelLocked = true;
    _minimapStepZoom(e.deltaY < 0 ? 1 : -1);
    setTimeout(function() { wheelLocked = false; }, 140);
  }, { passive: false });
  el.addEventListener('dblclick', function(e) {
    e.preventDefault();
    e.stopPropagation();
    _minimapStepZoom(1);
  });

  if (typeof drawnItems !== 'undefined' && drawnItems.on) {
    drawnItems.on('layeradd layerremove', function(e) {
      if (e && e.layer && e.layer.on) e.layer.on('edit dragend', _scheduleMinimapFeatures);
      _scheduleMinimapFeatures();
    });
    drawnItems.eachLayer(function(layer) {
      if (layer && layer.on) layer.on('edit dragend', _scheduleMinimapFeatures);
    });
  }

  refreshMinimapFeatures();
  updateMinimap();
}

map.on('move zoom', _scheduleMinimapUpdate);
map.on('zoomend', updateMinimapVisibility);
map.on('draw:edited draw:deleted', _scheduleMinimapFeatures);
map.on('editable:vertex:drag editable:vertex:new editable:vertex:deleted', _scheduleMinimapFeatures);
map.on('resize', function() {
  _scheduleMinimapUpdate();
  updateMinimapVisibility();
});

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', updateMinimapVisibility);
} else {
  updateMinimapVisibility();
}

// ── Zoom-based label visibility ──
const LABEL_MIN_ZOOM = 0;

function _updateLabelVisibility() {
  if (!map) return;
  const pane = map.getPane('manaLabelsPane');
  if (!pane) return;
  pane.style.display = map.getZoom() >= LABEL_MIN_ZOOM ? '' : 'none';
}

map.on('zoomend', function() {
  _updateLabelVisibility();
  _declutterLabels();
});
map.on('resize', _declutterLabels);
_updateLabelVisibility();

// ── Hide basemap tile labels when zoomed out ──
const TILE_LABEL_MIN_ZOOM = 8;

const _tileLabelLayerIds = [
  'place_city','place_city_large','place_town','place_village','place_suburb',
  'place_capital','place_state','place_country_major','place_country_minor',
  'place_country_other','place_other','water_name',
  'label_city','label_city_1','label_city_2','label_city_3',
  'label_city_capital','label_city_capital_1','label_city_capital_2','label_city_capital_3',
  'label_town','label_village','label_state','label_other',
  'label_country_1','label_country_2','label_country_3',
];

function _getActiveGLMap() {
  var baseLayer = activeBase === 'satellite' ? tileSat : tileMap;
  if (!baseLayer || !baseLayer.getMaplibreMap) return null;
  return baseLayer.getMaplibreMap();
}

function _mapHasOwnLabels() {
  var has = false;
  try {
    if (typeof drawnItems !== 'undefined' && drawnItems) {
      drawnItems.eachLayer(function (l) {
        if (has) return;
        var f = l.feature;
        if (!f && l.toGeoJSON) { try { f = l.toGeoJSON(); } catch (e) {} }
        var p = f && f.properties;
        if (p && (p._manaName != null || p._manaLabelStyle)) has = true;
      });
    }
  } catch (e) {}
  return has;
}

function _applyTileLabelVisibilityOn(glMap) {
  if (!glMap || !glMap.isStyleLoaded || !glMap.isStyleLoaded()) return;
  // Con etiquetas propias del mapa (polígonos con `_manaName`) se ocultan
  // SIEMPRE las del basemap, a cualquier zoom: si no, salen dos veces
  // (double tagging). Sin etiquetas propias, solo se ocultan a zoom bajo.
  var hide = _mapHasOwnLabels() || glMap.getZoom() < TILE_LABEL_MIN_ZOOM;
  var vis = hide ? 'none' : 'visible';
  for (var i = 0; i < _tileLabelLayerIds.length; i++) {
    try {
      var id = _tileLabelLayerIds[i];
      if (glMap.getLayer(id)) glMap.setLayoutProperty(id, 'visibility', vis);
    } catch(e) {}
  }
}

function _updateTileLabelVisibility() {
  if (!map) return;
  // En el globo 3D MapLibre deforma/recorta las etiquetas del basemap cerca del
  // limbo de la esfera (p. ej. «Canadá» aparece mutilado). Se aplica la misma
  // regla que en 2D (etiquetas del basemap solo a partir de zoom 8) para dejar
  // la vista de conjunto limpia; el globo dibuja las etiquetas del propio mapa.
  if (activeBase === 'globe') {
    if (typeof globeMap !== 'undefined' && globeMap) _applyTileLabelVisibilityOn(globeMap);
    return;
  }
  _applyTileLabelVisibilityOn(_getActiveGLMap());
}

// Retry until style is loaded (handles race conditions)
var _tileLabelRetries = 0;
function _retryTileLabelHide() {
  _updateTileLabelVisibility();
  if (++_tileLabelRetries < 30) setTimeout(_retryTileLabelHide, 300);
}

map.on('zoomend', _updateTileLabelVisibility);
_retryTileLabelHide();

// Init coords format button text on load
document.addEventListener('DOMContentLoaded', () => {
  const btn = document.getElementById('coords-format-btn');
  if (btn) btn.textContent = _coordFormat === 'DD' ? 'DMS' : 'DD';
});

// ── LIVE LOCATION (GPS) ──
// Watches the device position and draws a blue dot + accuracy ring on top of
// the map. These layers live outside drawnItems, so they are never saved,
// exported nor counted in stats.
let _locateWatchId = null;
let _locateMarker = null;
let _locateAccuracy = null;
let _globeLocateMarker = null;

function _setLocateButtonState(state) {
  const btn = document.getElementById('locate-btn');
  if (!btn) return;
  btn.classList.toggle('active', state === 'active');
  btn.classList.toggle('locating', state === 'locating');
  btn.setAttribute('aria-pressed', state === 'active' ? 'true' : 'false');
}

function _clearLocateLayers() {
  if (_locateMarker) { map.removeLayer(_locateMarker); _locateMarker = null; }
  if (_locateAccuracy) { map.removeLayer(_locateAccuracy); _locateAccuracy = null; }
  if (_globeLocateMarker) { try { _globeLocateMarker.remove(); } catch (e) {} _globeLocateMarker = null; }
}

function stopLiveLocation() {
  if (_locateWatchId !== null && navigator.geolocation) {
    navigator.geolocation.clearWatch(_locateWatchId);
  }
  _locateWatchId = null;
  _clearLocateLayers();
  _setLocateButtonState('idle');
}

function _onLocationUpdate(pos) {
  const lat = pos.coords.latitude;
  const lng = pos.coords.longitude;
  const acc = pos.coords.accuracy || 0;
  const isFirst = !_locateMarker;

  if (isFirst) {
    _locateAccuracy = L.circle([lat, lng], {
      radius: acc, color: '#e8b86d', weight: 1, opacity: 0.45,
      fillColor: '#e8b86d', fillOpacity: 0.12, interactive: false
    }).addTo(map);
    _locateMarker = L.circleMarker([lat, lng], {
      radius: 7, color: '#ffffff', weight: 3,
      fillColor: '#e8b86d', fillOpacity: 1, interactive: false
    }).addTo(map);
    _locateMarker.bringToFront();
    map.setView([lat, lng], Math.max(map.getZoom(), 15));
    _setLocateButtonState('active');
    if (typeof showToast === 'function') showToast(t('locate_live_active'));
  } else {
    _locateMarker.setLatLng([lat, lng]);
    _locateAccuracy.setLatLng([lat, lng]);
    _locateAccuracy.setRadius(acc);
  }
  // También en el globo 3D: marcador + giro del globo a la ubicación (sin
  // forzar el cambio a 2D).
  _updateGlobeLocate(lat, lng);
}

function _updateGlobeLocate(lat, lng) {
  if (typeof globeMap === 'undefined' || !globeMap || typeof maplibregl === 'undefined') return;
  try {
    if (!_globeLocateMarker) {
      _globeLocateMarker = new maplibregl.Marker({ color: '#e8b86d' })
        .setLngLat([lng, lat]).addTo(globeMap);
    } else {
      _globeLocateMarker.setLngLat([lng, lat]);
    }
    globeMap.easeTo({ center: [lng, lat], duration: 1000, essential: false });
  } catch (e) {}
}

function _onLocationError(err, highAccuracy) {
  // Keep the last known position if a transient error arrives after a fix.
  if (_locateMarker) return;

  // Desktop browsers (Safari in particular) often fail when asked for high
  // accuracy without a precise source. Retry once with network accuracy.
  if (highAccuracy && _locateWatchId !== null && err && (err.code === 2 || err.code === 3)) {
    navigator.geolocation.clearWatch(_locateWatchId);
    _locateWatchId = null;
    _startLocateWatch(false);
    return;
  }

  stopLiveLocation();
  let key = 'locate_unavailable';
  if (err && err.code === 1) key = 'locate_denied';
  else if (err && err.code === 3) key = 'locate_timeout';
  if (typeof showToast === 'function') showToast(t(key));
}

function _startLocateWatch(highAccuracy) {
  _locateWatchId = navigator.geolocation.watchPosition(
    _onLocationUpdate,
    function(err) { _onLocationError(err, highAccuracy); },
    {
      enableHighAccuracy: highAccuracy,
      maximumAge: highAccuracy ? 5000 : 30000,
      timeout: highAccuracy ? 15000 : 60000
    }
  );
}

function toggleLiveLocation() {
  if (_locateWatchId !== null) {
    stopLiveLocation();
    if (typeof showToast === 'function') showToast(t('locate_stopped'));
    return;
  }
  if (!navigator.geolocation) {
    if (typeof showToast === 'function') showToast(t('locate_unsupported'));
    return;
  }
  if (window.isSecureContext === false) {
    if (typeof showToast === 'function') showToast(t('locate_insecure'));
    return;
  }
  _setLocateButtonState('locating');
  if (typeof showToast === 'function') showToast(t('locate_locating'));
  _startLocateWatch(true);
}

// Mount the locate button as a Leaflet control so it sits beside the
// attribution tag in the bottom-right corner.
const ManaLocateControl = L.Control.extend({
  options: { position: 'bottomright' },
  onAdd: function() {
    // Guard against a stale button left in the DOM by a cached (pre-service
    // worker) HTML build.
    var stale = document.getElementById('locate-btn');
    if (stale && stale.parentNode) stale.parentNode.removeChild(stale);
    var wrap = L.DomUtil.create('div', 'mana-locate-control');
    wrap.innerHTML =
      '<button id="locate-btn" type="button" onclick="toggleLiveLocation()" title="Mi ubicaci\u00f3n" aria-label="Mi ubicaci\u00f3n" aria-pressed="false" data-i18n-title="locate_title" data-i18n-aria-label="locate_title">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2.6" fill="currentColor" stroke="none"/><line x1="12" y1="1.5" x2="12" y2="6"/><line x1="12" y1="18" x2="12" y2="22.5"/><line x1="1.5" y1="12" x2="6" y2="12"/><line x1="18" y1="12" x2="22.5" y2="12"/></svg>' +
      '</button>';
    L.DomEvent.disableClickPropagation(wrap);
    L.DomEvent.disableScrollPropagation(wrap);
    return wrap;
  }
});
// El localizador vive en el pillbar (#locate-btn), que se crea en el HTML.

// ── RESIZE HANDLES ──
// Unified resize + collapse system for left (sidebar) and right (chat) panels.
// Both support drag (mouse + touch), dblclick collapse/expand, and localStorage persistence.

(function () {
  var TOOLBAR_W = 52;
  var MIN_W = TOOLBAR_W, MAX_W = 520;
  var DEFAULT_LEFT = 288; // toolbar(52) + panel(236)
  var DEFAULT_RIGHT = 320;
  var app = document.getElementById('app');

  // Saved widths for restore after collapse
  var _prevLeft = parseInt(localStorage.getItem('mana_sidebar_width')) || DEFAULT_LEFT;
  if (_prevLeft <= TOOLBAR_W) _prevLeft = DEFAULT_LEFT;
  var _prevRight = parseInt(localStorage.getItem('mana_chat_width')) || DEFAULT_RIGHT;

  // ────── HELPERS ──────
  function getX(e) {
    return e.touches ? e.touches[0].clientX : e.clientX;
  }

  function persist(key, val) {
    try { localStorage.setItem(key, String(Math.round(val))); } catch (e) {}
  }

  // MapLibre has no way to read the pixels missing after a container grows.
  // Force a full repaint of the GL bridge so no grey gap is left behind.
  function forceMapRepaint() {
    if (typeof activeBase !== 'undefined' && activeBase === 'globe' &&
        typeof globeMap !== 'undefined' && globeMap && typeof globeMap.resize === 'function') {
      try {
        globeMap.resize();
        if (typeof globeMap.triggerRepaint === 'function') globeMap.triggerRepaint();
      } catch (e) {}
    }
    if (typeof map === 'undefined' || !map) return;
    map.invalidateSize();
    // El puente maplibre-gl-leaflet redimensiona su canvas con una rutina
    // pensada para el fin de un zoom, que deja el basemap desplazado respecto a
    // Leaflet cuando cambia el layout (abrir/cerrar barras, resize). Repetimos
    // su dimensionado + update para que la capa GL quede alineada al píxel.
    if (typeof activeBase === 'undefined' || activeBase !== 'globe') {
      var baseLayer = (typeof activeBase !== 'undefined' && activeBase === 'satellite') ? tileSat : tileMap;
      if (baseLayer && typeof baseLayer.getMaplibreMap === 'function') {
        var gl = baseLayer.getMaplibreMap();
        try { if (typeof baseLayer._resizeContainer === 'function') baseLayer._resizeContainer(); } catch (e) {}
        try { if (gl && typeof gl.resize === 'function') gl.resize(); } catch (e) {}
        try { if (typeof baseLayer._update === 'function') baseLayer._update(); } catch (e) {}
        try { if (gl && typeof gl.triggerRepaint === 'function') gl.triggerRepaint(); } catch (e) {}
      }
    }
  }
  window.manaForceMapRepaint = forceMapRepaint;

  function getSidebarWidth() {
    var sb = document.getElementById('sidebar');
    return sb ? sb.getBoundingClientRect().width : DEFAULT_LEFT;
  }

  function getChatWidth() {
    return parseInt(getComputedStyle(app).getPropertyValue('--right-w')) || DEFAULT_RIGHT;
  }

  // ────── LEFT HANDLE (sidebar) ──────
  function initLeftHandle() {
    var handle = document.getElementById('handle-left');
    if (!handle) return;
    if (window.matchMedia && window.matchMedia('(max-width: 768px)').matches) return;
    var sidebar = document.getElementById('sidebar');
    if (!sidebar) return;
    var startX, startW, collapsed = false;

    function collapseSidebar() {
      if (collapsed) return;
      _prevLeft = getSidebarWidth() > TOOLBAR_W ? getSidebarWidth() : DEFAULT_LEFT;
      persist('mana_sidebar_width', TOOLBAR_W);
      sidebar.classList.add('collapsing', 'sidebar-toolbar-only');
      sidebar.style.width = TOOLBAR_W + 'px';
      sidebar.style.overflow = 'hidden';
      handle.classList.add('handle-collapsed');
      handle.title = 'Doble clic para expandir';
      collapsed = true;
      setTimeout(function () { sidebar.classList.remove('collapsing'); forceMapRepaint(); }, 220);
    }

    function expandSidebar() {
      if (!collapsed) return;
      var w = _prevLeft > TOOLBAR_W ? _prevLeft : DEFAULT_LEFT;
      persist('mana_sidebar_width', w);
      sidebar.classList.add('collapsing');
      sidebar.style.width = w + 'px';
      handle.classList.remove('handle-collapsed');
      handle.title = '';
      collapsed = false;
      setTimeout(function () {
        sidebar.classList.remove('collapsing', 'sidebar-toolbar-only');
        sidebar.style.overflow = '';
        forceMapRepaint();
      }, 220);
    }

    // Restore persisted width
    var saved = parseInt(localStorage.getItem('mana_sidebar_width'));
    if (saved === 0 || (saved > 0 && saved <= TOOLBAR_W)) {
      collapsed = true;
      sidebar.style.width = TOOLBAR_W + 'px';
      sidebar.style.overflow = 'hidden';
      sidebar.classList.add('sidebar-toolbar-only');
      handle.classList.add('handle-collapsed');
      handle.title = t('dblclick_expand');
    } else if (saved > TOOLBAR_W) {
      sidebar.style.width = saved + 'px';
      _prevLeft = saved;
    }

    // ── Drag ──
    function onStart(e) {
      if (collapsed) return;
      e.preventDefault();
      handle.classList.add('dragging');
      startX = getX(e);
      startW = getSidebarWidth();

      function onMove(ev) {
        var dx = getX(ev) - startX;
        var nw = Math.max(MIN_W, Math.min(MAX_W, startW + dx));
        sidebar.style.width = nw + 'px';
        sidebar.classList.toggle('sidebar-toolbar-only', nw <= TOOLBAR_W);
        forceMapRepaint();
      }
      function onEnd() {
        handle.classList.remove('dragging');
        var w = getSidebarWidth();
        if (w <= TOOLBAR_W) {
          _prevLeft = startW > TOOLBAR_W ? startW : _prevLeft;
          w = TOOLBAR_W;
          sidebar.style.width = TOOLBAR_W + 'px';
          sidebar.style.overflow = 'hidden';
          sidebar.classList.add('sidebar-toolbar-only');
          handle.classList.add('handle-collapsed');
          handle.title = 'Doble clic para expandir';
          collapsed = true;
        } else {
          _prevLeft = w;
          sidebar.style.overflow = '';
          sidebar.classList.remove('sidebar-toolbar-only');
          handle.classList.remove('handle-collapsed');
          handle.title = '';
        }
        persist('mana_sidebar_width', w);
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onEnd);
        document.removeEventListener('touchmove', onMove);
        document.removeEventListener('touchend', onEnd);
        // El último frame del layout puede llegar después del mouseup: repinta
        // cuando el contenedor ya tiene su tamaño definitivo para que el fondo
        // (MapLibre) y las capas vectoriales no queden desalineados.
        requestAnimationFrame(function () {
          forceMapRepaint();
          setTimeout(forceMapRepaint, 120);
        });
      }
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onEnd);
      document.addEventListener('touchmove', onMove, { passive: false });
      document.addEventListener('touchend', onEnd);
    }

    handle.addEventListener('mousedown', onStart);
    handle.addEventListener('touchstart', onStart, { passive: false });

    // ── Double-click collapse/expand ──
    handle.addEventListener('dblclick', function () {
      if (!collapsed) collapseSidebar();
      else expandSidebar();
    });
  }

  // ────── RIGHT HANDLE (chat) ──────
  function initRightHandle() {
    var handle = document.getElementById('handle-right');
    if (!handle) return;
    var chat = document.getElementById('chat-panel');
    if (!chat) return;
    var startX, startW, collapsed = false;

    function collapseChat() {
      if (collapsed) return;
      _prevRight = getChatWidth();
      persist('mana_chat_width', 0);
      chat.classList.add('collapsing');
      app.style.setProperty('--right-w', '0px');
      chat.style.overflow = 'hidden';
      document.documentElement.setAttribute('data-chat-collapsed', 'true');
      chat.classList.add('is-collapsed');
      handle.classList.add('handle-collapsed');
      handle.title = 'Doble clic para expandir';
      collapsed = true;
      setTimeout(function () { chat.classList.remove('collapsing'); forceMapRepaint(); }, 220);
    }

    function expandChat() {
      if (!collapsed) return;
      var w = _prevRight || DEFAULT_RIGHT;
      persist('mana_chat_width', w);
      chat.classList.add('collapsing');
      document.documentElement.removeAttribute('data-chat-collapsed');
      chat.classList.remove('is-collapsed');
      app.style.setProperty('--right-w', w + 'px');
      handle.classList.remove('handle-collapsed');
      handle.title = '';
      collapsed = false;
      setTimeout(function () {
        chat.classList.remove('collapsing');
        chat.style.overflow = '';
        forceMapRepaint();
      }, 220);
    }

    window.expandChatPanel = expandChat;

    // Restore persisted width. Values at or below the minimum are treated as
    // collapsed: legacy drags used to persist the 52px clamp, which came back
    // as a stray grey sliver after reload.
    var saved = parseInt(localStorage.getItem('mana_chat_width'));
    if (saved === 0 || (saved > 0 && saved <= MIN_W)) {
      collapsed = true;
      _prevRight = DEFAULT_RIGHT;
      app.style.setProperty('--right-w', '0px');
      chat.style.overflow = 'hidden';
      document.documentElement.setAttribute('data-chat-collapsed', 'true');
      chat.classList.add('is-collapsed');
      handle.classList.add('handle-collapsed');
      handle.title = 'Doble clic para expandir';
      persist('mana_chat_width', 0);
    } else if (saved > MIN_W) {
      app.style.setProperty('--right-w', saved + 'px');
      _prevRight = saved;
    }

    // ── Drag ──
    function onStart(e) {
      if (collapsed) return;
      e.preventDefault();
      handle.classList.add('dragging');
      startX = getX(e);
      startW = getChatWidth();

      function onMove(ev) {
        var dx = getX(ev) - startX;
        var nw = Math.max(MIN_W, Math.min(MAX_W, startW - dx));
        app.style.setProperty('--right-w', nw + 'px');
        forceMapRepaint();
      }
      function onEnd() {
        handle.classList.remove('dragging');
        var w = getChatWidth();
        if (w <= MIN_W) {
          // Snap fully closed instead of leaving a 52px sliver (which showed as
          // a stray grey divider bar and hid the topbar reopen button).
          _prevRight = startW > MIN_W ? startW : (_prevRight || DEFAULT_RIGHT);
          app.style.setProperty('--right-w', '0px');
          chat.style.overflow = 'hidden';
          document.documentElement.setAttribute('data-chat-collapsed', 'true');
          chat.classList.add('is-collapsed');
          handle.classList.add('handle-collapsed');
          handle.title = 'Doble clic para expandir';
          collapsed = true;
          persist('mana_chat_width', 0);
        } else {
          _prevRight = w;
          chat.style.overflow = '';
          chat.classList.remove('is-collapsed');
          document.documentElement.removeAttribute('data-chat-collapsed');
          handle.classList.remove('handle-collapsed');
          handle.title = '';
          collapsed = false;
          persist('mana_chat_width', w);
        }
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onEnd);
        document.removeEventListener('touchmove', onMove);
        document.removeEventListener('touchend', onEnd);
        forceMapRepaint();
      }
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onEnd);
      document.addEventListener('touchmove', onMove, { passive: false });
      document.addEventListener('touchend', onEnd);
    }

    handle.addEventListener('mousedown', onStart);
    handle.addEventListener('touchstart', onStart, { passive: false });

    // ── Double-click collapse/expand ──
    handle.addEventListener('dblclick', function () {
      if (!collapsed) collapseChat();
      else expandChat();
    });

  }

  initLeftHandle();
  initRightHandle();

  // El grid cambia de ancho al abrir/cerrar/arrastrar el chat; si el mapa no se
  // redimensiona al instante queda un hueco gris en el borde. ResizeObserver se
  // encarga siempre, sin depender de los timeouts de las transiciones.
  var wrapEl = document.getElementById('map-wrap');
  if (wrapEl && window.ResizeObserver) {
    var roPending = false;
    var ro = new ResizeObserver(function () {
      if (roPending) return;
      roPending = true;
      requestAnimationFrame(function () { roPending = false; forceMapRepaint(); });
    });
    ro.observe(wrapEl);
  }

  if (typeof updateMapPillbar === 'function') updateMapPillbar(activeBase);
})();

// ── STATS & LAYER LIST ──
function refreshGlobeLayers() {
  if (typeof activeBase === 'undefined' || activeBase !== 'globe') return;
  if (typeof globeMap === 'undefined' || !globeMap || typeof syncToGlobe !== 'function') return;
  try {
    syncToGlobe();
  } catch (err) {
    console.warn('globe layer sync failed:', err);
  }
}

function stats() {
  let pts = 0, lns = 0, pols = 0;
  drawnItems.eachLayer(l => {
    if (l instanceof L.Marker) pts++;
    else if (l instanceof L.Polygon) pols++;
    else if (l instanceof L.Polyline) lns++;
  });
  pts += Number(window.MANA_EXTERNAL_POINT_COUNT || 0);
  document.getElementById('cnt-points').textContent = pts;
  document.getElementById('cnt-lines').textContent = lns;
  document.getElementById('cnt-polygons').textContent = pols;
  renderLayers();
  renderLegend();
}

// ── Build legend overlay from group metadata ──

// Helpers de leyenda numérica declarada por el mapa (legendKey), usados
// también por la rampa en la vista /map/. Prefijo _mana para evitar colisiones.
function _manaParsePropNumber(raw) {
  if (raw == null) return NaN;
  // Valores ya numéricos en GeoJSON (p. ej. 3.781 de felicidad, 0.972 de IDH):
  // usarlos tal cual. Convertirlos a string y re-parsearlos los trataría como
  // miles europeos («3.781» → 3781) y desordenaría la rampa de la leyenda.
  if (typeof raw === 'number') return isFinite(raw) ? raw : NaN;
  var s = String(raw);
  var m = s.replace(/[^\d.,\-]/g, '');
  if (m === '') return NaN;
  var num;
  if (m.indexOf(',') !== -1) {
    // formato europeo: puntos = miles, coma = decimal
    num = parseFloat(m.replace(/\./g, '').replace(',', '.'));
  } else if (/^\d{1,3}(\.\d{3})+$/.test(m) && !/\.\d{1,2}$/.test(m)) {
    // miles puros con punto («4.280 m», «55.000») -> quitar puntos.
    // Un solo dígito o dos tras el punto se tratan como decimal (6.26, 3.781).
    num = parseFloat(m.replace(/\./g, ''));
  } else {
    // decimal con punto (6.26, 2.31, 3.781) o entero
    num = parseFloat(m);
  }
  return isFinite(num) ? num : NaN;
}

function _manaFormatLegendValue(v, fmt) {
  if (fmt === 'year') return String(Math.round(v));
  if (fmt === 'meters') return String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ' m';
  if (fmt === 'usd') return String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ' $';
  var rounded = Math.round(v * 100) / 100;
  var parts = String(rounded).split('.');
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return parts.join(',');
}

function _manaLayerColor(l) {
  if (!l) return null;
  if (typeof l._manaColor === 'string' && l._manaColor) return l._manaColor;
  if (l.options && typeof l.options.color === 'string' && l.options.color) return l.options.color;
  if (l.feature && l.feature.properties) {
    var c = l.feature.properties._manaColor || l.feature.properties.color;
    if (typeof c === 'string' && c) return c;
  }
  return null;
}

function _manaLayerProp(l, key) {
  if (!l) return null;
  var props = l._manaProperties || (l.feature && l.feature.properties) || {};
  return props[key];
}

// En el mapa embebido de los artículos, la leyenda ocupa demasiado espacio en
// pantallas pequeñas. La dejamos colapsada por defecto y se despliega al tocar
// su título, sin alterar el comportamiento del editor ni de la vista pública.
function _manaApplyLegendHtml(legend, html) {
  legend.innerHTML = html;
  legend.classList.remove('is-collapsible', 'is-collapsed');
  if (!document.documentElement.classList.contains('mana-editor-embed')) return;
  if (!window.matchMedia || !window.matchMedia('(max-width: 640px)').matches) return;
  var title = legend.querySelector('.map-legend-title');
  if (!title) return;
  legend.classList.add('is-collapsible', 'is-collapsed');
  title.setAttribute('role', 'button');
  title.setAttribute('tabindex', '0');
  title.setAttribute('aria-expanded', 'false');
  var toggle = function() {
    var collapsed = legend.classList.toggle('is-collapsed');
    title.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  };
  title.addEventListener('click', toggle);
  title.addEventListener('keydown', function(e) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      toggle();
    }
  });
}

function renderLegend() {
  var container = document.getElementById('map-wrap') || document.getElementById('map');
  if (!container) return;
  var legend = document.getElementById('map-legend');
  if (!legend) {
    legend = document.createElement('div');
    legend.id = 'map-legend';
    container.appendChild(legend);
  }

  // Rampa numérica declarada (legendKey): si el mapa declara una clave y hay
  // rampa válida dentro de un grupo, la pintamos en lugar de la lista de grupos.
  var li = window.MANA_LOADED_LEGEND;

  // Leyenda categórica declarada (label + color), p. ej. estado de un cable.
  if (li && (li.format === 'category' || li.format === 'text') &&
      li.legend && Array.isArray(li.legend.steps) && li.legend.steps.length) {
    var catHtml = '<div class="map-legend-title">' + esc(li.legend.title || li.title || li.key || '') + '</div>';
    li.legend.steps.forEach(function(s) {
      var label = (s && (s.label || s.v)) || '';
      var col = manaReadableColor((s && (s.c || s.color)) || '#94a3b8');
      if (!label) return;
      catHtml += '<div class="map-legend-item"><span class="map-legend-line" style="background:' + esc(col) + '"></span><span class="map-legend-label">' + esc(label) + '</span></div>';
    });
    legend.classList.remove('empty');
    _manaApplyLegendHtml(legend, catHtml);
    return;
  }

  if (li && li.key) {
    var ramps = {};
    for (var gid in _manaGroupMeta) {
      var meta = _manaGroupMeta[gid];
      if (!meta.allLayers || !meta.allLayers.length) continue;
      var gname = meta.name;
      var colors = {};
      var allVals = [];
      meta.allLayers.forEach(function(l) {
        var c = _manaLayerColor(l);
        if (!c) return;
        var v = _manaParsePropNumber(_manaLayerProp(l, li.key));
        // 0 / no numérico = «sin dato»: fuera de la rampa y del rango.
        // Los negativos son datos reales (p. ej. deflación del mapa de inflación).
        if (!isFinite(v) || v === 0) return;
        allVals.push(v);
        if (!colors[c]) colors[c] = { sum: 0, n: 0 };
        colors[c].sum += v; colors[c].n++;
      });
      var steps = Object.keys(colors).map(function(c) {
        return { v: colors[c].sum / colors[c].n, c: c };
      }).sort(function(a, b) { return a.v - b.v; });
      if (steps.length >= 3 && allVals.length) {
        ramps[gname] = { steps: steps, min: Math.min.apply(null, allVals), max: Math.max.apply(null, allVals) };
      }
    }
    var rampName = Object.keys(ramps)[0];
    if (rampName) {
      var ramp = ramps[rampName];
      var rsteps = ramp.steps;
      var rtitle = li.title || rampName;
      var rformat = li.format || 'number';
      var rh = '<div class="map-legend-title">' + rtitle + '</div>' +
        '<div class="map-legend-ramp"><div class="map-legend-ramp-steps">';
      rsteps.forEach(function(s) { rh += '<span style="background:' + manaReadableColor(s.c) + '"></span>'; });
      rh += '</div><div class="map-legend-ramp-scale"><span>' +
        _manaFormatLegendValue(ramp.min, rformat) + '</span><span>' +
        _manaFormatLegendValue(ramp.max, rformat) +
        '</span></div></div>';
      legend.classList.remove('empty');
      _manaApplyLegendHtml(legend, rh);
      return;
    }
  }

  var groups = [];
  for (var gid2 in _manaGroupMeta) {
    var m = _manaGroupMeta[gid2];
    if (m.allLayers && m.allLayers.length) {
      groups.push({ name: m.name, color: m.color, geometryType: m.geometryType });
    }
  }
  // Ignore the "Legend" meta-group itself
  groups = groups.filter(function(g) {
    return g.name !== 'Legend' && g.name !== 'Leyenda';
  });

  if (!groups.length) { legend.classList.add('empty'); return; }
  legend.classList.remove('empty');

  var html = '<div class="map-legend-title">Legend</div>';
  groups.forEach(function(g) {
    html += '<div class="map-legend-item">' +
      '<span class="map-legend-swatch" style="background:' + ((g.geometryType === 'line' || g.geometryType === 'LineString') ? manaReadableLineColor(g.color) : manaReadableColor(g.color)) + '"></span>' +
      '<span class="map-legend-label">' + g.name + '</span>' +
    '</div>';
    // Check if the group has features with Area attribute → show size legend
    var meta = _manaGroupMeta[Object.keys(_manaGroupMeta).find(function(k) { return _manaGroupMeta[k].name === g.name; })];
    if (meta && meta.allLayers && meta.allLayers.some(function(l) { return l._manaProperties && l._manaProperties.Area; })) {
      html += '<div class="map-legend-sizes">' +
        '<div class="map-legend-size"><span class="mle-emoji" style="font-size:32px">🔥</span> Gigafire &gt;10M ha</div>' +
        '<div class="map-legend-size"><span class="mle-emoji" style="font-size:28px">🔥</span> Mega 1-10M ha</div>' +
        '<div class="map-legend-size"><span class="mle-emoji" style="font-size:24px">🔥</span> Large 100k-1M ha</div>' +
        '<div class="map-legend-size"><span class="mle-emoji" style="font-size:20px">🔥</span> Medium 10k-100k ha</div>' +
        '<div class="map-legend-size"><span class="mle-emoji" style="font-size:17px">🔥</span> Small &lt;10k ha</div>' +
      '</div>';
    }
  });
  _manaApplyLegendHtml(legend, html);
}

// ── Track UI state ──
const _expandedGroups = {};
const _filterOpen = {};

// ── Layer ordering (drag & drop) ──
let _groupOrder = []; // ordered array of group IDs for sidebar rendering

function _syncGroupOrder() {
  // Add any new groups not yet in the order array
  for (const gid in _manaGroupMeta) {
    if (!_groupOrder.includes(Number(gid))) _groupOrder.push(Number(gid));
  }
  // Remove deleted groups
  _groupOrder = _groupOrder.filter(gid => _manaGroupMeta[gid]);
}

// Move a group to an insertion boundary (0 = before first, length = after last)
function moveGroupToInsertion(fromIdx, insertPos) {
  if (fromIdx < 0 || insertPos == null) return;
  let target = insertPos;
  if (target > fromIdx) target--; // the dragged item is removed first
  if (target === fromIdx) return;
  const item = _groupOrder.splice(fromIdx, 1)[0];
  _groupOrder.splice(target, 0, item);
  // Reorder layers on the map (bring later groups to front)
  _groupOrder.forEach(gid => {
    const meta = _manaGroupMeta[gid];
    if (!meta) return;
    meta.allLayers.forEach(l => {
      if (drawnItems.hasLayer(l) && l.bringToFront) {
        try { l.bringToFront(); } catch(e) {}
      }
    });
  });
  renderLayers();
  refreshGlobeLayers();
  if (typeof saveState === 'function') saveState();
}

// ── SVG ICONS ──
const ICON = {
  chevron: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="6 9 12 15 18 9"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/></svg>',
  filter: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/></svg>',
  palette: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.9 0 1.5-.7 1.5-1.5 0-.4-.1-.7-.4-1-.3-.3-.4-.6-.4-1 0-.8.7-1.5 1.5-1.5H16c3.3 0 6-2.7 6-6 0-5.5-4.5-9-10-9z"/><circle cx="7.5" cy="11.5" r="1.5" fill="currentColor"/><circle cx="10.5" cy="7.5" r="1.5" fill="currentColor"/><circle cx="14.5" cy="7.5" r="1.5" fill="currentColor"/><circle cx="17.5" cy="11.5" r="1.5" fill="currentColor"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>',
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
  geomPoint: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7z"/><circle cx="12" cy="9" r="2.5" fill="currentColor" stroke="none"/></svg>',
  geomLine: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="4" y1="20" x2="20" y2="4"/><circle cx="4" cy="20" r="2" fill="currentColor" stroke="none"/><circle cx="20" cy="4" r="2" fill="currentColor" stroke="none"/></svg>',
  geomPolygon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12,3 21,19 3,19"/></svg>',
  table: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="3" y1="15" x2="21" y2="15"/><line x1="9" y1="3" x2="9" y2="21"/></svg>',
  label: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="5" width="16" height="14" rx="3"/><path d="M8 10h8M8 14h5"/></svg>',
  cursor: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 4l7.07 17 2.51-7.39L21 11.07z"/></svg>',
  grip: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.7"/><circle cx="15" cy="6" r="1.7"/><circle cx="9" cy="12" r="1.7"/><circle cx="15" cy="12" r="1.7"/><circle cx="9" cy="18" r="1.7"/><circle cx="15" cy="18" r="1.7"/></svg>',
  eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z"/><circle cx="12" cy="12" r="3"/></svg>',
  eyeOff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>',
  gallery: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg>',
};

function esc(s) { return String(s).replace(/</g,'&lt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;'); }

const MANA_STARTER_TEMPLATES = [
  { id: 'trip', icon: '🧭', color: '#e8b86d', titleKey: 'template_trip_title', descKey: 'template_trip_desc' },
  { id: 'sales', icon: '📍', color: '#f97316', titleKey: 'template_sales_title', descKey: 'template_sales_desc' },
  { id: 'survey', icon: '🌿', color: '#22c55e', titleKey: 'template_survey_title', descKey: 'template_survey_desc' },
  { id: 'event', icon: '🎪', color: '#8b5cf6', titleKey: 'template_event_title', descKey: 'template_event_desc' },
];

function _starterTemplateLabel(es, en) {
  return (typeof LANG !== 'undefined' && LANG === 'en') ? en : es;
}

const MANA_STARTER_LABEL_STYLE = {
  enabled: true,
  field: 'name',
  fontSize: 11,
  haloWidth: 2,
  placement: 'auto',
};

function _starterFeature(type, coordinates, properties) {
  const props = Object.assign({}, properties || {});
  if (type === 'Point' && !props._manaLabelStyle) {
    props._manaLabelStyle = Object.assign({}, MANA_STARTER_LABEL_STYLE, {
      offsetY: -16,
    });
  }
  if (type === 'Point' && !props.markerType && !props._manaMarkerType) {
    props.markerType = 'pin';
  }
  return { type: 'Feature', geometry: { type: type, coordinates: coordinates }, properties: props };
}

function _starterTemplateData(id) {
  const data = {
    trip: {
      name: _starterTemplateLabel('Ruta de viaje', 'Travel route'),
      view: [[40.4088, -3.7149], [40.4261, -3.6844]],
      layers: [
        {
          name: _starterTemplateLabel('Paradas', 'Stops'),
          color: '#e8b86d',
          features: [
            _starterFeature('Point', [-3.7038, 40.4168], { name: _starterTemplateLabel('Punto de encuentro', 'Meeting point'), type: _starterTemplateLabel('Inicio', 'Start'), order: 1, markerType: 'flag' }),
            _starterFeature('Point', [-3.6921, 40.4138], { name: _starterTemplateLabel('Museo principal', 'Main museum'), type: _starterTemplateLabel('Visita', 'Visit'), order: 2, markerType: 'museum' }),
            _starterFeature('Point', [-3.6884, 40.4153], { name: _starterTemplateLabel('Parada para comer', 'Lunch stop'), type: _starterTemplateLabel('Comida', 'Food'), order: 3, markerType: 'restaurant' }),
            _starterFeature('Point', [-3.7149, 40.4261], { name: _starterTemplateLabel('Mirador final', 'Final viewpoint'), type: _starterTemplateLabel('Final', 'End'), order: 4, markerType: 'eye' }),
          ],
        },
        {
          name: _starterTemplateLabel('Recorrido', 'Itinerary'),
          color: '#2563eb',
          features: [
            _starterFeature('LineString', [[-3.7038, 40.4168], [-3.6921, 40.4138], [-3.6884, 40.4153], [-3.7149, 40.4261]], { name: _starterTemplateLabel('Ruta sugerida', 'Suggested route'), mode: _starterTemplateLabel('A pie', 'Walking') }),
          ],
        },
        {
          name: _starterTemplateLabel('Zona de interés', 'Area of interest'),
          color: '#14b8a6',
          features: [
            _starterFeature('Polygon', [[[-3.7215, 40.4102], [-3.6819, 40.4102], [-3.6819, 40.4292], [-3.7215, 40.4292], [-3.7215, 40.4102]]], { name: _starterTemplateLabel('Centro visitable', 'Walkable center'), priority: _starterTemplateLabel('Alta', 'High') }),
          ],
        },
      ],
    },
    sales: {
      name: _starterTemplateLabel('Zonas comerciales', 'Sales territories'),
      view: [[40.3978, -3.742], [40.443, -3.651]],
      layers: [
        {
          name: _starterTemplateLabel('Territorios', 'Territories'),
          color: '#f97316',
          features: [
            _starterFeature('Polygon', [[[-3.742, 40.3978], [-3.699, 40.3978], [-3.699, 40.423], [-3.742, 40.423], [-3.742, 40.3978]]], { name: _starterTemplateLabel('Zona Oeste', 'West zone'), owner: 'Ana', status: _starterTemplateLabel('Activa', 'Active'), target: 120 }),
            _starterFeature('Polygon', [[[-3.699, 40.3978], [-3.651, 40.3978], [-3.651, 40.423], [-3.699, 40.423], [-3.699, 40.3978]]], { name: _starterTemplateLabel('Zona Este', 'East zone'), owner: 'Luis', status: _starterTemplateLabel('En revisión', 'Review'), target: 95 }),
            _starterFeature('Polygon', [[[-3.742, 40.423], [-3.651, 40.423], [-3.651, 40.443], [-3.742, 40.443], [-3.742, 40.423]]], { name: _starterTemplateLabel('Zona Norte', 'North zone'), owner: 'Marta', status: _starterTemplateLabel('Nueva', 'New'), target: 80 }),
          ],
        },
        {
          name: _starterTemplateLabel('Clientes clave', 'Key accounts'),
          color: '#ef4444',
          features: [
            _starterFeature('Point', [-3.711, 40.412], { name: _starterTemplateLabel('Cliente A', 'Account A'), revenue: 42, priority: 'A', markerType: 'shop' }),
            _starterFeature('Point', [-3.674, 40.409], { name: _starterTemplateLabel('Cliente B', 'Account B'), revenue: 25, priority: 'B', markerType: 'shop' }),
            _starterFeature('Point', [-3.693, 40.433], { name: _starterTemplateLabel('Cliente C', 'Account C'), revenue: 34, priority: 'A', markerType: 'shop' }),
          ],
        },
      ],
    },
    survey: {
      name: _starterTemplateLabel('Trabajo de campo', 'Field survey'),
      view: [[40.401, -3.744], [40.421, -3.713]],
      layers: [
        {
          name: _starterTemplateLabel('Área de estudio', 'Study area'),
          color: '#65a30d',
          features: [
            _starterFeature('Polygon', [[[-3.744, 40.401], [-3.716, 40.404], [-3.713, 40.421], [-3.739, 40.419], [-3.744, 40.401]]], { name: _starterTemplateLabel('Parcela piloto', 'Pilot plot'), habitat: _starterTemplateLabel('Mixto', 'Mixed') }),
          ],
        },
        {
          name: _starterTemplateLabel('Muestras', 'Samples'),
          color: '#059669',
          features: [
            _starterFeature('Point', [-3.739, 40.405], { name: 'S-01', status: _starterTemplateLabel('Pendiente', 'Pending'), ph: 7.1, markerType: 'target' }),
            _starterFeature('Point', [-3.734, 40.407], { name: 'S-02', status: _starterTemplateLabel('Tomada', 'Collected'), ph: 6.8, markerType: 'target' }),
            _starterFeature('Point', [-3.721, 40.417], { name: 'S-03', status: _starterTemplateLabel('Pendiente', 'Pending'), ph: 7.4, markerType: 'target' }),
          ],
        },
        {
          name: _starterTemplateLabel('Transecto', 'Transect'),
          color: '#0f766e',
          features: [
            _starterFeature('LineString', [[-3.741, 40.403], [-3.733, 40.409], [-3.724, 40.414], [-3.716, 40.419]], { name: _starterTemplateLabel('Transecto A', 'Transect A'), length_m: 2100 }),
          ],
        },
      ],
    },
    event: {
      name: _starterTemplateLabel('Evento local', 'Local event'),
      view: [[40.411, -3.727], [40.427, -3.693]],
      layers: [
        {
          name: _starterTemplateLabel('Zonas del evento', 'Event zones'),
          color: '#8b5cf6',
          features: [
            _starterFeature('Polygon', [[[-3.721, 40.414], [-3.707, 40.414], [-3.707, 40.421], [-3.721, 40.421], [-3.721, 40.414]]], { name: _starterTemplateLabel('Recinto principal', 'Main venue'), capacity: 5000 }),
            _starterFeature('Polygon', [[[-3.706, 40.415], [-3.699, 40.415], [-3.699, 40.420], [-3.706, 40.420], [-3.706, 40.415]]], { name: _starterTemplateLabel('Zona tranquila', 'Quiet zone'), capacity: 700 }),
          ],
        },
        {
          name: _starterTemplateLabel('Servicios', 'Services'),
          color: '#ec4899',
          features: [
            _starterFeature('Point', [-3.720, 40.415], { name: _starterTemplateLabel('Información', 'Information'), category: _starterTemplateLabel('Ayuda', 'Help'), markerType: 'info' }),
            _starterFeature('Point', [-3.711, 40.419], { name: _starterTemplateLabel('Primeros auxilios', 'First aid'), category: _starterTemplateLabel('Salud', 'Health'), markerType: 'hospital' }),
            _starterFeature('Point', [-3.7005, 40.416], { name: _starterTemplateLabel('Comida', 'Food'), category: _starterTemplateLabel('Restauración', 'Food'), markerType: 'restaurant' }),
          ],
        },
        {
          name: _starterTemplateLabel('Accesos', 'Access'),
          color: '#f59e0b',
          features: [
            _starterFeature('LineString', [[-3.726, 40.412], [-3.723, 40.415], [-3.721, 40.4175]], { name: _starterTemplateLabel('Entrada oeste', 'West entrance'), type: _starterTemplateLabel('Peatonal', 'Pedestrian') }),
            _starterFeature('LineString', [[-3.694, 40.425], [-3.697, 40.4215], [-3.699, 40.4185]], { name: _starterTemplateLabel('Entrada este', 'East entrance'), type: _starterTemplateLabel('Servicios', 'Service') }),
          ],
        },
      ],
    },
  };
  return data[id] || null;
}

function renderStarterTemplates() {
  let html = '<div class="starter-templates">';
  html += '<div class="starter-template-heading"><strong>' + esc(t('template_title')) + '</strong><span>' + esc(t('template_subtitle')) + '</span></div>';
  html += '<div class="starter-template-grid">';
  MANA_STARTER_TEMPLATES.forEach(function(tpl) {
    html += '<button type="button" class="starter-template-card" onclick="applyStarterTemplate(\'' + tpl.id + '\')">';
    html += '<span class="starter-template-icon" style="background:' + tpl.color + '1f;color:' + tpl.color + '">' + tpl.icon + '</span>';
    html += '<span class="starter-template-copy"><strong>' + esc(t(tpl.titleKey)) + '</strong><small>' + esc(t(tpl.descKey)) + '</small></span>';
    html += '</button>';
  });
  html += '</div></div>';
  return html;
}

function _clearMapForTemplate() {
  drawnItems.clearLayers();
  for (const gid in _manaGroupMeta) { removeLabelsFromLayer(_manaGroupMeta[gid]); delete _manaGroupMeta[gid]; }
  _activeGroupId = null;
  _manaGroupCounter = 0;
  _manaLayerNameCounter = 0;
  _groupOrder = [];
  for (const key in _expandedGroups) delete _expandedGroups[key];
  for (const key in _filterOpen) delete _filterOpen[key];
}

async function applyStarterTemplate(id) {
  if (window.manaSharedAccess && window.manaSharedAccess.canEdit === false) {
    if (typeof showToast === 'function') showToast((typeof LANG !== 'undefined' && LANG === 'en') ? 'This shared map is view only.' : 'Este mapa compartido es de solo lectura.');
    return;
  }
  const tpl = _starterTemplateData(id);
  if (!tpl || typeof loadGeoJSON !== 'function') return;

  let hasContent = false;
  drawnItems.eachLayer(function() { hasContent = true; });
  if (hasContent) {
    const ok = await manaConfirm(t('template_replace_confirm'));
    if (!ok) return;
  }

  if (typeof pushUndo === 'function') pushUndo();
  if (typeof stopAll === 'function') stopAll();
  const prevColor = drawColor;
  _clearMapForTemplate();
  const imports = [];
  for (const layer of tpl.layers) {
    drawColor = layer.color;
    imports.push(Promise.resolve(loadGeoJSON(
      { type: 'FeatureCollection', features: layer.features },
      layer.name
    )));
  }
  drawColor = prevColor;
  await Promise.all(imports);
  if (tpl.view && tpl.view.length === 2) map.fitBounds(tpl.view, { padding: [28, 28], maxZoom: 14 });
  const input = document.getElementById('project-name-input');
  if (input) input.value = tpl.name;
  if (typeof saveState === 'function') saveState();
  stats();
  if (typeof showToast === 'function') showToast(t('template_loaded'));
}

function renderGalleryLayersButton() {
  return '<button type="button" class="new-layer-btn gallery-layers-btn" onclick="openGalleryLayersPicker()">' +
    ICON.gallery + ' ' + esc(t('gallery_layers_open')) + '</button>';
}

function renderLayers() {
  const list = document.getElementById('layer-list');
  const layers = [];
  drawnItems.eachLayer(l => layers.push(l));

  // Also count hidden layers from filters
  let totalHidden = 0;
  for (const gid in _manaGroupMeta) {
    totalHidden += _manaGroupMeta[gid].hiddenLayers.size;
  }

  if (!layers.length && !totalHidden && !Object.keys(_manaGroupMeta).length) {
    list.innerHTML = renderGalleryLayersButton() + '<p class="empty-note">' + t('layer_empty').replace('\n','<br>') + '</p>' + renderStarterTemplates();
    return;
  }

  // Build group info from meta registry (includes hidden layers)
  const groupOrder = [];
  const groups = {};

  // First pass: collect from meta registry, using persistent order
  _syncGroupOrder();
  for (const gid of _groupOrder) {
    const meta = _manaGroupMeta[gid];
    if (!meta) continue;
    groups[gid] = {
      name: meta.name,
      color: meta.color,
      totalCount: meta.allLayers.length,
      visibleCount: meta.allLayers.length - meta.hiddenLayers.size,
      hasFilter: meta.filter.length > 0,
      visible: meta.visible !== false,
      visibleLayers: [],
    };
    groupOrder.push(+gid);
  }

  // Map visible layers to their group
  layers.forEach((l, i) => {
    if (l._manaGroupId && groups[l._manaGroupId]) {
      groups[l._manaGroupId].visibleLayers.push({ layer: l, index: i });
    }
  });

  let html = '';

  // "New layer" button at top
  html += '<button class="new-layer-btn" onclick="openNewLayerDialog()">';
  html += ICON.plus + ' ' + t('layer_new') + '</button>';

  // Import a published map from the public gallery as a new layer
  html += renderGalleryLayersButton();

  // Render grouped layers
  groupOrder.forEach(gid => {
    const g = groups[gid];
    if (!g) return;
    const meta = _manaGroupMeta[gid];
    const isExpanded = !!_expandedGroups[gid];
    const isFilterOpen = !!_filterOpen[gid];
    const isActive = _activeGroupId === gid;
    const chevronCls = isExpanded ? 'group-chevron expanded' : 'group-chevron';

    // Geometry type summary
    let pts = 0, lns = 0, pols = 0;
    meta.allLayers.forEach(l => {
      if (l instanceof L.Marker) pts++;
      else if (l instanceof L.Polygon) pols++;
      else if (l instanceof L.Polyline) lns++;
    });
    const typeParts = [];
    if (pts) typeParts.push(pts + ' pt' + (pts > 1 ? 's' : ''));
    if (lns) typeParts.push(lns + ' ' + t('draw_line_label').toLowerCase() + (lns > 1 ? 's' : ''));
    if (pols) typeParts.push(pols + ' pol' + (pols > 1 ? 's' : ''));
    // An empty layer already declares its geometry type: show it in the summary.
    if (!typeParts.length && meta.geometryType) {
      const emptyTypeLabel = _geometryTypeLabel(meta.geometryType);
      if (emptyTypeLabel) typeParts.push(emptyTypeLabel);
    }

    const filterBadge = g.hasFilter
      ? '<span class="filter-active-badge">' + g.visibleCount + '/' + g.totalCount + '</span>'
      : '';
    const labelBadge = meta.labelStyle && meta.labelStyle.enabled
      ? '<span class="filter-active-badge label-active-badge">' + t('label_badge') + '</span>'
      : '';

    var orderIdx = _groupOrder.indexOf(gid);
    html += '<div class="layer-group' + (g.hasFilter ? ' has-filter' : '') + (isActive ? ' active-layer' : '') + (!g.visible ? ' is-hidden' : '') + '" data-gid="' + gid + '" data-order="' + orderIdx + '" draggable="true" ondragstart="onLayerDragStart(event,' + orderIdx + ')" ondragend="onLayerDragEnd(event)">';

    // ── Header: click sets active, chevron toggles expand. El nombre espera
    // el umbral del doble clic (renombrado inline, ver js/layer-rename.js).
    const _renameHint = t('layer_rename_hint');
    const _renameAria = t('layer_rename_aria', { name: g.name });
    html += '<div class="layer-group-header" onclick="onGroupHeaderClick(event,' + gid + ')" oncontextmenu="showLayerCtx(event,\'group\',' + gid + ')">';
    html += '  <span class="layer-drag-handle" title="' + t('layer_drag_hint') + '" aria-hidden="true">' + ICON.grip + '</span>';
    html += '  <div class="layer-dot" style="background:' + g.color + '"></div>';
    // Geometry type icon
    const _gtIcon = meta.geometryType === 'point' ? ICON.geomPoint
                   : meta.geometryType === 'line' ? ICON.geomLine
                   : meta.geometryType === 'polygon' ? ICON.geomPolygon : '';
    html += '  <span class="layer-geom-icon">' + _gtIcon + '</span>';
    html += '  <span class="layer-name" role="button" tabindex="0" data-tip="' + esc(_renameHint) + '" aria-label="' + esc(_renameAria) + '">' + esc(g.name) + '</span>';
    html += '  ' + filterBadge + labelBadge;
    html += '  <span class="layer-group-badge">' + g.totalCount + '</span>';
    html += '  <span class="' + chevronCls + '" onclick="event.stopPropagation();toggleLayerGroup(' + gid + ')">' + ICON.chevron + '</span>';
    html += '</div>';
    if (isActive) {
      html += '<div class="active-layer-indicator">' + t('layer_active') + '</div>';
    }
    html += '<div class="layer-group-meta">' + typeParts.join(' \u00B7 ') + '</div>';

    // ── Expanded children
    if (isExpanded) {
      html += '<div class="layer-group-children">';
      g.visibleLayers.forEach(({ layer, index }, fi) => {
        let kind, name;
        if (layer instanceof L.Marker) {
          kind = t('geom_point'); name = layer._manaName || (t('geom_point') + ' ' + (fi + 1));
        } else if (layer instanceof L.Polygon) {
          kind = t('geom_polygon'); name = layer._manaName || (t('geom_polygon') + ' ' + (fi + 1));
        } else {
          kind = t('geom_line'); name = layer._manaName || (t('geom_line') + ' ' + (fi + 1));
        }
        html += '<div class="layer-item layer-child" onclick="focusLayer(' + index + ')" oncontextmenu="showLayerCtx(event,\'layer\',' + index + ')">';
        html += '  <span class="layer-name">' + esc(name) + '</span>';
        html += '  <span class="layer-type">' + kind + '</span>';
        html += '</div>';
      });
      if (g.hasFilter && g.visibleCount < g.totalCount) {
        html += '<div class="filter-hidden-note">' + (g.totalCount - g.visibleCount) + ' ' + t('filter_hidden') + '</div>';
      }
      html += '</div>';
    }

    // ── Filter panel
    if (isFilterOpen) {
      html += renderFilterPanel(gid, meta);
    }

    // ── Actions row
    // Tooltips propios (`data-tip`, ver js/ui-tooltip.js) en vez de `title`
    // nativo; `aria-label` mantiene el nombre accesible sin doble anuncio.
    const _visLabel = g.visible ? t('layer_hide') : t('layer_show');
    html += '<div class="layer-group-actions">';
    html += '  <button class="layer-group-action-btn vis-btn' + (g.visible ? '' : ' hidden') + '" onclick="event.stopPropagation();toggleGroupVisibility(' + gid + ')" data-tip="' + _visLabel + '" aria-label="' + _visLabel + '" aria-pressed="' + (!g.visible) + '">' + (g.visible ? ICON.eye : ICON.eyeOff) + '</button>';
    html += '  <button class="layer-group-action-btn" onclick="showLayerCtxBtn(event,\'group\',' + gid + ')" data-tip="' + t('panel_style_title') + '" aria-label="' + t('panel_style_title') + '">' + ICON.palette + '</button>';
    html += '  <button class="layer-group-action-btn' + (meta.labelStyle && meta.labelStyle.enabled ? ' has-labels' : '') + '" onclick="openLayerLabelModal(' + gid + ')" data-tip="' + t('label_section') + '" aria-label="' + t('label_section') + '">' + ICON.label + '</button>';
    html += '  <button class="layer-group-action-btn' + (isFilterOpen ? ' active' : '') + (g.hasFilter ? ' has-filter' : '') + '" onclick="toggleFilterPanel(' + gid + ')" data-tip="' + t('filter_title') + '" aria-label="' + t('filter_title') + '">' + ICON.filter + '</button>';
    html += '  <button class="layer-group-action-btn" onclick="openAttrTable(' + gid + ')" data-tip="' + t('lctx_attr_table') + '" aria-label="' + t('lctx_attr_table') + '">' + ICON.table + '</button>';
    html += '  <button class="layer-group-action-btn" onclick="focusGroup(' + gid + ')" data-tip="' + t('lctx_zoom') + '" aria-label="' + t('lctx_zoom') + '">' + ICON.search + '</button>';
    html += '  <button class="layer-group-action-btn danger" onclick="deleteGroup(' + gid + ')" data-tip="' + t('lctx_delete') + '" aria-label="' + t('lctx_delete') + '">' + ICON.trash + '</button>';
    html += '</div>';
    html += '</div>';
  });

  list.innerHTML = html;
}

document.addEventListener('DOMContentLoaded', function() {
  if (typeof renderLayers === 'function') renderLayers();
});


// ═══════════════════════════════════════════════════════════════
// FILTER PANEL RENDERER
// ═══════════════════════════════════════════════════════════════
function renderFilterPanel(gid, meta) {
  _refreshGroupAttributeSchema(gid);
  const attrKeys = Object.keys(meta.attrs).sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
  if (!attrKeys.length) {
    return '<div class="filter-panel"><div class="filter-empty">' + t('filter_no_attrs') + '</div></div>';
  }

  const rules = meta.filter;
  let html = '<div class="filter-panel">';
  html += '<div class="filter-title">' + ICON.filter + ' ' + t('filter_title') + '</div>';

  if (!rules.length) {
    html += '<div class="filter-empty">' + t('filter_empty') + '</div>';
  }

  rules.forEach((rule, idx) => {
    const sortedVals = _getGroupAttrValues(gid, rule.field);

    html += '<div class="filter-rule">';

    // Field selector
    html += '<select class="filter-select filter-field" onchange="updateFilterRule(' + gid + ',' + idx + ',\'field\',this.value)">';
    attrKeys.forEach(k => {
      html += '<option value="' + esc(k) + '"' + (k === rule.field ? ' selected' : '') + '>' + esc(k) + '</option>';
    });
    html += '</select>';

    // Operator selector
    html += '<select class="filter-select filter-op" onchange="updateFilterRule(' + gid + ',' + idx + ',\'op\',this.value)">';
    const ops = [
      ['=', '='], ['!=', '\u2260'],
      ['>', '>'], ['<', '<'], ['>=', '\u2265'], ['<=', '\u2264'],
      ['contains', t('filter_contains')], ['starts', t('filter_starts')]
    ];
    ops.forEach(([val, label]) => {
      html += '<option value="' + val + '"' + (val === rule.op ? ' selected' : '') + '>' + label + '</option>';
    });
    html += '</select>';

    // Value input with datalist
    const dlId = 'dl_' + gid + '_' + idx;
    html += '<input class="filter-value" type="text" placeholder="' + t('filter_value_placeholder') + '" value="' + esc(rule.value) + '"';
    html += ' list="' + dlId + '"';
    html += ' oninput="updateFilterRule(' + gid + ',' + idx + ',\'value\',this.value)"';
    html += '/>';
    html += '<datalist id="' + dlId + '">';
    sortedVals.slice(0, 100).forEach(v => {
      html += '<option value="' + esc(v) + '">';
    });
    html += '</datalist>';

    // Remove rule button
    html += '<button class="filter-rule-remove" onclick="removeFilterRule(' + gid + ',' + idx + ')" title="' + t('filter_remove_rule') + '">' + ICON.x + '</button>';
    html += '</div>';
  });

  // Action buttons
  html += '<div class="filter-actions">';
  html += '<button class="filter-btn filter-btn-add" onclick="addFilterRule(' + gid + ')" title="' + t('filter_add_rule') + '">' + ICON.plus + ' ' + t('filter_add_rule') + '</button>';
  if (rules.length) {
    html += '<button class="filter-btn filter-btn-apply" onclick="execFilter(' + gid + ')">' + t('filter_apply') + '</button>';
    html += '<button class="filter-btn filter-btn-clear" onclick="clearGroupFilter(' + gid + ')">' + t('filter_clear') + '</button>';
  }
  html += '</div>';

  html += '</div>';
  return html;
}

// ═══════════════════════════════════════════════════════════════
// UI ACTIONS
// ═══════════════════════════════════════════════════════════════
function toggleLayerGroup(gid) {
  _expandedGroups[gid] = !_expandedGroups[gid];
  renderLayers();
}

// Show/hide a whole group without deleting it. Hidden groups stay in the
// project (exported with _manaGroupHidden) and are restored on reload.
function setGroupVisibility(gid, visible, opts) {
  const meta = _manaGroupMeta[gid];
  if (!meta) return;
  meta.visible = !!visible;

  if (meta.visible) {
    // Restore every layer, then let the active filter re-hide non-matching ones.
    meta.allLayers.forEach(l => { if (!drawnItems.hasLayer(l)) drawnItems.addLayer(l); });
    applyGroupFilter(gid);
  } else {
    meta.allLayers.forEach(l => { if (drawnItems.hasLayer(l)) drawnItems.removeLayer(l); });
    if (typeof removeLabelsFromLayer === 'function') removeLabelsFromLayer(meta);
  }

  if (!opts || !opts.silent) {
    if (meta.visible && typeof refreshLabelsForLayer === 'function') refreshLabelsForLayer(gid);
    if (typeof renderLayers === 'function') renderLayers();
    if (typeof stats === 'function') stats();
    refreshGlobeLayers();
    if (typeof saveState === 'function') saveState();
  }
}

function toggleGroupVisibility(gid) {
  const meta = _manaGroupMeta[gid];
  if (!meta) return;
  setGroupVisibility(gid, meta.visible === false);
}

function toggleFilterPanel(gid) {
  _filterOpen[gid] = !_filterOpen[gid];
  renderLayers();
}

function focusGroup(gid) {
  const meta = _manaGroupMeta[gid];
  if (!meta) return;
  const allBounds = L.latLngBounds();
  meta.allLayers.forEach(l => {
    if (!meta.hiddenLayers.has(l)) {
      if (l.getBounds) allBounds.extend(l.getBounds());
      else if (l.getLatLng) allBounds.extend(l.getLatLng());
    }
  });
  if (allBounds.isValid()) map.fitBounds(allBounds, { maxZoom: 14, padding: [24, 24] });
}

async function deleteGroup(gid) {
  const ok = await manaConfirm(t('modal_delete_group'));
  if (!ok) return;
  const meta = _manaGroupMeta[gid];
  if (meta) {
    removeLabelsFromLayer(meta);
    meta.allLayers.forEach(l => {
      if (drawnItems.hasLayer(l)) drawnItems.removeLayer(l);
    });
    delete _manaGroupMeta[gid];
  }
  delete _expandedGroups[gid];
  delete _filterOpen[gid];
  if (_activeGroupId === gid) _activeGroupId = null;
  stats();
  refreshGlobeLayers();
  if (typeof saveState === 'function') saveState();
}

function focusLayer(i) {
  const layers = [];
  drawnItems.eachLayer(l => layers.push(l));
  const l = layers[i];
  if (!l) return;
  if (l.getBounds) map.fitBounds(l.getBounds(), { maxZoom: 14 });
  else map.setView(l.getLatLng(), 14);
  if (l.getPopup && l.getPopup()) {
    setTimeout(() => l.openPopup(), 200);
  }
}

// ═══════════════════════════════════════════════════════════════
// LAYER DRAG & DROP REORDERING
// ═══════════════════════════════════════════════════════════════
let _dragFromIdx = null;
let _dragInsertPos = null;

function _layerGroupEls() {
  return Array.from(document.querySelectorAll('#layer-list .layer-group'));
}

function _clearLayerDropPreview() {
  _layerGroupEls().forEach(g => g.classList.remove('drop-before', 'drop-after'));
  _dragInsertPos = null;
}

function _showLayerDropPreview(pos) {
  const groups = _layerGroupEls();
  if (!groups.length) return;
  groups.forEach(g => g.classList.remove('drop-before', 'drop-after'));
  if (pos <= 0) groups[0].classList.add('drop-before');
  else if (pos >= groups.length) groups[groups.length - 1].classList.add('drop-after');
  else groups[pos].classList.add('drop-before');
}

function onLayerDragStart(e, idx) {
  _dragFromIdx = idx;
  _dragInsertPos = idx;
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', String(idx));
  const list = document.getElementById('layer-list');
  if (list) list.classList.add('is-reordering');
  setTimeout(() => {
    const group = e.target && e.target.closest ? e.target.closest('.layer-group') : null;
    if (group) group.classList.add('dragging');
  }, 0);
}

function onLayerListDragOver(e) {
  if (_dragFromIdx === null) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  const groups = _layerGroupEls();
  const group = e.target && e.target.closest ? e.target.closest('.layer-group') : null;

  if (group) {
    const idx = Number(group.getAttribute('data-order'));
    const rect = group.getBoundingClientRect();
    const insertPos = e.clientY < rect.top + rect.height / 2 ? idx : idx + 1;
    _dragInsertPos = insertPos;
    _showLayerDropPreview(insertPos);
    return;
  }

  // Zona libre bajo la última capa (o huecos entre bloques): se calcula el
  // límite de inserción más cercano para que también se pueda soltar al final.
  let insertPos = groups.length;
  for (let i = 0; i < groups.length; i++) {
    const rect = groups[i].getBoundingClientRect();
    if (e.clientY < rect.top + rect.height / 2) { insertPos = i; break; }
  }
  _dragInsertPos = insertPos;
  _showLayerDropPreview(insertPos);
}

function onLayerListDragLeave(e) {
  if (_dragFromIdx === null) return;
  const list = e.currentTarget;
  if (!e.relatedTarget || !list.contains(e.relatedTarget)) _clearLayerDropPreview();
}

function _endLayerDrag() {
  _layerGroupEls().forEach(g => g.classList.remove('dragging', 'drop-before', 'drop-after'));
  const list = document.getElementById('layer-list');
  if (list) list.classList.remove('is-reordering');
  _dragInsertPos = null;
  _dragFromIdx = null;
}

function onLayerListDrop(e) {
  if (_dragFromIdx === null) return;
  e.preventDefault();
  const fromIdx = _dragFromIdx;
  const insertPos = _dragInsertPos;
  _endLayerDrag();
  if (insertPos != null) moveGroupToInsertion(fromIdx, insertPos);
}

function onLayerDragEnd() {
  _endLayerDrag();
}

(function initLayerDragAndDrop() {
  const list = document.getElementById('layer-list');
  if (!list) return;
  list.addEventListener('dragover', onLayerListDragOver);
  list.addEventListener('dragleave', onLayerListDragLeave);
  list.addEventListener('drop', onLayerListDrop);
})();


// ═══════════════════════════════════════════════════════════════
// SELECTION SYSTEM
// ═══════════════════════════════════════════════════════════════
const _selectedLayers = new Set();
let _selectionHighlights = [];

function selectLayerOnMap(layer, addToSelection) {
  if (!addToSelection) clearSelection();
  if (_selectedLayers.has(layer)) {
    _selectedLayers.delete(layer);
  } else {
    _selectedLayers.add(layer);
  }
  _updateSelectionHighlights();
  // If attr table is open, refresh it
  if (_attrTableGid !== null) _renderAttrTableBody(_attrTableGid);
}

function clearSelection() {
  _selectedLayers.clear();
  _updateSelectionHighlights();
}

function _updateSelectionHighlights() {
  // Remove old highlights
  _selectionHighlights.forEach(h => { try { map.removeLayer(h); } catch(e) {} });
  _selectionHighlights = [];
  // Add new highlights
  _selectedLayers.forEach(layer => {
    let highlight;
    if (layer instanceof L.Marker) {
      highlight = L.circleMarker(layer.getLatLng(), {
        radius: 16, color: '#fbbf24', weight: 3, fillOpacity: 0.18, dashArray: '5 3',
        interactive: false, className: 'selection-highlight'
      }).addTo(map);
    } else if (layer.getLatLngs) {
      const Ctor = (layer instanceof L.Polygon) ? L.polygon : L.polyline;
      highlight = Ctor(layer.getLatLngs(), {
        color: '#fbbf24', weight: 5, fillOpacity: 0.12, dashArray: '6 4',
        interactive: false, className: 'selection-highlight'
      }).addTo(map);
    }
    if (highlight) _selectionHighlights.push(highlight);
  });
}

// ═══════════════════════════════════════════════════════════════
// GLOBAL ATTRIBUTE TABLE (QGIS-style bottom panel)
// ═══════════════════════════════════════════════════════════════
let _attrTableGid = null;

function openAttrTable(gid) {
  const meta = _manaGroupMeta[gid];
  if (!meta) return;
  _attrTableGid = gid;

  const panel = document.getElementById('attr-table-panel');
  if (!panel) return;

  // Build header
  const visibleCount = meta.allLayers.length - meta.hiddenLayers.size;
  const headerHTML = '<div class="atp-header">'
    + '<span class="atp-title">' + esc(meta.name) + '</span>'
    + '<span class="atp-count">' + visibleCount + ' / ' + meta.allLayers.length + ' elementos</span>'
    + '<button class="atp-close" onclick="closeAttrTable()">' + ICON.x + '</button>'
    + '</div>';

  // Build table wrapper
  const tableHTML = '<div class="atp-table-wrap" id="atp-table-wrap"></div>';

  // Build footer
  const footerHTML = '<div class="atp-footer">'
    + '<button class="atp-btn" onclick="attrTableAddColumn()">' + ICON.plus + ' Añadir columna</button>'
    + '<button class="atp-btn atp-btn-close" onclick="closeAttrTable()">Cerrar</button>'
    + '</div>';

  panel.innerHTML = '<div class="atp-resize-handle" id="atp-resize-handle"></div>' + headerHTML + tableHTML + footerHTML;
  panel.classList.add('open');

  _renderAttrTableBody(gid);
  _initAttrTableResize();

  // Invalidate map size
  setTimeout(() => { if (typeof map !== 'undefined') map.invalidateSize(); }, 50);
}

function closeAttrTable() {
  _attrTableGid = null;
  const panel = document.getElementById('attr-table-panel');
  if (panel) {
    panel.classList.remove('open');
    panel.innerHTML = '';
  }
  setTimeout(() => { if (typeof map !== 'undefined') map.invalidateSize(); }, 50);
}

function _renderAttrTableBody(gid) {
  const meta = _manaGroupMeta[gid];
  if (!meta) return;
  _refreshGroupAttributeSchema(gid);
  const wrap = document.getElementById('atp-table-wrap');
  if (!wrap) return;

  // Get visible layers (respecting filter)
  const visibleLayers = meta.allLayers.filter(l => !meta.hiddenLayers.has(l));

  // Collect all attribute keys sorted
  const attrKeys = Object.keys(meta.attrs).sort();

  let html = '<table class="atp-table"><thead><tr>';
  html += '<th class="atp-th-fixed">#</th>';
  html += '<th class="atp-th-fixed atp-th-zoom"></th>';
  html += '<th>nombre</th>';
  attrKeys.forEach(k => {
    html += '<th>' + esc(k) + '</th>';
  });
  html += '</tr></thead><tbody>';

  visibleLayers.forEach((layer, idx) => {
    const isSelected = _selectedLayers.has(layer);
    const rowClass = isSelected ? 'atp-row selected' : 'atp-row';
    html += '<tr class="' + rowClass + '" data-layer-idx="' + idx + '">';
    html += '<td class="atp-td-fixed atp-td-num">' + (idx + 1) + '</td>';
    html += '<td class="atp-td-fixed atp-td-zoom"><button class="atp-zoom-btn" onclick="attrTableZoom(' + gid + ',' + idx + ')" title="Zoom">' + ICON.search + '</button></td>';

    // Name cell (editable)
    const name = esc(layer._manaName || '');
    html += '<td class="atp-td-edit" contenteditable="true" data-gid="' + gid + '" data-lidx="' + idx + '" data-field="_name" onblur="attrTableSaveCell(this)">' + name + '</td>';

    // Attribute cells (editable)
    const props = layer._manaProperties || {};
    attrKeys.forEach(k => {
      const val = (props[k] !== null && props[k] !== undefined) ? esc(String(props[k])) : '';
      html += '<td class="atp-td-edit" contenteditable="true" data-gid="' + gid + '" data-lidx="' + idx + '" data-field="' + esc(k) + '" onblur="attrTableSaveCell(this)">' + val + '</td>';
    });

    html += '</tr>';
  });

  html += '</tbody></table>';
  wrap.innerHTML = html;
}

function attrTableSaveCell(el) {
  const gid = +el.dataset.gid;
  const lidx = +el.dataset.lidx;
  const field = el.dataset.field;
  const meta = _manaGroupMeta[gid];
  if (!meta) return;

  const visibleLayers = meta.allLayers.filter(l => !meta.hiddenLayers.has(l));
  const layer = visibleLayers[lidx];
  if (!layer) return;

  const newVal = el.textContent.trim();

  if (field === '_name') {
    layer._manaName = newVal;
    if (layer.getPopup && layer.getPopup()) {
      layer.setPopupContent('<strong>' + newVal + '</strong>');
    }
  } else {
    if (!layer._manaProperties) layer._manaProperties = {};
    const num = parseFloat(newVal);
    layer._manaProperties[field] = (newVal !== '' && !isNaN(num) && String(num) === newVal) ? num : newVal;
    _refreshGroupAttributeSchema(gid);
  }

  refreshLabelsForLayer(gid);
  if (typeof saveState === 'function') saveState();
}

function attrTableZoom(gid, lidx) {
  const meta = _manaGroupMeta[gid];
  if (!meta) return;
  const visibleLayers = meta.allLayers.filter(l => !meta.hiddenLayers.has(l));
  const layer = visibleLayers[lidx];
  if (!layer) return;

  if (layer.getBounds) map.fitBounds(layer.getBounds(), { maxZoom: 15, padding: [24, 24] });
  else if (layer.getLatLng) map.setView(layer.getLatLng(), 15);

  // Select this layer
  selectLayerOnMap(layer, false);

  // Highlight the row
  document.querySelectorAll('.atp-row').forEach(r => r.classList.remove('selected'));
  const row = document.querySelector('.atp-row[data-layer-idx="' + lidx + '"]');
  if (row) row.classList.add('selected');
}

function attrTableAddColumn() {
  if (_attrTableGid === null) return;
  const meta = _manaGroupMeta[_attrTableGid];
  if (!meta) return;

  const name = prompt('Nombre de la nueva columna:');
  if (!name || !name.trim()) return;
  const field = name.trim();

  // Register in attrs schema
  if (!meta.attrs[field]) {
    meta.attrs[field] = { type: 'string', values: new Set() };
  }

  // Add empty value to all layers in this group
  meta.allLayers.forEach(l => {
    if (!l._manaProperties) l._manaProperties = {};
    if (!(field in l._manaProperties)) l._manaProperties[field] = '';
  });

  // Re-render table
  _renderAttrTableBody(_attrTableGid);
  if (typeof saveState === 'function') saveState();
  var _lastRow = document.querySelector('.atp-row:last-child .atp-td-edit');
  if (_lastRow) attrInlineFeedback(_lastRow, t('attr_col_added', {field: field}), 'success');
}

function _initAttrTableResize() {
  const handle = document.getElementById('atp-resize-handle');
  const panel = document.getElementById('attr-table-panel');
  if (!handle || !panel) return;

  let startY, startH;

  function onStart(e) {
    e.preventDefault();
    startY = e.touches ? e.touches[0].clientY : e.clientY;
    startH = panel.offsetHeight;
    handle.classList.add('dragging');
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onEnd);
    document.addEventListener('touchmove', onMove, { passive: false });
    document.addEventListener('touchend', onEnd);
  }

  function onMove(e) {
    const y = e.touches ? e.touches[0].clientY : e.clientY;
    const dy = startY - y;
    const newH = Math.max(120, Math.min(600, startH + dy));
    panel.style.height = newH + 'px';
  }

  function onEnd() {
    handle.classList.remove('dragging');
    document.removeEventListener('mousemove', onMove);
    document.removeEventListener('mouseup', onEnd);
    document.removeEventListener('touchmove', onMove);
    document.removeEventListener('touchend', onEnd);
    if (typeof map !== 'undefined') map.invalidateSize();
  }

  handle.addEventListener('mousedown', onStart);
  handle.addEventListener('touchstart', onStart, { passive: false });
}
