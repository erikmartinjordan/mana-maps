const { test, expect } = require('@playwright/test');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { buildRelatedIndex, buildDiscoveryIndex } = require('../../scripts/lib/related-maps');
const {
  auditSeoMetadata,
  parseCollectionLd,
  parseSitemapGallerySlugs,
  parseSitemapGalleryEntries,
  auditLandingCoverage,
  auditInternalLinkCoverage,
  auditNewsLandingLinks,
  extractPrimaryMapSlug,
  extractViewerMapSlugs,
  extractFooterLinks,
  hasUseCaseBlock,
  parseLandingMetadata,
  auditLandingMetadata,
  auditMetadataHygiene,
  auditLegendCoherence,
  auditSemanticPalette,
  auditEncodingIntegrity,
  auditLocalDrift,
  LEGEND_COVERAGE_MIN,
  MARKER_IDS,
  countReplacementChars,
  auditToponymLanguage,
  legendNumericCandidates,
  isLegendNumericLike,
  normalizeDataDate,
  isValidIsoDataDate,
  isValidDescription,
  shortenDescription,
  DESCRIPTION_MIN_LEN,
  DESCRIPTION_MAX_LEN,
  isAreaEntityName,
} = require('../../scripts/tools/audit-gallery-quality');
const {
  buildFactsSection,
  buildFaqSection,
  buildFallbackFaqSection,
  buildLevelStats,
  lowercaseIndicatorStart,
} = require('../../scripts/lib/map-landing-facts');
const {
  buildNewsMapIndex,
  newsLinksBlock,
  extractArticleTitle,
  extractEmbeddedMapSlug,
  extractPublishedTime,
  readNewsArticles,
} = require('../../scripts/lib/news-map-links');
const { toSpanishCountryName, findEnglishToponyms } = require('../../scripts/lib/country-names-en-es');
// Regresión del check 10 de scripts/tools/audit-gallery-quality.js: el JSON-LD
// CollectionPage de /gallery/ y sitemap.xml son ficheros estáticos que deben
// seguir sincronizados con los mapas publicados en Firestore.
const repoRoot = path.resolve(__dirname, '..', '..');
const siteRoot = path.join(repoRoot, 'site');
const galleryHtml = fs.readFileSync(path.join(siteRoot, 'gallery', 'index.html'), 'utf8');
const sitemapXml = fs.readFileSync(path.join(siteRoot, 'sitemap.xml'), 'utf8');

test('gallery CollectionPage and sitemap stay internally consistent', () => {
  const collection = parseCollectionLd(galleryHtml);
  expect(collection.found, collection.error || '').toBe(true);
  expect(collection.numberOfItems).toBe(collection.itemCount);
  expect(collection.invalidItems).toBe(0);
  expect(collection.queryUrls).toBe(0);
  expect(collection.duplicates).toEqual([]);
  expect(collection.positionsOk).toBe(true);

  const sitemapSlugs = parseSitemapGallerySlugs(sitemapXml);
  expect(sitemapSlugs.length).toBeGreaterThan(0);

  // Sin acceso a Firestore en los tests, se usa la propia CollectionPage como
  // fuente publicada: ambos ficheros deben coincidir exactamente.
  const result = auditSeoMetadata(collection.slugs, { galleryHtml, sitemapXml });
  expect(result.issues).toEqual([]);
});

test('SEO drift check reports missing and extra published maps', () => {
  const published = parseCollectionLd(galleryHtml).slugs;

  const withNewMap = auditSeoMetadata([...published, 'nuevo-mapa'], { galleryHtml, sitemapXml });
  const addedIssues = withNewMap.issues.join('\n');
  expect(addedIssues).toContain('JSON-LD CollectionPage: faltan 1 publicados (nuevo-mapa)');
  expect(addedIssues).toContain('sitemap.xml: faltan 1 publicados (nuevo-mapa)');

  const withoutOne = auditSeoMetadata(published.slice(1), { galleryHtml, sitemapXml });
  const removedIssues = withoutOne.issues.join('\n');
  expect(removedIssues).toContain(`sobran 1 no publicados o inexistentes (${published[0]})`);
});

// Regresión del check 10: cada landing del sitemap debe declarar un <lastmod>
// ISO igual al dateModified del Dataset de su propia ficha, para que Google y
// Bing sepan cuándo recrawlear las landings con menos visitas.
test('sitemap declares an ISO lastmod per map landing matching its Dataset', () => {
  const entries = parseSitemapGalleryEntries(sitemapXml);
  const published = parseCollectionLd(galleryHtml).slugs;
  expect(entries.length).toBe(published.length);

  for (const entry of entries) {
    expect(entry.lastmod, `${entry.slug} sin <lastmod>`).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const landing = fs.readFileSync(path.join(siteRoot, 'gallery', entry.slug, 'index.html'), 'utf8');
    const dataset = [...landing.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)]
      .map((m) => {
        try { return JSON.parse(m[1]); } catch (_) { return null; }
      })
      .find((json) => json && json['@type'] === 'Dataset');
    expect(dataset, `${entry.slug} sin Dataset JSON-LD`).toBeTruthy();
    expect(entry.lastmod).toBe(dataset.dateModified);
  }
});

test('SEO drift check fails on missing, stale or invalid sitemap lastmod', () => {
  const published = parseCollectionLd(galleryHtml).slugs;
  const dates = Object.fromEntries(
    published.map((slug, i) => [slug, `2026-11-${String((i % 28) + 1).padStart(2, '0')}`])
  );
  const buildSitemap = (lastmodBySlug) => '<urlset>' + published
    .map((slug) => {
      const lastmod = lastmodBySlug[slug];
      return `<url><loc>https://maña.com/gallery/${slug}/</loc>` +
        (lastmod ? `<lastmod>${lastmod}</lastmod>` : '') +
        '<changefreq>weekly</changefreq><priority>0.6</priority></url>';
    })
    .join('') + '</urlset>';

  const ok = auditSeoMetadata(published, {
    galleryHtml,
    sitemapXml: buildSitemap(dates),
    lastmodBySlug: dates,
  });
  expect(ok.issues).toEqual([]);

  const missing = { ...dates };
  delete missing[published[0]];
  const missingIssues = auditSeoMetadata(published, {
    galleryHtml,
    sitemapXml: buildSitemap(missing),
    lastmodBySlug: dates,
  }).issues.join('\n');
  expect(missingIssues).toContain(`sin <lastmod> (${published[0]})`);

  const stale = { ...dates, [published[1]]: '2020-01-01' };
  const staleIssues = auditSeoMetadata(published, {
    galleryHtml,
    sitemapXml: buildSitemap(stale),
    lastmodBySlug: dates,
  }).issues.join('\n');
  expect(staleIssues).toContain(`<lastmod> desactualizado en 1 entrada(s): ${published[1]}`);

  const invalid = { ...dates, [published[2]]: '2026-13-40' };
  const invalidIssues = auditSeoMetadata(published, {
    galleryHtml,
    sitemapXml: buildSitemap(invalid),
    lastmodBySlug: dates,
  }).issues.join('\n');
  expect(invalidIssues).toContain('<lastmod> no ISO 8601 en 1 entrada(s)');
});

test('SEO drift check detects numberOfItems mismatches and accepts ?slug sitemap URLs', () => {
  const published = parseCollectionLd(galleryHtml).slugs;

  const driftHtml = galleryHtml.replace(/"numberOfItems":\s*\d+/, '"numberOfItems": 0');
  const drift = auditSeoMetadata(published, { galleryHtml: driftHtml, sitemapXml });
  expect(drift.issues.join('\n')).toContain('numberOfItems=0');

  const querySitemap = '<urlset>' + published
    .map(slug => `<url><loc>https://maña.com/gallery/?slug=${slug}</loc></url>`)
    .join('') + '</urlset>';
  const queryResult = auditSeoMetadata(published, { galleryHtml, sitemapXml: querySitemap });
  expect(queryResult.issues).toEqual([]);
});

// Regresión: el catálogo estructurado debe apuntar a la landing canónica
// /gallery/<slug>/ (donde vive el canonical, la OG y la medición de visitas),
// no a la URL del visor /gallery/?slug=.
test('CollectionPage must link map landings instead of viewer query URLs', () => {
  const published = parseCollectionLd(galleryHtml).slugs;
  const firstSlug = published[0];
  const withViewerUrl = galleryHtml.replace(
    `"url": "https://maña.com/gallery/${firstSlug}/"`,
    `"url": "https://maña.com/gallery/?slug=${firstSlug}"`
  );
  expect(withViewerUrl).not.toBe(galleryHtml);

  const result = auditSeoMetadata(published, { galleryHtml: withViewerUrl, sitemapXml });
  expect(result.issues.join('\n')).toContain('usan la URL del visor (?slug=) en vez de la landing canónica');
});

// Regresión del check 11: todo mapa publicado debe tener su landing estática
// (gallery/<slug>/index.html con el slug dentro) y su OG card
// (og-cards/<slug>.png no vacía).
test('landing and OG card coverage is complete for every published map', () => {
  const published = parseCollectionLd(galleryHtml).slugs;
  const result = auditLandingCoverage(published);
  expect(result.issues).toEqual([]);
  expect(result.missingLandings).toEqual([]);
  expect(result.landingsWithoutSlug).toEqual([]);
  expect(result.missingOgCards).toEqual([]);
  expect(result.orphanLandings).toEqual([]);
  expect(result.orphanOgCards).toEqual([]);
});

