// ── globe.js ─ 3D Globe (MapLibre GL JS) ──

var globeMap = null;
var spinActive = false;
var spinRAF = null;
var globePopup = null;
var _globeDrawnLayerIds = [];

// El «espacio» exterior del globo lo dibuja MapLibre con la propiedad `sky`.
// Sin definirla usa un azul oscuro que desentona en modo claro; la fijamos por
// tema para que el fondo del contenedor (--map-bg) y la atmósfera sean coherentes.
function getManaGlobeSky(isDark) {
  return isDark ? {
    'sky-color': '#0b1220',
    'horizon-color': '#1e293b',
    'fog-color': '#1a1a1a',
    'fog-ground-blend': 0.5,
    'horizon-fog-blend': 0.5,
    'sky-horizon-blend': 0.5,
    'atmosphere-blend': 0.5
  } : {
    'sky-color': '#bfe3ff',
    'horizon-color': '#eef7ff',
    'fog-color': '#ffffff',
    'fog-ground-blend': 0.5,
    'horizon-fog-blend': 0.5,
    'sky-horizon-blend': 0.5,
    'atmosphere-blend': 0.5
  };
}

function applyGlobeSky() {
  if (!globeMap || typeof globeMap.setSky !== 'function') return;
  var isDark = (typeof isDarkMapTheme === 'function') && isDarkMapTheme();
  try { globeMap.setSky(getManaGlobeSky(isDark)); } catch (e) {}
}

function initGlobe() {
  try {
    var container = document.getElementById('globe');
    var rect = container.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) {
      console.warn('Globe container has 0 dimensions, retrying...');
      setTimeout(initGlobe, 150);
      return;
    }

    globeMap = new maplibregl.Map({
      container: 'globe',
      style: getManaBasemapStyleUrl(isDarkMapTheme()),
      center: [map.getCenter().lng, map.getCenter().lat],
      zoom: Math.max(1.5, Math.min(map.getZoom() - 1, 2.2)),
      maxPitch: 85,
      attributionControl: false
    });

    globeMap.on('load', function() {
      globeMap.resize();
      try { globeMap.setProjection({type: 'globe'}); } catch(e) { console.warn('setProjection:', e); }
      applyGlobeSky();
      syncToGlobe();
      updateCompassIcon();
      if (typeof initGlobeHand === 'function') initGlobeHand();
    });

    globeMap.on('click', onGlobeFeatureClick);
    globeMap.on('click', onGlobePointClick);
    globeMap.on('rotate', updateCompassIcon);

    setTimeout(function() { if (globeMap) globeMap.resize(); }, 300);
    setGlobeAttributionSignature();

    globeMap.on('mousedown', function() { if (spinActive) toggleSpin(); });
    globeMap.on('touchstart', function() { if (spinActive) toggleSpin(); });
    globeMap.on('zoomend', function(){
      if (typeof _updateTileLabelVisibility === 'function') _updateTileLabelVisibility();
      if (globeMap.getZoom() > 2.6 && typeof activeBase !== 'undefined' && activeBase === 'globe' && !window._autoGlobeLock) {
        // No volver a 2D si a ese zoom el mundo seguiría duplicándose.
        var targetZoom = 2.8;
        if (typeof manaMinZoomWithoutDuplication === 'function') {
          targetZoom = Math.max(targetZoom, Math.ceil(manaMinZoomWithoutDuplication()));
        }
        window._autoGlobeLock = true;
        if (typeof setBaseLayer === 'function') {
          var c = globeMap.getCenter();
          setBaseLayer('map');
          setTimeout(function(){ 
            if (typeof map !== 'undefined' && map.setView) map.setView([c.lat, c.lng], targetZoom, {animate:false});
            window._autoGlobeLock = false;
          }, 550);
        }
      }
    });
  } catch(e) {
    console.error('Error initializing 3D globe:', e);
    manaAlert('Globe 3D init error: ' + e.message, 'error');
  }
}

