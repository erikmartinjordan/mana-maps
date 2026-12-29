#!/usr/bin/env node
// ── monthly-report-metrics.js ─────────────────────────────────────────────
// Genera las métricas del informe mensual de Maña Maps desde Firestore.
// Uso:
//   node scripts/tools/monthly-report-metrics.js --month 2026-10
//   node scripts/tools/monthly-report-metrics.js --month 2026-10 --out /tmp/x.json
//   node scripts/tools/monthly-report-metrics.js --month 2026-10 --md-out /tmp/x.md
//
// La salida JSON es la fuente de verdad para el informe editorial. No incluye
// datos personales: solo agregados por país/ciudad y recuentos de eventos.
'use strict';

const fs = require('fs');
const path = require('path');
const { isListed } = require('../lib/gallery-catalog');

const PROJECT = 'mana-maps-pro-f2177';
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
const INTERNAL_CITIES = new Set([
  'cornella de llobregat',
  'sant joan despi',
  'esplugues de llobregat',
  "l'hospitalet de llobregat"
]);
const MONTHS_ES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const SOURCE_LABELS = {
  directo: 'Directo',
  buscadores: 'Buscadores',
  redes: 'Redes sociales',
  interno: 'Navegación interna',
  medios_otros: 'Medios / otros',
  sin_dato: 'Sin dato'
};
const COUNTRY_LABELS = {
  Mexico: 'México',
  'United States': 'Estados Unidos',
  Spain: 'España',
  Germany: 'Alemania',
  Argentina: 'Argentina',
  Colombia: 'Colombia',
  Peru: 'Perú',
  Australia: 'Australia',
  Honduras: 'Honduras',
  Ireland: 'Irlanda',
  Chile: 'Chile',
  Sweden: 'Suecia',
  Venezuela: 'Venezuela',
  Brazil: 'Brasil',
  Canada: 'Canadá',
  France: 'Francia',
  Guatemala: 'Guatemala',
  Ecuador: 'Ecuador',
  'Hong Kong': 'Hong Kong',
  "Côte d'Ivoire": 'Costa de Marfil',
  'United Kingdom': 'Reino Unido',
  Malaysia: 'Malasia'
};

// ── Calidad del tráfico ──────────────────────────────────────────────────
// El +124,9 % de noviembre era casi todo «directo» y la geografía no cuadraba:
// parte de esas sesiones son centros de datos, proxies o automatización. Se
// clasifican con las señales que el propio evento ya trae (ASN/organización y
// flags de ipwho.is, y el bloque `ua` derivado de tracking.js). Nunca hay IPs
// ni user-agent completo. Los navegadores reales que llegan sin geolocalización
// (ipwho.is caído) también cuentan como humanos: el UA es la señal.
const DATACENTER_ASNS = new Set([
  16509, 14618, 8987, 15169, 396982, 19527, 8075, 8068, 12076,
  14061, 16276, 24940, 63949, 8001, 20473, 64515, 13335, 209242,
  51167, 211252, 197540, 12876, 60781, 200651, 9009, 9002, 60068,
  212238, 132203, 45090, 45102, 37963, 31898, 46606, 32244, 26347,
  29802, 46844, 199524, 204601, 49434
]);
const DATACENTER_ORG_RE = /amazon (?:technologies|data services)|amazonaws|aws |google cloud|google llc|googleusercontent|microsoft azure|azure |digitalocean|ovh |ovh\.|hetzner|linode|akamai|cloudflare|vultr|choopa|contabo|leaseweb|oracle cloud|alibaba|aliyun|tencent|m247|datacamp|cdn77|fastly|netcup|scaleway|hostinger|hosting|data ?cent(?:er|re)|server ?farm|\bvpn\b|\bproxy\b|colocation/i;

function locationOf(event) {
  const p = paramsOf(event);
  return p.location && typeof p.location === 'object' ? p.location : null;
}

function uaOf(event) {
  const p = paramsOf(event);
  return p.ua && typeof p.ua === 'object' ? p.ua : null;
}

// Devuelve `automated`, `datacenter`, `human` o `unclassified` (eventos
// antiguos sin ASN ni UA: no se pueden separar, así que se informan aparte en
// lugar de contarlos como lectores).
function trafficKind(event) {
  const loc = locationOf(event);
  const ua = uaOf(event);
  if (ua && (ua.webdriver === true || ua.headless === true)) return 'automated';
  if (loc) {
    if (loc.hosting === true || loc.proxy === true || loc.tor === true || loc.vpn === true) return 'datacenter';
    if (loc.asn !== undefined && loc.asn !== null && DATACENTER_ASNS.has(Number(loc.asn))) return 'datacenter';
    if (loc.org && DATACENTER_ORG_RE.test(String(loc.org))) return 'datacenter';
  }
  if ((loc && (loc.asn !== undefined || loc.org)) || ua) return 'human';
  return 'unclassified';
}

