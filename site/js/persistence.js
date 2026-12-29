// ── persistence.js ─ remote/URL restore helpers and share delegation ──

const MANA_FIREBASE_CFG = window.ManaFirebase && window.ManaFirebase.getConfig();
const SHARED_MAPS_COLLECTION = 'sharedMaps';
const MAPS_COLLECTION = 'maps';
const LEGACY_GALLERY_COLLECTION = 'gallery';

function getSharedMapsDb() {
  if (typeof firebase === 'undefined') return null;
  try {
    if (!firebase.apps || !firebase.apps.length) { if (!MANA_FIREBASE_CFG) return null; firebase.initializeApp(MANA_FIREBASE_CFG); }
    return firebase.firestore();
  } catch (e) {
    console.warn('shared maps db unavailable:', e);
    return null;
  }
}

function slugifyMapName(name) {
  const base = (name || 'mapa')
    .toString()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 40);
  const rnd = Math.random().toString(36).slice(2, 8);
  return (base || 'mapa') + '-' + rnd;
}

function getMapNameForShare() {
  const input = document.getElementById('project-name-input');
  const value = (input && input.value ? input.value : '').trim();
  return value || (typeof t === 'function' ? t('map_name_placeholder') : 'Mapa sin título');
}

// ═══════════════════════════════════════════════════════════════
// AI-13: MAP METADATA (título, descripción, fuente y fecha)
// ═══════════════════════════════════════════════════════════════
// El título vive en `#project-name-input`; descripción, dataSource y dataDate
// comparten un único objeto en memoria que se guarda en el documento del mapa
// y se exporta en `getEnrichedGeoJSON()`.
window.MANA_MAP_META = window.MANA_MAP_META || { description: '', dataSource: '', dataDate: '' };

function _manaMetaString(value, maxLength) {
  if (value == null) return '';
  var text = String(value).trim();
  if (maxLength && text.length > maxLength) text = text.slice(0, maxLength).trim();
  return text;
}

function getMapMetadata() {
  var store = (window.MANA_MAP_META && typeof window.MANA_MAP_META === 'object') ? window.MANA_MAP_META : {};
  var input = document.getElementById('project-name-input');
  var rawTitle = (input && input.value ? input.value : '').trim();
  var fallbackTitle = rawTitle || _manaMetaString(store.title, 160);
  if (!fallbackTitle && typeof t === 'function') fallbackTitle = t('map_name_placeholder');
  return {
    title: fallbackTitle,
    description: _manaMetaString(store.description, 2000),
    dataSource: _manaMetaString(store.dataSource, 2000),
    dataDate: _manaMetaString(store.dataDate, 120)
  };
}

function setMapMetadata(patch, opts) {
  opts = opts || {};
  patch = patch || {};
  var store = (window.MANA_MAP_META && typeof window.MANA_MAP_META === 'object') ? window.MANA_MAP_META : {};
  var input = document.getElementById('project-name-input');
  if (Object.prototype.hasOwnProperty.call(patch, 'title')) {
    var title = _manaMetaString(patch.title, 160);
    store.title = title;
    if (input && input.value !== title) input.value = title;
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'description')) {
    store.description = _manaMetaString(patch.description, 2000);
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'dataSource')) {
    store.dataSource = _manaMetaString(patch.dataSource, 2000);
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'dataDate')) {
    store.dataDate = _manaMetaString(patch.dataDate, 120);
  }
  window.MANA_MAP_META = store;
  if (!opts.silent && window.updatePrivateSaveIndicator) window.updatePrivateSaveIndicator();
  if (!opts.skipSave) {
    if (window.updatePrivateSaveIndicator) window.updatePrivateSaveIndicator();
    if (typeof saveState === 'function') saveState();
  }
  return getMapMetadata();
}

function applyLoadedMapMetadata(source, geo) {
  var src = (source && typeof source === 'object') ? source : {};
  var g = (geo && typeof geo === 'object') ? geo : {};
  function pick() {
    for (var i = 0; i < arguments.length; i++) {
      var value = arguments[i];
      if (value != null && String(value).trim() !== '') return String(value);
    }
    return '';
  }
  return setMapMetadata({
    title: pick(src.title, src.name, g.title, g.name),
    description: pick(src.description, g.description),
    dataSource: pick(src.dataSource, g.dataSource),
    dataDate: pick(src.dataDate, g.dataDate)
  }, { silent: true, skipSave: true });
}

