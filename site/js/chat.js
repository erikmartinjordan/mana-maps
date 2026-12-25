// ── chat.js ─ AI-powered chat with function calling + enhanced fallback ──

// ═══════════════════════════════════════════════════════════════
// SETTINGS (persisted in localStorage)
// ═══════════════════════════════════════════════════════════════
const MANA_DEFAULTS = {
  provider: 'openai',
  apiKey: '',
  model: 'gpt-4o-mini',
  endpoint: 'https://api.openai.com/v1/chat/completions',
};

function manaSettings() {
  try {
    const obj = Object.assign({}, MANA_DEFAULTS, JSON.parse(localStorage.getItem('mana_ai_settings') || '{}'));
    if (obj.apiKey) {
      try { obj.apiKey = atob(obj.apiKey); } catch(e) { /* already plain text (legacy) */ }
    }
    return obj;
  } catch { return { ...MANA_DEFAULTS }; }
}

function saveSettings(obj) {
  const toStore = Object.assign({}, obj);
  if (toStore.apiKey) toStore.apiKey = btoa(toStore.apiKey);
  localStorage.setItem('mana_ai_settings', JSON.stringify(toStore));
}

function hasAIKey() {
  return !!manaSettings().apiKey;
}

// ═══════════════════════════════════════════════════════════════
// LOCAL COMMAND PARSER — intercepts style/tool/UI commands
// before any AI call or Nominatim geocoding (zero network calls)
// ═══════════════════════════════════════════════════════════════

// Style commands must be anchored to the whole sentence or to an explicit
// form («color rojo», «pon la vista satélite», «cambia a satélite»). Matching
// anywhere would hijack creation intents such as «añade un punto rojo en
// Madrid» or «añade un punto en Tokio y pon el globo 3d».
const LOCAL_COLOR_CANON = {
  rojo: 'rojo', red: 'rojo',
  azul: 'azul', blue: 'azul',
  verde: 'verde', green: 'verde',
  amarillo: 'amarillo', yellow: 'amarillo', dorado: 'amarillo', gold: 'amarillo',
  rosa: 'rosa', pink: 'rosa',
  'púrpura': 'púrpura', purpura: 'púrpura', morado: 'púrpura', violeta: 'púrpura', violet: 'púrpura', purple: 'púrpura',
  'índigo': 'índigo', indigo: 'índigo',
  naranja: 'naranja', orange: 'naranja',
  gris: 'gris', pizarra: 'gris', slate: 'gris', gray: 'gris', grey: 'gris',
  negro: 'negro', oscuro: 'negro', black: 'negro', dark: 'negro',
};
const LOCAL_COLOR_HEX = {
  rojo: '#ef4444',
  azul: '#0ea5e9',
  verde: '#10b981',
  amarillo: '#f59e0b',
  rosa: '#ec4899',
  'púrpura': '#8b5cf6',
  'índigo': '#6366f1',
  naranja: '#f97316',
  gris: '#64748b',
  negro: '#30363b',
};
const LOCAL_COLOR_EN = {
  rojo: 'red', azul: 'blue', verde: 'green', amarillo: 'yellow', rosa: 'pink',
  'púrpura': 'purple', 'índigo': 'indigo', naranja: 'orange', gris: 'grey', negro: 'black',
};

function localColorInfo(token) {
  const raw = String(token || '').trim();
  if (!raw) return null;
  if (/^#[0-9a-f]{3}$/i.test(raw) || /^#[0-9a-f]{6}$/i.test(raw)) {
    return { hex: raw, name: raw, en: raw, token: raw };
  }
  const canon = LOCAL_COLOR_CANON[raw.toLowerCase()];
  if (!canon) return null;
  return { hex: LOCAL_COLOR_HEX[canon], name: canon, en: LOCAL_COLOR_EN[canon], token: raw };
}

function matchLocalColorCommand(cl) {
  const token = '(#[0-9a-f]{3,8}|[a-záéíóúüñ]+)';
  const patterns = [
    new RegExp('^(?:color|colour?)\\s+(?:a\\s+|de\\s+)?' + token + '$'),
    new RegExp('^(?:cambia|cambiar|pon|poner|set|pinta|pintar)\\s+(?:el\\s+)?color(?:\\s+(?:a|de|to))?\\s+' + token + '$'),
    new RegExp('^' + token + '\\s+colour?$'),
  ];
  for (const rx of patterns) {
    const m = cl.match(rx);
    if (m) {
      const info = localColorInfo(m[1]);
      if (info) return info;
    }
  }
  return null;
}

function matchMarkerCommand(cl) {
  let s = String(cl || '').toLowerCase().trim().replace(/[.!?]+$/, '').trim();
  s = s.replace(/^(?:por favor\s+)?(?:pon(?:er)?|cambia(?:r)?|usa(?:r)?|selecciona(?:r)?|set)\s+/, '');
  s = s.replace(/^(?:el\s+|la\s+|un\s+|una\s+)?/, '');
  const m = s.match(/^(?:marcador|marker|icono|icon)\s+(?:a\s+|de\s+|to\s+|tipo\s+)?(pin|chincheta|circle|c[ií]rculo|square|cuadrado|star|estrella)$/);
  if (!m) return null;
  const tok = m[1];
  if (tok === 'pin' || tok === 'chincheta') return 'pin';
  if (tok === 'circle' || tok === 'círculo' || tok === 'circulo') return 'circle';
  if (tok === 'square' || tok === 'cuadrado') return 'square';
  return 'star';
}

function matchViewCommand(cl) {
  let s = String(cl || '').toLowerCase().trim().replace(/[.!?]+$/, '').trim();
  if (!s) return null;
  s = s.replace(/^(?:por favor[, ]+)?/, '');
  s = s.replace(/^(?:pon(?:er)?|cambia(?:r)?|pasa(?:r)?|activa(?:r)?|muestra|set|switch|show)\s+/, '');
  s = s.replace(/^(?:a\s+la\s+|a\s+|al\s+|la\s+|el\s+|to\s+|the\s+)/, '');
  s = s.replace(/^(?:vista|view)\s+/, '');
  s = s.replace(/^(?:de|del)\s+/, '');
  s = s.replace(/^(?:modo|mode)\s+/, '');
  if (/^(?:sat[eé]lite|satellite)$/.test(s)) return 'satellite';
  if (/^(?:globo(?:\s*3d)?|3d(?:\s+globe)?|globe(?:\s*3d)?|esfera|tierra|planet)$/.test(s)) return 'globe';
  if (/^(?:mapa|map|mapa base|callejero|carto)$/.test(s)) return 'map';
  return null;
}

const LOCAL_COLOR_TOKEN = '(#[0-9a-f]{3,8}|rojo|red|azul|blue|verde|green|amarillo|yellow|dorado|gold|rosa|pink|p[uú]rpura|purpura|morado|violeta|violet|purple|[íi]ndigo|indigo|naranja|orange|gris|pizarra|slate|gray|grey|negro|oscuro|black|dark)';

// Pull an optional colour out of a creation phrase («un punto rojo»,
// «una línea de color azul», «a red point») and return the phrase without it
// so the remaining text still resolves to the right place/route.
function extractColorFromText(text) {
  const src = String(text || '');
  let m = src.match(new RegExp('(?:,\\s*)?(?:de\\s+color|con\\s+color|en\\s+color|de\\s+tono)\\s+' + LOCAL_COLOR_TOKEN + '\\b', 'i'));
  if (m && localColorInfo(m[1])) {
    return {
      color: localColorInfo(m[1]).hex,
      name: localColorInfo(m[1]).name,
      cleaned: src.replace(m[0], '').replace(/\s{2,}/g, ' ').replace(/\s+([,.;])/g, '$1').trim(),
    };
  }
  m = src.match(new RegExp('\\b(punto|puntos|marcador|marcadores|l[ií]nea|linea|line|lines|area|área|zona|pol[ií]gono|poligono|polygon|point|points|marker|markers)\\s+(?:(?:de\\s+)?color\\s+)?' + LOCAL_COLOR_TOKEN + '\\b', 'i'));
  if (m && localColorInfo(m[2])) {
    return {
      color: localColorInfo(m[2]).hex,
      name: localColorInfo(m[2]).name,
      cleaned: src.replace(m[0], m[1]).replace(/\s{2,}/g, ' ').trim(),
    };
  }
  m = src.match(new RegExp('(^|\\s)' + LOCAL_COLOR_TOKEN + '\\s+(point|points|marker|markers|line|lines|area|zone|polygon|polygons)\\b', 'i'));
  if (m && localColorInfo(m[2])) {
    return {
      color: localColorInfo(m[2]).hex,
      name: localColorInfo(m[2]).name,
      cleaned: src.replace(m[0], m[1] + m[3]).replace(/\s{2,}/g, ' ').trim(),
    };
  }
  return { color: null, cleaned: src, name: null };
}

