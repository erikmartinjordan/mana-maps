const { test, expect } = require('@playwright/test');
const fs = require('fs');

// Regresión de «PDF en la vista pública y en compartir» (BACKLOG): un
// visitante sin cuenta ni editor descarga el PDF de un mapa publicado desde
// /gallery/?slug=… (botón del CTA, menú contextual y modal «Compartir»), con
// las mismas plantillas y el GeoJSON de Firestore. Sin Firestore real.

const EXTERNAL_CDN = /^https?:\/\/(unpkg\.com|www\.gstatic\.com|fonts\.googleapis\.com|fonts\.gstatic\.com|firestore\.googleapis\.com|www\.googleapis\.com)/;

const GEO = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: {
        _manaName: 'Europa',
        _manaColor: '#7fb3d5',
        Superficie: 42,
        Dato: 'Zona de prueba',
        _manaGroupName: 'Regiones',
        _manaGroupId: 'regiones',
        _manaLabelStyle: { enabled: true, field: '_manaName', haloWidth: 2 },
      },
      geometry: { type: 'Polygon', coordinates: [[[-10, 36], [30, 36], [30, 58], [-10, 58], [-10, 36]]] },
    },
    {
      type: 'Feature',
      properties: { _manaName: 'África', _manaColor: '#f0a868', Superficie: 31, Dato: 'Zona de prueba', _manaGroupName: 'Regiones', _manaGroupId: 'regiones' },
      geometry: { type: 'Polygon', coordinates: [[[-15, -30], [40, -30], [40, 30], [-15, 30], [-15, -30]]] },
    },
    {
      type: 'Feature',
      properties: { _manaName: 'Asia', _manaColor: '#c98474', Superficie: 27, Dato: 'Zona de prueba', _manaGroupName: 'Regiones', _manaGroupId: 'regiones' },
      geometry: { type: 'Polygon', coordinates: [[[45, -5], [140, -5], [140, 55], [45, 55], [45, -5]]] },
    },
  ],
};

const MAPS = [
  {
    slug: 'mapa-publico',
    title: 'Mapa público de prueba',
    description: 'Descripción publicada del mapa.',
    isPublished: true,
    shareMode: 'view',
    createdAtMs: 1000,
    featureCount: 3,
    lang: 'es',
    legendKey: 'Superficie',
    legendTitle: 'Superficie',
    legendFormat: 'number',
    dataSource: 'Fuente oficial de prueba',
    dataDate: '2026',
    geojsonText: JSON.stringify(GEO),
  },
  {
    slug: 'mapa-tarjeta',
    title: 'Mapa de tarjeta',
    isPublished: true,
    shareMode: 'view',
    createdAtMs: 2000,
    featureCount: 3,
    lang: 'es',
    legendKey: 'Superficie',
    legendTitle: 'Superficie',
    legendFormat: 'number',
    dataSource: 'Fuente oficial de prueba',
    dataDate: '2026',
    geojsonText: JSON.stringify(GEO),
  },
];

async function bootGallery(page, url) {
  await page.route(EXTERNAL_CDN, (route) => route.abort());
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
  }, MAPS);
  await page.goto(url, { waitUntil: 'domcontentloaded' });
}

async function downloadPdf(page) {
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#pdfx-download').click();
  const download = await downloadPromise;
  const name = download.suggestedFilename();
  const filePath = await download.path();
  const buf = fs.readFileSync(filePath);
  return { name, size: buf.length, head: buf.subarray(0, 5).toString('latin1'), buf };
}

test('visitor downloads a PDF from the public map view without the editor', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));
  await bootGallery(page, '/gallery/?slug=mapa-publico');

  const pdfBtn = page.locator('#slug-map-meta .slug-share-btn[aria-label="Descargar PDF del mapa"]');
  await expect(pdfBtn).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('#slug-map-meta .slug-share-btn', { hasText: 'Imagen' })).toBeVisible();

  // El menú contextual del mapa destacado también ofrece el PDF (ICON_PDF).
  await page.evaluate(() => {
    const target = document.getElementById('slug-map');
    target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 120, clientY: 160 }));
  });
  const ctxPdf = page.locator('.mana-ctx button', { hasText: 'Descargar PDF' });
  await expect(ctxPdf).toBeVisible();
  await ctxPdf.click();

  await expect(page.locator('#pdfx-modal')).toBeVisible();
  await expect(page.locator('#pdfx-preview img')).toHaveCount(1, { timeout: 15_000 });

  // Mismas plantillas que en el editor y metadatos del documento publicado.
  await expect(page.locator('#pdfx-modal .pdfx-card')).toHaveCount(7);
  await page.locator('#pdfx-meta-wrap summary').click();
  await expect(page.locator('#pdfx-meta-title')).toHaveValue('Mapa público de prueba');
  await expect(page.locator('#pdfx-meta-source')).toHaveValue('Fuente oficial de prueba');

  // Se puede cambiar de plantilla/encuadre como en el editor.
  await page.locator('#pdfx-modal .pdfx-card[data-id="atlas"]').click();
  await expect(page.locator('#pdfx-modal .pdfx-card[data-id="atlas"]')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('#pdfx-area-view')).toBeHidden();
  await expect(page.locator('#pdfx-frame-hint')).toContainText('todo el mapa publicado');

  const pdf = await downloadPdf(page);
  expect(pdf.name).toMatch(/-mana-maps\.pdf$/);
  expect(pdf.head).toBe('%PDF-');
  expect(pdf.size).toBeGreaterThan(10_000);
  expect(pageErrors, `Unexpected runtime errors:\n${pageErrors.join('\n')}`).toEqual([]);
});

test('share modal offers the PDF for a gallery card without waiting for the image', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));
  await bootGallery(page, '/gallery/');

  const shareBtn = page.locator('.card .card-share-btn[data-map-id="mapa-tarjeta"]');
  await expect(shareBtn).toHaveCount(1, { timeout: 20_000 });
  await shareBtn.click({ force: true });

  const modal = page.locator('#mana-share-img');
  await expect(modal).toHaveClass(/open/);
  await expect(modal.locator('[data-a="pdf"]')).toContainText('Descargar PDF');

  // El PDF no depende de que la tarjeta PNG haya terminado de generarse.
  await modal.locator('[data-a="pdf"]').click();
  await expect(modal).not.toHaveClass(/open/);
  await expect(page.locator('#pdfx-modal')).toBeVisible();
  await expect(page.locator('#pdfx-preview img')).toHaveCount(1, { timeout: 15_000 });

  await page.locator('#pdfx-meta-wrap summary').click();
  await expect(page.locator('#pdfx-meta-title')).toHaveValue('Mapa de tarjeta');

  const pdf = await downloadPdf(page);
  expect(pdf.name).toMatch(/-mana-maps\.pdf$/);
  expect(pdf.name).toContain('mapa-de-tarjeta');
  expect(pdf.head).toBe('%PDF-');
  expect(pdf.size).toBeGreaterThan(10_000);
  expect(pageErrors, `Unexpected runtime errors:\n${pageErrors.join('\n')}`).toEqual([]);
});
