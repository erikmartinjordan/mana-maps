// ── chat.js ─ AI-powered chat with function calling + enhanced fallback ──

// ═══════════════════════════════════════════════════════════════
// SETTINGS (persisted in localStorage or sessionStorage)
// ═══════════════════════════════════════════════════════════════
const MANA_DEFAULTS = {
  provider: 'openai',
  apiKey: '',
  model: 'gpt-4o-mini',
  endpoint: 'https://api.openai.com/v1/chat/completions',
};
const MANA_SETTINGS_KEY = 'mana_ai_settings';
const MANA_PROXY_PROVIDER = 'mana';
const MANA_PROXY_ENDPOINT_DEFAULT = 'https://us-central1-mana-maps-pro-f2177.cloudfunctions.net/aiProxy';

function isProxyAI(settings) {
  if (!settings) return false;
  const provider = String(settings.provider || '').toLowerCase();
  return provider === MANA_PROXY_PROVIDER || provider === 'proxy' || provider === 'server';
}

function _aiProxyEndpoint(settings) {
  try {
    if (typeof window !== 'undefined') {
      if (window.MANA_AI_PROXY_URL) return String(window.MANA_AI_PROXY_URL);
      const cfg = window.ManaFirebase && typeof window.ManaFirebase.getConfig === 'function'
        ? window.ManaFirebase.getConfig()
        : null;
      if (cfg && cfg.projectId) {
        const region = window.MANA_AI_PROXY_REGION || 'us-central1';
        const fn = window.MANA_AI_PROXY_FUNCTION || 'aiProxy';
        return 'https://' + region + '-' + cfg.projectId + '.cloudfunctions.net/' + fn;
      }
    }
  } catch (e) {}
  return MANA_PROXY_ENDPOINT_DEFAULT;
}

// Legacy versions stored the key in base64, which is not encryption. New
// saves store it as plain text and mark `keyEncoding: 'plain'` so the value
// is never mistaken for protected. We still decode legacy entries.
function _parseStoredSettings(raw) {
  if (!raw) return null;
  const obj = JSON.parse(raw);
  if (!obj || typeof obj !== 'object') return null;
  if (obj.apiKey && obj.keyEncoding !== 'plain') {
    try { obj.apiKey = atob(obj.apiKey); } catch(e) { /* already plain text (legacy) */ }
  }
  return obj;
}

function _storedSettingsRaw() {
  try {
    const fromSession = sessionStorage.getItem(MANA_SETTINGS_KEY);
    if (fromSession) return { raw: fromSession, sessionOnly: true };
  } catch(e) {}
  try {
    const fromLocal = localStorage.getItem(MANA_SETTINGS_KEY);
    if (fromLocal) return { raw: fromLocal, sessionOnly: false };
  } catch(e) {}
  return null;
}

function manaSettings() {
  try {
    const stored = _storedSettingsRaw();
    const parsed = stored ? _parseStoredSettings(stored.raw) : null;
    const obj = Object.assign({}, MANA_DEFAULTS, parsed || {});
    obj.sessionOnly = stored ? stored.sessionOnly : false;
    return obj;
  } catch { return { ...MANA_DEFAULTS, sessionOnly: false }; }
}

function saveSettings(obj, opts) {
  const sessionOnly = opts && opts.sessionOnly != null
    ? !!opts.sessionOnly
    : !!obj.sessionOnly;
  const toStore = Object.assign({}, MANA_DEFAULTS, obj, { sessionOnly });
  delete toStore.keyEncoding;
  if (toStore.apiKey) toStore.keyEncoding = 'plain';
  const raw = JSON.stringify(toStore);
  try {
    if (sessionOnly) {
      localStorage.removeItem(MANA_SETTINGS_KEY);
      sessionStorage.setItem(MANA_SETTINGS_KEY, raw);
    } else {
      sessionStorage.removeItem(MANA_SETTINGS_KEY);
      localStorage.setItem(MANA_SETTINGS_KEY, raw);
    }
  } catch(e) {}
}

function hasAIKey() {
  const settings = manaSettings();
  if (isProxyAI(settings)) return true;
  return !!settings.apiKey;
}

