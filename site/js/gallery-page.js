// ── gallery-page.js ─ renders /gallery ─

(function() {
  const MAPS_COLLECTION = 'maps';
  const LIKES_STORAGE_KEY = 'mana-gallery-likes';
  const firebaseConfig = window.ManaFirebase && window.ManaFirebase.getConfig();

  // The grid only needs lightweight card data; `mapPreview` is fetched lazily
  // per visible card (see schedulePreviews) and the featured ?slug= map fetches
  // its own full document on demand. `geojsonText` is never listed. We also
  // drop fields the cards never render (description, dataDate…): the product
  // hides descriptions/data source on cards and the featured landing re-reads
  // the full doc, so shipping them in the list only wastes bytes. `views` sí se
  // proyecta (un entero por mapa): «Mapas relacionados» reserva una plaza para
  // los mapas con menos visitas, igual que las landings estáticas.
  const GALLERY_LIST_FIELDS = [
    'title', 'name', 'slug', 'tags', 'likes', 'views',
    'authorHandle', 'shareMode', 'featureCount', 'createdAt', 'createdAtMs',
    'legendKey', 'legendTitle', 'legendFormat', 'dataSource', 'unlisted'
  ];

  function withListFields(query) {
    if (!query || typeof query.select !== 'function') return query;
    try { return query.select(GALLERY_LIST_FIELDS); } catch (e) { return query; }
  }


  function escHtml(str) {
    var div = document.createElement('div');
    div.textContent = str == null ? '' : String(str);
    return div.innerHTML;
  }

  function escAttr(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/"/g, '&quot;')
      .replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function isEn() {
    return typeof LANG !== 'undefined' && LANG === 'en';
  }

  function tr(es, en) {
    return isEn() ? en : es;
  }

  function safeDate(tsMs) {
    var noDate = tr('Sin fecha', 'No date');
    if (!tsMs) return noDate;
    try {
      return new Date(tsMs).toLocaleDateString(isEn() ? 'en-US' : 'es-ES', { day: '2-digit', month: 'short', year: 'numeric' });
    } catch (_) {
      return noDate;
    }
  }

  // ═══════════════════════════════════════════════════════════════
  // TOAST (self-contained, the gallery page has no toast infra)
  // ═══════════════════════════════════════════════════════════════

  var _toastTimer = null;

  function galleryToast(message, opts) {
    var options = opts || {};
    var toast = document.getElementById('gallery-toast');
    if (!toast) {
      var style = document.createElement('style');
      style.textContent = '.gallery-toast{position:fixed;left:50%;bottom:26px;transform:translateX(-50%) translateY(12px) scale(.98);z-index:10001;display:inline-flex;align-items:center;gap:4px;padding:8px 18px;border-radius:999px;background:var(--surface,rgba(255,255,255,.9));color:var(--text,#111214);border:1px solid var(--line,rgba(16,24,40,.12));backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);font-family:\'DM Sans\',-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;font-size:12.5px;font-weight:600;box-shadow:var(--shadow,0 8px 30px rgba(15,23,42,.08)),0 12px 30px rgba(0,0,0,.14);opacity:0;pointer-events:none;transition:opacity .22s,transform .22s;max-width:min(420px,calc(100vw - 32px));text-align:center}.gallery-toast.open{opacity:1;transform:translateX(-50%) translateY(0) scale(1)}.gallery-toast a{color:var(--blue,#0a84ff);font-weight:700;text-decoration:none;margin-left:6px}@media (prefers-color-scheme: dark){.gallery-toast{background:rgba(30,34,40,.82);color:#e7edf0;border-color:rgba(255,255,255,.12)}}';
      document.head.appendChild(style);
      toast = document.createElement('div');
      toast.id = 'gallery-toast';
      toast.className = 'gallery-toast';
      toast.setAttribute('role', 'status');
      toast.setAttribute('aria-live', 'polite');
      document.body.appendChild(toast);
    }
    toast.innerHTML = escHtml(message) + (options.linkUrl && options.linkLabel
      ? '<a href="' + options.linkUrl + '">' + escHtml(options.linkLabel) + ' &rarr;</a>'
      : '');
    requestAnimationFrame(function() { toast.classList.add('open'); });
    if (_toastTimer) clearTimeout(_toastTimer);
    _toastTimer = setTimeout(function() { toast.classList.remove('open'); }, options.duration || 3800);
  }

  // ═══════════════════════════════════════════════════════════════
  // REMOTE DATA
  // ═══════════════════════════════════════════════════════════════

  function dedupeSortMaps(items) {
    items.sort(function(a, b) {
      const aTs = a.createdAtMs || (a.createdAt && a.createdAt.toMillis ? a.createdAt.toMillis() : 0);
      const bTs = b.createdAtMs || (b.createdAt && b.createdAt.toMillis ? b.createdAt.toMillis() : 0);
      return bTs - aTs;
    });
    const seen = {};
    return items.filter(function(item) {
      // Los enlaces de «Compartir» del editor son públicos por URL pero no se
      // listan en la galería; solo aparecen allí si se publican explícitamente.
      if (item.unlisted === true) return false;
      var key = item.slug || item.id;
      if (!key || seen[key]) return false;
      seen[key] = true;
      return true;
    });
  }

  async function remoteMaps() {
    if (typeof firebase === 'undefined') return [];
    try {
      if (!firebase.apps || !firebase.apps.length) { if (!firebaseConfig) return []; firebase.initializeApp(firebaseConfig); }
      const db = firebase.firestore();
      // Firestore read: published maps list for the gallery bootstrap. No
      // orderBy so the query works with the single-field index only (the
      // composite indexes were never provisioned); we sort client-side.
      const snap = await withListFields(
        db.collection(MAPS_COLLECTION).where('isPublished', '==', true).limit(100)
      ).get();
      if (!snap || !snap.docs) return [];
      return dedupeSortMaps(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    } catch (e) {
      console.warn('gallery remoteMaps error:', e);
      return [];
    }
  }

  // The Firebase web SDK cannot project fields, so listing the collection
  // downloads every full document including geojsonText. The public Firestore
  // REST API does support field masks, so the gallery bootstraps from a
  // projected runQuery (~9 KB gzip for the whole gallery instead of ~2.7 MB gzip)
  // and pulls each card's mapPreview lazily.
  function restConfig() {
    if (!firebaseConfig || !firebaseConfig.projectId || !firebaseConfig.apiKey) return null;
    return {
      key: firebaseConfig.apiKey,
      db: 'https://firestore.googleapis.com/v1/projects/' + firebaseConfig.projectId +
        '/databases/(default)/documents'
    };
  }

  function canUseRest() {
    return !!(restConfig() && typeof fetch === 'function');
  }

  async function fetchPublishedListRest() {
    const cfg = restConfig();
    if (!cfg) throw new Error('rest-unavailable');
    const res = await fetch(cfg.db + ':runQuery?key=' + encodeURIComponent(cfg.key), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: MAPS_COLLECTION }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'isPublished' },
              op: 'EQUAL',
              value: { booleanValue: true }
            }
          },
          limit: 100,
          select: { fields: GALLERY_LIST_FIELDS.map(function(f) { return { fieldPath: f }; }) }
        }
      })
    });
    if (!res.ok) throw new Error('firestore-runQuery ' + res.status);
    const rows = await res.json();
    const items = [];
    (rows || []).forEach(function(row) {
      var doc = row && row.document;
      if (!doc) return;
      var item = {};
      var fields = doc.fields || {};
      Object.keys(fields).forEach(function(k) { item[k] = decodeFirestoreValue(fields[k]); });
      item.id = (doc.name || '').split('/').pop();
      items.push(item);
    });
    return dedupeSortMaps(items);
  }

  async function fetchMapPreviewRest(id) {
    const cfg = restConfig();
    if (!cfg || !id) return null;
    const res = await fetch(cfg.db + '/maps/' + encodeURIComponent(id) +
      '?key=' + encodeURIComponent(cfg.key) + '&mask.fieldPaths=mapPreview');
    if (!res.ok) return null;
    const doc = await res.json();
    var raw = doc && doc.fields && doc.fields.mapPreview;
    if (!raw) return null;
    return normalizePreview(decodeFirestoreValue(raw));
  }

  async function readChunkedCollection(db, mapId, chunkMeta) {
    if (!db || !mapId || !chunkMeta || !chunkMeta.chunkCount) return null;
    try {
      const chunkSnap = await db.collection(MAPS_COLLECTION)
        .doc(chunkMeta.doc || mapId)
        .collection(chunkMeta.collection || 'geoChunks')
        .orderBy('index', 'asc')
        .limit(chunkMeta.chunkCount)
        .get();
      if (!chunkSnap || chunkSnap.empty) return null;
      var raw = '';
      chunkSnap.forEach(function(doc) {
        var data = doc.data() || {};
        raw += typeof data.text === 'string' ? data.text : '';
      });
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      return parsed && parsed.features ? parsed : null;
    } catch (e) {
      console.warn('gallery read chunked geo failed:', e);
      return null;
    }
  }

  async function readChunkedPublishedGeo(db, item) {
    if (!item) return null;
    return readChunkedCollection(db, item.slug || item.id, item.geojsonChunked);
  }

  function getPublishedGeo(item) {
    if (!item) return null;
    if (item.geojson && item.geojson.features) return item.geojson;
    if (item.mapData && item.mapData.features) return item.mapData;
    var geoText = item.geojsonText || item.mapDataText;
    if (typeof geoText !== 'string' || !geoText) return null;
    try {
      var parsed = JSON.parse(geoText);
      return parsed && parsed.features ? parsed : null;
    } catch (e) {
      console.warn('gallery parse geojsonText failed:', e);
      return null;
    }
  }

  // ═══════════════════════════════════════════════════════════════
  // PREVIEW NORMALIZATION
  // ═══════════════════════════════════════════════════════════════
  // Some published docs stored `mapPreview` using the Firestore REST value
  // wrappers ({ stringValue }, { arrayValue }, { mapValue }…) instead of a
  // plain object, and at inconsistent nesting depths. decodeFirestoreValue
  // unwraps any such wrappers; normalizePreview runs it a couple of passes and
  // returns a clean preview (or null) so it is safe to feed renderSVG directly.

  var FIRESTORE_VALUE_KEYS = {
    nullValue: 1, stringValue: 1, integerValue: 1, doubleValue: 1,
    booleanValue: 1, arrayValue: 1, mapValue: 1, timestampValue: 1
  };

  function decodeFirestoreValue(value) {
    if (Array.isArray(value)) return value.map(decodeFirestoreValue);
    if (value && typeof value === 'object') {
      var keys = Object.keys(value);
      if (keys.length === 1 && FIRESTORE_VALUE_KEYS[keys[0]]) {
        var type = keys[0];
        var raw = value[type];
        if (type === 'nullValue') return null;
        if (type === 'stringValue') return raw;
        if (type === 'timestampValue') return raw;
        if (type === 'integerValue') return parseInt(raw, 10);
        if (type === 'doubleValue') return Number(raw);
        if (type === 'booleanValue') return raw;
        if (type === 'arrayValue') return ((raw && raw.values) || []).map(decodeFirestoreValue);
        if (type === 'mapValue') {
          var fields = (raw && raw.fields) || {};
          var out = {};
          Object.keys(fields).forEach(function(k) { out[k] = decodeFirestoreValue(fields[k]); });
          return out;
        }
      }
      var plain = {};
      keys.forEach(function(k) { plain[k] = decodeFirestoreValue(value[k]); });
      return plain;
    }
    return value;
  }

  function normalizePreview(preview) {
    if (!preview || typeof preview !== 'object') return null;
    var clean = decodeFirestoreValue(decodeFirestoreValue(preview));
    return (clean && Array.isArray(clean.bbox)) ? clean : null;
  }

  // Returns the renderable preview for an item, cached on the item so the SVG
  // is never rebuilt twice per card. Prefers the stored mapPreview; only falls
  // back to parsing the full GeoJSON when the item happens to carry it (e.g.
  // the ?slug= featured map).
  function previewOf(item) {
    if (!item) return null;
    if (item._manaPreview) return item._manaPreview;
    if (item.mapPreview) {
      var normalized = normalizePreview(item.mapPreview);
      if (normalized) { item._manaPreview = normalized; return normalized; }
    }
    var geo = getPublishedGeo(item);
    if (geo && window.ManaMapPreview) {
      var built = window.ManaMapPreview.build(geo);
      if (built) { item._manaPreview = built; return built; }
    }
    return null;
  }

  // ═══════════════════════════════════════════════════════════════
  // THUMBNAILS (shared preview library)
  // ═══════════════════════════════════════════════════════════════

  function thumbAccessibleLabel(item) {
    var title = item && (item.title || item.name) || tr('Mapa sin título', 'Untitled map');
    var mapId = item && (item.slug || item.id);
    // Include the stable map identifier so two maps with the same title still
    // expose different names to assistive technology.
    return tr('Vista previa del mapa «' + title + '»', 'Map preview “' + title + '”') +
      (mapId ? ' (' + mapId + ')' : '');
  }

  function renderThumb(item) {
    if (!window.ManaMapPreview) return '';
    // Light preview inside the parchment card: cartographic cream/blue reads
    // like a printed map and the paper sepia is applied in gallery-parchment.css.
    var svg = window.ManaMapPreview.renderSVG(previewOf(item), { simple: true });
    if (!svg) return '';
    // The folded sheet fills its frame with `slice`; the four panels share the
    // same preview, so the SVG is repeated inside each fold surface.
    return svg
      .replace('preserveAspectRatio="xMidYMid meet"', 'preserveAspectRatio="xMidYMid slice"')
      .replace(
        '<svg class="thumb-preview"',
        '<svg class="thumb-preview" role="img" aria-label="' + escHtml(thumbAccessibleLabel(item)) + '"'
      );
  }

  // ═══════════════════════════════════════════════════════════════
  // LIKED STATE (Firestore rules only allow +1, so likes are one-shot)
  // ═══════════════════════════════════════════════════════════════

  function getLikedMapIds() {
    try {
      var raw = localStorage.getItem(LIKES_STORAGE_KEY);
      var parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      return [];
    }
  }

  function hasLiked(mapId) {
    return getLikedMapIds().indexOf(mapId) >= 0;
  }

  function markLiked(mapId) {
    try {
      var ids = getLikedMapIds();
      if (ids.indexOf(mapId) < 0) {
        ids.push(mapId);
        localStorage.setItem(LIKES_STORAGE_KEY, JSON.stringify(ids.slice(-500)));
      }
    } catch (e) {}
  }

  function unmarkLiked(mapId) {
    try {
      var ids = getLikedMapIds().filter(function(id) { return id !== mapId; });
      localStorage.setItem(LIKES_STORAGE_KEY, JSON.stringify(ids));
    } catch (e) {}
  }

  // ═══════════════════════════════════════════════════════════════
  // CARDS
  // ═══════════════════════════════════════════════════════════════

  // Keep JSON-LD numberOfItems in sync with the actual map count so search
  // engines always see the correct collection size.
  // ═══════════════════════════════════════════════════════════════
  // FOLDED CARDS (four vertical panels, unfold on hover / focus)
  // ═══════════════════════════════════════════════════════════════

  var FOLD_PANELS = 4;

  function foldClips(panels) {
    var amp = 2.6;
    var zig = [];
    var flat = [];
    for (var t = 0; t <= panels; t++) {
      var x = (t / panels * 100).toFixed(4);
      zig.push(x + '% ' + (t % 2 === 1 ? amp : 0).toFixed(4) + '%');
      flat.push(x + '% 0%');
    }
    for (var u = panels; u >= 0; u--) {
      var bx = (u / panels * 100).toFixed(4);
      zig.push(bx + '% ' + (u % 2 === 1 ? 100 - amp : 100).toFixed(4) + '%');
      flat.push(bx + '% 100%');
    }
    return { zig: 'polygon(' + zig.join(',') + ')', flat: 'polygon(' + flat.join(',') + ')' };
  }

  function foldSurface(item, opts) {
    opts = opts || {};
    var mapSlug = item.slug || item.id;
    var created = item.createdAtMs || (item.createdAt && item.createdAt.toMillis ? item.createdAt.toMillis() : 0);
    var authorHandle = item.authorHandle || '';
    var tags = Array.isArray(item.tags) ? item.tags : [];
    var title = item.title || item.name || tr('Mapa sin título', 'Untitled map');
    var tagLabel = tags.length ? getTagLabel(String(tags[0])) : '';
    var head = '<div class="sheet-head"><span class="sheet-brand">Maña Maps</span></div>';
    var art = '<div class="sheet-art"><div class="thumb" data-map-id="' + escAttr(mapSlug) + '">' + (opts.thumbHtml || '') + '</div></div>';
    var cap = '<div class="sheet-caption">' +
      '<span class="card-kicker">' + escHtml(tagLabel || tr('Mapa', 'Map')) + '</span>' +
      '<h3 class="title">' + escHtml(title) + '</h3>' +
      '<div class="meta">' +
        (authorHandle ? '<span class="meta-author">@' + escHtml(authorHandle) + '</span><span>·</span>' : '') +
        '<span>' + (item.featureCount || 0) + ' ' + escHtml(tr('elementos', 'features')) + '</span>' +
        '<span>·</span>' +
        '<span>' + safeDate(created) + '</span>' +
      '</div>' +
    '</div>';
    return head + art + cap;
  }

  function syncJsonLdCount(count) {
    var el = document.getElementById('ld-collection');
    if (!el) return;
    try {
      var ld = JSON.parse(el.textContent);
      if (ld.mainEntity && ld.mainEntity.numberOfItems !== count) {
        ld.mainEntity.numberOfItems = count;
        el.textContent = JSON.stringify(ld);
      }
    } catch (_) {}
  }

  // The grid renders in chunks and pages in more as the user scrolls. This
  // keeps the first paint cheap (fewer nodes + SVG previews) on slow devices
  // while the full list stays in memory for the category filter.
  var GALLERY_PAGE_SIZE = 12;
  var _renderSource = [];
  var _renderedCount = 0;
  var _loadMoreObserver = null;

  function galleryListEl() { return document.getElementById('gallery-list'); }

  function teardownLoadMore() {
    if (_loadMoreObserver) { _loadMoreObserver.disconnect(); _loadMoreObserver = null; }
    var s = document.getElementById('gallery-sentinel');
    if (s && s.parentNode) s.parentNode.removeChild(s);
  }

  function setupLoadMore() {
    var list = galleryListEl();
    if (!list) return;
    var sentinel = document.getElementById('gallery-sentinel');
    if (!sentinel) {
      sentinel = document.createElement('div');
      sentinel.id = 'gallery-sentinel';
      sentinel.setAttribute('aria-hidden', 'true');
      sentinel.style.height = '1px';
      list.parentNode.insertBefore(sentinel, list.nextSibling);
    }
    if (!('IntersectionObserver' in window)) { appendGalleryCards(); return; }
    if (_loadMoreObserver) _loadMoreObserver.disconnect();
    _loadMoreObserver = new IntersectionObserver(function(entries) {
      if (entries.some(function(e) { return e.isIntersecting; })) appendGalleryCards();
    }, { rootMargin: '600px 0px' });
    _loadMoreObserver.observe(sentinel);
  }

  function appendGalleryCards() {
    var list = galleryListEl();
    if (!list) return;
    var next = _renderSource.slice(_renderedCount, _renderedCount + GALLERY_PAGE_SIZE);
    if (!next.length) { teardownLoadMore(); return; }
    var tpl = document.createElement('template');
    tpl.innerHTML = next.map(cardHtml).join('');
    list.appendChild(tpl.content);
    _renderedCount += next.length;
    schedulePreviews(next);
    if (_renderedCount < _renderSource.length) setupLoadMore();
    else teardownLoadMore();
  }

  function renderCards(items) {
    const list = galleryListEl();
    if (!list) return;
    teardownLoadMore();
    list.classList.remove('empty-state');
    _renderSource = items || [];
    _renderedCount = 0;
    if (!_renderSource.length) {
      list.classList.add('empty-state');
      list.innerHTML = '<div class="empty">' +
        '<div class="empty-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/></svg></div>' +
        '<div class="empty-title">' + escHtml(tr('Todavía no hay mapas publicados', 'No published maps yet')) + '</div>' +
        '<div class="empty-sub">' + escHtml(tr('Sé el primero: crea un mapa y compártelo desde el botón "Compartir" del editor.', 'Be the first: create a map and share it from the "Share" button in the editor.')) + '</div>' +
        '<a class="btn btn-primary" href="/map/">' + escHtml(tr('Crear mapa', 'Create map')) + '</a>' +
      '</div>';
      return;
    }

    list.innerHTML = '';
    appendGalleryCards();
  }

  function cardHtml(item) {
      const thumb = renderThumb(item);
      const likes = item.likes || 0;
      const authorHandle = item.authorHandle || '';
      const mapSlug = item.slug || item.id;
      var mode = item.shareMode || 'view';
      var likedClass = hasLiked(mapSlug) ? ' liked' : '';
      var title = item.title || item.name || tr('Mapa sin título', 'Untitled map');
      var clips = foldClips(FOLD_PANELS);
      var surface = foldSurface(item, { thumbHtml: thumb });
      var measure = surface;
      var panelHtml = '';
      for (var i = 0; i < FOLD_PANELS; i++) {
        panelHtml += '<div class="fold-panel">' +
          '<div class="fold-half top"><div class="fold-window"><div class="fold-slice" style="--i:' + i + ';--n:' + FOLD_PANELS + ';--hy:0">' + surface + '</div></div><span class="fold-shade"></span></div>' +
          '<div class="fold-half bottom"><div class="fold-window"><div class="fold-slice" style="--i:' + i + ';--n:' + FOLD_PANELS + ';--hy:1">' + surface + '</div></div><span class="fold-shade"></span></div>' +
        '</div>';
      }
      var creases = '';
      for (var c = 1; c < FOLD_PANELS; c++) {
        creases += '<span class="crease" style="left:' + (c / FOLD_PANELS * 100) + '%"></span>';
      }
      return '' +
        '<div class="card">' +
          '<div class="sheet-paper">' +
            '<a class="card-link" href="/map/index.html?gallery=' + encodeURIComponent(mapSlug) + '&map=' + encodeURIComponent(mapSlug) + '&room=' + encodeURIComponent(mapSlug) + '&mode=' + encodeURIComponent(mode) + '" aria-label="' + escAttr(title) + '">' +
              '<div class="sheet-inner">' +
                '<div class="sheet-measure" aria-hidden="true">' + measure + '</div>' +
                '<div class="foldcard" aria-hidden="true" style="--zig:' + clips.zig + ';--flat:' + clips.flat + ';--shear:3.4deg">' +
                  '<div class="fold-body">' +
                    '<div class="fold-stage" aria-hidden="true">' + panelHtml + '</div>' +
                    '<div class="flat-sheet" aria-hidden="true">' + surface + '</div>' +
                    '<div class="fold-creases">' + creases + '</div>' +
                  '</div>' +
                '</div>' +
              '</div>' +
            '</a>' +
            '<div class="card-actions">' +
              '<button class="card-action-btn card-like-btn' + likedClass + '" data-map-id="' + escAttr(mapSlug) + '" data-author="' + escAttr(authorHandle) + '" onclick="galleryLike(this)" aria-label="' + escAttr(tr('Me gusta', 'Like')) + '">' +
                '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M20.84 4.61a5.5 5.5 0 00-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 00-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 000-7.78z"/></svg>' +
                '<span class="like-count">' + likes + '</span>' +
              '</button>' +
              '<button class="card-action-btn card-fork-btn" data-map-id="' + escAttr(mapSlug) + '" data-author="' + escAttr(authorHandle) + '" onclick="galleryFork(this)">' +
                '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><circle cx="12" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><circle cx="18" cy="6" r="3"/><path d="M18 9v1a2 2 0 01-2 2H8a2 2 0 01-2-2V9"/><line x1="12" y1="12" x2="12" y2="15"/></svg>' +
                '<span>Fork</span>' +
              '</button>' +
              '<button class="card-action-btn card-share-btn" data-map-id="' + escAttr(mapSlug) + '" data-title="' + escAttr(item.title || item.name || tr('Mapa de Maña Maps', 'A Maña Maps map')) + '" onclick="galleryShareCard(this)" aria-label="' + escAttr(tr('Compartir', 'Share')) + '">' +
                '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.6" y1="13.5" x2="15.4" y2="17.5"/><line x1="15.4" y1="6.5" x2="8.6" y2="10.5"/></svg>' +
              '</button>' +
            '</div>' +
          '</div>' +
        '</div>';
  }

  // Lazily fill in thumbnails. The list query is deliberately lightweight (no
  // mapPreview, ~9 KB for the whole gallery), so previews are fetched per card
  // only when it is about to scroll into view.
  var _previewObserver = null;
  var _previewQueue = [];
  var _previewQueueTimer = null;

  function enqueuePreview(item) {
    if (!item || item._previewQueued) return;
    item._previewQueued = true;
    _previewQueue.push(item);
    if (!_previewQueueTimer) _previewQueueTimer = setTimeout(pumpPreviewQueue, 0);
  }

  function pumpPreviewQueue() {
    _previewQueueTimer = null;
    var item = _previewQueue.shift();
    if (!item) return;
    item._previewQueued = false;
    loadPreviewForItem(item);
    if (_previewQueue.length) _previewQueueTimer = setTimeout(pumpPreviewQueue, 80);
  }

  function ensurePreviewObserver() {
    if (_previewObserver || typeof IntersectionObserver === 'undefined') return _previewObserver;
    _previewObserver = new IntersectionObserver(function(entries) {
      entries.forEach(function(entry) {
        if (!entry.isIntersecting) return;
        _previewObserver.unobserve(entry.target);
        var item = findMapByKey(entry.target.getAttribute('data-map-id'));
        if (item) enqueuePreview(item);
      });
    }, { rootMargin: '400px 0px' });
    return _previewObserver;
  }

  function findMapByKey(key) {
    if (!key) return null;
    for (var i = 0; i < _allMaps.length; i++) {
      var m = _allMaps[i];
      if (m && (m.slug || m.id) === key) return m;
    }
    return null;
  }

  function schedulePreviews(items) {
    if (!window.ManaMapPreview || typeof document === 'undefined') return;
    var observer = ensurePreviewObserver();
    var thumbs = document.querySelectorAll('#gallery-list .thumb[data-map-id]');
    Array.prototype.forEach.call(thumbs, function(thumb) {
      if (thumb.getAttribute('data-preview-observed')) return;
      var item = findMapByKey(thumb.getAttribute('data-map-id'));
      if (!item) return;
      if (previewOf(item)) { patchCardPreview(item); return; }
      thumb.setAttribute('data-preview-observed', '1');
      if (observer) observer.observe(thumb);
      else enqueuePreview(item);
    });
  }

  function loadPreviewForItem(item) {
    if (!item || !window.ManaMapPreview) return;
    if (previewOf(item)) { patchCardPreview(item); return; }
    if (item._previewLoading) return;
    item._previewLoading = true;
    var restore = function() { item._previewLoading = false; };
    var apply = function(preview) {
      restore();
      if (!preview) return;
      item._manaPreview = preview;
      patchCardPreview(item);
    };

    // SDK path (or items that already carry the preview): stored preview.
    if (item.mapPreview) {
      var normalized = normalizePreview(item.mapPreview);
      if (normalized) { apply(normalized); return; }
    }

    // REST: fetch just the mapPreview field for this document (~tens of KB),
    // far cheaper than the whole document.
    if (canUseRest()) {
      fetchMapPreviewRest(item.slug || item.id).then(function(preview) {
        if (preview) { apply(preview); return; }
        hydratePreviewFromFullDoc(item).then(apply).catch(restore);
      }).catch(function() { restore(); });
      return;
    }

    hydratePreviewFromFullDoc(item).then(apply).catch(restore);
  }

  function hydratePreviewFromFullDoc(item) {
    return getPublishedGeoAsync(item).then(function(geo) {
      return geo ? window.ManaMapPreview.build(geo) : null;
    });
  }

  function patchCardPreview(item) {
    if (!window.ManaMapPreview) return;
    var key = item && (item.slug || item.id);
    if (!key) return;
    var thumbs = document.querySelectorAll('#gallery-list .thumb[data-map-id]');
    var thumb = null;
    Array.prototype.forEach.call(thumbs, function(el) {
      if (!thumb && el.getAttribute('data-map-id') === key) thumb = el;
    });
    if (!thumb) return;
    var svg = renderThumb(item);
    Array.prototype.forEach.call(thumbs, function(el) {
      if (el.getAttribute('data-map-id') === key) el.innerHTML = svg;
    });
  }

  // ═══════════════════════════════════════════════════════════════
  // CATEGORÍAS — botón desplegable multi-selección
  // ═══════════════════════════════════════════════════════════════

  var _allMaps = [];
  var _mapsLoaded = false;
  var _activeTags = [];
  var _allTags = [];
  var _tagCounts = {};

  function getTagLabel(tag) {
    return tag.charAt(0).toUpperCase() + tag.slice(1);
  }

  function getTagSlug(tag) {
    return tag.toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, '-');
  }

  function collectTags(maps) {
    var tagSet = {};
    maps.forEach(function(m) {
      var tags = Array.isArray(m.tags) ? m.tags : [];
      tags.forEach(function(t) { tagSet[t] = true; });
    });
    return Object.keys(tagSet).sort(function(a, b) {
      return getTagLabel(a).localeCompare(getTagLabel(b), 'es');
    });
  }

  function updateCatButton() {
    var count = document.getElementById('cat-dd-count');
    if (count) {
      if (_activeTags.length) { count.textContent = _activeTags.length; count.hidden = false; }
      else { count.hidden = true; }
    }
    var clear = document.getElementById('cat-clear');
    if (clear) clear.disabled = !_activeTags.length;
  }

  function closeCatDropdown() {
    var dd = document.getElementById('cat-dd');
    var btn = document.getElementById('cat-dd-btn');
    if (!dd) return;
    dd.classList.remove('open');
    if (btn) btn.setAttribute('aria-expanded', 'false');
  }

  function filterCatOptions(q) {
    q = (q || '').toLowerCase();
    document.querySelectorAll('#cat-opts .cat-opt').forEach(function(el) {
      el.style.display = el.textContent.toLowerCase().indexOf(q) >= 0 ? '' : 'none';
    });
  }

  function renderCatOptions() {
    var opts = document.getElementById('cat-opts');
    if (!opts) return;
    if (!_allTags.length) {
      opts.innerHTML = '<div class="cat-opt-empty">' + escHtml(tr('Sin categorías', 'No categories')) + '</div>';
      return;
    }
    opts.innerHTML = _allTags.map(function(tag) {
      var on = _activeTags.indexOf(tag) >= 0;
      return '<label class="cat-opt"><input type="checkbox" data-tag="' + escHtml(tag) + '"' + (on ? ' checked' : '') + '>' +
        '<span>' + escHtml(getTagLabel(tag)) + '</span>' +
        '<span class="cat-opt-n">' + (_tagCounts[tag] || 0) + '</span></label>';
    }).join('');
    opts.querySelectorAll('input[type=checkbox]').forEach(function(cb) {
      cb.addEventListener('change', function() {
        var tag = cb.getAttribute('data-tag');
        if (cb.checked) { if (_activeTags.indexOf(tag) < 0) _activeTags.push(tag); }
        else { _activeTags = _activeTags.filter(function(t) { return t !== tag; }); }
        renderCatActive();
        updateCatButton();
        applyFilter();
      });
    });
  }

  function renderCatActive() {
    var el = document.getElementById('cat-active');
    if (!el) return;
    if (!_activeTags.length) { el.innerHTML = ''; return; }
    el.innerHTML = _activeTags.map(function(tag) {
      var label = escHtml(getTagLabel(tag));
      return '<span class="cat-chip">' + label +
        '<button type="button" data-tag="' + escHtml(tag) + '" aria-label="' + escAttr(tr('Quitar ' + label, 'Remove ' + label)) + '">&times;</button></span>';
    }).join('') +
      (_activeTags.length > 1 ? '<button class="cat-clear-inline" type="button" id="cat-clear-inline">' + escHtml(tr('Limpiar todo', 'Clear all')) + '</button>' : '');
    el.querySelectorAll('.cat-chip button').forEach(function(btn) {
      btn.addEventListener('click', function() {
        var tag = btn.getAttribute('data-tag');
        _activeTags = _activeTags.filter(function(t) { return t !== tag; });
        renderCatOptions();
        renderCatActive();
        updateCatButton();
        applyFilter();
      });
    });
    var inline = el.querySelector('#cat-clear-inline');
    if (inline) inline.addEventListener('click', clearCatSelection);
  }

  function clearCatSelection() {
    _activeTags = [];
    renderCatOptions();
    renderCatActive();
    updateCatButton();
    applyFilter();
  }

  function initCatDropdown() {
    var dd = document.getElementById('cat-dd');
    var btn = document.getElementById('cat-dd-btn');
    var search = document.getElementById('cat-search');
    var apply = document.getElementById('cat-apply');
    var clear = document.getElementById('cat-clear');
    if (!dd || !btn) return;
    btn.addEventListener('click', function(e) {
      e.stopPropagation();
      var open = dd.classList.toggle('open');
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open && search) {
        search.value = '';
        filterCatOptions('');
        setTimeout(function() { search.focus(); }, 40);
      }
    });
    if (search) search.addEventListener('input', function() { filterCatOptions(search.value); });
    if (apply) apply.addEventListener('click', closeCatDropdown);
    if (clear) clear.addEventListener('click', clearCatSelection);
    document.addEventListener('click', function(e) { if (!dd.contains(e.target)) closeCatDropdown(); });
    document.addEventListener('keydown', function(e) { if (e.key === 'Escape') closeCatDropdown(); });
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initCatDropdown);
  } else {
    initCatDropdown();
  }

  function renderCatBar(maps) {
    var bar = document.getElementById('cat-bar');
    if (!bar) return;
    _allTags = collectTags(maps);
    if (!_allTags.length) { bar.hidden = true; return; }
    bar.hidden = false;

    _tagCounts = {};
    _allTags.forEach(function(t) { _tagCounts[t] = 0; });
    maps.forEach(function(m) {
      var mt = Array.isArray(m.tags) ? m.tags : [];
      mt.forEach(function(t) { if (_tagCounts[t] !== undefined) _tagCounts[t]++; });
    });

    // Categorías activas desde la URL: ?tags=slug1,slug2 (o ?tag=slug legado)
    var params = new URLSearchParams(window.location.search);
    var initTags = params.get('tags');
    if (initTags) {
      _activeTags = initTags.split(',').map(function(slug) {
        return _allTags.find(function(t) { return getTagSlug(t) === slug; });
      }).filter(Boolean);
    } else {
      var legacyTag = params.get('tag');
      if (legacyTag) {
        var matched = _allTags.find(function(t) { return getTagSlug(t) === legacyTag; });
        if (matched) _activeTags = [matched];
      }
    }

    renderCatOptions();
    renderCatActive();
    updateCatButton();
    if (_activeTags.length) applyFilter();
  }

  function applyFilter() {
    var statusEl = document.getElementById('filter-status');

    // URL: ?tags=a,b (limpia el ?tag= legado)
    var url = new URL(window.location.href);
    url.searchParams.delete('tag');
    if (_activeTags.length) {
      url.searchParams.set('tags', _activeTags.map(getTagSlug).join(','));
    } else {
      url.searchParams.delete('tags');
    }
    window.history.replaceState(null, '', url);

    // Multi-selección con lógica OR: el mapa aparece si tiene alguna categoría elegida
    var filtered = _activeTags.length
      ? _allMaps.filter(function(m) {
          var tags = Array.isArray(m.tags) ? m.tags : [];
          return _activeTags.some(function(t) { return tags.indexOf(t) >= 0; });
        })
      : _allMaps;

    renderCards(filtered);

    if (statusEl) {
      if (_activeTags.length) {
        var names = _activeTags.map(function(t) { return '«' + getTagLabel(t) + '»'; }).join(', ');
        var template = filtered.length === 1
          ? tr('Mostrando 1 mapa en {names}.', 'Showing 1 map in {names}.')
          : tr('Mostrando {count} mapas en {names}.', 'Showing {count} maps in {names}.');
        statusEl.textContent = template.replace('{count}', filtered.length).replace('{names}', names);
      } else {
        statusEl.textContent = tr('Mostrando todos los mapas ({count}).', 'Showing all maps ({count}).')
          .replace('{count}', filtered.length);
      }
    }
  }

  // ═══════════════════════════════════════════════════════════════
  // LIKE & FORK HANDLERS
  // ═══════════════════════════════════════════════════════════════

  window.galleryLike = function(btn) {
    var mapId = btn.getAttribute('data-map-id');
    var author = btn.getAttribute('data-author') || '';
    if (!mapId) return;

    var doLike = async function() {
      // One like per map per browser: Firestore rules only allow +1 increments.
      if (hasLiked(mapId)) {
        galleryToast(tr('Ya has marcado este mapa como favorito', 'You already liked this map'));
        btn.classList.add('liked');
        return;
      }

      // Optimistic UI update
      var countEl = btn.querySelector('.like-count');
      var current = parseInt(countEl.textContent || '0', 10);
      countEl.textContent = current + 1;
      btn.classList.add('liked');
      markLiked(mapId);

      // Persist like (works for every published map, author handle is optional)
      if (window.manaMaps && typeof window.manaMaps.likeMap === 'function') {
        try {
          await window.manaMaps.likeMap(mapId, author);
        } catch (e) {
          console.warn('like failed:', e);
          countEl.textContent = current; // rollback
          btn.classList.remove('liked');
          unmarkLiked(mapId);
          galleryToast(tr('No se pudo guardar tu like. Inténtalo de nuevo.', 'Could not save your like. Try again.'));
        }
      }
    };

    // Auth gate: only authenticated users can like. requireAuth re-runs the
    // action right after login so the like is not lost.
    if (window.manaAuth && typeof window.manaAuth.requireAuth === 'function') {
      window.manaAuth.requireAuth(doLike);
      return;
    }
    doLike();
  };

  // Save the featured ?slug= map into the user's collection. Unlike the grid
  // card fork button, this CTA lives in the public landing metadata and is the
  // strongest map→account step (priority 3: activation funnel).
  window.gallerySaveSlug = function(btn, options) {
    var opts = options || {};
    var source = opts.source || 'gallery_slug';
    var mapId = btn.getAttribute('data-map-id');
    var author = btn.getAttribute('data-author') || '';
    if (!mapId) return;
    var label = btn.querySelector('span') || btn;
    var original = label.textContent;

    if (opts.trackClick !== false) track('cta_click', { target: 'save_map', source: source });

    var doSave = async function() {
      btn.disabled = true;
      label.textContent = tr('Guardando…', 'Saving…');
      try {
        if (window.manaMaps && typeof window.manaMaps.forkMap === 'function') {
          await window.manaMaps.forkMap(mapId, author);
          label.textContent = tr('✓ Guardado', '✓ Saved');
          btn.classList.add('saved');
          track('map_saved', { source: source });
          galleryToast(tr('Mapa guardado en tu espacio', 'Map saved to your space'), { linkUrl: '/my-maps/', linkLabel: tr('Abrir Mis mapas', 'Open My maps'), duration: 5200 });
          return;
        }
        throw new Error('fork-unavailable');
      } catch (e) {
        console.warn('save slug failed:', e);
        label.textContent = original;
        btn.disabled = false;
        galleryToast(tr('No se pudo guardar el mapa. Inténtalo de nuevo.', 'Could not save the map. Try again.'));
      }
    };

    // Auth gate: anonymous visitors get the signup/login modal and the save
    // resumes automatically once the account is ready.
    if (window.manaAuth && typeof window.manaAuth.requireAuth === 'function') {
      window.manaAuth.requireAuth(doSave);
      return;
    }
    doSave();
  };

  // El CTA «Guardar en mi espacio» de la landing estática (la URL canónica
  // indexada) llega al visor como ?slug=<id>&intent=save. Aquí se consume una
  // sola vez: limpia el parámetro para que un refresco o un cambio de idioma
  // no repita el gate de auth, y reutiliza el mismo flujo de guardado. El clic
  // ya se midió en la landing (source: static_map), así que no se duplica.
  function runSaveIntent() {
    if (typeof window.gallerySaveSlug !== 'function') return;
    var params;
    try { params = new URLSearchParams(window.location.search); } catch (e) { return; }
    if (params.get('intent') !== 'save') return;
    var btn = document.querySelector('#slug-map-meta .slug-save-btn');
    if (!btn) return;
    try {
      params.delete('intent');
      var qs = params.toString();
      window.history.replaceState(null, '', window.location.pathname + (qs ? '?' + qs : ''));
    } catch (e) {}
    window.gallerySaveSlug(btn, { source: 'static_map', trackClick: false });
  }

  window.ManaGallerySaveIntent = { run: runSaveIntent };

  window.galleryFork = function(btn) {
    var mapId = btn.getAttribute('data-map-id');
    var author = btn.getAttribute('data-author') || '';
    if (!mapId) return;

    var doFork = async function() {
      btn.disabled = true;
      btn.querySelector('span').textContent = '...';

      try {
        if (window.manaMaps && typeof window.manaMaps.forkMap === 'function') {
          await window.manaMaps.forkMap(mapId, author);
          btn.querySelector('span').textContent = '✓';
          btn.classList.add('forked');
          galleryToast(tr('Fork guardado en tus mapas', 'Fork saved to your maps'), { linkUrl: '/my-maps/', linkLabel: tr('Abrir Mis mapas', 'Open My maps'), duration: 5200 });
          return;
        }
        throw new Error('fork-unavailable');
      } catch (e) {
        console.warn('fork failed:', e);
        btn.querySelector('span').textContent = 'Fork';
        btn.disabled = false;
        galleryToast(tr('No se pudo hacer fork de este mapa.', 'Could not fork this map.'));
      }
    };

    // Auth gate: only authenticated users can fork.
    if (window.manaAuth && typeof window.manaAuth.requireAuth === 'function') {
      window.manaAuth.requireAuth(doFork);
      return;
    }
    doFork();
  };

  // ═══════════════════════════════════════════════════════════════
  // SHARE + VIEW COUNTER
  // ═══════════════════════════════════════════════════════════════

  function track(name, params) {
    if (typeof window.trackEvent === 'function') {
      try { window.trackEvent(name, params); } catch (e) {}
      return;
    }
    // tracking.js se inyecta en idle: un «Compartir» pulsado antes de esa carga
    // se perdía (share cayó a 0 tras octubre). Se encola y tracking.js la vacía
    // al cargar, con un tope para no crecer sin control.
    try {
      var queue = window.__manaTrackQueue || (window.__manaTrackQueue = []);
      if (queue.length < 50) queue.push({ name: name, params: params || {} });
    } catch (e) {}
  }

  function shareUrlFor(slug) {
    // La URL canónica indexada es la landing estática /gallery/<slug>/, no el
    // visor ?slug=. Compartir el visor dispersa enlaces y pierde la medición de
    // visitas de la landing (landing-view.js), así que todos los botones de
    // compartir de la galería apuntan a la ficha canónica.
    return 'https://maña.com/gallery/' + encodeURIComponent(slug) + '/';
  }

  function copyToClipboard(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function(resolve, reject) {
      try {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        resolve();
      } catch (e) { reject(e); }
    });
  }

  function doShare(url, title, source) {
    track('share', { source: source });
    if (navigator.share) {
      navigator.share({ title: title, url: url }).catch(function() {});
      return;
    }
    copyToClipboard(url).then(function() {
      galleryToast(tr('Enlace copiado al portapapeles', 'Link copied to clipboard'));
    }).catch(function() {
      galleryToast(tr('No se pudo copiar el enlace.', 'Could not copy the link.'));
    });
  }

  // Share a published map from the gallery grid → opens the image share modal.
  window.galleryShareCard = function(btn) {
    var slug = btn.getAttribute('data-map-id');
    if (!slug) return;
    var title = btn.getAttribute('data-title') || tr('Mapa de Maña Maps', 'A Maña Maps map');
    track('share', { source: 'gallery_card' });
    var item = (typeof findMapByKey === 'function' ? findMapByKey(slug) : null) || { slug: slug, title: title };
    openShareImageModal({ slug: slug, title: title, item: item });
  };

  // Share the featured ?slug= map → opens the image share modal.
  window.galleryShareSlug = function(btn) {
    var d = window.__manaShareMap || {};
    var item = d.item || {};
    var slug = item.slug || item.id;
    var title = item.title || item.name || (btn && btn.getAttribute('data-title')) || document.title;
    if (!slug) return;
    track('share', { source: 'gallery_slug' });
    openShareImageModal({ slug: slug, title: title, item: item, geo: d.geo });
  };

  // Create a square (1080×1080) share image for the featured map.
  function shortSource(s) {
    if (!s) return '';
    var t = String(s).split(' — ')[0].split('. ')[0];
    return t.length > 72 ? t.slice(0, 70) + '…' : t;
  }
  window.manaShareImage = function(btn) {
    var d = window.__manaShareMap;
    if (!d || !d.geo || !d.geo.features) { galleryToast(tr('El mapa aún se está cargando.', 'The map is still loading.')); return; }
    var item = d.item || {};
    openShareImageModal({ slug: item.slug || item.id, title: item.title || item.name || tr('Mapa', 'Map'), item: item, geo: d.geo });
  };

  // ── Descarga PDF del mapa publicado ──
  // El estudio de PDF (/map/) es el mismo: se carga bajo demanda solo cuando
  // se pide, para no pesar en la galería, y se alimenta con el GeoJSON ya
  // publicado, la leyenda declarada y la fuente del documento. Gratis para
  // cualquier visitante, sin cuenta ni editor.
  var _pdfExportPromise = null;
  function loadGalleryPdfScript(id, src) {
    return new Promise(function(resolve) {
      var prev = document.getElementById(id);
      if (prev && prev.getAttribute('data-loaded') === '1') { resolve(true); return; }
      var s = document.createElement('script');
      s.id = id;
      s.src = src;
      s.async = false;
      s.onload = function() { s.setAttribute('data-loaded', '1'); resolve(true); };
      s.onerror = function() { resolve(false); };
      document.head.appendChild(s);
    });
  }
  function ensurePdfExport() {
    if (window.ManaPdfExport && typeof window.ManaPdfExport.openPublic === 'function') {
      return Promise.resolve(true);
    }
    if (_pdfExportPromise) return _pdfExportPromise;
    if (!document.getElementById('pdfx-export-css')) {
      var css = document.createElement('link');
      css.id = 'pdfx-export-css';
      css.rel = 'stylesheet';
      css.href = '/css/pdf-export.css?v=20261219d';
      document.head.appendChild(css);
    }
    // jsPDF + svg2pdf locales: misma ruta vectorial que el editor. Si alguno
    // falla, pdf-export.js cae al respaldo raster JPEG sin bloquear la descarga.
    _pdfExportPromise = loadGalleryPdfScript('mana-pdf-jspdf', '/js/vendor/jspdf.umd.min.js?v=4.2.1')
      .then(function() { return loadGalleryPdfScript('mana-pdf-svg2pdf', '/js/vendor/svg2pdf.umd.min.js?v=2.9.0'); })
      .then(function() {
        return new Promise(function(resolve) {
          var s = document.createElement('script');
          s.src = '/js/pdf-export.js?v=20261219d';
          s.async = true;
          s.onload = function() {
            var ok = !!(window.ManaPdfExport && typeof window.ManaPdfExport.openPublic === 'function');
            if (!ok) _pdfExportPromise = null;
            resolve(ok);
          };
          s.onerror = function() { _pdfExportPromise = null; resolve(false); };
          document.head.appendChild(s);
        });
      });
    return _pdfExportPromise;
  }
  // Leyenda declarada del documento (legendKey/legendTitle/legendFormat), con
  // el mismo formato que consume el estudio del editor.
  function pdfLegendFor(item) {
    if (!item || !item.legendKey) return null;
    return {
      key: item.legendKey,
      title: item.legendTitle || item.legendKey,
      format: item.legendFormat || 'number',
      legend: item.legend || null
    };
  }
  // Rectángulo visible del mapa destacado: alimenta «Vista actual» sin Leaflet.
  function pdfViewBounds() {
    try {
      if (!_slugMap || typeof _slugMap.getBounds !== 'function') return null;
      var b = _slugMap.getBounds();
      if (!b) return null;
      return { west: b.getWest(), east: b.getEast(), south: b.getSouth(), north: b.getNorth() };
    } catch (e) { return null; }
  }
  window.galleryDownloadPdf = function(btn, ctx) {
    var d = (ctx && typeof ctx === 'object') ? ctx : (window.__manaShareMap || {});
    var item = d.item || {};
    var slug = d.slug || item.slug || item.id || (btn && btn.getAttribute('data-map-id')) || '';
    var title = d.title || item.title || item.name || (btn && btn.getAttribute('data-title')) || tr('Mapa de Maña Maps', 'A Maña Maps map');
    closeShareImageModal();
    var hasGeo = !!(d.geo && d.geo.features && d.geo.features.length);
    if (!slug && !hasGeo) {
      galleryToast(tr('El mapa aún se está cargando.', 'The map is still loading.'));
      return;
    }
    var lookupItem = (item && (item.slug || item.id || item.geojson || item.geojsonText)) ? item : { slug: slug, title: title };
    var geoPromise = hasGeo
      ? Promise.resolve(d.geo)
      : Promise.resolve(getPublishedGeo(lookupItem) || getPublishedGeoAsync(lookupItem));
    geoPromise.then(function(geo) {
      if (!geo || !geo.features || !geo.features.length) {
        galleryToast(tr('No se pudo cargar el mapa.', 'Could not load the map.'));
        return;
      }
      return ensurePdfExport().then(function(ok) {
        if (!ok || !window.ManaPdfExport) {
          galleryToast(tr('No se pudo abrir el PDF. Inténtalo de nuevo.', 'Could not open the PDF. Please try again.'));
          return;
        }
        var opened = window.ManaPdfExport.openPublic({
          slug: slug,
          geo: geo,
          title: title,
          lang: item.lang || 'es',
          legend: pdfLegendFor(item),
          source: item.dataSource || '',
          description: item.description || '',
          date: item.dataDate || '',
          pdfConfig: item.pdfConfig || null,
          viewBounds: pdfViewBounds
        });
        if (!opened) galleryToast(tr('No se pudo abrir el PDF. Inténtalo de nuevo.', 'Could not open the PDF. Please try again.'));
      });
    });
  };

  // ── Menú contextual (clic derecho) sobre un mapa: generar imagen ──
  function ensureCtxMenuStyles() {
    if (document.getElementById('mana-ctx-style')) return;
    var s = document.createElement('style');
    s.id = 'mana-ctx-style';
    s.textContent =
      '.mana-ctx{position:fixed;z-index:99999;min-width:196px;background:#fff;border:1px solid #e5e5ea;border-radius:12px;box-shadow:0 10px 30px rgba(0,0,0,.16);padding:6px;font-family:inherit}' +
      '.mana-ctx button{display:flex;align-items:center;gap:9px;width:100%;border:none;background:none;text-align:left;padding:9px 12px;border-radius:8px;font:inherit;font-size:14px;font-weight:600;color:#1d1d1f;cursor:pointer}' +
      '.mana-ctx button:hover{background:#f2f2f4}' +
      '.mana-ctx button svg{flex-shrink:0}' +
      '@media (prefers-color-scheme: dark){.mana-ctx{background:#1c1c1e;border-color:#2c2c2e}.mana-ctx button{color:#f5f5f7}.mana-ctx button:hover{background:#2c2c2e}}';
    document.head.appendChild(s);
  }
  var _ctxMenu = null;
  function hideCtxMenu() { if (_ctxMenu) { _ctxMenu.remove(); _ctxMenu = null; } }
  function showCtxMenu(x, y, items) {
    hideCtxMenu();
    var m = document.createElement('div');
    m.className = 'mana-ctx';
    items.forEach(function(it) {
      var b = document.createElement('button');
      b.type = 'button';
      b.innerHTML = (it.icon || '') + '<span>' + escHtml(it.label) + '</span>';
      b.onclick = function() { hideCtxMenu(); try { it.act(); } catch (e) {} };
      m.appendChild(b);
    });
    document.body.appendChild(m);
    var w = m.offsetWidth, h = m.offsetHeight;
    m.style.left = Math.max(6, Math.min(x, window.innerWidth - w - 8)) + 'px';
    m.style.top = Math.max(6, Math.min(y, window.innerHeight - h - 8)) + 'px';
    _ctxMenu = m;
  }
  document.addEventListener('click', hideCtxMenu, true);
  document.addEventListener('scroll', hideCtxMenu, { capture: true, passive: true });
  document.addEventListener('keydown', function(e) { if (e.key === 'Escape') hideCtxMenu(); });

  function shareImageForItem(item) {
    if (!item) { galleryToast(tr('No se pudo cargar el mapa.', 'Could not load the map.')); return; }
    return Promise.resolve(getPublishedGeo(item) || getPublishedGeoAsync(item)).then(function(geo) {
      if (!geo || !geo.features) { galleryToast(tr('No se pudo cargar el mapa.', 'Could not load the map.')); return; }
      var src = shortSource(item.dataSource);
      track('share', { source: 'context_image' });
      return window.ManaShareCard.share({
        title: item.title || item.name || tr('Mapa de Maña Maps', 'A Maña Maps map'),
        subtitle: item.legendTitle || '',
        source: src ? (tr('Fuente: ', 'Source: ') + src) : '',
        geojson: geo,
        lang: item.lang || 'es'
      });
    }).catch(function() {});
  }

  var ICON_IMG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="9" r="1.5"/><path d="M21 16l-4.7-4.7L6 21"/></svg>';
  var ICON_PDF = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><path d="M14 2v6h6"/><path d="M12 18v-6"/><path d="M9 15l3 3 3-3"/></svg>';
  var ICON_LINK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16"><path d="M10 13a5 5 0 007 0l3-3a5 5 0 00-7-7l-1 1"/><path d="M14 11a5 5 0 00-7 0l-3 3a5 5 0 007 7l1-1"/></svg>';
  var ICON_X = '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24h-6.657l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231 5.45-6.231zm-1.161 17.52h1.833L7.084 4.126H5.117L17.083 19.77z"/></svg>';

  document.addEventListener('contextmenu', function(e) {
    if (!e.target || !e.target.closest) return;
    var thumb = e.target.closest('.card .thumb[data-map-id]');
    var featured = e.target.closest('#slug-map, #slug-map-wrap');
    if (!thumb && !featured) return;
    e.preventDefault();
    var item = null;
    if (featured && window.__manaShareMap && window.__manaShareMap.item) item = window.__manaShareMap.item;
    else if (thumb) item = findMapByKey(thumb.getAttribute('data-map-id')) || { slug: thumb.getAttribute('data-map-id') };
    var slug = (item && (item.slug || item.id)) || (thumb && thumb.getAttribute('data-map-id'));
    if (!slug) return;
    var title = (item && (item.title || item.name)) || tr('Mapa de Maña Maps', 'A Maña Maps map');
    var url = shareUrlFor(slug);
    ensureCtxMenuStyles();
    var items = [];
    if (featured && window.__manaShareMap && window.__manaShareMap.geo) {
      items.push({ label: tr('Descargar PDF', 'Download PDF'), icon: ICON_PDF, act: function() { galleryDownloadPdf(); } });
    }
    items.push(
      { label: tr('Compartir imagen', 'Share image'), icon: ICON_IMG, act: function() {
          var geo = (featured && window.__manaShareMap) ? window.__manaShareMap.geo : null;
          openShareImageModal({ slug: slug, title: title, item: item, geo: geo });
        } },
      { label: tr('Copiar enlace', 'Copy link'), icon: ICON_LINK, act: function() {
          copyToClipboard(url).then(function() { galleryToast(tr('Enlace copiado al portapapeles', 'Link copied to clipboard')); });
        } },
      { label: tr('Compartir en X', 'Share on X'), icon: ICON_X, act: function() {
          window.open('https://twitter.com/intent/tweet?text=' + encodeURIComponent(title + ' — ' + tr('vía Maña Maps', 'via Maña Maps')) + '&url=' + encodeURIComponent(url), '_blank');
          track('share', { network: 'x', source: 'context' });
        } }
    );
    showCtxMenu(e.clientX, e.clientY, items);
  });

  // ── Modal «Compartir» con preview de imagen (estilo Maña) ──
  function ensureShareImageStyles() {
    if (document.getElementById('mana-share-img-style')) return;
    var s = document.createElement('style');
    s.id = 'mana-share-img-style';
    s.textContent =
      '.mi-modal{position:fixed;inset:0;z-index:9600;display:none;align-items:center;justify-content:center;padding:20px;background:rgba(17,24,39,.32);backdrop-filter:blur(2px);-webkit-backdrop-filter:blur(2px)}' +
      '.mi-modal.open{display:flex}' +
      '.mi-box{width:min(520px,100%);max-height:calc(100vh - 40px);overflow:auto;background:#fff;border:1px solid rgba(16,24,40,.12);border-radius:20px;box-shadow:0 16px 64px rgba(15,23,42,.24);padding:18px;position:relative;font-family:"DM Sans",-apple-system,sans-serif}' +
      '.mi-close{position:absolute;right:10px;top:10px;width:38px;height:38px;border:none;border-radius:10px;background:none;font-size:20px;line-height:1;color:#5f6670;cursor:pointer;transition:background .12s,color .12s}' +
      '.mi-close:hover{background:#f3f4f6;color:#111214}' +
      '.mi-title{font-size:18px;font-weight:800;color:#111214;letter-spacing:-.02em;padding-right:46px}' +
      '.mi-sub{font-size:13px;color:#5f6670;margin:6px 0 14px;line-height:1.5}' +
      '.mi-preview{border:1px solid rgba(16,24,40,.12);border-radius:14px;overflow:hidden;background:#f5f5f7;aspect-ratio:1/1;display:grid;place-items:center;color:#9aa0a8;font-size:13px;font-weight:600}' +
      '.mi-preview svg{display:block;width:100%;height:auto}' +
      '.mi-actions{display:flex;flex-direction:column;gap:10px;margin-top:14px}' +
      '.mi-btn{width:100%;border:1px solid rgba(16,24,40,.12);border-radius:12px;background:#fff;padding:12px 14px;text-align:left;cursor:pointer;font-family:inherit;transition:border-color .14s,transform .14s,background .14s}' +
      '.mi-btn:hover{border-color:#111214;transform:translateY(-1px)}' +
      '.mi-btn:active{transform:scale(.99)}' +
      '.mi-btn[disabled]{opacity:.5;cursor:default;transform:none}' +
      '.mi-btn .mt{display:block;font-size:14px;font-weight:700;color:#111214}' +
      '.mi-btn .md{display:block;font-size:12px;color:#5f6670;margin-top:2px;line-height:1.45}' +
      '.mi-btn.primary{background:#17191c;border-color:#17191c}' +
      '.mi-btn.primary:hover{background:#0f1115}' +
      '.mi-btn.primary .mt{color:#fff}.mi-btn.primary .md{color:rgba(255,255,255,.74)}' +
      '@media (prefers-color-scheme: dark){.mi-box{background:#1c1c1e;border-color:#2c2c2e}.mi-title{color:#f5f5f7}.mi-sub{color:#9ca3af}.mi-close{color:#9ca3af}.mi-close:hover{background:#2c2c2e;color:#fff}.mi-btn{background:#1c1c1e;border-color:#2c2c2e}.mi-btn .mt{color:#f5f5f7}.mi-btn .md{color:#9ca3af}.mi-preview{background:#141416;border-color:#2c2c2e}}';
    document.head.appendChild(s);
  }
  var _shareImgModal = null, _shareImgCtx = null, _shareImgOpts = null, _shareImgBlob = null;
  function openShareImageModal(ctx) {
    ensureShareImageStyles();
    ctx = ctx || {};
    _shareImgCtx = ctx;
    _shareImgOpts = null;
    _shareImgBlob = null;
    var m = _shareImgModal;
    if (!m) {
      m = document.createElement('div');
      m.id = 'mana-share-img';
      m.className = 'mi-modal';
      m.setAttribute('aria-hidden', 'true');
      document.body.appendChild(m);
      m.addEventListener('click', function(e) {
        if (e.target === m || e.target.closest('.mi-close')) { closeShareImageModal(); return; }
        var b = e.target.closest('[data-a]'); if (!b) return;
        var a = b.getAttribute('data-a'), c = _shareImgCtx || {}, opts = _shareImgOpts;
        if (a === 'link') { copyToClipboard(shareUrlFor(c.slug)).then(function() { galleryToast(tr('Enlace copiado al portapapeles', 'Link copied to clipboard')); }); return; }
        if (a === 'x') { window.open('https://twitter.com/intent/tweet?text=' + encodeURIComponent((c.title || tr('Mapa', 'Map')) + ' — ' + tr('vía Maña Maps', 'via Maña Maps')) + '&url=' + encodeURIComponent(shareUrlFor(c.slug)), '_blank'); track('share', { network: 'x', source: 'share_modal' }); return; }
        if (a === 'pdf') { galleryDownloadPdf(null, c); return; }
        if (!window.ManaShareCard) { galleryToast(tr('Función no disponible en este navegador.', 'Feature not available in this browser.')); return; }
        if (!opts || !_shareImgBlob) { galleryToast(tr('La imagen aún se está generando…', 'The image is still generating…')); return; }
        var fname = window.ManaShareCard.filename(c.title || tr('Mapa', 'Map'));
        if (a === 'dl') { window.ManaShareCard.downloadBlob(_shareImgBlob, fname); return; }
        if (a === 'img') {
          track('share', { source: 'share_modal_image' });
          window.ManaShareCard.shareBlob(_shareImgBlob, c.title || tr('Mapa', 'Map'));
        }
      });
      _shareImgModal = m;
    }
    m.innerHTML =
      '<div class="mi-box" role="dialog" aria-modal="true" aria-label="' + escAttr(tr('Compartir mapa', 'Share map')) + '">' +
        '<button class="mi-close" type="button" aria-label="' + escAttr(tr('Cerrar', 'Close')) + '">&times;</button>' +
        '<h3 class="mi-title">' + escHtml(tr('Compartir', 'Share')) + '</h3>' +
        '<p class="mi-sub"></p>' +
        '<div class="mi-preview">' + escHtml(tr('Generando imagen…', 'Generating image…')) + '</div>' +
        '<div class="mi-actions">' +
          '<button type="button" class="mi-btn primary" data-a="img" disabled><span class="mt">' + escHtml(tr('Compartir imagen', 'Share image')) + '</span><span class="md">' + escHtml(tr('Tarjeta cuadrada lista para publicar.', 'Square card ready to publish.')) + '</span></button>' +
          '<button type="button" class="mi-btn" data-a="link"><span class="mt">' + escHtml(tr('Copiar enlace', 'Copy link')) + '</span><span class="md">' + escHtml(tr('Enlace público del mapa.', 'Public link to the map.')) + '</span></button>' +
          '<button type="button" class="mi-btn" data-a="x"><span class="mt">' + escHtml(tr('Compartir en X', 'Share on X')) + '</span><span class="md">' + escHtml(tr('Abrir un tuit con el mapa.', 'Open a post with the map.')) + '</span></button>' +
          '<button type="button" class="mi-btn" data-a="dl" disabled><span class="mt">' + escHtml(tr('Descargar PNG', 'Download PNG')) + '</span><span class="md">' + escHtml(tr('Guardar la imagen en el dispositivo.', 'Save the image to your device.')) + '</span></button>' +
          '<button type="button" class="mi-btn" data-a="pdf"><span class="mt">' + escHtml(tr('Descargar PDF', 'Download PDF')) + '</span><span class="md">' + escHtml(tr('Plantillas A4, cartel y ficha listas para imprimir.', 'A4, poster and executive sheet templates ready to print.')) + '</span></button>' +
        '</div>' +
      '</div>';
    m.querySelector('.mi-sub').textContent = ctx.title || '';
    var prev = m.querySelector('.mi-preview');
    prev.textContent = tr('Generando imagen…', 'Generating image…');
    var imgBtn = m.querySelector('[data-a="img"]'), dlBtn = m.querySelector('[data-a="dl"]');
    if (imgBtn) imgBtn.disabled = true;
    if (dlBtn) dlBtn.disabled = true;
    m.removeAttribute('data-ready');
    m.classList.add('open');
    m.setAttribute('aria-hidden', 'false');
    var build = ctx.geo ? Promise.resolve(ctx.geo) : Promise.resolve(getPublishedGeo(ctx.item) || getPublishedGeoAsync(ctx.item));
    Promise.resolve(build).then(function(geo) {
      if (!geo || !geo.features || !window.ManaShareCard) { prev.textContent = tr('No se pudo generar la imagen.', 'Could not generate the image.'); return; }
      var src = shortSource(ctx.item && ctx.item.dataSource);
      var opts = {
        title: ctx.title || tr('Mapa', 'Map'),
        subtitle: (ctx.item && ctx.item.legendTitle) || '',
        source: src ? (tr('Fuente: ', 'Source: ') + src) : '',
        geojson: geo,
        lang: (ctx.item && ctx.item.lang) || 'es',
        valueKey: ctx.item && ctx.item.legendKey,
        legendFormat: ctx.item && ctx.item.legendFormat
      };
      var svg;
      try { svg = window.ManaShareCard.build(opts); } catch (e) { prev.textContent = tr('No se pudo generar la imagen.', 'Could not generate the image.'); return; }
      prev.innerHTML = svg;
      _shareImgOpts = opts;
      _shareImgBlob = null;
      Promise.resolve(window.ManaShareCard.toBlob(opts, { scale: 2 })).then(function (bl) {
        _shareImgBlob = bl;
        if (imgBtn) imgBtn.disabled = false;
        if (dlBtn) dlBtn.disabled = false;
        m.setAttribute('data-ready', '1');
      }).catch(function () {});
    }).catch(function() {
      prev.textContent = tr('No se pudo generar la imagen.', 'Could not generate the image.');
      galleryToast(tr('No se pudo generar la imagen del mapa.', 'Could not generate the map image.'));
    });
  }
  function closeShareImageModal() {
    if (_shareImgModal) { _shareImgModal.classList.remove('open'); _shareImgModal.setAttribute('aria-hidden', 'true'); }
  }
  document.addEventListener('keydown', function(e) { if (e.key === 'Escape') closeShareImageModal(); });

  // Count a public landing view. The editor flow already increments views
  // (js/persistence.js); here we cover direct visits to /gallery/?slug=.
  function countSlugView(slug, authorHandle) {
    if (!slug) return;
    try {
      var key = 'mana-slug-viewed:' + slug;
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, '1');
    } catch (e) {}
    if (window.manaMaps && typeof window.manaMaps.incrementMapView === 'function') {
      try {
        Promise.resolve(window.manaMaps.incrementMapView(slug, authorHandle)).catch(function() {});
      } catch (e) {}
    }
    track('mapview', { slug: slug, source: 'gallery_slug', placement: 'gallery_slug' });
  }

  function slugCtaHtml(item) {
    var slug = item.slug || item.id;
    var title = item.title || item.name || tr('Mapa de Maña Maps', 'A Maña Maps map');
    var url = shareUrlFor(slug);
    var xHref = 'https://twitter.com/intent/tweet?text=' + encodeURIComponent(title + ' — ' + tr('vía Maña Maps', 'via Maña Maps')) + '&url=' + encodeURIComponent(url);
    var redditHref = 'https://www.reddit.com/submit?url=' + encodeURIComponent(url) + '&title=' + encodeURIComponent(title);
    var author = item.authorHandle
      ? '<a class="slug-author" href="/@' + encodeURIComponent(item.authorHandle) + '">@' + escHtml(item.authorHandle) + '</a> · '
      : '';
    var created = item.createdAtMs || (item.createdAt && item.createdAt.toMillis ? item.createdAt.toMillis() : 0);
    return '<div class="slug-meta-line">' + author +
        (item.featureCount || 0) + ' ' + escHtml(tr('elementos', 'features')) + ' · ' + safeDate(created) + '</div>' +
      '<div class="slug-cta">' +
        '<a class="slug-cta-btn" href="/map/" onclick="galleryTrackCta()">' + escHtml(tr('Crea tu mapa gratis', 'Create your map for free')) + '</a>' +
        '<button type="button" class="slug-save-btn" data-map-id="' + escAttr(slug) + '" data-author="' + escAttr(item.authorHandle || '') + '" onclick="gallerySaveSlug(this)">' +
          '<span>' + escHtml(tr('Guardar en mi espacio', 'Save to my space')) + '</span></button>' +
        '<button type="button" class="slug-share-btn" data-url="' + escAttr(url) + '" data-title="' + escAttr(title) + '" onclick="galleryShareSlug(this)">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="15" height="15"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.6" y1="13.5" x2="15.4" y2="17.5"/><line x1="15.4" y1="6.5" x2="8.6" y2="10.5"/></svg>' +
          escHtml(tr('Compartir', 'Share')) + '</button>' +
        '<a class="slug-share-btn" href="' + escAttr(xHref) + '" target="_blank" rel="noopener" onclick="galleryTrackShare(\'x\')" aria-label="' + escAttr(tr('Compartir en X', 'Share on X')) + '">' +
          '<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24h-6.657l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231 5.45-6.231zm-1.161 17.52h1.833L7.084 4.126H5.117L17.083 19.77z"/></svg>' +
          'X</a>' +
        '<a class="slug-share-btn" href="' + escAttr(redditHref) + '" target="_blank" rel="noopener" onclick="galleryTrackShare(\'reddit\')" aria-label="' + escAttr(tr('Compartir en Reddit', 'Share on Reddit')) + '">' +
          'Reddit</a>' +
        '<button type="button" class="slug-share-btn" onclick="manaShareImage(this)" aria-label="' + escAttr(tr('Crear imagen para compartir', 'Create an image to share')) + '">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="15" height="15"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="9" r="1.5"/><path d="M21 16l-4.7-4.7L6 21"/></svg>' +
          escHtml(tr('Imagen', 'Image')) + '</button>' +
        '<button type="button" class="slug-share-btn" onclick="galleryDownloadPdf(this)" aria-label="' + escAttr(tr('Descargar PDF del mapa', 'Download the map as PDF')) + '">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="15" height="15"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><path d="M14 2v6h6"/><path d="M12 18v-6"/><path d="M9 15l3 3 3-3"/></svg>' +
          'PDF</button>' +
      '</div>' +
      '<div class="slug-watermark">' + escHtml(tr('Hecho con', 'Made with')) + ' <strong>Maña Maps</strong> · <a href="/map/" onclick="galleryTrackCta()">' + escHtml(tr('Crea el tuyo gratis', 'Create yours for free')) + '</a></div>';
  }

  window.galleryTrackCta = function() {
    track('cta_click', { target: 'create_map', source: 'gallery_slug' });
  };

  window.galleryTrackShare = function(network) {
    track('share', { network: network, source: 'gallery_slug' });
  };

  function ensureSlugStyles() {
    if (document.getElementById('slug-cta-styles')) return;
    var style = document.createElement('style');
    style.id = 'slug-cta-styles';
    style.textContent =
      '.slug-meta-line{font-size:13px;color:#6b7280;margin:10px 0 0}' +
      '.slug-author{color:#0ea5e9;text-decoration:none;font-weight:600}' +
      '.slug-cta{display:flex;gap:10px;flex-wrap:wrap;margin-top:12px}' +
      '.slug-cta-btn,.slug-save-btn,.slug-share-btn{display:inline-flex;align-items:center;gap:7px;padding:9px 16px;border-radius:10px;font-size:14px;font-weight:700;cursor:pointer;text-decoration:none;border:1px solid transparent;font-family:inherit}' +
      '.slug-cta-btn{background:#0ea5e9;color:#fff}' +
      '.slug-cta-btn:hover{background:#0284c7}' +
      '.slug-save-btn{background:#111214;color:#fff}' +
      '.slug-save-btn:hover{background:#000}' +
      '.slug-save-btn[disabled]{opacity:.7;cursor:default}' +
      '.slug-save-btn.saved{background:#15803d}' +
      '.slug-share-btn{background:transparent;color:#374151;border-color:#d1d5db}' +
      '.slug-share-btn:hover{background:#f3f4f6}' +
      '.slug-watermark{margin-top:10px;font-size:12px;color:#9ca3af}' +
      '.slug-watermark a{color:#0ea5e9;text-decoration:none;font-weight:600}' +
      '.featured-legend-steps.featured-legend-gradient{width:100%;min-width:150px}' +
      '.featured-legend-steps.featured-legend-gradient span{flex:1 1 auto;width:auto}' +
      '.slug-popup{font-family:\'DM Sans\',-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;font-size:12.5px;color:#111214;min-width:140px}' +
      '.slug-popup-title{font-weight:800;font-size:13.5px;margin-bottom:4px}' +
      '.slug-popup-desc{color:#6b7280;font-size:12px;margin-bottom:6px;line-height:1.35}' +
      '.slug-popup-row{display:flex;justify-content:space-between;gap:14px;padding:2px 0}' +
      '.slug-popup-row span{color:#6b7280}' +
      '.slug-popup-row b{font-weight:700;text-align:right}' +
      '.maplibregl-popup-content{border-radius:12px;box-shadow:0 8px 30px rgba(15,23,42,.18);padding:12px 14px}' +
      '@media (prefers-color-scheme: dark){.slug-share-btn{color:#e5e7eb;border-color:#374151}.slug-share-btn:hover{background:#1f2937}.slug-meta-line{color:#9ca3af}.slug-popup{color:#e7edf0}.slug-popup-desc{color:#9ca3af}.maplibregl-popup-content{background:#111827;color:#e7edf0}}';
    document.head.appendChild(style);
  }

  // ═══════════════════════════════════════════════════════════════
  // JSON-LD Dataset for individual map landing pages (?slug=<slug>)
  // ═══════════════════════════════════════════════════════════════

  function computeBBoxFromGeo(geo) {
    if (!geo || !geo.features || !geo.features.length) return null;
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    geo.features.forEach(function(f) {
      var geom = f && f.geometry;
      if (!geom) return;
      _collectAllCoords(geom.coordinates, function(x, y) {
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      });
    });
    return (isFinite(minX) && isFinite(maxX) && isFinite(minY) && isFinite(maxY))
      ? [minX, minY, maxX, maxY]
      : null;
  }

  function _collectAllCoords(coords, cb) {
    if (!coords) return;
    if (typeof coords[0] === 'number') { cb(coords[0], coords[1]); return; }
    coords.forEach(function(c) { _collectAllCoords(c, cb); });
  }

  function injectDatasetJsonLd(item) {
    if (!item) return;
    var slug = item.slug || item.id;
    var title = item.title || item.name || tr('Mapa sin título', 'Untitled map');
    var description = item.description || title;
    var canonicalUrl = 'https://maña.com/gallery/' + encodeURIComponent(slug) + '/';
    var ogImage = 'https://maña.com/og-cards/' + encodeURIComponent(slug) + '.png';

    // spatialCoverage: derive bounding box from mapPreview or GeoJSON
    var bbox = null;
    if (item.mapPreview && item.mapPreview.bbox) {
      bbox = item.mapPreview.bbox;
    } else {
      var geo = getPublishedGeo(item);
      if (geo) bbox = computeBBoxFromGeo(geo);
    }
    var spatialCoverage;
    if (bbox && bbox.length === 4) {
      spatialCoverage = {
        "@type": "Place",
        "geo": {
          "@type": "GeoShape",
          "box": bbox[1] + " " + bbox[0] + " " + bbox[3] + " " + bbox[2]
        }
      };
    } else {
      spatialCoverage = { "@type": "Place", "name": "Mundo" };
    }

    // dateModified: prefer updatedAtMs, fallback to createdAtMs
    var modMs = item.updatedAtMs || (item.updatedAt && item.updatedAt.toMillis ? item.updatedAt.toMillis() : 0)
      || item.createdAtMs || (item.createdAt && item.createdAt.toMillis ? item.createdAt.toMillis() : 0)
      || Date.now();
    var dateModified = new Date(modMs).toISOString().split('T')[0];

    var dataset = {
      "@context": "https://schema.org",
      "@type": "Dataset",
      "name": title,
      "description": description,
      "url": canonicalUrl,
      "spatialCoverage": spatialCoverage,
      "creator": {
        "@type": "Organization",
        "name": "Maña Maps",
        "url": "https://maña.com"
      },
      "dateModified": dateModified
    };

    if (item.dataSource) dataset.source = item.dataSource;
    if (item.dataYear) dataset.temporalCoverage = String(item.dataYear);
    if (Array.isArray(item.tags) && item.tags.length) dataset.keywords = item.tags;

    // Inject <script type="application/ld+json"> with id="ld-dataset"
    var existing = document.getElementById('ld-dataset');
    if (existing) existing.remove();
    var script = document.createElement('script');
    script.type = 'application/ld+json';
    script.id = 'ld-dataset';
    script.textContent = JSON.stringify(dataset);
    document.head.appendChild(script);

    // Update <title>, canonical and meta tags for SEO
    document.title = title + ' — Maña Maps';

    var metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc) metaDesc.setAttribute('content', description.length > 160 ? description.slice(0, 157) + '…' : description);

    var canonical = document.querySelector('link[rel="canonical"]');
    if (canonical) canonical.setAttribute('href', canonicalUrl);

    var ogTitle = document.querySelector('meta[property="og:title"]');
    if (ogTitle) ogTitle.setAttribute('content', title);

    var ogDesc = document.querySelector('meta[property="og:description"]');
    if (ogDesc) ogDesc.setAttribute('content', description.length > 200 ? description.slice(0, 197) + '…' : description);

    var ogUrl = document.querySelector('meta[property="og:url"]');
    if (ogUrl) ogUrl.setAttribute('content', canonicalUrl);

    var twitterTitle = document.querySelector('meta[name="twitter:title"]');
    if (twitterTitle) twitterTitle.setAttribute('content', title);

    var twitterDesc = document.querySelector('meta[name="twitter:description"]');
    if (twitterDesc) twitterDesc.setAttribute('content', description.length > 200 ? description.slice(0, 197) + '…' : description);

    var ogImageEl = document.querySelector('meta[property="og:image"]');
    if (ogImageEl) ogImageEl.setAttribute('content', ogImage);
    var twImageEl = document.querySelector('meta[name="twitter:image"]');
    if (twImageEl) twImageEl.setAttribute('content', ogImage);
  }

  function handleSlugLanding(maps) {
    var params = new URLSearchParams(window.location.search);
    var slug = params.get('slug');
    if (!slug) return;
    var item = maps.find(function(m) { return (m.slug || m.id) === slug; });
    if (item) injectDatasetJsonLd(item);
  }

  // ═══════════════════════════════════════════════════════════════
  // LANDING /gallery/?slug=<id> — mapa MapLibre + leyenda legendKey
  // ═══════════════════════════════════════════════════════════════
  // Solo se renderiza cuando la URL trae ?slug=. Sin slug no hay mapa
  // destacado en la galería (decisión de producto: grid sin destacado).

  var _slugMap = null;

  function parseLegendNumber(raw) {
    if (raw == null) return NaN;
    // Números ya tipados en GeoJSON (3.781 felicidad, 0.972 IDH…): usarlos
    // tal cual. Pasarlos por string los trataría como miles («3.781»→3781).
    if (typeof raw === 'number') return isFinite(raw) ? raw : NaN;
    var s = String(raw);
    var m = s.replace(/[^\d.,\-]/g, '');
    if (m === '') return NaN;
    var num;
    if (m.indexOf(',') !== -1) {
      num = parseFloat(m.replace(/\./g, '').replace(',', '.'));
    } else if (/^\d{1,3}(\.\d{3})+$/.test(m) && !/\.\d{1,2}$/.test(m)) {
      // Miles con punto («4.280 m», «55.000»); 1–2 decimales = decimal.
      num = parseFloat(m.replace(/\./g, ''));
    } else {
      num = parseFloat(m);
    }
    return isFinite(num) ? num : NaN;
  }

  function formatLegendValue(v, fmt) {
    var locale = isEn() ? 'en-US' : 'es-ES';
    function fmtNum(value, decimals) {
      var n = Number(value);
      if (!isFinite(n)) return String(value);
      try {
        return n.toLocaleString(locale, { minimumFractionDigits: 0, maximumFractionDigits: decimals });
      } catch (e) {
        return String(n);
      }
    }
    if (fmt === 'year') return String(Math.round(v));
    if (fmt === 'meters') return fmtNum(Math.round(v), 0) + ' m';
    if (fmt === 'usd') return fmtNum(Math.round(v), 0) + ' $';
    if (fmt === 'percent') return fmtNum(Math.round(v * 10) / 10, 1) + '%';
    return fmtNum(Math.round(v * 100) / 100, 2);
  }

  // Leyenda numérica declarada en el documento Firestore (legendKey).
  // Agrupa por _manaGroupName y pinta rampa claro→oscuro ordenada por el dato.
  // Con muchos colores (rampas continuas, p. ej. 130+ países) las muestras
  // desbordaban el mapa: se colapsan en una única barra de degradado.
  var LEGEND_MAX_SWATCHES = 10;

  function buildLegendForKey(geo, item) {
    var key = item && item.legendKey;
    if (!key) return '';
    var title = (item && item.legendTitle) || key;
    var fmt = (item && item.legendFormat) || 'number';

    // Leyenda categórica (p. ej. estado de un cable): pasos declarados en el
    // documento (label + color) o derivados de las features.
    if (fmt === 'category' || fmt === 'text') {
      var catSteps = [];
      var legend = item && item.legend;
      if (legend && Array.isArray(legend.steps) && legend.steps.length) {
        catSteps = legend.steps.map(function(s) {
          return { label: (s && (s.label || s.v)) || '', c: (s && (s.c || s.color)) || '' };
        });
      } else {
        var seenCat = {};
        (geo.features || []).forEach(function(f) {
          var p = f && f.properties;
          if (!p || !p._manaColor) return;
          var label = p[key];
          if (label == null || label === '') return;
          if (seenCat[label]) return;
          seenCat[label] = 1;
          catSteps.push({ label: String(label), c: p._manaColor });
        });
      }
      catSteps = catSteps.filter(function(s) { return !!s.c; });
      if (!catSteps.length) return '';
      var catItems = catSteps.map(function(s) {
        return '<span class="featured-legend-item"><i style="background:' + s.c + '"></i>' + escHtml(String(s.label)) + '</span>';
      }).join('');
      return '<div class="featured-legend" role="img" aria-label="' + escAttr(tr('Leyenda: ', 'Legend: ') + title) + '">' +
        '<div class="featured-legend-title">' + escHtml(title) + '</div>' +
        '<div class="featured-legend-items">' + catItems + '</div>' +
        '</div>';
    }

    var groups = {};
    (geo.features || []).forEach(function(f) {
      var p = f && f.properties;
      if (!p) return;
      var gname = p._manaGroupName || tr('Datos', 'Data');
      if (!p._manaColor) return;
      var v = parseLegendNumber(p[key]);
      // 0 / no numérico = «sin dato»: fuera de la rampa y del rango.
      // Los negativos son datos reales (p. ej. deflación del mapa de inflación).
      if (!isFinite(v) || v === 0) return;
      if (!groups[gname]) groups[gname] = { colors: {}, min: Infinity, max: -Infinity };
      var b = groups[gname];
      if (!b.colors[p._manaColor]) b.colors[p._manaColor] = { sum: 0, n: 0 };
      b.colors[p._manaColor].sum += v; b.colors[p._manaColor].n++;
      if (v < b.min) b.min = v;
      if (v > b.max) b.max = v;
    });
    var ramp = null;
    Object.keys(groups).forEach(function(gname) {
      var b = groups[gname];
      var steps = Object.keys(b.colors).map(function(c) {
        return { v: b.colors[c].sum / b.colors[c].n, c: c };
      }).sort(function(a, b2) { return a.v - b2.v; });
      if (steps.length >= 3 && !ramp) ramp = { name: gname, steps: steps, min: b.min, max: b.max };
    });
    if (!ramp) return '';
    var steps = ramp.steps;
    var stepsClass = 'featured-legend-steps';
    var stepsHtml;
    if (steps.length > LEGEND_MAX_SWATCHES) {
      stepsClass += ' featured-legend-gradient';
      var gradient = steps.map(function(s) { return s.c; }).join(',');
      stepsHtml = '<span style="background:linear-gradient(90deg,' + gradient + ')"></span>';
    } else {
      stepsHtml = steps.map(function(s) { return '<span style="background:' + s.c + '"></span>'; }).join('');
    }
    var html = '<div class="featured-legend" role="img" aria-label="' + escAttr(tr('Leyenda: ', 'Legend: ') + title) + '">' +
      '<div class="featured-legend-title">' + escHtml(title) + '</div>' +
      '<div class="' + stepsClass + '">' + stepsHtml + '</div>' +
      '<div class="featured-legend-scale"><span>' + escHtml(formatLegendValue(ramp.min, fmt)) + '</span>' +
      '<span>' + escHtml(formatLegendValue(ramp.max, fmt)) + '</span></div>' +
      '</div>';
    return html;
  }

  async function remoteMapById(id) {
    if (!id || typeof firebase === 'undefined') return null;
    try {
      if (!firebase.apps || !firebase.apps.length) { if (!firebaseConfig) return null; firebase.initializeApp(firebaseConfig); }
      const db = firebase.firestore();
      const doc = await db.collection(MAPS_COLLECTION).doc(id).get();
      if (!doc.exists) return null;
      const data = doc.data() || {};
      if (!data.isPublished) return null;
      return { id: doc.id, ...data };
    } catch (e) {
      console.warn('gallery remoteMapById failed:', e);
      return null;
    }
  }

  async function getPublishedGeoAsync(item) {
    if (!item) return null;
    var immediate = getPublishedGeo(item);
    if (immediate) return immediate;
    if (item._geojsonLoaded && item._geojsonLoaded.features) return item._geojsonLoaded;
    if (typeof firebase === 'undefined') return null;
    try {
      if (!firebase.apps || !firebase.apps.length) { if (!firebaseConfig) return null; firebase.initializeApp(firebaseConfig); }
      var db = firebase.firestore();
      // Gallery list items come from a field-masked query without the heavy geo
      // payloads, so fetch the full document on demand (only the featured
      // ?slug= map and the handful of items missing a stored preview need it).
      var fullItem = item;
      if (!fullItem.geojsonChunked || !getPublishedGeo(fullItem)) {
        var fetched = await remoteMapById(item.slug || item.id);
        if (fetched) fullItem = fetched;
      }
      if (fullItem.geojsonChunked && fullItem.geojsonChunked.chunkCount) {
        var chunked = await readChunkedPublishedGeo(db, fullItem);
        if (chunked && chunked.features) {
          item._geojsonLoaded = chunked;
          return chunked;
        }
      }
      var geo = getPublishedGeo(fullItem);
      if (geo) {
        item._geojsonLoaded = geo;
        return geo;
      }
    } catch (e) {
      console.warn('gallery getPublishedGeoAsync failed:', e);
    }
    return null;
  }

  function collectGeoBounds(geo) {
    // Límite sur del encuadre inicial: -60° SOLO cuando el dataset es
    // asimétrico (no llega al Ártico, pero sí al polo Sur). La proyección
    // Mercator estira exponencialmente las latitudes polares: en un contenedor
    // bajo, incluir la Antártida completa (hasta -86°) desplaza el centro del
    // fitBounds a ~-51° y deja todos los desiertos del hemisferio norte fuera
    // del primer vistazo (p. ej. major-deserts-world). Mapas simétricos
    // (±90°, como océanos) conservan el encuadre actual.
    var FIT_SOUTH_LIMIT = -60;
    var FIT_NORTH_FULL = 60; // datos que llegan al Ártico → sin límite sur
    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    function walk(coords) {
      if (!Array.isArray(coords)) return;
      if (coords.length >= 2 && typeof coords[0] === 'number' && typeof coords[1] === 'number') {
        var x = coords[0], y = coords[1];
        if (!isFinite(x) || !isFinite(y)) return;
        if (x < -180) x += 360; else if (x > 180) x -= 360;
        minX = Math.min(minX, x); maxX = Math.max(maxX, x);
        minY = Math.min(minY, Math.max(-86, y)); maxY = Math.max(maxY, Math.min(86, y));
        return;
      }
      coords.forEach(walk);
    }
    (geo.features || []).forEach(function(f) {
      if (f && f.geometry && Array.isArray(f.geometry.coordinates)) walk(f.geometry.coordinates);
    });
    if (!isFinite(minX) || !isFinite(maxX) || !isFinite(minY) || !isFinite(maxY)) return null;
    if (maxY < FIT_NORTH_FULL) minY = Math.max(minY, FIT_SOUTH_LIMIT);
    return [[minX, minY], [maxX, maxY]];
  }

  var MANA_CLUSTER_ICON = 'mana-cluster-blob';
  var MANA_CLUSTER_MIN_POINTS = 120;
  var MANA_CLUSTER_MAX_ZOOM = 12;
  var MANA_CLUSTER_RADIUS = 55;
  var MANA_BLOB_PATH = 'M42.3,-74.7C55.1,-65.8,66.1,-55.2,74.7,-42.4C83.2,-29.7,89.3,-14.8,89.7,0.2C90,15.2,84.6,30.5,74.3,40.2C64,49.8,48.7,54,35.6,62.1C22.4,70.2,11.2,82.3,-0.8,83.6C-12.7,84.9,-25.4,75.4,-36.1,65.9C-46.9,56.4,-55.6,46.8,-61.3,35.8C-66.9,24.8,-69.5,12.4,-72,-1.4C-74.5,-15.3,-76.9,-30.5,-70.9,-41C-64.9,-51.4,-50.6,-57.1,-37.4,-65.8C-24.2,-74.5,-12.1,-86.1,1.3,-88.4C14.7,-90.7,29.5,-83.6,42.3,-74.7Z';

  // Genera la imagen del cluster con la silueta y el color del logo de Maña.
  function ensureManaClusterIcon(map, cb) {
    if (map.hasImage(MANA_CLUSTER_ICON)) { cb(); return; }
    try {
      if (typeof Path2D !== 'function') { cb(new Error('Path2D no disponible')); return; }
      var size = 128;
      var canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      var ctx = canvas.getContext('2d');
      var path = new Path2D(MANA_BLOB_PATH);
      ctx.translate(size / 2, size / 2);
      ctx.scale(size / 200, size / 200);
      ctx.fillStyle = '#30363B';
      ctx.fill(path);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = 'rgba(1,1,1,0.35)';
      ctx.stroke(path);
      if (typeof createImageBitmap === 'function') {
        createImageBitmap(canvas).then(function(image) {
          try {
            if (!map.hasImage(MANA_CLUSTER_ICON)) map.addImage(MANA_CLUSTER_ICON, image);
            cb();
          } catch (e) { cb(e); }
        }).catch(function(e) { cb(e); });
      } else {
        try {
          if (!map.hasImage(MANA_CLUSTER_ICON)) {
            map.addImage(MANA_CLUSTER_ICON, ctx.getImageData(0, 0, size, size));
          }
          cb();
        } catch (e) { cb(e); }
      }
    } catch (e) { cb(e); }
  }

  // Convierte cualquier capa de puntos (Point o MultiPoint) en Features Point
  // para que MapLibre pueda clusterizarlas. No modifica el GeoJSON original.
  function collectPointFeatures(features) {
    var out = [];
    for (var i = 0; i < features.length; i++) {
      var f = features[i];
      var g = f && f.geometry;
      if (!g) continue;
      var props = f.properties || {};
      var info = props._manaPointInfo;
      function pointPropsAt(idx) {
        if (info && info.p && info.m) {
          var d = info.p[idx];
          if (d) {
            var muni = info.m[d[2]] || '';
            var fullDir = (d[1] || '') + (muni ? ', ' + muni : '') + (props.Provincia ? ', ' + props.Provincia : '');
            return {
              _manaName: (props.Operador || '') + (muni ? ' · ' + muni : ''),
              name: (props.Operador || '') + (muni ? ' · ' + muni : ''),
              Operador: props.Operador || '',
              'Código': d[0] || '',
              'Dirección': fullDir,
              Municipio: muni,
              Provincia: props.Provincia || '',
              Tipo: 'Estación de telefonía móvil',
              Description: 'Estación de ' + (props.Operador || '') + ' en ' + muni + ' (' + (props.Provincia || '') + '). Fuente: Infoantenas.'
            };
          }
        }
        return Object.assign({}, props, {
          _manaExploded: true,
          _manaAggregate: props._manaAggregate === true
        });
      }
      if (g.type === 'Point') {
        out.push({ type: 'Feature', properties: pointPropsAt(0), geometry: { type: 'Point', coordinates: g.coordinates } });
      } else if (g.type === 'MultiPoint') {
        for (var j = 0; j < g.coordinates.length; j++) {
          out.push({ type: 'Feature', properties: pointPropsAt(j), geometry: { type: 'Point', coordinates: g.coordinates[j] } });
        }
      }
    }
    return out;
  }

  // Clustering genérico para mapas de puntos. El icono del grupo es el blob
  // del logo de Maña (#30363B) con el contador en blanco.
  function addClusteredPointLayers(map, pointFeatures, colorExpr) {
    var sourceId = 'slug-cluster-data';
    if (!map.getSource(sourceId)) {
      map.addSource(sourceId, {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: pointFeatures },
        cluster: true,
        clusterMaxZoom: MANA_CLUSTER_MAX_ZOOM,
        clusterRadius: MANA_CLUSTER_RADIUS
      });
    }

    function addPointLayerAndInteractions() {
      if (map.getLayer('slug-clusters')) return;
      map.addLayer({
        id: 'slug-clusters', type: 'symbol', source: sourceId,
        filter: ['has', 'point_count'],
        layout: {
          'icon-image': MANA_CLUSTER_ICON,
          'icon-size': ['interpolate', ['linear'], ['get', 'point_count'], 2, 0.22, 10, 0.27, 50, 0.34, 200, 0.42, 1000, 0.52],
          'icon-anchor': 'center',
          'icon-allow-overlap': true,
          'icon-ignore-placement': true
        }
      });
      map.addLayer({
        id: 'slug-cluster-count', type: 'symbol', source: sourceId,
        filter: ['has', 'point_count'],
        layout: {
          'text-field': ['get', 'point_count_abbreviated'],
          'text-font': ['Noto Sans Bold'],
          'text-size': ['interpolate', ['linear'], ['get', 'point_count'], 2, 10, 10, 11, 50, 13, 200, 15, 1000, 17],
          'text-anchor': 'center',
          'text-offset': [0, 0],
          'text-allow-overlap': true,
          'text-ignore-placement': true
        },
        paint: { 'text-color': '#ffffff' }
      });
      map.addLayer({
        id: 'slug-points', type: 'circle', source: sourceId,
        filter: ['!', ['has', 'point_count']],
        paint: {
          'circle-radius': 6,
          'circle-color': colorExpr,
          'circle-stroke-width': 1.5,
          'circle-stroke-color': '#ffffff',
          'circle-opacity': ['coalesce', ['get', '_manaOpacity'], 0.95]
        }
      });
      map.on('click', 'slug-clusters', function(e) {
        var f = e.features && e.features[0];
        if (!f) return;
        map.getSource(sourceId).getClusterExpansionZoom(f.properties.cluster_id, function(err, zoom) {
          if (err) return;
          map.easeTo({ center: f.geometry.coordinates, zoom: zoom });
        });
      });
      map.on('mouseenter', 'slug-clusters', function() { map.getCanvas().style.cursor = 'pointer'; });
      map.on('mouseleave', 'slug-clusters', function() { map.getCanvas().style.cursor = ''; });
      map.on('mouseenter', 'slug-points', function() { map.getCanvas().style.cursor = 'pointer'; });
      map.on('mouseleave', 'slug-points', function() { map.getCanvas().style.cursor = ''; });
    }

    function addFallbackClusters() {
      if (map.getLayer('slug-clusters')) return;
      map.addLayer({
        id: 'slug-clusters', type: 'circle', source: sourceId,
        filter: ['has', 'point_count'],
        paint: {
          'circle-color': '#30363B',
          'circle-radius': ['interpolate', ['linear'], ['get', 'point_count'], 2, 13, 10, 17, 50, 22, 200, 28, 1000, 36],
          'circle-stroke-width': 2,
          'circle-stroke-color': '#ffffff',
          'circle-opacity': 0.92
        }
      });
      map.addLayer({
        id: 'slug-cluster-count', type: 'symbol', source: sourceId,
        filter: ['has', 'point_count'],
        layout: {
          'text-field': ['get', 'point_count_abbreviated'],
          'text-font': ['Noto Sans Bold'],
          'text-size': 12,
          'text-anchor': 'center',
          'text-offset': [0, 0],
          'text-allow-overlap': true,
          'text-ignore-placement': true
        },
        paint: { 'text-color': '#ffffff' }
      });
      map.addLayer({
        id: 'slug-points', type: 'circle', source: sourceId,
        filter: ['!', ['has', 'point_count']],
        paint: {
          'circle-radius': 6,
          'circle-color': colorExpr,
          'circle-stroke-width': 1.5,
          'circle-stroke-color': '#ffffff',
          'circle-opacity': ['coalesce', ['get', '_manaOpacity'], 0.95]
        }
      });
      map.on('click', 'slug-clusters', function(e) {
        var f = e.features && e.features[0];
        if (!f) return;
        map.getSource(sourceId).getClusterExpansionZoom(f.properties.cluster_id, function(err, zoom) {
          if (err) return;
          map.easeTo({ center: f.geometry.coordinates, zoom: zoom });
        });
      });
      map.on('mouseenter', 'slug-clusters', function() { map.getCanvas().style.cursor = 'pointer'; });
      map.on('mouseleave', 'slug-clusters', function() { map.getCanvas().style.cursor = ''; });
      map.on('mouseenter', 'slug-points', function() { map.getCanvas().style.cursor = 'pointer'; });
      map.on('mouseleave', 'slug-points', function() { map.getCanvas().style.cursor = ''; });
    }

    ensureManaClusterIcon(map, function(err) {
      if (err) { addFallbackClusters(); return; }
      addPointLayerAndInteractions();
    });
  }

  function addSlugMapLayers(map, geo) {
    var features = (geo && geo.features) || [];
    var pointFeatures = collectPointFeatures(features);
    var useClusters = pointFeatures.length >= MANA_CLUSTER_MIN_POINTS;

    if (!map.getSource('slug-data')) {
      map.addSource('slug-data', { type: 'geojson', data: geo });
    } else {
      map.getSource('slug-data').setData(geo);
    }
    var colorExpr = ['coalesce', ['get', '_manaColor'], ['get', 'color'], '#0ea5e9'];
    var isPolygon = ['any', ['==', ['geometry-type'], 'Polygon'], ['==', ['geometry-type'], 'MultiPolygon']];
    var isLine = ['any', ['==', ['geometry-type'], 'LineString'], ['==', ['geometry-type'], 'MultiLineString']];
    var isPoint = ['any', ['==', ['geometry-type'], 'Point'], ['==', ['geometry-type'], 'MultiPoint']];

    if (!map.getLayer('slug-fills')) {
      map.addLayer({
        id: 'slug-fills', type: 'fill', source: 'slug-data', filter: isPolygon,
        paint: { 'fill-color': colorExpr, 'fill-opacity': ['coalesce', ['get', '_manaFillOpacity'], 0.16] }
      });
    }
    if (!map.getLayer('slug-fill-outlines')) {
      map.addLayer({
        id: 'slug-fill-outlines', type: 'line', source: 'slug-data', filter: isPolygon,
        layout: { 'line-join': 'round' },
        paint: {
          'line-color': ['coalesce', ['get', '_manaBorderColor'], colorExpr],
          'line-width': ['coalesce', ['get', '_manaWeight'], 1],
          'line-opacity': 0.9
        }
      });
    }
    if (!map.getLayer('slug-lines')) {
      map.addLayer({
        id: 'slug-lines', type: 'line', source: 'slug-data', filter: isLine,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': colorExpr,
          'line-width': ['coalesce', ['get', '_manaWeight'], 1.6],
          'line-opacity': ['coalesce', ['get', '_manaOpacity'], 0.92]
        }
      });
    }

    if (useClusters) {
      addClusteredPointLayers(map, pointFeatures, colorExpr);
    } else if (!map.getLayer('slug-points')) {
      map.addLayer({
        id: 'slug-points', type: 'circle', source: 'slug-data', filter: isPoint,
        paint: {
          'circle-radius': 6,
          'circle-color': colorExpr,
          'circle-stroke-width': 1.5,
          'circle-stroke-color': '#ffffff',
          'circle-opacity': ['coalesce', ['get', '_manaOpacity'], 0.95]
        }
      });
    }

    // Las etiquetas del basemap (países/provincias/ciudades, a menudo
    // bilingües) se pintan sobre el choropleta y "ensucian"/duplican el mapa.
    // Se ocultan todas en la vista destacada; la leyenda aporta la lectura.
    try {
      (map.getStyle().layers || []).forEach(function(l) {
        if (l.type === 'symbol' && l.layout && l.layout['text-field']) {
          try { map.setLayoutProperty(l.id, 'visibility', 'none'); } catch (e) {}
        }
      });
    } catch (e) {}
  }

  // ── Popups de la vista destacada ────────────────────────────────
  var SLUG_FEATURE_LAYERS = ['slug-fills', 'slug-lines', 'slug-points'];

  // MapLibre abre la atribución expandida; en móvil ocupa ~16 % del mapa y
  // tapa la leyenda. Se colapsa al botón ⓘ en pantallas pequeñas.
  function collapseSlugAttribution(map) {
    try {
      if (!window.matchMedia || !window.matchMedia('(max-width: 560px)').matches) return;
      var el = map.getContainer().querySelector('.maplibregl-ctrl-attrib');
      if (!el) return;
      el.classList.remove('maplibregl-compact-show');
      el.removeAttribute('open');
    } catch (e) {}
  }

  var SLUG_POPUP_SKIP = { name: 1, Nombre: 1, Description: 1, _manaName: 1 };

  function buildSlugPopupHtml(props, item) {
    props = props || {};
    // En mapas lang:es la ficha muestra `_manaName`/`País` y traduce el `name`
    // inglés de Natural Earth; el nombre completo va en el título del popup.
    var labelApi = (typeof window !== 'undefined' && window.ManaToponyms) ? window.ManaToponyms : null;
    var labelLang = (item && item.lang) || (typeof LANG !== 'undefined' ? LANG : null);
    var name = (labelApi && typeof labelApi.featureLabel === 'function')
      ? labelApi.featureLabel(props, labelLang, { abbreviate: false })
      : '';
    name = name || props._manaName || props.name || props.Nombre || props['País'] || props['Pais'] ||
      (item && (item.title || item.name)) || tr('Dato', 'Data');
    var html = '<div class="slug-popup"><div class="slug-popup-title">' + escHtml(name) + '</div>';
    if (props.Description) html += '<div class="slug-popup-desc">' + escHtml(props.Description) + '</div>';
    var shown = 0;
    var skipAggregate = props._manaExploded && props._manaAggregate;
    var aggregateKeys = { Antenas: 1, Municipios: 1, Dato: 1 };
    Object.keys(props).forEach(function(k) {
      if (shown >= 8) return;
      if (k.charAt(0) === '_' || SLUG_POPUP_SKIP[k]) return;
      if (skipAggregate && aggregateKeys[k]) return;
      var v = props[k];
      if (v == null || v === '') return;
      html += '<div class="slug-popup-row"><span>' + escHtml(k) + '</span><b>' + escHtml(v) + '</b></div>';
      shown++;
    });
    return html + '</div>';
  }

  function showSlugPopup(map, e, item) {
    // Un clic sobre un cluster expande el grupo; no abre el popup de un punto.
    if (map.getLayer('slug-clusters') && map.queryRenderedFeatures(e.point, { layers: ['slug-clusters'] }).length) return;
    var layers = SLUG_FEATURE_LAYERS.filter(function(l) { return map.getLayer(l); });
    if (!layers.length) return;
    var feats = map.queryRenderedFeatures(e.point, { layers: layers });
    if (!feats || !feats.length) return;
    new maplibregl.Popup({ closeButton: true, maxWidth: '280px', offset: 12 })
      .setLngLat(e.lngLat)
      .setHTML(buildSlugPopupHtml(feats[0].properties, item))
      .addTo(map);
  }

  function wireSlugPopups(map, item) {
    map.on('click', function(e) { showSlugPopup(map, e, item); });
    map.on('mousemove', function(e) {
      if (map.getLayer('slug-clusters') && map.queryRenderedFeatures(e.point, { layers: ['slug-clusters'] }).length) {
        map.getCanvas().style.cursor = 'pointer';
        return;
      }
      var layers = SLUG_FEATURE_LAYERS.filter(function(l) { return map.getLayer(l); });
      if (!layers.length) return;
      var hit = map.queryRenderedFeatures(e.point, { layers: layers });
      map.getCanvas().style.cursor = (hit && hit.length) ? 'pointer' : '';
    });
  }

  // MapLibre is heavy (~270 KB) and only needed for the featured ?slug= map,
  // so it is injected on demand instead of shipping it with every list visit.
  var _maplibrePromise = null;
  function ensureMapLibre() {
    if (window.maplibregl) return Promise.resolve(true);
    if (_maplibrePromise) return _maplibrePromise;
    _maplibrePromise = new Promise(function(resolve) {
      if (!document.getElementById('maplibre-css')) {
        var css = document.createElement('link');
        css.id = 'maplibre-css';
        css.rel = 'stylesheet';
        css.href = 'https://unpkg.com/maplibre-gl@5/dist/maplibre-gl.css';
        document.head.appendChild(css);
      }
      var s = document.createElement('script');
      s.src = 'https://unpkg.com/maplibre-gl@5/dist/maplibre-gl.js';
      s.async = true;
      s.onload = function() { resolve(!!window.maplibregl); };
      s.onerror = function() { _maplibrePromise = null; resolve(false); };
      document.head.appendChild(s);
    });
    return _maplibrePromise;
  }

  async function showSlugMap(item) {
    if (!item) return;
    var wrap = document.getElementById('slug-map-wrap');
    var meta = document.getElementById('slug-map-meta');
    var target = document.getElementById('slug-map');
    var titleEl = document.getElementById('slug-map-title');
    if (!wrap || !target) return;

    ensureSlugStyles();
    countSlugView(item.slug || item.id, item.authorHandle);

    // Bloque «Mapas relacionados»: enlaces HTML rastreables al inicio de la
    // landing para interconectar el SEO de la galería.
    renderRelatedMaps(item, _allMaps);

    var maplibreReady = ensureMapLibre();
    var geo = await getPublishedGeoAsync(item);
    window.__manaShareMap = { item: item, geo: geo };
    if (titleEl) titleEl.textContent = item.title || item.name || tr('Mapa', 'Map');
    wrap.hidden = false;

    if (_slugMap) {
      try { _slugMap.remove(); } catch (e) {}
      _slugMap = null;
    }
    target.innerHTML = '';

    await maplibreReady;
    if (!geo || !geo.features || !geo.features.length || !window.maplibregl) {
      var fallbackSvg = (window.ManaMapPreview && renderThumb) ? renderThumb(item) : '';
      target.innerHTML = '<div class="featured-static">' + fallbackSvg + '</div>';
      if (meta) meta.innerHTML = '<div class="slug-meta-line">' + escHtml(tr('Vista previa estática del mapa.', 'Static map preview.')) + '</div>' + slugCtaHtml(item);
      runSaveIntent();
      return;
    }

    var legendHtml = buildLegendForKey(geo, item);
    if (legendHtml) target.insertAdjacentHTML('beforeend', legendHtml);

    var styleUrl = window.MANA_BASEMAPS
      ? window.MANA_BASEMAPS.getStyleUrl(false)
      : 'https://tiles.openfreemap.org/styles/positron';

    var map = new maplibregl.Map({
      container: target,
      style: styleUrl,
      center: [0, 25],
      zoom: 1.4,
      minZoom: 1,
      maxZoom: 18,
      maxBounds: [[-179.9, -86], [179.9, 86]],
      renderWorldCopies: false,
      attributionControl: { compact: true }
    });
    _slugMap = map;
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    wireSlugPopups(map, item);

    var bounds = collectGeoBounds(geo);
    if (bounds) {
      map.fitBounds(bounds, { padding: { top: 40, bottom: 40, left: 48, right: 48 }, duration: 0, maxZoom: 11 });
    }

    map.on('load', function() { addSlugMapLayers(map, geo); collapseSlugAttribution(map); });
    map.on('error', function(e) {
      if (e && e.error && e.error.status === 404) return;
      console.warn('slug map error:', e && e.error ? e.error.message : e);
    });

    if (meta) meta.innerHTML = slugCtaHtml(item);
    runSaveIntent();
  }

  // ═══════════════════════════════════════════════════════════════
  // MAPAS RELACIONADOS — bloque SEO en landings /gallery/?slug=
  // ═══════════════════════════════════════════════════════════════
  // Enlaces HTML rastreables a 3-4 mapas temáticamente afines, siempre a la
  // landing canónica /gallery/<slug>/ (la URL indexada: sitemap, canonical,
  // JSON-LD y medición de visitas). Una de las plazas se reserva para un mapa
  // con pocas visitas pero afinidad real, la misma palanca de distribución que
  // buildDiscoveryIndex usa en las landings estáticas.
  // Afinidad: tags compartidos con peso IDF + clústeres temáticos
  // + tokens de título/slug. Fallback: mapas más recientes.

  var RELATED_LIMIT = 4;
  // Espejo de DEFAULT_DISCOVERY_MAX_TARGET_VIEWS en scripts/lib/related-maps.js:
  // por debajo de 10 visitas un mapa sigue siendo prácticamente invisible.
  var RELATED_DISCOVERY_MAX_VIEWS = 10;

  // Clústeres temáticos (tokens en minúscula, sin acentos) para emparejar
  // mapas aunque sus tags sean distintos (p. ej. «Océanos» ↔ «Arrecifes»).
  var RELATED_THEME_CLUSTERS = [
    ['volcan', 'geolog', 'pico', 'peak', 'montan', 'desiert', 'desert', 'rio', 'river', 'isla', 'island', 'ocean', 'mare', 'sea', 'arrecife', 'coral', 'incendi', 'wildfire', 'forest', 'hidrograf', 'glaciar', 'volcano'],
    ['co2', 'emision', 'nuclear', 'energia', 'energy', 'electric', 'clima', 'climate', 'forest', 'incendi', 'wildfire', 'medio', 'ambiente', 'environment', 'contamina', 'solar', 'eolica', 'eolico'],
    ['poblacion', 'population', 'fertil', 'esperanza', 'life', 'alfabetiz', 'literacy', 'educacion', 'education', 'felicidad', 'happiness', 'bienestar', 'internet', 'conectiv', 'desarrollo', 'development', 'idh', 'humano', 'salario', 'wage', 'econom', 'salud', 'health', 'empleo', 'pobreza'],
    ['patrimonio', 'unesco', 'biblioteca', 'library', 'cultura', 'culture', 'ciudad', 'city', 'perdid', 'lost', 'ruina', 'ruin', 'arqueolog', 'historia', 'history', 'civiliz', 'museo', 'monumento', 'heritage'],
    ['fibra', 'fiber', 'internet', 'tecnolog', 'technology', 'conectiv', 'infrastructure', 'infraestructura', 'nuclear', 'electric', 'dato', 'data', 'banda', 'red'],
  ];

  var RELATED_GENERIC_TOKENS = /^(mundo|mundial|paises|pais|por|del|de|la|el|los|las|y|en|con|world|country|countries|the|of|and|in|mapa|maps|indice|index|total|principales|mayores|largos|largas|largest|biggest|famosos|activos|peores|worst|publicas|public|per|capita|mundial)$/;

  function normalizeRelToken(str) {
    return String(str || '').toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  function normRelTag(tag) {
    return normalizeRelToken(tag);
  }

  function relatedTokensOf(map) {
    var raw = ((map && (map.title || map.name)) || '') + ' ' +
      ((map && (map.slug || map.id)) || '') + ' ' +
      (map && Array.isArray(map.tags) ? map.tags.join(' ') : '');
    return normalizeRelToken(raw).split(/\s+/).filter(function(w) {
      return w.length >= 3 && !RELATED_GENERIC_TOKENS.test(w);
    });
  }

  function mapThemeIndexes(map) {
    var tokens = relatedTokensOf(map);
    var themes = [];
    RELATED_THEME_CLUSTERS.forEach(function(cluster, idx) {
      for (var i = 0; i < cluster.length; i++) {
        var needle = cluster[i];
        for (var j = 0; j < tokens.length; j++) {
          if (tokens[j].indexOf(needle) >= 0) { themes.push(idx); return; }
        }
      }
    });
    return themes;
  }

  function buildRelTagStats(maps) {
    var freq = {};
    var total = (maps || []).length;
    (maps || []).forEach(function(m) {
      (Array.isArray(m.tags) ? m.tags : []).forEach(function(t) {
        var nt = normRelTag(t);
        if (!nt) return;
        freq[nt] = (freq[nt] || 0) + 1;
      });
    });
    return { freq: freq, total: total || 1 };
  }

  function relTagWeight(stats, tag) {
    var f = stats.freq[tag] || 0;
    if (!f) return 0;
    // IDF: una tag compartida y rara aporta más afinidad que una genérica.
    return Math.log(1 + stats.total / f);
  }

  function mapCreatedMs(m) {
    return (m && m.createdAtMs) || (m && m.createdAt && m.createdAt.toMillis ? m.createdAt.toMillis() : 0);
  }

  function mapViews(m) {
    var views = Number(m && m.views);
    return isFinite(views) && views > 0 ? views : 0;
  }

  // Devuelve 3-4 mapas afines al actual (excluido él mismo). Las primeras
  // plazas van a la mayor afinidad temática y una queda para el mapa con menos
  // visitas que comparta temas: los mapas invisibles reciben enlaces desde una
  // ficha que sí tiene tráfico, sin romper la coherencia del bloque.
  function pickRelatedMaps(current, allMaps, limit) {
    limit = limit || RELATED_LIMIT;
    var currentSlug = current && (current.slug || current.id);
    var others = (allMaps || []).filter(function(m) {
      var s = m && (m.slug || m.id);
      return s && s !== currentSlug;
    });
    if (!others.length) return [];

    var stats = buildRelTagStats((allMaps || []).concat(current ? [current] : []));
    var currentTags = (current && Array.isArray(current.tags) ? current.tags : [])
      .map(normRelTag).filter(Boolean);
    var currentThemes = mapThemeIndexes(current || {});
    var currentTokenSet = {};
    relatedTokensOf(current || {}).forEach(function(t) { currentTokenSet[t] = true; });

    var scored = others.map(function(m) {
      var score = 0;
      (Array.isArray(m.tags) ? m.tags : []).forEach(function(t) {
        var nt = normRelTag(t);
        if (nt && currentTags.indexOf(nt) >= 0) score += relTagWeight(stats, nt);
      });
      mapThemeIndexes(m).forEach(function(th) {
        if (currentThemes.indexOf(th) >= 0) score += 1.5;
      });
      relatedTokensOf(m).forEach(function(t) {
        if (currentTokenSet[t]) score += 0.3;
      });
      return { map: m, score: score, created: mapCreatedMs(m) };
    }).filter(function(x) { return x.score > 0; });

    scored.sort(function(a, b) {
      if (b.score !== a.score) return b.score - a.score;
      return b.created - a.created;
    });

    var seen = {};
    var picked = [];
    function take(map) {
      var key = map && (map.slug || map.id);
      if (!key || seen[key]) return false;
      seen[key] = true;
      picked.push(map);
      return true;
    }

    // 1) Afinidad temática, dejando la última plaza para el descubrimiento.
    var thematicSlots = limit > 1 ? limit - 1 : limit;
    for (var i = 0; i < scored.length && picked.length < thematicSlots; i++) {
      take(scored[i].map);
    }

    // 2) Plaza de descubrimiento: el mapa con menos visitas de entre los
    // afines (ya descartados los elegidos). Si todos los afines tienen tráfico
    // suficiente, la plaza vuelve al orden temático.
    if (picked.length < limit) {
      var discoveryPool = scored.slice().sort(function(a, b) {
        var va = mapViews(a.map);
        var vb = mapViews(b.map);
        if (va !== vb) return va - vb;
        if (b.score !== a.score) return b.score - a.score;
        return b.created - a.created;
      });
      for (var d = 0; d < discoveryPool.length; d++) {
        if (mapViews(discoveryPool[d].map) >= RELATED_DISCOVERY_MAX_VIEWS) break;
        if (take(discoveryPool[d].map)) break;
      }
    }

    // 3) Completar con el resto de afinidades y, si hace falta, con los mapas
    // más recientes aún no elegidos.
    for (var j = 0; j < scored.length && picked.length < limit; j++) {
      take(scored[j].map);
    }
    if (picked.length < limit) {
      var byRecency = others.slice().sort(function(a, b) { return mapCreatedMs(b) - mapCreatedMs(a); });
      for (var k = 0; k < byRecency.length && picked.length < limit; k++) {
        take(byRecency[k]);
      }
    }
    return picked;
  }

  // Renderiza el bloque «Mapas relacionados» con enlaces HTML rastreables.
  function renderRelatedMaps(current, allMaps) {
    var section = document.getElementById('related-maps');
    var list = document.getElementById('related-maps-list');
    if (!section || !list) return;
    if (!current) {
      section.hidden = true;
      list.innerHTML = '';
      return;
    }
    var related = pickRelatedMaps(current, allMaps || _allMaps, RELATED_LIMIT);
    if (!related.length) {
      section.hidden = true;
      list.innerHTML = '';
      return;
    }
    list.innerHTML = related.map(function(m) {
      var slug = m.slug || m.id;
      var title = m.title || m.name || tr('Mapa sin título', 'Untitled map');
      // Landing canónica: es la URL indexada (sitemap, canonical, JSON-LD) y la
      // que mide la visita; /gallery/?slug= es una vista del visor que
      // duplicaba la ficha y repartía el enlazado interno entre dos URLs.
      var href = '/gallery/' + encodeURIComponent(slug) + '/';
      return '<li class="related-map-item">' +
        '<a class="related-map-link" href="' + href + '">' + escHtml(title) + '</a>' +
        '</li>';
    }).join('');
    section.hidden = false;
  }

  // Hook de test/auditoría (no usado por la UI).
  window.ManaGalleryRelated = {
    pickRelatedMaps: pickRelatedMaps,
    renderRelatedMaps: renderRelatedMaps,
    RELATED_LIMIT: RELATED_LIMIT,
    RELATED_DISCOVERY_MAX_VIEWS: RELATED_DISCOVERY_MAX_VIEWS
  };

  // ═══════════════════════════════════════════════════════════════
  // INIT + REALTIME
  // ═══════════════════════════════════════════════════════════════

  function applyMaps(items) {
    _allMaps = items || [];
    _mapsLoaded = true;
    renderCatBar(_allMaps);
    if (!_activeTags.length) renderCards(_allMaps);
    syncJsonLdCount(_allMaps.length);
    var countEl = document.getElementById('map-count');
    if (countEl) countEl.textContent = String(_allMaps.length);
    handleSlugLanding(_allMaps);
    renderSlugLandingMap(_allMaps);
  }

  async function init() {
    if (canUseRest()) {
      try {
        applyMaps(await fetchPublishedListRest());
        return;
      } catch (e) {
        console.warn('gallery REST list failed, falling back to Firebase SDK:', e);
      }
    }
    if (typeof firebase === 'undefined') { applyMaps([]); return; }
    subscribeToPublishedMaps();
  }

  async function renderSlugLandingMap(maps) {
    var params = new URLSearchParams(window.location.search);
    var slug = params.get('slug');
    if (!slug) return;
    var item = (maps || _allMaps || []).find(function(m) { return (m.slug || m.id) === slug; });
    if (!item) {
      item = await remoteMapById(slug);
      if (item) {
        var list = maps || _allMaps;
        if (list) {
          list.unshift(item);
          renderCatBar(list);
          if (!_activeTags.length) renderCards(list);
        }
      }
    }
    if (item) await showSlugMap(item);
    else renderRelatedMaps(null, maps || _allMaps);
  }

  function refreshGalleryLanguage() {
    if (_allMaps && _allMaps.length) {
      renderCatBar(_allMaps);
      applyFilter();
    } else if (_mapsLoaded) {
      // Solo pintar el estado vacío cuando la carga ya terminó; mientras
      // tanto se mantienen los esqueletos iniciales (evita el flash de
      // «Todavía no hay mapas publicados» al entrar por primera vez).
      renderCards([]);
    }

    var featured = window.__manaShareMap;
    if (featured && featured.item) {
      var titleEl = document.getElementById('slug-map-title');
      if (titleEl) titleEl.textContent = featured.item.title || featured.item.name || tr('Mapa', 'Map');
      var meta = document.getElementById('slug-map-meta');
      if (meta) {
        var staticPreview = _slugMap
          ? ''
          : '<div class="slug-meta-line">' + escHtml(tr('Vista previa estática del mapa.', 'Static map preview.')) + '</div>';
        meta.innerHTML = staticPreview + slugCtaHtml(featured.item);
        runSaveIntent();
      }
      renderRelatedMaps(featured.item, _allMaps);
    }

    var countEl = document.getElementById('map-count');
    if (countEl) countEl.textContent = String((_allMaps || []).length);
  }

  document.addEventListener('mana:langchange', function() {
    try { refreshGalleryLanguage(); } catch (e) { console.warn('gallery language refresh failed:', e); }
  });

  init();

  function subscribeToPublishedMaps() {
    if (typeof firebase === 'undefined') { return; }
    try {
      if (!firebase.apps || !firebase.apps.length) {
        if (!firebaseConfig) { applyMaps([]); return; }
        firebase.initializeApp(firebaseConfig);
      }
      const db = firebase.firestore();
      // Single realtime source for the grid: the initial snapshot paints the
      // cards (no separate .get() download) and later snapshots keep it live.
      var query = withListFields(
        db.collection(MAPS_COLLECTION).where('isPublished', '==', true).limit(100)
      );
      query.onSnapshot(function(snap) {
        applyMaps(dedupeSortMaps(snap.docs.map(function(d) { return { id: d.id, ...d.data() }; })));
      }, function(err) {
        console.warn('gallery realtime subscribe failed, falling back to one-shot read:', err);
        remoteMaps().then(applyMaps).catch(function() { applyMaps([]); });
      });
    } catch (e) {
      console.warn('gallery realtime unavailable:', e);
      remoteMaps().then(applyMaps).catch(function() { applyMaps([]); });
    }
  }
})();
