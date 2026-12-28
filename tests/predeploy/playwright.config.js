const { defineConfig } = require('@playwright/test');
const fs = require('fs');
const os = require('os');
const path = require('path');

const repoRoot = path.resolve(__dirname, '..', '..');
const siteRoot = path.join(repoRoot, 'site');
const legacyChrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const isCatalina = process.platform === 'darwin' && os.release().startsWith('19.');
const chromePath = process.env.PLAYWRIGHT_CHROME_PATH ||
  (isCatalina && fs.existsSync(legacyChrome) ? legacyChrome : '');
const launchOptions = chromePath ? { executablePath: chromePath } : undefined;

module.exports = defineConfig({
  testDir: __dirname,
  testMatch: /(smoke|gallery-smoke|gallery-layers|gallery-catalog|local-assets|logo-consistency|seo-metadata|site-navbar|mobile-menu-coverage|firestore-retry|pdf-export-region|pdf-frame-guide|pdf-frame-groups|pdf-frame-persistence|pdf-capture-view|pdf-analytics|pdf-share|pdf-public-gallery|pdf-modal-cleanup|pdf-large-maps|pdf-fallbacks|pdf-robustness|pdf-feature-flow|pdf-toponyms|pdf-studio-theme|pdf-shared-controls|pdf-identity-doc|pdf-copy-coherence|pdf-vector|pdf-geometry|pdf-quality|pdf-fonts|pdf-metadata|pdf-editable-metadata|pdf-qr-attribution|pdf-callouts|pdf-callouts-accessible|pdf-auto-callouts|pdf-callout-collision|pdf-callout-persistence|changelog-timeline|lang-navigation|news-map-clicks|traffic-quality|ui-tooltip|polygon-fill-style|layer-group-rename|layer-geometry|categorize-shapefile|pdf-region-data|pdf-antimeridian|pdf-fidelity|pdf-formats|pdf-bw-contrast|pdf-thumbnails-estimate|pdf-i18n|chat-e2e|ai-cartography|ai-metadata-ogc|ai-proxy-functions)\.spec\.js/,
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:4175',
    headless: true,
    launchOptions,
    // El idioma por defecto depende de la zona horaria. Fijamos una española
    // para que los tests existentes (interfaz en español) sean deterministas;
    // los tests de detección por país sobrescriben `timezoneId`.
    timezoneId: 'Europe/Madrid',
  },
  webServer: {
    command: `python3 -m http.server 4175 --bind 127.0.0.1 --directory "${siteRoot}"`,
    url: 'http://127.0.0.1:4175',
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
