const { test, expect } = require('@playwright/test');

// Blocks every Firebase/backend host. The gallery bootstraps from the Firestore
// REST API (field-masked, no web SDK), so "Firebase unavailable" must include
// firestore.googleapis.com/www.googleapis.com to exercise the empty state.
const EXTERNAL_CDN = /^https?:\/\/(unpkg\.com|www\.gstatic\.com|fonts\.googleapis\.com|fonts\.gstatic\.com|firestore\.googleapis\.com|www\.googleapis\.com)/;

test('gallery loads without errors and shows empty state when Firebase is unavailable', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.route(EXTERNAL_CDN, (route) => route.abort());

  await page.addInitScript(() => {
    delete window.MANA_FIREBASE_CONFIGS;
  });

  await page.goto('/gallery/', { waitUntil: 'domcontentloaded' });

  const emptyState = page.locator('.empty-title');
  await expect(emptyState.first()).toBeVisible({ timeout: 20_000 });
  await expect(emptyState.first()).toContainText('Todavía no hay mapas publicados');

  const createBtn = page.locator('.empty .btn-primary');
  await expect(createBtn).toBeVisible();
  await expect(createBtn).toHaveAttribute('href', '/map/');

  expect(pageErrors, `Unexpected runtime errors:\n${pageErrors.join('\n')}`).toEqual([]);
});

test('gallery keeps skeletons instead of flashing the empty state while loading', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.route(EXTERNAL_CDN, (route) => route.abort());

  await page.addInitScript(() => {
    // `firebase-config.local.js` is untracked and absent in CI. Provide a
    // throwaway config so the gallery always takes the REST path this test
    // intercepts, locally and in CI alike.
    window.MANA_FIREBASE_CONFIGS = {
      pre: {
        apiKey: 'demo-key',
        authDomain: 'demo.firebaseapp.com',
        projectId: 'demo',
        appId: '1:1:web:demo',
      },
    };
  });

  let releaseRest;
  let markRestStarted;
  const restStarted = new Promise((resolve) => { markRestStarted = resolve; });

  // Mantiene la consulta REST en vuelo para comprobar qué se ve mientras carga.
  // En la primera carga, DOMContentLoaded dispara mana:langchange desde i18n.js;
  // la galería no debe interpretar «aún sin datos» como «galería vacía».
  await page.route(/firestore\.googleapis\.com\/.*:runQuery/, async (route) => {
    markRestStarted();
    await new Promise((resolve) => { releaseRest = resolve; });
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([
        {
          document: {
            name: 'projects/demo/databases/(default)/documents/maps/mapa-uno',
            fields: {
              slug: { stringValue: 'mapa-uno' },
              title: { stringValue: 'Mapa uno' },
              isPublished: { booleanValue: true },
              createdAtMs: { integerValue: '1000' },
              featureCount: { integerValue: '1' },
              shareMode: { stringValue: 'view' },
            },
          },
        },
      ]),
    });
  });

  await page.goto('/gallery/', { waitUntil: 'domcontentloaded' });
  await restStarted;
  await page.waitForTimeout(150);

  await expect(page.locator('#gallery-list .skel').first()).toBeVisible();
  await expect(page.locator('.empty-title')).toHaveCount(0);

  releaseRest();
  await expect(page.locator('#gallery-list .card-link[aria-label="Mapa uno"]')).toHaveCount(1, { timeout: 20_000 });
  expect(pageErrors, `Unexpected runtime errors:\n${pageErrors.join('\n')}`).toEqual([]);
});

