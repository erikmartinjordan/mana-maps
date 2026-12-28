// ── ai-proxy-core.js ───────────────────────────────────────────────────────
// Lógica pura del proxy de IA (sin dependencias de firebase-functions ni
// firebase-admin) para poder probarla con Node y Playwright sin emuladores.
//
// El proxy vive en el servidor: la clave del proveedor se lee de un secreto de
// Firebase Functions y nunca se devuelve ni se registra. Las llamadas en modo
// BYO-key (clave propia del usuario) siguen haciéndose desde el cliente, por lo
// que este módulo solo cubre el modo centralizado.
'use strict';

const DEFAULT_MODELS = {
  anthropic: 'claude-sonnet-4-20250514',
  openai: 'gpt-4o-mini',
};

const DEFAULT_DAILY_LIMIT_FREE = 20;
const DEFAULT_DAILY_LIMIT_PRO = 100;
const PRO_STATUSES = ['active', 'trialing'];
const QUOTA_COLLECTION = 'aiQuota';
const MAX_MESSAGES = 40;
const MAX_BODY_CHARS = 120000;
const MAX_TOOLS = 64;
const MAX_TOKENS_LIMIT = 2048;

function parsePositiveInt(value, fallback) {
  const n = Number(value);
  if (!isFinite(n) || n <= 0) return fallback;
  return Math.floor(n);
}

function _truthyFlag(value) {
  if (value === true) return true;
  if (typeof value !== 'string') return false;
  const normalized = value.trim().toLowerCase();
  return normalized === 'true' || normalized === 'pro' || normalized === 'active';
}

function _dateMs(value) {
  if (!value) return null;
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number') return value;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return isNaN(parsed) ? null : parsed;
  }
  if (typeof value.toMillis === 'function') return value.toMillis();
  if (typeof value.toDate === 'function') return value.toDate().getTime();
  return null;
}

function dayKey(date) {
  const d = date instanceof Date ? date : new Date(date || Date.now());
  return d.toISOString().slice(0, 10);
}

function quotaResetAt(date) {
  const d = date instanceof Date ? date : new Date(date || Date.now());
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1)).toISOString();
}

function claimsArePro(claims, now) {
  if (!claims || typeof claims !== 'object') return false;
  const rawPlan = String(claims.plan || claims.tier || '').toLowerCase();
  const rawRole = String(claims.role || '').toLowerCase();
  const rawStatus = String(claims.planStatus || claims.subscriptionStatus || '').toLowerCase();
  const until = _dateMs(claims.proUntil || claims.planExpiresAt || claims.subscriptionEndsAt);
  const nowMs = now == null ? Date.now() : _dateMs(now);
  if (until && nowMs != null && until <= nowMs) return false;
  if (rawPlan === 'pro' || rawRole === 'pro' || _truthyFlag(claims.pro) || _truthyFlag(claims.isPro)) {
    if (rawStatus && PRO_STATUSES.indexOf(rawStatus) === -1) return false;
    return true;
  }
  return false;
}

function dailyLimitForClaims(claims, env, now) {
  const e = env || process.env || {};
  const free = parsePositiveInt(e.AI_DAILY_LIMIT_FREE, DEFAULT_DAILY_LIMIT_FREE);
  const pro = parsePositiveInt(e.AI_DAILY_LIMIT_PRO, DEFAULT_DAILY_LIMIT_PRO);
  return claimsArePro(claims, now) ? pro : free;
}

// Reserva atómica de una petición en el documento aiQuota/<uid>. La fecha se
// guarda en el documento: al cambiar de día UTC el contador vuelve a 0.
async function reserveQuota(db, uid, opts) {
  const o = opts || {};
  if (!db || !uid) throw new Error('quota_db_or_uid_missing');
  const now = o.now instanceof Date ? o.now : new Date(o.now || Date.now());
  const date = dayKey(now);
  const resetAt = quotaResetAt(now);
  const limit = parsePositiveInt(o.limit, DEFAULT_DAILY_LIMIT_FREE);
  const collection = o.collection || QUOTA_COLLECTION;
  const ref = db.collection(collection).doc(String(uid));

  return db.runTransaction(async function (tx) {
    const snap = await tx.get(ref);
    const data = snap && snap.exists ? (snap.data() || {}) : {};
    const usedBefore = data.date === date ? Math.max(0, Number(data.count) || 0) : 0;
    if (usedBefore >= limit) {
      return {
        allowed: false,
        uid: String(uid),
        date: date,
        limit: limit,
        used: usedBefore,
        remaining: 0,
        resetAt: resetAt,
      };
    }
    const used = usedBefore + 1;
    tx.set(ref, {
      uid: String(uid),
      date: date,
      count: used,
      limit: limit,
      updatedAt: now,
    }, { merge: true });
    return {
      allowed: true,
      uid: String(uid),
      date: date,
      limit: limit,
      used: used,
      remaining: Math.max(0, limit - used),
      resetAt: resetAt,
    };
  });
}

