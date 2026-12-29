# Scripts de Maña Maps

Este directorio contiene las herramientas de datos y publicación de mapas. La
regla es simple: **un script, una responsabilidad, una carpeta**.

## Estructura

```text
scripts/
├── maps/          # un generador y un publicador por mapa
│   ├── gen-<slug>.js       # fuente cruda → data/maps/<slug>.geojson
│   └── publish-<slug>.js   # geojson → Firestore + metadatos
├── tools/         # auditorías, landings, sitemap, higiene y utilidades
└── lib/
    ├── publisher.js        # auth y helpers compartidos de Firestore
    └── map-card.js         # renderizado de tarjetas OG y siluetas
```

## Pipeline de un mapa

```text
data/sources/<slug>/                (crudos versionados, si aplica)
~/autopilot/strategy/data/<slug>/   (fuente cruda externa, fuera del repo)
        │
        ▼
scripts/maps/gen-<slug>.js
        │
        ▼
data/maps/<slug>.geojson
        │
        ▼
scripts/maps/publish-<slug>.js
        │
        ├── Firestore: maps/<slug> (isPublished, legendKey, mapPreview…)
        ├── scripts/tools/generate-map-landings.js → site/gallery/<slug>/ + site/og-cards/<slug>.png
        └── scripts/tools/update-sitemap-gallery.js → site/sitemap.xml + JSON-LD
```

## Comandos habituales

```bash
node scripts/maps/gen-<slug>.js
node scripts/maps/publish-<slug>.js --dry-run
node scripts/maps/publish-<slug>.js
node scripts/tools/audit-gallery-quality.js --dry-run
node scripts/tools/check-local-assets.js
node scripts/tools/check-repo-hygiene.js
node scripts/tools/generate-map-landings.js
node scripts/tools/generate-news-og.js --wire [--font=jersey20] [--slug=<slug>]
node scripts/tools/update-sitemap-gallery.js
node scripts/tools/unpublish-map.js --slug <slug> --dry-run
node scripts/tools/monthly-report-metrics.js --month 2026-10
```

## Reglas

- No crear bundles locales tipo `data/gallery-*.js`: la galería carga de
  Firestore.
- Los GeoJSON publicables viven en `data/maps/`; los crudos en `data/sources/`.
- No guardar temporales (`*.tmp.js`, `.DS_Store`, logs) en el repo.
- Las OG cards se guardan cuantizadas a paleta con `sharp` (devDependency):
  una captura de Playwright pesa ~180 KB y 55 tarjetas dejaban el repo en el
  límite de 35 MB de `check-repo-hygiene.js`. No sustituir el paso por un
  `page.screenshot({ path })` directo.
- Los scripts de mapas no van en la raíz de `scripts/`.
- Antes de publicar: `--dry-run`, validar GeoJSON, colores, etiquetas y
  coordenadas, y dejar Playwright en verde.
- `scripts/lib/publisher.js` es la única puerta de autenticación con Firestore.
- Un mapa de comunidad que llegue a la galería sin título, fuente, fecha ni tags
  rompe la auditoría y la experiencia de la galería: se retira con
  `scripts/tools/unpublish-map.js --slug <slug>` (pone `isPublished:false` y
  conserva el documento del autor, así que es reversible). El script exige
  `--force` si el mapa parece editorial.
- `scripts/tools/monthly-report-metrics.js` genera las métricas del informe
  mensual de News desde Firestore (sesiones externas, fuentes, mercados,
  catálogo y eventos de producto). Es la entrada determinista del agente
  `blogger`; no recalcules esas cifras a mano. Incluye la conversión
  artículo→mapa (`article_map_click` / sesiones externas en artículos) y el
  desglose por colocación del enlace y mapa de destino. También publica
  `mapviews` por origen (`placement`: ficha, landing, embed de News o editor) y
  `shares` por fuente y red para auditar la caída de `share`.