// ═══════════════════════════════════════════════════════════════
// SAVE STATE
// ═══════════════════════════════════════════════════════════════
function saveState() {
  // Map contents are saved explicitly to Firestore via the Save button.
  // Do not persist map data in localStorage.
  if (window.updatePrivateSaveIndicator) window.updatePrivateSaveIndicator();
  if (typeof _flashSavePill === 'function') _flashSavePill();
}

function _buildSlimStateGeoJSON(geo) {
  return { type: 'FeatureCollection', features: [] };
}

// ═══════════════════════════════════════════════════════════════
// RESTORE STATE
// ═══════════════════════════════════════════════════════════════
function restoreState() {
  // Local map restore intentionally disabled: saved maps now live only in Firestore.
}


// Build clean user attributes from saved properties (filtering internal keys)
function _extractUserAttrs(props) {
  var attrs = {};
  for (var k in props) {
    if (k.charAt(0) === '_' || k === 'color' || k === 'bbox' || k === 'name' || k === 'Name' || k === 'NAME') continue;
    if (props[k] !== null && props[k] !== undefined) attrs[k] = props[k];
  }
  return Object.keys(attrs).length ? attrs : null;
}

function _nextRestoreFrame() {
  return new Promise(function(resolve) {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(function() { resolve(); });
    else setTimeout(resolve, 0);
  });
}

async function _importRestoredGeoJSON(geo) {
  if (!geo || !geo.features) return;

  const restoreBatchSize = 250;
  const isLargeRestore = geo.features.length > 1200;
  if (isLargeRestore && typeof manaAlert === 'function') manaAlert(t('importing_large_file'), 'info');

  // Group features by _manaGroupName for grouped import.
  const groups = {};
  const ungrouped = [];

  geo.features.forEach(f => {
    const props = f.properties || {};
    if (props._manaGroupName) {
      const gn = props._manaGroupName;
      if (!groups[gn]) groups[gn] = [];
      groups[gn].push(f);
    } else {
      ungrouped.push(f);
    }
  });

  // Import grouped features via loadGeoJSON. Awaiting keeps colors and layer
  // metadata stable while large groups are imported over multiple frames.
  for (const gn in groups) {
    const fc = { type: 'FeatureCollection', features: groups[gn] };
    const firstProps = groups[gn][0].properties || {};
    const firstColor = firstProps._manaColor || firstProps.color || '#0ea5e9';
    const savedGeomType = firstProps._manaGeometryType || null;
    const savedColor = drawColor;
    drawColor = firstColor;
    const importedLayer = await Promise.resolve(loadGeoJSON(fc, gn));
    drawColor = savedColor;
    if (savedGeomType) {
      let gid = _manaGroupCounter;
      if (importedLayer && typeof importedLayer.eachLayer === 'function') {
        importedLayer.eachLayer(function(layer) {
          if (layer && layer._manaGroupId) gid = layer._manaGroupId;
        });
      }
      if (_manaGroupMeta[gid]) {
        _manaGroupMeta[gid].geometryType = savedGeomType;
        if (firstProps._manaLabelStyle) _manaGroupMeta[gid].labelStyle = _normalizeLabelStyle(firstProps._manaLabelStyle);
      }
    }
    if (firstProps._manaGroupHidden) {
      let hiddenGid = null;
      for (const g in _manaGroupMeta) {
        if (_manaGroupMeta[g] && _manaGroupMeta[g].name === gn) hiddenGid = g;
      }
      if (hiddenGid != null && typeof setGroupVisibility === 'function') {
        setGroupVisibility(hiddenGid, false, { silent: true });
      }
    }
  }

  // Import ungrouped features in chunks so large saved maps do not block the UI.
  if (ungrouped.length) {
    const autoGid = ++_manaGroupCounter;
    _manaLayerNameCounter++;
    const autoGroupName = 'Capa ' + _manaLayerNameCounter;
    registerGroupMeta(autoGid, autoGroupName, '#0ea5e9');

    function addUngroupedFeature(f) {
      const props = f.properties || {};
      const color = props._manaColor || props.color || '#0ea5e9';
      const g = f.geometry;
      if (!g) return;
      const toponymApi = (typeof window !== 'undefined') ? window.ManaToponyms : null;
      const isLine = /^Multi?LineString$/.test(g.type || '');
      const lang = (typeof LANG !== 'undefined') ? LANG : null;
      const resolved = (toponymApi && typeof toponymApi.featureLabel === 'function')
        ? toponymApi.featureLabel(props, lang, { line: isLine, abbreviate: false })
        : '';
      const name = resolved || props._manaName || props['País'] || props.name || t('geom_element');
      let layer;

      if (g.type === 'Point') {
        const ll = [g.coordinates[1], g.coordinates[0]];
        const restoredMarkerType = props._manaMarkerType || props.markerType || markerType;
        const emojiSz = restoredMarkerType.indexOf('emoji_') === 0
          ? (props._manaEmojiSize || _emojiSizeFromArea(_parseArea(props.Area)))
          : null;
        const icon = makeMarkerIcon(color, restoredMarkerType, emojiSz);
        layer = L.marker(ll, { icon });
        layer._manaName = name;
        layer._manaColor = color;
        layer._manaMarkerType = restoredMarkerType;
        if (emojiSz) layer._manaEmojiSize = emojiSz;
        const ptAttrs = _extractUserAttrs(props);
        if (ptAttrs) layer._manaProperties = ptAttrs;
        layer.bindPopup('<strong>' + name + '</strong>');
      } else if (g.type === 'LineString') {
        const lls = g.coordinates.map(c => [c[1], c[0]]);
        const weight = props._manaWeight || 2;
        const opacity = props._manaOpacity || 1;
        layer = L.polyline(lls, { color: color, weight: weight, opacity: opacity, fillOpacity: opacity * 0.3 });
        layer._manaName = name;
        const lnAttrs = _extractUserAttrs(props);
        if (lnAttrs) layer._manaProperties = lnAttrs;
      } else if (g.type === 'Polygon') {
        const lls = g.coordinates[0].map(c => [c[1], c[0]]);
        const weight = props._manaWeight || 2;
        const opacity = props._manaOpacity || 1;
        layer = L.polygon(lls, { color: color, weight: weight, opacity: opacity, fillOpacity: opacity * 0.3 });
        layer._manaName = name;
        const pgAttrs = _extractUserAttrs(props);
        if (pgAttrs) layer._manaProperties = pgAttrs;
      }

      if (layer) {
        layer._manaGroupId = autoGid;
        layer._manaGroupName = autoGroupName;
        drawnItems.addLayer(layer);
        addLayerToGroupMeta(autoGid, layer);
      }
    }

    for (let idx = 0; idx < ungrouped.length; idx += restoreBatchSize) {
      const end = Math.min(idx + restoreBatchSize, ungrouped.length);
      for (let i = idx; i < end; i++) addUngroupedFeature(ungrouped[i]);
      if (end < ungrouped.length) await _nextRestoreFrame();
    }

    const firstProps = ungrouped[0].properties || {};
    const firstColor = firstProps && (firstProps._manaColor || firstProps.color);
    if (firstColor) _manaGroupMeta[autoGid].color = firstColor;
    if (firstProps._manaLabelStyle && _manaGroupMeta[autoGid]) _manaGroupMeta[autoGid].labelStyle = _normalizeLabelStyle(firstProps._manaLabelStyle);
    if (firstProps._manaGroupHidden && typeof setGroupVisibility === 'function') {
      setGroupVisibility(autoGid, false, { silent: true });
    }
  }

  stats();
  if (typeof renderLayers === 'function') renderLayers();
  // Recalculate map size after async data load so markers align with basemap
  if (typeof map !== 'undefined') {
    requestAnimationFrame(function() {
      requestAnimationFrame(function() { map.invalidateSize(); });
    });
  }
}



