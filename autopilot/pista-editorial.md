---
fecha: 2026-12-23
autor: Erik
---

# Pista editorial — pieza del 2026-12-23

La pieza diaria está preparada y verificada en `autopilot/pistas/2026-12-23/`.
Es una `comparativa` propia sobre robotaxis (EE. UU. / China / Europa) con mapa
nuevo `robotaxis-world`, tres gráficos SVG y tablero europeo.

**Publicación en un paso (obligatorio):**

```sh
bash autopilot/pistas/2026-12-23/publicar.sh
```

El script aplica el parche `publicar.patch` (páginas ES/EN, ilustración, mapa,
landing, OG card, índices, `posts.json` y `sitemap.xml`), publica
`robotaxis-world` en Firestore, valida assets e higiene, actualiza esta pista a
«ya publicada» y hace commit y push a `main`.

- **Títulos y URLs:** ES «Diez mil robotaxis y Europa aún cobra con conductor»
  → `/news/robotaxis-diez-mil-europa-conductor/`; EN «Ten thousand robotaxis and
  Europe still keeps a driver» → `/en/news/robotaxis-ten-thousand-europe-driver/`.
- **Formato / tema / mapa:** `comparativa` / `tech` / `robotaxis-world`.
- **No reescribas ni regeneres el texto, las cifras, los gráficos ni la
  ilustración.** Todo está en el parche y en el paquete.
- Si el script falla, revisa el error y reintenta; no publiques una pieza
  distinta ni dupliques la entrada del 2026-12-23.
- Si la fecha `2026-12-23` ya está en `site/news/posts.json`, la pieza ya está
  publicada: termina sin cambios.