function usage() {
  console.log(`Uso: node scripts/tools/monthly-report-metrics.js [--month YYYY-MM] [--out FILE] [--md-out FILE]\n\n  --month    Mes a analizar (por defecto, el mes anterior)\n  --out      Guarda el JSON en FILE\n  --md-out   Guarda un esqueleto Markdown en FILE\n  --help     Muestra esta ayuda`);
}

function parseArgs(argv) {
  const args = { month: null, out: null, mdOut: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') { usage(); process.exit(0); }
    if (a === '--month') { args.month = argv[++i]; continue; }
    if (a === '--out') { args.out = argv[++i]; continue; }
    if (a === '--md-out') { args.mdOut = argv[++i]; continue; }
    throw new Error(`Argumento desconocido: ${a}`);
  }
  return args;
}

function previousMonth(now = new Date()) {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function monthInfo(month) {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new Error(`Mes inválido: ${month}. Usa YYYY-MM.`);
  const [y, m] = month.split('-').map(Number);
  if (m < 1 || m > 12) throw new Error(`Mes inválido: ${month}`);
  const start = new Date(Date.UTC(y, m - 1, 1));
  const end = new Date(Date.UTC(y, m, 1));
  const prevStart = new Date(Date.UTC(y, m - 2, 1));
  const prevEnd = start;
  const prevMonth = `${prevStart.getUTCFullYear()}-${String(prevStart.getUTCMonth() + 1).padStart(2, '0')}`;
  return {
    month,
    label: `${MONTHS_ES[m - 1]} de ${y}`,
    year: y,
    monthNumber: m,
    start,
    end,
    prevStart,
    prevEnd,
    prevMonth,
    days: (end - start) / 86400000
  };
}

function readApiKey() {
  if (process.env.MANA_FIREBASE_API_KEY) return process.env.MANA_FIREBASE_API_KEY;
  const cfg = path.join(process.cwd(), 'site', 'js', 'firebase-config.local.js');
  if (!fs.existsSync(cfg)) throw new Error(`No encuentro ${cfg}. Ejecuta desde la raíz del repo o define MANA_FIREBASE_API_KEY.`);
  const text = fs.readFileSync(cfg, 'utf8');
  const m = text.match(/"pro"[\s\S]*?"apiKey"\s*:\s*"([^"]+)"/);
  if (!m) throw new Error('No encuentro la apiKey de producción en site/js/firebase-config.local.js');
  return m[1];
}

function decodeValue(v) {
  if (v === null || v === undefined) return null;
  if ('nullValue' in v) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('booleanValue' in v) return v.booleanValue;
  if ('timestampValue' in v) return v.timestampValue;
  if ('mapValue' in v) {
    const out = {};
    for (const [k, value] of Object.entries(v.mapValue.fields || {})) out[k] = decodeValue(value);
    return out;
  }
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(decodeValue);
  return null;
}

function decodeDoc(doc) {
  const out = { _id: doc.name.split('/').pop() };
  for (const [k, v] of Object.entries(doc.fields || {})) out[k] = decodeValue(v);
  return out;
}

async function fetchCollection(apiKey, collection, { orderBy = '', pageSize = 1000 } = {}) {
  const docs = [];
  let pageToken = null;
  while (true) {
    const params = new URLSearchParams({ key: apiKey, pageSize: String(pageSize) });
    if (orderBy) params.set('orderBy', orderBy);
    if (pageToken) params.set('pageToken', pageToken);
    const url = `${BASE}/${collection}?${params.toString()}`;
    const res = await fetch(url);
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`Firestore ${collection}: HTTP ${res.status} ${body.slice(0, 200)}`);
    }
    const data = await res.json();
    const batch = data.documents || [];
    for (const doc of batch) docs.push(decodeDoc(doc));
    pageToken = data.nextPageToken || null;
    if (!pageToken || batch.length === 0) break;
  }
  return docs;
}

function paramsOf(event) {
  return event.params && typeof event.params === 'object' ? event.params : {};
}

function eventDate(event) {
  return new Date(event.timestamp);
}

function isInternal(event) {
  const p = paramsOf(event);
  const loc = p.location && typeof p.location === 'object' ? p.location : {};
  const city = String(loc.city || '').trim().toLowerCase();
  const ref = String(p.referrer || '').toLowerCase();
  return INTERNAL_CITIES.has(city) || ref.includes('127.0.0.1') || ref.includes('localhost');
}

