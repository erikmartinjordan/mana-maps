// ── ogc-loader.js ─ WMS / WFS / ArcGIS loader ──────────────────

const _wmsServices = [];
let _wmsIdCounter = 0;
let _ogcCatalogOpen = false;

function _host(url) {
  try { return new URL(url).hostname; } catch(e) { return url.substring(0,30); }
}

function _ogcT(key, params) {
  if (typeof t === 'function') return t(key, params);
  return key;
}

function _ogcEsc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function _ogcErr(code, message) {
  var err = new Error(message);
  err.code = code;
  return err;
}

// ── CATÁLOGO ────────────────────────────────────────────────────
const OGC_CATALOG = [
  { section: 'ICGC · Catalunya' },
  { name: 'Topogràfic',             type: 'wms', url: 'https://geoserveis.icgc.cat/servei/catalunya/mapa-base/wms' },
  { name: 'Ortofotos',              type: 'wms', url: 'https://geoserveis.icgc.cat/servei/catalunya/ortofoto/wms' },
  { name: 'Geològic 1:50 000',      type: 'wms', url: 'https://geoserveis.icgc.cat/servei/catalunya/mapa-geologic/wms' },
  { name: 'Municipis de Catalunya',  type: 'wfs', url: 'https://geoserveis.icgc.cat/servei/catalunya/divisions-administratives/wfs' },
  { section: 'IGN · España' },
  { name: 'Mapa raster',            type: 'wms', url: 'https://www.ign.es/wms-inspire/mapa-raster' },
  { name: 'PNOA Ortoimágenes',      type: 'wms', url: 'https://www.ign.es/wms-inspire/pnoa-ma' },
  { name: 'Hidrografía',            type: 'wms', url: 'https://servicios.idee.es/wms-inspire/hidrografia' },
  { section: 'Otros' },
  { name: 'Catastro INSPIRE',       type: 'wms', url: 'https://ovc.catastro.meh.es/cartografia/INSPIRE/spadgcwms.aspx' },
];

// ── DETECCIÓN DE TIPO ───────────────────────────────────────────
function _normalizeOgcType(raw) {
  var t = String(raw || '').trim().toLowerCase();
  if (!t) return null;
  if (t === 'wms' || t === 'ogc-wms' || t === 'image') return 'wms';
  if (t === 'wfs' || t === 'ogc-wfs' || t === 'vector' || t === 'geojson') return 'wfs';
  if (t === 'arcgis' || t === 'esri' || t === 'rest') return 'arcgis';
  return null;
}

function _detectType(url) {
  var u = (url || '').toLowerCase();
  if (u.includes('/rest/services/') || u.includes('/mapserver') || u.includes('/featureserver')) return 'arcgis';
  if (u.includes('/wfs') || u.includes('service=wfs') || u.includes('request=getfeature')) return 'wfs';
  return 'wms';
}

// ── ENTRY POINT — se dispara con Enter ──────────────────────────
async function loadUnifiedOGC() {
  var input = document.getElementById('ogc-url-input');
  if (!input) return;
  var url = input.value.trim();
  if (!url) return;

  // Feedback visual en el input
  input.disabled = true;
  input.classList.add('ogc-loading');

  try {
    var res = await loadOgcFromURL(url, {});
    if (!res || res.ok === false) throw new Error((res && res.msg) || _ogcT('ogc_error_generic'));
    input.value = '';
  } catch (e) {
    console.error('OGC:', e);
    manaAlert('Error: ' + e.message, 'error');
  } finally {
    input.disabled = false;
    input.classList.remove('ogc-loading');
    input.focus();
  }
}

// Punto de entrada programático (chat / IA). Devuelve siempre un resultado
// estructurado y nunca lanza: { ok, type, count, layers, layer, serviceId… }.
async function loadOgcFromURL(url, opts) {
  opts = opts || {};
  var clean = String(url == null ? '' : url).trim().replace(/[),.;]+$/, '');
  if (!/^https?:\/\/[^\s]+$/i.test(clean)) {
    return { ok: false, error: 'url', msg: _ogcT('ogc_error_url') };
  }
  try {
    var type = _normalizeOgcType(opts.type) || _detectType(clean);
    if (type === 'wfs') return await _loadWFS(clean, opts);
    if (type === 'arcgis') return await _loadArcGIS(clean, opts);
    return await _loadWMS(clean, opts);
  } catch (e) {
    return {
      ok: false,
      error: (e && e.code) || 'ogc',
      msg: (e && e.message) || _ogcT('ogc_error_generic')
    };
  }
}