function setGlobeAttributionSignature() {
  var container = document.getElementById('globe');
  if (!container || container.querySelector('.mana-globe-attribution')) return;
  var attr = document.createElement('div');
  attr.className = 'mana-globe-attribution';
  attr.innerHTML =
    '<a class="maplibre-prefix-link" href="https://maplibre.org" target="_blank" rel="noopener noreferrer">' +
      '<span class="leaflet-prefix-dot" aria-hidden="true"></span>MapLibre' +
    '</a> | <a href="https://openfreemap.org" target="_blank" rel="noopener noreferrer">OpenFreeMap</a>';
  container.appendChild(attr);
}

function updateGlobeBaseStyle(isDark) {
  if (!globeMap || !globeMap.setStyle) return;
  var nextStyle = getManaBasemapStyleUrl(isDark);
  if (globeMap._manaStyleUrl === nextStyle) return;
  globeMap._manaStyleUrl = nextStyle;
  globeMap.setStyle(nextStyle);
  globeMap.once('style.load', function() {
    try { globeMap.setProjection({type: 'globe'}); } catch(e) { console.warn('setProjection:', e); }
    applyGlobeSky();
    syncToGlobe();
  });
}

// Anchors for globe-native labels. Areas use the centre of their bounding box
// (matching the 2D MultiPolygon anchor) instead of one label per polygon part,
// which duplicated names like «Canadá» on every island. Lines take their midpoint.
function _manaGlobeLabelAnchor(geom) {
  if (!geom || !geom.coordinates) return null;
  if (geom.type === 'LineString') {
    var c = geom.coordinates;
    return c.length ? c[Math.floor(c.length / 2)] : null;
  }
  if (geom.type === 'MultiLineString') {
    var l = geom.coordinates[0];
    return l && l.length ? l[Math.floor(l.length / 2)] : null;
  }
  var pts = [];
  (function walk(a) {
    if (!Array.isArray(a)) return;
    if (typeof a[0] === 'number') { pts.push(a); return; }
    for (var i = 0; i < a.length; i++) walk(a[i]);
  })(geom.coordinates);
  if (!pts.length) return null;
  var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (var j = 0; j < pts.length; j++) {
    x0 = Math.min(x0, pts[j][0]); y0 = Math.min(y0, pts[j][1]);
    x1 = Math.max(x1, pts[j][0]); y1 = Math.max(y1, pts[j][1]);
  }
  return [(x0 + x1) / 2, (y0 + y1) / 2];
}

function _removeDrawnGlobeLayers() {
  if (!globeMap) return;
  try {
    var style = globeMap.getStyle && globeMap.getStyle();
    if (style && style.layers) {
      style.layers.forEach(function(layer) {
        if (layer && typeof layer.id === 'string' && layer.id.indexOf('drawn-') === 0) {
          try { globeMap.removeLayer(layer.id); } catch (e) {}
        }
      });
    }
    if (style && style.sources) {
      Object.keys(style.sources).forEach(function(id) {
        if (id === 'drawn' || id.indexOf('drawn-') === 0) {
          try { globeMap.removeSource(id); } catch (e) {}
        }
      });
    }
  } catch (e) {
    console.warn('globe drawn layer cleanup failed:', e);
  }
  _globeDrawnLayerIds = [];
}

