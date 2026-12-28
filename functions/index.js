// ── functions/index.js ─────────────────────────────────────────────────────
// Proxy de IA para Maña Maps.
//
// - La clave del proveedor vive en un secreto de Firebase Functions
//   (ANTHROPIC_API_KEY u OPENAI_API_KEY) y nunca se envía al navegador.
// - Verifica el ID token de Firebase Auth y aplica una cuota diaria atómica
//   por uid en Firestore (colección aiQuota, solo accesible desde Admin SDK).
// - Devuelve SSE en formato OpenAI-compatible para que el cliente reutilice su
//   parser de streaming y tool_calls con cualquier proveedor.
// - El modo BYO-key del cliente (clave propia del usuario) es independiente.
'use strict';

const admin = require('firebase-admin');
const { onRequest } = require('firebase-functions/v2/https');
const { defineSecret } = require('firebase-functions/params');
const logger = require('firebase-functions/logger');
const core = require('./ai-proxy-core');

if (!admin.apps.length) admin.initializeApp();
const db = admin.firestore();
const auth = admin.auth();

const anthropicApiKey = defineSecret('ANTHROPIC_API_KEY');
const openaiApiKey = defineSecret('OPENAI_API_KEY');

function secretValue(secret, envName) {
  try {
    if (secret && typeof secret.value === 'function') {
      const value = secret.value();
      if (value) return String(value);
    }
  } catch (e) { /* fallback a process.env */ }
  return process.env && process.env[envName] ? String(process.env[envName]) : '';
}

function applyCors(req, res) {
  const headers = core.corsHeaders(req.headers && req.headers.origin, process.env);
  Object.keys(headers).forEach(function (key) {
    res.setHeader(key, headers[key]);
  });
}

function sendJsonError(res, status, code, message, extraHeaders) {
  res.setHeader('X-AI-Error', code);
  if (extraHeaders) {
    Object.keys(extraHeaders).forEach(function (key) {
      res.setHeader(key, extraHeaders[key]);
    });
  }
  res.status(status).json({ error: { code: code, message: message } });
}

async function verifyRequestUser(req) {
  const raw = (req.headers && (req.headers.authorization || req.headers.Authorization)) || '';
  const match = String(raw).match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  try {
    return await auth.verifyIdToken(match[1]);
  } catch (e) {
    return null;
  }
}

function pickProvider(env) {
  const configured = String(env.AI_PROVIDER || '').trim().toLowerCase();
  if (configured === 'anthropic' || configured === 'openai') return configured;
  const anthropicKey = env.ANTHROPIC_API_KEY || '';
  const openaiKey = env.OPENAI_API_KEY || '';
  if (anthropicKey) return 'anthropic';
  if (openaiKey) return 'openai';
  return 'anthropic';
}

function secondsUntil(iso) {
  const ms = Date.parse(iso || '');
  if (isNaN(ms)) return 60;
  return Math.max(1, Math.ceil((ms - Date.now()) / 1000));
}

function sanitizeUpstreamJson(data, secret) {
  let text;
  try { text = JSON.stringify(data); } catch (e) { return '{"error":{"code":"server","message":"Respuesta no válida."}}'; }
  if (secret) text = text.split(String(secret)).join('[redacted]');
  return text;
}

async function writeChunk(res, text) {
  if (!text) return;
  if (res.write(text) === false) {
    await new Promise(function (resolve) { res.once('drain', resolve); });
  }
}