// ═══════════════════════════════════════════════════════════════
// AUTO-SAVE PILL FLASH
// ═══════════════════════════════════════════════════════════════
let _savePillTimer = null;

function _flashSavePill() {
  const pill = document.getElementById('autosave-pill');
  if (!pill) return;
  pill.textContent = (typeof LANG !== 'undefined' && LANG === 'en') ? 'Saved \u2713' : 'Guardado \u2713';
  pill.classList.add('flash');
  if (_savePillTimer) clearTimeout(_savePillTimer);
  _savePillTimer = setTimeout(() => {
    pill.classList.remove('flash');
    pill.textContent = (typeof t === 'function')
      ? t('persist_autosave')
      : ((typeof LANG !== 'undefined' && LANG === 'en') ? 'Auto-saved' : 'Auto-guardado');
  }, 1500);
}


// ═══════════════════════════════════════════════════════════════
// SHARE MAP — delegates to gallery.js shareMap()
// ═══════════════════════════════════════════════════════════════
function shareMapURL() {
  if (typeof window.shareMap === 'function') {
    window.shareMap();
    return;
  }
  // Fallback if gallery.js not loaded yet
  manaAlert(LANG === 'en' ? 'Share not available yet. Try again.' : 'Compartir no disponible aún. Inténtalo de nuevo.', 'warning');
}


