# Identidad del estudio PDF

Documento de referencia del estudio de exportación PDF de Maña Maps: el modal
«Descargar PDF» y la hoja que produce. El objetivo es que cualquier persona
pueda replicar o ampliar el diseño sin adivinar valores. Las fuentes de verdad
son `site/css/pdf-export.css` (interfaz), `site/css/ui-controls.css`
(controles compartidos) y `site/js/pdf-export.js` (página impresa y
plantillas); este documento las explica y fija las reglas.

> Prototipo histórico: `docs/pdf-export-templates-preview.html` sirve para ver
> las plantillas en el navegador, pero no es la referencia. Si discrepa, mandan
> el código y este documento.

## 1. Dos superficies, una identidad

El estudio tiene dos superficies deliberadamente distintas:

| Superficie | Qué es | Comportamiento |
| --- | --- | --- |
| **Chrome** (modal) | La mesa de trabajo: cabecera, plantillas, encuadre, opciones, pie. | Papel editorial en tema claro y galería; grafito en el editor oscuro. |
| **Hoja** (previsualización y PDF) | La página que se descarga. | Siempre papel claro, independiente de `data-theme`. |

La previsualización muestra una hoja sobre una mesa, no una pantalla más del
editor. Por eso el chrome puede ser grafito y la hoja blanca. Lo que ambas
superficies comparten es la tipografía, la retícula, los radios, el foco y el
oro como único acento; lo que **no** comparten es el color de fondo.

Archivos implicados:

- `site/css/pdf-export.css`: tokens `--pdfx-*`, layout del modal y juego oscuro.
- `site/css/ui-controls.css`: botones, segmentado, checkbox, tarjeta y cabecera.
- `site/js/pdf-export.js`: constantes de la hoja, primitivas SVG y plantillas.
- `tests/predeploy/pdf-studio-theme.spec.js`,
  `pdf-shared-controls.spec.js`, `pdf-identity-doc.spec.js`: regresiones.

## 2. Paleta

### 2.1 Chrome (tokens `--pdfx-*`)

Los colores del modal se declaran **solo** en los dos bloques de tokens de
`pdf-export.css`: `.pdfx-overlay` (claro/galería) y
`:root[data-theme="dark"] .pdfx-overlay` (oscuro). Ninguna otra regla del
archivo declara un color literal.

| Token | Claro | Oscuro | Uso |
| --- | --- | --- | --- |
| `--pdfx-paper` | `#f7f1e5` | `#0e0f0f` | Fondo del diálogo (degradado superior). |
| `--pdfx-paper-2` | `#efe6d5` | `#080909` | Final del degradado del diálogo. |
| `--pdfx-card` | `#fffdf8` | `#171818` | Tarjetas y superficies elevadas. |
| `--pdfx-ink` | `#232017` | `#f0edf4` | Texto principal y botón primario. |
| `--pdfx-muted` | `#6c6252` | `#b9b6c0` | Texto secundario. |
| `--pdfx-faint` | `#9b8f7b` | `#8a8790` | Etiquetas, pistas y estados. |
| `--pdfx-line` | `rgba(35,32,23,.14)` | `rgba(255,255,255,.10)` | Bordes de 1 px. |
| `--pdfx-gold` | `#b8873c` | `#e8b86d` | Acento: foco del selector, enlaces, spinner. |
| `--pdfx-page` | `#ffffff` | `#fafafa` | Papel de la miniatura y de la hoja. |
| `--pdfx-primary` | `#232017` | `#f0edf4` | Botón primario. |
| `--pdfx-primary-text` | `#fffdf8` | `#171719` | Texto del botón primario (contrario). |
| `--pdfx-focus` | `var(--blue,#0ea5e9)` | `var(--blue,#e8b86d)` | Anillo de foco de 2 px. |
| `--pdfx-overlay` | `rgba(26,22,16,.52)` | `rgba(0,0,0,.62)` | Velo sobre el editor. |

El resto de tokens (`--pdfx-control-*`, `--pdfx-preview-*`, `--pdfx-thumb-*`,
`--pdfx-legend-*`…) derivan de estos y se listan en el propio archivo. La
miniatura de plantilla usa una rampa verde de seis pasos
(`--pdfx-thumb-1`…`--pdfx-legend-6`) para sugerir un mapa coroplético; no es
marca ni debe reutilizarse fuera de la miniatura.

### 2.2 Hoja impresa (constantes de `pdf-export.js`)

| Constante | Hex | Uso |
| --- | --- | --- |
| `INK` | `#111214` | Texto principal, títulos, filetes fuertes. |
| `MUTED` | `#5f6670` | Subtítulos, leyendas y textos de apoyo. |
| `FAINT` | `#6b6660` | Pie, fuente, fechas y datos secundarios (WCAG AA ≥ 4,5:1 sobre papel y blanco). |
| `LINE` | `#e7e3da` | Filetes y bordes de tarjetas. |
| `PAPER` | `#fcf9f2` | Fondo de página. |
| `SOFT` | `#f3ecdf` | Caja de metodología. |
| `MAPBG` | `#f7f2e8` | Fondo del marco del mapa. |
| `ACC` | `#e8b86d` | Banda del cartel, filete de la plantilla minimal y color por defecto de marcadores sin `_manaColor`. |
| `ACC2` | `#d97757` | Reservado (declarado, sin uso en las plantillas actuales). |