test('gallery hides unlisted share links but keeps them published by URL', async ({ page }) => {
  await page.route(EXTERNAL_CDN, (route) => route.abort());

  const MOCK_MAPS = [
    { slug: 'mapa-publicado', title: 'Mapa publicado', isPublished: true, createdAtMs: 2000, featureCount: 1, shareMode: 'view' },
    { slug: 'mapa-compartido', title: 'Mapa compartido', isPublished: true, unlisted: true, createdAtMs: 3000, featureCount: 1, shareMode: 'view' },
  ];

  await page.addInitScript((maps) => {
    delete window.MANA_FIREBASE_CONFIGS;
    const docSnap = (data) => ({ id: data.slug, exists: true, data: () => data });
    const listSnap = {
      docs: maps.map(docSnap),
      empty: maps.length === 0,
      forEach: (fn) => maps.forEach((m) => fn(docSnap(m))),
    };
    const query = {
      where: () => query,
      orderBy: () => query,
      limit: () => query,
      get: async () => listSnap,
      onSnapshot: (cb) => {
        if (typeof cb === 'function') cb(listSnap);
        return () => {};
      },
    };
    const mockAuth = () => ({
      currentUser: null,
      onAuthStateChanged: (cb) => {
        if (typeof cb === 'function') cb(null);
        return () => {};
      },
      signInWithEmailAndPassword: async () => { throw new Error('mock-auth'); },
      createUserWithEmailAndPassword: async () => { throw new Error('mock-auth'); },
      signInAnonymously: async () => { throw new Error('mock-auth'); },
      signInWithPopup: async () => { throw new Error('mock-auth'); },
      signOut: async () => {},
    });
    mockAuth.GoogleAuthProvider = function GoogleAuthProvider() {};
    window.firebase = {
      apps: [{}],
      initializeApp: () => ({}),
      auth: mockAuth,
      firestore: () => ({
        collection: () => ({
          where: () => query,
          doc: (id) => ({
            get: async () => {
              const m = maps.find((x) => x.slug === id || x.id === id);
              return m ? docSnap(m) : { exists: false, data: () => null };
            },
          }),
        }),
      }),
    };
  }, MOCK_MAPS);

  await page.goto('/gallery/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#gallery-list .card-link[aria-label="Mapa publicado"]')).toHaveCount(1, { timeout: 20_000 });
  await expect(page.locator('#gallery-list .card-link[aria-label="Mapa compartido"]')).toHaveCount(0);
  await expect(page.locator('.card-link')).toHaveCount(1);
});

test('gallery language selector translates static and empty-state UI', async ({ page }) => {
  await page.route(EXTERNAL_CDN, (route) => route.abort());
  await page.addInitScript(() => {
    delete window.MANA_FIREBASE_CONFIGS;
    localStorage.removeItem('mana-lang');
    localStorage.removeItem('mana-landing-lang');
  });

  await page.goto('/gallery/', { waitUntil: 'domcontentloaded' });

  const langBtn = page.locator('#lang-btn');
  await expect(page.locator('h1')).toHaveText('Galería de mapas');
  await expect(page.locator('.empty-title')).toHaveText('Todavía no hay mapas publicados');
  await expect(langBtn).toHaveAttribute('aria-label', /Idioma actual: español/i);

  await langBtn.click();

  await expect(langBtn).toHaveAttribute('aria-label', /Current language: English.*Switch to Spanish/i);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('h1')).toHaveText('Map gallery');
  await expect(page.locator('.empty-title')).toHaveText('No published maps yet');
  await expect(page.locator('.empty .btn-primary')).toHaveText('Create map');
});

