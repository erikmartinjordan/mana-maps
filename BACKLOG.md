# BACKLOG

> Guardarraíles de producto (ver `AGENTS.md`): no reintroducir «Mapas para descubrir», descripciones/fuente visibles en las tarjetas de la galería, bloques de «Caso de uso» en News, enlaces relacionados en el pie de los artículos ni el índice de mapas de la galería.


- [x] **Cancelar y cerrar deben dejar estado limpio**. Comprobar que `Cancelar`
  en el selector restaura plantilla, encuadre y opciones previas; que cerrar el
  modal revoca blob URLs, aborta generaciones en curso y no deja `state.picker`,
  `state.region` ni listeners colgados. Criterio: abrir/cerrar 10 veces no
  acumula memoria ni deja el mapa del editor en blanco. (28-11) —
  `site/js/pdf-export.js` guarda una instantánea (`pickerSnapshot`) al abrir el
  selector y la restaura al cancelar; el contador `state.session`, los timers y
  `releaseUrls()` invalidan previews, miniaturas, PDF y share pendientes al
  cerrar, y `refreshEditorMaps()` recalcula Leaflet, el globo 3D y el puente
  MapLibre. `tests/predeploy/pdf-modal-cleanup.spec.js` cubre las 10
  aperturas/cierres sin blob URLs vivas, el cierre con el selector abierto, el
  repintado del editor/globo en cada cierre y el descarte de la generación en
  curso.

- [x] **Mapas grandes (1.000–10.000 features)**. Medir con `antenas-moviles-espana`
  y mapas de puntos densos: al abrir se construyen 5 previews SVG completos y el
  selector reconstruye el mapa entero, lo que puede congelar la UI. Proponer
  previews bajo demanda, miniatura simplificada, límite de puntos/etiquetas,
  rasterizado progresivo o Web Worker. Criterio: abrir el modal <1 s y descargar
  sin bloquear la interfaz en un portátil y en móvil. (30-11) — Previews
  muestreadas y simplificadas, puntos densos en canvas, JPEG en Web Worker y
  tests de regresión; el modal abre en <1 s y la descarga no bloquea la UI.

- [x] **Fallbacks de generación**. Si fallan `canvas.toDataURL`, `URL.createObjectURL`,
  la carga del SVG o el canvas por memoria (Safari/iOS), mostrar un error claro
  y ofrecer alternativa: PNG, imprimir o reintentar con menos resolución.
  Criterio: el botón nunca queda bloqueado y el estado se anuncia. (30-11) —
  `site/js/pdf-export.js` usa errores tipados (`encode`, `canvas`, `memory`,
  `svg`, `url`, `pdf`) y un pie con alternativas: reintentar al 60 % de escala,
  descargar PNG o imprimir el SVG en un iframe (sin canvas ni blobs). El SVG y
  la descarga caen a data URL/FileReader cuando `URL.createObjectURL` falla; el
  botón se reactiva siempre en `finally` y el estado es `role="status"`.
  `tests/predeploy/pdf-fallbacks.spec.js` cubre fallo de codificación, PNG y
  navegador sin blob URLs; `pdf-analytics` comprueba que el error no bloquea.

- [x] **Robustez de datos de entrada**: mapas con 0/1 feature, capas ocultas,
  colores inválidos, coordenadas fuera de rango, features agrupadas y mapas
  importados sin `_manaLabelStyle`. Criterio: nunca se genera un PDF en blanco
  sin explicación; se avisa y se ofrece un fallback. (01-12) —
  `site/js/pdf-export.js` sanea una sola vez el GeoJSON (`sanitizeGeo`), descarta
  capas ocultas, geometrías y coordenadas inválidas, corrige colores rotos y
  avisa en el pie de lo corregido; un mapa sin elementos (o con todo oculto) no
  abre el modal y explica el motivo, y un encuadre vacío ofrece «Usar todo el
  mapa». `tests/predeploy/pdf-robustness.spec.js` cubre los seis casos, el punto
  único con PDF real y el fallback del encuadre vacío.

- [x] **Tests Playwright de la feature**. Cubrir abrir modal, cambiar plantilla,
  alternar Leyenda/Etiquetas/Tabla, aplicar Región, usar Vista actual, descargar
  y comprobar nombre y tamaño >0. Incluir 0/1 feature, puntos con emoji,
  polígonos, mapa oculto y cancelación. Criterio: regresión en
  `tests/predeploy/` sin depender de Firestore real. (01-12) —
  `tests/predeploy/pdf-feature-flow.spec.js` recorre el estudio completo (abrir,
  cambiar a Atlas, alternar Leyenda/Tabla/Etiquetas, aplicar Región, Vista
  actual y descargar un PDF real con nombre `-mana-maps.pdf` y >10 KB) y añade
  un mapa mixto de polígonos y puntos con emoji (`emoji_mountain`/`emoji_home`)
  que conserva los iconos con y sin etiquetas. Los casos de 0/1 feature, capas
  ocultas y cancelación ya estaban cubiertos por `pdf-robustness.spec.js`,
  `pdf-modal-cleanup.spec.js` y `pdf-fallbacks.spec.js`; todo funciona con
  dobles de Leaflet y las CDN abortadas, sin Firestore.

- [x] **Separar tráfico humano de centros de datos y automatizado (prioridad 1
  de la directiva 2026-12)**. El +124,9 % de noviembre es casi todo directo y la
  geografía no cuadra, así que el informe no puede seguir contando cada
  `sessionstart` como lector: hay que clasificar cada sesión externa con las
  señales que ya viajan en el evento y con las que faltan. Añadir al
  `sessionstart` de `site/js/tracking.js` un bloque `ua` derivado (nada de
  user-agent completo) con `webdriver`, `headless`, familia de navegador y
  móvil, y enriquecer `location` con ASN, organización y los flags
  `hosting`/`proxy`/`vpn`/`tor` que ya devuelve `ipwho.is`. En
  `scripts/tools/monthly-report-metrics.js`, clasificar cada sesión en
  `automated`, `datacenter`, `human` o `unclassified`, publicar el bloque
  `traffic_quality` (sospechosas, %, señales disponibles, ASN/org dominantes,
  rutas más automatizadas) y recalcular el reparto de fuentes y el «directo»
  sobre las sesiones humanas estimadas, manteniendo las claves antiguas. Cerrar
  el agujero de `share`: en la galería, `tracking.js` se inyecta en `idle` y un
  `share` anterior a esa carga se perdía, así que encolar los eventos y vaciar
  la cola al cargar; publicar también `shares` con el desglose por fuente y red
  del mes y del anterior para poder explicar la caída de 17 a 0. Criterio:
  `traffic_quality` y `shares` aparecen en el JSON y en el esqueleto Markdown,
  una sesión con ASN de nube o UA automatizado se excluye del denominador
  humano, el % de directo se puede leer sobre tráfico humano y hay regresión
  Playwright de ambas señales y de la cola de eventos. (02-12) — `tracking.js`
  emite el bloque `ua` derivado y `location` con ASN, organización y flags de
  ipwho.is (sin IP ni UA completo); `monthly-report-metrics.js` clasifica en
  `automated`/`datacenter`/`human`/`unclassified`, publica `traffic_quality`
  (sospechosas, %, señales, ASN/org y rutas) y `shares` con desglose por fuente
  y red del mes y del anterior, y añade el directo sobre humano sin romper las
  claves antiguas; la galería encola los eventos previos a la carga de
  `tracking.js` y este los vacía. `tests/predeploy/traffic-quality.spec.js`
  cubre señales, cola, clasificación y esqueleto Markdown.