function syncToGlobe() {
  if (!globeMap) return;
  if (globePopup) { globePopup.remove(); globePopup = null; }
  _removeDrawnGlobeLayers();

  var geo = getEnrichedGeoJSON();
  // Las capas ocultas con el ojo se exportan con _manaGroupHidden para poder
  // restaurarlas, pero el globo solo debe pintar lo visible.
  geo.features = geo.features.filter(function(f) {
    return !(f && f.properties && f.properties._manaGroupHidden);
  });
  if (!geo.features.length) return;

  var _emojiMap = {
    emoji_fire:'\uD83D\uDD25', emoji_collision:'\uD83D\uDCA5', emoji_water:'\uD83C\uDF0A', emoji_star:'\u2B50', emoji_heart:'\u2764\uFE0F', emoji_diamond:'\uD83D\uDC8E',
    emoji_home:'\uD83C\uDFE0', emoji_building:'\uD83C\uDFE2', emoji_tree:'\uD83C\uDF32', emoji_mountain:'\uD83C\uDFD4\uFE0F', emoji_beach:'\uD83C\uDFD6\uFE0F',
    emoji_camping:'\u26FA', emoji_flower:'\uD83C\uDF38', emoji_sun:'\u2600\uFE0F', emoji_moon:'\uD83C\uDF19', emoji_car:'\uD83D\uDE97', emoji_bus:'\uD83D\uDE8C',
    emoji_train:'\uD83D\uDE82', emoji_plane:'\u2708\uFE0F', emoji_ship:'\uD83D\uDEA2', emoji_bike:'\uD83D\uDEB2', emoji_walk:'\uD83D\uDEB6', emoji_parking:'\uD83C\uDD7F\uFE0F',
    emoji_fuel:'\u26FD', emoji_camera:'\uD83D\uDCF7', emoji_music:'\uD83C\uDFB5', emoji_soccer:'\u26BD', emoji_trophy:'\uD83C\uDFC6', emoji_ski:'\uD83C\uDFBF',
    emoji_swim:'\uD83C\uDFCA', emoji_paint:'\uD83C\uDFA8', emoji_game:'\uD83C\uDFAE', emoji_warning:'\u26A0\uFE0F', emoji_info:'\u2139\uFE0F', emoji_question:'\u2753',
    emoji_check:'\u2705', emoji_cross:'\u274C', emoji_lock:'\uD83D\uDD12', emoji_key:'\uD83D\uDD11', emoji_target:'\uD83C\uDFAF', emoji_pin:'\uD83D\uDCCC',
    emoji_pushpin:'\uD83D\uDCCC', emoji_flag:'\uD83C\uDFC1', emoji_gift:'\uD83C\uDF81', emoji_money:'\uD83D\uDCB0', emoji_bulb:'\uD83D\uDCA1', emoji_party:'\uD83C\uDF89',
    emoji_trash:'\uD83D\uDDD1\uFE0F', emoji_package:'\uD83D\uDCE6', emoji_hospital:'\uD83C\uDFE5', emoji_school:'\uD83C\uDFEB', emoji_church:'\u26EA',
    emoji_museum:'\uD83C\uDFDB\uFE0F', emoji_moai:'\uD83D\uDDFF', emoji_hotel:'\uD83C\uDFE8', emoji_store:'\uD83C\uDFEA', emoji_bank:'\uD83C\uDFE6', emoji_factory:'\uD83C\uDFED', emoji_restaurant:'\uD83C\uDF7D\uFE0F',
    emoji_burger:'\uD83C\uDF54', emoji_pizza:'\uD83C\uDF55', emoji_coffee:'\u2615', emoji_beer:'\uD83C\uDF7A', emoji_wine:'\uD83C\uDF77', emoji_cocktail:'\uD83C\uDF79',
    emoji_sushi:'\uD83C\uDF63', emoji_icecream:'\uD83C\uDF66', emoji_rain:'\uD83C\uDF27\uFE0F'
  };
  // Generate raster emoji images tinted with the feature color (outline) so the
  // legend ramp matches the globe; cached per (markerType, color).
  function _globeEnsureEmojiImage(mt, color) {
    var id = 'emoji-' + mt + '-' + String(color).replace('#', '').toLowerCase();
    if (globeMap.hasImage && globeMap.hasImage(id)) return id;
    var emoji = _emojiMap[mt];
    if (!emoji) return id;
    var size = 72;
    var cssFont = 'px Apple Color Emoji, Segoe UI Emoji, Noto Color Emoji, sans-serif';
    var cx = size/2, cy = size/2 + 1;
    var emojiPx = size*0.62;
    // Solid silhouette of the emoji (same footprint), tintable to any color.
    function _globeEmojiTint(col) {
      var c = document.createElement('canvas');
      c.width = size; c.height = size;
      var g = c.getContext('2d');
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = emojiPx + cssFont;
      g.fillStyle = '#000';
      try { g.fillText(emoji, cx, cy); } catch(e){}
      g.globalCompositeOperation = 'source-in';
      g.fillStyle = col;
      g.fillRect(0, 0, size, size);
      return c;
    }

    var canvas = document.createElement('canvas');
    canvas.width = size; canvas.height = size;
    var ctx = canvas.getContext('2d');
    // Die-cut double contour (AGENTS.md §9): white outer halo, then a ring in the
    // legend color hugging the emoji, then the emoji itself on top.
    function _globeEmojiDilate(img, r) {
      var n = Math.max(20, Math.round(r * 8));
      for (var i = 0; i < n; i++) {
        var a = (i / n) * Math.PI * 2;
        ctx.drawImage(img, Math.cos(a) * r, Math.sin(a) * r);
      }
    }
    _globeEmojiDilate(_globeEmojiTint('#ffffff'), emojiPx * 0.106);
    _globeEmojiDilate(_globeEmojiTint(color), emojiPx * 0.0625);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = emojiPx + cssFont;
    try { ctx.fillText(emoji, cx, cy); } catch(e){}
    if (globeMap.addImage) {
      try { globeMap.addImage(id, canvas, {pixelRatio: 2, sdf: false}); } catch(e){}
      try {
        if (!globeMap.hasImage(id)) {
          var data = ctx.getImageData(0,0,size,size);
          globeMap.addImage(id, data, {pixelRatio: 2});
        }
      } catch(e){}
    }
    return id;
  }
  geo.features.forEach(function(f) {
    f.properties._type = f.geometry.type;
    var lp = f.properties;
    var ls = lp._manaLabelStyle || {};
    if (ls.field && ls.field !== 'name' && ls.field !== '_manaName' && ls.field !== 'País' && ls.field !== 'Pais') {
      lp._manaLabel = lp[ls.field] != null ? String(lp[ls.field]) : '';
      lp._manaLabelOffsetY = -1.8;
    } else {
      lp._manaLabel = String(lp.name || lp._manaName || '');
    }
    var mt = f.properties._manaMarkerType;
    if (mt && _emojiMap[mt]) {
      var mc = f.properties._manaColor;
      var outline = (typeof mc === 'string' && /^#[0-9a-f]{3,8}$/i.test(mc)) ? mc : '#ffffff';
      f.properties._manaIcon = _globeEnsureEmojiImage(mt, outline);
      f.properties._manaEmoji = _emojiMap[mt];
      var sz = f.properties._manaEmojiSize;
      if (!sz) {
        var areaStr = f.properties.Area || f.properties.area || '';
        var ha = 0;
        if (typeof _parseArea === 'function') ha = _parseArea(areaStr);
        else if (typeof areaStr === 'string') {
          var s = areaStr.replace(/[~, ]/g,'').toLowerCase();
          var mm = s.match(/^([\d.]+)m/); if (mm) ha = parseFloat(mm[1])*1e6;
          else { mm = s.match(/^([\d.]+)k/); if (mm) ha = parseFloat(mm[1])*1e3; }
        }
        if (ha >= 1e7) f.properties._manaEmojiSize = 42;
        else if (ha >= 1e6) f.properties._manaEmojiSize = 36;
        else if (ha >= 1e5) f.properties._manaEmojiSize = 30;
        else if (ha >= 1e4) f.properties._manaEmojiSize = 26;
        else f.properties._manaEmojiSize = 22;
      }
    }
  });

  // Una capa MapLibre por grupo y tipo de geometría, en el mismo orden que el
  // panel (de atrás a delante). Así el 3D respeta el apilado del 2D: un grupo
  // inferior no puede pintar por encima de uno superior.
  var emojiMarkerTypes = Object.keys(_emojiMap);
  var buckets = {};
  var bucketOrder = [];
  geo.features.forEach(function(f) {
    if (!f || !f.geometry) return;
    var rawGid = f.properties && f.properties._manaGroupId;
    var key = rawGid != null ? String(rawGid) : 'nogroup';
    f.properties._globeGroupKey = key;
    if (!buckets[key]) { buckets[key] = []; bucketOrder.push(key); }
    buckets[key].push(f);
  });

  var orderedKeys = [];
  if (typeof _groupOrder !== 'undefined' && Array.isArray(_groupOrder)) {
    _groupOrder.forEach(function(gid) {
      var key = String(gid);
      if (buckets[key]) orderedKeys.push(key);
    });
  }
  bucketOrder.forEach(function(key) {
    if (orderedKeys.indexOf(key) === -1) orderedKeys.push(key);
  });

  globeMap.addSource('drawn', { type: 'geojson', data: geo });

  var _isDarkGlobe = (typeof isDarkMapTheme === 'function' && isDarkMapTheme());
  var fillTypes = ['Polygon', 'MultiPolygon'];
  var lineTypes = ['LineString', 'MultiLineString', 'Polygon', 'MultiPolygon'];

  orderedKeys.forEach(function(key) {
    var features = buckets[key] || [];
    var hasFill = false, hasLine = false, hasCircle = false, hasEmoji = false;
    features.forEach(function(f) {
      var type = f.geometry && f.geometry.type;
      var markerType = f.properties && f.properties._manaMarkerType;
      if (fillTypes.indexOf(type) !== -1) hasFill = true;
      if (lineTypes.indexOf(type) !== -1) hasLine = true;
      if (type === 'Point') {
        if (markerType && emojiMarkerTypes.indexOf(markerType) !== -1) hasEmoji = true;
        else hasCircle = true;
      }
    });

    var safe = key.replace(/[^a-zA-Z0-9_-]/g, '_');
    var groupFilter = ['==', ['get', '_globeGroupKey'], key];

    if (hasFill) {
      var fillId = 'drawn-fills-' + safe;
      globeMap.addLayer({
        id: fillId, type: 'fill', source: 'drawn',
        filter: ['all', groupFilter, ['in', ['get', '_type'], ['literal', fillTypes]]],
        paint: { 'fill-color': ['get', 'color'], 'fill-opacity': ['coalesce', ['get', '_manaFillOpacity'], _isDarkGlobe ? 0.32 : 0.25] }
      });
      _globeDrawnLayerIds.push(fillId);
    }
    if (hasLine) {
      var lineId = 'drawn-lines-' + safe;
      globeMap.addLayer({
        id: lineId, type: 'line', source: 'drawn',
        filter: ['all', groupFilter, ['in', ['get', '_type'], ['literal', lineTypes]]],
        paint: { 'line-color': ['coalesce', ['get', '_manaBorderColor'], ['get', 'color']], 'line-width': 2.5 }
      });
      _globeDrawnLayerIds.push(lineId);
    }
    if (hasCircle) {
      var circleId = 'drawn-points-' + safe;
      globeMap.addLayer({
        id: circleId, type: 'circle', source: 'drawn',
        filter: ['all', groupFilter, ['==', ['get', '_type'], 'Point'],
          ['!', ['in', ['get', '_manaMarkerType'], ['literal', emojiMarkerTypes]]]],
        paint: { 'circle-radius': 7, 'circle-color': ['get', 'color'], 'circle-stroke-color': _isDarkGlobe ? '#1a1a1a' : '#ffffff', 'circle-stroke-width': 2 }
      });
      _globeDrawnLayerIds.push(circleId);
    }
    if (hasEmoji) {
      var emojiId = 'drawn-emoji-points-' + safe;
      globeMap.addLayer({
        id: emojiId, type: 'symbol', source: 'drawn',
        filter: ['all', groupFilter, ['==', ['get', '_type'], 'Point'],
          ['in', ['get', '_manaMarkerType'], ['literal', emojiMarkerTypes]]],
        layout: {
          'icon-image': ['get', '_manaIcon'],
          'icon-size': ['interpolate', ['linear'], ['coalesce', ['get', '_manaEmojiSize'], 28], 22, 0.48, 42, 0.95],
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
          'icon-anchor': 'center'
        }
      });
      _globeDrawnLayerIds.push(emojiId);
    }
  });

  globeMap.addLayer({
    id: 'drawn-point-labels', type: 'symbol', source: 'drawn',
    filter: ['==', ['get', '_type'], 'Point'],
    layout: {
      'text-field': ['get', '_manaLabel'], 'text-size': 11,
      'text-offset': [0, ['coalesce', ['get', '_manaLabelOffsetY'], 1.8]], 'text-anchor': 'top',
      'text-font': ['Open Sans Regular']
    },
    paint: { 'text-color': _isDarkGlobe ? '#e8e6e3' : '#30363b', 'text-halo-color': _isDarkGlobe ? '#1a1a1a' : '#ffffff', 'text-halo-width': 1.5 }
  });

  // Cartographic labels for areas and lines, drawn by MapLibre so they follow
  // the globe projection instead of warping at the sphere's edge.
  var labelFeatures = [];
  geo.features.forEach(function(f) {
    var g = f && f.geometry;
    if (!g || g.type === 'Point' || g.type === 'MultiPoint') return;
    var props = f.properties || {};
    var ls = props._manaLabelStyle || {};
    if (ls.enabled === false) return;
    var api = (typeof window !== 'undefined' && window.ManaToponyms) ? window.ManaToponyms : null;
    var field = ls.field || '';
    var lang = (typeof LANG !== 'undefined') ? LANG : null;
    var text = '';
    if (!field || field === 'name' || field === '_manaName') {
      text = (api && typeof api.featureLabel === 'function')
        ? api.featureLabel(props, lang, {})
        : (props[field] || props.name || '');
    } else if (field === 'País' || field === 'Pais') {
      text = props[field] || '';
      if (api && typeof api.localizeToponym === 'function') text = api.localizeToponym(text, lang);
      if (api && typeof api.abbreviateToponym === 'function') text = api.abbreviateToponym(text);
    } else {
      text = props[field] || '';
    }
    if (!text) return;
    var anchor = _manaGlobeLabelAnchor(g);
    if (!anchor) return;
    labelFeatures.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: anchor },
      properties: {
        text: String(text),
        _labelSize: Number(ls.fontSize) || 11,
        _labelColor: ls.color || (_isDarkGlobe ? '#e8e6e3' : '#30363b'),
        _labelHalo: ls.haloColor || (_isDarkGlobe ? '#1a1a1a' : '#ffffff')
      }
    });
  });
  if (labelFeatures.length) {
    globeMap.addSource('drawn-labels', { type: 'geojson', data: { type: 'FeatureCollection', features: labelFeatures } });
    globeMap.addLayer({
      id: 'drawn-feature-labels', type: 'symbol', source: 'drawn-labels',
      layout: {
        'text-field': ['get', 'text'],
        'text-size': ['get', '_labelSize'],
        'text-font': ['Open Sans Regular'],
        'text-allow-overlap': false,
        'text-ignore-placement': false,
        'text-padding': 3
      },
      paint: {
        'text-color': ['get', '_labelColor'],
        'text-halo-color': ['get', '_labelHalo'],
        'text-halo-width': 1.6
      }
    });
  }

  if (typeof _updateTileLabelVisibility === 'function') _updateTileLabelVisibility();
}