test('landing coverage check reports missing landings, OG cards, absent slugs and orphans', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mana-landing-coverage-'));
  const galleryDir = path.join(tmp, 'gallery');
  const ogDir = path.join(tmp, 'og-cards');
  fs.mkdirSync(galleryDir, { recursive: true });
  fs.mkdirSync(ogDir, { recursive: true });

  // 'ok-map': landing correcta + OG card con contenido.
  fs.mkdirSync(path.join(galleryDir, 'ok-map'));
  fs.writeFileSync(path.join(galleryDir, 'ok-map', 'index.html'), '<link rel="canonical" href="https://maña.com/gallery/ok-map/">');
  fs.writeFileSync(path.join(ogDir, 'ok-map.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));

  // 'sin-landing': no tiene directorio.
  fs.writeFileSync(path.join(ogDir, 'sin-landing.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));

  // 'sin-slug': landing que no menciona su slug.
  fs.mkdirSync(path.join(galleryDir, 'sin-slug'));
  fs.writeFileSync(path.join(galleryDir, 'sin-slug', 'index.html'), '<title>otra cosa</title>');
  fs.writeFileSync(path.join(ogDir, 'sin-slug.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));

  // 'sin-og': no tiene OG card.
  fs.mkdirSync(path.join(galleryDir, 'sin-og'));
  fs.writeFileSync(path.join(galleryDir, 'sin-og', 'index.html'), '<link rel="canonical" href="https://maña.com/gallery/sin-og/">');

  // 'og-vacia': OG card de 0 bytes, cuenta como faltante.
  fs.mkdirSync(path.join(galleryDir, 'og-vacia'));
  fs.writeFileSync(path.join(galleryDir, 'og-vacia', 'index.html'), '/gallery/og-vacia/');
  fs.writeFileSync(path.join(ogDir, 'og-vacia.png'), '');

  // 'landing-vacia': landing de 0 bytes, tampoco contiene su slug.
  fs.mkdirSync(path.join(galleryDir, 'landing-vacia'));
  fs.writeFileSync(path.join(galleryDir, 'landing-vacia', 'index.html'), '');
  fs.writeFileSync(path.join(ogDir, 'landing-vacia.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));

  // 'huerfana': ya no está publicada pero conserva landing y OG card.
  fs.mkdirSync(path.join(galleryDir, 'huerfana'));
  fs.writeFileSync(path.join(galleryDir, 'huerfana', 'index.html'), '/gallery/huerfana/');
  fs.writeFileSync(path.join(ogDir, 'huerfana.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  // Los ficheros que no son PNG (p. ej. _render.log) no cuentan como OG card.
  fs.writeFileSync(path.join(ogDir, '_render.log'), 'log');

  const slugs = ['ok-map', 'sin-landing', 'sin-slug', 'sin-og', 'og-vacia', 'landing-vacia'];
  const result = auditLandingCoverage(slugs, { galleryDir, ogCardsDir: ogDir });

  expect(result.missingLandings).toEqual(['sin-landing']);
  expect(result.landingsWithoutSlug).toEqual(['landing-vacia', 'sin-slug']);
  expect(result.missingOgCards).toEqual(['og-vacia', 'sin-og']);
  expect(result.orphanLandings).toEqual(['huerfana']);
  expect(result.orphanOgCards).toEqual(['huerfana']);
  const issues = result.issues.join('\n');
  expect(issues).toContain('faltan 1 landings gallery/<slug>/index.html (sin-landing)');
  expect(issues).toContain('2 landings no contienen su slug (landing-vacia, sin-slug)');
  expect(issues).toContain('faltan 2 OG cards og-cards/<slug>.png (og-vacia, sin-og)');
  expect(issues).toContain('sobran 1 landings de mapas no publicados (huerfana)');
  expect(issues).toContain('sobran 1 OG cards de mapas no publicados (huerfana)');

  fs.rmSync(tmp, { recursive: true, force: true });
});

// Regresión del check 15: las landings estáticas deben enlazarse entre sí para
// que ningún mapa publicado quede sin enlaces internos entrantes (prioridad de
// distribución de noviembre: mapas con cero visitas).
test('every published map receives internal links from another static landing', () => {
  const published = parseCollectionLd(galleryHtml).slugs;
  const result = auditInternalLinkCoverage(published);
  expect(result.issues).toEqual([]);
  expect(result.orphans).toEqual([]);
  for (const slug of published) {
    expect(result.details[slug].length, `${slug} sin enlaces entrantes`).toBeGreaterThan(0);
  }
});

test('zero-view and barely-seen maps stay discoverable with the generation views', () => {
  // Prioridad de distribución de noviembre: un mapa sin visitas solo sale del
  // círculo si lo enlazan landings que de verdad reciben sesiones, y uno apenas
  // visto (≤2 visitas) necesita dos hosts con tráfico mínimo. El reparto de
  // «Descubre también» depende de `views` en Firestore, que sube a diario: el
  // 16-11 largest-observatories-world estaba a cero y el 18-11 ya sumaba una
  // visita. Por eso el generador versiona el corte exacto con el que construyó
  // las landings (data/sources/landing-views.json) y la comprobación usa ese
  // mismo corte en lugar de un fixture a mano que envejece.
  const snapshotPath = path.join(repoRoot, 'data', 'sources', 'landing-views.json');
  const snapshot = JSON.parse(fs.readFileSync(snapshotPath, 'utf8'));
  expect(snapshot.source).toBe('Firestore maps.views');
  expect(snapshot.views && typeof snapshot.views).toBe('object');

  const published = parseCollectionLd(galleryHtml).slugs;
  const viewsBySlug = Object.fromEntries(
    published.map((slug) => [slug, Number(snapshot.views[slug]) || 0])
  );

  const result = auditInternalLinkCoverage(published, {
    viewsBySlug,
    minHostViews: 10,
    zeroViewMinHostViews: 30,
    minTrafficHosts: 2,
    lowViewMax: 2,
    lowViewMinTrafficHosts: 2,
  });
  expect(result.issues).toEqual([]);
  expect(result.undiscovered).toEqual([]);
  expect(result.lowViewUndiscovered).toEqual([]);
  expect(result.zeroViewMinHostViews).toBe(30);
  expect(result.lowViewMinTrafficHosts).toBe(2);

  // Cada mapa de pocas visitas que el corte marca como casi invisible debe
  // llegar desde al menos dos landings con ≥10 visitas (los cero desde ≥30).
  for (const slug of [...result.zeroView, ...result.lowView]) {
    const requiredHostViews = result.zeroView.includes(slug) ? 30 : 10;
    const hosts = result.details[slug].filter((source) => Number(viewsBySlug[source]) >= requiredHostViews);
    expect(hosts.length, `${slug} sin hosts suficientes`).toBeGreaterThanOrEqual(2);
  }
});

test('discovery links to low-view maps are rendered before FAQ and related blocks', () => {
  // El bloque «Descubre también» deja de estar al final de la landing: se pinta
  // después de «Datos clave» para que el mapa poco visto gane visibilidad
  // frente al resto de enlaces internos. Se comprueba en todas las landings
  // que lo tengan: el reparto depende de las visitas reales de Firestore.
  const galleryDir = path.join(siteRoot, 'gallery');
  const marker = '<section class="related related--discovery">';
  let checked = 0;
  for (const slug of fs.readdirSync(galleryDir)) {
    const file = path.join(galleryDir, slug, 'index.html');
    let host;
    try { host = fs.readFileSync(file, 'utf8'); } catch (e) { continue; }
    const discovery = host.indexOf(marker);
    if (discovery === -1) continue;
    checked++;
    for (const sectionMarker of [
      '<section class="faq"',
      '<section class="related related--news"',
      '<section class="related">',
    ]) {
      const at = host.indexOf(sectionMarker);
      if (at === -1) continue;
      expect(discovery, `${slug}: ${sectionMarker} debe ir después de «Descubre también»`).toBeLessThan(at);
    }
  }
  expect(checked, 'ninguna landing incluye el bloque «Descubre también»').toBeGreaterThan(0);
});

test('internal link coverage ignores self links and reports orphan landings', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mana-internal-links-'));
  const galleryDir = path.join(tmp, 'gallery');
  const writeLanding = (slug, links) => {
    fs.mkdirSync(path.join(galleryDir, slug), { recursive: true });
    const anchors = links.map(l => `<li><a href="/gallery/${l}/">${l}</a></li>`).join('');
    fs.writeFileSync(path.join(galleryDir, slug, 'index.html'), `<section class="related"><ul>${anchors}</ul></section>`);
  };

  writeLanding('a', ['b']);
  writeLanding('b', ['a', 'b', 'c']);
  writeLanding('c', ['c']);
  writeLanding('sin-fichero', []);

  const result = auditInternalLinkCoverage(['a', 'b', 'c', 'sin-fichero'], { galleryDir });
  expect(result.details.a).toEqual(['b']);
  expect(result.details.b).toEqual(['a']);
  expect(result.details.c).toEqual(['b']);
  expect(result.details['sin-fichero']).toEqual([]);
  expect(result.orphans).toEqual(['sin-fichero']);
  expect(result.issues.join('\n')).toContain('1 mapas sin enlaces entrantes desde otras landings (sin-fichero)');

  fs.rmSync(tmp, { recursive: true, force: true });
});

test('internal link coverage requires a traffic host for zero-view maps', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mana-zero-view-links-'));
  const galleryDir = path.join(tmp, 'gallery');
  const writeLanding = (slug, links) => {
    fs.mkdirSync(path.join(galleryDir, slug), { recursive: true });
    const anchors = links.map(l => `<li><a href="/gallery/${l}/">${l}</a></li>`).join('');
    fs.writeFileSync(path.join(galleryDir, slug, 'index.html'), `<section class="related"><ul>${anchors}</ul></section>`);
  };

  writeLanding('popular', ['cero-visible', 'minoritario']);
  writeLanding('minoritario', ['cero-invisible', 'popular']);
  writeLanding('cero-visible', []);
  writeLanding('cero-invisible', []);

  const slugList = ['popular', 'minoritario', 'cero-visible', 'cero-invisible'];
  const viewsBySlug = { popular: 40, minoritario: 2, 'cero-visible': 0, 'cero-invisible': 0 };
  const result = auditInternalLinkCoverage(slugList, { galleryDir, viewsBySlug, minHostViews: 10 });

  // Ambos mapas con cero visitas tienen un enlace entrante, pero solo uno
  // procede de una landing con tráfico suficiente.
  expect(result.orphans).toEqual([]);
  expect(result.zeroView).toEqual(['cero-invisible', 'cero-visible']);
  expect(result.undiscovered).toEqual(['cero-invisible']);
  expect(result.issues.join('\n')).toContain(
    '1 mapas con cero visitas sin enlace desde landings con ≥10 visitas ni desde la portada ni desde fuentes de descubrimiento (cero-invisible)'
  );

  // Sin datos de visitas el check mantiene el comportamiento anterior.
  const legacy = auditInternalLinkCoverage(slugList, { galleryDir });
  expect(legacy.issues).toEqual([]);
  expect(legacy.undiscovered).toEqual([]);

  // Con dos hosts exigidos, `cero-visible` (un solo enlace con tráfico) deja
  // de contar como descubierto: dos hosts evitan depender de un enlace único.
  const twoHosts = auditInternalLinkCoverage(slugList, {
    galleryDir,
    viewsBySlug,
    minHostViews: 10,
    minTrafficHosts: 2,
  });
  expect(twoHosts.undiscovered).toEqual(['cero-invisible', 'cero-visible']);
  expect(twoHosts.issues.join('\n')).toContain(
    '2 mapas con cero visitas sin enlaces desde al menos 2 landings con ≥10 visitas ni desde la portada ni desde fuentes de descubrimiento'
  );
  expect(twoHosts.minTrafficHosts).toBe(2);

  fs.rmSync(tmp, { recursive: true, force: true });
});

test('internal link coverage demands 30+ view hosts for zero-view maps', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mana-zero-strong-hosts-'));
  const galleryDir = path.join(tmp, 'gallery');
  const writeLanding = (slug, links) => {
    fs.mkdirSync(path.join(galleryDir, slug), { recursive: true });
    const anchors = links.map(l => `<li><a href="/gallery/${l}/">${l}</a></li>`).join('');
    fs.writeFileSync(path.join(galleryDir, slug, 'index.html'), `<section class="related"><ul>${anchors}</ul></section>`);
  };

  writeLanding('popular', ['medio', 'cero']);
  writeLanding('medio', ['popular', 'cero']);
  writeLanding('cero', ['popular']);

  const slugList = ['popular', 'medio', 'cero'];
  const viewsBySlug = { popular: 40, medio: 20, cero: 0 };

  // Con el umbral suave (≥10) los dos hosts rompen el círculo.
  const soft = auditInternalLinkCoverage(slugList, { galleryDir, viewsBySlug, minHostViews: 10, minTrafficHosts: 2 });
  expect(soft.issues).toEqual([]);

  // Endurecido: un host de 20 visitas no cuenta como tráfico real para un mapa
  // a cero; hacen falta dos landings con ≥30.
  const hardened = auditInternalLinkCoverage(slugList, {
    galleryDir,
    viewsBySlug,
    minHostViews: 10,
    zeroViewMinHostViews: 30,
    minTrafficHosts: 2,
  });
  expect(hardened.undiscovered).toEqual(['cero']);
  expect(hardened.zeroViewMinHostViews).toBe(30);
  expect(hardened.issues.join('\n')).toContain(
    'sin enlaces desde al menos 2 landings con ≥30 visitas'
  );

  fs.rmSync(tmp, { recursive: true, force: true });
});

test('internal link coverage also protects maps with a handful of views', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mana-low-view-links-'));
  const galleryDir = path.join(tmp, 'gallery');
  const writeLanding = (slug, links) => {
    fs.mkdirSync(path.join(galleryDir, slug), { recursive: true });
    const anchors = links.map(l => `<li><a href="/gallery/${l}/">${l}</a></li>`).join('');
    fs.writeFileSync(path.join(galleryDir, slug, 'index.html'), `<section class="related"><ul>${anchors}</ul></section>`);
  };

  // Los hosts también necesitan enlaces entrantes: el check 15 marca huérfana
  // cualquier landing sin enlaces, no solo las de pocas visitas.
  writeLanding('popular', ['apenas-dos', 'apenas-uno', 'tres-visible']);
  writeLanding('segundo', ['apenas-dos']);
  writeLanding('apenas-dos', ['popular']);
  writeLanding('apenas-uno', []);
  writeLanding('tres-visible', ['segundo']);

  const slugList = ['popular', 'segundo', 'apenas-dos', 'apenas-uno', 'tres-visible'];
  const viewsBySlug = { popular: 40, segundo: 30, 'apenas-dos': 1, 'apenas-uno': 2, 'tres-visible': 3 };

  // Solo `apenas-dos` llega desde dos landings con tráfico: `apenas-uno`, con
  // una sola visita, sigue siendo invisible aunque ya no esté a cero.
  const result = auditInternalLinkCoverage(slugList, {
    galleryDir,
    viewsBySlug,
    minHostViews: 10,
    lowViewMax: 2,
    lowViewMinTrafficHosts: 2,
  });
  expect(result.zeroView).toEqual([]);
  expect(result.lowView).toEqual(['apenas-dos', 'apenas-uno']);
  expect(result.lowViewUndiscovered).toEqual(['apenas-uno']);
  expect(result.issues.join('\n')).toContain(
    '1 mapas con ≤2 visitas sin enlaces desde al menos 2 landings con ≥10 visitas'
  );

  // Sin `lowViewMax` el check mantiene el comportamiento anterior y solo mira
  // los mapas con cero visitas.
  const legacy = auditInternalLinkCoverage(slugList, {
    galleryDir,
    viewsBySlug,
    minHostViews: 10,
    minTrafficHosts: 2,
  });
  expect(legacy.lowView).toEqual([]);
  expect(legacy.lowViewUndiscovered).toEqual([]);
  expect(legacy.issues).toEqual([]);

  fs.rmSync(tmp, { recursive: true, force: true });
});

test('internal link coverage accepts trusted discovery sources for zero-view maps', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mana-discovery-sources-'));
  const galleryDir = path.join(tmp, 'gallery');
  const writeLanding = (slug, links) => {
    fs.mkdirSync(path.join(galleryDir, slug), { recursive: true });
    const anchors = links.map(l => `<li><a href="/gallery/${l}/">${l}</a></li>`).join('');
    fs.writeFileSync(path.join(galleryDir, slug, 'index.html'), `<section class="related"><ul>${anchors}</ul></section>`);
  };

  writeLanding('popular', ['visible']);
  writeLanding('visible', ['popular']);
  writeLanding('oculto', []);

  const slugList = ['popular', 'visible', 'oculto'];
  const viewsBySlug = { popular: 40, visible: 1, oculto: 0 };
  const discoverySources = [{
    label: 'news-index',
    html: '<a href="/gallery/oculto/">oculto</a><a href="/gallery/no-publicado/">x</a>',
  }];

  const result = auditInternalLinkCoverage(slugList, { galleryDir, viewsBySlug, discoverySources });
  expect(result.orphans).toEqual([]);
  expect(result.undiscovered).toEqual([]);
  expect(result.details.oculto).toContain('news-index');
  expect(result.discoveredFrom.oculto).toEqual(['news-index']);
  expect(result.details['no-publicado']).toBeUndefined();

  fs.rmSync(tmp, { recursive: true, force: true });
});

test('home, gallery and News indexes do not render the Maps to discover block', () => {
  // El bloque «Mapas para descubrir» se retiró por decisión editorial. Se
  // mantiene una regresión para que no vuelva a colarse en las páginas de
  // entrada del sitio.
  const pages = [
    ['home', path.join(siteRoot, 'index.html')],
    ['gallery', path.join(siteRoot, 'gallery', 'index.html')],
    ['news', path.join(siteRoot, 'news', 'index.html')],
    ['en/news', path.join(siteRoot, 'en', 'news', 'index.html')],
  ];

  for (const [label, file] of pages) {
    const html = fs.readFileSync(file, 'utf8');
    expect(html, `${label} vuelve a incluir la sección de descubrimiento`)
      .not.toMatch(/Mapas para descubrir|Maps to discover|id=["']mapas-para-descubrir["']/i);
  }
});

test('News article footers keep only the CTA without related links or extra sections', () => {
  // El pie «Convierte tus datos en un mapa» debe contener solo el CTA. Varias
  // ejecuciones del blogger añadieron listas de mapas relacionados dentro o
  // junto al bloque; se bloquea para que no vuelva a ocurrir.
  const roots = [path.join(siteRoot, 'news'), path.join(siteRoot, 'en', 'news')];
  const articles = [];
  for (const root of roots) {
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const file = path.join(root, entry.name, 'index.html');
      if (fs.existsSync(file)) articles.push(file);
    }
  }

  expect(articles.length).toBeGreaterThan(0);
  for (const file of articles) {
    const html = fs.readFileSync(file, 'utf8');
    const rel = path.relative(siteRoot, file);
    expect(html, `${rel} incluye la lista footer-links`).not.toMatch(/footer-links/);

    const footer = html.match(/<section class="post-footer"[\s\S]*?<\/section>/i);
    expect(footer, `${rel} no tiene pie de artículo`).not.toBeNull();
    const footerInner = footer[0]
      .replace(/^<section\b[^>]*>/i, '')
      .replace(/<\/section>\s*$/i, '');
    expect(footerInner, `${rel} añade una lista o sección extra al pie`).not.toMatch(/<(ul|ol|nav|section|aside)\b/i);
  }
});

test('every News article links to the static landing of its embedded map', () => {
  // Regresión del check 16: el visor /map/?gallery= no es la landing
  // indexable; cada artículo de News (ES y EN) debe enlazar a /gallery/<slug>/.
  const published = parseCollectionLd(galleryHtml).slugs;
  const result = auditNewsLandingLinks(published);

  expect(result.issues).toEqual([]);
  expect(result.articles.length).toBeGreaterThan(0);
  expect(result.articles.some((article) => article.article.startsWith('en/'))).toBe(true);
  for (const article of result.articles) {
    expect(article.linked, `${article.article} → ${article.slug}`).toBe(true);
  }
});

test('News articles do not render the removed use-case block', () => {
  // El bloque «Caso de uso» se retiró de las piezas de News por decisión de
  // producto (ver AGENTS.md). Si alguien lo reintroduce, este test lo bloquea.
  const roots = [
    path.join(__dirname, '..', '..', 'site', 'news'),
    path.join(__dirname, '..', '..', 'site', 'en', 'news'),
  ];
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(full);
    return entry.name === 'index.html' ? [full] : [];
  });
  const articles = roots.flatMap(walk);
  expect(articles.length).toBeGreaterThan(0);
  const offenders = articles.filter((file) => {
    const html = fs.readFileSync(file, 'utf8');
    return /data-use-case|use-case-kicker|class="use-case"/.test(html);
  });
  expect(offenders, `Bloque «Caso de uso» reintroducido en: ${offenders.join(', ')}`).toEqual([]);
});

test('the News landing audit flags a reintroduced use-case block', () => {
  // Regresión sintética: cualquier artículo que vuelva a incluir el aside
  // retirado debe denunciarse aunque el resto de enlaces sea correcto.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mana-usecase-'));
  const newsDir = path.join(tmp, 'news');
  const articleDir = path.join(newsDir, 'con-bloque');
  fs.mkdirSync(articleDir, { recursive: true });
  fs.writeFileSync(
    path.join(articleDir, 'index.html'),
    '<h1>Titular</h1>' +
    '<iframe src="/map/?embed=1&gallery=publicado"></iframe>' +
    '<a href="/gallery/publicado/">Ficha</a>' +
    '<aside class="use-case" data-use-case><p>Texto de ejemplo suficientemente largo para el bloque retirado.</p><a href="/map/">Crea</a></aside>',
    'utf8'
  );

  expect(hasUseCaseBlock('<aside data-use-case>x</aside>')).toBe(true);
  expect(hasUseCaseBlock('<p>sin bloque</p>')).toBe(false);
  const result = auditNewsLandingLinks(['publicado'], { newsDir });
  expect(result.issues).toContain('con-bloque: incluye el bloque «Caso de uso» retirado por decisión de producto');

  fs.rmSync(tmp, { recursive: true, force: true });
});

test('News articles do not render the removed body map CTA', () => {
  // El CTA `.map-cta` del cuerpo de News se retiró por decisión de producto:
  // duplicaba el mapa embebido y el enlace a la ficha. Si vuelve, este test lo
  // bloquea en cualquier artículo ES o EN.
  const roots = [path.join(siteRoot, 'news'), path.join(siteRoot, 'en', 'news')];
  const articles = [];
  for (const root of roots) {
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const file = path.join(root, entry.name, 'index.html');
      if (fs.existsSync(file)) articles.push(file);
    }
  }
  expect(articles.length).toBeGreaterThan(0);
  const offenders = articles.filter((file) => /class="map-cta"/.test(fs.readFileSync(file, 'utf8')));
  expect(offenders, `CTA de mapa del cuerpo reintroducido en: ${offenders.join(', ')}`).toEqual([]);
});

test('every map landing links back to the News articles that embed it', () => {
  // El circuito internal linking es bidireccional: News → landing (check 16) y
  // landing → «En las noticias». Cada artículo embebido debe aparecer en la
  // landing de su mapa con la ruta pública que le corresponde (ES o EN).
  const published = parseCollectionLd(galleryHtml).slugs;
  const result = auditNewsLandingLinks(published);

  expect(result.issues).toEqual([]);
  expect(result.reverseLinks).toBe(result.articles.length);
  const bySlug = new Map();
  for (const article of result.articles) {
    const list = bySlug.get(article.slug) || [];
    list.push(article);
    bySlug.set(article.slug, list);
  }
  expect(bySlug.size).toBeGreaterThan(10);
  for (const [slug, articles] of bySlug) {
    const landing = fs.readFileSync(path.join(siteRoot, 'gallery', slug, 'index.html'), 'utf8');
    expect(landing, `${slug} sin bloque de noticias`).toContain('<h2>En las noticias</h2>');
    for (const article of articles) {
      const href = (article.lang === 'en' ? '/en/news/' : '/news/') + article.name + '/';
      expect(landing, `${slug} → ${href}`).toContain(`href="${href}"`);
    }
  }
});

test('news map index parses titles, dates, languages and renders the landing block', () => {
  const html = [
    '<meta property="article:published_time" content="2026-11-08T08:00:00+01:00">',
    '<h1>Los <em>precios</em> &amp; el empleo</h1>',
    '<iframe src="/map/?embed=1&amp;gallery=gini-index-world&amp;v=1"></iframe>',
  ].join('');
  const oldHtml = [
    '<meta property="article:published_time" content="2026-10-01T08:00:00+01:00">',
    '<h1>Titular antiguo</h1>',
    '<iframe src="/map/?embed=1&amp;gallery=gini-index-world"></iframe>',
  ].join('');

  expect(extractEmbeddedMapSlug(html)).toBe('gini-index-world');
  expect(extractEmbeddedMapSlug('<p>sin iframe</p>')).toBeNull();
  expect(extractArticleTitle(html)).toBe('Los precios & el empleo');
  expect(extractPublishedTime(html)).toBe('2026-11-08T07:00:00.000Z');

  const index = buildNewsMapIndex([
    { article: 'viejo', name: 'viejo', lang: 'es', href: '/news/viejo/', title: 'Viejo', date: '2026-10-01T07:00:00.000Z', slug: 'gini-index-world' },
    { article: 'nuevo', name: 'nuevo', lang: 'es', href: '/news/nuevo/', title: 'Nuevo & <raro>', date: '2026-11-08T07:00:00.000Z', slug: 'gini-index-world' },
    { article: 'sin-mapa', name: 'sin-mapa', lang: 'es', href: '/news/sin-mapa/', title: 'Sin mapa', date: '', slug: null },
  ]);
  expect([...index.keys()]).toEqual(['gini-index-world']);
  expect(index.get('gini-index-world').map((a) => a.name)).toEqual(['nuevo', 'viejo']);

  const block = newsLinksBlock(index.get('gini-index-world'), { title: 'En las noticias' });
  expect(block).toContain('<h2>En las noticias</h2>');
  expect(block).toContain('href="/news/nuevo/"');
  expect(block).toContain('Nuevo &amp; &lt;raro&gt;');
  expect(block).not.toContain('hreflang=');
  expect(newsLinksBlock([], { title: 'En las noticias' })).toBe('');

  const en = newsLinksBlock([{ article: 'en-test', name: 'en-test', lang: 'en', href: '/en/news/en-test/', title: 'English', date: '' }]);
  expect(en).toContain('href="/en/news/en-test/" lang="en"');
  expect(en).toContain('class="news-lang"');

  // Los artículos reales del repo alimentan el índice sin duplicar slugs.
  const real = readNewsArticles(siteRoot);
  expect(real.length).toBeGreaterThan(0);
  expect(real.some((a) => a.lang === 'en')).toBe(true);
  expect(real.every((a) => a.href.startsWith('/news/') || a.href.startsWith('/en/news/'))).toBe(true);
});

test('News landing link check reports missing links and unpublished maps', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mana-news-landings-'));
  const writeArticle = (name, html) => {
    fs.mkdirSync(path.join(tmp, name), { recursive: true });
    fs.writeFileSync(path.join(tmp, name, 'index.html'), html);
  };

  writeArticle('ok', '<iframe src="/map/?gallery=publicado&amp;embed=1"></iframe><a href="/gallery/publicado/">ficha</a>');
  writeArticle('sin-enlace', '<iframe src="/map/?gallery=publicado&amp;embed=1"></iframe>');
  writeArticle('no-publicado', '<iframe src="/map/?gallery=otro&embed=1"></iframe><a href="/gallery/otro/">ficha</a>');
  writeArticle('sin-mapa', '<p>Estado mensual sin mapa embebido</p>');
  writeArticle('footer-viewer', '<iframe src="/map/?gallery=publicado&amp;embed=1"></iframe><a href="/gallery/publicado/">ficha</a><ul class="footer-links"><li><a href="/map/?gallery=publicado">visor</a></li></ul>');
  writeArticle('footer-no-publicado', '<iframe src="/map/?gallery=publicado&amp;embed=1"></iframe><a href="/gallery/publicado/">ficha</a><ul class="footer-links"><li><a href="/gallery/otro/">otro</a></li></ul>');
  writeArticle('visor-sin-landing', '<iframe src="/map/?gallery=publicado&amp;embed=1"></iframe><a href="/gallery/publicado/">ficha</a><a href="/map/?gallery=secundario">otro visor</a>');

  expect(extractPrimaryMapSlug('<iframe src="/map/?gallery=publicado&amp;embed=1"></iframe>')).toBe('publicado');
  expect(extractPrimaryMapSlug('<p>Sin iframe</p>')).toBeNull();
  expect(extractViewerMapSlugs('<iframe src="/map/?gallery=publicado&amp;embed=1"></iframe><a href="https://maña.com/map/?gallery=secundario">x</a>'))
    .toEqual(['publicado', 'secundario']);
  expect(extractFooterLinks('<ul class="footer-links"><li><a href="/gallery/publicado/">x</a></li></ul>'))
    .toEqual(['/gallery/publicado/']);

  const result = auditNewsLandingLinks(['publicado', 'secundario'], { newsDir: tmp });
  expect(result.issues).toContain('sin-enlace: no enlaza a la landing del mapa /gallery/publicado/');
  expect(result.issues).toContain('no-publicado: el mapa embebido «otro» no está publicado en Firestore');
  expect(result.issues).toContain('footer-viewer: footer-links apunta al visor (/map/?gallery=publicado); usa /gallery/publicado/');
  expect(result.issues).toContain('footer-no-publicado: footer-links enlaza a la landing no publicada /gallery/otro/');
  expect(result.issues).toContain('visor-sin-landing: enlaza al visor de «secundario» sin enlazar su landing /gallery/secundario/');
  expect(result.details['sin-mapa']).toBeNull();
  expect(result.articles.map((a) => a.article)).toEqual(['footer-no-publicado', 'footer-viewer', 'no-publicado', 'ok', 'sin-enlace', 'visor-sin-landing']);

  fs.rmSync(tmp, { recursive: true, force: true });
});

test('News landing link check audits English articles and rejects non-landing footers', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mana-news-en-'));
  const enNews = path.join(tmp, 'en', 'news');
  const article = path.join(enNews, 'english-article');
  fs.mkdirSync(article, { recursive: true });
  fs.writeFileSync(
    path.join(article, 'index.html'),
    '<iframe src="/map/?gallery=publicado&amp;embed=1"></iframe>' +
    '<a href="/gallery/publicado/">ficha</a>' +
    '<ul class="footer-links">' +
    '<li><a href="/gallery/otro/">otro</a></li>' +
    '<li><a href="/news/otra/">news</a></li>' +
    '</ul>'
  );

  const result = auditNewsLandingLinks(['publicado'], { newsDir: enNews });
  expect(result.details['en/english-article'].slug).toBe('publicado');
  expect(result.issues).toContain(
    'en/english-article: footer-links enlaza a la landing no publicada /gallery/otro/'
  );
  expect(result.issues).toContain(
    'en/english-article: footer-links no apunta a una landing /gallery/<slug>/ (/news/otra/)'
  );

  fs.rmSync(tmp, { recursive: true, force: true });
});