- [x] **Plantillas base de alta precisión: países, continentes y ciudades (3 (03-12)
  mapas)**. _(Pospuesta por el filtro mensual 2026-12: la directiva pausa el
  catálogo nuevo hasta que la medición esté arreglada.)_ Crear tres plantillas editables desde «Empieza con una plantilla»,
  con la máxima fidelidad posible y sin geometrías aproximadas a mano: (1)
  **Países del mundo** con fronteras oficiales de todos los Estados soberanos y
  territorios dependientes (Natural Earth 1:10m Admin 0 Countries + ISO 3166-1,
  nombres ES/EN, `_manaName`, `name`, código ISO y continente, sin duplicar
  islas ni perder países pequeños); (2) **Continentes** con los 7 continentes
  del modelo habitual (Natural Earth 1:50m/1:10m), resolviendo explícitamente
  casos transcontinentales como Rusia, Turquía o Egipto y conservando islas y
  límites coherentes con la plantilla de países; (3) **Ciudades del mundo** con
  300–500 ciudades reales (capitales + mayores áreas urbanas) de Natural Earth
  Populated Places/GeoNames, coordenadas verificadas, población, país, ISO y
  capital, con marcador de puntos, etiqueta y popup con datos reales —nunca
  representar un área con un punto—. Usar `simplify(preserve_topology)` y
  descartar solo partes irrelevantes, validar coordenadas ±180/±90, colores hex,
  `_manaLabelStyle` completo, nombres únicos y `featureCount`; documentar
  `dataSource`/`dataDate` y licencia/atribución, y cumplir AGENTS.md completo si
  además se publican en la galería (≤1 MiB/doc, JSON-LD, sitemap, OG card,
  landing y auditorías). Criterio: las tres plantillas cargan rápido, se ven
  bien a zoom mundial, continental y local, comparadas contra la fuente oficial
  sin costas ni fronteras desplazadas, con popups y leyendas correctos, tests
  Playwright y `audit-gallery-quality` en verde, y revisión visual escritorio +
  móvil.

- [x] **Tooltip cuidado en las acciones de cada capa**. Sustituir los `title`
  nativos de los botones de la fila de acciones de cada capa (ocultar/mostrar,
  estilo, etiquetas, filtro, tabla de atributos, zoom y eliminar) por un tooltip
  propio con el mismo lenguaje visual que los de las tarjetas de mapa base
  «Mapa», «Satélite» y «Globo 3D» (`#basemap-stack .bm-tip`: superficie del
  tema, borde fino, sombra suave, entrada con fade/scale y ligero retardo,
  salida inmediata). Reutilizar el patrón existente o extraer un helper común
  para no duplicar lógica; colocar el tooltip arriba o abajo según el espacio
  disponible y evitar que se recorte en el panel estrecho. Criterio: aparece con
  hover y con `focus-visible`, desaparece al salir o con Escape, no tapa otros
  controles ni el propio botón, funciona en ES/EN y en tema claro/oscuro, no
  queda pegado tras un tap en táctil, respeta `prefers-reduced-motion` y
  conserva los `aria-label` sin duplicar anuncios en lector de pantalla.
  (03-12) — `site/js/ui-tooltip.js` es un helper delegado en `document` que
  sustituye los siete `title` de la fila por `data-tip` + `aria-label` (texto
  desde `t()`, ES/EN) y pinta el nodo único `.mana-tip` con los tokens del tema
  y el mismo movimiento que `#basemap-stack .bm-tip`: entrada con retardo,
  salida inmediata, `position:fixed` para no recortarse en el panel, arriba o
  abajo según el espacio, ocultación con Escape, `focus-visible`, scroll,
  repintado y tap, y sin transición con `prefers-reduced-motion`.
  `tests/predeploy/ui-tooltip.spec.js` cubre hover, teclado, tap, borde
  superior/panel estrecho, la integración estática en ambos editores y el copy
  ES/EN.

- [x] **Cambiar el color de relleno de las capas de polígono**. Hoy
  `ctxSetColor`/`lctxSetColor` solo aplican `color` (el borde) a las capas que
  no son marcadores, así que el relleno de un polígono no se puede cambiar
  desde la UI: `fillColor` y `_manaColor` quedan con el valor importado y el
  selector de color solo modifica `_manaBorderColor`. Añadir un control de
  relleno separado del borde (y, si encaja, opacidad de relleno) tanto en el
  menú contextual de una capa como en el de grupo, actualizando `fillColor`,
  `_manaColor` y `_manaBorderColor` con `setStyle`, sincronizando
  `_manaGroupMeta[gid].color` con el color principal, el punto del panel, la
  leyenda y el globo 3D (`refreshGlobeLayers`), y exportando los valores en
  `getEnrichedGeoJSON`. Criterio: se puede elegir relleno y borde por separado,
  ambos persisten al guardar/reabrir y se ven igual en 2D y 3D; las líneas
  siguen usando un único color de trazo y los puntos su color de marcador; hay
  regresión Playwright de estilo de polígono. (04-12) — Ambos menús (elemento
   y grupo) separan borde y relleno con swatches propios, añaden opacidad de
   relleno y rotulan «Borde» en polígonos; `_manaGroupMeta[gid].color`, la
   leyenda y `refreshGlobeLayers` quedan sincronizados. `getEnrichedGeoJSON`
   exporta el relleno en `_manaColor`/`_manaFillOpacity` y el borde en
   `_manaBorderColor`, y `loadGeoJSON` reconstruye ambos al reabrir. El slider
   de opacidad de capa ya no pisa la opacidad de relleno. Regresión en
   `tests/predeploy/polygon-fill-style.spec.js` (elemento, grupo, líneas/puntos
   y round-trip guardar/reabrir).

- [x] **Renombrar una capa con doble clic**. Permitir editar el nombre de la (04-12)
  capa haciendo doble clic sobre el título del grupo en el panel de capas, con
  edición inline (input sobre el nombre, Enter/blur confirma, Escape cancela,
  selección completa del texto al abrir). Evitar que el doble clic active o
  colapse la capa, que interfiera con el drag & drop o con el clic simple para
  marcar la capa activa; actualizar `_manaGroupMeta[gid].name` y el
  `_manaGroupName` de todas las features del grupo para que el nuevo nombre se
  exporte y aparezca en leyendas/popups. Criterio: nombre vacío no se aplica,
  longitud razonable, `pushUndo` y `saveState`, accesible por teclado, funciona
  en ES/EN y en tema claro/oscuro, y no rompe el orden ni la selección activa.

- [x] **Elegir el tipo de geometría al crear una capa vacía**. Al pulsar
  «Nueva capa», preguntar si la capa será de **puntos**, **líneas** o
  **polígonos** (con opción explícita de cancelar) antes de crearla, usando el
  `geometryType` que ya acepta `createNewLayer(name, geometryType)`. Aplicar el
  tipo a la capa activa para que las herramientas de dibujo incompatibles no
  añadan geometrías mezcladas al mismo grupo (o creen/avisen de una capa
  compatible), y reflejarlo en el icono y el resumen del panel. Criterio: la
  elección se conserva al dibujar, se ve el icono correcto, no se puede dibujar
  un polígono dentro de una capa de puntos sin aviso, funciona en ES/EN y
  mantiene el flujo actual para capas creadas al vuelo desde una herramienta
  concreta. (04-12) — `site/js/layer-create.js` inyecta un diálogo accesible
  (ES/EN, flechas, Enter, Escape, fondo y cancelación explícita) que pasa el
  tipo a `createNewLayer(null, type)`; el panel muestra icono y resumen del
  tipo incluso con la capa vacía, y `getOrCreateActiveGroup` reutiliza o crea
  una capa compatible avisando con un toast cuando la activa no coincide.
  Regresión en `tests/predeploy/layer-geometry.spec.js`.

- [x] **Changelog con las tareas de la última semana y botón «Ver más»**.
  En `/changelog/`, mostrar por defecto solo las entradas de los últimos 7 días
  y añadir un botón «Ver más» que vaya revelando el resto sin recargar la
  página (y su opuesto «Ver menos» si aplica). El HTML completo debe seguir en
  el documento para SEO y para usuarios sin JavaScript; ocultar el resto con
  JS/clase, no eliminarlo del DOM, y mantener el agrupado por días, las horas,
  los enlaces a commits y el i18n ES/EN. Criterio: la primera vista muestra solo
  la última semana, «Ver más» revela el resto de forma accesible
  (`aria-expanded`, foco controlado, `prefers-reduced-motion`), el estado es
  coherente al cambiar de idioma, funciona con el generador
  `.github/scripts/generate_changelog.py` sin tocar su salida y hay una
  regresión Playwright que comprueba el corte semanal y la expansión. (26-11) —
  `site/js/changelog-timeline.js` oculta los días anteriores al corte semanal y
  alterna «Ver más»/«Ver menos» con `aria-expanded`, estado `aria-live`, foco en
  el botón y sin animación con `prefers-reduced-motion`; sin JS el HTML conserva
  todo el historial. El generador añade el botón y el script (mismo HTML de la
  plantilla que se publica) y `tests/predeploy/changelog-timeline.spec.js` cubre
  corte 0-6 días, fallback sin entradas recientes, teclado, idioma y no-JS.

