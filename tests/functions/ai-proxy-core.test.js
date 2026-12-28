// Pruebas Node de la lógica pura del proxy de IA (AI-17).
// Se ejecutan con `node --test tests/functions/ai-proxy-core.test.js` y
// también desde Playwright (sin emuladores ni credenciales).
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../../functions/ai-proxy-core.js');

function makeFakeDb() {
  const docs = new Map();
  return {
    _docs: docs,
    collection(name) {
      return {
        doc(id) {
          const key = name + '/' + id;
          return { key, id, collection: name };
        },
      };
    },
    async runTransaction(fn) {
      const tx = {
        async get(ref) {
          const data = docs.get(ref.key);
          return {
            exists: data != null,
            data: () => (data ? JSON.parse(JSON.stringify(data)) : undefined),
          };
        },
        set(ref, value) {
          docs.set(ref.key, Object.assign({}, docs.get(ref.key) || {}, value));
        },
      };
      return fn(tx);
    },
  };
}

test('quota is applied per uid, resets on a new UTC day and never exceeds the limit', async () => {
  const db = makeFakeDb();
  const day1 = new Date('2026-12-28T10:00:00Z');

  let r;
  for (let i = 1; i <= 3; i++) {
    r = await core.reserveQuota(db, 'user-a', { limit: 3, now: day1 });
    assert.equal(r.allowed, true);
    assert.equal(r.used, i);
    assert.equal(r.remaining, 3 - i);
  }
  assert.equal(r.resetAt, '2026-12-29T00:00:00.000Z');

  const denied = await core.reserveQuota(db, 'user-a', { limit: 3, now: day1 });
  assert.equal(denied.allowed, false);
  assert.equal(denied.used, 3);
  assert.equal(denied.remaining, 0);

  // Otro uid tiene su propio contador.
  const other = await core.reserveQuota(db, 'user-b', { limit: 3, now: day1 });
  assert.equal(other.allowed, true);
  assert.equal(other.used, 1);

  // Al cambiar el día UTC el contador vuelve a cero.
  const nextDay = await core.reserveQuota(db, 'user-a', { limit: 3, now: new Date('2026-12-29T00:05:00Z') });
  assert.equal(nextDay.allowed, true);
  assert.equal(nextDay.used, 1);
  assert.equal(nextDay.date, '2026-12-29');

  // El documento queda en la colección aiQuota con la clave por uid.
  assert.ok(db._docs.has('aiQuota/user-a'));
  assert.equal(db._docs.get('aiQuota/user-a').count, 1);
});

test('daily limits depend on verified pro claims and configurable env', () => {
  const env = { AI_DAILY_LIMIT_FREE: '20', AI_DAILY_LIMIT_PRO: '100' };
  assert.equal(core.dailyLimitForClaims({}, env), 20);
  assert.equal(core.dailyLimitForClaims({ pro: true }, env), 100);
  assert.equal(core.dailyLimitForClaims({ plan: 'pro', planStatus: 'active' }, env), 100);
  assert.equal(core.dailyLimitForClaims({ plan: 'pro', planStatus: 'canceled' }, env), 20);
  assert.equal(core.dailyLimitForClaims({ pro: true, proUntil: '2020-01-01T00:00:00Z' }, env, new Date('2026-12-28T00:00:00Z')), 20);
  assert.equal(core.dailyLimitForClaims({}, {}), core.DEFAULT_DAILY_LIMIT_FREE);
  assert.equal(core.dailyLimitForClaims({ pro: true }, {}), core.DEFAULT_DAILY_LIMIT_PRO);
});