Colores auxiliares que aparecen en las plantillas y **no** deben cambiarse por
separado: kicker `#8a6220` (oro oscuro legible sobre papel, WCAG AA),
título de leyenda `#5f6670`, texto de tabla `#26282d`, fondo del cartel
`#fbf7ee`, texto del cartel `#5b431a` / `#4a3714`, tarjeta de la leyenda
`#ffffff` al 95 % con borde `LINE`, nota metodológica `#5b5145`, panel del
atlas `#4a5058` y filete de la nota `#ebe4d7`.

Reglas de color:

1. El oro es **acento**, no superficie. En la hoja se usa en la banda del
   cartel, el filete de minimal y los marcadores por defecto; nunca en párrafos
   ni en titulares.
2. No mezclar los dos papeles: `#f7f1e5` es chrome y `#fcf9f2` es hoja.
3. El azul (`--blue`) solo aparece como foco en el chrome; la hoja no usa azul.
4. La paleta semántica de los datos la aporta el mapa (`_manaColor`); las
   plantillas no recolorean features.
5. **Contraste WCAG**: leyendas, tablas, cabeceras y pies usan tintas oscuras
   sobre papel claro (FAINT `#6b6660` ≥ 4,5:1 sobre `#fcf9f2` y `#ffffff`;
   kicker `#8a6220` ≥ 5:1; texto de tabla `#26282d` > 13:1). No hay texto gris
   claro por debajo de AA en las plantillas.

## 3. Tipografía

- Interfaz y hoja: **DM Sans** (`'DM Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif`).
- Cifras, rangos, valores de tabla y número de página: **DM Mono**
  (`'DM Mono',ui-monospace,SFMono-Regular,Menlo,monospace`).
- Wordmark del logo: **Tahoma/Verdana** a 18 px, peso 800, tracking −0.36 px
  (aproxima el logotipo oficial).

### 3.1 Escala del chrome

| Elemento | Tamaño / peso | Detalle |
| --- | --- | --- |
| Título del diálogo | 18 / 800 | `letter-spacing:-.025em`, línea 1.1. |
| Subtítulo | 12.5 / 400 | Línea 1.45, color `muted`. |
| Etiqueta de sección (`ENCUADRE`) | 10 / 700 | Mayúsculas, `letter-spacing:.14em`, `faint`. |
| Pista bajo el encuadre | 11 / 400 | Línea 1.4, altura mínima 15 px. |
| Nombre de plantilla | 11.5 / 700 | Línea 1.15, tracking −.01em. |
| Tamaño de plantilla | 10 / 500 | Color `faint`. |
| Estado del pie | 11.5 / 600 | `role="status"`; error en `--pdfx-error`. |
| Cabecera del selector | 14 / 800 | Subtítulo 11.5 / 400. |

Los botones, el segmentado, los checkboxes y las tarjetas usan la escala de
`ui-controls.css` (13 / 700; 12 / 600; 11.5 / 600; véase §8), no una propia.

### 3.2 Escala de la hoja

| Elemento | Dossier | Atlas | Ficha | Cartel | Minimal |
| --- | --- | --- | --- | --- | --- |
| Kicker | 11 / 700 | 11 / 700 | 10.5 / 700 | — | — |
| Título | 42 / 800 | 54 / 800 | 34 / 800 | 92 / 800 | 19 / 700 |
| Tracking del título | −1.3 | −1.8 | −1.0 | −3.4 | −0.5 |
| Subtítulo | 14 / 500 | 14 / 500 | — | 16 / 500 | 10 / 500 |
| Etiqueta de leyenda | 9.5 / 700 | 9.5 / 700 | 9.5 / 700 | 10 / 700 | 9.5 / 700 |
| Valores de leyenda | 8.5 / 600 mono | 8.5 / 600 mono | 8.5 / 600 mono | 9 / 600 mono | 8.5 / 600 mono |
| Tabla (cabecera / fila) | 8.5 / 10.5 | — | 8.5 / 10.5 | 8.5 / 10.5 | — |
| KPI | — | 9.5 / 9 (stats) | 22 / 800 | — | — |
| Pie | 8.5 / 500 | 8.5 / 500 | 8.5 / 500 | 10 / 500 | 8.5 / 500 |

Reglas tipográficas:

1. **Títulos en minúscula tipo oración**: solo la primera palabra y los nombres
   propios en mayúscula. Nunca Title Case. El SVG no transforma el título; el
   texto llega ya escrito así desde el editor o la galería.
2. Las **mayúsculas** solo existen en kickers, etiquetas y cabeceras de tabla, y
   se generan con `.toUpperCase()` o `text-transform` al pintar; no se escriben
   en mayúsculas en los datos.
3. Los números van en DM Mono y alineados a la derecha (valores) o a la
   izquierda (mín./máx. de la rampa); los nombres, en DM Sans.
4. No se usan negritas intermedias: la jerarquía se resuelve con tamaño,
   tracking y color (800 → 700 → 600 → 500).
5. El texto se mide con el lienzo del navegador antes de cortar líneas: los
   títulos se reparten equilibrados entre sus líneas y, si aun así no caben,
   bajan de tamaño (hasta un 55–80 % del nominal según plantilla) antes de
   recurrir a «…». Nunca se recorta un título en silencio.