test('News landing link check reports landings without the reverse News link', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mana-news-reverse-'));
  const newsDir = path.join(tmp, 'news');
  const landingDir = path.join(tmp, 'gallery');
  fs.mkdirSync(path.join(newsDir, 'noticia-es'), { recursive: true });
  fs.writeFileSync(
    path.join(newsDir, 'noticia-es', 'index.html'),
    '<h1>Noticia</h1><iframe src="/map/?gallery=publicado&amp;embed=1"></iframe><a href="/gallery/publicado/">ficha</a>'
  );
  fs.mkdirSync(path.join(landingDir, 'publicado'), { recursive: true });
  fs.writeFileSync(path.join(landingDir, 'publicado', 'index.html'), '<section class="related"><h2>Más mapas</h2></section>');

  const missing = auditNewsLandingLinks(['publicado'], { newsDir, landingDir });
  expect(missing.issues).toContain(
    'noticia-es: la landing /gallery/publicado/ no enlaza de vuelta el artículo /news/noticia-es/'
  );
  expect(missing.reverseLinks).toBe(1);

  fs.writeFileSync(
    path.join(landingDir, 'publicado', 'index.html'),
    '<section class="related related--news"><h2>En las noticias</h2><ul><li><a href="/news/noticia-es/">Noticia</a></li></ul></section>'
  );
  const ok = auditNewsLandingLinks(['publicado'], { newsDir, landingDir });
  expect(ok.issues).toEqual([]);
  expect(ok.reverseLinks).toBe(1);

  // Las landings ausentes se omiten aquí: las reporta el check 11.
  fs.rmSync(path.join(landingDir, 'publicado'), { recursive: true, force: true });
  const noLanding = auditNewsLandingLinks(['publicado'], { newsDir, landingDir });
  expect(noLanding.issues).toEqual([]);
  expect(noLanding.reverseLinks).toBe(0);

  fs.rmSync(tmp, { recursive: true, force: true });
});

test('buildRelatedIndex prioritizes shared tags and guarantees full coverage', () => {
  const maps = [
    { slug: 'economia-a', title: 'Economía A', tags: ['Economía'], createdAtMs: 1 },
    { slug: 'economia-b', title: 'Economía B', tags: ['Economía'], createdAtMs: 2 },
    { slug: 'salud-a', title: 'Salud A', tags: ['Salud'], createdAtMs: 3 },
    { slug: 'salud-b', title: 'Salud B', tags: ['Salud'], createdAtMs: 4 },
    { slug: 'raro', title: 'Raro', tags: ['Tema único'], createdAtMs: 5 },
  ];
  const index = buildRelatedIndex(maps, { limit: 1, maxLinks: 2 });
  expect(index.get('economia-a')[0].slug).toBe('economia-b');
  expect(index.get('salud-a')[0].slug).toBe('salud-b');

  const inbound = new Map(maps.map(m => [m.slug, 0]));
  for (const [source, related] of index) {
    for (const map of related) {
      expect(map.slug).not.toBe(source);
      inbound.set(map.slug, inbound.get(map.slug) + 1);
    }
  }
  for (const map of maps) {
    expect(inbound.get(map.slug), `${map.slug} sin enlaces entrantes`).toBeGreaterThan(0);
  }
});

test('buildDiscoveryIndex links zero-view maps from the most visited landings', () => {
  const maps = [
    { slug: 'popular-eco', title: 'Economía', tags: ['Economía'], views: 50, createdAtMs: 1 },
    { slug: 'popular-salud', title: 'Salud', tags: ['Salud'], views: 20, createdAtMs: 2 },
    { slug: 'popular-cultura', title: 'Cultura', tags: ['Cultura'], views: 12, createdAtMs: 3 },
    { slug: 'poco-visto', title: 'Poco visto', tags: ['Economía'], views: 5, createdAtMs: 4 },
    { slug: 'cero-eco', title: 'Cero economía', tags: ['Economía'], views: 0, createdAtMs: 5 },
    { slug: 'cero-salud', title: 'Cero salud', tags: ['Salud'], views: 0, createdAtMs: 6 },
  ];
  const index = buildDiscoveryIndex(maps, { minViews: 10, perHost: 1, maxTargetViews: 1 });

  // Cada mapa con cero visitas se enlaza desde el mapa más afín y con tráfico.
  expect(index.get('popular-eco').map((m) => m.slug)).toEqual(['cero-eco']);
  expect(index.get('popular-salud').map((m) => m.slug)).toEqual(['cero-salud']);
  expect(index.has('popular-cultura')).toBe(false);

  // Ningún host supera el límite y ningún mapa se enlaza a sí mismo.
  for (const [host, targets] of index) {
    expect(targets.length).toBeLessThanOrEqual(1);
    for (const target of targets) expect(target.slug).not.toBe(host);
  }

  // Sin hosts con tráfico no se inventan enlaces.
  expect(buildDiscoveryIndex(maps, { minViews: 100 }).size).toBe(0);

  // `perTarget` reparte cada mapa sin visitas entre varias landings con
  // tráfico: un único enlace puede quedar enterrado.
  const spread = buildDiscoveryIndex(maps, {
    minViews: 10, perHost: 2, perTarget: 2, maxTargetViews: 1,
  });
  const hostsByTarget = new Map();
  for (const [host, targets] of spread) {
    for (const target of targets) {
      hostsByTarget.set(target.slug, [...(hostsByTarget.get(target.slug) || []), host]);
    }
  }
  expect(hostsByTarget.get('cero-eco')).toHaveLength(2);
  expect(hostsByTarget.get('cero-salud')).toHaveLength(2);
  for (const [host, targets] of spread) {
    expect(targets.length, `${host} supera perHost`).toBeLessThanOrEqual(2);
    for (const target of targets) expect(target.slug).not.toBe(host);
  }
});

