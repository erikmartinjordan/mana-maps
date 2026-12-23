const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const firebaseSmokeConfig = {
  apiKey: 'smoke-test-api-key',
  authDomain: 'smoke-test.firebaseapp.com',
  projectId: 'smoke-test',
  appId: '1:123456789:web:smoketest'
};

async function installFirebaseSmokeConfig(page) {
  await page.addInitScript((config) => {
    window.MANA_FIREBASE_CONFIGS = { pre: config, pro: config };
    window.MANA_FIREBASE_ENV = 'pre';
  }, firebaseSmokeConfig);
}

test('home page loads with expected title and main CTA', async ({ page }) => {
  await page.goto('/');

  await expect(page).toHaveTitle(/Maña Maps — Diseña mapas con claridad/i);
  await expect(page.getByRole('link', { name: /Empieza gratis/i }).first()).toBeVisible();
});

test('landing page and task navigation remain usable on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/');

  await expect(page.getByRole('link', { name: /Empieza gratis/i }).first()).toBeVisible();
  expect(await page.locator('body').evaluate((body) => body.scrollWidth <= window.innerWidth)).toBe(true);

  await page.goto('/tasks/');
  const actions = page.locator('.site-navbar__actions .site-navbar__more summary, .site-navbar__actions .site-navbar__cta');
  await expect(actions).toHaveCount(2);
  for (const action of await actions.all()) {
    await expect(action).toBeVisible();
    const buttonLayout = await action.evaluate((element) => ({
      rect: element.getBoundingClientRect().toJSON(),
      whiteSpace: getComputedStyle(element).whiteSpace
    }));
    expect(buttonLayout.rect.height).toBeLessThanOrEqual(38);
    expect(buttonLayout.rect.left).toBeGreaterThanOrEqual(0);
    expect(buttonLayout.rect.right).toBeLessThanOrEqual(320);
    expect(buttonLayout.whiteSpace).toBe('nowrap');
  }
  expect(await page.locator('body').evaluate((body) => body.scrollWidth <= window.innerWidth)).toBe(true);
});

test('landing and pricing pages load Google Fonts with swap', async ({ page }) => {
  for (const path of ['/', '/pricing/']) {
    await page.goto(path);
    const fontStylesheet = page.locator('link[rel="stylesheet"][href*="fonts.googleapis.com"]');

    await expect(fontStylesheet).toHaveCount(1);
    await expect(fontStylesheet).toHaveAttribute('href', /[?&]display=swap(?:&|$)/);
  }
});

test('public navigation bars stay inside the viewport on mobile', async ({ page }) => {
  test.setTimeout(90_000);
  const routes = [
    '/open/', '/pricing/', '/about/', '/changelog/', '/gallery/',
    '/my-maps/', '/profile/', '/tasks/', '/404.html'
  ];

  for (const route of routes) {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(route);
    expect(await page.locator('body').evaluate((body) => body.scrollWidth <= window.innerWidth), route).toBe(true);

    const topbar = page.locator('#topbar, .topbar, .top').first();
    if (await topbar.count()) {
      const bounds = await topbar.boundingBox();
      expect(bounds, route).not.toBeNull();
      expect(bounds.x, route).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width, route).toBeLessThanOrEqual(320);
    }
  }
});

test('landing globe keeps a circular container on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/');

  const globe = await page.locator('#globe').boundingBox();
  expect(globe).not.toBeNull();
  expect(Math.abs(globe.width - globe.height)).toBeLessThanOrEqual(1);
});

test('language selector exposes the selected language to assistive technology', async ({ page }) => {
  await page.goto('/');

  const languageButton = page.locator('#lang-btn');
  await expect(languageButton).toHaveAttribute('aria-label', /Idioma actual: español/i);

  await languageButton.click();

  await expect(languageButton).toHaveAttribute('aria-label', /Current language: English.*Switch to Spanish/i);
  await expect(page.locator('#lang-status')).toHaveText('Language changed to English.');
});

