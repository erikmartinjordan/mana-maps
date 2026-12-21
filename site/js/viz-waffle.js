// ── viz-waffle.js — tooltip interactivo para matrices de cuadrados (waffle) ──
// Cada celda del SVG (`.waffle-cell`) lleva sus datos en `data-name`,
// `data-value` y `data-region`. Al pasar el ratón o tocar un cuadrado se
// muestra una ficha con el país, su tasa, su puesto y si está por debajo del
// umbral de reemplazo. El texto de apoyo (unidad, etiquetas) se localiza con
// atributos `data-*-label` en la figura `[data-waffle]`, de modo que el mismo
// script sirve para las versiones ES y EN.

(function () {
  'use strict';
  if (window.__manaWaffleLoaded) return;
  window.__manaWaffleLoaded = true;

  var SVG_NS = 'http://www.w3.org/2000/svg';

  function initWaffle(figure) {
    var svg = figure.querySelector('svg');
    if (!svg) return;
    var cells = Array.prototype.slice.call(svg.querySelectorAll('.waffle-cell'));
    if (!cells.length) return;

    var labels = {
      rank: figure.getAttribute('data-rank-label') || 'Rank',
      of: figure.getAttribute('data-of-label') || 'of',
      unit: figure.getAttribute('data-unit-label') || 'children per woman',
      below: figure.getAttribute('data-below-label') || 'Below 2.1',
      above: figure.getAttribute('data-above-label') || 'Above 2.1'
    };

    var ring = document.createElementNS(SVG_NS, 'rect');
    ring.setAttribute('class', 'waffle-ring');
    ring.setAttribute('fill', 'none');
    ring.setAttribute('stroke', '#f7f5fb');
    ring.setAttribute('stroke-width', '1.7');
    ring.setAttribute('rx', '6');
    ring.setAttribute('opacity', '0');
    ring.setAttribute('pointer-events', 'none');
    svg.appendChild(ring);

    var tip = document.createElement('div');
    tip.className = 'viz__tip';
    tip.setAttribute('role', 'tooltip');
    tip.setAttribute('aria-hidden', 'true');
    tip.innerHTML = '<span class="viz__tip-name"></span>' +
      '<span class="viz__tip-value"><b></b> <span class="viz__tip-unit"></span></span>' +
      '<span class="viz__tip-meta"></span>' +
      '<span class="viz__tip-status"></span>';
    figure.appendChild(tip);

    var tipName = tip.querySelector('.viz__tip-name');
    var tipValue = tip.querySelector('.viz__tip-value b');
    var tipUnit = tip.querySelector('.viz__tip-unit');
    var tipMeta = tip.querySelector('.viz__tip-meta');
    var tipStatus = tip.querySelector('.viz__tip-status');

    var activeIndex = -1;
    var visible = false;

    function place(cell) {
      var figRect = figure.getBoundingClientRect();
      var cellRect = cell.getBoundingClientRect();
      var tw = tip.offsetWidth;
      var th = tip.offsetHeight;
      var centerX = cellRect.left + cellRect.width / 2 - figRect.left;
      var left = centerX - tw / 2;
      var maxLeft = Math.max(8, figRect.width - tw - 8);
      left = Math.max(8, Math.min(maxLeft, left));

      var top = cellRect.top - figRect.top - th - 10;
      if (top < 8) top = cellRect.bottom - figRect.top + 10;
      var maxTop = Math.max(8, figRect.height - th - 8);
      top = Math.max(8, Math.min(maxTop, top));

      tip.style.left = Math.round(left) + 'px';
      tip.style.top = Math.round(top) + 'px';
    }

    function show(index) {
      var cell = cells[index];
      if (!cell) return;
      activeIndex = index;

      var value = cell.getAttribute('data-value') || '';
      var region = cell.getAttribute('data-region') || '';
      var numeric = parseFloat(value.replace(',', '.'));
      var below = isFinite(numeric) && numeric < 2.1;

      tipName.textContent = cell.getAttribute('data-name') || '';
      tipValue.textContent = value;
      tipUnit.textContent = labels.unit;
      tipMeta.textContent = labels.rank + ' ' + (index + 1) + ' ' + labels.of + ' ' + cells.length +
        (region ? ' · ' + region : '');
      tipStatus.textContent = below ? labels.below : labels.above;
      tipStatus.className = 'viz__tip-status ' + (below ? 'is-below' : 'is-above');

      var x = parseFloat(cell.getAttribute('x')) || 0;
      var y = parseFloat(cell.getAttribute('y')) || 0;
      ring.setAttribute('x', x - 3);
      ring.setAttribute('y', y - 3);
      ring.setAttribute('width', '32');
      ring.setAttribute('height', '32');
      ring.setAttribute('opacity', '1');

      place(cell);
      tip.classList.add('is-visible');
      tip.setAttribute('aria-hidden', 'false');
      visible = true;
    }

    function hide() {
      activeIndex = -1;
      visible = false;
      ring.setAttribute('opacity', '0');
      tip.classList.remove('is-visible');
      tip.setAttribute('aria-hidden', 'true');
    }

    cells.forEach(function (cell, index) {
      cell.addEventListener('pointerenter', function (event) {
        if (event.pointerType === 'touch') return;
        show(index);
      });
      cell.addEventListener('pointerleave', function (event) {
        if (event.pointerType === 'touch') return;
        var to = event.relatedTarget;
        if (to && to.closest && to.closest('.waffle-cell')) return;
        if (activeIndex === index) hide();
      });
      cell.addEventListener('pointerdown', function (event) {
        if (event.pointerType === 'touch') show(index);
      });
    });

    figure.addEventListener('pointerleave', function (event) {
      if (event.pointerType !== 'touch') hide();
    });

    var scroller = figure.querySelector('.viz__scroll');
    if (scroller) scroller.addEventListener('scroll', hide, { passive: true });
    window.addEventListener('resize', hide);

    document.addEventListener('pointerdown', function (event) {
      if (!visible) return;
      var target = event.target;
      if (target && target.closest && target.closest('.waffle-cell')) return;
      hide();
    }, true);
  }

  function init() {
    document.querySelectorAll('[data-waffle]').forEach(initWaffle);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