// Enter para cargar
document.addEventListener('DOMContentLoaded', function() {
  var inp = document.getElementById('ogc-url-input');
  if (inp) inp.addEventListener('keydown', function(e) {
    if (e.key === 'Enter') { e.preventDefault(); loadUnifiedOGC(); }
  });
});

// ═════════════════════════════════════════════════════════════════
// WMS — GetCapabilities → checkboxes de capas
// ═════════════════════════════════════════════════════════════════
function _parseWmsCapabilitiesLayers(xml) {
  var all = [];
  if (!xml) return all;
  var nodes = [];
  try {
    if (typeof xml.getElementsByTagNameNS === 'function') nodes = Array.prototype.slice.call(xml.getElementsByTagNameNS('*', 'Layer') || []);
    if (!nodes.length && typeof xml.getElementsByTagName === 'function') nodes = Array.prototype.slice.call(xml.getElementsByTagName('Layer') || []);
    if (!nodes.length && typeof xml.querySelectorAll === 'function') nodes = Array.prototype.slice.call(xml.querySelectorAll('Layer') || []);
  } catch (e) { nodes = []; }

  function nodeLocal(el) {
    var name = String((el && (el.localName || el.nodeName)) || '');
    return name.replace(/^.*:/, '').toLowerCase();
  }
  function directChild(el, wanted) {
    if (!el || !el.childNodes) return null;
    for (var i = 0; i < el.childNodes.length; i++) {
      var child = el.childNodes[i];
      if (child && child.nodeType === 1 && nodeLocal(child) === wanted) return child;
    }
    return null;
  }

  nodes.forEach(function(el) {
    var nameEl = directChild(el, 'name');
    var name = nameEl && nameEl.textContent ? String(nameEl.textContent).trim() : '';
    if (!name) return;
    var titleEl = directChild(el, 'title');
    var title = titleEl && titleEl.textContent ? String(titleEl.textContent).trim() : name;
    var parentLocal = nodeLocal(el.parentNode);
    all.push({ name: name, title: title, nested: parentLocal === 'layer' });
  });

  // En capacidades reales las capas seleccionables están anidadas; si el XML
  // de prueba solo trae una capa raíz con Name también se acepta.
  var nested = all.filter(function(item) { return item.nested; });
  var pool = nested.length ? nested : all;
  var seen = {};
  var out = [];
  pool.forEach(function(item) {
    if (seen[item.name]) return;
    seen[item.name] = true;
    out.push({ name: item.name, title: item.title });
  });
  return out;
}