- [x] **Unificar el selector de idioma entre todas las páginas públicas**. Hoy
  conviven dos implementaciones: la portada tiene su propio `LANG`/`applyLang`
  inline en `site/index.html`, mientras que `/gallery/`, `/pricing/`, `/news/` y
  las landings usan `site/js/i18n.js`; el botón también cambia de markup
  (`#lang-btn` con texto directo en la home, `.tb-lang-label` en el resto). Al
  cambiar de idioma y navegar aparecen etiquetas, `aria-label`, títulos o
  textos sin traducir/desactualizados. Migrar la portada a `i18n.js` (o extraer
  un módulo común) con una única clave de persistencia (`mana-lang`), un único
  `applyTranslations`, un único patrón de botón/aria y el evento
  `mana:langchange`; comprobar `html[lang]`, `<title>`, meta sociales, footer,
  cabecera y selector tras navegar `/` → `/gallery/` → `/pricing/` → `/news/` →
  landing y volver. Criterio: el idioma elegido se mantiene y la UI es idéntica
  en todas las páginas, sin parpadeos ni cadenas en el idioma anterior. Añadir
  regresión Playwright de navegación entre páginas en ES/EN. (05-12) — La
  portada ya carga `lang-detect.js` + `i18n.js`, usa `#lang-btn` con
  `.tb-lang-label`, `MANA_PAGE_META` y la clave única `mana-lang`; el resto de
  páginas públicas comparten el mismo módulo, botón, `applyTranslations` y
  evento `mana:langchange`, y todas las claves `data-i18n*` existen en ES/EN.
  Faltaba ejecutar la regresión: `lang-navigation.spec.js` existía pero no
  estaba en `testMatch` y su comprobación de `/gallery/` esperaba el navbar
  compartido (tarea aparte), así que se añade al config y se adapta a la
  topbar propia de la galería. La suite completa queda en 185/185.

- [x] **Mismo menú superior en `/gallery/` que en la portada**. La galería usa
  hoy un `.topbar` propio con «Menú / Inicio / Mis mapas / Crear mapa» y estilos
  distintos, mientras la portada usa `.masthead` con «News / Changelog /
  Precios / Menú / Abrir app». Extraer el menú de la portada a un componente
  compartido (`site-navbar`/`masthead`) y reutilizarlo en `/gallery/` y en el
  resto de páginas públicas, decidiendo dónde encajan «Mis mapas» y «Crear
  mapa» (por ejemplo, en el panel «Menú») y conservando las acciones de sesión
  si las hay. Criterio: misma jerarquía visual, orden de enlaces, hover/focus,
  comportamiento del menú móvil, `aria-label` y estilos a 320 px y escritorio;
  una sola fuente de verdad para el CSS/HTML de la cabecera. (05-12) — La
  portada abandona `.masthead`, la galería abandona `.topbar` y ambas adoptan el
  mismo markup que News, Precios, Changelog, About, Tasks y las landings:
  `header.site-navbar > .site-navbar__inner > .brand + nav.site-navbar__actions`
  con «News / Changelog / Precios» y el panel «Menú». `site-navbar.css` queda
  como única fuente (base clara + `--overlay` para la barra flotante de la
  portada + focus/hover y corte móvil a 760 px); `public-theme.css` sólo le
  aplica el tema oscuro. La galería conserva «Mis mapas» como enlace de
  escritorio y en el panel, y usa «Crear mapa» como CTA. Se eliminan los restos
  de `.masthead`/`.topbar` del CSS
  de portada, galería y `public-theme.css`, y `mobile-menu.js` sólo conoce
  `.site-navbar__more`. Regresión en `tests/predeploy/site-navbar.spec.js`
  (jerarquía, orden de enlaces, overlay de portada, 320 px y panel móvil en
  portada y galería); `lang-navigation` actualizado. Suite completa: 190/190.
  Quedan fuera, por no ser cabeceras de contenido público, `site/tasks.html`
  (plantilla de `sync-tasks-page.js`) y las superficies de cuenta
  `my-maps`/`profile`.

- [x] **Corregir regresiones del menú móvil tras unificar la cabecera**.
  La unificación de `site-navbar` dejó dos fallos en móvil: (1) el burger de la
  portada caía 12 px por debajo del centro porque
  `.site-navbar--overlay .site-navbar__link` imponía `height:auto; padding:10px 0`
  al cuadrado de 38×38, y (2) `/changelog/` y cuatro noticias antiguas
  renderizaban el burger sin cargar `/js/mobile-menu.js`, así que el panel no
  abría. Criterio: burger centrado (glifo vs cabecera ≤2 px) en todas las
  cabeceras públicas y toda página con `.site-navbar__more` carga el script.
  (06-12) — Regla `.site-navbar--overlay .site-navbar__more > .site-navbar__menu
  { height:38px; padding:0 }`; el generador
  `.github/scripts/generate_changelog.py` añade `/js/mobile-menu.js` y se
  parchean las cuatro noticias. Regresión: `site-navbar.spec.js` gana el check
  de centrado y prueba el panel en `/changelog/`; nuevo
  `tests/predeploy/mobile-menu-coverage.spec.js` falla si una página con burger
  no carga el script. Auditoría E2E completa en
  `docs/auditoria-menu-footer.html`.

- [x] **Auditar el estudio PDF contra el design system de la app**. El modal usa
  hoy una superficie de papel cálido con tokens propios (`--pdfx-*`) que no
  coinciden con el editor (grafito, `--blue`, `--surface`, `--border`,
  `--radius`). Comparar lado a lado con los modales existentes (auth, compartir,
  selector de marcadores, tutorial), decidir si «papel/estudio de impresión» es
  una superficie intencional y documentada o debe heredar el tema del editor, y
  alinear tipografía, escala, radios, sombras, iconografía, estados hover/focus
  y espaciado. Criterio: revisión visual lado a lado sin colores hardcodeados
  fuera de tokens y con dark/light coherentes. (06-12) — Se mantiene la
  superficie editorial de papel porque la previsualización representa una hoja
  impresa, decisión documentada en `site/css/pdf-export.css`. Todo el chrome
  pasa a tokens `--pdfx-*` (ningún color suelto fuera de los dos bloques de
  tokens), con juego oscuro completo que sigue el grafito del editor y deja el
  papel claro solo en la hoja; radios y foco se alinean con `main.css`, el logo
  se invierte en oscuro y se respeta `prefers-reduced-motion`.
  `tests/predeploy/pdf-studio-theme.spec.js` bloquea colores hardcodeados y
  comprueba claro/oscuro, foco y movimiento reducido.

- [x] **Reutilizar componentes y patrones existentes**. Extraer del modal los
  botones, segmented control, checkboxes, tarjetas y cabecera a piezas
  compartidas (o a CSS con los mismos nombres/tokens que la app) para que no
  derive con el tiempo; revisar que el foco, el `disabled`, el estado `loading`
  y los tamaños móviles sigan los mismos patrones que el resto del editor.
  Criterio: el HTML/CSS del modal no reinventa controles que ya existen.
  (06-12) — `site/css/ui-controls.css` define una sola vez `.mana-btn`
  (primary/ghost/sm/xs, `:disabled` e `.is-busy`), `.mana-seg`,
  `.mana-check`, `.mana-choice-card`, `.mana-modal-head` y `.mana-icon-btn` con
  tokens `--ui-*` tomados de `main.css` (foco 2 px). El estudio PDF solo mapea
  sus tokens `--pdfx-*` a `--ui-*`; el markup añade las clases compartidas y
  conserva los hooks `pdfx-*`, y las páginas del editor cargan la hoja antes de
  `pdf-export.css`. Regresión en `tests/predeploy/pdf-shared-controls.spec.js`
  (markup, ausencia de reglas duplicadas, tokens, orden de carga, foco,
  disabled, loading y tamaños móviles) y `pdf-studio-theme` actualizado; suite
  completa 202/202.

