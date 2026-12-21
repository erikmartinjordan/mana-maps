# Pieza de News del 2026-12-22 · «Santa Claus llega con el bono al 5%»

Material listo para el agente `blogger`. La pista del día está en `autopilot/pista-editorial.md` (encabezado `fecha: 2026-12-22`). **Publica sin mapa**: es una excepción autorizada por la pista, igual que la pieza del 18-12.

## Resumen

| | Español | English |
|---|---|---|
| Título (H1 / `posts.json`) | Santa Claus llega con el bono al 5% | Santa Claus arrives with the 10-year Treasury at 5% |
| Slug | `santa-claus-bono-al-5` | `santa-claus-10-year-5` |
| URL | `/news/santa-claus-bono-al-5/` | `/en/news/santa-claus-10-year-5/` |
| Kicker | Análisis propio · S&P 500 | Own analysis · S&P 500 |
| Formato / tema | `analisis` / `bolsa` | `analisis` / `bolsa` |
| Mapa | Ninguno (`mapSlug: null`) | Ninguno (`mapSlug: null`) |
| Ilustración | `santa-claus-bono-al-5-bola.png` | la misma |
| Lectura | 10 min (~2.150 palabras de prosa) | 9 min (~2.000 palabras de prosa) |
| Fecha / hora | 22 de diciembre de 2026, 08:00 CET | 22 December 2026, 08:00 CET |

Las dos páginas ya están escritas, maquetadas y probadas. Tu trabajo es integrarlas en `main`, validar y publicar.

## Qué hay en esta carpeta

| Ruta | Qué es |
|---|---|
| `paginas/es.html` | Página final ES. Va tal cual a `site/news/santa-claus-bono-al-5/index.html`. |
| `paginas/en.html` | Página final EN. Va tal cual a `site/en/news/santa-claus-10-year-5/index.html`. |
| `ilustracion/santa-claus-bono-al-5-bola.png` | Ilustración pixel art original, 1080×1080, RGBA transparente. Va a `site/assets/news/santa-claus-bono-al-5-bola.png`. |
| `integracion/posts_entry.json` | Objeto que se antepone a `site/news/posts.json`. |
| `integracion/indice-es.html` | Bloque que sustituye a la primera tarjeta de `site/news/index.html`. |
| `integracion/indice-en.html` | Bloque que sustituye a la primera tarjeta de `site/en/news/index.html`. |
| `integracion/sitemap-snippet.xml` | Dos bloques `<url>` que se insertan en `site/sitemap.xml`. |
| `previsualizacion/es.html`, `en.html` | Copias autocontenidas para abrir en el navegador sin servidor (CSS, ilustración y gráficos incrustados). No se publican. |

Las páginas incluyen ya: título, `meta description` (150-160 caracteres), canonical, `hreflang` es/en/x-default, Open Graph y Twitter, JSON-LD `NewsArticle`, conmutador de idioma, kicker «Análisis propio», ilustración con `alt` y pie, tira de tres cifras, cuatro gráficos SVG inline con la clase `viz` (tema oscuro), cita, sección «Fuentes y método» con enlaces y aviso metodológico, CTA `footer-cta-dark` (solo CTA), y los scripts de tracking. No hay iframe de mapa, `data-map-slug`, crédito de mapa ni enlaces a pantalla completa/ficha.

## Publicación paso a paso

Todo desde la raíz del repositorio (`/Users/Erik/autopilot/workspaces/mana-maps`) en `main`:

```sh
git pull --ff-only origin main
# 1. Comprueba que la fecha no existe ya
grep -n '"date": "2026-12-22"' site/news/posts.json || true

# 2. Páginas e ilustración
mkdir -p site/news/santa-claus-bono-al-5 site/en/news/santa-claus-10-year-5
cp autopilot/pistas/2026-12-22/paginas/es.html site/news/santa-claus-bono-al-5/index.html
cp autopilot/pistas/2026-12-22/paginas/en.html site/en/news/santa-claus-10-year-5/index.html
cp autopilot/pistas/2026-12-22/ilustracion/santa-claus-bono-al-5-bola.png site/assets/news/santa-claus-bono-al-5-bola.png
```

**3. Índices.** En `site/news/index.html`, localiza la primera tarjeta `<article class="post-card post-card--with-thumb">…</article>` (es la pieza del 21-12, «La mitad del mundo ya no reemplaza su población») y sustitúyela por el contenido completo de `integracion/indice-es.html` (tarjeta nueva + fila `story-row` degradada del 21). En `site/en/news/index.html` haz lo mismo con `integracion/indice-en.html`. No toques nada más de los índices.

**4. `site/news/posts.json`.** Antepón el objeto de `integracion/posts_entry.json` como primer elemento del array (dos espacios de indentación, como el resto). Puedes hacerlo con Node:

```sh
node -e "const fs=require('fs');const f='site/news/posts.json';const p=JSON.parse(fs.readFileSync(f,'utf8'));if(!p.some(x=>x.date==='2026-12-22')){const e=JSON.parse(fs.readFileSync('autopilot/pistas/2026-12-22/integracion/posts_entry.json','utf8'));p.unshift(e);fs.writeFileSync(f,JSON.stringify(p,null,2)+'\n');}console.log(p[0].date,p[0].format,p[0].topic,p[0].mapSlug)"
```

**5. `site/sitemap.xml`.** Inserta los dos bloques `<url>` de `integracion/sitemap-snippet.xml` justo antes del bloque que empieza por `<loc>https://xn--maa-8ma.com/news/mitad-mundo-no-reemplaza-poblacion/</loc>`. No dupliques entradas.

**6. Validación.**

```sh
node scripts/tools/check-local-assets.js
node scripts/tools/check-repo-hygiene.js
npx playwright test -c tests/predeploy/playwright.config.js
```

Revisa además a ojo, en escritorio y móvil, `/news/santa-claus-bono-al-5/` y `/en/news/santa-claus-10-year-5/` (por ejemplo con `python3 -m http.server 8000 --directory site`). Deben verse la ilustración, los cuatro gráficos, el conmutador de idioma, los enlaces de fuentes y el CTA final; sin errores de carga ni desbordes.

**7. Commit y push a `main`.**

```sh
git add site/news/santa-claus-bono-al-5/index.html site/en/news/santa-claus-10-year-5/index.html \
        site/assets/news/santa-claus-bono-al-5-bola.png site/news/index.html site/en/news/index.html \
        site/news/posts.json site/sitemap.xml
git commit -m "feat: news diario santa-claus-bono-al-5 (es/en)"
git push origin main
```

No crees ramas. Si el push falla: `git pull --rebase --autostash origin main` y reintenta. No termines hasta que `git status --porcelain` esté vacío y `git rev-parse HEAD` coincida con `git rev-parse origin/main`.

## Reglas y excepciones de esta pieza (respaldo de la pista)

- **Sin mapa.** No hay `data-map-slug`, ni iframe, ni crédito, ni enlace a pantalla completa o ficha; `mapSlug: null`. No busques ni fuerces un mapa de la galería.
- **Formato `analisis`, tema `bolsa`.** Se autoriza repetir `analisis` respecto al 21-12 (fue `analisis` con mapa) porque es la pieza fuerte de fin de año y cambia de tema: `bolsa` no se usó en las dos piezas anteriores.
- **Extensión excepcional:** hasta ~2.200 palabras de prosa por idioma. Ya está escrito; no recortes ni añadas texto.
- **Ilustración:** `santa-claus-bono-al-5-bola.png` es original (píxel art de una bola de Navidad dorada con «5%»), 1080×1080, fondo transparente, paleta de marca `#e8b86d` con contorno oscuro `#1f2328`, contorno blanco y sombra gris `#9aa0a6`. Se usa la misma en ES y EN. El `alt` y el pie ya están en las páginas.
- **Gráficos:** cuatro SVG inline con clases `viz`/`viz__*`, ya incrustados en ambas páginas; sin librerías externas. Los estilos de `viz`, `stat-strip`, `article-illustration`, `culture-quote` y `sources` van en el `<style>` de cada página. Si el CSS global de `main` hubiera cambiado, las páginas siguen siendo autónomas.
- **Cifras:** todas salen de Yahoo Finance (^GSPC, ^IRX, ^VIX, ^TNX descargados el 21-12-2026), de la Reserva Federal (comunicado y proyecciones del 9-12-2026) o de las fuentes citadas en «Fuentes y método». No actualices cifras sin recalcular; no inventes fuentes.
- **No tocar:** `AGENTS.md`, `autopilot/agents/*`, `firestore.rules`, `site/js/firebase-config.local.js`, Firestore, la galería ni ninguna otra página de News.
- **Si `main` ya tuviera la fecha 2026-12-22** en `posts.json`, no dupliques la entrada: revisa que las páginas y la ilustración existen y termina.
- **Si se publica más tarde del 23-12**, avisa en el reporte: el escenario y los niveles del artículo son válidos para la ventana que empieza el 24-12; tras el PCE del 23-12 habría que revisar la sección «El veredicto» y los niveles.

## Comprobado antes de dejar el paquete

En una copia del repositorio con la pieza integrada:

- `node scripts/tools/check-local-assets.js`: OK (226 HTML, todos los recursos locales resuelven).
- `node scripts/tools/check-repo-hygiene.js`: OK.
- `npx playwright test -c tests/predeploy/playwright.config.js seo-metadata lang-navigation local-assets smoke mobile-menu-coverage news-map-clicks`: **104/104 en verde**.

## Antecedentes y fuentes del paquete

- Versión larga de referencia (maquetada aparte, no se publica): `articulo.html` / `articulo.md` en el paquete de análisis.
- Datos y cálculos reproducibles: `datos/` y `script/` del paquete de análisis.
- Pista editorial: `autopilot/pista-editorial.md` (fecha 2026-12-22).