exports.aiProxy = onRequest({
  region: process.env.AI_PROXY_REGION || 'us-central1',
  timeoutSeconds: 60,
  memory: '256MiB',
  secrets: [anthropicApiKey, openaiApiKey],
}, async function aiProxyHandler(req, res) {
  const origin = req.headers && req.headers.origin;
  if (origin && !core.isAllowedOrigin(origin, process.env)) {
    res.status(403).json({ error: { code: 'bad_request', message: 'Origen no permitido.' } });
    return;
  }
  applyCors(req, res);

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST, OPTIONS');
    sendJsonError(res, 405, 'bad_request', 'Método no permitido.');
    return;
  }

  let claims = null;
  try {
    claims = await verifyRequestUser(req);
  } catch (e) {
    claims = null;
  }
  if (!claims || !claims.uid) {
    sendJsonError(res, 401, 'auth_required', 'Inicia sesión para usar Maña AI.');
    return;
  }

  const normalized = core.normalizeProxyRequest(req.body);
  if (!normalized.ok) {
    sendJsonError(res, 400, 'bad_request', 'Petición de IA no válida.');
    return;
  }

  let quota;
  try {
    const limit = core.dailyLimitForClaims(claims, process.env);
    quota = await core.reserveQuota(db, claims.uid, { limit: limit, now: new Date() });
  } catch (err) {
    logger.error('aiProxy quota error', {
      code: err && err.code ? err.code : 'unknown',
      uid: claims.uid,
    });
    sendJsonError(res, 503, 'server', 'No se pudo comprobar la cuota de IA.');
    return;
  }

  const quotaHeaders = core.quotaHeaders(quota);
  Object.keys(quotaHeaders).forEach(function (key) {
    res.setHeader(key, quotaHeaders[key]);
  });
  if (!quota.allowed) {
    sendJsonError(res, 429, 'quota_exceeded', 'Has agotado tu cuota diaria de IA.', {
      'Retry-After': String(secondsUntil(quota.resetAt)),
    });
    return;
  }

  const anthropicKey = secretValue(anthropicApiKey, 'ANTHROPIC_API_KEY');
  const openaiKey = secretValue(openaiApiKey, 'OPENAI_API_KEY');
  const envWithSecrets = Object.assign({}, process.env, {
    ANTHROPIC_API_KEY: anthropicKey,
    OPENAI_API_KEY: openaiKey,
  });
  const provider = pickProvider(envWithSecrets);
  const apiKey = provider === 'anthropic' ? anthropicKey : openaiKey;
  if (!apiKey) {
    logger.error('aiProxy missing server key', { provider: provider });
    sendJsonError(res, 500, 'server', 'El proxy de IA no está configurado en el servidor.');
    return;
  }

  let upstream;
  try {
    upstream = core.buildUpstreamRequest({
      provider: provider,
      apiKey: apiKey,
      request: normalized.request,
      env: process.env,
    });
  } catch (err) {
    logger.error('aiProxy request build error', {
      code: err && err.message ? core.sanitizeErrorMessage(err.message, apiKey) : 'unknown',
      provider: provider,
    });
    sendJsonError(res, 500, 'server', 'No se pudo preparar la petición de IA.');
    return;
  }

  let upstreamResp;
  try {
    upstreamResp = await fetch(upstream.url, {
      method: 'POST',
      headers: upstream.headers,
      body: JSON.stringify(upstream.body),
      signal: typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? AbortSignal.timeout(55000)
        : undefined,
    });
  } catch (err) {
    logger.error('aiProxy upstream fetch error', {
      code: err && err.name ? err.name : 'unknown',
      provider: provider,
    });
    sendJsonError(res, 502, 'server', 'No se pudo conectar con el proveedor de IA.');
    return;
  }

  if (!upstreamResp.ok) {
    const status = typeof upstreamResp.status === 'number' ? upstreamResp.status : 0;
    logger.warn('aiProxy upstream status', { status: status, provider: provider });
    if (status === 429) {
      sendJsonError(res, 429, 'rate_limit', 'El proveedor de IA está limitando las solicitudes.');
    } else if (status === 400 || status === 422) {
      sendJsonError(res, 400, 'bad_request', 'El proveedor de IA rechazó la petición.');
    } else {
      sendJsonError(res, status >= 500 ? 502 : 500, 'server', 'El proveedor de IA no está disponible.');
    }
    return;
  }

  const contentType = String(
    (upstreamResp.headers && typeof upstreamResp.headers.get === 'function'
      ? upstreamResp.headers.get('content-type')
      : '') || ''
  ).toLowerCase();

  if (normalized.request.stream && contentType.indexOf('event-stream') !== -1 && upstreamResp.body) {
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') res.flushHeaders();

    const transformer = core.createProviderStreamTransformer(provider, { secret: apiKey });
    const decoder = typeof TextDecoder !== 'undefined' ? new TextDecoder() : null;
    let sawDone = false;
    try {
      if (typeof upstreamResp.body.getReader === 'function') {
        const reader = upstreamResp.body.getReader();
        while (true) {
          const chunk = await reader.read();
          if (!chunk || chunk.done) break;
          const text = typeof chunk.value === 'string'
            ? chunk.value
            : (decoder ? decoder.decode(chunk.value, { stream: true }) : String(chunk.value));
          const out = transformer.write(text);
          if (out && out.indexOf('[DONE]') !== -1) sawDone = true;
          await writeChunk(res, out);
        }
        if (decoder && typeof decoder.decode === 'function') {
          const tailDecoded = decoder.decode();
          if (tailDecoded) {
            const out = transformer.write(tailDecoded);
            if (out && out.indexOf('[DONE]') !== -1) sawDone = true;
            await writeChunk(res, out);
          }
        }
      } else if (typeof upstreamResp.body[Symbol.asyncIterator] === 'function') {
        for await (const chunk of upstreamResp.body) {
          const text = typeof chunk === 'string'
            ? chunk
            : (decoder ? decoder.decode(chunk, { stream: true }) : String(chunk));
          const out = transformer.write(text);
          if (out && out.indexOf('[DONE]') !== -1) sawDone = true;
          await writeChunk(res, out);
        }
      }
      const flushOut = transformer.flush();
      if (flushOut) {
        if (flushOut.indexOf('[DONE]') !== -1) sawDone = true;
        await writeChunk(res, flushOut);
      }
      if (!sawDone && !res.writableEnded) {
        res.write('data: [DONE]\n\n');
      }
    } catch (err) {
      logger.error('aiProxy stream error', {
        code: err && err.name ? err.name : 'unknown',
        provider: provider,
      });
      if (!res.writableEnded) {
        try {
          res.write('data: ' + JSON.stringify({
            error: { code: 'server', message: 'La respuesta de IA se interrumpió.' },
          }) + '\n\n');
        } catch (e) {}
      }
    } finally {
      if (!res.writableEnded) res.end();
    }
    return;
  }

  let data;
  try {
    data = await upstreamResp.json();
  } catch (e) {
    sendJsonError(res, 502, 'server', 'El proveedor de IA devolvió una respuesta no válida.');
    return;
  }
  if (!data || typeof data !== 'object') {
    sendJsonError(res, 502, 'server', 'El proveedor de IA devolvió una respuesta no válida.');
    return;
  }
  if (data.error) {
    sendJsonError(res, 502, 'server', 'El proveedor de IA devolvió un error.');
    return;
  }
  let out = data;
  if (provider === 'anthropic') {
    if (!Array.isArray(data.content)) {
      sendJsonError(res, 502, 'server', 'El proveedor de IA devolvió una respuesta no válida.');
      return;
    }
    out = core.anthropicToOpenAI(data);
  } else if (!Array.isArray(data.choices) || !data.choices[0]) {
    sendJsonError(res, 502, 'server', 'El proveedor de IA devolvió una respuesta no válida.');
    return;
  }
  res.status(200);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.send(sanitizeUpstreamJson(out, apiKey));
});