// Popups de datos en el globo: el 3D usa MapLibre (no Leaflet), así que hay que
// consultar las capas renderizadas y reutilizar el mismo HTML que el mapa 2D.
function _globePopupLayers() {
  return _globeDrawnLayerIds.filter(function(id) {
    try { return !!globeMap.getLayer(id); } catch (e) { return false; }
  });
}

function _globePopupProps(props) {
  var out = {};
  if (!props) return out;
  Object.keys(props).forEach(function(k) {
    if (k.charAt(0) === '_' || k === 'bbox' || k === 'color' || k === 'markerType') return;
    out[k] = props[k];
  });
  return out;
}

// Herramienta Punto en el globo 3D: añade el punto al grupo activo y lanza
// la onda sobre el canvas del globo.
async function onGlobePointClick(e) {
  if (typeof activeBase === 'undefined' || activeBase !== 'globe') return;
  if (typeof activeTool === 'undefined' || activeTool !== 'point') return;
  if (window.manaSharedAccess && window.manaSharedAccess.canEdit === false) return;
  if (globePopup) { globePopup.remove(); globePopup = null; }
  if (typeof stopAll === 'function') stopAll();
  const m = (typeof insertPointAt === 'function')
    ? await insertPointAt(L.latLng(e.lngLat.lat, e.lngLat.lng))
    : null;
  if (!m) return;
  if (typeof manaWaveOnGlobe === 'function') manaWaveOnGlobe(globeMap, e.lngLat);
}