test('buildDiscoveryIndex links zero-view maps from 30+ view hosts', () => {
  // El check 15 endurecido exige dos landings con ≥30 visitas para los mapas a
  // cero; el generador debe cumplirlo, no solo el mapa más afín.
  const maps = [
    { slug: 'fuerte', title: 'Fuerte', tags: ['Economía'], views: 50, createdAtMs: 1 },
    { slug: 'fuerte-dos', title: 'Fuerte dos', tags: ['Economía'], views: 35, createdAtMs: 2 },
    { slug: 'medio', title: 'Medio', tags: ['Economía'], views: 20, createdAtMs: 3 },
    { slug: 'cero', title: 'Cero', tags: ['Economía'], views: 0, createdAtMs: 4 },
  ];
  const index = buildDiscoveryIndex(maps, { perHost: 2, perTarget: 2, maxTargetViews: 1 });
  const hostSlugs = [];
  for (const [host, targets] of index) {
    if (targets.some((m) => m.slug === 'cero')) hostSlugs.push(host);
  }
  expect(hostSlugs).toEqual(['fuerte', 'fuerte-dos']);
  expect(hostSlugs).not.toContain('medio');
});

test('buildDiscoveryIndex serves the least visited maps first', () => {
  // Con plazas limitadas, un mapa con 5 visitas no debe consumir el hueco que
  // necesita otro con 1: los targets se ordenan por visitas ascendentes.
  const index = buildDiscoveryIndex([
    { slug: 'host', title: 'Host', tags: ['Economía'], views: 50, createdAtMs: 1 },
    { slug: 'cinco-visitas', title: 'Cinco', tags: ['Economía'], views: 5, createdAtMs: 3 },
    { slug: 'una-visita', title: 'Una', tags: ['Economía'], views: 1, createdAtMs: 2 },
  ], { perHost: 1, perTarget: 1, maxTargetViews: 10 });
  expect(index.get('host').map((m) => m.slug)).toEqual(['una-visita']);
});

test('buildDiscoveryIndex treats barely-seen maps as discovery targets', () => {
  // Las visitas suben con el uso real: un mapa que pasa de 0 a 1 visita sigue
  // siendo prácticamente invisible y debe mantener el bloque «Descubre también».
  const index = buildDiscoveryIndex([
    { slug: 'popular', title: 'Popular', tags: ['Economía'], views: 30, createdAtMs: 1 },
    { slug: 'casi-invisible', title: 'Casi invisible', tags: ['Economía'], views: 1, createdAtMs: 2 },
    { slug: 'visible', title: 'Visible', tags: ['Salud'], views: 12, createdAtMs: 3 },
  ], { perHost: 1, perTarget: 1 });
  expect(index.get('popular').map((m) => m.slug)).toEqual(['casi-invisible']);
  expect(index.has('visible')).toBe(false);

  // El corte es exclusivo: 10 visitas ya cuenta como host, no como target.
  const atCut = buildDiscoveryIndex([
    { slug: 'host', title: 'Host', tags: ['X'], views: 10 },
    { slug: 'diez', title: 'Diez', tags: ['X'], views: 10 },
  ]);
  expect(atCut.size).toBe(0);
});

// Regresión del check 12: cada landing estática es una página SEO propia y
// debe tener <title> propio, meta description no vacía, canonical con su slug,
// JSON-LD Dataset, BreadcrumbList y hreflang es/x-default.
function breadcrumbLd(canonical, { positions = [1, 2, 3], lastUrl = canonical } = {}) {
  return JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: positions[0], name: 'Inicio', item: 'https://maña.com/' },
      { '@type': 'ListItem', position: positions[1], name: 'Galería', item: 'https://maña.com/gallery/' },
      { '@type': 'ListItem', position: positions[2], name: 'Mapa', item: lastUrl },
    ],
  });
}

function landingDoc({
  title, description, canonical, dataset,
  breadcrumb = undefined, hreflang = true, hreflangHref, breadcrumbUrl,
}) {
  const lastUrl = breadcrumbUrl || canonical;
  const breadcrumbScript = breadcrumb === false
    ? ''
    : `<script type="application/ld+json">${breadcrumb != null ? breadcrumb : breadcrumbLd(lastUrl)}</script>`;
  const hreflangLinks = hreflang && lastUrl
    ? `\n<link rel="alternate" hreflang="es" href="${hreflangHref || lastUrl}">` +
      `\n<link rel="alternate" hreflang="x-default" href="${hreflangHref || lastUrl}">`
    : '';
  return [
    '<!DOCTYPE html><html lang="es"><head>',
    title === undefined ? '' : `<title>${title}</title>`,
    description === undefined ? '' : `<meta name="description" content="${description}">`,
    canonical === undefined ? '' : `<link rel="canonical" href="${canonical}">`,
    hreflangLinks,
    dataset === undefined ? '' : `<script type="application/ld+json">${dataset}</script>`,
    breadcrumbScript,
    '</head><body></body></html>',
  ].join('\n');
}

test('landing metadata is complete for every published map', () => {
  const published = parseCollectionLd(galleryHtml).slugs;
  const result = auditLandingMetadata(published);
  expect(result.issues).toEqual([]);
  expect(result.missingLandings).toEqual([]);
  expect(result.missingTitle).toEqual([]);
  expect(result.genericTitle).toEqual([]);
  expect(result.duplicateTitles).toEqual([]);
  expect(result.missingDescription).toEqual([]);
  expect(result.missingCanonical).toEqual([]);
  expect(result.wrongCanonical).toEqual([]);
  expect(result.missingDataset).toEqual([]);
  expect(result.invalidJsonLd).toEqual([]);
  expect(result.missingBreadcrumb).toEqual([]);
  expect(result.invalidBreadcrumb).toEqual([]);
  expect(result.missingHreflang).toEqual([]);
  expect(result.wrongHreflang).toEqual([]);
  for (const slug of published) {
    const meta = result.details[slug];
    expect(meta.title, slug).toBeTruthy();
    expect(meta.dataset, slug).toBe(true);
    expect(meta.breadcrumb, slug).toHaveLength(3);
    expect(meta.breadcrumb[0].item, slug).toBe('https://maña.com/');
    expect(meta.breadcrumb[1].item, slug).toBe('https://maña.com/gallery/');
    expect(meta.breadcrumb[2].item, slug).toBe(`https://maña.com/gallery/${slug}/`);
    expect(meta.hreflangs.map(h => h.hreflang).sort(), slug).toEqual(['es', 'x-default']);
    for (const alt of meta.hreflangs) expect(alt.href, slug).toBe(`https://maña.com/gallery/${slug}/`);
  }
});

test('landing metadata check parses and reports missing, generic or wrong metadata', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mana-landing-meta-'));
  const galleryDir = path.join(tmp, 'gallery');
  fs.mkdirSync(galleryDir, { recursive: true });

  const write = (slug, html) => {
    fs.mkdirSync(path.join(galleryDir, slug));
    fs.writeFileSync(path.join(galleryDir, slug, 'index.html'), html);
  };
  const validDataset = '{"@context":"https://schema.org","@type":"Dataset","name":"Mapa"}';

  write('ok-map', landingDoc({
    title: 'Un mapa correcto — Maña Maps',
    description: 'Descripción útil del mapa.',
    canonical: 'https://maña.com/gallery/ok-map/',
    dataset: validDataset,
  }));
  write('sin-title', landingDoc({
    description: 'Descripción',
    canonical: 'https://maña.com/gallery/sin-title/',
    dataset: validDataset,
  }));
  write('titulo-generico', landingDoc({
    title: 'Maña Maps — Galería',
    description: 'Descripción',
    canonical: 'https://maña.com/gallery/titulo-generico/',
    dataset: validDataset,
  }));
  write('titulo-repetido-a', landingDoc({
    title: 'Mapa repetido — Maña Maps',
    description: 'Descripción',
    canonical: 'https://maña.com/gallery/titulo-repetido-a/',
    dataset: validDataset,
  }));
  write('titulo-repetido-b', landingDoc({
    title: 'Mapa repetido — Maña Maps',
    description: 'Descripción',
    canonical: 'https://maña.com/gallery/titulo-repetido-b/',
    dataset: validDataset,
  }));
  write('sin-description', landingDoc({
    title: 'Sin description — Maña Maps',
    description: '   ',
    canonical: 'https://maña.com/gallery/sin-description/',
    dataset: validDataset,
  }));
  write('sin-canonical', landingDoc({
    title: 'Sin canonical — Maña Maps',
    description: 'Descripción',
    dataset: validDataset,
    breadcrumbUrl: 'https://maña.com/gallery/sin-canonical/',
    hreflangHref: 'https://maña.com/gallery/sin-canonical/',
  }));
  write('canonical-ajeno', landingDoc({
    title: 'Canonical ajeno — Maña Maps',
    description: 'Descripción',
    canonical: 'https://maña.com/gallery/otro-mapa/',
    dataset: validDataset,
  }));
  write('sin-dataset', landingDoc({
    title: 'Sin Dataset — Maña Maps',
    description: 'Descripción',
    canonical: 'https://maña.com/gallery/sin-dataset/',
    dataset: '{"@context":"https://schema.org","@type":"WebPage","name":"Mapa"}',
  }));
  write('dataset-invalido', landingDoc({
    title: 'Dataset inválido — Maña Maps',
    description: 'Descripción',
    canonical: 'https://maña.com/gallery/dataset-invalido/',
    dataset: '{no es json}',
  }));
  write('sin-breadcrumb', landingDoc({
    title: 'Sin breadcrumb — Maña Maps',
    description: 'Descripción',
    canonical: 'https://maña.com/gallery/sin-breadcrumb/',
    dataset: validDataset,
    breadcrumb: false,
  }));
  write('breadcrumb-invalido', landingDoc({
    title: 'Breadcrumb inválido — Maña Maps',
    description: 'Descripción',
    canonical: 'https://maña.com/gallery/breadcrumb-invalido/',
    dataset: validDataset,
    breadcrumb: breadcrumbLd('https://maña.com/gallery/breadcrumb-invalido/', { positions: [1, 3, 4] }),
  }));
  write('sin-hreflang', landingDoc({
    title: 'Sin hreflang — Maña Maps',
    description: 'Descripción',
    canonical: 'https://maña.com/gallery/sin-hreflang/',
    dataset: validDataset,
    hreflang: false,
  }));
  write('hreflang-ajeno', landingDoc({
    title: 'Hreflang ajeno — Maña Maps',
    description: 'Descripción',
    canonical: 'https://maña.com/gallery/hreflang-ajeno/',
    dataset: validDataset,
    hreflangHref: 'https://maña.com/gallery/otro-mapa/',
  }));

  const slugs = [
    'ok-map', 'sin-title', 'titulo-generico', 'titulo-repetido-a',
    'titulo-repetido-b', 'sin-description', 'sin-canonical',
    'canonical-ajeno', 'sin-dataset', 'dataset-invalido', 'sin-landing',
    'sin-breadcrumb', 'breadcrumb-invalido', 'sin-hreflang', 'hreflang-ajeno',
  ];
  const result = auditLandingMetadata(slugs, { galleryDir });

  expect(result.missingLandings).toEqual(['sin-landing']);
  expect(result.missingTitle).toEqual(['sin-title']);
  expect(result.genericTitle).toEqual(['titulo-generico']);
  expect(result.duplicateTitles).toEqual([
    { title: 'Mapa repetido — Maña Maps', slugs: ['titulo-repetido-a', 'titulo-repetido-b'] },
  ]);
  expect(result.missingDescription).toEqual(['sin-description']);
  expect(result.missingCanonical).toEqual(['sin-canonical']);
  expect(result.wrongCanonical).toEqual([
    { slug: 'canonical-ajeno', href: 'https://maña.com/gallery/otro-mapa/', canonicalSlug: 'otro-mapa' },
  ]);
  expect(result.invalidJsonLd).toHaveLength(1);
  expect(result.invalidJsonLd[0].slug).toBe('dataset-invalido');
  expect(result.missingDataset).toEqual(['dataset-invalido', 'sin-dataset']);
  expect(result.missingBreadcrumb).toEqual(['sin-breadcrumb']);
  expect(result.invalidBreadcrumb).toEqual([
    { slug: 'breadcrumb-invalido', error: 'posición 2 incorrecta' },
  ]);
  expect(result.missingHreflang).toEqual([
    { slug: 'sin-hreflang', missing: ['es', 'x-default'] },
  ]);
  expect(result.wrongHreflang).toEqual([
    { slug: 'hreflang-ajeno', hreflang: 'es', href: 'https://maña.com/gallery/otro-mapa/' },
    { slug: 'hreflang-ajeno', hreflang: 'x-default', href: 'https://maña.com/gallery/otro-mapa/' },
  ]);

  const issues = result.issues.join('\n');
  expect(issues).toContain('faltan 1 landings gallery/<slug>/index.html (sin-landing)');
  expect(issues).toContain('1 landings sin <title> (sin-title)');
  expect(issues).toContain('1 landings con <title> genérico (titulo-generico)');
  expect(issues).toContain('títulos de landing duplicados: "Mapa repetido — Maña Maps"');
  expect(issues).toContain('1 landings sin meta description (sin-description)');
  expect(issues).toContain('1 landings sin canonical (sin-canonical)');
  expect(issues).toContain('canonical incorrecto en canonical-ajeno');
  expect(issues).toContain('JSON-LD inválido en dataset-invalido');
  expect(issues).toContain('2 landings sin JSON-LD Dataset (dataset-invalido, sin-dataset)');
  expect(issues).toContain('1 landings sin JSON-LD BreadcrumbList (sin-breadcrumb)');
  expect(issues).toContain('BreadcrumbList inválido en breadcrumb-invalido (posición 2 incorrecta)');
  expect(issues).toContain('1 landings sin hreflang es/x-default (sin-hreflang: es/x-default)');
  expect(issues).toContain('hreflang es incorrecto en hreflang-ajeno');
  expect(issues).toContain('hreflang x-default incorrecto en hreflang-ajeno');

  // El parser tolera el orden de atributos y decodifica entidades.
  const parsed = parseLandingMetadata(
    '<title>Mapa &amp; datos — Maña Maps</title>' +
    '<meta content="A &quot;b&quot; c" name="description">' +
    '<link href="https://maña.com/gallery/orden/?" rel="canonical">' +
    '<link href="https://maña.com/gallery/orden/" hreflang="ES" rel="alternate">' +
    '<script type="application/ld+json">' + breadcrumbLd('https://maña.com/gallery/orden/') + '</script>'
  );
  expect(parsed.title).toBe('Mapa & datos — Maña Maps');
  expect(parsed.description).toBe('A "b" c');
  expect(parsed.canonical).toBe('https://maña.com/gallery/orden/?');
  expect(parsed.hreflangs).toEqual([{ hreflang: 'es', href: 'https://maña.com/gallery/orden/' }]);
  expect(parsed.breadcrumb).toHaveLength(3);

  fs.rmSync(tmp, { recursive: true, force: true });
});

// Regresión del check 13: higiene de metadatos. Cada mapa publicado debe tener
// una description de 60–200 caracteres, única, y un dataDate ISO 8601.
const VALID_DESCRIPTION = 'Mapa de prueba con una descripción suficientemente larga para superar el mínimo exigido.';
const OTHER_DESCRIPTION = 'Otro mapa de prueba con un texto distinto y también válido para la auditoría de higiene.';

