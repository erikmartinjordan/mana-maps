// ── wave-effect.js ─ Onda suave al insertar un punto ──────────────
// Aplica una distorsión radial temporal (efecto ola) sobre el mapa de fondo
// usando un filtro SVG (feImage + feDisplacementMap) alimentado por un canvas
// con un mapa de desplazamiento. Funciona igual sobre el pane de teselas de
// Leaflet (2D) y sobre el canvas WebGL de MapLibre (globo 3D).
(function () {
  'use strict';

  var FILTER_ID = 'mana-wave-filter';
  var FEIMAGE_ID = 'mana-wave-feimage';
  var FEDISP_ID = 'mana-wave-displacement';

  var RES = 200;                 // resolución del mapa de desplazamiento
  var MAX_SHIFT_PX = 26;         // desplazamiento máximo (suave)
  var WAVE_SPEED = 1.95;         // recorrido de la cresta por ciclo
  var LOBE = 22;                 // frecuencia radial de la ondulación
  var DURATION = 1150;           // ms

  var dispCanvas = null;
  var dispCtx = null;
  var imgData = null;
  var active = null;             // onda en curso: { target, prevFilter, raf }

  function prefersReducedMotion() {
    try {
      return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch (e) { return false; }
  }

  function ensureFilter() {
    var existing = document.getElementById(FILTER_ID);
    if (existing) return existing;
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('width', '0');
    svg.setAttribute('height', '0');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    svg.style.position = 'absolute';
    svg.style.width = '0';
    svg.style.height = '0';
    svg.style.overflow = 'hidden';
    svg.style.pointerEvents = 'none';

    var defs = document.createElementNS(ns, 'defs');
    var filter = document.createElementNS(ns, 'filter');
    filter.setAttribute('id', FILTER_ID);
    filter.setAttribute('filterUnits', 'userSpaceOnUse');
    filter.setAttribute('x', '0');
    filter.setAttribute('y', '0');
    filter.setAttribute('width', '0');
    filter.setAttribute('height', '0');
    filter.setAttribute('color-interpolation-filters', 'sRGB');

    var feImage = document.createElementNS(ns, 'feImage');
    feImage.setAttribute('id', FEIMAGE_ID);
    feImage.setAttribute('x', '0');
    feImage.setAttribute('y', '0');
    feImage.setAttribute('width', '0');
    feImage.setAttribute('height', '0');
    feImage.setAttribute('preserveAspectRatio', 'none');
    feImage.setAttribute('result', 'manaWaveMap');

    var feDisp = document.createElementNS(ns, 'feDisplacementMap');
    feDisp.setAttribute('id', FEDISP_ID);
    feDisp.setAttribute('in', 'SourceGraphic');
    feDisp.setAttribute('in2', 'manaWaveMap');
    feDisp.setAttribute('xChannelSelector', 'R');
    feDisp.setAttribute('yChannelSelector', 'G');
    feDisp.setAttribute('scale', '0');

    filter.appendChild(feImage);
    filter.appendChild(feDisp);
    defs.appendChild(filter);
    svg.appendChild(defs);
    document.body.appendChild(svg);
    return filter;
  }

  function ensureCanvas() {
    if (dispCanvas) return;
    dispCanvas = document.createElement('canvas');
    dispCanvas.width = RES;
    dispCanvas.height = RES;
    dispCtx = dispCanvas.getContext('2d');
    imgData = dispCtx.createImageData(RES, RES);
  }

  function buildField(originX, originY, sizeX, sizeY) {
    var aspect = sizeX / sizeY;
    var ox = originX / sizeX * aspect;
    var oy = originY / sizeY;
    var count = RES * RES;
    var dirX = new Float32Array(count);
    var dirY = new Float32Array(count);
    var dist = new Float32Array(count);
    var i = 0;
    for (var y = 0; y < RES; y++) {
      var ny = (y + 0.5) / RES;
      for (var x = 0; x < RES; x++, i++) {
        var nx = (x + 0.5) / RES * aspect;
        var dx = nx - ox;
        var dy = ny - oy;
        var r = Math.sqrt(dx * dx + dy * dy);
        if (r < 1e-5) {
          dirX[i] = 0; dirY[i] = 0; dist[i] = 0;
        } else {
          dirX[i] = dx / r; dirY[i] = dy / r; dist[i] = r;
        }
      }
    }
    var maxR = 0;
    var corners = [[0, 0], [aspect, 0], [0, 1], [aspect, 1]];
    for (var c = 0; c < corners.length; c++) {
      var cdx = corners[c][0] - ox, cdy = corners[c][1] - oy;
      maxR = Math.max(maxR, Math.sqrt(cdx * cdx + cdy * cdy));
    }
    return { dirX: dirX, dirY: dirY, dist: dist, maxR: maxR };
  }

  function renderDisplacement(field, progress) {
    var data = imgData.data;
    var dirX = field.dirX, dirY = field.dirY, dist = field.dist;
    var waveR = progress * Math.max(WAVE_SPEED, field.maxR + 0.35);
    var t = progress < 0 ? 0 : (progress > 1 ? 1 : progress);
    var fade = Math.pow(1 - t, 0.95);
    var ringWidth = 0.34 + 0.16 * t;

    for (var i = 0, p = 0, n = RES * RES; i < n; i++, p += 4) {
      var r = dist[i];
      var dRing = (r - waveR) / ringWidth;
      var envelope = Math.exp(-dRing * dRing);
      var wave = Math.sin((r - waveR) * LOBE) * envelope * fade;
      var amp = wave * 0.9;
      if (amp > 1) amp = 1; else if (amp < -1) amp = -1;
      data[p] = 128 + dirX[i] * amp * 127;
      data[p + 1] = 128 + dirY[i] * amp * 127;
      data[p + 2] = 128;
      data[p + 3] = 255;
    }
    dispCtx.putImageData(imgData, 0, 0);
    var url = dispCanvas.toDataURL('image/png');
    var feImage = document.getElementById(FEIMAGE_ID);
    if (feImage) {
      feImage.setAttribute('href', url);
      feImage.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', url);
    }
  }

  function stopActive() {
    if (!active) return;
    var current = active;
    active = null;
    if (current.raf) cancelAnimationFrame(current.raf);
    if (current.target) {
      try { current.target.style.filter = current.prevFilter || ''; } catch (e) {}
    }
    var feDisp = document.getElementById(FEDISP_ID);
    if (feDisp) feDisp.setAttribute('scale', '0');
  }

  // Aplica la onda a un elemento DOM. originX/originY en px CSS relativos
  // al elemento (su caja de borde).
  function playWave(target, originX, originY, opts) {
    if (!target) return;
    if (prefersReducedMotion()) return;
    var rect = target.getBoundingClientRect();
    var w = (opts && opts.width) || Math.round(rect.width) || target.clientWidth;
    var h = (opts && opts.height) || Math.round(rect.height) || target.clientHeight;
    if (!w || !h) return;

    opts = opts || {};
    var duration = opts.duration || DURATION;
    var shift = opts.shift || MAX_SHIFT_PX;

    stopActive();

    ensureCanvas();
    ensureFilter();

    var filter = document.getElementById(FILTER_ID);
    var feImage = document.getElementById(FEIMAGE_ID);
    var feDisp = document.getElementById(FEDISP_ID);
    if (!filter || !feImage || !feDisp) return;

    filter.setAttribute('width', w);
    filter.setAttribute('height', h);
    feImage.setAttribute('width', w);
    feImage.setAttribute('height', h);
    feDisp.setAttribute('scale', shift);

    var field = buildField(originX, originY, w, h);
    var prevFilter = target.style.filter || '';
    target.style.filter = 'url(#' + FILTER_ID + ')';

    var state = { target: target, prevFilter: prevFilter, raf: 0 };
    active = state;
    var start = performance.now();

    function frame(now) {
      if (active !== state) return;
      var progress = (now - start) / duration;
      if (progress >= 1) {
        active = null;
        try { target.style.filter = prevFilter; } catch (e) {}
        feDisp.setAttribute('scale', '0');
        return;
      }
      renderDisplacement(field, progress);
      state.raf = requestAnimationFrame(frame);
    }
    renderDisplacement(field, 0);
    state.raf = requestAnimationFrame(frame);
  }

  // 2D: pane de teselas de Leaflet, origen en las coordenadas del punto.
  function manaWaveOnMap(map, latlng) {
    if (!map || !latlng || typeof map.getContainer !== 'function') return;
    var container = map.getContainer();
    var target = container.querySelector('.leaflet-tile-pane');
    if (!target) return;
    var mapRect = container.getBoundingClientRect();
    var targetRect = target.getBoundingClientRect();
    var pt = map.latLngToContainerPoint(latlng);
    var opts = {};
    // La capa satélite deja el tile-pane sin caja propia; usamos el tamaño
    // del contenedor del mapa para que la onda también funcione ahí.
    if (!targetRect.width || !targetRect.height) {
      opts.width = Math.round(mapRect.width);
      opts.height = Math.round(mapRect.height);
    }
    playWave(
      target,
      mapRect.left + pt.x - targetRect.left,
      mapRect.top + pt.y - targetRect.top,
      opts
    );
  }

  // 3D: canvas WebGL de MapLibre; el marcador DOM queda fuera del filtro.
  function manaWaveOnGlobe(globeMap, lngLat) {
    if (!globeMap || !lngLat || typeof globeMap.getCanvas !== 'function') return;
    var canvas = globeMap.getCanvas();
    if (!canvas) return;
    var canvasRect = canvas.getBoundingClientRect();
    var mapRect = (typeof globeMap.getContainer === 'function')
      ? globeMap.getContainer().getBoundingClientRect()
      : canvasRect;
    var proj = globeMap.project([lngLat.lng, lngLat.lat]);
    playWave(
      canvas,
      mapRect.left + proj.x - canvasRect.left,
      mapRect.top + proj.y - canvasRect.top
    );
  }

  window.manaWavePlay = playWave;
  window.manaWaveOnMap = manaWaveOnMap;
  window.manaWaveOnGlobe = manaWaveOnGlobe;
})();