test('landing section labels follow the selected language', async ({ page }) => {
  await page.goto('/');

  const sections = {
    features: page.locator('.stats'),
    showcase: page.locator('.showcase'),
    cta: page.locator('.cta-band')
  };
  await expect(sections.features).toHaveAttribute('aria-label', 'Características');
  await expect(sections.showcase).toHaveAttribute('aria-label', 'Vista previa de la galería');
  await expect(sections.cta).toHaveAttribute('aria-label', 'Llamada a la acción');
  await expect(page.locator('.discover')).toHaveCount(0);

  await page.locator('#lang-btn').click();

  await expect(sections.features).toHaveAttribute('aria-label', 'Features');
  await expect(sections.showcase).toHaveAttribute('aria-label', 'Gallery preview');
  await expect(sections.cta).toHaveAttribute('aria-label', 'Call to action');
  await expect(page.locator('.discover')).toHaveCount(0);
});

test.describe('default language by country', () => {
  test.use({ timezoneId: 'America/New_York' });

  test('non-Spanish timezone defaults to English and keeps the user choice', async ({ page }) => {
    await page.goto('/');

    await expect(page).toHaveTitle(/Design maps with clarity/i);
    const languageButton = page.locator('#lang-btn');
    await expect(languageButton).toHaveAttribute('aria-label', /Current language: English.*Switch to Spanish/i);

    await languageButton.click();
    await expect(languageButton).toHaveAttribute('aria-label', /Idioma actual: español/i);

    // La preferencia guardada debe ganar a la zona horaria en la recarga.
    await page.goto('/');
    await expect(languageButton).toHaveAttribute('aria-label', /Idioma actual: español/i);
  });

  test('pages powered by i18n.js also follow the timezone default', async ({ page }) => {
    await page.goto('/pricing/');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  });
});

test.describe('Spanish-speaking timezone defaults to Spanish', () => {
  test.use({ timezoneId: 'America/Mexico_City' });

  test('Mexico defaults to Spanish', async ({ page }) => {
    await page.goto('/');

    await expect(page).toHaveTitle(/Diseña mapas con claridad/i);
    await expect(page.locator('#lang-btn')).toHaveAttribute('aria-label', /Idioma actual: español/i);
  });
});

test('map editor shell loads core UI containers', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));
  await installFirebaseSmokeConfig(page);

  await page.goto('/map');

  await expect(page.locator('#topbar')).toBeVisible();
  await expect(page.locator('#map')).toBeVisible();
  await expect(page.locator('#chat-panel')).toBeVisible();

  expect(pageErrors, `Unexpected runtime errors:\n${pageErrors.join('\n')}`).toEqual([]);
});

test('mobile chat opens and closes from the topbar toggle at 390px', async ({ page }) => {
  await installFirebaseSmokeConfig(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/map', { waitUntil: 'domcontentloaded' });

  const toggle = page.locator('#mobile-chat-toggle');
  const panel = page.locator('#chat-panel');
  const backdrop = page.locator('#mobile-backdrop');

  await expect(toggle).toBeVisible();
  await toggle.click();
  await expect(panel).toHaveClass(/mobile-open/);
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(backdrop).toHaveClass(/active/);

  // The panel must finish inside the viewport and the page must not gain
  // horizontal overflow while the chat is open.
  await expect.poll(async () => {
    const box = await panel.boundingBox();
    return box ? Math.round(box.x + box.width) : 999;
  }).toBeLessThanOrEqual(390);
  expect(await page.evaluate(() =>
    document.documentElement.scrollWidth <= window.innerWidth &&
    document.body.scrollWidth <= window.innerWidth
  )).toBe(true);

  // Tapping the visible strip of backdrop closes the chat.
  await backdrop.click({ position: { x: 5, y: 300 } });
  await expect(panel).not.toHaveClass(/mobile-open/);
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');

  await toggle.click();
  await expect(panel).toHaveClass(/mobile-open/);
  await page.keyboard.press('Escape');
  await expect(panel).not.toHaveClass(/mobile-open/);
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
});

test('CSV export keeps geometry and centroids for lines and polygons', async ({ page }) => {
  await installFirebaseSmokeConfig(page);

  await page.goto('/map');
  await page.waitForFunction(() => typeof window.exportCSV === 'function');

  const csv = await page.evaluate(() => {
    const geo = {
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', properties: { name: 'Punto' }, geometry: { type: 'Point', coordinates: [2.1734, 41.3851] } },
        { type: 'Feature', properties: { name: 'Linea' }, geometry: { type: 'LineString', coordinates: [[-3.7038, 40.4168], [-0.3763, 39.4699]] } },
        { type: 'Feature', properties: { name: 'Poligono' }, geometry: { type: 'Polygon', coordinates: [[[2.10, 41.30], [2.30, 41.30], [2.30, 41.45], [2.10, 41.30]]] } }
      ]
    };
    const original = window.dl;
    let content = '';
    window.dl = (value) => { content = value; };
    window.exportCSV(geo, 'test');
    window.dl = original;
    return content;
  });

  const lines = csv.trim().split(/\r?\n/);
  const header = lines[0];
  expect(header).toContain('"latitude"');
  expect(header).toContain('"longitude"');
  expect(header).toContain('"geometry"');
  expect(lines).toHaveLength(4);

  const rows = lines.slice(1).map((line) => {
    const cells = [];
    let value = '';
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (quoted && line[i + 1] === '"') { value += '"'; i++; }
        else quoted = !quoted;
      } else if (ch === ',' && !quoted) { cells.push(value); value = ''; }
      else value += ch;
    }
    cells.push(value);
    return cells;
  });

  const headerCells = header.split(',').map((h) => h.replace(/^"|"$/g, ''));
  const latIdx = headerCells.indexOf('latitude');
  const lngIdx = headerCells.indexOf('longitude');
  const geomIdx = headerCells.indexOf('geometry');

  for (const row of rows) {
    expect(row[latIdx]).not.toBe('');
    expect(row[lngIdx]).not.toBe('');
    const geometry = JSON.parse(row[geomIdx]);
    expect(geometry.type).toMatch(/Point|LineString|Polygon/);
  }
});