test('metadata hygiene accepts valid descriptions and ISO dates', () => {
  const result = auditMetadataHygiene([
    { id: 'mapa-a', title: 'Mapa A', description: VALID_DESCRIPTION, dataDate: '2024' },
    { id: 'mapa-b', title: 'Mapa B', description: OTHER_DESCRIPTION, dataDate: '2024-02-29' },
  ]);
  expect(result.issues).toEqual([]);
  expect(result.fixes).toEqual({});
  expect(result.manual).toEqual([]);
  expect(isValidIsoDataDate('2024-02-29')).toBe(true);
  expect(isValidIsoDataDate('2023-02-29')).toBe(false);
  expect(isValidIsoDataDate('2024-02')).toBe(false);
});

test('metadata hygiene fixes long, short, missing and duplicated descriptions', () => {
  const long = 'Frase inicial del mapa de prueba. ' + 'Dato '.repeat(80).trim();
  const result = auditMetadataHygiene([
    { id: 'larga', title: 'Mapa largo', description: long, dataDate: '2024' },
    { id: 'corta', title: 'Mapa corto', description: 'Muy corta.', dataDate: '2024' },
    { id: 'sin-desc', title: 'Mapa sin descripción', description: '', dataDate: '2024' },
    { id: 'dup-a', title: 'Mapa duplicado A', description: VALID_DESCRIPTION, dataDate: '2024' },
    { id: 'dup-b', title: 'Mapa duplicado B', description: VALID_DESCRIPTION, dataDate: '2024' },
  ]);

  const issues = result.issues.join('\n');
  expect(issues).toContain('larga: description demasiado larga');
  expect(issues).toContain('corta: description demasiado corta');
  expect(issues).toContain('sin-desc: description ausente');
  expect(issues).toContain('dup-b: description duplicada');

  for (const slug of ['larga', 'corta', 'sin-desc', 'dup-a', 'dup-b']) {
    const desc = result.details[slug].description;
    expect(isValidDescription(desc), `${slug}: ${desc}`).toBe(true);
  }
  for (const slug of ['larga', 'corta', 'sin-desc', 'dup-b']) {
    expect(result.fixes[slug].description).toBe(result.details[slug].description);
  }
  expect(result.fixes['dup-a']).toBeUndefined();
  const all = Object.values(result.details).map(d => d.description.toLowerCase());
  expect(new Set(all).size).toBe(all.length);
  expect(result.manual).toEqual([]);
});

test('metadata hygiene normalizes non-ISO dataDate and reports unknown values', () => {
  expect(normalizeDataDate('2026-09')).toBe('2026-09-01');
  expect(normalizeDataDate('1991-2020')).toBe('2020-12-31');
  expect(normalizeDataDate('2024-2025')).toBe('2025-12-31');
  expect(normalizeDataDate('2025-01-01T10:00:00Z')).toBe('2025-01-01');
  expect(normalizeDataDate('ayer')).toBe(null);

  const result = auditMetadataHygiene([
    { id: 'mes', title: 'Mapa mes', description: VALID_DESCRIPTION, dataDate: '2026-09' },
    { id: 'rango', title: 'Mapa rango', description: OTHER_DESCRIPTION, dataDate: '1991-2020' },
    { id: 'texto', title: 'Mapa texto', description: VALID_DESCRIPTION + ' Extra.', dataDate: 'ayer' },
  ]);

  expect(result.fixes.mes.dataDate).toBe('2026-09-01');
  expect(result.fixes.rango.dataDate).toBe('2020-12-31');
  expect(result.fixes.texto).toBeUndefined();
  expect(result.manual.map(m => m.slug)).toContain('texto');
  expect(result.issues.join('\n')).toContain('texto: dataDate no ISO 8601 sin normalización segura (ayer)');
});

test('description shortening respects the maximum and keeps whole sentences when possible', () => {
  const text = 'Primera frase corta. ' + 'Segunda frase con más contenido. '.repeat(30);
  const short = shortenDescription(text);
  expect(short.length).toBeLessThanOrEqual(DESCRIPTION_MAX_LEN);
  expect(short.length).toBeGreaterThanOrEqual(DESCRIPTION_MIN_LEN);
  expect(short.endsWith('.')).toBe(true);
});

// Regresión del check 9: la detección de «área representada con punto» no debe
// marcar topónimos que solo coinciden con una palabra de área (Lagos, la ciudad
// nigeriana) ni nombres propios de instalaciones (Prairie Island, central
// nuclear de Minnesota), pero sí las áreas reales.
test('area-with-point detection ignores proper nouns that look like areas', () => {
  expect(isAreaEntityName('Prairie Island')).toBe(false);
  expect(isAreaEntityName('Prairie Island (Minnesota)')).toBe(false);
  expect(isAreaEntityName('Lagos')).toBe(false);
  expect(isAreaEntityName('Lagos (Nigeria)')).toBe(false);
  expect(isAreaEntityName('Seabrook')).toBe(false);
  expect(isAreaEntityName('Islas Canarias')).toBe(true);
  expect(isAreaEntityName('Desierto del Sahara')).toBe(true);
  expect(isAreaEntityName('Océano Pacífico')).toBe(true);
});

// Regresión del falso positivo «Observatorio de Tokio en Atacama (TAO)»: un
// nombre que empieza por una entidad puntual real (observatorio, telescopio,
// estación, presa, central, puerto, aeropuerto, volcán, cumbre) es un punto
// aunque cite un topónimo de área; el área misma sigue detectándose.
test('area-with-point detection ignores point entities that cite an area toponym', () => {
  expect(isAreaEntityName('Observatorio de Tokio en Atacama (TAO)')).toBe(false);
  expect(isAreaEntityName('Observatorio del Teide')).toBe(false);
  expect(isAreaEntityName('Telescopio de Arecibo')).toBe(false);
  expect(isAreaEntityName('Estación Espacial Internacional')).toBe(false);
  expect(isAreaEntityName('Presa de las Tres Gargantas')).toBe(false);
  expect(isAreaEntityName('Central nuclear de Prairie Island')).toBe(false);
  expect(isAreaEntityName('Aeropuerto de Barajas')).toBe(false);
  expect(isAreaEntityName('Volcán de Fuego')).toBe(false);
  expect(isAreaEntityName('Cumbre del Everest')).toBe(false);
  expect(isAreaEntityName('Desierto de Atacama')).toBe(true);
  expect(isAreaEntityName('Región de Atacama')).toBe(true);
  // «Puerto Rico» es un territorio, no una instalación portuaria.
  expect(isAreaEntityName('Puerto Rico')).toBe(true);
});

// Regresión del falso positivo «Salt Lake Stadium»: el sufijo de instalación
// puntual (stadium/estadio/arena/pabellón/coliseo) manda sobre el topónimo de
// área que aparece antes en el nombre; las áreas reales siguen detectándose.
test('area-with-point detection ignores point facilities whose name contains an area toponym', () => {
  expect(isAreaEntityName('Salt Lake Stadium')).toBe(false);
  expect(isAreaEntityName('Salt Lake Stadium (Calcuta)')).toBe(false);
  expect(isAreaEntityName('Estadio del Lago')).toBe(false);
  expect(isAreaEntityName('Lake Arena')).toBe(false);
  expect(isAreaEntityName('Pabellón de los Lagos')).toBe(false);
  expect(isAreaEntityName('Coliseo del Mar')).toBe(false);
  expect(isAreaEntityName('Lago Salado')).toBe(true);
  expect(isAreaEntityName('Los Lagos de Plitvice')).toBe(true);
  expect(isAreaEntityName('Arena de Islas')).toBe(false);
});

// Regresión del check 14: coherencia de leyenda. La leyenda del mapa destacado
// necesita un legendKey con ≥3 valores distintos, un legendTitle y un formato
// que no sea categórico cuando el mapa ya tiene una clave numérica con rango
// (casos biggest-earthquakes-world y submarine-fiber-cables).
function legendMap(id, { legendKey, legendTitle, legendFormat, props }) {
  return {
    id,
    legendKey,
    legendTitle,
    legendFormat,
    geojsonText: JSON.stringify({
      type: 'FeatureCollection',
      features: props.map((p, i) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [i, i] },
        properties: p,
      })),
    }),
  };
}

test('legend coherence accepts numeric ramps with title and range', () => {
  const result = auditLegendCoherence([
    legendMap('magnitud-ok', {
      legendKey: 'Magnitud',
      legendTitle: 'Magnitud (escala de Richter)',
      legendFormat: 'number',
      props: [{ Magnitud: '7,0' }, { Magnitud: '7,5' }, { Magnitud: '8,2' }, { Magnitud: '9,5' }],
    }),
    legendMap('categorica-ok', {
      legendKey: 'Tipo',
      legendTitle: 'Tipo de instalación',
      legendFormat: 'category',
      props: [{ Tipo: 'Nuclear' }, { Tipo: 'Hidroeléctrica' }, { Tipo: 'Solar' }],
    }),
  ]);
  expect(result.issues).toEqual([]);
  expect(result.affected).toEqual([]);
  expect(result.details['magnitud-ok'].distinct).toBe(4);
});

test('legend coherence flags categorical legend key when a numeric key has a range', () => {
  // Caso biggest-earthquakes-world / submarine-fiber-cables: la leyenda
  // categórica oculta la rampa de una clave numérica con muchos valores.
  const result = auditLegendCoherence([
    legendMap('categorica-con-rampa', {
      legendKey: 'Tipo',
      legendTitle: 'Tipo de evento',
      legendFormat: 'category',
      props: [
        { Tipo: 'Histórico M≥8', Magnitud: '7,0' },
        { Tipo: 'Histórico M≥8', Magnitud: '8,2' },
        { Tipo: 'Histórico M≥8', Magnitud: '9,5' },
      ],
    }),
  ]);
  expect(result.affected).toEqual(['categorica-con-rampa']);
  const issues = result.issues.join('\n');
  expect(issues).toContain('categorica-con-rampa: legendKey categórico «Tipo»');
  expect(issues).toContain('clave numérica disponible «Magnitud» (3 valores distintos)');
  expect(result.details['categorica-con-rampa'].candidates[0].key).toBe('Magnitud');
});

test('legend coherence flags legend keys with fewer than three values and missing title', () => {
  const result = auditLegendCoherence([
    legendMap('pocos-valores', {
      legendKey: 'Estado',
      legendFormat: 'category',
      props: [{ Estado: 'En servicio' }, { Estado: 'En servicio' }, { Estado: 'En proyecto' }],
    }),
    legendMap('sin-title', {
      legendKey: 'Altitud',
      legendTitle: '   ',
      legendFormat: 'number',
      props: [{ Altitud: '100 m' }, { Altitud: '200 m' }, { Altitud: '300 m' }],
    }),
  ]);
  expect(result.affected).toEqual(['pocos-valores', 'sin-title']);
  const issues = result.issues.join('\n');
  expect(issues).toContain('pocos-valores: legendKey «Estado» solo tiene 2 valor(es) distinto(s)');
  expect(issues).toContain('pocos-valores: legendTitle ausente');
  expect(issues).toContain('sin-title: legendTitle ausente');
  // El mapa sin legendKey no entra en este check (otra tarea lo cubre).
  const noKey = auditLegendCoherence([legendMap('sin-key', { props: [{ Dato: '1' }] })]);
  expect(noKey.issues).toEqual([]);
  expect(noKey.details).toEqual({});
});

test('numeric legend candidates ignore text, dates and style keys', () => {
  expect(isLegendNumericLike('8.849 m')).toBe(true);
  expect(isLegendNumericLike('-6,6 %')).toBe(true);
  expect(isLegendNumericLike('45.000')).toBe(true);
  expect(isLegendNumericLike('Histórico M≥8')).toBe(false);
  expect(isLegendNumericLike('2024-01-01')).toBe(false);
  expect(isLegendNumericLike('El volcán de 5.000 m')).toBe(false);

  const geo = JSON.parse(legendMap('candidatos', {
    legendKey: 'Tipo',
    legendTitle: 'Tipo',
    legendFormat: 'category',
    props: [
      { Tipo: 'A', Altitud: '1.000 m', Fecha: '2020', Fundación: '2019', Descripcion: 'Volcán de 1.000 m', _manaColor: '#ff0000' },
      { Tipo: 'A', Altitud: '2.000 m', Fecha: '2021', Fundación: '2021', Descripcion: 'Volcán de 2.000 m', _manaColor: '#00ff00' },
      { Tipo: 'A', Altitud: '3.000 m', Fecha: '2022', Fundación: '2023', Descripcion: 'Volcán de 3.000 m', _manaColor: '#0000ff' },
    ],
  }).geojsonText);
  const candidates = legendNumericCandidates(geo, 'Tipo');
  expect(candidates.map(c => c.key)).toEqual(['Altitud']);

  // Caso ai-labs-headquarters: la leyenda categórica «Región» es legítima y el
  // único numérico alternativo es el año de fundación, que no es una rampa de
  // color. El check no debe marcar el mapa.
  const aiLabs = auditLegendCoherence([
    legendMap('ai-labs-headquarters', {
      legendKey: 'Región',
      legendTitle: 'Región',
      legendFormat: 'category',
      props: [
        { Región: 'América', Fundación: '2021' },
        { Región: 'Europa', Fundación: '2022' },
        { Región: 'Asia', Fundación: '2023' },
      ],
    }),
  ]);
  expect(aiLabs.issues).toEqual([]);
  expect(aiLabs.details['ai-labs-headquarters'].candidates).toEqual([]);
});

// Regresión del check 14 (cobertura): un legendKey presente solo en una parte
// del documento (bibliotecas-barcelona: 10 polígonos con «Bibliotecas en
// distrito» y 41 puntos con «Bibliotecas en su distrito») no puede pasar como
// OK. Se acepta solo si cada grupo declara explícitamente su leyenda.
test('legend coherence flags partial legend coverage and accepts explicit per-group legends', () => {
  const districts = Array.from({ length: 10 }, (_, i) => ({
    _manaGroupName: 'Distritos de Barcelona',
    'Bibliotecas en distrito': String((i % 4) + 2),
  }));
  const points = Array.from({ length: 41 }, (_, i) => ({
    _manaGroupName: 'Bibliotecas de Barcelona',
    'Bibliotecas en su distrito': String((i % 4) + 2),
  }));
  const boundary = { _manaGroupName: 'Límite de Barcelona' };
  const partial = legendMap('bibliotecas-barcelona', {
    legendKey: 'Bibliotecas en distrito',
    legendTitle: 'Bibliotecas por distrito',
    legendFormat: 'number',
    props: [...districts, ...points, boundary],
  });

  expect(LEGEND_COVERAGE_MIN).toBe(0.8);
  const result = auditLegendCoherence([partial]);
  expect(result.affected).toEqual(['bibliotecas-barcelona']);
  const issues = result.issues.join('\n');
  expect(issues).toContain(
    'bibliotecas-barcelona: legendKey «Bibliotecas en distrito» solo está en 10/52 features (19 % < 80 %)'
  );
  expect(result.details['bibliotecas-barcelona'].coverage).toEqual({ total: 52, covered: 10, ratio: 10 / 52 });

  // Declaración explícita de leyenda por grupo: cada grupo tiene su clave.
  const explicit = {
    ...partial,
    legendByGroup: {
      'Distritos de Barcelona': 'Bibliotecas en distrito',
      'Bibliotecas de Barcelona': 'Bibliotecas en su distrito',
      'Límite de Barcelona': null,
    },
  };
  const ok = auditLegendCoherence([explicit]);
  expect(ok.issues).toEqual([]);
  expect(ok.affected).toEqual([]);
  expect(ok.details['bibliotecas-barcelona'].groupLegend.ok).toBe(true);

  // La declaración incompleta sigue siendo incidencia.
  const incomplete = {
    ...partial,
    legendByGroup: {
      'Distritos de Barcelona': 'Bibliotecas en distrito',
      'Límite de Barcelona': null,
    },
  };
  const bad = auditLegendCoherence([incomplete]);
  expect(bad.affected).toEqual(['bibliotecas-barcelona']);
  expect(bad.issues.join('\n')).toContain(
    'legendByGroup sin declaración para el grupo «Bibliotecas de Barcelona»'
  );
});