## 4. Logo

La marca se imprime en la hoja; el chrome no la repite. El diálogo se identifica
con el título «Descargar PDF» y el resumen de plantilla, tamaño y área. La hoja
usa una sola representación, sin redibujar la geometría a mano:

1. **Hoja**: primitiva `brand(x,y,height)` compuesta por el icono (path `ICON`,
   la misma geometría de `/assets/brand/mana-logo.svg`, relleno `#30363B` con
   trazo `rgba(1,1,1,.5)`), las letras oficiales (`MG1` y `MG2` en blanco) y el
   wordmark «Maña» + «Maps» en voladizo. Alturas: 38 px (30 px en minimal) y
   siempre sobre papel claro.
2. **Chrome**: sin logo. El icono de la cabecera y el resto del chrome son SVG
   de 24×24 con trazo `currentColor`; no se usa la marca como adorno ni se
   recolorea con filtros.

Posiciones: dossier y ficha arriba a la izquierda en `(44,44)`; atlas en
`(60,48)`; cartel en `(54,34)`; minimal arriba a la derecha en
`(ancho−44−114,36)`. La fecha se alinea a la derecha en la misma banda, salvo en
minimal, que la lleva en el pie; el cartel prescinde de ella y solo firma con la
fuente y `maña.com`.

## 5. Retícula, márgenes y formatos

La hoja se diseña en píxeles CSS a 1x. La descarga usa un pipeline **vectorial**
(jsPDF + svg2pdf): el mapa viaja como paths, las tarjetas como rectángulos y el
texto como texto real con DM Sans/DM Mono embebidas (solo las variantes que la
hoja usa). Así el PDF es seleccionable/buscable y sigue nítido al ampliar. Los
marcadores (formas, iconos de línea y emoji) se pintan como SVG vectorial del
catálogo `site/js/markers.js`: los emoji llevan su arte vectorial incrustado en
el propio catálogo, así que no dependen de la fuente emoji del sistema y la hoja
se ve igual en macOS, Windows, Linux e iOS. El raster a 2x (2.2x el cartel)
queda como respaldo cuando los recursos no están disponibles o el mapa es muy
denso.

El estudio ofrece cuatro modos de calidad:

- **Vectorial** (por defecto): jsPDF + svg2pdf; si el mapa es denso o faltan las
  librerías, cae al JPEG histórico a 2x.
- **Alta calidad (300 DPI)**: conserva el vector cuando puede y, en las zonas
  que hay que rasterizar (mapas densos), usa 300 DPI sin pérdida
  (`FlateDecode`, equivalente a PNG) en lugar de JPEG.
- **Impresión (150 DPI)**: 150 DPI JPEG para impresión general cuando prima el
  peso del archivo; conserva el vector si puede.
- **Borrador**: evita el vector y rasteriza a 96 DPI JPEG para obtener el
  archivo más ligero.

Formatos y medidas:

| Plantilla | Lienzo | PDF | Margen | Sangrado / estructura |
| --- | --- | --- | --- | --- |
| Dossier | 794×1123 | `A4 · vertical` (595.28×841.89 pt) | 44 px ≈ 11.6 mm | Mapa enmarcado; inferior a dos columnas. |
| Atlas | 1123×794 | `A4 · horizontal` (841.89×595.28 pt) | 60 px en textos, panel a 40 px | Mapa a sangre completa; panel y tarjeta flotantes. |
| Ficha ejecutiva | 794×1123 | `A4 · vertical` (595.28×841.89 pt) | 44 px | KPIs + mapa de 500 px + tres columnas. |
| Cartel | 1000×1400 | `50×70 cm` (1417.32×1983.31 pt) | 54 px ≈ 27 mm | Banda superior de color; mapa a sangre. |
| Minimal | 794×1123 | `A4 · vertical` (595.28×841.89 pt) | 44 px | Mapa a sangre entre y=262 y y=822; sin pie. |
| Informe | 794×1123 | `A4 · vertical` (595.28×841.89 pt) | 56 px portada, 44 px interior | Dos páginas: portada con título, cifras y leyenda; interior con mapa, leyenda y tabla. |
| Solo mapa | 794×1123 | `A4 · vertical` (595.28×841.89 pt) | 34 px | Mapa a sangre completa con título y fuente sobre velo; leyenda opcional en tarjeta. |

Formatos de papel disponibles en el selector de formato (independiente de la
plantilla):

| Papel | Medidas | PDF (vertical) |
| --- | --- | --- |
| A4 | 210×297 mm | 595.28×841.89 pt |
| A5 | 148×210 mm | 419.53×595.28 pt |
| Carta / Letter | 215.9×279.4 mm | 612×792 pt |
| Tabloide / Tabloid | 279.4×431.8 mm | 792×1224 pt |
| 50×70 cm (cartel) | 500×700 mm | 1417.32×1984.25 pt |

Cada plantilla conserva su orientación y papel por defecto (Atlas apaisado,
Cartel 50×70 cm) hasta que el usuario cambia el formato a mano. Al cambiar de
formato o plantilla, la zona elegida se reajusta al nuevo marco sin perder su
centro. El lado menor del papel fija la escala del diseño, de modo que A5,
Carta y Tabloide reutilizan la misma retícula que A4 sin cambiar la proporción
de las fuentes.