// AI-11: coordenadas «lat, lng», nombre «llamado X / named X» y edición de
// features existentes por su nombre (sin geocodificar).
function _aiCleanQuoted(value) {
  let v = String(value == null ? '' : value).trim();
  v = v.replace(/^["'`«“”]+/, '').replace(/["'`»“”]+$/, '').trim();
  v = v.replace(/[.!?]+$/, '').trim();
  return v;
}

function _aiCleanFeatureNameRef(value) {
  let v = _aiCleanQuoted(value);
  v = v.replace(/^(?:el|la|los|las|the)\s+(?:punto|puntos|marcador|marcadores|l[ií]nea|l[ií]neas|pol[ií]gono|pol[ií]gonos|feature|features|elemento|elementos|element)\s+/i, '');
  v = v.replace(/^(?:punto|marcador|l[ií]nea|pol[ií]gono|elemento)\s+/i, '');
  return v.trim();
}

function _aiParseCoordinates(text) {
  const src = String(text == null ? '' : text);
  function pair(latRaw, latSide, lngRaw, lngSide) {
    let lat = Number(latRaw);
    let lng = Number(lngRaw);
    if (!isFinite(lat) || !isFinite(lng)) return null;
    if (latSide) lat = Math.abs(lat) * (latSide.toLowerCase() === 's' ? -1 : 1);
    if (lngSide) lng = Math.abs(lng) * (lngSide.toLowerCase() === 'w' ? -1 : 1);
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
    return { lat: lat, lng: lng };
  }
  let m = src.match(/(-?\d{1,3}(?:\.\d+)?)\s*°?\s*([NSns])?\s*[,;]\s*(-?\d{1,3}(?:\.\d+)?)\s*°?\s*([EWew])?/);
  if (m) {
    const res = pair(m[1], m[2], m[3], m[4]);
    if (res) return res;
  }
  m = src.match(/(?:lat(?:itud)?\s*[:=]?\s*)?(-?\d{1,3}(?:\.\d+)?)\s*°?\s*([NSns])?\s+(?:lon(?:g(?:itud)?)?\s*[:=]?\s*)?(-?\d{1,3}(?:\.\d+)?)\s*°?\s*([EWew])?/i);
  if (m) {
    const res = pair(m[1], m[2], m[3], m[4]);
    if (res) return res;
  }
  return null;
}

function _aiFormatCoordinateLabel(lat, lng) {
  function fmt(n) {
    const s = Number(n).toFixed(5).replace(/0+$/, '').replace(/\.$/, '');
    return s === '-0' ? '0' : s;
  }
  return fmt(lat) + ', ' + fmt(lng);
}

function _aiExtractNamePhrase(text) {
  const src = String(text == null ? '' : text);
  const m = src.match(/(?:^|\s)(?:llamad[oa](?:\s+como)?|denominad[oa]|de\s+nombre|con\s+nombre|named|called|with\s+name)\s+([\s\S]+)$/i);
  if (!m) return { name: null, cleaned: src };
  const before = src.slice(0, m.index).replace(/[,;]?\s*$/, '').trim();
  let tail = m[1].trim();
  let extra = '';
  const conn = tail.match(/^(.+?)\s+(?:en|in|at|on|sobre)\s+(.+)$/i);
  if (conn) { tail = conn[1]; extra = conn[2]; }
  const name = _aiCleanQuoted(tail);
  let cleaned = before;
  if (extra) cleaned = (before ? before + ' ' : '') + 'en ' + extra.trim();
  return { name: name || null, cleaned: cleaned.trim() };
}

function _aiMatchCoordinatePointCommand(raw) {
  const text = String(raw == null ? '' : raw).trim();
  if (!text) return null;
  const nameInfo = _aiExtractNamePhrase(text);
  const colorReq = extractColorFromText(nameInfo.cleaned);
  const coords = _aiParseCoordinates(colorReq.cleaned);
  if (!coords) return null;
  const lower = colorReq.cleaned.toLowerCase();
  const editVerb = /\b(?:mueve|mover|move|renombra|renombrar|rename|borra|borrar|delete|elimina|eliminar|remove|quita|pinta|pintar|colorea|color|reestiliza|estiliza|style|restyle)\b/i.test(lower);
  if (editVerb) return null;
  const otherGeom = /\b(?:[aá]rea|area|zona|pol[ií]gono|polygon|l[ií]nea|linea|line|ruta|route|c[ií]rculo|circle|radio|radius|tri[aá]ngulo|triangulo)\b/i.test(lower);
  if (otherGeom) return null;
  const creationWords = /\b(?:punto|puntos|point|points|marcador|marcadores|marker|markers|pin|ubicaci[oó]n|location|coordenadas?|coordinates?)\b/i.test(lower);
  const createVerb = /\b(?:pon(?:er)?|a[ñn]ade?(?:r)?|agrega(?:r)?|dibuja(?:r)?|marca(?:r)?|crea(?:r)?|add|put|place|create|mark|set)\b/i.test(lower);
  if (!creationWords && !createVerb) return null;
  return { lat: coords.lat, lng: coords.lng, name: nameInfo.name, color: colorReq.color };
}

function _aiMatchFeatureStyleCommand(text) {
  const tok = LOCAL_COLOR_TOKEN;
  const patterns = [
    new RegExp('^(?:por favor\\s+|please\\s+)?(?:pinta(?:r)?|colorea(?:r)?|reestiliza(?:r)?|estiliza(?:r)?|paint|recolor(?:ize)?|restyle|style)\\s+(.+?)\\s+(?:de|en|con|a|to|in)\\s+(?:color\\s+)?' + tok + '$', 'i'),
    new RegExp('^(?:por favor\\s+|please\\s+)?(?:cambia(?:r)?|change|pon(?:er)?|set)\\s+(?:el\\s+|the\\s+)?color\\s+(?:de|of)\\s+(.+?)\\s+(?:a|to)\\s+(?:color\\s+)?' + tok + '$', 'i'),
    new RegExp('^(?:por favor\\s+|please\\s+)?(?:cambia(?:r)?|pon(?:er)?|change|set)\\s+(.+?)\\s+(?:de\\s+)?(?:color|colour)\\s+' + tok + '$', 'i'),
    new RegExp('^(?:por favor\\s+|please\\s+)?(?:pinta(?:r)?|colorea(?:r)?|reestiliza(?:r)?|estiliza(?:r)?|paint|recolor(?:ize)?|restyle|style|color|colour)\\s+(.+?)\\s+' + tok + '$', 'i'),
  ];
  for (const rx of patterns) {
    const m = String(text || '').match(rx);
    if (!m) continue;
    const info = localColorInfo(m[2]);
    const name = _aiCleanFeatureNameRef(m[1]);
    if (info && name) return { type: 'style', name: name, color: info.hex, colorName: info.name };
  }
  return null;
}

function _aiMatchFeatureEditCommand(raw) {
  const text = String(raw == null ? '' : raw).trim();
  if (!text) return null;

  const style = _aiMatchFeatureStyleCommand(text);
  if (style) return style;

  let m = text.match(/^(?:por favor\s+|please\s+)?renombra(?:r)?\s+(.+?)\s+(?:a|as|to)\s+(.+)$/i);
  if (!m) m = text.match(/^(?:por favor\s+|please\s+)?(?:cambia(?:r)?|pon(?:er)?|ponle|dale)\s+(?:el\s+)?nombre\s+(?:de\s+)?(.+?)\s+(?:a|to)\s+(.+)$/i);
  if (!m) m = text.match(/^(?:por favor\s+|please\s+)?(?:cambia(?:r)?|change)\s+(?:el\s+|the\s+)?name\s+(?:de\s+|of\s+)?(.+?)\s+(?:a|to)\s+(.+)$/i);
  if (!m) m = text.match(/^(?:por favor\s+|please\s+)?rename\s+(.+?)\s+to\s+(.+)$/i);
  if (m) {
    const name = _aiCleanFeatureNameRef(m[1]);
    const newName = _aiCleanQuoted(m[2]);
    if (name && newName) return { type: 'rename', name: name, new_name: newName };
  }

  m = text.match(/^(?:por favor\s+|please\s+)?(?:mueve|mover|desplaza(?:r)?|traslada(?:r)?|move)\s+(.+?)\s+(?:a|hasta|to)\s+(.+)$/i);
  if (m) {
    const name = _aiCleanFeatureNameRef(m[1]);
    const dest = m[2].trim();
    if (name && dest) {
      const coords = _aiParseCoordinates(dest);
      if (coords) return { type: 'move', name: name, lat: coords.lat, lng: coords.lng };
      return { type: 'move', name: name, place: _aiCleanQuoted(dest) };
    }
  }

  m = text.match(/^(?:por favor\s+|please\s+)?(?:borra(?:r)?|elimina(?:r)?|quita(?:r)?|suprime|suprimir|delete|remove|erase)\s+(.+)$/i);
  if (m) {
    const rawName = m[1].trim();
    if (/^(?:(?:todo|todos|todas)(?:\s+(?:el\s+mapa|los\s+(?:puntos|elementos|features)))?|el\s+mapa|todo\s+el\s+mapa|el\s+mapa\s+entero|all|everything|the\s+map|the\s+whole\s+map|all\s+(?:the\s+)?(?:points|elements|features))\b/i.test(rawName)) return null;
    const name = _aiCleanFeatureNameRef(rawName);
    if (name) return { type: 'delete', name: name };
  }

  return null;
}

function _aiResolveLocalFeatureCommand(raw) {
  const text = String(raw == null ? '' : raw).trim();
  if (!text) return null;
  const pointCmd = _aiMatchCoordinatePointCommand(text);
  if (pointCmd) return toolActions.add_point(pointCmd);
  const edit = _aiMatchFeatureEditCommand(text);
  if (!edit) return null;
  if (edit.type === 'delete') return toolActions.delete_feature({ name: edit.name });
  if (edit.type === 'rename') return toolActions.rename_feature({ name: edit.name, new_name: edit.new_name });
  if (edit.type === 'move') return toolActions.move_feature(edit);
  if (edit.type === 'style') return toolActions.style_feature({ name: edit.name, color: edit.color });
  return null;
}

// AI-11: utilidades para localizar y editar capas existentes por su `_manaName`.
function _aiNormalizeFeatureName(value) {
  return String(value == null ? '' : value)
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

function _aiCollectFeatureLayers() {
  const out = [];
  function add(layer) {
    if (!layer || out.indexOf(layer) !== -1) return;
    out.push(layer);
  }
  try {
    if (typeof drawnItems !== 'undefined' && drawnItems && typeof drawnItems.eachLayer === 'function') {
      drawnItems.eachLayer(add);
    }
  } catch (e) {}
  try {
    if (typeof _manaGroupMeta !== 'undefined' && _manaGroupMeta) {
      Object.keys(_manaGroupMeta).forEach(function (gid) {
        const meta = _manaGroupMeta[gid];
        if (meta && Array.isArray(meta.allLayers)) meta.allLayers.forEach(add);
      });
    }
  } catch (e) {}
  return out;
}

function _aiLayerFeatureName(layer) {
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

function _aiFindFeatureLayersByName(name) {
  const wanted = _aiNormalizeFeatureName(name);
  if (!wanted) return [];
  return _aiCollectFeatureLayers().filter(function (layer) {
    return _aiNormalizeFeatureName(_aiLayerFeatureName(layer)) === wanted;
  });
}

function _aiDeleteFeatureLayer(layer) {
  if (typeof manaDeleteFeatureLayer === 'function') return manaDeleteFeatureLayer(layer);
  if (!layer) return false;
  const gid = layer._manaGroupId;
  try {
    if (typeof drawnItems !== 'undefined' && drawnItems) {
      if (typeof drawnItems.removeLayer === 'function') drawnItems.removeLayer(layer);
      else if (Array.isArray(drawnItems.layers)) drawnItems.layers = drawnItems.layers.filter(function (l) { return l !== layer; });
    }
  } catch (e) {}
  try {
    if (gid != null && typeof _manaGroupMeta !== 'undefined' && _manaGroupMeta[gid]) {
      const meta = _manaGroupMeta[gid];
      if (Array.isArray(meta.allLayers)) meta.allLayers = meta.allLayers.filter(function (l) { return l !== layer; });
      if (meta.hiddenLayers && typeof meta.hiddenLayers.delete === 'function') meta.hiddenLayers.delete(layer);
      if (typeof refreshLabelsForLayer === 'function') refreshLabelsForLayer(gid);
    }
  } catch (e) {}
  return true;
}

function _aiRenameFeatureLayer(layer, newName) {
  if (typeof manaRenameFeatureLayer === 'function') return manaRenameFeatureLayer(layer, newName);
  if (!layer) return false;
  layer._manaName = newName;
  const html = '<strong>' + escapeHtml(newName) + '</strong>';
  if (typeof layer.setPopupContent === 'function' && typeof layer.getPopup === 'function' && layer.getPopup()) {
    layer.setPopupContent(html);
  } else if ('popupContent' in layer) {
    layer.popupContent = html;
  }
  if (layer._manaGroupId != null && typeof refreshLabelsForLayer === 'function') refreshLabelsForLayer(layer._manaGroupId);
  return true;
}

function _aiMoveFeatureLayer(layer, lat, lng) {
  if (typeof manaMoveFeatureLayer === 'function') return manaMoveFeatureLayer(layer, lat, lng);
  if (!layer) return false;
  if (typeof layer.setLatLng === 'function') {
    layer.setLatLng([lat, lng]);
    return true;
  }
  if (Array.isArray(layer.latlng)) {
    layer.latlng = [lat, lng];
    return true;
  }
  if (layer.latlng && typeof layer.latlng === 'object') {
    layer.latlng = { lat: lat, lng: lng };
    return true;
  }
  if (Array.isArray(layer.coords) && layer.coords.length) {
    function first(arr) {
      for (let i = 0; i < arr.length; i++) {
        if (Array.isArray(arr[i]) && typeof arr[i][0] === 'number') return arr[i];
        if (Array.isArray(arr[i])) { const f = first(arr[i]); if (f) return f; }
      }
      return null;
    }
    const ref = first(layer.coords);
    if (!ref) return false;
    const dLat = lat - ref[0], dLng = lng - ref[1];
    function shift(arr) {
      return arr.map(function (item) {
        if (Array.isArray(item) && typeof item[0] === 'number') return [item[0] + dLat, item[1] + dLng];
        if (Array.isArray(item)) return shift(item);
        return item;
      });
    }
    layer.coords = shift(layer.coords);
    if (layer.opts && layer.opts.coords) layer.opts.coords = layer.coords;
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
    function shiftLL(item) {
      if (Array.isArray(item)) return item.map(shiftLL);
      if (item && typeof item.lat === 'number' && typeof item.lng === 'number') {
        return (typeof L !== 'undefined' && L.latLng) ? L.latLng(item.lat + dLat, item.lng + dLng) : { lat: item.lat + dLat, lng: item.lng + dLng };
      }
      return item;
    }
    layer.setLatLngs(shiftLL(latlngs));
    return true;
  }
  return false;
}

function _aiRestyleFeatureLayer(layer, style) {
  if (typeof manaStyleFeatureLayer === 'function') return manaStyleFeatureLayer(layer, style);
  if (!layer || !style) return false;
  const isMarker = !!(typeof L !== 'undefined' && L.Marker && layer instanceof L.Marker);
  const isPolygon = !!(typeof L !== 'undefined' && L.Polygon && layer instanceof L.Polygon);
  if (isMarker) {
    if (style.color) layer._manaColor = style.color;
    if (style.marker_type) layer._manaMarkerType = style.marker_type;
    if ((style.color || style.marker_type) && typeof layer.setIcon === 'function' && typeof makeMarkerIcon === 'function') {
      layer.setIcon(makeMarkerIcon(layer._manaColor || drawColor, layer._manaMarkerType || markerType));
    }
    if (typeof style.opacity === 'number' && typeof layer.setOpacity === 'function') layer.setOpacity(style.opacity);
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

function _aiStyleColor(value) {
  if (value == null || value === '') return null;
  const raw = String(value).trim();
  if (isSafeHexColor(raw)) return raw;
  const info = localColorInfo(raw);
  if (info) return info.hex;
  const key = raw.toLowerCase();
  if (COLOR_MAP[key]) return COLOR_MAP[key];
  return null;
}

function _aiNormalizeMarkerTypeArg(value) {
  const key = String(value == null ? '' : value).toLowerCase();
  if (key.includes('círc') || key.includes('circ')) return 'circle';
  if (key.includes('cuad') || key.includes('square')) return 'square';
  if (key.includes('estre') || key.includes('star')) return 'star';
  if (key.includes('pin') || key.includes('chincheta')) return 'pin';
  return null;
}

// AI-08: resumen visible y objetivo de cada acción ejecutada por el chat.
function _aiChip(label, tone) {
  return { label: String(label == null ? '' : label), tone: tone || 'ok' };
}

function _aiToolLabel(tool) {
  const key = String(tool || '').toLowerCase();
  if (key === 'point' || key === 'punto') return t('geom_point');
  if (key === 'line' || key === 'línea' || key === 'linea') return t('draw_line_label');
  if (key === 'polygon' || key === 'polígono' || key === 'poligono') return t('draw_polygon_label');
  if (key === 'ruler' || key === 'regla' || key === 'medir') return t('tool_ruler_label');
  return String(tool || '');
}

function _aiMarkerLabel(type) {
  const key = 'marker_' + String(type || 'pin');
  const label = t(key);
  return label === key ? String(type || '') : label;
}

function _aiFormatDuration(minutes) {
  const m = Math.max(0, Math.round(Number(minutes) || 0));
  const h = Math.floor(m / 60);
  const rest = m % 60;
  if (h && rest) return h + ' h ' + rest + ' min';
  if (h) return h + ' h';
  return rest + ' min';
}

function splitCommandClauses(raw) {
  return String(raw || '').split(/\s+(?:y|and)\s+|;\s*|,\s*(?!-?\d)/i).map(s => s.trim()).filter(Boolean);
}

// AI-10: detecta datos pegados (CSV con lat/lng, GeoJSON, URL) o un comando de
// importación explícito para resolverlos en local, sin clave API ni geocoder.
function _aiDetectImportInput(raw) {
  const text = String(raw == null ? '' : raw).trim();
  if (!text) return null;

  // Un GeoJSON pegado (aunque esté mal formado) debe explicar el error en vez
  // de acabar geocodificado como si fuera un nombre de lugar.
  if (/^[\[{]/.test(text)) return { data: text };

  // URL sola
  if (/^https?:\/\/\S+$/i.test(text)) return { data: text };
  if (/^[a-z][a-z0-9+.-]*:\/\/\S+$/i.test(text)) return { data: text };

  // Formato explícito: «csv: …», «geojson: …», «datos: …»
  const directFmt = text.match(/^(csv|tsv|geojson|json|datos|tabla)\s*:\s*([\s\S]+)$/i);
  if (directFmt) {
    const kind = directFmt[1].toLowerCase();
    const format = (kind === 'csv' || kind === 'tsv' || kind === 'tabla') ? 'csv'
      : (kind === 'geojson' || kind === 'json') ? 'geojson' : undefined;
    return { data: directFmt[2].trim(), format: format };
  }

  const importVerb = /^(?:por favor\s+)?(?:pega(?:me)?|peg(?:a|ar)|importa(?:r)?|carga(?:r)?|convierte(?:r)?|añade|agrega|abre|lee|paste|import|load|open|fetch|turn)\b/i;

  // Verbo de importación + URL (sin confundirlo con «añade un punto en …»)
  const urlMatch = text.match(/https?:\/\/[^\s"'<>]+/i);
  if (urlMatch && importVerb.test(text)) {
    const creationWord = /\b(?:punto|puntos|point|points|marcador|markers?|ruta|route|l[ií]nea|line|pol[ií]gono|polygon|[aá]rea|area)\b/i.test(text);
    const dataWord = /\b(?:csv|geojson|json|datos|dato|url|enlace|archivo|file|tabla)\b/i.test(text);
    if (!creationWord || dataWord) {
      return { data: urlMatch[0].replace(/[),.;]+$/, '') };
    }
  }

  // «pega estos datos: …» / «importa csv: …»
  const colonPayload = text.match(/^(?:por favor\s+)?(?:pega(?:me)?|peg(?:a|ar)|importa(?:r)?|carga(?:r)?|convierte(?:r)?|paste|import|load|turn)\b[^\n:]{0,60}:\s*([\s\S]+)$/i);
  if (colonPayload) {
    const prefix = text.slice(0, text.indexOf(':')).toLowerCase();
    const format = /\bcsv\b|\btsv\b|\btabla\b/.test(prefix) ? 'csv'
      : /\bgeojson\b|\bjson\b/.test(prefix) ? 'geojson' : undefined;
    return { data: colonPayload[1].trim(), format: format };
  }

  // «Pega estos datos\nnombre,lat,lng…»
  const firstBreak = text.indexOf('\n');
  if (firstBreak > 0) {
    const first = text.slice(0, firstBreak).trim();
    const rest = text.slice(firstBreak + 1).trim();
    if (rest && importVerb.test(first)) {
      const format = /\bcsv\b|\btsv\b|\btabla\b/i.test(first) ? 'csv'
        : /\bgeojson\b|\bjson\b/i.test(first) ? 'geojson' : undefined;
      return { data: rest, format: format };
    }
  }

  // Tabla CSV o GeoJSON pegados directamente
  if (typeof looksLikeImportData === 'function' && looksLikeImportData(text)) {
    return { data: text };
  }
  return null;
}

// «añade un punto en Tokio y pon el globo 3d» → view clause «pon el globo 3d»
// is pulled out so the creation clause still runs as an intent.
function extractViewClauses(raw) {
  const clauses = splitCommandClauses(raw);
  if (clauses.length < 2) return { type: null, rest: raw };
  let type = null;
  const rest = [];
  for (const clause of clauses) {
    const view = matchViewCommand(clause);
    if (view) type = view;
    else rest.push(clause);
  }
  if (!type) return { type: null, rest: raw };
  return { type, rest: rest.join(' y ') };
}

function parseLocalCommand(text) {
  const c = text.trim();
  const cl = c.toLowerCase();

  // ── PEGAR DATOS (CSV/GeoJSON/URL): local, sin clave API ni geocoder ──
  const importReq = _aiDetectImportInput(c);
  if (importReq) return toolActions.import_data(importReq);

  // ── COLOR COMMANDS ──
  const localColor = matchLocalColorCommand(cl);
  if (localColor) {
    const swatch = document.querySelector('[data-color="' + localColor.hex + '"]');
    if (swatch) setDrawColor(localColor.hex, swatch);
    else { drawColor = localColor.hex; document.querySelectorAll('.color-swatch').forEach(s => s.classList.toggle('active', s.dataset.color === localColor.hex)); }
    const displayName = LANG === 'en' ? localColor.en : localColor.name;
    return { ok: true, msg: t('local_color_changed') + ' ' + displayName + '.', chips: [_aiChip(t('chip_color', { color: displayName }))] };
  }

  // ── MARKER TYPE COMMANDS ──
  const markerTypeCmd = matchMarkerCommand(cl);
  if (markerTypeCmd) {
    const el = document.querySelector('[data-mtype="' + markerTypeCmd + '"]');
    if (el) setMarkerType(markerTypeCmd, el);
    return { ok: true, msg: t('local_marker_changed') + ' ' + markerTypeCmd + '.', chips: [_aiChip(t('chip_marker', { type: _aiMarkerLabel(markerTypeCmd) }))] };
  }

  // ── TOOL ACTIVATION ──
  if (/^(punto|point|pin)$/i.test(cl)) { setTool('point'); return { ok: true, msg: t('local_tool_point'), chips: [_aiChip(t('chip_tool', { tool: _aiToolLabel('point') }))] }; }
  if (/^(l[íi]nea|linea|line)$/i.test(cl)) { setTool('line'); return { ok: true, msg: t('local_tool_line'), chips: [_aiChip(t('chip_tool', { tool: _aiToolLabel('line') }))] }; }
  if (/^(pol[íi]gono|poligono|polygon)$/i.test(cl)) { setTool('polygon'); return { ok: true, msg: t('local_tool_polygon'), chips: [_aiChip(t('chip_tool', { tool: _aiToolLabel('polygon') }))] }; }
  if (/^(regla|ruler|medir|measure)$/i.test(cl)) { setTool('ruler'); return { ok: true, msg: t('local_tool_ruler'), chips: [_aiChip(t('chip_ruler'))] }; }

  // ── BASEMAP COMMANDS ──
  const viewCmd = matchViewCommand(cl);
  if (viewCmd === 'satellite') { setBaseLayer('satellite'); return { ok: true, msg: t('local_view_sat'), chips: [_aiChip(t('chip_view_satellite'))] }; }
  if (viewCmd === 'globe') { setBaseLayer('globe'); return { ok: true, msg: t('local_view_globe'), chips: [_aiChip(t('chip_view_globe'))] }; }
  if (viewCmd === 'map') { setBaseLayer('map'); return { ok: true, msg: t('local_view_map'), chips: [_aiChip(t('chip_view_map'))] }; }

  // ── MAP CONTROL COMMANDS ──
  if (/limpiar|borrar todo|clear all|delete all/i.test(cl)) {
    // clearAll() pide confirmación: devuelve la promesa para que sendMsg la espere.
    return toolActions.clear_map();
  }

  // ── FEATURES POR COORDENADAS Y EDICIÓN POR NOMBRE (AI-11) ──
  // Resolución local, sin clave API ni geocoder cuando hay coordenadas.
  const featureCmd = _aiResolveLocalFeatureCommand(c);
  if (featureCmd) return featureCmd;

  if (/zoom.*(in|acercar|\+)|acercar zoom/i.test(cl)) { map.zoomIn(); return { ok: true, msg: t('local_zoom_in'), chips: [_aiChip(t('chip_zoom', { value: '+' }))] }; }
  if (/zoom.*(out|alejar|-)|alejar zoom/i.test(cl)) { map.zoomOut(); return { ok: true, msg: t('local_zoom_out'), chips: [_aiChip(t('chip_zoom', { value: '−' }))] }; }
  if (/^(centrar|ajustar|fit bounds)$/i.test(cl)) {
    try { map.fitBounds(drawnItems.getBounds(), { padding: [30, 30] }); } catch(e) {}
    return { ok: true, msg: t('local_fit_bounds'), chips: [_aiChip(t('chip_fit_bounds'))] };
  }

  // ── EXPORT COMMANDS ──
  // Delega en export_map para informar del resultado real (p. ej. mapa vacío).
  if (/exporta.*(geojson)/i.test(cl)) return toolActions.export_map({ format: 'geojson' });
  if (/exporta.*(csv)/i.test(cl)) return toolActions.export_map({ format: 'csv' });
  if (/exporta.*(kml)/i.test(cl)) return toolActions.export_map({ format: 'kml' });
  if (/exporta.*(shape|shp)/i.test(cl)) return toolActions.export_map({ format: 'shapefile' });

  // No match → continue with AI/geocoder
  return null;
}

// ═══════════════════════════════════════════════════════════════
// GEOCODER
// ═══════════════════════════════════════════════════════════════
async function geocode(q) {
  const r = await fetch(
    'https://nominatim.openstreetmap.org/search?format=json&limit=1&q=' + encodeURIComponent(q),
    { headers: { 'Accept-Language': t('nominatim_lang'), 'User-Agent': 'ManaMaps/1.0' } }
  );
  return r.json();
}

async function reverseGeocode(lat, lng) {
  const r = await fetch(
    'https://nominatim.openstreetmap.org/reverse?format=json&lat=' + lat + '&lon=' + lng,
    { headers: { 'Accept-Language': t('nominatim_lang'), 'User-Agent': 'ManaMaps/1.0' } }
  );
  return r.json();
}

async function searchPlaces(q, limit) {
  limit = limit || 5;
  const r = await fetch(
    'https://nominatim.openstreetmap.org/search?format=json&limit=' + limit + '&q=' + encodeURIComponent(q),
    { headers: { 'Accept-Language': t('nominatim_lang'), 'User-Agent': 'ManaMaps/1.0' } }
  );
  return r.json();
}

// ═══════════════════════════════════════════════════════════════
// COLOR MAP (name → hex)
// ═══════════════════════════════════════════════════════════════
const COLOR_MAP = {
  azul:'#0ea5e9', blue:'#0ea5e9', indigo:'#6366f1', índigo:'#6366f1',
  verde:'#10b981', green:'#10b981', menta:'#10b981',
  amarillo:'#f59e0b', yellow:'#f59e0b', dorado:'#f59e0b', naranja:'#f97316', orange:'#f97316',
  rojo:'#ef4444', red:'#ef4444', rosa:'#ec4899', pink:'#ec4899',
  púrpura:'#8b5cf6', morado:'#8b5cf6', violeta:'#8b5cf6', purple:'#8b5cf6',
  gris:'#64748b', pizarra:'#64748b', gray:'#64748b', negro:'#30363b', black:'#30363b',
};

function resolveColor(name) {
  if (!name) return drawColor;
  const raw = String(name).trim();
  if (raw.startsWith('#')) return isSafeHexColor(raw) ? raw : drawColor;
  const key = raw.toLowerCase();
  if (COLOR_MAP[key]) return COLOR_MAP[key];
  const canon = LOCAL_COLOR_CANON[key];
  return canon ? LOCAL_COLOR_HEX[canon] : drawColor;
}

// ═══════════════════════════════════════════════════════════════
// TOOL FUNCTIONS (callable by AI or regex)
// ═══════════════════════════════════════════════════════════════
// Ejecuta una mutación del mapa desde el chat con red de seguridad:
// snapshot para deshacer antes, y refresco de contadores y guardado después.
function _aiMutate(mutate) {
  if (typeof pushUndo === 'function') pushUndo();
  const result = mutate();
  if (typeof stats === 'function') stats();
  if (typeof saveState === 'function') saveState();
  if (typeof refreshGlobeLayers === 'function') refreshGlobeLayers();
  return result;
}

const toolActions = {
  async add_point({ place, color, name, lat, lng }) {
    let coords = null;
    const hasLat = lat != null && lat !== '';
    const hasLng = lng != null && lng !== '';
    if (hasLat || hasLng) {
      const la = Number(lat), ln = Number(lng);
      if (!hasLat || !hasLng || !isFinite(la) || !isFinite(ln) || la < -90 || la > 90 || ln < -180 || ln > 180) {
        return { ok: false, msg: window.t('ai_coords_invalid'), chips: [_aiChip(window.t('chip_coords_invalid'), 'error')] };
      }
      coords = [la, ln];
    } else if (place) {
      const parsed = _aiParseCoordinates(place);
      if (parsed) coords = [parsed.lat, parsed.lng];
    }

    let label = name != null ? _aiCleanQuoted(name) : '';
    if (!coords) {
      if (!place) {
        return { ok: false, msg: window.t('ai_coords_invalid'), chips: [_aiChip(window.t('chip_coords_invalid'), 'error')] };
      }
      const res = await geocode(place);
      if (!res.length) return { ok: false, msg: t('ai_not_found', {place: place}), chips: [_aiChip(t('chip_not_found', {place: place}), 'error')] };
      coords = [+res[0].lat, +res[0].lon];
      if (!label) label = res[0].display_name.split(',')[0];
    } else if (!label) {
      label = _aiFormatCoordinateLabel(coords[0], coords[1]);
    }

    const c = resolveColor(color);
    return _aiMutate(() => {
      const icon = makeMarkerIcon(c, markerType);
      const m = L.marker(coords, { icon });
      m._manaName = label; m._manaColor = c; m._manaMarkerType = markerType;
      m.bindPopup('<strong>' + escapeHtml(label) + '</strong>');
      addDrawnLayerToGroup(m);
      map.setView(coords, 13);
      return { ok: true, msg: t('ai_point_added', {label: label}), coords: coords, chips: [_aiChip(t('chip_point_added', {label: label}))] };
    });
  },

  async draw_line({ from, to, color }) {
    const [r1, r2] = await Promise.all([geocode(from), geocode(to)]);
    if (!r1.length || !r2.length) return { ok: false, msg: t('ai_place_not_found'), chips: [_aiChip(t('chip_place_not_found'), 'error')] };
    const ll1 = [+r1[0].lat, +r1[0].lon], ll2 = [+r2[0].lat, +r2[0].lon];
    const c = resolveColor(color);
    return _aiMutate(() => {
      const line = L.polyline([ll1, ll2], { color: c, weight: 3 });
      line._manaName = from + ' → ' + to;
      addDrawnLayerToGroup(line);
      map.fitBounds(line.getBounds(), { padding: [40, 40] });
      return { ok: true, msg: t('ai_line_drawn', {from: from, to: to}), chips: [_aiChip(t('chip_line_drawn', {from: from, to: to}))] };
    });
  },

  async draw_polygon({ place, color, radius_km }) {
    const res = await geocode(place);
    if (!res.length) return { ok: false, msg: t('ai_not_found', {place: place}), chips: [_aiChip(t('chip_not_found', {place: place}), 'error')] };
    const lat = +res[0].lat, lng = +res[0].lon;
    const r = (radius_km || 5) * 1000;
    const c = resolveColor(color);
    return _aiMutate(() => {
      const circle = L.circle([lat, lng], { radius: r, color: c, weight: 2, fillOpacity: .15 });
      circle._manaName = place + ' (' + (radius_km || 5) + ' km)';
      addDrawnLayerToGroup(circle);
      map.fitBounds(circle.getBounds());
      return { ok: true, msg: t('ai_area_drawn', {radius: (radius_km || 5), place: place}), chips: [_aiChip(t('chip_area_drawn', {radius: (radius_km || 5), place: place}))] };
    });
  },

  async center_map({ place, zoom }) {
    const res = await geocode(place);
    if (!res.length) return { ok: false, msg: t('ai_not_found', {place: place}), chips: [_aiChip(t('chip_not_found', {place: place}), 'error')] };
    map.setView([+res[0].lat, +res[0].lon], zoom || 12);
    return { ok: true, msg: t('ai_centered', {place: place}), chips: [_aiChip(t('chip_centered', {place: place}))] };
  },

  async search_places({ query, limit }) {
    const res = await searchPlaces(query, limit || 5);
    if (!res.length) return { ok: false, msg: t('ai_no_results', {query: query}), chips: [_aiChip(t('chip_no_results', {query: query}), 'error')] };
    const items = res.map((r, i) => (i + 1) + '. ' + r.display_name.substring(0, 80));
    return { ok: true, msg: 'Resultados:\n' + items.join('\n'), results: res, chips: [_aiChip(t('chip_search', {count: res.length, query: query}))] };
  },

  async get_location_info({ place }) {
    const res = await geocode(place);
    if (!res.length) return { ok: false, msg: t('ai_not_found', {place: place}), chips: [_aiChip(t('chip_not_found', {place: place}), 'error')] };
    const r = res[0];
    return { ok: true, msg: '**' + r.display_name + '**\nLat: ' + (+r.lat).toFixed(5) + ', Lng: ' + (+r.lon).toFixed(5) + '\nTipo: ' + (r.type || r.class || '-'), chips: [_aiChip(t('chip_location', {place: place}))] };
  },

  set_baselayer({ type }) {
    const key = String(type || '').toLowerCase();
    if (key.includes('sat')) { setBaseLayer('satellite'); return { ok: true, msg: window.t('ai_view_satellite'), chips: [_aiChip(window.t('chip_view_satellite'))] }; }
    if (key.includes('glob') || key.includes('3d')) { setBaseLayer('globe'); return { ok: true, msg: window.t('ai_view_globe'), chips: [_aiChip(window.t('chip_view_globe'))] }; }
    setBaseLayer('map'); return { ok: true, msg: window.t('ai_view_map'), chips: [_aiChip(window.t('chip_view_map'))] };
  },

  async clear_map() {
    // Delega en clearAll() para pedir confirmación y limpiar de verdad:
    // features, _manaGroupMeta, etiquetas, WMS, contadores y nombre de proyecto.
    if (typeof clearAll === 'function') {
      const cleared = await clearAll();
      if (cleared === false) return { ok: false, cancelled: true, msg: window.t('ai_clear_cancelled'), chips: [_aiChip(window.t('chip_clear_cancelled'), 'info')] };
      return { ok: true, msg: window.t('ai_map_cleared'), chips: [_aiChip(window.t('chip_map_cleared'))] };
    }
    if (typeof manaConfirm === 'function') {
      const ok = await manaConfirm(window.t('modal_clear_confirm'));
      if (!ok) return { ok: false, cancelled: true, msg: window.t('ai_clear_cancelled'), chips: [_aiChip(window.t('chip_clear_cancelled'), 'info')] };
    }
    return _aiMutate(() => {
      drawnItems.clearLayers();
      if (typeof _manaGroupMeta !== 'undefined') {
        for (const gid in _manaGroupMeta) {
          if (typeof removeLabelsFromLayer === 'function') removeLabelsFromLayer(_manaGroupMeta[gid]);
          delete _manaGroupMeta[gid];
        }
      }
      if (typeof _activeGroupId !== 'undefined') _activeGroupId = null;
      if (typeof _manaGroupCounter !== 'undefined') _manaGroupCounter = 0;
      if (typeof _manaLayerNameCounter !== 'undefined') _manaLayerNameCounter = 0;
      if (typeof _groupOrder !== 'undefined') _groupOrder = [];
      if (typeof _expandedGroups !== 'undefined') for (const key in _expandedGroups) delete _expandedGroups[key];
      if (typeof _filterOpen !== 'undefined') for (const key in _filterOpen) delete _filterOpen[key];
      if (typeof _wmsOverlays !== 'undefined') {
        _wmsOverlays.forEach(item => { if (map.hasLayer(item.layer)) map.removeLayer(item.layer); });
        _wmsOverlays.length = 0;
      }
      const projInput = document.getElementById('project-name-input');
      if (projInput) projInput.value = '';
      if (typeof setProjectName === 'function') setProjectName('');
      return { ok: true, msg: window.t('ai_map_cleared'), chips: [_aiChip(window.t('chip_map_cleared'))] };
    });
  },

  zoom({ direction, level }) {
    if (level) map.setZoom(level);
    else if (direction === 'in') map.zoomIn(2);
    else map.zoomOut(2);
    const value = level ? String(level) : (direction === 'in' ? '+' : direction === 'out' ? '−' : String(direction || ''));
    return { ok: true, msg: window.t('ai_zoom') + ' ' + (direction || window.t('ai_zoom_level') + ' ' + level) + ' ✓', chips: [_aiChip(window.t('chip_zoom', {value: value}))] };
  },

  measure_distance() {
    setTool('ruler');
    return { ok: true, msg: window.t('ai_ruler_activated'), chips: [_aiChip(window.t('chip_ruler'))] };
  },

  set_draw_tool({ tool }) {
    const key = String(tool || '').toLowerCase();
    let normalized = String(tool || '');
    if (key.includes('punto') || key === 'point') { setTool('point'); normalized = 'point'; }
    else if (key.includes('lín') || key.includes('line')) { setTool('line'); normalized = 'line'; }
    else if (key.includes('polí') || key.includes('polygon')) { setTool('polygon'); normalized = 'polygon'; }
    else if (key.includes('regla') || key.includes('ruler') || key.includes('medir')) { setTool('ruler'); normalized = 'ruler'; }
    return { ok: true, msg: window.t('ai_tool_activated', {tool: tool}), chips: [_aiChip(window.t('chip_tool', {tool: _aiToolLabel(normalized)}))] };
  },

  set_color({ color }) {
    const c = resolveColor(color);
    drawColor = c;
    document.querySelectorAll('.color-swatch').forEach(s => {
      s.classList.toggle('active', s.dataset.color === c);
    });
    const info = localColorInfo(color);
    const shown = info ? (LANG === 'en' ? info.en : info.name) : String(color || '');
    return { ok: true, msg: window.t('ai_color_changed') + ' ' + String(color || '') + ' ✓', chips: [_aiChip(window.t('chip_color', {color: shown}))] };
  },

  set_marker_type({ type }) {
    const key = String(type || '').toLowerCase();
    let mt = 'pin';
    if (key.includes('círc') || key.includes('circ')) mt = 'circle';
    else if (key.includes('cuad') || key.includes('square')) mt = 'square';
    else if (key.includes('estre') || key.includes('star')) mt = 'star';
    setMarkerType(mt, document.querySelector('.marker-opt[data-mtype="' + mt + '"]'));
    return { ok: true, msg: window.t('ai_marker_changed') + ' ' + mt + ' ✓', chips: [_aiChip(window.t('chip_marker', {type: _aiMarkerLabel(mt)}))] };
  },

  get_map_info() {
    let pts = 0, lns = 0, pols = 0;
    drawnItems.eachLayer(l => {
      if (l instanceof L.Marker) pts++;
      else if (l instanceof L.Polygon) pols++;
      else if (l instanceof L.Polyline) lns++;
    });
    const c = map.getCenter();
    return {
      ok: true,
      msg: window.t('ai_map_status') + '\n' +
        '• ' + window.t('ai_center_label') + ': ' + c.lat.toFixed(4) + ', ' + c.lng.toFixed(4) + '\n' +
        '• ' + window.t('ai_zoom_label') + ': ' + map.getZoom() + '\n' +
        '• ' + window.t('ai_points_label') + ': ' + pts + ' | ' + window.t('ai_lines_label') + ': ' + lns + ' | ' + window.t('ai_polygons_label') + ': ' + pols + '\n' +
        '• ' + window.t('ai_basemap_label') + ': ' + activeBase
    };
  },

  get_map_features({ layer, geometry_type, query, limit, include_geometry } = {}) {
    const entries = _aiCollectMapEntries();
    const total = entries.length;
    const layerFilter = layer ? String(layer).trim().toLowerCase() : '';
    const typeFilter = geometry_type ? String(geometry_type).trim().toLowerCase() : '';
    const textFilter = query ? String(query).trim().toLowerCase() : '';
    const rawLimit = Number(limit);
    const max = Math.max(1, Math.min(50, rawLimit > 0 ? Math.floor(rawLimit) : 20));

    const matched = entries.filter(function (entry) {
      const f = entry.feature || {};
      const props = f.properties || {};
      const geomType = String((f.geometry && f.geometry.type) || '');
      if (layerFilter) {
        const names = [entry.layer, props._manaGroupName, props._manaGroupId]
          .filter(function (v) { return v != null && v !== ''; })
          .map(function (v) { return String(v).toLowerCase(); });
        if (!names.some(function (name) { return name === layerFilter || name.indexOf(layerFilter) !== -1; })) return false;
      }
      if (typeFilter) {
        const wantedClass = _aiGeometryClass(typeFilter);
        const matchesType = wantedClass !== 'other'
          ? _aiGeometryClass(geomType) === wantedClass
          : geomType.toLowerCase() === typeFilter;
        if (!matchesType) return false;
      }
      if (textFilter) {
        const name = String(props._manaName || props.name || '').toLowerCase();
        const values = Object.keys(props)
          .filter(function (key) { return key.charAt(0) !== '_' && key !== 'bbox'; })
          .map(function (key) { return String(props[key] == null ? '' : props[key]); })
          .join(' ')
          .toLowerCase();
        if (name.indexOf(textFilter) === -1 && values.indexOf(textFilter) === -1) return false;
      }
      return true;
    });

    const features = matched.slice(0, max).map(function (entry) {
      const f = entry.feature || {};
      const props = f.properties || {};
      const propsOut = {};
      Object.keys(props).forEach(function (key) {
        if (key.charAt(0) === '_' || key === 'bbox') return;
        if (Object.keys(propsOut).length >= 12) return;
        let value = props[key];
        if (typeof value === 'string') value = _aiTruncateText(value, 160);
        else if (value && typeof value === 'object') value = _aiTruncateText(JSON.stringify(value), 160);
        propsOut[key] = value;
      });
      const out = {
        name: _aiTruncateText(props._manaName || props.name || window.t('generic_element'), 120),
        type: (f.geometry && f.geometry.type) || 'Unknown',
      };
      if (entry.layer) out.layer = entry.layer;
      out.properties = propsOut;
      if (include_geometry) out.geometry = f.geometry || null;
      return out;
    });

    return {
      ok: true,
      total: total,
      matched: matched.length,
      returned: features.length,
      truncated: matched.length > features.length,
      features: features,
    };
  },

  delete_feature({ name }) {
    const target = _aiCleanQuoted(name);
    if (!target) return { ok: false, msg: window.t('ai_feature_not_found', { name: String(name || '') }), chips: [_aiChip(window.t('chip_feature_not_found', { name: String(name || '') }), 'error')] };
    const layers = _aiFindFeatureLayersByName(target);
    if (!layers.length) {
      return { ok: false, msg: window.t('ai_feature_not_found', { name: target }), chips: [_aiChip(window.t('chip_feature_not_found', { name: target }), 'error')] };
    }
    return _aiMutate(() => {
      layers.forEach(function (layer) { _aiDeleteFeatureLayer(layer); });
      return { ok: true, count: layers.length, msg: window.t('ai_feature_deleted', { name: target }), chips: [_aiChip(window.t('chip_feature_deleted', { name: target }))] };
    });
  },

  rename_feature({ name, new_name, newName }) {
    const target = _aiCleanQuoted(name);
    const next = _aiCleanQuoted(new_name != null ? new_name : newName);
    if (!target) return { ok: false, msg: window.t('ai_feature_not_found', { name: String(name || '') }), chips: [_aiChip(window.t('chip_feature_not_found', { name: String(name || '') }), 'error')] };
    if (!next) return { ok: false, msg: window.t('ai_name_empty'), chips: [_aiChip(window.t('ai_name_empty'), 'error')] };
    const layers = _aiFindFeatureLayersByName(target);
    if (!layers.length) {
      return { ok: false, msg: window.t('ai_feature_not_found', { name: target }), chips: [_aiChip(window.t('chip_feature_not_found', { name: target }), 'error')] };
    }
    return _aiMutate(() => {
      layers.forEach(function (layer) { _aiRenameFeatureLayer(layer, next); });
      return { ok: true, count: layers.length, name: next, msg: window.t('ai_feature_renamed', { name: next }), chips: [_aiChip(window.t('chip_feature_renamed', { name: next }))] };
    });
  },

  async move_feature({ name, lat, lng, place, to }) {
    const target = _aiCleanQuoted(name);
    if (!target) return { ok: false, msg: window.t('ai_feature_not_found', { name: String(name || '') }), chips: [_aiChip(window.t('chip_feature_not_found', { name: String(name || '') }), 'error')] };
    const layers = _aiFindFeatureLayersByName(target);
    if (!layers.length) {
      return { ok: false, msg: window.t('ai_feature_not_found', { name: target }), chips: [_aiChip(window.t('chip_feature_not_found', { name: target }), 'error')] };
    }
    let coords = null;
    if (lat != null && lat !== '' && lng != null && lng !== '') {
      const la = Number(lat), ln = Number(lng);
      if (!isFinite(la) || !isFinite(ln) || la < -90 || la > 90 || ln < -180 || ln > 180) {
        return { ok: false, msg: window.t('ai_coords_invalid'), chips: [_aiChip(window.t('chip_coords_invalid'), 'error')] };
      }
      coords = [la, ln];
    } else {
      const ref = String(to != null ? to : (place != null ? place : '')).trim();
      if (!ref) return { ok: false, msg: window.t('ai_coords_invalid'), chips: [_aiChip(window.t('chip_coords_invalid'), 'error')] };
      const parsed = _aiParseCoordinates(ref);
      if (parsed) {
        coords = [parsed.lat, parsed.lng];
      } else {
        const res = await geocode(ref);
        if (!res.length) {
          return { ok: false, msg: window.t('ai_not_found', { place: ref }), chips: [_aiChip(window.t('chip_not_found', { place: ref }), 'error')] };
        }
        coords = [+res[0].lat, +res[0].lon];
      }
    }
    return _aiMutate(() => {
      layers.forEach(function (layer) { _aiMoveFeatureLayer(layer, coords[0], coords[1]); });
      try { if (typeof map !== 'undefined' && map && typeof map.setView === 'function') map.setView(coords, typeof map.getZoom === 'function' ? map.getZoom() : 13); } catch (e) {}
      return {
        ok: true,
        count: layers.length,
        coords: coords,
        msg: window.t('ai_feature_moved', { name: target, lat: _aiFormatCoordinateLabel(coords[0], coords[1]).split(', ')[0], lng: _aiFormatCoordinateLabel(coords[0], coords[1]).split(', ')[1] }),
        chips: [_aiChip(window.t('chip_feature_moved', { name: target }))],
      };
    });
  },

  style_feature({ name, color, fill, border, fill_opacity, weight, opacity, marker_type, markerType }) {
    const target = _aiCleanQuoted(name);
    if (!target) return { ok: false, msg: window.t('ai_feature_not_found', { name: String(name || '') }), chips: [_aiChip(window.t('chip_feature_not_found', { name: String(name || '') }), 'error')] };
    const layers = _aiFindFeatureLayersByName(target);
    if (!layers.length) {
      return { ok: false, msg: window.t('ai_feature_not_found', { name: target }), chips: [_aiChip(window.t('chip_feature_not_found', { name: target }), 'error')] };
    }
    const style = {};
    let badColor = false;
    [['color', color], ['fill', fill], ['border', border]].forEach(function (pair) {
      if (pair[1] == null || pair[1] === '') return;
      const hex = _aiStyleColor(pair[1]);
      if (!hex) badColor = true;
      else style[pair[0]] = hex;
    });
    if (badColor) return { ok: false, msg: window.t('ai_color_invalid'), chips: [_aiChip(window.t('ai_color_invalid'), 'error')] };
    const mtRaw = marker_type != null ? marker_type : markerType;
    if (mtRaw != null && mtRaw !== '') {
      const mt = _aiNormalizeMarkerTypeArg(mtRaw);
      if (mt) style.marker_type = mt;
    }
    if (fill_opacity != null && fill_opacity !== '') {
      const n = Number(fill_opacity);
      if (isFinite(n)) style.fill_opacity = Math.max(0, Math.min(1, n > 1 ? n / 100 : n));
    }
    if (weight != null && weight !== '') {
      const n = Number(weight);
      if (isFinite(n)) style.weight = Math.max(0, n);
    }
    if (opacity != null && opacity !== '') {
      const n = Number(opacity);
      if (isFinite(n)) style.opacity = Math.max(0, Math.min(1, n > 1 ? n / 100 : n));
    }
    if (!Object.keys(style).length) {
      return { ok: false, msg: window.t('ai_style_empty'), chips: [_aiChip(window.t('ai_style_empty'), 'error')] };
    }
    return _aiMutate(() => {
      layers.forEach(function (layer) { _aiRestyleFeatureLayer(layer, style); });
      return { ok: true, count: layers.length, style: style, msg: window.t('ai_feature_styled', { name: target }), chips: [_aiChip(window.t('chip_feature_styled', { name: target }))] };
    });
  },

  async import_data(args) {
    args = args || {};
    const payloadRaw = args.data != null ? args.data : args.url;
    const payload = payloadRaw == null ? '' : String(payloadRaw).trim();
    if (!payload) {
      return {
        ok: false,
        error: 'empty',
        msg: window.t('import_paste_empty'),
        chips: [_aiChip(window.t('chip_import_error'), 'error')],
      };
    }
    const hasImporter = typeof importDataFromInput === 'function' || typeof importDataFromText === 'function';
    if (!hasImporter) {
      return {
        ok: false,
        error: 'unavailable',
        msg: window.t('export_unavailable'),
        chips: [_aiChip(window.t('chip_import_error'), 'error')],
      };
    }
    let res;
    try {
      const opts = { name: args.name, format: args.format };
      if (typeof importDataFromInput === 'function') res = await importDataFromInput(payload, opts);
      else res = await importDataFromText(payload, opts);
    } catch (err) {
      res = { ok: false, error: 'format', msg: (err && err.message) || window.t('import_error') };
    }
    if (!res || res.ok === false) {
      const msg = (res && res.msg) || window.t('import_error');
      return {
        ok: false,
        error: (res && res.error) || 'format',
        msg: msg,
        chips: [_aiChip(window.t('chip_import_error'), 'error')],
      };
    }
    const count = typeof res.count === 'number' ? res.count : 0;
    const unit = count === 1 ? window.t('unit_element') : window.t('unit_elements');
    const formatLabel = res.format === 'geojson' ? 'GeoJSON' : 'CSV';
    const layerName = res.layerName || window.t('import_pasted_layer');
    return {
      ok: true,
      count: count,
      format: res.format || 'csv',
      layer: layerName,
      msg: window.t('import_data_done', { count: count, unit: unit, layer: layerName }),
      chips: [_aiChip(window.t('chip_exported', { format: formatLabel, count: count, unit: unit }))],
    };
  },

  export_map({ format }) {
    const raw = String(format || 'geojson').toLowerCase();
    const key = raw.includes('csv') ? 'csv' : raw.includes('kml') ? 'kml' : (raw.includes('shp') || raw.includes('shape')) ? 'shapefile' : 'geojson';
    const label = key === 'geojson' ? 'GeoJSON' : key === 'shapefile' ? 'Shapefile' : key.toUpperCase();
    if (typeof exportAs !== 'function') {
      return { ok: false, reason: 'unavailable', msg: window.t('export_unavailable'), chips: [_aiChip(window.t('export_unavailable'), 'error')] };
    }
    const res = exportAs(key);
    if (!res || res.ok === false) {
      const reason = (res && res.reason) || 'failed';
      const msg = (res && res.msg) || (reason === 'empty' ? window.t('export_no_elements') : window.t('export_unavailable'));
      const chip = reason === 'empty' ? window.t('chip_export_empty') : window.t('export_unavailable');
      return { ok: false, reason: reason, msg: msg, chips: [_aiChip(chip, 'error')] };
    }
    const count = typeof res.count === 'number' ? res.count : null;
    const unit = count === 1 ? window.t('unit_element') : window.t('unit_elements');
    const msg = count == null
      ? window.t('ai_exporting') + ' ' + label + ' ✓'
      : window.t('ai_export_done', {format: label, count: count, unit: unit});
    const chipLabel = count == null
      ? label + ' ✓'
      : window.t('chip_exported', {format: label, count: count, unit: unit});
    return { ok: true, msg: msg, format: key, count: count, chips: [_aiChip(chipLabel)] };
  },

  async add_multiple_points({ places, color }) {
    const c = resolveColor(color);
    const found = [];
    for (const place of places) {
      const res = await geocode(place);
      if (res.length) {
        found.push({
          ll: [+res[0].lat, +res[0].lon],
          label: res[0].display_name.split(',')[0],
        });
      }
    }
    if (!found.length) {
      return { ok: false, msg: window.t('ai_place_not_found'), chips: [_aiChip(window.t('chip_points_none'), 'error')] };
    }
    return _aiMutate(() => {
      for (const item of found) {
        const icon = makeMarkerIcon(c, markerType);
        const m = L.marker(item.ll, { icon });
        m._manaName = item.label; m._manaColor = c; m._manaMarkerType = markerType;
        m.bindPopup('<strong>' + escapeHtml(m._manaName) + '</strong>');
        addDrawnLayerToGroup(m);
      }
      map.fitBounds(drawnItems.getBounds(), { padding: [30, 30], maxZoom: 12 });
      return { ok: true, msg: found.length + ' ' + window.t('ai_points_added', {total: places.length}), chips: [_aiChip(window.t('chip_points_added', {count: found.length, unit: found.length === 1 ? window.t('unit_point') : window.t('unit_points')}))] };
    });
  },

  async draw_route({ from, to, color }) {
    // Use OSRM for routing
    const [r1, r2] = await Promise.all([geocode(from), geocode(to)]);
    if (!r1.length || !r2.length) return { ok: false, msg: window.t('ai_place_not_found'), chips: [_aiChip(window.t('chip_place_not_found'), 'error')] };
    const c1 = r1[0], c2 = r2[0];
    try {
      const url = 'https://router.project-osrm.org/route/v1/driving/' +
        c1.lon + ',' + c1.lat + ';' + c2.lon + ',' + c2.lat + '?overview=full&geometries=geojson';
      const resp = await fetch(url);
      const data = await resp.json();
      if (data.routes && data.routes.length) {
        const coords = data.routes[0].geometry.coordinates.map(c => [c[1], c[0]]);
        const clr = resolveColor(color);
        const dist = formatMeasureNumber(data.routes[0].distance / 1000, 1);
        const dur = Math.round(data.routes[0].duration / 60);
        return _aiMutate(() => {
          const line = L.polyline(coords, { color: clr, weight: 4, opacity: .8 });
          line._manaName = from + ' → ' + to + ' (ruta)';
          addDrawnLayerToGroup(line);
          map.fitBounds(line.getBounds(), { padding: [40, 40] });
          return { ok: true, msg: window.t('ai_route_drawn', {from: from, to: to}) + '\n📏 ' + dist + ' km · ⏱ ' + _aiFormatDuration(dur) + ' ✓', chips: [_aiChip(window.t('chip_route_drawn', {distance: dist, duration: _aiFormatDuration(dur)}))] };
        });
      }
    } catch (e) {}
    // Fallback to straight line
    return toolActions.draw_line({ from, to, color });
  },

  help() {
    return { ok: true, msg: window.t('ai_help') + '\n\n' +
      '📍 *"añade un punto en Barcelona"*\n' +
      '📍 *"marca Madrid, Sevilla y Valencia"*\n' +
      '🔵 *"color rojo"* / *"color #ff6600"*\n' +
      '📐 *"dibuja línea de A a B"*\n' +
      '🛣️ *"ruta de Madrid a Barcelona"*\n' +
      '⭕ *"dibuja un área de 10km en París"*\n' +
      '🔍 *"busca museos en Roma"*\n' +
      'ℹ️ *"info de Tokio"*\n' +
      '🗺️ *"satélite"* / *"mapa"* / *"globo 3D"*\n' +
      '📏 *"mide distancia"*\n' +
      '🗑️ *"borra todo"*\n' +
      '💾 *"exporta como GeoJSON"*\n' +
      '📊 *"estado del mapa"*\n\n' +
      'Con clave API configurada: escribe cualquier cosa en lenguaje natural.'
    };
  }
};

// ═══════════════════════════════════════════════════════════════
// AI FUNCTION DEFINITIONS (OpenAI tool format)
// ═══════════════════════════════════════════════════════════════
const AI_TOOLS = [
  { type:'function', function:{ name:'add_point', description:'Añade un marcador/punto en un lugar o en unas coordenadas (lat/lng). Si se dan coordenadas no se geocodifica.', parameters:{ type:'object', properties:{ place:{type:'string',description:'Nombre del lugar (opcional si se dan lat/lng)'}, lat:{type:'number',description:'Latitud exacta (-90 a 90)'}, lng:{type:'number',description:'Longitud exacta (-180 a 180)'}, color:{type:'string',description:'Color (nombre o hex)'}, name:{type:'string',description:'Nombre o etiqueta opcional'}}, required:[]}}},
  { type:'function', function:{ name:'draw_line', description:'Dibuja una línea recta entre dos lugares', parameters:{ type:'object', properties:{ from:{type:'string'}, to:{type:'string'}, color:{type:'string'}}, required:['from','to']}}},
  { type:'function', function:{ name:'draw_route', description:'Calcula y dibuja la ruta por carretera entre dos lugares, mostrando distancia y tiempo', parameters:{ type:'object', properties:{ from:{type:'string'}, to:{type:'string'}, color:{type:'string'}}, required:['from','to']}}},
  { type:'function', function:{ name:'draw_polygon', description:'Dibuja un área circular alrededor de un lugar', parameters:{ type:'object', properties:{ place:{type:'string'}, color:{type:'string'}, radius_km:{type:'number',description:'Radio en kilómetros'}}, required:['place']}}},
  { type:'function', function:{ name:'center_map', description:'Centra el mapa en un lugar', parameters:{ type:'object', properties:{ place:{type:'string'}, zoom:{type:'number'}}, required:['place']}}},
  { type:'function', function:{ name:'search_places', description:'Busca lugares por texto', parameters:{ type:'object', properties:{ query:{type:'string'}, limit:{type:'number'}}, required:['query']}}},
  { type:'function', function:{ name:'get_location_info', description:'Obtiene info y coordenadas de un lugar', parameters:{ type:'object', properties:{ place:{type:'string'}}, required:['place']}}},
  { type:'function', function:{ name:'set_baselayer', description:'Cambia el tipo de mapa base (map/satellite/globe)', parameters:{ type:'object', properties:{ type:{type:'string',enum:['map','satellite','globe']}}, required:['type']}}},
  { type:'function', function:{ name:'clear_map', description:'Borra todos los elementos del mapa', parameters:{ type:'object', properties:{}}}},
  { type:'function', function:{ name:'zoom', description:'Controla el zoom del mapa', parameters:{ type:'object', properties:{ direction:{type:'string',enum:['in','out']}, level:{type:'number'}}, required:[]}}},
  { type:'function', function:{ name:'measure_distance', description:'Activa la herramienta de medición', parameters:{ type:'object', properties:{}}}},
  { type:'function', function:{ name:'set_draw_tool', description:'Activa una herramienta de dibujo', parameters:{ type:'object', properties:{ tool:{type:'string',enum:['point','line','polygon','ruler']}}, required:['tool']}}},
  { type:'function', function:{ name:'set_color', description:'Cambia el color de dibujo', parameters:{ type:'object', properties:{ color:{type:'string'}}, required:['color']}}},
  { type:'function', function:{ name:'set_marker_type', description:'Cambia el tipo de marcador', parameters:{ type:'object', properties:{ type:{type:'string',enum:['pin','circle','square','star']}}, required:['type']}}},
  { type:'function', function:{ name:'get_map_info', description:'Obtiene el estado actual del mapa', parameters:{ type:'object', properties:{}}}},
  { type:'function', function:{ name:'get_map_features', description:'Amplía bajo demanda el contexto del mapa: devuelve features con propiedades (y geometría si se pide), filtrables por capa, tipo o texto', parameters:{ type:'object', properties:{ layer:{type:'string',description:'Nombre o id de la capa'}, geometry_type:{type:'string',enum:['Point','LineString','Polygon'],description:'Tipo de geometría'}, query:{type:'string',description:'Texto a buscar'}, limit:{type:'number',description:'Máximo de features (1-50)'}, include_geometry:{type:'boolean',description:'Incluir geometría completa'}}, required:[]}}},
  { type:'function', function:{ name:'export_map', description:'Exporta el mapa en un formato', parameters:{ type:'object', properties:{ format:{type:'string',enum:['geojson','csv','kml','shapefile']}}, required:['format']}}},
  { type:'function', function:{ name:'add_multiple_points', description:'Añade varios puntos a la vez', parameters:{ type:'object', properties:{ places:{type:'array',items:{type:'string'},description:'Lista de lugares'}, color:{type:'string'}}, required:['places']}}},
  { type:'function', function:{ name:'import_data', description:'Importa datos al mapa: CSV con columnas lat/lng, GeoJSON o una URL de datos (GeoJSON/CSV). Úsala cuando el usuario pegue datos o una URL; no requiere clave API.', parameters:{ type:'object', properties:{ data:{type:'string',description:'Contenido CSV/GeoJSON o URL pegada'}, url:{type:'string',description:'URL a un GeoJSON o CSV'}, name:{type:'string',description:'Nombre opcional de la capa'}, format:{type:'string',enum:['csv','geojson'],description:'Formato si se conoce'}}, required:[]}}},
  { type:'function', function:{ name:'rename_feature', description:'Renombra un elemento existente del mapa identificado por su nombre', parameters:{ type:'object', properties:{ name:{type:'string',description:'Nombre actual del elemento'}, new_name:{type:'string',description:'Nombre nuevo'}}, required:['name','new_name']}}},
  { type:'function', function:{ name:'move_feature', description:'Mueve un elemento existente por su nombre a unas coordenadas o a un lugar', parameters:{ type:'object', properties:{ name:{type:'string',description:'Nombre actual del elemento'}, lat:{type:'number',description:'Latitud destino'}, lng:{type:'number',description:'Longitud destino'}, place:{type:'string',description:'Lugar destino si no se dan coordenadas'}}, required:['name']}}},
  { type:'function', function:{ name:'delete_feature', description:'Elimina solo el elemento del mapa identificado por su nombre', parameters:{ type:'object', properties:{ name:{type:'string',description:'Nombre del elemento a eliminar'}}, required:['name']}}},
  { type:'function', function:{ name:'style_feature', description:'Reestiliza un elemento existente por su nombre (color, relleno, borde, opacidad, grosor o marcador)', parameters:{ type:'object', properties:{ name:{type:'string',description:'Nombre actual del elemento'}, color:{type:'string',description:'Color principal (nombre o hex)'}, fill:{type:'string',description:'Color de relleno en polígonos'}, border:{type:'string',description:'Color de borde'}, fill_opacity:{type:'number',description:'Opacidad de relleno (0-1)'}, weight:{type:'number',description:'Grosor de línea o borde'}, opacity:{type:'number',description:'Opacidad (0-1)'}, marker_type:{type:'string',enum:['pin','circle','square','star'],description:'Tipo de marcador'}}, required:['name']}}},
];

const SYSTEM_PROMPT = t('ai_system_prompt');

// ═══════════════════════════════════════════════════════════════
// CHAT HISTORY
// ═══════════════════════════════════════════════════════════════
let chatHistory = [{ role: 'system', content: SYSTEM_PROMPT }];

// ═══════════════════════════════════════════════════════════════
// CHAT UI
// ═══════════════════════════════════════════════════════════════
function addMsg(text, isUser) {
  const wrap = document.createElement('div');
  if (!isUser) {
    const lbl = document.createElement('div');
    lbl.className = 'msg-label';
    lbl.textContent = 'Maña AI';
    wrap.appendChild(lbl);
  }
  const el = document.createElement('div');
  el.className = 'msg ' + (isUser ? 'user' : 'bot');
  el.innerHTML = formatMsg(text);
  wrap.appendChild(el);
  const msgs = document.getElementById('chat-messages');
  msgs.appendChild(wrap);
  msgs.scrollTop = msgs.scrollHeight;
  return el;
}

// AI-08: chips visibles con el resultado real de cada acción ejecutada.
function addChatChips(chips) {
  if (!Array.isArray(chips) || !chips.length) return null;
  const msgs = document.getElementById('chat-messages');
  if (!msgs) return null;
  const row = document.createElement('div');
  row.className = 'chat-chips';
  row.setAttribute('role', 'list');
  chips.forEach(function (chip) {
    if (!chip) return;
    const label = typeof chip === 'string' ? chip : chip.label;
    if (!label) return;
    const el = document.createElement('span');
    const tone = typeof chip === 'object' && chip.tone ? chip.tone : 'ok';
    el.className = 'chat-chip is-' + tone;
    el.setAttribute('role', 'listitem');
    el.textContent = String(label);
    row.appendChild(el);
  });
  if (!row.children.length) return null;
  msgs.appendChild(row);
  msgs.scrollTop = msgs.scrollHeight;
  return row;
}

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isSafeHexColor(value) {
  return /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(String(value || '').trim());
}

function formatMsg(text) {
  // Escape first, then apply markdown-like formatting so model output (or a
  // geocoder string) can never inject HTML or event handlers.
  return escapeHtml(text)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/\n/g, '<br>');
}

function showTyping() {
  const wrap = document.createElement('div');
  wrap.id = 'typing-indicator';
  const lbl = document.createElement('div');
  lbl.className = 'msg-label';
  lbl.textContent = 'Maña AI';
  wrap.appendChild(lbl);
  const el = document.createElement('div');
  el.className = 'msg bot typing';
  el.innerHTML = '<span class="dot"></span><span class="dot"></span><span class="dot"></span>';
  wrap.appendChild(el);
  const msgs = document.getElementById('chat-messages');
  msgs.appendChild(wrap);
  msgs.scrollTop = msgs.scrollHeight;
  return wrap;
}

function removeTyping() {
  const t = document.getElementById('typing-indicator');
  if (t) t.remove();
}


function extractLibraryBatchPlaces(rawText) {
  if (!rawText) return [];
  const lines = rawText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const places = [];
  const seen = new Set();

  for (const line of lines) {
    if (!/^barcelona\b/i.test(line)) continue;
    if (!/@/.test(line)) continue;

    let cleaned = line
      .replace(/\b\d{2,3}(?:\s*\d{2,3}){2,}\b/g, '')
      .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/ig, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (!cleaned) continue;

    cleaned = cleaned.replace(/^barcelona\s+/i, '').trim();
    if (!cleaned) continue;

    const place = cleaned + ', Barcelona';
    const key = place.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      places.push(place);
    }
  }

  return places;
}

// ═══════════════════════════════════════════════════════════════
// SMALL TALK — natural replies with zero API cost and zero network
// ═══════════════════════════════════════════════════════════════
function pickReply(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function matchSmallTalk(raw) {
  const en = typeof LANG !== 'undefined' && LANG === 'en';
  const c = String(raw).trim().toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[¡!¿?.,;:()"'“”]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const say = (es, eng) => pickReply(en ? eng : es);

  if (!c) return null;

  if (/^(hola|holi|buenas|buenos dias|buenas tardes|buenas noches|hey|hi|hello|que tal|saludos|ey)$/.test(c)) {
    return say(
      ['¡Hola! 👋 ¿Qué te apetece hacer en el mapa?', '¡Buenas! 😊 Dime qué quieres dibujar o buscar.', '¡Hola! ¿Te ayudo con el mapa?'],
      ['Hi! 👋 What would you like to do on the map?', 'Hey! 😊 Tell me what to draw or search for.', 'Hello! Need a hand with the map?']
    );
  }
  if (/^(como estas|como andas|que tal estas|how are you|hows it going|how are things)$/.test(c)) {
    return say(
      ['¡Muy bien, gracias! 😊 ¿Y tú? ¿Qué miramos en el mapa?', '¡Todo bien por aquí! ¿Qué quieres hacer?'],
      ['Doing great, thanks! 😊 How about you? What are we mapping?', 'All good here! What do you want to do?']
    );
  }
  if (/^(gracias|muchas gracias|te lo agradezco|thanks|thank you|thx)$/.test(c)) {
    return say(
      ['¡De nada! 😊', '¡A mandar! 🙌', 'Un placer.'],
      ['You’re welcome! 😊', 'Anytime! 🙌', 'My pleasure.']
    );
  }
  if (/^(adios|hasta luego|nos vemos|chao|bye|goodbye|see you)$/.test(c)) {
    return say(['¡Hasta luego! 👋', '¡Nos vemos! 😊'], ['See you! 👋', 'Bye! 😊']);
  }
  if (/^(quien eres|quien sos|que eres|who are you|what are you)$/.test(c)) {
    return say(
      ['Soy Maña AI, tu asistente de mapas 😊 Puedo añadir puntos, trazar rutas, medir distancias y cambiar el estilo del mapa. ¿Qué necesitas?'],
      ['I’m Maña AI, your map assistant 😊 I can add points, draw routes, measure distances and change the map style. What do you need?']
    );
  }
  if (/^(que puedes hacer|que sabes hacer|para que sirves|what can you do)$/.test(c)) {
    return say(
      ['Puedo añadir puntos y rutas, buscar lugares, medir distancias, cambiar a satélite o globo 3D y exportar el mapa. Prueba: «añade un punto en Barcelona».'],
      ['I can add points and routes, search places, measure distances, switch to satellite or 3D globe, and export the map. Try: “add a point in Barcelona”.']
    );
  }
  if (/^(eres real|eres una persona|eres un bot|are you real|are you human|are you a bot)$/.test(c)) {
    return say(
      ['Soy una IA, pero intento ayudarte como lo haría una persona 😊 ¿Qué necesitas?'],
      ['I’m an AI, but I try to help like a person would 😊 What do you need?']
    );
  }

  return null;
}

// ═══════════════════════════════════════════════════════════════
// ENHANCED REGEX FALLBACK (when no API key)
// ═══════════════════════════════════════════════════════════════
async function processRegex(cmd) {
  const raw = String(cmd || '').trim();
  const c0 = raw.toLowerCase();

  // Datos pegados (CSV/GeoJSON/URL): se resuelven en local, sin clave API.
  const importReq = _aiDetectImportInput(raw);
  if (importReq) return toolActions.import_data(importReq);

  // Conversational intents first: never geocode a greeting like "hola"
  const smallTalk = matchSmallTalk(raw);
  if (smallTalk) {
    await new Promise(r => setTimeout(r, 350 + Math.random() * 450));
    return { ok: true, msg: smallTalk };
  }

  // Compound sentence: «añade un punto en Tokio y pon el globo 3d».
  // Pull an explicit view clause out and keep the creation intent intact.
  let viewType = matchViewCommand(c0);
  let workCmd = raw;
  if (!viewType) {
    const split = extractViewClauses(raw);
    if (split.type) { viewType = split.type; workCmd = split.rest; }
  }
  let viewResult = null;
  if (viewType) {
    viewResult = toolActions.set_baselayer({ type: viewType });
    if (!workCmd || !workCmd.trim()) return viewResult;
  }

  const result = await processRegexIntent(workCmd);
  if (viewResult) {
    if (!result.ok) {
      if (result.chips && result.chips.length) {
        viewResult.chips = (viewResult.chips || []).concat(result.chips);
      }
      return viewResult;
    }
    result.msg = result.msg ? result.msg + '\n' + viewResult.msg : viewResult.msg;
    result.chips = (result.chips || []).concat(viewResult.chips || []);
  }
  return result;
}

async function processRegexIntent(cmd) {
  const c = cmd.toLowerCase().trim();

  // Batch import: libraries list to map
  if (/representa .*bibliotecas?.*mapa/i.test(cmd) || /bibliotecas?.*mapa/i.test(cmd)) {
    const places = extractLibraryBatchPlaces(cmd);
    if (places.length) return toolActions.add_multiple_points({ places });
  }

  // Help
  if (/^(ayuda|help|comandos|\?)$/.test(c)) return toolActions.help();

  // Clear
  if (/borra(r)? (todo|el mapa|todo el mapa)/.test(c) || c === 'limpiar' || c === 'clear' || /clear (all|the map|everything)/.test(c)) return toolActions.clear_map();

  // AI-11: punto por coordenadas y edición de features por nombre
  const featureCmd = _aiResolveLocalFeatureCommand(cmd);
  if (featureCmd) return featureCmd;

  // Map info
  if (/estado|info del mapa|status|resumen|map info|summary/.test(c)) return toolActions.get_map_info();

  // Base layers (anchored: never hijack «punto en Tokio y pon el globo 3d»)
  const directView = matchViewCommand(c);
  if (directView) return toolActions.set_baselayer({ type: directView });

  // Color (explicit commands only: «color rojo», «cambia el color a azul»)
  const localColor = matchLocalColorCommand(c);
  if (localColor) return toolActions.set_color({ color: localColor.token });

  // Marker type
  const markerTypeCmd = matchMarkerCommand(c);
  if (markerTypeCmd) return toolActions.set_marker_type({ type: markerTypeCmd });

  // Tools
  if (/mide|distancia|regla|ruler|measure/.test(c)) return toolActions.measure_distance();
  if (/herramienta (de )?punto|activar? punto|point tool|draw point/.test(c)) return toolActions.set_draw_tool({ tool: 'punto' });
  if (/herramienta (de )?l[ií]nea|activar? l[ií]nea|line tool|draw line/.test(c)) return toolActions.set_draw_tool({ tool: 'línea' });
  if (/herramienta (de )?pol[ií]gono|activar? pol[ií]gono|polygon tool|draw polygon/.test(c)) return toolActions.set_draw_tool({ tool: 'polígono' });

  // Zoom
  if (/acerca|zoom in|más cerca/.test(c)) return toolActions.zoom({ direction: 'in' });
  if (/aleja|zoom out|más lejos/.test(c)) return toolActions.zoom({ direction: 'out' });

  // Export
  const expM = c.match(/export(?:a|ar|)\s+(?:como|as)?\s*(.+)/i);
  if (expM) return toolActions.export_map({ format: expM[1].trim() });

  // Creation intents may carry a colour («un punto rojo», «una línea azul»):
  // extract it before matching so it colours the new feature instead of
  // being swallowed as part of the place name.
  const colorReq = extractColorFromText(cmd);
  const nameReq = _aiExtractNamePhrase(colorReq.cleaned);
  const creationCmd = nameReq.cleaned;
  const creationLower = creationCmd.toLowerCase();

  // Route
  const routeM = creationCmd.match(/(?:ruta|route)\s+(?:de|from)?\s*(.+?)\s+(?:a|hasta|to)\s+(.+)/i);
  if (routeM) return toolActions.draw_route({ from: routeM[1], to: routeM[2], color: colorReq.color });

  // Center
  const centerM = c.match(/(?:centra(?:r)?(?:\s+(?:el\s+)?mapa)?|center(?:\s+(?:the\s+)?map)?)\s+(?:en|on|in)?\s*(.+)/);
  if (centerM) return toolActions.center_map({ place: centerM[1] });

  // Multiple points
  const multiM = creationCmd.match(/(?:marca|pon|añade|dibuja|add|place|mark)\s+(?:puntos?|points?)?\s*(?:en|in)?\s*(.+,\s*.+)/i);
  if (multiM) {
    const places = multiM[1].split(/\s*[,y]\s*/).map(s => s.trim()).filter(Boolean);
    if (places.length > 1) return toolActions.add_multiple_points({ places, color: colorReq.color });
  }

  // Draw area/polygon
  const areaM = creationCmd.match(/(?:dibuja|traza|crea)\s+(?:un\s+)?(?:área|zona|círculo|radio)\s+(?:de\s+)?(\d+)\s*km\s+(?:en|alrededor de|sobre)\s+(.+)/i);
  if (areaM) return toolActions.draw_polygon({ place: areaM[2], radius_km: +areaM[1], color: colorReq.color });
  const area2M = creationCmd.match(/(?:dibuja|traza|crea)\s+(?:un\s+)?(?:área|zona|polígono)\s+(?:en|sobre|de)\s+(.+)/i);
  if (area2M) return toolActions.draw_polygon({ place: area2M[1], color: colorReq.color });

  // Draw line
  const lineM = creationCmd.match(/(?:dibuja|traza)\s+(?:una?\s+)?l[ií]nea\s+(?:entre|de)\s+(.+?)\s+(?:y|a|hasta)\s+(.+)/i);
  if (lineM) return toolActions.draw_line({ from: lineM[1], to: lineM[2], color: colorReq.color });

  // Add point
  const ptM = creationCmd.match(/(?:dibuja|añade|pon|marca|agrega|punto|add|place|put)\s+(?:un\s+|a\s+)?(?:punto|point|marker)?\s*(?:en|sobre|de|in|at|on)\s+(.+)/i);
  if (ptM) return toolActions.add_point({ place: ptM[1], name: nameReq.name, color: colorReq.color });

  // Search places
  const searchM = c.match(/(?:busca|encuentra|search)\s+(.+)/i);
  if (searchM) return toolActions.search_places({ query: searchM[1] });

  // Location info
  const infoM = c.match(/(?:info(?:rmación)?|datos|dónde|donde)\s+(?:de|sobre|está)?\s*(.+)/i);
  if (infoM) return toolActions.get_location_info({ place: infoM[1] });

  // Fallback: try as place name to add point
  if (creationLower.length > 2 && creationLower.length < 60 && !/[?!¿¡]/.test(creationLower)) {
    const res = await geocode(creationCmd);
    if (res.length) {
      return toolActions.add_point({ place: creationCmd, color: colorReq.color });
    }
  }

  return {
    ok: false,
    msg: window.t('ai_not_understood')
  };
}

// ═══════════════════════════════════════════════════════════════
// AI CHAT (OpenAI-compatible with function calling)
// ═══════════════════════════════════════════════════════════════
// ═══════════════════════════════════════════════════════════════
// AI-07: COMPACT MAP CONTEXT (bounded) + ON-DEMAND EXPANSION
// ═══════════════════════════════════════════════════════════════
const AI_MAP_CONTEXT_SAMPLE_SIZE = 5;
const AI_MAP_CONTEXT_MAX_LAYERS = 12;

function _aiTruncateText(value, max) {
  var text = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  var limit = max || 80;
  if (text.length > limit) text = text.slice(0, Math.max(0, limit - 1)) + '…';
  return text;
}

function _aiGeometryClass(type) {
  var t = String(type || '');
  if (/point/i.test(t)) return 'point';
  if (/line/i.test(t)) return 'line';
  if (/polygon/i.test(t)) return 'polygon';
  return 'other';
}

function _aiMapTitle() {
  try {
    if (typeof getProjectName === 'function') {
      var name = getProjectName();
      if (name) return _aiTruncateText(name, 100);
    }
  } catch (e) {}
  var input = typeof document !== 'undefined' ? document.getElementById('project-name-input') : null;
  var value = input && input.value ? input.value.trim() : '';
  if (value) return _aiTruncateText(value, 100);
  try { return _aiTruncateText(window.t('map_name_placeholder'), 100); } catch (e) { return ''; }
}

function _aiFeatureLayerName(feature) {
  var props = (feature && feature.properties) || {};
  if (props._manaGroupName) return _aiTruncateText(props._manaGroupName, 60);
  if (props._manaGroupId != null && typeof _manaGroupMeta !== 'undefined' && _manaGroupMeta[props._manaGroupId]) {
    return _aiTruncateText(_manaGroupMeta[props._manaGroupId].name || String(props._manaGroupId), 60);
  }
  return '';
}

function _aiCollectMapEntries() {
  // La fuente de verdad es getCurrentGeoJSON(); si hay grupos, se etiqueta cada
  // feature con su capa usando el mismo orden de drawnItems.
  var features = [];
  try {
    if (typeof getCurrentGeoJSON === 'function') {
      var geo = getCurrentGeoJSON();
      if (geo && Array.isArray(geo.features)) features = geo.features;
    }
  } catch (e) {}

  // Respaldo para entornos donde drawnItems existe pero no getCurrentGeoJSON.
  if (!features.length) {
    try {
      if (typeof drawnItems !== 'undefined' && drawnItems && typeof drawnItems.eachLayer === 'function') {
        drawnItems.eachLayer(function (layer) {
          if (!layer || typeof layer.toGeoJSON !== 'function') return;
          try {
            var f = layer.toGeoJSON();
            if (!f || !f.geometry) return;
            f.properties = f.properties || {};
            if (!f.properties._manaName && !f.properties.name && layer._manaName) {
              f.properties._manaName = layer._manaName;
            }
            features.push(f);
          } catch (e) {}
        });
      }
    } catch (e) {}
  }

  var drawnLayerNames = [];
  try {
    if (typeof drawnItems !== 'undefined' && drawnItems && typeof drawnItems.eachLayer === 'function') {
      drawnItems.eachLayer(function (layer) {
        var name = '';
        if (layer && layer._manaGroupName) name = layer._manaGroupName;
        else if (layer && layer._manaGroupId != null && typeof _manaGroupMeta !== 'undefined' && _manaGroupMeta[layer._manaGroupId]) {
          name = _manaGroupMeta[layer._manaGroupId].name || String(layer._manaGroupId);
        }
        drawnLayerNames.push(_aiTruncateText(name, 60));
      });
    }
  } catch (e) {}

  var sameShape = drawnLayerNames.length === features.length;
  return features.map(function (feature, index) {
    var layer = _aiFeatureLayerName(feature) || (sameShape ? drawnLayerNames[index] : '');
    return { feature: feature, layer: layer || '' };
  });
}

function buildCompactMapContext() {
  var entries = _aiCollectMapEntries();
  var typeCounts = {};
  var kindCounts = { point: 0, line: 0, polygon: 0 };
  entries.forEach(function (entry) {
    var type = (entry.feature && entry.feature.geometry && entry.feature.geometry.type) || 'Unknown';
    typeCounts[type] = (typeCounts[type] || 0) + 1;
    var kind = _aiGeometryClass(type);
    if (Object.prototype.hasOwnProperty.call(kindCounts, kind)) kindCounts[kind]++;
  });

  var layers = [];
  var activeLayer = null;
  var layersTruncated = false;
  try {
    if (typeof _manaGroupMeta !== 'undefined' && _manaGroupMeta) {
      Object.keys(_manaGroupMeta).forEach(function (gid) {
        var meta = _manaGroupMeta[gid] || {};
        var info = {
          name: _aiTruncateText(meta.name || ('#' + gid), 60),
          type: _aiGeometryClass(meta.geometryType || ''),
          count: Array.isArray(meta.allLayers) ? meta.allLayers.length : 0,
          visible: meta.visible !== false,
        };
        var isActive = typeof _activeGroupId !== 'undefined' && _activeGroupId != null && String(_activeGroupId) === String(gid);
        if (isActive) {
          info.active = true;
          activeLayer = info.name;
        }
        if (layers.length < AI_MAP_CONTEXT_MAX_LAYERS) layers.push(info);
        else layersTruncated = true;
      });
    }
  } catch (e) {}

  // Sin metadatos de grupo, agrupa por el nombre de capa que traigan las features.
  if (!layers.length) {
    var derived = {};
    entries.forEach(function (entry) {
      if (!entry.layer) return;
      derived[entry.layer] = (derived[entry.layer] || 0) + 1;
    });
    Object.keys(derived).forEach(function (name) {
      if (layers.length < AI_MAP_CONTEXT_MAX_LAYERS) layers.push({ name: _aiTruncateText(name, 60), count: derived[name] });
      else layersTruncated = true;
    });
  }

  var sample = entries.slice(0, AI_MAP_CONTEXT_SAMPLE_SIZE).map(function (entry) {
    var f = entry.feature || {};
    var props = f.properties || {};
    var item = {
      name: _aiTruncateText(props._manaName || props.name || window.t('generic_element'), 60),
      type: (f.geometry && f.geometry.type) || 'Unknown',
    };
    if (entry.layer) item.layer = entry.layer;
    return item;
  });

  var summary = {
    title: _aiMapTitle(),
    total: entries.length,
    counts: kindCounts,
    types: typeCounts,
    layers: layers,
    activeLayer: activeLayer,
    sample: sample,
    expandTool: 'get_map_features',
  };
  if (layersTruncated) summary.layersTruncated = true;
  if (entries.length > sample.length) summary.sampleTruncated = true;
  return summary;
}

function _aiDynamicSystemPrompt() {
  var mapContext = '{}';
  try { mapContext = JSON.stringify(buildCompactMapContext()); } catch (e) {}
  var expandHint = window.t('ai_map_context_expand') || '';
  return SYSTEM_PROMPT + '\n\n' + window.t('ai_tone_persona') + '\n\n' +
    window.t('ai_truth_hint') + '\n\n' +
    window.t('ai_map_context') + mapContext + (expandHint ? ' ' + expandHint : '');
}

function _parseToolArgs(raw) {
  if (raw == null || raw === '') return { ok: true, args: {} };
  if (typeof raw === 'object' && !Array.isArray(raw)) return { ok: true, args: raw };
  try {
    const parsed = JSON.parse(String(raw));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, args: {} };
    }
    return { ok: true, args: parsed };
  } catch (e) {
    return { ok: false, args: {} };
  }
}

// ═══════════════════════════════════════════════════════════════
// AI-09: FRIENDLY ERRORS, RETRY/BACKOFF, ABORT AND STREAMING
// ═══════════════════════════════════════════════════════════════
const AI_RETRY_MAX = 2;
const AI_RETRY_CAP_MS = 8000;

function _aiErr(code, extra) {
  const err = new Error(code);
  err.name = 'AIError';
  err.code = code;
  if (extra) Object.assign(err, extra);
  return err;
}

function _aiRetryBaseMs() {
  try {
    if (typeof window !== 'undefined' && typeof window.MANA_AI_RETRY_BASE_MS === 'number' && window.MANA_AI_RETRY_BASE_MS >= 0) {
      return window.MANA_AI_RETRY_BASE_MS;
    }
  } catch (e) {}
  return 400;
}

function _aiStatusCodeCode(status) {
  if (status === 401 || status === 403) return 'auth';
  if (status === 429) return 'rate_limit';
  if (status >= 500) return 'server';
  if (status >= 400) return 'bad_request';
  return 'unknown';
}

function _aiStatusRetryable(status) {
  return status === 408 || status === 429 || status >= 500;
}

function _aiRetryAfterMs(resp) {
  try {
    const headers = resp && resp.headers;
    const raw = headers && typeof headers.get === 'function' ? headers.get('retry-after') : null;
    if (raw == null || raw === '') return null;
    const seconds = Number(raw);
    if (isFinite(seconds)) return Math.max(0, Math.min(AI_RETRY_CAP_MS, seconds * 1000));
    const date = Date.parse(raw);
    if (!isNaN(date)) return Math.max(0, Math.min(AI_RETRY_CAP_MS, date - Date.now()));
  } catch (e) {}
  return null;
}

function _aiSleep(ms, signal) {
  return new Promise(function (resolve, reject) {
    if (signal && signal.aborted) { reject(_aiErr('aborted')); return; }
    const timer = setTimeout(function () {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, Math.max(0, ms || 0));
    function onAbort() {
      clearTimeout(timer);
      reject(_aiErr('aborted'));
    }
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
  });
}

function _aiIsAbort(err, signal) {
  if (signal && signal.aborted) return true;
  if (!err) return false;
  return err.name === 'AbortError' || err.code === 20 || (err.name === 'AIError' && err.code === 'aborted');
}

function _aiErrorFromPayload(data) {
  if (!data || !data.error) return null;
  const raw = data.error;
  const status = Number(raw && (raw.status || raw.code));
  if (status === 401 || status === 403) return _aiErr('auth', { status: status });
  if (status === 429) return _aiErr('rate_limit', { status: status });
  if (status >= 500) return _aiErr('server', { status: status });
  if (status >= 400) return _aiErr('bad_request', { status: status });
  return _aiErr('server');
}

function _aiErrorInfo(err) {
  let code = '';
  if (err && err.name === 'AIError' && err.code) code = err.code;
  else if (err && (err.name === 'AbortError' || err.code === 20)) code = 'aborted';
  else if (err && err.name === 'SyntaxError') code = 'parse';
  else if (err && err.name === 'TypeError') code = 'network';
  else code = 'unknown';
  const keys = {
    auth: 'ai_error_auth',
    rate_limit: 'ai_error_rate_limit',
    server: 'ai_error_server',
    network: 'ai_error_network',
    parse: 'ai_error_parse',
    bad_request: 'ai_error_bad_request',
    aborted: 'ai_cancelled',
    unknown: 'ai_error_unknown'
  };
  const retryable = code !== 'aborted' && code !== 'auth' && code !== 'bad_request';
  return { code: code, key: keys[code] || keys.unknown, retryable: retryable };
}

function _aiFailureResult(info, userText) {
  const isAbort = info.code === 'aborted';
  const msg = isAbort ? t('ai_cancelled') : '⚠️ ' + t(info.key);
  const retryable = !isAbort && info.retryable !== false;
  return {
    ok: false,
    error: info.code,
    retryable: retryable,
    retryText: retryable ? userText : null,
    msg: msg,
    chips: [_aiChip(isAbort ? t('ai_cancelled') : t('ai_error_chip'), isAbort ? 'info' : 'error')]
  };
}

async function _aiFetchWithRetry(url, init, opts) {
  opts = opts || {};
  const signal = opts.signal;
  let attempt = 0;
  while (true) {
    if (signal && signal.aborted) throw _aiErr('aborted');
    let resp;
    try {
      resp = await fetch(url, init);
    } catch (e) {
      if (_aiIsAbort(e, signal)) throw _aiErr('aborted');
      if (attempt < AI_RETRY_MAX) {
        const wait = Math.min(AI_RETRY_CAP_MS, _aiRetryBaseMs() * Math.pow(2, attempt));
        attempt++;
        await _aiSleep(wait, signal);
        continue;
      }
      throw _aiErr('network');
    }
    if (resp && resp.ok) return resp;
    const status = (resp && typeof resp.status === 'number') ? resp.status : 0;
    const code = _aiStatusCodeCode(status);
    if (_aiStatusRetryable(status) && attempt < AI_RETRY_MAX) {
      let wait = _aiRetryAfterMs(resp);
      if (wait == null) wait = Math.min(AI_RETRY_CAP_MS, _aiRetryBaseMs() * Math.pow(2, attempt));
      attempt++;
      await _aiSleep(wait, signal);
      continue;
    }
    throw _aiErr(code, { status: status });
  }
}

async function _aiReadJsonResponse(resp) {
  let data;
  try {
    data = await resp.json();
  } catch (e) {
    if (_aiIsAbort(e)) throw _aiErr('aborted');
    throw _aiErr('parse');
  }
  if (!data || typeof data !== 'object') throw _aiErr('parse');
  return data;
}

function _aiSupportsStreaming(settings) {
  const provider = String((settings && settings.provider) || '').toLowerCase();
  if (provider === 'anthropic' || provider === 'openai' || provider === 'groq' || provider === 'together') return true;
  return !!(settings && settings.stream === true);
}

function _aiStreamResponse(resp) {
  if (!resp || !resp.body || typeof resp.body.getReader !== 'function') return false;
  let ct = '';
  try {
    ct = resp.headers && typeof resp.headers.get === 'function' ? String(resp.headers.get('content-type') || '') : '';
  } catch (e) {}
  ct = ct.toLowerCase();
  if (ct.indexOf('event-stream') !== -1) return true;
  if (ct.indexOf('application/json') !== -1) return false;
  return true;
}

async function _aiConsumeSSE(resp, signal, onEvent) {
  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let raw = '';
  let sawData = false;
  try {
    while (true) {
      if (signal && signal.aborted) throw _aiErr('aborted');
      let chunk;
      try { chunk = await reader.read(); }
      catch (e) {
        if (_aiIsAbort(e, signal)) throw _aiErr('aborted');
        throw _aiErr('network');
      }
      if (!chunk || chunk.done) break;
      const text = typeof chunk.value === 'string' ? chunk.value : decoder.decode(chunk.value, { stream: true });
      raw += text;
      buffer += text;
      const parts = buffer.split(/\r?\n/);
      buffer = parts.pop();
      for (let i = 0; i < parts.length; i++) {
        const line = parts[i].trim();
        if (line.indexOf('data:') !== 0) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        let evt = null;
        try { evt = JSON.parse(payload); } catch (e) { continue; }
        sawData = true;
        onEvent(evt);
      }
    }
    const tailText = (buffer + (typeof decoder.decode === 'function' ? decoder.decode() : '')).trim();
    if (tailText.indexOf('data:') === 0) {
      const payload = tailText.slice(5).trim();
      if (payload && payload !== '[DONE]') {
        try { const evt = JSON.parse(payload); sawData = true; onEvent(evt); } catch (e) {}
      }
    }
  } finally {
    try { if (reader.releaseLock) reader.releaseLock(); } catch (e) {}
  }
  return { sawData: sawData, raw: raw };
}

async function _aiReadOpenAIStream(resp, opts) {
  const signal = opts && opts.signal;
  const onDelta = opts && typeof opts.onDelta === 'function' ? opts.onDelta : null;
  let content = '';
  const toolCalls = {};
  const result = await _aiConsumeSSE(resp, signal, function (evt) {
    if (!evt) return;
    const payloadErr = _aiErrorFromPayload(evt);
    if (payloadErr) throw payloadErr;
    const choice = evt.choices && evt.choices[0];
    if (!choice) return;
    const delta = choice.delta || choice.message || {};
    if (typeof delta.content === 'string' && delta.content) {
      content += delta.content;
      if (onDelta) onDelta(content, delta.content);
    }
    if (Array.isArray(delta.tool_calls)) {
      delta.tool_calls.forEach(function (tc) {
        const idx = tc && tc.index != null ? tc.index : 0;
        if (!toolCalls[idx]) toolCalls[idx] = { id: (tc && tc.id) || ('call_' + idx), type: 'function', function: { name: '', arguments: '' } };
        const entry = toolCalls[idx];
        if (tc && tc.id) entry.id = tc.id;
        if (tc && tc.function) {
          if (tc.function.name) entry.function.name += tc.function.name;
          if (tc.function.arguments) entry.function.arguments += tc.function.arguments;
        }
      });
    }
  });
  if (!result.sawData) {
    if (result.raw) {
      try {
        const parsed = JSON.parse(result.raw);
        if (parsed && Array.isArray(parsed.choices)) return parsed;
        const err = _aiErrorFromPayload(parsed);
        if (err) throw err;
      } catch (e) {
        if (e && e.name === 'AIError') throw e;
      }
    }
    throw _aiErr('parse');
  }
  const msg = { role: 'assistant', content: content || null };
  const calls = Object.keys(toolCalls).sort(function (a, b) { return Number(a) - Number(b); }).map(function (k) { return toolCalls[k]; });
  if (calls.length) msg.tool_calls = calls;
  return { choices: [{ message: msg }] };
}

async function _aiReadAnthropicStream(resp, opts) {
  const signal = opts && opts.signal;
  const onDelta = opts && typeof opts.onDelta === 'function' ? opts.onDelta : null;
  let text = '';
  const blocks = {};
  const result = await _aiConsumeSSE(resp, signal, function (evt) {
    if (!evt) return;
    if (evt.type === 'error' || evt.error) {
      const err = _aiErrorFromPayload(evt.type === 'error' ? evt : { error: evt.error });
      throw err || _aiErr('server');
    }
    const idx = evt.index != null ? evt.index : 0;
    if (evt.type === 'content_block_start') {
      const cb = evt.content_block || {};
      if (cb.type === 'tool_use') {
        blocks[idx] = { type: 'tool_use', id: cb.id, name: cb.name, partial: '', input: cb.input && typeof cb.input === 'object' ? cb.input : {} };
      } else if (cb.type === 'text' && cb.text) {
        text += cb.text;
        if (onDelta) onDelta(text, cb.text);
      }
    } else if (evt.type === 'content_block_delta') {
      const d = evt.delta || {};
      if (d.type === 'text_delta' && d.text) {
        text += d.text;
        if (onDelta) onDelta(text, d.text);
      } else if (d.type === 'input_json_delta') {
        if (!blocks[idx]) blocks[idx] = { type: 'tool_use', id: 'tool_' + idx, name: '', partial: '', input: {} };
        blocks[idx].partial += d.partial_json || '';
      }
    }
  });
  if (!result.sawData) {
    if (result.raw) {
      try {
        const parsed = JSON.parse(result.raw);
        if (parsed && Array.isArray(parsed.content)) return _anthropicToOpenAI(parsed);
      } catch (e) {}
    }
    throw _aiErr('parse');
  }
  const content = [];
  if (text) content.push({ type: 'text', text: text });
  Object.keys(blocks).sort(function (a, b) { return Number(a) - Number(b); }).forEach(function (k) {
    const block = blocks[k];
    let input = block.input || {};
    if (block.partial) {
      try { input = JSON.parse(block.partial); } catch (e) { input = {}; }
    }
    content.push({ type: 'tool_use', id: block.id || ('tool_' + k), name: block.name, input: input });
  });
  return _anthropicToOpenAI({ content: content });
}

async function processAI(userText, opts) {
  opts = opts || {};
  const signal = opts.signal;
  const onText = typeof opts.onText === 'function' ? opts.onText : null;
  const settings = manaSettings();

  // AI-07: resumen compacto del mapa; el detalle completo se pide bajo demanda.
  chatHistory[0] = { role: 'system', content: _aiDynamicSystemPrompt() };

  chatHistory.push({ role: 'user', content: userText });

  // Keep history manageable (last 20 messages + system)
  if (chatHistory.length > 22) {
    chatHistory = [chatHistory[0], ...chatHistory.slice(-20)];
  }
  const cleanupFrom = chatHistory.length - 1;

  const callOpts = {
    signal: signal,
    onDelta: function (fullText) {
      if (!onText) return;
      if (signal && signal.aborted) return;
      try { onText(fullText); } catch (e) {}
    }
  };

  try {
    let response = await callAI(settings, chatHistory, callOpts);
    if (!response || !response.choices || !response.choices[0] || !response.choices[0].message) {
      throw _aiErr('parse');
    }
    let msg = response.choices[0].message;

    // Handle tool calls (may be multiple rounds)
    let rounds = 0;
    const toolChips = [];
    const toolResults = [];
    while (msg.tool_calls && msg.tool_calls.length && rounds < 5) {
      if (signal && signal.aborted) throw _aiErr('aborted');
      rounds++;
      chatHistory.push(msg);

      for (const tc of msg.tool_calls) {
        if (signal && signal.aborted) throw _aiErr('aborted');
        const fn = tc.function && tc.function.name;
        const parsed = _parseToolArgs(tc.function && tc.function.arguments);
        let result;
        if (!parsed.ok) {
          result = { ok: false, msg: window.t('ai_invalid_args') + (fn || ''), chips: [_aiChip(window.t('chip_tool_error', {tool: fn || ''}), 'error')] };
        } else if (toolActions[fn]) {
          result = await toolActions[fn](parsed.args);
        } else {
          result = { ok: false, msg: window.t('ai_func_unknown') + fn, chips: [_aiChip(window.t('chip_tool_error', {tool: fn || ''}), 'error')] };
        }
        toolResults.push(result);
        if (result && Array.isArray(result.chips)) toolChips.push(...result.chips);
        const forModel = Object.assign({}, result);
        delete forModel.chips;
        chatHistory.push({
          role: 'tool',
          tool_call_id: tc.id,
          content: JSON.stringify(forModel)
        });
      }

      // Refresca el resumen compacto tras las mutaciones de las tools.
      chatHistory[0] = { role: 'system', content: _aiDynamicSystemPrompt() };
      response = await callAI(settings, chatHistory, callOpts);
      if (!response || !response.choices || !response.choices[0] || !response.choices[0].message) {
        throw _aiErr('parse');
      }
      msg = response.choices[0].message;
    }

    let reply = msg.content;
    if (!reply) {
      const lastFail = toolResults.slice().reverse().find(r => r && r.ok === false);
      reply = (lastFail && lastFail.msg) || window.t('ai_done');
    }
    chatHistory.push({ role: 'assistant', content: reply });
    return { ok: true, msg: reply, chips: toolChips };

  } catch (err) {
    chatHistory.splice(cleanupFrom);
    const info = _aiErrorInfo(err);
    if (info.code !== 'aborted') {
      try { console.warn('[chat] AI error:', info.code, err && err.status ? err.status : ''); } catch (e) {}
    }
    return _aiFailureResult(info, userText);
  }
}

async function callAI(settings, messages, opts) {
  opts = opts || {};
  // ── Anthropic (Claude) — different API format ──
  if (settings.provider === 'anthropic') {
    return _callAnthropic(settings, messages, opts);
  }

  const headers = { 'Content-Type': 'application/json' };

  // All OpenAI-compatible providers use Bearer auth
  headers['Authorization'] = 'Bearer ' + settings.apiKey;

  const streaming = _aiSupportsStreaming(settings) && !opts.noStream;
  const body = {
    model: settings.model,
    messages: messages,
    tools: AI_TOOLS,
    tool_choice: 'auto',
    temperature: 0.3,
    max_tokens: 1024,
  };
  if (streaming) body.stream = true;

  // Groq: disable parallel tool calls (not supported on all models)
  if (settings.provider === 'groq') {
    body.parallel_tool_calls = false;
  }

  const resp = await _aiFetchWithRetry(settings.endpoint, {
    method: 'POST',
    headers: headers,
    body: JSON.stringify(body),
    signal: opts.signal
  }, opts);

  if (streaming && _aiStreamResponse(resp)) {
    return _aiReadOpenAIStream(resp, opts);
  }

  const data = await _aiReadJsonResponse(resp);
  const payloadErr = _aiErrorFromPayload(data);
  if (payloadErr) throw payloadErr;
  if (!Array.isArray(data.choices) || !data.choices[0]) throw _aiErr('parse');
  return data;
}

// ═══════════════════════════════════════════════════════════════
// ANTHROPIC ADAPTER
// Converts between Anthropic and OpenAI formats so the rest
// of the code (tool call loop, chat history) works unchanged.
// ═══════════════════════════════════════════════════════════════
function _anthropicConvertTools(openaiTools) {
  return openaiTools.map(function(t) {
    var fn = t.function;
    return { name: fn.name, description: fn.description || '', input_schema: fn.parameters || { type: 'object', properties: {} } };
  });
}

function _anthropicConvertMessages(messages) {
  var system = '';
  var out = [];
  messages.forEach(function(m) {
    if (m.role === 'system') {
      system += (system ? '\n' : '') + m.content;
    } else if (m.role === 'assistant' && m.tool_calls) {
      // OpenAI assistant with tool_calls → Anthropic content blocks
      var content = [];
      if (m.content) content.push({ type: 'text', text: m.content });
      m.tool_calls.forEach(function(tc) {
        var parsed = _parseToolArgs(tc.function && tc.function.arguments);
        content.push({
          type: 'tool_use',
          id: tc.id,
          name: tc.function && tc.function.name,
          input: parsed.ok ? parsed.args : {}
        });
      });
      out.push({ role: 'assistant', content: content });
    } else if (m.role === 'tool') {
      // OpenAI tool result → Anthropic tool_result.
      // Group all consecutive results from the same turn into one user message;
      // Anthropic rejects two consecutive user messages.
      var toolContent = m.content == null ? '' : (typeof m.content === 'string' ? m.content : JSON.stringify(m.content));
      var block = { type: 'tool_result', tool_use_id: m.tool_call_id, content: toolContent };
      var last = out[out.length - 1];
      var lastIsToolResults = last && last.role === 'user' && Array.isArray(last.content) &&
        last.content.length > 0 && last.content[0].type === 'tool_result';
      if (lastIsToolResults) {
        last.content.push(block);
      } else {
        out.push({ role: 'user', content: [block] });
      }
    } else {
      out.push({ role: m.role, content: m.content });
    }
  });
  return { system: system, messages: out };
}

function _anthropicToOpenAI(anthropicResp) {
  // Convert Anthropic response → OpenAI-compatible format
  var content = anthropicResp.content || [];
  var text = '';
  var toolCalls = [];
  content.forEach(function(block) {
    if (block.type === 'text') {
      text += block.text;
    } else if (block.type === 'tool_use') {
      toolCalls.push({
        id: block.id,
        type: 'function',
        function: { name: block.name, arguments: JSON.stringify(block.input || {}) }
      });
    }
  });
  var msg = { role: 'assistant', content: text || null };
  if (toolCalls.length) msg.tool_calls = toolCalls;
  return { choices: [{ message: msg }] };
}

async function _callAnthropic(settings, messages, opts) {
  opts = opts || {};
  var converted = _anthropicConvertMessages(messages);
  var streaming = _aiSupportsStreaming(settings) && !opts.noStream;

  var body = {
    model: settings.model,
    max_tokens: 1024,
    temperature: 0.3,
    tools: _anthropicConvertTools(AI_TOOLS),
    messages: converted.messages
  };
  if (converted.system) body.system = converted.system;
  if (streaming) body.stream = true;

  var resp = await _aiFetchWithRetry(settings.endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': settings.apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true'
    },
    body: JSON.stringify(body),
    signal: opts.signal
  }, opts);

  if (streaming && _aiStreamResponse(resp)) {
    return _aiReadAnthropicStream(resp, opts);
  }

  var data = await _aiReadJsonResponse(resp);
  var payloadErr = _aiErrorFromPayload(data);
  if (payloadErr) throw payloadErr;
  if (!data || !Array.isArray(data.content)) throw _aiErr('parse');
  return _anthropicToOpenAI(data);
}

// ═══════════════════════════════════════════════════════════════
// SEND MESSAGE
// ═══════════════════════════════════════════════════════════════
// ═══════════════════════════════════════════════════════════════
// CHAT INPUT HISTORY (↑ / ↓ navigation)
// ═══════════════════════════════════════════════════════════════
const CHAT_HISTORY_MAX = 50;
let _sentHistory = [];
let _historyIdx = -1;
let _historyDraft = '';

try {
  const stored = JSON.parse(localStorage.getItem('mana-chat-history') || '[]');
  if (Array.isArray(stored)) _sentHistory = stored.slice(-CHAT_HISTORY_MAX);
} catch(e) {}

function _saveChatHistory() {
  try { localStorage.setItem('mana-chat-history', JSON.stringify(_sentHistory)); } catch(e) {}
}

function _pushChatHistory(text) {
  if (!text) return;
  // Avoid duplicating the last entry
  if (_sentHistory.length && _sentHistory[_sentHistory.length - 1] === text) return;
  _sentHistory.push(text);
  if (_sentHistory.length > CHAT_HISTORY_MAX) _sentHistory.shift();
  _historyIdx = -1;
  _historyDraft = '';
  _saveChatHistory();
}

// ═══════════════════════════════════════════════════════════════
// SEND MESSAGE
// ═══════════════════════════════════════════════════════════════

// ═══════════════════════════════════════════════════════════════
// P2.7: CLICKABLE CHAT SUGGESTIONS
// ═══════════════════════════════════════════════════════════════
function sendChatSuggestion(text) {
  const input = document.getElementById('chat-input');
  input.value = text;
  sendMsg();
}

let chatBusy = false;
let _aiAbortController = null;

function _ensureChatStopButton() {
  let stop = document.getElementById('chat-stop');
  if (stop) {
    stop.onclick = stopAIResponse;
    return stop;
  }
  const send = document.getElementById('chat-send');
  if (!send || !send.parentNode) return null;
  stop = document.createElement('button');
  stop.id = 'chat-stop';
  stop.type = 'button';
  stop.className = 'chat-stop';
  stop.hidden = true;
  stop.textContent = t('ai_stop');
  stop.setAttribute('aria-label', t('ai_stop'));
  stop.onclick = stopAIResponse;
  send.parentNode.insertBefore(stop, send);
  return stop;
}

function _setChatStopVisible(visible) {
  const stop = _ensureChatStopButton();
  if (!stop) return;
  stop.hidden = !visible;
  stop.classList.toggle('is-visible', !!visible);
  if (visible) {
    const label = t('ai_stop');
    stop.textContent = label;
    stop.setAttribute('aria-label', label);
  }
}

function stopAIResponse() {
  if (_aiAbortController && !_aiAbortController.signal.aborted) {
    try { _aiAbortController.abort(); } catch (e) {}
  }
}

function _addRetryAction(retryText) {
  const msgs = document.getElementById('chat-messages');
  if (!msgs || !retryText) return null;
  const row = document.createElement('div');
  row.className = 'chat-retry-row';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'chat-retry-btn';
  btn.textContent = t('ai_retry');
  btn.setAttribute('aria-label', t('ai_retry'));
  btn.addEventListener('click', function () {
    if (chatBusy) return;
    if (row.parentNode) row.parentNode.removeChild(row);
    sendMsg(retryText);
  });
  row.appendChild(btn);
  msgs.appendChild(row);
  msgs.scrollTop = msgs.scrollHeight;
  return row;
}

async function sendMsg(textOverride) {
  if (chatBusy) return;
  const input = document.getElementById('chat-input');
  let text;
  if (typeof textOverride === 'string') {
    text = textOverride.trim();
  } else {
    text = input ? input.value.trim() : '';
  }
  if (!text) return;

  const looksBulk = /^[\[{]/.test(text) || (typeof looksLikeImportData === 'function' && looksLikeImportData(text));
  if (typeof textOverride !== 'string') {
    // No guardamos en el historial del chat volcados grandes de datos.
    if (!looksBulk) _pushChatHistory(text);
    if (input) {
      input.value = '';
      input.style.height = 'auto';
    }
  }
  addMsg(looksBulk ? t('import_paste_user_msg') : text, true);

  // ── Try local command first (zero network calls) ──
  const localResult = await parseLocalCommand(text);
  if (localResult) {
    addMsg(localResult.msg, false);
    addChatChips(localResult.chips);
    return;
  }

  chatBusy = true;
  const useAI = hasAIKey();
  _setChatStopVisible(useAI);
  const typing = showTyping();
  const msgs = document.getElementById('chat-messages');
  let controller = null;
  let liveEl = null;

  const updateLive = function (accum) {
    if (!liveEl) {
      removeTyping();
      liveEl = addMsg('', false);
      if (liveEl) liveEl.classList.add('streaming');
    }
    if (liveEl) {
      liveEl.innerHTML = formatMsg(accum || '');
      if (msgs) msgs.scrollTop = msgs.scrollHeight;
    }
  };

  let result;
  try {
    if (useAI) {
      controller = new AbortController();
      _aiAbortController = controller;
      result = await processAI(text, { signal: controller.signal, onText: updateLive });
    } else {
      result = await processRegex(text);
    }
  } catch (err) {
    result = _aiFailureResult(_aiErrorInfo(err), text);
  } finally {
    removeTyping();
    chatBusy = false;
    _setChatStopVisible(false);
    if (_aiAbortController === controller) _aiAbortController = null;
  }

  if (!result) result = { ok: false, msg: t('ai_error_unknown') };

  if (result.error === 'aborted') {
    if (liveEl && liveEl.parentNode) {
      const wrap = liveEl.parentNode;
      if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
    }
    addMsg(result.msg, false);
    addChatChips(result.chips);
    return;
  }

  if (liveEl) {
    liveEl.classList.remove('streaming');
    liveEl.innerHTML = formatMsg(result.msg || '');
  } else {
    addMsg(result.msg || '', false);
  }
  addChatChips(result && result.chips);
  if (result && result.retryable && result.retryText) {
    _addRetryAction(result.retryText);
  }
}

document.getElementById('chat-send').onclick = sendMsg;
_ensureChatStopButton();

document.getElementById('chat-input').addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMsg(); return; }

  // ↑ / ↓ history navigation
  if (e.key === 'ArrowUp' && !_sentHistory.length) return;
  if (e.key === 'ArrowUp') {
    e.preventDefault();
    const input = document.getElementById('chat-input');
    if (_historyIdx === -1) _historyDraft = input.value;
    if (_historyIdx < _sentHistory.length - 1) {
      _historyIdx++;
      input.value = _sentHistory[_sentHistory.length - 1 - _historyIdx];
    }
    return;
  }
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    const input = document.getElementById('chat-input');
    if (_historyIdx > 0) {
      _historyIdx--;
      input.value = _sentHistory[_sentHistory.length - 1 - _historyIdx];
    } else if (_historyIdx === 0) {
      _historyIdx = -1;
      input.value = _historyDraft;
    }
    return;
  }
});

document.getElementById('chat-input').addEventListener('input', function() {
  this.style.height = 'auto';
  this.style.height = Math.min(this.scrollHeight, 100) + 'px';
  // Reset history navigation when user types
  _historyIdx = -1;
});

// ═══════════════════════════════════════════════════════════════
// AI-10: PASTE DATA MODAL (CSV / GeoJSON / URL, works without API key)
// ═══════════════════════════════════════════════════════════════
function _showPasteDataError(msg) {
  const el = document.getElementById('paste-data-error');
  if (!el) return;
  if (!msg) {
    el.hidden = true;
    el.textContent = '';
    return;
  }
  el.hidden = false;
  el.textContent = msg;
}

function openPasteData() {
  const modal = document.getElementById('paste-data-modal');
  if (!modal) return;
  _showPasteDataError('');
  modal.classList.add('open');
  const input = document.getElementById('paste-data-input');
  if (input) setTimeout(function () { try { input.focus(); } catch (e) {} }, 40);
}

function closePasteData() {
  const modal = document.getElementById('paste-data-modal');
  if (modal) modal.classList.remove('open');
  _showPasteDataError('');
}

async function submitPasteData() {
  const input = document.getElementById('paste-data-input');
  const text = input ? String(input.value || '').trim() : '';
  if (!text) {
    _showPasteDataError(t('import_paste_empty'));
    return;
  }
  if (chatBusy) return;
  _showPasteDataError('');
  closePasteData();
  if (input) {
    input.value = '';
    input.style.height = 'auto';
  }
  addMsg(t('import_paste_user_msg'), true);
  let result;
  try {
    result = await toolActions.import_data({ data: text });
  } catch (err) {
    result = { ok: false, msg: (err && err.message) || t('import_error'), chips: [_aiChip(t('chip_import_error'), 'error')] };
  }
  addMsg((result && result.msg) || '', false);
  addChatChips(result && result.chips);
}

// ═══════════════════════════════════════════════════════════════
// SETTINGS MODAL
// ═══════════════════════════════════════════════════════════════
function openAISettings(force) {
  const s = manaSettings();
  document.getElementById('ai-provider').value = s.provider;
  document.getElementById('ai-key').value = s.apiKey;
  document.getElementById('ai-model').value = s.model;
  document.getElementById('ai-endpoint').value = s.endpoint;
  toggleEndpointField(s.provider);
  document.getElementById('ai-settings-modal').classList.add('open');
}

function closeAISettings() {
  document.getElementById('ai-settings-modal').classList.remove('open');
}

function saveAISettings() {
  const provider = document.getElementById('ai-provider').value;
  const apiKey = document.getElementById('ai-key').value.trim();
  const model = document.getElementById('ai-model').value.trim();
  const endpoint = document.getElementById('ai-endpoint').value.trim();
  saveSettings({ provider, apiKey, model, endpoint });
  closeAISettings();
  updateAIBadge();
  if (apiKey) {
    addMsg(t('ai_configured') + ' **' + provider + '** / ' + model + '. ' + t('ai_configured_suffix'), false);
  }
  // Update pro indicator
  if (typeof updateProIndicator === 'function') updateProIndicator();
}

function toggleEndpointField(provider) {
  const row = document.getElementById('ai-endpoint-row');
  const endpointInput = document.getElementById('ai-endpoint');
  const modelInput = document.getElementById('ai-model');
  if (provider === 'openai') {
    row.style.display = 'none';
    endpointInput.value = 'https://api.openai.com/v1/chat/completions';
    modelInput.placeholder = 'gpt-4o-mini';
  } else if (provider === 'groq') {
    row.style.display = 'none';
    endpointInput.value = 'https://api.groq.com/openai/v1/chat/completions';
    modelInput.placeholder = 'llama-3.3-70b-versatile';
    if (!modelInput.value || modelInput.value.startsWith('gpt')) modelInput.value = 'llama-3.3-70b-versatile';
  } else if (provider === 'anthropic') {
    row.style.display = 'none';
    endpointInput.value = 'https://api.anthropic.com/v1/messages';
    modelInput.placeholder = 'claude-sonnet-4-20250514';
    if (!modelInput.value || modelInput.value.startsWith('gpt') || modelInput.value.startsWith('llama') || modelInput.value.startsWith('meta'))
      modelInput.value = 'claude-sonnet-4-20250514';
  } else if (provider === 'together') {
    row.style.display = 'none';
    endpointInput.value = 'https://api.together.xyz/v1/chat/completions';
    modelInput.placeholder = 'meta-llama/Llama-3-70b-chat-hf';
    if (!modelInput.value || modelInput.value.startsWith('gpt')) modelInput.value = 'meta-llama/Llama-3-70b-chat-hf';
  } else {
    row.style.display = 'block';
    endpointInput.placeholder = 'https://your-api.com/v1/chat/completions';
  }
}

function updateAIBadge() {
  const badge = document.getElementById('ai-status-badge');
  if (badge) badge.classList.toggle('active', hasAIKey());
}

// Init badge on load
document.addEventListener('DOMContentLoaded', updateAIBadge);
setTimeout(updateAIBadge, 100);