// Regresión del check 18: deriva Firestore ↔ data/maps. El archivo local de
// bibliotecas-barcelona tiene 41 puntos con «Bibliotecas en su distrito», pero
// Firestore sirvió durante días el documento antiguo de 52 features con
// legendKey «Bibliotecas en distrito»; la auditoría debe avisar de esa deriva.
test('local drift check flags featureCount and legendKey mismatch against data/maps', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mana-local-drift-'));
  try {
    const writeLocal = (slug, geo) => fs.writeFileSync(path.join(dir, `${slug}.geojson`), JSON.stringify(geo));
    const makeGeo = (propsList) => ({
      type: 'FeatureCollection',
      features: propsList.map((p, i) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [i, i] },
        properties: p,
      })),
    });

    const points = makeGeo(Array.from({ length: 41 }, (_, i) => ({
      _manaGroupName: 'Bibliotecas de Barcelona',
      'Bibliotecas en su distrito': String((i % 4) + 2),
    })));
    writeLocal('bibliotecas-barcelona', points);
    const staleDoc = {
      id: 'bibliotecas-barcelona',
      featureCount: 52,
      legendKey: 'Bibliotecas en distrito',
      geojsonText: JSON.stringify(makeGeo(Array.from({ length: 52 }, (_, i) => ({
        _manaName: `Feature ${i}`,
        'Bibliotecas en distrito': i < 10 ? '3' : '',
      })))),
    };

    const drift = auditLocalDrift([staleDoc], { mapsDir: dir });
    expect(drift.affected).toEqual(['bibliotecas-barcelona']);
    const issues = drift.issues.join('\n');
    expect(issues).toContain(
      'bibliotecas-barcelona: local data/maps/bibliotecas-barcelona.geojson tiene 41 features y el documento publicado 52'
    );
    expect(issues).toContain(
      'bibliotecas-barcelona: legendKey publicado «Bibliotecas en distrito» ausente en el local: 0/41 features (0 % < 80 %)'
    );
    expect(drift.details['bibliotecas-barcelona']).toMatchObject({
      localFeatures: 41,
      docFeatures: 52,
      docLegendKey: 'Bibliotecas en distrito',
    });

    // El documento separado de distritos (10 de 11 con la clave) no tiene deriva.
    const districts = makeGeo(Array.from({ length: 11 }, (_, i) => (
      i < 10
        ? { _manaGroupName: 'Distritos de Barcelona', 'Bibliotecas en distrito': String((i % 4) + 2) }
        : { _manaGroupName: 'Límite de Barcelona' }
    )));
    writeLocal('bibliotecas-por-distrito-barcelona', districts);
    const districtsDoc = {
      id: 'bibliotecas-por-distrito-barcelona',
      featureCount: 11,
      legendKey: 'Bibliotecas en distrito',
      geojsonText: JSON.stringify(districts),
    };
    expect(auditLocalDrift([districtsDoc], { mapsDir: dir }).issues).toEqual([]);

    // Si el local declara su propio legendKey en la raíz, debe coincidir.
    writeLocal('con-legendkey', { ...districts, legendKey: 'Otra clave' });
    const mismatch = auditLocalDrift(
      [{ id: 'con-legendkey', featureCount: 11, legendKey: 'Bibliotecas en distrito' }],
      { mapsDir: dir }
    );
    expect(mismatch.affected).toEqual(['con-legendkey']);
    expect(mismatch.issues.join('\n')).toContain(
      'con-legendkey: legendKey local «Otra clave» ≠ publicado «Bibliotecas en distrito»'
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// Regresión del check 17: integridad de codificación. El `geojsonText` se
// escribe/lee por REST y un bug de decodificación UTF-8 metió U+FFFD (�) en
// claves y textos visibles («C��digo Postal», «mort��fero»).
test('encoding integrity flags U+FFFD in geojson values and property keys', () => {
  const clean = {
    id: 'mapa-limpio',
    geojsonText: JSON.stringify({
      type: 'FeatureCollection',
      features: [{
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [-3.7, 40.4] },
        properties: { _manaName: 'Biblioteca Ñandú', 'Código Postal': '08028', Description: 'Mortífero 🔥' },
      }],
    }),
  };
  const corrupt = {
    id: 'mapa-corrupto',
    geojsonText: JSON.stringify({
      type: 'FeatureCollection',
      features: [{
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [-3.7, 40.4] },
        properties: { 'C\uFFFD\uFFFDdigo Postal': '08028', Description: 'mort\uFFFD\uFFFDfero' },
      }],
    }),
  };

  expect(auditEncodingIntegrity([clean])).toEqual({ issues: [], affected: [], details: {} });
  expect(countReplacementChars('C\uFFFD\uFFFDdigo')).toBe(2);
  expect(countReplacementChars('sano')).toBe(0);

  const result = auditEncodingIntegrity([clean, corrupt, { id: 'sin-geojson' }]);
  expect(result.affected).toEqual(['mapa-corrupto']);
  expect(result.details['mapa-corrupto'].total).toBe(4);
  expect(result.details['mapa-corrupto'].keys).toEqual(['C\uFFFD\uFFFDdigo Postal']);
  expect(result.details['mapa-corrupto'].fields).toEqual(['features[0].properties.Description']);
  const issues = result.issues.join('\n');
  expect(issues).toContain('mapa-corrupto: 4 carácter(es) U+FFFD en geojsonText');
  expect(issues).toContain('claves de propiedad corruptas: «C\uFFFD\uFFFDdigo Postal»');
  expect(issues).not.toContain('mapa-limpio');
});

test('all local map geojson files are free of U+FFFD corruption', () => {
  const mapsDir = path.join(repoRoot, 'data', 'maps');
  const corrupted = [];
  for (const file of fs.readdirSync(mapsDir).filter((f) => f.endsWith('.geojson'))) {
    const text = fs.readFileSync(path.join(mapsDir, file), 'utf8');
    const count = countReplacementChars(text);
    if (count) corrupted.push(`${file} (${count})`);
  }
  expect(corrupted, corrupted.join(', ')).toEqual([]);
});

// Regresión del bloque «Datos clave»: la frase empieza en minúscula, pero las
// siglas del título deben conservarse («PIB per cápita», no «pIB per cápita»).
test('landing key facts keep acronyms when lowercasing the indicator', () => {
  expect(lowercaseIndicatorStart('PIB per cápita')).toBe('PIB per cápita');
  expect(lowercaseIndicatorStart('CO2 por persona')).toBe('CO2 por persona');
  expect(lowercaseIndicatorStart('PM2.5 media anual')).toBe('PM2.5 media anual');
  expect(lowercaseIndicatorStart('Consumo de alcohol')).toBe('consumo de alcohol');
  expect(lowercaseIndicatorStart('Altitud')).toBe('altitud');
  expect(lowercaseIndicatorStart('   ')).toBe('');

  const geo = {
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', properties: { _manaName: 'Singapur', 'PIB (num)': 139593 }, geometry: { type: 'Point', coordinates: [103.8, 1.35] } },
      { type: 'Feature', properties: { _manaName: 'España', 'PIB (num)': 32000 }, geometry: { type: 'Point', coordinates: [-3.7, 40.4] } },
      { type: 'Feature', properties: { _manaName: 'Brasil', 'PIB (num)': 9000 }, geometry: { type: 'Point', coordinates: [-47.9, -15.8] } },
      { type: 'Feature', properties: { _manaName: 'Burundi', 'PIB (num)': 1067 }, geometry: { type: 'Point', coordinates: [29.9, -3.4] } },
    ],
  };
  const section = buildFactsSection(geo, {
    legendKey: 'PIB (num)',
    legendTitle: 'PIB per cápita (USD corrientes)',
    legendFormat: 'number',
  });
  expect(section.html).toContain('registra el valor más alto de PIB per cápita');
  expect(section.html).not.toContain('pIB');

  // La landing publicada se regenera con el generador; si alguien vuelve a
  // bajar la primera letra sin mirar las siglas, este test lo detecta.
  const gdpLanding = fs.readFileSync(
    path.join(siteRoot, 'gallery', 'gdp-per-capita-world', 'index.html'), 'utf8');
  expect(gdpLanding).toContain('valor más alto de PIB per cápita');
  expect(gdpLanding).not.toContain('pIB per cápita');
});

// Regresión del FAQPage de las landings (prioridad 2 de noviembre: capturar
// búsqueda en Bing/fuentes con señal). Las preguntas se derivan de «Datos
// clave» y no pueden inventar cifras ni quedarse sin la fuente.
test('landing FAQ derives questions from key facts and emits FAQPage JSON-LD', () => {
  const geo = {
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', properties: { _manaName: 'Singapur', 'PIB (num)': 139593 }, geometry: { type: 'Point', coordinates: [103.8, 1.35] } },
      { type: 'Feature', properties: { _manaName: 'España', 'PIB (num)': 32000 }, geometry: { type: 'Point', coordinates: [-3.7, 40.4] } },
      { type: 'Feature', properties: { _manaName: 'Brasil', 'PIB (num)': 9000 }, geometry: { type: 'Point', coordinates: [-47.9, -15.8] } },
      { type: 'Feature', properties: { _manaName: 'Burundi', 'PIB (num)': 1067 }, geometry: { type: 'Point', coordinates: [29.9, -3.4] } },
    ],
  };
  const facts = buildFactsSection(geo, {
    legendKey: 'PIB (num)',
    legendTitle: 'PIB per cápita (USD corrientes)',
    legendFormat: 'number',
  });
  const faq = buildFaqSection({
    title: 'PIB per cápita mundial por país',
    label: facts.label,
    max: facts.max,
    min: facts.min,
    sourceLine: 'Banco Mundial · 2025',
    featureCount: 4,
  });
  expect(faq.questions).toHaveLength(3);
  expect(faq.questions[0].question).toContain('valor más alto de PIB per cápita');
  expect(faq.questions[0].answer).toContain('Singapur');
  expect(faq.questions[1].question).toContain('valor más bajo de PIB per cápita');
  expect(faq.questions[1].answer).toContain('Burundi');
  expect(faq.questions[2].answer).toContain('Banco Mundial');
  expect(faq.html).toContain('<section class="faq"');
  expect(faq.ld).toMatchObject({ '@type': 'FAQPage' });
  expect(faq.ld.mainEntity).toHaveLength(3);
  expect(faq.ld.mainEntity[0].acceptedAnswer).toEqual({ '@type': 'Answer', text: faq.questions[0].answer });

  // Sin datos suficientes no se inventa un FAQ.
  expect(buildFaqSection({})).toBeNull();
  expect(buildFaqSection({ title: 'Mapa', label: 'altura', max: { name: 'A', display: '1 m' } })).toBeNull();
  // Sin fuente se mantienen las dos preguntas de datos y se omite la tercera.
  const noSource = buildFaqSection({
    title: 'Mapa', label: 'altura',
    max: { name: 'A', display: '1 m' }, min: { name: 'B', display: '0 m' },
  });
  expect(noSource.questions).toHaveLength(2);
});

// Todas las landings regeneradas con el generador deben publicar el FAQ visible
// y el JSON-LD: las que tienen «Datos clave» con máximo, mínimo, media/mediana,
// año y fuente, y las que no tienen variable numérica (línea AVE, antenas,
// océanos, sedes de IA) con las dos preguntas mínimas de recuento y fuente.
test('every landing publishes a visible FAQ and FAQPage JSON-LD', () => {
  const galleryDir = path.join(siteRoot, 'gallery');
  const slugs = fs.readdirSync(galleryDir)
    .filter((slug) => fs.existsSync(path.join(galleryDir, slug, 'index.html')));
  let withFacts = 0;
  for (const slug of slugs) {
    const html = fs.readFileSync(path.join(galleryDir, slug, 'index.html'), 'utf8');
    if (html.includes('class="facts-lede"')) withFacts++;
    expect(html, slug).toContain('<section class="faq" aria-labelledby="preguntas-frecuentes">');
    expect(html, slug).toContain('"@type":"FAQPage"');
    const scripts = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
      .map((match) => JSON.parse(match[1]));
    const faq = scripts.find((item) => item['@type'] === 'FAQPage');
    expect(faq, slug).toBeTruthy();
    expect(faq.mainEntity.length, slug).toBeGreaterThanOrEqual(2);
    expect(faq.mainEntity.length, slug).toBeLessThanOrEqual(5);
    for (const item of faq.mainEntity) {
      expect(item['@type'], slug).toBe('Question');
      expect(item.name, slug).toBeTruthy();
      expect(item.acceptedAnswer && item.acceptedAnswer.text, slug).toBeTruthy();
    }
    expect((html.match(/id="preguntas-frecuentes"/g) || []), slug).toHaveLength(1);
    // Sin «Datos clave» no se puede inventar el máximo ni el mínimo.
    if (!html.includes('class="facts-lede"')) {
      expect(faq.mainEntity.map((item) => item.name).join('\n'), slug).not.toContain('valor más');
    }
  }
  expect(withFacts).toBeGreaterThanOrEqual(50);
});