Constantes de composición:

- Radio del marco del mapa: 10 px con borde `LINE` (dossier, ficha); en atlas,
  cartel y minimal el mapa sangra sin radio.
- Tarjetas flotantes: radio 14 px (10 px en minimal), blanco al 95 % con borde
  `LINE`; el atlas añade un panel blanco al 84 % con radio 18.
- Filetes: 1 px `LINE`; los fuertes (bajo los KPIs) usan `INK` a 1.2 px.
- Separación vertical entre bloques: 24 px (18–28 según plantilla). El bloque
  inferior del dossier mide 158 px con tabla y 74 px sin ella; el mapa nunca
  baja de 260 px de alto.
- Pie: línea base a `H−34` con fuente a la izquierda y número de página (mono)
  a la derecha. Fuente por defecto: `maña.com`.

### 5.1 Jerarquía y cometido de cada plantilla

- **Dossier** — informe de datos: cabecera con logo/fecha, kicker «ATLAS DE
  DATOS» o «MAPA», título a dos líneas, subtítulo, mapa enmarcado, leyenda
  (42 %) y tabla (resto), pie. Es la plantilla por defecto.
- **Atlas** — portada visual: mapa a sangre con velo blanco arriba y abajo,
  panel de título, tarjeta de leyenda y estadísticas, cita/resumen abajo a la
  izquierda y fuente abajo a la derecha. Sin número de página.
- **Ficha ejecutiva** — una hoja: kicker «INFORME DE UNA HOJA», título, cuatro
  KPIs (elementos, máximo, media, mínimo o puntos/líneas/polígonos), mapa de
  500 px, leyenda, top de tabla y nota de metodología.
- **Cartel** — gran formato: banda de oro con logo, rótulo «CARTEL», título a
  92 px y subtítulo; mapa a sangre de 760 px (680 con leyenda), muestras de
  leyenda en tres columnas, cinco destacados y pie con fuente y `maña.com`.
- **Minimal** — mapa limpio: título y subtítulo arriba, logo a la derecha,
  filete de oro de 2.4 px, mapa a sangre, tarjeta de leyenda opcional abajo a
  la izquierda y fuente/fecha abajo a la derecha. Sin cabecera ni pie
  decorativos.
- **Informe** — dos páginas: portada editorial con banda de oro, logo, título a
  dos columnas, tres cifras clave y leyenda opcional; interior con el mapa
  enmarcado, leyenda y tabla, numerado `01 / 02` y `02`.
- **Solo mapa** — mapa a sangre completa con velo arriba y abajo, título y
  fuente sobre el velo y leyenda opcional en tarjeta. Prioriza la geografía
  sobre el resto de bloques.

### 5.2 Móvil

El modal pasa a una columna a 860 px: la previsualización se queda arriba a
34 vh y la columna lateral se vuelve desplazable; las plantillas se convierten
en una tira horizontal de tarjetas de 78 px. A 560 px se reducen paddings
(22→16 px), el logo a 24 px y los botones del pie pasan a ancho completo. La
hoja no cambia: su retícula es de impresión.

### 5.3 Guía de aspecto del selector de zona

El selector de región muestra una **guía del marco** sobre la miniatura del
mapa: un rectángulo discontinuo con la proporción real que ocupa el mapa en la
plantilla (`FRAME_ASPECT_FALLBACK` como respaldo y, en vivo, el rectángulo que
captura `renderMap` en `state.mapFrameAspect`) y un **área segura** interior
(`SAFE_AREA_INSET`, ~4,5 % del lado menor) reservada para etiquetas y datos.
El área segura no se dibuja sobre la miniatura: cualquier trazo interior se
leía como un segundo marco sobre la zona; el margen se aplica al componer la
hoja. El
rótulo indica el formato de página (`A4 · vertical`, `A4 · horizontal`,
`50×70 cm`). Si el recorte dibujado no comparte esa proporción, el aviso
`#pdfx-picker-warning` explica que el encuadre se ajustará al marco; al aplicar,
el lado corto se amplía (`normalizeAspectBounds`) para que el PDF llene la hoja
sin bandas vacías y coincida con la guía. La tolerancia es
`FRAME_ASPECT_TOLERANCE` (2 %). La guía discontinua solo se ve antes de dibujar
una zona; con una zona dibujada, su borde sólido es la única referencia
(`has-selection`), coincida o no la proporción, para no superponer un segundo
recuadro.
Mantener **Mayús** al dibujar o al tirar de una esquina ajusta la zona a la
proporción exacta del marco; los tiradores de esquina son cuadrados y los de
borde, píldoras, con un área de agarre mayor que la pieza. Si se reabre el
selector con una zona ya aplicada, el encuadre arranca centrado en ella; al
hacer zoom o mover el mapa, un botón «Centrar zona» reaparece si la selección
queda fuera de la vista. La vista previa flotante se puede ocultar y mostrar
desde el pie del selector para no tapar la zona que se está ajustando.

### 5.4 Etiquetas

- Solo se rotula lo que el editor muestra: con `_manaLabelStyle` declarado,
  `enabled:false` no se pinta; `field` decide el texto (con `_manaName`/`name`
  como respaldo). Sin estilo declarado se usan los valores por defecto.