function quotaHeaders(result) {
  return {
    'X-AI-Quota-Limit': String(result.limit),
    'X-AI-Quota-Remaining': String(result.remaining),
    'X-AI-Quota-Reset': String(result.resetAt),
  };
}

function sanitizeErrorMessage(message, secrets) {
  let text = message == null ? '' : String(message);
  const list = Array.isArray(secrets) ? secrets : (secrets ? [secrets] : []);
  list.forEach(function (secret) {
    if (!secret) return;
    text = text.split(String(secret)).join('[redacted]');
  });
  text = text.replace(/sk-[A-Za-z0-9_-]{8,}/g, '[redacted]');
  text = text.replace(/[\r\n]+/g, ' ').trim();
  return text.slice(0, 500);
}

function providerDefaults() {
  return Object.assign({}, DEFAULT_MODELS);
}

// Convierte el formato OpenAI del cliente a Anthropic (mensajes y tools).
function convertAnthropicTools(openaiTools) {
  return (openaiTools || []).map(function (t) {
    const fn = (t && t.function) || {};
    return {
      name: fn.name || '',
      description: fn.description || '',
      input_schema: fn.parameters || { type: 'object', properties: {} },
    };
  });
}

function _stringifyContent(content) {
  if (content == null) return '';
  return typeof content === 'string' ? content : JSON.stringify(content);
}

function convertAnthropicMessages(messages) {
  let system = '';
  const out = [];
  (messages || []).forEach(function (m) {
    if (!m || typeof m !== 'object') return;
    if (m.role === 'system') {
      system += (system ? '\n' : '') + _stringifyContent(m.content);
    } else if (m.role === 'assistant' && Array.isArray(m.tool_calls)) {
      const content = [];
      if (m.content) content.push({ type: 'text', text: _stringifyContent(m.content) });
      m.tool_calls.forEach(function (tc) {
        let input = {};
        const rawArgs = tc && tc.function && tc.function.arguments;
        if (rawArgs != null && rawArgs !== '') {
          try {
            const parsed = JSON.parse(rawArgs);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) input = parsed;
          } catch (e) { input = {}; }
        }
        content.push({
          type: 'tool_use',
          id: (tc && tc.id) || 'tool_call',
          name: (tc && tc.function && tc.function.name) || '',
          input: input,
        });
      });
      out.push({ role: 'assistant', content: content });
    } else if (m.role === 'tool') {
      const block = {
        type: 'tool_result',
        tool_use_id: m.tool_call_id,
        content: _stringifyContent(m.content),
      };
      const last = out[out.length - 1];
      const lastIsToolResults = last && last.role === 'user' && Array.isArray(last.content) &&
        last.content.length > 0 && last.content[0].type === 'tool_result';
      if (lastIsToolResults) last.content.push(block);
      else out.push({ role: 'user', content: [block] });
    } else if (m.role === 'assistant') {
      out.push({ role: 'assistant', content: _stringifyContent(m.content) });
    } else {
      out.push({ role: m.role || 'user', content: m.content == null ? '' : m.content });
    }
  });
  return { system: system, messages: out };
}

function anthropicToOpenAI(data) {
  const content = (data && Array.isArray(data.content)) ? data.content : [];
  let text = '';
  const toolCalls = [];
  content.forEach(function (block) {
    if (!block || typeof block !== 'object') return;
    if (block.type === 'text') {
      text += block.text || '';
    } else if (block.type === 'tool_use') {
      toolCalls.push({
        id: block.id,
        type: 'function',
        function: { name: block.name, arguments: JSON.stringify(block.input || {}) },
      });
    }
  });
  const msg = { role: 'assistant', content: text || null };
  if (toolCalls.length) msg.tool_calls = toolCalls;
  return { choices: [{ message: msg }] };
}