// Regresión de las preguntas añadidas para capturar búsquedas de «valor medio»
// y de año: se derivan de los mismos datos que «Datos clave», con la unidad del
// indicador limpia (sin años ni recuentos pegados a la cifra) y sin inventar el
// año cuando la fuente no lo declara.
test('landing FAQ adds mean, median and data-year questions from the dataset', () => {
  const geo = {
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', properties: { _manaName: 'Singapur', 'PIB (num)': 139593 }, geometry: { type: 'Point', coordinates: [103.8, 1.35] } },
      { type: 'Feature', properties: { _manaName: 'España', 'PIB (num)': 32000 }, geometry: { type: 'Point', coordinates: [-3.7, 40.4] } },
      { type: 'Feature', properties: { _manaName: 'Brasil', 'PIB (num)': 9000 }, geometry: { type: 'Point', coordinates: [-47.9, -15.8] } },
      { type: 'Feature', properties: { _manaName: 'Burundi', 'PIB (num)': 1067 }, geometry: { type: 'Point', coordinates: [29.9, -3.4] } },
    ],
  };
  const facts = buildFactsSection(geo, {
    legendKey: 'PIB (num)',
    legendTitle: 'PIB per cápita (USD corrientes)',
    legendFormat: 'number',
  });
  expect(facts.stats).toMatchObject({ count: 4, mean: 45415, median: 20500 });

  const faq = buildFaqSection({
    title: 'PIB per cápita mundial por país',
    label: facts.label,
    max: facts.max,
    min: facts.min,
    stats: facts.stats,
    dataDate: '2024-12-31',
    sourceLine: 'Banco Mundial · 2024-12-31',
    featureCount: 4,
  });
  const meanQuestion = faq.questions.find((item) => item.question.includes('valor medio'));
  expect(meanQuestion.answer).toBe('La media es 45.415 USD corrientes y la mediana, 20.500 USD corrientes.');
  const yearQuestion = faq.questions.find((item) => item.question.includes('año'));
  expect(yearQuestion.answer).toBe('Los datos corresponden a 2024.');
  expect(faq.questions).toHaveLength(5);
  expect(faq.ld.mainEntity.map((item) => item.name)).toEqual(faq.questions.map((item) => item.question));

  // Sin año declarado no se publica la pregunta de año.
  const noYear = buildFaqSection({
    title: 'Mapa', label: 'altura',
    max: { name: 'A', display: '1 m' }, min: { name: 'B', display: '0 m' },
    stats: { meanDisplay: '0,5 m', medianDisplay: '0,5 m' },
  });
  expect(noYear.questions.some((item) => item.question.includes('año'))).toBe(false);

  // La unidad no arrastra el año ni el recuento del paréntesis del título.
  const unitCases = [
    ['Tráfico de contenedores (TEUs, 2024)', ' TEUs'],
    ['Días de lluvia al año (media 1991–2020)', ''],
    ['Medallas olímpicas de verano (hasta París 2024)', ''],
    ['Pasos medios diarios (46 países, 2017)', ''],
    ['Altitud (m)', ' m'],
  ];
  for (const [legendTitle, expectedUnit] of unitCases) {
    const stats = buildLevelStats([1, 2, 3, 4].map((value) => ({ value })), { legendTitle, legendFormat: 'number' });
    expect(stats.unit, legendTitle).toBe(expectedUnit);
  }

  // Los mapas sin variable numérica reciben las dos preguntas mínimas.
  const fallback = buildFallbackFaqSection({ sourceLine: 'IHO · 2024', featureCount: 26 });
  expect(fallback.questions.map((item) => item.question)).toEqual([
    '¿Cuántos elementos incluye el mapa?',
    '¿De dónde salen los datos del mapa?',
  ]);
  expect(fallback.questions[0].answer).toBe('El mapa incluye 26 elementos.');
  expect(buildFallbackFaqSection({})).toBeNull();
});

// Regresión de la medición en landings estáticas: /gallery/<slug>/ es la URL
// canónica indexada y debe incrementar maps.views una vez por sesión, con el
// mismo opt-out que el visor. La petición se intercepta para no escribir en
// Firestore real.
function viewCommitBodies(bodies) {
  return bodies.filter((body) => body.includes('"fieldPath":"views"'));
}

test('static landing increments views once per session with source static_landing', async ({ page }) => {
  const bodies = [];
  // En CI no existe site/js/firebase-config.local.js (se genera con secretos en
  // el deploy). Inyectamos una config de prueba para ejercitar el envío REST.
  await page.route('**/js/firebase-config.local.js', (route) => route.fulfill({
    status: 404, contentType: 'text/javascript', body: '',
  }));
  await page.addInitScript(() => {
    window.MANA_FIREBASE_CONFIGS = {
      pre: { apiKey: 'test-key', projectId: 'mana-maps-test', authDomain: 'test.firebaseapp.com', appId: 'test-app' },
    };
  });
  await page.route('**/firestore.googleapis.com/**', async (route) => {
    const request = route.request();
    if (request.method() === 'POST') bodies.push(request.postData() || '');
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{"writeResults":[]}' });
  });
  await page.route('**/ipwho.is/**', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: '{"success":false}',
  }));

  await page.goto('/gallery/gdp-per-capita-world/');
  await expect.poll(() => viewCommitBodies(bodies).length).toBe(1);

  const [commit] = viewCommitBodies(bodies);
  expect(commit).toContain('/documents/maps/gdp-per-capita-world');
  expect(commit).toContain('"increment":{"integerValue":"1"}');
  expect(bodies.some((body) => body.includes('"mapview"') && body.includes('static_landing'))).toBe(true);

  // La misma sesión (recarga) no vuelve a contar la visita.
  await page.reload();
  await page.waitForTimeout(600);
  expect(viewCommitBodies(bodies).length).toBe(1);
});

test('static landing respects the mana-notrack opt-out', async ({ browser }) => {
  const context = await browser.newContext();
  const bodies = [];
  await context.route('**/js/firebase-config.local.js', (route) => route.fulfill({
    status: 404, contentType: 'text/javascript', body: '',
  }));
  await context.addInitScript(() => {
    window.MANA_FIREBASE_CONFIGS = {
      pre: { apiKey: 'test-key', projectId: 'mana-maps-test', authDomain: 'test.firebaseapp.com', appId: 'test-app' },
    };
  });
  await context.route('**/firestore.googleapis.com/**', async (route) => {
    const request = route.request();
    if (request.method() === 'POST') bodies.push(request.postData() || '');
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{"writeResults":[]}' });
  });
  await context.route('**/ipwho.is/**', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: '{"success":false}',
  }));
  await context.addInitScript(() => {
    try { localStorage.setItem('mana-notrack', '1'); } catch (e) {}
  });

  const page = await context.newPage();
  await page.goto('/gallery/gdp-per-capita-world/');
  await page.waitForTimeout(800);
  expect(viewCommitBodies(bodies)).toEqual([]);
  expect(bodies.some((body) => body.includes('"mapview"'))).toBe(false);
  await context.close();
});

// El «Índice de mapas» de la galería se retiró por decisión de producto:
// duplicaba el grid de tarjetas y el agente automático volvía a generarlo. Se
// bloquea cualquier rastro del bloque o de su generador para que no reaparezca.
test('gallery does not render the map index block', () => {
  expect(galleryHtml).not.toMatch(/map-index|Índice de mapas/i);

  const generator = fs.readFileSync(
    path.join(repoRoot, 'scripts', 'tools', 'generate-map-landings.js'),
    'utf8'
  );
  expect(generator).not.toMatch(/map-index|Índice de mapas/i);
  expect(
    fs.existsSync(path.join(repoRoot, 'scripts', 'lib', 'map-index.js')),
    'el generador del índice de mapas no debe existir'
  ).toBe(false);
});

// ── Compartir desde las landings estáticas ───────────────────────
// Las landings son la URL canónica indexada y el único punto de entrada de
// quien llega desde buscadores o Reddit. Ofrecen compartir nativo (Web Share
// API con copia de enlace como fallback), Reddit (el canal social con señal
// real en el informe de octubre) y X, siempre con la URL canónica para no
// repartir autoridad entre /gallery/<slug>/ y el visor ?slug=.
test('every map landing offers native and Reddit share with the canonical URL', () => {
  const published = parseCollectionLd(galleryHtml).slugs;
  const shareScript = path.join(siteRoot, 'js', 'landing-share.js');
  expect(fs.existsSync(shareScript), 'falta site/js/landing-share.js').toBe(true);

  const missing = [];
  for (const slug of published) {
    const file = path.join(siteRoot, 'gallery', slug, 'index.html');
    let html = '';
    try { html = fs.readFileSync(file, 'utf8'); } catch (e) { missing.push(`${slug}: landing ausente`); continue; }
    const canonical = `https://maña.com/gallery/${slug}/`;
    const problems = [];
    if (!html.includes('src="/js/landing-share.js"')) problems.push('sin landing-share.js');
    if (!html.includes('data-share-native')) problems.push('sin compartir nativo');
    if (!html.includes(`data-share-url="${canonical}"`)) problems.push('data-share-url no canónica');
    if (!html.includes(`data-share-title="`)) problems.push('sin data-share-title');
    if (!html.includes('Compartir en Reddit')) problems.push('sin botón de Reddit');
    if (!html.includes(`reddit.com/submit?url=${encodeURIComponent(canonical)}`)) {
      problems.push('Reddit no usa la URL canónica');
    }
    if (!html.includes('Compartir en X')) problems.push('sin botón de X');
    if (problems.length) missing.push(`${slug}: ${problems.join(', ')}`);
  }
  expect(missing, `landings sin compartir completo:\n${missing.join('\n')}`).toEqual([]);
});

test('static landing native share tracks source static_map and falls back to copy', async ({ page }) => {
  await page.route('**/js/firebase-config.local.js', (route) => route.fulfill({
    status: 404, contentType: 'text/javascript', body: '',
  }));
  await page.addInitScript(() => {
    window.__shared = null;
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (data) => { window.__shared = data; },
    });
  });
  await page.route('**/firestore.googleapis.com/**', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: '{"writeResults":[]}',
  }));
  await page.route('**/ipwho.is/**', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: '{"success":false}',
  }));

  await page.goto('/gallery/gdp-per-capita-world/');
  await page.evaluate(() => {
    window.__shares = [];
    window.trackEvent = (name, params) => window.__shares.push([name, params]);
  });

  const canonical = 'https://maña.com/gallery/gdp-per-capita-world/';
  await page.click('[data-share-native]');
  await expect.poll(() => page.evaluate(() => window.__shared && window.__shared.url)).toBe(canonical);
  expect(await page.evaluate(() => window.__shares)).toEqual([['share', { network: 'native', source: 'static_map' }]]);
  await expect(page.locator('#share-status')).toHaveText('Mapa compartido');

  // Sin Web Share API (escritorio) el botón copia el enlace canónico.
  // Ojo: `delete navigator.share` solo quita la propiedad propia del init
  // script anterior y deja al descubierto la implementación nativa del
  // navegador (Chrome ya soporta Web Share en escritorio), lo que abre la hoja
  // nativa y bloquea la página. Hay que anularla explícitamente.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
    window.__copied = null;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (text) => { window.__copied = text; } },
    });
  });
  await page.reload();
  await page.evaluate(() => {
    window.__shares = [];
    window.trackEvent = (name, params) => window.__shares.push([name, params]);
  });
  await page.click('[data-share-native]');
  await expect.poll(() => page.evaluate(() => window.__copied)).toBe(canonical);
  expect(await page.evaluate(() => window.__shares)).toEqual([['share', { network: 'copy_link', source: 'static_map' }]]);
  await expect(page.locator('#share-status')).toHaveText('Enlace copiado');
});

// ── Distribución interna y gancho de datos (prioridad 1 de noviembre) ──
// Los mapas que siguen con cero visitas ya reciben enlaces desde landings con
// tráfico, pero no había forma de saber qué colocación genera la visita ni de
// cuánto pesa el texto al compartir. Estas regresiones cubren las dos cosas.
test('every map landing loads the discovery click tracker', () => {
  const published = parseCollectionLd(galleryHtml).slugs;
  const script = path.join(siteRoot, 'js', 'landing-discovery.js');
  expect(fs.existsSync(script), 'falta site/js/landing-discovery.js').toBe(true);

  const missing = [];
  for (const slug of published) {
    const file = path.join(siteRoot, 'gallery', slug, 'index.html');
    let html = '';
    try { html = fs.readFileSync(file, 'utf8'); } catch (e) { missing.push(`${slug}: landing ausente`); continue; }
    if (!html.includes('src="/js/landing-discovery.js"')) missing.push(`${slug}: sin landing-discovery.js`);
  }
  expect(missing, `landings sin medición de descubrimiento:\n${missing.join('\n')}`).toEqual([]);
});

async function stubLandingNetwork(page) {
  await page.route('**/js/firebase-config.local.js', (route) => route.fulfill({
    status: 404, contentType: 'text/javascript', body: '',
  }));
  await page.route('**/firestore.googleapis.com/**', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: '{"writeResults":[]}',
  }));
  await page.route('**/ipwho.is/**', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: '{"success":false}',
  }));
}

test('static landings attribute internal discovery clicks by placement', async ({ page }) => {
  await stubLandingNetwork(page);
  await page.goto('/gallery/gdp-per-capita-world/');
  await page.evaluate(() => {
    window.__events = [];
    window.trackEvent = (name, params) => window.__events.push([name, params]);
    // Sin navegación para poder inspeccionar el evento registrado.
    document.addEventListener('click', (event) => event.preventDefault(), true);
  });

  const relatedSlug = await page.evaluate(() => {
    const anchor = document.querySelector('.related:not(.related--discovery) a[href^="/gallery/"]');
    return decodeURIComponent(anchor.getAttribute('href').split('/')[2]);
  });
  await page.click('.related:not(.related--discovery) a[href^="/gallery/"]');
  await expect.poll(() => page.evaluate(() => window.__events)).toEqual([
    ['discovery_click', { source: 'gdp-per-capita-world', target: relatedSlug, placement: 'related' }],
  ]);

  // Un enlace externo (compartir en Reddit) no es descubrimiento interno.
  await page.evaluate(() => { window.__events = []; });
  await page.click('.share-row a[href*="reddit.com/submit"]');
  const external = await page.evaluate(() => window.__events.filter((event) => event[0] === 'discovery_click'));
  expect(external).toEqual([]);
});

test('static landings mark discovery blocks apart and respect the tracking opt-out', async ({ page }) => {
  // Fixture determinista: el reparto real de «Descubre también» depende de las
  // visitas de Firestore, así que aquí se prueba el script de medición con un
  // bloque de descubrimiento servido por la propia web.
  await stubLandingNetwork(page);
  const fixture = [
    '<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Fixture</title></head>',
    '<body data-map-slug="origen-world">',
    '<section class="related related--discovery"><h2>Descubre también</h2><ul>',
    '<li><a href="/gallery/destino-world/">Destino</a></li></ul></section>',
    '<section class="related"><h2>Más mapas</h2><ul>',
    '<li><a href="/gallery/otro-world/">Otro</a></li></ul></section>',
    '<script src="/js/landing-discovery.js"></script>',
    '</body></html>',
  ].join('');
  await page.route('**/__discovery-fixture/**', (route) => route.fulfill({
    status: 200, contentType: 'text/html', body: fixture,
  }));

  await page.goto('/__discovery-fixture/');
  await page.evaluate(() => {
    window.__events = [];
    window.trackEvent = (name, params) => window.__events.push([name, params]);
    document.addEventListener('click', (event) => event.preventDefault(), true);
  });
  await page.click('.related--discovery a');
  await expect.poll(() => page.evaluate(() => window.__events)).toEqual([
    ['discovery_click', { source: 'origen-world', target: 'destino-world', placement: 'discovery' }],
  ]);

  // El bloque «Más mapas» se atribuye como related, no como discovery.
  await page.evaluate(() => { window.__events = []; });
  await page.click('.related:not(.related--discovery) a');
  await expect.poll(() => page.evaluate(() => window.__events)).toEqual([
    ['discovery_click', { source: 'origen-world', target: 'otro-world', placement: 'related' }],
  ]);

  // Con mana-notrack (tráfico interno/QA) no se registra nada.
  await page.addInitScript(() => localStorage.setItem('mana-notrack', '1'));
  await page.goto('/__discovery-fixture/');
  await page.evaluate(() => {
    window.__events = [];
    window.trackEvent = (name, params) => window.__events.push([name, params]);
    document.addEventListener('click', (event) => event.preventDefault(), true);
  });
  await page.click('.related--discovery a');
  expect(await page.evaluate(() => window.__events)).toEqual([]);
});

test('static landings share the data hook instead of only the map title', async ({ page }) => {
  await stubLandingNetwork(page);
  await page.goto('/gallery/gini-index-world/');
  const title = (await page.locator('main h1').textContent()).trim();

  const xText = await page.evaluate(() => {
    const anchor = document.querySelector('a[href*="twitter.com/intent/tweet"]');
    return new URL(anchor.href).searchParams.get('text');
  });
  expect(xText.startsWith(title + ': '), `X no lleva el gancho: ${xText}`).toBe(true);
  expect(xText.length).toBeGreaterThan(title.length + 20);

  const reddit = await page.evaluate(() => {
    const anchor = document.querySelector('a[href*="reddit.com/submit"]');
    const url = new URL(anchor.href);
    return { url: url.searchParams.get('url'), title: url.searchParams.get('title') };
  });
  expect(reddit.url).toBe('https://maña.com/gallery/gini-index-world/');
  expect(reddit.title).toBe(xText);

  const nativeText = await page.locator('[data-share-native]').getAttribute('data-share-text');
  expect(nativeText).toBe(xText);
});