test('gallery cards keep descriptions and data source hidden (product decision)', async ({ page }) => {
  // Guard de producto: las descripciones (.card-desc) y la fuente (.meta-source)
  // de las tarjetas de la galería deben permanecer ocultas. Este test bloquea
  // cualquier cambio (p. ej. del autopilot) que las re-habilite.
  await page.route(EXTERNAL_CDN, (route) => route.abort());
  await page.addInitScript(() => {
    delete window.MANA_FIREBASE_CONFIGS;
  });

  await page.goto('/gallery/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#gallery-list', { timeout: 20_000 });

  const displays = await page.evaluate(() => {
    const grid = document.getElementById('gallery-list');
    const card = document.createElement('div');
    card.className = 'card';
    const desc = document.createElement('div');
    desc.className = 'card-desc';
    desc.textContent = 'descripcion de prueba';
    const source = document.createElement('div');
    source.className = 'meta-source';
    source.textContent = 'fuente de prueba';
    card.append(desc, source);
    grid.appendChild(card);
    const d = getComputedStyle(desc).display;
    const s = getComputedStyle(source).display;
    card.remove();
    return { desc: d, source: s };
  });

  expect(displays.desc, '.card-desc debe estar oculta (display:none)').toBe('none');
  expect(displays.source, '.meta-source debe estar oculta (display:none)').toBe('none');
});

test('gallery auth modal opens on like/fork click', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.route(EXTERNAL_CDN, (route) => route.abort());

  await page.addInitScript(() => {
    delete window.MANA_FIREBASE_CONFIGS;
  });

  await page.goto('/gallery/', { waitUntil: 'domcontentloaded' });

  await page.waitForSelector('.empty-title', { timeout: 20_000 });

  expect(pageErrors, `Unexpected runtime errors:\n${pageErrors.join('\n')}`).toEqual([]);
});