// Solo las claves conocidas pasan al upstream: nunca apiKey, endpoint,
// provider ni cabeceras enviadas por el cliente.
function normalizeProxyRequest(raw) {
  let body = raw;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (e) { return { ok: false, error: 'bad_request' }; }
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'bad_request' };
  }
  const ping = body.ping === true;
  let messages = body.messages;
  if (ping) {
    messages = [{ role: 'user', content: 'ping' }];
  }
  if (!Array.isArray(messages) || !messages.length) {
    return { ok: false, error: 'bad_request' };
  }
  if (messages.length > MAX_MESSAGES) {
    return { ok: false, error: 'bad_request' };
  }
  let serialized = '';
  try { serialized = JSON.stringify(messages); } catch (e) { return { ok: false, error: 'bad_request' }; }
  if (serialized.length > MAX_BODY_CHARS) {
    return { ok: false, error: 'bad_request' };
  }
  const cleanMessages = messages.filter(function (m) {
    return m && typeof m === 'object' && typeof m.role === 'string' &&
      ['system', 'user', 'assistant', 'tool'].indexOf(m.role) !== -1;
  }).slice(0, MAX_MESSAGES);
  if (!cleanMessages.length) return { ok: false, error: 'bad_request' };

  let tools;
  if (!ping && Array.isArray(body.tools) && body.tools.length) {
    tools = body.tools.slice(0, MAX_TOOLS).filter(function (t) {
      return t && typeof t === 'object' && t.function && typeof t.function.name === 'string';
    });
    if (!tools.length) tools = undefined;
  }
  let maxTokens = parsePositiveInt(body.max_tokens, 1024);
  if (maxTokens > MAX_TOKENS_LIMIT) maxTokens = MAX_TOKENS_LIMIT;
  if (ping) maxTokens = 1;
  let temperature = Number(body.temperature);
  if (!isFinite(temperature) || temperature < 0 || temperature > 1) temperature = 0.3;
  const toolChoice = (body.tool_choice === 'none' || body.tool_choice === 'auto') ? body.tool_choice : 'auto';

  return {
    ok: true,
    request: {
      ping: ping,
      stream: ping ? false : body.stream !== false,
      messages: cleanMessages,
      tools: tools,
      tool_choice: toolChoice,
      max_tokens: maxTokens,
      temperature: temperature,
    },
  };
}

function buildUpstreamRequest(params) {
  const p = params || {};
  const provider = String(p.provider || 'anthropic').toLowerCase();
  const apiKey = String(p.apiKey || '');
  if (!apiKey) throw new Error('missing_server_key');
  const request = p.request;
  if (!request || !Array.isArray(request.messages)) throw new Error('invalid_request');
  const env = p.env || process.env || {};

  if (provider === 'anthropic') {
    const converted = convertAnthropicMessages(request.messages);
    const model = p.model || env.AI_MODEL_ANTHROPIC || DEFAULT_MODELS.anthropic;
    const body = {
      model: model,
      max_tokens: request.max_tokens || 1024,
      temperature: request.temperature == null ? 0.3 : request.temperature,
      messages: converted.messages,
    };
    if (converted.system) body.system = converted.system;
    if (request.tools && request.tools.length && !request.ping) {
      body.tools = convertAnthropicTools(request.tools);
    }
    if (request.stream) body.stream = true;
    return {
      provider: provider,
      url: 'https://api.anthropic.com/v1/messages',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: body,
    };
  }

  if (provider === 'openai') {
    const model = p.model || env.AI_MODEL_OPENAI || DEFAULT_MODELS.openai;
    const body = {
      model: model,
      messages: request.messages,
      temperature: request.temperature == null ? 0.3 : request.temperature,
      max_tokens: request.max_tokens || 1024,
      stream: !!request.stream,
    };
    if (request.tools && request.tools.length && !request.ping) {
      body.tools = request.tools;
      body.tool_choice = request.tool_choice || 'auto';
    }
    return {
      provider: provider,
      url: 'https://api.openai.com/v1/chat/completions',
      headers: {
        'content-type': 'application/json',
        'Authorization': 'Bearer ' + apiKey,
      },
      body: body,
    };
  }

  throw new Error('unsupported_provider');
}

