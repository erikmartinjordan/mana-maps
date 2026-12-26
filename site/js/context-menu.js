// ── context-menu.js ─ Right-click menu, toast, & in-app dialogs ──

// ═══════════════════════════════════════════════════════════════
// CENTRALIZED COLOR PALETTE
// Adding a new color: edit only this array.
// ═══════════════════════════════════════════════════════════════
const SWATCH_PALETTE = [
  { hex: '#e8b86d', name: '\u00C1mbar' },
  { hex: '#0ea5e9', name: 'Azul' },
  { hex: '#6366f1', name: '\u00CDndigo' },
  { hex: '#10b981', name: 'Menta' },
  { hex: '#f59e0b', name: 'Dorado' },
  { hex: '#ef4444', name: 'Rojo' },
  { hex: '#ec4899', name: 'Rosa' },
  { hex: '#8b5cf6', name: 'P\u00FArpura' },
  { hex: '#f97316', name: 'Naranja' },
  { hex: '#64748b', name: 'Pizarra' },
];

const LAYER_CTX_PALETTE = SWATCH_PALETTE;

// Extended palette for categorization
const CTX_PALETTE = [
  '#e8b86d','#0ea5e9','#6366f1','#10b981','#f59e0b','#ef4444','#ec4899',
  '#8b5cf6','#64748b','#f97316','#14b8a6','#a855f7','#84cc16',
  '#e11d48','#0284c7','#ca8a04','#7c3aed','#059669','#dc2626'
];

// Fill swatch rows (polygons only). The rows are populated on load and kept in
// sync by `_markCtxSwatch` so the menu shows the current fill and border.
function _populateCtxSwatches(row, palette, handler) {
  if (!row) return;
  row.innerHTML = '';
  palette.forEach(s => {
    const div = document.createElement('div');
    div.className = 'ctx-swatch';
    div.dataset.color = s.hex;
    div.style.background = s.hex;
    div.title = s.name;
    div.setAttribute('role', 'button');
    div.setAttribute('aria-label', s.name);
    div.onclick = function() { handler(s.hex); };
    row.appendChild(div);
  });
}

function _markCtxSwatch(row, color) {
  if (!row) return;
  const wanted = color ? String(color).toLowerCase() : '';
  row.querySelectorAll('.ctx-swatch').forEach(el => {
    const swatch = String(el.dataset.color || '').toLowerCase();
    const on = !!wanted && (swatch === wanted || swatch === _normalizeHex(wanted));
    el.classList.toggle('active', on);
    el.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
}

function _normalizeHex(color) {
  let c = String(color || '').toLowerCase();
  if (/^#[0-9a-f]{3}$/.test(c)) c = '#' + c[1] + c[1] + c[2] + c[2] + c[3] + c[3];
  return c;
}

// ── Dual swatch (relleno + borde) ───────────────────────────────
// Cada entrada de la paleta es un par: centro = relleno, anillo = borde
// derivado. Al pulsarlo se aplican los dos. El selector personalizado añade
// pares nuevos que aparecen en «Tus colores» dentro de los dos menús.
const CUSTOM_PAIRS = [];
let _customCtx = null;
let _customDraft = null;
let _customMode = 'border';
let _customBorderLocked = false;
let _customPop = null;
let _customAnchor = null;
let _customCloseTimer = null;

function _pairBorder(fill) {
  const c = _normalizeHex(fill).replace('#', '');
  if (!/^[0-9a-f]{6}$/i.test(c)) return fill;
  const n = parseInt(c, 16);
  const h = function(v) { return ('0' + Math.max(0, Math.min(255, v)).toString(16)).slice(-2); };
  return '#' + h(Math.round(((n >> 16) & 255) * 0.7)) +
               h(Math.round(((n >> 8) & 255) * 0.7)) +
               h(Math.round((n & 255) * 0.7));
}

function _colorLabel(hex) {
  const hit = SWATCH_PALETTE.find(function(c) {
    return c.hex.toLowerCase() === String(hex || '').toLowerCase();
  });
  return hit ? hit.name : String(hex || '').toUpperCase();
}

function _makeDual(fill, border, label, tip, onClick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'ctx-dual';
  b.dataset.fill = fill;
  b.dataset.border = border;
  b.style.setProperty('--c', fill);
  b.style.setProperty('--b', border);
  b.setAttribute('aria-label', tip || label);
  b.setAttribute('data-tip', tip || label);
  b.innerHTML = '<span class="ctx-dual-border"></span><span class="ctx-dual-fill"></span>';
  b.onclick = onClick;
  return b;
}

function _renderDualRow(rowId, kind) {
  const row = document.getElementById(rowId);
  if (!row) return;
  row.innerHTML = '';
  SWATCH_PALETTE.forEach(function(c) {
    const border = _pairBorder(c.hex);
    const tip = (t('ctx_apply_pair') || 'Aplicar relleno y borde') + ' · ' + c.name;
    row.appendChild(_makeDual(c.hex, border, c.name, tip, function() {
      _applyPair(kind, c.hex, border);
    }));
  });
  const custom = document.createElement('button');
  custom.type = 'button';
  custom.className = 'ctx-dual ctx-dual-custom';
  custom.setAttribute('aria-label', t('ctx_custom_title') || 'Color personalizado');
  custom.setAttribute('data-tip', t('ctx_custom_title') || 'Color personalizado');
  custom.innerHTML = '<span class="ctx-dual-border"></span><span class="ctx-dual-fill"></span>';
  custom.onclick = function() { _openCustomPopover(kind, custom); };
  row.appendChild(custom);
}

function _renderDualRows() {
  _renderDualRow('ctx-dual-row', 'ctx');
  _renderDualRow('lctx-dual-row', 'lctx');
}

function _renderCustomPairsUI() {
  [['ctx'], ['lctx']].forEach(function(entry) {
    const kind = entry[0];
    const row = document.getElementById(kind + '-custom-row');
    const sec = document.getElementById(kind + '-custom-sec');
    if (!row) return;
    row.innerHTML = '';
    const has = CUSTOM_PAIRS.length > 0;
    if (sec) sec.style.display = has ? 'block' : 'none';
    row.style.display = has ? 'flex' : 'none';
    CUSTOM_PAIRS.forEach(function(pair) {
      const label = _colorLabel(pair.fill);
      const tip = (t('ctx_apply_pair') || 'Aplicar relleno y borde') + ' · ' + label;
      row.appendChild(_makeDual(pair.fill, pair.border, label, tip, function() {
        _applyPair(kind, pair.fill, pair.border);
      }));
    });
  });
  _updateCtxDualUI();
  _updateLctxDualUI();
}

function _applyPair(kind, fill, border) {
  if (kind === 'ctx') {
    if (typeof ctxApplyPair === 'function') ctxApplyPair(fill, border);
  } else if (typeof lctxApplyPair === 'function') {
    lctxApplyPair(fill, border);
  }
}

function _syncDualUI(kind, layers) {
  const areas = (layers || []).filter(_isAreaLayer);
  if (!areas.length) return;
  const first = areas[0];
  const fill = _layerFillColor(first) || '#e8b86d';
  const border = _layerBorderColor(first) || _pairBorder(fill);
  const opacity = Math.round(_layerFillOpacity(first) * 100);
  const rows = [document.getElementById(kind + '-dual-row'), document.getElementById(kind + '-custom-row')];
  rows.forEach(function(row) {
    if (!row) return;
    row.querySelectorAll('.ctx-dual[data-fill]').forEach(function(el) {
      const on = el.dataset.fill.toLowerCase() === fill.toLowerCase() &&
        el.dataset.border.toLowerCase() === border.toLowerCase();
      el.classList.toggle('is-on', on);
    });
  });
  const mr = document.getElementById(kind + '-mini-ring');
  if (mr) mr.style.borderColor = border;
  const md = document.getElementById(kind + '-mini-dot');
  if (md) md.style.background = fill;
  const bn = document.getElementById(kind + '-border-name');
  if (bn) bn.textContent = _colorLabel(border);
  const fn = document.getElementById(kind + '-fill-name');
  if (fn) fn.textContent = _colorLabel(fill);
  const slider = document.getElementById(kind + '-fill-opacity');
  if (slider) slider.value = opacity;
  const num = document.getElementById(kind + '-fill-opacity-val');
  if (num) {
    if (num.classList.contains('ctx-op-num')) num.textContent = opacity;
    const wrap = num.closest && num.closest('.ctx-op-val');
    if (wrap) {
      wrap.setAttribute('aria-valuenow', opacity);
      const input = wrap.querySelector('.ctx-op-input');
      if (input && input.hidden) input.value = opacity;
    }
  }
}

function _updateCtxDualUI() {
  if (ctxTargetLayer && _isAreaLayer(ctxTargetLayer)) _syncDualUI('ctx', [ctxTargetLayer]);
}

function _updateLctxDualUI() {
  if (_lctxType != null) _syncDualUI('lctx', _getLctxLayers());
}

function _bindOpacityField(wrap, getValue, setValue) {
  if (!wrap || wrap.dataset.opBound) return;
  wrap.dataset.opBound = '1';
  const num = wrap.querySelector('.ctx-op-num');
  const input = wrap.querySelector('.ctx-op-input');
  if (!num || !input) return;
  function paint(v) {
    num.textContent = v;
    wrap.setAttribute('aria-valuenow', v);
  }
  function startEdit() {
    if (!input.hidden) return;
    input.value = getValue();
    input.hidden = false;
    num.hidden = true;
    wrap.classList.add('editing');
    input.focus();
    input.select();
  }
  function commit() {
    if (input.hidden) return;
    let n = parseFloat(input.value);
    if (isNaN(n)) n = getValue();
    n = Math.max(0, Math.min(100, Math.round(n)));
    input.hidden = true;
    num.hidden = false;
    wrap.classList.remove('editing');
    paint(n);
    setValue(n);
  }
  function cancel() {
    if (input.hidden) return;
    input.hidden = true;
    num.hidden = false;
    wrap.classList.remove('editing');
    paint(getValue());
  }
  wrap.addEventListener('dblclick', function(e) { e.preventDefault(); startEdit(); });
  wrap.addEventListener('keydown', function(e) {
    if (e.target !== wrap || !input.hidden) return;
    if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); startEdit(); return; }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const v = Math.max(0, Math.min(100, getValue() + (e.key === 'ArrowUp' ? 1 : -1)));
      paint(v);
      setValue(v);
    }
  });
  input.addEventListener('input', function() {
    this.value = this.value.replace(/[^0-9]/g, '').slice(0, 3);
  });
  input.addEventListener('keydown', function(e) {
    if (e.key === 'Enter') { e.preventDefault(); commit(); }
    if (e.key === 'Escape') { e.preventDefault(); cancel(); }
  });
  input.addEventListener('blur', commit);
}

