const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { buildReport } = require('../../scripts/tools/monthly-report-metrics');

// Regresión de la instrumentación artículo→mapa de News (prioridad 2 de la
// directiva 2026-12): hasta ahora el informe sabía cuántas sesiones llegaban a
// un artículo, pero no si el lector seguía al mapa. tracking.js emite
// `article_map_click` con el artículo, el mapa de destino, el tipo de destino
// (ficha/visor), la colocación del enlace y el idioma, sin texto ni datos
// personales. El informe mensual calcula con él la conversión artículo→mapa.

const ARTICLE_BODY = `
  <article class="post">
    <section class="map-embed">
      <h2>Explora el mapa</h2>
      <p class="map-credit">Mapa interactivo de Maña Maps.</p>
      <p class="map-help"><a href="https://maña.com/map/?gallery=internet-users-world">Pantalla completa</a><a href="/gallery/internet-users-world/">Ficha del mapa</a></p>
    </section>
    <p>Cuerpo con <a href="/gallery/internet-users-world/#cuerpo">el mapa del artículo</a>,
      <a href="/gallery/?slug=internet-users-world">el visor</a>,
      <a href="/news/">otra pieza</a> y una
      <a href="https://example.com/fuente">fuente externa</a>.</p>
    <section class="sources"><ul>
      <li><a href="/gallery/internet-users-world/?desde=fuentes">Mapa interactivo: usuarios de internet</a></li>
    </ul></section>
  </article>
`;

async function bootNewsPage(page, { lang = 'es', pageType = 'news', notrack = false } = {}) {
  // La medición no debe depender de la red: se abortan geolocalización y
  // Firestore, y el emisor se sustituye por un doble que guarda el payload.
  await page.route(/^https:\/\/ipwho\.is\//, (route) => route.abort());
  await page.route(/^https:\/\/firestore\.googleapis\.com\//, (route) => route.abort());
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });
  await page.evaluate(
    ({ lang, pageType, notrack, body }) => {
      if (notrack) localStorage.setItem('mana-notrack', '1');
      else localStorage.removeItem('mana-notrack');
      const root = document.documentElement;
      root.setAttribute('lang', lang);
      root.setAttribute('data-page-type', pageType);
      root.setAttribute('data-slug', 'pieza-de-prueba');
      root.setAttribute('data-map-slug', 'internet-users-world');
      document.body.innerHTML = body;
    },
    { lang, pageType, notrack, body: ARTICLE_BODY }
  );
  await page.addScriptTag({ url: '/js/tracking.js' });
  await page.evaluate(() => {
    window.__events = [];
    window.trackEvent = (name, params) => window.__events.push({ name, params });
    // Los clics sintéticos no deben navegar: el listener se registra después
    // del de medición, así que este sigue viendo el evento.
    document.addEventListener('click', (event) => event.preventDefault(), true);
  });
}

async function clickHref(page, href) {
  await page.evaluate((h) => {
    const anchor = Array.from(document.querySelectorAll('a[href]'))
      .find((a) => a.getAttribute('href') === h);
    if (!anchor) throw new Error('no hay enlace ' + h);
    anchor.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
  }, href);
}

function mapClicks(page) {
  return page.evaluate(() => (window.__events || []).filter((e) => e.name === 'article_map_click'));
}

test('the article map links emit article_map_click with placement and destination', async ({ page }) => {
  await bootNewsPage(page);

  await clickHref(page, '/gallery/internet-users-world/');
  const [embed] = await mapClicks(page);
  expect(embed.params).toEqual({
    slug: 'pieza-de-prueba',
    mapSlug: 'internet-users-world',
    target: 'internet-users-world',
    kind: 'landing',
    placement: 'map_embed',
    lang: 'es',
    matchesArticle: true,
  });
});