test('normalizeProxyRequest keeps only safe fields and strips keys/endpoints', () => {
  const tools = [{ type: 'function', function: { name: 'add_point', description: 'x', parameters: { type: 'object' } } }];
  const res = core.normalizeProxyRequest({
    apiKey: 'sk-should-never-forward',
    endpoint: 'https://evil.example/steal',
    provider: 'custom',
    model: 'whatever',
    messages: [{ role: 'user', content: 'hola' }],
    tools,
    stream: true,
    max_tokens: 99999,
    temperature: 3,
  });
  assert.equal(res.ok, true);
  assert.equal(res.request.apiKey, undefined);
  assert.equal(res.request.endpoint, undefined);
  assert.equal(res.request.provider, undefined);
  assert.equal(res.request.max_tokens, 2048);
  assert.equal(res.request.temperature, 0.3);
  assert.equal(res.request.stream, true);
  assert.equal(res.request.tools.length, 1);
  const serialized = JSON.stringify(res.request);
  assert.equal(serialized.includes('sk-should-never-forward'), false);
  assert.equal(serialized.includes('evil.example'), false);

  const ping = core.normalizeProxyRequest({ ping: true });
  assert.equal(ping.ok, true);
  assert.equal(ping.request.ping, true);
  assert.equal(ping.request.stream, false);
  assert.equal(ping.request.max_tokens, 1);
  assert.deepEqual(ping.request.messages, [{ role: 'user', content: 'ping' }]);

  assert.equal(core.normalizeProxyRequest({}).ok, false);
  assert.equal(core.normalizeProxyRequest({ messages: [] }).ok, false);
  assert.equal(core.normalizeProxyRequest({ messages: 'nope' }).ok, false);
  assert.equal(core.normalizeProxyRequest('not-json').ok, false);
});

