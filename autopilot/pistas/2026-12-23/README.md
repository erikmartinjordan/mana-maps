# Pieza de News del 2026-12-23 · «Diez mil robotaxis y Europa aún cobra con conductor»

Material preparado para que el autopilot del iMac lo publique el 23-12. **No se
ha publicado nada todavía** el 22-12: ni artículo en `site/news/`, ni mapa
público en Firestore, ni push de la pieza.

## Publicación en un paso

```sh
bash autopilot/pistas/2026-12-23/publicar.sh
```

El script aplica `publicar.patch` (páginas ES/EN, ilustración, mapa, landing,
OG card, índices, `posts.json`, `sitemap.xml` y `globe.js`), publica
`robotaxis-world` en Firestore, valida assets e higiene, actualiza la pista a
«ya publicada» y hace commit y push a `main`. Es idempotente: si
`2026-12-23` ya está en `site/news/posts.json`, sale sin cambios.

Las secciones de abajo conservan el detalle editorial y de método del paquete.

## Resumen

| | Español | English |
|---|---|---|
| Título (H1 / `posts.json`) | Diez mil robotaxis y Europa aún cobra con conductor | Ten thousand robotaxis and Europe still keeps a driver |
| Slug | `robotaxis-diez-mil-europa-conductor` | `robotaxis-ten-thousand-europe-driver` |
| URL | `/news/robotaxis-diez-mil-europa-conductor/` | `/en/news/robotaxis-ten-thousand-europe-driver/` |
| Kicker | Análisis propio · Movilidad autónoma | Own analysis · Autonomous mobility |
| Formato / tema | `comparativa` / `tech` | `comparativa` / `tech` |
| Mapa | `robotaxis-world` | el mismo |
| Ilustración | `robotaxis-diez-mil-europa-taxi.png` | la misma |
| Lectura | 8 min (~1.700 palabras de prosa) | 8 min |
| Fecha / hora | 23 de diciembre de 2026, 07:00 CET | 23 December 2026, 07:00 CET |

La pieza es una **comparativa** (EE. UU. / China / Europa) con enfoque de
análisis propio. Las dos piezas anteriores (21 y 22 de diciembre) fueron
`analisis`; se elige `comparativa` para respetar la rotación de formatos.

## Qué hay en esta carpeta

| Ruta | Qué es |
|---|---|
| `paginas/es.html` | Página final ES. Va a `site/news/robotaxis-diez-mil-europa-conductor/index.html`. |
| `paginas/en.html` | Página final EN. Va a `site/en/news/robotaxis-ten-thousand-europe-driver/index.html`. |
| `ilustracion/robotaxis-diez-mil-europa-taxi.png` | Ilustración pixel art original, 1080×1080, RGBA transparente. Va a `site/assets/news/robotaxis-diez-mil-europa-taxi.png`. |
| `integracion/posts_entry.json` | Objeto que se antepone a `site/news/posts.json`. |
| `integracion/indice-es.html` | Tarjeta nueva + tarjeta del 22-12 degradada a `story-row`; sustituye a la primera tarjeta de `site/news/index.html`. |
| `integracion/indice-en.html` | Equivalente para `site/en/news/index.html`. |
| `integracion/sitemap-snippet.xml` | Dos bloques `<url>` para insertar antes de la entrada del 22-12 en `site/sitemap.xml`. |

Las dos páginas ya están maquetadas con el shell real de publicación
(`public-theme.css`, navbar, footer, tracking, JSON-LD, hreflang, OG/Twitter e
iframe del editor en modo `embed=1`).

## Requisito previo: publicar el mapa `robotaxis-world`

El artículo embebe `/map/?embed=1&gallery=robotaxis-world&v=20261223a`, así que
**antes de publicar el artículo hay que publicar el mapa en Firestore**:

```sh
git pull --ff-only origin main
node scripts/maps/gen-robotaxis-world.js
node scripts/maps/publish-robotaxis-world.js --dry-run
node scripts/maps/publish-robotaxis-world.js
node scripts/tools/generate-map-landings.js --slug=robotaxis-world
node scripts/tools/update-sitemap-gallery.js
```

- `gen-robotaxis-world.js` lee `data/sources/robotaxis-world/cities-2026.json` y
  regenera `data/maps/robotaxis-world.geojson` (33 features Point, `emoji_car`,
  rampa ámbar ordenada por `Robotaxis declarados`).
- `publish-robotaxis-world.js` publica `maps/robotaxis-world` en
  `mana-maps-pro-f2177`; uso credenciales fuera del repo como el resto de
  publicadores (`scripts/lib/publisher.js`).
- `generate-map-landings.js --slug=robotaxis-world` genera la landing
  `site/gallery/robotaxis-world/` y la OG card
  `site/og-cards/robotaxis-world.png`.
- Si `generate-map-landings.js` tarda o falla por cuota, reintenta; el mapa ya
  puede quedar publicado y la landing se regenera después.

Comprueba el documento `maps/robotaxis-world` por REST: `isPublished: true`,
`shareMode: 'view'`, `featureCount: 33`, `legendKey: 'Robotaxis declarados'`.
Abre también `/gallery/?slug=robotaxis-world` en escritorio y móvil.

## Publicación del artículo