function onGlobeFeatureClick(e) {
  if (!globeMap || (typeof activeBase !== 'undefined' && activeBase !== 'globe')) return;
  if (typeof activeTool !== 'undefined' && activeTool === 'point') return;
  var layers = _globePopupLayers();
  if (!layers.length) return;

  var features = [];
  try { features = globeMap.queryRenderedFeatures(e.point, { layers: layers }); } catch (err) { return; }
  if (!features || !features.length) return;

  var f = features[0];
  var props = _globePopupProps(f.properties);
  var geomType = (f.geometry && f.geometry.type) || '';
  var html = (typeof buildAttrPopup === 'function')
    ? buildAttrPopup(props, geomType)
    : '<div class="attr-popup"></div>';

  var lngLat = e.lngLat;
  if (f.geometry && f.geometry.type === 'Point' && f.geometry.coordinates) {
    lngLat = { lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] };
  }

  if (!globePopup) {
    globePopup = new maplibregl.Popup({
      maxWidth: '360px',
      className: 'attr-popup-wrapper',
      closeButton: true,
      closeOnClick: true
    });
  }
  globePopup.setLngLat(lngLat).setHTML(html).addTo(globeMap);
}

function globeZoomIn() {
  if (typeof activeBase !== 'undefined' && activeBase === 'globe' && globeMap) { globeMap.zoomIn(); return; }
  if (typeof map !== 'undefined' && map) map.zoomIn();
}
function globeZoomOut() {
  if (typeof activeBase !== 'undefined' && activeBase === 'globe' && globeMap) { globeMap.zoomOut(); return; }
  if (typeof map !== 'undefined' && map) map.zoomOut();
}