test('map editor parses GPX waypoints, routes and tracks', async ({ page }) => {
  await installFirebaseSmokeConfig(page);

  await page.goto('/map');
  await page.waitForFunction(() => typeof window.gpxToGeoJSON === 'function');

  const gpx = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1">
  <wpt lat="41.3851" lon="2.1734"><name>Punto GPX</name><desc>Waypoint</desc></wpt>
  <rte><name>Ruta GPX</name><rtept lat="40.4168" lon="-3.7038"/><rtept lat="39.4699" lon="-0.3763"/></rte>
  <trk><name>Track GPX</name><trkseg><trkpt lat="41.0" lon="2.0"/><trkpt lat="41.1" lon="2.1"/></trkseg></trk>
</gpx>`;

  const fc = await page.evaluate((source) => {
    const doc = new DOMParser().parseFromString(source, 'text/xml');
    return window.gpxToGeoJSON(doc);
  }, gpx);

  expect(fc.type).toBe('FeatureCollection');
  expect(fc.features).toHaveLength(3);
  expect(fc.features.map((f) => f.geometry.type)).toEqual(['Point', 'LineString', 'LineString']);
  expect(fc.features[0].properties.name).toBe('Punto GPX');
  expect(fc.features[0].geometry.coordinates).toEqual([2.1734, 41.3851]);
  expect(fc.features[1].geometry.coordinates).toEqual([[-3.7038, 40.4168], [-0.3763, 39.4699]]);
  expect(fc.features[2].geometry.coordinates).toEqual([[2.0, 41.0], [2.1, 41.1]]);
});

test('site footer stays consistent and readable on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');

  const footer = page.locator('.site-footer').first();
  await expect(footer).toBeVisible();
  await expect(footer.locator('.site-footer__group h2')).toHaveText(['Producto', 'Recursos', 'Compañía']);
  await expect(footer.locator('.site-footer__group a')).toHaveCount(10);

  const firstLink = await footer.locator('.site-footer__group a').first().boundingBox();
  expect(firstLink.height).toBeGreaterThanOrEqual(44);

  const companyLinks = footer.locator('.site-footer__group--wide a');
  const aboutBox = await companyLinks.nth(0).boundingBox();
  const githubBox = await companyLinks.nth(1).boundingBox();
  expect(Math.abs(aboutBox.x - githubBox.x)).toBeLessThanOrEqual(1);
  expect(githubBox.y).toBeGreaterThanOrEqual(aboutBox.y + aboutBox.height - 1);

  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)).toBe('rgb(8, 9, 9)');
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)).toBe('rgb(8, 9, 9)');
});

test('iPhone 16 Pro footer covers the screen edges on every page template', async ({ page }) => {
  // Viewports lógicos del iPhone 16 Pro (vertical y horizontal) y del 16 Pro Max.
  const viewports = [
    { width: 402, height: 874 },
    { width: 440, height: 956 },
    { width: 874, height: 402 }
  ];
  // Plantillas con `.frame` (home, galería, news, artículo, 404) y páginas que
  // montan el pie directamente sobre el body (about, pricing, landing de mapa).
  const templates = [
    '/',
    '/gallery/',
    '/news/',
    '/news/kilauea-episodio-56/',
    '/404.html',
    '/about/',
    '/pricing/',
    '/gallery/airports-world/'
  ];

  for (const viewport of viewports) {
    await page.setViewportSize(viewport);

    for (const path of templates) {
      await page.goto(path, { waitUntil: 'domcontentloaded' });
      const footer = page.locator('.site-footer').first();
      await expect(footer, path).toBeVisible();

      const result = await page.evaluate(() => {
        const footerEl = document.querySelector('.site-footer');
        const frameEl = document.querySelector('.frame');
        const footerRect = footerEl.getBoundingClientRect();
        const footerStyle = getComputedStyle(footerEl);
        const frameStyle = frameEl ? getComputedStyle(frameEl) : null;
        const frameRect = frameEl ? frameEl.getBoundingClientRect() : null;
        return {
          footerLeft: Math.round(footerRect.left),
          footerWidth: Math.round(footerRect.width),
          footerBackground: footerStyle.backgroundColor,
          gapBelowFooter: Math.round(document.documentElement.scrollHeight - (footerRect.bottom + window.scrollY)),
          viewportWidth: window.innerWidth,
          noHorizontalScroll: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
          frame: frameStyle ? {
            shadow: frameStyle.boxShadow,
            borderWidth: parseFloat(frameStyle.borderTopWidth),
            radius: parseFloat(frameStyle.borderTopLeftRadius),
            marginLeft: parseFloat(frameStyle.marginLeft),
            marginRight: parseFloat(frameStyle.marginRight),
            width: Math.round(frameRect.width)
          } : null
        };
      });

      // Sin scroll horizontal y con el pie pegado al borde inferior del documento.
      expect(result.noHorizontalScroll, path).toBe(true);
      expect(result.gapBelowFooter, path).toBeLessThanOrEqual(1);

      // El fondo oscuro del pie llega de borde a borde de la pantalla.
      expect(result.footerBackground, path).toBe('rgb(8, 9, 9)');
      expect(result.footerLeft, path).toBe(0);
      expect(result.footerWidth, path).toBe(result.viewportWidth);

      if (result.frame) {
        // El frame pierde sombra, borde, radio y márgenes: ocupa toda la pantalla.
        expect(result.frame.shadow, path).toBe('none');
        expect(result.frame.borderWidth, path).toBe(0);
        expect(result.frame.radius, path).toBe(0);
        expect(result.frame.marginLeft, path).toBe(0);
        expect(result.frame.marginRight, path).toBe(0);
        expect(result.frame.width, path).toBe(result.viewportWidth);

        // Al llegar al final el color de overscroll coincide con el fondo oscuro del pie,
        // de modo que iOS no muestra una banda clara que parezca una sombra.
        await expect
          .poll(async () => {
            await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
            return page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);
          })
          .toBe('rgb(8, 9, 9)');
      }
    }
  }
});

test('news posts live under site/news/ and site/en/news/', () => {
  const root = path.resolve(__dirname, '..', '..');
  const siteRoot = path.join(root, 'site');
  const posts = JSON.parse(fs.readFileSync(path.join(siteRoot, 'news', 'posts.json'), 'utf8'));

  for (const post of posts) {
    for (const lang of ['es', 'en']) {
      const translation = post.translations && post.translations[lang];
      expect(translation, `${post.date} debe tener traducción ${lang}`).toBeTruthy();

      const expectedUrl = lang === 'es'
        ? `/news/${translation.slug}/`
        : `/en/news/${translation.slug}/`;
      expect(translation.url, `${translation.slug} URL canónica`).toBe(expectedUrl);

      const articlePath = lang === 'es'
        ? path.join(siteRoot, 'news', translation.slug, 'index.html')
        : path.join(siteRoot, 'en', 'news', translation.slug, 'index.html');
      expect(fs.existsSync(articlePath), `falta ${articlePath}`).toBe(true);

      const legacyPaths = lang === 'es'
        ? [path.join(root, translation.slug), path.join(siteRoot, translation.slug)]
        : [path.join(root, 'en', translation.slug), path.join(siteRoot, 'en', translation.slug)];
      for (const legacyPath of legacyPaths) {
        expect(fs.existsSync(legacyPath), `el artículo ${translation.slug} no debe vivir en ${legacyPath}`).toBe(false);
      }
    }
  }
});