function refCategory(referrer) {
  if (referrer === undefined || referrer === null) return 'sin_dato';
  const r = String(referrer).trim();
  if (!r) return 'directo';
  let host = '';
  try { host = new URL(r).hostname.toLowerCase(); } catch (_) { return 'otros'; }
  if (host.includes('xn--maa-8ma.com') || host.includes('maña.com')) return 'interno';
  if (['google.', 'bing.com', 'duckduckgo', 'yandex', 'ecosia', 'search.brave', 'yahoo.'].some((x) => host.includes(x))) return 'buscadores';
  if (['x.com', 'twitter.com', 't.co', 'linkedin', 'reddit', 'facebook', 'instagram', 'tiktok', 'youtube', 'threads', 'mastodon', 'bsky'].some((x) => host.includes(x))) return 'redes';
  return 'medios_otros';
}

function hostOf(referrer) {
  try { return new URL(String(referrer)).hostname.toLowerCase(); } catch (_) { return ''; }
}

function pct(n, d) {
  return d ? Math.round((n / d) * 1000) / 10 : 0;
}

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round(((sorted[mid - 1] + sorted[mid]) / 2) * 10) / 10;
}

function dayKey(date) {
  return date.toISOString().slice(0, 10);
}

function mondayKey(date) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() - day + 1);
  return d.toISOString().slice(0, 10);
}

function inRange(event, start, end) {
  const t = eventDate(event);
  return t >= start && t < end;
}

function topCounts(items, limit = 20) {
  const map = new Map();
  for (const item of items) {
    const key = item === undefined || item === null || item === '' ? 'sin_dato' : String(item);
    map.set(key, (map.get(key) || 0) + 1);
  }
  return [...map.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([name, count]) => ({ name, count }));
}

function countEvents(events, name) {
  return events.filter((e) => e.name === name).length;
}