// Orientar al norte (compass del cluster de controles): rumbo y pitch a 0.
function resetGlobeNorth() {
  if (globeMap) globeMap.easeTo({ bearing: 0, pitch: 0, duration: 500 });
}

// Gira el icono del compass para reflejar el rumbo actual.
function updateCompassIcon() {
  var svg = document.querySelector('#pb-north svg');
  if (svg && globeMap) svg.style.transform = 'rotate(' + (-globeMap.getBearing()) + 'deg)';
}

// Pillbar: alterna mapa 2D ↔ globo 3D.
function toggle2D3D() {
  if (typeof setBaseLayer !== 'function') return;
  if (typeof activeBase !== 'undefined' && activeBase === 'globe') {
    if (globePopup) { globePopup.remove(); globePopup = null; }
    setBaseLayer('map');
  } else {
    setBaseLayer('globe');
  }
}

// Refleja el modo actual (2D/3D) en el pillbar inferior. El icono de
// auto-rotación y el norte solo tienen sentido en 3D: en 2D se ocultan.
function updateMapPillbar(base) {
  var btn = document.getElementById('pb-mode');
  var pb = document.getElementById('map-pillbar');
  var is3d = base === 'globe';
  if (btn) {
    var label = btn.querySelector('.pb-mode-label');
    if (label) label.textContent = is3d ? '3D' : '2D';
    btn.classList.toggle('is-3d', is3d);
  }
  if (pb) pb.classList.toggle('is-2d', !is3d);
}