- [x] **Definir y documentar la identidad del estudio PDF**. Si se mantiene la
  estética editorial de papel, documentar en `docs/` sus reglas (paleta,
  tipografía, uso del logo oficial, márgenes, jerarquía, tono de los textos) y
  cómo convive con el tema oscuro; si se descarta, migrar todo a tokens del
  editor. Criterio: una persona nueva puede replicar el diseño sin adivinar.
  (06-12) — `docs/pdf-studio-identity.md` fija las dos superficies (chrome y
  hoja), la paleta del chrome en claro/oscuro y la de la página, la escala
  tipográfica por plantilla, el logo oficial en sus dos representaciones, la
  retícula y los márgenes en px/pt/mm, la jerarquía y el cometido de las cinco
  plantillas, el tono bilingüe con `tr()`, las reglas de convivencia con el
  tema oscuro, los controles compartidos, los antipatrones y un checklist de
  réplica. `tests/predeploy/pdf-identity-doc.spec.js` compara el documento con
  las constantes de la hoja, los tokens `--pdfx-*` y el catálogo real de
  plantillas para detectar deriva; `pdf-export.css` y `pdf-export.js` enlazan
  la referencia en su cabecera. Suite completa 207/207.

- [x] **Coherencia de copy, iconos y microinteracciones**. Revisar nombres
  («Encuadre», «Región», «Vista actual», «Plantillas»), iconos y transiciones
  para que hablen el mismo idioma que la app; añadir `aria-live` y estados
  vacíos/error con el mismo tono. Criterio: el modal se siente parte del
  producto y no una pantalla incrustada. (07-12) — Glosario único (Plantilla /
  Encuadre / Todo el mapa / Vista actual / Zona / Limpiar zona, sin «Región» ni
  «Recorte»), iconos SVG del editor en el chrome (nunca emoji ni el glifo «×»),
  `#pdfx-frame-hint`, `#pdfx-picker-note` y `#pdfx-status` como regiones vivas,
  estados vacíos con salida «Usar todo el mapa», tono `is-warning`/`is-error`
  compartido y entradas suaves anuladas con `prefers-reduced-motion`. Documentado
  en `docs/pdf-studio-identity.md` §6.1–6.2 y cubierto por
  `tests/predeploy/pdf-copy-coherence.spec.js` (8/8).

- [x] **Generar el PDF con geometría y texto vectoriales**. Hoy cada página se
  rasteriza a JPEG y al hacer zoom se ven los píxeles. Migrar a un pipeline que
  escriba primitivas PDF (paths para polígonos/líneas, rectángulos para tarjetas
  y leyendas, texto con fuentes embebidas) o usar `svg2pdf`/jsPDF con soporte de
  `clipPath`, gradientes y fuentes. Los emoji/marcadores deben convertirse a SVG
  del catálogo `js/markers.js` o a imágenes de alta resolución, no depender de
  la fuente del sistema. Criterio: al 800 % el mapa, las etiquetas, las guías y
  la tabla se ven nítidos; el texto es seleccionable/buscable y el PDF pesa
  menos que el raster equivalente. (08-12) — `site/js/pdf-export.js` compone la
  hoja en SVG y la convierte con jsPDF + svg2pdf (paths, gradientes y texto
  real); embebe DM Sans/DM Mono desde `site/fonts` y solo las variantes que la
  hoja usa, congela los emoji en PNG a 4× y conserva el raster JPEG como
  respaldo para mapas densos o si las librerías no cargan.
  `tests/predeploy/pdf-vector.spec.js` verifica PDF sin `DCTDecode`, fuentes
  embebidas, texto extraíble, emoji como imagen y que el vector pesa menos que
  el raster equivalente (82 KB frente a 87 KB en la hoja de prueba). Documentado
  en `docs/pdf-studio-identity.md` §5. Suite completa 219/219.

- [x] **Fuentes y tildes**. Embeber DM Sans/DM Mono (o usar una fuente estándar
  con soporte Latin-1) y verificar acentos, ñ, «·», «—» y comillas en todas las
  plantillas; evitar que el PDF dependa de fuentes instaladas en el sistema.
  Criterio: mismo texto en macOS, Windows, Linux e iOS sin caracteres corruptos.
  (08-12) — El PDF vectorial embebe DM Sans/DM Mono desde `site/fonts` (solo las
  variantes usadas) y `tests/predeploy/pdf-fonts.spec.js` comprueba en las cinco
  plantillas que el ToUnicode de las fuentes incrustadas contiene á é í ó ú ñ ·
  — « » ‘ ’ “ ”, que hay `FontFile2` y que los metadatos conservan las tildes.
  Suite completa 224/224.

- [x] **Optimización de geometría para vectores**. Un mapa de 205 polígonos o
  10.000 puntos puede generar un PDF enorme. Simplificar por escala de página
  (Douglas-Peucker con tolerancia ligada al tamaño impreso), eliminar anillos
  diminutos, deduplicar paths y limitar puntos/labels por página sin perder
  topología. Criterio: PDF <10 MB por página en los mapas más densos y tiempo de
  generación aceptable. (08-12) — `renderMap` proyecta a puntos de la hoja y
  simplifica cada anillo/línea con Douglas-Peucker iterativo antes de escribir
  el path; la tolerancia (0,12–0,45 pt) depende del tamaño impreso de la
  plantilla y es invisible al imprimir o ampliar. Los anillos con área < 0,35 pt²
  se descartan (salvo el mayor de cada parte de un multipolígono), los paths
  repetidos se declaran una vez en `<defs>` y se referencian con `<use>`
  conservando su relleno, y los puntos anónimos se muestrean a 2.500 por hoja
  cuando el mapa aún va por la ruta vectorial (por encima de 3.000 ya se pintan
  sobre canvas). Las etiquetas ya conservan su tope por plantilla (60–80) y su
  anti-colisión. `ManaPdfExport._debug.last.geometry` expone tolerancia,
  vértices de entrada/salida, anillos descartados y paths reutilizados.
  `tests/predeploy/pdf-geometry.spec.js` cubre simplificación, islas sub-píxel,
  deduplicado con ambos colores en el PDF, límite de puntos y el respaldo
  raster. Suite completa 227/227.

- [x] **Raster de respaldo de alta calidad**. Si algún efecto no se puede
  vectorizar (sombras, texturas, emoji), usar PNG/300 DPI en lugar de JPEG para
  las zonas rasterizadas y mantener el resto vectorial; ofrecer un selector
  «Vectorial / Alta calidad (300 DPI) / Borrador». Criterio: no hay texto
  borroso ni artefactos JPEG en impresión. (09-12) — `site/js/pdf-export.js`
  añade los modos `vector`/`high`/`draft`: el vector sigue siendo la ruta
  preferente (emoji a 300 DPI en `high`), el raster de respaldo usa 300 DPI sin
  pérdida (`FlateDecode`/zlib vía `CompressionStream`) en `high` y 96 DPI JPEG
  en `draft`; el selector segmentado sincroniza `aria-pressed`, la ayuda y la
  analítica (`pdf_quality` y `export.quality`). `tests/predeploy/pdf-quality.spec.js`
  cubre los tres modos, el 300 DPI sin `DCTDecode`, el borrador ligero y el
  vector con jsPDF.

- [x] **Metadatos y preparación para imprenta**. Añadir título, autor, asunto,
  palabras clave y fecha al PDF; valorar marcas de corte, sangrado, tamaño exacto
  de página y perfil de color. Criterio: el PDF se imprime al 100 % sin recortes
  y los metadatos son correctos. (09-12) — `site/js/pdf-export.js` centraliza los
  metadatos en `pdfMetadata()`: la ruta vectorial los pasa a
  `setProperties`/`setCreationDate` y la raster escribe el diccionario `/Info`
  con `Title`, `Author`, `Subject`, `Keywords`, `Creator`, `Producer`,
  `CreationDate` y `ModDate` (UTF-16BE con BOM si hay acentos). Las páginas
  declaran `TrimBox` y `BleedBox` iguales al `MediaBox` (sin sangrado ni marcas
  de corte) y el cartel corrige su alto a 1984,25 pt para 70 cm exactos; el modal
  avisa de imprimir al 100 %. `tests/predeploy/pdf-metadata.spec.js` cubre ambas
  rutas, el UTF-16, las cajas de página y el tamaño del cartel. Queda pendiente
  el perfil ICC incrustado: ambas rutas siguen en `DeviceRGB` y la conversión se
  hace en el RIP/Acrobat.

