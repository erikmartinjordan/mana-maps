---
fecha: 2026-12-22
autor: Erik
---

# Pista editorial — pieza del 2026-12-22

La pieza diaria será un `analisis` propio (no una noticia) sobre el **rally de
Santa Claus del S&P 500**: qué dicen 98 años de datos, por qué el patrón se ha
encogido y cómo llega el mercado a la ventana de este año. Los datos son
propios y están cerrados al cierre del lunes 21 de diciembre de 2026.

**El material está redactado, maquetado y probado en
`autopilot/pistas/2026-12-22/`.** Léelo primero: es la fuente de verdad del
texto, las cifras, la ilustración y los gráficos. Tu trabajo es integrarlo en
el sitio, validarlo y publicarlo; no hace falta que vuelvas a investigar ni a
escribir la pieza desde cero.

## Qué cubre la pieza

- **La evidencia:** 76 ventanas de Santa Claus entre 1950 y 2025; 58 positivas
  (76,3%), media +1,25% y mediana +1,21%, frente a +0,25% y 57,9% de cualquier
  tramo de siete sesiones. La prima se apaga: 2010-2025 gana +0,30% frente a
  +0,35% de una semana cualquiera. Tres fallos seguidos (2023, 2024, 2025),
  inédito desde 1950.
- **El mito de los osos:** tras una ventana negativa, el S&P subió al año
  siguiente el 76% de las veces (+8,2% de media); correlación −0,03. No es una
  señal fiable.
- **Los precedentes que se parecen a 2026:** empieza un 6,0% bajo el récord;
  la primera mitad de diciembre cayó un 6,1%; año de midterms; pero la Fed
  sube tipos y la letra a 13 semanas se ha encarecido 62 pb en seis meses
  (contrapeso).
- **El diciembre de 2026:** récord del 6 de octubre en 7.818,93; mínimo del 15
  de diciembre en 6.893,46; rebote del 6,6% en cuatro sesiones; cierre del 21
  de diciembre en 7.349,09 (+7,36% en el año, −6,0% del récord); Fed en
  4,00%-4,25%; bono a 10 años en el 5,01%; PCE el miércoles 23.
- **El veredicto:** escenarios subjetivos (25% generoso, 35% tímido base, 40%
  negativo), niveles clave y qué mirar. Cita y cierre.

## Reglas específicas de esta pieza

- **Formato:** `analisis`; etiqueta «Análisis propio» / «Own analysis» en el
  kicker; `topic`: `bolsa`. Se autoriza repetir `analisis` respecto al 21-12
  (fue `analisis` con mapa) porque es la pieza fuerte de fin de año y cambia
  de tema: `bolsa` no se ha usado en las dos piezas anteriores.
- **Sin mapa (excepción puntual autorizada):** esta pieza se publica **sin
  mapa**, como la del 18-12. No añadas iframe, `data-map-slug`, crédito de
  mapa, enlace a pantalla completa ni a ficha; `mapSlug: null` en
  `posts.json`. No fuerces ningún mapa de la galería. El primer visual es la
  ilustración pixel art y después van los gráficos SVG inline.
- **Ya está escrito y maquetado:** usa `paginas/es.html` y `paginas/en.html`
  como páginas finales (cópialas a `site/news/santa-claus-bono-al-5/index.html`
  y `site/en/news/santa-claus-10-year-5/index.html`) y aplica los parches de
  `integracion/` (índices, `posts.json`, `sitemap.xml`). No reescribas el texto
  salvo error manifiesto. Si el estado de `main` hubiera cambiado, adapta la
  integración sin tocar cifras, fuentes ni atribuciones.
- **Extensión:** excepción puntual hasta ~2.200 palabras de prosa por idioma
  (ES ~2.150 / 10 min; EN ~2.000 / 9 min). Ya están escritas; no recortes ni
  añadas.
- **Títulos, slugs y URLs:** ES «Santa Claus llega con el bono al 5%» →
  `site/news/santa-claus-bono-al-5/`; EN «Santa Claus arrives with the
  10-year Treasury at 5%» → `site/en/news/santa-claus-10-year-5/`. No los
  cambies.
- **Ilustración:** `ilustracion/santa-claus-bono-al-5-bola.png`, pixel art
  original de una bola de Navidad dorada con «5%», 1080×1080, RGBA
  transparente, paleta `#e8b86d` con contorno `#1f2328`, contorno blanco y
  sombra gris `#9aa0a6`. Cópiala a
  `site/assets/news/santa-claus-bono-al-5-bola.png`. El `alt`, el pie y la
  miniatura de la tarjeta ya están puestos. No la reutilices en otra pieza.
- **Gráficos:** cuatro SVG inline por idioma con las clases `viz`/`viz__*` del
  sitio (tarjeta oscura), ya incrustados en las páginas; sin librerías
  externas. No los sustituyas por imágenes estáticas.
- **Cero invenciones:** todas las cifras salen de Yahoo Finance (^GSPC, ^IRX,
  ^VIX, ^TNX; cierres hasta el 21-12-2026), del comunicado y las proyecciones
  de la Reserva Federal del 9-12-2026 o de las fuentes enlazadas en «Fuentes y
  método». No actualices cifras de mercado sin recalcular.
- **Publicación:** sigue la checklist de `autopilot/pistas/2026-12-22/README.md`.
  En resumen: copia páginas e ilustración; sustituye la primera tarjeta de
  ambos índices por el bloque de `integracion/indice-es.html` /
  `indice-en.html`; antepone `integracion/posts_entry.json` a
  `site/news/posts.json`; inserta `integracion/sitemap-snippet.xml` antes del
  bloque de `mitad-mundo-no-reemplaza-poblacion`; ejecuta
  `node scripts/tools/check-local-assets.js`,
  `node scripts/tools/check-repo-hygiene.js` y
  `npx playwright test -c tests/predeploy/playwright.config.js`; commitea y
  pushea en `main` (`feat: news diario santa-claus-bono-al-5 (es/en)`) y deja
  `git status --porcelain` vacío con `HEAD` = `origin/main`.
- **No toques:** `AGENTS.md`, `autopilot/agents/*`, `firestore.rules`,
  `site/js/firebase-config.local.js`, Firestore, la galería ni otras páginas
  de News. No crees ramas.
- **Si se publica más tarde del 23-12:** los niveles y escenarios son válidos
  para la ventana que empieza el 24-12; tras el PCE del 23-12 habría que
  revisar «El veredicto» antes de reutilizar la pieza.
