// Regresión de BACKLOG «AI-17 · Proxy de IA y cuotas con Firebase Functions»:
// la lógica pura del proxy (cuotas por uid, secretos fuera del cliente y SSE
// compatible con OpenAI) pasa sus pruebas Node y la Function no expone la clave.
const { test, expect } = require('@playwright/test');
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const repoRoot = path.resolve(__dirname, '..', '..');

test('AI-17: proxy core tests pass (quota per uid, secrets and streaming)', async () => {
  const out = execFileSync(
    process.execPath,
    ['--test', path.join(repoRoot, 'tests/functions/ai-proxy-core.test.js')],
    { encoding: 'utf8' }
  );
  expect(out).toContain('# fail 0');
});

test('AI-17: Function keeps provider key in server secrets and verifies Firebase Auth', async () => {
  const index = fs.readFileSync(path.join(repoRoot, 'functions/index.js'), 'utf8');
  const core = fs.readFileSync(path.join(repoRoot, 'functions/ai-proxy-core.js'), 'utf8');
  const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'functions/package.json'), 'utf8'));

  expect(pkg.dependencies['firebase-functions']).toBeTruthy();
  expect(pkg.dependencies['firebase-admin']).toBeTruthy();

  expect(index).toContain("defineSecret('ANTHROPIC_API_KEY')");
  expect(index).toContain("defineSecret('OPENAI_API_KEY')");
  expect(index).toContain('verifyIdToken');
  expect(index).toContain('core.reserveQuota');
  expect(index).toContain("sendJsonError(res, 429, 'quota_exceeded'");
  expect(index).toContain("'X-AI-Error'");
  expect(index).toContain('createProviderStreamTransformer');

  // En servidor no se usa la cabecera de acceso directo desde navegador.
  expect(index).not.toContain('anthropic-dangerous-direct-browser-access');
  expect(core).not.toContain('anthropic-dangerous-direct-browser-access');

  // No hay claves hardcodeadas.
  expect(index).not.toMatch(/sk-[A-Za-z0-9_-]{20,}/);
  expect(core).not.toMatch(/sk-[A-Za-z0-9_-]{20,}/);
});