- Tamaño, peso, color y halo salen del estilo de cada feature, con dos suelos
  de legibilidad en papel: el tamaño se escala ×0.95 (11 del editor ≈ 7,5 pt
  en A4, nunca por debajo de 9 unidades ≈ 6,8 pt; la segunda pasada de
  «Todas» baja como mucho a 8) y el peso no baja de 600. La familia es
  siempre DM Sans: las fuentes incrustadas son las de la marca. El halo es
  fino (×0.5 del declarado): con trazo grueso sobre letra pequeña, la
  etiqueta se veía borrosa en papel aunque el vector fuera nítido.
- Las etiquetas solo describen features del encuadre activo, nunca tapan un
  marcador ya pintado y se colocan con la anchura real medida, no estimada.
- El halo se pinta como una copia previa expandida y el texto limpio encima:
  un solo `<text>` con `paint-order` se ve bien en el navegador, pero los
  conversores SVG→PDF ignoran ese orden y el trazo tapaba el relleno; la
  etiqueta salía una mancha blanca. En la hoja tampoco se usa
  `letter-spacing` (tracking solo decorativo; la anchura se mide sin él). Y
  en Atlas, si el kicker y el título empiezan por «Í», la inicial del título
  se descompone (I + U+0301): el conversor reutilizaba el glifo compuesto y
  desplazaba su acento sobre el kicker en negro.
- El logo de la hoja lleva la «M̃» interior con las coordenadas pre-escaladas
  (la matriz va a ~1): si el factor 0.0073 va en el transform, el conversor
  la redondea a 0.01 en A4 (glifo casi doble) o a 0.00 en Minimal, donde la
  «M̃» desaparecía. El logo del chrome conserva siempre los colores
  originales del icono en ambos temas (sin filtros de recoloreo).
- Densidad: **Ninguna** (sin etiquetas), **Automática** (tope de 80, valor por
  defecto) y **Todas** (sin tope; el anti-solape sigue decidiendo y una
  segunda pasada reintenta las que no cupieron con letra menor: medido en el
  mapa mundial, sin ella Automática y Todas colocaban las mismas 64).
- `_manaBorderColor`, `_manaWeight` y `_manaFillOpacity` de cada feature se
  respetan en el relleno y el borde del mapa.

### 5.5 Criterio de datos en el borde del encuadre

Una feature **cuenta entera** si su caja toca el marco, aunque parte quede
fuera del recorte. La regla es única para leyenda, tabla, KPIs y etiquetas:
`featuresInFrame` filtra por intersección y alimenta tanto el contexto de datos
como el dibujo y el rotulado. No se recorta la geometría ni se prorratean
valores: los campos del GeoJSON describen el elemento completo (población,
PIB, superficie…) y repartirlos por la porción visible inventaría cifras.

- La explicación vive en el icono de información del rótulo `ÁREA`; se abre
  bajo demanda y no ocupa espacio fijo. Su texto (`#pdfx-frame-rule`) es:
  «Los elementos que tocan el encuadre cuentan enteros en leyenda, tabla y
  KPIs. Las etiquetas siguen el mismo criterio y solo se ocultan si no caben en
  el marco.»
- Si alguna feature sobresale, la hoja añade una nota de método en el pie
  («Totales: los elementos que tocan el encuadre cuentan enteros.») y el
  subtítulo mantiene el recuento de elementos del encuadre.
- Las etiquetas usan el mismo conjunto: una feature que cruza el borde puede
  rotularse si su texto cabe entero y no pisa un marcador; nunca se inventa una
  etiqueta para una feature que no toca el marco.

### 5.6 Antimeridiano y mapas oceánicos/polares

Un mapa de puntos del Pacífico no puede encuadrarse con la caja «plana» de sus
longitudes: una isla en 179,4° y otra en −179,6° darían un rectángulo de 359°
y la hoja mostraría el mundo entero. El estudio trabaja con intervalos
desenvueltos (170 → 190) y aplica la misma regla al encuadre, al selector de
zona y al filtrado de datos.

- `compactLonBox` calcula el arco circular mínimo que contiene todas las
  longitudes y solo compacta si cruza ±180 y el arco es claramente menor que
  la caja plana; un mapa realmente mundial conserva −180 → 180.
- Un encuadre o una vista con el mapa dado la vuelta (`west > east`, p. ej.
  170 → −170) se normaliza con `lonBoundsFromWestEast` y cada feature se
  desplaza ±360 hasta la copia que toca el marco (`intersectsWrapped`).
- Los anillos se desenvuelven vértice a vértice (`unwrapRingLons`) y los
  puntos sueltos se pintan en la copia más cercana al centro de la vista, así
  que una isla no arrastra una línea de un borde al otro.
- La latitud se recorta al límite de Mercator (±85,05°): un punto en el polo
  produce un encuadre válido en vez de una hoja en blanco o con `NaN`.
- En una vista mundial más ancha que el marco, `screenWrapCopies` añade solo
  las copias que tocan el marco para que la mitad de una geometría partida por
  ±180 no desaparezca. Si el mundo entero cabe en el marco con holgura (p. ej.
  Dossier A4 horizontal), no se replica: se dibuja un único mapamundi centrado.
- Regresión: `tests/predeploy/pdf-antimeridian.spec.js` (franja del Pacífico,
  Fiyi partida, vista con wrap en editor y visor público, selector cerca del
  borde y puntos polares).