test('fullscreen, viewer and source links count and keep their placement', async ({ page }) => {
  await bootNewsPage(page);

  await clickHref(page, 'https://maña.com/map/?gallery=internet-users-world');
  await clickHref(page, '/gallery/?slug=internet-users-world');
  await clickHref(page, '/gallery/internet-users-world/#cuerpo');
  await clickHref(page, '/gallery/internet-users-world/?desde=fuentes');

  const clicks = await mapClicks(page);
  expect(clicks.map((c) => c.params.placement)).toEqual(['map_embed', 'body', 'body', 'sources']);
  expect(clicks.map((c) => c.params.kind)).toEqual(['map_view', 'gallery_view', 'landing', 'landing']);
  // Un solo clic por enlace: no hay duplicados al delegar desde document.
  expect(clicks).toHaveLength(4);
});

test('other links, non-news pages and the internal opt-out do not emit', async ({ page }) => {
  await bootNewsPage(page);
  await clickHref(page, '/news/');
  await clickHref(page, 'https://example.com/fuente');
  expect(await mapClicks(page)).toHaveLength(0);

  await bootNewsPage(page, { pageType: 'news_index' });
  await clickHref(page, '/gallery/internet-users-world/');
  expect(await mapClicks(page)).toHaveLength(0);

  await bootNewsPage(page, { notrack: true });
  await clickHref(page, '/gallery/internet-users-world/');
  expect(await mapClicks(page)).toHaveLength(0);
});

test('English articles report their language', async ({ page }) => {
  await bootNewsPage(page, { lang: 'en' });
  await clickHref(page, '/gallery/internet-users-world/');
  const [click] = await mapClicks(page);
  expect(click.params.lang).toBe('en');
});