function getRequestedShareMode(payload) {
  try {
    const search = new URLSearchParams(window.location.search || '');
    const requested = (search.get('mode') || '').toLowerCase();
    if (requested === 'edit' && payload && (payload.shareMode === 'edit' || payload.allowPublicEdit === true)) return 'edit';
    return 'view';
  } catch (e) {
    return 'view';
  }
}

function setSharedMapAccess(mode, payload) {
  window.manaSharedAccess = {
    mode: mode === 'edit' ? 'edit' : 'view',
    canEdit: mode === 'edit',
    payload: payload || null
  };
  document.documentElement.classList.toggle('mana-view-only', mode !== 'edit');
  document.body.classList.toggle('mana-view-only', mode !== 'edit');
  if (mode !== 'edit') {
    setTimeout(function() {
      document.querySelectorAll('.draw-btn, .tool-icon[data-panel="draw"], #project-name-input').forEach(function(el) {
        if (el.id !== 'search-input') el.setAttribute('disabled', 'disabled');
      });
       var hint = document.getElementById('draw-hint');
       if (hint) {
         hint.textContent = (typeof LANG !== 'undefined' && LANG === 'en') ? 'View-only shared map' : 'Mapa compartido de solo lectura';
         hint.style.display = 'block';
         setTimeout(function() {
           hint.style.opacity = '0';
           hint.style.transition = 'opacity 0.5s ease';
           setTimeout(function() { hint.style.display = 'none'; hint.style.opacity = ''; hint.style.transition = ''; }, 500);
         }, 5000);
       }
    }, 300);
  }
}

async function waitForPersonalMaps(timeoutMs) {
  return new Promise(function(resolve) {
    var startedAt = Date.now();
    var timer = setInterval(function() {
      if (window.manaMaps && typeof window.manaMaps.getMap === 'function' && window.manaAuth && window.manaAuth.getHandle()) {
        clearInterval(timer);
        resolve(true);
        return;
      }
      if (Date.now() - startedAt >= (timeoutMs || 5000)) {
        clearInterval(timer);
        resolve(false);
      }
    }, 100);
  });
}

// ═══════════════════════════════════════════════════════════════
// RESTORE FROM URL (shared map links)
// ═══════════════════════════════════════════════════════════════
function syncEditorRenderer() {
  if (typeof window.syncVectorRenderer === 'function') {
    try { window.syncVectorRenderer(); } catch (e) {}
  }
}

function countGeoPoints(geo) {
  var n = 0;
  (geo && geo.features || []).forEach(function (f) {
    var g = f && f.geometry;
    if (!g) return;
    if (g.type === 'Point') n++;
    else if (g.type === 'MultiPoint' && Array.isArray(g.coordinates)) n += g.coordinates.length;
  });
  return n;
}

function geoBounds(geo) {
  var minLat = Infinity, minLng = Infinity, maxLat = -Infinity, maxLng = -Infinity;
  function walk(c) {
    if (!Array.isArray(c)) return;
    if (typeof c[0] === 'number' && typeof c[1] === 'number') {
      var lng = c[0], lat = c[1];
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      return;
    }
    c.forEach(walk);
  }
  (geo && geo.features || []).forEach(function (f) {
    if (f && f.geometry && Array.isArray(f.geometry.coordinates)) walk(f.geometry.coordinates);
  });
  if (!isFinite(minLat) || !isFinite(maxLat)) return null;
  return [[minLat, minLng], [maxLat, maxLng]];
}

function showMapLoading() {
  if (typeof document === 'undefined' || document.getElementById('mana-map-loading')) return;
  var el = document.createElement('div');
  el.id = 'mana-map-loading';
  el.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:900;display:flex;align-items:center;gap:10px;padding:11px 17px;border-radius:999px;background:rgba(11,15,20,0.82);color:#e5e7eb;font:600 13px system-ui,-apple-system,sans-serif;pointer-events:none;box-shadow:0 10px 30px rgba(0,0,0,0.3);transition:opacity .3s ease';
  el.innerHTML = '<span style="width:16px;height:16px;border:2px solid rgba(255,255,255,0.25);border-top-color:#fff;border-radius:50%;display:inline-block;animation:mana-spin .8s linear infinite"></span><span>Cargando mapa…</span>';
  var style = document.createElement('style');
  style.textContent = '@keyframes mana-spin{to{transform:rotate(360deg)}}';
  el.appendChild(style);
  document.body.appendChild(el);
}