function buildReport(month, events, maps) {
  const info = monthInfo(month);
  const monthEvents = events.filter((e) => inRange(e, info.start, info.end));
  const prevEvents = events.filter((e) => inRange(e, info.prevStart, info.prevEnd));
  const monthSessions = monthEvents.filter((e) => e.name === 'sessionstart');
  const prevSessions = prevEvents.filter((e) => e.name === 'sessionstart');

  const internal = monthSessions.filter(isInternal);
  const external = monthSessions.filter((e) => !isInternal(e));
  const prevExternal = prevSessions.filter((e) => !isInternal(e));
  const prevInternal = prevSessions.filter(isInternal);

  // Clasificación de tráfico (directiva 2026-12, prioridad 1). El denominador
  // «humano estimado» quita bots y centros de datos; el reparto de fuentes y el
  // % de directo se recalculan sobre él sin romper las claves históricas.
  const externalKinds = external.map((e) => trafficKind(e));
  const prevExternalKinds = prevExternal.map((e) => trafficKind(e));
  const countKind = (kinds, kind) => kinds.filter((k) => k === kind).length;
  const automatedCount = countKind(externalKinds, 'automated');
  const datacenterCount = countKind(externalKinds, 'datacenter');
  const unclassifiedCount = countKind(externalKinds, 'unclassified');
  const humanVerifiedCount = countKind(externalKinds, 'human');
  const suspectCount = automatedCount + datacenterCount;
  const humanEstimatedCount = external.length - suspectCount;
  const prevSuspectCount = countKind(prevExternalKinds, 'automated') + countKind(prevExternalKinds, 'datacenter');
  const prevHumanEstimatedCount = prevExternal.length - prevSuspectCount;
  const humanDeltaPct = prevHumanEstimatedCount
    ? Math.round(((humanEstimatedCount - prevHumanEstimatedCount) / prevHumanEstimatedCount) * 1000) / 10
    : null;

  // Mismas categorías de fuente, pero solo con tráfico humano aceptado.
  const humanSessions = external.filter((e, i) => externalKinds[i] !== 'automated' && externalKinds[i] !== 'datacenter');
  const humanAttributable = humanSessions.filter((e) => 'referrer' in paramsOf(e));
  const humanSourceCategories = topCounts(humanAttributable.map((e) => refCategory(paramsOf(e).referrer)), 10);
  const humanDirectCount = humanAttributable.filter((e) => refCategory(paramsOf(e).referrer) === 'directo').length;
  const humanSearchCount = humanAttributable.filter((e) => refCategory(paramsOf(e).referrer) === 'buscadores').length;

  const automatedSessions = external.filter((e, i) => externalKinds[i] === 'automated');
  const datacenterSessions = external.filter((e, i) => externalKinds[i] === 'datacenter');
  const asnTop = topCounts(external.map((e) => {
    const loc = locationOf(e);
    if (!loc || loc.asn === undefined || loc.asn === null) return null;
    return `AS${loc.asn}${loc.org ? ` ${loc.org}` : ''}`;
  }).filter(Boolean), 12);
  const orgTop = topCounts(external.map((e) => (locationOf(e) || {}).org || null).filter(Boolean), 12);

  const dailyExternal = [];
  for (let d = new Date(info.start); d < info.end; d.setUTCDate(d.getUTCDate() + 1)) {
    const key = dayKey(d);
    dailyExternal.push({ date: key, count: external.filter((e) => dayKey(eventDate(e)) === key).length });
  }

  const weekStarts = new Map();
  for (const e of monthSessions) {
    const wk = mondayKey(eventDate(e));
    if (!weekStarts.has(wk)) weekStarts.set(wk, { week: wk, total: 0, external: 0, internal: 0 });
    const row = weekStarts.get(wk);
    row.total++;
    if (isInternal(e)) row.internal++; else row.external++;
  }
  const weekly = [...weekStarts.values()].sort((a, b) => a.week.localeCompare(b.week));

  const attributable = external.filter((e) => 'referrer' in paramsOf(e));
  const sourceCategories = topCounts(attributable.map((e) => refCategory(paramsOf(e).referrer)), 10);
  const searchHosts = topCounts(attributable
    .filter((e) => refCategory(paramsOf(e).referrer) === 'buscadores')
    .map((e) => hostOf(paramsOf(e).referrer)), 20);
  const socialHosts = topCounts(attributable
    .filter((e) => refCategory(paramsOf(e).referrer) === 'redes')
    .map((e) => hostOf(paramsOf(e).referrer)), 20);

  const geolocated = external.filter((e) => paramsOf(e).location && paramsOf(e).location.country);
  const countries = topCounts(geolocated.map((e) => paramsOf(e).location.country), 20);
  const langEvents = external.filter((e) => paramsOf(e).lang !== undefined);
  const languages = topCounts(langEvents.map((e) => paramsOf(e).lang || 'sin_dato'), 10).filter((x) => x.name !== 'sin_dato');
  const languagesUnknown = langEvents.filter((e) => !paramsOf(e).lang).length;
  const paths = topCounts(external.map((e) => {
    const raw = paramsOf(e).path;
    if (!raw) return 'sin_dato';
    try { return new URL(raw, 'https://maña.com').pathname || 'sin_dato'; } catch (_) { return 'sin_dato'; }
  }), 20);

  // Solo fichas del catálogo (isPublished sin unlisted): los enlaces
  // compartidos se publican por URL pero no son mapas de la galería y
  // inflarían `published` y `zero_views` del informe.
  const published = maps.filter(isListed);
  const featureCounts = published.map((m) => Number(m.featureCount) || 0);
  const views = published.map((m) => Number(m.views) || 0);
  const likes = published.map((m) => Number(m.likes) || 0);
  const createdAtMonth = published.filter((m) => String(m.createdAt || '').startsWith(month)).length;
  const topMaps = [...published]
    .sort((a, b) => (Number(b.views) || 0) - (Number(a.views) || 0))
    .slice(0, 12)
    .map((m) => ({
      slug: m.slug || m._id,
      title: m.title || m.name || m.slug || m._id,
      views: Number(m.views) || 0,
      likes: Number(m.likes) || 0,
      featureCount: Number(m.featureCount) || 0
    }));

  const eventNames = ['sessionstart', 'chatmessage', 'mapview', 'featuredrawn', 'export', 'share', 'signup', 'profile_created',
    'pdf_open', 'pdf_template', 'pdf_frame', 'pdf_error', 'article_map_click'];
  const productEvents = Object.fromEntries(eventNames.map((name) => [name, {
    month: countEvents(monthEvents, name),
    previous_month: countEvents(prevEvents, name),
    all_time: countEvents(events, name)
  }]));

  const newsMonth = monthSessions.filter((e) => ['news', 'news_index', 'blog', 'blog_index'].includes(paramsOf(e).contentType));
  const newsExternal = external.filter((e) => ['news', 'news_index', 'blog', 'blog_index'].includes(paramsOf(e).contentType));
  const newsSlugs = topCounts(newsMonth
    .filter((e) => paramsOf(e).contentType === 'news')
    .map((e) => paramsOf(e).slug || paramsOf(e).title || 'sin_slug'), 20);

  // Clic artículo→mapa: el evento `article_map_click` que emite tracking.js en
  // los artículos de News. La conversión se calcula sobre las sesiones
  // externas en artículos, que es el denominador que usa el informe mensual.
  const articleSessionsExternal = newsExternal.filter((e) => paramsOf(e).contentType === 'news').length;
  const mapClicks = monthEvents.filter((e) => e.name === 'article_map_click');
  const mapClicksWithArticle = mapClicks.filter((e) => paramsOf(e).slug);
  const mapClickConversionPct = articleSessionsExternal
    ? Math.round((mapClicksWithArticle.length / articleSessionsExternal) * 1000) / 10
    : 0;

  // ── Vistas de mapa por origen ──
  // `mapview` se emite en cuatro sitios: ficha (`/gallery/?slug=`), landing
  // estática, mapa embebido de News (`/map/?embed=1&gallery=`) y editor/visor
  // (`/map/?gallery=`). `placement` identifica el origen; los eventos antiguos
  // sin `placement` caen a `source` para no perder la serie histórica.
  const mapviewOrigin = (e) => {
    const p = paramsOf(e);
    return p.placement || p.source || 'sin_dato';
  };
  const monthMapviews = monthEvents.filter((e) => e.name === 'mapview');
  const prevMonthMapviews = prevEvents.filter((e) => e.name === 'mapview');

  // ── Compartir ──
  // `share` pasó de 17 en octubre a 0 en noviembre. Se publica el desglose por
  // fuente y red de ambos meses para distinguir «nadie compartió» de «la
  // instrumentación dejó de emitir» (en la galería tracking.js carga en idle).
  const monthShares = monthEvents.filter((e) => e.name === 'share');
  const prevMonthShares = prevEvents.filter((e) => e.name === 'share');

  const coverage = {
    sessions: monthSessions.length,
    path: monthSessions.filter((e) => paramsOf(e).path !== undefined).length,
    referrer: monthSessions.filter((e) => 'referrer' in paramsOf(e)).length,
    location: monthSessions.filter((e) => paramsOf(e).location).length,
    asn: monthSessions.filter((e) => {
      const loc = locationOf(e);
      return loc && loc.asn !== undefined && loc.asn !== null;
    }).length,
    ua: monthSessions.filter((e) => !!uaOf(e)).length,
    lang: monthSessions.filter((e) => paramsOf(e).lang !== undefined).length
  };

  const prevExternalCount = prevExternal.length;
  const externalDeltaPct = prevExternalCount ? Math.round(((external.length - prevExternalCount) / prevExternalCount) * 1000) / 10 : null;

  return {
    generated_at: new Date().toISOString(),
    timezone: 'UTC',
    period: {
      month: info.month,
      label: info.label,
      start: info.start.toISOString(),
      end: info.end.toISOString(),
      days: info.days,
      previous_month: info.prevMonth
    },
    methodology: {
      session: 'Evento sessionstart (carga de página), no usuario único.',
      internal_filter: 'Excluye ciudades del entorno de desarrollo y referrers localhost/127.0.0.1.',
      traffic_quality: 'Cada sesión externa se clasifica con señales del propio evento: user-agent derivado (`ua.webdriver`, `ua.headless`), ASN/organización y flags hosting/proxy/VPN/Tor de ipwho.is. Nunca se guardan IPs ni el user-agent completo. `human_estimated` = externas − (automatizado + centro de datos); los eventos antiguos sin señales quedan en `unclassified`.',
      human_baseline: 'El reparto de fuentes y el % de directo se publican dos veces: sobre sesiones externas (histórico) y sobre sesiones humanas estimadas (`sources.human_categories`, `sources.human_direct_pct`), que es la referencia para la métrica mensual.',
      attribution: 'Solo se atribuyen fuentes en sesiones externas con campo referrer.',
      location: 'Agregado por país; no se guardan IPs.',
      share: '`share` se emite al copiar/compartir en la galería y en las landings. La galería carga tracking.js en idle y encola los eventos previos, así que el desglose por fuente sirve para distinguir falta de uso de fallo de instrumentación.',
      mapview: '`mapview` cuenta una vista de mapa por sesión y slug. `placement` separa los orígenes: `gallery_slug` (ficha /gallery/?slug=), `static_landing` (/gallery/<slug>/), `news_embed` (mapa embebido de News /map/?embed=1&gallery=) y `editor` (/map/?gallery=). En eventos anteriores a 2026-12-29 se usa `source` como origen.',
      article_map_conversion: 'Clics `article_map_click` divididos entre sesiones externas en artículos de News; un clic cuenta aunque la landing se abra en otra pestaña.',
      caveat: 'Cobertura parcial: no hay usuarios únicos ni duración de sesión.'
    },
    sessions: {
      total: monthSessions.length,
      internal: internal.length,
      external: external.length,
      previous_external: prevExternalCount,
      previous_internal: prevInternal.length,
      external_delta_pct: externalDeltaPct,
      human_estimated: humanEstimatedCount,
      previous_human_estimated: prevHumanEstimatedCount,
      human_delta_pct: humanDeltaPct,
      external_per_day: info.days ? Math.round((external.length / info.days) * 10) / 10 : 0,
      external_median_daily: median(dailyExternal.map((d) => d.count)),
      daily: dailyExternal,
      weekly: weekly
    },
    // Calidad del tráfico: cuánto de lo «externo» no es un lector.
    traffic_quality: {
      automated: automatedCount,
      datacenter: datacenterCount,
      suspect: suspectCount,
      suspect_pct: pct(suspectCount, external.length),
      human_verified: humanVerifiedCount,
      human_estimated: humanEstimatedCount,
      unclassified: unclassifiedCount,
      previous_suspect: prevSuspectCount,
      signals: {
        with_asn: external.filter((e) => {
          const loc = locationOf(e);
          return loc && loc.asn !== undefined && loc.asn !== null;
        }).length,
        with_ua: external.filter((e) => !!uaOf(e)).length,
        with_hosting_flag: external.filter((e) => {
          const loc = locationOf(e);
          return loc && loc.hosting === true;
        }).length,
        with_vpn_or_proxy: external.filter((e) => {
          const loc = locationOf(e);
          return loc && (loc.vpn === true || loc.proxy === true || loc.tor === true);
        }).length
      },
      automated_paths: topCounts(automatedSessions.map((e) => {
        const raw = paramsOf(e).path;
        if (!raw) return 'sin_dato';
        try { return new URL(raw, 'https://maña.com').pathname || 'sin_dato'; } catch (_) { return 'sin_dato'; }
      }), 10),
      datacenter_paths: topCounts(datacenterSessions.map((e) => {
        const raw = paramsOf(e).path;
        if (!raw) return 'sin_dato';
        try { return new URL(raw, 'https://maña.com').pathname || 'sin_dato'; } catch (_) { return 'sin_dato'; }
      }), 10),
      top_asns: asnTop,
      top_orgs: orgTop
    },
    sources: {
      external_sessions: external.length,
      with_referrer: attributable.length,
      without_referrer: external.length - attributable.length,
      categories: sourceCategories.map((x) => ({ ...x, label: SOURCE_LABELS[x.name] || x.name, pct: pct(x.count, attributable.length) })),
      // Reparto sobre tráfico humano: es el que responde a «¿el directo baja del
      // 60 %?» sin que lo infle un centro de datos.
      human_sessions: humanSessions.length,
      human_with_referrer: humanAttributable.length,
      human_categories: humanSourceCategories.map((x) => ({ ...x, label: SOURCE_LABELS[x.name] || x.name, pct: pct(x.count, humanAttributable.length) })),
      human_direct_pct: pct(humanDirectCount, humanAttributable.length),
      human_search_pct: pct(humanSearchCount, humanAttributable.length),
      search_hosts: searchHosts,
      social_hosts: socialHosts
    },
    markets: {
      external_sessions: external.length,
      geolocated: geolocated.length,
      unknown: external.length - geolocated.length,
      countries: countries.map((x) => ({ ...x, label: COUNTRY_LABELS[x.name] || x.name, pct: pct(x.count, geolocated.length) })),
      languages: languages.map((x) => ({ ...x, pct: pct(x.count, langEvents.length) })),
      languages_unknown: languagesUnknown
    },
    top_pages: paths,
    catalog: {
      docs: maps.length,
      published: published.length,
      feature_count_total: featureCounts.reduce((a, b) => a + b, 0),
      feature_count_median: median(featureCounts),
      feature_count_max: featureCounts.length ? Math.max(...featureCounts) : 0,
      missing_source: published.filter((m) => !m.dataSource).length,
      missing_date: published.filter((m) => !m.dataDate).length,
      missing_legend_key: published.filter((m) => !m.legendKey).length,
      created_this_month: createdAtMonth,
      views_total: views.reduce((a, b) => a + b, 0),
      likes_total: likes.reduce((a, b) => a + b, 0),
      zero_views: views.filter((v) => v === 0).length,
      top_maps: topMaps
    },
    product_events: productEvents,
    mapviews: {
      month: monthMapviews.length,
      previous_month: prevMonthMapviews.length,
      all_time: events.filter((e) => e.name === 'mapview').length,
      this_month_by_origin: topCounts(monthMapviews.map(mapviewOrigin), 10),
      previous_month_by_origin: topCounts(prevMonthMapviews.map(mapviewOrigin), 10),
      this_month_by_slug: topCounts(monthMapviews.map((e) => paramsOf(e).slug), 20),
      previous_month_by_slug: topCounts(prevMonthMapviews.map((e) => paramsOf(e).slug), 20)
    },
    shares: {
      month: monthShares.length,
      previous_month: prevMonthShares.length,
      all_time: events.filter((e) => e.name === 'share').length,
      this_month_by_source: topCounts(monthShares.map((e) => paramsOf(e).source), 10),
      previous_month_by_source: topCounts(prevMonthShares.map((e) => paramsOf(e).source), 10),
      this_month_by_network: topCounts(monthShares.map((e) => paramsOf(e).network), 10),
      previous_month_by_network: topCounts(prevMonthShares.map((e) => paramsOf(e).network), 10)
    },
    news: {
      sessions_total: newsMonth.length,
      sessions_external: newsExternal.length,
      index_sessions_external: newsExternal.filter((e) => paramsOf(e).contentType === 'news_index').length,
      article_sessions_external: articleSessionsExternal,
      articles: newsSlugs,
      map_clicks: mapClicksWithArticle.length,
      map_clicks_previous_month: prevEvents.filter((e) => e.name === 'article_map_click').length,
      map_click_conversion_pct: mapClickConversionPct,
      map_click_placements: topCounts(mapClicksWithArticle.map((e) => paramsOf(e).placement), 10),
      map_click_targets: topCounts(mapClicksWithArticle.map((e) => paramsOf(e).target), 20),
      map_click_articles: topCounts(mapClicksWithArticle.map((e) => paramsOf(e).slug), 20)
    },
    coverage
  };
}

