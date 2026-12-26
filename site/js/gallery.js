// ── gallery.js ─ share (save + copy URL) + gallery publish ─
// Redesigned flow: Share button → if logged in, save & copy URL.
//                                  if not logged in, open auth modal → after login, save & copy URL.

(function() {
  const MAPS_COLLECTION = 'maps';
  const USERS_COLLECTION = 'users';
  const FIRESTORE_FIELD_MAX_BYTES = 1048487;

  // ═══════════════════════════════════════════════════════════════
  // FIREBASE HELPERS
  // ═══════════════════════════════════════════════════════════════

  function ensureGalleryFirebase() {
    if (typeof firebase === 'undefined') return false;
    if (window.ManaFirebase && typeof window.ManaFirebase.initializeApp === 'function') {
      return !!window.ManaFirebase.initializeApp();
    }
    if (firebase.apps && firebase.apps.length) return true;
    return false;
  }

  function getGalleryDb() {
    try {
      if (!ensureGalleryFirebase() || !firebase.firestore) return null;
      return firebase.firestore();
    } catch (e) {
      console.warn('gallery db unavailable:', e);
      return null;
    }
  }

  function getCurrentUser() {
    if (window.manaAuth && typeof window.manaAuth.getCurrentUser === 'function') {
      return window.manaAuth.getCurrentUser();
    }
    try {
      return (ensureGalleryFirebase() && firebase.auth) ? firebase.auth().currentUser : null;
    } catch (e) {
      console.warn('gallery auth unavailable:', e);
      return null;
    }
  }

  function getCurrentGeo() {
    if (typeof getEnrichedGeoJSON !== 'function') return null;
    const geo = getEnrichedGeoJSON();
    if (!geo || !geo.features || !geo.features.length) return null;
    return geo;
  }

  function sanitizeFirestorePayload(value) {
    try {
      return JSON.parse(JSON.stringify(value));
    } catch (e) {
      console.warn('sanitizeFirestorePayload failed:', e);
      return null;
    }
  }

  function toGeoJSONString(geo) {
    try {
      return JSON.stringify(geo);
    } catch (e) {
      console.warn('toGeoJSONString failed:', e);
      return '';
    }
  }

  function compactGeoForPublish(geo) {
    function roundNum(n) {
      return typeof n === 'number' && isFinite(n) ? Number(n.toFixed(6)) : n;
    }
    function roundCoords(coords) {
      if (!Array.isArray(coords)) return coords;
      if (coords.length >= 2 && typeof coords[0] === 'number' && typeof coords[1] === 'number') {
        return [roundNum(coords[0]), roundNum(coords[1])];
      }
      return coords.map(roundCoords);
    }
    try {
      var compacted = {
        type: 'FeatureCollection',
        features: (geo.features || []).map(function(feature) {
          var props = feature && feature.properties ? feature.properties : {};
          var compactProps = sanitizeFirestorePayload(props) || {};
          return {
            type: 'Feature',
            geometry: feature && feature.geometry ? {
              type: feature.geometry.type,
              coordinates: roundCoords(feature.geometry.coordinates)
            } : null,
            properties: compactProps
          };
        })
      };
      ['title', 'description', 'dataSource', 'dataDate', 'legendKey', 'legendTitle', 'legendFormat'].forEach(function(key) {
        if (geo[key] != null && geo[key] !== '') compacted[key] = geo[key];
      });
      return compacted;
    } catch (e) {
      console.warn('compactGeoForPublish failed:', e);
      return geo;
    }
  }

  function payloadByteSize(value) {
    try {
      var text = JSON.stringify(value);
      if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(text).length;
      return unescape(encodeURIComponent(text)).length;
    } catch (e) {
      return Infinity;
    }
  }

  function splitTextIntoChunks(text, chunkSize) {
    if (typeof text !== 'string' || !text) return [];
    const chunks = [];
    let i = 0;
    while (i < text.length) {
      chunks.push(text.slice(i, i + chunkSize));
      i += chunkSize;
    }
    return chunks;
  }

  function uploadLabel(kind, progress) {
    var total = progress && progress.totalChunks ? progress.totalChunks : 0;
    var current = progress && progress.uploadedChunks ? progress.uploadedChunks : 0;
    var base = kind === 'public'
      ? ((typeof LANG !== 'undefined' && LANG === 'en') ? 'Publishing large map…' : 'Publicando mapa grande…')
      : ((typeof LANG !== 'undefined' && LANG === 'en') ? 'Uploading large map…' : 'Subiendo mapa grande…');
    if (total > 0) return base + ' ' + current + '/' + total;
    return base;
  }

  function ensureUploadStatus() {
    var el = document.getElementById('mana-upload-status');
    if (el) return el;

    if (!document.getElementById('mana-upload-status-style')) {
      var style = document.createElement('style');
      style.id = 'mana-upload-status-style';
      style.textContent = '.mana-upload-status{position:fixed;left:50%;bottom:22px;transform:translateX(-50%) translateY(18px);z-index:10000;min-width:min(360px,calc(100vw - 32px));padding:12px 14px;border-radius:16px;background:rgba(17,18,20,.94);color:#fff;box-shadow:0 18px 48px rgba(0,0,0,.28);font-family:DM Sans,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;opacity:0;pointer-events:none;transition:opacity .2s,transform .2s}.mana-upload-status.open{opacity:1;transform:translateX(-50%) translateY(0)}.mana-upload-status-row{display:flex;align-items:center;justify-content:space-between;gap:12px;font-size:13px;font-weight:700}.mana-upload-status-percent{font-family:DM Mono,monospace;font-size:12px;color:rgba(255,255,255,.74)}.mana-upload-status-track{height:5px;border-radius:99px;background:rgba(255,255,255,.18);overflow:hidden;margin-top:10px}.mana-upload-status-fill{height:100%;width:0%;border-radius:inherit;background:#0ea5e9;transition:width .18s ease}';
      document.head.appendChild(style);
    }

    el = document.createElement('div');
    el.id = 'mana-upload-status';
    el.className = 'mana-upload-status';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.innerHTML = '<div class="mana-upload-status-row"><span class="mana-upload-status-text"></span><span class="mana-upload-status-percent">0%</span></div><div class="mana-upload-status-track"><div class="mana-upload-status-fill"></div></div>';
    document.body.appendChild(el);
    return el;
  }

  function hideUploadStatus() {
    var el = document.getElementById('mana-upload-status');
    if (el) el.classList.remove('open');
  }

  function updateUploadStatus(kind, progress) {
    var el = ensureUploadStatus();
    var total = progress && progress.totalChunks ? progress.totalChunks : 0;
    var current = progress && progress.uploadedChunks ? progress.uploadedChunks : 0;
    var percent = progress && typeof progress.percent === 'number'
      ? progress.percent
      : (total ? Math.round((current / total) * 100) : 8);
    percent = Math.max(0, Math.min(100, percent));

    var text = el.querySelector('.mana-upload-status-text');
    var number = el.querySelector('.mana-upload-status-percent');
    var fill = el.querySelector('.mana-upload-status-fill');
    if (text) text.textContent = uploadLabel(kind, progress);
    if (number) number.textContent = percent + '%';
    if (fill) fill.style.width = percent + '%';
    el.classList.add('open');

    if (progress && progress.done) {
      setTimeout(function() { el.classList.remove('open'); }, 550);
    }
  }

  function getMapMeta() {
    const input = document.getElementById('project-name-input');
    const value = (input && input.value ? input.value : '').trim();
    const meta = (typeof getMapMetadata === 'function')
      ? getMapMetadata()
      : (window.MANA_MAP_META || {});
    return {
      name: value || (typeof t === 'function' ? t('map_name_placeholder') : 'Mapa sin título'),
      description: (meta && meta.description) || '',
      dataSource: (meta && meta.dataSource) || '',
      dataDate: (meta && meta.dataDate) || '',
      lang: (typeof LANG !== 'undefined' ? LANG : 'es')
    };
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

  function buildGalleryURL(slug, shareMode) {
    var mode = shareMode === 'edit' ? 'edit' : 'view';
    return window.location.origin + '/map/index.html?gallery=' + encodeURIComponent(slug) + '&map=' + encodeURIComponent(slug) + '&room=' + encodeURIComponent(slug) + '&mode=' + mode;
  }

  const PREVIEW_MAX_FEATURES = 96;
  const PREVIEW_MAX_COORDS_PER_GEOMETRY = 40;
  const PREVIEW_GRID_SIZE = 10;
  const PREVIEW_DENSITY_GRID_SIZE = 28;

  function roundPreviewNumber(value) {
    var num = Number(value);
    if (!isFinite(num)) return null;
    return Number(num.toFixed(6));
  }

  function collectCoordPairs(coords, out) {
    if (!Array.isArray(coords)) return;
    if (coords.length >= 2 && typeof coords[0] === 'number' && typeof coords[1] === 'number') {
      var x = roundPreviewNumber(coords[0]);
      var y = roundPreviewNumber(coords[1]);
      if (x !== null && y !== null) out.push([x, y]);
      return;
    }
    coords.forEach(function(child) { collectCoordPairs(child, out); });
  }

  function sampleArrayEvenly(items, maxItems) {
    if (!Array.isArray(items) || items.length <= maxItems) return items || [];
    if (maxItems <= 1) return [items[0]];
    var sampled = [];
    for (var i = 0; i < maxItems; i++) {
      sampled.push(items[Math.round(i * (items.length - 1) / (maxItems - 1))]);
    }
    return sampled;
  }

  function sanitizePreviewPoint(coord) {
    if (!Array.isArray(coord) || coord.length < 2) return null;
    var x = roundPreviewNumber(coord[0]);
    var y = roundPreviewNumber(coord[1]);
    return x === null || y === null ? null : [x, y];
  }

  function sanitizePreviewLine(coords, maxCoords) {
    if (!Array.isArray(coords)) return [];
    return sampleArrayEvenly(coords, maxCoords).map(sanitizePreviewPoint).filter(Boolean);
  }

  function sanitizePreviewPolygon(poly, maxCoords) {
    if (!Array.isArray(poly)) return [];
    return poly.map(function(ring) {
      return sanitizePreviewLine(ring, maxCoords);
    }).filter(function(ring) { return ring.length >= 3; });
  }

  function simplifyPreviewGeometry(geometry) {
    if (!geometry || !geometry.type || !Array.isArray(geometry.coordinates)) return null;
    var coords = geometry.coordinates;
    if (geometry.type === 'Point') {
      coords = sanitizePreviewPoint(coords);
    } else if (geometry.type === 'MultiPoint' || geometry.type === 'LineString') {
      coords = sanitizePreviewLine(coords, PREVIEW_MAX_COORDS_PER_GEOMETRY);
    } else if (geometry.type === 'MultiLineString' || geometry.type === 'Polygon') {
      coords = sanitizePreviewPolygon(coords, PREVIEW_MAX_COORDS_PER_GEOMETRY);
    } else if (geometry.type === 'MultiPolygon') {
      coords = coords.map(function(poly) {
        return sanitizePreviewPolygon(poly, PREVIEW_MAX_COORDS_PER_GEOMETRY);
      }).filter(function(poly) { return poly.length; });
    } else {
      return null;
    }
    if (!coords || (Array.isArray(coords) && !coords.length)) return null;
    return { type: geometry.type, coordinatesText: JSON.stringify(coords) };
  }

  function featureCenter(feature) {
    var geom = feature && feature.geometry;
    if (!geom || !Array.isArray(geom.coordinates)) return null;
    var coords = [];
    collectCoordPairs(geom.coordinates, coords);
    if (!coords.length) return null;
    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    coords.forEach(function(c) {
      minX = Math.min(minX, c[0]); maxX = Math.max(maxX, c[0]);
      minY = Math.min(minY, c[1]); maxY = Math.max(maxY, c[1]);
    });
    return isFinite(minX) && isFinite(maxX) && isFinite(minY) && isFinite(maxY)
      ? [(minX + maxX) / 2, (minY + maxY) / 2]
      : null;
  }

  function previewFeatureIndexes(features, maxFeatures, bbox) {
    var count = Array.isArray(features) ? features.length : 0;
    if (!count) return [];
    var target = Math.min(count, maxFeatures);
    if (count <= target) return features.map(function(_, index) { return index; });

    var minX = Number(bbox && bbox[0]); var minY = Number(bbox && bbox[1]);
    var maxX = Number(bbox && bbox[2]); var maxY = Number(bbox && bbox[3]);
    if (!isFinite(minX) || !isFinite(minY) || !isFinite(maxX) || !isFinite(maxY)) {
      return sampleArrayEvenly(features.map(function(_, index) { return index; }), target);
    }
    var spanX = Math.max(maxX - minX, 1e-9);
    var spanY = Math.max(maxY - minY, 1e-9);
    var buckets = {};

    features.forEach(function(feature, index) {
      var center = featureCenter(feature);
      if (!center) return;
      var gx = Math.max(0, Math.min(PREVIEW_GRID_SIZE - 1, Math.floor(((center[0] - minX) / spanX) * PREVIEW_GRID_SIZE)));
      var gy = Math.max(0, Math.min(PREVIEW_GRID_SIZE - 1, Math.floor(((center[1] - minY) / spanY) * PREVIEW_GRID_SIZE)));
      var key = gx + ':' + gy;
      var cellCenterX = minX + ((gx + 0.5) / PREVIEW_GRID_SIZE) * spanX;
      var cellCenterY = minY + ((gy + 0.5) / PREVIEW_GRID_SIZE) * spanY;
      var dist = Math.pow(center[0] - cellCenterX, 2) + Math.pow(center[1] - cellCenterY, 2);
      if (!buckets[key]) buckets[key] = [];
      buckets[key].push({ index: index, dist: dist });
    });

    var bucketList = Object.keys(buckets).sort().map(function(key) {
      return buckets[key].sort(function(a, b) { return a.dist - b.dist; });
    });
    if (!bucketList.length) return sampleArrayEvenly(features.map(function(_, index) { return index; }), target);

    var selected = [];
    var used = {};
    var cursor = 0;
    while (selected.length < target) {
      var added = false;
      bucketList.forEach(function(bucket) {
        if (selected.length >= target) return;
        var candidate = bucket[cursor];
        if (candidate && !used[candidate.index]) {
          used[candidate.index] = true;
          selected.push(candidate.index);
          added = true;
        }
      });
      if (!added) break;
      cursor++;
    }
    if (selected.length < target) {
      sampleArrayEvenly(features.map(function(_, index) { return index; }), target).forEach(function(index) {
        if (selected.length < target && !used[index]) {
          used[index] = true;
          selected.push(index);
        }
      });
    }
    return selected.sort(function(a, b) { return a - b; });
  }

  function buildDensityCells(features, bbox) {
    var minX = Number(bbox && bbox[0]); var minY = Number(bbox && bbox[1]);
    var maxX = Number(bbox && bbox[2]); var maxY = Number(bbox && bbox[3]);
    if (!Array.isArray(features) || !isFinite(minX) || !isFinite(minY) || !isFinite(maxX) || !isFinite(maxY)) return [];
    var spanX = Math.max(maxX - minX, 1e-9);
    var spanY = Math.max(maxY - minY, 1e-9);
    var cells = {};
    features.forEach(function(feature) {
      var center = featureCenter(feature);
      if (!center) return;
      var x = Math.max(0, Math.min(PREVIEW_DENSITY_GRID_SIZE - 1, Math.floor(((center[0] - minX) / spanX) * PREVIEW_DENSITY_GRID_SIZE)));
      var y = Math.max(0, Math.min(PREVIEW_DENSITY_GRID_SIZE - 1, Math.floor(((maxY - center[1]) / spanY) * PREVIEW_DENSITY_GRID_SIZE)));
      var key = x + ':' + y;
      var props = feature && feature.properties ? feature.properties : {};
      var color = props._manaColor || props.color || '#0ea5e9';
      if (!cells[key]) cells[key] = { x: x, y: y, n: 0, c: color };
      cells[key].n += 1;
    });
    return Object.keys(cells).map(function(key) { return cells[key]; });
  }

  function encodePreviewGeometry(geometry) {
    return simplifyPreviewGeometry(geometry);
  }

  function buildMapPreview(geo) {
    // Shared library: Web-Mercator aware, Douglas–Peucker simplified previews.
    if (window.ManaMapPreview && typeof window.ManaMapPreview.build === 'function') {
      return window.ManaMapPreview.build(geo);
    }
    if (!geo || !Array.isArray(geo.features) || !geo.features.length) return null;
    var points = [];
    geo.features.forEach(function(feature) {
      var geom = feature && feature.geometry;
      if (!geom || !Array.isArray(geom.coordinates)) return;
      collectCoordPairs(geom.coordinates, points);
    });
    if (!points.length) return null;
    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    points.forEach(function(c) {
      var x = Number(c[0]), y = Number(c[1]);
      if (!isFinite(x) || !isFinite(y)) return;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    });
    if (!isFinite(minX) || !isFinite(maxX) || !isFinite(minY) || !isFinite(maxY)) return null;
    var bbox = [minX, minY, maxX, maxY];
    var isLargePreview = geo.features.length > PREVIEW_MAX_FEATURES;
    var cells = isLargePreview ? buildDensityCells(geo.features, bbox) : [];
    var entries = isLargePreview ? [] : previewFeatureIndexes(geo.features, PREVIEW_MAX_FEATURES, bbox).map(function(index) {
      var feature = geo.features[index];
      var props = feature && feature.properties ? feature.properties : {};
      return {
        geometry: encodePreviewGeometry(feature ? feature.geometry : null),
        color: props._manaColor || props.color || '#0ea5e9'
      };
    }).filter(function(entry) { return !!entry.geometry; });
    return (cells.length || entries.length) ? {
      bbox: bbox,
      kind: cells.length ? 'density-grid' : 'geometry',
      gridSize: cells.length ? PREVIEW_DENSITY_GRID_SIZE : null,
      cells: cells.length ? cells : null,
      features: entries
    } : null;
  }

  var _currentPrivateMapId = '';

  function getLastPrivateMapId() {
    return _currentPrivateMapId || '';
  }

  function updatePrivateSaveIndicator() {
    var btn = document.getElementById('private-save-btn');
    if (!btn) return;
    var hasElements = false;
    try {
      var geo = typeof getCurrentGeo === 'function' ? getCurrentGeo() : null;
      hasElements = !!(geo && geo.features && geo.features.length);
    } catch (e) {
      hasElements = false;
    }
    var showDot = !getLastPrivateMapId() && hasElements;
    btn.classList.toggle('has-unsaved-new-map', showDot);
    if (showDot) {
      btn.setAttribute('aria-label', (typeof LANG !== 'undefined' && LANG === 'en') ? 'Save (new map has unsaved changes)' : 'Guardar (mapa nuevo sin guardar)');
    } else {
      btn.setAttribute('aria-label', (typeof LANG !== 'undefined' && LANG === 'en') ? 'Save' : 'Guardar');
    }
  }

  function setLastPrivateMapId(mapId) {
    _currentPrivateMapId = mapId || '';
    updatePrivateSaveIndicator();
  }

  window.setCurrentPrivateMapId = setLastPrivateMapId;
  window.updatePrivateSaveIndicator = updatePrivateSaveIndicator;

  function seedCurrentPrivateMapIdFromURL() {
    try {
      var search = new URLSearchParams(window.location.search || '');
      setLastPrivateMapId(search.get('load') || '');
    } catch (e) {
      setLastPrivateMapId('');
    }
  }
  seedCurrentPrivateMapIdFromURL();

  function getFirestoreErrorMessage(err) {
    var code = err && (err.code || err.errorCode || '');
    var message = err && err.message ? String(err.message) : '';
    if (code === 'permission-denied' || code === 'auth/operation-not-allowed') {
      return LANG === 'en'
        ? 'Publish blocked by Firebase permissions.'
        : 'Publicación bloqueada por permisos de Firebase.';
    }
    if (code === 'unauthenticated' || code === 'auth/network-request-failed') {
      return LANG === 'en'
        ? 'Authentication failed. Please try again.'
        : 'Falló la autenticación. Vuelve a intentarlo.';
    }
    return LANG === 'en'
      ? 'Save failed. Please try again.'
      : 'Error al guardar. Vuelve a intentarlo.';
  }

  function copyToClipboard(text, okMessage) {
    return navigator.clipboard.writeText(text).then(function() {
      if (typeof showToast === 'function') showToast(okMessage);
    }).catch(function() {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      if (typeof showToast === 'function') showToast(okMessage);
    });
  }

  // ═══════════════════════════════════════════════════════════════
  // PERSIST MAP (core save logic)
  // ═══════════════════════════════════════════════════════════════

  async function persistMapRecord(authUser, shareMode) {
    const db = getGalleryDb();
    if (!db) throw new Error('firestore-unavailable');

    const rawGeo = getCurrentGeo();
    if (!rawGeo) throw new Error('empty-map');
    const geo = sanitizeFirestorePayload(rawGeo);
    if (!geo || !geo.features || !geo.features.length) throw new Error('invalid-geo');

    const meta = getMapMeta();
    const userUid = authUser.uid;
    const authorHandle = window.manaAuth && typeof window.manaAuth.getHandle === 'function' ? window.manaAuth.getHandle() : '';

    const existingId = getLastPrivateMapId();
    const slug = existingId || slugifyMapName(meta.name);
    const preview = buildMapPreview(geo);
    const normalizedShareMode = shareMode === 'edit' ? 'edit' : 'view';
    const shareUrl = buildGalleryURL(slug, normalizedShareMode);
    const docRef = db.collection(MAPS_COLLECTION).doc(slug);

    // Compartir crea un enlace público no listado. Si el mapa ya estaba
    // publicado en la galería, el enlace mantiene su ficha pública y no lo
    // oculta; publicar/despublicar sigue siendo una acción explícita.
    let keepListed = false;
    try {
      const existingPublic = await docRef.get();
      if (existingPublic.exists) {
        const data = existingPublic.data() || {};
        keepListed = data.isPublished === true && data.unlisted !== true;
      }
    } catch (e) {
      console.warn('existing public map lookup failed:', e);
    }
    const unlisted = !keepListed;

    var geoToPublish = geo;
    var geoString = toGeoJSONString(geoToPublish);
    if (!geoString) throw new Error('invalid-geo');
    var geoFieldSize = payloadByteSize({ geojsonText: geoString });
    if (geoFieldSize > FIRESTORE_FIELD_MAX_BYTES) {
      geoToPublish = compactGeoForPublish(geo);
      geoString = toGeoJSONString(geoToPublish);
      geoFieldSize = payloadByteSize({ geojsonText: geoString });
    }

    const payload = {
      id: slug, slug: slug,
      title: meta.name, name: meta.name,
      description: meta.description || '',
      dataSource: meta.dataSource || '',
      dataDate: meta.dataDate || '',
      createdBy: userUid,
      ownerUid: userUid,
      authorHandle: authorHandle || '',
      lang: meta.lang || 'es',
      featureCount: geo.features.length,
      mapPreview: preview || null,
      visibility: unlisted ? 'unlisted' : 'public',
      unlisted: unlisted,
      public: !unlisted,
      shareMode: normalizedShareMode,
      allowPublicEdit: normalizedShareMode === 'edit',
      isPublished: true,
      shareUrl: shareUrl,
      geojson: null,
      mapData: null,
      mapDataText: null,
      updatedAtMs: Date.now()
    };
    if (!existingId) payload.createdAtMs = Date.now();
    var savedPdfConfig = pdfConfigSnapshot();
    if (savedPdfConfig) payload.pdfConfig = savedPdfConfig;
    // Leyenda declarada desde el editor/IA: misma forma que consume
    // `buildLegendForKey` en la galería y que la auditoría de calidad exige.
    if (geo.legendKey) {
      payload.legendKey = geo.legendKey;
      payload.legendTitle = geo.legendTitle || geo.legendKey;
      payload.legendFormat = geo.legendFormat || 'number';
    }

    const useChunkedGeo = geoFieldSize > FIRESTORE_FIELD_MAX_BYTES;
    if (!useChunkedGeo) {
      payload.geojsonText = geoString;
      payload.geojsonChunked = null;
    } else {
      payload.geojsonText = null;
      payload.geojsonChunked = { collection: 'geoChunks', chunkCount: 0 };
    }

    const writePayload = { ...payload, updatedAt: firebase.firestore.FieldValue.serverTimestamp() };
    if (!existingId) writePayload.createdAt = firebase.firestore.FieldValue.serverTimestamp();
    await docRef.set(writePayload, { merge: true });

    // Mantén alineado el flag privado con la visibilidad real del espejo
    // público para que «Mis mapas» muestre Publicar/Despublicar correctamente.
    if (authorHandle) {
      db.collection(USERS_COLLECTION).doc(authorHandle).collection(MAPS_COLLECTION).doc(slug)
        .update({ public: !unlisted })
        .catch(function(err) { console.warn('private map visibility sync failed:', err); });
    }

    if (useChunkedGeo) {
      var chunks = splitTextIntoChunks(geoString, 900000);
      writePayload.geojsonChunked.chunkCount = chunks.length;
      await docRef.set({ geojsonChunked: writePayload.geojsonChunked }, { merge: true });
      updateUploadStatus('public', { uploadedChunks: 0, totalChunks: chunks.length, percent: 5 });
      var completedChunks = 0;
      var writeOps = chunks.map(function(chunkText, index) {
        return docRef.collection(writePayload.geojsonChunked.collection).doc(String(index)).set({ index: index, text: chunkText }).then(function() {
          completedChunks += 1;
          updateUploadStatus('public', {
            uploadedChunks: completedChunks,
            totalChunks: chunks.length,
            percent: Math.round((completedChunks / chunks.length) * 100)
          });
        });
      });
      await Promise.all(writeOps);
      updateUploadStatus('public', { uploadedChunks: chunks.length, totalChunks: chunks.length, percent: 100, done: true });
    }

    setLastPrivateMapId(slug);
    return { slug: slug, shareUrl: shareUrl, shareMode: normalizedShareMode };
  }

  // ═══════════════════════════════════════════════════════════════
  // AUTH MODAL (only for login, no share options)
  // ═══════════════════════════════════════════════════════════════

  // Callback executed after successful auth when share was pending
  var _pendingShareAfterAuth = false;

  function openAuthModal() {
    var modal = document.getElementById('auth-modal');
    if (!modal) return;
    // Reset form state
    _authModeSignup = false;
    var emailInput = document.getElementById('auth-email');
    var passInput = document.getElementById('auth-password');
    if (emailInput) emailInput.value = '';
    if (passInput) passInput.value = '';
    var btn = modal.querySelector('.auth-submit-btn');
    if (btn) btn.textContent = LANG === 'en' ? 'Sign in' : 'Iniciar sesi\u00f3n';
    var hint = modal.querySelector('.auth-signup-hint');
    if (hint) hint.innerHTML = (LANG === 'en' ? '<span>No account yet?</span> ' : '<span>\u00bfNo tienes cuenta?</span> ') + '<a href="#" onclick="toggleAuthMode(event)">' + (LANG === 'en' ? 'Create account' : 'Crear cuenta') + '</a>';
    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');
    // Focus email field
    setTimeout(function() { if (emailInput) emailInput.focus(); }, 80);
  }

  window.closeAuthModal = function() {
    var modal = document.getElementById('auth-modal');
    if (!modal) return;
    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');
    _pendingShareAfterAuth = false;
  };

  window.continueAsGuest = async function() {
    try {
      await firebase.auth().signInAnonymously();
      closeAuthModal();
      if (_pendingShareAfterAuth) {
        _pendingShareAfterAuth = false;
        await _doShareMap();
      }
    } catch (e) {
      console.warn('anonymous sign-in failed:', e);
      manaAlert(LANG === 'en' ? 'Guest sign-in failed.' : 'No se pudo iniciar como invitado.', 'error');
    }
  };

  window.signInWithGoogle = async function() {
    try {
      var provider = new firebase.auth.GoogleAuthProvider();
      await firebase.auth().signInWithPopup(provider);
      closeAuthModal();
      if (_pendingShareAfterAuth) {
        _pendingShareAfterAuth = false;
        await _doShareMap();
      }
    } catch (e) {
      console.warn('google sign-in failed:', e);
      manaAlert(LANG === 'en' ? 'Google sign-in failed.' : 'No se pudo iniciar con Google.', 'error');
    }
  };
  // Track whether we're in login or signup mode
  var _authModeSignup = false;

  window.signInWithEmail = async function(e) {
    if (e) e.preventDefault();
    var email = document.getElementById('auth-email').value.trim();
    var password = document.getElementById('auth-password').value;
    if (!email || !password) {
      manaAlert(LANG === 'en' ? 'Enter email and password.' : 'Introduce email y contraseña.', 'warning');
      return;
    }
    try {
      if (_authModeSignup) {
        await firebase.auth().createUserWithEmailAndPassword(email, password);
      } else {
        await firebase.auth().signInWithEmailAndPassword(email, password);
      }
      closeAuthModal();
      if (_pendingShareAfterAuth) {
        _pendingShareAfterAuth = false;
        await _doShareMap();
      }
    } catch (e) {
      var msg = '';
      var code = e && e.code ? e.code : '';
      if (code === 'auth/user-not-found' || code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
        msg = LANG === 'en' ? 'Incorrect email or password.' : 'Email o contraseña incorrectos.';
      } else if (code === 'auth/email-already-in-use') {
        msg = LANG === 'en' ? 'This email is already registered. Try logging in.' : 'Este email ya está registrado. Prueba a iniciar sesión.';
      } else if (code === 'auth/weak-password') {
        msg = LANG === 'en' ? 'Password must be at least 6 characters.' : 'La contraseña debe tener al menos 6 caracteres.';
      } else if (code === 'auth/invalid-email') {
        msg = LANG === 'en' ? 'Invalid email format.' : 'Formato de email no válido.';
      } else {
        msg = LANG === 'en' ? 'Sign-in failed. Try again.' : 'No se pudo iniciar sesión. Inténtalo de nuevo.';
      }
      manaAlert(msg, 'error');
      console.warn('email sign-in failed:', e);
    }
  };

  window.toggleAuthMode = function(e) {
    if (e) e.preventDefault();
    _authModeSignup = !_authModeSignup;
    var btn = document.querySelector('.auth-submit-btn');
    var hint = document.querySelector('.auth-signup-hint');
    if (_authModeSignup) {
      if (btn) btn.textContent = LANG === 'en' ? 'Create account' : 'Crear cuenta';
      if (hint) hint.innerHTML = (LANG === 'en' ? '<span>Already have an account?</span> ' : '<span>\u00bfYa tienes cuenta?</span> ') + '<a href="#" onclick="toggleAuthMode(event)">' + (LANG === 'en' ? 'Sign in' : 'Iniciar sesi\u00f3n') + '</a>';
    } else {
      if (btn) btn.textContent = LANG === 'en' ? 'Sign in' : 'Iniciar sesi\u00f3n';
      if (hint) hint.innerHTML = (LANG === 'en' ? '<span>No account yet?</span> ' : '<span>\u00bfNo tienes cuenta?</span> ') + '<a href="#" onclick="toggleAuthMode(event)">' + (LANG === 'en' ? 'Create account' : 'Crear cuenta') + '</a>';
    }
  };



  // ═══════════════════════════════════════════════════════════════
  // SHARE MAP — authenticated action chooser
  // ═══════════════════════════════════════════════════════════════

  function getShareChoiceModal() {
    var modal = document.getElementById('share-choice-modal');
    if (modal) return modal;
    modal = document.createElement('div');
    modal.id = 'share-choice-modal';
    modal.className = 'share-modal';
    modal.setAttribute('aria-hidden', 'true');
    modal.innerHTML = '' +
      '<div class="share-modal-box" role="dialog" aria-modal="true" aria-labelledby="share-choice-title">' +
        '<button class="modal-close-btn share-close" type="button" aria-label="Cerrar" data-share-close>&times;</button>' +
        '<h3 id="share-choice-title">' + (LANG === 'en' ? 'Share map' : 'Compartir mapa') + '</h3>' +
        '<p class="share-subtitle">' + (LANG === 'en'
          ? 'Copy a view-only or editable editor link. It is not listed in the gallery.'
          : 'Copia un enlace al editor en solo lectura o editable. No aparece en la galería.') + '</p>' +
        '<div class="share-actions">' +
          '<button type="button" class="share-action-btn share-action-btn-primary" data-share-action="share-view">' +
            '<span class="share-action-title">' + (typeof t === 'function' ? t('share_view_only') : (LANG === 'en' ? 'View only' : 'Solo lectura')) + '</span>' +
            '<span class="share-action-desc">' + (typeof t === 'function' ? t('share_view_only_desc') : (LANG === 'en' ? 'Copy a link that does not allow edits.' : 'Copia un enlace que no permite editar.')) + '</span>' +
          '</button>' +
          '<button type="button" class="share-action-btn" data-share-action="share-edit">' +
            '<span class="share-action-title">' + (typeof t === 'function' ? t('share_edit_mode') : (LANG === 'en' ? 'Edit mode' : 'Modo edición')) + '</span>' +
            '<span class="share-action-desc">' + (typeof t === 'function' ? t('share_edit_mode_desc') : (LANG === 'en' ? 'Copy a collaborative edit link.' : 'Copia un enlace de edición colaborativa.')) + '</span>' +
          '</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(modal);
    modal.addEventListener('click', function(e) {
      if (e.target === modal || e.target.hasAttribute('data-share-close')) closeShareChoiceModal();
      var actionBtn = e.target.closest('[data-share-action]');
      if (!actionBtn) return;
      closeShareChoiceModal();
      var action = actionBtn.getAttribute('data-share-action');
      if (action === 'share-edit') _doShareMap('edit');
      else _doShareMap('view');
    });
    return modal;
  }

  function openShareChoiceModal() {
    var modal = getShareChoiceModal();
    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');
    setTimeout(function() {
      var primary = modal.querySelector('[data-share-action="share-view"]');
      if (primary) primary.focus();
    }, 50);
  }

  function closeShareChoiceModal() {
    var modal = document.getElementById('share-choice-modal');
    if (!modal) return;
    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');
  }

  function pdfConfigSnapshot() {
    try {
      if (window.ManaPdfExport && typeof window.ManaPdfExport.getSavedConfig === 'function') {
        var cfg = window.ManaPdfExport.getSavedConfig();
        if (cfg && typeof cfg === 'object') return sanitizeFirestorePayload(cfg);
      }
    } catch (e) { /* el estudio aún no está cargado */ }
    return null;
  }

  async function savePrivateMap() {
    const geo = getCurrentGeo();
    if (!geo) throw new Error('empty-map');
    if (!window.manaMaps || typeof window.manaMaps.saveMap !== 'function') throw new Error('firestore-unavailable');
    const mapId = getLastPrivateMapId() || null;
    const meta = getMapMeta();
    const saved = await window.manaMaps.saveMap({
      mapId: mapId,
      title: meta.name,
      description: meta.description || '',
      dataSource: meta.dataSource || '',
      dataDate: meta.dataDate || '',
      geojson: geo,
      pdfConfig: pdfConfigSnapshot(),
      onUploadProgress: function(progress) { updateUploadStatus('private', progress); }
    });
    setLastPrivateMapId(saved.mapId);
    return saved;
  }

  async function _doSaveMapOnly() {
    try {
      await savePrivateMap();
      if (typeof showToast === 'function') showToast(LANG === 'en' ? 'Map saved privately ✓' : 'Mapa guardado en privado ✓');
    } catch (e) {
      hideUploadStatus();
      const msg = e && e.message === 'empty-map'
        ? (LANG === 'en' ? 'No elements to save.' : t('persist_no_elements'))
        : getFirestoreErrorMessage(e);
      manaAlert(msg, 'warning');
    }
  }

  // Internal: performs publish + copy URL (assumes user is authenticated)
  async function _doShareMap(shareMode) {
    const geo = getCurrentGeo();
    if (!geo) {
      manaAlert(LANG === 'en' ? 'No elements to share.' : t('persist_no_elements'), 'warning');
      return;
    }
    const user = getCurrentUser();
    if (!user || !user.uid) {
      manaAlert(LANG === 'en' ? 'Authentication required.' : 'Necesitas iniciar sesión.', 'warning');
      return;
    }
    try {
      if (window.manaMaps && typeof window.manaMaps.saveMap === 'function') await savePrivateMap();
      const result = await persistMapRecord(user, shareMode);
      await copyToClipboard(result.shareUrl, result.shareMode === 'edit'
        ? (LANG === 'en' ? 'Editable link copied ✓' : 'Enlace editable copiado ✓')
        : (LANG === 'en' ? 'View-only link copied ✓' : 'Enlace de solo lectura copiado ✓'));
    } catch (e) {
      hideUploadStatus();
      const msg = e && e.message === 'empty-map'
        ? (LANG === 'en' ? 'No elements to share.' : t('persist_no_elements'))
        : getFirestoreErrorMessage(e);
      manaAlert(msg, 'warning');
    }
  }

  function openShareFlow() {
    const isNewMap = !getLastPrivateMapId();
    if (window.manaAuth && typeof window.manaAuth.checkQuota === 'function') {
      window.manaAuth.checkQuota(function () {
        openShareChoiceModal();
      }, { isNewMap: isNewMap });
      return;
    }
    openShareChoiceModal();
  }

  function updateSaveButtonVisibility() {
    var btn = document.getElementById('private-save-btn');
    if (!btn) return;
    var user = getCurrentUser();
    btn.hidden = !(user && user.uid && !user.isAnonymous);
  }

  window.saveMapOnlyURL = function() {
    const runSave = function() {
      const isNewMap = !getLastPrivateMapId();
      if (window.manaAuth && typeof window.manaAuth.checkQuota === 'function') {
        window.manaAuth.checkQuota(_doSaveMapOnly, { isNewMap: isNewMap });
      } else {
        _doSaveMapOnly();
      }
    };
    if (window.manaAuth && typeof window.manaAuth.requireAuth === 'function') {
      window.manaAuth.requireAuth(runSave);
      return;
    }
    runSave();
  };

  function attachSaveButtonAuthListener() {
    if (attachSaveButtonAuthListener._attached) return;
    if (!ensureGalleryFirebase() || !firebase.auth) return;
    attachSaveButtonAuthListener._attached = true;
    firebase.auth().onAuthStateChanged(updateSaveButtonVisibility);
  }
  document.addEventListener('DOMContentLoaded', function() {
    updateSaveButtonVisibility();
    updatePrivateSaveIndicator();
    attachSaveButtonAuthListener();
    var attempts = 0;
    var timer = setInterval(function() {
      attachSaveButtonAuthListener();
      updateSaveButtonVisibility();
      attempts += 1;
      if (attachSaveButtonAuthListener._attached || attempts > 30) clearInterval(timer);
    }, 200);
  });

  // Public: called by the Share button
  window.shareMap = async function() {
    const geo = getCurrentGeo();
    if (!geo) {
      manaAlert(LANG === 'en' ? 'No elements to share.' : t('persist_no_elements'), 'warning');
      return;
    }

    if (window.manaAuth && typeof window.manaAuth.requireAuth === 'function') {
      window.manaAuth.requireAuth(openShareFlow);
      return;
    }
    const user = getCurrentUser();
    if (user && user.uid) return openShareFlow();
    _pendingShareAfterAuth = true;
    openAuthModal();
  };

  // ═══════════════════════════════════════════════════════════════
  // LEGACY COMPAT: keep closeShareModal for any residual references
  // ═══════════════════════════════════════════════════════════════
  window.closeShareModal = function() {
    var modal = document.getElementById('share-modal');
    if (modal) {
      modal.classList.remove('open');
      modal.setAttribute('aria-hidden', 'true');
    }
  };

  // Close auth modal on backdrop click or Escape
  document.addEventListener('click', function(e) {
    var modal = document.getElementById('auth-modal');
    if (modal && modal.classList.contains('open') && e.target === modal) closeAuthModal();
  });
  document.addEventListener('keydown', function(e) {
    if (e.key === 'Escape') {
      closeAuthModal();
      closeShareChoiceModal();
    }
  });
})();