function hideMapLoading() {
  var el = document.getElementById('mana-map-loading');
  if (!el) return;
  el.style.opacity = '0';
  setTimeout(function () { if (el.parentNode) el.remove(); }, 350);
}

function waitForMapLoaded() {
  var tries = 0;
  var timer = setInterval(function () {
    tries++;
    try {
      var gl = (typeof tileMap !== 'undefined' && tileMap && tileMap.getMaplibreMap) ? tileMap.getMaplibreMap() : null;
      if (gl && gl.getSource && gl.getSource('mana-dp') && (!gl.isSourceLoaded || gl.isSourceLoaded('mana-dp'))) {
        clearInterval(timer);
        hideMapLoading();
        return;
      }
    } catch (e) {}
    if (tries > 150) {
      clearInterval(timer);
      hideMapLoading();
    }
  }, 100);
}

// Cuenta una vista de mapa en Analytics con su origen. La ficha
// (/gallery/?slug=), la landing estática y el visor comparten la clave de
// sesión `mana-slug-viewed:<slug>` para no contar dos veces la misma visita;
// el origen (`placement`) permite separar ficha, landing, embed de News y
// editor/visor sin depender del total mensual. Si tracking.js aún no ha
// cargado, el evento espera en la cola compartida.
function trackMapViewPlacement(slug, placement) {
  if (!slug) return;
  try {
    var key = 'mana-slug-viewed:' + slug;
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, '1');
  } catch (e) {}
  var params = { slug: slug, source: placement, placement: placement };
  try {
    if (typeof window.trackEvent === 'function') {
      window.trackEvent('mapview', params);
      return;
    }
    var queue = window.__manaTrackQueue || (window.__manaTrackQueue = []);
    if (queue.length < 50) queue.push({ name: 'mapview', params: params });
  } catch (e) {}
}