- [x] **Pruebas de fidelidad**. Tests automatizados que comparen dimensiones de
  página, número de páginas, presencia de texto y que el mapa no esté vacío;
  prueba manual al 400–800 % en visor de PDF y en impresión. Criterio: no vuelve
  a colarse una página rasterizada o borrosa sin detectarse. (09-12) —
  `tests/predeploy/pdf-fidelity.spec.js` descarga un PDF real de cada plantilla y
  `scripts/lib/pdf-fidelity.js` lee su estructura: tamaño exacto de página, una
  sola página, texto decodificado del `/ToUnicode`, fuentes incrustadas, cuerpo
  mínimo de 6 pt, operadores de trazado y los rellenos de las features; el caso
  raster exige `full-page-raster`/`no-text`, y una guardia nueva compara los
  tamaños del inspector con los `_templates` reales de `site/js/pdf-export.js`
  para que no haya deriva. `scripts/tools/check-pdf-fidelity.js` valida un PDF
  descargado y `docs/pdf-fidelity.md` recoge el checklist manual al 400–800 % e
  impresión al 100 %.

- [x] **Selector de región más preciso**: zoom/pan con rueda y doble clic, (09-12)
  controles +/−, reinicio y asas para redimensionar el rectángulo existente
  (hoy solo se puede dibujar uno nuevo). Criterio: seleccionar una isla o una
  provincia pequeña sin tener que ampliar el mapa del editor.

- [x] **Guía de aspecto y área segura según la plantilla**. Mostrar en el (10-12)
  selector el marco de la página (A4 vertical/horizontal, póster) y avisar si
  el recorte dejará márgenes o se recortará al aplicar la plantilla. Criterio:
  el encuadre seleccionado coincide visualmente con el PDF final.

- [x] **Encuadre por capa/grupo**: añadir un desplegable «Ajustar a…» con los (10-12)
  bounds de cada `_manaGroupName` visible, además de Todo / Vista actual /
  Región. Criterio: exportar solo los volcanes o solo un grupo sin dibujar el
  rectángulo a mano.

- [x] **Actualizar la vista sin cerrar el modal**: botón «Capturar vista actual» (11-12)
  que lea `map.getBounds()` en ese momento, o permitir minimizar el modal para
  ajustar el mapa y volver. Criterio: Vista actual no depende de haber hecho
  zoom antes de abrir el diálogo.

- [x] **Región persistente y visible**: conservar la región al cambiar de (12-12)
  plantilla u opciones y mostrar un chip con el encuadre activo y un botón para
  limpiarlo. Criterio: cambiar de Dossier a Atlas no pierde el zoom elegido.

- [x] **Criterio de datos en el borde de la región**. Definir si un polígono que (12-12)
  cruza el recorte cuenta entero o solo la parte visible para leyenda, tabla y
  KPIs; hoy se incluye si intersecta. Documentarlo en el modal y aplicar el
  mismo criterio a etiquetas. Criterio: los totales del PDF son explicables.

- [x] **Antimeridiano y mapas oceánicos/polares**. Probar regiones que cruzan (13-12)
  ±180, vistas con wrap y mapas de puntos en el Pacífico; evitar rectángulos
  que abarcan el mundo entero al seleccionar cerca del borde. Criterio: el
  encuadre y el filtrado de datos son correctos en esos casos.

- [x] **Densidad de etiquetas controlable**: Ninguna / Automática / Todas, o un
  slider, con prioridad por valor o superficie. Hoy el límite es fijo (60–80)
  y se descartan etiquetas sin explicar por qué. Criterio: el usuario entiende
  y controla cuántas etiquetas aparecen. (11-12) — El estudio añade un
  segmentado «Densidad» junto a la casilla de etiquetas: Ninguna (0),
  Automática (80, por defecto) y Todas (sin tope; el anti-solape sigue
  decidiendo). La prioridad es por superficie del ancla y la densidad forma
  parte de la clave de caché, así que cambiar de modo repinta al momento y
  `pdf_labels` mide la elección. Cubierto por `tests/predeploy/pdf-labels.spec.js`.

- [x] **Anti-solapamiento real**: evitar también el solapamiento con
  marcadores/emoji, no solo entre textos; medir el ancho real con
  `measureText`/canvas y, si hace falta, usar guías o leader lines. Criterio:
  ninguna etiqueta tapa un icono o queda ilegible en clusters. (11-12) — Las
  etiquetas se miden con `measureText` (con estimación conservadora como
  respaldo) y los marcadores/emoji ya proyectados reservan su caja antes de
  colocar texto, así que ninguna etiqueta tapa un icono o un punto. Las guías
  (leader lines) no fueron necesarias: la etiqueta se descarta si no hay hueco.
  Regresión en `pdf-labels.spec.js`.

- [x] **Etiquetas solo dentro de la región**: filtrar las features por el
  encuadre antes de rotular, evitar textos cortados en el borde y repetir el
  nombre en multipolígonos con criterio. Criterio: el PDF no muestra etiquetas
  de elementos que no se ven. (11-12) — `renderMap` filtra por intersección con
  el encuadre antes de proyectar (también acelera el dibujo de una zona pequeña
  de un mapa mundial) y ese mismo conjunto alimenta las etiquetas, que además
  se descartan si su caja no cabe entera en el marco. Un multipolígono rotula
  una sola vez, en su anillo mayor. Regresión en `pdf-labels.spec.js`.

- [x] **Respetar `_manaLabelStyle`**: tamaño, color, halo, familia y `enabled`
  por grupo; si el usuario desactiva etiquetas en el editor, el PDF no debe
  reactivarlas por defecto sin avisar. Criterio: el PDF coincide con la vista
  del editor. (11-12) — Se respetan `enabled` (una feature apagada no se
  rotula), `field`, `fontSize`, `fontWeight`, `color`, `haloColor` y
  `haloWidth`; la familia sigue siendo DM Sans porque es la única incrustada
  (documentado en `docs/pdf-studio-identity.md` §5.3). La casilla de etiquetas
  ya viene desmarcada si el editor no tiene ninguna activa. Regresión en
  `pdf-labels.spec.js`.

- [x] **Topónimos en español**: usar `_manaName`/`País` en mapas `lang:es` y (15-12)
  abreviar nombres largos con criterio («Rep. Dem. del Congo»). Criterio: no
  vuelven a aparecer «United States of America» ni etiquetas en inglés.

- [x] **Marcadores vectoriales en el PDF**: sustituir el emoji del sistema por (15-12)
  el SVG del catálogo `js/markers.js` para que el resultado sea idéntico en
  macOS, Windows, Linux e iOS y no dependa de la fuente de emoji. Criterio:
  mismo icono y tamaño relativo que en el editor.

- [x] **Callouts manuales (líneas de guía)**. Añadir una capa de anotaciones (16-12)
  independiente de las etiquetas: elegir una feature desde una lista o haciendo
  clic en el preview, escribir el texto del callout, situar la etiqueta y el
  ancla, elegir lado (izquierda/derecha/arriba/abajo) y estilo de línea (recta,
  codo, punteada), halo, color y tamaño. Debe poder editarse, ocultarse y
  borrarse. Criterio: se pueden añadir 2–5 callouts a un mapa sin tocar el
  GeoJSON ni el editor y aparecen en el PDF en la misma posición.

- [x] **Callouts automáticos para los valores destacados**. Reutilizar y (16-12)
  generalizar la lógica de guías en L de `site/js/share-card.js` para proponer
  callouts de los N valores más altos (o más bajos) de la clave de leyenda, con
  colocación inteligente a izquierda/derecha, límite configurable y opción de
  aceptar, editar o descartar cada uno. Criterio: un mapa coroplético genera
  callouts legibles sin solaparse con etiquetas, leyenda o tabla.