async function _loadWMS(url, opts) {
  opts = opts || {};
  if (!opts.silent) showToast(t('ogc_connecting'));

  var baseUrl = url.split('?')[0];
  var requestedLayers = '';
  if (opts.layers != null) requestedLayers = Array.isArray(opts.layers) ? opts.layers.join(',') : String(opts.layers);
  if (!requestedLayers && opts.layer != null) requestedLayers = Array.isArray(opts.layer) ? opts.layer.join(',') : String(opts.layer);
  try {
    var p = new URL(url);
    if (!requestedLayers) {
      requestedLayers = p.searchParams.get('layers') || p.searchParams.get('LAYERS') || p.searchParams.get('Layers') || '';
    }
    baseUrl = p.origin + p.pathname;
  } catch(e) {}
  requestedLayers = String(requestedLayers || '').trim();

  if (requestedLayers) {
    var svcDirect = _addDirectWMS(baseUrl, requestedLayers, opts.name || requestedLayers, opts);
    if (!opts.silent) showToast(t('ogc_added'));
    if (typeof saveState === 'function') saveState();
    return {
      ok: true,
      type: 'wms',
      provider: 'wms',
      url: url,
      hostname: svcDirect.hostname,
      serviceId: svcDirect.id,
      count: 1,
      layers: svcDirect.layers.map(function(l) { return { name: l.name, title: l.title, active: !!svcDirect.activeLayers[l.name] }; }),
      layer: requestedLayers,
      name: opts.name || requestedLayers
    };
  }

  // GetCapabilities. Si la URL ya pide las capacidades, se usa tal cual;
  // si no, se añaden en minúsculas (parámetros WMS insensibles a mayúsculas).
  var capsUrl = (/[?&]request=getcapabilities(?:&|$)/i.test(url))
    ? url
    : (baseUrl + '?service=WMS&request=getcapabilities');
  var text;
  try {
    var resp = await fetch(capsUrl);
    if (!resp.ok) throw new Error('HTTP ' + resp.status);
    text = await resp.text();
  } catch(e) {
    try {
      var resp2 = await fetch('https://api.allorigins.win/raw?url=' + encodeURIComponent(capsUrl));
      if (!resp2.ok) throw new Error('Proxy HTTP ' + resp2.status);
      text = await resp2.text();
    } catch(e2) {
      throw _ogcErr('network', _ogcT('ogc_error_unreachable'));
    }
  }

  var xml;
  try { xml = new DOMParser().parseFromString(text, 'text/xml'); } catch (e) { xml = null; }
  var layers = _parseWmsCapabilitiesLayers(xml);
  if (!layers.length) throw _ogcErr('layers', _ogcT('ogc_error_no_layers'));

  var svc = { id: ++_wmsIdCounter, baseUrl: baseUrl, hostname: opts.name || _host(url), layers: layers, activeLayers: {} };
  _wmsServices.push(svc);
  _toggleWMSCap(svc.id, layers[0].name, true);
  _renderWMSPanel();
  if (!opts.silent) showToast(layers.length + (' ' + t('ogc_layers_available')));
  if (typeof saveState === 'function') saveState();
  return {
    ok: true,
    type: 'wms',
    provider: 'wms',
    url: url,
    hostname: svc.hostname,
    serviceId: svc.id,
    count: layers.length,
    layers: layers.map(function(l, i) { return { name: l.name, title: l.title, active: i === 0 }; }),
    layer: layers[0].name,
    name: svc.hostname
  };
}

function _addDirectWMS(baseUrl, layers, label, opts) {
  opts = opts || {};
  if (typeof L === 'undefined' || !L || typeof L.tileLayer !== 'object' || typeof L.tileLayer.wms !== 'function') {
    throw _ogcErr('leaflet', _ogcT('ogc_error_generic'));
  }
  if (typeof map === 'undefined' || !map) {
    throw _ogcErr('map', _ogcT('ogc_error_generic'));
  }
  var tl = L.tileLayer.wms(baseUrl, { layers: layers, format: 'image/png', transparent: true, attribution: label || _host(baseUrl) }).addTo(map);
  var svc = { id: ++_wmsIdCounter, baseUrl: baseUrl, hostname: label || _host(baseUrl), layers: [{ name: layers, title: label || layers }], activeLayers: {} };
  svc.activeLayers[layers] = tl;
  _wmsServices.push(svc);
  _renderWMSPanel();
  return svc;
}

function _toggleWMSCap(svcId, layerName, forceOn) {
  var svc = _wmsServices.find(function(s) { return s.id === svcId; });
  if (!svc) return;
  if (svc.activeLayers[layerName] && !forceOn) {
    map.removeLayer(svc.activeLayers[layerName]);
    delete svc.activeLayers[layerName];
  } else if (!svc.activeLayers[layerName]) {
    var tl = L.tileLayer.wms(svc.baseUrl, { layers: layerName, format: 'image/png', transparent: true, attribution: svc.hostname }).addTo(map);
    svc.activeLayers[layerName] = tl;
  }
  _renderWMSPanel();
}

function _removeWMSService(svcId) {
  var idx = _wmsServices.findIndex(function(s) { return s.id === svcId; });
  if (idx === -1) return;
  var svc = _wmsServices[idx];
  Object.keys(svc.activeLayers).forEach(function(k) { if (map.hasLayer(svc.activeLayers[k])) map.removeLayer(svc.activeLayers[k]); });
  _wmsServices.splice(idx, 1);
  _renderWMSPanel();
  showToast(t('ogc_removed'));
}