// ── Retirada de mapas de comunidad no editoriales ────────────────
// `scripts/tools/unpublish-map.js` pone isPublished=false sin borrar el
// documento. Su salvaguarda evita retirar por error mapas del catálogo: si el
// mapa tiene título real, dataSource, dataDate y tags, exige --force.
test('unpublish-map only retires maps that do not look editorial', () => {
  const { isBlank, looksEditorial } = require('../../scripts/tools/unpublish-map');
  const doc = (fields) => ({
    fields: Object.fromEntries(Object.entries(fields).map(([key, value]) => {
      if (Array.isArray(value)) return [key, { arrayValue: { values: value.map(v => ({ stringValue: v })) } }];
      return [key, { stringValue: value }];
    })),
  });

  const community = doc({ title: 'Mapa sin título', dataSource: '', dataDate: '', tags: [] });
  expect(looksEditorial(community)).toBe(false);

  const untitled = doc({ title: '   ', dataSource: 'IGN', dataDate: '2025', tags: ['Geografía'] });
  expect(looksEditorial(untitled)).toBe(false);

  const editorial = doc({
    title: 'Desigualdad de ingresos (índice Gini) mundial por país',
    dataSource: 'World Bank (SI.POV.GINI)',
    dataDate: '2024',
    tags: ['Economía', 'Geografía'],
  });
  expect(looksEditorial(editorial)).toBe(true);

  const missingTags = doc({ title: 'Mapa real', dataSource: 'IGN', dataDate: '2025', tags: [] });
  expect(isBlank(missingTags.fields.tags.arrayValue.values)).toBe(true);
  expect(looksEditorial(missingTags)).toBe(false);
});

// Regresión del check 4 de scripts/tools/audit-gallery-quality.js (AGENTS.md §4):
// los mapas lang:es no pueden mostrar topónimos de país en inglés. La tarea de
// traducción dejó limpios co2-per-capita-world y nuclear-energy-world; este test
// evita que una regeneración o republicación los vuelva a introducir.
const mapsDir = path.join(repoRoot, 'data', 'maps');
const readMapGeo = (slug) => JSON.parse(fs.readFileSync(path.join(mapsDir, `${slug}.geojson`), 'utf8'));

test('toponym check flags English country labels in Spanish maps only', () => {
  const geo = {
    features: [
      { properties: { _manaName: 'Spain', name: 'Spain', País: 'Spain' } },
      { properties: { _manaName: 'France', name: 'France' } },
      { properties: { _manaName: 'España', name: 'Spain', País: 'España' } },
    ],
  };

  const es = auditToponymLanguage({ lang: 'es' }, geo);
  expect(es.count).toBe(3); // _manaName+País (Spain) y _manaName (France); «España» no cuenta
  expect(es.issues.join(' ')).toContain('topónimos en inglés');
  expect(es.manual).toContain('topónimos de país en inglés (§4)');

  const en = auditToponymLanguage({ lang: 'en' }, geo);
  expect(en.count).toBe(0);
  expect(en.issues).toEqual([]);
});

// «Congo» es a la vez país y río: en las features de línea el nombre propio es
// el del río (longest-rivers-world) y no debe contar como topónimo inglés,
// mientras que en un polígono sí es la etiqueta del país.
test('toponym check ignores river and line names but flags country polygons', () => {
  const geo = {
    features: [
      { geometry: { type: 'LineString', coordinates: [[15, -5], [18, -5]] }, properties: { _manaName: 'Congo', name: 'Congo' } },
      { geometry: { type: 'LineString', coordinates: [[15, 0], [18, 0]] }, properties: { _manaName: 'Níger', name: 'Niger', País: 'Niger' } },
      { geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] }, properties: { _manaName: 'Congo', name: 'Congo', País: 'Congo' } },
    ],
  };

  const audit = auditToponymLanguage({ lang: 'es' }, geo);
  expect(audit.count).toBe(3); // polígono del país (_manaName y País) + País del río Níger
  // La primera muestra es el `País` del río, no el nombre «Congo» de la línea.
  expect(audit.samples[0]).toBe('Níger: País «Niger» → «Níger»');
  expect(audit.samples.slice(1).every((s) => s.startsWith('Congo: País') || s.startsWith('Congo: _manaName'))).toBe(true);
});

test('translated coropleths keep Spanish country labels and full coverage', () => {
  for (const slug of ['co2-per-capita-world', 'nuclear-energy-world']) {
    const geo = readMapGeo(slug);
    expect(geo.features.length, slug).toBeGreaterThan(0);

    const audit = auditToponymLanguage({ lang: 'es' }, geo);
    expect(audit.count, `${slug}: topónimos en inglés`).toBe(0);

    for (const feature of geo.features) {
      const props = feature.properties || {};
      expect(findEnglishToponyms(props), `${slug}: ${props._manaName}`).toEqual([]);
      expect(props._manaName, slug).toBeTruthy();
      expect(toSpanishCountryName(props._manaName), `${slug}: ${props._manaName}`).toBeNull();
    }
  }

  // co2-per-capita-world cubre los mismos 205 polígonos que el mapa de totales.
  const perCapita = readMapGeo('co2-per-capita-world');
  const totals = readMapGeo('co2-total-emissions-world');
  expect(perCapita.features.length).toBe(totals.features.length);
  expect(perCapita.features.length).toBe(205);
  expect(perCapita.features.map((f) => f.properties._manaName).sort())
    .toEqual(totals.features.map((f) => f.properties._manaName).sort());

  // nuclear-energy-world muestra `País` y `name` en español en sus 30 features.
  const nuclear = readMapGeo('nuclear-energy-world');
  for (const feature of nuclear.features) {
    const props = feature.properties;
    expect(props.País, props._manaName).toBe(props._manaName);
    expect(toSpanishCountryName(props.name), props.name).toBeNull();
  }
  expect(nuclear.features.find((f) => /Taiw/i.test(f.properties._manaName)).properties._manaName).toBe('Taiwán');
});

// largest-islands-world: el Ranking debe seguir la superficie real (Gran
// Bretaña #7 por delante de Honshu #8, Nueva Zembla #17 por delante de Irlanda
// #18) y name/_manaName tienen que estar en español, para que una regeneración
// del GeoJSON no reintroduzca el orden antiguo ni etiquetas inglesas (§4).
test('largest islands rank by surface and keep Spanish names', () => {
  const geo = readMapGeo('largest-islands-world');
  expect(geo.features.length).toBe(22);

  const bySurface = [...geo.features].sort(
    (a, b) => b.properties['Superficie (km²)'] - a.properties['Superficie (km²)'],
  );
  bySurface.forEach((feature, index) => {
    const props = feature.properties;
    expect(props.Ranking, props._manaName).toBe(`#${index + 1}`);
    expect(props.name, props._manaName).toBe(props._manaName);
    expect(findEnglishToponyms({ name: props.name }), props._manaName).toEqual([]);
  });

  expect(geo.features.map((f) => f.properties.Ranking))
    .toEqual(bySurface.map((_, index) => `#${index + 1}`));
  const greatBritain = geo.features.find((f) => f.properties._manaName === 'Gran Bretaña');
  const honshu = geo.features.find((f) => f.properties._manaName === 'Honshu');
  expect(greatBritain.properties.Ranking).toBe('#7');
  expect(honshu.properties.Ranking).toBe('#8');
  expect(greatBritain.properties.Descripción).toMatch(/^Séptima isla/);
  expect(honshu.properties.Descripción).toMatch(/^Octava isla/);
});

// Cobertura completa: cualquier GeoJSON local de un mapa permite regenerar y
// republicar, así que ninguno puede reintroducir topónimos ingleses (§4).
test('every local map dataset keeps Spanish country labels', () => {
  const files = fs.readdirSync(mapsDir).filter((f) => f.endsWith('.geojson')).sort();
  expect(files.length).toBeGreaterThan(40);
  for (const file of files) {
    const geo = JSON.parse(fs.readFileSync(path.join(mapsDir, file), 'utf8'));
    const audit = auditToponymLanguage({ lang: 'es' }, geo);
    expect(audit.count, `${file}: topónimos en inglés`).toBe(0);
  }
});

// daily-steps-world (auditoría GIS 22-11): solo los 46 países del estudio de
// Althoff et al. tienen una medición de pasos comparable —la OMS publica otra
// métrica (actividad física insuficiente) y no se puede mezclar en la rampa—,
// así que el GeoJSON no puede volver a rellenarse con 160 polígonos grises
// «Sin datos» ni la ficha puede prometer cobertura mundial (§1 y §5).
test('daily steps map only publishes countries with real step data', () => {
  const geo = readMapGeo('daily-steps-world');
  expect(geo.features.length).toBe(46);
  const names = geo.features.map((f) => f.properties._manaName);
  expect(new Set(names).size, 'nombres duplicados').toBe(names.length);
  for (const feature of geo.features) {
    const props = feature.properties;
    expect(props['Pasos diarios (num)'], props._manaName).toBeGreaterThan(0);
    expect(props['Pasos diarios'], props._manaName).not.toMatch(/sin datos/i);
    expect(props._manaColor, props._manaName).not.toBe('#d9d9d9');
    // La limitación de cobertura se explica en el popup de cada país.
    expect(props.Cobertura, props._manaName).toMatch(/46 países/);
    expect(props.Cobertura, props._manaName).toMatch(/resto del mundo|no tiene medición/i);
  }
  const counts = geo.features.map((f) => f.properties['Pasos diarios (num)']);
  expect(Math.max(...counts)).toBe(6880);
  expect(Math.min(...counts)).toBe(3513);

  const publisherSrc = fs.readFileSync(
    path.join(repoRoot, 'scripts', 'maps', 'publish-daily-steps-world.js'),
    'utf8',
  );
  const description = publisherSrc.match(/const DESCRIPTION = '([^']+)'/);
  expect(description, 'DESCRIPTION no encontrada').toBeTruthy();
  const text = description[1];
  expect(text.length).toBeGreaterThanOrEqual(DESCRIPTION_MIN_LEN);
  expect(text.length).toBeLessThanOrEqual(DESCRIPTION_MAX_LEN);
  expect(text).toMatch(/46 países/);
  expect(text).not.toMatch(/mundial|cobertura mundial|todo el mundo/i);
});

// bibliotecas-barcelona (45 visitas en noviembre): el documento mezclaba la
// coropleta de distritos y los 41 puntos de bibliotecas, con dos claves
// numéricas paralelas cuya leyenda (`legendKey`) solo explicaba los polígonos.
// La solución es separar el catálogo en dos documentos: los puntos con
// «Bibliotecas en su distrito» y los distritos con «Bibliotecas en distrito».
test('bibliotecas maps separate points and district choropleth with one legend key each', () => {
  const points = readMapGeo('bibliotecas-barcelona');
  const districts = readMapGeo('bibliotecas-por-distrito-barcelona');

  expect(points.features).toHaveLength(41);
  expect(points.features.every((f) => f.geometry.type === 'Point')).toBe(true);
  for (const feature of points.features) {
    const props = feature.properties;
    expect(props._manaName, 'nombre').toBeTruthy();
    expect(props.name, props._manaName).toBe(props._manaName);
    expect(props.markerType, props._manaName).toBe('emoji_library');
    expect(props._manaMarkerType, props._manaName).toBe('emoji_library');
    expect(MARKER_IDS.has(props._manaMarkerType), props._manaMarkerType).toBe(true);
    expect(Number(props._manaEmojiSize), props._manaName).toBeGreaterThanOrEqual(22);
    expect(Number(props._manaEmojiSize), props._manaName).toBeLessThanOrEqual(66);
    expect(Number.isFinite(props['Bibliotecas en su distrito']), props._manaName).toBe(true);
    expect(props, props._manaName).not.toHaveProperty('Bibliotecas en distrito');
  }

  expect(districts.features).toHaveLength(11);
  expect(districts.features.every((f) => /^(Polygon|MultiPolygon)$/.test(f.geometry.type))).toBe(true);
  const districtFeatures = districts.features.filter((f) => f.properties._manaGroupName === 'Distritos de Barcelona');
  expect(districtFeatures).toHaveLength(10);
  for (const feature of districtFeatures) {
    const props = feature.properties;
    expect(Number.isFinite(props['Bibliotecas en distrito']), props._manaName).toBe(true);
    expect(props['Bibliotecas en distrito'], props._manaName).toBeGreaterThanOrEqual(2);
    expect(props['Bibliotecas en distrito'], props._manaName).toBeLessThanOrEqual(6);
    expect(props, props._manaName).not.toHaveProperty('Bibliotecas en su distrito');
  }
  expect(districts.features.filter((f) => f.properties._manaGroupName === 'Límite de Barcelona')).toHaveLength(1);

  const pointsMeta = {
    id: 'bibliotecas-barcelona',
    legendKey: 'Bibliotecas en su distrito',
    legendTitle: 'Bibliotecas por distrito',
    legendFormat: 'number',
    geojsonText: JSON.stringify(points),
  };
  const districtsMeta = {
    id: 'bibliotecas-por-distrito-barcelona',
    legendKey: 'Bibliotecas en distrito',
    legendTitle: 'Bibliotecas por distrito',
    legendFormat: 'number',
    geojsonText: JSON.stringify(districts),
  };
  expect(auditSemanticPalette(pointsMeta, points).issues).toEqual([]);
  expect(auditSemanticPalette(districtsMeta, districts).issues).toEqual([]);
  expect(auditLegendCoherence([pointsMeta, districtsMeta]).issues).toEqual([]);
  expect(auditLocalDrift([pointsMeta, districtsMeta]).issues).toEqual([]);

  // Los publicadores deben declarar la misma clave y el featureCount real.
  const pointsPublisher = fs.readFileSync(
    path.join(repoRoot, 'scripts', 'maps', 'publish-bibliotecas-barcelona.js'),
    'utf8',
  );
  const districtsPublisher = fs.readFileSync(
    path.join(repoRoot, 'scripts', 'maps', 'publish-bibliotecas-por-distrito-barcelona.js'),
    'utf8',
  );
  const legendKeyOf = (src) => (src.match(/const LEGEND_KEY = '([^']+)'/) || [])[1];
  const descriptionOf = (src) => {
    const raw = (src.match(/const DESCRIPTION = '((?:\\'|[^'])*)'/) || [])[1];
    return raw ? raw.replace(/\\'/g, "'") : '';
  };
  expect(legendKeyOf(pointsPublisher)).toBe(pointsMeta.legendKey);
  expect(legendKeyOf(districtsPublisher)).toBe(districtsMeta.legendKey);
  const descriptions = [descriptionOf(pointsPublisher), descriptionOf(districtsPublisher)];
  expect(new Set(descriptions).size).toBe(2);
  for (const description of descriptions) {
    expect(description).toBeTruthy();
    expect(description.length).toBeGreaterThanOrEqual(DESCRIPTION_MIN_LEN);
    expect(description.length).toBeLessThanOrEqual(DESCRIPTION_MAX_LEN);
    expect(isValidDescription(description)).toBe(true);
  }
  expect(pointsPublisher).toContain('geo.features.length !== 41');
  expect(districtsPublisher).toContain('geo.features.length !== 11');
});