test('buildUpstreamRequest keeps the provider key on the server and uses fixed endpoints', () => {
  const key = 'sk-ant-server-secret-123';
  const request = {
    ping: false,
    stream: true,
    max_tokens: 512,
    temperature: 0.2,
    messages: [
      { role: 'system', content: 'sys' },
      { role: 'user', content: 'haz dos cosas' },
      {
        role: 'assistant',
        content: null,
        tool_calls: [
          { id: 'tu_1', type: 'function', function: { name: 'add_point', arguments: '{"place":"Madrid"}' } },
          { id: 'tu_2', type: 'function', function: { name: 'add_point', arguments: '{bad json' } },
        ],
      },
      { role: 'tool', tool_call_id: 'tu_1', content: '{"ok":true}' },
      { role: 'tool', tool_call_id: 'tu_2', content: '{"ok":false}' },
      { role: 'assistant', content: 'hecho' },
    ],
    tools: [{ type: 'function', function: { name: 'add_point', description: 'd', parameters: { type: 'object', properties: {} } } }],
  };

  const req = core.buildUpstreamRequest({ provider: 'anthropic', apiKey: key, request });
  assert.equal(req.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(req.headers['x-api-key'], key);
  assert.equal(req.headers['anthropic-dangerous-direct-browser-access'], undefined);
  assert.equal(req.headers['anthropic-version'], '2023-06-01');
  assert.equal(req.body.stream, true);
  assert.equal(req.body.system, 'sys');
  assert.equal(req.body.tools[0].input_schema.type, 'object');
  assert.equal(req.body.messages[2].role, 'user');
  assert.equal(req.body.messages[2].content.length, 2);
  assert.equal(req.body.messages[2].content[0].type, 'tool_result');
  assert.equal(JSON.stringify(req.body).includes(key), false);

  const openaiKey = 'sk-openai-server-secret-456';
  const openai = core.buildUpstreamRequest({ provider: 'openai', apiKey: openaiKey, request });
  assert.equal(openai.url, 'https://api.openai.com/v1/chat/completions');
  assert.equal(openai.headers.Authorization, 'Bearer ' + openaiKey);
  assert.equal(openai.body.stream, true);
  assert.equal(openai.body.tools[0].function.name, 'add_point');
  assert.equal(JSON.stringify(openai.body).includes(openaiKey), false);

  assert.throws(() => core.buildUpstreamRequest({ provider: 'anthropic', apiKey: '', request }), /missing_server_key/);
  assert.throws(() => core.buildUpstreamRequest({ provider: 'custom', apiKey: 'x', request }), /unsupported_provider/);
});

test('anthropicToOpenAI converts text and tool_use blocks', () => {
  const out = core.anthropicToOpenAI({
    content: [
      { type: 'text', text: 'Hola' },
      { type: 'tool_use', id: 'toolu_1', name: 'add_point', input: { place: 'Madrid' } },
    ],
  });
  assert.equal(out.choices[0].message.content, 'Hola');
  assert.equal(out.choices[0].message.tool_calls[0].id, 'toolu_1');
  assert.equal(out.choices[0].message.tool_calls[0].function.name, 'add_point');
  assert.deepEqual(JSON.parse(out.choices[0].message.tool_calls[0].function.arguments), { place: 'Madrid' });
});

test('Anthropic SSE stream becomes OpenAI-compatible SSE deltas and never leaks the key', () => {
  const secret = 'sk-ant-server-secret-123';
  const tr = core.createProviderStreamTransformer('anthropic', { secret });
  const input = [
    'event: message_start\ndata: {"type":"message_start"}\n\n',
    'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n',
    'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hola"}}\n\n',
    'event: content_block_start\ndata: {"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"toolu_1","name":"add_point","input":{}}}\n\n',
    'event: content_block_delta\ndata: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"{\\"place\\":"}}\n\n',
    'event: content_block_delta\ndata: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"\\"Madrid\\"}"}}\n\n',
    'event: message_stop\ndata: {"type":"message_stop"}\n\n',
  ].join('');
  // Corta a mitad de eventos para probar el buffer.
  let out = '';
  for (let i = 0; i < input.length; i += 37) {
    out += tr.write(input.slice(i, i + 37));
  }
  out += tr.flush();
  assert.ok(out.includes('"content":"Hola"'));
  assert.ok(out.includes('"name":"add_point"'));
  assert.ok(out.includes('"arguments":"{\\"place\\":"'));
  assert.ok(out.includes('"arguments":"\\"Madrid\\"}"'));
  assert.ok(out.includes('data: [DONE]'));
  assert.equal(out.includes(secret), false);

  const errTr = core.createProviderStreamTransformer('anthropic', { secret });
  const errOut = errTr.write('data: {"type":"error","error":{"type":"api_error","message":"bad key ' + secret + '"}}\n\n');
  assert.equal(errOut.includes(secret), false);
  assert.ok(errOut.includes('[redacted]'));
});

test('OpenAI SSE passes through and redacts any reflected secret', () => {
  const secret = 'sk-openai-server-secret-456';
  const tr = core.createProviderStreamTransformer('openai', { secret });
  const out = tr.write('data: {"choices":[{"delta":{"content":"Hola"}}]}\n\n') +
    tr.write('data: {"choices":[{"delta":{"content":" ' + secret + '"}}]}\n\n') +
    tr.write('data: [DONE]\n\n') + tr.flush();
  assert.ok(out.includes('"content":"Hola"'));
  assert.equal(out.includes(secret), false);
  assert.ok(out.includes('[redacted]'));
  assert.ok(out.includes('data: [DONE]'));
});

test('sanitizeErrorMessage strips secrets and OpenAI-style keys', () => {
  const cleaned = core.sanitizeErrorMessage('boom sk-ant-1234567890\nnext line', ['sk-ant-1234567890']);
  assert.equal(cleaned.includes('sk-ant-1234567890'), false);
  assert.equal(cleaned.includes('\n'), false);
  assert.ok(cleaned.includes('[redacted]'));
});

test('CORS allows Maña domains/localhost and configurable origins only', () => {
  assert.equal(core.isAllowedOrigin('https://maña.com', {}), true);
  assert.equal(core.isAllowedOrigin('https://xn--maa-8ma.com', {}), true);
  assert.equal(core.isAllowedOrigin('http://localhost:4175', {}), true);
  assert.equal(core.isAllowedOrigin('https://evil.example', {}), false);
  assert.equal(core.isAllowedOrigin('https://preview.example', { AI_PROXY_ALLOWED_ORIGINS: 'https://preview.example' }), true);
  const headers = core.corsHeaders('https://maña.com', {});
  assert.equal(headers['Access-Control-Allow-Origin'], 'https://maña.com');
  assert.ok(headers['Access-Control-Allow-Headers'].includes('Authorization'));
  assert.ok(headers['Access-Control-Expose-Headers'].includes('X-AI-Quota-Remaining'));
  const quotaHeaders = core.quotaHeaders({ limit: 20, remaining: 19, resetAt: '2026-12-29T00:00:00.000Z' });
  assert.equal(quotaHeaders['X-AI-Quota-Limit'], '20');
  assert.equal(quotaHeaders['X-AI-Quota-Remaining'], '19');
});