```sh
# 1. Páginas, ilustración y mapa
mkdir -p site/news/robotaxis-diez-mil-europa-conductor site/en/news/robotaxis-ten-thousand-europe-driver
cp autopilot/pistas/2026-12-23/paginas/es.html site/news/robotaxis-diez-mil-europa-conductor/index.html
cp autopilot/pistas/2026-12-23/paginas/en.html site/en/news/robotaxis-ten-thousand-europe-driver/index.html
cp autopilot/pistas/2026-12-23/ilustracion/robotaxis-diez-mil-europa-taxi.png site/assets/news/robotaxis-diez-mil-europa-taxi.png
```

**2. Índices.** Sustituye la primera tarjeta de `site/news/index.html` (la del
22-12) por el contenido de `integracion/indice-es.html`; en
`site/en/news/index.html` haz lo mismo con `integracion/indice-en.html`. El
bloque incluye la tarjeta nueva con miniatura y la tarjeta del 22-12 degradada a
`story-row`.

**3. `site/news/posts.json`.** Antepón el objeto de
`integracion/posts_entry.json` como primer elemento del array:

```sh
node -e "const fs=require('fs');const f='site/news/posts.json';const p=JSON.parse(fs.readFileSync(f,'utf8'));if(!p.some(x=>x.date==='2026-12-23')){const e=JSON.parse(fs.readFileSync('autopilot/pistas/2026-12-23/integracion/posts_entry.json','utf8'));p.unshift(e);fs.writeFileSync(f,JSON.stringify(p,null,2)+'\n');}console.log(p[0].date,p[0].format,p[0].topic,p[0].mapSlug)"
```

**4. `site/sitemap.xml`.** Inserta los dos `<url>` de
`integracion/sitemap-snippet.xml` justo antes del bloque del 22-12
(`<loc>https://xn--maa-8ma.com/news/santa-claus-bono-al-5/</loc>`). No dupliques
entradas.

**5. Limpieza de la vista previa local.** Si ya no necesitas la vista previa en
`http://127.0.0.1:8765/news/robotaxis-borrador-local/`, bórrala antes de validar
para que `check-local-assets.js` no revise una página de borrador:

```sh
rm -rf site/news/robotaxis-borrador-local
```

**6. Validación.**

```sh
node scripts/tools/check-local-assets.js
node scripts/tools/check-repo-hygiene.js
npx playwright test -c tests/predeploy/playwright.config.js
```

Revisa a ojo escritorio y móvil de las dos URLs (`/news/robotaxis-diez-mil-europa-conductor/`
y `/en/news/robotaxis-ten-thousand-europe-driver/`): ilustración, mapa del
editor en iframe, tres gráficos, tablero de Europa, enlaces de idioma y fuentes,
y CTA final. Prueba `/map/?embed=1&gallery=robotaxis-world` (en local puedes
añadir `&firebaseEnv=pro` si hace falta).

**7. Commit y push a `main`.**

```sh
git add data/sources/robotaxis-world/cities-2026.json \
        data/maps/robotaxis-world.geojson \
        scripts/maps/gen-robotaxis-world.js \
        scripts/maps/publish-robotaxis-world.js \
        site/gallery/robotaxis-world/index.html site/og-cards/robotaxis-world.png \
        site/gallery/index.html site/og-cards \
        site/news/robotaxis-diez-mil-europa-conductor/index.html \
        site/en/news/robotaxis-ten-thousand-europe-driver/index.html \
        site/assets/news/robotaxis-diez-mil-europa-taxi.png \
        site/news/index.html site/en/news/index.html site/news/posts.json site/sitemap.xml
git commit -m "feat: news diario robotaxis-diez-mil-europa-conductor (es/en)"
git push origin main
```

No commitear la vista previa local (`site/news/robotaxis-borrador-local/`):
es un borrador de revisión y debe quedar fuera del commit o eliminarse antes.

## Datos, fuentes y límites

- **Suelo documentado:** 10.068 robotaxis = Waymo ~4.000 + Pony.ai 2.768 +
  WeRide >2.300 + Tesla 1.000+; añadiendo el último dato conocido de Baidu
  (>1.000 en ago-2025) supera 11.000. No incluye Zoox ni operadores menores.
- **Mapa:** 33 ciudades y territorios; la etiqueta sobre cada coche es la flota
  declarada del operador principal (o autorizaciones/pruebas/0 si no hay
  servicio comercial). No es un censo por ciudad; queda explicado en el mapa y
  en el artículo.
- **Europa:** 0 ciudades cobran viajes 100 % sin conductor; Zagreb y Londres
  cobran con operador. España: 97 autorizaciones L4 (62 Waymo + 35 AVOMO).
  Barcelona está fuera de los planes iniciales; solo pruebas de barredora
  autónoma (FCC) y bus TMB en Montjuïc (2025).
- **Proyecciones:** Goldman Sachs, McKinsey, Morgan Stanley y UBS según las
  fuentes enlazadas en «Fuentes y método»; los cálculos de tasas son propios y
  se indican como escenarios.
- **Fecha de corte:** 22-12-2026. No actualices cifras sin revisar las fuentes;
  si se publica más adelante, comprueba que no haya cambios relevantes.

## Comprobado antes de dejar el paquete

- `node scripts/maps/gen-robotaxis-world.js`: OK (33 features, 33,7 KB, rampa ordenada).
- `node scripts/maps/publish-robotaxis-world.js --dry-run`: OK (validación y campos).
- Página ES/EN construida con el shell real de publicación y revisada en local.
- Vista previa local de trabajo: `http://127.0.0.1:8765/news/robotaxis-borrador-local/`
  (servida desde `site/news/robotaxis-borrador-local/`, no publicar).