// Transforma el SSE del proveedor a SSE compatible con OpenAI (el cliente ya
// sabe consumir ese formato para texto y tool_calls). También redacta el
// secreto si un proveedor lo reflejara por error en un mensaje de error.
function createProviderStreamTransformer(provider, opts) {
  const o = opts || {};
  const p = String(provider || 'openai').toLowerCase();
  const secret = o.secret ? String(o.secret) : '';
  let buffer = '';
  let doneSent = false;

  function sanitize(text) {
    return secret ? String(text).split(secret).join('[redacted]') : String(text);
  }

  function sseData(obj) {
    return 'data: ' + JSON.stringify(obj) + '\n\n';
  }

  function openAIDelta(delta) {
    return sseData({ choices: [{ delta: delta }] });
  }

  function emitDone() {
    if (doneSent) return '';
    doneSent = true;
    return 'data: [DONE]\n\n';
  }

  function processAnthropicPayload(payload) {
    let evt;
    try { evt = JSON.parse(payload); } catch (e) { return ''; }
    if (!evt || typeof evt !== 'object') return '';
    if (evt.type === 'error' || evt.error) {
      const rawMsg = evt.error && (evt.error.message || evt.error.type);
      return sseData({
        error: {
          code: 'server',
          message: sanitizeErrorMessage(rawMsg || 'provider_error', secret),
        },
      });
    }
    const idx = evt.index != null ? evt.index : 0;
    if (evt.type === 'content_block_start') {
      const cb = evt.content_block || {};
      if (cb.type === 'text' && cb.text) {
        return openAIDelta({ content: sanitize(cb.text) });
      }
      if (cb.type === 'tool_use') {
        return openAIDelta({
          tool_calls: [{
            index: idx,
            id: cb.id || ('tool_' + idx),
            type: 'function',
            function: { name: cb.name || '', arguments: '' },
          }],
        });
      }
      return '';
    }
    if (evt.type === 'content_block_delta') {
      const d = evt.delta || {};
      if (d.type === 'text_delta' && d.text) {
        return openAIDelta({ content: sanitize(d.text) });
      }
      if (d.type === 'input_json_delta' && d.partial_json) {
        return openAIDelta({
          tool_calls: [{
            index: idx,
            function: { arguments: sanitize(d.partial_json) },
          }],
        });
      }
      return '';
    }
    if (evt.type === 'message_stop') {
      return emitDone();
    }
    return '';
  }

  function processLine(line) {
    const trimmed = String(line || '').trim();
    if (!trimmed || trimmed.indexOf('data:') !== 0) return '';
    const payload = trimmed.slice(5).trim();
    if (!payload) return '';
    if (p === 'anthropic') {
      if (payload === '[DONE]') return emitDone();
      return processAnthropicPayload(payload);
    }
    if (payload === '[DONE]') return emitDone();
    const safe = sanitize(payload);
    // Verifica que sea JSON antes de reenviarlo; si no, lo descarta.
    try {
      const parsed = JSON.parse(safe);
      if (parsed && parsed.error) {
        const msg = parsed.error.message || parsed.error.type || 'provider_error';
        return sseData({ error: { code: 'server', message: sanitizeErrorMessage(msg, secret) } });
      }
    } catch (e) {
      return '';
    }
    return 'data: ' + safe + '\n\n';
  }

  return {
    write: function (chunk) {
      buffer += chunk == null ? '' : String(chunk);
      const parts = buffer.split(/\r?\n/);
      buffer = parts.pop();
      let out = '';
      for (let i = 0; i < parts.length; i++) out += processLine(parts[i]);
      return out;
    },
    flush: function () {
      let out = '';
      const tail = buffer;
      buffer = '';
      if (tail) out += processLine(tail);
      return out;
    },
  };
}

function isAllowedOrigin(origin, env) {
  if (!origin) return true;
  const o = String(origin).trim();
  const e = env || process.env || {};
  const configured = String(e.AI_PROXY_ALLOWED_ORIGINS || '')
    .split(',').map(function (s) { return s.trim(); }).filter(Boolean);
  if (configured.indexOf(o) !== -1) return true;
  const defaults = [
    'https://maña.com',
    'https://www.maña.com',
    'https://xn--maa-8ma.com',
    'https://www.xn--maa-8ma.com',
    'https://erikmartinjordan.github.io',
  ];
  if (defaults.indexOf(o) !== -1) return true;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(o)) return true;
  return false;
}

function corsHeaders(origin, env) {
  const headers = {
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '3600',
    'Access-Control-Expose-Headers': 'X-AI-Error, X-AI-Quota-Limit, X-AI-Quota-Remaining, X-AI-Quota-Reset',
    'Vary': 'Origin',
  };
  if (origin && isAllowedOrigin(origin, env)) {
    headers['Access-Control-Allow-Origin'] = String(origin);
  }
  return headers;
}

module.exports = {
  DEFAULT_MODELS: DEFAULT_MODELS,
  DEFAULT_DAILY_LIMIT_FREE: DEFAULT_DAILY_LIMIT_FREE,
  DEFAULT_DAILY_LIMIT_PRO: DEFAULT_DAILY_LIMIT_PRO,
  QUOTA_COLLECTION: QUOTA_COLLECTION,
  dayKey: dayKey,
  quotaResetAt: quotaResetAt,
  claimsArePro: claimsArePro,
  dailyLimitForClaims: dailyLimitForClaims,
  reserveQuota: reserveQuota,
  quotaHeaders: quotaHeaders,
  sanitizeErrorMessage: sanitizeErrorMessage,
  providerDefaults: providerDefaults,
  convertAnthropicMessages: convertAnthropicMessages,
  convertAnthropicTools: convertAnthropicTools,
  anthropicToOpenAI: anthropicToOpenAI,
  normalizeProxyRequest: normalizeProxyRequest,
  buildUpstreamRequest: buildUpstreamRequest,
  createProviderStreamTransformer: createProviderStreamTransformer,
  isAllowedOrigin: isAllowedOrigin,
  corsHeaders: corsHeaders,
};