- [x] **Anti-colisión y jerarquía de anotaciones**. Resolver el solapamiento (17-12)
  entre callouts, etiquetas, marcadores y bordes de la página; priorizar
  callouts manuales sobre automáticos y ofrecer guías/leader lines cuando la
  etiqueta no quepa cerca del punto. Criterio: ninguna anotación tapa otra ni
  queda fuera del área imprimible.

- [x] **Callouts vectoriales y accesibles**. Exportar líneas, puntos y texto de (17-12)
  los callouts como vectores (no imágenes), con texto seleccionable y nombres
  accesibles; permitir moverlos con teclado y anunciar el estado en el modal.
  Criterio: al hacer zoom los callouts siguen nítidos y se pueden revisar sin
  ratón.

- [x] **Persistencia y plantillas de anotación**. Guardar los callouts junto con (17-12)
  la configuración de exportación (localmente y, si aplica, en el mapa) para
  reutilizarlos al reabrir el PDF; permitir guardar un «set» de callouts como
  plantilla. Criterio: cerrar y reabrir el modal no pierde las anotaciones.

- [x] **Más plantillas y formatos**: informe de 2 páginas con portada, A5, (18-12)
  Carta/Tabloide y «solo mapa». Reutilizar el motor actual y añadir selector de
  tamaño y orientación. Criterio: elegir formato sin romper el encuadre.

- [x] **Metadatos editables en el modal**: título, subtítulo, descripción, (19-12)
  fuente, año y autor; toggles para logo, leyenda, tabla, notas, QR y escala.
  Recordar las preferencias del usuario. Criterio: se puede ajustar el PDF sin
  editar el nombre del proyecto ni las propiedades del mapa.

- [x] **QR y atribución**: QR al mapa interactivo (`/gallery/?slug=…` o URL (19-12)
  actual) y línea de crédito/fuente; opción de ocultarlo. Criterio: el PDF
  impreso lleva al mapa vivo sin depender de escribir una URL.

- [x] **Calidad de impresión**: opción 150/300 DPI, metadatos del PDF (19-12)
  (título/autor/asunto), marcas de corte/sangrado y, si es viable, texto
  vectorial en lugar de página rasterizada. Criterio: texto nítido a tamaño
  real y peso razonable (<10 MB por página).

- [x] **Modo B/N y alto contraste**: plantilla imprimible en blanco y negro y (20-12)
  revisión de contraste WCAG de leyendas/tablas. Criterio: legible en
  impresora láser y para baja visión.

- [x] **Miniaturas y peso estimado**: previews reales perezosas con skeleton, (21-12)
  sin bloquear, y mostrar número de páginas y peso estimado antes de descargar.
  Criterio: el usuario sabe qué va a obtener y cuánto tarda.

- [x] **Accesibilidad del modal y del selector**: focus trap, devolver el foco a
  `Exportar`, `aria-live` para el estado, navegación por teclado en el selector
  (flechas para mover/redimensionar) y `prefers-reduced-motion`. Criterio: todo
  el flujo se completa sin ratón. (11-12) — El estudio atrapa el Tab dentro del
  diálogo, entra con el foco en la plantilla elegida y lo devuelve al botón que
  lo abrió al cerrar. Las plantillas (radiogroup) se recorren con flechas y el
  selector de zona acepta flechas para mover, Mayús+flechas para redimensionar,
  `+`/`-` para zoom e Intro para aplicar, con el mapa como elemento enfocable
  y `aria-label` de instrucciones. De paso, «Limpiar zona» queda deshabilitada
  mientras no haya selección. Regresiones en `pdf-labels.spec.js` («focus is
  trapped…» y «the region picker works fully from the keyboard»).

- [x] **i18n completa**: fechas, números, tamaños de papel, nombres de (21-12)
  plantillas y textos de estado en ES/EN; respetar `lang` del mapa para los
  topónimos. Criterio: no se mezclan idiomas en el PDF ni en el modal.

- [x] **PDF en la vista pública y en compartir**: añadir la descarga PDF a (21-12)
  `/gallery/?slug=…` junto a PNG y a las opciones de compartir, con las mismas
  plantillas/encuadre. Criterio: el visitante puede descargar sin pasar por el
  editor. Valorar antes si es gratis o Pro (decisión de producto).

- [x] **Compartir en móvil**: `navigator.share` para el PDF cuando el (21-12)
  navegador lo soporte, con descarga como fallback. Criterio: en iOS/Android se
  puede enviar el PDF a Archivos/Correo/Mensajes.

- [x] **Analítica anónima**: eventos de apertura, plantilla, encuadre,
  descarga y error (sin datos personales) para priorizar mejoras. Criterio: se
  puede medir qué plantilla y qué modo de encuadre se usan. (25-11) —
  `pdf_open`, `pdf_template`, `pdf_frame` y `pdf_error` miden apertura, plantilla,
  encuadre y fallos (incluido mapa vacío), y `export` (`format: 'pdf'`) mide la
  descarga con plantilla, encuadre, opciones y tramo de elementos; nunca viajan
  título, slug, textos ni coordenadas. `monthly-report-metrics.js` ya cuenta los
  cuatro eventos nuevos y `tests/predeploy/pdf-analytics.spec.js` cubre el
  payload anónimo, plantilla/encuadre, descarga, error y mapa vacío.

- [x] **Mapa «Ganador por provincia» (generales del 29N, España)**: coropleta
  provincial con el partido más votado en cada circunscripción. Fuente
  obligatoria y citada: resultados oficiales del Ministerio del Interior
  (`infoelectoral.mir.es`, escrutinio del 29-11-2026), rellenando `dataSource` y
  `dataDate` con la hora del escrutinio usado; **prohibido inventar o extrapolar
  resultados** (si el escrutinio no está cerrado, esperar y no publicar).
  Geometría: reutilizar NUTS-3 de
  `data/sources/housing-price-spain/nuts3-es-2021.geojson` con el mismo recorte
  y agrupación Canarias/Baleares de `scripts/maps/gen-voto-exterior-espana.js`.
  Paleta: cualitativa por partido (variable categórica, excepción justificada a
  la rampa mono de §3) con borde blanco fino y leyenda partido→color; popups con
  partido, % de voto, escaños y participación. Criterio: 52 provincias + Ceuta y
  Melilla sin duplicados, `featureCount` coherente, tests 19/19 en verde y
  verificación REST (`isPublished`, `featureCount`) + revisión móvil/escritorio.
  (30-11) — Publicado en Firestore como `ganador-provincia-29n-espana` (52
  circunscripciones, 142 KB): geometría NUTS-3, PP azul / PSOE rojo / EH Bildu
  verde, leyenda categórica y popups con votos, %, escaños y participación.
  Datos del Ministerio del Interior (escrutinio provisional del 29N, 99,99 %);
  landing, OG card, JSON-LD, sitemap y auditoría de galería en verde; suite
  Playwright 132/132.

- [x] **News del 30-11-2026: resultados de las generales del 29N**: pieza ES/EN
  sobre el escrutinio en España con el mapa «Ganador por provincia» enlazado
  dentro del artículo (y en `/gallery/?slug=…`). Ilustración pixel art original
  1080×1080 con fondo transparente en `site/assets/news/`. Criterio: datos
  electorales reales con fuente y fecha citadas, sin bloques de «Caso de uso» ni
  enlaces relacionados en el pie, y enlace al mapa funcionando en ES y EN.
  (30-11) — Publicada la pieza bilingüe `ganador-provincia-29n-espana` /
  `spain-29n-election-province-winner` con ilustración pixel art 1080×1080
  transparente, mapa embebido, tabla de las 12 provincias no ganadas por el PP y
  fuentes oficiales; sin «Caso de uso» ni enlaces relacionados en el pie.