function toggleSpin() {
  spinActive = !spinActive;
  var btn = document.getElementById('pb-spin');
  if (btn) btn.classList.toggle('active', spinActive);
  var ind = document.getElementById('globe-spin-indicator');
  if (ind) ind.style.display = spinActive ? 'inline-flex' : 'none';
  if (spinActive) spinGlobe();
  else if (spinRAF) { cancelAnimationFrame(spinRAF); spinRAF = null; }
}

function spinGlobe() {
  if (!spinActive || !globeMap) return;
  var center = globeMap.getCenter();
  center.lng -= 0.12;
  globeMap.setCenter(center);
  spinRAF = requestAnimationFrame(spinGlobe);
}

// Pillbar: lente de cristal que se desliza al botón señalado y que además se
// puede AGARRAR y arrastrar; al soltar encaja en el botón más cercano y
// ejecuta su acción. Etiqueta flotante con la acción (estilo del mapa).
function initPillbarHover() {
  var pb = document.getElementById('map-pillbar');
  if (!pb) return;
  var content = pb.querySelector('.pb-content');
  if (!content || content.querySelector('.pb-knob')) return;
  var knob = document.createElement('span');
  knob.className = 'pb-knob';
  knob.setAttribute('aria-hidden', 'true');
  content.insertBefore(knob, content.firstChild);
  var hint = document.createElement('div');
  hint.className = 'pb-hint';
  hint.setAttribute('aria-hidden', 'true');
  var wrap = document.getElementById('map-wrap') || document.body;
  wrap.appendChild(hint);

  function btns() { return Array.prototype.slice.call(content.querySelectorAll('.pb-btn')).filter(function (b) { return b.offsetParent !== null; }); }
  function toKnob(btn) { knob.style.left = btn.offsetLeft + 'px'; knob.style.width = btn.offsetWidth + 'px'; knob.classList.add('on'); }
  function showHint(btn) {
    var txt = btn.getAttribute('title') || btn.getAttribute('aria-label') || '';
    if (!txt) { hint.classList.remove('on'); return; }
    var wr = wrap.getBoundingClientRect(), pr = pb.getBoundingClientRect(), br = btn.getBoundingClientRect();
    hint.textContent = txt;
    hint.style.left = (br.left - wr.left + br.width / 2) + 'px';
    hint.style.bottom = (wr.bottom - pr.top + 9) + 'px';
    hint.classList.add('on');
  }
  function hide() { knob.classList.remove('on'); hint.classList.remove('on'); }
  function btnAt(e) { var b = e.target && e.target.closest ? e.target.closest('.pb-btn') : null; return (b && content.contains(b)) ? b : null; }
  function nearest(clientX) {
    var bs = btns(), best = null, bd = 1e9;
    bs.forEach(function (b) { var r = b.getBoundingClientRect(); var d = Math.abs((r.left + r.width / 2) - clientX); if (d < bd) { bd = d; best = b; } });
    return best;
  }

  var down = false, moved = false, startX = 0, suppressClick = false;

  // Hover: la lente se desliza al botón + etiqueta.
  content.addEventListener('pointerover', function (e) { if (down) return; var b = btnAt(e); if (b) { toKnob(b); showHint(b); } });
  pb.addEventListener('pointerleave', function () { if (!down) hide(); });

  content.addEventListener('pointerdown', function (e) {
    down = true; moved = false; startX = e.clientX;
  });
  content.addEventListener('pointermove', function (e) {
    if (!down) return;
    if (!moved && Math.abs(e.clientX - startX) < 6) return;
    if (!moved) {
      moved = true;
      // Capturar solo al iniciar el arrastre: en un toque NO se captura, así el
      // click nativo llega al botón y su acción funciona.
      try { content.setPointerCapture(e.pointerId); } catch (err) {}
    }
    pb.classList.add('pb-grabbing');
    hint.classList.remove('on');
    var bs = btns(); if (!bs.length) return;
    var cr = content.getBoundingClientRect();
    var first = bs[0], last = bs[bs.length - 1];
    var kw = parseFloat(knob.style.width) || first.offsetWidth;
    var minL = first.offsetLeft, maxL = last.offsetLeft + last.offsetWidth - kw;
    var l = Math.max(minL, Math.min(e.clientX - cr.left - kw / 2, maxL));
    knob.style.left = l + 'px';
    knob.classList.add('on');
  });
  function endDrag(e) {
    if (!down) return;
    down = false;
    pb.classList.remove('pb-grabbing');
    if (!moved) return; // tap: deja actuar al click nativo
    var b = nearest(e.clientX);
    if (!b) return;
    toKnob(b);
    // El pointerup se captura en .pb-content, así que no hay click nativo en el
    // botón: ejecutamos su acción directamente y silenciamos el click sobrante.
    suppressClick = true;
    setTimeout(function () { suppressClick = false; }, 350);
    var fn = b.onclick;
    if (typeof fn === 'function') { try { fn.call(b, { type: 'click' }); } catch (err) {} }
  }
  content.addEventListener('pointerup', endDrag);
  content.addEventListener('pointercancel', endDrag);
  pb.addEventListener('click', function (e) {
    var t = e.target && e.target.closest ? e.target.closest('.pb-btn') : null;
    if (suppressClick && t) { e.preventDefault(); e.stopPropagation(); }
  }, true);

  pb.addEventListener('focusin', function (e) { var b = btnAt(e); if (b) { toKnob(b); showHint(b); } });
  pb.addEventListener('focusout', hide);
}

// Estado inicial del pillbar (map-core carga antes que globe.js).
try { updateMapPillbar(typeof activeBase !== 'undefined' ? activeBase : 'map'); } catch (e) {}
try { initPillbarHover(); } catch (e) {}
