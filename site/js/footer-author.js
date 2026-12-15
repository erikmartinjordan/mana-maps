/* ── Firma de autor del pie: T2 (cartela) + explorador en ruta ────────────
   Inyecta en cada .site-footer__bottom la píldora colapsada de Erik Martín y
   su enlace a X. Al hacer hover/focus se disuelve en una composición libre:
   la cápsula se ensancha, la cartela central aparece, foto y X se separan en
   alturas aleatorias y un camino ondulado aleatorio se dibuja entre ambos
   mientras un punto lo recorre. */
(function () {
  if (window.__manaFooterAuthor) return;
  window.__manaFooterAuthor = true;

  var SVG_NS = 'http://www.w3.org/2000/svg';
  var AUTHOR = {
    name: 'Erik Martín',
    handle: '@ErikMarJor',
    href: 'https://x.com/ErikMarJor',
    photo: '/assets/erik-profile.jpg'
  };
  var X_LOGO = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>';

  function prefersReducedMotion() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function smoothPath(pts) {
    if (pts.length < 2) return '';
    var d = 'M ' + pts[0].x.toFixed(2) + ' ' + pts[0].y.toFixed(2);
    for (var i = 0; i < pts.length - 1; i++) {
      var p0 = pts[Math.max(i - 1, 0)];
      var p1 = pts[i];
      var p2 = pts[i + 1];
      var p3 = pts[Math.min(i + 2, pts.length - 1)];
      var cp1x = p1.x + (p2.x - p0.x) / 6;
      var cp1y = p1.y + (p2.y - p0.y) / 6;
      var cp2x = p2.x - (p3.x - p1.x) / 6;
      var cp2y = p2.y - (p3.y - p1.y) / 6;
      d += ' C ' + cp1x.toFixed(2) + ' ' + cp1y.toFixed(2) + ', ' +
           cp2x.toFixed(2) + ' ' + cp2y.toFixed(2) + ', ' +
           p2.x.toFixed(2) + ' ' + p2.y.toFixed(2);
    }
    return d;
  }

  function initAuthor(pill) {
    var stage = pill.querySelector('.site-footer__author-stage');
    var svg = pill.querySelector('.site-footer__author-route');
    var routePath = pill.querySelector('.site-footer__author-route-path');
    var maskPath = pill.querySelector('.site-footer__author-route-mask-path');
    var maskEl = pill.querySelector('mask');
    var walker = pill.querySelector('.site-footer__author-walker');
    var timer = null;
    var pose = { pY: 0, xY: 0, pX: 0, xX: 0, pScale: 1, xScale: 1 };

    function randomizePose() {
      if (prefersReducedMotion()) {
        pose = { pY: 0, xY: 0, pX: 0, xX: 0, pScale: 1, xScale: 1 };
        return;
      }
      var dir = Math.random() < 0.5 ? 1 : -1;
      var pY = -dir * (13 + Math.random() * 10);
      var xY =  dir * (13 + Math.random() * 10);
      var pX = (Math.random() - 0.5) * 8;
      var xX = (Math.random() - 0.5) * 8;
      var pRot = -dir * (8 + Math.random() * 12);
      var xRot =  dir * (12 + Math.random() * 16);
      var pScale = 1.04 + Math.random() * 0.08;
      var xScale = 1.05 + Math.random() * 0.12;

      pill.style.setProperty('--fa-px', pX.toFixed(2) + 'px');
      pill.style.setProperty('--fa-py', pY.toFixed(2) + 'px');
      pill.style.setProperty('--fa-prot', pRot.toFixed(2) + 'deg');
      pill.style.setProperty('--fa-pscale', pScale.toFixed(3));
      pill.style.setProperty('--fa-xx', xX.toFixed(2) + 'px');
      pill.style.setProperty('--fa-xy', xY.toFixed(2) + 'px');
      pill.style.setProperty('--fa-xrot', xRot.toFixed(2) + 'deg');
      pill.style.setProperty('--fa-xscale', xScale.toFixed(3));

      pose = { pY: pY, xY: xY, pX: pX, xX: xX, pScale: pScale, xScale: xScale };
    }

    function buildRoute() {
      var w = (stage && stage.offsetWidth) || 200;
      var h = (stage && stage.offsetHeight) || 38;
      if (w < 100) return;
      svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
      maskEl.setAttribute('x', -240);
      maskEl.setAttribute('y', -120);
      maskEl.setAttribute('width', w + 560);
      maskEl.setAttribute('height', h + 300);

      var r = 9.8 * pose.pScale;
      var rx = 9.8 * pose.xScale;
      var startX = 18 + pose.pX + r;
      var startY = 19 + pose.pY + r;
      var endX = w - 18 + pose.xX - rx;
      var endY = 19 + pose.xY + rx;
      var inner = 12 + Math.floor(Math.random() * 5);
      var waves = 3 + Math.random() * 3.2;
      var amplitude = 3.4 + Math.random() * 2.8;
      var phase = Math.random() * Math.PI * 2;
      var pts = [{ x: startX, y: startY }];

      for (var i = 1; i <= inner; i++) {
        var t = i / (inner + 1);
        var envelope = Math.sin(Math.PI * t);
        var linearY = startY + (endY - startY) * t;
        var wobble = Math.sin(t * 11.3 + phase * 1.9) * 0.8;
        var wave = (amplitude + wobble) * envelope * Math.sin(waves * Math.PI * 2 * t + phase);
        var jitter = (Math.random() - 0.5) * 2.8 * envelope;
        var xJitter = (Math.random() - 0.5) * 4.5 * envelope;
        pts.push({
          x: startX + (endX - startX) * t + xJitter,
          y: linearY + wave + jitter
        });
      }
      pts.push({ x: endX, y: endY });

      var d = smoothPath(pts);
      routePath.setAttribute('d', d);
      maskPath.setAttribute('d', d);

      if (walker && !prefersReducedMotion()) {
        walker.innerHTML = '';
        var anim = document.createElementNS(SVG_NS, 'animateMotion');
        anim.setAttribute('dur', '1.15s');
        anim.setAttribute('path', d);
        anim.setAttribute('fill', 'freeze');
        walker.appendChild(anim);
        if (typeof anim.beginElement === 'function') anim.beginElement();
      }

      pill.classList.add('is-route');
    }

    function openRoute() {
      clearTimeout(timer);
      pill.classList.remove('is-route');
      if (walker) walker.innerHTML = '';
      randomizePose();
      timer = setTimeout(buildRoute, prefersReducedMotion() ? 0 : 640);
    }

    function closeRoute() {
      clearTimeout(timer);
      pill.classList.remove('is-route');
      if (walker) walker.innerHTML = '';
      ['--fa-px', '--fa-py', '--fa-prot', '--fa-pscale',
       '--fa-xx', '--fa-xy', '--fa-xrot', '--fa-xscale'].forEach(function (prop) {
        pill.style.removeProperty(prop);
      });
    }

    pill.addEventListener('mouseenter', openRoute);
    pill.addEventListener('mouseleave', closeRoute);
    pill.addEventListener('focusin', openRoute);
    pill.addEventListener('focusout', closeRoute);
  }

  function injectAuthor() {
    document.querySelectorAll('.site-footer__bottom').forEach(function (bottom, index) {
      if (bottom.querySelector('.site-footer__author')) return;
      var a = document.createElement('a');
      a.className = 'site-footer__author';
      a.href = AUTHOR.href;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.setAttribute('aria-label', AUTHOR.name + ' · ' + AUTHOR.handle + ' · X');
      var maskId = 'site-footer-author-mask-' + index;
      a.innerHTML =
        '<span class="site-footer__author-stage">' +
          '<img class="site-footer__author-photo" src="' + AUTHOR.photo + '" alt="" width="28" height="28" decoding="async">' +
          '<span class="site-footer__author-label">' +
            '<span class="site-footer__author-name">' + AUTHOR.name + '</span>' +
            '<span class="site-footer__author-handle">' + AUTHOR.handle + '</span>' +
          '</span>' +
          '<span class="site-footer__author-icon" aria-hidden="true">' + X_LOGO + '</span>' +
          '<svg class="site-footer__author-route" aria-hidden="true" focusable="false">' +
            '<defs><mask id="' + maskId + '" maskUnits="userSpaceOnUse" x="-240" y="-120" width="960" height="338">' +
              '<path class="site-footer__author-route-mask-path" pathLength="1" d=""></path>' +
            '</mask></defs>' +
            '<path class="site-footer__author-route-path" pathLength="1" mask="url(#' + maskId + ')" d=""></path>' +
            '<circle class="site-footer__author-walker" r="3"></circle>' +
          '</svg>' +
        '</span>';
      bottom.appendChild(a);
      initAuthor(a);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', injectAuthor);
  } else {
    injectAuthor();
  }
  setTimeout(injectAuthor, 0);
})();