- [x] **Medir el clic artículo→mapa en News y calcular la conversión**.
  El informe de noviembre sabe cuántas sesiones llegan a un artículo, pero no si
  el lector sigue al mapa: no existía ningún evento para el enlace del mapa
  embebido, la pantalla completa ni los enlaces del cuerpo o las fuentes. Medir
  el clic en todos los enlaces al mapa que ya lleva cada pieza (sin tocar el pie
  `footer-cta-dark`, que solo lleva su CTA) y publicar la conversión en el JSON
  del informe mensual, separando colocación y mapa de destino. Criterio: el clic
  emite un evento anónimo con artículo, mapa, tipo de destino y colocación;
  respeta el opt-out interno; el informe expone clics, mes anterior y
  conversión; y hay regresión Playwright. (01-12) —
  `site/js/tracking.js` emite `article_map_click` solo en artículos de News
  (`data-page-type="news"`): `slug`, `mapSlug`, `target`, `kind`
  (`landing`/`gallery_view`/`map_view`), `placement` (`map_embed`, `body`,
  `sources`, `cta`), `lang` y `matchesArticle`; cubre la ficha del
  mapa, el visor, la pantalla completa y los enlaces del cuerpo sin texto ni
  datos personales, y respeta `mana-notrack`. `monthly-report-metrics.js` añade
  `news.map_clicks`, `map_clicks_previous_month`, `map_click_conversion_pct`
  (clics / sesiones externas en artículos), `map_click_placements`,
  `map_click_targets` y `map_click_articles`, lo documenta en `methodology` y lo
  imprime en el esqueleto Markdown. `tests/predeploy/news-map-clicks.spec.js`
  cubre payload, colocaciones, enlaces ajenos, índices, opt-out, artículo real y
  el cálculo de conversión. Pendiente de la directiva 2026-12: revisar la
  instrumentación de `share` y el filtrado por ASN/user-agent (prioridad 1) y la
  copy del CTA; las plantillas base (mapas nuevos) quedan pospuestas por el
  filtro mensual.

- [x] **AI-01 · Parser de intención con precedencia correcta (bloqueante)**. (22-12)
  Las regex de color y de mapa base de `parseLocalCommand` coinciden en
  cualquier parte de la frase: «añade un punto rojo en Madrid» solo cambia el
  color y no crea el punto; «añade un punto en Tokio y pon el globo 3d» solo
  activa el globo. Anclar los comandos de estilo a la frase completa o a una
  forma explícita («color …», «pon la vista …», «cambia a satélite») y dejar que
  el resto se interprete como intención de creación. Criterio: los tres casos
  del informe E2E crean la feature esperada y conservan el color pedido; tests
  ES/EN en la suite del chat. (05-12) — `site/js/chat.js`
  (`parseLocalCommand`, `processRegex`); tests en
  `tests/predeploy/chat-e2e.spec.js`.

- [x] **AI-02 · Undo y estado en todas las acciones de la IA (bloqueante)**. (22-12)
  `add_point`, `draw_line`, `draw_polygon`, `add_multiple_points`, etc. mutan el
  mapa sin `pushUndo()` ni `stats()`: Ctrl+Z no revierte lo que añade la IA.
  Envolver toda mutación en un helper que llame a `pushUndo()` antes y a
  `stats()`/indicador de guardado después. Criterio: añadir con IA y pulsar
  Ctrl+Z elimina la feature; el contador de elementos y el auto-guardado se
  actualizan. (05-12) — `site/js/chat.js`, `site/js/undo-redo.js`,
  `site/js/persistence.js`.

- [x] **AI-03 · Confirmación y limpieza en el borrado de la IA (bloqueante)**. (22-12)
  El tool `clear_map` vacía el mapa sin confirmación y deja `_manaGroupMeta`
  huérfano (`features: 0`, `groups: 2`). Delegar en `clearAll()` (que ya pide
  confirmación) o replicar su limpieza: metadatos de grupo, overlays de
  etiquetas, WMS, contadores y nombre de proyecto. Criterio: «borra todo» pide
  confirmación, cancela sin cambios y, al confirmar, deja 0 features y 0
  grupos. (05-12) — `site/js/chat.js`, `site/js/tools.js`.

- [x] **AI-04 · Escape y saneado de la salida (XSS, crítica)**. (23-12)
  `addMsg` inyecta la respuesta del modelo con `innerHTML` y los popups incrustan
  el `display_name` del geocodificador sin escapar: un `<img onerror>` del
  proveedor se ejecuta. Escapar primero y aplicar después el formato markdown;
  escapar etiquetas y atributos en popups y validar colores hex. Criterio: un
  payload `<img src=x onerror=…>` se muestra como texto y no ejecuta script;
  regresión con ese caso. (05-12) — `site/js/chat.js` (`formatMsg`, `addMsg`,
  `add_point`, `add_multiple_points`).

- [x] **AI-05 · Tool args seguros y tool_result agrupados en Anthropic (alta)**. (23-12)
  `JSON.parse(tc.function.arguments)` sin protección tumba el turno al fallback
  local con el error crudo. Además `_anthropicConvertMessages` emite un mensaje
  de usuario por cada `tool_result`; con dos tools en un turno el payload (roles
  `…user,user`) es inválido para la API real. Proteger el parseo y devolver al
  modelo un error de tool limpio; agrupar todos los `tool_result` del turno en un
  único mensaje de usuario. Criterio: args inválidos no rompen ni ejecutan
  comandos locales; dos tool_use producen un solo mensaje con dos resultados.
  (05-12) — `site/js/chat.js` (`processAI`, `_anthropicConvertMessages`).

- [x] **AI-06 · Acceso al chat en móvil (alta)**. (23-12)
  A 390 px `#chat-panel` queda fuera de pantalla y `#mobile-chat-toggle` está en
  `display:none`: no hay forma de abrir el asistente en teléfono. Reactivar el
  toggle (o una entrada en el menú móvil) y cablearlo a
  `#chat-panel.mobile-open`, con cierre por overlay y Escape. Criterio: a 390 px
  se abre y se cierra el chat; sin scroll horizontal ni solapamientos. (05-12) —
  `site/css/main.css`, `site/js/responsive.js`, `site/map/index.html`.

- [x] **AI-07 · Contexto de mapa acotado (alta)**. (24-12)
  `processAI` inyecta el GeoJSON completo en el system prompt en cada mensaje:
  medido 43.904 caracteres (~11k tokens) con 300 features, y se reenvía por cada
  ronda de tools. Construir un resumen compacto (capas, tipos, conteos, capa
  activa, título y muestra de N features) y expandir solo bajo demanda. Criterio:
  con 300 features el system prompt queda por debajo de ~2k tokens y las
  respuestas siguen citando el estado del mapa. (05-12) — `site/js/chat.js`.

- [x] **AI-08 · Feedback veraz y chips de acción (media)**. (24-12)
  Con el mapa vacío, «exporta como GeoJSON» responde «Mapa exportado» aunque
  `exportAs` avisa de que no hay elementos y no descarga nada. Mostrar los
  resultados reales de cada tool (chips: «+ Punto Madrid», «Ruta 530 km · 5 h») y
  no declarar éxito sin efecto. Criterio: exportación vacía informa de que no hay
  elementos; cada acción ejecutada deja constancia visible. (05-12) —
  `site/js/chat.js`, `site/js/import-export.js`.

- [x] **AI-09 · Errores amigables, reintento, cancelar y streaming (media)**. (24-12)
  Los fallos muestran el texto crudo del proveedor o del parser («API 500: …»,
  «Expected property name…») y no hay forma de cancelar. Traducir a mensajes
  accionables con reintento y backoff 429/5xx, añadir AbortController (botón
  Detener) y streaming cuando el proveedor lo soporte. Criterio: un 500 muestra
  un mensaje claro con «Reintentar»; se puede cancelar una respuesta en curso; no
  se filtran trazas internas. (05-12) — `site/js/chat.js`.

- [x] **AI-10 · Pegar datos y convertirlos en mapa (CSV/GeoJSON, alta)**. (25-12)
  El chat solo geocodifica nombres; falta el flujo de mayor valor: pegar una
  tabla CSV, un GeoJSON o una URL y verlo en el mapa. Reutilizar
  `import-export.js` y ofrecer una vía sin clave API obligatoria. Criterio: pegar
  CSV con lat/lng o un GeoJSON crea features con atributos; los errores de
  formato se explican; funciona sin clave. (05-12) — `site/js/chat.js`,
  `site/js/import-export.js`, `site/map/index.html`.