test('a published News article emits the event from its embedded map links', async ({ page }) => {
  await page.route(/^https:\/\/firestore\.googleapis\.com\//, (route) => route.abort());
  await page.route(/^https:\/\/ipwho\.is\//, (route) => route.abort());
  await page.goto('/news/anthropic-bolsa-millones-sin-internet/', { waitUntil: 'load' });
  await page.evaluate(() => {
    window.__events = [];
    window.trackEvent = (name, params) => window.__events.push({ name, params });
    document.addEventListener('click', (event) => event.preventDefault(), true);
  });

  await page.locator('.map-help a[href="/gallery/internet-users-world/"]').click();
  const [click] = await mapClicks(page);
  expect(click.params).toMatchObject({
    slug: 'anthropic-bolsa-millones-sin-internet',
    mapSlug: 'internet-users-world',
    target: 'internet-users-world',
    kind: 'landing',
    placement: 'map_embed',
    lang: 'es',
    matchesArticle: true,
  });
});

test('a real click on a published article map link persists article_map_click through the REST fallback', async ({ page }) => {
  // La prueba anterior sustituye window.trackEvent y aborta Firestore, así que
  // no cubre el emisor real. Esta hace clic con tracking.js de verdad, navega a
  // la landing y comprueba que el POST keepalive a `events` lleva el payload.
  await page.addInitScript(() => {
    // En CI no existe site/js/firebase-config.local.js (está gitignored y solo
    // se genera en el job de deploy), así que tracking.js no tendría config y
    // no dispararía el fallback REST. Inyectamos una config mínima de prueba.
    window.MANA_FIREBASE_CONFIGS = {
      pre: { apiKey: 'test-api-key', projectId: 'demo' },
      pro: { apiKey: 'test-api-key', projectId: 'demo' },
    };
    const realFetch = window.fetch.bind(window);
    window.fetch = function (input, init) {
      const url = typeof input === 'string' ? input : (input && input.url) || '';
      if (init && init.method === 'POST' &&
          /firestore\.googleapis\.com/.test(url) && /\/documents\/events/.test(url)) {
        try {
          const list = JSON.parse(sessionStorage.getItem('__manaDiagPosts') || '[]');
          list.push({ url: url, keepalive: init.keepalive === true, body: init.body });
          sessionStorage.setItem('__manaDiagPosts', JSON.stringify(list));
        } catch (e) {}
      }
      return realFetch(input, init);
    };
  });
  await page.route(/^https:\/\/ipwho\.is\//, (route) => route.abort());
  await page.route(/^https:\/\/firestore\.googleapis\.com\//, (route) => {
    if (route.request().method() === 'POST') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{"name":"projects/demo/databases/(default)/documents/events/1"}' });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });

  await page.goto('/news/anthropic-bolsa-millones-sin-internet/', { waitUntil: 'domcontentloaded' });
  await expect.poll(() => page.evaluate(() => typeof window.trackEvent)).toBe('function');
  await Promise.all([
    page.waitForURL(/\/gallery\/internet-users-world\//),
    page.locator('.map-help a[href="/gallery/internet-users-world/"]').click(),
  ]);

  await expect.poll(() => page.evaluate(() => JSON.parse(sessionStorage.getItem('__manaDiagPosts') || '[]').length)).toBeGreaterThan(0);
  const posts = await page.evaluate(() => JSON.parse(sessionStorage.getItem('__manaDiagPosts') || '[]'));
  const click = posts.find((p) => p.body && p.body.includes('"article_map_click"'));
  expect(click).toBeTruthy();
  expect(click.keepalive).toBe(true);
  const body = JSON.parse(click.body);
  expect(body.fields.name.stringValue).toBe('article_map_click');
  const params = body.fields.params.mapValue.fields;
  expect(params.slug.stringValue).toBe('anthropic-bolsa-millones-sin-internet');
  expect(params.placement.stringValue).toBe('map_embed');
  expect(params.target.stringValue).toBe('internet-users-world');
  expect(params.kind.stringValue).toBe('landing');
});

test('firestore rules keep anonymous writes to events open', () => {
  // Si las reglas cierran `events` a escrituras anónimas, el fallback REST de
  // tracking.js recibe permission-denied y los eventos dejan de persistir.
  const rules = fs.readFileSync(path.join(__dirname, '..', '..', 'firestore.rules'), 'utf8');
  const block = rules.match(/match \/events\/\{doc\}\s*\{([\s\S]*?)\}/);
  expect(block).toBeTruthy();
  expect(block[1]).toMatch(/allow\s+read\s*,\s*write:\s*if\s+true\s*;/);
});

test('monthly report turns article_map_click into article → map conversion', () => {
  const at = (day, hour) => new Date(Date.UTC(2026, 11, day, hour, 0, 0)).toISOString();
  const events = [];
  for (let i = 0; i < 25; i++) {
    events.push({
      name: 'sessionstart',
      timestamp: at(2 + (i % 10), 9),
      params: { contentType: 'news', slug: 'pieza-' + (i % 3), referrer: 'https://www.google.com/', path: '/news/' + i + '/' },
    });
  }
  for (let i = 0; i < 5; i++) {
    events.push({
      name: 'sessionstart',
      timestamp: at(3, 10),
      params: { contentType: 'news_index', referrer: 'https://www.bing.com/', path: '/news/' },
    });
  }
  events.push({
    name: 'article_map_click',
    timestamp: at(4, 11),
    params: { slug: 'pieza-0', mapSlug: 'internet-users-world', target: 'internet-users-world', kind: 'landing', placement: 'map_embed', lang: 'es', matchesArticle: true },
  });
  events.push({
    name: 'article_map_click',
    timestamp: at(5, 11),
    params: { slug: 'pieza-1', mapSlug: 'gdp-per-capita-world', target: 'gdp-per-capita-world', kind: 'gallery_view', placement: 'sources', lang: 'es', matchesArticle: true },
  });

  const report = buildReport('2026-12', events, []);
  expect(report.news.article_sessions_external).toBe(25);
  expect(report.news.map_clicks).toBe(2);
  expect(report.news.map_clicks_previous_month).toBe(0);
  expect(report.news.map_click_conversion_pct).toBe(8);
  expect(report.news.map_click_placements).toEqual([
    { name: 'map_embed', count: 1 },
    { name: 'sources', count: 1 },
  ]);
  expect(report.news.map_click_targets.map((row) => row.name)).toEqual(['gdp-per-capita-world', 'internet-users-world']);
  expect(report.product_events.article_map_click).toEqual({ month: 2, previous_month: 0, all_time: 2 });
});