## 6. Tono de los textos

- Español base y traducción inglesa con `tr('es','en')`; ningún texto visible
  se escribe en un solo idioma.
- Frases cortas, informativas y en presente: «Elige plantilla y encuadre. Se
  genera desde el mapa actual.», «Se usará todo el mapa.», «La escala es
  secuencial y está ordenada por el valor.».
- Sin exclamaciones, sin signos de marketing, sin emojis en el copy. Los emojis
  solo existen como marcadores del mapa y salen de `site/js/markers.js`.
- Las cifras siempre llevan su unidad o formato (`formatVal`), y la fuente y la
  fecha son obligatorias en la hoja: un PDF sin procedencia no se publica.
- Los rótulos del chrome van en mayúsculas por estilo (ENCUADRE, PLANTILLAS);
  los títulos de contenido, en minúscula tipo oración.
- Los estados son concretos y accionables: el pie anuncia qué se está
  generando, qué falló y qué alternativa hay (reintentar, PNG o imprimir), y
  se anuncia con `role="status"`/`aria-live="polite"`.

### 6.1 Glosario del chrome

Un solo nombre por concepto, compartido con el editor y la galería:

| Término | Qué nombra | Dónde aparece |
| --- | --- | --- |
| **Plantilla** | Composición y tamaño de la hoja (Dossier, Atlas, Ficha ejecutiva, Cartel, Minimal). | Rótulo `PLANTILLAS`, tira de tarjetas y línea de tamaño. |
| **Área** | Único menú que decide la extensión del mapa: todo, la vista actual, una capa o una zona dibujada. | Rótulo `ÁREA`, botón de resumen y menú. |
| **Todo el mapa** | Extensión completa de las features visibles. | Primera opción del menú de área. |
| **Vista actual** | Rectángulo visible del editor o del visor público. | Opción del menú; «Ajustar la vista…» permite mover y ampliar antes de capturar. |
| **Capa** | Conjunto de features que comparten `_manaGroupName`, igual que en el panel de Capas del editor. Nunca se llama «grupo» en la interfaz. | Sección `CAPAS` del menú de área. |
| **Zona** | Rectángulo que el usuario dibuja en el selector. Nunca se llama «región» ni «recorte». | Opción «Dibujar una zona…», selector, pista y pie. |
| **Ajustar la vista…** | Entra en el modo de captura para mover/ampliar el mapa y fijar después la vista. | Opción del menú de área, solo con mapa interactivo. |
| **Limpiar zona** | Acción que descarta el rectángulo dibujado sin salir del selector. | Enlace del pie del selector. |

El inglés usa *template*, *area*, *whole map*, *current view*, *layer*, *draw an
area*, *adjust the view* y *clear area*. No se introduce un sinónimo nuevo para
un término de la tabla.

### 6.2 Iconos y microinteracciones

- Los iconos del chrome son SVG de 24×24, trazo `currentColor` de 2 px,
  esquinas redondeadas y `aria-hidden="true"`, igual que la barra del editor;
  se escalan a 12–18 px con `.pdfx-ico`. Nunca se usa un emoji ni un glifo de
  fuente del sistema.
- Cada botón con texto puede llevar su icono a la izquierda (descargar,
  compartir, aplicar, cerrar); el icono no sustituye al texto ni al
  `aria-label`.
- Las entradas de la previsualización, el selector y las alternativas de error
  usan un fundido/desplazamiento de 0,16–0,18 s; el color de pistas y estados
  también transiciona. Todo se anula con `prefers-reduced-motion: reduce`.
- `#pdfx-frame-hint` y `#pdfx-picker-note` son regiones vivas
  (`role="status"`, `aria-live="polite"`, `aria-atomic="true"`), igual que el
  estado del pie. Un lector de pantalla oye el cambio sin perder el foco.
- Los estados vacíos explican qué pasa y ofrecen la salida: un encuadre sin
  elementos muestra la advertencia y el botón «Usar todo el mapa»; un selector
  sin geometría explica que se cierre y se use el mapa completo. Los errores
  usan `is-error`; las correcciones y los avisos, `is-warning`.

## 7. Claro y oscuro

El tema se decide solo por `:root[data-theme="dark"]`. Reglas:

1. En claro y en la galería pública, el chrome es papel cálido y la hoja,
   blanca. En oscuro, el chrome es grafito y la hoja sigue blanca: la
   previsualización nunca se invierte.
2. El botón primario se invierte: tinta oscura sobre papel claro y tinta clara
   sobre grafito. No se usan dos botones primarios en el mismo diálogo.
3. El chrome no usa el logo de la marca: no hay filtros ni una segunda versión
   que mantener. La hoja conserva siempre sus colores sobre papel claro.
4. El velo del overlay se oscurece y el resplandor del diálogo baja a
   `rgba(255,255,255,.04)`; el papel de la miniatura se mantiene claro
   (`--pdfx-page:#fafafa`).
5. El foco es siempre un anillo de 2 px con offset 2 px (`--pdfx-focus`), igual
   que `.btn:focus-visible` de `main.css`.
6. Con `prefers-reduced-motion: reduce` se anulan transiciones, giro del
   spinner y elevación de tarjetas.