async function restoreFromURL() {
  window.MANA_EXTERNAL_POINT_COUNT = 0;
  try {
    // Indicador mínimo mientras Firebase/MapLibre cargan el mapa compartido.
    try {
      const earlySearch = new URLSearchParams(window.location.search || '');
      if (earlySearch.get('gallery') || earlySearch.get('slug') || earlySearch.get('map') || earlySearch.get('load')) {
        showMapLoading();
      }
    } catch (e) {}
    async function readChunkedPublishedGeo(db, slug, payload) {
      if (!db || !slug || !payload || !payload.geojsonChunked || !payload.geojsonChunked.chunkCount) return null;
      try {
        const chunkMeta = payload.geojsonChunked;
        const chunkSnap = await db.collection(MAPS_COLLECTION)
          .doc(slug)
          .collection(chunkMeta.collection || 'geoChunks')
          .orderBy('index', 'asc')
          .limit(chunkMeta.chunkCount)
          .get();
        if (!chunkSnap || chunkSnap.empty) return null;
        let raw = '';
        chunkSnap.forEach(function(doc) {
          const data = doc.data() || {};
          raw += typeof data.text === 'string' ? data.text : '';
        });
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        return parsed && parsed.features ? parsed : null;
      } catch (e) {
        console.warn('restoreFromURL read chunked geo failed:', e);
        return null;
      }
    }


    async function incrementPublishedMapView(db, slug, payload) {
      if (!db || !slug || !payload || !payload.isPublished) return;
      var storageKey = 'mana-map-viewed:' + slug;
      try {
        if (sessionStorage.getItem(storageKey)) return;
        sessionStorage.setItem(storageKey, '1');
      } catch (e) {}

      if (window.manaMaps && typeof window.manaMaps.incrementMapView === 'function') {
        window.manaMaps.incrementMapView(slug, payload.authorHandle || '').catch(function(e) {
          console.warn('public map view counter failed:', e);
        });
        return;
      }

      if (typeof firebase !== 'undefined' && firebase.firestore && firebase.firestore.FieldValue) {
        db.collection(MAPS_COLLECTION).doc(slug)
          .update({ views: firebase.firestore.FieldValue.increment(1) })
          .catch(function(e) { console.warn('public map view counter failed:', e); });
      }
    }

    async function readPublishedGeo(db, slug, payload) {
      if (!payload) return null;
      if (payload.mapData && payload.mapData.features) return payload.mapData;
      if (payload.geojson && payload.geojson.features) return payload.geojson;
      // Preferir los chunks completos (puntos reales) frente al geojsonText
      // simplificado que se usa para landings/SEO.
      const chunked = await readChunkedPublishedGeo(db, slug, payload);
      if (chunked && chunked.features) return chunked;
      const raw = payload.mapDataText || payload.geojsonText;
      if (typeof raw === 'string' && raw) {
        try {
          const parsed = JSON.parse(raw);
          return parsed && parsed.features ? parsed : null;
        } catch (e) {
          console.warn('restoreFromURL parse published geo failed:', e);
        }
      }
      return null;
    }

    const search = new URLSearchParams(window.location.search || '');
    // El mapa embebido de News usa ?embed=1&gallery=<slug>; el resto de
    // aperturas del visor/editor con ?gallery= se marcan como `editor`.
    const galleryViewPlacement = search.get('embed') === '1' ? 'news_embed' : 'editor';
    // Reset leyenda declarada; los flujos por gallery la vuelven a poblar si el
    // mapa declara legendKey (evita mostrar la rampa de un mapa anterior).
    window.MANA_LOADED_LEGEND = null;
    // AI-13: los metadatos del documento cargado reemplazan a los anteriores.
    window.MANA_MAP_META = { description: '', dataSource: '', dataDate: '' };
    // Configuración guardada del estudio PDF en el documento del mapa, si la
    // trae: sirve de respaldo cuando no hay nada local para ese mapa.
    window.MANA_LOADED_PDF_CONFIG = null;
    const personalMapId = search.get('load');
    if (personalMapId) {
      await waitForPersonalMaps(5000);
      if (window.manaMaps && typeof window.manaMaps.getMap === 'function') {
        const personalMap = await window.manaMaps.getMap(personalMapId);
        if (personalMap && personalMap.geojson && personalMap.geojson.features && personalMap.geojson.features.length) {
          window.MANA_LOADED_PDF_CONFIG = personalMap.pdfConfig || null;
          const savedLegend = personalMap.geojson.legendKey
            ? {
                key: personalMap.geojson.legendKey,
                legendKey: personalMap.geojson.legendKey,
                title: personalMap.geojson.legendTitle || personalMap.geojson.legendKey,
                legendTitle: personalMap.geojson.legendTitle || personalMap.geojson.legendKey,
                format: personalMap.geojson.legendFormat || 'number',
                legendFormat: personalMap.geojson.legendFormat || 'number'
              }
            : null;
          window.MANA_LOADED_LEGEND = savedLegend;
          applyLoadedMapMetadata(personalMap, personalMap.geojson);
          await _importRestoredGeoJSON(personalMap.geojson);
          syncEditorRenderer();
          waitForMapLoaded();
          if (typeof drawnItems !== 'undefined' && drawnItems.getLayers().length) {
            requestAnimationFrame(function() {
              try { map.fitBounds(drawnItems.getBounds(), { padding: [28, 28], maxZoom: 12, animate: false }); } catch(e) {}
            });
          }
          const input = document.getElementById('project-name-input');
          if (input) input.value = personalMap.title || '';
          if (window.setCurrentPrivateMapId) window.setCurrentPrivateMapId(personalMapId);
          return true;
        }
      }
    }

    const gallerySlug = search.get('gallery') || search.get('slug');
    if (gallerySlug) {
      const db = getSharedMapsDb();
      if (db) {
        const galleryDoc = await db.collection(MAPS_COLLECTION).doc(gallerySlug).get();
        const galleryPayload = galleryDoc && galleryDoc.exists ? galleryDoc.data() : null;
        window.MANA_LOADED_PDF_CONFIG = (galleryPayload && galleryPayload.pdfConfig) || null;
        // Exponer los metadatos de leyenda del mapa cargado para que la vista
        // del editor (/map/) pueda pintar la rampa numérica declarada (legendKey).
        window.MANA_LOADED_LEGEND = (galleryPayload && galleryPayload.legendKey)
          ? {
              key: galleryPayload.legendKey,
              title: galleryPayload.legendTitle || galleryPayload.legendKey,
              format: galleryPayload.legendFormat || 'number',
              legend: galleryPayload.legend || null
            }
          : null;
        const galleryGeo = await readPublishedGeo(db, gallerySlug, galleryPayload);
        if (galleryPayload && galleryPayload.isPublished && galleryGeo && galleryGeo.features && galleryGeo.features.length) {
          applyLoadedMapMetadata(galleryPayload, galleryGeo);
          const accessMode = getRequestedShareMode(galleryPayload);
          setSharedMapAccess(accessMode, galleryPayload);
          // Vista de solo lectura con muchos puntos: alimentar directamente
          // el clustering de MapLibre sin crear miles de marcadores Leaflet.
          if (accessMode !== 'edit' && countGeoPoints(galleryGeo) >= 1200 && typeof window.manaSetClusterGeoJSON === 'function') {
            window.manaSetClusterGeoJSON(galleryGeo);
            waitForMapLoaded();
            requestAnimationFrame(function() {
              try {
                var initialView = galleryPayload.initialView;
                if (initialView && Array.isArray(initialView.center) && initialView.center.length === 2) {
                  var vLng = Number(initialView.center[0]);
                  var vLat = Number(initialView.center[1]);
                  var vZoom = Number(initialView.zoom);
                  if (!isFinite(vZoom)) vZoom = 3;
                  if (initialView.mode === '2d' && typeof setBaseLayer === 'function') {
                    try { setBaseLayer('map'); } catch(e) {}
                  }
                  map.setView([vLat, vLng], vZoom, { animate: false });
                } else {
                  var b = geoBounds(galleryGeo);
                  if (b) map.fitBounds(b, { padding: [28, 28], maxZoom: 12, animate: false });
                }
              } catch(e) {}
            });
            incrementPublishedMapView(db, gallerySlug, galleryPayload);
            trackMapViewPlacement(gallerySlug, galleryViewPlacement);
            const inputFast = document.getElementById('project-name-input');
            if (inputFast) inputFast.value = galleryPayload.title || galleryPayload.name || '';
            if (window.setCurrentPrivateMapId) window.setCurrentPrivateMapId('');
            return true;
          }
          await _importRestoredGeoJSON(galleryGeo);
          syncEditorRenderer();
          waitForMapLoaded();
          if (typeof drawnItems !== 'undefined' && drawnItems.getLayers().length) {
            requestAnimationFrame(function() {
              try {
                var initialView = galleryPayload.initialView;
                if (initialView && Array.isArray(initialView.center) && initialView.center.length === 2) {
                  var vLng = Number(initialView.center[0]);
                  var vLat = Number(initialView.center[1]);
                  var vZoom = Number(initialView.zoom);
                  if (!isFinite(vZoom)) vZoom = 3;
                  if (initialView.mode === '2d' && typeof setBaseLayer === 'function') {
                    try { setBaseLayer('map'); } catch(e) {}
                  }
                  map.setView([vLat, vLng], vZoom, { animate: false });
                } else {
                  map.fitBounds(drawnItems.getBounds(), { padding: [28, 28], maxZoom: 12, animate: false });
                }
              } catch(e) {}
            });
          }
          incrementPublishedMapView(db, gallerySlug, galleryPayload);
          trackMapViewPlacement(gallerySlug, galleryViewPlacement);
          const input = document.getElementById('project-name-input');
          if (input) input.value = galleryPayload.title || galleryPayload.name || '';
          if (window.setCurrentPrivateMapId) window.setCurrentPrivateMapId('');
          return true;
        }
        // Backward compatibility: read legacy /gallery docs
        const legacyDoc = await db.collection(LEGACY_GALLERY_COLLECTION).doc(gallerySlug).get();
        const legacyPayload = legacyDoc && legacyDoc.exists ? legacyDoc.data() : null;
        if (legacyPayload && legacyPayload.geojson && legacyPayload.geojson.features && legacyPayload.geojson.features.length) {
          applyLoadedMapMetadata(legacyPayload, legacyPayload.geojson);
          await _importRestoredGeoJSON(legacyPayload.geojson);
          syncEditorRenderer();
          waitForMapLoaded();
          if (typeof drawnItems !== 'undefined' && drawnItems.getLayers().length) {
            requestAnimationFrame(function() {
              try { map.fitBounds(drawnItems.getBounds(), { padding: [28, 28], maxZoom: 12, animate: false }); } catch(e) {}
            });
          }
          return true;
        }
      }
    }

    const mapId = search.get('map');
    if (mapId) {
      const db = getSharedMapsDb();
      if (db) {
        const doc = await db.collection(SHARED_MAPS_COLLECTION).doc(mapId).get();
        const payload = doc && doc.exists ? doc.data() : null;
        if (payload && payload.geojson && payload.geojson.features && payload.geojson.features.length) {
          applyLoadedMapMetadata(payload, payload.geojson);
          await _importRestoredGeoJSON(payload.geojson);
          syncEditorRenderer();
          waitForMapLoaded();
          if (typeof drawnItems !== 'undefined' && drawnItems.getLayers().length) {
            requestAnimationFrame(function() {
              try { map.fitBounds(drawnItems.getBounds(), { padding: [28, 28], maxZoom: 12, animate: false }); } catch(e) {}
            });
          }
          return true;
        }
      }
    }

    const hash = window.location.hash;
    if (hash && hash.length >= 2) {
      let encoded = '';
      if (hash.startsWith('#map=')) {
        encoded = hash.substring(5);
      } else {
        const params = new URLSearchParams(hash.substring(1));
        encoded = params.get('map') || '';
      }
      if (encoded) {
        const geo = JSON.parse(decodeURIComponent(encoded));
        if (geo && geo.features && geo.features.length) {
          applyLoadedMapMetadata({}, geo);
          await _importRestoredGeoJSON(geo);
          syncEditorRenderer();
          waitForMapLoaded();
          if (typeof drawnItems !== 'undefined' && drawnItems.getLayers().length) {
            requestAnimationFrame(function() {
              try { map.fitBounds(drawnItems.getBounds(), { padding: [28, 28], maxZoom: 12, animate: false }); } catch(e) {}
            });
          }
          return true;
        }
      }
    }
  } catch (e) {
    console.warn('restoreFromURL error:', e);
  }
  return false;
}

