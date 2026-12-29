# Auditoría de `mapview` y `share` — diciembre de 2026

Lectura de producción (Firestore `events`, 1–29 de diciembre de 2026) y
verificación en sesión real de la instrumentación de `site/js/tracking.js`.

## `mapview`

- Diciembre: 45 vistas (noviembre: 91). Solo había dos orígenes instrumentados:
  ficha `gallery_slug` (27) y landing estática `static_landing` (18).
- El mapa embebido de News (`/map/?embed=1&gallery=<slug>`) y el editor/visor
  (`/map/?gallery=<slug>`) no emitían `mapview`, así que el embudo
  artículo→mapa no se podía leer por origen. En diciembre hubo 444 sesiones
  externas en artículos de News y 0 `article_map_click`: la vista del mapa
  embebido era invisible en las métricas.
- Ahora cada `mapview` lleva `placement` además de `source`:
  `gallery_slug` (ficha), `static_landing` (landing), `news_embed` (iframe de
  News) y `editor` (visor/editor). La clave de sesión
  `mana-slug-viewed:<slug>` sigue evitando contar dos veces la misma visita.
- `scripts/tools/monthly-report-metrics.js` publica `mapviews` con
  `this_month_by_origin`, `previous_month_by_origin` y el desglose por slug; los
  eventos antiguos sin `placement` caen a `source` para no romper la serie.

## `share`

- Noviembre y diciembre: 0 eventos. Los 17 eventos históricos son todos del
  14 de octubre de 2026 entre las 09:22 y las 09:57 UTC, todos con
  `source: gallery_card` (una tanda de prueba manual, no uso orgánico).
- Verificación con `tracking.js` real y la cola compartida
  (`window.__manaTrackQueue`):
  - Ficha `/gallery/?slug=…`: al pulsar «Compartir» antes de que cargue
    `tracking.js` (inyectado en `idle`), `mapview` y `share` quedan encolados y
    se envían con su payload (`placement: gallery_slug`, `source: gallery_slug`)
    al cargar el tracker.
  - Landing `/gallery/<slug>/`: emite `mapview` con
    `placement: static_landing` y, al compartir/copiar, `share` con
    `network: copy_link` y `source: static_map` por el fallback REST.
- Los botones siguen presentes en tarjetas, ficha y landings; el emisor está en
  `site/js/gallery-page.js`, `site/js/landing-share.js` y
  `site/js/tracking.js`. La causa del cero es ausencia de uso real desde la
  prueba de octubre, no un emisor roto ni un botón retirado. Se añadió cola
  también en `landing-share.js` y `landing-view.js` para cubrir el caso de que
  `tracking.js` aún no haya cargado.

Regresión: `tests/predeploy/traffic-quality.spec.js`.