function markdownSkeleton(report) {
  const s = report.sessions;
  const c = report.catalog;
  const lines = [];
  lines.push('---');
  lines.push(`month: ${report.period.month}`);
  lines.push(`generated: ${report.generated_at.slice(0, 10)}`);
  lines.push('status: draft');
  lines.push('---');
  lines.push('');
  lines.push(`# Informe mensual — ${report.period.label}`);
  lines.push('');
  lines.push(`Generado: ${report.generated_at}`);
  lines.push(`Periodo: ${report.period.start.slice(0, 10)} → ${report.period.end.slice(0, 10)} (UTC)`);
  lines.push('');
  lines.push('## Métricas clave');
  lines.push('');
  lines.push('| Métrica | Valor |');
  lines.push('|---|---:|');
  lines.push(`| Sesiones externas | ${s.external} |`);
  lines.push(`| Sesiones internas/QA | ${s.internal} |`);
  lines.push(`| Sesiones humanas estimadas | ${s.human_estimated ?? 0} |`);
  lines.push(`| Sospechosas (automatizado + centro de datos) | ${report.traffic_quality ? report.traffic_quality.suspect : 0} (${report.traffic_quality ? report.traffic_quality.suspect_pct : 0}%) |`);
  lines.push(`| Mediana diaria externa | ${s.external_median_daily} |`);
  lines.push(`| Variación vs mes anterior | ${s.external_delta_pct === null ? 'n/d' : `${s.external_delta_pct}%`} |`);
  lines.push(`| Variación de tráfico humano | ${s.human_delta_pct === null || s.human_delta_pct === undefined ? 'n/d' : `${s.human_delta_pct}%`} |`);
  lines.push(`| Mapas publicados | ${c.published} |`);
  lines.push(`| Geometrías | ${c.feature_count_total} |`);
  lines.push(`| Visitas acumuladas a mapas | ${c.views_total} |`);
  lines.push(`| Me gusta | ${c.likes_total} |`);
  lines.push('');
  if (report.traffic_quality) {
    lines.push('## Calidad del tráfico');
    lines.push('');
    lines.push('| Clasificación | Sesiones |');
    lines.push('|---|---:|');
    lines.push(`| Humano verificado | ${report.traffic_quality.human_verified} |`);
    lines.push(`| Automatizado | ${report.traffic_quality.automated} |`);
    lines.push(`| Centro de datos / proxy | ${report.traffic_quality.datacenter} |`);
    lines.push(`| Sin clasificar (eventos sin señales) | ${report.traffic_quality.unclassified} |`);
    lines.push('');
    lines.push(`Señales disponibles: ${report.traffic_quality.signals.with_asn} sesiones con ASN y ${report.traffic_quality.signals.with_ua} con user-agent.`);
    lines.push('');
  }
  lines.push('## Fuentes');
  lines.push('');
  lines.push('| Fuente | Sesiones | % atribuible | % sobre humano |');
  lines.push('|---|---:|---:|---:|');
  for (const row of report.sources.categories) {
    const human = (report.sources.human_categories || []).find((h) => h.name === row.name);
    lines.push(`| ${row.label || row.name} | ${row.count} | ${row.pct}% | ${human ? `${human.pct}%` : '—'} |`);
  }
  lines.push('');
  lines.push(`Directo sobre tráfico humano: ${report.sources.human_direct_pct ?? 0}% · Buscadores sobre tráfico humano: ${report.sources.human_search_pct ?? 0}%`);
  lines.push('');
  lines.push('## Mercados');
  lines.push('');
  lines.push('| País | Sesiones | % geolocalizado |');
  lines.push('|---|---:|---:|');
  for (const row of report.markets.countries.slice(0, 8)) lines.push(`| ${row.label || row.name} | ${row.count} | ${row.pct}% |`);
  lines.push('');
  lines.push('## News → mapa');
  lines.push('');
  lines.push('| Métrica | Valor |');
  lines.push('|---|---:|');
  lines.push(`| Sesiones externas en artículos | ${report.news.article_sessions_external} |`);
  lines.push(`| Clics artículo→mapa | ${report.news.map_clicks} (mes anterior: ${report.news.map_clicks_previous_month}) |`);
  lines.push(`| Conversión artículo→mapa | ${report.news.map_click_conversion_pct}% |`);
  lines.push('');
  if (report.news.map_click_placements.length) {
    lines.push('| Colocación del CTA | Clics |');
    lines.push('|---|---:|');
    for (const row of report.news.map_click_placements) lines.push(`| ${row.name} | ${row.count} |`);
    lines.push('');
  }
  if (report.mapviews) {
    lines.push('## Vistas de mapa');
    lines.push('');
    lines.push('| Métrica | Valor |');
    lines.push('|---|---:|');
    lines.push(`| Vistas del mes | ${report.mapviews.month} (mes anterior: ${report.mapviews.previous_month}) |`);
    lines.push('');
    if (report.mapviews.this_month_by_origin.length || report.mapviews.previous_month_by_origin.length) {
      lines.push('| Origen | Este mes | Mes anterior |');
      lines.push('|---|---:|---:|');
      const names = new Set([
        ...report.mapviews.this_month_by_origin.map((r) => r.name),
        ...report.mapviews.previous_month_by_origin.map((r) => r.name)
      ]);
      for (const name of names) {
        const now = report.mapviews.this_month_by_origin.find((r) => r.name === name);
        const before = report.mapviews.previous_month_by_origin.find((r) => r.name === name);
        lines.push(`| ${name} | ${now ? now.count : 0} | ${before ? before.count : 0} |`);
      }
      lines.push('');
    }
  }
  if (report.shares) {
    lines.push('## Compartir');
    lines.push('');
    lines.push('| Métrica | Valor |');
    lines.push('|---|---:|');
    lines.push(`| Shares del mes | ${report.shares.month} (mes anterior: ${report.shares.previous_month}) |`);
    lines.push('');
    // El desglose por fuente y por red permite explicar una caída (17 → 0) sin
    // confundir falta de uso con un fallo de instrumentación.
    const shareBreakdown = (label, nowRows, beforeRows) => {
      if (!nowRows.length && !beforeRows.length) return;
      lines.push(`| ${label} | Este mes | Mes anterior |`);
      lines.push('|---|---:|---:|');
      const names = new Set([...nowRows.map((r) => r.name), ...beforeRows.map((r) => r.name)]);
      for (const name of names) {
        const now = nowRows.find((r) => r.name === name);
        const before = beforeRows.find((r) => r.name === name);
        lines.push(`| ${name} | ${now ? now.count : 0} | ${before ? before.count : 0} |`);
      }
      lines.push('');
    };
    shareBreakdown('Fuente', report.shares.this_month_by_source, report.shares.previous_month_by_source);
    shareBreakdown('Red', report.shares.this_month_by_network, report.shares.previous_month_by_network);
  }
  lines.push('## Lectura');
  lines.push('');
  lines.push('<!-- 3-5 bullets con la interpretación. No repitas la tabla. -->');
  lines.push('');
  lines.push('## Prioridades para el próximo mes');
  lines.push('');
  lines.push('1. <!-- Prioridad 1, con métrica de éxito. -->');
  lines.push('2. <!-- Prioridad 2, con métrica de éxito. -->');
  lines.push('3. <!-- Prioridad 3, con métrica de éxito. -->');
  lines.push('');
  lines.push('## Instrucciones por rol');
  lines.push('');
  lines.push('- ideator: <!-- qué debe proponer o evitar. -->');
  lines.push('- mapmaker: <!-- qué mapas hacer o si hay que pausar producción. -->');
  lines.push('- blogger: <!-- qué ángulos cubrir y qué no. -->');
  lines.push('- reviewer: <!-- qué debe vigilar. -->');
  lines.push('');
  lines.push('## Fuente de datos');
  lines.push('');
  lines.push('`scripts/tools/monthly-report-metrics.js` sobre Firestore (`events` y `maps`).');
  return `${lines.join('\n')}\n`;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const month = args.month || previousMonth();
  const info = monthInfo(month);
  const apiKey = readApiKey();
  const [events, maps] = await Promise.all([
    fetchCollection(apiKey, 'events', { orderBy: 'timestamp desc' }),
    fetchCollection(apiKey, 'maps', { pageSize: 300 })
  ]);
  const report = buildReport(month, events, maps);
  const json = `${JSON.stringify(report, null, 2)}\n`;
  if (args.out) {
    fs.mkdirSync(path.dirname(path.resolve(args.out)), { recursive: true });
    fs.writeFileSync(args.out, json);
    console.error(`JSON: ${args.out}`);
  } else {
    process.stdout.write(json);
  }
  if (args.mdOut) {
    fs.mkdirSync(path.dirname(path.resolve(args.mdOut)), { recursive: true });
    fs.writeFileSync(args.mdOut, markdownSkeleton(report));
    console.error(`Markdown: ${args.mdOut}`);
  }
  console.error(`Informe ${info.month}: ${report.sessions.external} sesiones externas, ${report.sessions.internal} internas.`);
}

if (require.main === module) {
  main().catch((err) => {
    console.error(`\nError: ${err.message}\n`);
    process.exit(1);
  });
}

module.exports = { buildReport, markdownSkeleton, monthInfo, previousMonth, isInternal, refCategory, trafficKind };