- [x] **AI-11 · Features por coordenadas y edición por nombre (alta)**. (25-12)
  Añadir features por lat/lng (sin geocodificar) y renombrar, mover, borrar o
  reestilizar una feature existente por su nombre. Criterio: «pon un punto en
  41.38, 2.17 llamado Port» crea el punto exacto; «borra Port» elimina solo esa
  feature; las acciones son reversibles (AI-02). (05-12) — `site/js/chat.js`,
  `site/js/map-core.js`, `site/js/context-menu.js`.

- [x] **AI-12 · Capas, etiquetas, rampas y leyendas por IA (alta)**. (26-12)
  Exponer tools para crear o seleccionar capa, aplicar `_manaLabelStyle` completo,
  rampas monocromáticas ordenadas por dato y leyenda (`buildLegendForKey`),
  respetando el estándar de publicación de AGENTS.md. Criterio: «colorea por
  población de claro a oscuro y añade leyenda» genera una capa con rampa ordenada
  y leyenda válida; etiquetas con haloWidth ≥ 2. (05-12) — `site/js/chat.js`,
  `site/js/categorize.js`, `site/js/context-menu.js`,
  `scripts/tools/backfill-map-legends.js`.

- [x] **AI-13 · Metadatos del mapa e import por URL/OGC (media)**. (27-12)
  Poder fijar título, descripción, `dataSource` y `dataDate`, e importar GeoJSON
  remoto o capas WMS/OGC desde el chat. Criterio: los metadatos quedan en el
  documento/mapa y se exportan; una URL GeoJSON y un WMS válidos se añaden y son
  visibles en la leyenda/capa. (05-12) — `site/js/chat.js`,
  `site/js/ogc-loader.js`, `site/js/persistence.js`.

- [x] **AI-14 · i18n completo, accesibilidad y ayuda única (media)**. (27-12)
  `help()` imprime la lista de comandos dos veces y varios mensajes están fijos en
  español (exportaciones, «Resultados:», «Tipo:», ayuda). Unificar la ayuda, mover
  todo a i18n ES/EN, marcar `#chat-messages` como `aria-live` y anunciar el
  indicador de escritura. Criterio: la ayuda aparece una sola vez y se traduce;
  mensajes y typing se anuncian a lectores de pantalla. (05-12) —
  `site/js/chat.js`, `site/js/i18n.js`, `site/map/index.html`.

- [x] **AI-15 · Ajustes: probar conexión, clave de sesión y privacidad (media)**. (27-12)
  Añadir un botón «Probar conexión» (ping de 1 token), validación de clave,
  opción de guardar solo en la sesión y un aviso claro de que el mensaje y los
  datos del mapa se envían al proveedor; dejar de presentar la clave en base64
  como si estuviera protegida. Criterio: una clave inválida se detecta antes de
  chatear; el aviso de privacidad es visible; la opción de sesión no persiste.
  (05-12) — `site/js/chat.js`, `site/map/index.html`.

- [x] **AI-16 · Resultados de búsqueda accionables (media)**. (28-12)
  `busca museos en Roma` devuelve una lista en texto plano sin acción. Renderizar
  resultados clicables con «añadir al mapa» y desambiguación cuando hay varias
  coincidencias. Criterio: cada resultado se puede convertir en feature; los
  ambiguos permiten elegir; funciona en ES/EN. (05-12) — `site/js/chat.js`.

- [x] **AI-17 · Proxy de IA y cuotas con Firebase Functions (alta, opcional)**. (28-12)
  Las llamadas van del navegador al proveedor con la clave en `localStorage`
  (base64) y `anthropic-dangerous-direct-browser-access`. Si la IA pasa a ser
  central, mover la llamada a una Function que guarde la clave en servidor,
  aplique cuotas por uid y haga streaming, sin exponerla al cliente. Criterio: el
  cliente nunca recibe la clave; se aplican límites por usuario; el modo BYO-key
  sigue disponible. (05-12) — `functions/` (nuevo), `site/js/chat.js`;
  revisar `firestore.rules` solo si la cuota lo exige.

- [x] **AI-18 · Suite E2E de regresión del chat (alta)**. (28-12)
  Hoy solo hay un test que comprueba que el panel es visible. Convertir el harness
  de la auditoría (mock de Nominatim/OSRM/proveedor) en specs estables:
  precedencia del parser, undo, confirmación de borrado, XSS, Anthropic con dos
  tools, móvil a 390 px, contexto acotado con 300 features y feedback de
  exportación. Criterio: los casos del informe quedan cubiertos y en verde en
  `tests/predeploy/` sin depender de red real. (05-12) —
  `tests/predeploy/chat-e2e.spec.js` (nuevo); presentación en
  `docs/ai-chat-before-after.html`.

- [x] **Auditar en producción `mapview` y `share` antes del cierre de diciembre (29-12)
  (prioridad 1 de la directiva 2026-12)**. La auditoría de galería del 29-12 da
  61 mapas listados y `audit-gallery-quality` en verde (0 incidencias de popups,
  paleta y puntos), así que lo que falta es saber si la instrumentación que
  arregló `traffic-quality` (02-12) funciona de verdad: en noviembre `mapview`
  cae a 86 desde 122 y `share` pasa de 17 a 0 con el tráfico triplicado, y
  todavía no hay informe de diciembre. Añadir `placement`/origen al `mapview`
  (ficha `/gallery/?slug=…`, mapa embebido de News, landing y editor) para poder
  leer el embudo artículo→mapa sin depender del total, comprobar en una sesión
  real con la cola de `tracking.js` que un `share` desde la ficha y desde la
  landing llega a Analytics, y si no llega localizar si el emisor está en
  `site/js/gallery-page.js`, `site/js/tracking.js` o el botón retirado.
  Criterio: `monthly-report-metrics.js` publica `mapview` por origen y el JSON de
  diciembre trae `share` > 0 o la causa identificada; regresión Playwright del
  payload y de la cola. Sin proponer mapas nuevos: la directiva pausa el catálogo.

- [x] **Separar leyenda y capas de `bibliotecas-barcelona` (3.º mapa más visto, (30-12)
  45 visitas en noviembre)**. El documento mezcla 11 polígonos de distrito con 41
  `Point` + emoji `emoji_library`, pero `legendKey: "Bibliotecas en distrito"`
  solo existe en los polígonos, así que la leyenda de la ficha (`buildLegendForKey`)
  explica la coropleta de distritos y no las bibliotecas, que son el contenido
  principal; además la clave viva en las features es `Bibliotecas en su distrito`
  y hay una `Bibliotecas en distrito` paralela. Decidir una de las dos vías:
  dividir en dos documentos (`bibliotecas-barcelona` con los 41 puntos y un
  `bibliotecas-por-distrito-barcelona` con los 11 distritos y su rampa), o
  declarar por grupo la leyenda y dejar una única clave numérica coherente entre
  documento y features. Criterio: la leyenda de la ficha corresponde a lo que se
  ve al abrir el mapa, sin claves duplicadas, `featureCount` coherente, landings
  y OG regeneradas y `audit-gallery-quality` en verde.

- [ ] **Ampliar la descripción editorial de las landings con menos texto**.
  Seis fichas del catálogo tienen descripción por debajo de 100 caracteres
  (`ai-labs-headquarters` 69, `most-visited-museums-world` 69,
  `active-volcanoes-world` 80, `busiest-ports-world` 88,
  `highest-peaks-per-continent` 88, `airports-world` 97): cortan la ficha SEO y
  el OG justo en las que el filtro mensual manda priorizar (landings y OG cards
  de mapas existentes). Escribir 140–200 caracteres con dato concreto y fuente
  citada de lo que ya trae el GeoJSON (fecha del dato, número de elementos,
  variable de la leyenda), sin tocar `.card-desc`/`.meta-source` de las tarjetas,
  y regenerar landing y OG card. Criterio: las seis landings superan 140
  caracteres, el texto no repite el título, `dataSource`/`dataDate` siguen
  visibles en la ficha y los checks 11–12 de `audit-gallery-quality` siguen en
  verde.