// Replace current map contents without confirmation (used by real-time sync).
async function replaceMapWithGeoJSON(geo) {
  if (!geo || !geo.features) return;

  drawnItems.clearLayers();
  for (const gid in _manaGroupMeta) { removeLabelsFromLayer(_manaGroupMeta[gid]); delete _manaGroupMeta[gid]; }
  _activeGroupId = null;
  _manaGroupCounter = 0;
  _manaLayerNameCounter = 0;

  await _importRestoredGeoJSON(geo);

  syncEditorRenderer();

  waitForMapLoaded();
  if (typeof renderLayers === 'function') renderLayers();
  if (typeof saveState === 'function') saveState();
}



// ═══════════════════════════════════════════════════════════════
// P1.5: CLEAR SAVED DATA
// ═══════════════════════════════════════════════════════════════
function clearSavedData() {
  try {
    localStorage.removeItem('mana-maps-state');
    localStorage.removeItem('mana-private-map-id');
    localStorage.removeItem('mana-project-name');
  } catch (e) {}
  showToast(LANG === 'en' ? 'Local map data cleared ✓' : 'Datos locales del mapa eliminados ✓');
}

// ═══════════════════════════════════════════════════════════════
// P3.11: PROJECT NAME FOR EXPORTS
// ═══════════════════════════════════════════════════════════════
function getProjectName() {
  const input = document.getElementById('project-name-input');
  const value = input && input.value ? input.value.trim() : '';
  return value || t('map_name_placeholder');
}