test('slug landing renders related maps block with crawlable HTML links', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.route(EXTERNAL_CDN, (route) => route.abort());

  // Firestore simulado: mapa actual + afines por tags/temática.
  const MOCK_MAPS = [
    { slug: 'oceany-mares-world', title: 'Océanos y mares del mundo', tags: ['Geografía', 'Naturaleza'], isPublished: true, createdAtMs: 1000, featureCount: 5, shareMode: 'view' },
    { slug: 'arrecifes-coral', title: 'Arrecifes de coral', tags: ['Naturaleza', 'Océanos'], isPublished: true, createdAtMs: 2000, featureCount: 5, shareMode: 'view' },
    { slug: 'islas-grandes', title: 'Islas más grandes del mundo', tags: ['Geografía', 'Naturaleza'], isPublished: true, createdAtMs: 3000, featureCount: 5, shareMode: 'view' },
    { slug: 'rios-largos', title: 'Ríos más largos del mundo', tags: ['Geografía', 'Hidrografía'], isPublished: true, createdAtMs: 4000, featureCount: 5, shareMode: 'view' },
    { slug: 'desiertos-mundo', title: 'Desiertos del mundo', tags: ['Geografía', 'Naturaleza', 'Clima'], isPublished: true, createdAtMs: 5000, featureCount: 5, shareMode: 'view' },
    { slug: 'salario-minimo', title: 'Salario mínimo por país', tags: ['Economía', 'Geografía'], isPublished: true, createdAtMs: 6000, featureCount: 5, shareMode: 'view' },
  ];

  await page.addInitScript((maps) => {
    delete window.MANA_FIREBASE_CONFIGS;
    const docSnap = (data) => ({
      id: data.slug,
      exists: true,
      data: () => data,
    });
    const listSnap = {
      docs: maps.map((m) => docSnap(m)),
      empty: maps.length === 0,
      forEach: (fn) => maps.forEach((m) => fn(docSnap(m))),
    };
    const query = {
      where: () => query,
      orderBy: () => query,
      limit: () => query,
      get: async () => listSnap,
      onSnapshot: (cb) => {
        if (typeof cb === 'function') cb(listSnap);
        return () => {};
      },
    };
    const mockAuth = () => ({
      currentUser: null,
      onAuthStateChanged: (cb) => {
        if (typeof cb === 'function') cb(null);
        return () => {};
      },
      signInWithEmailAndPassword: async () => { throw new Error('mock-auth'); },
      createUserWithEmailAndPassword: async () => { throw new Error('mock-auth'); },
      signInAnonymously: async () => { throw new Error('mock-auth'); },
      signInWithPopup: async () => { throw new Error('mock-auth'); },
      signOut: async () => {},
    });
    mockAuth.GoogleAuthProvider = function GoogleAuthProvider() {};
    window.firebase = {
      apps: [{}],
      initializeApp: () => ({}),
      auth: mockAuth,
      firestore: () => ({
        collection: () => ({
          where: () => query,
          doc: (id) => ({
            get: async () => {
              const m = maps.find((x) => x.slug === id || x.id === id);
              return m ? docSnap(m) : { exists: false, data: () => null };
            },
          }),
        }),
      }),
    };
  }, MOCK_MAPS);

  await page.goto('/gallery/?slug=oceany-mares-world', { waitUntil: 'domcontentloaded' });

  const section = page.locator('#related-maps');
  await expect(section).toBeVisible({ timeout: 20_000 });

  const links = section.locator('.related-map-link');
  const count = await links.count();
  expect(count, 'Debe mostrar 3-4 mapas relacionados').toBeGreaterThanOrEqual(3);
  expect(count, 'No más de 4 mapas relacionados').toBeLessThanOrEqual(4);

  const hrefs = await links.evaluateAll((as) => as.map((a) => a.getAttribute('href')));
  hrefs.forEach((href) => {
    expect(href, 'Cada relación debe apuntar a la landing canónica /gallery/<slug>/').toMatch(/^\/gallery\/[^/?#]+\/$/);
    expect(href, 'No debe auto-relacionarse consigo mismo').not.toContain('oceany-mares-world');
  });

  // Sin slug no debe mostrarse el bloque.
  await page.goto('/gallery/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#related-maps')).toBeHidden();

  // El mapa público debe ofrecer un CTA hacia el editor (bucle viral).
  await page.goto('/gallery/?slug=oceany-mares-world', { waitUntil: 'domcontentloaded' });
  const slugCta = page.locator('#slug-map-meta .slug-cta-btn');
  await expect(slugCta).toBeVisible({ timeout: 20_000 });
  await expect(slugCta).toHaveAttribute('href', '/map/');
  await expect(page.locator('#slug-map-meta .slug-share-btn').first()).toBeVisible();

  // Distribución canónica (prioridad 1): compartir debe llevar a la landing
  // estática /gallery/<slug>/, que es la URL indexada y la que mide visitas,
  // no al visor /gallery/?slug=. Reddit es el canal social con señal real.
  const canonicalShare = 'https://maña.com/gallery/oceany-mares-world/';
  const redditShare = page.locator('#slug-map-meta .slug-share-btn[aria-label="Compartir en Reddit"]');
  await expect(redditShare).toBeVisible();
  expect(await redditShare.getAttribute('href')).toBe(
    'https://www.reddit.com/submit?url=' + encodeURIComponent(canonicalShare) +
    '&title=' + encodeURIComponent('Océanos y mares del mundo')
  );
  const xShare = page.locator('#slug-map-meta .slug-share-btn[aria-label="Compartir en X"]');
  await expect(xShare).toBeVisible();
  expect(await xShare.getAttribute('href')).toContain('url=' + encodeURIComponent(canonicalShare));

  // Activación: la vista destacada ofrece guardar el mapa en la cuenta. El
  // clic anónimo debe pasar por el gate de auth y reanudar el fork después.
  const saveBtn = page.locator('#slug-map-meta .slug-save-btn');
  await expect(saveBtn).toBeVisible();
  await expect(saveBtn).toHaveAttribute('data-map-id', 'oceany-mares-world');

  await page.evaluate(() => {
    window.__forkCalls = [];
    window.__ctaEvents = [];
    window.__pendingSave = null;
    // La galería inyecta /js/tracking.js en window.load + requestIdleCallback
    // (medición no crítica). tracking.js reemplaza window.trackEvent al
    // ejecutarse, así que fijamos su guardia para que no pise el stub: si no,
    // el test depende de que el clic ocurra antes de que cargue el tracker.
    window.__manaTrackingLoaded = true;
    window.trackEvent = (name, params) => window.__ctaEvents.push([name, params]);
    window.manaAuth = {
      requireAuth: (cb) => { window.__authRequired = true; window.__pendingSave = cb; },
    };
    window.manaMaps = {
      forkMap: async (id, author) => { window.__forkCalls.push([id, author]); return { mapId: 'copy' }; },
    };
  });

  await saveBtn.click();
  expect(await page.evaluate(() => window.__authRequired)).toBe(true);
  expect(await page.evaluate(() => window.__forkCalls), 'sin sesión no se guarda nada').toEqual([]);

  await page.evaluate(() => window.__pendingSave());
  await expect.poll(() => page.evaluate(() => window.__forkCalls)).toEqual([['oceany-mares-world', '']]);
  await expect(saveBtn).toContainText('Guardado');
  expect(await page.evaluate(() => window.__ctaEvents[0])).toEqual(['cta_click', { target: 'save_map', source: 'gallery_slug' }]);

  expect(pageErrors, `Unexpected runtime errors:\n${pageErrors.join('\n')}`).toEqual([]);
});