function _bindDualOpacityFields() {
  const ctxWrap = document.querySelector('#ctx-fill-row .ctx-op-val');
  if (ctxWrap) {
    _bindOpacityField(ctxWrap,
      function() { return ctxTargetLayer && _isAreaLayer(ctxTargetLayer) ? Math.round(_layerFillOpacity(ctxTargetLayer) * 100) : 80; },
      function(v) { ctxSetFillOpacity(v); });
  }
  const lctxWrap = document.querySelector('#lctx-fill-row .ctx-op-val');
  if (lctxWrap) {
    _bindOpacityField(lctxWrap,
      function() {
        const area = _getLctxLayers().filter(_isAreaLayer)[0];
        return area ? Math.round(_layerFillOpacity(area) * 100) : 80;
      },
      function(v) { lctxSetFillOpacity(v); });
  }
}

function _customTargetArea() {
  const layers = _customCtx === 'ctx' ? [ctxTargetLayer] : _getLctxLayers();
  return (layers || []).filter(_isAreaLayer)[0] || null;
}

function _syncCustomPopover() {
  if (!_customPop || !_customDraft) return;
  const mode = _customMode;
  const hex = mode === 'fill' ? _customDraft.fill : _customDraft.border;
  _customPop.querySelector('#ctx-cp-native').value = hex;
  _customPop.querySelector('#ctx-cp-hex').value = hex;
  _customPop.querySelector('#ctx-cp-mode').textContent =
    mode === 'fill' ? (t('ctx_fill_color') || 'Relleno') : (t('ctx_border_color') || 'Borde');
  const area = _customTargetArea();
  const pct = mode === 'fill' ? (area ? Math.round(_layerFillOpacity(area) * 100) : 80) : 100;
  _customPop.querySelector('#ctx-cp-op').textContent = pct + '%';
  const prev = _customPop.querySelector('.ctx-cp-preview');
  prev.style.setProperty('--c', hex);
  prev.style.setProperty('--o', mode === 'fill' ? pct / 100 : 1);
  _customPop.querySelectorAll('.ctx-cp-tab').forEach(function(tab) {
    const on = tab.dataset.mode === mode;
    tab.classList.toggle('on', on);
    tab.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  const tabs = _customPop.querySelectorAll('.ctx-cp-tab');
  if (tabs[0]) tabs[0].textContent = t('ctx_border_color') || 'Borde';
  if (tabs[1]) tabs[1].textContent = t('ctx_fill_color') || 'Relleno';
  const add = _customPop.querySelector('#ctx-cp-add');
  if (add) add.textContent = t('ctx_custom_add') || 'Añadir color al menú';
  const note = _customPop.querySelector('.ctx-cp-note');
  if (note) note.textContent = t('ctx_custom_note') || '';
}

function _positionCustomPopover(anchor) {
  if (!_customPop) return;
  const r = anchor.getBoundingClientRect();
  const pw = _customPop.offsetWidth || 236;
  const ph = _customPop.offsetHeight || 160;
  const left = Math.max(8, Math.min(window.innerWidth - pw - 8, r.left + r.width / 2 - pw / 2));
  let top = r.bottom + 8;
  if (top + ph > window.innerHeight - 8) top = Math.max(8, r.top - ph - 8);
  _customPop.style.left = Math.round(left) + 'px';
  _customPop.style.top = Math.round(top) + 'px';
}

function _ensureCustomPopover() {
  if (_customPop && _customPop.isConnected) return _customPop;
  const pop = document.createElement('div');
  pop.className = 'ctx-custom-pop';
  pop.hidden = true;
  pop.innerHTML =
    '<div class="ctx-cp-tabs" role="tablist">' +
      '<button class="ctx-cp-tab on" type="button" data-mode="border" role="tab">' + (t('ctx_border_color') || 'Borde') + '</button>' +
      '<button class="ctx-cp-tab" type="button" data-mode="fill" role="tab">' + (t('ctx_fill_color') || 'Relleno') + '</button>' +
    '</div>' +
    '<div class="ctx-cp-main">' +
      '<label class="ctx-cp-big" title="' + (t('ctx_custom_title') || 'Color personalizado') + '">' +
        '<input type="color" id="ctx-cp-native" aria-label="' + (t('ctx_custom_title') || 'Color personalizado') + '">' +
        '<span class="ctx-cp-preview"></span>' +
      '</label>' +
      '<div class="ctx-cp-fields">' +
        '<div class="ctx-cp-mode-row"><span class="ctx-cp-mode" id="ctx-cp-mode"></span><span class="ctx-cp-op" id="ctx-cp-op"></span></div>' +
        '<input type="text" class="ctx-cp-hex" id="ctx-cp-hex" maxlength="7" spellcheck="false" aria-label="HEX">' +
      '</div>' +
    '</div>' +
    '<button class="ctx-cp-add" id="ctx-cp-add" type="button">' + (t('ctx_custom_add') || 'Añadir color al menú') + '</button>' +
    '<p class="ctx-cp-note">' + (t('ctx_custom_note') || '') + '</p>';
  document.body.appendChild(pop);
  _customPop = pop;
  // Los clics del popover no deben cerrar el menú contextual que lo abrió.
  pop.addEventListener('click', function(e) { e.stopPropagation(); });
  pop.addEventListener('mousedown', function(e) { e.stopPropagation(); });
  pop.addEventListener('pointerdown', function(e) { e.stopPropagation(); });
  pop.querySelectorAll('.ctx-cp-tab').forEach(function(tab) {
    tab.onclick = function() { _customMode = tab.dataset.mode; _syncCustomPopover(); };
  });
  pop.querySelector('#ctx-cp-native').addEventListener('input', function(e) {
    _commitCustomColor(e.target.value);
  });
  const hex = pop.querySelector('#ctx-cp-hex');
  hex.addEventListener('change', function() {
    const v = hex.value.trim();
    if (/^#?[0-9a-f]{6}$/i.test(v)) {
      _commitCustomColor(v.charAt(0) === '#' ? v.toLowerCase() : '#' + v.toLowerCase());
    } else {
      _syncCustomPopover();
    }
  });
  hex.addEventListener('keydown', function(e) {
    if (e.key === 'Enter') { e.preventDefault(); hex.blur(); }
  });
  pop.querySelector('#ctx-cp-add').addEventListener('click', _addCustomPair);
  document.addEventListener('pointerdown', function(e) {
    if (!_customPop || _customPop.hidden) return;
    if (_customPop.contains(e.target)) return;
    if (_customAnchor && _customAnchor.contains(e.target)) return;
    _closeCustomPopover();
  }, true);
  document.addEventListener('keydown', function(e) {
    if (e.key === 'Escape') _closeCustomPopover();
  }, true);
  window.addEventListener('scroll', _closeCustomPopover, true);
  window.addEventListener('resize', _closeCustomPopover);
  return pop;
}

function _openCustomPopover(kind, anchor) {
  const layers = kind === 'ctx' ? [ctxTargetLayer] : _getLctxLayers();
  const area = (layers || []).filter(_isAreaLayer)[0];
  if (!area) return;
  _ensureCustomPopover();
  clearTimeout(_customCloseTimer);
  _customCtx = kind;
  _customAnchor = anchor;
  _customMode = 'border';
  _customBorderLocked = false;
  const fill = _layerFillColor(area) || '#e8b86d';
  _customDraft = { fill: fill, border: _layerBorderColor(area) || _pairBorder(fill) };
  _customPop.hidden = false;
  _syncCustomPopover();
  _positionCustomPopover(anchor);
  requestAnimationFrame(function() { _customPop.classList.add('on'); });
}

function _closeCustomPopover() {
  if (!_customPop || _customPop.hidden) return;
  _customPop.classList.remove('on');
  clearTimeout(_customCloseTimer);
  _customCloseTimer = setTimeout(function() { if (_customPop) _customPop.hidden = true; }, 140);
  _customAnchor = null;
  _customCtx = null;
}

function _commitCustomColor(value) {
  if (!_customDraft) return;
  _customDraft[_customMode] = value;
  if (_customMode === 'fill' && !_customBorderLocked) _customDraft.border = _pairBorder(value);
  if (_customMode === 'border') _customBorderLocked = true;
  _applyPair(_customCtx, _customDraft.fill, _customDraft.border);
  _syncCustomPopover();
}

function _addCustomPair() {
  if (!_customDraft) return;
  const fill = _customDraft.fill;
  const border = _customDraft.border;
  const key = (fill + '|' + border).toLowerCase();
  const isBase = SWATCH_PALETTE.some(function(c) {
    return c.hex.toLowerCase() === fill.toLowerCase() && _pairBorder(c.hex).toLowerCase() === border.toLowerCase();
  });
  const dup = CUSTOM_PAIRS.some(function(p) {
    return (p.fill + '|' + p.border).toLowerCase() === key;
  });
  if (!isBase && !dup) CUSTOM_PAIRS.push({ fill: fill, border: border });
  _renderCustomPairsUI();
  _applyPair(_customCtx, fill, border);
  _closeCustomPopover();
}

// Render swatches programmatically on load
document.addEventListener('DOMContentLoaded', () => {
  // P3.10: Accessibility - add aria-live to toast
  const toastEl = document.getElementById('toast');
  if (toastEl) toastEl.setAttribute('aria-live', 'polite');

  // ── Sidebar color row ──
  const sidebarRow = document.getElementById('color-row');
  if (sidebarRow) {
    sidebarRow.innerHTML = '';
    SWATCH_PALETTE.forEach((s, i) => {
      const div = document.createElement('div');
      div.className = 'color-swatch' + (i === 0 ? ' active' : '');
      div.dataset.color = s.hex;
      div.style.background = s.hex;
      div.title = s.name;
      div.onclick = function() { setDrawColor(s.hex, this); };
      sidebarRow.appendChild(div);
    });
  }

  // ── Context menu (#ctx-menu) color row ──
  _populateCtxSwatches(
    document.querySelector('#ctx-style-section .ctx-color-row'),
    SWATCH_PALETTE,
    ctxSetColor
  );
  _populateCtxSwatches(document.getElementById('ctx-fill-color-row'), SWATCH_PALETTE, ctxSetFillColor);

  // ── Layer context menu (#layer-ctx-menu) color row ──
  _populateCtxSwatches(
    document.querySelector('#layer-ctx-menu .ctx-color-row'),
    LAYER_CTX_PALETTE,
    lctxSetColor
  );
  _populateCtxSwatches(document.getElementById('lctx-fill-color-row'), LAYER_CTX_PALETTE, lctxSetFillColor);

  // ── Dual swatch rows + campos de opacidad editables ──
  _renderDualRows();
  _renderCustomPairsUI();
  _bindDualOpacityFields();
});


// ═══════════════════════════════════════════════════════════════
// IN-APP CONFIRM DIALOG (replaces browser confirm())
// ═══════════════════════════════════════════════════════════════
let _confirmResolve = null;

function manaConfirm(msg) {
  return new Promise(resolve => {
    _confirmResolve = resolve;
    const modal = document.getElementById('confirm-modal');
    document.getElementById('confirm-modal-msg').innerHTML = msg;
    modal.classList.add('open');
  });
}

function confirmOk() {
  document.getElementById('confirm-modal').classList.remove('open');
  if (_confirmResolve) { _confirmResolve(true); _confirmResolve = null; }
}

function confirmCancel() {
  document.getElementById('confirm-modal').classList.remove('open');
  if (_confirmResolve) { _confirmResolve(false); _confirmResolve = null; }
}

// ═══════════════════════════════════════════════════════════════
// IN-APP ALERT / NOTIFICATION (replaces browser alert())
// ═══════════════════════════════════════════════════════════════
let _alertTimer = null;

function manaAlert(msg, type) {
  type = type || 'info';
  const el = document.getElementById('mana-alert');
  const icon = type === 'error' ? '\u26A0\uFE0F'
             : type === 'warning' ? '\u26A0\uFE0F'
             : '\u2139\uFE0F';
  el.innerHTML = '<span class="mana-alert-icon">' + icon + '</span><span class="mana-alert-text">' + msg + '</span>';
  el.className = 'mana-alert show ' + type;
  if (_alertTimer) clearTimeout(_alertTimer);
  _alertTimer = setTimeout(() => el.classList.remove('show'), type === 'error' ? 5000 : 3500);
}



// ── TOAST ──
let toastTimer = null;

function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

// ── MENUS ──
function toggleMenu(id, e) {
  e.stopPropagation();
  const m = document.getElementById(id);
  const trigger = e.currentTarget;
  const wasOpen = m.classList.contains('open');
  document.querySelectorAll('.drop-menu').forEach(function(x) {
    x.classList.remove('open');
    const btn = x.parentElement && x.parentElement.querySelector('button[aria-expanded]');
    if (btn) btn.setAttribute('aria-expanded', 'false');
  });
  if (!wasOpen) {
    m.classList.add('open');
    if (trigger) trigger.setAttribute('aria-expanded', 'true');
  } else if (trigger) {
    trigger.setAttribute('aria-expanded', 'false');
  }
}

document.addEventListener('click', () =>
  document.querySelectorAll('.drop-menu').forEach(function(x) {
    x.classList.remove('open');
    const btn = x.parentElement && x.parentElement.querySelector('button[aria-expanded]');
    if (btn) btn.setAttribute('aria-expanded', 'false');
  })
);

// ── CONTEXT MENU ──
let ctxLatLng = null, ctxTargetLayer = null;

// Helper: distance from point to polyline segment (in pixels)
function distToSegment(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function isNearPolyline(latlng, layer, threshold) {
  threshold = threshold || 12;
  const ep = map.latLngToContainerPoint(latlng);
  const latlngs = layer.getLatLngs();
  // Handle nested arrays (polygons, multi-polylines)
  const rings = Array.isArray(latlngs[0]) && latlngs[0] instanceof L.LatLng
    ? [latlngs] : (Array.isArray(latlngs[0]) ? latlngs : [latlngs]);
  for (const ring of rings) {
    const flat = Array.isArray(ring[0]) ? ring[0] : ring;
    for (let i = 0; i < flat.length - 1; i++) {
      const a = map.latLngToContainerPoint(flat[i]);
      const b = map.latLngToContainerPoint(flat[i + 1]);
      if (distToSegment(ep, a, b) < threshold) return true;
    }
  }
  return false;
}

map.on('contextmenu', e => {
  L.DomEvent.preventDefault(e);
  ctxLatLng = e.latlng;
  ctxTargetLayer = null;

  // Clean up polygon measurements
  if (window._polyMeasureLayers) {
    window._polyMeasureLayers.forEach(function(l) { map.removeLayer(l); });
    window._polyMeasureLayers = null;
  }

  // Detect layer under click with proper proximity checks
  let bestDist = Infinity;
  drawnItems.eachLayer(l => {
    if (l instanceof L.Marker) {
      const pt = map.latLngToContainerPoint(l.getLatLng());
      const ep = map.latLngToContainerPoint(e.latlng);
      const d = Math.hypot(pt.x - ep.x, pt.y - ep.y);
      if (d < 24 && d < bestDist) { bestDist = d; ctxTargetLayer = l; }
    } else if (l instanceof L.Polygon) {
      // For polygons: check fill area OR border proximity
      if (l.getBounds().contains(e.latlng)) {
        ctxTargetLayer = l; bestDist = 0;
      } else if (isNearPolyline(e.latlng, l, 12)) {
        ctxTargetLayer = l; bestDist = 5;
      }
    } else if (l instanceof L.Polyline) {
      if (isNearPolyline(e.latlng, l, 14)) {
        ctxTargetLayer = l; bestDist = 5;
      }
    } else if (l instanceof L.Circle) {
      const center = l.getLatLng();
      const dist = e.latlng.distanceTo(center);
      if (dist <= l.getRadius()) {
        ctxTargetLayer = l; bestDist = 0;
      }
    }
  });

  document.getElementById('ctx-coords').textContent =
    e.latlng.lat.toFixed(5) + ', ' + e.latlng.lng.toFixed(5);

  // Update style section visibility and controls
  try { updateCtxStyleSection(); } catch(err) { console.warn('ctx style error:', err); }

  const menu = document.getElementById('ctx-menu');
  menu.classList.add('open');
  _positionFixedMenu(menu, e.originalEvent.clientX, e.originalEvent.clientY);
});

function closeCtx() {
  document.getElementById('ctx-menu').classList.remove('open');
}

// Prevent clicks INSIDE the context menu from closing it
document.getElementById('ctx-menu').addEventListener('click', e => {
  e.stopPropagation();
});
document.getElementById('ctx-menu').addEventListener('mousedown', e => {
  e.stopPropagation();
});

// Close menu when clicking outside or pressing Escape
document.addEventListener('click', e => {
  const menu = document.getElementById('ctx-menu');
  if (!menu.contains(e.target)) closeCtx();
});
document.addEventListener('contextmenu', e => {
  // Don't close on right-click (the handler will reopen it)
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { closeCtx(); closeAttributeDrawer(); }
});

function ctxCopyCoords() {
  const text = document.getElementById('ctx-coords').textContent;
  navigator.clipboard.writeText(text).then(() => {
    showToast(t('toast_coords_copied'));
  }).catch(() => {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    showToast(t('toast_coords_copied'));
  });
  closeCtx();
}

async function ctxAddPoint() {
  if (!ctxLatLng) return;
  closeCtx();
  const name = await askName(t('name_point'), t('default_point_name'));
  if (name === null) return;
  const icon = makeMarkerIcon(drawColor, markerType);
  const m = L.marker(ctxLatLng, { icon });
  m._manaName = name;
  m._manaColor = drawColor;
  m._manaMarkerType = markerType;
  m.bindPopup('<strong>' + name + '</strong>');
  addDrawnLayerToGroup(m);
  if (typeof manaWaveOnMap === 'function') manaWaveOnMap(map, ctxLatLng);
  stats();
  if (typeof saveState === 'function') saveState();
}

function ctxCenterHere() {
  if (!ctxLatLng) return;
  closeCtx();
  map.setView(ctxLatLng, map.getZoom());
}

function ctxDeleteLayer() {
  if (!ctxTargetLayer) return;
  closeCtx();
  if (typeof pushUndo === 'function') pushUndo();
  var target = ctxTargetLayer;
  ctxTargetLayer = null;
  if (typeof manaDeleteFeatureLayer === 'function') {
    manaDeleteFeatureLayer(target);
  } else {
    var gid = target._manaGroupId;
    drawnItems.removeLayer(target);
    if (gid && _manaGroupMeta[gid]) {
      _manaGroupMeta[gid].allLayers = _manaGroupMeta[gid].allLayers.filter(function(l) { return l !== target; });
      _manaGroupMeta[gid].hiddenLayers.delete(target);
      refreshLabelsForLayer(gid);
    }
  }
  stats();
  if (typeof saveState === 'function') saveState();
}


// ═══════════════════════════════════════════════════════════════
// LAYER STYLING (from context menu)
// ═══════════════════════════════════════════════════════════════

// `_manaColor` es el color del dato (relleno de polígonos, trazo de líneas y
// marcador de puntos) y `options.color` el borde en polígonos. Estas ayudas
// evitan que cambiar el borde pise el relleno (y al contrario).
function _isAreaLayer(l) {
  return !!(l && typeof L !== 'undefined' && l instanceof L.Polygon);
}

function _layerFillColor(l) {
  if (!l) return null;
  if (l.options && typeof l.options.fillColor === 'string' && l.options.fillColor) return l.options.fillColor;
  if (typeof l._manaColor === 'string' && l._manaColor) return l._manaColor;
  if (l.options && typeof l.options.color === 'string' && l.options.color) return l.options.color;
  return null;
}

function _layerBorderColor(l) {
  if (!l) return null;
  if (l.options && typeof l.options.color === 'string' && l.options.color) return l.options.color;
  return _layerFillColor(l);
}

function _layerMainColor(l) {
  if (!l) return null;
  if (_isAreaLayer(l)) return _layerFillColor(l);
  if (typeof l._manaColor === 'string' && l._manaColor) return l._manaColor;
  if (l.options && typeof l.options.color === 'string' && l.options.color) return l.options.color;
  return null;
}

// Color principal del grupo: relleno del primer polígono, si no el trazo de la
// primera línea o el color del primer punto.
function _groupMainColor(layers) {
  const list = layers || [];
  for (const l of list) {
    if (_isAreaLayer(l)) {
      const c = _layerFillColor(l);
      if (c) return c;
    }
  }
  for (const l of list) {
    const c = _layerMainColor(l);
    if (c) return c;
  }
  return null;
}

function _syncGroupMainColor(gid) {
  const meta = gid != null ? _manaGroupMeta[gid] : null;
  if (!meta) return;
  const main = _groupMainColor(meta.allLayers);
  if (main) meta.color = main;
}

function _hasAreaLayer(layers) {
  return (layers || []).some(l => _isAreaLayer(l));
}

function _layerFillOpacity(l) {
  if (!l || !l.options || typeof l.options.fillOpacity !== 'number') return 0.8;
  return Math.max(0, Math.min(1, l.options.fillOpacity));
}

function _setFillColorOnLayer(l, color) {
  if (!_isAreaLayer(l) || typeof l.setStyle !== 'function') return false;
  l.setStyle({ fillColor: color, fill: true });
  l._manaColor = color;
  return true;
}

function _setFillOpacityOnLayer(l, opacity) {
  if (!_isAreaLayer(l) || typeof l.setStyle !== 'function') return false;
  l.setStyle({ fillOpacity: Math.max(0, Math.min(1, opacity)), fill: true });
  return true;
}

function _setBorderColorOnLayer(l, color) {
  if (typeof l.setStyle !== 'function') return false;
  l.setStyle({ color: color });
  // En líneas el trazo ES el color del dato; en polígonos el relleno manda.
  if (!_isAreaLayer(l)) l._manaColor = color;
  return true;
}

function _refreshFillRow(rowId, layers, activeColor) {
  const row = document.getElementById(rowId);
  if (!row) return;
  const wrap = row.parentElement;
  if (wrap) wrap.style.display = _hasAreaLayer(layers) ? 'block' : 'none';
  _markCtxSwatch(row, activeColor);
}

// Rellena los swatches, la visibilidad y la opacidad de relleno de un menú.
// IDs derivados: `<prefijo>-fill-color-row`, `<prefijo>-fill-opacity` y
// `<prefijo>-fill-opacity-val`.
function _refreshFillControls(rowId, layers, activeColor) {
  _refreshFillRow(rowId, layers, activeColor);
  const areas = (layers || []).filter(_isAreaLayer);
  const pct = areas.length ? Math.round(_layerFillOpacity(areas[0]) * 100) : 18;
  const slider = document.getElementById(rowId.replace('-color-row', '-opacity'));
  const out = document.getElementById(rowId.replace('-color-row', '-opacity-val'));
  if (slider) slider.value = pct;
  if (out) out.textContent = pct + '%';
}

// En polígonos el primer selector es el borde; en líneas el trazo y en puntos
// el color del marcador. El texto se recalcula al abrir el menú y al cambiar de
// idioma, porque el `data-i18n` estático solo conoce «Color».
function _updateMenuColorLabels() {
  const ctxLabel = document.getElementById('ctx-color-label');
  if (ctxLabel) ctxLabel.textContent = _isAreaLayer(ctxTargetLayer) ? t('ctx_border_color') : t('ctx_color');
  const lctxLabel = document.getElementById('lctx-color-label');
  if (lctxLabel) {
    let isArea = false;
    if (_lctxType === 'group') {
      const meta = _manaGroupMeta[_lctxId];
      isArea = !!(meta && _hasAreaLayer(meta.allLayers));
    } else if (_lctxType === 'layer') {
      isArea = _hasAreaLayer(_getLctxLayers());
    }
    lctxLabel.textContent = isArea ? t('ctx_border_color') : t('ctx_color');
  }
}

document.addEventListener('mana:langchange', function () {
  if (ctxTargetLayer) updateCtxStyleSection();
  if (_lctxType != null) _updateMenuColorLabels();
});

function ctxSetColor(color) {
  if (!ctxTargetLayer) return;
  if (typeof pushUndo === 'function') pushUndo();
  if (ctxTargetLayer instanceof L.Marker) {
    ctxTargetLayer._manaColor = color;
    ctxTargetLayer.setIcon(makeMarkerIcon(color, ctxTargetLayer._manaMarkerType || markerType));
  } else {
    _setBorderColorOnLayer(ctxTargetLayer, color);
  }
  if (ctxTargetLayer._manaGroupId) _syncGroupMainColor(ctxTargetLayer._manaGroupId);
  _markCtxSwatch(document.querySelector('#ctx-style-section .ctx-color-row'), color);
  _updateCtxDualUI();
  stats(); showToast(t('toast_color_applied'));
  if (typeof refreshGlobeLayers === 'function') refreshGlobeLayers();
  if (typeof saveState === 'function') saveState();
}

function ctxSetFillColor(color) {
  if (!_isAreaLayer(ctxTargetLayer)) return;
  if (typeof pushUndo === 'function') pushUndo();
  _setFillColorOnLayer(ctxTargetLayer, color);
  if (ctxTargetLayer._manaGroupId) _syncGroupMainColor(ctxTargetLayer._manaGroupId);
  _markCtxSwatch(document.getElementById('ctx-fill-color-row'), color);
  _updateCtxDualUI();
  stats(); showToast(t('toast_fill_applied'));
  if (typeof refreshGlobeLayers === 'function') refreshGlobeLayers();
  if (typeof saveState === 'function') saveState();
}

function ctxApplyPair(fill, border) {
  if (!_isAreaLayer(ctxTargetLayer)) return;
  if (typeof pushUndo === 'function') pushUndo();
  _setFillColorOnLayer(ctxTargetLayer, fill);
  _setBorderColorOnLayer(ctxTargetLayer, border);
  if (ctxTargetLayer._manaGroupId) _syncGroupMainColor(ctxTargetLayer._manaGroupId);
  _markCtxSwatch(document.getElementById('ctx-fill-color-row'), fill);
  _updateCtxDualUI();
  stats(); showToast(t('toast_fill_applied'));
  if (typeof refreshGlobeLayers === 'function') refreshGlobeLayers();
  if (typeof saveState === 'function') saveState();
}

function ctxSetFillOpacity(val) {
  if (!_isAreaLayer(ctxTargetLayer)) return;
  const opacity = Math.max(0, Math.min(100, Number(val) || 0)) / 100;
  const rounded = Math.round(opacity * 100);
  _setFillOpacityOnLayer(ctxTargetLayer, opacity);
  const out = document.getElementById('ctx-fill-opacity-val');
  if (out) out.textContent = out.classList.contains('ctx-op-num') ? String(rounded) : rounded + '%';
  const slider = document.getElementById('ctx-fill-opacity');
  if (slider) slider.value = rounded;
  _updateCtxDualUI();
  stats(); showToast(t('toast_fill_opacity'));
  if (typeof refreshGlobeLayers === 'function') refreshGlobeLayers();
  if (typeof saveState === 'function') saveState();
}

function ctxSetWeight(w) {
  if (!ctxTargetLayer || ctxTargetLayer instanceof L.Marker) return;
  ctxTargetLayer.setStyle({ weight: w });
  // Highlight selected weight
  document.querySelectorAll('#ctx-menu .ctx-weight-btn').forEach(b => {
    b.classList.toggle('active', b.textContent.trim() === String(w));
  });
  showToast(t('ctx_weight') + ': ' + w + 'px');
  if (typeof saveState === 'function') saveState();
}

function ctxSetOpacity(val) {
  if (!ctxTargetLayer) return;
  const op = val / 100;
  document.getElementById('ctx-opacity-val').textContent = val + '%';
  if (ctxTargetLayer instanceof L.Marker) {
    ctxTargetLayer.setOpacity(op);
  } else {
    // Solo la opacidad del trazo: el relleno tiene su propio control y no debe
    // pisarse al mover la opacidad de la capa.
    ctxTargetLayer.setStyle({ opacity: op });
  }
  if (typeof saveState === 'function') saveState();
}

async function ctxRename() {
  if (!ctxTargetLayer) return;
  closeCtx();
  if (typeof pushUndo === 'function') pushUndo();
  const oldName = ctxTargetLayer._manaName || t('geom_element');
  const name = await askName(t('rename_element'), oldName);
  if (name === null) return;
  if (typeof manaRenameFeatureLayer === 'function') {
    manaRenameFeatureLayer(ctxTargetLayer, name);
  } else {
    ctxTargetLayer._manaName = name;
    if (ctxTargetLayer.getPopup && ctxTargetLayer.getPopup()) {
      ctxTargetLayer.setPopupContent('<strong>' + name + '</strong>');
    }
    if (ctxTargetLayer._manaGroupId) refreshLabelsForLayer(ctxTargetLayer._manaGroupId);
  }
  stats(); showToast(t('toast_renamed'));
  if (typeof saveState === 'function') saveState();
}

function ctxStyleGroup() {
  if (!ctxTargetLayer || !ctxTargetLayer._manaGroupId) return;
  const gid = ctxTargetLayer._manaGroupId;
  const meta = _manaGroupMeta[gid];
  if (!meta) return;

  // Get current style from target layer
  let color, weight, opacity, fill = null;
  if (ctxTargetLayer instanceof L.Marker) {
    color = ctxTargetLayer._manaColor || '#e8b86d';
    opacity = ctxTargetLayer.options.opacity || 1;
  } else {
    color = ctxTargetLayer.options.color || '#e8b86d';
    weight = ctxTargetLayer.options.weight || 2;
    opacity = ctxTargetLayer.options.opacity || 1;
    if (_isAreaLayer(ctxTargetLayer)) fill = _layerFillColor(ctxTargetLayer);
  }

  // Apply to all layers in group
  meta.allLayers.forEach(l => {
    if (l instanceof L.Marker) {
      l._manaColor = color;
      l.setIcon(makeMarkerIcon(color, l._manaMarkerType || markerType));
      l.setOpacity(opacity);
    } else {
      // Sin `fillOpacity`: cada polígono conserva la opacidad de relleno que
      // tenga fijada en su propio control.
      const style = { color: color, weight: weight || 2, opacity: opacity };
      if (_isAreaLayer(l)) {
        if (fill) { style.fillColor = fill; l._manaColor = fill; }
      } else {
        l._manaColor = color;
      }
      l.setStyle(style);
    }
  });
  _syncGroupMainColor(gid);
  closeCtx(); stats();
  showToast(t('toast_style_applied'));
  if (typeof refreshGlobeLayers === 'function') refreshGlobeLayers();
  if (typeof saveState === 'function') saveState();
}


function _positionFixedMenu(menu, x, y, margin) {
  margin = margin || 8;
  if (!menu) return;
  const maxH = Math.max(160, window.innerHeight - (margin * 2));
  menu.style.maxHeight = maxH + 'px';
  menu.style.left = x + 'px';
  menu.style.top = y + 'px';

  requestAnimationFrame(() => {
    const r = menu.getBoundingClientRect();
    const left = Math.min(Math.max(margin, x), Math.max(margin, window.innerWidth - r.width - margin));
    const top = Math.min(Math.max(margin, y), Math.max(margin, window.innerHeight - r.height - margin));
    menu.style.left = left + 'px';
    menu.style.top = top + 'px';
  });
}

// ═══════════════════════════════════════════════════════════════
// CATEGORIZE BY ATTRIBUTE
// ═══════════════════════════════════════════════════════════════
// ctxCategorizeBy is now defined in categorize.js

// ═══════════════════════════════════════════════════════════════
// CONTEXT MENU — show/hide style section dynamically
// ═══════════════════════════════════════════════════════════════
function ctxToggleLabel() {
  if (!ctxTargetLayer) return;
  var gid = ctxTargetLayer._manaGroupId;
  if (gid == null || !_manaGroupMeta[gid]) return;
  var meta = _manaGroupMeta[gid];
  var cur = _normalizeLabelStyle(meta.labelStyle);
  cur.enabled = !cur.enabled;
  updateLabelStyle(gid, null, cur);
  renderLayers();
  closeCtx();
}

function ctxMeasurePolygon() {
  if (!ctxTargetLayer || !(ctxTargetLayer instanceof L.Polygon)) return;
  closeCtx();
  // Remove previous measurements
  if (window._polyMeasureLayers) {
    window._polyMeasureLayers.forEach(function(l) { map.removeLayer(l); });
  }
  window._polyMeasureLayers = [];

  var latlngs = ctxTargetLayer.getLatLngs();
  var ring = Array.isArray(latlngs[0]) ? latlngs[0] : latlngs;
  var segs = [];
  for (var i = 0; i < ring.length; i++) {
    var a = ring[i], b = ring[(i + 1) % ring.length];
    var segLine = L.polyline([a, b], {
      color: '#e8b86d', weight: 2.5, dashArray: '6 5', opacity: 0.65
    }).addTo(map);
    var segDist = a.distanceTo(b);
    segLine.bindTooltip(formatDist(segDist), {
      permanent: true, direction: 'center', className: 'ruler-label'
    });
    segs.push(segDist);
    window._polyMeasureLayers.push(segLine);
  }
  // area
  var area = 0;
  if (typeof L.GeometryUtil !== 'undefined' && L.GeometryUtil.geodesicArea) {
    area = Math.abs(L.GeometryUtil.geodesicArea(ring));
  } else {
    for (var j = 0, k = ring.length - 1; j < ring.length; k = j++) {
      area += (ring[k].lng + ring[j].lng) * (ring[k].lat - ring[j].lat);
    }
    area = Math.abs(area / 2) * 111319.9 * 111319.9;
  }
  var areaStr = area >= 1000000
    ? formatNum(area / 1000000, 2) + ' km²'
    : formatNum(area, 2) + ' m²';
  var center = ctxTargetLayer.getBounds().getCenter();
  var areaLayer = L.circleMarker(center, { radius: 1, opacity: 0, fillOpacity: 0, interactive: false }).addTo(map);
  areaLayer.bindTooltip(areaStr, {
    permanent: true, direction: 'center', className: 'ruler-label total'
  });
  window._polyMeasureLayers.push(areaLayer);
}

function updateCtxStyleSection() {
  const section = document.getElementById('ctx-style-section');
  const deleteBtn = document.getElementById('ctx-delete-layer');
  const weightRow = document.getElementById('ctx-weight-row');
  const styleGroupBtn = document.getElementById('ctx-style-group');
  const catSection = document.getElementById('ctx-categorize-section');
  const catList = document.getElementById('ctx-categorize-list');
  const opacitySlider = document.getElementById('ctx-opacity');
  const opacityVal = document.getElementById('ctx-opacity-val');

  if (!ctxTargetLayer) {
    section.style.display = 'none';
    deleteBtn.style.display = 'none';
    return;
  }

  section.style.display = 'block';
  deleteBtn.style.display = 'flex';

  // Show weight row only for non-markers
  weightRow.style.display = (ctxTargetLayer instanceof L.Marker) ? 'none' : 'flex';

  // Fill row only for polygons; keep swatches + fill opacity in sync.
  const isArea = _isAreaLayer(ctxTargetLayer);
  const singleLabel = document.getElementById('ctx-color-label');
  const singleRow = document.getElementById('ctx-single-color-row');
  const fillRow = document.getElementById('ctx-fill-row');
  if (singleLabel) singleLabel.style.display = isArea ? 'none' : 'block';
  if (singleRow) singleRow.style.display = isArea ? 'none' : 'flex';
  if (fillRow) fillRow.style.display = isArea ? 'block' : 'none';
  _markCtxSwatch(singleRow || document.querySelector('#ctx-style-section .ctx-color-row'), _layerBorderColor(ctxTargetLayer));
  _refreshFillControls('ctx-fill-color-row', [ctxTargetLayer], isArea ? _layerFillColor(ctxTargetLayer) : null);
  if (isArea) _updateCtxDualUI();
  _updateMenuColorLabels();

    // Show marker type selector for points only
    var ctxMkRow = document.getElementById('ctx-marker-row');
    if (ctxMkRow) {
      if (ctxTargetLayer instanceof L.Marker) {
        ctxMkRow.style.display = 'flex';
        _populateMarkerGrid('ctx-marker-grid', ctxTargetLayer);
      } else {
        ctxMkRow.style.display = 'none';
      }
    }

  // Set opacity slider to current value
  let curOpacity = 100;
  if (ctxTargetLayer instanceof L.Marker) {
    curOpacity = Math.round((ctxTargetLayer.options.opacity || 1) * 100);
  } else {
    curOpacity = Math.round((ctxTargetLayer.options.opacity || 1) * 100);
  }
  opacitySlider.value = curOpacity;
  opacityVal.textContent = curOpacity + '%';

  // Show "apply to group" button if layer belongs to a group
  const gid = ctxTargetLayer._manaGroupId;
  if (gid && _manaGroupMeta[gid]) {
    styleGroupBtn.style.display = 'flex';

    // Build categorize options from group attributes
    const meta = _manaGroupMeta[gid];
    const attrs = Object.keys(meta.attrs);
    if (attrs.length) {
      catSection.style.display = 'block';
      catList.innerHTML = attrs.map(a => {
        const count = meta.attrs[a].values.size;
        return '<button class="ctx-item ctx-cat-item" onclick="ctxCategorizeBy(\'' +
          a.replace(/'/g, "\\'") + '\')">' +
          '<span class="ctx-cat-field">' + a + '</span>' +
          '<span class="ctx-cat-count">' + count + ' val.</span></button>';
      }).join('');
    } else {
      catSection.style.display = 'none';
    }
  } else {
    styleGroupBtn.style.display = 'none';
    catSection.style.display = 'none';
  }

  // Show label toggle if the element belongs to a group
  var labelToggle = document.getElementById('ctx-label-toggle');
  if (labelToggle) {
    if (gid && _manaGroupMeta[gid]) {
      labelToggle.style.display = 'flex';
      var span = labelToggle.querySelector('span');
      var enabled = _manaGroupMeta[gid].labelStyle && _manaGroupMeta[gid].labelStyle.enabled;
      if (span) span.textContent = enabled ? (t('ctx_hide_label') || 'Ocultar etiqueta') : (t('ctx_show_label') || 'Mostrar etiqueta');
    } else {
      labelToggle.style.display = 'none';
    }
  }

  // Show polygon measure button for polygons
  var polyBtn = document.getElementById('ctx-measure-polygon');
  if (polyBtn) polyBtn.style.display = (ctxTargetLayer instanceof L.Polygon) ? 'flex' : 'none';
}


// ═══════════════════════════════════════════════════════════════
// SIDEBAR LAYER CONTEXT MENU
// ═══════════════════════════════════════════════════════════════
let _lctxType = null;   // 'group' | 'layer'
let _lctxId = null;     // group id or layer index

function closeLayerCtx() {
  document.getElementById('layer-ctx-menu').classList.remove('open');
}

// Show from right-click
function showLayerCtx(e, type, id) {
  e.preventDefault();
  e.stopPropagation();
  _openLayerCtx(e.clientX, e.clientY, type, id);
}

// Show from palette button click
function showLayerCtxBtn(e, type, id) {
  e.stopPropagation();
  const rect = e.currentTarget.getBoundingClientRect();
  _openLayerCtx(rect.left, rect.bottom + 4, type, id);
}

function _openLayerCtx(x, y, type, id) {
  _lctxType = type;
  _lctxId = id;

  const menu = document.getElementById('layer-ctx-menu');
  const title = document.getElementById('lctx-title');
  const weightRow = document.getElementById('lctx-weight-row');
  const catSection = document.getElementById('lctx-categorize');
  const catList = document.getElementById('lctx-cat-list');
  const opSlider = document.getElementById('lctx-opacity');
  const opVal = document.getElementById('lctx-opacity-val');

  if (type === 'group') {
    const meta = _manaGroupMeta[id];
    if (!meta) return;
    title.textContent = meta.name;

    // Check if group has non-marker layers (for weight control)
    let hasLines = false;
    meta.allLayers.forEach(l => {
      if (!(l instanceof L.Marker)) hasLines = true;
    });
    weightRow.style.display = hasLines ? 'flex' : 'none';

    // Show marker type selector for point groups
    var lctxMkRow = document.getElementById('lctx-marker-row');
    if (lctxMkRow) {
      var hasPoints = meta.allLayers.some(function(l) { return l instanceof L.Marker; });
      if (hasPoints) {
        lctxMkRow.style.display = 'flex';
        _populateMarkerGrid('lctx-marker-grid', null, id);
      } else {
        lctxMkRow.style.display = 'none';
      }
    }

    // Fill row only for polygon layers; swatches reflect the current style.
    var firstArea = meta.allLayers.find(function(l) { return _isAreaLayer(l); });
    var hasArea = !!firstArea;
    var hasNonArea = meta.allLayers.some(function(l) { return !_isAreaLayer(l); });
    var lctxLabel = document.getElementById('lctx-color-label');
    var lctxSingle = document.getElementById('lctx-single-color-row');
    var lctxFill = document.getElementById('lctx-fill-row');
    if (lctxLabel) lctxLabel.style.display = (hasArea && !hasNonArea) ? 'none' : 'block';
    if (lctxSingle) lctxSingle.style.display = (hasArea && !hasNonArea) ? 'none' : 'flex';
    if (lctxFill) lctxFill.style.display = hasArea ? 'block' : 'none';
    _refreshFillControls('lctx-fill-color-row', meta.allLayers, firstArea ? _layerFillColor(firstArea) : null);
    _markCtxSwatch(lctxSingle || document.querySelector('#layer-ctx-menu .ctx-color-row'), _layerBorderColor(meta.allLayers[0]));
    if (hasArea) _updateLctxDualUI();

    // Opacity: use first layer's opacity
    let curOp = 100;
    if (meta.allLayers.length) {
      const first = meta.allLayers[0];
      curOp = Math.round(((first instanceof L.Marker ? first.options.opacity : first.options.opacity) || 1) * 100);
    }
    opSlider.value = curOp;
    opVal.textContent = curOp + '%';

    // Build categorize options
    const attrs = Object.keys(meta.attrs);
    if (attrs.length) {
      catSection.style.display = 'block';
      catList.innerHTML = attrs.map(a => {
        const count = meta.attrs[a].values.size;
        return '<button class="ctx-item ctx-cat-item" onclick="lctxCategorize(\'' +
          a.replace(/'/g, "\\'") + '\')">' +
          '<span class="ctx-cat-field">' + a + '</span>' +
          '<span class="ctx-cat-count">' + count + ' val.</span></button>';
      }).join('');
    } else {
      catSection.style.display = 'none';
    }

    // Show label toggle
    var labelBtn = document.getElementById('lctx-label-toggle');
    if (labelBtn) {
      labelBtn.style.display = 'flex';
      var labelSpan = labelBtn.querySelector('span');
      if (labelSpan) labelSpan.textContent = meta.labelStyle && meta.labelStyle.enabled ? t('lctx_hide_label') || 'Ocultar etiqueta' : t('lctx_show_label') || 'Mostrar etiqueta';
    }
  } else {
    // Individual layer
    const layers = [];
    drawnItems.eachLayer(l => layers.push(l));
    const layer = layers[id];
    if (!layer) return;
    title.textContent = layer._manaName || t('generic_element');
    weightRow.style.display = (layer instanceof L.Marker) ? 'none' : 'flex';

    // Marker type selector for individual point in sidebar
    var lctxMkRow2 = document.getElementById('lctx-marker-row');
    if (lctxMkRow2) {
      if (layer instanceof L.Marker) {
        lctxMkRow2.style.display = 'flex';
        _populateMarkerGrid('lctx-marker-grid', layer);
      } else {
        lctxMkRow2.style.display = 'none';
      }
    }

    var layerIsArea = _isAreaLayer(layer);
    var lctxLabel2 = document.getElementById('lctx-color-label');
    var lctxSingle2 = document.getElementById('lctx-single-color-row');
    var lctxFill2 = document.getElementById('lctx-fill-row');
    if (lctxLabel2) lctxLabel2.style.display = layerIsArea ? 'none' : 'block';
    if (lctxSingle2) lctxSingle2.style.display = layerIsArea ? 'none' : 'flex';
    if (lctxFill2) lctxFill2.style.display = layerIsArea ? 'block' : 'none';
    _refreshFillControls('lctx-fill-color-row', [layer], layerIsArea ? _layerFillColor(layer) : null);
    _markCtxSwatch(lctxSingle2 || document.querySelector('#layer-ctx-menu .ctx-color-row'), _layerBorderColor(layer));
    if (layerIsArea) _updateLctxDualUI();

    let curOp = 100;
    if (layer instanceof L.Marker) {
      curOp = Math.round((layer.options.opacity || 1) * 100);
    } else {
      curOp = Math.round((layer.options.opacity || 1) * 100);
    }
    opSlider.value = curOp;
    opVal.textContent = curOp + '%';

    catSection.style.display = 'none';

    // Hide label toggle for individual layers
    var labelBtn2 = document.getElementById('lctx-label-toggle');
    if (labelBtn2) labelBtn2.style.display = 'none';
  }

  _updateMenuColorLabels();

  // Position and show
  menu.classList.add('open');
  _positionFixedMenu(menu, x, y);
}


// ── Cartographic labels ──
// AI-12: aplica un `_manaLabelStyle` completo a un grupo desde el chat. El
// estándar de publicación (AGENTS.md §4) exige haloWidth >= 2, así que se
// normaliza y se impone ese mínimo también cuando llega desde la IA.
function applyLabelStyleToGroup(groupId, style) {
  const meta = _manaGroupMeta[groupId];
  if (!meta) return null;
  const merged = Object.assign({}, _normalizeLabelStyle(meta.labelStyle), style || {});
  const normalized = _normalizeLabelStyle(merged);
  normalized.haloWidth = Math.max(2, Number(normalized.haloWidth) || 0);
  if (typeof updateLabelStyle === 'function') {
    updateLabelStyle(groupId, null, normalized);
  } else {
    meta.labelStyle = normalized;
    if (typeof addLabelsToLayer === 'function' && normalized.enabled) {
      addLabelsToLayer(groupId, null, normalized);
    }
  }
  if (typeof renderLayers === 'function') renderLayers();
  return normalized;
}

let _lctxLabelUpdating = false;
let _lctxLabelWeight = 'normal';
let _lctxLabelFontStyle = 'normal';
let _lctxLabelModalGroupId = null;
let _lctxLabelModalInitialStyle = null;

function openLayerLabelModal(gid) {
  if (!_manaGroupMeta[gid]) return;
  _lctxType = 'group';
  _lctxId = gid;
  _lctxLabelModalGroupId = gid;
  _lctxLabelModalInitialStyle = _normalizeLabelStyle(_manaGroupMeta[gid].labelStyle);
  _renderLayerLabelPanel(gid);
  var modal = document.getElementById('lctx-label-modal');
  if (!modal) return;
  modal.style.display = 'flex';
  _updateLabelModalPreview();
  var first = document.getElementById('lctx-label-enabled') || modal.querySelector('button, input, select');
  if (first) first.focus();
}

function closeLayerLabelModal() {
  var modal = document.getElementById('lctx-label-modal');
  if (modal) modal.style.display = 'none';
}
function applyLayerLabelModal() {
  if (_lctxLabelModalGroupId != null && typeof saveState === 'function') saveState();
  closeLayerLabelModal();
}
function cancelLayerLabelModal() {
  if (_lctxLabelModalGroupId != null && _lctxLabelModalInitialStyle) {
    updateLabelStyle(_lctxLabelModalGroupId, null, _lctxLabelModalInitialStyle);
    renderLayers();
  }
  closeLayerLabelModal();
}

document.addEventListener('click', function(e) {
  var modal = document.getElementById('lctx-label-modal');
  if (!modal || modal.style.display === 'none') return;
  if (e.target === modal) closeLayerLabelModal();
});

document.addEventListener('keydown', function(e) {
  var modal = document.getElementById('lctx-label-modal');
  if (!modal || modal.style.display === 'none') return;
  if (e.key === 'Escape') closeLayerLabelModal();
});

function _labelFieldOptionsForGroup(gid) {
  const meta = _manaGroupMeta[gid];
  if (!meta) return [];
  _refreshGroupAttributeSchema(gid);
  const keys = ['name'].concat(Object.keys(meta.attrs).sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })));
  return keys.filter(function(k, i) { return keys.indexOf(k) === i; });
}

function _renderLayerLabelPanel(gid) {
  const meta = _manaGroupMeta[gid];
  if (!meta) return;
  _lctxLabelUpdating = true;
  const style = _normalizeLabelStyle(meta.labelStyle);
  meta.labelStyle = style;

  const field = document.getElementById('lctx-label-field');
  if (field) {
    const options = _labelFieldOptionsForGroup(gid);
    if (options.indexOf(style.field) === -1) options.unshift(style.field);
    field.innerHTML = options.map(function(key) {
      const label = key === 'name' ? 'name / nombre' : key;
      return '<option value="' + esc(key) + '">' + esc(label) + '</option>';
    }).join('');
    field.value = style.field;
  }

  const enabled = document.getElementById('lctx-label-enabled');
  const font = document.getElementById('lctx-label-font');
  const customWrap = document.getElementById('lctx-label-custom-wrap');
  const customFont = document.getElementById('lctx-label-custom-font');
  const knownFonts = font ? Array.from(font.options).map(function(o) { return o.value; }) : [];
  if (enabled) enabled.checked = !!style.enabled;
  if (font) {
    if (knownFonts.indexOf(style.fontFamily) !== -1) font.value = style.fontFamily;
    else font.value = 'custom';
  }
  if (customWrap) customWrap.style.display = font && font.value === 'custom' ? 'flex' : 'none';
  if (customFont) customFont.value = font && font.value === 'custom' ? style.fontFamily : '';

  const size = document.getElementById('lctx-label-size');
  const color = document.getElementById('lctx-label-color');
  const haloColor = document.getElementById('lctx-label-halo-color');
  const haloWidth = document.getElementById('lctx-label-halo-width');
  const opacity = document.getElementById('lctx-label-opacity');
  const offsetX = document.getElementById('lctx-label-offset-x');
  const offsetY = document.getElementById('lctx-label-offset-y');
  const placement = document.getElementById('lctx-label-placement');
  if (placement) placement.value = style.placement || 'auto';
  if (size) size.value = style.fontSize;
  if (color) color.value = style.color;
  if (haloColor) haloColor.value = style.haloColor;
  if (haloWidth) haloWidth.value = style.haloWidth;
  if (opacity) opacity.value = Math.round(style.opacity * 100);
  if (offsetX) offsetX.value = style.offsetX;
  if (offsetY) offsetY.value = style.offsetY;
  _lctxLabelWeight = style.fontWeight;
  _lctxLabelFontStyle = style.fontStyle;
  _syncLabelToggleButtons();
  _lctxLabelUpdating = false;
}

function _syncLabelToggleButtons() {
  const bold = document.getElementById('lctx-label-bold');
  const italic = document.getElementById('lctx-label-italic');
  if (bold) bold.classList.toggle('active', _lctxLabelWeight === 'bold');
  if (italic) italic.classList.toggle('active', _lctxLabelFontStyle === 'italic');
}

function _readLabelPanelStyle() {
  const font = document.getElementById('lctx-label-font');
  const customFont = document.getElementById('lctx-label-custom-font');
  const fontFamily = font && font.value === 'custom' ? (customFont && customFont.value ? customFont.value : 'sans-serif') : (font ? font.value : 'sans-serif');
  return {
    enabled: !!(document.getElementById('lctx-label-enabled') && document.getElementById('lctx-label-enabled').checked),
    field: (document.getElementById('lctx-label-field') && document.getElementById('lctx-label-field').value) || 'name',
    fontFamily: fontFamily,
    fontSize: document.getElementById('lctx-label-size') && document.getElementById('lctx-label-size').value,
    color: document.getElementById('lctx-label-color') && document.getElementById('lctx-label-color').value,
    fontWeight: _lctxLabelWeight,
    fontStyle: _lctxLabelFontStyle,
    haloColor: document.getElementById('lctx-label-halo-color') && document.getElementById('lctx-label-halo-color').value,
    haloWidth: document.getElementById('lctx-label-halo-width') && document.getElementById('lctx-label-halo-width').value,
    opacity: ((document.getElementById('lctx-label-opacity') && document.getElementById('lctx-label-opacity').value) || 100) / 100,
    offsetX: document.getElementById('lctx-label-offset-x') && document.getElementById('lctx-label-offset-x').value,
    offsetY: document.getElementById('lctx-label-offset-y') && document.getElementById('lctx-label-offset-y').value,
    placement: (document.getElementById('lctx-label-placement') && document.getElementById('lctx-label-placement').value) || 'auto',
  };
}

function lctxLabelChanged() {
  if (_lctxLabelUpdating || _lctxType !== 'group') return;
  updateLabelStyle(_lctxId, null, _readLabelPanelStyle());
  _updateLabelModalPreview();
  renderLayers();
}
function lctxLabelFontChanged() {
  const font = document.getElementById('lctx-label-font');
  const customWrap = document.getElementById('lctx-label-custom-wrap');
  if (customWrap) customWrap.style.display = font && font.value === 'custom' ? 'flex' : 'none';
  lctxLabelChanged();
}
function lctxToggleLabelWeight() {
  _lctxLabelWeight = _lctxLabelWeight === 'bold' ? 'normal' : 'bold';
  _syncLabelToggleButtons();
  lctxLabelChanged();
}
function lctxToggleLabelStyle() {
  _lctxLabelFontStyle = _lctxLabelFontStyle === 'italic' ? 'normal' : 'italic';
  _syncLabelToggleButtons();
  lctxLabelChanged();
}

function _updateLabelModalPreview() {
  var preview = document.getElementById('lctx-label-preview-text');
  if (!preview) return;
  var style = _readLabelPanelStyle();
  preview.textContent = style.enabled ? 'Sample label' : 'Label disabled';
  preview.style.fontFamily = style.fontFamily || 'sans-serif';
  preview.style.fontSize = String(style.fontSize || 13) + 'px';
  preview.style.color = style.color || '#1f2937';
  preview.style.fontWeight = style.fontWeight || 'normal';
  preview.style.fontStyle = style.fontStyle || 'normal';
  preview.style.opacity = style.opacity == null ? 1 : style.opacity;
  preview.style.textShadow = '0 0 ' + (style.haloWidth || 1) + 'px ' + (style.haloColor || '#ffffff');
  preview.style.transform = 'translate(' + (style.offsetX || 0) + 'px,' + (style.offsetY || 0) + 'px)';
}

function lctxToggleLabel() {
  if (_lctxType !== 'group' || _lctxId == null) return;
  const meta = _manaGroupMeta[_lctxId];
  if (!meta) return;
  const cur = _normalizeLabelStyle(meta.labelStyle);
  cur.enabled = !cur.enabled;
  updateLabelStyle(_lctxId, null, cur);
  renderLayers();
  closeLayerCtx();
}

// ── Actions ──
function _getLctxLayers() {
  if (_lctxType === 'group') {
    const meta = _manaGroupMeta[_lctxId];
    return meta ? meta.allLayers : [];
  } else {
    const layers = [];
    drawnItems.eachLayer(l => layers.push(l));
    return layers[_lctxId] ? [layers[_lctxId]] : [];
  }
}

function lctxSetColor(color) {
  if (typeof pushUndo === 'function') pushUndo();
  const layers = _getLctxLayers();
  layers.forEach(l => {
    if (l instanceof L.Marker) {
      l._manaColor = color;
      l.setIcon(makeMarkerIcon(color, l._manaMarkerType || markerType));
    } else {
      _setBorderColorOnLayer(l, color);
    }
  });
  const gid = _lctxType === 'group' ? _lctxId : (layers[0] && layers[0]._manaGroupId);
  _syncGroupMainColor(gid);
  _markCtxSwatch(document.querySelector('#layer-ctx-menu .ctx-color-row'), color);
  _updateLctxDualUI();
  stats(); showToast(t('toast_color_applied'));
  if (typeof refreshGlobeLayers === 'function') refreshGlobeLayers();
  if (typeof saveState === 'function') saveState();
}

function lctxSetFillColor(color) {
  const layers = _getLctxLayers();
  if (!_hasAreaLayer(layers)) return;
  if (typeof pushUndo === 'function') pushUndo();
  layers.forEach(l => _setFillColorOnLayer(l, color));
  const gid = _lctxType === 'group' ? _lctxId : (layers[0] && layers[0]._manaGroupId);
  _syncGroupMainColor(gid);
  _markCtxSwatch(document.getElementById('lctx-fill-color-row'), color);
  _updateLctxDualUI();
  stats(); showToast(t('toast_fill_applied'));
  if (typeof refreshGlobeLayers === 'function') refreshGlobeLayers();
  if (typeof saveState === 'function') saveState();
}

function lctxApplyPair(fill, border) {
  const layers = _getLctxLayers();
  if (!_hasAreaLayer(layers)) return;
  if (typeof pushUndo === 'function') pushUndo();
  layers.forEach(function(l) {
    if (_isAreaLayer(l)) {
      _setFillColorOnLayer(l, fill);
      _setBorderColorOnLayer(l, border);
    }
  });
  const gid = _lctxType === 'group' ? _lctxId : (layers[0] && layers[0]._manaGroupId);
  _syncGroupMainColor(gid);
  _updateLctxDualUI();
  stats(); showToast(t('toast_fill_applied'));
  if (typeof refreshGlobeLayers === 'function') refreshGlobeLayers();
  if (typeof saveState === 'function') saveState();
}

function lctxSetFillOpacity(val) {
  const layers = _getLctxLayers().filter(_isAreaLayer);
  if (!layers.length) return;
  const opacity = Math.max(0, Math.min(100, Number(val) || 0)) / 100;
  const rounded = Math.round(opacity * 100);
  layers.forEach(l => _setFillOpacityOnLayer(l, opacity));
  const out = document.getElementById('lctx-fill-opacity-val');
  if (out) out.textContent = out.classList.contains('ctx-op-num') ? String(rounded) : rounded + '%';
  const slider = document.getElementById('lctx-fill-opacity');
  if (slider) slider.value = rounded;
  _updateLctxDualUI();
  stats(); showToast(t('toast_fill_opacity'));
  if (typeof refreshGlobeLayers === 'function') refreshGlobeLayers();
  if (typeof saveState === 'function') saveState();
}

function lctxSetWeight(w) {
  _getLctxLayers().forEach(l => {
    if (!(l instanceof L.Marker)) l.setStyle({ weight: w });
  });
  document.querySelectorAll('#layer-ctx-menu .ctx-weight-btn').forEach(b => {
    b.classList.toggle('active', b.textContent.trim() === String(w));
  });
  showToast('Grosor: ' + w + 'px');
  if (typeof saveState === 'function') saveState();
}

function lctxSetOpacity(val) {
  const op = val / 100;
  document.getElementById('lctx-opacity-val').textContent = val + '%';
  _getLctxLayers().forEach(l => {
    if (l instanceof L.Marker) {
      l.setOpacity(op);
    } else {
      // El relleno conserva su propia opacidad (control separado).
      l.setStyle({ opacity: op });
    }
  });
  if (typeof saveState === 'function') saveState();
}

async function lctxRename() {
  closeLayerCtx();
  if (typeof pushUndo === 'function') pushUndo();
  let renamedLayer = null;
  if (_lctxType === 'group') {
    const meta = _manaGroupMeta[_lctxId];
    if (!meta) return;
    const name = await askName(t('ctx_rename_layer'), meta.name);
    if (name === null) return;
    // Mismo camino que el renombrado inline: actualiza `_manaGroupName` de
    // todas las features para que se exporte y se vea en etiquetas y leyendas.
    if (typeof renameGroup !== 'function' || !renameGroup(_lctxId, name, { skipUndo: true, silent: true })) return;
    showToast(t('toast_renamed'));
    return;
  }
  const layers = [];
  drawnItems.eachLayer(l => layers.push(l));
  const layer = layers[_lctxId];
  if (!layer) return;
  renamedLayer = layer;
  const name = await askName(t('ctx_rename_element'), layer._manaName || t('generic_element'));
  if (name === null) return;
  if (typeof manaRenameFeatureLayer === 'function') {
    manaRenameFeatureLayer(layer, name);
  } else {
    layer._manaName = name;
    if (layer.getPopup && layer.getPopup()) {
      layer.setPopupContent('<strong>' + name + '</strong>');
    }
    if (renamedLayer && renamedLayer._manaGroupId) refreshLabelsForLayer(renamedLayer._manaGroupId);
  }
  stats(); showToast('Renombrado');
  if (typeof saveState === 'function') saveState();
}

function lctxZoom() {
  closeLayerCtx();
  if (_lctxType === 'group') {
    focusGroup(_lctxId);
  } else {
    focusLayer(_lctxId);
  }
}

// lctxCategorize is now defined in categorize.js

async function lctxDelete() {
  closeLayerCtx();
  if (typeof pushUndo === 'function') pushUndo();
  if (_lctxType === 'group') {
    deleteGroup(_lctxId);
  } else {
    const layers = [];
    drawnItems.eachLayer(l => layers.push(l));
    const layer = layers[_lctxId];
    if (!layer) return;
    if (typeof manaDeleteFeatureLayer === 'function') {
      manaDeleteFeatureLayer(layer);
    } else {
      drawnItems.removeLayer(layer);
      var gid = layer._manaGroupId;
      if (gid && _manaGroupMeta[gid]) {
        _manaGroupMeta[gid].allLayers = _manaGroupMeta[gid].allLayers.filter(function(l) { return l !== layer; });
        _manaGroupMeta[gid].hiddenLayers.delete(layer);
        refreshLabelsForLayer(gid);
      }
    }
    stats();
    showToast('Elemento eliminado');
    if (typeof saveState === 'function') saveState();
  }
}


// \u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550
// PROPERTY EDITOR \u2014 Notion-style key-value modal
// \u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550
var _propLayer = null;
var _propGroupLayers = [];
var _propHighlight = null;

function lctxShowAttrTable() {
  closeLayerCtx();
  var layers = _getLctxLayers();
  if (!layers.length) return;
  _propGroupLayers = layers.length > 1 ? layers : [];
  _propLayer = layers[0];
  _openPropModal();
}

function ctxShowAttrTable() {
  if (!ctxTargetLayer) return;
  closeCtx();
  var gid = ctxTargetLayer._manaGroupId;
  if (gid && _manaGroupMeta[gid]) {
    _propGroupLayers = _manaGroupMeta[gid].allLayers.slice();
  } else {
    _propGroupLayers = [];
  }
  _propLayer = ctxTargetLayer;
  _openPropModal();
}

function _openPropModal() {
  _buildPropEditor();
  document.getElementById("attr-modal").classList.add("open");
}

function closeAttrModal() {
  document.getElementById("attr-modal").classList.remove("open");
  _propLayer = null;
  _propGroupLayers = [];
  if (_propHighlight) {
    try { map.removeLayer(_propHighlight); } catch(e) {}
    _propHighlight = null;
  }
}
function closeAttributeDrawer() { closeAttrModal(); }

document.addEventListener("DOMContentLoaded", function() {
  var modal = document.getElementById("attr-modal");
  if (modal) modal.addEventListener("mousedown", function(e) {
    if (e.target === modal) closeAttrModal();
  });
});

// \u2550\u2550\u2550 BUILD \u2550\u2550\u2550
function _buildPropEditor() {
  if (!_propLayer) return;
  var title = document.getElementById("attr-modal-title");
  var body = document.getElementById("attr-modal-body");
  var selector = document.getElementById("attr-elem-selector");

  title.textContent = _propLayer._manaName || "Propiedades";

  // Element selector for groups
  if (_propGroupLayers.length > 1) {
    selector.style.display = "flex";
    selector.innerHTML = "";
    _propGroupLayers.forEach(function(l, i) {
      var btn = document.createElement("button");
      btn.className = "attr-elem-btn" + (l === _propLayer ? " active" : "");
      var nm = l._manaName || ("Elemento " + (i + 1));
      btn.textContent = nm.length > 20 ? nm.substring(0, 18) + "\u2026" : nm;
      btn.setAttribute("data-idx", i);
      btn.onclick = function() { _propSelectElem(+this.dataset.idx); };
      selector.appendChild(btn);
    });
  } else {
    selector.style.display = "none";
  }

  // Collect properties
  var props = _propLayer._manaProperties || {};
  var entries = [{ key: "name", val: _propLayer._manaName || "" }];
  Object.keys(props).forEach(function(k) {
    if (k.charAt(0) === "_" || k === "bbox" || k === "name" || k === "color" || k === "markerType") return;
    var v = props[k];
    entries.push({ key: k, val: (v !== null && v !== undefined) ? String(v) : "" });
  });

  // Build rows using DOM (avoids all quoting issues)
  body.innerHTML = "";
  entries.forEach(function(entry, i) {
    var isName = (entry.key === "name");
    var row = document.createElement("div");
    row.className = "prop-row";
    row.setAttribute("data-idx", i);

    // \u2500 Key column \u2500
    var keyDiv = document.createElement("div");
    keyDiv.className = "prop-key";

    var icon = document.createElement("span");
    icon.className = "prop-icon";
    icon.textContent = isName ? "Aa" : "\u2261";
    keyDiv.appendChild(icon);

    var keyText = document.createElement("span");
    keyText.className = "prop-key-text" + (isName ? " is-fixed" : "");
    keyText.textContent = isName ? "nombre" : entry.key;
    if (!isName) {
      keyText.contentEditable = "true";
      keyText.spellcheck = false;
      keyText.setAttribute("data-oldkey", entry.key);
      keyText.addEventListener("blur", function() { _propRenameKey(this); });
      keyText.addEventListener("keydown", function(e) {
        if (e.key === "Enter") { e.preventDefault(); this.blur(); }
      });
    }
    keyDiv.appendChild(keyText);
    row.appendChild(keyDiv);

    // \u2500 Value column \u2500
    var valDiv = document.createElement("div");
    valDiv.className = "prop-val";

    var valText = document.createElement("span");
    valText.className = "prop-val-text";
    valText.contentEditable = "true";
    valText.spellcheck = false;
    valText.textContent = entry.val;
    valText.setAttribute("data-idx", i);
    valText.setAttribute("data-key", entry.key);
    valText.addEventListener("blur", function() { _propSaveVal(this); });
    valText.addEventListener("keydown", function(e) { _propValKey(e, this); });
    valDiv.appendChild(valText);
    row.appendChild(valDiv);

    // \u2500 Delete button \u2500
    if (!isName) {
      var del = document.createElement("button");
      del.className = "prop-del";
      del.title = "Eliminar";
      del.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
      del.setAttribute("data-key", entry.key);
      del.onclick = function() { _propDeleteAttr(this.dataset.key); };
      row.appendChild(del);
    } else {
      var ph = document.createElement("div");
      ph.className = "prop-del-ph";
      row.appendChild(ph);
    }

    body.appendChild(row);
  });

  if (entries.length <= 1) {
    var empty = document.createElement("div");
    empty.className = "prop-empty";
    empty.textContent = t('ctx_no_extra_attrs');
    body.appendChild(empty);
  }
}

// \u2550\u2550\u2550 ELEMENT SELECTOR \u2550\u2550\u2550
function _propSelectElem(idx) {
  _propLayer = _propGroupLayers[idx];
  _buildPropEditor();
  if (_propLayer.getBounds) map.fitBounds(_propLayer.getBounds(), { maxZoom: 15, padding: [24,24] });
  else if (_propLayer.getLatLng) map.setView(_propLayer.getLatLng(), 15);
  if (_propHighlight) { try { map.removeLayer(_propHighlight); } catch(e) {} }
  if (_propLayer instanceof L.Marker) {
    _propHighlight = L.circleMarker(_propLayer.getLatLng(), {
      radius: 18, color: "#e8b86d", weight: 3, fillOpacity: 0.15, dashArray: "4 4"
    }).addTo(map);
  } else if (_propLayer.getLatLngs) {
    var C = (_propLayer instanceof L.Polygon) ? L.polygon : L.polyline;
    _propHighlight = C(_propLayer.getLatLngs(), {
      color: "#e8b86d", weight: 5, fillOpacity: 0.12, dashArray: "6 4"
    }).addTo(map);
  }
  setTimeout(function() {
    if (_propHighlight) { try { map.removeLayer(_propHighlight); } catch(e) {} _propHighlight = null; }
  }, 2500);
}

// \u2550\u2550\u2550 EDITING \u2550\u2550\u2550
function _propSaveVal(el) {
  if (!_propLayer) return;
  var key = el.dataset.key;
  var newVal = el.textContent.trim();
  if (key === "name") {
    _propLayer._manaName = newVal;
    if (_propLayer.getPopup && _propLayer.getPopup()) _propLayer.setPopupContent("<strong>" + newVal + "</strong>");
    document.getElementById("attr-modal-title").textContent = newVal || "Propiedades";
    if (_propGroupLayers.length > 1) {
      var idx = _propGroupLayers.indexOf(_propLayer);
      var btns = document.querySelectorAll(".attr-elem-btn");
      if (btns[idx]) btns[idx].textContent = newVal.length > 20 ? newVal.substring(0,18) + "\u2026" : newVal;
    }
  } else {
    if (!_propLayer._manaProperties) _propLayer._manaProperties = {};
    var num = parseFloat(newVal);
    _propLayer._manaProperties[key] = (newVal !== "" && !isNaN(num) && String(num) === newVal) ? num : newVal;
  }
  if (_propLayer && _propLayer._manaGroupId) refreshLabelsForLayer(_propLayer._manaGroupId);
  if (typeof saveState === "function") saveState();
}

function _propRenameKey(el) {
  if (!_propLayer) return;
  var oldKey = el.dataset.oldkey;
  var newKey = el.textContent.trim();
  if (!newKey || newKey === oldKey) { el.textContent = oldKey; return; }
  if (!_propLayer._manaProperties) return;
  if (_propLayer._manaProperties.hasOwnProperty(oldKey)) {
    _propLayer._manaProperties[newKey] = _propLayer._manaProperties[oldKey];
    delete _propLayer._manaProperties[oldKey];
  }
  var gid = _propLayer._manaGroupId;
  if (gid && _manaGroupMeta[gid]) {
    if (_manaGroupMeta[gid].attrs[oldKey]) {
      _manaGroupMeta[gid].attrs[newKey] = _manaGroupMeta[gid].attrs[oldKey];
      delete _manaGroupMeta[gid].attrs[oldKey];
    }
    // Rename in ALL features of the group (QGIS-style schema)
    _manaGroupMeta[gid].allLayers.forEach(function(l) {
      if (l._manaProperties && l._manaProperties.hasOwnProperty(oldKey)) {
        l._manaProperties[newKey] = l._manaProperties[oldKey];
        delete l._manaProperties[oldKey];
      }
    });
  }
  _buildPropEditor();
  var _fb = document.querySelector(".prop-row");
  if (_fb) attrInlineFeedback(_fb, t("attr_renamed", {key: newKey}), "success");
  if (_propLayer && _propLayer._manaGroupId) refreshLabelsForLayer(_propLayer._manaGroupId);
  if (typeof saveState === "function") saveState();
}

function _propValKey(e, el) {
  if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) {
    e.preventDefault();
    el.blur();
    var idx = +el.dataset.idx;
    var next = e.shiftKey ? idx - 1 : idx + 1;
    var nextEl = document.querySelector('.prop-val-text[data-idx="' + next + '"]');
    if (nextEl) {
      nextEl.focus();
      var r = document.createRange(); r.selectNodeContents(nextEl);
      var s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
    }
  } else if (e.key === "Escape") { el.blur(); }
}

function attrAddProperty() {
  if (!_propLayer) return;
  if (!_propLayer._manaProperties) _propLayer._manaProperties = {};

  var body = document.getElementById("attr-modal-body");

  // Remove "sin atributos" message if present
  var empty = body.querySelector(".prop-empty");
  if (empty) empty.remove();

  // Build new row using DOM
  var idx = body.querySelectorAll(".prop-row").length;
  var row = document.createElement("div");
  row.className = "prop-row prop-row-new";
  row.setAttribute("data-idx", idx);

  // Key column
  var keyDiv = document.createElement("div");
  keyDiv.className = "prop-key";
  var icon = document.createElement("span");
  icon.className = "prop-icon";
  icon.textContent = "\u2261";
  keyDiv.appendChild(icon);
  var keyText = document.createElement("span");
  keyText.className = "prop-key-text";
  keyText.contentEditable = "true";
  keyText.spellcheck = false;
  keyText.setAttribute("data-newrow", "true");
  keyText.addEventListener("blur", function() {
    var name = this.textContent.trim();
    if (!name) { row.remove(); return; }
    // Commit: save to ALL features in the group (QGIS-style schema)
    _propLayer._manaProperties[name] = "";
    var gid = _propLayer._manaGroupId;
    if (gid && _manaGroupMeta[gid]) {
      if (!_manaGroupMeta[gid].attrs[name]) {
        _manaGroupMeta[gid].attrs[name] = { type: "string", values: new Set() };
      }
      // Propagate to all features in the group
      _manaGroupMeta[gid].allLayers.forEach(function(l) {
        if (!l._manaProperties) l._manaProperties = {};
        if (!(name in l._manaProperties)) l._manaProperties[name] = "";
      });
    }
    if (gid) refreshLabelsForLayer(gid);
    if (typeof saveState === "function") saveState();
    // Rebuild so it gets proper event handlers
    _buildPropEditor();
    // Focus the value of the newly added row
    requestAnimationFrame(function() {
      var allVals = document.querySelectorAll(".prop-val-text");
      if (allVals.length) allVals[allVals.length - 1].focus();
    });
  });
  keyText.addEventListener("keydown", function(e) {
    if (e.key === "Enter" || e.key === "Tab") {
      e.preventDefault();
      this.blur();
    } else if (e.key === "Escape") {
      this.textContent = "";
      this.blur();
    }
  });
  keyDiv.appendChild(keyText);
  row.appendChild(keyDiv);

  // Value column (placeholder until key is committed)
  var valDiv = document.createElement("div");
  valDiv.className = "prop-val";
  var valText = document.createElement("span");
  valText.className = "prop-val-text prop-val-placeholder";
  valText.textContent = "";
  valDiv.appendChild(valText);
  row.appendChild(valDiv);

  // Delete placeholder
  var ph = document.createElement("div");
  ph.className = "prop-del-ph";
  row.appendChild(ph);

  body.appendChild(row);

  // Scroll to bottom and focus the key field
  body.scrollTop = body.scrollHeight;
  requestAnimationFrame(function() { keyText.focus(); });
}


function _propDeleteAttr(key) {
  if (!_propLayer || key === "name") return;
  if (_propLayer._manaProperties) delete _propLayer._manaProperties[key];
  var gid = _propLayer._manaGroupId;
  if (gid && _manaGroupMeta[gid]) {
    delete _manaGroupMeta[gid].attrs[key];
    // Remove from ALL features in the group (QGIS-style schema)
    _manaGroupMeta[gid].allLayers.forEach(function(l) {
      if (l._manaProperties) delete l._manaProperties[key];
    });
  }
  _buildPropEditor();
  var _fb2 = document.querySelector(".prop-row") || document.getElementById("attr-modal-body");
  if (_fb2) attrInlineFeedback(_fb2, t("attr_deleted"), "success");
  if (gid) refreshLabelsForLayer(gid);
  if (typeof saveState === "function") saveState();
}


// ── Close & propagation ──
document.getElementById('layer-ctx-menu').addEventListener('click', e => e.stopPropagation());
document.getElementById('layer-ctx-menu').addEventListener('mousedown', e => e.stopPropagation());
document.addEventListener('click', e => {
  const lm = document.getElementById('layer-ctx-menu');
  if (lm && !lm.contains(e.target)) closeLayerCtx();
});
document.addEventListener('contextmenu', e => {
  // If right-clicking outside the layer-ctx-menu, close it
  const lm = document.getElementById('layer-ctx-menu');
  if (lm && !lm.contains(e.target)) closeLayerCtx();
});


// ═══════════════════════════════════════════════════════════════
// MARKER TYPE GRID — uses _buildMkRow (6 defaults + "+" modal)
// ═══════════════════════════════════════════════════════════════
function _populateMarkerGrid(containerId, layer, groupId) {
  var grid = document.getElementById(containerId);
  if (!grid || typeof _buildMkRow === 'undefined') return;

  _buildMkRow(grid, function(type) {
    if (typeof pushUndo === 'function') pushUndo();

    if (groupId) {
      var meta = _manaGroupMeta[groupId];
      if (meta) {
        meta.allLayers.forEach(function(l) {
          if (l instanceof L.Marker) {
            l._manaMarkerType = type;
            l.setIcon(makeMarkerIcon(l._manaColor || drawColor, type));
          }
        });
      }
    } else if (layer && layer instanceof L.Marker) {
      layer._manaMarkerType = type;
      layer.setIcon(makeMarkerIcon(layer._manaColor || drawColor, type));
    } else if (ctxTargetLayer && ctxTargetLayer instanceof L.Marker) {
      ctxTargetLayer._manaMarkerType = type;
      ctxTargetLayer.setIcon(makeMarkerIcon(ctxTargetLayer._manaColor || drawColor, type));
    }

    if (typeof saveState === 'function') saveState();
    if (typeof stats === 'function') stats();
  });
}