Lo que no cambia con el tema: la hoja, sus colores, su tipografía y sus
márgenes. Si una regla necesita saber el tema para pintar la hoja, está mal.

## 8. Controles compartidos

El estudio no redefine botones, segmentado, checkbox, tarjeta ni cabecera:
viven en `ui-controls.css` (`.mana-btn`, `.mana-seg`, `.mana-check`,
`.mana-choice-card`, `.mana-modal-head`, `.mana-icon-btn`). `pdf-export.css`
solo mapea `--ui-*` desde los tokens `--pdfx-*` y conserva los hooks
`pdfx-*` para JS y tests. Escala compartida: radios 6/8/10/12/20 px, foco 2 px,
primario 13/700, ghost 13/700, sm 12, xs 11.5, segmentado 11.5/600, checkbox
12/600, título de modal 18/800 y subtítulo 12.5.

Consecuencias prácticas:

- Un botón nuevo se crea con `.mana-btn` + variante; no con un `.pdfx-btn` que
  repinte colores.
- El estado de carga es `.is-busy` (spinner con tokens `--ui-spinner*`), y el
  deshabilitado es `:disabled` con opacidad 0.5.
- El foco, el hover y el movimiento reducido se heredan; no se duplican.

## 9. Antipatrones

- Copiar `#f7f1e5` (chrome) en la hoja o `#fcf9f2` (hoja) en el chrome.
- Usar el azul de la app como acento del estudio: el acento es el oro.
- Pintar texto de párrafo en oro o en `MUTED` sobre fondos de color.
- Escribir títulos en Title Case o meter mayúsculas en los datos.
- Recolorear el logo, cambiar su proporción o usar la OG card como logo.
- Añadir un color literal en una regla de `pdf-export.css` fuera de los dos
  bloques de tokens, o una constante de color nueva en una plantilla.
- Duplicar en `pdf-export.css` las reglas base de `ui-controls.css`.
- Depender de la fuente de emoji del sistema para el copy o para iconos de la
  hoja: los marcadores salen del catálogo de `markers.js`.
- Ocultar la fuente o la fecha para «limpiar» la hoja.
- Introducir un texto visible sin pasar por `tr()`.

## 10. Cómo replicar o ampliar

Checklist para una persona nueva:

1. Lee §1 y decide en qué superficie trabajas: chrome o hoja.
2. Para el chrome, toca solo el bloque de tokens y las reglas de layout; usa
   los controles de `ui-controls.css` y comprueba claro y oscuro.
3. Para la hoja, usa las constantes y primitivas existentes (`txt`, `brand`,
   `drawLegend`, `drawTable`, `drawKpis`, `footer`); no añadas colores.
4. Respeta la retícula de §5 y la escala de §3; mide en píxeles del lienzo y
   verifica el resultado a 2x.
5. Escribe el copy con `tr()` y en minúscula tipo oración.
6. Genera y revisa el PDF en escritorio y móvil, en claro y en oscuro, y abre
   `/gallery/?slug=…` para el modo público.
7. Ejecuta la regresión:

```bash
npx playwright test -c tests/predeploy/playwright.config.js
node scripts/tools/check-local-assets.js
node scripts/tools/check-repo-hygiene.js
```

8. Si cambias la paleta, la escala, los formatos o el logo, actualiza este
   documento en el mismo commit: `tests/predeploy/pdf-identity-doc.spec.js`
   compara la hoja con las constantes reales y falla si divergen.

## 11. Imprenta y metadatos

El PDF se entrega listo para imprimir al 100 %, sin reescalar:

- **Tamaño exacto**: A4 vertical/horizontal a 595,28 × 841,89 pt y el cartel a
  1417,32 × 1984,25 pt (50 × 70 cm exactos). `pdfMetadata()` y `TEMPLATES` son
  la fuente de verdad.
- **Sangrado y marcas de corte opcionales**: por defecto `MediaBox`, `TrimBox`
  y `BleedBox` coinciden con la página completa y el arte no se recorta al
  imprimir. «Sangrado (3 mm)» amplía el arte y el `MediaBox` 3 mm por lado y
  mantiene el `TrimBox` en el tamaño nominal; «Marcas de corte» añade un margen
  blanco exterior de 4 mm con guías vectoriales fuera del `BleedBox`.
- **Diccionario `/Info`**: título, autor (`Maña Maps`), asunto (subtítulo +
  plantilla y tamaño), palabras clave (título, leyenda, fuente, año, tamaño),
  creador, productor y `CreationDate`/`ModDate`. La ruta vectorial usa
  `doc.setProperties()` + `doc.setCreationDate()`; la raster escribe el `/Info`
  a mano y codifica en UTF-16BE con BOM cualquier cadena no ASCII (títulos con
  acentos).
- **Perfil de color**: las dos rutas escriben RGB (`DeviceRGB`); no se incrusta
  ICC. Para una tirada con perfil de imprenta hay que convertir el archivo en
  el RIP o en Acrobat, no en el navegador.
- **Aviso en el modal**: `#pdfx-print-hint` recuerda imprimir al 100 % y que el
  archivo no lleva marcas. La regresión vive en
  `tests/predeploy/pdf-metadata.spec.js`.


### 11.1 Modo B/N y alto contraste

La casilla «B/N alto contraste» (`#pdfx-opt-bw`, persistida como `bw` en la
configuración del mapa) imprime la hoja para impresora láser y baja visión:

- **Mapa en grises ordenados**: `bwFeatureColor()` convierte cada color de
  feature/leyenda por luminancia relativa a una rampa acotada (≈6 %–56 %), de
  modo que el orden secuencial se conserva y el tono más claro nunca se pierde
  sobre el papel blanco.
- **Tinta negra sobre blanco**: papel, marcos y fondos pasan a blanco puro;
  filetes y bordes a gris oscuro (`#4d4d4d`); la banda del cartel se vuelve
  negra con logo invertido y texto blanco.
- **Texto con contraste AAA**: `applyBwHighContrastSvg()` fija todo texto en
  negro puro (≥ 15:1 sobre blanco y `#f2f2f2`) salvo halos y texto sobre la
  banda negra, que quedan en blanco puro (21:1). Leyendas, tablas, KPIs, pie,
  etiquetas y callouts mantienen así contraste WCAG AAA en gris.
- **Archivo**: el modo se aplica al SVG antes de la conversión vectorial y
  antes del respaldo raster, así que el PDF descargado es gris puro
  (`r = g = b`) en todas sus rutas.
- **Regresión**: `tests/predeploy/pdf-bw-contrast.spec.js` comprueba la
  casilla, la persistencia, el PDF vectorial sin colores cromáticos, los
  contrastes AA de leyendas/tablas en color y AAA en B/N, y el cartel invertido.

## 12. Fidelidad comprobable

La promesa de nitidez se verifica en
[`tests/predeploy/pdf-fidelity.spec.js`](../tests/predeploy/pdf-fidelity.spec.js):
tamaño exacto por plantilla, una página, texto decodificable con fuentes
incrustadas, cuerpo mínimo legible y mapa con tinta vectorial. El respaldo
raster queda marcado como no fiel para que no se cuele una hoja borrosa.
`scripts/lib/pdf-fidelity.js` lee el PDF sin dependencias y
`scripts/tools/check-pdf-fidelity.js` lo aplica a un archivo descargado; el
checklist manual al 400–800 % y en impresión está en
[`pdf-fidelity.md`](pdf-fidelity.md).

## 13. Callouts automáticos

Los callouts ya no son una capa que se edite a mano ni una cola de propuestas:
se derivan automáticamente de las etiquetas y de la variable de la leyenda.

- **Origen**: si el mapa tiene una leyenda numérica (`legend.kind === 'ramp'` y
  `legend.key`), al componer la hoja se destacan por defecto los 5 valores más
  altos del encuadre (1–12, Mayores o Menores, elegibles en el inspector). El
  texto usa la etiqueta real del feature (`labelText` con su
  `_manaLabelStyle.field`, p. ej. `_manaName` o un campo de datos) y el valor
  formateado con `legend.format`: `Europa · 120`.
- **Sin configuración manual**: desaparecen el formulario manual, el botón
  «Proponer callouts», la aceptación/descarte y las plantillas de callouts. En
  «Contenido» está la casilla `#pdfx-opt-callouts` («Callouts»), desactivada
  por defecto: el PDF sale sin callouts y aparecen al marcarla. Al activarla se
  muestra una fila compacta con **Criterio** (`#pdfx-callouts-mode`: Mayores /
  Menores) y **Cantidad** (`#pdfx-callouts-count`: 1–12). Ambas preferencias,
  junto con la casilla, se guardan en la configuración del mapa y entran en la
  clave de caché de la vista previa. Si el mapa no tiene variable numérica no se
  dibuja ningún callout y la fila lo explica en lugar de mostrar controles
  vacíos.
- **Colocación**: las etiquetas del mapa se dibujan primero y los callouts
  automáticos evitan etiquetas, marcadores, zonas reservadas de la plantilla y
  otras anotaciones; si no caben cerca del punto buscan la caja libre más
  próxima dentro del área imprimible y mantienen la guía en L hasta el ancla.
- **Vector y accesible**: cada callout se compone en el SVG con `<path>` para la
  guía, `<circle>` para el ancla y `<text>` real (halo aparte `aria-hidden`), más
  `role="group"`, `aria-label` y `<title>` con el texto. El PDF conserva el
  idioma (`/Lang`) y texto seleccionable.
- **Regresión**: `tests/predeploy/pdf-callouts.spec.js` (automáticos y casilla),
  `pdf-auto-callouts.spec.js` (top 5, mapas sin variable y controles de
  criterio/cantidad),
  `pdf-callouts-accessible.spec.js` (vectores, nombres accesibles y `/Lang`) y
  `pdf-callout-collision.spec.js` (sin solapes ni salidas del marco).

### 13.1 Inspector único y divulgación progresiva

El panel lateral es una sola columna tranquila, sin pestañas:

- **Plantillas** en carrusel horizontal con tarjetas legibles; después
  Tamaño/Orientación, Área y Contenido (7–8 opciones en rejilla de 4 columnas).
- **Metadatos** y **Más opciones** (calidad/imprenta) son `details` plegados; el
  estado inicial siempre está cerrado.
- Controles más altos (34–38 px), etiquetas sin mayúsculas micro, secciones con
  hairlines y `hidden` siempre efectivo dentro del overlay.
- En móvil la rejilla de contenido pasa a 2 columnas y el pie reparte los
  botones a ancho completo.