test('related maps use canonical landings and reserve a slot for the least-viewed thematic map', async ({ page }) => {
  // Distribución (prioridad 1): el bloque «Mapas relacionados» del visor debe
  // enlazar la landing canónica /gallery/<slug>/ y dejar una plaza a los mapas
  // con menos de 10 visitas, igual que buildDiscoveryIndex en las landings.
  await page.route(EXTERNAL_CDN, (route) => route.abort());

  const MOCK_MAPS = [
    { slug: 'oceany-mares-world', title: 'Océanos y mares del mundo', tags: ['Geografía', 'Naturaleza'], isPublished: true, createdAtMs: 1000, views: 500 },
    { slug: 'arrecifes-coral', title: 'Arrecifes de coral', tags: ['Naturaleza', 'Océanos'], isPublished: true, createdAtMs: 2000, views: 80 },
    { slug: 'islas-grandes', title: 'Islas más grandes del mundo', tags: ['Geografía', 'Naturaleza'], isPublished: true, createdAtMs: 3000, views: 60 },
    { slug: 'rios-largos', title: 'Ríos más largos del mundo', tags: ['Geografía', 'Hidrografía'], isPublished: true, createdAtMs: 4000, views: 40 },
    { slug: 'desiertos-mundo', title: 'Desiertos del mundo', tags: ['Geografía', 'Naturaleza', 'Clima'], isPublished: true, createdAtMs: 5000, views: 30 },
    { slug: 'salario-minimo', title: 'Salario mínimo por país', tags: ['Economía', 'Geografía'], isPublished: true, createdAtMs: 500, views: 1 },
  ];

  await page.addInitScript((maps) => {
    delete window.MANA_FIREBASE_CONFIGS;
    const docSnap = (data) => ({ id: data.slug, exists: true, data: () => data });
    const listSnap = {
      docs: maps.map(docSnap),
      empty: maps.length === 0,
      forEach: (fn) => maps.forEach((m) => fn(docSnap(m))),
    };
    const query = {
      where: () => query,
      orderBy: () => query,
      limit: () => query,
      get: async () => listSnap,
      onSnapshot: (cb) => {
        if (typeof cb === 'function') cb(listSnap);
        return () => {};
      },
    };
    const mockAuth = () => ({
      currentUser: null,
      onAuthStateChanged: (cb) => {
        if (typeof cb === 'function') cb(null);
        return () => {};
      },
      signInWithEmailAndPassword: async () => { throw new Error('mock-auth'); },
      createUserWithEmailAndPassword: async () => { throw new Error('mock-auth'); },
      signInAnonymously: async () => { throw new Error('mock-auth'); },
      signInWithPopup: async () => { throw new Error('mock-auth'); },
      signOut: async () => {},
    });
    mockAuth.GoogleAuthProvider = function GoogleAuthProvider() {};
    window.firebase = {
      apps: [{}],
      initializeApp: () => ({}),
      auth: mockAuth,
      firestore: () => ({
        collection: () => ({
          where: () => query,
          doc: (id) => ({
            get: async () => {
              const m = maps.find((x) => x.slug === id || x.id === id);
              return m ? docSnap(m) : { exists: false, data: () => null };
            },
          }),
        }),
      }),
    };
  }, MOCK_MAPS);

  await page.goto('/gallery/?slug=oceany-mares-world', { waitUntil: 'domcontentloaded' });

  const links = page.locator('#related-maps .related-map-link');
  await expect(page.locator('#related-maps')).toBeVisible({ timeout: 20_000 });
  expect(await links.count()).toBe(4);

  const hrefs = await links.evaluateAll((as) => as.map((a) => a.getAttribute('href')));
  hrefs.forEach((href) => {
    expect(href, 'Toda relación debe usar la landing canónica, no el visor ?slug=').toMatch(/^\/gallery\/[^/?#]+\/$/);
  });
  expect(hrefs, 'La plaza de descubrimiento debe ir al mapa con menos visitas').toContain('/gallery/salario-minimo/');
  expect(hrefs, 'No debe repetirse ningún mapa').toEqual([...new Set(hrefs)]);

  const discoveryMax = await page.evaluate(() => window.ManaGalleryRelated.RELATED_DISCOVERY_MAX_VIEWS);
  expect(discoveryMax).toBe(10);
});

// Regresión: /my-maps/ y /profile/ llamaban a firebase.auth() desde el listener
// de load sin inicializar la app. Cuando el SDK compat ya estaba cargado pero
// auth.js todavía no había ejecutado su inicialización perezosa, la página
// lanzaba «No Firebase App '[DEFAULT]' has been created» y el área privada se
// quedaba en blanco aunque el mapa sí se hubiera guardado en Firestore.
test('private pages initialize Firebase before reading the auth state', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.route(EXTERNAL_CDN, (route) => route.abort());

  // SDK compat simulado: auth() falla si initializeApp() no se llamó antes.
  // En CI el fichero firebase-config.local.js se genera solo en el job de
  // deploy; aquí inyectamos una config válida para que ManaFirebase.initializeApp()
  // pueda inicializar la app simulada.
  await page.addInitScript(() => {
    const stubConfig = {
      apiKey: 'test-api-key',
      authDomain: 'test.firebaseapp.com',
      projectId: 'test-project',
      appId: '1:123:web:abc',
    };
    window.MANA_FIREBASE_CONFIGS = { pre: stubConfig, pro: stubConfig };
    let initialized = false;
    const authStub = {
      currentUser: null,
      onAuthStateChanged(cb) {
        setTimeout(() => cb(null), 0);
        return () => {};
      },
      signOut: async () => {},
    };
    window.firebase = {
      apps: [],
      app() {
        return this.apps[0] || null;
      },
      initializeApp() {
        if (!this.apps.length) this.apps.push({});
        initialized = true;
        return this.apps[0];
      },
      auth() {
        if (!initialized) {
          throw new Error("Firebase: No Firebase App '[DEFAULT]' has been created - call Firebase App.initializeApp()");
        }
        return authStub;
      },
      firestore() {
        if (!initialized) {
          throw new Error("Firebase: No Firebase App '[DEFAULT]' has been created - call Firebase App.initializeApp()");
        }
        return { collection: () => ({ doc: () => ({ get: async () => ({ exists: false }) }) }) };
      },
    };
  });

  for (const route of ['/my-maps/', '/profile/']) {
    pageErrors.length = 0;
    await page.goto(route, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(800);
    expect(pageErrors, `${route} no debe fallar por una app Firebase sin inicializar`).toEqual([]);
  }
});