function clearOgcServices() {
  _wmsServices.forEach(function(svc) {
    Object.keys(svc.activeLayers || {}).forEach(function(k) {
      try { if (map && map.hasLayer(svc.activeLayers[k])) map.removeLayer(svc.activeLayers[k]); } catch (e) {}
    });
  });
  _wmsServices.length = 0;
  _renderWMSPanel();
}

function _renderWMSPanel() {
  var el = document.getElementById('wms-layer-list');
  if (!el) return;
  if (!_wmsServices.length) { el.innerHTML = ''; return; }
  var html = '';
  _wmsServices.forEach(function(svc) {
    var n = Object.keys(svc.activeLayers).length;
    html += '<div class="wms-svc" data-ogc-service="' + svc.id + '">';
    html += '<div class="wms-svc-header"><span class="wms-svc-name">' + _ogcEsc(svc.hostname) + '</span>';
    html += '<span class="wms-svc-count">' + n + '/' + svc.layers.length + '</span>';
    html += '<button class="wms-svc-del" onclick="_removeWMSService(' + svc.id + ')" title="Eliminar">&times;</button></div>';
    svc.layers.slice(0, 12).forEach(function(l) {
      var on = !!svc.activeLayers[l.name];
      var safeName = String(l.name).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
      html += '<label class="wms-layer-check"><input type="checkbox" ' + (on ? 'checked' : '') +
        ' onchange="_toggleWMSCap(' + svc.id + ',\'' + safeName + '\')"><span class="wms-layer-name">' + _ogcEsc(l.title) + '</span></label>';
    });
    if (svc.layers.length > 12) html += '<div class="wms-more">+ ' + (svc.layers.length - 12) + ' capas m\u00e1s</div>';
    html += '</div>';
  });
  el.innerHTML = html;
}

// ═════════════════════════════════════════════════════════════════
// WFS — múltiples intentos + proxy CORS
// ═════════════════════════════════════════════════════════════════
async function _loadWFS(url, opts) {
  opts = opts || {};
  if (!opts.silent) showToast(LANG==='en'?'Loading WFS…':'Cargando WFS…');

  if (url.toLowerCase().includes('request=getfeature')) return await _fetchWFS(url, opts);

  var base = url.split('?')[0];
  var attempts = [
    base + '?service=WFS&version=2.0.0&request=GetFeature&outputFormat=application/json&count=2000',
    base + '?service=WFS&version=1.1.0&request=GetFeature&outputFormat=application/json&maxFeatures=2000',
    base + '?service=WFS&version=2.0.0&request=GetFeature&outputFormat=geojson&count=2000',
  ];

  var lastErr;
  for (var i = 0; i < attempts.length; i++) {
    try { return await _fetchWFS(attempts[i], opts); } catch(e) { lastErr = e; }
  }
  // Proxy CORS
  try { return await _fetchWFS('https://api.allorigins.win/raw?url=' + encodeURIComponent(attempts[0]), opts); } catch(e) {}

  throw _ogcErr('network', _ogcT('ogc_error_wfs') + (lastErr ? ' ' + lastErr.message : ''));
}

async function _fetchWFS(fetchUrl, opts) {
  opts = opts || {};
  var resp = await fetch(fetchUrl);
  if (!resp.ok) throw new Error('HTTP ' + resp.status);
  var text = await resp.text();
  if (text.trim().charAt(0) === '<' && text.indexOf('Exception') > -1) {
    var m = text.match(/<(?:ows:)?ExceptionText>([\s\S]*?)<\/(?:ows:)?ExceptionText>/);
    throw new Error(m ? m[1].trim() : 'Error XML del servidor');
  }
  var geo;
  try { geo = JSON.parse(text); } catch(e) { throw new Error('Respuesta no es JSON'); }
  if (!geo.features || !geo.features.length) throw new Error('Sin features');
  if (typeof loadGeoJSON !== 'function') throw _ogcErr('unavailable', _ogcT('ogc_error_generic'));
  var layerName = opts.name || ('WFS: ' + _host(fetchUrl));
  var layer = await Promise.resolve(loadGeoJSON(geo, layerName));
  if (!opts.silent) showToast(geo.features.length + ' features WFS ✓');
  if (typeof saveState === 'function') saveState();
  return {
    ok: true,
    type: 'wfs',
    provider: 'wfs',
    url: fetchUrl,
    hostname: _host(fetchUrl),
    count: geo.features.length,
    layer: layerName,
    name: layerName,
    layerRef: layer || null
  };
}

