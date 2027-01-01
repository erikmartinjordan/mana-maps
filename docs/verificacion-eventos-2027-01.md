# Verificación en producción de `article_map_click` y `share` — 1 de enero de 2027

Comprobación con sesión real contra producción (`https://xn--maa-8ma.com`)
para saber si los ceros de diciembre eran un fallo de instrumentación o una
ausencia real de uso. El 2026-12 cerró con 54 `mapview`, 420 sesiones externas
en artículos de News, `article_map_click` = 0 en todo el histórico y `share` = 0
(17 históricos, todos del 14 de octubre).

## `article_map_click` (escritorio y móvil)

Se cargó en Chromium real la pieza
`/news/anthropic-bolsa-millones-sin-internet/` con dos contextos: escritorio
(1280×900) y móvil (390×844, UA de iPhone). En ambos se hizo clic real en el
enlace «Ficha del mapa» de `.map-help`
(`/gallery/internet-users-world/`).

- El enlace abre la landing `/gallery/internet-users-world/`.
- `site/js/tracking.js` está enlazado con `defer` en el artículo (no se inyecta
  en `idle` como en la galería), así que el listener de clic ya está registrado.
- En los dos casos se emitió el POST REST `keepalive: true` a
  `https://firestore.googleapis.com/v1/projects/mana-maps-pro-f2177/databases/(default)/documents/events`
  con HTTP 200.
- Documentos persistidos (lectura REST de `events`):
  - `A5kWFkMCfqz4hWjUB5Cu` (escritorio, `2027-01-01T18:01:52.655Z`)
  - `AFBeDNVhcc2dhEW2M2Sy` (móvil, `2027-01-01T18:01:58.642Z`)

Payload en ambos:

```json
{
  "name": "article_map_click",
  "params": {
    "slug": "anthropic-bolsa-millones-sin-internet",
    "mapSlug": "internet-users-world",
    "target": "internet-users-world",
    "kind": "landing",
    "placement": "map_embed",
    "lang": "es",
    "matchesArticle": true
  }
}
```

## `share` (escritorio y móvil)

En las mismas sesiones, ya en
`/gallery/internet-users-world/`, se pulsó el botón «Compartir»
(`[data-share-native]`). Se resolvió la hoja nativa (`navigator.share`) en
ambos contextos; el script `landing-share.js` emitió el POST REST con HTTP 200.

- Documentos persistidos en `events`:
  - `aUIZuimiHUq8zv30JWiY` (escritorio, `2027-01-01T18:03:18.460Z`)
  - `7DT2AB20jnmRs7GPjg3A` (móvil, `2027-01-01T18:03:23.080Z`)
- Payload: `{"network":"native","source":"static_map"}`.

El caso de cola en `idle` de la galería (`/gallery/?slug=…`) y la landing
estática ya está cubierto por `tests/predeploy/traffic-quality.spec.js`
(«gallery ficha queues mapview and share and flushes them when tracking.js
loads» y «static landing sends mapview with placement and share payload to
Analytics»).

## Reglas de Firestore

`firestore.rules` mantiene abierto el `create` anónimo de eventos:

```
match /events/{doc} {
  allow read, write: if true;
}
```

Se comprobó además con la API key pública que un `create` anónimo por REST
devuelve HTTP 200 y persiste el documento (y que el borrado de la prueba de
diagnóstico también se acepta). No hay `permission-denied` en `events`.

## Informe mensual de enero

`node scripts/tools/monthly-report-metrics.js --month 2027-01` sobre Firestore
tras la verificación:

- `product_events.article_map_click`: `month: 2`, `all_time: 2`.
- `shares`: `month: 2`, `all_time: 19` (`source: static_map`, `network: native`).
- `news.map_clicks`: 2; `news.map_click_placements`: `map_embed: 2`.

Son los dos clics y los dos compartidos de esta verificación; ambos campos
dejan de reportar 0 en enero. Conclusión: ni el listener, ni el emisor REST con
`keepalive`, ni las reglas de `events` estaban rotos; el cero de diciembre no
era un fallo de instrumentación y debe leerse como ausencia de uso real
(parte de las sesiones de News era tráfico automatizado o de centro de datos).

## Regresión añadida

`tests/predeploy/news-map-clicks.spec.js`:

- «a real click on a published article map link persists article_map_click
  through the REST fallback»: carga la pieza publicada, pulsa el enlace con
  `tracking.js` real, comprueba que navega a la landing y que el POST
  `keepalive` a `events` lleva `name`, `slug` y `placement`.
- «firestore rules keep anonymous writes to events open»: guarda contra cerrar
  el `create` anónimo de `events` en `firestore.rules`.