function validateAIKeyFormat(apiKey) {
  const key = String(apiKey == null ? '' : apiKey).trim();
  if (!key) return { ok: false, reason: 'empty' };
  if (/\s/.test(key) || /[^\x21-\x7e]/.test(key)) return { ok: false, reason: 'format' };
  return { ok: true, key: key };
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

// ═══════════════════════════════════════════════════════════════
// AI-12: capas, etiquetas, rampas monocromáticas y leyenda
// ═══════════════════════════════════════════════════════════════
const AI_MONO_RAMP_STEPS = 9;
const AI_FIELD_ALIASES = {
  population: 'poblacion',
  poblacion: 'poblacion',
  area: 'superficie',
  surface: 'superficie',
  superficie: 'superficie',
  density: 'densidad',
  densidad: 'densidad',
  altitude: 'altitud',
  height: 'altura',
  altura: 'altura',
  depth: 'profundidad',
  profundidad: 'profundidad',
  temperature: 'temperatura',
  temperatura: 'temperatura',
  gdp: 'pib',
  pib: 'pib',
  income: 'renta',
  renta: 'renta',
  year: 'ano',
  ano: 'ano',
  'año': 'ano',
};
let _aiLastRamp = null;

function _aiNormText(value) {
  return String(value == null ? '' : value)
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

function _aiGroupLayers(gid) {
  const meta = (typeof _manaGroupMeta !== 'undefined' && _manaGroupMeta) ? _manaGroupMeta[gid] : null;
  if (!meta) return [];
  const declared = Array.isArray(meta.allLayers) ? meta.allLayers.slice() : [];
  if (declared.length) return declared;
  const out = [];
  try {
    if (typeof drawnItems !== 'undefined' && drawnItems && typeof drawnItems.eachLayer === 'function') {
      drawnItems.eachLayer(function (l) {
        if (l && (String(l._manaGroupId) === String(gid))) out.push(l);
      });
    }
  } catch (e) {}
  return out.length ? out : declared;
}

function _aiLayerProps(layer) {
  if (!layer) return {};
  if (layer._manaProperties && typeof layer._manaProperties === 'object' && Object.keys(layer._manaProperties).length) {
    return layer._manaProperties;
  }
  if (layer.feature && layer.feature.properties && typeof layer.feature.properties === 'object') return layer.feature.properties;
  return layer._manaProperties || {};
}

function _aiLayerGeometryKind(layer) {
  const geomType = (layer && layer.feature && layer.feature.geometry && layer.feature.geometry.type) || '';
  if (/Polygon/i.test(geomType)) return 'polygon';
  if (/Line/i.test(geomType)) return 'line';
  if (/Point/i.test(geomType)) return 'point';
  try {
    if (typeof L !== 'undefined') {
      if (L.Marker && layer instanceof L.Marker) return 'point';
      if (L.Polygon && layer instanceof L.Polygon) return 'polygon';
      if (L.Polyline && layer instanceof L.Polyline) return 'line';
    }
  } catch (e) {}
  return '';
}

function _aiListAvailableLayers() {
  if (typeof _manaGroupMeta === 'undefined' || !_manaGroupMeta) return [];
  return Object.keys(_manaGroupMeta).map(function (gid) {
    const meta = _manaGroupMeta[gid] || {};
    return { id: gid, name: meta.name || ('#' + gid) };
  });
}

function _aiResolveGroupId(layerArg) {
  if (typeof _manaGroupMeta === 'undefined' || !_manaGroupMeta) return null;
  if (layerArg != null && layerArg !== '') {
    const raw = String(layerArg).trim();
    const norm = _aiNormText(raw);
    if (_manaGroupMeta[layerArg]) return layerArg;
    if (_manaGroupMeta[Number(layerArg)]) return Number(layerArg);
    const keys = Object.keys(_manaGroupMeta);
    for (let i = 0; i < keys.length; i++) {
      const gid = keys[i];
      const meta = _manaGroupMeta[gid] || {};
      const name = _aiNormText(meta.name || '');
      if (name === norm) return gid;
    }
    for (let i = 0; i < keys.length; i++) {
      const gid = keys[i];
      const meta = _manaGroupMeta[gid] || {};
      const name = _aiNormText(meta.name || '');
      if (name && (name.indexOf(norm) !== -1 || norm.indexOf(name) !== -1)) return gid;
    }
    return null;
  }
  if (typeof _activeGroupId !== 'undefined' && _activeGroupId != null && _manaGroupMeta[_activeGroupId]) {
    return _activeGroupId;
  }
  const keys = Object.keys(_manaGroupMeta);
  if (keys.length === 1) return keys[0];
  return null;
}

function _aiGroupFieldKeys(gid) {
  const meta = _manaGroupMeta[gid];
  const keys = [];
  function add(k) {
    if (!k || String(k).charAt(0) === '_' || k === 'bbox' || k === 'color' || k === 'name' || k === 'markerType') return;
    if (keys.indexOf(k) === -1) keys.push(k);
  }
  if (meta && meta.attrs) Object.keys(meta.attrs).forEach(add);
  _aiGroupLayers(gid).forEach(function (layer) {
    const props = _aiLayerProps(layer);
    Object.keys(props || {}).forEach(add);
  });
  return keys;
}

function _aiResolveField(gid, fieldName) {
  const query = _aiNormText(fieldName);
  if (!query) return null;
  const keys = _aiGroupFieldKeys(gid);
  const alias = AI_FIELD_ALIASES[query] || query;
  for (let i = 0; i < keys.length; i++) {
    const nk = _aiNormText(keys[i]);
    if (nk === query || nk === alias) return keys[i];
  }
  for (let i = 0; i < keys.length; i++) {
    const nk = _aiNormText(keys[i]);
    const aliasKey = AI_FIELD_ALIASES[nk] || nk;
    if (nk.indexOf(query) !== -1 || query.indexOf(nk) !== -1 || aliasKey === alias) return keys[i];
  }
  return null;
}

function _aiNormalizeDirection(value) {
  const s = _aiNormText(value);
  if (!s) return 'light-to-dark';
  if (/(oscuro.*claro|dark.*light|mayor.*menor|descend|revers|invert)/.test(s)) return 'dark-to-light';
  return 'light-to-dark';
}

function _aiHueFromColor(value) {
  if (value == null || value === '') return null;
  const raw = _aiNormText(value);
  const named = {
    azul: 210, blue: 210, cielo: 205, celeste: 205,
    verde: 145, green: 145,
    rojo: 0, red: 0,
    naranja: 25, orange: 25,
    amarillo: 45, yellow: 45,
    morado: 275, purple: 275, violeta: 275, violet: 275,
    rosa: 330, pink: 330,
    gris: 215, grey: 215, gray: 215,
    granate: 350, marron: 30, 'marrón': 30, brown: 30,
  };
  if (named[raw] != null) return named[raw];
  const hex = _aiStyleColor(value);
  if (hex && hex.charAt(0) === '#') {
    let h = hex;
    if (h.length === 4) h = '#' + h[1] + h[1] + h[2] + h[2] + h[3] + h[3];
    const r = parseInt(h.slice(1, 3), 16) / 255;
    const g = parseInt(h.slice(3, 5), 16) / 255;
    const b = parseInt(h.slice(5, 7), 16) / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    if (!d) return 215;
    let hue = 0;
    if (max === r) hue = ((g - b) / d + (g < b ? 6 : 0));
    else if (max === g) hue = (b - r) / d + 2;
    else hue = (r - g) / d + 4;
    return Math.round(hue * 60) % 360;
  }
  const num = Number(value);
  if (isFinite(num) && num >= 0 && num <= 360) return num;
  return null;
}

function _aiMonoParseNumber(raw) {
  if (typeof window !== 'undefined' && window.ManaMonoRamp && typeof window.ManaMonoRamp.parseNumber === 'function') {
    return window.ManaMonoRamp.parseNumber(raw);
  }
  if (raw == null) return NaN;
  if (typeof raw === 'number') return isFinite(raw) ? raw : NaN;
  const m = String(raw).replace(/[^\d.,\-]/g, '');
  if (m === '') return NaN;
  let num;
  if (m.indexOf(',') !== -1) num = parseFloat(m.replace(/\./g, '').replace(',', '.'));
  else if (/^\d{1,3}(\.\d{3})+$/.test(m) && !/\.\d{1,2}$/.test(m)) num = parseFloat(m.replace(/\./g, ''));
  else num = parseFloat(m);
  return isFinite(num) ? num : NaN;
}

function _aiFallbackMonoRamp(hue, steps) {
  const n = Math.max(3, Math.min(12, parseInt(steps, 10) || AI_MONO_RAMP_STEPS));
  const h = Number.isFinite(Number(hue)) ? Number(hue) : 210;
  function hslToHex(hh, ss, ll) {
    hh = ((hh % 360) + 360) % 360;
    ss = Math.max(0, Math.min(100, ss)) / 100;
    ll = Math.max(0, Math.min(100, ll)) / 100;
    const c = (1 - Math.abs(2 * ll - 1)) * ss;
    const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
    const m = ll - c / 2;
    let r = 0, g = 0, b = 0;
    if (hh < 60) { r = c; g = x; }
    else if (hh < 120) { r = x; g = c; }
    else if (hh < 180) { g = c; b = x; }
    else if (hh < 240) { g = x; b = c; }
    else if (hh < 300) { r = x; b = c; }
    else { r = c; b = x; }
    const hx = function (v) { return Math.round((v + m) * 255).toString(16).padStart(2, '0'); };
    return '#' + hx(r) + hx(g) + hx(b);
  }
  const ramp = [];
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0 : i / (n - 1);
    ramp.push(hslToHex(h, 48 + t * 28, 92 - t * 72));
  }
  return ramp;
}

function _aiBuildMonoRamp(hue, steps) {
  if (typeof buildMonoRamp === 'function') return buildMonoRamp(hue, steps);
  if (typeof window !== 'undefined' && window.ManaMonoRamp && typeof window.ManaMonoRamp.buildMonoRamp === 'function') {
    return window.ManaMonoRamp.buildMonoRamp(hue, steps);
  }
  return _aiFallbackMonoRamp(hue, steps);
}

function _aiApplyRampColor(layer, color, borderColor, borderWeight, groupKind) {
  if (!layer) return;
  let kind = _aiLayerGeometryKind(layer);
  if (!kind && (groupKind === 'polygon' || groupKind === 'line' || groupKind === 'point')) kind = groupKind;
  layer._manaColor = color;
  if (kind === 'point') {
    if (typeof layer.setIcon === 'function') {
      try {
        const mt = layer._manaMarkerType || (typeof markerType !== 'undefined' ? markerType : 'circle');
        if (layer._manaImage && typeof manaImageMarkerIcon === 'function') layer.setIcon(manaImageMarkerIcon(layer._manaImage, color));
        else if (typeof makeMarkerIcon === 'function') layer.setIcon(makeMarkerIcon(color, mt));
      } catch (e) {}
    }
    return;
  }
  if (typeof layer.setStyle === 'function') {
    if (kind === 'polygon') {
      layer.setStyle({ fillColor: color, fill: true, color: borderColor || '#ffffff', weight: borderWeight == null ? 1 : borderWeight });
      layer._manaBorderColor = borderColor || '#ffffff';
    } else {
      layer.setStyle({ color: color });
    }
  }
}

function _aiFallbackApplyMonoRamp(groupId, field, options) {
  const meta = _manaGroupMeta[groupId];
  if (!meta) return { ok: false, error: 'layer_not_found' };
  const opts = options || {};
  const hue = Number.isFinite(Number(opts.hue)) ? Number(opts.hue) : 210;
  const steps = Math.max(3, Math.min(12, parseInt(opts.steps, 10) || AI_MONO_RAMP_STEPS));
  const reverse = opts.direction === 'dark-to-light' || opts.reverse === true;
  let ramp = _aiBuildMonoRamp(hue, steps);
  if (reverse) ramp = ramp.slice().reverse();
  const layers = _aiGroupLayers(groupId);
  const entries = [];
  layers.forEach(function (layer) {
    const v = _aiMonoParseNumber(_aiLayerProps(layer)[field]);
    if (isFinite(v)) entries.push({ layer: layer, value: v });
  });
  if (!entries.length) return { ok: false, error: 'no_numeric_values' };
  const unique = Array.from(new Set(entries.map(function (e) { return e.value; }))).sort(function (a, b) { return a - b; });
  const colorByValue = {};
  unique.forEach(function (v, idx) {
    const t = unique.length === 1 ? 1 : idx / (unique.length - 1);
    const step = Math.max(0, Math.min(ramp.length - 1, Math.round(t * (ramp.length - 1))));
    colorByValue[String(v)] = ramp[step];
  });
  const groupKind = _aiGeometryKindLabel(meta.geometryType || '');
  entries.forEach(function (e) {
    _aiApplyRampColor(e.layer, colorByValue[String(e.value)], opts.borderColor, opts.borderWeight, groupKind);
  });
  layers.forEach(function (layer) {
    if (entries.some(function (e) { return e.layer === layer; })) return;
    _aiApplyRampColor(layer, opts.fallback || '#94a3b8', opts.borderColor, opts.borderWeight, groupKind);
  });
  const classes = [];
  unique.forEach(function (v) {
    const color = colorByValue[String(v)];
    let c = classes.find(function (x) { return x.color === color; });
    if (!c) { c = { color: color, min: v, max: v, count: 0 }; classes.push(c); }
    if (v < c.min) c.min = v;
    if (v > c.max) c.max = v;
    c.count++;
  });
  const colorMap = {};
  ramp.forEach(function (c, i) { colorMap['__class_' + i] = c; });
  meta.categorization = {
    field: field,
    mode: 'graduated',
    palette: 'mono-' + Math.round(hue),
    hue: hue,
    direction: reverse ? 'dark-to-light' : 'light-to-dark',
    colorMap: colorMap,
    fallback: opts.fallback || '#94a3b8',
    breaks: classes.map(function (c) { return c.min; }).concat([unique[unique.length - 1]]),
    ramp: ramp.slice(),
    classes: classes,
    min: unique[0],
    max: unique[unique.length - 1],
  };
  meta.color = classes[Math.floor(classes.length / 2)].color;
  if (typeof window !== 'undefined' && typeof window.syncVectorRenderer === 'function') {
    setTimeout(function () { try { window.syncVectorRenderer(); } catch (e) {} }, 30);
  }
  return {
    ok: true,
    groupId: groupId,
    field: field,
    hue: hue,
    direction: reverse ? 'dark-to-light' : 'light-to-dark',
    ramp: ramp.slice(),
    classes: classes,
    colorMap: colorMap,
    breaks: meta.categorization.breaks,
    min: unique[0],
    max: unique[unique.length - 1],
    layers: layers.length,
  };
}

function _aiApplyMonoRamp(groupId, field, options) {
  if (typeof applyMonoRampToGroup === 'function') {
    const res = applyMonoRampToGroup(groupId, field, options);
    return res;
  }
  if (typeof window !== 'undefined' && window.ManaMonoRamp && typeof window.ManaMonoRamp.applyMonoRampToGroup === 'function') {
    return window.ManaMonoRamp.applyMonoRampToGroup(groupId, field, options);
  }
  return _aiFallbackApplyMonoRamp(groupId, field, options);
}

function _aiInferLegendFormat(key) {
  const k = _aiNormText(key);
  if (/%|porcentaje|percent|tasa|ratio|indice/.test(k)) return 'percent';
  if (/usd|dolar|pib|gdp|renta|salario|ingreso|precio|coste|valor/.test(k)) return 'usd';
  if (/altitud|altura|elevaci|profundidad|distancia|km|metros/.test(k)) return 'meters';
  if (/ano|year|anyo/.test(k)) return 'year';
  return 'number';
}

function _aiNormalizeLegendFormat(value, key) {
  const v = _aiNormText(value);
  if (v === 'number' || v === 'percent' || v === 'meters' || v === 'usd' || v === 'year' || v === 'category' || v === 'text') return v;
  if (v === 'numero' || v === 'n' || v === '') return _aiInferLegendFormat(key);
  if (v === 'porcentaje') return 'percent';
  if (v === 'metros') return 'meters';
  if (v === 'dolares' || v === 'dolares usd') return 'usd';
  if (v === 'categoria') return 'category';
  if (v === 'texto') return 'text';
  return _aiInferLegendFormat(key);
}

function _aiDefaultLabelStyle() {
  return {
    enabled: false,
    field: 'name',
    fontFamily: 'sans-serif',
    fontSize: 12,
    color: '#333333',
    fontWeight: 'normal',
    fontStyle: 'normal',
    haloColor: '#ffffff',
    haloWidth: 2,
    opacity: 1,
    offsetX: 0,
    offsetY: -10,
    placement: 'auto',
  };
}

function _aiNormalizeLabelStyle(style) {
  if (typeof _normalizeLabelStyle === 'function') return _normalizeLabelStyle(style);
  const base = _aiDefaultLabelStyle();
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

function _aiGeometryKindLabel(type) {
  const k = _aiNormText(type);
  if (k === 'point' || k === 'punto' || k === 'puntos') return 'point';
  if (k === 'line' || k === 'linea' || k === 'línea' || k === 'lineas' || k === 'líneas') return 'line';
  if (k === 'polygon' || k === 'poligono' || k === 'polígono' || k === 'poligonos' || k === 'polígonos') return 'polygon';
  return k;
}

function _aiFormatNumber(value) {
  const n = Number(value);
  if (!isFinite(n)) return '';
  const rounded = Math.round(n * 100) / 100;
  try {
    const locale = (typeof LANG !== 'undefined' && LANG === 'en') ? 'en-US' : 'es-ES';
    return rounded.toLocaleString(locale, { maximumFractionDigits: 2 });
  } catch (e) {
    return String(rounded);
  }
}

function _aiFindFieldGroup(fieldArg, preferredGid) {
  if (preferredGid != null && _manaGroupMeta && _manaGroupMeta[preferredGid]) {
    const resolved = _aiResolveField(preferredGid, fieldArg);
    if (resolved) return { groupId: preferredGid, field: resolved };
  }
  const keys = Object.keys(_manaGroupMeta || {});
  for (let i = 0; i < keys.length; i++) {
    const resolved = _aiResolveField(keys[i], fieldArg);
    if (resolved) return { groupId: keys[i], field: resolved };
  }
  return null;
}

function _aiSetLegend(args, dryRun) {
  const opts = args || {};
  const keyArg = opts.key != null ? opts.key : (opts.field != null ? opts.field : (opts.legendKey != null ? opts.legendKey : null));
  let gid = _aiResolveGroupId(opts.layer != null ? opts.layer : (opts.name || opts.group));
  let key = null;
  if (keyArg != null && keyArg !== '') {
    const found = _aiFindFieldGroup(keyArg, gid);
    if (found) {
      gid = found.groupId;
      key = found.field;
    } else if (opts.allow_missing === true) {
      key = String(keyArg);
    } else {
      return {
        ok: false,
        msg: window.t('ai_legend_invalid_key', { key: String(keyArg) }),
        chips: [_aiChip(window.t('chip_legend_invalid', { key: String(keyArg) }), 'error')],
      };
    }
  } else if (_aiLastRamp && _manaGroupMeta && _manaGroupMeta[_aiLastRamp.groupId]) {
    gid = _aiLastRamp.groupId;
    key = _aiLastRamp.field;
  } else if (gid != null && _manaGroupMeta && _manaGroupMeta[gid] && _manaGroupMeta[gid].categorization && _manaGroupMeta[gid].categorization.field) {
    key = _manaGroupMeta[gid].categorization.field;
  } else {
    // Última red de seguridad: primer campo numérico de la capa activa.
    const keys = Object.keys(_manaGroupMeta || {});
    for (let i = 0; i < keys.length && !key; i++) {
      const fields = _aiGroupFieldKeys(keys[i]);
      for (let j = 0; j < fields.length; j++) {
        const hasNumber = _aiGroupLayers(keys[i]).some(function (l) {
          return isFinite(_aiMonoParseNumber(_aiLayerProps(l)[fields[j]]));
        });
        if (hasNumber) { gid = keys[i]; key = fields[j]; break; }
      }
    }
  }
  if (!key) {
    return {
      ok: false,
      msg: window.t('ai_legend_no_key'),
      chips: [_aiChip(window.t('chip_legend_no_key'), 'error')],
    };
  }
  const titleRaw = opts.title != null ? opts.title : (opts.legendTitle != null ? opts.legendTitle : (opts.legend_title != null ? opts.legend_title : null));
  const title = titleRaw != null && String(titleRaw).trim() ? _aiTruncateText(titleRaw, 120) : key;
  const format = _aiNormalizeLegendFormat(opts.format != null ? opts.format : opts.legendFormat, key);
  const legend = { key: key, title: title, format: format };
  if (dryRun) {
    return { ok: true, key: key, title: title, format: format, legend: legend, groupId: gid };
  }
  const loaded = {
    key: key,
    legendKey: key,
    title: title,
    legendTitle: title,
    format: format,
    legendFormat: format,
  };
  if (typeof window !== 'undefined') {
    window.MANA_LOADED_LEGEND = loaded;
    window.MANA_MAP_LEGEND = loaded;
  }
  if (gid != null && _manaGroupMeta && _manaGroupMeta[gid]) {
    _manaGroupMeta[gid].legend = legend;
  }
  if (typeof renderLegend === 'function') {
    try { renderLegend(); } catch (e) {}
  }
  if (typeof saveState === 'function') saveState();
  return {
    ok: true,
    key: key,
    title: title,
    format: format,
    legend: legend,
    msg: window.t('ai_legend_applied', { title: title, key: key }),
    chips: [_aiChip(window.t('chip_legend', { key: key }))],
  };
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

// AI-13: detección de servicios OGC (WMS/WFS/ArcGIS) para no confundirlos con
// una URL de datos (GeoJSON/CSV).
function _aiIsOgcUrl(url) {
  const raw = String(url == null ? '' : url).trim().replace(/[),.;]+$/, '');
  if (!/^https?:\/\/[^\s]+$/i.test(raw)) return false;
  try {
    const u = new URL(raw);
    if (/\.(?:geojson|json|csv|tsv|kml|gpx|zip)$/i.test(u.pathname)) return false;
  } catch (e) { return false; }
  return /(?:[?&](?:service|request|layers)=|\/(?:wms|wfs|wmts|ows|mapserver|featureserver)(?:[/?]|$)|\/rest\/services\/|getcapabilities|getmap)/i.test(raw);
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
    const candidateUrl = urlMatch[0].replace(/[),.;]+$/, '');
    const creationWord = /\b(?:punto|puntos|point|points|marcador|markers?|ruta|route|l[ií]nea|line|pol[ií]gono|polygon|[aá]rea|area)\b/i.test(text);
    const dataWord = /\b(?:csv|geojson|json|datos|dato|url|enlace|archivo|file|tabla|wms|wmts|wfs|ogc|arcgis|geoserver)\b/i.test(text);
    if (!creationWord || dataWord || _aiIsOgcUrl(candidateUrl)) {
      return { data: candidateUrl };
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

// AI-12: comandos locales de capas, etiquetas, rampas y leyenda.
function _aiSplitCartographyClauses(raw) {
  return String(raw || '').split(/\s+(?:y|and)\s+|;\s*/i).map(function (s) { return s.trim(); }).filter(Boolean);
}

function _aiStripArticle(value) {
  return String(value == null ? '' : value)
    .replace(/^(?:el|la|los|las|un|una|the|a|an)\s+/i, '')
    .replace(/^(?:atributo|campo|columna|dato|field|attribute|column)\s+/i, '')
    .replace(/[.!?]+$/, '')
    .trim();
}

function _aiParseCartographyClause(clause) {
  const text = String(clause || '').trim();
  if (!text) return null;
  const low = text.toLowerCase();

  // Etiquetas (mostrar / ocultar)
  if (/^(?:oculta(?:r)?|quita(?:r)?|desactiva(?:r)?|apaga(?:r)?|hide|disable|remove)\s+(?:las?\s+|los\s+|the\s+)?(?:etiquetas?|labels?)\b/i.test(text)) {
    return { action: 'labels', args: { enabled: false } };
  }
  const labelsM = text.match(/^(?:pon(?:er)?|muestra|mostrar|a[ñn]ade|a[ñn]adir|activa|activar|aplica|aplicar|show|enable|add|apply|set)\s+(?:las?\s+|los\s+|the\s+)?(?:etiquetas?|labels?)(?:\s+(.*))?$/i);
  if (labelsM) {
    const args = { enabled: true };
    let rest = String(labelsM[1] || '').trim();
    const haloM = rest.match(/\bhalo(?:\s*width)?\s*(?:de|:|=)?\s*(\d+(?:[.,]\d+)?)/i);
    if (haloM) {
      args.halo_width = parseFloat(haloM[1].replace(',', '.'));
      rest = rest.replace(haloM[0], ' ').trim();
    }
    const layerM = rest.match(/\b(?:en|para|on|for)\s+(?:la\s+|el\s+)?capa\s+(.+)$/i);
    if (layerM) {
      args.layer = _aiCleanQuoted(layerM[1]);
      rest = rest.slice(0, layerM.index).trim();
    }
    const fieldM = rest.match(/^(?:de|campo|field|por|on|by)\s+(.+)$/i);
    if (fieldM) rest = fieldM[1].trim();
    rest = rest.replace(/\b(?:con|con\s+halo|with)\b.*$/i, '').trim();
    if (rest && !/^(?:etiquetas?|labels?)$/i.test(rest)) args.field = _aiCleanQuoted(_aiStripArticle(rest));
    return { action: 'labels', args: args };
  }

  // Leyenda
  const legendM = text.match(/^(?:a[ñn]ade(?:r)?|a[ñn]adir|pon(?:er)?|poner|crea(?:r)?|crear|muestra|mostrar|aplica(?:r)?|aplicar|declara(?:r)?|declarar|add|show|set|create|apply|declare)\s+(?:una\s+|la\s+|the\s+|a\s+)?(?:leyenda|legend)(?:\s+(.*))?$/i);
  if (legendM || /^(?:leyenda|legend)$/i.test(text)) {
    const args = {};
    const rest = legendM ? String(legendM[1] || '').trim() : '';
    if (rest) {
      const keyM = rest.match(/^(?:de|del|para|for|of)\s+(.+)$/i);
      const target = keyM ? keyM[1].trim() : rest;
      if (target) {
        args.key = _aiCleanQuoted(_aiStripArticle(target));
        args.title = _aiCleanQuoted(target);
      }
    }
    return { action: 'legend', args: args };
  }

  // Rampa por atributo: «colorea por población de claro a oscuro»
  const rampM = text.match(/^(?:colorea(?:r)?|pinta(?:r)?|rampa(?:\s+de\s+color)?|aplica(?:r)?\s+(?:una\s+)?rampa(?:\s+de\s+color)?|(?:color|colour)(?:ea|ear|ize)?\s+(?:por|by)|colorize\s+by|ramp\s+by|shade\s+by)(?:\s+(?:la\s+capa|el\s+mapa|the\s+layer))?\s+(.+)$/i);
  if (rampM) {
    // «pinta Puerto de rojo» o «colorea Zona norte de azul» son estilos de un
    // elemento (AI-11), no rampas: exige una señal explícita de rampa.
    const hasRampCue = /\b(?:por|by|segun|según|rampa|claro\s+a\s+oscuro|oscuro\s+a\s+claro|light\s+to\s+dark|dark\s+to\s+light|menor\s+a\s+mayor|mayor\s+a\s+menor)\b/i.test(text);
    if (!hasRampCue) return null;
    let rest = rampM[1].trim();
    let direction = 'light-to-dark';
    const dirM = rest.match(/\b(?:de|from)\s+(claro\s+a\s+oscuro|oscuro\s+a\s+claro|light\s+to\s+dark|dark\s+to\s+light|menor\s+a\s+mayor|mayor\s+a\s+menor)\b/i);
    if (dirM) {
      direction = _aiNormalizeDirection(dirM[1]);
      rest = rest.replace(dirM[0], ' ').trim();
    }
    const layerM = rest.match(/\b(?:en|para|on|for)\s+(?:la\s+|el\s+)?capa\s+(.+)$/i);
    let layer = null;
    if (layerM) {
      layer = _aiCleanQuoted(layerM[1]);
      rest = rest.slice(0, layerM.index).trim();
    }
    let color = null;
    const colorM = rest.match(/\b(?:en|con|in|with)\s+(azul|blue|verde|green|rojo|red|naranja|orange|morado|purple|violeta|violet|rosa|pink|gris|grey|gray|amarillo|yellow|#[0-9a-f]{3,6})$/i);
    if (colorM) {
      color = colorM[1];
      rest = rest.slice(0, colorM.index).trim();
    }
    rest = rest.replace(/^(?:por|by|segun|según|usando|usant|based on)\s+/i, '');
    const field = _aiStripArticle(rest);
    if (!field) return null;
    const args = { field: field, direction: direction };
    if (layer) args.layer = layer;
    if (color) args.color = color;
    return { action: 'ramp', args: args };
  }

  // Crear capa
  const createM = text.match(/^(?:crea(?:r)?|crear|a[ñn]ade(?:r)?|a[ñn]adir|nueva|nuevo|create|new|add)\s+(?:una?\s+|a\s+)?(?:nueva\s+|new\s+)?capa(?:\s+de\s+(puntos?|l[ií]neas?|pol[ií]gonos?|points?|lines?|polygons?))?(?:\s+(?:llamada|llamado|named|called))?\s*(.*)$/i);
  if (createM) {
    const args = {};
    const typeRaw = createM[1] || '';
    if (typeRaw) {
      if (/punto|point/i.test(typeRaw)) args.geometry_type = 'point';
      else if (/l[ií]nea|line/i.test(typeRaw)) args.geometry_type = 'line';
      else args.geometry_type = 'polygon';
    }
    const layerName = _aiCleanQuoted(createM[2] || '');
    if (layerName) args.name = layerName;
    return { action: 'create_layer', args: args };
  }

  // Seleccionar capa
  const selectM = text.match(/^(?:selecciona(?:r)?|seleccionar|usa(?:r)?|usar|cambia(?:r)?\s+a|activa(?:r)?|activar|select|use|switch\s+to|activate)\s+(?:la\s+|a\s+|the\s+)?capa(?:\s+(?:llamada|named|called))?\s*(.*)$/i);
  if (selectM) {
    const layerName = _aiCleanQuoted(selectM[1] || '');
    return { action: 'select_layer', args: layerName ? { layer: layerName } : {} };
  }

  return null;
}

function _aiResolveLocalCartographyCommand(raw) {
  const text = String(raw || '').trim();
  if (!text) return null;
  const clauses = _aiSplitCartographyClauses(text);
  if (clauses.length > 1) {
    const parsed = clauses.map(_aiParseCartographyClause);
    if (parsed.some(Boolean)) {
      if (!parsed.every(Boolean)) return null;
      // Combina «colorea … y añade leyenda» en una sola acción para no pedir
      // dos pasos de undo y para que la leyenda use el atributo de la rampa.
      const rampIdx = parsed.findIndex(function (p) { return p && p.action === 'ramp'; });
      const legendIdx = parsed.findIndex(function (p) { return p && p.action === 'legend'; });
      if (rampIdx !== -1 && legendIdx !== -1 && parsed[legendIdx] && Object.keys(parsed[legendIdx].args || {}).length === 0) {
        parsed[rampIdx].args.legend = true;
        parsed.splice(legendIdx, 1);
      }
      const results = [];
      for (let i = 0; i < parsed.length; i++) {
        const p = parsed[i];
        let r = null;
        if (p.action === 'ramp') r = toolActions.apply_color_ramp(p.args);
        else if (p.action === 'legend') r = toolActions.set_legend(p.args);
        else if (p.action === 'labels') r = toolActions.set_layer_labels(p.args);
        else if (p.action === 'create_layer') r = toolActions.create_layer(p.args);
        else if (p.action === 'select_layer') r = toolActions.select_layer(p.args);
        if (r) results.push(r);
      }
      if (!results.length) return null;
      if (results.length === 1) return results[0];
      const allOk = results.every(function (r) { return r.ok; });
      return {
        ok: allOk,
        msg: results.map(function (r) { return r.msg; }).filter(Boolean).join('\n'),
        chips: results.reduce(function (acc, r) { return acc.concat(r.chips || []); }, []),
      };
    }
  }
  const single = _aiParseCartographyClause(text);
  if (!single) return null;
  if (single.action === 'ramp') return toolActions.apply_color_ramp(single.args);
  if (single.action === 'legend') return toolActions.set_legend(single.args);
  if (single.action === 'labels') return toolActions.set_layer_labels(single.args);
  if (single.action === 'create_layer') return toolActions.create_layer(single.args);
  if (single.action === 'select_layer') return toolActions.select_layer(single.args);
  return null;
}

// ── AI-13: metadatos del mapa (título, descripción, dataSource, dataDate) ──
function _aiMapMetaLimit(key) {
  if (key === 'title') return 160;
  if (key === 'dataDate') return 120;
  return 2000;
}

function _aiMapMetaStore() {
  if (typeof window === 'undefined') return {};
  if (!window.MANA_MAP_META || typeof window.MANA_MAP_META !== 'object') {
    window.MANA_MAP_META = { description: '', dataSource: '', dataDate: '' };
  }
  return window.MANA_MAP_META;
}

function _aiGetMapMetadata() {
  if (typeof window !== 'undefined' && typeof window.getMapMetadata === 'function') {
    try { return window.getMapMetadata(); } catch (e) {}
  }
  const store = _aiMapMetaStore();
  const input = (typeof document !== 'undefined') ? document.getElementById('project-name-input') : null;
  const title = (input && input.value ? input.value.trim() : '') || store.title || '';
  return {
    title: title,
    description: store.description || '',
    dataSource: store.dataSource || '',
    dataDate: store.dataDate || ''
  };
}

function _aiCleanMetadataValue(value, key) {
  let s = String(value == null ? '' : value).trim();
  if (!s) return '';
  const pairs = [['"', '"'], ["'", "'"], ['«', '»'], ['“', '”'], ['`', '`']];
  for (let i = 0; i < pairs.length; i++) {
    if (s.length >= 2 && s.charAt(0) === pairs[i][0] && s.charAt(s.length - 1) === pairs[i][1]) {
      s = s.slice(1, -1).trim();
      break;
    }
  }
  if (key === 'title' || key === 'dataDate') s = s.replace(/[.;,!?]+$/, '').trim();
  else s = s.replace(/[;\s]+$/, '').trim();
  const limit = _aiMapMetaLimit(key);
  if (s.length > limit) s = s.slice(0, limit).trim();
  return s;
}

function _aiApplyMapMetadata(patch, opts) {
  patch = patch || {};
  opts = opts || {};
  const next = {};
  ['title', 'description', 'dataSource', 'dataDate'].forEach(function (key) {
    if (Object.prototype.hasOwnProperty.call(patch, key)) {
      next[key] = _aiCleanMetadataValue(patch[key], key);
    }
  });
  if (typeof window !== 'undefined' && typeof window.setMapMetadata === 'function') {
    return window.setMapMetadata(next, { silent: true, skipSave: !!opts.skipSave });
  }
  const store = _aiMapMetaStore();
  if (Object.prototype.hasOwnProperty.call(next, 'title')) {
    store.title = next.title;
    const input = typeof document !== 'undefined' ? document.getElementById('project-name-input') : null;
    if (input) input.value = next.title;
  }
  if (Object.prototype.hasOwnProperty.call(next, 'description')) store.description = next.description;
  if (Object.prototype.hasOwnProperty.call(next, 'dataSource')) store.dataSource = next.dataSource;
  if (Object.prototype.hasOwnProperty.call(next, 'dataDate')) store.dataDate = next.dataDate;
  window.MANA_MAP_META = store;
  if (!opts.skipSave) {
    if (typeof window.updatePrivateSaveIndicator === 'function') window.updatePrivateSaveIndicator();
    if (typeof saveState === 'function') saveState();
  }
  return _aiGetMapMetadata();
}

function _aiNormalizeMetadataArgs(args) {
  const src = args || {};
  const out = {};
  function pick() {
    for (let i = 0; i < arguments.length; i++) {
      const value = arguments[i];
      if (value !== undefined && value !== null) return value;
    }
    return undefined;
  }
  const title = pick(src.title, src.titulo, src.map_title, src.mapTitle);
  if (title !== undefined) out.title = title;
  const description = pick(src.description, src.descripcion, src.desc, src.descripción);
  if (description !== undefined) out.description = description;
  const dataSource = pick(src.dataSource, src.data_source, src.source, src.fuente, src.dataSourceText);
  if (dataSource !== undefined) out.dataSource = dataSource;
  const dataDate = pick(src.dataDate, src.data_date, src.date, src.fecha, src.year);
  if (dataDate !== undefined) out.dataDate = dataDate;
  return out;
}

const AI_META_LABEL_SRC = '(t[ií]tulo|title|descripci[oó]n|description|fuente\\s+de\\s+(?:los\\s+)?datos|fuente|data[\\s_-]?source|source|fecha\\s+de\\s+(?:los\\s+)?datos|fecha|data[\\s_-]?date|date)';

function _aiMetadataLabelKey(label) {
  const norm = String(label || '')
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[\s_-]+/g, ' ')
    .trim();
  if (norm === 'titulo' || norm === 'title') return 'title';
  if (norm === 'descripcion' || norm === 'description') return 'description';
  if (norm === 'fuente' || norm === 'fuente de datos' || norm === 'fuente de los datos' || norm === 'data source' || norm === 'datasource' || norm === 'source') return 'dataSource';
  if (norm === 'fecha' || norm === 'fecha de datos' || norm === 'fecha de los datos' || norm === 'data date' || norm === 'datadate' || norm === 'date') return 'dataDate';
  return null;
}

function _aiSplitMetadataSegments(raw) {
  const cleaned = String(raw || '').trim().replace(/^(?:metadatos?(?:\s+del\s+mapa)?|map\s+metadata|metadata)\s*:\s*/i, '');
  const parts = cleaned.split(/\r?\n|;/).map(function (s) { return s.trim(); }).filter(Boolean);
  const splitRx = new RegExp('(?:\\s*,\\s*(?:(?:y|and)\\s+)?|\\s+(?:y|and)\\s+)(?=' + AI_META_LABEL_SRC + '\\b)', 'i');
  const out = [];
  parts.forEach(function (part) {
    part.split(splitRx).forEach(function (piece) {
      const trimmed = piece.trim();
      if (trimmed) out.push(trimmed);
    });
  });
  return out;
}

function _aiParseMetadataCommand(raw) {
  const text = String(raw || '').trim();
  if (!text) return null;
  if (/^[\[{]/.test(text) || /^https?:\/\//i.test(text)) return null;
  const segments = _aiSplitMetadataSegments(text);
  if (!segments.length) return null;
  const leadRx = /^(?:(?:por\s+favor|please)[, ]+)?(?:(?:pon(?:er|me)?|cambia(?:r)?|fija(?:r)?|defin(?:e|ir)|define|actualiza(?:r)?|establece(?:r)?|set|update|change|add|añade|anade|agrega|edit|edita(?:r)?|put)\s+)+(?:(?:el|la|los|las|un|una|the|a|an)\s+)?/i;
  const segRx = new RegExp(
    '^' + AI_META_LABEL_SRC + '\\b' +
    '(?:\\s+(?:del?\\s+mapa|de\\s+la\\s+capa|of\\s+the\\s+map))?' +
    '\\s*(?:(?::|=|->)\\s*|(?:(?:a|to|as|como)\\s+))?' +
    '([\\s\\S]*)$',
    'i'
  );
  const args = {};
  let matched = 0;
  segments.forEach(function (segmentRaw) {
    let seg = segmentRaw.replace(/^[,;]\s*/, '').trim();
    const hadVerb = leadRx.test(seg);
    if (hadVerb) seg = seg.replace(leadRx, '').trim();
    // «pon el título …»: el verbo ya se consumió con el artículo.
    seg = seg.replace(/^(?:el\s+|la\s+|los\s+|las\s+|the\s+)/i, '');
    const m = seg.match(segRx);
    if (!m) return;
    const key = _aiMetadataLabelKey(m[1]);
    if (!key) return;
    const rawValue = m[2] == null ? '' : m[2];
    const hasColon = /[:=]/.test(seg);
    const value = _aiCleanMetadataValue(rawValue, key);
    if (!value && !hasColon) return;
    args[key] = value;
    matched++;
  });
  return matched ? args : null;
}

function _aiResolveLocalMetadataCommand(raw) {
  const args = _aiParseMetadataCommand(raw);
  if (!args) return null;
  return toolActions.set_map_metadata(args);
}

function parseLocalCommand(text) {
  const c = text.trim();
  const cl = c.toLowerCase();

  // ── PEGAR DATOS (CSV/GeoJSON/URL): local, sin clave API ni geocoder ──
  const importReq = _aiDetectImportInput(c);
  if (importReq) return toolActions.import_data(importReq);

  // ── METADATOS DEL MAPA (AI-13): título, descripción, fuente y fecha ──
  const metadataCmd = _aiResolveLocalMetadataCommand(c);
  if (metadataCmd) return metadataCmd;

  // ── CAPAS, ETIQUETAS, RAMPAS Y LEYENDA (AI-12) ──
  const cartographyCmd = _aiResolveLocalCartographyCommand(c);
  if (cartographyCmd) return cartographyCmd;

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
  // ── AI-13: metadatos del mapa ──
  set_map_metadata(args = {}) {
    const normalized = _aiNormalizeMetadataArgs(args || {});
    const fields = Object.keys(normalized);
    if (!fields.length) {
      return {
        ok: false,
        msg: window.t('ai_metadata_missing'),
        chips: [_aiChip(window.t('ai_metadata_missing'), 'error')],
      };
    }
    const meta = _aiApplyMapMetadata(normalized);
    const labels = fields.map(function (key) { return window.t('meta_field_' + key); }).join(', ');
    return {
      ok: true,
      metadata: meta,
      fields: fields,
      title: meta.title,
      description: meta.description,
      dataSource: meta.dataSource,
      dataDate: meta.dataDate,
      msg: window.t('ai_metadata_updated', { fields: labels }),
      chips: [_aiChip(window.t('chip_map_metadata', { fields: labels }))],
    };
  },

  update_map_metadata(args = {}) { return toolActions.set_map_metadata(args); },
  set_metadata(args = {}) { return toolActions.set_map_metadata(args); },

  // ── AI-13: capas WMS / WFS / ArcGIS remotas ──
  async add_ogc_layer(args = {}) {
    args = args || {};
    const rawUrl = args.url != null ? args.url
      : (args.service != null ? args.service : (args.endpoint != null ? args.endpoint : args.data));
    const url = String(rawUrl == null ? '' : rawUrl).trim().replace(/[),.;]+$/, '');
    if (!/^https?:\/\/[^\s]+$/i.test(url)) {
      return {
        ok: false,
        error: 'url',
        msg: window.t('ogc_error_url'),
        chips: [_aiChip(window.t('chip_ogc_error'), 'error')],
      };
    }
    const loader = (typeof window.loadOgcFromURL === 'function') ? window.loadOgcFromURL
      : (typeof window.addOgcLayerFromURL === 'function' ? window.addOgcLayerFromURL : null);
    if (!loader) {
      return {
        ok: false,
        error: 'unavailable',
        msg: window.t('export_unavailable'),
        chips: [_aiChip(window.t('chip_ogc_error'), 'error')],
      };
    }
    const res = await loader(url, {
      layers: args.layers != null ? args.layers : args.layer,
      layer: args.layer,
      type: args.type || args.service_type,
      name: args.name || args.title,
      silent: true
    });
    if (!res || res.ok === false) {
      return {
        ok: false,
        error: (res && res.error) || 'ogc',
        msg: (res && res.msg) || window.t('ogc_error_generic'),
        chips: [_aiChip(window.t('chip_ogc_error'), 'error')],
      };
    }
    const typeLabel = String(res.type || 'ogc').toUpperCase();
    const layerName = res.name || res.layer || res.hostname || url;
    const count = typeof res.count === 'number' ? res.count : 1;
    const isTile = res.type === 'wms';
    const unit = isTile
      ? (count === 1 ? window.t('unit_layer') : window.t('unit_layers'))
      : (count === 1 ? window.t('unit_element') : window.t('unit_elements'));
    if (typeof saveState === 'function') saveState();
    if (!isTile && typeof renderLegend === 'function') {
      try { renderLegend(); } catch (e) {}
    }
    return {
      ok: true,
      type: res.type,
      serviceId: res.serviceId || null,
      count: count,
      layer: layerName,
      layers: res.layers || null,
      url: url,
      msg: window.t('ai_ogc_added', { type: typeLabel, name: layerName, count: count, unit: unit }),
      chips: [_aiChip(window.t('chip_ogc_added', { type: typeLabel, name: layerName }))],
    };
  },

  add_wms_layer(args = {}) { return toolActions.add_ogc_layer(Object.assign({ type: 'wms' }, args || {})); },
  import_ogc(args = {}) { return toolActions.add_ogc_layer(args); },
  add_ogc(args = {}) { return toolActions.add_ogc_layer(args); },

  // ── AI-12: capas ──
  create_layer({ name, geometry_type, geometryType } = {}) {
    const cleanName = name != null ? _aiCleanQuoted(name) : '';
    const typeRaw = _aiNormText(geometry_type != null ? geometry_type : (geometryType != null ? geometryType : ''));
    let geomType = null;
    if (/^(?:punto|puntos|point|points|marcador|markers?)$/.test(typeRaw) || /punto|point/.test(typeRaw)) geomType = 'point';
    else if (/linea|line|línea/.test(typeRaw)) geomType = 'line';
    else if (/poligono|polygon|area|área|zona/.test(typeRaw)) geomType = 'polygon';
    return _aiMutate(() => {
      let gid;
      if (typeof createNewLayer === 'function') {
        gid = createNewLayer(cleanName || null, geomType);
      } else {
        if (typeof _manaGroupMeta === 'undefined' || !_manaGroupMeta) window._manaGroupMeta = {};
        if (typeof _manaGroupCounter === 'undefined') window._manaGroupCounter = 0;
        if (typeof _manaLayerNameCounter === 'undefined') window._manaLayerNameCounter = 0;
        gid = ++window._manaGroupCounter;
        window._manaLayerNameCounter++;
        const layerName = cleanName || ((typeof t === 'function' ? t('layer_default_name') : 'Capa') + ' ' + window._manaLayerNameCounter);
        _manaGroupMeta[gid] = {
          name: layerName,
          color: typeof drawColor !== 'undefined' ? drawColor : '#e8b86d',
          geometryType: geomType,
          allLayers: [],
          attrs: {},
          filter: [],
          hiddenLayers: new Set(),
          visible: true,
          labelStyle: _aiNormalizeLabelStyle(null),
          labelMarkers: [],
        };
        try { window._activeGroupId = gid; } catch (e) {}
        try { if (typeof _activeGroupId !== 'undefined') _activeGroupId = gid; } catch (e) {}
        if (typeof renderLayers === 'function') renderLayers();
      }
      const meta = (_manaGroupMeta && _manaGroupMeta[gid]) || {};
      const layerName = meta.name || cleanName || ('#' + gid);
      return {
        ok: true,
        groupId: gid,
        id: gid,
        name: layerName,
        geometryType: geomType,
        msg: window.t('ai_layer_created', { name: layerName }),
        chips: [_aiChip(window.t('chip_layer_created', { name: layerName }))],
      };
    });
  },

  select_layer({ layer, name } = {}) {
    const wanted = layer != null ? layer : name;
    const gid = _aiResolveGroupId(wanted);
    if (gid == null) {
      return {
        ok: false,
        msg: window.t('ai_layer_not_found', { name: String(wanted == null ? '' : wanted) }),
        chips: [_aiChip(window.t('chip_layer_not_found', { name: String(wanted == null ? '' : wanted) }), 'error')],
        available: _aiListAvailableLayers(),
      };
    }
    try { window._activeGroupId = gid; } catch (e) {}
    try { if (typeof _activeGroupId !== 'undefined') _activeGroupId = gid; } catch (e) {}
    const meta = _manaGroupMeta[gid] || {};
    const layerName = meta.name || ('#' + gid);
    if (typeof renderLayers === 'function') renderLayers();
    if (typeof saveState === 'function') saveState();
    return {
      ok: true,
      groupId: gid,
      id: gid,
      name: layerName,
      msg: window.t('ai_layer_selected', { name: layerName }),
      chips: [_aiChip(window.t('chip_layer_selected', { name: layerName }))],
    };
  },

  list_layers() {
    const layers = _aiListAvailableLayers().map(function (item) {
      const meta = _manaGroupMeta[item.id] || {};
      const fields = _aiGroupFieldKeys(item.id);
      return {
        id: item.id,
        name: item.name,
        type: _aiGeometryKindLabel(meta.geometryType),
        count: _aiGroupLayers(item.id).length,
        fields: fields,
        active: typeof _activeGroupId !== 'undefined' && _activeGroupId != null && String(_activeGroupId) === String(item.id),
      };
    });
    return {
      ok: true,
      layers: layers,
      total: layers.length,
      activeLayer: layers.filter(function (l) { return l.active; })[0] || null,
      msg: layers.length
        ? layers.map(function (l) { return '• ' + l.name + ' (' + l.count + ')'; }).join('\n')
        : window.t('ai_no_layers'),
    };
  },

  // ── AI-12: etiquetas ──
  set_layer_labels(args = {}) {
    const nested = (args.style && typeof args.style === 'object') ? args.style : {};
    const opts = Object.assign({}, nested, args);
    const gid = _aiResolveGroupId(opts.layer != null ? opts.layer : (opts.name || opts.group));
    if (gid == null) {
      return {
        ok: false,
        msg: window.t('ai_layer_not_found', { name: String(opts.layer || '') }),
        chips: [_aiChip(window.t('chip_layer_not_found', { name: String(opts.layer || '') }), 'error')],
      };
    }
    const meta = _manaGroupMeta[gid];
    let field = opts.field != null ? opts.field : (opts.fieldName != null ? opts.fieldName : null);
    let resolvedField = null;
    if (field != null && field !== '') {
      resolvedField = _aiResolveField(gid, field);
      if (!resolvedField) {
        return {
          ok: false,
          msg: window.t('ai_field_not_found', { field: String(field), layer: meta.name || ('#' + gid) }),
          chips: [_aiChip(window.t('chip_field_not_found', { field: String(field) }), 'error')],
        };
      }
    }
    const next = _aiNormalizeLabelStyle(meta.labelStyle || null);
    if (opts.enabled !== undefined) next.enabled = !!opts.enabled;
    else if (!opts.disable && opts.enable !== false) next.enabled = true;
    if (resolvedField) next.field = resolvedField;
    else if (field === 'name' || field === '_manaName') next.field = field;
    if (opts.font_family != null) next.fontFamily = String(opts.font_family);
    if (opts.fontFamily != null) next.fontFamily = String(opts.fontFamily);
    if (opts.font_size != null) next.fontSize = Number(opts.font_size);
    if (opts.fontSize != null) next.fontSize = Number(opts.fontSize);
    if (opts.font_weight != null) next.fontWeight = opts.font_weight;
    if (opts.fontWeight != null) next.fontWeight = opts.fontWeight;
    if (opts.font_style != null) next.fontStyle = opts.font_style;
    if (opts.fontStyle != null) next.fontStyle = opts.fontStyle;
    const colorIn = opts.color != null ? opts.color : opts.text_color;
    if (colorIn != null && colorIn !== '') {
      const hex = _aiStyleColor(colorIn);
      if (hex) next.color = hex; else return { ok: false, msg: window.t('ai_color_invalid'), chips: [_aiChip(window.t('ai_color_invalid'), 'error')] };
    }
    const haloIn = opts.halo_color != null ? opts.halo_color : (opts.haloColor != null ? opts.haloColor : opts.halo);
    if (haloIn != null && haloIn !== '') {
      const hex = _aiStyleColor(haloIn);
      if (hex) next.haloColor = hex; else return { ok: false, msg: window.t('ai_color_invalid'), chips: [_aiChip(window.t('ai_color_invalid'), 'error')] };
    }
    if (opts.halo_width != null) next.haloWidth = Number(opts.halo_width);
    if (opts.haloWidth != null) next.haloWidth = Number(opts.haloWidth);
    if (!isFinite(next.haloWidth) || next.haloWidth < 2) next.haloWidth = 2;
    if (opts.opacity != null) next.opacity = Number(opts.opacity);
    if (opts.offset_x != null) next.offsetX = Number(opts.offset_x);
    if (opts.offsetX != null) next.offsetX = Number(opts.offsetX);
    if (opts.offset_y != null) next.offsetY = Number(opts.offset_y);
    if (opts.offsetY != null) next.offsetY = Number(opts.offsetY);
    if (opts.placement != null) next.placement = opts.placement;
    const normalized = _aiNormalizeLabelStyle(next);
    // AGENTS.md §4: las etiquetas publicables llevan haloWidth >= 2.
    normalized.haloWidth = Math.max(2, Number(normalized.haloWidth) || 0);
    return _aiMutate(() => {
      let applied = null;
      if (typeof applyLabelStyleToGroup === 'function') {
        applied = applyLabelStyleToGroup(gid, normalized);
      } else if (typeof updateLabelStyle === 'function') {
        updateLabelStyle(gid, null, normalized);
      } else {
        meta.labelStyle = normalized;
        if (normalized.enabled && typeof addLabelsToLayer === 'function') addLabelsToLayer(gid, null, normalized);
      }
      const style = applied || meta.labelStyle || normalized;
      meta.labelStyle = style;
      if (typeof renderLayers === 'function') renderLayers();
      return {
        ok: true,
        groupId: gid,
        layer: meta.name || ('#' + gid),
        enabled: !!style.enabled,
        field: style.field,
        style: style,
        msg: style.enabled
          ? window.t('ai_labels_applied', { layer: meta.name || ('#' + gid), field: style.field })
          : window.t('ai_labels_disabled', { layer: meta.name || ('#' + gid) }),
        chips: [_aiChip(window.t('chip_labels', { layer: meta.name || ('#' + gid) }))],
      };
    });
  },

  // ── AI-12: rampa monocromática ordenada por el dato ──
  apply_color_ramp(args = {}) {
    const opts = args || {};
    let gid = _aiResolveGroupId(opts.layer != null ? opts.layer : (opts.name || opts.group));
    let fieldArg = opts.field != null ? opts.field : (opts.key != null ? opts.key : (opts.attribute != null ? opts.attribute : null));
    // Sin capa explícita ni activa: busca la capa que contiene el atributo.
    if (gid == null && fieldArg) {
      const keys = Object.keys(_manaGroupMeta || {});
      for (let i = 0; i < keys.length; i++) {
        if (_aiResolveField(keys[i], fieldArg)) { gid = keys[i]; break; }
      }
    }
    if (gid == null) {
      if (!_aiListAvailableLayers().length) {
        return { ok: false, msg: window.t('ai_no_layers'), chips: [_aiChip(window.t('ai_no_layers'), 'error')] };
      }
      return {
        ok: false,
        msg: window.t('ai_layer_not_found', { name: String(opts.layer || '') }),
        chips: [_aiChip(window.t('chip_layer_not_found', { name: String(opts.layer || '') }), 'error')],
        available: _aiListAvailableLayers(),
      };
    }
    const meta = _manaGroupMeta[gid];
    if (!fieldArg && meta && meta.categorization && meta.categorization.field) fieldArg = meta.categorization.field;
    if (!fieldArg && _aiLastRamp && String(_aiLastRamp.groupId) === String(gid)) fieldArg = _aiLastRamp.field;
    if (!fieldArg) {
      fieldArg = _aiGroupFieldKeys(gid).find(function (k) {
        return _aiGroupLayers(gid).some(function (l) { return isFinite(_aiMonoParseNumber(_aiLayerProps(l)[k])); });
      }) || null;
    }
    if (!fieldArg) {
      return { ok: false, msg: window.t('ai_ramp_no_field'), chips: [_aiChip(window.t('chip_ramp_no_field'), 'error')] };
    }
    const field = _aiResolveField(gid, fieldArg);
    if (!field) {
      return {
        ok: false,
        msg: window.t('ai_field_not_found', { field: String(fieldArg), layer: meta.name || ('#' + gid) }),
        chips: [_aiChip(window.t('chip_field_not_found', { field: String(fieldArg) }), 'error')],
      };
    }
    const layers = _aiGroupLayers(gid);
    const numericValues = layers.map(function (l) { return _aiMonoParseNumber(_aiLayerProps(l)[field]); }).filter(function (v) { return isFinite(v); });
    if (!numericValues.length) {
      return {
        ok: false,
        msg: window.t('ai_ramp_no_values', { field: field }),
        chips: [_aiChip(window.t('chip_ramp_no_values', { field: field }), 'error')],
      };
    }
    const direction = _aiNormalizeDirection(opts.direction || opts.orientation || '');
    let hue = 210;
    if (opts.hue != null && isFinite(Number(opts.hue))) hue = Number(opts.hue);
    else if (opts.color != null && opts.color !== '') {
      const h = _aiHueFromColor(opts.color);
      if (h != null) hue = h;
    } else if (opts.palette != null && opts.palette !== '') {
      const h = _aiHueFromColor(opts.palette);
      if (h != null) hue = h;
    }
    const steps = opts.steps != null ? Number(opts.steps) : AI_MONO_RAMP_STEPS;
    const result = _aiMutate(() => _aiApplyMonoRamp(gid, field, {
      hue: hue,
      steps: steps,
      direction: direction,
      borderColor: '#ffffff',
      borderWeight: 1,
    }));
    if (!result || result.ok === false) {
      const err = result && result.error;
      const msg = err === 'no_numeric_values' ? window.t('ai_ramp_no_values', { field: field }) : window.t('ai_ramp_no_field');
      return { ok: false, msg: msg, chips: [_aiChip(window.t('chip_ramp_no_values', { field: field }), 'error')] };
    }
    _aiLastRamp = { groupId: gid, field: field };
    const msg = window.t('ai_ramp_applied', {
      layer: meta.name || ('#' + gid),
      field: field,
      min: _aiFormatNumber(result.min),
      max: _aiFormatNumber(result.max),
    });
    const chips = [_aiChip(window.t('chip_ramp_applied', { field: field }))];
    if (opts.legend === true || opts.with_legend === true) {
      const legendRes = _aiSetLegend({ key: field, title: opts.legend_title || opts.legendTitle || opts.title || field, format: opts.format, layer: gid });
      if (legendRes && legendRes.ok) {
        return {
          ok: true,
          ...result,
          legend: legendRes.legend,
          msg: msg + '\n' + legendRes.msg,
          chips: chips.concat(legendRes.chips || []),
        };
      }
    }
    return {
      ok: true,
      ...result,
      msg: msg,
      chips: chips,
    };
  },

  color_by(args = {}) {
    return toolActions.apply_color_ramp(args);
  },

  // ── AI-12: leyenda declarada (misma forma que buildLegendForKey) ──
  set_legend(args = {}) {
    // Valida antes de mutar: un campo inexistente no deja undo ni guardado.
    const check = _aiSetLegend(args || {}, true);
    if (!check.ok) return check;
    return _aiMutate(() => {
      const res = _aiSetLegend(args || {});
      if (!res.ok) return res;
      return {
        ok: true,
        ...res,
        msg: res.msg,
        chips: res.chips,
      };
    });
  },

  add_legend(args = {}) {
    return toolActions.set_legend(args || {});
  },

  // Alias tolerantes para llamadas del modelo/tests con nombres afines.
  apply_ramp(args = {}) { return toolActions.apply_color_ramp(args); },
  set_color_ramp(args = {}) { return toolActions.apply_color_ramp(args); },
  color_layer_by(args = {}) { return toolActions.apply_color_ramp(args); },
  style_by_value(args = {}) { return toolActions.apply_color_ramp(args); },
  set_labels(args = {}) { return toolActions.set_layer_labels(args); },
  apply_labels(args = {}) { return toolActions.set_layer_labels(args); },
  add_layer(args = {}) { return toolActions.create_layer(args); },
  new_layer(args = {}) { return toolActions.create_layer(args); },
  use_layer(args = {}) { return toolActions.select_layer(args); },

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
    const items = res.map((r, i) => (i + 1) + '. ' + String(r.display_name || '').substring(0, 80));
    return {
      ok: true,
      msg: t('ai_results') + '\n' + items.join('\n'),
      results: res,
      ambiguous: res.length > 1,
      chips: [_aiChip(t('chip_search', {count: res.length, query: query}))],
    };
  },

  async get_location_info({ place }) {
    const res = await geocode(place);
    if (!res.length) return { ok: false, msg: t('ai_not_found', {place: place}), chips: [_aiChip(t('chip_not_found', {place: place}), 'error')] };
    const r = res[0];
    return { ok: true, msg: t('ai_location_info', { name: r.display_name, lat: (+r.lat).toFixed(5), lng: (+r.lon).toFixed(5), type: r.type || r.class || '-' }), chips: [_aiChip(t('chip_location', {place: place}))] };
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
      if (typeof window.clearOgcServices === 'function') {
        try { window.clearOgcServices(); } catch (e) {}
      }
      const projInput = document.getElementById('project-name-input');
      if (projInput) projInput.value = '';
      if (typeof setProjectName === 'function') setProjectName('');
      _aiApplyMapMetadata({ title: '', description: '', dataSource: '', dataDate: '' }, { skipSave: true });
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
    try {
      if (typeof drawnItems !== 'undefined' && drawnItems && typeof drawnItems.eachLayer === 'function') {
        drawnItems.eachLayer(function(l) {
          if (typeof L === 'undefined' || !L) return;
          if (typeof L.Marker === 'function' && l instanceof L.Marker) pts++;
          else if (typeof L.Polygon === 'function' && l instanceof L.Polygon) pols++;
          else if (typeof L.Polyline === 'function' && l instanceof L.Polyline) lns++;
        });
      }
    } catch (e) {}
    const c = (map && typeof map.getCenter === 'function') ? map.getCenter() : { lat: 0, lng: 0 };
    const metadata = _aiGetMapMetadata();
    const basemap = (typeof activeBase !== 'undefined' && activeBase) ? activeBase : '';
    let msg = window.t('ai_map_status') + '\n' +
      '• ' + window.t('ai_center_label') + ': ' + c.lat.toFixed(4) + ', ' + c.lng.toFixed(4) + '\n' +
      '• ' + window.t('ai_zoom_label') + ': ' + (map && typeof map.getZoom === 'function' ? map.getZoom() : '') + '\n' +
      '• ' + window.t('ai_points_label') + ': ' + pts + ' | ' + window.t('ai_lines_label') + ': ' + lns + ' | ' + window.t('ai_polygons_label') + ': ' + pols + '\n' +
      '• ' + window.t('ai_basemap_label') + ': ' + basemap;
    if (metadata.title) msg += '\n• ' + window.t('meta_field_title') + ': ' + metadata.title;
    if (metadata.description) msg += '\n• ' + window.t('meta_field_description') + ': ' + metadata.description;
    if (metadata.dataSource) msg += '\n• ' + window.t('meta_field_dataSource') + ': ' + metadata.dataSource;
    if (metadata.dataDate) msg += '\n• ' + window.t('meta_field_dataDate') + ': ' + metadata.dataDate;
    return {
      ok: true,
      metadata: metadata,
      msg: msg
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
    // AI-13: una URL de servicio WMS/WFS/ArcGIS se carga como capa OGC, no
    // como GeoJSON/CSV.
    if (_aiIsOgcUrl(payload) || (_aiIsOgcUrl(args.url) && args.url === payload)) {
      return toolActions.add_ogc_layer({
        url: payload,
        name: args.name,
        layers: args.layers != null ? args.layers : args.layer,
        type: args.type
      });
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
    if (typeof saveState === 'function') saveState();
    if (typeof renderLegend === 'function') {
      try { renderLegend(); } catch (e) {}
    }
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
    return { ok: true, msg: window.t('ai_help') };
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
  { type:'function', function:{ name:'import_data', description:'Importa datos al mapa: CSV con columnas lat/lng, GeoJSON, o una URL de datos (GeoJSON/CSV/WMS/WFS). Para URLs de servicios WMS/WFS/ArcGIS delega en add_ogc_layer. Úsala cuando el usuario pegue datos o una URL; no requiere clave API.', parameters:{ type:'object', properties:{ data:{type:'string',description:'Contenido CSV/GeoJSON o URL pegada'}, url:{type:'string',description:'URL a un GeoJSON, CSV o servicio OGC'}, name:{type:'string',description:'Nombre opcional de la capa'}, format:{type:'string',enum:['csv','geojson'],description:'Formato si se conoce'}, layers:{type:'string',description:'Capas WMS/WFS opcionales (separadas por comas)'}}, required:[]}}},
  { type:'function', function:{ name:'rename_feature', description:'Renombra un elemento existente del mapa identificado por su nombre', parameters:{ type:'object', properties:{ name:{type:'string',description:'Nombre actual del elemento'}, new_name:{type:'string',description:'Nombre nuevo'}}, required:['name','new_name']}}},
  { type:'function', function:{ name:'move_feature', description:'Mueve un elemento existente por su nombre a unas coordenadas o a un lugar', parameters:{ type:'object', properties:{ name:{type:'string',description:'Nombre actual del elemento'}, lat:{type:'number',description:'Latitud destino'}, lng:{type:'number',description:'Longitud destino'}, place:{type:'string',description:'Lugar destino si no se dan coordenadas'}}, required:['name']}}},
  { type:'function', function:{ name:'delete_feature', description:'Elimina solo el elemento del mapa identificado por su nombre', parameters:{ type:'object', properties:{ name:{type:'string',description:'Nombre del elemento a eliminar'}}, required:['name']}}},
  { type:'function', function:{ name:'style_feature', description:'Reestiliza un elemento existente por su nombre (color, relleno, borde, opacidad, grosor o marcador)', parameters:{ type:'object', properties:{ name:{type:'string',description:'Nombre actual del elemento'}, color:{type:'string',description:'Color principal (nombre o hex)'}, fill:{type:'string',description:'Color de relleno en polígonos'}, border:{type:'string',description:'Color de borde'}, fill_opacity:{type:'number',description:'Opacidad de relleno (0-1)'}, weight:{type:'number',description:'Grosor de línea o borde'}, opacity:{type:'number',description:'Opacidad (0-1)'}, marker_type:{type:'string',enum:['pin','circle','square','star'],description:'Tipo de marcador'}}, required:['name']}}},
  { type:'function', function:{ name:'list_layers', description:'Lista las capas del mapa con su id, nombre, tipo, número de elementos, campos disponibles y capa activa', parameters:{ type:'object', properties:{} }}},
  { type:'function', function:{ name:'set_map_metadata', description:'Fija los metadatos del mapa: título, descripción, fuente de datos (dataSource) y fecha de los datos (dataDate). Quedan guardados en el documento del mapa y se exportan con el GeoJSON.', parameters:{ type:'object', properties:{ title:{type:'string',description:'Título del mapa'}, description:{type:'string',description:'Descripción del mapa'}, dataSource:{type:'string',description:'Fuente y atribución de los datos (dataSource)'}, dataDate:{type:'string',description:'Fecha de los datos en ISO 8601 (dataDate)'} }, required:[] }}},
  { type:'function', function:{ name:'add_ogc_layer', description:'Añade una capa remota OGC al mapa: servicio WMS (teselas), WFS (features GeoJSON) o ArcGIS REST. Usa la URL del servicio; si es WMS puede indicar capas.', parameters:{ type:'object', properties:{ url:{type:'string',description:'URL del servicio WMS/WFS/ArcGIS'}, layers:{type:'string',description:'Capas WMS/WFS (separadas por comas)'}, layer:{type:'string',description:'Alias de capas'}, type:{type:'string',enum:['wms','wfs','arcgis'],description:'Tipo de servicio si se conoce'}, name:{type:'string',description:'Nombre opcional de la capa'}}, required:['url'] }}},
  { type:'function', function:{ name:'create_layer', description:'Crea una nueva capa vacía y la deja activa. Puede indicarse el tipo de geometría (point/line/polygon)', parameters:{ type:'object', properties:{ name:{type:'string',description:'Nombre de la nueva capa'}, geometry_type:{type:'string',enum:['point','line','polygon'],description:'Tipo de geometría de la capa'}}, required:[] }}},
  { type:'function', function:{ name:'select_layer', description:'Selecciona la capa activa por su nombre o id', parameters:{ type:'object', properties:{ layer:{type:'string',description:'Nombre o id de la capa'}, name:{type:'string',description:'Alias de layer'}}, required:[] }}},
  { type:'function', function:{ name:'set_layer_labels', description:'Activa o configura las etiquetas (_manaLabelStyle) de una capa: campo, tamaño, color, familia, peso, halo (haloWidth >= 2), opacidad, desplazamiento y colocación', parameters:{ type:'object', properties:{ layer:{type:'string',description:'Nombre o id de la capa (por defecto la activa)'}, enabled:{type:'boolean',description:'Mostrar u ocultar etiquetas'}, field:{type:'string',description:'Atributo a mostrar como etiqueta (p. ej. name, _manaName, Población)'}, font_family:{type:'string',description:'Familia tipográfica'}, font_size:{type:'number',description:'Tamaño en px (8-32)'}, color:{type:'string',description:'Color del texto (nombre o hex)'}, font_weight:{type:'string',enum:['normal','bold']}, font_style:{type:'string',enum:['normal','italic']}, halo_color:{type:'string',description:'Color del halo (nombre o hex)'}, halo_width:{type:'number',description:'Grosor del halo (mínimo 2)'}, opacity:{type:'number',description:'Opacidad 0-1'}, offset_x:{type:'number'}, offset_y:{type:'number'}, placement:{type:'string',enum:['auto','always']}}, required:[] }}},
  { type:'function', function:{ name:'apply_color_ramp', description:'Colorea una capa con una rampa monocromática secuencial ordenada por un atributo numérico, de claro (valor menor) a oscuro (valor mayor). Si se pide leyenda, la declara con el mismo atributo', parameters:{ type:'object', properties:{ layer:{type:'string',description:'Nombre o id de la capa (por defecto la activa)'}, field:{type:'string',description:'Atributo numérico que ordena la rampa (p. ej. Población)'}, direction:{type:'string',enum:['light-to-dark','dark-to-light'],description:'Sentido de la rampa (por defecto claro→oscuro)'}, color:{type:'string',description:'Tono o color de la rampa (nombre o hex); azul por defecto'}, hue:{type:'number',description:'Tono 0-360 de la rampa'}, steps:{type:'number',description:'Número de pasos (3-12)'}, legend:{type:'boolean',description:'Declarar también la leyenda para este atributo'}, legend_title:{type:'string',description:'Título de la leyenda'}, format:{type:'string',enum:['number','percent','meters','usd','year'],description:'Formato de los valores'}}, required:['field'] }}},
  { type:'function', function:{ name:'set_legend', description:'Declara la leyenda numérica del mapa (legendKey/legendTitle/legendFormat) a partir del atributo indicado o de la última rampa aplicada', parameters:{ type:'object', properties:{ key:{type:'string',description:'Atributo numérico de la leyenda (por defecto el de la última rampa)'}, title:{type:'string',description:'Título visible de la leyenda'}, format:{type:'string',enum:['number','percent','meters','usd','year','category','text'],description:'Formato de los valores'}, layer:{type:'string',description:'Nombre o id de la capa'}}, required:[] }}},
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

// AI-16: resultados de búsqueda accionables. Cada coincidencia se puede
// convertir en feature y, si hay varias, la lista sirve para desambiguar.
function _aiSearchResultTitle(r) {
  if (!r) return '';
  const rawName = r.name != null && r.name !== '' ? String(r.name).trim() : '';
  const display = String(r.display_name || '').trim();
  const first = display ? display.split(',')[0].trim() : '';
  const fallback = isFinite(Number(r.lat)) && isFinite(Number(r.lon != null ? r.lon : r.lng))
    ? Number(r.lat).toFixed(3) + ', ' + Number(r.lon != null ? r.lon : r.lng).toFixed(3)
    : '';
  return _aiTruncateText(rawName || first || fallback, 80);
}

function _aiSearchResultDetail(r) {
  if (!r) return '';
  const display = String(r.display_name || '').trim();
  const title = _aiSearchResultTitle(r);
  let rest = display;
  if (display && title && display.toLowerCase().indexOf(title.toLowerCase()) === 0) {
    rest = display.slice(title.length).replace(/^[\s,–—-]+/, '').trim();
  }
  const type = r.type ? String(r.type).replace(/_/g, ' ').trim() : '';
  if (rest && type && rest.toLowerCase().indexOf(type.toLowerCase()) === -1) return rest + ' · ' + type;
  if (rest) return rest;
  if (r.class) return String(r.class).replace(/_/g, ' ');
  return title && display === title ? '' : display;
}

function _aiSearchResultCoords(r) {
  if (!r) return null;
  const lat = Number(r.lat);
  const lng = Number(r.lon != null ? r.lon : r.lng);
  if (!isFinite(lat) || !isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return [lat, lng];
}

function addChatSearchResults(results) {
  if (!Array.isArray(results) || !results.length) return null;
  const msgs = document.getElementById('chat-messages');
  if (!msgs) return null;
  const rows = results.map(function (r) { return { result: r, coords: _aiSearchResultCoords(r) }; })
    .filter(function (entry) { return entry.coords; });
  if (!rows.length) return null;

  const box = document.createElement('div');
  box.className = 'chat-results' + (rows.length > 1 ? ' is-ambiguous' : '');
  box.setAttribute('role', 'list');
  box.dataset.count = String(rows.length);
  if (rows.length > 1) {
    const hint = document.createElement('div');
    hint.className = 'chat-results-hint';
    hint.textContent = t('search_disambiguate');
    box.appendChild(hint);
  }

  rows.forEach(function (entry, idx) {
    const r = entry.result;
    const coords = entry.coords;
    const title = _aiSearchResultTitle(r);
    const fullName = String(r.display_name || title).trim() || title;
    const row = document.createElement('div');
    row.className = 'chat-result';
    row.setAttribute('role', 'listitem');
    row.dataset.index = String(idx + 1);
    row.dataset.lat = String(coords[0]);
    row.dataset.lng = String(coords[1]);

    const text = document.createElement('div');
    text.className = 'chat-result-text';
    const nameEl = document.createElement('div');
    nameEl.className = 'chat-result-name';
    nameEl.textContent = title;
    text.appendChild(nameEl);
    const detail = _aiSearchResultDetail(r);
    if (detail) {
      const detailEl = document.createElement('div');
      detailEl.className = 'chat-result-detail';
      detailEl.textContent = detail;
      text.appendChild(detailEl);
    }
    row.appendChild(text);

    const actions = document.createElement('div');
    actions.className = 'chat-result-actions';

    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'chat-result-btn chat-result-add';
    addBtn.textContent = t('search_add_to_map');
    addBtn.setAttribute('aria-label', t('search_add_aria', { name: fullName }));
    addBtn.addEventListener('click', function () {
      if (addBtn.disabled) return;
      addBtn.disabled = true;
      Promise.resolve(toolActions.add_point({ lat: coords[0], lng: coords[1], name: title }))
        .then(function (res) {
          if (!res || !res.ok) {
            addBtn.disabled = false;
            const errorChip = (res && res.chips && res.chips.length)
              ? res.chips
              : [_aiChip((res && res.msg) || t('ai_error_unknown'), 'error')];
            addChatChips(errorChip);
            return;
          }
          row.classList.add('is-added');
          addBtn.textContent = t('search_added');
          addBtn.setAttribute('aria-label', t('search_added') + ': ' + fullName);
          centerBtn.disabled = true;
          addChatChips(res.chips);
        })
        .catch(function () {
          addBtn.disabled = false;
          addChatChips([_aiChip(t('ai_error_unknown'), 'error')]);
        });
    });
    actions.appendChild(addBtn);

    const centerBtn = document.createElement('button');
    centerBtn.type = 'button';
    centerBtn.className = 'chat-result-btn chat-result-center';
    centerBtn.textContent = t('search_center');
    centerBtn.setAttribute('aria-label', t('search_center_aria', { name: fullName }));
    centerBtn.addEventListener('click', function () {
      try { map.setView(coords, 14); } catch (e) {}
    });
    actions.appendChild(centerBtn);

    row.appendChild(actions);
    box.appendChild(row);
  });

  if (!box.querySelector('.chat-result')) return null;
  msgs.appendChild(box);
  msgs.scrollTop = msgs.scrollHeight;
  return box;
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
  wrap.setAttribute('role', 'status');
  wrap.setAttribute('aria-live', 'polite');
  wrap.setAttribute('aria-atomic', 'true');
  const lbl = document.createElement('div');
  lbl.className = 'msg-label';
  lbl.textContent = 'Maña AI';
  wrap.appendChild(lbl);
  const el = document.createElement('div');
  el.className = 'msg bot typing';
  el.innerHTML = '<span class="dot" aria-hidden="true"></span><span class="dot" aria-hidden="true"></span><span class="dot" aria-hidden="true"></span><span class="sr-only">' + escapeHtml(t('ai_typing')) + '</span>';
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

  // AI-13: metadatos del mapa (título, descripción, fuente y fecha)
  const metadataCmd = _aiResolveLocalMetadataCommand(cmd);
  if (metadataCmd) return metadataCmd;

  // AI-12: capas, etiquetas, rampas y leyenda (ES/EN, también combinados)
  const cartographyCmd = _aiResolveLocalCartographyCommand(cmd);
  if (cartographyCmd) return cartographyCmd;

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
  const searchM = c.match(/(?:busca(?:r)?|encuentra|find|search(?:\s+for)?)\s+(.+)/i);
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
  var meta = _aiGetMapMetadata();
  var metaOut = {};
  if (meta.description) metaOut.description = _aiTruncateText(meta.description, 220);
  if (meta.dataSource) metaOut.dataSource = _aiTruncateText(meta.dataSource, 220);
  if (meta.dataDate) metaOut.dataDate = _aiTruncateText(meta.dataDate, 60);
  if (Object.keys(metaOut).length) summary.metadata = metaOut;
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
    auth_required: 'ai_error_proxy_auth',
    quota: 'ai_error_quota',
    rate_limit: 'ai_error_rate_limit',
    server: 'ai_error_server',
    network: 'ai_error_network',
    parse: 'ai_error_parse',
    bad_request: 'ai_error_bad_request',
    aborted: 'ai_cancelled',
    unknown: 'ai_error_unknown'
  };
  const retryable = code !== 'aborted' && code !== 'auth' && code !== 'auth_required' && code !== 'bad_request' && code !== 'quota';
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
    const proxyError = resp && resp.headers && typeof resp.headers.get === 'function'
      ? String(resp.headers.get('x-ai-error') || '').toLowerCase()
      : '';
    if (proxyError === 'quota_exceeded') throw _aiErr('quota', { status: status });
    if (proxyError === 'auth_required') throw _aiErr('auth_required', { status: status });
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
    const toolSearchResults = [];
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
        if (result && Array.isArray(result.results) && result.results.length) {
          toolSearchResults.push(...result.results);
        }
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
    const out = { ok: true, msg: reply, chips: toolChips };
    if (toolSearchResults.length) out.results = toolSearchResults;
    return out;

  } catch (err) {
    chatHistory.splice(cleanupFrom);
    const info = _aiErrorInfo(err);
    if (info.code !== 'aborted') {
      try { console.warn('[chat] AI error:', info.code, err && err.status ? err.status : ''); } catch (e) {}
    }
    return _aiFailureResult(info, userText);
  }
}

// AI-17: obtiene el ID token de Firebase Auth para el proxy central. Si no hay
// sesión intenta un login anónimo (la cuota se aplica por uid). El ID token es
// la única credencial que viaja; la clave del proveedor vive en el servidor.
async function _aiAuthToken() {
  try {
    if (typeof window !== 'undefined' && window.MANA_AI_AUTH_TOKEN) {
      return String(window.MANA_AI_AUTH_TOKEN);
    }
    let user = null;
    if (typeof window !== 'undefined' && window.manaAuth &&
        typeof window.manaAuth.getCurrentUser === 'function') {
      user = window.manaAuth.getCurrentUser();
    }
    if (typeof firebase === 'undefined' || !firebase || typeof firebase.auth !== 'function') {
      if (user && typeof user.getIdToken === 'function') return await user.getIdToken();
      return '';
    }
    const auth = firebase.auth();
    if (!user) user = auth && auth.currentUser;
    if (!user && auth && typeof auth.signInAnonymously === 'function') {
      try {
        const cred = await auth.signInAnonymously();
        user = cred && cred.user;
      } catch (e) {}
    }
    if (user && typeof user.getIdToken === 'function') {
      return await user.getIdToken();
    }
  } catch (e) {}
  return '';
}

async function _callProxyAI(settings, messages, opts) {
  opts = opts || {};
  const endpoint = _aiProxyEndpoint(settings);
  if (!endpoint) throw _aiErr('bad_request');
  const token = await _aiAuthToken();
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = 'Bearer ' + token;
  const streaming = !opts.noStream;
  // No se envía apiKey, endpoint ni provider: los decide el servidor.
  const body = {
    messages: messages,
    tools: AI_TOOLS,
    tool_choice: 'auto',
    temperature: 0.3,
    max_tokens: 1024,
    stream: streaming,
  };
  const resp = await _aiFetchWithRetry(endpoint, {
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

async function callAI(settings, messages, opts) {
  opts = opts || {};
  // AI-17: modo central con proxy en Firebase Functions (la clave no sale del servidor).
  if (isProxyAI(settings)) {
    return _callProxyAI(settings, messages, opts);
  }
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
    addChatSearchResults(localResult.results);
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
    addChatSearchResults(result.results);
    return;
  }

  if (liveEl) {
    liveEl.classList.remove('streaming');
    liveEl.innerHTML = formatMsg(result.msg || '');
  } else {
    addMsg(result.msg || '', false);
  }
  addChatChips(result && result.chips);
  addChatSearchResults(result && result.results);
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
  const sessionBox = document.getElementById('ai-session-only');
  if (sessionBox) sessionBox.checked = !!s.sessionOnly;
  toggleEndpointField(s.provider);
  _showAITestResult('');
  document.getElementById('ai-settings-modal').classList.add('open');
}

function closeAISettings() {
  document.getElementById('ai-settings-modal').classList.remove('open');
}

function _aiSettingsFromForm() {
  const provider = document.getElementById('ai-provider').value;
  if (provider === MANA_PROXY_PROVIDER) {
    const modelInput = document.getElementById('ai-model');
    return {
      provider,
      apiKey: '',
      model: modelInput ? modelInput.value.trim() : '',
      endpoint: _aiProxyEndpoint({ provider })
    };
  }
  const apiKey = document.getElementById('ai-key').value.trim();
  const model = document.getElementById('ai-model').value.trim();
  const endpoint = document.getElementById('ai-endpoint').value.trim() || _aiDefaultEndpoint(provider);
  return { provider, apiKey, model, endpoint };
}

function _aiDefaultEndpoint(provider) {
  if (provider === 'anthropic') return 'https://api.anthropic.com/v1/messages';
  if (provider === 'groq') return 'https://api.groq.com/openai/v1/chat/completions';
  if (provider === 'together') return 'https://api.together.xyz/v1/chat/completions';
  if (provider === 'openai') return 'https://api.openai.com/v1/chat/completions';
  return '';
}

function _showAITestResult(message, kind) {
  const el = document.getElementById('ai-test-result');
  if (!el) return;
  el.textContent = message || '';
  el.classList.remove('ok', 'error');
  if (kind === 'ok') el.classList.add('ok');
  if (kind === 'error') el.classList.add('error');
  el.setAttribute('role', kind === 'error' ? 'alert' : 'status');
}

// Minimal 1-token ping used by «Probar conexión» to validate the key before chatting.
async function _aiPing(settings) {
  if (isProxyAI(settings)) {
    const endpoint = _aiProxyEndpoint(settings);
    const token = await _aiAuthToken();
    const proxyHeaders = { 'Content-Type': 'application/json' };
    if (token) proxyHeaders['Authorization'] = 'Bearer ' + token;
    let proxyResp;
    try {
      proxyResp = await fetch(endpoint, {
        method: 'POST',
        headers: proxyHeaders,
        body: JSON.stringify({ ping: true, stream: false }),
      });
    } catch (e) {
      throw _aiErr('network');
    }
    if (!proxyResp || !proxyResp.ok) {
      const status = (proxyResp && typeof proxyResp.status === 'number') ? proxyResp.status : 0;
      const proxyError = proxyResp && proxyResp.headers && typeof proxyResp.headers.get === 'function'
        ? String(proxyResp.headers.get('x-ai-error') || '').toLowerCase()
        : '';
      if (proxyError === 'quota_exceeded') throw _aiErr('quota', { status: status });
      if (proxyError === 'auth_required') throw _aiErr('auth_required', { status: status });
      throw _aiErr(_aiStatusCodeCode(status), { status: status });
    }
    try {
      const data = await proxyResp.json();
      if (data && data.error) {
        const payloadErr = _aiErrorFromPayload(data);
        throw payloadErr || _aiErr('server');
      }
    } catch (e) {
      if (e && e.name === 'AIError') throw e;
      throw _aiErr('parse');
    }
    return true;
  }
  const isAnthropic = settings.provider === 'anthropic';
  const headers = { 'Content-Type': 'application/json' };
  if (isAnthropic) {
    headers['x-api-key'] = settings.apiKey;
    headers['anthropic-version'] = '2023-06-01';
    headers['anthropic-dangerous-direct-browser-access'] = 'true';
  } else {
    headers['Authorization'] = 'Bearer ' + settings.apiKey;
  }
  const body = isAnthropic
    ? { model: settings.model, max_tokens: 1, messages: [{ role: 'user', content: 'ping' }] }
    : { model: settings.model, max_tokens: 1, stream: false, messages: [{ role: 'user', content: 'ping' }] };
  let resp;
  try {
    resp = await fetch(settings.endpoint, {
      method: 'POST',
      headers: headers,
      body: JSON.stringify(body),
    });
  } catch (e) {
    throw _aiErr('network');
  }
  if (!resp || !resp.ok) {
    const status = (resp && typeof resp.status === 'number') ? resp.status : 0;
    throw _aiErr(_aiStatusCodeCode(status), { status: status });
  }
  try { await resp.json(); } catch (e) { throw _aiErr('parse'); }
  return true;
}

async function testAIConnection() {
  const settings = _aiSettingsFromForm();
  const proxy = isProxyAI(settings);
  if (!proxy) {
    const keyCheck = validateAIKeyFormat(settings.apiKey);
    if (!keyCheck.ok) {
      _showAITestResult(t(keyCheck.reason === 'empty' ? 'ai_key_empty' : 'ai_key_format'), 'error');
      return { ok: false, error: keyCheck.reason };
    }
  }
  if (!proxy && !settings.endpoint) {
    _showAITestResult(t('ai_test_error'), 'error');
    return { ok: false, error: 'bad_request' };
  }
  const btn = document.getElementById('ai-test-btn');
  const prevLabel = btn ? btn.textContent : '';
  if (btn) { btn.disabled = true; btn.textContent = t('ai_testing'); }
  _showAITestResult(t('ai_testing'), '');
  try {
    await _aiPing(settings);
    _showAITestResult(t(proxy ? 'ai_test_ok_proxy' : 'ai_test_ok'), 'ok');
    return { ok: true };
  } catch (err) {
    const info = _aiErrorInfo(err);
    const key = info.code === 'auth_required' ? 'ai_error_proxy_auth'
      : info.code === 'quota' ? 'ai_error_quota'
      : info.code === 'network' ? 'ai_test_network'
      : info.code === 'auth' ? (proxy ? 'ai_error_proxy_auth' : 'ai_test_invalid_key')
      : 'ai_test_error';
    _showAITestResult(t(key), 'error');
    return { ok: false, error: info.code };
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = prevLabel || t('ai_test_connection'); }
  }
}

function saveAISettings() {
  const settings = _aiSettingsFromForm();
  const proxy = isProxyAI(settings);
  const apiKey = proxy ? '' : settings.apiKey;
  if (apiKey) {
    const keyCheck = validateAIKeyFormat(apiKey);
    if (!keyCheck.ok) {
      _showAITestResult(t('ai_key_format'), 'error');
      return;
    }
  }
  if (proxy) settings.apiKey = '';
  const sessionBox = document.getElementById('ai-session-only');
  const sessionOnly = !!(sessionBox && sessionBox.checked);
  saveSettings(settings, { sessionOnly });
  closeAISettings();
  updateAIBadge();
  if (apiKey || proxy) {
    const label = proxy
      ? t('ai_provider_mana')
      : settings.provider + ' / ' + settings.model;
    addMsg(t('ai_configured') + ' **' + label + '**. ' + t('ai_configured_suffix'), false);
  }
  // Update pro indicator
  if (typeof updateProIndicator === 'function') updateProIndicator();
}

function toggleEndpointField(provider) {
  const row = document.getElementById('ai-endpoint-row');
  const endpointInput = document.getElementById('ai-endpoint');
  const modelInput = document.getElementById('ai-model');
  const keyInput = document.getElementById('ai-key');
  if (keyInput) keyInput.disabled = false;
  if (modelInput) modelInput.disabled = false;
  if (provider === MANA_PROXY_PROVIDER) {
    row.style.display = 'none';
    endpointInput.value = _aiProxyEndpoint({ provider });
    if (keyInput) { keyInput.value = ''; keyInput.disabled = true; }
    if (modelInput) { modelInput.value = ''; modelInput.disabled = true; modelInput.placeholder = 'Maña AI'; }
    return;
  }
  if (provider === 'openai') {
    row.style.display = 'none';
    endpointInput.value = 'https://api.openai.com/v1/chat/completions';
    modelInput.placeholder = 'gpt-4o-mini';
    if (!modelInput.value) modelInput.value = 'gpt-4o-mini';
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