// ═════════════════════════════════════════════════════════════════
// ArcGIS
// ═════════════════════════════════════════════════════════════════
async function _loadArcGIS(url, opts) {
  opts = opts || {};
  if (!opts.silent) showToast(LANG==='en'?'Loading ArcGIS…':'Cargando ArcGIS…');
  url = url.replace(/\/$/, '');
  var all = [], offset = 0, limit = 1000, more = true;
  while (more) {
    var sep = url.includes('?') ? '&' : '?';
    var r = await fetch(url + '/query' + sep + 'where=1%3D1&outFields=*&f=geojson&resultOffset=' + offset + '&resultRecordCount=' + limit);
    if (!r.ok) throw _ogcErr('http', 'HTTP ' + r.status);
    var d = await r.json();
    if (d.features && d.features.length) { all.push.apply(all, d.features); offset += d.features.length; }
    more = d.exceededTransferLimit === true && d.features && d.features.length === limit;
    if (more && !opts.silent) showToast('ArcGIS\u2026 ' + all.length);
  }
  if (!all.length) throw _ogcErr('empty', _ogcT('ogc_error_empty'));
  if (typeof loadGeoJSON !== 'function') throw _ogcErr('unavailable', _ogcT('ogc_error_generic'));
  var layerName = opts.name || ('ArcGIS: ' + _host(url));
  var layer = await Promise.resolve(loadGeoJSON({ type: 'FeatureCollection', features: all }, layerName));
  if (!opts.silent) showToast(all.length + (' ' + t('ogc_elements')));
  if (typeof saveState === 'function') saveState();
  return {
    ok: true,
    type: 'arcgis',
    provider: 'arcgis',
    url: url,
    hostname: _host(url),
    count: all.length,
    layer: layerName,
    name: layerName,
    layerRef: layer || null
  };
}

// ── CATÁLOGO ────────────────────────────────────────────────────
function toggleOGCCatalog() {
  var el = document.getElementById('ogc-catalog-list');
  var arrow = document.getElementById('ogc-cat-chevron');
  if (!el) return;
  _ogcCatalogOpen = !_ogcCatalogOpen;
  el.style.display = _ogcCatalogOpen ? 'block' : 'none';
  if (arrow) arrow.classList.toggle('open', _ogcCatalogOpen);
  if (_ogcCatalogOpen && !el.innerHTML) _renderCatalog();
}

function _renderCatalog() {
  var el = document.getElementById('ogc-catalog-list');
  if (!el) return;
  var h = '';
  OGC_CATALOG.forEach(function(item) {
    if (item.section) {
      h += '<div class="ogc-cat-hd">' + item.section + '</div>';
    } else {
      h += '<button class="tool-btn ogc-cat-btn" onclick="loadFromCatalog(\'' + item.url + '\')" title="' + item.url + '">';
      h += '<span class="ogc-cat-badge ogc-badge-' + item.type + '">' + item.type.toUpperCase() + '</span>';
      h += '<span class="btn-label">' + item.name + '</span>';
      h += '</button>';
    }
  });
  el.innerHTML = h;
}

function loadFromCatalog(url) {
  var inp = document.getElementById('ogc-url-input');
  if (inp) inp.value = url;
  if (_ogcCatalogOpen) toggleOGCCatalog();
  loadUnifiedOGC();
}

// Exponer para chat/IA y pruebas.
if (typeof window !== 'undefined') {
  window.loadOgcFromURL = loadOgcFromURL;
  window.addOgcLayerFromURL = loadOgcFromURL;
  window.clearOgcServices = clearOgcServices;
}

// ── BACKWARD COMPAT ─────────────────────────────────────────────
function loadOGCService() { loadUnifiedOGC(); }
function loadArcGISService() { loadUnifiedOGC(); }
var _wmsOverlays = [];
function toggleWMSLayer() {}
function removeWMSLayer() {}
function _renderWMSLayers() { _renderWMSPanel(); }