function setProjectName(name) {
  const clean = name.trim() || t('map_name_placeholder');
  const input = document.getElementById('project-name-input');
  if (input) input.value = clean;
  if (window.updatePrivateSaveIndicator) window.updatePrivateSaveIndicator();
  showToast((LANG === 'en' ? 'Project name: ' : 'Nombre del proyecto: ') + clean);
}

function clearLegacyLocalMapData() {
  try {
    localStorage.removeItem('mana-maps-state');
    localStorage.removeItem('mana-private-map-id');
    localStorage.removeItem('mana-project-name');
  } catch (e) {}
}

// ═══════════════════════════════════════════════════════════════
// INIT: restore from URL/Firestore only
// ═══════════════════════════════════════════════════════════════
(async function initPersistence() {
  const needsRemoteRestore = (() => {
    try {
      const search = new URLSearchParams(window.location.search || '');
      return !!(search.get('gallery') || search.get('slug') || search.get('map') || search.get('load'));
    } catch (_) {
      return false;
    }
  })();

  if (needsRemoteRestore) {
    await waitForFirebaseSdk(5000);
  }

  await restoreFromURL();
  clearLegacyLocalMapData();
  // Re-render labels with correct theme colors after async data load
  if (typeof refreshAllLabels === 'function') {
    requestAnimationFrame(function() {
      requestAnimationFrame(function() { refreshAllLabels(); });
    });
  }
})();

function waitForFirebaseSdk(timeoutMs) {
  return new Promise(function(resolve) {
    if (typeof firebase !== 'undefined' && firebase && typeof firebase.firestore === 'function') {
      resolve(true);
      return;
    }
    var startedAt = Date.now();
    var poll = setInterval(function() {
      if (typeof firebase !== 'undefined' && firebase && typeof firebase.firestore === 'function') {
        clearInterval(poll);
        resolve(true);
        return;
      }
      if (Date.now() - startedAt >= (timeoutMs || 5000)) {
        clearInterval(poll);
        resolve(false);
      }
    }, 100);
  });
}
