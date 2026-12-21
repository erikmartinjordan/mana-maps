// ── pdf-export.js ─ Descarga del mapa como PDF con plantillas.
// Compone la página en SVG (mapa + leyenda + datos) y la convierte a PDF
// vectorial con jsPDF + svg2pdf (texto seleccionable, paths y gradientes) para
// que el resultado no pixele al ampliar. Si esos recursos no están disponibles
// (o el mapa es demasiado denso), conserva el pipeline raster JPEG como
// respaldo, de modo que la descarga nunca deja de funcionar.
// Identidad visual (paleta, escala, retícula, logo y tono):
// docs/pdf-studio-identity.md.
(function () {
  'use strict';

  var INK = '#111214';
  var MUTED = '#5f6670';
  var FAINT = '#6b6660';
  var LINE = '#e7e3da';
  var PAPER = '#fcf9f2';
  var SOFT = '#f3ecdf';
  var MAPBG = '#f7f2e8';
  var ACC = '#e8b86d';
  var ACC2 = '#d97757';
  var FONT = "'DM Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
  var MONO = "'DM Mono',ui-monospace,SFMono-Regular,Menlo,monospace";
  var DEG = 180 / Math.PI;
  var WORLD_MAX = 85.051129;
  // Callouts automáticos: cuántos valores destacados se muestran por defecto y
  // el rango permitido desde el inspector (Criterio + Cantidad).
  var AUTO_CALLOUT_DEFAULT = 5;
  var AUTO_CALLOUT_MIN = 1;
  var AUTO_CALLOUT_MAX = 12;

  var ICON = 'M42.3,-74.7C55.1,-65.8,66.1,-55.2,74.7,-42.4C83.2,-29.7,89.3,-14.8,89.7,0.2C90,15.2,84.6,30.5,74.3,40.2C64,49.8,48.7,54,35.6,62.1C22.4,70.2,11.2,82.3,-0.8,83.6C-12.7,84.9,-25.4,75.4,-36.1,65.9C-46.9,56.4,-55.6,46.8,-61.3,35.8C-66.9,24.8,-69.5,12.4,-72,-1.4C-74.5,-15.3,-76.9,-30.5,-70.9,-41C-64.9,-51.4,-50.6,-57.1,-37.4,-65.8C-24.2,-74.5,-12.1,-86.1,1.3,-88.4C14.7,-90.7,29.5,-83.6,42.3,-74.7Z';
  // «M̃» interior del icono con las coordenadas YA escaladas (×0.00732422):
  // si el factor va en la matriz del transform, svg2pdf la redondea a 2
  // decimales —en A4 el glifo salía casi el doble de grande y a escala
  // Minimal (0.75) la matriz redondeaba a 0.00 y la «M̃» desaparecía.
  var MG1S = 'M12.268 0.000H9.543V7.229L7.559 2.563H5.691L3.706 7.229V0.000H1.128V10.906H4.285L6.702 5.522L9.111 10.906H12.268Z';
  var MG2S = 'M-1.362 15.095Q-1.436 13.872 -1.970 13.304Q-2.505 12.737 -3.457 12.737Q-3.809 12.737 -4.124 12.880Q-4.438 13.022 -4.666 13.162Q-4.885 13.301 -5.153 13.444Q-5.420 13.586 -5.603 13.586Q-5.969 13.586 -6.101 13.356Q-6.233 13.125 -6.262 12.693H-7.800Q-7.756 13.762 -7.200 14.403Q-6.643 15.044 -5.713 15.044Q-5.361 15.044 -5.061 14.919Q-4.761 14.795 -4.482 14.634Q-4.263 14.509 -3.999 14.370Q-3.735 14.231 -3.567 14.231Q-3.215 14.231 -3.065 14.465Q-2.915 14.700 -2.900 15.095Z';

  var TEMPLATES = [
    { id: 'dossier', w: 794, h: 1123, scale: 2, pw: 595.28, ph: 841.89, name: 'Dossier', nameEn: 'Dossier', size: 'A4 · vertical' },
    { id: 'atlas', w: 1123, h: 794, scale: 2, pw: 841.89, ph: 595.28, name: 'Atlas', nameEn: 'Atlas', size: 'A4 · horizontal' },
    { id: 'ficha', w: 794, h: 1123, scale: 2, pw: 595.28, ph: 841.89, name: 'Ficha ejecutiva', nameEn: 'Executive sheet', size: 'A4 · vertical' },
    { id: 'cartel', w: 1000, h: 1400, scale: 2.2, pw: 1417.32, ph: 1984.25, name: 'Cartel', nameEn: 'Poster', size: '50×70 cm' },
    { id: 'minimal', w: 794, h: 1123, scale: 2, pw: 595.28, ph: 841.89, name: 'Minimal', nameEn: 'Minimal', size: 'A4 · vertical' },
    { id: 'informe', w: 794, h: 1123, scale: 2, pw: 595.28, ph: 841.89, name: 'Informe', nameEn: 'Report', size: 'A4 · vertical' },
    { id: 'mapa', w: 794, h: 1123, scale: 2, pw: 595.28, ph: 841.89, name: 'Solo mapa', nameEn: 'Map only', size: 'A4 · vertical' }
  ];
  // Tamano y orientacion por defecto de cada plantilla. El usuario puede
  // cambiarlos con el selector de formato sin perder el encuadre.
  var TEMPLATE_LAYOUT = {
    dossier: { paper: 'a4', orientation: 'portrait', pages: 1 },
    atlas: { paper: 'a4', orientation: 'landscape', pages: 1 },
    ficha: { paper: 'a4', orientation: 'portrait', pages: 1 },
    cartel: { paper: 'poster', orientation: 'portrait', pages: 1 },
    minimal: { paper: 'a4', orientation: 'portrait', pages: 1 },
    informe: { paper: 'a4', orientation: 'portrait', pages: 2 },
    mapa: { paper: 'a4', orientation: 'portrait', pages: 1 }
  };
  // Formatos de papel. `cw/ch` es el lienzo SVG a 96 ppp (salvo el poster que
  // conserva su lienzo historico de 1000x1400); `wMm/hMm` son las medidas
  // fisicas que fijan el MediaBox en puntos PDF.
  var PAPER_FORMATS = [
    { id: 'a4', name: 'A4', nameEn: 'A4', wMm: 210, hMm: 297, cw: 794, ch: 1123 },
    { id: 'a5', name: 'A5', nameEn: 'A5', wMm: 148, hMm: 210, cw: 560, ch: 794 },
    { id: 'letter', name: 'Carta', nameEn: 'Letter', wMm: 215.9, hMm: 279.4, cw: 816, ch: 1056 },
    { id: 'tabloid', name: 'Tabloide', nameEn: 'Tabloid', wMm: 279.4, hMm: 431.8, cw: 1056, ch: 1632 },
    { id: 'poster', name: '50×70 cm', nameEn: '50×70 cm', wMm: 500, hMm: 700, cw: 1000, ch: 1400 }
  ];
  // Proporción del marco de mapa de cada plantilla (ancho / alto). Es la
  // relación que debe tener el encuadre para que el mapa llene la hoja sin
  // bandas vacías. El valor vivo se captura del propio `renderMap` al componer
  // la vista previa (`state.mapFrameAspect`); esta tabla es solo el respaldo
  // mientras esa composición aún no ha terminado.
  var FRAME_ASPECT_FALLBACK = {
    dossier: 706 / 647,
    atlas: 1123 / 794,
    ficha: 706 / 500,
    cartel: 1000 / 760,
    minimal: 794 / 560,
    informe: 706 / 647,
    mapa: 794 / 1123
  };
  // Margen interior (fracción del lado menor) que se reserva como «área
  // segura»: las etiquetas y los datos no deben pisar el borde del marco.
  var SAFE_AREA_INSET = 0.045;
  // Tolerancia relativa para considerar que el encuadre ya coincide con la
  // proporción del marco (evita avisos por diferencias de un píxel).
  var FRAME_ASPECT_TOLERANCE = 0.02;

  // Modos de calidad de la exportación. «Vectorial» conserva el pipeline
  // jsPDF + svg2pdf, con los marcadores del catálogo como SVG vectorial; si el
  // mapa es denso o faltan las librerías, cae al JPEG histórico. «Alta
  // calidad» mantiene el vector cuando puede y, en las zonas que hay que
  // rasterizar, escribe 300 DPI sin pérdida (FlateDecode) en vez de JPEG.
  // «Impresión» ofrece 150 DPI (más ligero, sin perder nitidez de imprenta) y
  // «Borrador» evita el vector y usa 96 DPI JPEG para el archivo más ligero.
  var QUALITY_MODES = [
    { id: 'vector', name: 'Vectorial', nameEn: 'Vector', dpi: 0, format: 'jpeg', preferVector: true },
    { id: 'high', name: 'Alta calidad (300 DPI)', nameEn: 'High quality (300 DPI)', dpi: 300, format: 'flate', preferVector: true },
    { id: 'print', name: 'Impresión (150 DPI)', nameEn: 'Print (150 DPI)', dpi: 150, format: 'jpeg', preferVector: true },
    { id: 'draft', name: 'Borrador', nameEn: 'Draft', dpi: 96, format: 'jpeg', preferVector: false }
  ];
  function qualityMode(id) {
    for (var i = 0; i < QUALITY_MODES.length; i++) if (QUALITY_MODES[i].id === id) return QUALITY_MODES[i];
    // Alias tolerantes para configuraciones guardadas o enlaces con el DPI.
    if (String(id) === '150' || String(id) === 'dpi150') {
      for (var j = 0; j < QUALITY_MODES.length; j++) if (QUALITY_MODES[j].dpi === 150) return QUALITY_MODES[j];
    }
    if (String(id) === '300' || String(id) === 'dpi300') {
      for (var k = 0; k < QUALITY_MODES.length; k++) if (QUALITY_MODES[k].dpi === 300) return QUALITY_MODES[k];
    }
    return QUALITY_MODES[0];
  }
  function qualityName(mode) { return lang() === 'en' ? (mode.nameEn || mode.name) : mode.name; }
  function qualityHint(mode) {
    if (mode.id === 'high') return tr('300 DPI sin pérdida en las zonas rasterizadas.', '300 DPI lossless for rasterized areas.');
    if (mode.id === 'print') return tr('150 DPI para impresión: archivo más ligero que 300 DPI.', '150 DPI for print: lighter file than 300 DPI.');
    if (mode.id === 'draft') return tr('96 DPI, el archivo más ligero.', '96 DPI, the lightest file.');
    return tr('Texto y geometría vectoriales; los mapas densos caen a JPEG.', 'Vector text and geometry; dense maps fall back to JPEG.');
  }
  function printHintText(bleed, cropMarks) {
    if (!bleed && !cropMarks) {
      return tr('Para imprenta, imprime al 100 % (sin «ajustar a la página»): lleva metadatos y no tiene sangrado ni marcas de corte.',
        'For print, print at 100% (no “fit to page”): the file carries metadata and has no bleed or crop marks.');
    }
    var extrasEs = [], extrasEn = [];
    if (bleed) { extrasEs.push('sangrado de 3 mm'); extrasEn.push('3 mm bleed'); }
    if (cropMarks) { extrasEs.push('marcas de corte'); extrasEn.push('crop marks'); }
    return tr('Para imprenta, imprime al 100 % (sin «ajustar a la página»): incluye ' + extrasEs.join(' y ') + '.',
      'For print, print at 100% (no “fit to page”): includes ' + extrasEn.join(' and ') + '.');
  }

  // ── Iconos del chrome ──
  // Mismo idioma que el resto de la app: SVG 24×24, trazo `currentColor` de
  // 2 px, esquinas redondeadas, decorativo (`aria-hidden`). Nunca emoji en el
  // chrome; el copy y las etiquetas ya llevan el significado.
  var ICONS = {
    pdf: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="12" y1="18" x2="12" y2="11"/><polyline points="8.5 14.5 12 18 15.5 14.5"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
    share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.6" y1="10.8" x2="15.4" y2="6.2"/><line x1="8.6" y1="13.2" x2="15.4" y2="17.8"/>',
    close: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
    map: '<path d="M9 3 3 5v16l6-2 6 2 6-2V3l-6 2-6-2z"/><line x1="9" y1="3" x2="9" y2="19"/><line x1="15" y1="5" x2="15" y2="21"/>',
    eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
    eyeOff: '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/>',
    crop: '<path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/>',
    layers: '<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 12 12 17 22 12"/><polyline points="2 17 12 22 22 17"/>',
    chevron: '<polyline points="6 9 12 15 18 9"/>',
    info: '<circle cx="12" cy="12" r="9"/><line x1="12" y1="11" x2="12" y2="16"/><line x1="12" y1="7.6" x2="12.01" y2="7.6"/>',
    legend: '<line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/>',
    tag: '<path d="M20.59 13.41 13.42 20.58a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/>',
    table: '<rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="9" y1="21" x2="9" y2="9"/>',
    check: '<polyline points="20 6 9 17 4 12"/>',
    vector: '<polygon points="12 2 22 8 12 14 2 8 12 2"/><polyline points="2 14 12 20 22 14"/>',
    high: '<path d="M12 2 15 8.6 22 9.5 17 14.4 18.2 21.5 12 18.2 5.8 21.5 7 14.4 2 9.5 9 8.6z"/>',
    print: '<path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>',
    draft: '<path d="M13 2 3 14h7l-1 8 10-12h-7z"/>',
    plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
    minus: '<line x1="5" y1="12" x2="19" y2="12"/>',
    reset: '<path d="M3 12a9 9 0 1 0 3-6.7"/><polyline points="3 4 3 10 9 10"/>',
    alert: '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
    trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4h6v2"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    target: '<circle cx="12" cy="12" r="7"/><line x1="12" y1="2" x2="12" y2="5"/><line x1="12" y1="19" x2="12" y2="22"/><line x1="2" y1="12" x2="5" y2="12"/><line x1="19" y1="12" x2="22" y2="12"/><circle cx="12" cy="12" r="1.5"/>',
    logo: '<circle cx="12" cy="12" r="9"/><path d="M8 16V8l4 5 4-5v8"/>',
    notes: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/>',
    qr: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM18 18h3v3h-3zM14 20h2M20 14h1"/>',
    credit: '<circle cx="12" cy="12" r="9"/><path d="M15 9.5a4 4 0 1 0 0 5"/>',
    scale: '<line x1="3" y1="17" x2="21" y2="17"/><line x1="3" y1="12" x2="3" y2="17"/><line x1="9" y1="14" x2="9" y2="17"/><line x1="15" y1="14" x2="15" y2="17"/><line x1="21" y1="12" x2="21" y2="17"/>',
    contrast: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" stroke="none"/>'
  };
  function icon(name) {
    return '<svg class="pdfx-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
      (ICONS[name] || '') + '</svg>';
  }

  var state = {
    ctx: null,
    template: 'dossier',
    // Formato de papel y orientacion (se inicializan con los valores por
    // defecto de la plantilla elegida).
    paper: 'a4',
    orientation: 'portrait',
    quality: 'vector',
    includeLegend: true,
    includeLabels: false,
    includeTable: true,
    includeCallouts: false,
    // Interruptores de contenido del PDF: logo, notas de método, QR y escala.
    includeLogo: true,
    includeNotes: true,
    // Línea de crédito/fuente al pie de cada plantilla: se puede ocultar sin
    // borrar los metadatos del mapa.
    includeCredit: true,
    includeQr: false,
    includeScale: true,
    // Preparación de imprenta: sangrado de 3 mm y marcas de corte opcionales.
    // Por defecto van apagados para que la hoja mida exactamente el papel y
    // «Imprimir al 100 %» reproduzca el arte sin recortes.
    bleed: false,
    cropMarks: false,
    // Modo B/N y alto contraste: hoja en tinta negra sobre papel blanco para
    // impresora láser y baja visión (WCAG AAA en leyendas y tablas).
    bw: false,
    // Metadatos editables del PDF. Cada campo es `null` mientras no se haya
    // sobrescrito y se hereda del mapa; nunca se escribe en el proyecto ni en
    // las propiedades de las features.
    meta: { title: null, subtitle: null, description: null, source: null, year: null, author: null },
    // Densidad de etiquetas: Automática limita a 80 para que un mapa mundial no
    // se convierta en una sopa de textos; Todas no limita (el anti-solape sigue
    // decidiendo) y Ninguna equivale a desactivar la casilla.
    labelDensity: 'auto',
    frame: 'fit',
    region: null,
    // Zona tal y como la dibujó el usuario, antes de ajustarla a la proporción
    // de la plantilla. Permite reajustar el encuadre al cambiar de plantilla
    // sin perder el zoom elegido ni acumular ampliaciones al ir y volver.
    regionSource: null,
    // Encuadre por capa: nombre de `_manaGroupName` elegido y sus bounds
    // precalculados (en Mercator, como el resto de encuadres).
    group: null,
    groupBounds: null,
    mapViewBounds: null,
    // Capa de anotaciones manuales (callouts) independiente de las etiquetas:
    // vive solo en el estudio y nunca modifica el GeoJSON ni el editor.
    callouts: [],
    calloutSeq: 0,
    calloutSelected: null,
    calloutPick: false,
    calloutDraft: null,
    calloutRaf: 0,
    calloutDrag: null,
    // Callouts automáticos: propuestas pendientes de aceptar/editar/descartar
    // para los valores más altos (o más bajos) de la clave de leyenda.
    autoProposals: [],
    autoProposalSeq: 0,
    autoLimit: AUTO_CALLOUT_DEFAULT,
    autoMode: 'top',
    autoEditingId: null,
    // Última proyección del mapa en la hoja (la fija `renderMap`): permite
    // convertir clics/arrastres de la vista previa a coordenadas de página y
    // vuelta al mapa sin tocar el GeoJSON.
    mapLayout: null,
    cache: {},
    previewUrl: null,
    thumbUrls: {},
    // Generación de miniaturas: cada `renderThumbs` invalida las cargas en
    // vuelo (y el observer de pereza) para no mezclar imágenes de opciones
    // anteriores ni dejar blob URLs huérfanas.
    thumbGeneration: 0,
    thumbObserver: null,
    busy: false,
    shareArtifact: null,
    shareKey: null,
    shareTimer: null,
    // Sesión del modal: cada apertura y cada cierre la incrementan para que el
    // trabajo asíncrono pendiente (previews, miniaturas, PDF, share) se
    // descarte en vez de tocar el DOM o dejar blob URLs vivas.
    session: 0,
    timers: [],
    // Elemento que tenía el foco al abrir el estudio: al cerrar se le devuelve
    // para que el teclado vuelva a donde estaba el usuario («Exportar»).
    returnFocus: null,
    pickerSnapshot: null,
    // Instantánea del encuadre mientras el estudio está minimizado para
    // ajustar el mapa: cancelar devuelve exactamente el estado anterior.
    capturing: null,
    previewKey: null,
    // Proporción (ancho/alto) del marco de mapa de la plantilla vigente; la
    // fija `renderMap` al componer la vista previa y la usa la guía del
    // selector de zona para avisar de bandas vacías.
    mapFrameAspect: null,
    // Modo público: el estudio se abre desde /gallery/?slug= con los datos ya
    // publicados (geo, título, leyenda declarada y fuente) y sin depender del
    // estado del editor. En el editor se queda en `null`.
    publicCtx: null
  };
  // Diagnóstico interno de los pases de composición (lo consume la regresión
  // de rendimiento; nunca sale del navegador ni se envía a analítica).
  var debug = { last: null };
  function debugTime() {
    try { return (window.performance && performance.now) ? performance.now() : Date.now(); } catch (e) { return Date.now(); }
  }
  function debugPatch(values) {
    if (!debug.last) return;
    Object.keys(values).forEach(function (k) { debug.last[k] = values[k]; });
  }
  function templateName(t) { return lang() === 'en' ? (t.nameEn || t.name) : t.name; }
  // En la fila de tarjetas el nombre completo no cabe; la tarjeta usa una
  // etiqueta corta y conserva el nombre completo en `title`/`aria-label`.
  function templateShortName(t) {
    if (lang() === 'en') {
      if (t.id === 'ficha') return 'Executive';
      if (t.id === 'cartel') return 'Poster';
      if (t.id === 'mapa') return 'Map';
      return t.nameEn || t.name;
    }
    if (t.id === 'ficha') return 'Ficha';
    if (t.id === 'mapa') return 'Mapa';
    return t.name;
  }
  function paperById(id) {
    for (var i = 0; i < PAPER_FORMATS.length; i++) if (PAPER_FORMATS[i].id === id) return PAPER_FORMATS[i];
    return PAPER_FORMATS[0];
  }
  function paperLabel(p) { return lang() === 'en' ? (p.nameEn || p.name) : p.name; }
  function templateDefaults(tplId) {
    return TEMPLATE_LAYOUT[tplId] || TEMPLATE_LAYOUT.dossier;
  }
  // Plantilla resuelta con el papel y la orientacion vigentes. El diseno
  // conserva el lado menor de la plantilla base y reparte el lado mayor segun
  // el formato, de modo que A4/A5/Carta/Tabloide reutilizan la misma reticula
  // sin fuentes desproporcionadas y el encuadre sabe que proporcion tiene el
  // marco del mapa. Con A4 y la orientacion por defecto devuelve exactamente
  // los tamanos historicos (escala 1).
  function resolveTemplate(base, paperId, orientation) {
    var tpl = base && base.base ? base.base : base;
    var def = templateDefaults(tpl.id);
    var paper = paperById(paperId || def.paper);
    var orient = (orientation === 'landscape' || orientation === 'portrait') ? orientation : def.orientation;
    var landscape = orient === 'landscape';
    var cw = landscape ? paper.ch : paper.cw;
    var ch = landscape ? paper.cw : paper.ch;
    var pwMm = landscape ? paper.hMm : paper.wMm;
    var phMm = landscape ? paper.wMm : paper.hMm;
    var pw = Math.round(pwMm * 72 / 25.4 * 100) / 100;
    var ph = Math.round(phMm * 72 / 25.4 * 100) / 100;
    var baseShort = Math.min(tpl.w, tpl.h);
    var scale = Math.min(cw, ch) / baseShort;
    if (!(scale > 0)) scale = 1;
    var size = paperLabel(paper);
    if (!(paper.id === 'poster' && orient === 'portrait')) {
      size += ' · ' + (landscape ? tr('horizontal', 'landscape') : tr('vertical', 'portrait'));
    }
    return {
      id: tpl.id,
      base: tpl,
      w: cw,
      h: ch,
      pw: pw,
      ph: ph,
      scale: tpl.scale,
      name: tpl.name,
      nameEn: tpl.nameEn,
      size: size,
      paper: paper.id,
      orientation: orient,
      pages: def.pages || 1,
      pageScale: scale,
      designW: cw / scale,
      designH: ch / scale
    };
  }
  function activeTemplate() {
    var base = TEMPLATES[0];
    for (var i = 0; i < TEMPLATES.length; i++) {
      if (TEMPLATES[i].id === state.template) { base = TEMPLATES[i]; break; }
    }
    return resolveTemplate(base, state.paper, state.orientation);
  }
  function pageWrap(pg, body, bg) {
    var inner = Math.abs(pg.pageScale - 1) < 1e-6
      ? body
      : '<g transform="scale(' + pg.pageScale.toFixed(5) + ')">' + body + '</g>';
    return svgPage(pg.w, pg.h, inner, bg);
  }

  // ── Analítica anónima ──
  // Mide qué plantilla y qué encuadre se usan y dónde falla la exportación.
  // Nunca se envían el título del mapa, su slug, textos ni coordenadas: solo
  // identificadores de plantilla, modos, booleanos y el número de elementos
  // agrupado en tramos, para no identificar el contenido del usuario.
  function featureBucket(n) {
    n = Number(n) || 0;
    if (n <= 1) return '0-1';
    if (n <= 50) return '2-50';
    if (n <= 200) return '51-200';
    if (n <= 1000) return '201-1000';
    return '1001+';
  }
  function errorReason(e) {
    var reason = (e && (e.code || e.name)) || 'unknown';
    return String(reason).slice(0, 40);
  }
  // Errores tipados de la exportación: el código decide qué alternativas se
  // ofrecen en el pie (`encode`, `canvas`/`memory`, `svg`, `url`). Un fallo de
  // canvas en Safari/iOS no debe dejar el botón bloqueado ni un PDF en blanco.
  function generationError(code, message, cause) {
    var err = new Error(message || code);
    err.code = code;
    err.isPdfGeneration = true;
    if (cause) err.cause = cause;
    return err;
  }
  function track(name, params) {
    try {
      if (typeof window.trackEvent === 'function') window.trackEvent(name, params || {});
    } catch (e) { /* la medición nunca puede bloquear la exportación */ }
  }

  // ── Utilidades de texto ──
  function lang() { return (typeof LANG === 'string') ? LANG : 'es'; }
  function mapLang() {
    // El idioma del mapa (no el del chrome) decide qué topónimo es visible.
    // En modo público llega del documento de Firestore; en el editor coincide
    // con el idioma de la interfaz con el que se publicó.
    var pub = state && state.publicCtx;
    var raw = (pub && typeof pub.lang === 'string' && pub.lang.trim()) ? pub.lang : LANG;
    return (typeof raw === 'string' && /^en\b/i.test(raw.trim())) ? 'en' : 'es';
  }
  function toponymApi() {
    return (typeof window !== 'undefined' && window.ManaToponyms) ? window.ManaToponyms : null;
  }
  function isLineFeature(feature) {
    var type = feature && feature.geometry && feature.geometry.type;
    return type === 'LineString' || type === 'MultiLineString';
  }
  // En un mapa en español `name` suele ser la etiqueta fuente de Natural Earth
  // (en inglés) y no debe acabar en la hoja. Se traduce solo cuando el valor
  // coincide con un país del diccionario: un topónimo propio o el nombre de un
  // río no se tocan.
  function spanishToponym(value) {
    var api = toponymApi();
    if (mapLang() !== 'es' || !api || typeof value !== 'string') return value;
    var es = api.toSpanishCountryName(value);
    return es || value;
  }
  function abbreviateToponym(value) {
    var api = toponymApi();
    if (!api || typeof api.abbreviateToponym !== 'function') return value;
    return api.abbreviateToponym(value);
  }
  function normalizeName(value) {
    if (value == null || typeof value === 'object') return '';
    return String(value).replace(/\s+/g, ' ').trim();
  }
  function sourceName(props) {
    var fields = ['name', 'Name', 'NAME'];
    for (var i = 0; i < fields.length; i++) {
      if (typeof props[fields[i]] === 'string' && props[fields[i]].trim()) return props[fields[i]];
    }
    return null;
  }
  // Nombre visible de un elemento: `_manaName` manda, luego `País` y, solo si
  // no hay ninguno, la etiqueta fuente. Los mapas en español nunca pintan el
  // `name` inglés de una coropleta.
  function featureName(props, feature) {
    props = props || {};
    var visible = ['_manaName', 'País'];
    for (var i = 0; i < visible.length; i++) {
      var v = props[visible[i]];
      if (typeof v === 'string' && v.trim()) {
        var name = normalizeName(v);
        if (mapLang() === 'es' && !isLineFeature(feature)) name = spanishToponym(name);
        return name;
      }
    }
    var source = sourceName(props);
    if (source == null) return '';
    var fallback = normalizeName(source);
    if (mapLang() === 'es' && !isLineFeature(feature)) fallback = spanishToponym(fallback);
    return fallback;
  }
  function tr(es, en) { return lang() === 'en' ? en : es; }
  // Fechas visibles en la hoja: los datos suelen venir en ISO (`2026-10-30`)
  // y se muestran con el formato de la interfaz (30/10/2026 · 10/30/2026).
  // Los años sueltos, rangos (`2024-2025`) y textos libres se dejan intactos.
  function formatDateLabel(value) {
    var raw = String(value == null ? '' : value).trim();
    if (!raw) return '';
    var locale = lang() === 'en' ? 'en-US' : 'es-ES';
    var m = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/.exec(raw);
    if (m) {
      var y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
      if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
        try {
          var date = new Date(Date.UTC(y, mo - 1, d));
          if (date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d) {
            return date.toLocaleDateString(locale, {
              day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC'
            });
          }
        } catch (e) { /* se conserva el valor original */ }
      }
    }
    var ym = /^(\d{4})-(\d{2})$/.exec(raw);
    if (ym) {
      var yy = Number(ym[1]), mm = Number(ym[2]);
      if (mm >= 1 && mm <= 12) {
        try {
          var monthDate = new Date(Date.UTC(yy, mm - 1, 1));
          return monthDate.toLocaleDateString(locale, {
            month: 'short', year: 'numeric', timeZone: 'UTC'
          });
        } catch (e) { /* se conserva el valor original */ }
      }
    }
    return raw;
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function num(v, dec) {
    if (!isFinite(v)) return '';
    var d = (typeof dec === 'number') ? dec : 2;
    try {
      return Number(v).toLocaleString(lang() === 'en' ? 'en-US' : 'es-ES', {
        minimumFractionDigits: 0,
        maximumFractionDigits: d
      });
    } catch (e) {
      var parts = Number(v).toFixed(d).split('.');
      parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, lang() === 'en' ? ',' : '.');
      var decPart = (parts[1] || '').replace(/0+$/, '');
      return parts[0] + (decPart ? (lang() === 'en' ? '.' : ',') + decPart : '');
    }
  }
  function formatVal(v, fmt) {
    if (!isFinite(v)) return '—';
    if (fmt === 'usd') {
      var usd = num(v, Math.abs(v) >= 1000 ? 0 : 2);
      return lang() === 'en' ? '$' + usd : usd + ' $';
    }
    if (fmt === 'meters') return num(v, 0) + ' m';
    if (fmt === 'year') return String(Math.round(v));
    if (fmt === 'percent') return num(v, 1) + (lang() === 'en' ? '%' : ' %');
    return num(v, Math.abs(v) >= 1000 ? 0 : 2);
  }
  function truncate(s, max) {
    s = String(s == null ? '' : s);
    return s.length > max ? s.slice(0, max - 1).trim() + '…' : s;
  }
  function niceKey(k) {
    k = String(k || '').replace(/\s*\((num|n[uú]mero|number|valor)\)\s*$/i, '').replace(/_/g, ' ').trim();
    return k ? k.charAt(0).toUpperCase() + k.slice(1) : '';
  }
  // ── Medición real de texto ──
  // El lienzo del navegador mide con la misma familia, tamaño y peso que el
  // SVG, así que el corte de líneas y las colisiones de etiquetas usan anchuras
  // reales en vez de una estimación por carácter. Sin canvas (o si aún no hay
  // fuentes cargadas) se conserva la estimación histórica, que solo necesita
  // ser conservadora.
  var measureCtx = null;
  var measureCache = Object.create(null);
  function measureTextWidth(text, size, weight) {
    text = String(text == null ? '' : text);
    if (!text) return 0;
    var w = Number(weight) || 400;
    var key = w + '|' + size + '|' + text;
    var cached = measureCache[key];
    if (cached != null) return cached;
    var width = 0;
    try {
      if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
      if (measureCtx) {
        measureCtx.font = w + ' ' + size + 'px ' + FONT;
        width = measureCtx.measureText(text).width;
      }
    } catch (e) { measureCtx = null; }
    if (!width) width = text.length * size * 0.53;
    if (Object.keys(measureCache).length > 6000) measureCache = Object.create(null);
    measureCache[key] = width;
    return width;
  }
  function wrapWords(text, maxWidth, size, weight) {
    var words = String(text || '').split(/\s+/).filter(Boolean);
    var lines = [], cur = '';
    words.forEach(function (w) {
      var t = cur ? cur + ' ' + w : w;
      if (cur && measureTextWidth(t, size, weight) > maxWidth) { lines.push(cur); cur = w; }
      else cur = t;
    });
    if (cur) lines.push(cur);
    return lines;
  }
  // Reparte el texto en `maxLines` líneas equilibradas: busca el ancho mínimo
  // que sigue cabiendo en ese número de líneas. Un título largo usa así dos
  // líneas llenas en vez de una llena y otra coja.
  function balancedLines(text, maxWidth, size, weight, maxLines) {
    var greedy = wrapWords(text, maxWidth, size, weight);
    if (!maxLines || maxLines <= 1 || greedy.length !== maxLines) return greedy;
    var lo = maxWidth / maxLines, hi = maxWidth;
    for (var i = 0; i < 14; i++) {
      var mid = (lo + hi) / 2;
      if (wrapWords(text, mid, size, weight).length <= maxLines) hi = mid; else lo = mid;
    }
    return wrapWords(text, hi, size, weight);
  }
  function ellipsize(text, maxWidth, size, weight) {
    text = String(text);
    if (measureTextWidth(text, size, weight) <= maxWidth) return text;
    var cut = text;
    while (cut.length > 1 && measureTextWidth(cut + '…', size, weight) > maxWidth) cut = cut.slice(0, -1);
    return cut.replace(/\s+$/, '') + '…';
  }
  function wrapLines(text, maxWidth, size, maxLines, weight) {
    var lines = balancedLines(text, maxWidth, size, weight, maxLines);
    if (maxLines && lines.length > maxLines) {
      lines = lines.slice(0, maxLines);
      // Nunca recortar en silencio: la última línea siempre termina en «…».
      lines[maxLines - 1] = ellipsize(lines[maxLines - 1], maxWidth, size, weight);
    }
    return lines;
  }
  // Título que se adapta: usa el tamaño nominal y solo baja (hasta `minRatio`)
  // si con `maxLines` líneas equilibradas no cabe. Devuelve tamaño y líneas para
  // que la plantilla coloque cada línea con su interlineado real.
  function fitTitle(text, maxWidth, idealSize, maxLines, weight, minRatio) {
    var minSize = idealSize * (minRatio || 0.72);
    var size = idealSize;
    while (size > minSize + 0.01) {
      var lines = balancedLines(text, maxWidth, size, weight, maxLines);
      if (lines.length <= maxLines) return { size: size, lines: lines };
      size = Math.max(minSize, size * 0.96);
    }
    return { size: minSize, lines: wrapLines(text, maxWidth, minSize, maxLines, weight) };
  }
  function slugify(s) {
    return String(s || 'mapa').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'mapa';
  }

  // ── Geometría / proyección ──
  function mercY(lat) {
    var l = Math.max(-WORLD_MAX, Math.min(WORLD_MAX, lat));
    return Math.log(Math.tan(Math.PI / 4 + l * Math.PI / 360)) * DEG;
  }
  // Los GeoJSON importados pueden traer colores que no son válidos (`fill`
  // vacío en el SVG los pinta en negro) o válidos en CSS pero no en jsPDF
  // (`hsl()`, `oklch()`, nombres, `rgba()`…). Se normaliza todo a `#rrggbb`
  // con el lienzo del navegador -que entiende CSS completo- y se cae al color de
  // marca cuando el valor no es un color.
  var colorCtx = null;
  function toHex(value) {
    if (typeof value !== 'string') return null;
    var s = value.trim();
    if (!s || s.length > 64 || /[<>"'&;{}]/.test(s)) return null;
    if (/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(s)) {
      return s.length === 4 ? '#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3] : s.toLowerCase();
    }
    try {
      if (!colorCtx) colorCtx = document.createElement('canvas').getContext('2d');
      if (!colorCtx) return null;
      colorCtx.fillStyle = '#010203';
      colorCtx.fillStyle = s;
      var out = String(colorCtx.fillStyle || '');
      if (out === '#010203' && s.toLowerCase() !== '#010203') return null;
      var rgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(out);
      if (rgb) {
        return '#' + [rgb[1], rgb[2], rgb[3]].map(function (v) {
          return ('0' + Math.max(0, Math.min(255, parseInt(v, 10))).toString(16)).slice(-2);
        }).join('');
      }
      if (/^#[0-9a-f]{6}$/i.test(out)) return out.toLowerCase();
    } catch (e) { /* navegadores sin canvas: solo se aceptan hex */ }
    return null;
  }
  function sanitizeColor(value, fallback) {
    var hex = toHex(value);
    return hex || fallback;
  }
  function featureColor(f) {
    var p = (f && f.properties) || {};
    return sanitizeColor(p._manaColor, null) || sanitizeColor(p.color, null) || ACC;
  }
  // La hoja respeta lo que ya respeta la galería: `_manaFillOpacity` real (un
  // mapa translúcido no se fuerza a 0.55) y `_manaBorderColor`/`_manaWeight`
  // para el borde, con el blanco fino histórico como valores por defecto.
  function featureOpacity(f) {
    var p = (f && f.properties) || {};
    var v = Number(p._manaFillOpacity);
    return isFinite(v) ? Math.max(0.05, Math.min(1, v)) : 0.9;
  }
  function featureStroke(f) {
    var p = (f && f.properties) || {};
    var w = Number(p._manaWeight);
    return {
      color: sanitizeColor(p._manaBorderColor, null) || '#ffffff',
      width: isFinite(w) && w > 0 ? Math.max(0.2, Math.min(6, w)) : 0.8
    };
  }

  // ── Modo B/N y alto contraste ──
  // La hoja puede imprimirse en blanco y negro para impresora láser y baja
  // visión: los rellenos del mapa se convierten a una rampa de grises ordenada
  // por luminancia (nunca blanco puro sobre el papel), filetes y bordes pasan a
  // gris oscuro y todo el texto queda en negro puro sobre blanco (o blanco
  // puro sobre la banda negra del cartel). Así cualquier leyenda/tabla supera
  // WCAG AAA (≥ 7:1) en lugar de depender del color.
  function parseColorParts(value) {
    if (typeof value !== 'string') return null;
    var s = value.trim().toLowerCase();
    if (s === 'white') return { r: 255, g: 255, b: 255, a: 1 };
    if (s === 'black') return { r: 0, g: 0, b: 0, a: 1 };
    var hex = /^#(?:([0-9a-f])([0-9a-f])([0-9a-f])|([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2}))$/.exec(s);
    if (hex) {
      if (hex[1]) return { r: parseInt(hex[1] + hex[1], 16), g: parseInt(hex[2] + hex[2], 16), b: parseInt(hex[3] + hex[3], 16), a: 1 };
      return { r: parseInt(hex[4], 16), g: parseInt(hex[5], 16), b: parseInt(hex[6], 16), a: 1 };
    }
    var rgb = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/.exec(s);
    if (rgb) {
      return {
        r: Math.max(0, Math.min(255, Math.round(Number(rgb[1])))),
        g: Math.max(0, Math.min(255, Math.round(Number(rgb[2])))),
        b: Math.max(0, Math.min(255, Math.round(Number(rgb[3])))),
        a: rgb[4] == null ? 1 : Math.max(0, Math.min(1, Number(rgb[4])))
      };
    }
    return null;
  }
  function hexByte(v) {
    return ('0' + Math.max(0, Math.min(255, Math.round(v))).toString(16)).slice(-2);
  }
  function rgbHex(c) {
    return '#' + hexByte(c.r) + hexByte(c.g) + hexByte(c.b);
  }
  function relativeLuminance(c) {
    function channel(v) {
      var x = v / 255;
      return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
    }
    return 0.2126 * channel(c.r) + 0.7152 * channel(c.g) + 0.0722 * channel(c.b);
  }
  function bwGrayEncoded(c) {
    var lum = relativeLuminance(c);
    var enc = lum <= 0.0031308 ? lum * 12.92 : 1.055 * Math.pow(lum, 1 / 2.4) - 0.055;
    return Math.round(Math.max(0, Math.min(1, enc)) * 255);
  }
  // Color de feature/leyenda en B/N: gris acotado [≈6 %–56 %] para que la
  // rampa secuencial siga ordenada y el tono más claro nunca desaparezca sobre
  // el papel blanco ni se confunda con el fondo del mapa.
  function bwFeatureColor(value) {
    var c = parseColorParts(value);
    if (!c) return value;
    var v = Math.round(255 * (0.06 + relativeLuminance(c) * 0.50));
    return '#' + hexByte(v) + hexByte(v) + hexByte(v);
  }
  function bwMapColor(value) {
    var s = String(value == null ? '' : value).trim();
    if (!s || s === 'none' || s === 'currentColor' || s === 'transparent') return value;
    if (s.indexOf('url(') === 0) return value;
    var low = s.toLowerCase();
    if (low === '#e8b86d' || low === '#d97757') return '#000000';
    if (low === '#fcf9f2' || low === '#f7f2e8' || low === '#fbf7ee') return '#ffffff';
    if (low === '#f3ecdf') return '#f2f2f2';
    if (low === '#efe9df') return '#e0e0e0';
    if (low === '#e7e3da' || low === '#ebe4d7' || low === '#e3dccd') return '#4d4d4d';
    if (/^rgba\(17,\s*18,\s*20,\s*0?\.045\)$/.test(low)) return '#cccccc';
    var c = parseColorParts(low);
    if (!c) return value;
    if (c.r === c.g && c.g === c.b) {
      if (c.a < 1) return 'rgba(' + c.r + ',' + c.g + ',' + c.b + ',' + c.a + ')';
      return rgbHex(c);
    }
    var lum = relativeLuminance(c);
    if (c.a < 1) {
      var gA = bwGrayEncoded(c);
      return 'rgba(' + gA + ',' + gA + ',' + gA + ',' + c.a + ')';
    }
    if (lum > 0.9) return '#ffffff';
    var g = bwGrayEncoded(c);
    return '#' + hexByte(g) + hexByte(g) + hexByte(g);
  }
  function bwTextContrastFill(value) {
    if (String(value || '').indexOf('url(') === 0) return value;
    var c = parseColorParts(value);
    if (!c) return value;
    // Los halos y el texto sobre la banda negra del cartel son blancos puros.
    if (relativeLuminance(c) > 0.75 || (c.r >= 230 && c.g >= 230 && c.b >= 230)) return '#ffffff';
    return '#000000';
  }
  function applyBwHighContrastSvg(svg) {
    if (!svg) return svg;
    var out = String(svg).replace(/\b(fill|stroke|stop-color)="([^"]*)"/g, function (all, attr, val) {
      return attr + '="' + bwMapColor(val) + '"';
    });
    // El texto no depende del color de la feature: negro puro sobre papel
    // claro o blanco puro sobre la banda negra. Los halos blancos se conservan.
    out = out.replace(/<(text|tspan)\b([^>]*)>/g, function (all, tag, attrs) {
      var next = attrs.replace(/\bfill="([^"]*)"/g, function (m, val) {
        return 'fill="' + bwTextContrastFill(val) + '"';
      });
      return '<' + tag + next + '>';
    });
    return out;
  }
  function forEachRing(geom, cb) {
    if (!geom) return;
    var t = geom.type, c = geom.coordinates;
    if (t === 'Polygon') c.forEach(function (r) { cb(r); });
    else if (t === 'MultiPolygon') c.forEach(function (p) { p.forEach(function (r) { cb(r); }); });
    else if (t === 'LineString') cb(c);
    else if (t === 'MultiLineString') c.forEach(function (l) { cb(l); });
  }
  // ── Longitudes y antimeridiano ──
  // Las coordenadas del GeoJSON están en [-180, 180], pero un encuadre, una
  // región o un conjunto de puntos del Pacífico puede cruzar ±180. Si se toma
  // el mínimo y el máximo «planos», una isla en 179 y otra en -179 producen un
  // rectángulo de casi 360°: el selector y la hoja acaban mostrando el mundo
  // entero. Para evitarlo se trabaja con intervalos desenvueltos: un intervalo
  // puede terminar por encima de 180 (p. ej. 170 → 190) y cada longitud se
  // desplaza ±360 hasta caer dentro de la vista.
  var FULL_TURN = 360;
  function wrapLon(lon) {
    var l = Number(lon);
    if (!isFinite(l)) return l;
    return ((l + 180) % FULL_TURN + FULL_TURN) % FULL_TURN - 180;
  }
  // Representación de `lon` más cercana a `ref`: permite que un punto en -179
  // aparezca a la derecha de un encuadre 170..190 en lugar de fuera del marco.
  function wrapLonNear(lon, ref) {
    var l = wrapLon(lon);
    if (!isFinite(l) || !isFinite(ref)) return l;
    var d = l - ref;
    if (d > 180) l -= FULL_TURN;
    else if (d < -180) l += FULL_TURN;
    return l;
  }
  // Arco mínimo (circular) que contiene todas las longitudes: descarta el hueco
  // más grande y devuelve el intervalo complementario, ya desenvuelto.
  function smallestLonArc(values) {
    var vals = [];
    for (var i = 0; i < values.length; i++) {
      var v = wrapLon(values[i]);
      if (isFinite(v)) vals.push(v);
    }
    if (!vals.length) return null;
    vals.sort(function (a, b) { return a - b; });
    var n = vals.length;
    var bestGap = vals[0] + FULL_TURN - vals[n - 1], bestIdx = n - 1;
    for (var j = 1; j < n; j++) {
      var gap = vals[j] - vals[j - 1];
      if (gap > bestGap) { bestGap = gap; bestIdx = j - 1; }
    }
    var min = vals[0], max = vals[n - 1];
    if (bestGap > 0) {
      min = vals[(bestIdx + 1) % n];
      max = vals[bestIdx];
      if (max < min) max += FULL_TURN;
    }
    if (min > 180) { min -= FULL_TURN; max -= FULL_TURN; }
    return { min: min, max: max, span: max - min, gap: bestGap };
  }
  // Solo se compacta cuando la caja plana cruza el antimeridiano y el arco es
  // claramente menor. Un mapa mundial (con longitudes repartidas por todo el
  // círculo) conserva su encuadre de -180 a 180.
  function compactLonBox(minX, maxX, values) {
    var naive = maxX - minX;
    if (!(naive > 180) || !values || values.length < 2) return { min: minX, max: maxX };
    var arc = smallestLonArc(values);
    if (!arc || !(arc.span > 0) || arc.span > 180) return { min: minX, max: maxX };
    if (!(arc.span < naive - 1)) return { min: minX, max: maxX };
    return { min: arc.min, max: arc.max };
  }
  // Convierte el rectángulo geográfico que devuelve Leaflet/MapLibre
  // ({west,east}) en un intervalo de longitud válido y desenvuelto. Cuando la
  // vista da la vuelta al mapa, `east` puede ser menor que `west` (p. ej.
  // 170 → -170) o quedar fuera de ±180.
  function lonBoundsFromWestEast(west, east) {
    var w = Number(west), e = Number(east);
    if (!isFinite(w) || !isFinite(e)) return null;
    var span = e - w;
    if (!(span > 0)) span += FULL_TURN;
    if (!(span > 0)) span = FULL_TURN;
    if (span >= FULL_TURN - 0.5) return { minX: -180, maxX: 180 };
    var minX = wrapLon(w);
    return { minX: minX, maxX: minX + span };
  }
  function shiftBoundsNear(b, ref) {
    var center = (b.minX + b.maxX) / 2;
    var k = Math.round((ref - center) / FULL_TURN);
    if (!k) return b;
    return {
      minX: b.minX + k * FULL_TURN, maxX: b.maxX + k * FULL_TURN,
      minY: b.minY, maxY: b.maxY
    };
  }
  function bounds(geo) {
    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    var lons = [];
    function add(x, y) {
      if (typeof x !== 'number' || typeof y !== 'number' || !isFinite(x) || !isFinite(y)) return;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      lons.push(x);
      var m = mercY(y); if (m < minY) minY = m; if (m > maxY) maxY = m;
    }
    (geo.features || []).forEach(function (f) {
      var g = f.geometry; if (!g) return;
      if (g.type === 'Point') add(g.coordinates[0], g.coordinates[1]);
      else if (g.type === 'MultiPoint') g.coordinates.forEach(function (c) { add(c[0], c[1]); });
      else forEachRing(g, function (r) { for (var i = 0; i < r.length; i++) add(r[i][0], r[i][1]); });
    });
    if (minX === Infinity) return null;
    var lon = compactLonBox(minX, maxX, lons);
    return { minX: lon.min, maxX: lon.max, minY: minY, maxY: maxY };
  }
  function validBounds(b) {
    return !!(b && isFinite(b.minX) && isFinite(b.maxX) && isFinite(b.minY) && isFinite(b.maxY) &&
      b.maxX > b.minX && b.maxY > b.minY);
  }
  function featureBounds(f) {
    var g = f && f.geometry;
    if (!g) return null;
    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    var lons = [];
    function add(x, y) {
      if (typeof x !== 'number' || typeof y !== 'number' || !isFinite(x) || !isFinite(y)) return;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      lons.push(x);
      var m = mercY(y); if (m < minY) minY = m; if (m > maxY) maxY = m;
    }
    if (g.type === 'Point') add(g.coordinates[0], g.coordinates[1]);
    else if (g.type === 'MultiPoint') g.coordinates.forEach(function (c) { add(c[0], c[1]); });
    else forEachRing(g, function (r) { for (var i = 0; i < r.length; i++) add(r[i][0], r[i][1]); });
    if (minX === Infinity) return null;
    var lon = compactLonBox(minX, maxX, lons);
    return { minX: lon.min, maxX: lon.max, minY: minY, maxY: maxY };
  }
  function intersects(a, b) {
    return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;
  }
  // Una feature puede tener extensión cero (un solo punto): `validBounds` la
  // rechazaría porque exige maxX > minX, así que aquí solo se comprueba que la
  // caja sea finita y esté ordenada.
  function finiteBounds(b) {
    return !!(b && isFinite(b.minX) && isFinite(b.maxX) &&
      isFinite(b.minY) && isFinite(b.maxY) &&
      b.maxX >= b.minX && b.maxY >= b.minY);
  }
  // Intersección teniendo en cuenta que una feature puede estar al otro lado
  // del antimeridiano: se desplaza ±360 hasta la copia más cercana al marco.
  function intersectsWrapped(a, b) {
    if (!a || !b) return false;
    if (intersects(a, b)) return true;
    if (!finiteBounds(a) || !validBounds(b)) return false;
    return intersects(shiftBoundsNear(a, (b.minX + b.maxX) / 2), b);
  }
  function containsBounds(outer, inner) {
    return outer.minX <= inner.minX && outer.maxX >= inner.maxX &&
      outer.minY <= inner.minY && outer.maxY >= inner.maxY;
  }
  function containsBoundsWrapped(outer, inner) {
    if (containsBounds(outer, inner)) return true;
    return containsBounds(outer, shiftBoundsNear(inner, (outer.minX + outer.maxX) / 2));
  }
  // Criterio de datos en el borde del encuadre: una feature entra en la
  // leyenda, la tabla, los KPIs y las etiquetas si su caja toca el marco,
  // aunque sobresalga. No se recorta la geometría ni se prorratean valores:
  // los datos del GeoJSON describen el elemento completo (población, PIB,
  // superficie…) y no se pueden repartir por la porción visible sin inventar
  // cifras. Una sola función para el contexto de datos y para el dibujo/rotulado
  // garantiza que todos los totales usen la misma regla.
  function featuresInFrame(feats, viewBounds) {
    feats = feats || [];
    if (!validBounds(viewBounds)) return feats;
    return feats.filter(function (f) {
      var fb = featureBounds(f);
      return fb && intersectsWrapped(fb, viewBounds);
    });
  }
  function crossingCount(feats, viewBounds) {
    if (!validBounds(viewBounds)) return 0;
    return (feats || []).reduce(function (n, f) {
      var fb = featureBounds(f);
      return n + ((fb && intersectsWrapped(fb, viewBounds) && !containsBoundsWrapped(viewBounds, fb)) ? 1 : 0);
    }, 0);
  }
  // Un único punto (o una geometría de área nula) produce minX === maxX y
  // `validBounds` lo rechaza: el mapa salía «Sin vista previa» y el PDF en
  // blanco. Se da un encuadre mínimo alrededor del centro.
  var MIN_SPAN = 0.25;
  function fitBounds(b) {
    if (!b || !isFinite(b.minX) || !isFinite(b.maxX) || !isFinite(b.minY) || !isFinite(b.maxY)) return null;
    var out = { minX: b.minX, maxX: b.maxX, minY: b.minY, maxY: b.maxY };
    if (out.maxX - out.minX < MIN_SPAN) {
      var cx = (out.minX + out.maxX) / 2;
      out.minX = cx - MIN_SPAN / 2;
      out.maxX = cx + MIN_SPAN / 2;
    }
    if (out.maxY - out.minY < MIN_SPAN) {
      var cy = (out.minY + out.maxY) / 2;
      out.minY = cy - MIN_SPAN / 2;
      out.maxY = cy + MIN_SPAN / 2;
    }
    // La longitud no se recorta a ±180: una región que cruza el antimeridiano
    // se representa desenvuelta (170 → 190) y recortarla la convertiría en una
    // franja distinta. La latitud ya vive en el límite de Mercator (±85°).
    out.minY = Math.max(-180, out.minY);
    out.maxY = Math.min(180, out.maxY);
    return validBounds(out) ? out : b;
  }

  // ── Robustez de datos de entrada ──
  // Un GeoJSON importado puede traer coordenadas fuera de rango, colores
  // inválidos, capas ocultas o etiquetas a medio configurar. Se limpia una
  // sola vez, se cuentan las correcciones y la exportación avisa en el pie.
  function validCoord(c) {
    return Array.isArray(c) && c.length >= 2 &&
      typeof c[0] === 'number' && typeof c[1] === 'number' &&
      isFinite(c[0]) && isFinite(c[1]) &&
      Math.abs(c[0]) <= 180 && Math.abs(c[1]) <= 90;
  }
  function sanitizeRing(ring, issues) {
    if (!Array.isArray(ring)) { issues.invalidCoords++; return null; }
    var out = [];
    for (var i = 0; i < ring.length; i++) {
      if (validCoord(ring[i])) out.push(ring[i]);
      else issues.invalidCoords++;
    }
    return out.length >= 3 ? out : null;
  }
  function sanitizeLine(line, issues) {
    var segments = [], current = [];
    if (!Array.isArray(line)) { issues.invalidCoords++; return segments; }
    for (var i = 0; i < line.length; i++) {
      if (validCoord(line[i])) {
        current.push(line[i]);
      } else {
        issues.invalidCoords++;
        if (current.length >= 2) segments.push(current);
        current = [];
      }
    }
    if (current.length >= 2) segments.push(current);
    return segments;
  }
  function sanitizeGeometry(g, issues) {
    if (!g || typeof g !== 'object' || typeof g.type !== 'string') return null;
    var t = g.type, c = g.coordinates;
    if (t === 'Point') {
      if (validCoord(c)) return { type: 'Point', coordinates: c };
      issues.invalidCoords++;
      return null;
    }
    if (t === 'MultiPoint') {
      var pts = Array.isArray(c) ? c.filter(validCoord) : [];
      issues.invalidCoords += (Array.isArray(c) ? c.length : 0) - pts.length;
      return pts.length ? { type: 'MultiPoint', coordinates: pts } : null;
    }
    if (t === 'LineString') {
      var segs = sanitizeLine(c, issues);
      if (!segs.length) return null;
      return segs.length === 1
        ? { type: 'LineString', coordinates: segs[0] }
        : { type: 'MultiLineString', coordinates: segs };
    }
    if (t === 'MultiLineString') {
      var allSegs = [];
      (Array.isArray(c) ? c : []).forEach(function (line) {
        allSegs = allSegs.concat(sanitizeLine(line, issues));
      });
      return allSegs.length ? { type: 'MultiLineString', coordinates: allSegs } : null;
    }
    if (t === 'Polygon') {
      if (!Array.isArray(c) || !c.length) return null;
      var rings = [];
      for (var i = 0; i < c.length; i++) {
        var ring = sanitizeRing(c[i], issues);
        // El anillo exterior manda: sin él la feature no representa nada.
        if (i === 0 && !ring) return null;
        if (ring) rings.push(ring);
      }
      return rings.length ? { type: 'Polygon', coordinates: rings } : null;
    }
    if (t === 'MultiPolygon') {
      var polys = [];
      (Array.isArray(c) ? c : []).forEach(function (poly) {
        if (!Array.isArray(poly) || !poly.length) return;
        var pr = [];
        for (var j = 0; j < poly.length; j++) {
          var r = sanitizeRing(poly[j], issues);
          if (j === 0 && !r) return;
          if (r) pr.push(r);
        }
        if (pr.length) polys.push(pr);
      });
      return polys.length ? { type: 'MultiPolygon', coordinates: polys } : null;
    }
    return null;
  }
  function sanitizeFeature(f, issues) {
    if (!f || typeof f !== 'object') { issues.invalidGeometry++; return null; }
    issues.total++;
    var p = (f.properties && typeof f.properties === 'object' && !Array.isArray(f.properties)) ? f.properties : {};
    if (p._manaGroupHidden) { issues.hidden++; return null; }
    var geometry = sanitizeGeometry(f.geometry, issues);
    if (!geometry) { issues.invalidGeometry++; return null; }
    if (p._manaColor != null && !sanitizeColor(p._manaColor, null)) issues.invalidColors++;
    else if (p._manaColor == null && p.color != null && !sanitizeColor(p.color, null)) issues.invalidColors++;
    if (!p._manaLabelStyle || typeof p._manaLabelStyle !== 'object') issues.missingLabelStyle++;
    if (p._manaGroupId || p._manaGroupName) issues.grouped++;
    if (!p._manaName && !p.name) issues.missingName++;
    return { type: 'Feature', properties: p, geometry: geometry };
  }
  function sanitizeGeo(geo) {
    var issues = {
      total: 0, hidden: 0, invalidGeometry: 0, invalidCoords: 0,
      invalidColors: 0, missingLabelStyle: 0, missingName: 0, grouped: 0
    };
    var features = [];
    ((geo && Array.isArray(geo.features)) ? geo.features : []).forEach(function (f) {
      var clean = sanitizeFeature(f, issues);
      if (clean) features.push(clean);
    });
    return { geo: { type: 'FeatureCollection', features: features }, issues: issues };
  }
  function dataWarningMessage(issues) {
    if (!issues) return '';
    var parts = [];
    if (issues.hidden) {
      var hiddenN = num(issues.hidden, 0);
      parts.push(tr(hiddenN + (issues.hidden === 1 ? ' elemento oculto no se exporta' : ' elementos ocultos no se exportan'),
        hiddenN + (issues.hidden === 1 ? ' hidden item is not exported' : ' hidden items are not exported')));
    }
    if (issues.invalidCoords) {
      var coordsN = num(issues.invalidCoords, 0);
      parts.push(tr(coordsN + (issues.invalidCoords === 1 ? ' coordenada fuera de rango omitida' : ' coordenadas fuera de rango omitidas'),
        coordsN + (issues.invalidCoords === 1 ? ' out-of-range coordinate skipped' : ' out-of-range coordinates skipped')));
    }
    if (issues.invalidGeometry) {
      var geomN = num(issues.invalidGeometry, 0);
      parts.push(tr(geomN + (issues.invalidGeometry === 1 ? ' elemento sin geometría válida omitido' : ' elementos sin geometría válida omitidos'),
        geomN + (issues.invalidGeometry === 1 ? ' item without valid geometry skipped' : ' items without valid geometry skipped')));
    }
    if (issues.invalidColors) {
      var colorsN = num(issues.invalidColors, 0);
      parts.push(tr(colorsN + (issues.invalidColors === 1 ? ' color inválido corregido' : ' colores inválidos corregidos'),
        colorsN + (issues.invalidColors === 1 ? ' invalid color fixed' : ' invalid colors fixed')));
    }
    if (issues.missingLabelStyle) {
      var labelN = num(issues.missingLabelStyle, 0);
      parts.push(tr(labelN + (issues.missingLabelStyle === 1 ? ' elemento sin estilo de etiqueta' : ' elementos sin estilo de etiqueta') + ' (se usan valores por defecto)',
        labelN + (issues.missingLabelStyle === 1 ? ' item without label style' : ' items without label style') + ' (defaults used)'));
    }
    if (!parts.length) return '';
    return tr('Datos corregidos: ', 'Data corrected: ') + parts.join(' · ');
  }
  function emptyDataMessage(ctx) {
    var issues = (ctx && ctx.issues) || {};
    if (issues.total && issues.hidden >= issues.total) {
      return tr('Todas las capas están ocultas. Muéstralas en el editor para exportar.',
        'All layers are hidden. Show them in the editor to export.');
    }
    if (!issues.total) return tr('El mapa no tiene elementos para exportar.', 'The map has no items to export.');
    if (ctx && ctx.allFeats && ctx.allFeats.length) {
      return tr('No hay elementos en este encuadre. Usa todo el mapa o cambia la zona.',
        'There are no items in this frame. Use the whole map or change the area.');
    }
    return tr('No hay elementos visibles para exportar.', 'There are no visible items to export.');
  }

  // ── Muestreo para previews ──
  // Los mapas densos (miles de puntos o decenas de miles de vértices) se
  // componen en SVG y el coste real está en serializar cada círculo/vértice.
  // Para las miniaturas y la primera vista previa se usa una copia muestreada
  // del GeoJSON; la descarga y el artefacto compartido siguen usando la
  // geometría completa. Los presupuestos están en elementos (puntos) y
  // coordenadas (anillos y líneas).
  var SAMPLE_BUDGETS = {
    thumb: { maxPoints: 1200, maxCoords: 4000 },
    fast: { maxPoints: 6000, maxCoords: 15000 },
    detail: { maxPoints: 14000, maxCoords: 30000 },
    picker: { maxPoints: 12000, maxCoords: 30000 }
  };
  // Por debajo de este coste no merece la pena un primer pase muestreado: se
  // compone la vista previa completa de una vez.
  var PREVIEW_FAST_MIN_COST = 8000;

  function measureGeometry(geo) {
    var out = { points: 0, coords: 0, total: 0 };
    ((geo && geo.features) || []).forEach(function (f) {
      var g = f && f.geometry;
      if (!g) return;
      if (g.type === 'Point') out.points += 1;
      else if (g.type === 'MultiPoint') out.points += (g.coordinates || []).length;
      else forEachRing(g, function (r) { out.coords += r.length; });
    });
    out.total = out.points + out.coords;
    return out;
  }

  function decimateRing(ring, stride) {
    if (!ring || ring.length < 8 || stride <= 1) return ring;
    var closed = ring.length > 3 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1];
    var out = [];
    for (var i = 0; i < ring.length; i += stride) out.push(ring[i]);
    var first = out[0], last = ring[ring.length - 1];
    if (closed) {
      var tail = out[out.length - 1];
      if (tail[0] !== first[0] || tail[1] !== first[1]) out.push(first);
    } else if (out[out.length - 1] !== last) {
      out.push(last);
    }
    return out.length >= 3 ? out : ring;
  }

  function decimateLine(line, stride) {
    if (!line || line.length < 4 || stride <= 1) return line;
    var out = [];
    for (var i = 0; i < line.length; i += stride) out.push(line[i]);
    var last = line[line.length - 1];
    if (out[out.length - 1] !== last) out.push(last);
    return out.length >= 2 ? out : line;
  }

  function sampleGeometry(geo, budget) {
    var cost = measureGeometry(geo);
    var maxPoints = (budget && budget.maxPoints) || Infinity;
    var maxCoords = (budget && budget.maxCoords) || Infinity;
    if (cost.points <= maxPoints && cost.coords <= maxCoords) return geo;
    var pointStride = cost.points > maxPoints ? Math.ceil(cost.points / maxPoints) : 1;
    var coordStride = cost.coords > maxCoords ? Math.ceil(cost.coords / maxCoords) : 1;
    var pointIndex = 0;
    var features = [];
    (geo.features || []).forEach(function (f) {
      var g = f && f.geometry;
      if (!g) { features.push(f); return; }
      if (g.type === 'Point') {
        if (pointIndex++ % pointStride === 0) features.push(f);
        return;
      }
      if (g.type === 'MultiPoint') {
        var pts = g.coordinates || [];
        var kept = [];
        for (var i = 0; i < pts.length; i += pointStride) kept.push(pts[i]);
        if (!kept.length && pts.length) kept.push(pts[0]);
        features.push({ type: 'Feature', properties: f.properties, geometry: { type: 'MultiPoint', coordinates: kept } });
        return;
      }
      if (g.type === 'Polygon') {
        features.push({ type: 'Feature', properties: f.properties, geometry: {
          type: 'Polygon', coordinates: g.coordinates.map(function (r) { return decimateRing(r, coordStride); })
        } });
        return;
      }
      if (g.type === 'MultiPolygon') {
        features.push({ type: 'Feature', properties: f.properties, geometry: {
          type: 'MultiPolygon', coordinates: g.coordinates.map(function (poly) {
            return poly.map(function (r) { return decimateRing(r, coordStride); });
          })
        } });
        return;
      }
      if (g.type === 'LineString') {
        features.push({ type: 'Feature', properties: f.properties, geometry: { type: 'LineString', coordinates: decimateLine(g.coordinates, coordStride) } });
        return;
      }
      if (g.type === 'MultiLineString') {
        features.push({ type: 'Feature', properties: f.properties, geometry: {
          type: 'MultiLineString', coordinates: g.coordinates.map(function (l) { return decimateLine(l, coordStride); })
        } });
        return;
      }
      features.push(f);
    });
    return { type: 'FeatureCollection', features: features };
  }

  function cloneContext(ctx, geo) {
    var out = {};
    Object.keys(ctx).forEach(function (k) { if (k !== 'samples') out[k] = ctx[k]; });
    out.geo = geo;
    return out;
  }

  // Cada contexto guarda sus copias muestreadas para no repetir el trabajo al
  // cambiar de plantilla u opciones (solo se invalida al cambiar de encuadre).
  function sampledContext(ctx, level) {
    if (!ctx.samples) ctx.samples = {};
    if (ctx.samples[level]) return ctx.samples[level];
    var geo = sampleGeometry(ctx.geo, SAMPLE_BUDGETS[level]);
    var out = { ctx: cloneContext(ctx, geo), cost: measureGeometry(geo) };
    ctx.samples[level] = out;
    return out;
  }
  function getMapViewBounds() {
    try {
      if (typeof map === 'undefined' || !map || typeof map.getBounds !== 'function') return null;
      var b = map.getBounds();
      if (!b) return null;
      var w = b.getWest(), e = b.getEast(), s = b.getSouth(), n = b.getNorth();
      if (![w, e, s, n].every(function (v) { return isFinite(v); })) return null;
      // Leaflet devuelve `west > east` cuando la vista da la vuelta al mapa
      // (p. ej. 170 → -170); se normaliza a un intervalo desenvuelto.
      var lon = lonBoundsFromWestEast(w, e);
      if (!lon) return null;
      var out = { minX: lon.minX, maxX: lon.maxX, minY: mercY(s), maxY: mercY(n) };
      return validBounds(out) ? out : null;
    } catch (e) { return null; }
  }
  // Vista actual del visor público: la galería pasa el rectángulo visible de su
  // mapa MapLibre como grados ({west,east,south,north}) o ya proyectado en
  // Mercator. Sin rectángulo se degrada a «Todo» sin tocar el mapa del editor.
  function publicViewBounds(pub) {
    if (!pub) return null;
    try {
      var raw = (typeof pub.viewBounds === 'function') ? pub.viewBounds() : pub.viewBounds;
      if (validBounds(raw)) return raw;
      if (!raw) return null;
      var lon = lonBoundsFromWestEast(raw.west, raw.east);
      if (!lon) return null;
      var out = {
        minX: lon.minX, maxX: lon.maxX,
        minY: mercY(Number(raw.south)), maxY: mercY(Number(raw.north))
      };
      return validBounds(out) ? out : null;
    } catch (e) { return null; }
  }
  function currentMapViewBounds() {
    if (state.publicCtx) return publicViewBounds(state.publicCtx);
    return getMapViewBounds();
  }
  function fit(b, rect, cover) {
    var spanX = b.maxX - b.minX, spanY = b.maxY - b.minY;
    if (!isFinite(spanX) || !isFinite(spanY) || spanX <= 0 || spanY <= 0) return null;
    var s = cover ? Math.max(rect.w / spanX, rect.h / spanY) : Math.min(rect.w / spanX, rect.h / spanY);
    var mw = spanX * s, mh = spanY * s;
    var ox = rect.x + (rect.w - mw) / 2, oy = rect.y + (rect.h - mh) / 2;
    // Longitud central de la vista: los puntos sueltos se pintan en la copia
    // (lon, lon ± 360) más cercana a ella. `tx` es lineal y espera una longitud
    // ya desenvuelta; los anillos lo hacen con `unwrapRingLons`.
    var lonCenter = (b.minX + b.maxX) / 2;
    return {
      s: s, ox: ox, oy: oy, minX: b.minX, maxX: b.maxX, maxY: b.maxY, lonCenter: lonCenter,
      tx: function (lon) { return ox + (lon - b.minX) * s; },
      ty: function (m) { return oy + (b.maxY - m) * s; }
    };
  }
  function landTransform(p) {
    var A = p.s / 10000, C = -(DEG * p.s) / 10000, B = p.ox - p.minX * p.s, D = p.oy + p.maxY * p.s;
    return 'matrix(' + A.toFixed(8) + ' 0 0 ' + C.toFixed(8) + ' ' + B.toFixed(3) + ' ' + D.toFixed(3) + ')';
  }

  // Catálogo de marcadores (`js/markers.js`): los iconos del PDF son SVG
  // vectoriales del propio catálogo (formas, iconos de línea y el arte SVG de
  // los emoji), no glifos de la fuente emoji del sistema. Así la hoja se ve
  // igual en macOS, Windows, Linux e iOS y no depende de fuentes instaladas.
  function markerDef(props) {
    var id = props && (props._manaMarkerType || props.markerType);
    if (!id) return null;
    try {
      if (typeof _mkFind === 'function') { var d = _mkFind(id); if (d) return d; }
      if (typeof MK !== 'undefined' && Array.isArray(MK)) {
        for (var i = 0; i < MK.length; i++) if (MK[i].id === id) return MK[i];
      }
    } catch (e) {}
    return null;
  }
  function markerEmoji(props) {
    var d = markerDef(props);
    return d && d.emoji ? (d.e || '') : '';
  }
  // Escala de los marcadores respecto a su tamaño en pantalla (px del editor
  // → unidades de la hoja). Es la misma para todos para conservar el tamaño
  // relativo entre iconos y emoji.
  var MARKER_PRINT_SCALE = 0.42;
  function markerEmojiRawSize(props) {
    var n = Number(props && props._manaEmojiSize);
    if (!(n > 0) && props && props.Area) {
      try {
        if (typeof _parseArea === 'function' && typeof _emojiSizeFromArea === 'function') {
          n = _emojiSizeFromArea(_parseArea(props.Area));
        }
      } catch (e) {}
    }
    if (!(n > 0) && props && props._manaProperties && props._manaProperties.Area) {
      try {
        if (typeof _parseArea === 'function' && typeof _emojiSizeFromArea === 'function') {
          n = _emojiSizeFromArea(_parseArea(props._manaProperties.Area));
        }
      } catch (e) {}
    }
    return n > 0 ? n : 34;
  }
  function markerEmojiPrintSize(props) {
    // Sin recortes en el rango documentado (22–66): así el tamaño relativo
    // entre dos puntos del mismo mapa se conserva exactamente igual que en el
    // editor. Solo se acota lo absurdo.
    return Math.max(7, Math.min(40, markerEmojiRawSize(props) * MARKER_PRINT_SCALE));
  }
  function markerShapeArt(type, color) {
    var c = esc(color);
    switch (type) {
      case 'pin':
        return { vw: 24, vh: 32, ax: 12, ay: 32, body: '<path d="M12 0C7.13 0 3 4.13 3 9c0 7.25 9 23 9 23s9-15.75 9-23c0-4.87-4.13-9-9-9z" fill="' + c + '" stroke="#ffffff" stroke-width="1.5"/><circle cx="12" cy="9" r="3.5" fill="#ffffff"/>' };
      case 'square':
        return { vw: 24, vh: 24, ax: 12, ay: 12, body: '<rect x="3" y="3" width="18" height="18" rx="3" fill="' + c + '" stroke="#ffffff" stroke-width="2"/>' };
      case 'diamond':
        return { vw: 24, vh: 24, ax: 12, ay: 12, body: '<rect x="4" y="4" width="16" height="16" rx="2" transform="rotate(45 12 12)" fill="' + c + '" stroke="#ffffff" stroke-width="2"/>' };
      case 'triangle':
        return { vw: 26, vh: 26, ax: 13, ay: 15, body: '<polygon points="12,3 22,21 2,21" fill="' + c + '" stroke="#ffffff" stroke-width="1.5"/>' };
      case 'star':
        return { vw: 26, vh: 26, ax: 13, ay: 13, body: '<polygon points="12,2 15,9 22,9 17,14 19,21 12,17 5,21 7,14 2,9 9,9" fill="' + c + '" stroke="#ffffff" stroke-width="1.2"/>' };
      case 'hexagon':
        return { vw: 26, vh: 26, ax: 13, ay: 13, body: '<polygon points="12,2 21,7 21,17 12,22 3,17 3,7" fill="' + c + '" stroke="#ffffff" stroke-width="1.5"/>' };
      case 'cross':
        return { vw: 24, vh: 24, ax: 12, ay: 12, body: '<path d="M9 2h6v7h7v6h-7v7H9v-7H2V9h7z" fill="' + c + '" stroke="#ffffff" stroke-width="1.2"/>' };
      case 'drop':
        return { vw: 22, vh: 28, ax: 11, ay: 28, body: '<path d="M11 0C11 0 0 12 0 18a11 11 0 0022 0C22 12 11 0 11 0z" fill="' + c + '" stroke="#ffffff" stroke-width="1.5"/>' };
      case 'flag':
        return { vw: 24, vh: 28, ax: 4, ay: 27, body: '<line x1="4" y1="2" x2="4" y2="27" stroke="#ffffff" stroke-width="3" stroke-linecap="round"/><line x1="4" y1="2" x2="4" y2="27" stroke="' + c + '" stroke-width="1.5" stroke-linecap="round"/><path d="M4 3L20 7L4 14Z" fill="' + c + '" stroke="#ffffff" stroke-width="1.2"/>' };
      case 'bolt':
        return { vw: 24, vh: 26, ax: 12, ay: 13, body: '<polygon points="13,1 4,15 11,15 9,25 20,10 13,10" fill="' + c + '" stroke="#ffffff" stroke-width="1.3"/>' };
      case 'heart':
        return { vw: 26, vh: 26, ax: 13, ay: 22, body: '<path d="M12 21C12 21 3 14 3 8.5A4.5 4.5 0 017.5 4c1.74 0 3.41 1 4.5 2.09C13.09 5 14.76 4 16.5 4A4.5 4.5 0 0121 8.5C21 14 12 21 12 21z" fill="' + c + '" stroke="#ffffff" stroke-width="1.3"/>' };
      default:
        return markerShapeArt('pin', color);
    }
  }
  function markerArt(props, color) {
    var def = markerDef(props);
    if (!def) return null;
    if (def.emoji) {
      if (!def.svg) return null;
      return { id: def.id, kind: 'emoji', vw: 36, vh: 36, ax: 18, ay: 18, body: def.svg };
    }
    if (def.shape) {
      if (def.id === 'circle') return null; // el punto genérico ya es un círculo
      var shape = markerShapeArt(def.id, color);
      shape.id = def.id; shape.kind = 'shape';
      return shape;
    }
    if (!def.p) return null;
    return {
      id: def.id, kind: 'poi', vw: 28, vh: 28, ax: 14, ay: 14,
      body: '<circle cx="14" cy="14" r="13" fill="' + esc(color) + '" stroke="#ffffff" stroke-width="2"/>' +
        '<g transform="translate(4.5 4.5) scale(0.79)" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
        '<path d="' + esc(def.p) + '"/></g>'
    };
  }
  function markerPrintScale(art, props) {
    return art.kind === 'emoji' ? markerEmojiPrintSize(props) / art.vw : MARKER_PRINT_SCALE;
  }
  function markerHasVector(props) {
    return !!markerArt(props, '#000000');
  }
  function markerBox(art, props, x, y) {
    var s = markerPrintScale(art, props);
    return { x0: x - art.ax * s, y0: y - art.ay * s, w: art.vw * s, h: art.vh * s };
  }
  function markerSvg(art, props, x, y) {
    var s = markerPrintScale(art, props);
    var tx = x - art.ax * s, ty = y - art.ay * s;
    return '<g class="pdfx-marker" data-marker-type="' + esc(art.id) + '" transform="translate(' + tx.toFixed(2) + ' ' + ty.toFixed(2) + ') scale(' + s.toFixed(4) + ')">' + art.body + '</g>';
  }

  // ── Optimización de geometría para la hoja ──
  // La plantilla se compone en puntos PDF (1 unidad = 1 pt). Antes de escribir
  // los paths se simplifica la geometría ya proyectada con Douglas-Peucker:
  // la tolerancia va ligada al tamaño impreso de la página (una fracción de
  // punto, invisible en papel y al ampliar al 800 %), no al número de vértices
  // de origen. Así un mapa de 205 polígonos detallados deja de arrastrar
  // decenas de miles de vértices al PDF sin perder topología.
  var GEOMETRY_TINY_RING_AREA = 0.35; // pt²
  // Presupuesto de puntos anónimos por hoja vectorial. Por encima de 3.000 el
  // mapa ya se rasteriza sobre canvas (que soporta decenas de miles), pero un
  // mapa de 2.000–2.999 puntos todavía pasa por SVG: se muestrean para que el
  // PDF no acumule un subtrazado por marca.
  var GEOMETRY_MAX_POINTS = 2500;
  var lastGeometryStats = null;

  function pageTolerance(rect) {
    var side = Math.max(rect.w || 0, rect.h || 0);
    return Math.max(0.12, Math.min(0.45, side / 2400));
  }

  // Douglas-Peucker iterativo sobre puntos ya proyectados ([x,y]).
  function simplifyScreen(points, tolerance) {
    var n = points.length;
    if (n <= 4 || !(tolerance > 0)) return points;
    var keep = new Uint8Array(n);
    keep[0] = 1;
    keep[n - 1] = 1;
    var stack = [[0, n - 1]];
    var tol2 = tolerance * tolerance;
    while (stack.length) {
      var seg = stack.pop();
      var a = seg[0], b = seg[1];
      if (b - a < 2) continue;
      var ax = points[a][0], ay = points[a][1];
      var dx = points[b][0] - ax, dy = points[b][1] - ay;
      var len2 = dx * dx + dy * dy;
      var best = -1, bestD = tol2;
      for (var i = a + 1; i < b; i++) {
        var px = points[i][0] - ax, py = points[i][1] - ay;
        var d;
        if (len2 === 0) {
          d = px * px + py * py;
        } else {
          var t = (px * dx + py * dy) / len2;
          t = t < 0 ? 0 : (t > 1 ? 1 : t);
          var qx = px - t * dx, qy = py - t * dy;
          d = qx * qx + qy * qy;
        }
        if (d > bestD) { bestD = d; best = i; }
      }
      if (best >= 0) {
        keep[best] = 1;
        stack.push([a, best], [best, b]);
      }
    }
    var out = [];
    for (var j = 0; j < n; j++) if (keep[j]) out.push(points[j]);
    return out;
  }

  function screenRingArea(points) {
    var a = 0;
    for (var i = 0, j = points.length - 1; i < points.length; j = i++) {
      a += points[j][0] * points[i][1] - points[i][0] * points[j][1];
    }
    return a / 2;
  }

  // Desenvuelve las longitudes de un anillo completo: cada vértice se mantiene
  // continuo respecto al anterior (179 → -179 se convierte en 179 → 181) y el
  // anillo entero se traslada al turno de 360° más cercano al centro de la
  // vista. Así una isla del Pacífico no arrastra una línea de un borde al otro.
  function unwrapRingLons(ring, center) {
    var lons = [], ref = null, min = Infinity, max = -Infinity;
    for (var i = 0; i < (ring || []).length; i++) {
      var c = ring[i];
      if (!c || typeof c[0] !== 'number' || !isFinite(c[0])) { lons.push(NaN); continue; }
      var lon = wrapLon(c[0]);
      if (ref != null) lon = wrapLonNear(lon, ref);
      ref = lon;
      lons.push(lon);
      if (lon < min) min = lon;
      if (lon > max) max = lon;
    }
    if (min === Infinity) return null;
    var shift = (max - min > 180) ? 0
      : Math.round((center - (min + max) / 2) / FULL_TURN) * FULL_TURN;
    if (shift) {
      for (var j = 0; j < lons.length; j++) if (isFinite(lons[j])) lons[j] += shift;
      min += shift; max += shift;
    }
    return { lons: lons, min: min, max: max };
  }

  // Proyecta un anillo y colapsa vértices consecutivos que caen en el mismo
  // píxel de la hoja antes de simplificar.
  function projectRing(ring, p, isRing) {
    var out = [];
    var unwrapped = unwrapRingLons(ring, p.lonCenter);
    if (!unwrapped) return out;
    for (var i = 0; i < (ring || []).length; i++) {
      var c = ring[i];
      if (!c || typeof c[0] !== 'number' || typeof c[1] !== 'number') continue;
      var lon = unwrapped.lons[i];
      if (!isFinite(lon)) continue;
      var x = p.tx(lon), y = p.ty(mercY(c[1]));
      if (!isFinite(x) || !isFinite(y)) continue;
      var prev = out[out.length - 1];
      if (prev && Math.abs(prev[0] - x) < 0.05 && Math.abs(prev[1] - y) < 0.05) continue;
      out.push([x, y]);
    }
    if (isRing && out.length > 1) {
      var first = out[0], last = out[out.length - 1];
      if (Math.abs(first[0] - last[0]) < 0.05 && Math.abs(first[1] - last[1]) < 0.05) out.pop();
    }
    return out;
  }

  // Copias de un trazado ya proyectado desplazadas un turno completo (±360°).
  // En una vista mundial la mitad de una geometría que cruza el antimeridiano
  // cae en el borde opuesto; solo se añaden las copias que tocan el marco para
  // no duplicar trabajo en los mapas regionales.
  function screenWrapCopies(points, p, rect) {
    var spanPx = FULL_TURN * p.s;
    if (!(spanPx > 0) || !points || points.length < 2) return [];
    // Si el mundo entero cabe en el marco con holgura (p. ej. Dossier A4
    // horizontal), no se replican países en los márgenes: se dibuja un único
    // mapamundi centrado. Solo tiene sentido envolver cuando el mundo es más
    // ancho que el marco y un elemento cruza el borde por el antimeridiano.
    if (spanPx < rect.w) return [];
    var minX = Infinity, maxX = -Infinity;
    for (var i = 0; i < points.length; i++) {
      if (points[i][0] < minX) minX = points[i][0];
      if (points[i][0] > maxX) maxX = points[i][0];
    }
    var out = [];
    [-1, 1].forEach(function (k) {
      var dx = k * spanPx;
      if (minX + dx > rect.x + rect.w || maxX + dx < rect.x) return;
      var copy = [];
      for (var j = 0; j < points.length; j++) copy.push([points[j][0] + dx, points[j][1]]);
      out.push(copy);
    });
    return out;
  }

  // Anillos proyectados, simplificados y sin islas sub-píxel. Conserva la
  // topología de multipolígonos: cada parte mantiene su anillo mayor aunque
  // sea diminuto y los agujeros solo desaparecen si no se ven.
  function optimizedRings(geometry, p, tolerance, stats) {
    var polys = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
    var rings = [];
    (polys || []).forEach(function (poly, pi) {
      (poly || []).forEach(function (ring, ri) {
        var pts = projectRing(ring, p, true);
        if (pts.length < 3) return;
        stats.ringPointsIn += pts.length;
        var area = Math.abs(screenRingArea(pts));
        var simple = pts.length > 6 ? simplifyScreen(pts, tolerance) : pts;
        if (simple.length < 3) return;
        stats.ringPointsOut += simple.length;
        rings.push({ poly: pi, hole: ri > 0, area: area, pts: simple });
      });
    });
    var bestExterior = {};
    rings.forEach(function (r) {
      if (r.hole) return;
      if (!bestExterior[r.poly] || r.area > bestExterior[r.poly]) bestExterior[r.poly] = r.area;
    });
    return rings.filter(function (r) {
      if (r.area >= GEOMETRY_TINY_RING_AREA) return true;
      if (!r.hole && r.area >= bestExterior[r.poly]) return true;
      stats.ringsDropped++;
      return false;
    });
  }

  function ringsToPath(rings) {
    var d = '';
    rings.forEach(function (r) {
      var pts = r.pts, ring = '';
      for (var i = 0; i < pts.length; i++) {
        ring += (ring ? 'L' : 'M') + pts[i][0].toFixed(1) + ' ' + pts[i][1].toFixed(1);
      }
      if (ring) d += ring + 'Z';
    });
    return d;
  }

  function dedupeShapes(pieces, idPrefix, attrs) {
    var counts = Object.create(null);
    pieces.forEach(function (e) { counts[e.d] = (counts[e.d] || 0) + 1; });
    var ids = Object.create(null), defs = '', body = '', seq = 0, reused = 0;
    pieces.forEach(function (e) {
      var id = ids[e.d];
      if (counts[e.d] > 1) {
        if (!id) {
          id = idPrefix + '-' + (seq++);
          ids[e.d] = id;
          defs += '<path id="' + id + '" d="' + e.d + '"/>';
        } else {
          reused++;
        }
        body += '<use href="#' + id + '"' + attrs(e) + '/>';
      } else {
        body += '<path d="' + e.d + '"' + attrs(e) + '/>';
      }
    });
    return { defs: defs, body: body, reused: reused };
  }

  function dedupeLines(pieces, idPrefix) {
    var counts = Object.create(null);
    pieces.forEach(function (e) { counts[e.d] = (counts[e.d] || 0) + 1; });
    var ids = Object.create(null), defs = '', body = '', seq = 0, reused = 0;
    var common = ' fill="none" stroke-linecap="round" stroke-linejoin="round"';
    pieces.forEach(function (e) {
      var w = Number(e.width) || 2;
      var halo = common + ' stroke="#ffffff" stroke-opacity="0.85" stroke-width="' + (w + 2) + '"';
      var stroke = common + ' stroke="' + e.fill + '" stroke-width="' + w + '"';
      var id = ids[e.d];
      if (counts[e.d] > 1) {
        if (!id) {
          id = idPrefix + '-' + (seq++);
          ids[e.d] = id;
          defs += '<path id="' + id + '" d="' + e.d + '"/>';
        } else {
          reused++;
        }
        body += '<use href="#' + id + '"' + halo + '/><use href="#' + id + '"' + stroke + '/>';
      } else {
        body += '<path d="' + e.d + '"' + halo + '/><path d="' + e.d + '"' + stroke + '/>';
      }
    });
    return { defs: defs, body: body, reused: reused };
  }

  // ── Callouts manuales (anotaciones) ──
  // Capa independiente de las etiquetas: cada callout referencia una feature
  // por índice dentro del contexto saneado (`allFeats`), guarda su propio
  // texto, lado, estilo de línea, color, tamaño y halo, y puede fijar una
  // posición de etiqueta y un ancla propios (sin tocar el GeoJSON).
  var CALLOUT_SIDES = ['left', 'right', 'top', 'bottom'];
  var CALLOUT_LINES = ['straight', 'elbow', 'dashed'];
  var CALLOUT_DEFAULT_COLOR = '#111214';
  var CALLOUT_INSET = 4;
  var CALLOUT_PAD = 4;
  function calloutDraftDefaults() {
    return { featureIndex: null, text: '', side: 'right', lineStyle: 'straight', color: CALLOUT_DEFAULT_COLOR, size: 13, halo: true };
  }
  function calloutSize(v) {
    var n = Number(v);
    if (!isFinite(n)) return 13;
    return Math.max(8, Math.min(32, Math.round(n)));
  }
  function calloutLineStyle(v) {
    return CALLOUT_LINES.indexOf(v) >= 0 ? v : 'straight';
  }
  function calloutSide(v) {
    return CALLOUT_SIDES.indexOf(v) >= 0 ? v : 'right';
  }
  function calloutFeatureIndex(c) {
    var n = Number(c && c.featureIndex);
    return isFinite(n) && n >= 0 ? Math.round(n) : -1;
  }
  function calloutFeature(c) {
    var all = (state.ctx && state.ctx.allFeats) || [];
    var idx = calloutFeatureIndex(c);
    return (idx >= 0 && idx < all.length) ? all[idx] : null;
  }

  // ── Persistencia local de anotaciones y configuración del estudio ──
  // El estudio recuerda por mapa la configuración de exportación (plantilla,
  // calidad, contenido, densidad y automatización) y los callouts aceptados.
  // La zona/encuadre sigue siendo efímero a propósito: «Cancelar» y cerrar
  // deben dejar el encuadre limpio (ver pdf-modal-cleanup). El estado se
  // guarda en localStorage con una clave por mapa (slug público, id privado o
  // título) y, cuando el mapa trae `pdfConfig` de Firestore, se usa como
  // respaldo si aún no hay nada local. Los «sets» de callouts se guardan como
  // plantillas reutilizables en otra clave global.
  var PDF_CONFIG_KEY_PREFIX = 'mana-pdf-studio:v1:';
  var CALLOUT_TEMPLATES_KEY = 'mana-pdf-callout-templates:v1';

  function storageGetItem(key) {
    try { return (typeof localStorage !== 'undefined') ? localStorage.getItem(key) : null; }
    catch (e) { return null; }
  }
  function storageSetItem(key, value) {
    try {
      if (typeof localStorage === 'undefined') return false;
      localStorage.setItem(key, value);
      return true;
    } catch (e) { return false; }
  }
  function pdfMapScope() {
    var pub = state.publicCtx;
    if (pub) {
      return 'public:' + slugify(pub.slug || pub.id || pub.title || 'mapa');
    }
    var id = '';
    try {
      if (typeof getLastPrivateMapId === 'function') id = getLastPrivateMapId() || '';
    } catch (e) { id = ''; }
    if (!id) {
      try {
        var search = new URLSearchParams(window.location.search || '');
        id = search.get('load') || search.get('slug') || search.get('map') || search.get('gallery') || '';
      } catch (e) { id = ''; }
    }
    if (id) return 'map:' + id;
    var name = '';
    try { name = (typeof getProjectName === 'function' && getProjectName()) || ''; } catch (e) { name = ''; }
    return 'title:' + slugify(name || 'mapa');
  }
  function storedFeatureName(f) {
    if (!f) return '';
    try { return String(displayName(f) || '').slice(0, 200); } catch (e) { return ''; }
  }
  function calloutFeatureNameStored(c) {
    return storedFeatureName(calloutFeature(c));
  }
  function serializeCallout(c) {
    if (!c || typeof c !== 'object') return null;
    var idx = calloutFeatureIndex(c);
    if (idx < 0) return null;
    var text = String(c.text == null ? '' : c.text).trim().slice(0, 160);
    if (!text) return null;
    var out = {
      id: String(c.id == null ? '' : c.id),
      featureIndex: idx,
      featureName: calloutFeatureNameStored(c),
      text: text,
      side: calloutSide(c.side),
      lineStyle: calloutLineStyle(c.lineStyle),
      color: sanitizeColor(c.color, CALLOUT_DEFAULT_COLOR),
      size: calloutSize(c.size),
      halo: c.halo !== false,
      visible: c.visible !== false
    };
    if (c.label && isFinite(Number(c.label.u)) && isFinite(Number(c.label.v))) {
      out.label = {
        u: Math.max(0.02, Math.min(0.98, Number(c.label.u))),
        v: Math.max(0.02, Math.min(0.98, Number(c.label.v)))
      };
    }
    if (Array.isArray(c.anchor) && c.anchor.length >= 2 &&
        isFinite(Number(c.anchor[0])) && isFinite(Number(c.anchor[1]))) {
      out.anchor = [Number(c.anchor[0]), Number(c.anchor[1])];
    }
    if (c.source === 'auto') out.source = 'auto';
    if (c.autoPlace === true) out.autoPlace = true;
    if (isFinite(Number(c.metricValue))) out.metricValue = Number(c.metricValue);
    if (isFinite(Number(c.rank))) out.rank = Number(c.rank);
    return out;
  }
  // Normaliza un callout serializado sin depender del mapa actual: sirve para
  // el estado guardado y para las plantillas (que pueden aplicarse en otro
  // mapa y se resuelven por nombre de elemento).
  function cleanCalloutRecord(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var idx = Math.round(Number(raw.featureIndex));
    if (!isFinite(idx) || idx < 0) return null;
    var text = String(raw.text == null ? '' : raw.text).trim().slice(0, 160);
    if (!text) return null;
    var out = {
      id: String(raw.id == null ? '' : raw.id),
      featureIndex: idx,
      featureName: raw.featureName ? String(raw.featureName).slice(0, 200) : '',
      text: text,
      side: calloutSide(raw.side),
      lineStyle: calloutLineStyle(raw.lineStyle),
      color: sanitizeColor(raw.color, CALLOUT_DEFAULT_COLOR),
      size: calloutSize(raw.size),
      halo: raw.halo !== false,
      visible: raw.visible !== false
    };
    if (raw.label && isFinite(Number(raw.label.u)) && isFinite(Number(raw.label.v))) {
      out.label = {
        u: Math.max(0.02, Math.min(0.98, Number(raw.label.u))),
        v: Math.max(0.02, Math.min(0.98, Number(raw.label.v)))
      };
    }
    if (Array.isArray(raw.anchor) && raw.anchor.length >= 2 &&
        isFinite(Number(raw.anchor[0])) && isFinite(Number(raw.anchor[1]))) {
      out.anchor = [Number(raw.anchor[0]), Number(raw.anchor[1])];
    }
    if (raw.source === 'auto') out.source = 'auto';
    if (raw.autoPlace === true) out.autoPlace = true;
    if (isFinite(Number(raw.metricValue))) out.metricValue = Number(raw.metricValue);
    if (isFinite(Number(raw.rank))) out.rank = Number(raw.rank);
    return out;
  }
  function resolveStoredFeatureIndex(raw) {
    var idx = Math.round(Number(raw && raw.featureIndex));
    if (!isFinite(idx) || idx < 0) return -1;
    var name = raw && raw.featureName ? String(raw.featureName) : '';
    var current = calloutFeatureAt(idx);
    if (current && (!name || calloutFeatureName(idx) === name)) return idx;
    if (name) {
      var all = (state.ctx && state.ctx.allFeats) || [];
      for (var i = 0; i < all.length; i++) {
        var f = all[i];
        var fname = '';
        try { fname = String(displayName(f) || ''); } catch (e) { fname = ''; }
        if (fname === name) return i;
      }
    }
    return current ? idx : -1;
  }
  function deserializeCallouts(list, opts) {
    opts = opts || {};
    var out = [], used = {};
    (Array.isArray(list) ? list : []).forEach(function (raw) {
      var clean = cleanCalloutRecord(raw);
      if (!clean) return;
      var idx = resolveStoredFeatureIndex(clean);
      if (idx < 0) return;
      clean.featureIndex = idx;
      var id = clean.id;
      if (opts.keepIds !== false && id && !used[id]) {
        used[id] = true;
      } else {
        id = '';
      }
      if (!id) {
        do { id = 'c' + (++state.calloutSeq); } while (used[id]);
        used[id] = true;
      } else {
        var m = /^c(\d+)$/.exec(id);
        if (m) state.calloutSeq = Math.max(state.calloutSeq, Number(m[1]));
      }
      clean.id = id;
      out.push(clean);
    });
    return out;
  }
  function loadStoredPdfConfig() {
    var raw = storageGetItem(PDF_CONFIG_KEY_PREFIX + pdfMapScope());
    var parsed = null;
    if (raw) {
      try { parsed = JSON.parse(raw); } catch (e) { parsed = null; }
    }
    if (!parsed || typeof parsed !== 'object') {
      if (state.publicCtx && state.publicCtx.pdfConfig && typeof state.publicCtx.pdfConfig === 'object') {
        parsed = state.publicCtx.pdfConfig;
      } else if (window.MANA_LOADED_PDF_CONFIG && typeof window.MANA_LOADED_PDF_CONFIG === 'object') {
        parsed = window.MANA_LOADED_PDF_CONFIG;
      }
    }
    return parsed && typeof parsed === 'object' ? parsed : null;
  }
  function applyStoredPdfConfig(saved) {
    if (!saved || typeof saved !== 'object') return;
    if (typeof saved.template === 'string') {
      for (var i = 0; i < TEMPLATES.length; i++) {
        if (TEMPLATES[i].id === saved.template) { state.template = saved.template; break; }
      }
    }
    if (typeof saved.quality === 'string') {
      for (var q = 0; q < QUALITY_MODES.length; q++) {
        if (QUALITY_MODES[q].id === saved.quality) { state.quality = saved.quality; break; }
      }
    }
    var hasSavedPaper = false, hasSavedOrientation = false;
    if (typeof saved.paper === 'string') {
      for (var p = 0; p < PAPER_FORMATS.length; p++) {
        if (PAPER_FORMATS[p].id === saved.paper) { state.paper = saved.paper; hasSavedPaper = true; break; }
      }
    }
    if (saved.orientation === 'portrait' || saved.orientation === 'landscape') {
      state.orientation = saved.orientation;
      hasSavedOrientation = true;
    }
    if (!hasSavedPaper || !hasSavedOrientation) {
      var def = templateDefaults(state.template);
      if (!hasSavedPaper) state.paper = def.paper;
      if (!hasSavedOrientation) state.orientation = def.orientation;
    }
    if (typeof saved.includeLegend === 'boolean') state.includeLegend = saved.includeLegend;
    if (typeof saved.includeLabels === 'boolean') state.includeLabels = saved.includeLabels;
    if (typeof saved.includeTable === 'boolean') state.includeTable = saved.includeTable;
    if (typeof saved.includeCallouts === 'boolean') state.includeCallouts = saved.includeCallouts;
    if (typeof saved.includeLogo === 'boolean') state.includeLogo = saved.includeLogo;
    if (typeof saved.includeNotes === 'boolean') state.includeNotes = saved.includeNotes;
    if (typeof saved.includeCredit === 'boolean') state.includeCredit = saved.includeCredit;
    if (typeof saved.includeQr === 'boolean') state.includeQr = saved.includeQr;
    if (typeof saved.includeScale === 'boolean') state.includeScale = saved.includeScale;
    if (typeof saved.bleed === 'boolean') state.bleed = saved.bleed;
    if (typeof saved.cropMarks === 'boolean') state.cropMarks = saved.cropMarks;
    if (typeof saved.bw === 'boolean') state.bw = saved.bw;
    if (saved.meta && typeof saved.meta === 'object' && !Array.isArray(saved.meta)) {
      state.meta = defaultMeta();
      META_FIELDS.forEach(function (key) {
        var v = saved.meta[key];
        if (typeof v === 'string') state.meta[key] = v.slice(0, META_LIMITS[key] || 180);
        else if (v === null) state.meta[key] = null;
      });
    }
    if (saved.labelDensity === 'auto' || saved.labelDensity === 'all' || saved.labelDensity === 'none') {
      state.labelDensity = saved.labelDensity;
    }
    if (isFinite(Number(saved.autoLimit))) {
      state.autoLimit = Math.max(AUTO_CALLOUT_MIN, Math.min(AUTO_CALLOUT_MAX, Math.round(Number(saved.autoLimit)) || AUTO_CALLOUT_DEFAULT));
    }
    if (saved.autoMode === 'bottom' || saved.autoMode === 'top') state.autoMode = saved.autoMode;
    if (Array.isArray(saved.callouts)) {
      state.calloutSeq = 0;
      state.callouts = deserializeCallouts(saved.callouts, { keepIds: true });
    }
  }
  function pdfConfigSnapshot() {
    var meta = {};
    META_FIELDS.forEach(function (key) {
      meta[key] = (state.meta && typeof state.meta[key] === 'string') ? state.meta[key] : null;
    });
    return {
      version: 5,
      template: state.template,
      paper: state.paper,
      orientation: state.orientation,
      quality: state.quality,
      includeLegend: !!state.includeLegend,
      includeLabels: !!state.includeLabels,
      includeTable: !!state.includeTable,
      includeCallouts: state.includeCallouts === true,
      includeLogo: !!state.includeLogo,
      includeNotes: !!state.includeNotes,
      includeCredit: state.includeCredit !== false,
      includeQr: !!state.includeQr,
      includeScale: !!state.includeScale,
      bleed: !!state.bleed,
      cropMarks: !!state.cropMarks,
      bw: !!state.bw,
      meta: meta,
      labelDensity: state.labelDensity,
      autoLimit: state.autoLimit,
      autoMode: state.autoMode,
      callouts: (state.callouts || []).map(serializeCallout).filter(Boolean)
    };
  }
  function persistPdfConfig() {
    if (!state.ctx) return;
    storageSetItem(PDF_CONFIG_KEY_PREFIX + pdfMapScope(), JSON.stringify(pdfConfigSnapshot()));
  }
  function savedConfigForMap() {
    if (state.ctx) return pdfConfigSnapshot();
    return loadStoredPdfConfig();
  }
  function loadCalloutTemplates() {
    var raw = storageGetItem(CALLOUT_TEMPLATES_KEY);
    if (!raw) return [];
    var data = null;
    try { data = JSON.parse(raw); } catch (e) { return []; }
    if (!Array.isArray(data)) return [];
    var out = [];
    data.forEach(function (item) {
      if (!item || typeof item !== 'object') return;
      var id = String(item.id || '').trim();
      var name = String(item.name || '').trim().slice(0, 60);
      if (!id || !name) return;
      var callouts = [];
      (Array.isArray(item.callouts) ? item.callouts : []).forEach(function (raw) {
        var clean = cleanCalloutRecord(raw);
        if (clean) { clean.id = ''; callouts.push(clean); }
      });
      if (!callouts.length) return;
      out.push({
        id: id,
        name: name,
        createdAt: Number(item.createdAt) || 0,
        callouts: callouts
      });
    });
    return out;
  }
  function saveCalloutTemplates(list) {
    return storageSetItem(CALLOUT_TEMPLATES_KEY, JSON.stringify((list || []).map(function (t) {
      return {
        id: t.id,
        name: t.name,
        createdAt: t.createdAt || Date.now(),
        callouts: (t.callouts || []).map(function (c) {
          var clean = cleanCalloutRecord(c);
          if (!clean) return null;
          clean.id = '';
          return clean;
        }).filter(Boolean)
      };
    })));
  }

  function calloutAnchorPoint(c, p) {
    if (!p) return null;
    if (Array.isArray(c.anchor) && c.anchor.length >= 2 &&
        isFinite(Number(c.anchor[0])) && isFinite(Number(c.anchor[1]))) {
      return {
        x: p.tx(wrapLonNear(Number(c.anchor[0]), p.lonCenter)),
        y: p.ty(mercY(Number(c.anchor[1])))
      };
    }
    var f = calloutFeature(c);
    if (!f || !f.geometry) return null;
    var a = labelAnchor(f.geometry, p);
    return a ? { x: a.x, y: a.y } : null;
  }
  // Colisión de cajas en coordenadas de página: se usa para que ninguna
  // anotación pise etiquetas, marcadores, zonas reservadas ni a otra anotación.
  function calloutBoxOverlap(a, b, pad) {
    if (!a || !b) return false;
    var p = pad || 0;
    var ax0 = Number(a.x0), ay0 = Number(a.y0), aw = Number(a.w), ah = Number(a.h);
    var bx0 = Number(b.x0), by0 = Number(b.y0), bw = Number(b.w), bh = Number(b.h);
    if (!isFinite(ax0) || !isFinite(ay0) || !isFinite(aw) || !isFinite(ah) ||
        !isFinite(bx0) || !isFinite(by0) || !isFinite(bw) || !isFinite(bh)) return false;
    return ax0 < bx0 + bw + p && ax0 + aw > bx0 - p &&
      ay0 < by0 + bh + p && ay0 + ah > by0 - p;
  }
  function calloutBoxBlocked(box, obstacles, pad) {
    if (!obstacles || !obstacles.length) return false;
    for (var i = 0; i < obstacles.length; i++) {
      if (calloutBoxOverlap(box, obstacles[i], pad == null ? CALLOUT_PAD : pad)) return true;
    }
    return false;
  }
  function calloutOverlapScore(box, obstacles, pad) {
    var score = 0, p = pad == null ? CALLOUT_PAD : pad;
    if (!obstacles || !obstacles.length) return 0;
    for (var i = 0; i < obstacles.length; i++) {
      var q = obstacles[i];
      if (!q) continue;
      var ox = Math.min(box.x0 + box.w, q.x0 + q.w + p) - Math.max(box.x0, q.x0 - p);
      var oy = Math.min(box.y0 + box.h, q.y0 + q.h + p) - Math.max(box.y0, q.y0 - p);
      if (ox > 0 && oy > 0) score += ox * oy;
    }
    return score;
  }
  function calloutClampCenter(cx, half, min, size, inset) {
    var lo = min + half + inset;
    var hi = min + size - half - inset;
    if (lo > hi) return min + size / 2;
    return Math.max(lo, Math.min(hi, cx));
  }
  function calloutBoxLayout(anchor, lines, size, lineH, w, h, side, lineStyle, cx, cy, rect) {
    // La etiqueta nunca se sale del marco imprimible: si el lado elegido la
    // empujaba fuera (p. ej. una feature pegada al borde), se recoloca dentro.
    var halfW = w / 2, halfH = h / 2;
    cx = calloutClampCenter(cx, halfW, rect.x, rect.w, CALLOUT_INSET);
    cy = calloutClampCenter(cy, halfH, rect.y, rect.h, CALLOUT_INSET);
    var box = { x0: cx - halfW, y0: cy - halfH, w: w, h: h };
    var edge;
    if (side === 'left') edge = { x: box.x0 + box.w, y: cy };
    else if (side === 'right') edge = { x: box.x0, y: cy };
    else if (side === 'top') edge = { x: cx, y: box.y0 + box.h };
    else edge = { x: cx, y: box.y0 };
    var d;
    if (lineStyle === 'elbow') {
      if (side === 'left' || side === 'right') {
        d = 'M' + anchor.x.toFixed(1) + ' ' + anchor.y.toFixed(1) +
          'L' + edge.x.toFixed(1) + ' ' + anchor.y.toFixed(1) +
          'L' + edge.x.toFixed(1) + ' ' + edge.y.toFixed(1);
      } else {
        d = 'M' + anchor.x.toFixed(1) + ' ' + anchor.y.toFixed(1) +
          'L' + anchor.x.toFixed(1) + ' ' + edge.y.toFixed(1) +
          'L' + edge.x.toFixed(1) + ' ' + edge.y.toFixed(1);
      }
    } else {
      d = 'M' + anchor.x.toFixed(1) + ' ' + anchor.y.toFixed(1) +
        'L' + edge.x.toFixed(1) + ' ' + edge.y.toFixed(1);
    }
    return {
      anchor: anchor, box: box, cx: cx, cy: cy, w: w, h: h,
      lines: lines, size: size, lineH: lineH, side: side, lineStyle: lineStyle,
      d: d, edge: edge
    };
  }
  // Colocación automática con anti-colisión: prueba lados y desplazamientos
  // cercanos al ancla y, si el hueco está lejos, busca la caja libre más
  // próxima en toda el área imprimible. La línea de guía siempre une el ancla
  // con la etiqueta, así que moverla lejos mantiene el leader line.
  function calloutSideToward(anchor, cx, cy) {
    var dx = anchor.x - cx, dy = anchor.y - cy;
    if (Math.abs(dx) >= Math.abs(dy)) return dx > 0 ? 'left' : 'right';
    return dy > 0 ? 'top' : 'bottom';
  }
  function calloutGridLayout(anchor, rect, w, h, build, obstacles, origin) {
    var minX = rect.x + CALLOUT_INSET;
    var maxX = rect.x + rect.w - CALLOUT_INSET - w;
    var minY = rect.y + CALLOUT_INSET;
    var maxY = rect.y + rect.h - CALLOUT_INSET - h;
    if (maxX < minX) { minX = maxX = rect.x + (rect.w - w) / 2; }
    if (maxY < minY) { minY = maxY = rect.y + (rect.h - h) / 2; }
    var area = Math.max(1, rect.w * rect.h);
    var step = Math.max(7, Math.min(18, Math.sqrt(area / 3200)));
    if (obstacles && obstacles.length > 1500) step = Math.max(step, 20);
    var xs = [], ys = [], x, y;
    for (x = minX; x <= maxX + 0.01; x += step) xs.push(x);
    if (!xs.length || xs[xs.length - 1] < maxX - 0.5) xs.push(maxX);
    for (y = minY; y <= maxY + 0.01; y += step) ys.push(y);
    if (!ys.length || ys[ys.length - 1] < maxY - 0.5) ys.push(maxY);
    var o = origin || anchor;
    var best = null, bestCost = Infinity;
    for (var yi = 0; yi < ys.length; yi++) {
      for (var xi = 0; xi < xs.length; xi++) {
        var box = { x0: xs[xi], y0: ys[yi], w: w, h: h };
        // La etiqueta que se va lejos no debe caer encima de su propio punto:
        // el leader line necesita un recorrido visible.
        if (anchor.x >= box.x0 - CALLOUT_INSET && anchor.x <= box.x0 + w + CALLOUT_INSET &&
            anchor.y >= box.y0 - CALLOUT_INSET && anchor.y <= box.y0 + h + CALLOUT_INSET) continue;
        if (calloutBoxBlocked(box, obstacles, CALLOUT_PAD)) continue;
        var cx = box.x0 + w / 2, cy = box.y0 + h / 2;
        var cost = (cx - o.x) * (cx - o.x) + (cy - o.y) * (cy - o.y);
        if (cost < bestCost) {
          bestCost = cost;
          best = { cx: cx, cy: cy, side: calloutSideToward(anchor, cx, cy) };
        }
      }
    }
    return best ? build(best.side, best.cx, best.cy) : null;
  }
  function autoCalloutLayout(c, anchor, rect, lines, size, lineH, w, h, gap, build, obstacles, origin) {
    var prefer = calloutSide(c.side);
    var order = [];
    function add(side) { if (order.indexOf(side) < 0) order.push(side); }
    add(prefer);
    if (prefer === 'left') add('right');
    else if (prefer === 'right') add('left');
    else if (prefer === 'top') add('bottom');
    else if (prefer === 'bottom') add('top');
    add('left'); add('right'); add('top'); add('bottom');
    var blocked = obstacles || [];
    var o = origin || anchor;
    var verticalStep = h + 8;
    var horizontalStep = Math.max(18, w * 0.55);
    var verticalOffs = [0, -1, 1, -2, 2, -3, 3, -4, 4, -5, 5, -6, 6, -8, 8];
    var horizontalOffs = [0, -1, 1, -2, 2, -3, 3, -4, 4, -6, 6];
    var distances = [gap, gap + Math.max(16, w * 0.35), gap + Math.max(32, w * 0.75)];
    var best = null, bestScore = Infinity;
    for (var oi = 0; oi < order.length; oi++) {
      var side = order[oi];
      var offs = (side === 'left' || side === 'right') ? verticalOffs : horizontalOffs;
      var step = (side === 'left' || side === 'right') ? verticalStep : horizontalStep;
      for (var di = 0; di < distances.length; di++) {
        var dist = distances[di];
        for (var k = 0; k < offs.length; k++) {
          var off = offs[k] * step, cx, cy;
          if (side === 'left') { cx = o.x - dist - w / 2; cy = o.y - h / 2 + off; }
          else if (side === 'right') { cx = o.x + dist + w / 2; cy = o.y - h / 2 + off; }
          else if (side === 'top') { cx = o.x + off; cy = o.y - dist - h / 2; }
          else { cx = o.x + off; cy = o.y + dist + h / 2; }
          var cand = build(side, cx, cy);
          var score = calloutOverlapScore(cand.box, blocked, CALLOUT_PAD);
          if (score === 0) return cand;
          if (score < bestScore) { best = cand; bestScore = score; }
        }
      }
    }
    var away = calloutGridLayout(anchor, rect, w, h, build, blocked, o);
    if (away) return away;
    return best || build(prefer, o.x - w / 2, o.y - h / 2);
  }
  function nudgeCalloutLayout(c, anchor, rect, lines, size, lineH, w, h, build, obstacles, fx, fy) {
    var side = calloutSide(c.side);
    var stepY = h + 8;
    var stepX = Math.max(16, w * 0.45);
    var offs = [
      [0, 0], [0, -1], [0, 1], [-1, 0], [1, 0], [-1, -1], [1, -1], [-1, 1], [1, 1],
      [0, -2], [0, 2], [-2, 0], [2, 0], [-2, -2], [2, -2], [-2, 2], [2, 2]
    ];
    for (var i = 0; i < offs.length; i++) {
      var cand = build(side, fx + offs[i][0] * stepX, fy + offs[i][1] * stepY);
      if (!calloutBoxBlocked(cand.box, obstacles, CALLOUT_PAD)) return cand;
    }
    return null;
  }
  function calloutLayout(c, p, rect, obstacles, forceAuto) {
    if (!c || !p || !rect) return null;
    var anchor = calloutAnchorPoint(c, p);
    if (!anchor) return null;
    var text = String(c.text == null ? '' : c.text).trim();
    if (!text) return null;
    var side = calloutSide(c.side);
    var lineStyle = calloutLineStyle(c.lineStyle);
    var size = calloutSize(c.size);
    var lines = wrapLines(text, 190, size, 4, 700);
    if (!lines.length) lines = [text];
    var lineH = size * 1.22;
    var w = 0;
    lines.forEach(function (ln) { w = Math.max(w, measureTextWidth(ln, size, 700)); });
    w = Math.max(w, 10);
    var h = lines.length * lineH;
    var gap = Math.max(22, size * 1.75);
    function build(layoutSide, cx, cy) {
      return calloutBoxLayout(anchor, lines, size, lineH, w, h, layoutSide, lineStyle, cx, cy, rect);
    }
    if (c.label && isFinite(Number(c.label.u)) && isFinite(Number(c.label.v))) {
      var fixedX = rect.x + Number(c.label.u) * rect.w;
      var fixedY = rect.y + Number(c.label.v) * rect.h;
      var fixed = build(side, fixedX, fixedY);
      if (!obstacles || !calloutBoxBlocked(fixed.box, obstacles, CALLOUT_PAD)) return fixed;
      var nudged = nudgeCalloutLayout(c, anchor, rect, lines, size, lineH, w, h, build, obstacles, fixedX, fixedY);
      if (nudged) return nudged;
      return autoCalloutLayout(c, anchor, rect, lines, size, lineH, w, h, gap, build, obstacles, { x: fixedX, y: fixedY });
    }
    if (forceAuto === true || c.autoPlace === true) {
      return autoCalloutLayout(c, anchor, rect, lines, size, lineH, w, h, gap, build, obstacles);
    }
    var cx, cy;
    if (side === 'left') {
      cx = anchor.x - gap - w / 2; cy = anchor.y - h / 2;
    } else if (side === 'top') {
      cx = anchor.x; cy = anchor.y - gap - h / 2;
    } else if (side === 'bottom') {
      cx = anchor.x; cy = anchor.y + gap + h / 2;
    } else {
      cx = anchor.x + gap + w / 2; cy = anchor.y - h / 2;
    }
    var preferred = build(side, cx, cy);
    if (!obstacles || !calloutBoxBlocked(preferred.box, obstacles, CALLOUT_PAD)) return preferred;
    return autoCalloutLayout(c, anchor, rect, lines, size, lineH, w, h, gap, build, obstacles);
  }
  // Los callouts manuales se colocan antes que las etiquetas y que los
  // automáticos: son la prioridad alta y los demás evitan su caja.
  function prepareManualCallouts(p, rect, obstacles) {
    var entries = [];
    var blocked = (obstacles || []).slice();
    (state.callouts || []).forEach(function (c) {
      if (!c || c.visible === false || c.source === 'auto') return;
      var L = calloutLayout(c, p, rect, blocked, false);
      if (!L) return;
      entries.push({ c: c, L: L });
      blocked.push({ x0: L.box.x0, y0: L.box.y0, w: L.box.w, h: L.box.h });
    });
    return { entries: entries, blocked: blocked };
  }
  var calloutLayoutCache = { p: null, rect: null, map: {} };
  function renderCallouts(p, rect, opts, obstacles) {
    var legend = state.ctx && state.ctx.legend;
    if (!legend || legend.kind !== 'ramp' || !legend.key) return '';
    var calloutLimit = Math.max(AUTO_CALLOUT_MIN, Math.min(AUTO_CALLOUT_MAX, Math.round(Number(state.autoLimit)) || AUTO_CALLOUT_DEFAULT));
    var calloutMode = state.autoMode === 'bottom' ? 'bottom' : 'top';
    var autoRes = autoCalloutRows(calloutLimit, calloutMode);
    if (!autoRes || !autoRes.rows || !autoRes.rows.length) return '';
    var auto = autoRes.rows.map(function (row, i) {
      var f = calloutFeatureAt(row.index);
      if (!f) return null;
      var pr = f.properties || {};
      var label = '';
      try { label = labelText(pr, labelStyle(pr._manaLabelStyle), f); } catch (e) { label = ''; }
      if (!label) label = calloutFeatureName(row.index);
      var side = 'right';
      try {
        var a = labelAnchor(f.geometry, p);
        if (a) side = (a.x - rect.x) >= (rect.x + rect.w - a.x) ? 'left' : 'right';
      } catch (e) { /* sin geometría, lado por defecto */ }
      return {
        id: 'auto-' + row.index, featureIndex: row.index,
        text: ((label ? label + ' · ' : '') + formatVal(row.value, legend.format)).slice(0, 160),
        side: side, lineStyle: 'elbow', color: CALLOUT_DEFAULT_COLOR, size: 12, halo: true,
        visible: true, label: null, anchor: null, source: 'auto', autoPlace: true, rank: i + 1
      };
    }).filter(Boolean);
    if (!auto.length) return '';
    calloutLayoutCache = { p: p, rect: { x: rect.x, y: rect.y, w: rect.w, h: rect.h }, map: {} };
    var blocked = (obstacles || []).slice();
    var out = '<g class="pdfx-callouts">';
    var entries = auto.map(function (c) { return { c: c, proposal: false }; });
    entries.forEach(function (entry) {
      var c = entry.c;
      if (c.visible === false) return;
      var isAuto = entry.proposal || c.source === 'auto' || c.autoPlace === true;
      var L = entry.layout || null;
      if (!L) {
        L = calloutLayout(c, p, rect, isAuto ? blocked : null, isAuto);
        if (!L) return;
        blocked.push({ x0: L.box.x0, y0: L.box.y0, w: L.box.w, h: L.box.h });
      }
      calloutLayoutCache.map[String(c.id)] = L;
      var color = opts.bw ? '#000000' : sanitizeColor(c.color, CALLOUT_DEFAULT_COLOR);
      var halo = opts.bw ? true : c.halo !== false;
      var lw = 1.6;
      var dash = L.lineStyle === 'dashed' ? ' stroke-dasharray="4 3"' : '';
      var haloW = Math.max(1.2, L.size * 0.16);
      var classes = 'pdfx-callout' +
        (entry.proposal ? ' pdfx-callout--proposal' : (c.source === 'auto' ? ' pdfx-callout--auto' : ''));
      var spoken = L.lines.join(' ');
      out += '<g class="' + classes + '" role="group" aria-label="' +
        esc(tr('Anotación: ', 'Callout: ') + spoken) + '" data-callout-id="' + esc(String(c.id)) +
        '" data-callout-side="' + esc(L.side) +
        '" data-callout-line="' + esc(L.lineStyle) + '"' +
        (c.source ? ' data-callout-source="' + esc(String(c.source)) + '"' : '') +
        (entry.proposal ? ' data-callout-proposal="1"' : '') + '>';
      out += '<title>' + esc(spoken) + '</title>';
      if (halo) {
        out += '<path d="' + L.d + '" fill="none" stroke="#ffffff" stroke-opacity="0.9" stroke-width="' +
          (lw + 2.2).toFixed(1) + '" stroke-linecap="round" stroke-linejoin="round"' + dash + ' aria-hidden="true"/>';
      }
      out += '<path d="' + L.d + '" fill="none" stroke="' + esc(color) + '" stroke-width="' + lw.toFixed(1) +
        '" stroke-linecap="round" stroke-linejoin="round"' + dash + '/>';
      var r = 3.4;
      if (halo) {
        out += '<circle cx="' + L.anchor.x.toFixed(1) + '" cy="' + L.anchor.y.toFixed(1) + '" r="' +
          (r + 1.5).toFixed(1) + '" fill="#ffffff" aria-hidden="true"/>';
      }
      out += '<circle cx="' + L.anchor.x.toFixed(1) + '" cy="' + L.anchor.y.toFixed(1) + '" r="' + r.toFixed(1) +
        '" fill="' + esc(color) + '"/>';
      L.lines.forEach(function (ln, i) {
        var x = L.cx.toFixed(1);
        var y = (L.box.y0 + (i + 0.5) * L.lineH + L.size * 0.34).toFixed(1);
        var base = 'x="' + x + '" y="' + y + '" text-anchor="middle" font-family="' + FONT +
          '" font-size="' + L.size.toFixed(1) + '" font-weight="700" ';
        if (halo) {
          // El halo es una copia visual: se oculta a lectores de pantalla para
          // no duplicar el nombre accesible del callout.
          out += '<text ' + base + 'aria-hidden="true" fill="#ffffff" stroke="#ffffff" stroke-width="' + haloW.toFixed(1) +
            '" paint-order="stroke" stroke-linejoin="round">' + esc(ln) + '</text>';
        }
        out += '<text ' + base + 'fill="' + esc(color) + '">' + esc(ln) + '</text>';
      });
      out += '</g>';
    });
    out += '</g>';
    return out;
  }
  function calloutsKey() {
    return (state.callouts || []).map(function (c) {
      var label = (c.label && isFinite(Number(c.label.u)) && isFinite(Number(c.label.v)))
        ? Number(c.label.u).toFixed(3) + ',' + Number(c.label.v).toFixed(3) : '';
      var anchor = (Array.isArray(c.anchor) && c.anchor.length >= 2)
        ? Number(c.anchor[0]).toFixed(4) + ',' + Number(c.anchor[1]).toFixed(4) : '';
      return [c.id, calloutFeatureIndex(c), String(c.text || ''), calloutSide(c.side), calloutLineStyle(c.lineStyle),
        sanitizeColor(c.color, CALLOUT_DEFAULT_COLOR), calloutSize(c.size), c.halo !== false ? 1 : 0,
        c.visible !== false ? 1 : 0, label, anchor, c.source || 'manual', c.autoPlace === true ? 1 : 0].join('~');
    }).join('|');
  }
  function autoProposalsKey() {
    return (state.autoProposals || []).map(function (c) {
      return [c.id, calloutFeatureIndex(c), String(c.text || ''), calloutSide(c.side), calloutLineStyle(c.lineStyle),
        sanitizeColor(c.color, CALLOUT_DEFAULT_COLOR), calloutSize(c.size), c.halo !== false ? 1 : 0].join('~');
    }).join('|');
  }

  function renderMap(geo, rect, opts) {
    opts = opts || {};
    var b = validBounds(opts.viewBounds) ? opts.viewBounds : fitBounds(bounds(geo));
    var clipId = 'pdfx-clip-' + (opts.id || 'map');
    var out = '<defs><clipPath id="' + clipId + '"><rect x="' + rect.x + '" y="' + rect.y + '" width="' + rect.w + '" height="' + rect.h + '" rx="' + (opts.radius || 0) + '"/></clipPath></defs>';
    out += '<g clip-path="url(#' + clipId + ')">';
    out += '<rect x="' + rect.x + '" y="' + rect.y + '" width="' + rect.w + '" height="' + rect.h + '" fill="' + MAPBG + '"/>';
    if (!b) {
      out += '<text x="' + (rect.x + rect.w / 2) + '" y="' + (rect.y + rect.h / 2) + '" text-anchor="middle" font-family="' + FONT + '" font-size="14" fill="' + FAINT + '">' + esc(tr('Sin vista previa', 'No preview')) + '</text>';
      out += '</g>';
      return out;
    }
    var p = fit(b, rect, !!opts.cover);
    if (!p) { out += '</g>'; return out; }
    var scaleSvg = '', scaleBox = null;
    if (opts.includeScale) {
      var sc = scaleBarData(p, rect, opts);
      if (sc) {
        scaleBox = sc.box;
        if (opts.scaleDeferred && typeof opts.onScale === 'function') opts.onScale(sc.svg);
        else scaleSvg = sc.svg;
      }
    }
    // La descarga de mapas densos pinta los puntos sobre el canvas (ver
    // `pointOverlay`): aquí solo se reserva el encuadre para dibujarlos después.
    if (opts.onLayout) {
      opts.onLayout(p, rect);
      // El encuadre puede estar desenvuelto (179,4 → 180,4) y no coincide con
      // los ±180 del GeoJSON; la regresión del antimeridiano lo comprueba aquí.
      debugPatch({ mapFrameBounds: { minX: b.minX, maxX: b.maxX, minY: b.minY, maxY: b.maxY } });
    }
    var world = (b.maxX - b.minX) > 300;

    if (opts.graticule !== false) {
      var grat = '';
      // La retícula recorre el intervalo visible (puede cruzar 180): se empieza
      // en el primer múltiplo de 30° dentro del encuadre.
      var lonStart = Math.ceil(b.minX / 30) * 30;
      for (var lon = lonStart; lon <= b.maxX; lon += 30) {
        var gx = p.tx(lon);
        if (gx >= rect.x && gx <= rect.x + rect.w) grat += '<line x1="' + gx.toFixed(1) + '" y1="' + rect.y + '" x2="' + gx.toFixed(1) + '" y2="' + (rect.y + rect.h) + '"/>';
      }
      for (var lat = -60; lat <= 80; lat += 30) {
        var gy = p.ty(mercY(lat));
        if (gy >= rect.y && gy <= rect.y + rect.h) grat += '<line x1="' + rect.x + '" y1="' + gy.toFixed(1) + '" x2="' + (rect.x + rect.w) + '" y2="' + gy.toFixed(1) + '"/>';
      }
      out += '<g stroke="rgba(17,18,20,0.045)" stroke-width="1">' + grat + '</g>';
    }

    if (world && window.WORLD_LAND_PATH) {
      out += '<path d="' + window.WORLD_LAND_PATH + '" fill="#efe9df" transform="' + landTransform(p) + '"/>';
    }

    var tolerance = opts.tolerance == null ? pageTolerance(rect) : opts.tolerance;
    var stats = {
      tolerance: Math.round(tolerance * 100) / 100,
      rings: 0, ringsDropped: 0,
      ringPointsIn: 0, ringPointsOut: 0,
      pointsIn: 0, pointsOut: 0, pointsLimited: false,
      pathsReused: 0
    };
    lastGeometryStats = stats;

    // Solo se procesan las features que tocan el encuadre: el clipPath ocultaría
    // el resto igualmente, pero proyectarlas cuesta memoria y tiempo (una zona
    // pequeña de un mapa mundial no debería recorrer el mundo entero). Es el
    // mismo criterio que alimenta leyenda, tabla, KPIs y etiquetas.
    var features = featuresInFrame(geo.features || [], opts.viewBounds);

    // Presupuesto de puntos por página para la ruta vectorial. Los markers
    // del catálogo (iconos y emoji vectoriales) siempre se conservan; los
    // puntos anónimos se muestrean de forma uniforme si exceden el límite.
    var plainPointTotal = 0;
    if (!opts.skipPoints) {
      features.forEach(function (f) {
        var pr = f.properties || {};
        if (pr._manaGroupHidden) return;
        var g = f.geometry;
        if (!g || (g.type !== 'Point' && g.type !== 'MultiPoint')) return;
        if (markerEmoji(pr) || markerHasVector(pr)) return;
        plainPointTotal += g.type === 'Point' ? 1 : (g.coordinates || []).length;
      });
    }
    var maxPoints = Number(opts.maxPoints) || GEOMETRY_MAX_POINTS;
    var pointStride = plainPointTotal > maxPoints ? Math.ceil(plainPointTotal / maxPoints) : 1;
    stats.pointsLimited = pointStride > 1;
    var plainPointIndex = 0;

    var polyPieces = [], linePieces = [], points = '', pointDefs = '', pointSeq = 0;
    var markerBoxes = [];
    features.forEach(function (f, idx) {
      var pr = f.properties || {};
      if (pr._manaGroupHidden) return;
      var g = f.geometry; if (!g) return;
      var col = featureColor(f);
      if (opts.bw) col = bwFeatureColor(col);
      if (g.type === 'Polygon' || g.type === 'MultiPolygon') {
        var rings = optimizedRings(g, p, tolerance, stats);
        stats.rings += rings.length;
        // Una geometría que cruza el antimeridiano se dibuja en el borde
        // opuesto cuando la vista da la vuelta al mapa.
        var allRings = rings.slice();
        rings.forEach(function (r) {
          screenWrapCopies(r.pts, p, rect).forEach(function (copyPts) {
            allRings.push({ poly: r.poly, hole: r.hole, area: r.area, pts: copyPts });
          });
        });
        var d = ringsToPath(allRings);
        if (d) {
          var stroke = featureStroke(f);
          polyPieces.push({ d: d, fill: col, opacity: featureOpacity(f).toFixed(2), stroke: stroke.color, strokeWidth: stroke.width });
        }
      } else if (g.type === 'LineString' || g.type === 'MultiLineString') {
        var rawW = Number(pr._manaWeight);
        var lineW = isFinite(rawW) && rawW > 0 ? Math.max(1.5, Math.min(6, rawW * 2)) : 2;
        forEachRing(g, function (l) {
          var pts = projectRing(l, p);
          if (pts.length > 4) pts = simplifyScreen(pts, tolerance);
          if (pts.length < 2) return;
          var pieces = [pts].concat(screenWrapCopies(pts, p, rect));
          pieces.forEach(function (linePts) {
            var dd = '';
            for (var i = 0; i < linePts.length; i++) dd += (dd ? 'L' : 'M') + linePts[i][0].toFixed(1) + ' ' + linePts[i][1].toFixed(1);
            if (dd) linePieces.push({ d: dd, fill: col, width: lineW });
          });
        });
      } else if (g.type === 'Point' || g.type === 'MultiPoint') {
        // Los puntos normales de un mapa denso se rasterizan fuera del SVG.
        var art = markerArt(pr, col);
        if (opts.skipPoints && !art && !markerEmoji(pr)) return;
        var pts = g.type === 'Point' ? [g.coordinates] : g.coordinates;
        // Un mapa denso (antenas-moviles-espana: 70.000 puntos) con un
        // `<circle>` por punto genera un SVG de ~650 KB y seis mil nodos que
        // bloquean el hilo principal al parsear y rasterizar. Los puntos se
        // agrupan en un único `<path>` por capa con un subtrazado circular por
        // marca: mismo aspecto, una fracción de los nodos y del texto.
        var dots = '', markers = '';
        pts.forEach(function (c) {
          if (typeof c[0] !== 'number' || typeof c[1] !== 'number') return;
          var x = p.tx(wrapLonNear(c[0], p.lonCenter)), y = p.ty(mercY(c[1]));
          // Los puntos fuera del recorte no se pintan: el `clipPath` los
          // ocultaría igual, pero cuestan memoria y tiempo de rasterizado.
          if (!isFinite(x) || !isFinite(y)) return;
          if (x < rect.x - 8 || x > rect.x + rect.w + 8 || y < rect.y - 8 || y > rect.y + rect.h + 8) return;
          stats.pointsIn++;
          if (art) {
            markers += markerSvg(art, pr, x, y);
            stats.pointsOut++;
            if (x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h) {
              var box = markerBox(art, pr, x, y);
              box.owner = idx;
              markerBoxes.push(box);
            }
          } else {
            if (pointStride > 1 && (plainPointIndex++ % pointStride !== 0)) return;
            // Un subtrazado de longitud cero con extremo redondo pinta el
            // mismo punto que un `<circle>` con una décima parte del texto.
            dots += 'M' + Math.round(x) + ' ' + Math.round(y) + 'h0';
            stats.pointsOut++;
            if (x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h) {
              markerBoxes.push({ x0: x - 3.4, y0: y - 3.4, w: 6.8, h: 6.8, owner: idx });
            }
          }
        });
        if (dots) {
          // Aro blanco + núcleo de color sobre el mismo trazado. El trazado se
          // declara una sola vez en `<defs>` y se reutiliza con `<use>`: en
          // antenas-moviles-espana eso reduce el SVG de 1,4 MB a ~0,8 MB.
          var dotId = clipId + '-dots-' + pointSeq++;
          pointDefs += '<path id="' + dotId + '" d="' + dots + '"/>';
          points += '<use href="#' + dotId + '" fill="none" stroke="#fff" stroke-width="6.7" stroke-linecap="round"/>' +
            '<use href="#' + dotId + '" fill="none" stroke="' + col + '" stroke-width="4.2" stroke-linecap="round" stroke-opacity="0.92"/>';
        }
        points += markers;
      }
    });

    // Paths repetidos (geometrías compartidas entre features) se declaran una
    // vez en `<defs>` y se referencian con `<use>`: el PDF no repite el mismo
    // contorno ni duplica el trabajo de svg2pdf.
    var polyShapes = dedupeShapes(polyPieces, clipId + '-poly', function (e) {
      return ' fill="' + e.fill + '" fill-opacity="' + e.opacity + '" fill-rule="evenodd" stroke="' + e.stroke + '" stroke-width="' + e.strokeWidth + '" stroke-linejoin="round"';
    });
    stats.pathsReused += polyShapes.reused;
    // Cada línea lleva un halo blanco debajo del trazo de color; el path se
    // declara una vez y se reutiliza con dos `<use>` cuando se repite.
    var lineShapes = dedupeLines(linePieces, clipId + '-line');
    stats.pathsReused += lineShapes.reused;
    out += '<g>' + (polyShapes.defs ? '<defs>' + polyShapes.defs + '</defs>' : '') + polyShapes.body + lineShapes.body + (pointDefs ? '<defs>' + pointDefs + '</defs>' : '') + points + '</g>';
    var labelBoxes = [];
    var reservedBoxes = (opts.reserved || []).slice();
    if (scaleBox) reservedBoxes.push(scaleBox);
    var baseObstacles = reservedBoxes.concat(markerBoxes);
    var labelObstacles = baseObstacles;
    if (opts.labels) out += renderLabels({ type: 'FeatureCollection', features: features }, p, rect, opts, labelObstacles, labelBoxes);
    if (scaleSvg) out += scaleSvg;
    out += '</g>';
    if (opts.includeCallouts !== false) {
      out += renderCallouts(p, rect, opts, labelObstacles.concat(labelBoxes));
    }
    if (opts.border) out += '<rect x="' + rect.x + '" y="' + rect.y + '" width="' + rect.w + '" height="' + rect.h + '" rx="' + (opts.radius || 0) + '" fill="none" stroke="' + LINE + '"/>';
    return out;
  }

  // ── Etiquetas sobre el mapa ──
  function ringArea2(r) {
    var a = 0;
    for (var i = 0, j = r.length - 1; i < r.length; j = i++) {
      a += (r[j][0] * r[i][1] - r[i][0] * r[j][1]);
    }
    return Math.abs(a / 2);
  }
  // Punto interior de un anillo ya proyectado: el centroide de vértices puede
  // caer fuera de una forma cóncava (Noruega, un país en U…), así que se corta
  // el anillo por la horizontal del centroide y se toma el tramo interior más
  // ancho. Barato (O(n)) y siempre dentro del relleno.
  function widestSpanAt(pts, y) {
    var xs = [], i, j;
    for (i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      var a = pts[j], b = pts[i];
      if ((a[1] > y) === (b[1] > y)) continue;
      xs.push(a[0] + (y - a[1]) / (b[1] - a[1]) * (b[0] - a[0]));
    }
    if (xs.length < 2) return null;
    xs.sort(function (a, b) { return a - b; });
    var best = null, bestW = -1;
    // Emparejamiento par-impar (mismo relleno evenodd que el PDF).
    for (var k = 0; k + 1 < xs.length; k += 2) {
      var w = xs[k + 1] - xs[k];
      if (w > bestW) { bestW = w; best = { x0: xs[k], x1: xs[k + 1], y: y, w: w }; }
    }
    return best;
  }
  function ringInteriorPoint(pts) {
    var n = pts.length;
    if (!n) return null;
    var sy = 0;
    for (var i = 0; i < n; i++) sy += pts[i][1];
    var span = widestSpanAt(pts, sy / n);
    return span ? [(span.x0 + span.x1) / 2, span.y] : null;
  }
  function labelAnchor(g, p) {
    if (!g) return null;
    var t = g.type, c = g.coordinates;
    if (t === 'Point' && c) return { x: p.tx(wrapLonNear(c[0], p.lonCenter)), y: p.ty(mercY(c[1])), kind: 'point' };
    if (t === 'MultiPoint' && c && c.length) {
      var mx = 0, my = 0, mn = 0;
      c.forEach(function (pt) { if (typeof pt[0] === 'number') { mx += p.tx(wrapLonNear(pt[0], p.lonCenter)); my += p.ty(mercY(pt[1])); mn++; } });
      return mn ? { x: mx / mn, y: my / mn, kind: 'point' } : null;
    }
    if (t === 'LineString' || t === 'MultiLineString') {
      var lines = t === 'LineString' ? [c] : c;
      var best = null;
      lines.forEach(function (l) { if (!best || l.length > best.length) best = l; });
      if (!best || !best.length) return null;
      var mid = best[Math.floor(best.length / 2)];
      return { x: p.tx(wrapLonNear(mid[0], p.lonCenter)), y: p.ty(mercY(mid[1])), kind: 'line', area: best.length };
    }
    if (t === 'Polygon' || t === 'MultiPolygon') {
      var rings = [];
      if (t === 'Polygon') rings = c;
      else c.forEach(function (poly) { poly.forEach(function (r) { rings.push(r); }); });
      var ring = null, ringArea = -1;
      rings.forEach(function (r) { var a = ringArea2(r); if (a > ringArea) { ringArea = a; ring = r; } });
      if (!ring || !ring.length) return null;
      var unwrapped = unwrapRingLons(ring, p.lonCenter);
      if (!unwrapped) return null;
      var projected = [];
      for (var i = 0; i < ring.length; i++) {
        var pt = ring[i];
        if (typeof pt[0] !== 'number' || !isFinite(unwrapped.lons[i])) continue;
        projected.push([p.tx(unwrapped.lons[i]), p.ty(mercY(pt[1]))]);
      }
      if (!projected.length) return null;
      var sy = 0;
      for (var k = 0; k < projected.length; k++) sy += projected[k][1];
      var span = widestSpanAt(projected, sy / projected.length);
      if (!span) return null;
      return {
        x: (span.x0 + span.x1) / 2, y: span.y, kind: 'area', area: ringArea,
        spanMin: span.x0, spanMax: span.x1
      };
    }
    return null;
  }
  function fontWeight(value) {
    if (typeof value === 'number' && isFinite(value)) {
      return String(Math.max(100, Math.min(900, Math.round(value))));
    }
    var s = String(value == null ? '' : value).trim().toLowerCase();
    return /^(normal|bold|bolder|lighter|[1-9]00)$/.test(s) ? s : '600';
  }
  // Un mapa importado puede no traer `_manaLabelStyle` o traerlo con tipos
  // raros. Se normaliza aquí para que activar «Etiquetas» nunca falle ni meta
  // valores inválidos en el SVG. `declared` distingue «sin estilo» (se usan
  // valores por defecto) de «estilo con enabled:false» (el editor no quiere
  // esa etiqueta y el PDF no debe pintarla).
  function labelStyle(raw) {
    var st = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : null;
    return {
      declared: !!st,
      enabled: st ? (st.enabled === true || st.enabled === 'true') : true,
      field: st && typeof st.field === 'string' ? st.field.trim() : '',
      fontSize: Number(st && st.fontSize),
      fontWeight: fontWeight(st && st.fontWeight),
      color: sanitizeColor(st && st.color, '#1e293b'),
      haloColor: sanitizeColor(st && st.haloColor, '#ffffff'),
      haloWidth: Number(st && st.haloWidth)
    };
  }
  function labelText(props, st, feature) {
    var field = st && st.field ? String(st.field).trim() : '';
    var v = null;
    // «name» es la etiqueta fuente: en un mapa en español se sustituye por
    // `_manaName`/`País`. Un campo de datos elegido por el usuario (población,
    // año…) se respeta tal cual.
    if (!field || /^(name|Name|NAME)$/.test(field)) v = featureName(props, feature);
    else {
      v = props[field];
      if (mapLang() === 'es' && !isLineFeature(feature) && /^(_manaName|Pa[ií]s)$/.test(field)) v = spanishToponym(v);
    }
    if (v == null || typeof v === 'object') v = props._manaName != null ? props._manaName : props.name;
    if (v == null || typeof v === 'object') return '';
    var text = normalizeName(v);
    if (mapLang() === 'es' && !isLineFeature(feature)) text = abbreviateToponym(text);
    return text;
  }
  function renderLabels(geo, p, rect, opts, reserved, outBoxes) {
    var max = opts.maxLabels == null ? 80 : Number(opts.maxLabels);
    if (!(max > 0)) return '';
    var cands = [];
    (geo.features || []).forEach(function (f, idx) {
      var pr = f.properties || {};
      if (pr._manaGroupHidden) return;
      var st = labelStyle(pr._manaLabelStyle);
      // Con estilos declarados manda `enabled`; sin estilo se rotula con los
      // valores por defecto (como el editor hace con los mapas importados).
      if (st.declared && !st.enabled) return;
      var name = labelText(pr, st, f);
      if (!name) return;
      var anchor = labelAnchor(f.geometry, p);
      if (!anchor) return;
      cands.push({
        name: name, anchor: anchor, style: st, order: idx,
        priority: (anchor.area || 0) + (anchor.kind === 'area' ? 1 : 0)
      });
    });
    cands.sort(function (a, b) {
      if (b.priority !== a.priority) return b.priority - a.priority;
      return a.order - b.order;
    });
    var placed = [], out = '', count = 0;
    var scale = Number(opts.labelScale) || 1;
    // Los marcadores ya pintados reservan su caja: una etiqueta nunca tapa un
    // icono o un punto.
    (reserved || []).forEach(function (box) {
      if (box.x0 + box.w >= rect.x && box.x0 <= rect.x + rect.w && box.y0 + box.h >= rect.y && box.y0 <= rect.y + rect.h) {
        placed.push(box);
      }
    });
    var unplaced = [];
    function attemptLabel(c, factor) {
      var st = c.style;
      // Tamaño en papel: la hoja A4 tiene 794 unidades = 210 mm, así que la
      // etiqueta típica (11 en el editor) debe salir a ~10 unidades ≈ 7,5 pt
      // para leerse en impreso. El factor anterior (0.68, mínimo 6.5 y hasta
      // 5.4 en la segunda pasada) la dejaba en 4–5.6 pt: ilegible y borrosa.
      var size = Math.max(factor < 1 ? 8 : 9, Math.min(17, (Number(st.fontSize) || 11) * 0.95 * scale * factor));
      var weight = st.fontWeight || '600';
      var weightNum = parseInt(weight, 10);
      if (!isNaN(weightNum) && weightNum < 600) weight = '600';
      else if (weight === 'normal') weight = '600';
      var color = opts.bw ? '#000000' : (st.color || '#1e293b');
      var halo = opts.bw ? '#ffffff' : (st.haloColor || '#ffffff');
      // Halo fino: con 2.4 unidades sobre letra de 7, el contorno se comía los
      // contraformas y la etiqueta se veía como una mancha difusa en papel.
      var haloW = Math.max(0.7, Math.min(2.2, (Number(st.haloWidth) || 3) * 0.5 * factor));
      var w = measureTextWidth(c.name, size, weight) + 0.6;
      var h = size * 1.18;
      var anchorAttr = c.anchor.kind === 'point' ? 'start' : 'middle';
      // Posiciones por orden de preferencia: el ancla, el otro lado del punto y,
      // en áreas, otras alturas del tramo interior del polígono.
      var xs = [c.anchor.x];
      if (c.anchor.kind === 'point') {
        xs = [c.anchor.x + 10, c.anchor.x - 10 - w];
      } else if (c.anchor.spanMax != null) {
        var lo = c.anchor.spanMin + w / 2 + 2;
        var hi = c.anchor.spanMax - w / 2 - 2;
        if (hi > lo + 1) {
          [0.5, 0.25, 0.75, 0].forEach(function (t) { xs.push(lo + (hi - lo) * t); });
        }
      }
      var yBase = c.anchor.y;
      var placedHere = false;
      for (var pi = 0; pi < xs.length && !placedHere; pi++) {
        var x = xs[pi], y = yBase;
        var x0 = anchorAttr === 'middle' ? x - w / 2 : x;
        var y0 = y - h / 2;
        if (x0 < rect.x + 4 || x0 + w > rect.x + rect.w - 4 || y0 < rect.y + 2 || y0 + h > rect.y + rect.h - 2) continue;
        var blocked = false;
        for (var i = 0; i < placed.length; i++) {
          var q = placed[i];
          // El marcador de la propia feature no bloquea su etiqueta.
          if (q.owner != null && q.owner === c.order) continue;
          if (x0 < q.x0 + q.w + 4 && x0 + w + 4 > q.x0 && y0 < q.y0 + q.h + 3 && y0 + h + 3 > q.y0) { blocked = true; break; }
        }
        if (blocked) continue;
        var placedBox = { x0: x0, y0: y0, w: w, h: h };
        placed.push(placedBox);
        if (outBoxes) outBoxes.push(placedBox);
        placedHere = true;
        count++;
        // Halo en dos copias: primero la silueta expandida (halo) y encima el
        // texto limpio. Un solo <text> con paint-order funciona en el navegador,
        // pero los conversores SVG→PDF ignoran ese orden y pintan el trazo
        // SOBRE el relleno: a tamaños pequeños la etiqueta quedaba una mancha
        // blanca ilegible. La copia con paint-order se conserva como marca:
        // las regresiones cuentan etiquetas por ella.
        var labelXY = '<text x="' + x.toFixed(1) + '" y="' + (y + size * 0.34).toFixed(1) + '" text-anchor="' + anchorAttr +
          '" font-family="' + FONT + '" font-size="' + size.toFixed(1) + '" font-weight="' + esc(weight) + '" ';
        out += labelXY + 'fill="' + esc(halo) + '" stroke="' + esc(halo) + '" stroke-width="' + haloW.toFixed(1) +
          '" paint-order="stroke" stroke-linejoin="round">' + esc(c.name) + '</text>';
        out += labelXY + 'fill="' + esc(color) + '">' + esc(c.name) + '</text>';
      }
      return placedHere;
    }
    cands.forEach(function (c) {
      if (count >= max) { unplaced.push(c); return; }
      if (!attemptLabel(c, 1)) unplaced.push(c);
    });
    // Segunda pasada SOLO en «Todas» (sin tope): el usuario que elige «Todas»
    // espera ver más etiquetas, pero en un mapa mundial el anti-solape satura
    // a la misma cifra que en Automática (medido: 64 en ambas) y el modo
    // parecía roto. Se reintentan las que no cupieron con letra menor, que
    // en vector sigue nítida al ampliar el PDF.
    if (max >= 200) {
      unplaced.forEach(function (c) {
        if (count >= max) return;
        attemptLabel(c, 0.82);
      });
    }
    debugPatch({ labelCandidates: cands.length, labelsPlaced: count, labelMax: max });
    return out;
  }

  // ── Datos: lectura, leyenda, tabla, KPIs ──
  function parseNum(raw) {
    if (typeof raw === 'number') return isFinite(raw) ? raw : NaN;
    if (typeof window._manaParsePropNumber === 'function') {
      try { var n = window._manaParsePropNumber(raw); if (isFinite(n)) return n; } catch (e) {}
    }
    var s = String(raw == null ? '' : raw).replace(/[^\d.,\-]/g, '');
    if (!s || s === '-' || s === '.' || s === ',') return NaN;
    if (s.indexOf(',') !== -1) return parseFloat(s.replace(/\./g, '').replace(',', '.'));
    if (/^\d{1,3}(\.\d{3})+$/.test(s) && !/\.\d{1,2}$/.test(s)) return parseFloat(s.replace(/\./g, ''));
    return parseFloat(s);
  }
  function isNumericProp(v) {
    if (typeof v === 'number') return isFinite(v);
    if (typeof v !== 'string') return false;
    var s = v.trim();
    if (!s || s.length >= 40 || s.charAt(0) === '#') return false;
    if (!/\d/.test(s)) return false;
    return /^[-+]?[\d.,\s%$€£m²³]+$/i.test(s);
  }
  function detectValueKey(geo, feats) {
    var skip = /^(_|name$|nombre$|description$|descripci|fuente$|source$|pa[ií]s|country|continente|continent|tipo$|type$|c[oó]digo|code$|iso|id$|color|colour|hex|marker|opacity|width|weight|font|size|a[nñ]o de datos|year$|fecha$|date$)/i;
    var counts = {};
    feats.forEach(function (f) {
      var p = f.properties || {};
      Object.keys(p).forEach(function (k) {
        if (skip.test(k)) return;
        if (isNumericProp(p[k])) counts[k] = (counts[k] || 0) + 1;
      });
    });
    var best = null, bestN = 0;
    Object.keys(counts).forEach(function (k) {
      if (counts[k] > bestN) { best = k; bestN = counts[k]; }
    });
    return (bestN >= Math.max(3, feats.length * 0.4)) ? best : null;
  }
  function inferFormat(key) {
    var k = String(key || '').toLowerCase();
    if (/usd|d[oó]lar|pib|gdp|renta|salario|ingreso|precio|coste|valor/.test(k)) return 'usd';
    if (/altitud|altura|elevaci|profundidad|distancia|km/.test(k)) return 'meters';
    if (/%|porcentaje|percent|tasa|ratio|[ií]ndice|idh/.test(k)) return 'percent';
    if (/a[nñ]o|year|anyo/.test(k)) return 'year';
    return 'number';
  }
  function prettyGroup(f) {
    var p = (f && f.properties) || {};
    var name = p._manaGroupName || p.group || '';
    return (typeof name === 'string' || typeof name === 'number') ? String(name).trim() : '';
  }

  function buildLegend(geo, feats, override) {
    var li = override || window.MANA_LOADED_LEGEND;
    if (li && (li.format === 'category' || li.format === 'text') && li.legend && Array.isArray(li.legend.steps) && li.legend.steps.length) {
      return {
        kind: 'cat',
        title: li.legend.title || li.title || li.key || tr('Leyenda', 'Legend'),
        steps: li.legend.steps.map(function (s) {
          return { label: (s && (s.label || s.v)) || '', color: sanitizeColor(s && (s.c || s.color), ACC) };
        }).filter(function (s) { return !!s.label; })
      };
    }
    var key = (li && li.key) || detectValueKey(geo, feats);
    if (key) {
      var colors = {}, min = Infinity, max = -Infinity, has = 0;
      feats.forEach(function (f) {
        var v = parseNum((f.properties || {})[key]);
        if (!isFinite(v) || v === 0) return;
        var c = featureColor(f);
        if (!c) return;
        if (!colors[c]) colors[c] = { sum: 0, n: 0 };
        colors[c].sum += v; colors[c].n++;
        if (v < min) min = v;
        if (v > max) max = v;
        has++;
      });
      var steps = Object.keys(colors).map(function (c) {
        return { color: c, value: colors[c].sum / colors[c].n };
      }).sort(function (a, b) { return a.value - b.value; });
      if (steps.length >= 2 && has >= 3) {
        return {
          kind: 'ramp',
          key: key,
          title: (li && li.title) || niceKey(key),
          format: (li && li.format) || inferFormat(key),
          steps: steps,
          min: min,
          max: max
        };
      }
    }
    // Categórica: agrupa por capa y, si no hay, por color.
    var groups = {};
    feats.forEach(function (f) {
      var name = prettyGroup(f) || featureColor(f);
      if (!name) return;
      if (!groups[name]) groups[name] = { label: name, color: featureColor(f), n: 0 };
      groups[name].n++;
    });
    var gsteps = Object.keys(groups).map(function (k) { return groups[k]; }).sort(function (a, b) { return b.n - a.n; }).slice(0, 8);
    if (gsteps.length) return { kind: 'cat', title: tr('Elementos del mapa', 'Map items'), steps: gsteps };
    return { kind: 'none', title: '', steps: [] };
  }

  function displayName(f) {
    var name = featureName((f && f.properties) || {}, f);
    if (!name) return '';
    if (mapLang() === 'es' && !isLineFeature(f)) name = abbreviateToponym(name);
    return name;
  }

  function buildRows(geo, legend, feats) {
    var rows = [];
    if (legend.kind === 'ramp') {
      feats.forEach(function (f) {
        var p = f.properties || {};
        var v = parseNum(p[legend.key]);
        if (!isFinite(v)) return;
        rows.push({ name: displayName(f) || tr('Elemento', 'Item'), value: v, color: featureColor(f) });
      });
      rows.sort(function (a, b) { return b.value - a.value; });
      return rows.slice(0, 6).map(function (r) {
        return { name: r.name, color: r.color, value: formatVal(r.value, legend.format) };
      });
    }
    var groups = {};
    feats.forEach(function (f) {
      var name = prettyGroup(f) || tr('Elementos', 'Items');
      if (!groups[name]) groups[name] = { name: name, color: featureColor(f), n: 0 };
      groups[name].n++;
    });
    return Object.keys(groups).map(function (k) { return groups[k]; }).sort(function (a, b) { return b.n - a.n; })
      .slice(0, 6).map(function (g) { return { name: g.name, color: g.color, value: num(g.n, 0) }; });
  }

  function buildStats(geo, legend, feats) {
    var points = 0, lines = 0, polygons = 0, groups = {};
    feats.forEach(function (f) {
      var g = f.geometry;
      if (g && (g.type === 'Point' || g.type === 'MultiPoint')) points++;
      else if (g && (g.type === 'LineString' || g.type === 'MultiLineString')) lines++;
      else if (g && (g.type === 'Polygon' || g.type === 'MultiPolygon')) polygons++;
      var gn = prettyGroup(f);
      if (gn) groups[gn] = true;
    });
    var st = {
      count: feats.length,
      groups: Object.keys(groups).length,
      points: points, lines: lines, polygons: polygons,
      numeric: false
    };
    if (legend.kind === 'ramp') {
      var vals = [];
      feats.forEach(function (f) {
        var v = parseNum((f.properties || {})[legend.key]);
        if (isFinite(v) && v !== 0) vals.push({ v: v, name: displayName(f) });
      });
      if (vals.length) {
        vals.sort(function (a, b) { return b.v - a.v; });
        st.numeric = true;
        st.max = vals[0].v; st.maxName = vals[0].name;
        st.min = vals[vals.length - 1].v; st.minName = vals[vals.length - 1].name;
        var sum = 0;
        vals.forEach(function (o) { sum += o.v; });
        st.avg = sum / vals.length;
      }
    }
    return st;
  }

  function extractSource(feats) {
    var found = {};
    feats.forEach(function (f) {
      var p = f.properties || {};
      Object.keys(p).forEach(function (k) {
        if (!/^(fuente|source|datasource|data_source|data source)$/i.test(k)) return;
        var v = p[k];
        if (typeof v === 'string' && v.trim()) found[v.trim()] = true;
      });
    });
    var list = Object.keys(found);
    return list.slice(0, 2).join(' · ').slice(0, 180);
  }
  function extractDate(feats) {
    for (var i = 0; i < feats.length; i++) {
      var p = feats[i].properties || {};
      var keys = Object.keys(p);
      for (var j = 0; j < keys.length; j++) {
        if (!/^(a[nñ]o de datos|year|anyo|data date|datadate|fecha)$/i.test(keys[j])) continue;
        var v = p[keys[j]];
        if ((typeof v === 'string' && v.trim()) || typeof v === 'number') return String(v).trim();
      }
    }
    return String(new Date().getFullYear());
  }
  // La descripción del PDF solo se hereda cuando el mapa trae una única
  // descripción global (o el documento público la declara). Las descripciones
  // por feature de los popups no se concatenan: llenarían la hoja de texto
  // ajeno al pie del mapa.
  function extractDescription(feats) {
    var found = {};
    feats.forEach(function (f) {
      var p = f.properties || {};
      Object.keys(p).forEach(function (k) {
        if (!/^(description|descripci[oó]n|descripcion|_manadescription|resumen|summary)$/i.test(k)) return;
        var v = p[k];
        if (typeof v === 'string' && v.trim()) found[v.trim()] = true;
      });
    });
    var list = Object.keys(found);
    return list.length === 1 ? list[0].slice(0, 280) : '';
  }

  // ── Metadatos editables del PDF ──
  // Los campos del modal sobrescriben solo la composición del PDF: el nombre
  // del proyecto y las propiedades del GeoJSON no se tocan. Un valor `null`
  // significa «heredar del mapa»; las cadenas vacías permiten ocultar un
  // subtítulo, una descripción o una fuente sin editar el mapa.
  var META_FIELDS = ['title', 'subtitle', 'description', 'source', 'year', 'author'];
  var META_LIMITS = { title: 120, subtitle: 180, description: 320, source: 180, year: 20, author: 80 };
  var META_INPUTS = [
    ['title', '#pdfx-meta-title'],
    ['subtitle', '#pdfx-meta-subtitle'],
    ['description', '#pdfx-meta-description'],
    ['source', '#pdfx-meta-source'],
    ['year', '#pdfx-meta-year'],
    ['author', '#pdfx-meta-author']
  ];
  function defaultMeta() {
    return { title: null, subtitle: null, description: null, source: null, year: null, author: null };
  }
  function metaRaw(key) {
    var m = state && state.meta;
    if (!m || typeof m !== 'object') return null;
    var v = m[key];
    return (typeof v === 'string') ? v : null;
  }
  function autoSubtitleFor(ctx, date) {
    if (!ctx || !ctx.legend) return '';
    if (ctx.legend.kind === 'ramp') return ctx.legend.title + ' · ' + num(ctx.stats.count, 0) + ' ' + tr('elementos', 'items');
    return num(ctx.stats.count, 0) + ' ' + tr('elementos', 'items') + ' · ' + formatDateLabel(date);
  }
  function applyMetaOverrides(ctx) {
    if (!ctx) return ctx;
    var defaults = ctx.metaDefaults || {};
    var titleRaw = metaRaw('title');
    var title = titleRaw != null ? titleRaw.trim() : '';
    ctx.title = title || defaults.title || tr('Mapa sin título', 'Untitled map');
    var sourceRaw = metaRaw('source');
    ctx.source = sourceRaw != null ? sourceRaw.trim() : (defaults.source || '');
    var descRaw = metaRaw('description');
    ctx.description = descRaw != null ? descRaw.trim() : (defaults.description || '');
    var yearRaw = metaRaw('year');
    var year = yearRaw != null ? yearRaw.trim() : '';
    ctx.date = year || defaults.year || String(new Date().getFullYear());
    var subRaw = metaRaw('subtitle');
    ctx.subtitle = subRaw != null ? subRaw.trim() : autoSubtitleFor(ctx, ctx.date);
    var authRaw = metaRaw('author');
    var author = authRaw != null ? authRaw.trim() : '';
    ctx.author = author || defaults.author || 'Maña Maps';
    ctx.authorCredit = (author && author !== (defaults.author || 'Maña Maps')) ? author : '';
    return ctx;
  }
  function metaValue(ctx, key) {
    if (!ctx) return '';
    if (key === 'title') return ctx.title || '';
    if (key === 'subtitle') return ctx.subtitle || '';
    if (key === 'description') return ctx.description || '';
    if (key === 'source') return ctx.source || '';
    if (key === 'year') return formatDateLabel(ctx.date) || '';
    if (key === 'author') return ctx.author || '';
    return '';
  }

  function buildContext(viewBounds, groupName) {
    var pub = state.publicCtx;
    var raw = (pub && pub.geo) ? pub.geo : ((typeof getEnrichedGeoJSON === 'function') ? getEnrichedGeoJSON() : null);
    var clean = sanitizeGeo(raw);
    var geo = clean.geo;
    var allFeats = geo.features;
    var frameActive = validBounds(viewBounds);
    // Cuando el área es una capa, el mapa, la leyenda, la tabla y las KPIs
    // usan solo sus features. Antes se filtraba únicamente por el rectángulo
    // de la capa y las capas vecinas que cabían dentro se colaban.
    var layerFeats = groupName
      ? allFeats.filter(function (f) { return groupNameOf(f) === groupName; })
      : allFeats;
    // Regla única (ver `featuresInFrame`): si la caja de la feature toca el
    // marco, cuenta entera aunque parte quede fuera del recorte.
    var feats = featuresInFrame(layerFeats, viewBounds);
    var crossing = crossingCount(feats, viewBounds);
    var contentForMeta = feats.length ? feats : layerFeats;
    var mapGeo = { type: 'FeatureCollection', features: layerFeats };
    var legend = buildLegend(mapGeo, feats, pub && pub.legend);
    var title = (pub && pub.title) || ((typeof getProjectName === 'function') ? getProjectName() : tr('Mapa sin título', 'Untitled map'));
    if (!title || !String(title).trim()) title = tr('Mapa sin título', 'Untitled map');
    var stats = buildStats(mapGeo, legend, feats);
    var rows = buildRows(mapGeo, legend, feats);
    // En modo público la fuente y la fecha viven en el documento de Firestore,
    // no en las propiedades de cada feature: se aceptan tal cual las del doc.
    var source = (pub && pub.source) ? String(pub.source).slice(0, 180) : extractSource(contentForMeta);
    var description = (pub && pub.description) ? String(pub.description).slice(0, 280) : extractDescription(contentForMeta);
    var date = (pub && pub.date) ? String(pub.date) : extractDate(contentForMeta);
    var subtitle = legend.kind === 'ramp'
      ? legend.title + ' · ' + num(stats.count, 0) + ' ' + tr('elementos', 'items')
      : num(stats.count, 0) + ' ' + tr('elementos', 'items') + ' · ' + formatDateLabel(date);
    var visibleGeo = mapGeo;
    var b = validBounds(viewBounds) ? viewBounds : fitBounds(bounds(visibleGeo));
    var world = !!(b && (b.maxX - b.minX) > 300);
    var labelsEnabled = feats.some(function (f) {
      var st = (f.properties || {})._manaLabelStyle;
      return !!(st && typeof st === 'object' && st.enabled);
    });
    // Nota de método solo cuando hay elementos a medias: así el lector del PDF
    // puede explicar por qué los totales incluyen algo que no se ve completo.
    var criterionNote = crossing > 0
      ? tr('Totales: los elementos que tocan el encuadre cuentan enteros.',
           'Totals: items touching the frame are counted in full.')
      : '';
    var ctx = {
      geo: visibleGeo, feats: feats, allFeats: allFeats, title: title, subtitle: subtitle,
      legend: legend, stats: stats, rows: rows, issues: clean.issues,
      source: source, description: description, date: date, author: 'Maña Maps', authorCredit: '',
      world: world, labelsEnabled: labelsEnabled,
      viewBounds: validBounds(viewBounds) ? viewBounds : null,
      frameActive: frameActive, crossing: crossing, criterionNote: criterionNote,
      metaDefaults: {
        title: title, subtitle: subtitle, description: description,
        source: source, year: date, author: 'Maña Maps'
      }
    };
    return applyMetaOverrides(ctx);
  }

  // ── Primitivas SVG ──
  function svgPage(w, h, body, bg) {
    return '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '">' +
      '<rect width="' + w + '" height="' + h + '" fill="' + (bg || PAPER) + '"/>' + body + '</svg>';
  }
  function txt(x, y, s, size, weight, fill, anchor, extra, family) {
    // Sin `letter-spacing`: al convertir el SVG a PDF, algunos lectores
    // (Quartz/macOS) desplazan los signos diacríticos al primer carácter con
    // tracking («Índice» perdía su acento y la «Í» de los kickers aparecía
    // recortada). El tracking es solo decorativo; la anchura ya se mide sin él.
    var cleanExtra = String(extra || '').replace(/\sletter-spacing="[^"]*"/g, '');
    return '<text x="' + x + '" y="' + y + '" font-family="' + (family || FONT) + '" font-size="' + size +
      '" font-weight="' + (weight || 400) + '" fill="' + (fill || INK) + '"' +
      (anchor ? ' text-anchor="' + anchor + '"' : '') + cleanExtra + '>' + esc(s) + '</text>';
  }
  function brand(x, y, height, opts) {
    opts = opts || {};
    var scale = height / 40;
    var inv = !!opts.inverted;
    return '<g transform="translate(' + x + ' ' + y + ') scale(' + scale.toFixed(5) + ')">' +
      '<g transform="translate(2 2) scale(0.18)">' +
        '<path fill="' + (inv ? '#ffffff' : '#30363B') + '" stroke="' + (inv ? '#ffffff' : 'rgba(1,1,1,0.5)') + '" stroke-width="1" transform="translate(100 100)" d="' + ICON + '"/>' +
      '</g>' +
      '<g transform="translate(13.302 24.5) scale(1 -1)">' +
        '<path fill="' + (inv ? '#000000' : '#fff') + '" d="' + MG1S + '"/>' +
        '<path fill="' + (inv ? '#000000' : '#fff') + '" transform="translate(11.206 -0.293)" d="' + MG2S + '"/>' +
      '</g>' +
      '<text x="48" y="26" font-family="\'DM Sans\',Tahoma,Verdana,sans-serif" font-weight="800" font-size="18" fill="' +
        (inv ? '#ffffff' : (opts.text || '#111214')) + '">Maña<tspan font-size="11" font-weight="600" fill="' +
        (inv ? '#ffffff' : (opts.subtext || '#5f6670')) + '" dx="3" dy="-7.4">Maps</tspan></text>' +
      '</g>';
  }
  // Crédito de pie: fuente + autor solo cuando el usuario fija un autor
  // distinto de la marca; sin auto, la salida es idéntica a la histórica.
  function creditText(ctx, max) {
    var src = (ctx && ctx.source) || '';
    var auth = (ctx && ctx.authorCredit) || '';
    var text = (src && auth) ? (src + ' · ' + auth) : (src || auth || 'maña.com');
    return truncate(text, max);
  }
  // La atribución (fuente/crédito + dominio de marca) es opcional: las
  // plantillas la omiten por completo cuando el usuario desactiva «Atribución».
  function creditShown(o) {
    return !o || o.includeCredit !== false;
  }
  function descriptionLines(ctx, maxWidth, maxLines, size) {
    var text = ctx && ctx.description ? String(ctx.description).trim() : '';
    if (!text) return [];
    return wrapLines(text, maxWidth, size || 10.5, maxLines || 3, 500);
  }
  // ── Código QR (modo byte, corrección L) ──
  // Implementación mínima de ISO/IEC 18004 para el enlace al mapa vivo, sin
  // dependencias externas: los módulos se dibujan como un único path SVG y
  // viajan vectoriales al PDF.
  var QR_ECC_PER_BLOCK = [-1,7,10,15,20,26,18,20,24,30,18,20,24,26,30,22,24,28,30,28,28,28,28,30,30,26,28,30,30,30,30,30,30,30,30,30,30,30,30,30,30];
  var QR_NUM_BLOCKS = [-1,1,1,1,1,1,2,2,2,2,4,4,4,4,4,6,6,6,6,7,8,8,9,9,10,12,12,12,13,14,15,16,17,18,19,19,20,21,22,24,25];
  function qrUtf8(str) {
    str = String(str == null ? '' : str);
    if (typeof TextEncoder === 'function') {
      try {
        var arr = new TextEncoder().encode(str), out = [];
        for (var i = 0; i < arr.length; i++) out.push(arr[i]);
        return out;
      } catch (e) { /* cae al encoder de URI */ }
    }
    var enc = encodeURI(str), res = [];
    for (var j = 0; j < enc.length; j++) {
      if (enc.charAt(j) !== '%') res.push(enc.charCodeAt(j));
      else { res.push(parseInt(enc.substring(j + 1, j + 3), 16)); j += 2; }
    }
    return res;
  }
  function qrRawModules(ver) {
    var result = (16 * ver + 128) * ver + 64;
    if (ver >= 2) {
      var numAlign = Math.floor(ver / 7) + 2;
      result -= (25 * numAlign - 10) * numAlign - 55;
      if (ver >= 7) result -= 36;
    }
    return result;
  }
  function qrDataCodewords(ver) {
    return Math.floor(qrRawModules(ver) / 8) - QR_ECC_PER_BLOCK[ver] * QR_NUM_BLOCKS[ver];
  }
  function qrRsMultiply(x, y) {
    var z = 0;
    for (var i = 7; i >= 0; i--) {
      z = (z << 1) ^ ((z >>> 7) * 0x11D);
      z ^= ((y >>> i) & 1) * x;
    }
    return z;
  }
  function qrRsDivisor(degree) {
    var result = [];
    for (var i = 0; i < degree - 1; i++) result.push(0);
    result.push(1);
    var root = 1;
    for (var j = 0; j < degree; j++) {
      for (var k = 0; k < result.length; k++) {
        result[k] = qrRsMultiply(result[k], root);
        if (k + 1 < result.length) result[k] ^= result[k + 1];
      }
      root = qrRsMultiply(root, 0x02);
    }
    return result;
  }
  function qrRsRemainder(data, divisor) {
    var result = divisor.map(function () { return 0; });
    for (var i = 0; i < data.length; i++) {
      var factor = data[i] ^ result.shift();
      result.push(0);
      for (var j = 0; j < divisor.length; j++) result[j] ^= qrRsMultiply(divisor[j], factor);
    }
    return result;
  }
  function qrAppendBits(val, len, bb) {
    for (var i = len - 1; i >= 0; i--) bb.push((val >>> i) & 1);
  }
  function qrAddEccInterleave(version, data) {
    var numBlocks = QR_NUM_BLOCKS[version];
    var eccLen = QR_ECC_PER_BLOCK[version];
    var raw = Math.floor(qrRawModules(version) / 8);
    var numShortBlocks = numBlocks - raw % numBlocks;
    var shortBlockLen = Math.floor(raw / numBlocks);
    var div = qrRsDivisor(eccLen), blocks = [];
    for (var i = 0, k = 0; i < numBlocks; i++) {
      var dat = data.slice(k, k + shortBlockLen - eccLen + (i < numShortBlocks ? 0 : 1));
      k += dat.length;
      var ecc = qrRsRemainder(dat, div);
      if (i < numShortBlocks) dat.push(0);
      blocks.push(dat.concat(ecc));
    }
    var result = [];
    for (var j = 0; j < blocks[0].length; j++) {
      for (var b = 0; b < blocks.length; b++) {
        if (j !== shortBlockLen - eccLen || b >= numShortBlocks) result.push(blocks[b][j]);
      }
    }
    return result;
  }
  function qrEncode(text) {
    var data = qrUtf8(text);
    var version = 0;
    for (var v = 1; v <= 40; v++) {
      var ccBits = v <= 9 ? 8 : 16;
      if (data.length >= (1 << ccBits)) continue;
      if (4 + ccBits + data.length * 8 <= qrDataCodewords(v) * 8) { version = v; break; }
    }
    if (!version) return null;
    var cap = qrDataCodewords(version) * 8;
    var bb = [];
    qrAppendBits(0x4, 4, bb);
    qrAppendBits(data.length, version <= 9 ? 8 : 16, bb);
    data.forEach(function (b) { qrAppendBits(b, 8, bb); });
    qrAppendBits(0, Math.min(4, cap - bb.length), bb);
    qrAppendBits(0, (8 - bb.length % 8) % 8, bb);
    for (var pad = 0xEC; bb.length < cap; pad ^= 0xEC ^ 0x11) qrAppendBits(pad, 8, bb);
    var dataCodewords = [];
    while (dataCodewords.length * 8 < bb.length) dataCodewords.push(0);
    for (var i = 0; i < bb.length; i++) dataCodewords[i >>> 3] |= bb[i] << (7 - (i & 7));
    var all = qrAddEccInterleave(version, dataCodewords);
    var size = version * 4 + 17;
    var modules = [], isFn = [];
    for (var r = 0; r < size; r++) {
      var row = [], frow = [];
      for (var c = 0; c < size; c++) { row.push(false); frow.push(false); }
      modules.push(row); isFn.push(frow);
    }
    function setFn(x, y, dark) {
      if (x < 0 || y < 0 || x >= size || y >= size) return;
      modules[y][x] = !!dark; isFn[y][x] = true;
    }
    for (var t = 0; t < size; t++) { setFn(6, t, t % 2 === 0); setFn(t, 6, t % 2 === 0); }
    function finder(cx, cy) {
      for (var dy = -4; dy <= 4; dy++) {
        for (var dx = -4; dx <= 4; dx++) {
          var dist = Math.max(Math.abs(dx), Math.abs(dy));
          setFn(cx + dx, cy + dy, dist !== 2 && dist !== 4);
        }
      }
    }
    finder(3, 3); finder(size - 4, 3); finder(3, size - 4);
    if (version > 1) {
      var numAlign = Math.floor(version / 7) + 2;
      var step = Math.floor((version * 8 + numAlign * 3 + 5) / (numAlign * 4 - 4)) * 2;
      var pos = [6];
      for (var pp = size - 7; pos.length < numAlign; pp -= step) pos.splice(1, 0, pp);
      for (var ai = 0; ai < pos.length; ai++) {
        for (var aj = 0; aj < pos.length; aj++) {
          if ((ai === 0 && aj === 0) || (ai === 0 && aj === pos.length - 1) || (ai === pos.length - 1 && aj === 0)) continue;
          var ax = pos[ai], ay = pos[aj];
          for (var ady = -2; ady <= 2; ady++) {
            for (var adx = -2; adx <= 2; adx++) setFn(ax + adx, ay + ady, Math.max(Math.abs(adx), Math.abs(ady)) !== 1);
          }
        }
      }
    }
    function putFormat(mask) {
      var dataBits = (1 << 3) | mask; // nivel L (formatBits 1)
      var rem = dataBits;
      for (var k = 0; k < 10; k++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
      var bits = (dataBits << 10 | rem) ^ 0x5412;
      function bit(x, idx) { return ((x >>> idx) & 1) !== 0; }
      for (var b = 0; b <= 5; b++) setFn(8, b, bit(bits, b));
      setFn(8, 7, bit(bits, 6)); setFn(8, 8, bit(bits, 7)); setFn(7, 8, bit(bits, 8));
      for (var d = 9; d < 15; d++) setFn(14 - d, 8, bit(bits, d));
      for (var e = 0; e < 8; e++) setFn(size - 1 - e, 8, bit(bits, e));
      for (var f = 8; f < 15; f++) setFn(8, size - 15 + f, bit(bits, f));
      setFn(8, size - 8, true);
    }
    putFormat(0);
    if (version >= 7) {
      var remV = version;
      for (var vv = 0; vv < 12; vv++) remV = (remV << 1) ^ ((remV >>> 11) * 0x1F25);
      var bitsV = version << 12 | remV;
      for (var vi = 0; vi < 18; vi++) {
        var color = ((bitsV >>> vi) & 1) !== 0;
        var a = size - 11 + (vi % 3), bcol = Math.floor(vi / 3);
        setFn(a, bcol, color); setFn(bcol, a, color);
      }
    }
    var bitIndex = 0;
    for (var right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (var vert = 0; vert < size; vert++) {
        for (var j = 0; j < 2; j++) {
          var x = right - j;
          var upward = ((right + 1) & 2) === 0;
          var y = upward ? size - 1 - vert : vert;
          if (!isFn[y][x] && bitIndex < all.length * 8) {
            modules[y][x] = ((all[bitIndex >>> 3] >>> (7 - (bitIndex & 7))) & 1) !== 0;
            bitIndex++;
          }
        }
      }
    }
    // Máscara 0 fija: cualquier máscara válida de la norma es decodificable.
    for (var my = 0; my < size; my++) {
      for (var mx = 0; mx < size; mx++) {
        if (!isFn[my][mx] && ((mx + my) % 2 === 0)) modules[my][mx] = !modules[my][mx];
      }
    }
    putFormat(0);
    return { size: size, modules: modules };
  }
  function qrCodeSvg(text, x, y, size) {
    var qr = null;
    try { qr = qrEncode(text); } catch (e) { qr = null; }
    if (!qr) return '';
    var quiet = 4, total = qr.size + quiet * 2, cell = size / total;
    var d = '';
    for (var r = 0; r < qr.size; r++) {
      var c = 0;
      while (c < qr.size) {
        if (!qr.modules[r][c]) { c++; continue; }
        var start = c;
        while (c < qr.size && qr.modules[r][c]) c++;
        var px = x + (start + quiet) * cell;
        var py = y + (r + quiet) * cell;
        var run = (c - start) * cell;
        d += 'M' + px.toFixed(2) + ' ' + py.toFixed(2) + 'h' + run.toFixed(2) +
          'v' + cell.toFixed(2) + 'h-' + run.toFixed(2) + 'z';
      }
    }
    return '<g class="pdfx-qr">' +
      '<title>' + esc(tr('Escanea para abrir el mapa en vivo: ', 'Scan to open the live map: ') + text) + '</title>' +
      '<rect x="' + x.toFixed(2) + '" y="' + y.toFixed(2) + '" width="' + size.toFixed(2) + '" height="' + size.toFixed(2) +
      '" rx="2" fill="#ffffff" stroke="' + LINE + '" stroke-width="0.8"/>' +
      '<path d="' + d + '" fill="' + INK + '"/></g>';
  }
  function qrTargetUrl() {
    var pub = state.publicCtx;
    if (pub && (pub.slug || pub.id)) return 'https://maña.com/gallery/?slug=' + encodeURIComponent(pub.slug || pub.id);
    try {
      var loc = window.location;
      if (!loc || !loc.href) return 'https://maña.com';
      var u = new URL(loc.href);
      var slug = u.searchParams.get('slug') || u.searchParams.get('gallery');
      if (slug) return 'https://maña.com/gallery/?slug=' + encodeURIComponent(slug);
      if (u.origin && u.origin !== 'null' && u.protocol.indexOf('http') === 0) return u.href.split('#')[0];
    } catch (e) { /* fuera del navegador */ }
    return 'https://maña.com';
  }
  function scaleBarData(p, rect, opts) {
    if (!p || !rect || !(p.s > 0) || !isFinite(p.s)) return null;
    opts = opts || {};
    var yMid = rect.y + rect.h / 2;
    var mCenter = p.maxY - (yMid - p.oy) / p.s;
    var latC = Math.atan(Math.sinh(mCenter / DEG)) * DEG;
    latC = Math.max(-85, Math.min(85, latC));
    var kmPerPx = 111.32 * Math.cos(latC * Math.PI / 180) / p.s;
    if (!(kmPerPx > 0)) return null;
    var targetM = kmPerPx * 1000 * 96;
    if (!(targetM > 0)) return null;
    var base = Math.pow(10, Math.floor(Math.log(targetM) / Math.LN10));
    var cands = [1, 2, 5, 10], nice = cands[0] * base;
    for (var i = 0; i < cands.length; i++) {
      if (cands[i] * base <= targetM) nice = cands[i] * base;
    }
    var width = nice / (kmPerPx * 1000);
    if (!(width > 4) || width > rect.w * 0.45) return null;
    var boxW = Math.max(54, width + 24), boxH = 30;
    var x = rect.x + 12;
    var y = rect.y + rect.h - (Number(opts.scaleBottomOffset) || 12) - boxH;
    if (y < rect.y + 2) y = rect.y + 2;
    var label = nice >= 1000
      ? num(nice / 1000, nice >= 10000 ? 0 : 1) + ' km'
      : (nice < 1 ? num(nice, 1) : num(nice, 0)) + ' m';
    var svg = '<g class="pdfx-scale">' +
      '<rect x="' + x.toFixed(2) + '" y="' + y.toFixed(2) + '" width="' + boxW.toFixed(2) + '" height="' + boxH +
      '" rx="6" fill="#ffffff" fill-opacity="0.82" stroke="' + LINE + '" stroke-width="0.7"/>' +
      txt(x + 12, y + 11, label, 8, 600, MUTED) +
      '<line x1="' + (x + 12) + '" y1="' + (y + 19) + '" x2="' + (x + 12 + width).toFixed(2) + '" y2="' + (y + 19) + '" stroke="' + INK + '" stroke-width="1.3"/>' +
      '<line x1="' + (x + 12) + '" y1="' + (y + 16) + '" x2="' + (x + 12) + '" y2="' + (y + 22) + '" stroke="' + INK + '" stroke-width="1.3"/>' +
      '<line x1="' + (x + 12 + width).toFixed(2) + '" y1="' + (y + 16) + '" x2="' + (x + 12 + width).toFixed(2) + '" y2="' + (y + 22) + '" stroke="' + INK + '" stroke-width="1.3"/>' +
      '</g>';
    return { svg: svg, box: { x0: x, y0: y, w: boxW, h: boxH } };
  }
  function drawLegend(x, y, w, legend, opts) {
    opts = opts || {};
    var bw = !!opts.bw;
    var s = '', cy = y;
    if (!legend || legend.kind === 'none') return { svg: '', height: 0 };
    s += txt(x, cy + 9, String(legend.title || '').toUpperCase(), 9.5, 700, '#5f6670', null, ' letter-spacing="1.2"');
    cy += 21;
    if (legend.kind === 'ramp') {
      var gid = 'pdfx-grad-' + (opts.id || 'x');
      s += '<defs><linearGradient id="' + gid + '" x1="0" y1="0" x2="1" y2="0">';
      legend.steps.forEach(function (st, i) {
        var off = legend.steps.length > 1 ? (i / (legend.steps.length - 1)) : 0;
        var stopColor = bw ? bwFeatureColor(st.color) : st.color;
        s += '<stop offset="' + off.toFixed(3) + '" stop-color="' + stopColor + '"/>';
      });
      s += '</linearGradient></defs>';
      s += '<rect x="' + x + '" y="' + cy + '" width="' + w + '" height="8" rx="2" fill="url(#' + gid + ')"/>';
      cy += 15;
      s += txt(x, cy + 8, formatVal(legend.min, legend.format), 8.5, 600, FAINT, null, null, MONO);
      s += txt(x + w, cy + 8, formatVal(legend.max, legend.format), 8.5, 600, FAINT, 'end', null, MONO);
      cy += 18;
    } else {
      legend.steps.slice(0, opts.max || 6).forEach(function (st) {
        var fill = bw ? bwFeatureColor(st.color) : st.color;
        s += '<rect x="' + x + '" y="' + (cy - 8) + '" width="9" height="9" rx="2" fill="' + fill + '"/>';
        s += txt(x + 15, cy, truncate(st.label, opts.maxChars || 28), 9.5, 600, MUTED);
        cy += 16;
      });
      if (legend.steps.length > (opts.max || 6)) {
        s += txt(x + 15, cy, '+' + num(legend.steps.length - (opts.max || 6), 0) + ' ' + tr('más', 'more'), 9, 600, FAINT);
        cy += 14;
      }
    }
    return { svg: s, height: cy - y };
  }
  function drawLegendSwatches(x, y, w, legend, cols, opts) {
    opts = opts || {};
    var bw = !!opts.bw;
    if (!legend || legend.kind === 'none') return { svg: '', height: 0 };
    var s = '', cy = y;
    s += txt(x, cy + 9, String(legend.title || '').toUpperCase(), 10, 700, '#5f6670', null, ' letter-spacing="1.2"');
    cy += 24;
    if (legend.kind === 'ramp') {
      var gid = 'pdfx-sw-' + Math.random().toString(36).slice(2, 8);
      s += '<defs><linearGradient id="' + gid + '" x1="0" y1="0" x2="1" y2="0">';
      legend.steps.forEach(function (st, i) {
        var stopColor = bw ? bwFeatureColor(st.color) : st.color;
        s += '<stop offset="' + (i / Math.max(1, legend.steps.length - 1)).toFixed(3) + '" stop-color="' + stopColor + '"/>';
      });
      s += '</linearGradient></defs>';
      s += '<rect x="' + x + '" y="' + cy + '" width="' + w + '" height="10" rx="2" fill="url(#' + gid + ')"/>';
      cy += 22;
      s += txt(x, cy + 8, formatVal(legend.min, legend.format), 9, 600, FAINT, null, null, MONO);
      s += txt(x + w, cy + 8, formatVal(legend.max, legend.format), 9, 600, FAINT, 'end', null, MONO);
      cy += 18;
      return { svg: s, height: cy - y };
    }
    var cw = w / (cols || 3);
    legend.steps.slice(0, cols * 2).forEach(function (st, i) {
      var cx = x + (i % cols) * cw;
      var yy = cy + Math.floor(i / cols) * 18;
      var fill = bw ? bwFeatureColor(st.color) : st.color;
      s += '<rect x="' + cx + '" y="' + (yy - 8) + '" width="9" height="9" rx="2" fill="' + fill + '"/>';
      s += txt(cx + 15, yy, truncate(st.label, 18), 9.5, 600, MUTED);
    });
    cy += Math.ceil(Math.min(legend.steps.length, cols * 2) / cols) * 18;
    return { svg: s, height: cy - y };
  }
  function drawTable(x, y, w, rows, opts) {
    opts = opts || {};
    if (!rows || !rows.length) return { svg: '', height: 0 };
    var bw = !!opts.bw;
    var s = '', rowH = opts.rowH || 21, fs = opts.fs || 10.5;
    s += txt(x, y, (opts.nameLabel || tr('Elemento', 'Item')).toUpperCase(), 8.5, 700, FAINT, null, ' letter-spacing="0.8"');
    s += txt(x + w, y, (opts.valueLabel || tr('Valor', 'Value')).toUpperCase(), 8.5, 700, FAINT, 'end', ' letter-spacing="0.8"');
    var cy = y + 10;
    rows.forEach(function (r) {
      cy += rowH;
      s += '<line x1="' + x + '" y1="' + (cy - rowH + 7) + '" x2="' + (x + w) + '" y2="' + (cy - rowH + 7) + '" stroke="' + LINE + '" stroke-width="0.7"/>';
      if (r.color) s += '<circle cx="' + (x + 4) + '" cy="' + (cy - 3) + '" r="3.1" fill="' + (bw ? bwFeatureColor(r.color) : r.color) + '"/>';
      s += txt(x + (r.color ? 13 : 0), cy - 1, truncate(r.name, opts.maxChars || 26), fs, 600, '#26282d');
      s += txt(x + w, cy - 1, r.value, fs, 600, '#26282d', 'end', null, MONO);
    });
    return { svg: s, height: cy - y };
  }
  function drawKpis(x, y, w, items) {
    if (!items || !items.length) return '';
    var s = '', cw = w / items.length;
    s += '<line x1="' + x + '" y1="' + y + '" x2="' + (x + w) + '" y2="' + y + '" stroke="' + INK + '" stroke-width="1.2"/>';
    s += '<line x1="' + x + '" y1="' + (y + 78) + '" x2="' + (x + w) + '" y2="' + (y + 78) + '" stroke="' + LINE + '" stroke-width="1"/>';
    items.forEach(function (it, i) {
      var cx = x + i * cw;
      if (i) s += '<line x1="' + cx + '" y1="' + y + '" x2="' + cx + '" y2="' + (y + 78) + '" stroke="' + LINE + '" stroke-width="1"/>';
      s += txt(cx + 12, y + 20, String(it.k || '').toUpperCase(), 8, 700, FAINT, null, ' letter-spacing="0.9"');
      s += txt(cx + 12, y + 50, it.v, 22, 800, INK, null, ' letter-spacing="-0.8"');
      s += txt(cx + 12, y + 67, truncate(it.d || '', 22), 8.5, 600, MUTED);
    });
    return s;
  }

  function kpiItems(ctx) {
    var st = ctx.stats;
    if (st.numeric) {
      return [
        { k: tr('Elementos', 'Items'), v: num(st.count, 0), d: st.groups ? num(st.groups, 0) + ' ' + tr('capas', 'layers') : '' },
        { k: tr('Máximo', 'Max'), v: formatVal(st.max, ctx.legend.format), d: truncate(st.maxName, 20) },
        { k: tr('Media', 'Average'), v: formatVal(st.avg, ctx.legend.format), d: formatDateLabel(ctx.date) },
        { k: tr('Mínimo', 'Min'), v: formatVal(st.min, ctx.legend.format), d: truncate(st.minName, 20) }
      ];
    }
    return [
      { k: tr('Elementos', 'Items'), v: num(st.count, 0), d: st.groups ? num(st.groups, 0) + ' ' + tr('capas', 'layers') : '' },
      { k: tr('Puntos', 'Points'), v: num(st.points, 0), d: tr('marcadores', 'markers') },
      { k: tr('Líneas', 'Lines'), v: num(st.lines, 0), d: tr('trazados', 'paths') },
      { k: tr('Polígonos', 'Polygons'), v: num(st.polygons, 0), d: tr('áreas', 'areas') }
    ];
  }

  function footer(ctx, W, H, P, pageLabel, showNotes, showCredit) {
    var s = '';
    if (showCredit !== false) s += txt(P, H - 34, creditText(ctx, 78), 8.5, 500, FAINT);
    s += txt(W - P, H - 34, pageLabel || '01', 8.5, 500, FAINT, 'end', null, MONO);
    // Método de los totales: solo aparece cuando el marco deja elementos a
    // medias y las notas están activas, para que las cifras sean explicables.
    if (showNotes !== false && ctx.criterionNote) s += txt(P, H - 20, truncate(ctx.criterionNote, 120), 7.5, 500, FAINT);
    return s;
  }
  function cardFrame(x, y, w, h, radius) {
    return '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="' + (radius || 14) + '" fill="#ffffff" fill-opacity="0.95" stroke="' + LINE + '"/>';
  }

  // ── Plantillas ──
  function tplDossier(ctx, o, pg) {
    var W = pg.designW, H = pg.designH, P = 44, s = '';
    var hasQr = !!o.includeQr;
    var qrSize = 52;
    if (o.includeLogo !== false) s += brand(P, P, 38);
    s += txt(W - P - (hasQr ? qrSize + 10 : 0), P + 20, formatDateLabel(ctx.date), 9.5, 600, FAINT, 'end');
    if (hasQr) s += qrCodeSvg(qrTargetUrl(), W - P - qrSize, P - 2, qrSize);
    s += txt(P, 126, (ctx.legend.kind === 'ramp' ? tr('Atlas de datos', 'Data atlas') : tr('Mapa', 'Map')).toUpperCase(), 11, 700, '#8a6220', null, ' letter-spacing="2"');
    var title = fitTitle(ctx.title, W - 2 * P, 42, 2, 800, 0.7);
    var titleLineH = title.size * 1.1;
    var titleTracking = (-1.3 * title.size / 42).toFixed(2);
    var ty = 174;
    title.lines.forEach(function (ln, i) { s += txt(P, ty + i * titleLineH, ln, title.size, 800, INK, null, ' letter-spacing="' + titleTracking + '"'); });
    var titleBottom = ty + (title.lines.length - 1) * titleLineH;
    var subLines = wrapLines(ctx.subtitle, W - 2 * P, 14, 2, 500);
    var subY = titleBottom + 27;
    subLines.forEach(function (ln, i) { s += txt(P, subY + i * 19, ln, 14, 500, MUTED); });
    var descLines = descriptionLines(ctx, W - 2 * P, 3, 10.5);
    var descTop = subY + subLines.length * 19 + 2;
    descLines.forEach(function (ln, i) { s += txt(P, descTop + i * 14, ln, 10.5, 500, MUTED); });
    var mapY = descLines.length ? descTop + descLines.length * 14 + 8 : subY + subLines.length * 19 + 18;
    var footerY = H - 34;
    var lowerH = o.includeTable ? 158 : 74;
    var mapH = Math.max(260, footerY - 24 - lowerH - 22 - mapY);
    s += renderMap(ctx.geo, { x: P, y: mapY, w: W - 2 * P, h: mapH }, { id: 'dossier', border: true, radius: 10, labels: !!o.includeLabels, maxLabels: o.maxLabels, viewBounds: o.viewBounds, skipPoints: o.skipPoints, proposals: o.proposals, onLayout: o.onLayout, includeScale: o.includeScale, includeCallouts: o.includeCallouts, bw: !!o.bw });
    var lowerY = mapY + mapH + 24;
    var available = W - 2 * P;
    var legendW = o.includeTable ? available * 0.42 : available;
    if (o.includeLegend) s += drawLegend(P, lowerY, legendW, ctx.legend, { id: 'dossier', max: 5, bw: !!o.bw }).svg;
    if (o.includeTable) {
      var tx = o.includeLegend ? P + legendW + 34 : P;
      var tw = W - P - tx;
      s += drawTable(tx, lowerY - 4, tw, ctx.rows, { nameLabel: tr('Lugar', 'Place'), valueLabel: tr('Valor', 'Value'), maxChars: 22, bw: !!o.bw }).svg;
    }
    s += footer(ctx, W, H, P, o.pageLabel || '01', o.includeNotes, o.includeCredit);
    return pageWrap(pg, s);
  }

  function tplAtlas(ctx, o, pg) {
    var W = pg.designW, H = pg.designH, s = '';
    var kicker = ctx.legend.kind === 'ramp' ? ctx.legend.title : tr('Mapa', 'Map');
    var title = fitTitle(ctx.title, W * 0.56, 54, 3, 800, 0.68);
    var titleLineH = title.size * 1.07;
    var titleTracking = (-1.8 * title.size / 54).toFixed(2);
    var ty = 196;
    var titleBottom = ty + (title.lines.length - 1) * titleLineH;
    var subLines = wrapLines(ctx.subtitle, W * 0.50, 14, 2, 500);
    var subTop = titleBottom + 30;
    var descLines = descriptionLines(ctx, W * 0.50, 2, 10.5);
    var descTop = subTop + subLines.length * 19 + 2;
    var panelBottom = descLines.length
      ? descTop + descLines.length * 14 + 4
      : subTop + (subLines.length - 1) * 19 + 28;
    var narrow = W < 760;
    var cardW = Math.min(268, W - 80);
    var cardX = narrow ? 40 : W - 60 - cardW;
    var cardY = narrow ? panelBottom + 20 : 206;
    var panelW = narrow ? Math.round(W - 80) : Math.round(W * 0.56 + 40);
    var panelH = Math.round(panelBottom - 110);
    var lg = drawLegend(cardX + 22, cardY + 24, cardW - 44, ctx.legend, { id: 'atlas', max: 4, bw: !!o.bw });
    var cardH = Math.max(158, lg.height + 116);
    var scaleSvg = '';
    var atlasLayout = function (p, rect) { if (o.onLayout) o.onLayout(p, rect); };
    // El mapa es a sangre y lleva encima el panel de título y la tarjeta de
    // leyenda: los callouts automáticos reservan esas cajas para no taparlas.
    s += renderMap(ctx.geo, { x: 0, y: 0, w: W, h: H }, {
      id: 'atlas', cover: !o.viewBounds, labels: !!o.includeLabels, maxLabels: o.maxLabels, labelScale: 1.08,
      viewBounds: o.viewBounds, skipPoints: o.skipPoints, proposals: o.proposals, onLayout: atlasLayout, includeCallouts: o.includeCallouts,
      includeScale: o.includeScale, scaleDeferred: true, onScale: function (svg) { scaleSvg = svg; }, bw: !!o.bw,
      scaleBottomOffset: 92,
      reserved: [
        { x0: 40, y0: 110, w: panelW, h: panelH },
        { x0: cardX, y0: cardY, w: cardW, h: cardH },
        { x0: 0, y0: H - 76, w: W, h: 76 }
      ]
    });
    s += '<defs><linearGradient id="pdfx-atlas-veil" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="#ffffff" stop-opacity="0.94"/>' +
      '<stop offset="0.20" stop-color="#ffffff" stop-opacity="0.55"/>' +
      '<stop offset="0.36" stop-color="#ffffff" stop-opacity="0"/>' +
      '<stop offset="0.72" stop-color="#ffffff" stop-opacity="0"/>' +
      '<stop offset="1" stop-color="#ffffff" stop-opacity="0.88"/>' +
      '</linearGradient></defs>';
    s += '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="url(#pdfx-atlas-veil)"/>';
    s += scaleSvg;
    var hasQr = !!o.includeQr;
    var qrSize = 52;
    if (o.includeLogo !== false) s += brand(60, 48, 38);
    s += txt(W - 60 - (hasQr ? qrSize + 10 : 0), 66, formatDateLabel(ctx.date), 9.5, 600, FAINT, 'end');
    if (hasQr) s += qrCodeSvg(qrTargetUrl(), W - 60 - qrSize, 44, qrSize);
    s += '<rect x="40" y="110" width="' + panelW + '" height="' + panelH + '" rx="18" fill="#ffffff" fill-opacity="0.84" stroke="#ffffff" stroke-opacity="0.6"/>';
    s += txt(60, 150, kicker.toUpperCase(), 11, 700, '#8a6220', null, ' letter-spacing="2"');
    // OJO: si el kicker y el título empiezan por «Í», el conversor coloca el
    // acento del título sobre el kicker (negro, desplazado) y recorta la
    // barra. Descomponer la «Í» inicial del título lo evita sin cambiar el texto.
    title.lines.forEach(function (ln, i) { s += txt(60, ty + i * titleLineH, ln.replace(/^Í/, 'I\u0301'), title.size, 800, INK, null, ' letter-spacing="' + titleTracking + '"'); });
    subLines.forEach(function (ln, i) { s += txt(60, subTop + i * 19, ln, 14, 500, '#4a5058'); });
    descLines.forEach(function (ln, i) { s += txt(60, descTop + i * 14, ln, 10.5, 500, '#4a5058'); });

    s += cardFrame(cardX, cardY, cardW, cardH);
    s += lg.svg;
    var sy = cardY + 24 + lg.height + 18;
    s += '<line x1="' + (cardX + 22) + '" y1="' + sy + '" x2="' + (cardX + cardW - 22) + '" y2="' + sy + '" stroke="' + LINE + '"/>';
    if (ctx.stats.numeric) {
      s += txt(cardX + 22, sy + 19, num(ctx.stats.count, 0) + ' ' + tr('elementos', 'items'), 9.5, 700, INK);
      s += txt(cardX + 22, sy + 37, tr('Media', 'Average') + ': ' + formatVal(ctx.stats.avg, ctx.legend.format), 9, 600, MUTED);
      s += txt(cardX + 22, sy + 53, truncate(statsMaxLine(ctx), 34), 9, 600, MUTED);
    } else {
      s += txt(cardX + 22, sy + 19, num(ctx.stats.count, 0) + ' ' + tr('elementos', 'items'), 9.5, 700, INK);
      s += txt(cardX + 22, sy + 37, num(ctx.stats.groups, 0) + ' ' + tr('capas', 'layers'), 9, 600, MUTED);
    }

    var quote = ctx.stats.numeric
      ? tr(statsMaxLine(ctx) + '; la media es ' + formatVal(ctx.stats.avg, ctx.legend.format) + '.',
           statsMaxLine(ctx) + '; the average is ' + formatVal(ctx.stats.avg, ctx.legend.format) + '.')
      : tr('Un mapa de ' + num(ctx.stats.count, 0) + ' elementos repartidos en ' + num(ctx.stats.groups || 1, 0) + ' capas.',
           'A map of ' + num(ctx.stats.count, 0) + ' items across ' + num(ctx.stats.groups || 1, 0) + ' layers.');
    s += txt(60, H - 58, truncate(quote, 86), 12.5, 500, '#3f444b');
    if (creditShown(o)) s += txt(W - 60, H - 58, creditText(ctx, 52), 8.5, 500, FAINT, 'end');
    if (o.includeNotes !== false && ctx.criterionNote) s += txt(60, H - 38, truncate(ctx.criterionNote, 92), 8, 500, FAINT);
    return pageWrap(pg, s);
  }

  function statsMaxLine(ctx) {
    if (!ctx.stats.numeric) return '';
    return ctx.stats.maxName + ' ' + formatVal(ctx.stats.max, ctx.legend.format);
  }

  function tplFicha(ctx, o, pg) {
    var W = pg.designW, H = pg.designH, P = 44, s = '';
    var hasQr = !!o.includeQr;
    var qrSize = 52;
    if (o.includeLogo !== false) s += brand(P, P, 38);
    s += txt(W - P - (hasQr ? qrSize + 10 : 0), P + 20, formatDateLabel(ctx.date), 9.5, 600, FAINT, 'end');
    if (hasQr) s += qrCodeSvg(qrTargetUrl(), W - P - qrSize, P - 2, qrSize);
    s += txt(P, 116, tr('Informe de una hoja', 'One-page report').toUpperCase(), 10.5, 700, '#8a6220', null, ' letter-spacing="1.8"');
    var title = fitTitle(ctx.title, W - 2 * P, 34, 2, 800, 0.7);
    var titleLineH = title.size * 1.12;
    var titleTracking = (-1 * title.size / 34).toFixed(2);
    var ty = 158;
    title.lines.forEach(function (ln, i) { s += txt(P, ty + i * titleLineH, ln, title.size, 800, INK, null, ' letter-spacing="' + titleTracking + '"'); });
    var titleBottom = ty + (title.lines.length - 1) * titleLineH;
    var descLines = descriptionLines(ctx, W - 2 * P, 2, 10.5);
    var descTop = titleBottom + 20;
    descLines.forEach(function (ln, i) { s += txt(P, descTop + i * 14, ln, 10.5, 500, MUTED); });
    var kpisY = titleBottom + 26 + (descLines.length ? descLines.length * 14 + 6 : 0);
    s += drawKpis(P, kpisY, W - 2 * P, kpiItems(ctx));
    var mapY = kpisY + 94;
    // El mapa ocupa el espacio que sobra entre los KPIs y el bloque inferior:
    // antes eran 500 px fijos y una hoja con título corto dejaba un hueco muerto.
    var footerY = H - 34;
    var lowerH = 150;
    var mapH = Math.max(300, footerY - 30 - lowerH - 24 - mapY);
    s += renderMap(ctx.geo, { x: P, y: mapY, w: W - 2 * P, h: mapH }, { id: 'ficha', border: true, radius: 10, labels: !!o.includeLabels, maxLabels: o.maxLabels, viewBounds: o.viewBounds, skipPoints: o.skipPoints, proposals: o.proposals, onLayout: o.onLayout, includeScale: o.includeScale, includeCallouts: o.includeCallouts, bw: !!o.bw });
    var lowerY = mapY + mapH + 24;
    var available = W - 2 * P;
    var colLegend = o.includeLegend ? available * 0.26 : 0;
    var colTable = o.includeTable ? available * 0.40 : 0;
    var gap = 24;
    var colNote = o.includeNotes !== false
      ? available - colLegend - colTable - (o.includeLegend ? gap : 0) - (o.includeTable ? gap : 0)
      : 0;
    var cx = P;
    if (o.includeLegend) {
      s += drawLegend(cx, lowerY, colLegend, ctx.legend, { id: 'ficha', max: 4, bw: !!o.bw }).svg;
      cx += colLegend + gap;
    }
    if (o.includeTable) {
      s += drawTable(cx, lowerY - 4, colTable, ctx.rows, { nameLabel: tr('Top', 'Top'), valueLabel: tr('Valor', 'Value'), maxChars: 18, rowH: 20, bw: !!o.bw }).svg;
      cx += colTable + gap;
    }
    if (colNote > 80) {
      s += '<rect x="' + cx + '" y="' + (lowerY - 4) + '" width="' + colNote + '" height="118" rx="10" fill="' + SOFT + '" stroke="#ebe4d7"/>';
      s += txt(cx + 14, lowerY + 18, tr('Metodología', 'Methodology').toUpperCase(), 8.5, 700, '#8a6220', null, ' letter-spacing="0.9"');
      var note = tr('Datos del mapa actual. La escala es secuencial y está ordenada por el valor.',
        'Current map data. The scale is sequential and sorted by value.');
      var nl = wrapLines(note, colNote - 28, 9.5, 5, 500);
      nl.forEach(function (ln, i) { s += txt(cx + 14, lowerY + 38 + i * 15, ln, 9.5, 500, '#5b5145'); });
      if (creditShown(o)) {
        var srcLines = wrapLines(creditText(ctx, 78), colNote - 28, 8, 3, 500);
        srcLines.forEach(function (ln, i) { s += txt(cx + 14, lowerY + 78 + i * 13, ln, 8, 500, FAINT); });
      }
    }
    s += footer(ctx, W, H, P, o.pageLabel || '01', o.includeNotes, o.includeCredit);
    return pageWrap(pg, s);
  }

  function tplCartel(ctx, o, pg) {
    var W = pg.designW, H = pg.designH, s = '';
    var bw = !!o.bw;
    var title = fitTitle(ctx.title, W - 108, 92, 2, 800, 0.55);
    var titleLineH = title.size;
    var titleTracking = (-3.4 * title.size / 92).toFixed(2);
    var ty = 170;
    var subLines = wrapLines(ctx.subtitle, W - 108, 16, 2, 500);
    var sy = ty + (title.lines.length - 1) * titleLineH + 34;
    var descLines = descriptionLines(ctx, W - 108, 2, 11.5);
    var descTop = sy + subLines.length * 22 + 2;
    var bandH = Math.max(326, (descLines.length ? descTop + descLines.length * 15 + 10 : sy + subLines.length * 22 + 20));
    // En B/N la banda dorada se convierte en negro puro con texto blanco para
    // conservar el contraste AAA sin depender del color.
    s += '<rect x="0" y="0" width="' + W + '" height="' + bandH + '" fill="' + (bw ? '#000000' : ACC) + '"/>';
    s += '<circle cx="' + Math.max(120, W - 130) + '" cy="40" r="190" fill="#ffffff" fill-opacity="0.20"/>';
    var hasQr = !!o.includeQr;
    var qrSize = 52;
    if (o.includeLogo !== false) s += brand(54, 34, 38, { inverted: bw });
    s += txt(W - 54 - (hasQr ? qrSize + 10 : 0), 58, tr('Cartel', 'Poster').toUpperCase(), 11, 700, bw ? '#ffffff' : '#5b431a', 'end', ' letter-spacing="2"');
    if (hasQr) s += qrCodeSvg(qrTargetUrl(), W - 54 - qrSize, 34, qrSize);
    title.lines.forEach(function (ln, i) { s += txt(54, ty + i * titleLineH, ln, title.size, 800, bw ? '#ffffff' : INK, null, ' letter-spacing="' + titleTracking + '"'); });
    subLines.forEach(function (ln, i) { s += txt(54, sy + i * 22, ln, 16, 500, bw ? '#ffffff' : '#4a3714'); });
    descLines.forEach(function (ln, i) { s += txt(54, descTop + i * 15, ln, 11.5, 500, bw ? '#ffffff' : '#4a3714'); });

    // El mapa ocupa lo que queda entre la banda y el pie: con un título largo
    // la banda crece y el mapa se encoge en vez de solaparse con la tabla.
    var lowerH = (o.includeLegend ? 96 : 0) + (o.includeTable ? 150 : 0);
    var mapY = bandH;
    var mapH = Math.max(320, Math.min(o.includeLegend ? 680 : 760, H - 90 - bandH - lowerH));
    s += renderMap(ctx.geo, { x: 0, y: mapY, w: W, h: mapH }, { id: 'cartel', labels: !!o.includeLabels, maxLabels: o.maxLabels, labelScale: 1.4, viewBounds: o.viewBounds, skipPoints: o.skipPoints, proposals: o.proposals, onLayout: o.onLayout, includeScale: o.includeScale, includeCallouts: o.includeCallouts, bw: !!o.bw });
    var by = mapY + mapH + 24;
    if (o.includeLegend) {
      var lg = drawLegendSwatches(54, by, W - 108, ctx.legend, 3, { bw: !!o.bw });
      s += lg.svg;
      by += lg.height + 18;
    }
    if (o.includeTable) {
      s += drawTable(54, by + 8, W - 108, ctx.rows.slice(0, 5), { nameLabel: tr('Destacados', 'Highlights'), valueLabel: tr('Valor', 'Value'), maxChars: 34, rowH: 24, fs: 10.5, bw: !!o.bw }).svg;
    }
    s += '<line x1="54" y1="' + (H - 66) + '" x2="' + (W - 54) + '" y2="' + (H - 66) + '" stroke="#e3dccd"/>';
    if (creditShown(o)) {
      s += txt(54, H - 42, creditText(ctx, 64), 10, 500, FAINT);
      s += txt(W - 54, H - 42, 'maña.com', 10, 600, FAINT, 'end');
    }
    if (o.includeNotes !== false && ctx.criterionNote) s += txt(54, H - 24, truncate(ctx.criterionNote, 96), 8.5, 500, FAINT);
    return pageWrap(pg, s, '#fbf7ee');
  }

  function tplMinimal(ctx, o, pg) {
    var W = pg.designW, H = pg.designH, P = 44, s = '';
    var titleMax = W - 2 * P - 128;
    var mt = fitTitle(ctx.title, titleMax, 19, 1, 700, 0.62);
    s += txt(P, 58, mt.lines[0], mt.size, 700, INK, null, ' letter-spacing="-0.5"');
    var ms = fitTitle(ctx.subtitle, titleMax, 10, 1, 500, 0.8);
    s += txt(P, 76, ms.lines[0], ms.size, 500, MUTED);
    var descText = ctx.description ? wrapLines(ctx.description, titleMax, 8.5, 1, 500)[0] || '' : '';
    var sepY = descText ? 114 : 100;
    if (descText) s += txt(P, 91, descText, 8.5, 500, MUTED);
    if (o.includeLogo !== false) s += brand(W - P - 114, 36, 30);
    s += '<line x1="0" y1="' + sepY + '" x2="' + W + '" y2="' + sepY + '" stroke="' + LINE + '"/>';
    s += '<line x1="0" y1="' + sepY + '" x2="' + W + '" y2="' + sepY + '" stroke="' + ACC + '" stroke-width="2.4"/>';
    var mapTop = 262;
    var mapH = Math.max(320, H - mapTop - 212);
    s += renderMap(ctx.geo, { x: 0, y: mapTop, w: W, h: mapH }, { id: 'minimal', labels: !!o.includeLabels, maxLabels: o.maxLabels, viewBounds: o.viewBounds, skipPoints: o.skipPoints, proposals: o.proposals, onLayout: o.onLayout, includeScale: o.includeScale, scaleBottomOffset: 24, includeCallouts: o.includeCallouts, bw: !!o.bw });
    if (o.includeLegend) {
      var lg = ctx.legend;
      if (lg && lg.kind !== 'none') {
        var cardW = 268;
        var cardH = lg.kind === 'ramp' ? 90 : Math.min(150, 36 + lg.steps.length * 16);
        var cardY = H - 58 - cardH;
        s += cardFrame(P, cardY, cardW, cardH, 10);
        s += drawLegend(P + 16, cardY + 14, cardW - 32, lg, { id: 'minimal', max: 5, bw: !!o.bw }).svg;
      }
    }
    if (o.includeQr) s += qrCodeSvg(qrTargetUrl(), W - P - 52, H - 124, 52);
    if (creditShown(o)) s += txt(W - P, H - 52, creditText(ctx, 64), 8.5, 500, FAINT, 'end');
    s += txt(W - P, H - 36, formatDateLabel(ctx.date) + (creditShown(o) ? ' · maña.com' : ''), 8.5, 500, FAINT, 'end');
    return pageWrap(pg, s);
  }

  // ── Informe de dos paginas y solo mapa ──
  function tplInformeCover(ctx, o, pg) {
    var W = pg.designW, H = pg.designH, P = 56, s = '';
    s += '<rect x="0" y="0" width="' + W + '" height="16" fill="' + ACC + '"/>';
    s += '<rect x="0" y="16" width="' + W + '" height="3" fill="' + INK + '"/>';
    var hasQr = !!o.includeQr;
    var qrSize = 52;
    if (o.includeLogo !== false) s += brand(P, P + 10, 40);
    s += txt(W - P - (hasQr ? qrSize + 10 : 0), P + 34, formatDateLabel(ctx.date), 10, 600, FAINT, 'end');
    if (hasQr) s += qrCodeSvg(qrTargetUrl(), W - P - qrSize, P + 2, qrSize);
    s += txt(P, 158, tr('Informe', 'Report').toUpperCase(), 12, 700, '#8a6220', null, ' letter-spacing="2"');
    var title = fitTitle(ctx.title, W - 2 * P, 66, 4, 800, 0.5);
    var titleLineH = title.size * 1.08;
    var ty = 220;
    title.lines.forEach(function (ln, i) {
      s += txt(P, ty + i * titleLineH, ln, title.size, 800, INK, null, ' letter-spacing="' + (-1.6 * title.size / 66).toFixed(2) + '"');
    });
    var titleBottom = ty + (title.lines.length - 1) * titleLineH;
    var subLines = wrapLines(ctx.subtitle, W - 2 * P, 15, 3, 500);
    var subY = titleBottom + 34;
    subLines.forEach(function (ln, i) { s += txt(P, subY + i * 21, ln, 15, 500, MUTED); });
    var descLines = descriptionLines(ctx, W - 2 * P, 3, 12);
    var descTop = subY + subLines.length * 21 + 2;
    descLines.forEach(function (ln, i) { s += txt(P, descTop + i * 16, ln, 12, 500, MUTED); });
    var ruleY = descLines.length ? descTop + descLines.length * 16 + 10 : subY + subLines.length * 21 + 28;
    s += '<line x1="' + P + '" y1="' + ruleY + '" x2="' + (W - P) + '" y2="' + ruleY + '" stroke="' + LINE + '"/>';
    s += '<line x1="' + P + '" y1="' + ruleY + '" x2="' + (P + 72) + '" y2="' + ruleY + '" stroke="' + ACC + '" stroke-width="2.4"/>';

    var stats = kpiItems(ctx).slice(0, 3);
    var statY = ruleY + 46;
    var colW = Math.min(220, (W - 2 * P) / 3);
    stats.forEach(function (it, i) {
      var cx = P + i * colW;
      s += txt(cx, statY, String(it.k || '').toUpperCase(), 8.5, 700, FAINT, null, ' letter-spacing="0.9"');
      s += txt(cx, statY + 32, String(it.v), 25, 800, INK, null, ' letter-spacing="-0.8"');
      if (it.d) s += txt(cx, statY + 49, truncate(it.d, 22), 9, 600, MUTED);
      if (i) s += '<line x1="' + (cx - 16) + '" y1="' + (statY - 14) + '" x2="' + (cx - 16) + '" y2="' + (statY + 54) + '" stroke="' + LINE + '"/>';
    });

    if (o.includeLegend && ctx.legend && ctx.legend.kind !== 'none') {
      var legendW = Math.min(360, W - 2 * P);
      var legendY = Math.min(H - 190, statY + 104);
      s += drawLegend(P, legendY, legendW, ctx.legend, { id: 'informe-cover', max: 4, bw: !!o.bw }).svg;
    }

    s += '<line x1="' + P + '" y1="' + (H - 78) + '" x2="' + (W - P) + '" y2="' + (H - 78) + '" stroke="' + LINE + '"/>';
    if (creditShown(o)) s += txt(P, H - 54, creditText(ctx, 72), 9, 500, FAINT);
    s += txt(W - P, H - 54, '01 / 02', 9, 500, FAINT, 'end', null, MONO);
    if (creditShown(o)) s += txt(W - P, H - 36, 'maña.com', 8.5, 600, FAINT, 'end');
    return pageWrap(pg, s);
  }
  function tplInformePage(ctx, o, pg) {
    var W = pg.designW, H = pg.designH, P = 44, s = '';
    var hasQr = !!o.includeQr;
    var qrSize = 52;
    if (o.includeLogo !== false) s += brand(P, P, 38);
    s += txt(W - P - (hasQr ? qrSize + 10 : 0), P + 20, formatDateLabel(ctx.date), 9.5, 600, FAINT, 'end');
    if (hasQr) s += qrCodeSvg(qrTargetUrl(), W - P - qrSize, P - 2, qrSize);
    s += txt(P, 126, tr('Informe', 'Report').toUpperCase(), 11, 700, '#8a6220', null, ' letter-spacing="2"');
    var title = fitTitle(ctx.title, W - 2 * P, 38, 2, 800, 0.68);
    var titleLineH = title.size * 1.1;
    var titleTracking = (-1.2 * title.size / 38).toFixed(2);
    var ty = 172;
    title.lines.forEach(function (ln, i) { s += txt(P, ty + i * titleLineH, ln, title.size, 800, INK, null, ' letter-spacing="' + titleTracking + '"'); });
    var titleBottom = ty + (title.lines.length - 1) * titleLineH;
    var subLines = wrapLines(ctx.subtitle, W - 2 * P, 13.5, 2, 500);
    var subY = titleBottom + 26;
    subLines.forEach(function (ln, i) { s += txt(P, subY + i * 18, ln, 13.5, 500, MUTED); });
    var descLines = descriptionLines(ctx, W - 2 * P, 2, 10.5);
    var descTop = subY + subLines.length * 18 + 2;
    descLines.forEach(function (ln, i) { s += txt(P, descTop + i * 14, ln, 10.5, 500, MUTED); });
    var mapY = descLines.length ? descTop + descLines.length * 14 + 8 : subY + subLines.length * 18 + 18;
    var footerY = H - 34;
    var lowerH = o.includeTable ? 158 : 74;
    var mapH = Math.max(240, footerY - 24 - lowerH - 22 - mapY);
    s += renderMap(ctx.geo, { x: P, y: mapY, w: W - 2 * P, h: mapH }, {
      id: 'informe', border: true, radius: 10, labels: !!o.includeLabels, maxLabels: o.maxLabels,
      viewBounds: o.viewBounds, skipPoints: o.skipPoints, proposals: o.proposals, onLayout: o.onLayout,
      includeCallouts: o.includeCallouts, includeScale: o.includeScale, bw: !!o.bw
    });
    var lowerY = mapY + mapH + 24;
    var available = W - 2 * P;
    var legendW = o.includeTable ? available * 0.42 : available;
    if (o.includeLegend) s += drawLegend(P, lowerY, legendW, ctx.legend, { id: 'informe', max: 5, bw: !!o.bw }).svg;
    if (o.includeTable) {
      var tx = o.includeLegend ? P + legendW + 34 : P;
      var tw = W - P - tx;
      s += drawTable(tx, lowerY - 4, tw, ctx.rows, { nameLabel: tr('Lugar', 'Place'), valueLabel: tr('Valor', 'Value'), maxChars: 22, bw: !!o.bw }).svg;
    }
    s += footer(ctx, W, H, P, '02', o.includeNotes, o.includeCredit);
    return pageWrap(pg, s);
  }

  function tplMapa(ctx, o, pg) {
    var W = pg.designW, H = pg.designH, s = '';
    var pad = Math.max(34, Math.round(Math.min(W, H) * 0.045));
    var legend = ctx.legend || { kind: 'none', steps: [] };
    var hasLegend = !!(o.includeLegend && legend.kind !== 'none');
    var cardW = Math.min(260, Math.max(180, W * 0.30));
    var cardX = W - pad - cardW;
    var legendSvg = '', legendH = 0, cardY = H - pad - 12;
    if (hasLegend) {
      var lg = drawLegend(0, 0, cardW - 32, legend, { id: 'mapa', max: 4, bw: !!o.bw });
      legendH = Math.max(76, lg.height + 28);
      cardY = H - pad - legendH;
      legendSvg = '<g transform="translate(' + (cardX + 16) + ' ' + (cardY + 14) + ')">' + lg.svg + '</g>';
    }
    var titleWidth = hasLegend ? Math.max(180, cardX - pad - 20) : W - 2 * pad;
    var title = fitTitle(ctx.title, titleWidth, Math.max(22, Math.round(Math.min(W, H) * 0.05)), 2, 800, 0.62);
    var titleLineH = title.size * 1.08;
    var subLines = wrapLines(ctx.subtitle, titleWidth, 12, 2, 500);
    var subH = subLines.length * 17;
    var descLines = descriptionLines(ctx, titleWidth, 2, 10.5);
    var descH = descLines.length ? descLines.length * 14 + 4 : 0;
    var titleH = title.lines.length * titleLineH;
    var titleY = H - pad - 24 - descH - subH - titleH;
    var reserved = [
      { x0: pad - 8, y0: titleY - 18, w: titleWidth + 16, h: titleH + subH + descH + 30 },
      { x0: 0, y0: 0, w: W, h: pad + 62 },
      { x0: 0, y0: H - pad - 24, w: W, h: pad + 24 }
    ];
    if (legendSvg) reserved.push({ x0: cardX, y0: cardY, w: cardW, h: legendH });
    var scaleSvg = '';
    var mapaLay = function (p, rect) { if (o.onLayout) o.onLayout(p, rect); };
    s += renderMap(ctx.geo, { x: 0, y: 0, w: W, h: H }, {
      id: 'mapa', cover: !o.viewBounds, labels: !!o.includeLabels, maxLabels: o.maxLabels,
      labelScale: 1.1, viewBounds: o.viewBounds, skipPoints: o.skipPoints,
      proposals: o.proposals, onLayout: mapaLay, includeCallouts: o.includeCallouts,
      includeScale: o.includeScale, scaleDeferred: true, onScale: function (svg) { scaleSvg = svg; }, bw: !!o.bw,
      scaleBottomOffset: 96,
      reserved: reserved
    });
    s += '<defs><linearGradient id="pdfx-mapa-veil" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="#ffffff" stop-opacity="0.86"/>' +
      '<stop offset="0.10" stop-color="#ffffff" stop-opacity="0.30"/>' +
      '<stop offset="0.20" stop-color="#ffffff" stop-opacity="0"/>' +
      '<stop offset="0.72" stop-color="#ffffff" stop-opacity="0"/>' +
      '<stop offset="0.88" stop-color="#ffffff" stop-opacity="0.62"/>' +
      '<stop offset="1" stop-color="#ffffff" stop-opacity="0.92"/>' +
      '</linearGradient></defs>';
    s += '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="url(#pdfx-mapa-veil)"/>';
    s += scaleSvg;
    var hasQr = !!o.includeQr;
    var qrSize = 52;
    if (o.includeLogo !== false) s += brand(pad, pad, 34);
    s += txt(W - pad - (hasQr ? qrSize + 10 : 0), pad + 20, formatDateLabel(ctx.date), 9, 600, FAINT, 'end');
    if (hasQr) s += qrCodeSvg(qrTargetUrl(), W - pad - qrSize, pad - 2, qrSize);
    s += txt(pad, titleY, title.lines[0] || '', title.size, 800, INK, null, ' letter-spacing="' + (-1 * title.size / 40).toFixed(2) + '"');
    if (title.lines[1]) s += txt(pad, titleY + titleLineH, title.lines[1], title.size, 800, INK, null, ' letter-spacing="' + (-1 * title.size / 40).toFixed(2) + '"');
    subLines.forEach(function (ln, i) { s += txt(pad, titleY + titleH + 6 + i * 17, ln, 12, 500, MUTED); });
    descLines.forEach(function (ln, i) { s += txt(pad, titleY + titleH + 6 + subH + 2 + i * 14, ln, 10.5, 500, MUTED); });
    if (creditShown(o)) s += txt(pad, H - pad, creditText(ctx, 60), 8.5, 500, FAINT);
    if (legendSvg) {
      s += cardFrame(cardX, cardY, cardW, legendH, 10);
      s += legendSvg;
    }
    if (o.includeNotes !== false && ctx.criterionNote) s += txt(W - pad, H - pad, truncate(ctx.criterionNote, 72), 7.5, 500, FAINT, 'end');
    return pageWrap(pg, s);
  }

  function templateSvg(ctx, tpl, pg, opts) {
    if (tpl.id === 'dossier') return tplDossier(ctx, opts, pg);
    if (tpl.id === 'atlas') return tplAtlas(ctx, opts, pg);
    if (tpl.id === 'ficha') return tplFicha(ctx, opts, pg);
    if (tpl.id === 'cartel') return tplCartel(ctx, opts, pg);
    if (tpl.id === 'minimal') return tplMinimal(ctx, opts, pg);
    if (tpl.id === 'informe') return tplInformePage(ctx, opts, pg);
    if (tpl.id === 'mapa') return tplMapa(ctx, opts, pg);
    return tplDossier(ctx, opts, pg);
  }
  function resolveFor(tpl, opts) {
    if (tpl && tpl.designW && tpl.pageScale) return tpl;
    var lay = (opts && opts.__layout) || { paper: state.paper, orientation: state.orientation };
    return resolveTemplate(tpl || TEMPLATES[0], lay.paper, lay.orientation);
  }
  function finalizeSheetSvg(svg, opts) {
    return (opts && opts.bw) ? applyBwHighContrastSvg(svg) : svg;
  }
  // Vista principal (una sola pagina). En el informe de dos paginas devuelve
  // la pagina de contenidos, que es la que lleva el mapa y los callouts.
  function buildSvg(ctx, tpl, opts) {
    opts = opts || {};
    var active = resolveFor(tpl, opts);
    return finalizeSheetSvg(templateSvg(ctx, active, active, opts), opts);
  }
  function buildSvgPages(ctx, tpl, opts) {
    opts = opts || {};
    var active = resolveFor(tpl, opts);
    if (active.id === 'informe') {
      return [
        tplInformeCover(ctx, opts, active),
        tplInformePage(ctx, opts, active)
      ].map(function (one) { return finalizeSheetSvg(one, opts); });
    }
    return [finalizeSheetSvg(templateSvg(ctx, active, active, opts), opts)];
  }
  function templateById(id) {
    for (var i = 0; i < TEMPLATES.length; i++) if (TEMPLATES[i].id === id) return TEMPLATES[i];
    return TEMPLATES[0];
  }

  // ── Rasterizado y PDF ──
  // `URL.createObjectURL` puede faltar o lanzar en navegadores antiguos, en
  // modo privado o tras agotar memoria (Safari/iOS): el SVG se sirve entonces
  // como data URL, que no necesita blob ni revocación.
  function svgDataUrl(svg) {
    try { return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); }
    catch (e) { return ''; }
  }
  function svgUrl(svg) {
    try {
      if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' && typeof Blob === 'function') {
        return URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
      }
    } catch (e) { /* sin blobs: se intenta el data URL */ }
    var data = svgDataUrl(svg);
    if (!data) throw generationError('url', tr('El navegador no pudo preparar la imagen del mapa.', 'The browser could not prepare the map image.'));
    return data;
  }
  function revokeUrl(url) {
    if (!url || String(url).indexOf('data:') === 0) return;
    try { if (typeof URL !== 'undefined' && URL.revokeObjectURL) URL.revokeObjectURL(url); } catch (e) { /* ya liberada */ }
  }
  function makeRasterCanvas(pixelW, pixelH) {
    try {
      if (typeof OffscreenCanvas === 'function') return new OffscreenCanvas(pixelW, pixelH);
    } catch (e) { /* sin soporte: canvas normal */ }
    var c;
    try { c = document.createElement('canvas'); } catch (e) {
      throw generationError('canvas', tr('El navegador no puede crear el lienzo del PDF.', 'The browser cannot create the PDF canvas.'), e);
    }
    c.width = pixelW; c.height = pixelH;
    if (!c.width || !c.height) {
      throw generationError('memory', tr('No hay memoria suficiente para esta resolución.', 'Not enough memory for this resolution.'));
    }
    return c;
  }
  // Carga el SVG como imagen. Si el blob URL no decodifica se reintenta con
  // data URL una vez; si tampoco, el error permite ofrecer «Imprimir», que
  // dibuja el SVG directamente y no depende de decodificar imágenes.
  function loadSvgImage(svg, cancelled) {
    return new Promise(function (resolve, reject) {
      var url = svgUrl(svg);
      var img = new Image();
      var settled = false;
      var triedData = false;
      function finish(fn, value) {
        if (settled) return;
        settled = true;
        revokeUrl(url);
        fn(value);
      }
      img.onload = function () {
        if (isCancelled(cancelled)) { finish(reject, abortError()); return; }
        finish(resolve, img);
      };
      img.onerror = function () {
        if (!triedData && String(url).indexOf('data:') !== 0) {
          var data = svgDataUrl(svg);
          if (data) {
            triedData = true;
            revokeUrl(url);
            url = data;
            img.src = data;
            return;
          }
        }
        finish(reject, generationError('svg', tr('No se pudo dibujar la imagen del mapa.', 'Could not draw the map image.')));
      };
      try { img.src = url; } catch (e) { finish(reject, generationError('svg', tr('No se pudo cargar la imagen del mapa.', 'Could not load the map image.'), e)); }
    });
  }
  function paintSvgToCanvas(img, pixelW, pixelH, overlay) {
    var c = makeRasterCanvas(pixelW, pixelH);
    var g = null;
    try { g = c.getContext('2d'); } catch (e) { g = null; }
    if (!g) throw generationError('canvas', tr('El navegador no puede dibujar el mapa en el lienzo.', 'The browser cannot draw the map on the canvas.'));
    try {
      g.globalAlpha = 1;
      g.fillStyle = '#ffffff'; g.fillRect(0, 0, pixelW, pixelH);
      g.drawImage(img, 0, 0, pixelW, pixelH);
    } catch (e) {
      throw generationError('memory', tr('No hay memoria suficiente para dibujar el PDF.', 'Not enough memory to draw the PDF.'), e);
    }
    return Promise.resolve(overlay ? overlay(g) : null).then(function () { return c; });
  }
  // El worker compone el JPEG entero (fondo, SVG y puntos) con
  // `OffscreenCanvas`: así el hilo principal no copia ni codifica los 3,5 Mpx.
  var JPEG_WORKER_SRC = 'self.onmessage=function(e){var d=e.data;try{' +
    'var oc=new OffscreenCanvas(d.w,d.h);var g=oc.getContext("2d");' +
    'g.fillStyle="#ffffff";g.fillRect(0,0,d.w,d.h);g.drawImage(d.base,0,0,d.w,d.h);' +
    'var ls=d.layers||[],px=d.scale||1;' +
    'for(var pass=0;pass<2;pass++){var r=(pass===0?3.35:2.1)*px;' +
    'for(var i=0;i<ls.length;i++){var l=ls[i],xy=l.xy,path=new Path2D();' +
    'g.fillStyle=pass===0?"#ffffff":l.color;g.globalAlpha=pass===0?1:l.opacity;' +
    'for(var j=0;j<xy.length;j+=2){path.moveTo(xy[j]+r,xy[j+1]);path.arc(xy[j],xy[j+1],r,0,Math.PI*2);}' +
    'g.fill(path);}}' +
    'oc.convertToBlob({type:"image/jpeg",quality:d.q}).then(function(b){return b.arrayBuffer();})' +
    '.then(function(buf){self.postMessage({buf:buf},[buf]);},function(err){self.postMessage({error:String(err&&err.message||err)});});' +
    '}catch(err){self.postMessage({error:String(err&&err.message||err)});}};';
  var jpegWorkerUrl;
  var JPEG_USED_WORKER = false;
  function jpegWorkerSrc() {
    if (jpegWorkerUrl === undefined) {
      try { jpegWorkerUrl = URL.createObjectURL(new Blob([JPEG_WORKER_SRC], { type: 'application/javascript' })); }
      catch (e) { jpegWorkerUrl = ''; }
    }
    return jpegWorkerUrl;
  }
  function canUseJpegWorker() {
    return !!(jpegWorkerSrc() && typeof Worker === 'function' && typeof OffscreenCanvas === 'function' &&
      typeof createImageBitmap === 'function' && typeof Path2D === 'function');
  }
  // `payload.layers` llega con coordenadas ya proyectadas a píxeles del
  // lienzo; los búferes se transfieren, no se copian.
  function workerJpeg(img, pixelW, pixelH, quality, payload) {
    return new Promise(function (resolve) {
      if (!canUseJpegWorker()) { resolve(null); return; }
      var worker = null, settled = false;
      var finish = function (bytes) { if (!settled) { settled = true; if (worker) { try { worker.terminate(); } catch (e) {} } resolve(bytes); } };
      createImageBitmap(img, { resizeWidth: pixelW, resizeHeight: pixelH, resizeQuality: 'high' }).then(function (base) {
        try { worker = new Worker(jpegWorkerSrc()); } catch (e) { try { base.close(); } catch (e2) {} finish(null); return; }
        worker.onmessage = function (ev) {
          var d = ev.data || {};
          if (!d.buf) { finish(null); return; }
          JPEG_USED_WORKER = true;
          finish(new Uint8Array(d.buf));
        };
        worker.onerror = function () { finish(null); };
        var transfers = [base];
        var layers = (payload.layers || []).map(function (l) {
          transfers.push(l.xy.buffer);
          return { color: l.color, opacity: l.opacity, xy: l.xy };
        });
        try {
          worker.postMessage({ base: base, w: pixelW, h: pixelH, q: quality, scale: payload.scale || 1, layers: layers }, transfers);
        } catch (e) { finish(null); }
      }, function () { finish(null); });
    });
  }
  function svgToJpeg(svg, pixelW, pixelH, cancelled, overlay, payload) {
    return loadSvgImage(svg, cancelled).then(function (img) {
      if (isCancelled(cancelled)) throw abortError();
      var started = debugTime();
      var job = (payload && payload.layers && payload.layers.length && canUseJpegWorker())
        ? workerJpeg(img, pixelW, pixelH, 0.92, payload)
        : Promise.resolve(null);
      return job.then(function (bytes) {
        if (bytes || isCancelled(cancelled)) return bytes;
        // Respaldo en el hilo principal: si el lienzo no puede crearse o
        // codificarse, `paintSvgToCanvas`/`encodeCanvasClassic` lanzan un
        // error tipado que la UI convierte en alternativas (PNG, imprimir,
        // reintentar con menos resolución).
        return paintSvgToCanvas(img, pixelW, pixelH, overlay).then(function (canvas) {
          return encodeCanvasClassic(canvas, 0.92);
        });
      }).then(function (bytes) {
        debugPatch({ rasterMs: Math.round((debugTime() - started) * 10) / 10, jpegWorker: JPEG_USED_WORKER });
        if (isCancelled(cancelled)) throw abortError();
        if (!bytes) {
          throw generationError('encode', tr('No se pudo codificar la imagen del PDF.', 'Could not encode the PDF image.'));
        }
        return { bytes: bytes, width: pixelW, height: pixelH };
      });
    });
  }
  function encodeCanvasClassic(canvas, quality) {
    return new Promise(function (resolve, reject) {
      var settled = false;
      var settle = function (bytes) { if (!settled) { settled = true; resolve(bytes); } };
      var fail = function (cause) {
        if (settled) return;
        settled = true;
        reject(generationError('encode', tr('El navegador no pudo exportar la imagen. Reintenta con menos resolución.', 'The browser could not export the image. Retry at a lower resolution.'), cause));
      };
      var fallback = function (cause) {
        try {
          var dataUrl = canvas.toDataURL('image/jpeg', quality);
          if (!dataUrl || String(dataUrl).indexOf('data:') !== 0) throw new Error('toDataURL vacío');
          settle(dataUrlBytes(dataUrl));
        } catch (e) { fail(e || cause); }
      };
      if (typeof canvas.convertToBlob === 'function') {
        try {
          canvas.convertToBlob({ type: 'image/jpeg', quality: quality }).then(function (blob) {
            if (!blob || typeof blob.arrayBuffer !== 'function') { fallback(); return; }
            blob.arrayBuffer().then(function (buf) { settle(new Uint8Array(buf)); }, fallback);
          }, fallback);
          return;
        } catch (e) { /* usa toBlob */ }
      }
      if (typeof canvas.toBlob !== 'function' || typeof Blob !== 'function') { fallback(); return; }
      try {
        canvas.toBlob(function (blob) {
          if (!blob || typeof blob.arrayBuffer !== 'function') { fallback(); return; }
          blob.arrayBuffer().then(function (buf) { settle(new Uint8Array(buf)); }, fallback);
        }, 'image/jpeg', quality);
      } catch (e) { fallback(e); }
    });
  }
  // PNG: alternativa cuando el JPEG del PDF falla (codificador o memoria).
  function encodeCanvasPng(canvas) {
    return new Promise(function (resolve, reject) {
      var settled = false;
      var done = function (blob) {
        if (settled) return;
        if (!blob) { fromDataUrl(); return; }
        settled = true;
        resolve(blob);
      };
      var fromDataUrl = function () {
        if (settled) return;
        try {
          var dataUrl = canvas.toDataURL('image/png');
          if (!dataUrl || String(dataUrl).indexOf('data:') !== 0) throw new Error('toDataURL vacío');
          var bytes = dataUrlBytes(dataUrl);
          if (typeof Blob !== 'function') throw new Error('sin Blob');
          settled = true;
          resolve(new Blob([bytes], { type: 'image/png' }));
        } catch (e) {
          settled = true;
          reject(generationError('encode', tr('El navegador no pudo exportar el PNG.', 'The browser could not export the PNG.'), e));
        }
      };
      if (typeof canvas.convertToBlob === 'function') {
        try {
          canvas.convertToBlob({ type: 'image/png' }).then(function (blob) { done(blob); }, function () { fromDataUrl(); });
          return;
        } catch (e) { /* usa toBlob */ }
      }
      if (typeof canvas.toBlob === 'function' && typeof Blob === 'function') {
        try {
          canvas.toBlob(function (blob) { done(blob); }, 'image/png');
          return;
        } catch (e) { /* usa toDataURL */ }
      }
      fromDataUrl();
    });
  }
  // ── Raster sin pérdida (calidad PNG) ──
  // El PDF no acepta el archivo PNG tal cual: el flujo de una imagen PDF es
  // RGB comprimido con zlib. `CompressionStream('deflate')` produce justo ese
  // formato, así que una hoja de 300 DPI viaja sin artefactos JPEG y sigue
  // siendo un único XObject FlateDecode.
  function canvasRgbBytes(canvas) {
    var w = canvas.width, h = canvas.height;
    var g = null;
    try { g = canvas.getContext('2d'); } catch (e) { g = null; }
    if (!g) throw generationError('canvas', tr('El navegador no puede leer el lienzo del PDF.', 'The browser cannot read the PDF canvas.'));
    var data;
    try { data = g.getImageData(0, 0, w, h).data; } catch (e) {
      throw generationError('memory', tr('No hay memoria suficiente para leer el lienzo del PDF.', 'Not enough memory to read the PDF canvas.'), e);
    }
    var out = new Uint8Array(w * h * 3);
    for (var i = 0, j = 0; i < data.length; i += 4) {
      out[j++] = data[i]; out[j++] = data[i + 1]; out[j++] = data[i + 2];
    }
    return out;
  }
  function deflateBytes(bytes) {
    return new Promise(function (resolve) {
      if (typeof CompressionStream !== 'function' || typeof Blob !== 'function' || typeof Response !== 'function') {
        resolve(null);
        return;
      }
      try {
        var stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
        new Response(stream).arrayBuffer().then(function (buf) {
          resolve(new Uint8Array(buf));
        }, function () { resolve(null); });
      } catch (e) { resolve(null); }
    });
  }
  function encodeCanvasLossless(canvas) {
    var rgb;
    try { rgb = canvasRgbBytes(canvas); } catch (e) { return Promise.resolve(null); }
    return deflateBytes(rgb).then(function (z) {
      return (z && z.length) ? { bytes: z, filter: 'FlateDecode' } : null;
    });
  }
  function svgToLossless(svg, pixelW, pixelH, cancelled, overlay) {
    return loadSvgImage(svg, cancelled).then(function (img) {
      if (isCancelled(cancelled)) throw abortError();
      return paintSvgToCanvas(img, pixelW, pixelH, overlay);
    }).then(function (canvas) {
      if (isCancelled(cancelled)) throw abortError();
      return encodeCanvasLossless(canvas);
    }).then(function (encoded) {
      if (isCancelled(cancelled)) throw abortError();
      if (!encoded) return null;
      return { bytes: encoded.bytes, width: pixelW, height: pixelH, filter: encoded.filter };
    });
  }
  // Elige el codificador del raster de respaldo: Flate sin pérdida para «Alta
  // calidad» y JPEG para «Vectorial»/«Borrador». Si el navegador no soporta
  // `CompressionStream`, se conserva la resolución alta con JPEG en lugar de
  // dejar al usuario sin PDF.
  function svgToRaster(svg, pixelW, pixelH, cancelled, overlay, payload, mode) {
    if (mode && mode.format === 'flate') {
      return svgToLossless(svg, pixelW, pixelH, cancelled, overlay).then(function (page) {
        if (page) return page;
        return svgToJpeg(svg, pixelW, pixelH, cancelled, overlay, payload).then(function (jpg) {
          jpg.filter = 'DCTDecode';
          jpg.losslessFallback = true;
          return jpg;
        });
      });
    }
    return svgToJpeg(svg, pixelW, pixelH, cancelled, overlay, payload).then(function (jpg) {
      jpg.filter = 'DCTDecode';
      return jpg;
    });
  }
  // Resolución de la hoja rasterizada según el modo. El tamaño base de cada
  // plantilla es el histórico (2×/2.2× píxeles CSS); el modo se expresa en DPI
  // reales sobre el papel (`pw` está en puntos).
  function rasterFactor(tpl, mode, scaleFactor) {
    var base = Math.max(1, tpl.w * tpl.scale);
    var target = (mode && mode.dpi) ? (tpl.pw / 72) * mode.dpi : base;
    var retry = (typeof scaleFactor === 'number' && scaleFactor > 0) ? Math.min(1, scaleFactor) : 1;
    return (target / base) * retry;
  }
  async function buildPngArtifact(tpl, opts, onStatus, cancelled, scaleFactor) {
    if (isCancelled(cancelled)) throw abortError();
    var ctx = state.ctx;
    if (!ctx) throw generationError('empty', tr('No hay mapa para exportar.', 'There is no map to export.'));
    // Nunca generar un PDF en blanco: si el encuadre elegido no deja ningún
    // elemento se explica y se ofrece volver al mapa completo.
    if (!ctx.feats.length) throw generationError('empty', emptyDataMessage(ctx));
    var points = plainPointLayers(ctx.geo);
    var densePoints = points.count >= CANVAS_POINTS_MIN;
    var layout = null;
    var renderOpts = {};
    Object.keys(opts || {}).forEach(function (k) { renderOpts[k] = opts[k]; });
    if (densePoints) {
      renderOpts.skipPoints = true;
      renderOpts.onLayout = function (p, rect) { layout = { p: p, rect: rect }; };
    }
    if (onStatus) onStatus(tr('Preparando la página…', 'Preparing page…'));
    var svg = buildSvg(ctx, tpl, renderOpts);
    var factor = scaleFactor || 1;
    var pixelW = Math.max(320, Math.round(tpl.w * tpl.scale * factor));
    var pixelH = Math.max(320, Math.round(tpl.h * tpl.scale * factor));
    var scale = pixelW / tpl.w;
    var overlay = null;
    if (densePoints && layout) {
      overlay = function (g) { return drawPointLayers(g, points.layers, layout.p, layout.rect, scale, cancelled); };
    }
    var img = await loadSvgImage(svg, cancelled);
    if (isCancelled(cancelled)) throw abortError();
    var canvas = await paintSvgToCanvas(img, pixelW, pixelH, overlay);
    if (isCancelled(cancelled)) throw abortError();
    var blob = await encodeCanvasPng(canvas);
    if (isCancelled(cancelled)) throw abortError();
    return { blob: blob, filename: slugify(ctx.title) + '-mana-maps.png' };
  }
  function dataUrlBytes(dataUrl) {
    var b64 = dataUrl.split(',')[1] || '';
    var bin = atob(b64);
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  // ── PDF vectorial ──
  // jsPDF + svg2pdf convierten el SVG de la plantilla en primitivas PDF
  // (paths, rectángulos, gradientes y texto real), no en una imagen. Así el
  // texto es seleccionable/buscable y el mapa sigue nítido al ampliar. Las
  // fuentes DM Sans/DM Mono se embeben desde /fonts para no depender de las
  // fuentes instaladas en el sistema; si los recursos no cargan, jsPDF usa
  // Helvetica y el PDF sigue siendo válido.
  var PDF_FONTS = [
    { file: 'dm-sans-400.ttf', family: 'DM Sans', style: 'normal' },
    { file: 'dm-sans-500.ttf', family: 'DM Sans', style: '500normal' },
    { file: 'dm-sans-600.ttf', family: 'DM Sans', style: '600normal' },
    { file: 'dm-sans-700.ttf', family: 'DM Sans', style: 'bold' },
    { file: 'dm-sans-800.ttf', family: 'DM Sans', style: '800normal' },
    { file: 'dm-mono-400.ttf', family: 'DM Mono', style: 'normal' },
    { file: 'dm-mono-500.ttf', family: 'DM Mono', style: '500normal' },
    { file: 'dm-mono-500.ttf', family: 'DM Mono', style: '600normal' }
  ];
  var pdfFontCache = Object.create(null);
  function canBuildVectorPdf() {
    return !!(typeof window !== 'undefined' && window.jspdf && typeof window.jspdf.jsPDF === 'function' &&
      window.svg2pdf && typeof window.svg2pdf.svg2pdf === 'function' && typeof DOMParser === 'function');
  }
  function bytesToBase64(bytes) {
    var out = '';
    for (var i = 0; i < bytes.length; i += 8192) {
      out += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
    }
    return btoa(out);
  }
  function pdfFontBase64(file) {
    if (!pdfFontCache[file]) {
      pdfFontCache[file] = fetch('/fonts/' + file).then(function (res) {
        if (!res.ok) throw new Error('font ' + res.status);
        return res.arrayBuffer();
      }).then(function (buf) {
        return bytesToBase64(new Uint8Array(buf));
      });
      pdfFontCache[file].catch(function () { delete pdfFontCache[file]; });
    }
    return pdfFontCache[file];
  }
  // Solo se embeben las variantes que la hoja usa de verdad: cada TTF añade
  // ~10 KB al PDF y una plantilla sencilla no necesita las ocho. Se recorre el
  // SVG ya compuesto (con los pesos de los `<tspan>`, que heredan la familia
  // del `<text>` contenedor) y se descartan las variantes sin texto.
  function usedPdfFonts(svg) {
    var used = Object.create(null);
    used['DM Sans|normal'] = true; // peso 400 por defecto
    var textRe = /<text\b([^>]*)>([\s\S]*?)<\/text>/g;
    var m;
    while ((m = textRe.exec(svg))) {
      var attrs = m[1];
      var body = m[2];
      var famMatch = /font-family="([^"]*)"/.exec(attrs);
      var family = famMatch && /DM Mono/i.test(famMatch[1]) ? 'DM Mono' : 'DM Sans';
      var weights = [];
      var selfWeight = /font-weight="(\d+)"/.exec(attrs);
      if (selfWeight) weights.push(selfWeight[1]);
      var spanRe = /<tspan\b([^>]*)>/g;
      var span;
      while ((span = spanRe.exec(body))) {
        var w = /font-weight="(\d+)"/.exec(span[1]);
        if (w) weights.push(w[1]);
      }
      if (!selfWeight && !weights.length) weights.push('400');
      for (var i = 0; i < weights.length; i++) {
        used[family + '|' + weights[i]] = true;
      }
    }
    return PDF_FONTS.filter(function (f) {
      var weight = f.style === 'normal' ? '400'
        : f.style === 'bold' ? '700'
          : f.style.replace('normal', '');
      return used[f.family + '|' + weight] === true;
    });
  }
  async function registerPdfFonts(doc, svg) {
    var fonts = svg ? usedPdfFonts(svg) : PDF_FONTS;
    try {
      for (var i = 0; i < fonts.length; i++) {
        var f = fonts[i];
        doc.addFileToVFS(f.file, await pdfFontBase64(f.file));
        doc.addFont(f.file, f.family, f.style);
      }
      return true;
    } catch (e) {
      // Sin fuentes embebidas se sigue con las base-14 de jsPDF.
      return false;
    }
  }
  function slugFilename(ctx) {
    return slugify(ctx.title) + '-mana-maps.pdf';
  }
  // Metadatos y preparación para imprenta. El título, el asunto, el autor, las
  // palabras clave y la fecha viajan en el diccionario /Info del PDF (o en
  // `setProperties` de jsPDF en la ruta vectorial). La página no lleva sangrado
  // ni marcas de corte: `MediaBox`, `TrimBox` y `BleedBox` coinciden, de modo
  // que «Imprimir al 100 %» reproduce el arte sin recortes ni reescalado.
  function pdfDateString(date) {
    var d = date || new Date();
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return 'D:' + d.getUTCFullYear() + p(d.getUTCMonth() + 1) + p(d.getUTCDate()) +
      p(d.getUTCHours()) + p(d.getUTCMinutes()) + p(d.getUTCSeconds()) + 'Z';
  }
  function pdfMetadata(ctx, tpl) {
    ctx = ctx || {};
    var title = ctx.title || 'Maña Maps';
    var subject = [];
    if (ctx.subtitle) subject.push(ctx.subtitle);
    if (ctx.description) subject.push(ctx.description);
    if (tpl) subject.push(templateName(tpl) + ' · ' + tpl.size);
    var keywords = [title, ctx.legend && ctx.legend.title, ctx.source, formatDateLabel(ctx.date),
      ctx.description, tpl && tpl.size].filter(Boolean);
    return {
      title: title,
      subject: subject.join(' · '),
      author: ctx.author || 'Maña Maps',
      creator: 'Maña Maps',
      producer: 'Maña Maps PDF Studio',
      keywords: keywords.join(', '),
      lang: lang() === 'en' ? 'en' : 'es',
      creationDate: new Date()
    };
  }
  // ── Preparación de imprenta: sangrado y marcas de corte ──
  // El sangrado (3 mm) amplía el arte por los cuatro lados y el trimBox
  // conserva el tamaño nominal. Las marcas de corte viven fuera del bleedBox,
  // en un margen blanco de 4 mm, para que no entren en el área impresa.
  var BLEED_MM = 3;
  var CROP_MARK_MM = 4;
  function printLayoutFor(tpl, opts) {
    var bleed = !!(opts && opts.bleed);
    var cropMarks = !!(opts && opts.cropMarks);
    var pxPerPt = tpl.w / tpl.pw;
    if (!bleed && !cropMarks) {
      return { bleed: false, cropMarks: false, artTpl: tpl, outerTpl: tpl, boxes: null,
        pxPerPt: pxPerPt, bleedCss: 0, markCss: 0, bleedPt: 0, markPt: 0 };
    }
    var bleedPt = bleed ? BLEED_MM * 72 / 25.4 : 0;
    var markPt = cropMarks ? CROP_MARK_MM * 72 / 25.4 : 0;
    var bleedCss = bleedPt * pxPerPt;
    var markCss = markPt * pxPerPt;
    var pageScale = tpl.pageScale || 1;
    var artTpl = {};
    Object.keys(tpl).forEach(function (k) { artTpl[k] = tpl[k]; });
    artTpl.w = tpl.w + 2 * bleedCss;
    artTpl.h = tpl.h + 2 * bleedCss;
    artTpl.pw = tpl.pw + 2 * bleedPt;
    artTpl.ph = tpl.ph + 2 * bleedPt;
    artTpl.designW = tpl.designW + 2 * (bleedCss / pageScale);
    artTpl.designH = tpl.designH + 2 * (bleedCss / pageScale);
    var outerTpl = {};
    Object.keys(tpl).forEach(function (k) { outerTpl[k] = tpl[k]; });
    outerTpl.w = tpl.w + 2 * bleedCss + 2 * markCss;
    outerTpl.h = tpl.h + 2 * bleedCss + 2 * markCss;
    outerTpl.pw = tpl.pw + 2 * (bleedPt + markPt);
    outerTpl.ph = tpl.ph + 2 * (bleedPt + markPt);
    outerTpl.designW = tpl.designW + 2 * ((bleedCss + markCss) / pageScale);
    outerTpl.designH = tpl.designH + 2 * ((bleedCss + markCss) / pageScale);
    var offset = bleedPt + markPt;
    return {
      bleed: bleed, cropMarks: cropMarks, artTpl: artTpl, outerTpl: outerTpl,
      pxPerPt: pxPerPt, bleedCss: bleedCss, markCss: markCss,
      bleedPt: bleedPt, markPt: markPt,
      boxes: {
        trim: [offset, offset, offset + tpl.pw, offset + tpl.ph],
        bleed: [markPt, markPt, markPt + tpl.pw + 2 * bleedPt, markPt + tpl.ph + 2 * bleedPt]
      }
    };
  }
  function pdfBoxObject(arr) {
    return { bottomLeftX: arr[0], bottomLeftY: arr[1], topRightX: arr[2], topRightY: arr[3] };
  }
  function cropMarksSvg(layout) {
    if (!layout || !layout.cropMarks) return '';
    var mark = layout.markCss;
    if (!(mark > 0)) return '';
    var mediaW = layout.outerTpl.w;
    var mediaH = layout.outerTpl.h;
    var xL = mark + layout.bleedCss;
    var yT = mark + layout.bleedCss;
    var xR = xL + layout.artTpl.w - 2 * layout.bleedCss;
    var yB = yT + layout.artTpl.h - 2 * layout.bleedCss;
    var sw = (0.25 * layout.pxPerPt).toFixed(3);
    var d = [
      'M0 ' + yT.toFixed(2) + 'H' + mark.toFixed(2),
      'M' + (mediaW - mark).toFixed(2) + ' ' + yT.toFixed(2) + 'H' + mediaW.toFixed(2),
      'M0 ' + yB.toFixed(2) + 'H' + mark.toFixed(2),
      'M' + (mediaW - mark).toFixed(2) + ' ' + yB.toFixed(2) + 'H' + mediaW.toFixed(2),
      'M' + xL.toFixed(2) + ' 0V' + mark.toFixed(2),
      'M' + xL.toFixed(2) + ' ' + (mediaH - mark).toFixed(2) + 'V' + mediaH.toFixed(2),
      'M' + xR.toFixed(2) + ' 0V' + mark.toFixed(2),
      'M' + xR.toFixed(2) + ' ' + (mediaH - mark).toFixed(2) + 'V' + mediaH.toFixed(2)
    ];
    return '<path d="' + d.join('') + '" fill="none" stroke="#000000" stroke-width="' + sw + '"/>';
  }
  function wrapPrintSvg(svg, layout) {
    if (!layout || (!layout.bleed && !layout.cropMarks)) return svg;
    var mediaW = layout.outerTpl.w;
    var mediaH = layout.outerTpl.h;
    var inner = svg.replace(/^\s*<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
    return '<svg xmlns="http://www.w3.org/2000/svg" width="' + mediaW.toFixed(3) + '" height="' + mediaH.toFixed(3) +
      '" viewBox="0 0 ' + mediaW.toFixed(3) + ' ' + mediaH.toFixed(3) + '">' +
      '<rect width="' + mediaW.toFixed(3) + '" height="' + mediaH.toFixed(3) + '" fill="#ffffff"/>' +
      '<g transform="translate(' + layout.markCss.toFixed(3) + ' ' + layout.markCss.toFixed(3) + ')">' + inner + '</g>' +
      cropMarksSvg(layout) + '</svg>';
  }
  async function buildVectorPdf(svgs, tpl, ctx, cancelled, mode, boxes) {
    var list = Array.isArray(svgs) ? svgs : [svgs];
    // jsPDF serializa las coordenadas del PDF con `floatPrecision` (16 por
    // defecto). Con ese valor, el MediaBox de A4 sale como
    // `595.2799999999999727` en lugar de `595.28`: el tamaño interno es
    // correcto, pero el ruido de coma flotante ensucia el PDF y engorda cada
    // operador. Dos decimales (0,01 pt) mantienen la geometría y el texto
    // dentro de una tolerancia invisible y dejan el MediaBox limpio.
    // `format` es un array [ancho, alto]; jsPDF lo normaliza con la orientación
    // por defecto (portrait), así que hay que declararla o el Atlas (A4
    // horizontal) sale rotado a vertical.
    var orientation = tpl.pw > tpl.ph ? 'landscape' : 'portrait';
    var doc = new window.jspdf.jsPDF({ unit: 'pt', format: [tpl.pw, tpl.ph], orientation: orientation, floatPrecision: 2 });
    // Los marcadores (incluidos los emoji) ya viajan como SVG vectorial del
    // catálogo: no hace falta rasterizar ni depender de fuentes del sistema.
    await registerPdfFonts(doc, list.join('\n'));
    if (isCancelled(cancelled)) throw abortError();
    for (var i = 0; i < list.length; i++) {
      if (i > 0) doc.addPage([tpl.pw, tpl.ph], orientation);
      var parsed = new DOMParser().parseFromString(list[i], 'image/svg+xml');
      var root = parsed && parsed.documentElement;
      if (!root || root.nodeName.toLowerCase() !== 'svg' || (parsed.getElementsByTagName && parsed.getElementsByTagName('parsererror').length)) {
        throw generationError('svg', tr('No se pudo preparar el SVG vectorial del PDF.', 'Could not prepare the vector SVG for the PDF.'));
      }
      await window.svg2pdf.svg2pdf(root, doc, { x: 0, y: 0, width: tpl.pw, height: tpl.ph });
      if (isCancelled(cancelled)) throw abortError();
    }
    var meta = pdfMetadata(ctx, tpl);
    doc.setProperties({
      title: meta.title,
      subject: meta.subject,
      author: meta.author,
      creator: meta.creator,
      keywords: meta.keywords
    });
    if (typeof doc.setLanguage === 'function') doc.setLanguage(meta.lang || 'es');
    // jsPDF fija CreationDate aparte de las propiedades de texto.
    if (typeof doc.setCreationDate === 'function') doc.setCreationDate(meta.creationDate);
    // Cajas de recorte y sangrado: el MediaBox ya es la página ampliada; el
    // TrimBox conserva el tamaño nominal y el BleedBox los 3 mm pactados.
    if (boxes && typeof doc.internal.getPageInfo === 'function') {
      for (var pb = 0; pb < list.length; pb++) {
        try {
          var pi = doc.internal.getPageInfo(pb + 1);
          if (pi && pi.pageContext) {
            if (boxes.trim) pi.pageContext.trimBox = pdfBoxObject(boxes.trim);
            if (boxes.bleed) pi.pageContext.bleedBox = pdfBoxObject(boxes.bleed);
          }
        } catch (e) { /* sin cajas: la página sigue siendo válida */ }
      }
    }
    var blob;
    try { blob = doc.output('blob'); } catch (e) {
      var buf = doc.output('arraybuffer');
      blob = new Blob([buf], { type: 'application/pdf' });
    }
    var filename = slugFilename(ctx);
    var file = null;
    try { file = new File([blob], filename, { type: 'application/pdf' }); } catch (e) { file = null; }
    return { blob: blob, file: file, filename: filename };
  }

  // Cadenas del diccionario /Info. Si todo es ASCII se usa una cadena literal
  // con los escapes de PDF; con acentos (Maña, topónimos) se escribe UTF-16BE
  // con BOM en hexadecimal, que cualquier lector moderno interpreta.
  function pdfTextString(value) {
    var s = String(value == null ? '' : value);
    if (!s) return '()';
    var ascii = true;
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c < 32 || c > 126) { ascii = false; break; }
    }
    if (ascii) return '(' + s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)') + ')';
    var hex = 'FEFF';
    for (var j = 0; j < s.length; j++) hex += s.charCodeAt(j).toString(16).padStart(4, '0');
    return '<' + hex + '>';
  }
  function buildPdf(pages, metadata, boxes) {
    var enc = new TextEncoder();
    var N = pages.length;
    var meta = metadata || pdfMetadata(null, null);
    function boxStr(arr) {
      return '[' + arr[0].toFixed(2) + ' ' + arr[1].toFixed(2) + ' ' + arr[2].toFixed(2) + ' ' + arr[3].toFixed(2) + ']';
    }
    var total = 2 + N * 3;          // catálogo + árbol de páginas + 3 por página
    var totalObjects = total + 1;   // + diccionario /Info
    var infoNum = totalObjects;
    var objects = new Array(totalObjects);
    var kids = [];
    for (var i = 0; i < N; i++) kids.push((3 + i * 3) + ' 0 R');
    objects[0] = enc.encode('<< /Type /Catalog /Pages 2 0 R /Lang (' +
      ((meta && meta.lang) === 'en' ? 'en' : 'es') + ') >>');
    objects[1] = enc.encode('<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + N + ' >>');
    pages.forEach(function (pg, i) {
      var pageNum = 3 + i * 3;
      var imgNum = pageNum + 1;
      var contNum = pageNum + 2;
      var media = '[0 0 ' + pg.pw.toFixed(2) + ' ' + pg.ph.toFixed(2) + ']';
      // Sin extras (por defecto), el área de recorte (TrimBox) y la de
      // sangrado (BleedBox) son la página completa: un `MediaBox` limpio y
      // exacto hace que «imprimir al 100 %» salga a tamaño real. Con sangrado
      // o marcas de corte, las cajas se anidan dentro del MediaBox ampliado.
      var trim = boxes && boxes.trim ? boxStr(boxes.trim) : media;
      var bleed = boxes && boxes.bleed ? boxStr(boxes.bleed) : media;
      objects[pageNum - 1] = enc.encode('<< /Type /Page /Parent 2 0 R /MediaBox ' + media +
        ' /TrimBox ' + trim + ' /BleedBox ' + bleed +
        ' /Resources << /XObject << /Im0 ' + imgNum + ' 0 R >> >> /Contents ' + contNum + ' 0 R >>');

      // JPEG para el raster histórico y FlateDecode (RGB sin pérdida, calidad
      // PNG) para «Alta calidad»: la página no lleva artefactos de compresión.
      var filter = pg.filter === 'FlateDecode' ? 'FlateDecode' : 'DCTDecode';
      var imgHead = enc.encode('<< /Type /XObject /Subtype /Image /Width ' + pg.width + ' /Height ' + pg.height +
        ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /' + filter + ' /Length ' + pg.bytes.length + ' >>\nstream\n');
      var imgTail = enc.encode('\nendstream');
      var imgBody = new Uint8Array(imgHead.length + pg.bytes.length + imgTail.length);
      imgBody.set(imgHead, 0); imgBody.set(pg.bytes, imgHead.length); imgBody.set(imgTail, imgHead.length + pg.bytes.length);
      objects[imgNum - 1] = imgBody;

      var content = 'q\n' + pg.pw.toFixed(2) + ' 0 0 ' + pg.ph.toFixed(2) + ' 0 0 cm\n/Im0 Do\nQ\n';
      var contBytes = enc.encode(content);
      var contHead = enc.encode('<< /Length ' + contBytes.length + ' >>\nstream\n');
      var contTail = enc.encode('\nendstream');
      var contBody = new Uint8Array(contHead.length + contBytes.length + contTail.length);
      contBody.set(contHead, 0); contBody.set(contBytes, contHead.length); contBody.set(contTail, contHead.length + contBytes.length);
      objects[contNum - 1] = contBody;
    });
    var created = pdfDateString(meta.creationDate);
    objects[infoNum - 1] = enc.encode('<< /Title ' + pdfTextString(meta.title) +
      ' /Author ' + pdfTextString(meta.author) +
      ' /Subject ' + pdfTextString(meta.subject) +
      ' /Keywords ' + pdfTextString(meta.keywords) +
      ' /Creator ' + pdfTextString(meta.creator) +
      ' /Producer ' + pdfTextString(meta.producer) +
      ' /CreationDate ' + pdfTextString(created) +
      ' /ModDate ' + pdfTextString(created) + ' >>');

    var parts = [], offsets = [], pos = 0;
    function push(part) {
      var bytes = (typeof part === 'string') ? enc.encode(part) : part;
      parts.push(bytes);
      pos += bytes.length;
    }
    push('%PDF-1.4\n');
    for (var k = 0; k < totalObjects; k++) {
      offsets[k] = pos;
      push((k + 1) + ' 0 obj\n');
      push(objects[k]);
      push('\nendobj\n');
    }
    var xrefStart = pos;
    var xref = 'xref\n0 ' + (totalObjects + 1) + '\n0000000000 65535 f \n';
    for (var m = 0; m < totalObjects; m++) xref += String(offsets[m]).padStart(10, '0') + ' 00000 n \n';
    push(xref);
    push('trailer\n<< /Size ' + (totalObjects + 1) + ' /Root 1 0 R /Info ' + infoNum + ' 0 R >>\nstartxref\n' + xrefStart + '\n%%EOF');
    return new Blob(parts, { type: 'application/pdf' });
  }
  function downloadBlob(blob, filename) {
    try {
      if (window.ManaShareCard && typeof window.ManaShareCard.downloadBlob === 'function') {
        window.ManaShareCard.downloadBlob(blob, filename);
        return;
      }
    } catch (e) { /* cae al ancla propia */ }
    var a = document.createElement('a');
    a.download = filename || 'mapa.pdf';
    document.body.appendChild(a);
    try {
      if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        a.href = URL.createObjectURL(blob);
        a.click(); a.remove();
        setTimeout(function () { revokeUrl(a.href); }, 6000);
        return;
      }
    } catch (e) { /* sin blob URL: se prueba con data URL */ }
    // Último recurso sin `URL.createObjectURL` (modo privado antiguo, iOS):
    // FileReader convierte el blob en data URL descargable.
    if (typeof FileReader === 'function') {
      var reader = new FileReader();
      reader.onload = function () {
        try {
          a.href = String(reader.result || '');
          a.click(); a.remove();
        } catch (e) { a.remove(); }
      };
      reader.onerror = function () { a.remove(); };
      try { reader.readAsDataURL(blob); return; } catch (e) { /* sin FileReader */ }
    }
    a.remove();
    throw generationError('download', tr('El navegador no pudo iniciar la descarga.', 'The browser could not start the download.'));
  }

  // Web Share con archivos (iOS/Android y navegadores compatibles). Se prueba
  // con un PDF diminuto para decidir si se ofrece «Compartir PDF» sin tener
  // que construir el documento; si no hay soporte queda la descarga normal.
  function canSharePdfFile(file) {
    try {
      if (typeof navigator === 'undefined' || typeof navigator.share !== 'function' ||
          typeof navigator.canShare !== 'function' || typeof File !== 'function') return false;
      var probe = file || new File([new Uint8Array(1)], 'mapa.pdf', { type: 'application/pdf' });
      return !!navigator.canShare({ files: [probe] });
    } catch (e) { return false; }
  }

  // ── Puntos densos sobre el canvas ──
  // Rasterizar 70.000 marcas dentro del SVG cuesta ~0,6 s y congela la
  // interfaz (antenas-moviles-espana). Por encima del umbral los puntos se
  // pintan con dos rellenos circulares por capa directamente sobre el canvas
  // del JPEG: mismo aspecto y sin decodificar un SVG de varios megabytes.
  var CANVAS_POINTS_MIN = 3000;
  function plainPointLayers(geo) {
    var layers = [], total = 0;
    (geo && geo.features || []).forEach(function (f) {
      var pr = f.properties || {};
      if (pr._manaGroupHidden) return;
      var g = f.geometry;
      if (!g || (g.type !== 'Point' && g.type !== 'MultiPoint')) return;
      if (markerEmoji(pr) || markerHasVector(pr)) return;
      var pts = g.type === 'Point' ? [g.coordinates] : g.coordinates;
      var kept = [];
      for (var i = 0; i < (pts || []).length; i++) {
        var c = pts[i];
        if (!c || typeof c[0] !== 'number' || typeof c[1] !== 'number') continue;
        kept.push(c);
      }
      if (!kept.length) return;
      total += kept.length;
      layers.push({ coords: kept, color: featureColor(f), opacity: featureOpacity(f) });
    });
    return { layers: layers, count: total };
  }
  function pointCoords(layer, p, rect, scale, ox, oy) {
    var out = [];
    ox = ox || 0; oy = oy || 0;
    var x0 = rect.x * scale + ox, x1 = (rect.x + rect.w) * scale + ox;
    var y0 = rect.y * scale + oy, y1 = (rect.y + rect.h) * scale + oy;
    var pad = 8 * scale;
    var pts = layer.coords;
    for (var i = 0; i < pts.length; i++) {
      var x = p.tx(wrapLonNear(pts[i][0], p.lonCenter)) * scale + ox;
      var y = p.ty(mercY(pts[i][1])) * scale + oy;
      if (!isFinite(x) || !isFinite(y)) continue;
      if (x < x0 - pad || x > x1 + pad || y < y0 - pad || y > y1 + pad) continue;
      out.push(x, y);
    }
    return out;
  }
  function dotPath(xys, from, to, radius) {
    var path = new Path2D();
    for (var i = from; i < to; i += 2) {
      var x = xys[i], y = xys[i + 1];
      path.moveTo(x + radius, y);
      path.arc(x, y, radius, 0, Math.PI * 2);
    }
    return path;
  }
  function nextTick() {
    return new Promise(function (resolve) { setTimeout(resolve, 0); });
  }
  // Dos pasadas (aro blanco y núcleo de color) troceadas en lotes: la interfaz
  // sigue respondiendo aunque el mapa tenga decenas de miles de puntos.
  async function drawPointLayers(g, layers, p, rect, scale, cancelled, ox, oy) {
    var BATCH = 4000;
    var prepared = layers.map(function (layer) {
      return { xys: pointCoords(layer, p, rect, scale, ox, oy), color: layer.color, opacity: layer.opacity };
    });
    var pass = function (radius, color, opacity) {
      return prepared.reduce(function (chain, layer) {
        return chain.then(async function () {
          var lastYield = debugTime();
          for (var i = 0; i < layer.xys.length; i += BATCH * 2) {
            if (isCancelled(cancelled)) return;
            g.fillStyle = color || layer.color;
            g.globalAlpha = (opacity == null) ? layer.opacity : opacity;
            g.fill(dotPath(layer.xys, i, Math.min(i + BATCH * 2, layer.xys.length), radius * scale));
            if (debugTime() - lastYield >= 12) {
              await nextTick();
              lastYield = debugTime();
            }
          }
        });
      }, Promise.resolve());
    };
    await pass(3.35, '#ffffff', 1);
    await pass(2.1, null, null);
    g.globalAlpha = 1;
  }

  async function buildPdfArtifact(tpl, opts, onStatus, cancelled, scaleFactor) {
    if (isCancelled(cancelled)) throw abortError();
    // Contexto fijado al empezar: cerrar el modal lo vacía y la generación en
    // curso debe terminar con su propia copia, nunca leer estado liberado.
    var ctx = state.ctx;
    if (!ctx) throw generationError('empty', tr('No hay mapa para exportar.', 'There is no map to export.'));
    if (!ctx.feats.length) throw generationError('empty', emptyDataMessage(ctx));
    var points = plainPointLayers(ctx.geo);
    var densePoints = points.count >= CANVAS_POINTS_MIN;
    var mode = qualityMode((opts && opts.quality) || state.quality);
    // Preparación de imprenta: sin extras las plantillas se componen tal cual;
    // con sangrado se amplía el arte 3 mm por lado y con marcas de corte se
    // añade un margen blanco exterior con las guías vectoriales.
    var print = printLayoutFor(tpl, opts || {});
    var flexTpl = print.artTpl;
    var pageTpl = print.outerTpl;
    var layout = null;
    var renderOpts = {};
    Object.keys(opts || {}).forEach(function (k) { renderOpts[k] = opts[k]; });
    if (densePoints) {
      renderOpts.skipPoints = true;
      renderOpts.onLayout = function (p, rect) { layout = { p: p, rect: rect }; };
    }
    if (onStatus) onStatus(tr('Preparando la página…', 'Preparing page…'));
    var buildStart = debugTime();
    var svgs = buildSvgPages(ctx, flexTpl, renderOpts);
    if (print.bleed || print.cropMarks) {
      svgs = svgs.map(function (one) { return wrapPrintSvg(one, print); });
    }
    var buildBytes = svgs.reduce(function (sum, one) { return sum + one.length; }, 0);
    debugPatch({ buildMs: Math.round((debugTime() - buildStart) * 10) / 10, buildBytes: buildBytes, pages: svgs.length, geometry: lastGeometryStats,
      bleed: print.bleed, cropMarks: print.cropMarks });

    // Ruta preferente: PDF vectorial. Se descarta en mapas densos (miles de
    // marcas harían un contenido enorme; su optimización es una tarea aparte),
    // en «Borrador» (se busca el archivo más ligero) y, si jsPDF/svg2pdf no
    // están cargados o fallan, cae al raster del modo elegido.
    if (!densePoints && mode.preferVector && canBuildVectorPdf()) {
      try {
        var vectorStart = debugTime();
        var vector = await buildVectorPdf(svgs, pageTpl, ctx, cancelled, mode, print.boxes);
        debugPatch({ vector: true, vectorMs: Math.round((debugTime() - vectorStart) * 10) / 10,
          quality: mode.id, rasterFormat: null, rasterDpi: null });
        return vector;
      } catch (e) {
        if (isCancelled(cancelled) || (e && e.name === 'AbortError')) throw e;
        debugPatch({ vector: false, vectorReason: errorReason(e) });
      }
    }

    if (onStatus) onStatus(tr('Preparando la página…', 'Preparing page…'));
    var factor = rasterFactor(pageTpl, mode, scaleFactor);
    var pixelW = Math.max(320, Math.round(pageTpl.w * pageTpl.scale * factor));
    var pixelH = Math.max(320, Math.round(pageTpl.h * pageTpl.scale * factor));
    var hasPrintWrap = print.bleed || print.cropMarks;
    // Los puntos densos se pintan sobre el lienzo final: con sangrado/marcas
    // hay que sumar la escala de diseño y el desplazamiento del margen.
    var scale = hasPrintWrap
      ? (tpl.pageScale || 1) * pixelW / pageTpl.w
      : pixelW / pageTpl.w;
    var offsetX = hasPrintWrap ? print.markCss * pixelW / pageTpl.w : 0;
    var offsetY = offsetX;
    var overlay = null, payload = null;
    if (densePoints && layout) {
      // El worker recibe las coordenadas ya proyectadas: no repite la
      // proyección y el hilo principal solo transfiere búferes.
      overlay = function (g) { return drawPointLayers(g, points.layers, layout.p, layout.rect, scale, cancelled, offsetX, offsetY); };
      payload = { scale: scale, layers: points.layers.map(function (l) {
        return { color: l.color, opacity: l.opacity, xy: new Float32Array(pointCoords(l, layout.p, layout.rect, scale, offsetX, offsetY)) };
      }) };
    }
    var rasterStart = debugTime();
    var rasterPages = [];
    var page = null;
    for (var pi = 0; pi < svgs.length; pi++) {
      var isLast = pi === svgs.length - 1;
      page = await svgToRaster(svgs[pi], pixelW, pixelH, cancelled, isLast ? overlay : null, isLast ? payload : null, mode);
      rasterPages.push({
        pw: pageTpl.pw, ph: pageTpl.ph,
        width: page.width, height: page.height,
        bytes: page.bytes,
        filter: page.filter
      });
    }
    debugPatch({
      rasterMs: Math.round((debugTime() - rasterStart) * 10) / 10,
      canvasPoints: overlay ? points.count : 0,
      scaleFactor: factor,
      quality: mode.id,
      rasterFormat: page && page.filter === 'FlateDecode' ? 'flate' : 'jpeg',
      rasterDpi: Math.round(pixelW / pageTpl.pw * 72),
      rasterWidth: pixelW,
      rasterHeight: pixelH,
      losslessFallback: !!(page && page.losslessFallback)
    });
    if (isCancelled(cancelled)) throw abortError();
    if (onStatus) onStatus(tr('Construyendo el PDF…', 'Building PDF…'));
    var blob;
    try {
      blob = buildPdf(rasterPages, pdfMetadata(ctx, tpl), print.boxes);
    } catch (e) {
      throw generationError('pdf', tr('No se pudo ensamblar el PDF.', 'Could not assemble the PDF.'), e);
    }
    var filename = slugify(ctx.title) + '-mana-maps.pdf';
    var file = null;
    try { file = new File([blob], filename, { type: 'application/pdf' }); } catch (e) { file = null; }
    return { blob: blob, file: file, filename: filename };
  }

  // ── Modal ──
  function ensureModal() {
    var existing = document.getElementById('pdfx-modal');
    if (existing) {
      // Si el idioma cambió con el modal cerrado, se reconstruye para que
      // plantillas, papeles y textos estáticos no mezclen idiomas.
      if (existing.getAttribute('data-pdfx-lang') === lang() || !existing.hidden) return existing;
      existing.remove();
    }
    var wrap = document.createElement('div');
    wrap.id = 'pdfx-modal';
    wrap.className = 'pdfx-overlay';
    wrap.setAttribute('data-pdfx-lang', lang());
    wrap.hidden = true;
    wrap.innerHTML =
      '<div class="pdfx-dialog" role="dialog" aria-modal="true" aria-labelledby="pdfx-title">' +
        '<div class="mana-modal-head pdfx-head">' +
          '<div class="mana-modal-head-main pdfx-head-main">' +
            '<div class="pdfx-head-copy"><h2 class="mana-modal-title pdfx-title" id="pdfx-title">' + icon('pdf') + esc(tr('Descargar PDF', 'Download PDF')) + '</h2>' +
            '<p class="mana-modal-sub" id="pdfx-sub" aria-live="polite">' + esc(headSummaryText()) + '</p></div>' +
          '</div>' +
          '<button type="button" class="mana-icon-btn pdfx-close" aria-label="' + esc(tr('Cerrar', 'Close')) + '">' + icon('close') + '</button>' +
        '</div>' +
        '<div class="pdfx-main">' +
          '<div class="pdfx-preview-wrap">' +
            '<div class="pdfx-preview" id="pdfx-preview">' + previewSkeletonHtml() + '</div>' +
            '<div class="pdfx-caption" id="pdfx-caption"></div>' +
            '<div class="pdfx-picker" id="pdfx-picker" hidden>' +
              '<div class="pdfx-picker-head">' +
                '<div><b>' + esc(tr('Selecciona la zona', 'Select the area')) + '</b><span>' +
                  esc(tr('Arrastra para dibujar la zona. Mayús mantiene la proporción de la plantilla; rueda o doble clic para zoom y Espacio o botón central para mover.',
                    'Drag to draw the area. Shift keeps the template ratio; scroll or double-click to zoom and Space or middle-click to pan.')) + '</span></div>' +
                '<div class="pdfx-picker-actions">' +
                  '<button type="button" class="mana-btn mana-btn--ghost mana-btn--sm pdfx-btn" data-picker-cancel>' + esc(tr('Cancelar', 'Cancel')) + '</button>' +
                  '<button type="button" class="mana-btn mana-btn--primary mana-btn--sm pdfx-btn" data-picker-apply disabled>' + icon('check') + esc(tr('Aplicar', 'Apply')) + '</button>' +
                '</div>' +
              '</div>' +
              '<div class="pdfx-picker-map" id="pdfx-picker-map" tabindex="0" role="group" aria-label="' +
                esc(tr('Zona del mapa. Flechas para mover la selección, Mayúsculas más flechas para redimensionarla, más y menos para zoom, Intro para aplicar.',
                  'Map area. Arrow keys move the selection, Shift plus arrows resize it, plus and minus zoom, Enter applies it.')) + '">' +
                '<div class="pdfx-picker-canvas" id="pdfx-picker-canvas"></div>' +
                '<div class="pdfx-picker-sel" id="pdfx-picker-sel" hidden>' +
                  ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map(function (h) {
                    return '<span class="pdfx-picker-handle" data-handle="' + h + '"></span>';
                  }).join('') +
                '</div>' +
                '<div class="pdfx-picker-frame" id="pdfx-picker-frame" hidden aria-hidden="true">' +
                  '<span class="pdfx-picker-safe"></span>' +
                  '<span class="pdfx-picker-frame-label" id="pdfx-picker-frame-label"></span>' +
                '</div>' +
                '<button type="button" class="pdfx-picker-recenter" id="pdfx-picker-recenter" hidden>' +
                  icon('crop') + '<span>' + esc(tr('Centrar zona', 'Center area')) + '</span></button>' +
                '<div class="pdfx-picker-zoom" role="group" aria-label="' + esc(tr('Zoom del encuadre', 'Frame zoom')) + '">' +
                  '<button type="button" class="mana-icon-btn pdfx-zoom-btn" data-picker-zoom="out" aria-label="' + esc(tr('Alejar', 'Zoom out')) + '">' + icon('minus') + '</button>' +
                  '<button type="button" class="mana-icon-btn pdfx-zoom-btn" data-picker-zoom="reset" aria-label="' + esc(tr('Reiniciar zoom', 'Reset zoom')) + '" disabled>' + icon('reset') + '</button>' +
                  '<button type="button" class="mana-icon-btn pdfx-zoom-btn" data-picker-zoom="in" aria-label="' + esc(tr('Acercar', 'Zoom in')) + '">' + icon('plus') + '</button>' +
                '</div>' +
              '</div>' +
              '<p class="pdfx-picker-warning" id="pdfx-picker-warning" role="status" aria-live="polite" aria-atomic="true"></p>' +
              '<div class="pdfx-picker-foot"><span id="pdfx-picker-note" role="status" aria-live="polite" aria-atomic="true">' +
                esc(tr('Ninguna zona seleccionada', 'No area selected')) + '</span>' +
                '<span class="pdfx-picker-foot-actions">' +
                  '<button type="button" class="pdfx-link pdfx-picker-preview-toggle" data-picker-preview aria-pressed="true">' +
                    icon('eye') + '<span>' + esc(tr('Ocultar vista previa', 'Hide preview')) + '</span></button>' +
                  '<button type="button" class="pdfx-link" data-picker-reset disabled>' + esc(tr('Limpiar zona', 'Clear area')) + '</button>' +
                '</span></div>' +
            '</div>' +
          '</div>' +
          '<div class="pdfx-side">' +
            '<div class="pdfx-side-inner">' +
              '<section class="pdfx-section">' +
                '<div class="pdfx-section-head">' +
                  '<span class="pdfx-label" id="pdfx-templates-label">' + esc(tr('Plantillas', 'Templates')) + '</span>' +
                  '<span class="pdfx-template-size" id="pdfx-template-size"></span>' +
                '</div>' +
                '<div class="pdfx-templates" role="radiogroup" aria-labelledby="pdfx-templates-label"></div>' +
              '</section>' +
              '<section class="pdfx-section">' +
                '<div class="pdfx-format">' +
                  '<label class="pdfx-field pdfx-paper-field"><span id="pdfx-paper-label">' + esc(tr('Tamaño', 'Size')) + '</span>' +
                    '<select id="pdfx-paper" class="pdfx-select" aria-labelledby="pdfx-paper-label">' +
                      PAPER_FORMATS.map(function (p) {
                        return '<option value="' + p.id + '">' + esc(paperLabel(p)) + '</option>';
                      }).join('') +
                    '</select></label>' +
                  '<div class="pdfx-orientation"><span class="pdfx-label" id="pdfx-orientation-label">' + esc(tr('Orientación', 'Orientation')) + '</span>' +
                    '<div class="mana-seg pdfx-seg pdfx-orientation-seg" role="group" aria-labelledby="pdfx-orientation-label">' +
                      '<button type="button" class="mana-seg-btn pdfx-seg-btn on" data-orientation="portrait" aria-pressed="true">' + esc(tr('Vertical', 'Portrait')) + '</button>' +
                      '<button type="button" class="mana-seg-btn pdfx-seg-btn" data-orientation="landscape" aria-pressed="false">' + esc(tr('Horizontal', 'Landscape')) + '</button>' +
                    '</div></div>' +
                '</div>' +
              '</section>' +
              '<section class="pdfx-section">' +
                '<div class="pdfx-frame">' +
                  '<div class="pdfx-area-head">' +
                    '<span class="pdfx-label" id="pdfx-area-label">' + esc(tr('Área', 'Area')) + '</span>' +
                    '<button type="button" class="pdfx-info" id="pdfx-area-info" aria-expanded="false" aria-controls="pdfx-frame-rule" aria-label="' +
                      esc(tr('Cómo se encuadra el PDF', 'How the PDF is framed')) + '">' + icon('info') + '</button>' +
                  '</div>' +
                  '<button type="button" class="pdfx-area-trigger" id="pdfx-area-trigger" aria-haspopup="menu" aria-expanded="false" aria-labelledby="pdfx-area-label">' +
                    '<span class="pdfx-area-glyph" id="pdfx-area-glyph" aria-hidden="true">' + icon('map') + '</span>' +
                    '<span class="pdfx-area-value" id="pdfx-area-value">' + esc(tr('Todo el mapa', 'Whole map')) + '</span>' +
                    '<span class="pdfx-area-chev" aria-hidden="true">' + icon('chevron') + '</span>' +
                  '</button>' +
                  '<div class="pdfx-area-menu" id="pdfx-area-menu" role="menu" aria-labelledby="pdfx-area-label" hidden>' +
                    '<button type="button" class="pdfx-area-item" role="menuitemradio" aria-checked="true" data-area="fit">' + icon('map') + '<span class="pdfx-area-item-text">' + esc(tr('Todo el mapa', 'Whole map')) + '</span></button>' +
                    '<button type="button" class="pdfx-area-item" id="pdfx-area-view" role="menuitemradio" aria-checked="false" data-area="view">' + icon('eye') + '<span class="pdfx-area-item-text">' + esc(tr('Vista actual', 'Current view')) + '</span></button>' +
                    '<button type="button" class="pdfx-area-item" id="pdfx-area-capture" data-area="capture">' + icon('eye') + '<span class="pdfx-area-item-text">' + esc(tr('Ajustar la vista…', 'Adjust the view…')) + '</span></button>' +
                    '<div class="pdfx-area-sep" id="pdfx-area-layers-sep" hidden></div>' +
                    '<div class="pdfx-area-heading" id="pdfx-area-layers-head" hidden>' + esc(tr('Capas', 'Layers')) + '</div>' +
                    '<div id="pdfx-area-layers"></div>' +
                    '<div class="pdfx-area-sep"></div>' +
                    '<button type="button" class="pdfx-area-item" role="menuitemradio" aria-checked="false" data-area="region">' + icon('crop') + '<span class="pdfx-area-item-text" id="pdfx-area-region-text">' + esc(tr('Dibujar una zona…', 'Draw an area…')) + '</span></button>' +
                  '</div>' +
                  '<p class="pdfx-hint pdfx-sr-only" id="pdfx-frame-hint" role="status" aria-live="polite" aria-atomic="true">' + esc(tr('Se usará todo el mapa.', 'The whole map will be used.')) + '</p>' +
                  '<p class="pdfx-frame-rule" id="pdfx-frame-rule" hidden>' +
                    esc(tr('Los elementos que tocan el encuadre cuentan enteros en leyenda, tabla y KPIs. Las etiquetas siguen el mismo criterio y solo se ocultan si no caben en el marco.',
                      'Items that touch the frame count in full in the legend, table and KPIs. Labels follow the same rule and are only hidden when they do not fit inside the frame.')) + '</p>' +
                '</div>' +
              '</section>' +
              '<section class="pdfx-section">' +
                '<div class="pdfx-content">' +
                  '<span class="pdfx-label">' + esc(tr('Contenido', 'Content')) + '</span>' +
                  '<div class="pdfx-options">' +
                    '<label class="mana-check pdfx-check pdfx-check-chip on"><input type="checkbox" id="pdfx-opt-legend" checked> <span class="pdfx-check-label">' + icon('legend') + esc(tr('Leyenda', 'Legend')) + '</span></label>' +
                    '<label class="mana-check pdfx-check pdfx-check-chip on"><input type="checkbox" id="pdfx-opt-logo" checked> <span class="pdfx-check-label">' + icon('logo') + esc(tr('Logo', 'Logo')) + '</span></label>' +
                    '<label class="mana-check pdfx-check pdfx-check-chip"><input type="checkbox" id="pdfx-opt-labels"> <span class="pdfx-check-label">' + icon('tag') + esc(tr('Etiquetas', 'Labels')) + '</span></label>' +
                    '<label class="mana-check pdfx-check pdfx-check-chip on"><input type="checkbox" id="pdfx-opt-notes" checked> <span class="pdfx-check-label">' + icon('notes') + esc(tr('Notas', 'Notes')) + '</span></label>' +
                    '<label class="mana-check pdfx-check pdfx-check-chip on"><input type="checkbox" id="pdfx-opt-table" checked> <span class="pdfx-check-label">' + icon('table') + esc(tr('Tabla de datos', 'Data table')) + '</span></label>' +
                    '<label class="mana-check pdfx-check pdfx-check-chip on"><input type="checkbox" id="pdfx-opt-scale" checked> <span class="pdfx-check-label">' + icon('scale') + esc(tr('Escala', 'Scale')) + '</span></label>' +
                    '<label class="mana-check pdfx-check pdfx-check-chip"><input type="checkbox" id="pdfx-opt-callouts"> <span class="pdfx-check-label">' + icon('target') + esc(tr('Callouts', 'Callouts')) + '</span></label>' +
                    '<label class="mana-check pdfx-check pdfx-check-chip on"><input type="checkbox" id="pdfx-opt-credit" checked> <span class="pdfx-check-label">' + icon('credit') + esc(tr('Atribución', 'Attribution')) + '</span></label>' +
                    '<label class="mana-check pdfx-check pdfx-check-chip"><input type="checkbox" id="pdfx-opt-qr"> <span class="pdfx-check-label">' + icon('qr') + esc(tr('QR', 'QR')) + '</span></label>' +
                  '</div>' +
                  '<div class="pdfx-density" id="pdfx-density" hidden>' +
                    '<span class="pdfx-density-label">' + esc(tr('Densidad de etiquetas', 'Label density')) + '</span>' +
                    '<div class="mana-seg pdfx-seg pdfx-density-seg" role="group" aria-label="' + esc(tr('Densidad de etiquetas', 'Label density')) + '">' +
                      '<button type="button" class="mana-seg-btn pdfx-seg-btn" data-density="none" aria-pressed="false">' + esc(tr('Ninguna', 'None')) + '</button>' +
                      '<button type="button" class="mana-seg-btn pdfx-seg-btn on" data-density="auto" aria-pressed="true">' + esc(tr('Automática', 'Auto')) + '</button>' +
                      '<button type="button" class="mana-seg-btn pdfx-seg-btn" data-density="all" aria-pressed="false">' + esc(tr('Todas', 'All')) + '</button>' +
                    '</div>' +
                  '</div>' +
                  '<div class="pdfx-callouts-config" id="pdfx-callouts-config" hidden>' +
                    '<label class="pdfx-callout-opt"><span>' + esc(tr('Criterio', 'Criterion')) + '</span>' +
                      '<select id="pdfx-callouts-mode" class="pdfx-select" aria-label="' + esc(tr('Criterio de los callouts', 'Callout criterion')) + '">' +
                        '<option value="top">' + esc(tr('Mayores', 'Highest')) + '</option>' +
                        '<option value="bottom">' + esc(tr('Menores', 'Lowest')) + '</option>' +
                      '</select></label>' +
                    '<label class="pdfx-callout-opt pdfx-callout-opt--count"><span>' + esc(tr('Cantidad', 'Count')) + '</span>' +
                      '<select id="pdfx-callouts-count" class="pdfx-select" aria-label="' + esc(tr('Cantidad de callouts', 'Number of callouts')) + '">' +
                        Array.apply(null, Array(AUTO_CALLOUT_MAX)).map(function (_, i) {
                          var n = i + AUTO_CALLOUT_MIN;
                          return '<option value="' + n + '">' + n + '</option>';
                        }).join('') +
                      '</select></label>' +
                    '<span class="pdfx-callout-note" id="pdfx-callouts-note" hidden>' +
                      esc(tr('Este mapa no tiene variable numérica para destacar.', 'This map has no numeric variable to highlight.')) +
                    '</span>' +
                  '</div>' +
                '</div>' +
              '</section>' +
              '<details class="pdfx-disclosure" id="pdfx-meta-wrap">' +
                '<summary>' + esc(tr('Metadatos', 'Metadata')) + '</summary>' +
                '<div class="pdfx-disclosure-body">' +
                  '<div class="pdfx-meta" id="pdfx-meta">' +
                    '<div class="pdfx-meta-head">' +
                      '<button type="button" class="pdfx-link pdfx-meta-reset" id="pdfx-meta-reset">' + esc(tr('Restablecer', 'Reset')) + '</button>' +
                    '</div>' +
                    '<div class="pdfx-meta-grid">' +
                      '<label class="pdfx-field pdfx-meta-full"><span>' + esc(tr('Título', 'Title')) + '</span>' +
                        '<input type="text" id="pdfx-meta-title" class="pdfx-input" maxlength="120" autocomplete="off"></label>' +
                      '<label class="pdfx-field pdfx-meta-full"><span>' + esc(tr('Subtítulo', 'Subtitle')) + '</span>' +
                        '<input type="text" id="pdfx-meta-subtitle" class="pdfx-input" maxlength="180" autocomplete="off"></label>' +
                      '<label class="pdfx-field pdfx-meta-full"><span>' + esc(tr('Descripción', 'Description')) + '</span>' +
                        '<textarea id="pdfx-meta-description" class="pdfx-input pdfx-textarea" rows="2" maxlength="320"></textarea></label>' +
                      '<label class="pdfx-field"><span>' + esc(tr('Fuente', 'Source')) + '</span>' +
                        '<input type="text" id="pdfx-meta-source" class="pdfx-input" maxlength="180" autocomplete="off"></label>' +
                      '<label class="pdfx-field"><span>' + esc(tr('Año', 'Year')) + '</span>' +
                        '<input type="text" id="pdfx-meta-year" class="pdfx-input" maxlength="20" autocomplete="off"></label>' +
                      '<label class="pdfx-field pdfx-meta-full"><span>' + esc(tr('Autor', 'Author')) + '</span>' +
                        '<input type="text" id="pdfx-meta-author" class="pdfx-input" maxlength="80" autocomplete="off" placeholder="Maña Maps"></label>' +
                    '</div>' +
                  '</div>' +
                '</div>' +
              '</details>' +
              '<button type="button" class="pdfx-more" id="pdfx-more" aria-expanded="false" aria-controls="pdfx-advanced">' +
                '<span>' + esc(tr('Más opciones', 'More options')) + '</span>' +
                '<span class="pdfx-more-sum" id="pdfx-more-sum"></span>' +
                '<span class="pdfx-more-chev" aria-hidden="true">' + icon('chevron') + '</span>' +
              '</button>' +
              '<div class="pdfx-advanced" id="pdfx-advanced" hidden>' +
                '<div class="pdfx-quality">' +
                  '<span class="pdfx-label" id="pdfx-quality-label">' + esc(tr('Calidad', 'Quality')) + '</span>' +
                  '<div class="mana-seg pdfx-seg pdfx-quality-seg" role="group" aria-labelledby="pdfx-quality-label">' +
                    QUALITY_MODES.map(function (mode, i) {
                      return '<button type="button" class="mana-seg-btn pdfx-seg-btn' + (i === 0 ? ' on' : '') +
                        '" data-quality="' + mode.id + '"' + (mode.dpi ? ' data-dpi="' + mode.dpi + '"' : '') +
                        ' aria-pressed="' + (i === 0) + '">' +
                        icon(mode.id) + esc(qualityName(mode)) + '</button>';
                    }).join('') +
                  '</div>' +
                  '<p class="pdfx-hint" id="pdfx-quality-hint" role="status" aria-live="polite" aria-atomic="true">' +
                    esc(qualityHint(qualityMode('vector'))) + '</p>' +
                '</div>' +
                '<div class="pdfx-print-options" role="group" aria-label="' + esc(tr('Preparación de imprenta', 'Print preparation')) + '">' +
                  '<label class="mana-check pdfx-check pdfx-check-chip"><input type="checkbox" id="pdfx-opt-bleed"> <span class="pdfx-check-label">' + icon('crop') + esc(tr('Sangrado (3 mm)', 'Bleed (3 mm)')) + '</span></label>' +
                  '<label class="mana-check pdfx-check pdfx-check-chip"><input type="checkbox" id="pdfx-opt-cropmarks"> <span class="pdfx-check-label">' + icon('target') + esc(tr('Marcas de corte', 'Crop marks')) + '</span></label>' +
                  '<label class="mana-check pdfx-check pdfx-check-chip pdfx-bw-opt"><input type="checkbox" id="pdfx-opt-bw" aria-describedby="pdfx-bw-hint"> <span class="pdfx-check-label">' + icon('contrast') + esc(tr('B/N alto contraste', 'B&W high contrast')) + '</span></label>' +
                '</div>' +
                '<p class="pdfx-hint pdfx-print-hint" id="pdfx-print-hint">' +
                  esc(printHintText(state.bleed, state.cropMarks)) + '</p>' +
                '<p class="pdfx-hint pdfx-bw-hint" id="pdfx-bw-hint">' +
                  esc(tr('Tinta negra sobre papel blanco: mapa en grises ordenados y leyendas/tablas con contraste WCAG AAA para impresora láser y baja visión.',
                    'Black ink on white paper: ordered grey map and WCAG AAA legends/tables for laser printers and low vision.')) + '</p>' +
              '</div>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="pdfx-foot">' +
          '<div class="pdfx-status-wrap">' +
            '<span class="pdfx-estimate" id="pdfx-estimate" role="status" aria-live="polite"></span>' +
            '<span class="pdfx-status" id="pdfx-status" role="status" aria-live="polite"></span>' +
            '<div class="pdfx-fallback" id="pdfx-fallback" hidden></div>' +
          '</div>' +
          '<div class="pdfx-actions">' +
            '<button type="button" class="mana-btn mana-btn--ghost pdfx-btn" data-close>' + esc(tr('Cancelar', 'Cancel')) + '</button>' +
            '<button type="button" class="mana-btn mana-btn--ghost pdfx-btn" id="pdfx-share" hidden>' + icon('share') + esc(tr('Compartir PDF', 'Share PDF')) + '</button>' +
            '<button type="button" class="mana-btn mana-btn--primary pdfx-btn" id="pdfx-download">' + icon('download') + esc(tr('Descargar PDF', 'Download PDF')) + '</button>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="pdfx-capture-bar" id="pdfx-capture-bar" hidden aria-live="polite">' +
        '<span class="pdfx-capture-dot" aria-hidden="true"></span>' +
        '<span class="pdfx-capture-note" id="pdfx-capture-note">' +
          esc(tr('Mueve y amplía el mapa; después pulsa «Capturar vista».', 'Move and zoom the map, then press “Capture view”.')) + '</span>' +
        '<span class="pdfx-capture-actions">' +
          '<button type="button" class="mana-btn mana-btn--ghost mana-btn--sm pdfx-btn" data-capture-cancel>' + esc(tr('Cancelar', 'Cancel')) + '</button>' +
          '<button type="button" class="mana-btn mana-btn--primary mana-btn--sm pdfx-btn" data-capture-apply>' + icon('eye') + esc(tr('Capturar vista', 'Capture view')) + '</button>' +
        '</span>' +
      '</div>' +
    '</div>';
    document.body.appendChild(wrap);

    var list = wrap.querySelector('.pdfx-templates');
    list.innerHTML = TEMPLATES.map(function (t, i) {
      var kind = (t.w > t.h) ? 'land' : 'port';
      return '<button type="button" class="mana-choice-card pdfx-card' + (i === 0 ? ' on' : '') + '" data-id="' + t.id + '" role="radio" aria-checked="' + (i === 0) + '" aria-label="' + esc(templateName(t)) + '" title="' + esc(templateName(t)) + '">' +
        '<span class="pdfx-thumb ' + kind + ' is-loading" data-thumb-state="loading"><span class="pdfx-thumb-skeleton" aria-hidden="true"></span><span class="pdfx-thumb-title"></span><span class="pdfx-thumb-map"></span><span class="pdfx-thumb-legend"></span></span>' +
        '<b>' + esc(templateShortName(t)) + '</b></button>';
    }).join('');

    function close() {
      // Nuevo token de sesión: invalida previews, miniaturas, PDF y share que
      // sigan en vuelo para que no escriban estado ni creen blob URLs.
      state.session += 1;
      // Cerrar mientras se ajusta el mapa debe devolver el encuadre previo y
      // quitar las clases de la captura antes de ocultar el overlay.
      if (state.capturing) { restoreCaptureSnapshot(); exitCaptureView(false); }
      closeAreaMenu(false);
      closeAreaInfo();
      var advanced = document.getElementById('pdfx-advanced');
      if (advanced) advanced.hidden = true;
      updateMoreUI();
      clearSessionTimers();
      clearThumbWork();
      hidePickerUI();
      resetCalloutState();
      releaseUrls();
      clearShareArtifact();
      state.picker = null;
      state.pickerSnapshot = null;
      state.mapFrameAspect = null;
      state.region = null;
      state.regionSource = null;
      state.group = null;
      state.groupBounds = null;
      state.mapViewBounds = null;
      state.cache = {};
      state.ctx = null;
      state.publicCtx = null;
      state.busy = false;
      var previewEl = document.getElementById('pdfx-preview');
      if (previewEl) previewEl.innerHTML = '';
      var captionEl = document.getElementById('pdfx-caption');
      if (captionEl) captionEl.textContent = '';
      var estimateEl = document.getElementById('pdfx-estimate');
      if (estimateEl) {
        estimateEl.textContent = '';
        estimateEl.removeAttribute('data-pages');
        estimateEl.removeAttribute('data-bytes');
        estimateEl.removeAttribute('data-seconds');
      }
      setStatus('');
      var dlBtn = document.getElementById('pdfx-download');
      if (dlBtn) { dlBtn.disabled = false; dlBtn.classList.remove('is-busy'); }
      var shBtn = document.getElementById('pdfx-share');
      if (shBtn) { shBtn.disabled = false; shBtn.classList.remove('is-busy'); }
      wrap.hidden = true;
      document.documentElement.classList.remove('pdfx-open');
      refreshEditorMaps();
      // El foco vuelve a quien abrió el estudio (botón «Exportar»): sin esto,
      // al cerrar con teclado el foco caía al <body> y había que rehacer todo
      // el recorrido con tabulaciones hasta la barra superior.
      var returnTo = state.returnFocus;
      state.returnFocus = null;
      if (returnTo && returnTo.isConnected && typeof returnTo.focus === 'function') {
        try { returnTo.focus({ preventScroll: true }); } catch (e) { returnTo.focus(); }
      }
    }
    state.close = close;
    wrap.querySelector('.pdfx-close').addEventListener('click', close);
    wrap.querySelector('[data-close]').addEventListener('click', close);
    wrap.addEventListener('click', function (e) { if (e.target === wrap) close(); });
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape' || wrap.hidden) return;
      // Escape deshace primero la captura de vista (el estudio sigue abierto).
      if (state.capturing) {
        e.preventDefault();
        cancelCaptureView();
        return;
      }
      if (areaMenuIsOpen()) {
        e.preventDefault();
        closeAreaMenu(true);
        return;
      }
      if (areaInfoIsOpen()) {
        e.preventDefault();
        closeAreaInfo();
        return;
      }
      // Escape cierra primero el selector de región (y restaura el estado
      // anterior); solo con el selector cerrado cierra el modal.
      var picker = document.getElementById('pdfx-picker');
      if (picker && !picker.hidden) {
        e.preventDefault();
        cancelRegionPicker();
        return;
      }
      if (state.calloutPick) {
        e.preventDefault();
        state.calloutPick = false;
        updateCalloutPickUI();
        setCalloutHint('', false);
        return;
      }
      if (state.calloutSelected) {
        e.preventDefault();
        cancelCalloutEdit();
        return;
      }
      close();
    });
    list.querySelectorAll('.pdfx-card').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (state.busy) return;
        var prevTemplate = state.template;
        var nextTemplate = btn.getAttribute('data-id');
        list.querySelectorAll('.pdfx-card').forEach(function (b) {
          var on = b === btn;
          b.classList.toggle('on', on);
          b.setAttribute('aria-checked', on ? 'true' : 'false');
        });
        if (prevTemplate === nextTemplate) return;
        // Si el formato seguia siendo el de por defecto de la plantilla
        // anterior, adopta el de la nueva (Atlas apaisado, Cartel 50x70...).
        // Si el usuario ya eligio un papel u orientacion, se respeta.
        var prevDef = templateDefaults(prevTemplate);
        var nextDef = templateDefaults(nextTemplate);
        if (state.paper === prevDef.paper && state.orientation === prevDef.orientation) {
          state.paper = nextDef.paper;
          state.orientation = nextDef.orientation;
        }
        state.template = nextTemplate;
        syncFormatUI(wrap);
        persistPdfConfig();
        track('pdf_template', { template: state.template });
        applyLayoutChange();
      });
    });
    var paperSel = wrap.querySelector('#pdfx-paper');
    if (paperSel) {
      paperSel.addEventListener('change', function () {
        if (state.busy) return;
        state.paper = paperById(paperSel.value).id;
        persistPdfConfig();
        track('pdf_format', { paper: state.paper, orientation: state.orientation });
        applyLayoutChange();
      });
    }
    wrap.querySelectorAll('[data-orientation]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (state.busy) return;
        var next = btn.getAttribute('data-orientation');
        if (next !== 'landscape' && next !== 'portrait') return;
        state.orientation = next;
        syncFormatUI(wrap);
        persistPdfConfig();
        track('pdf_format', { paper: state.paper, orientation: state.orientation });
        applyLayoutChange();
      });
    });
    // Radiogroup operable con teclado: las flechas cambian la plantilla y
    // mueven el foco con ella, como se espera de un role="radio" group.
    list.addEventListener('keydown', function (e) {
      var steps = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
      if (!(e.key in steps)) return;
      var cards = Array.prototype.slice.call(list.querySelectorAll('.pdfx-card'));
      var idx = cards.indexOf(document.activeElement);
      if (idx < 0) return;
      e.preventDefault();
      var next = cards[(idx + steps[e.key] + cards.length) % cards.length];
      next.focus();
      next.click();
    });
    wrap.querySelector('#pdfx-opt-legend').addEventListener('change', function (e) {
      state.includeLegend = !!e.target.checked;
      updateContentUI();
      state.cache = {};
      persistPdfConfig();
      renderPreview();
      renderThumbs();
    });
    wrap.querySelector('#pdfx-opt-labels').addEventListener('change', function (e) {
      state.includeLabels = !!e.target.checked;
      if (state.includeLabels && state.labelDensity === 'none') state.labelDensity = 'auto';
      updateDensityUI();
      updateContentUI();
      state.cache = {};
      persistPdfConfig();
      renderPreview();
      renderThumbs();
    });
    wrap.querySelectorAll('[data-density]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (state.busy) return;
        state.labelDensity = btn.getAttribute('data-density');
        state.includeLabels = state.labelDensity !== 'none';
        var labelsBox = document.getElementById('pdfx-opt-labels');
        if (labelsBox) labelsBox.checked = state.includeLabels;
        updateDensityUI();
        updateContentUI();
        state.cache = {};
        clearShareArtifact();
        persistPdfConfig();
        renderPreview();
        renderThumbs();
        scheduleShareArtifact();
        track('pdf_labels', { density: state.labelDensity });
      });
    });
    wrap.querySelector('#pdfx-opt-table').addEventListener('change', function (e) {
      state.includeTable = !!e.target.checked;
      updateContentUI();
      state.cache = {};
      persistPdfConfig();
      renderPreview();
      renderThumbs();
    });
    wrap.querySelector('#pdfx-opt-callouts').addEventListener('change', function (e) {
      if (state.busy) return;
      state.includeCallouts = !!e.target.checked;
      updateContentUI();
      state.cache = {};
      clearShareArtifact();
      persistPdfConfig();
      renderPreview();
      renderThumbs();
      scheduleShareArtifact();
    });
    var calloutCountSel = wrap.querySelector('#pdfx-callouts-count');
    if (calloutCountSel) calloutCountSel.addEventListener('change', function (e) {
      if (state.busy) return;
      var n = Math.round(Number(e.target.value));
      state.autoLimit = isFinite(n) ? Math.max(AUTO_CALLOUT_MIN, Math.min(AUTO_CALLOUT_MAX, n)) : AUTO_CALLOUT_DEFAULT;
      updateCalloutsConfigUI();
      state.cache = {};
      clearShareArtifact();
      persistPdfConfig();
      renderPreview();
      scheduleShareArtifact();
      track('pdf_callouts', { mode: state.autoMode, limit: state.autoLimit });
    });
    var calloutModeSel = wrap.querySelector('#pdfx-callouts-mode');
    if (calloutModeSel) calloutModeSel.addEventListener('change', function (e) {
      if (state.busy) return;
      state.autoMode = e.target.value === 'bottom' ? 'bottom' : 'top';
      updateCalloutsConfigUI();
      state.cache = {};
      clearShareArtifact();
      persistPdfConfig();
      renderPreview();
      scheduleShareArtifact();
      track('pdf_callouts', { mode: state.autoMode, limit: state.autoLimit });
    });
    [
      ['#pdfx-opt-logo', 'includeLogo'],
      ['#pdfx-opt-notes', 'includeNotes'],
      ['#pdfx-opt-credit', 'includeCredit'],
      ['#pdfx-opt-qr', 'includeQr'],
      ['#pdfx-opt-scale', 'includeScale'],
      ['#pdfx-opt-bleed', 'bleed'],
      ['#pdfx-opt-cropmarks', 'cropMarks'],
      ['#pdfx-opt-bw', 'bw']
    ].forEach(function (pair) {
      var input = wrap.querySelector(pair[0]);
      if (!input) return;
      input.addEventListener('change', function (e) {
        if (state.busy) return;
        state[pair[1]] = !!e.target.checked;
        updateContentUI();
        updatePrintHintUI();
        state.cache = {};
        clearShareArtifact();
        persistPdfConfig();
        renderPreview();
        renderThumbs();
      });
    });
    META_INPUTS.forEach(function (pair) {
      var key = pair[0];
      var input = wrap.querySelector(pair[1]);
      if (!input) return;
      var applyMetaInput = function (withThumbs) {
        if (state.busy) return;
        state.meta[key] = input.value;
        applyMetaOverrides(state.ctx);
        state.cache = {};
        persistPdfConfig();
        if (key === 'year' && metaRaw('subtitle') == null) {
          var subInput = wrap.querySelector('#pdfx-meta-subtitle');
          if (subInput && state.ctx) subInput.value = state.ctx.subtitle || '';
        }
        renderPreview();
        if (withThumbs) renderThumbs();
      };
      input.addEventListener('input', function () { applyMetaInput(false); });
      input.addEventListener('change', function () { applyMetaInput(true); });
    });
    var metaReset = wrap.querySelector('#pdfx-meta-reset');
    if (metaReset) metaReset.addEventListener('click', function () {
      if (state.busy) return;
      state.meta = defaultMeta();
      applyMetaOverrides(state.ctx);
      syncMetaUI(wrap);
      state.cache = {};
      persistPdfConfig();
      renderPreview();
      renderThumbs();
    });
    var areaTrigger = wrap.querySelector('#pdfx-area-trigger');
    if (areaTrigger) areaTrigger.addEventListener('click', function (e) { e.preventDefault(); toggleAreaMenu(); });
    var areaMenu = wrap.querySelector('#pdfx-area-menu');
    if (areaMenu) {
      areaMenu.addEventListener('click', onAreaMenuClick);
      areaMenu.addEventListener('keydown', onAreaMenuKeyDown);
    }
    var areaInfoBtn = wrap.querySelector('#pdfx-area-info');
    if (areaInfoBtn) areaInfoBtn.addEventListener('click', function (e) { e.preventDefault(); toggleAreaInfo(); });
    var moreBtn = wrap.querySelector('#pdfx-more');
    if (moreBtn) moreBtn.addEventListener('click', toggleAdvanced);
    var bar = wrap.querySelector('#pdfx-capture-bar');
    if (bar) {
      bar.querySelector('[data-capture-apply]').addEventListener('click', applyCaptureView);
      bar.querySelector('[data-capture-cancel]').addEventListener('click', cancelCaptureView);
    }
    wrap.querySelectorAll('[data-quality]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (state.busy) return;
        state.quality = btn.getAttribute('data-quality');
        updateQualityUI();
        // El artefacto de compartir se prepara en segundo plano con la calidad
        // vigente: al cambiarla hay que descartarlo y volver a generarlo.
        clearShareArtifact();
        persistPdfConfig();
        updateEstimate();
        scheduleShareArtifact();
        track('pdf_quality', { quality: state.quality });
      });
    });
    var pickerMap = document.getElementById('pdfx-picker-map');
    if (pickerMap) {
      pickerMap.addEventListener('pointerdown', onPickerPointerDown);
      pickerMap.addEventListener('pointermove', onPickerPointerMove);
      pickerMap.addEventListener('pointerup', onPickerPointerUp);
      pickerMap.addEventListener('pointercancel', onPickerPointerCancel);
      pickerMap.addEventListener('wheel', onPickerWheel, { passive: false });
      pickerMap.addEventListener('dblclick', onPickerDblClick);
      pickerMap.addEventListener('keydown', onPickerKeyDown);
      // El botón central desplaza el mapa: se anula el autoscroll nativo.
      pickerMap.addEventListener('mousedown', function (e) {
        if (e.button === 1 && pickerOpen()) e.preventDefault();
      });
      // Con el selector abierto, Espacio prepara el desplazamiento (como en un
      // editor de mapas) sin robar el espacio a botones o campos con foco.
      document.addEventListener('keydown', function (e) {
        if (e.code !== 'Space' || !pickerOpen()) return;
        var tag = (document.activeElement && document.activeElement.tagName) || '';
        if (/^(BUTTON|INPUT|TEXTAREA|SELECT|A)$/.test(tag)) return;
        e.preventDefault();
        state.picker.space = true;
        pickerMap.classList.add('is-pan');
      });
      document.addEventListener('keyup', function (e) {
        if (e.code !== 'Space' || !state.picker) return;
        state.picker.space = false;
        pickerMap.classList.remove('is-pan');
      });
    }
    wrap.querySelectorAll('[data-picker-zoom]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        onPickerZoom(btn.getAttribute('data-picker-zoom'));
      });
    });
    var recenterBtn = wrap.querySelector('#pdfx-picker-recenter');
    if (recenterBtn) {
      recenterBtn.addEventListener('click', function () {
        if (!pickerOpen()) return;
        focusPickerSelection(1.45);
        paintPicker();
        var pickerMapEl = document.getElementById('pdfx-picker-map');
        if (pickerMapEl) { try { pickerMapEl.focus({ preventScroll: true }); } catch (e) {} }
      });
    }
    bindCalloutControls(wrap);
    var previewToggle = wrap.querySelector('[data-picker-preview]');
    if (previewToggle) {
      previewToggle.addEventListener('click', function () {
        setPickerPreviewVisible(previewToggle.getAttribute('aria-pressed') !== 'true');
      });
    }
    wrap.querySelector('[data-picker-apply]').addEventListener('click', applyRegionPicker);
    wrap.querySelector('[data-picker-cancel]').addEventListener('click', cancelRegionPicker);
    wrap.querySelector('[data-picker-reset]').addEventListener('click', resetRegionPicker);
    window.addEventListener('resize', function () {
      if (state.picker) drawPickerSel();
      closeAreaMenu(false);
    });
    var sideEl = wrap.querySelector('.pdfx-side');
    if (sideEl) sideEl.addEventListener('scroll', function () { closeAreaMenu(false); });
    document.addEventListener('click', function (e) {
      if (!areaMenuIsOpen()) return;
      if (e.target.closest('#pdfx-area-trigger') || e.target.closest('#pdfx-area-menu')) return;
      closeAreaMenu(false);
    });
    document.addEventListener('click', function (e) {
      if (!areaInfoIsOpen()) return;
      if (e.target.closest('#pdfx-area-info') || e.target.closest('#pdfx-frame-rule')) return;
      closeAreaInfo();
    });
    wrap.querySelector('#pdfx-download').addEventListener('click', onDownload);
    wrap.querySelector('#pdfx-share').addEventListener('click', onShare);
    // Si el idioma cambia con el estudio abierto, se reconstruye el chrome
    // (plantillas, papeles, calidad y estados) y se repinta la hoja en el
    // idioma nuevo sin perder opciones, encuadre, callouts ni metadatos.
    if (!ensureModal._langBound) {
      ensureModal._langBound = true;
      document.addEventListener('mana:langchange', function () {
        var old = document.getElementById('pdfx-modal');
        if (!old || old.hidden) return;
        var pickerWasOpen = !!(old.querySelector('#pdfx-picker') && !old.querySelector('#pdfx-picker').hidden);
        var advancedWasOpen = !!(old.querySelector('#pdfx-advanced') && !old.querySelector('#pdfx-advanced').hidden);
        var metaWasOpen = !!(old.querySelector('#pdfx-meta-wrap') && old.querySelector('#pdfx-meta-wrap').open);
        old.hidden = true;
        old.remove();
        state.cache = {};
        state.previewKey = null;
        var next = ensureModal();
        next.hidden = false;
        syncControls(next);
        updateFrameUI();
        updateEstimate();
        var adv = next.querySelector('#pdfx-advanced');
        if (adv) adv.hidden = !advancedWasOpen;
        updateMoreUI();
        var metaWrap = next.querySelector('#pdfx-meta-wrap');
        if (metaWrap) metaWrap.open = metaWasOpen;
        showDataStatus();
        if (pickerWasOpen) {
          var picker = next.querySelector('#pdfx-picker');
          if (picker) picker.hidden = false;
          var holder = next.querySelector('.pdfx-preview-wrap');
          if (holder) holder.classList.add('is-picking');
          if (state.picker) paintPicker();
          updateFrameUI();
        }
        renderPreview();
        renderThumbs();
      });
    }
    return wrap;
  }

  function frameBounds() {
    if (state.frame === 'group') return validBounds(state.groupBounds) ? state.groupBounds : null;
    if (state.frame === 'region') return validBounds(state.region) ? state.region : null;
    if (state.frame === 'view') return validBounds(state.mapViewBounds) ? state.mapViewBounds : null;
    return null;
  }
  function boundsKey(b) {
    if (!validBounds(b)) return 'fit';
    return [b.minX, b.maxX, b.minY, b.maxY].map(function (v) { return v.toFixed(5); }).join(',');
  }
  function frameKey() {
    var b = frameBounds();
    if (!b) return 'fit';
    return state.frame + ':' + boundsKey(b);
  }
  function currentOptions() {
    return {
      quality: state.quality,
      includeLegend: state.includeLegend,
      includeLabels: state.includeLabels,
      includeTable: state.includeTable,
      includeLogo: state.includeLogo !== false,
      includeNotes: state.includeNotes !== false,
      includeCredit: state.includeCredit !== false,
      includeQr: !!state.includeQr,
      includeScale: state.includeScale !== false,
      includeCallouts: state.includeCallouts === true,
      bleed: !!state.bleed,
      cropMarks: !!state.cropMarks,
      bw: !!state.bw,
      maxLabels: labelMax(),
      viewBounds: frameBounds()
    };
  }
  function metaKey() {
    return META_FIELDS.map(function (key) {
      var v = metaRaw(key);
      return v == null ? '~' : encodeURIComponent(v);
    }).join('|');
  }
  function flagsKey(tpl) {
    var lay = state.paper + ':' + state.orientation;
    return tpl.id + ':' + lay + ':' + (state.includeLegend ? 1 : 0) + (state.includeLabels ? 1 : 0) + (state.includeTable ? 1 : 0) +
      (state.includeCallouts === true ? 1 : 0) + ':' + (state.includeLogo !== false ? 1 : 0) + (state.includeNotes !== false ? 1 : 0) +
      (state.includeCredit !== false ? 1 : 0) + (state.includeQr ? 1 : 0) + (state.includeScale !== false ? 1 : 0) +
      (state.bleed ? 1 : 0) + (state.cropMarks ? 1 : 0) + (state.bw ? 1 : 0) + ':' + state.labelDensity +
      ':' + metaKey();
  }
  function optionsKey(tpl) {
    return flagsKey(tpl) + ':' + frameKey();
  }
  function releaseUrls() {
    if (state.previewUrl) { revokeUrl(state.previewUrl); state.previewUrl = null; }
    Object.keys(state.thumbUrls).forEach(function (k) { revokeUrl(state.thumbUrls[k]); });
    state.thumbUrls = {};
  }
  // ── Ciclo de vida del modal ──
  // Un único contador de sesión distingue el trabajo de la apertura actual del
  // de una apertura ya cerrada: ni los timers ni las promesas tardías deben
  // escribir estado, crear blob URLs ni descargar nada después de cerrar.
  function isOpen() {
    var wrap = document.getElementById('pdfx-modal');
    return !!(wrap && !wrap.hidden);
  }
  function isStale(token) { return token !== state.session; }
  function sessionTimer(fn, delay) {
    var token = state.session;
    var id = setTimeout(function () {
      state.timers = state.timers.filter(function (t) { return t !== id; });
      if (isStale(token)) return;
      fn();
    }, delay);
    state.timers.push(id);
    return id;
  }
  function clearSessionTimers() {
    state.timers.forEach(function (id) { clearTimeout(id); });
    state.timers = [];
  }
  function closeLater(ms) {
    sessionTimer(function () { if (state.close) state.close(); }, ms);
  }
  function abortError() {
    var e = new Error('cancelled');
    e.name = 'AbortError';
    return e;
  }
  function isCancelled(cancelled) { return typeof cancelled === 'function' && !!cancelled(); }
  function rebuildContextForFrame() {
    state.ctx = buildContext(frameBounds(), state.frame === 'group' ? state.group : null);
    state.cache = {};
  }
  // Reajusta la zona al marco de la plantilla vigente. Parte siempre de la
  // selección original (`regionSource`), de modo que ir de Dossier a Atlas y
  // volver no amplía el encuadre una y otra vez: solo el lado corto se alarga
  // para llenar la hoja y el área elegida sigue entera dentro.
  function refitRegionForTemplate(tplId) {
    if (state.frame !== 'region') return false;
    var source = validBounds(state.regionSource) ? state.regionSource
      : (validBounds(state.region) ? state.region : null);
    if (!source) return false;
    var aspect = (isFinite(state.mapFrameAspect) && state.mapFrameAspect > 0)
      ? state.mapFrameAspect
      : (FRAME_ASPECT_FALLBACK[tplId] || FRAME_ASPECT_FALLBACK.dossier);
    var fitted = normalizeAspectBounds(source, aspect);
    if (!validBounds(fitted)) return false;
    state.region = fitted;
    return true;
  }
  // Cambiar de plantilla, tamano de papel u orientacion recompone la hoja con
  // el estado ya actualizado, captura la proporcion real del nuevo marco y
  // reajusta la zona elegida sin perder su centro ni recortar lo seleccionado.
  function applyLayoutChange() {
    if (!state.ctx) return;
    state.mapFrameAspect = null;
    state.cache = {};
    var before = boundsKey(state.region);
    renderPreview();
    var changed = false;
    if (state.frame === 'region') {
      changed = !!refitRegionForTemplate(state.template) && boundsKey(state.region) !== before;
      if (changed) rebuildContextForFrame();
    }
    if (pickerOpen()) updateHeadSummary(); else updateFrameUI();
    if (changed) renderPreview();
    renderThumbs();
  }
  function areaLabel() {
    if (state.frame === 'group' && state.group) return tr('Capa: ' + state.group, 'Layer: ' + state.group);
    if (state.frame === 'region') return validBounds(state.region)
      ? tr('Zona seleccionada', 'Selected area')
      : tr('Dibujar una zona…', 'Draw an area…');
    if (state.frame === 'view') return tr('Vista actual', 'Current view');
    return tr('Todo el mapa', 'Whole map');
  }
  function areaGlyphName() {
    if (state.frame === 'group') return 'layers';
    if (state.frame === 'region') return 'crop';
    if (state.frame === 'view') return 'eye';
    return 'map';
  }
  function headSummaryText() {
    var tpl = activeTemplate() || TEMPLATES[0];
    var size = String((tpl && tpl.size) || '').replace(/\s*·\s*/g, ' ');
    return templateName(tpl) + (size ? ' · ' + size : '') + ' · ' + areaLabel();
  }
  function updateHeadSummary() {
    var sub = document.getElementById('pdfx-sub');
    if (sub) sub.textContent = headSummaryText();
    var sizeEl = document.getElementById('pdfx-template-size');
    if (sizeEl) {
      var tpl = activeTemplate() || TEMPLATES[0];
      var pagesLabel = tpl.pages > 1 ? ' · ' + tpl.pages + ' ' + tr('páginas', 'pages') : '';
      sizeEl.textContent = tpl ? tpl.size + pagesLabel : '';
    }
  }
  function areaMenuIsOpen() {
    var menu = document.getElementById('pdfx-area-menu');
    return !!(menu && !menu.hidden);
  }
  function areaInfoIsOpen() {
    var rule = document.getElementById('pdfx-frame-rule');
    return !!(rule && !rule.hidden);
  }
  function focusAreaTrigger() {
    var trigger = document.getElementById('pdfx-area-trigger');
    if (!trigger || !trigger.isConnected) return;
    try { trigger.focus({ preventScroll: true }); } catch (e) { trigger.focus(); }
  }
  function closeAreaInfo() {
    var rule = document.getElementById('pdfx-frame-rule');
    var info = document.getElementById('pdfx-area-info');
    if (rule) rule.hidden = true;
    if (info) info.setAttribute('aria-expanded', 'false');
  }
  function closeAreaMenu(focusTrigger) {
    var menu = document.getElementById('pdfx-area-menu');
    var trigger = document.getElementById('pdfx-area-trigger');
    if (menu) menu.hidden = true;
    if (trigger) {
      trigger.setAttribute('aria-expanded', 'false');
      trigger.classList.remove('is-open');
    }
    if (focusTrigger) focusAreaTrigger();
  }
  function openAreaMenu() {
    var menu = document.getElementById('pdfx-area-menu');
    var trigger = document.getElementById('pdfx-area-trigger');
    if (!menu || !trigger || state.busy) return;
    closeAreaInfo();
    var r = trigger.getBoundingClientRect();
    var width = Math.max(180, r.width);
    menu.style.width = width + 'px';
    menu.style.left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8)) + 'px';
    menu.style.top = (r.bottom + 6) + 'px';
    menu.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    trigger.classList.add('is-open');
    var h = menu.offsetHeight;
    var top = r.bottom + 6;
    if (top + h > window.innerHeight - 8) top = r.top - h - 6;
    top = Math.max(8, Math.min(top, window.innerHeight - h - 8));
    menu.style.top = top + 'px';
    var target = menu.querySelector('.pdfx-area-item.on') || menu.querySelector('.pdfx-area-item');
    if (target) {
      try { target.focus({ preventScroll: true }); } catch (e) { target.focus(); }
    }
  }
  function toggleAreaMenu() {
    if (areaMenuIsOpen()) closeAreaMenu(true);
    else openAreaMenu();
  }
  function toggleAreaInfo() {
    if (areaInfoIsOpen()) { closeAreaInfo(); return; }
    closeAreaMenu(false);
    var rule = document.getElementById('pdfx-frame-rule');
    var info = document.getElementById('pdfx-area-info');
    if (rule) rule.hidden = false;
    if (info) info.setAttribute('aria-expanded', 'true');
  }
  function onAreaMenuKeyDown(e) {
    var menu = document.getElementById('pdfx-area-menu');
    if (!menu) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeAreaMenu(true);
      return;
    }
    if (e.key === 'Tab') { closeAreaMenu(false); return; }
    var keys = { ArrowDown: 1, ArrowUp: -1 };
    if (e.key !== 'Home' && e.key !== 'End' && !(e.key in keys)) return;
    var items = Array.prototype.slice.call(menu.querySelectorAll('.pdfx-area-item')).filter(function (b) {
      return !b.disabled && b.offsetParent !== null;
    });
    if (!items.length) return;
    e.preventDefault();
    var idx = items.indexOf(document.activeElement);
    var next;
    if (e.key === 'Home') next = items[0];
    else if (e.key === 'End') next = items[items.length - 1];
    else next = items[(idx + keys[e.key] + items.length) % items.length];
    if (next) next.focus();
  }
  function onAreaMenuClick(e) {
    var item = e.target.closest('[data-area], [data-area-group]');
    if (!item || !item.closest('#pdfx-area-menu')) return;
    var group = item.getAttribute('data-area-group');
    var area = item.getAttribute('data-area');
    closeAreaMenu(false);
    if (group) { chooseGroup(group); focusAreaTrigger(); return; }
    if (area === 'fit') { clearFrame(); focusAreaTrigger(); return; }
    if (area === 'view') { chooseViewFromMenu(); focusAreaTrigger(); return; }
    if (area === 'capture') { enterCaptureView(); return; }
    if (area === 'region') { chooseFrame('region'); }
  }
  function updateAreaUI() {
    var trigger = document.getElementById('pdfx-area-trigger');
    if (!trigger) return;
    var glyph = document.getElementById('pdfx-area-glyph');
    if (glyph) glyph.innerHTML = icon(areaGlyphName());
    var value = document.getElementById('pdfx-area-value');
    if (value) value.textContent = areaLabel();
    var menu = document.getElementById('pdfx-area-menu');
    if (menu) {
      menu.querySelectorAll('[data-area]').forEach(function (b) {
        if (b.getAttribute('role') !== 'menuitemradio') return;
        var on = b.getAttribute('data-area') === state.frame;
        b.classList.toggle('on', on);
        b.setAttribute('aria-checked', on ? 'true' : 'false');
      });
      var regionText = document.getElementById('pdfx-area-region-text');
      if (regionText) regionText.textContent = state.frame === 'region'
        ? tr('Zona seleccionada', 'Selected area')
        : tr('Dibujar una zona…', 'Draw an area…');
    }
    updateHeadSummary();
  }
  function updateFrameUI() {
    var wrap = document.getElementById('pdfx-modal');
    if (!wrap) return;
    // En el visor público no siempre hay mapa interactivo (vista previa
    // estática si MapLibre no carga): sin rectángulo visible no se ofrece
    // «Vista actual» en lugar de fallar al pulsarla.
    if (state.publicCtx) {
      var viewItem = document.getElementById('pdfx-area-view');
      var captureItem = document.getElementById('pdfx-area-capture');
      var hasView = !!currentMapViewBounds();
      if (viewItem) { viewItem.hidden = !hasView; viewItem.disabled = !hasView; }
      if (captureItem) { captureItem.hidden = !hasView; captureItem.disabled = !hasView; }
      if (!hasView && state.frame === 'view') { state.frame = 'fit'; state.mapViewBounds = null; }
    }
    renderGroupOptions();
    updateAreaUI();
    updateContentUI();
    updateDensityUI();
    updateCalloutUI();
    var hint = document.getElementById('pdfx-frame-hint');
    if (hint) {
      if (state.frame === 'view') hint.textContent = state.publicCtx
        ? tr('Se usará la zona visible del mapa.', 'The visible area of the map will be used.')
        : tr('Se usará la zona visible en el editor.', 'The visible editor area will be used.');
      else if (state.frame === 'region') {
        hint.textContent = validBounds(state.region)
          ? tr('Se usará la zona seleccionada.', 'The selected area will be used.')
          : tr('Selecciona una zona en el mapa.', 'Select an area on the map.');
      } else if (state.frame === 'group' && state.group) {
        hint.textContent = tr('Se usará solo la capa «' + state.group + '».', 'Only the layer “' + state.group + '” will be used.');
      } else hint.textContent = state.publicCtx
        ? tr('Se usará todo el mapa publicado.', 'The whole published map will be used.')
        : tr('Se usará todo el mapa.', 'The whole map will be used.');
    }
    if (debug.last) {
      debugPatch({
        frame: state.frame,
        frameKey: frameKey(),
        regionBounds: validBounds(state.region) ? {
          minX: state.region.minX, maxX: state.region.maxX,
          minY: state.region.minY, maxY: state.region.maxY
        } : null,
        regionSourceBounds: validBounds(state.regionSource) ? {
          minX: state.regionSource.minX, maxX: state.regionSource.maxX,
          minY: state.regionSource.minY, maxY: state.regionSource.maxY
        } : null
      });
    }
  }
  function qualityShortName(mode) {
    if (mode.id === 'high') return '300 DPI';
    if (mode.id === 'print') return '150 DPI';
    if (mode.id === 'draft') return tr('Borrador', 'Draft');
    return tr('Vectorial', 'Vector');
  }
  function updatePrintHintUI() {
    var hint = document.getElementById('pdfx-print-hint');
    if (hint) hint.textContent = printHintText(!!state.bleed, !!state.cropMarks);
  }
  function updateQualityUI() {
    var wrap = document.getElementById('pdfx-modal');
    if (!wrap) return;
    var mode = qualityMode(state.quality);
    wrap.querySelectorAll('[data-quality]').forEach(function (b) {
      var on = b.getAttribute('data-quality') === mode.id;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    var hint = document.getElementById('pdfx-quality-hint');
    if (hint) hint.textContent = qualityHint(mode);
    var sum = document.getElementById('pdfx-more-sum');
    if (sum) sum.textContent = qualityShortName(mode) + ' · 100 %' + (state.bw ? ' · ' + tr('B/N', 'B&W') : '');
  }
  function updateMoreUI() {
    var more = document.getElementById('pdfx-more');
    var adv = document.getElementById('pdfx-advanced');
    if (!more || !adv) return;
    more.setAttribute('aria-expanded', adv.hidden ? 'false' : 'true');
  }
  function toggleAdvanced() {
    var adv = document.getElementById('pdfx-advanced');
    if (!adv) return;
    adv.hidden = !adv.hidden;
    updateMoreUI();
  }
  function updateContentUI() {
    var wrap = document.getElementById('pdfx-modal');
    if (!wrap) return;
    [['#pdfx-opt-legend', state.includeLegend], ['#pdfx-opt-labels', state.includeLabels], ['#pdfx-opt-table', state.includeTable],
     ['#pdfx-opt-callouts', state.includeCallouts === true],
     ['#pdfx-opt-logo', state.includeLogo !== false], ['#pdfx-opt-notes', state.includeNotes !== false],
     ['#pdfx-opt-credit', state.includeCredit !== false],
     ['#pdfx-opt-qr', !!state.includeQr], ['#pdfx-opt-scale', state.includeScale !== false],
     ['#pdfx-opt-bleed', !!state.bleed], ['#pdfx-opt-cropmarks', !!state.cropMarks], ['#pdfx-opt-bw', !!state.bw]].forEach(function (pair) {
      var input = wrap.querySelector(pair[0]);
      if (!input) return;
      var label = input.closest('.pdfx-check');
      if (label) label.classList.toggle('on', !!pair[1]);
    });
    updatePrintHintUI();
    updateQualityUI();
    updateCalloutsConfigUI();
  }
  function hasNumericCalloutLegend() {
    var legend = state.ctx && state.ctx.legend;
    return !!(legend && legend.kind === 'ramp' && legend.key);
  }
  function updateCalloutsConfigUI() {
    var wrap = document.getElementById('pdfx-modal');
    if (!wrap) return;
    var box = wrap.querySelector('#pdfx-callouts-config');
    if (!box) return;
    var show = state.includeCallouts === true;
    box.hidden = !show;
    if (!show) return;
    var available = hasNumericCalloutLegend();
    var mode = wrap.querySelector('#pdfx-callouts-mode');
    var count = wrap.querySelector('#pdfx-callouts-count');
    var note = wrap.querySelector('#pdfx-callouts-note');
    if (mode) {
      mode.value = state.autoMode === 'bottom' ? 'bottom' : 'top';
      mode.disabled = !available;
      var modeLabel = mode.closest('.pdfx-callout-opt');
      if (modeLabel) modeLabel.hidden = !available;
    }
    if (count) {
      var n = Math.max(AUTO_CALLOUT_MIN, Math.min(AUTO_CALLOUT_MAX, Math.round(Number(state.autoLimit)) || AUTO_CALLOUT_DEFAULT));
      count.value = String(n);
      count.disabled = !available;
      var countLabel = count.closest('.pdfx-callout-opt');
      if (countLabel) countLabel.hidden = !available;
    }
    if (note) note.hidden = available;
  }
  function syncMetaUI(wrap) {
    wrap = wrap || document.getElementById('pdfx-modal');
    if (!wrap || !state.ctx) return;
    META_INPUTS.forEach(function (pair) {
      var input = wrap.querySelector(pair[1]);
      if (!input) return;
      var value = metaValue(state.ctx, pair[0]);
      if (input.value !== value) input.value = value;
    });
  }
  // ── Callouts: estado, formulario y edición en la vista previa ──
  function calloutFeatureAt(index) {
    var all = (state.ctx && state.ctx.allFeats) || [];
    var i = Number(index);
    return (isFinite(i) && i >= 0 && i < all.length) ? all[Math.round(i)] : null;
  }
  function calloutFeatureName(index) {
    var f = calloutFeatureAt(index);
    if (!f) return tr('Elemento', 'Item') + ' ' + (Number(index) + 1);
    return displayName(f) || (tr('Elemento', 'Item') + ' ' + (Number(index) + 1));
  }
  function calloutSideLabel(side) {
    if (side === 'left') return tr('Izq.', 'Left');
    if (side === 'top') return tr('Arriba', 'Up');
    if (side === 'bottom') return tr('Abajo', 'Down');
    return tr('Der.', 'Right');
  }
  function calloutLineLabel(style) {
    if (style === 'elbow') return tr('Codo', 'Elbow');
    if (style === 'dashed') return tr('Punteada', 'Dashed');
    return tr('Recta', 'Straight');
  }
  function findCallout(id) {
    if (id == null) return null;
    var key = String(id);
    for (var i = 0; i < state.callouts.length; i++) {
      if (String(state.callouts[i].id) === key) return state.callouts[i];
    }
    return null;
  }
  function selectedCallout() { return findCallout(state.calloutSelected); }
  function setCalloutHint(message, warning) {
    var hint = document.getElementById('pdfx-callout-hint');
    if (!hint) return;
    hint.textContent = message || '';
    hint.classList.toggle('is-warning', !!warning);
  }
  function calloutFeatureOptions() {
    var ctx = state.ctx;
    var out = [], seen = {};
    if (!ctx) return out;
    var all = ctx.allFeats || [];
    var source = (ctx.feats && ctx.feats.length) ? ctx.feats : all;
    source.forEach(function (f) {
      var idx = all.indexOf(f);
      if (idx < 0 || seen[idx]) return;
      seen[idx] = true;
      out.push({ index: idx, name: calloutFeatureName(idx) });
    });
    if (out.length > 200) out = out.slice(0, 200);
    var draft = state.calloutDraft;
    if (draft && draft.featureIndex != null && !seen[draft.featureIndex] && calloutFeatureAt(draft.featureIndex)) {
      out.push({ index: Number(draft.featureIndex), name: calloutFeatureName(draft.featureIndex) });
    }
    return out;
  }
  function updateCalloutPickUI() {
    var btn = document.getElementById('pdfx-callout-pick');
    if (btn) {
      btn.classList.toggle('on', !!state.calloutPick);
      btn.setAttribute('aria-pressed', state.calloutPick ? 'true' : 'false');
    }
    var prev = document.getElementById('pdfx-preview');
    if (prev) prev.classList.toggle('is-picking-callout', !!state.calloutPick);
  }
  function layoutCalloutOverlay() {
    var overlay = document.getElementById('pdfx-callout-overlay');
    if (!overlay) return;
    var activeKind = null;
    if (document.activeElement && overlay.contains(document.activeElement) &&
        document.activeElement.getAttribute) {
      activeKind = document.activeElement.getAttribute('data-callout-handle');
    }
    if (!isOpen() || pickerOpen()) {
      overlay.hidden = true;
      overlay.innerHTML = '';
      return;
    }
    var c = selectedCallout();
    var layout = state.mapLayout;
    var img = document.querySelector('#pdfx-preview img');
    var wrap = document.querySelector('.pdfx-preview-wrap');
    if (!c || c.visible === false || !layout || !img || !wrap) {
      overlay.hidden = true;
      overlay.innerHTML = '';
      return;
    }
    var cached = calloutLayoutCache && calloutLayoutCache.map ? calloutLayoutCache.map[String(c.id)] : null;
    var cr = calloutLayoutCache && calloutLayoutCache.rect;
    var sameLayout = cached && calloutLayoutCache.p === layout.p && cr &&
      Math.abs(cr.x - layout.rect.x) < 0.5 && Math.abs(cr.y - layout.rect.y) < 0.5 &&
      Math.abs(cr.w - layout.rect.w) < 0.5 && Math.abs(cr.h - layout.rect.h) < 0.5;
    var L = sameLayout ? cached : calloutLayout(c, layout.p, layout.rect);
    if (!L) {
      overlay.hidden = true;
      overlay.innerHTML = '';
      return;
    }
    var ir = img.getBoundingClientRect(), wr = wrap.getBoundingClientRect();
    if (!ir.width || !ir.height || !wr.width || !wr.height) {
      overlay.hidden = true;
      overlay.innerHTML = '';
      return;
    }
    var tpl = activeTemplate();
    var sx = ir.width / tpl.designW, sy = ir.height / tpl.designH;
    var ox = ir.left - wr.left, oy = ir.top - wr.top;
    var ax = ox + L.anchor.x * sx, ay = oy + L.anchor.y * sy;
    var lx = ox + L.cx * sx, ly = oy + L.cy * sy;
    var spoken = String(c.text || '').trim();
    var anchorLabel = tr('Mover ancla', 'Move anchor') + (spoken ? ': ' + spoken : '');
    var labelLabel = tr('Mover etiqueta', 'Move label') + (spoken ? ': ' + spoken : '');
    overlay.hidden = false;
    // Asas como botones enfocables: flechas para mover y Mayús para pasos
    // mayores. El estado se anuncia en `#pdfx-callout-hint` (role=status).
    overlay.innerHTML =
      '<button type="button" class="pdfx-callout-handle pdfx-callout-handle--anchor" data-callout-handle="anchor" ' +
        'aria-label="' + esc(anchorLabel) + '" aria-describedby="pdfx-callout-kbd-hint" title="' +
        esc(tr('Mover ancla (flechas)', 'Move anchor (arrow keys)')) + '" style="left:' +
        ax.toFixed(1) + 'px;top:' + ay.toFixed(1) + 'px"></button>' +
      '<button type="button" class="pdfx-callout-handle pdfx-callout-handle--label" data-callout-handle="label" ' +
        'aria-label="' + esc(labelLabel) + '" aria-describedby="pdfx-callout-kbd-hint" title="' +
        esc(tr('Mover etiqueta (flechas)', 'Move label (arrow keys)')) + '" style="left:' +
        lx.toFixed(1) + 'px;top:' + ly.toFixed(1) + 'px"></button>';
    if (activeKind) {
      var again = overlay.querySelector('[data-callout-handle="' + activeKind + '"]');
      if (again && typeof again.focus === 'function') {
        try { again.focus({ preventScroll: true }); } catch (err) { again.focus(); }
      }
    }
  }
  function renderCalloutList() {
    var list = document.getElementById('pdfx-callout-list');
    if (!list) return;
    var callouts = state.callouts || [];
    list.innerHTML = callouts.map(function (c) {
      var id = esc(String(c.id));
      var isSelected = String(state.calloutSelected) === String(c.id);
      var hidden = c.visible === false;
      var meta = calloutFeatureName(calloutFeatureIndex(c)) + ' · ' + calloutSideLabel(calloutSide(c.side)) +
        ' · ' + calloutLineLabel(calloutLineStyle(c.lineStyle));
      return '<li class="pdfx-callout-item' + (isSelected ? ' on' : '') + (hidden ? ' is-hidden' : '') +
        '" data-callout-row="' + id + '">' +
        '<button type="button" class="pdfx-callout-edit" data-callout-edit="' + id + '" aria-label="' +
          esc(tr('Editar callout: ', 'Edit callout: ') + c.text) + '">' +
          '<span class="pdfx-callout-item-text">' + esc(c.text) + '</span>' +
          '<span class="pdfx-callout-item-meta">' + esc(meta) + '</span>' +
        '</button>' +
        '<button type="button" class="pdfx-icon-mini" data-callout-toggle="' + id + '" aria-pressed="' +
          (hidden ? 'false' : 'true') + '" aria-label="' +
          esc(hidden ? tr('Mostrar callout', 'Show callout') : tr('Ocultar callout', 'Hide callout')) + '">' +
          icon(hidden ? 'eyeOff' : 'eye') + '</button>' +
        '<button type="button" class="pdfx-icon-mini" data-callout-delete="' + id + '" aria-label="' +
          esc(tr('Eliminar callout', 'Delete callout')) + '">' + icon('trash') + '</button>' +
        '</li>';
    }).join('');
  }
  // ── Callouts automáticos: propuestas y aceptar/editar/descartar ──
  function findAutoProposal(id) {
    if (id == null) return null;
    var key = String(id);
    for (var i = 0; i < state.autoProposals.length; i++) {
      if (String(state.autoProposals[i].id) === key) return state.autoProposals[i];
    }
    return null;
  }
  function autoEditingProposal() { return findAutoProposal(state.autoEditingId); }
  function setAutoHint(message, warning) {
    var hint = document.getElementById('pdfx-auto-callout-hint');
    if (!hint) return;
    hint.textContent = message || '';
    hint.classList.toggle('is-warning', !!warning);
  }
  function autoCalloutSideForFeature(index) {
    var layout = state.mapLayout;
    var f = calloutFeatureAt(index);
    if (!layout || !f || !f.geometry) return 'right';
    var a = labelAnchor(f.geometry, layout.p);
    if (!a) return 'right';
    var rect = layout.rect;
    return (a.x - rect.x) >= (rect.x + rect.w - a.x) ? 'left' : 'right';
  }
  function autoCalloutText(index, value, legend) {
    var name = calloutFeatureName(index);
    var val = formatVal(value, legend.format);
    return ((name ? name + ' · ' : '') + val).slice(0, 160);
  }
  function autoCalloutRows(limit, mode) {
    var ctx = state.ctx;
    var legend = ctx && ctx.legend;
    if (!legend || legend.kind !== 'ramp' || !legend.key) {
      return { error: tr('Este mapa no tiene una variable numérica con leyenda para destacar.',
        'This map has no numeric variable with a legend to highlight.') };
    }
    var all = ctx.allFeats || [];
    var source = (ctx.feats && ctx.feats.length) ? ctx.feats : all;
    var rows = [];
    source.forEach(function (f) {
      var idx = all.indexOf(f);
      if (idx < 0) return;
      var v = parseNum((f.properties || {})[legend.key]);
      if (!isFinite(v)) return;
      rows.push({ index: idx, value: v });
    });
    var nonzero = rows.filter(function (r) { return r.value !== 0; });
    if (nonzero.length) rows = nonzero;
    if (!rows.length) {
      return { error: tr('No hay valores numéricos en el encuadre para destacar.',
        'There are no numeric values in this frame to highlight.') };
    }
    rows.sort(function (a, b) {
      if (a.value !== b.value) return mode === 'bottom' ? a.value - b.value : b.value - a.value;
      return a.index - b.index;
    });
    return { rows: rows.slice(0, limit), legend: legend };
  }
  function generateAutoCallouts() {
    if (state.busy) return;
    var limit = Math.max(AUTO_CALLOUT_MIN, Math.min(AUTO_CALLOUT_MAX, Math.round(Number(state.autoLimit)) || AUTO_CALLOUT_DEFAULT));
    state.autoLimit = limit;
    var res = autoCalloutRows(limit, state.autoMode);
    if (res.error) {
      state.autoProposals = [];
      state.autoEditingId = null;
      setAutoHint(res.error, true);
      refreshCalloutRender();
      return;
    }
    state.autoEditingId = null;
    state.autoProposals = res.rows.map(function (row, i) {
      return {
        id: 'p' + (++state.autoProposalSeq),
        featureIndex: row.index,
        text: autoCalloutText(row.index, row.value, res.legend),
        side: autoCalloutSideForFeature(row.index),
        lineStyle: 'elbow',
        color: CALLOUT_DEFAULT_COLOR,
        size: 12,
        halo: true,
        visible: true, label: null, anchor: null,
        source: 'auto', autoPlace: true,
        metricValue: row.value, rank: i + 1
      };
    });
    setAutoHint(tr('Callouts propuestos: acepta, edita o descarta cada uno.',
      'Callouts proposed: accept, edit or discard each one.'), false);
    refreshCalloutRender();
  }
  function acceptAutoProposal(id) {
    var p = findAutoProposal(id);
    if (!p) return;
    if (!calloutFeatureAt(p.featureIndex)) return;
    state.autoProposals = state.autoProposals.filter(function (item) { return String(item.id) !== String(id); });
    state.callouts.push({
      id: 'c' + (++state.calloutSeq),
      featureIndex: calloutFeatureIndex(p),
      text: String(p.text || '').trim().slice(0, 160) || calloutFeatureName(p.featureIndex),
      side: calloutSide(p.side),
      lineStyle: calloutLineStyle(p.lineStyle),
      color: sanitizeColor(p.color, CALLOUT_DEFAULT_COLOR),
      size: calloutSize(p.size),
      halo: p.halo !== false,
      visible: true, label: null, anchor: null,
      source: 'auto', autoPlace: true,
      metricValue: p.metricValue, rank: p.rank
    });
    if (String(state.autoEditingId) === String(id)) {
      state.autoEditingId = null;
      var draft = state.calloutDraft || calloutDraftDefaults();
      state.calloutDraft = {
        featureIndex: null, text: '', side: calloutSide(draft.side), lineStyle: calloutLineStyle(draft.lineStyle),
        color: sanitizeColor(draft.color, CALLOUT_DEFAULT_COLOR), size: calloutSize(draft.size), halo: draft.halo !== false
      };
    }
    setAutoHint(tr('Callout aceptado y añadido al PDF.', 'Callout accepted and added to the PDF.'), false);
    refreshCalloutRender();
  }
  function discardAutoProposal(id) {
    if (!findAutoProposal(id)) return;
    state.autoProposals = state.autoProposals.filter(function (item) { return String(item.id) !== String(id); });
    if (String(state.autoEditingId) === String(id)) {
      state.autoEditingId = null;
      state.calloutDraft = calloutDraftDefaults();
    }
    setAutoHint(tr('Propuesta descartada.', 'Proposal discarded.'), false);
    refreshCalloutRender();
  }
  function editAutoProposal(id) {
    var p = findAutoProposal(id);
    if (!p) return;
    state.autoEditingId = String(p.id);
    state.calloutSelected = null;
    state.calloutPick = false;
    state.calloutDraft = {
      featureIndex: calloutFeatureIndex(p),
      text: p.text || '',
      side: calloutSide(p.side),
      lineStyle: calloutLineStyle(p.lineStyle),
      color: sanitizeColor(p.color, CALLOUT_DEFAULT_COLOR),
      size: calloutSize(p.size),
      halo: p.halo !== false
    };
    setCalloutHint('', false);
    updateCalloutUI();
  }
  function renderAutoCalloutList() {
    var list = document.getElementById('pdfx-auto-callout-list');
    if (!list) return;
    var proposals = state.autoProposals || [];
    list.innerHTML = proposals.map(function (p) {
      var id = esc(String(p.id));
      var editing = String(state.autoEditingId) === String(p.id);
      var meta = [p.rank ? '#' + p.rank : '', calloutSideLabel(calloutSide(p.side)),
        calloutLineLabel(calloutLineStyle(p.lineStyle))].filter(Boolean).join(' · ');
      return '<li class="pdfx-auto-callout-item' + (editing ? ' on' : '') + '" data-auto-row="' + id + '">' +
        '<span class="pdfx-auto-callout-copy">' +
          '<span class="pdfx-auto-callout-text">' + esc(p.text) + '</span>' +
          '<span class="pdfx-auto-callout-meta">' + esc(meta) + '</span>' +
        '</span>' +
        '<span class="pdfx-auto-callout-actions">' +
          '<button type="button" class="mana-btn mana-btn--primary mana-btn--xs pdfx-btn" data-auto-accept="' + id +
            '" aria-label="' + esc(tr('Aceptar callout: ', 'Accept callout: ') + p.text) + '">' +
            esc(tr('Aceptar', 'Accept')) + '</button>' +
          '<button type="button" class="mana-btn mana-btn--ghost mana-btn--xs pdfx-btn" data-auto-edit="' + id +
            '" aria-label="' + esc(tr('Editar callout: ', 'Edit callout: ') + p.text) + '">' +
            esc(tr('Editar', 'Edit')) + '</button>' +
          '<button type="button" class="mana-btn mana-btn--ghost mana-btn--xs pdfx-btn" data-auto-discard="' + id +
            '" aria-label="' + esc(tr('Descartar callout: ', 'Discard callout: ') + p.text) + '">' +
            esc(tr('Descartar', 'Discard')) + '</button>' +
        '</span>' +
        '</li>';
    }).join('');
  }
  function updateAutoCalloutUI(wrap) {
    if (!wrap) return;
    var input = document.getElementById('pdfx-auto-callout-limit');
    if (input) {
      if (document.activeElement !== input) input.value = String(state.autoLimit);
    }
    wrap.querySelectorAll('[data-auto-mode]').forEach(function (b) {
      var on = b.getAttribute('data-auto-mode') === state.autoMode;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    renderAutoCalloutList();
  }
  function setCalloutTemplateHint(message, warning) {
    var hint = document.getElementById('pdfx-callout-template-hint');
    if (!hint) return;
    hint.textContent = message || '';
    hint.classList.toggle('is-warning', !!warning);
  }
  function renderCalloutTemplates(selectId) {
    var select = document.getElementById('pdfx-callout-template-select');
    if (!select) return;
    var templates = loadCalloutTemplates();
    var previous = selectId != null ? String(selectId) : select.value;
    if (!templates.length) {
      select.innerHTML = '<option value="">' + esc(tr('Sin plantillas guardadas', 'No saved templates')) + '</option>';
      select.value = '';
    } else {
      select.innerHTML = templates.map(function (t) {
        return '<option value="' + esc(t.id) + '">' + esc(t.name + ' · ' + t.callouts.length) + '</option>';
      }).join('');
      if (previous && templates.some(function (t) { return t.id === previous; })) {
        select.value = previous;
      } else {
        select.value = templates[templates.length - 1].id;
      }
    }
    var apply = document.getElementById('pdfx-callout-template-apply');
    var del = document.getElementById('pdfx-callout-template-delete');
    if (apply) apply.disabled = !templates.length;
    if (del) del.disabled = !templates.length;
  }
  function saveCurrentCalloutTemplate() {
    if (!state.ctx) return;
    var callouts = (state.callouts || []).map(serializeCallout).filter(Boolean);
    if (!callouts.length) {
      setCalloutTemplateHint(tr('Añade al menos un callout antes de guardar una plantilla.',
        'Add at least one callout before saving a template.'), true);
      return;
    }
    var input = document.getElementById('pdfx-callout-template-name');
    var name = String((input && input.value) || '').trim().slice(0, 60);
    var templates = loadCalloutTemplates();
    if (!name) name = tr('Plantilla ', 'Template ') + (templates.length + 1);
    var id = 't' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
    templates.push({ id: id, name: name, createdAt: Date.now(), callouts: callouts });
    if (!saveCalloutTemplates(templates)) {
      setCalloutTemplateHint(tr('No se pudo guardar la plantilla en este navegador.',
        'Could not save the template in this browser.'), true);
      return;
    }
    if (input) input.value = '';
    renderCalloutTemplates(id);
    setCalloutTemplateHint(tr('Plantilla guardada: ', 'Template saved: ') + name, false);
  }
  function applySavedCalloutTemplate() {
    var select = document.getElementById('pdfx-callout-template-select');
    var id = select ? select.value : '';
    var templates = loadCalloutTemplates();
    var tpl = null;
    for (var i = 0; i < templates.length; i++) {
      if (templates[i].id === id) { tpl = templates[i]; break; }
    }
    if (!tpl) {
      setCalloutTemplateHint(tr('Elige una plantilla guardada.', 'Choose a saved template.'), true);
      return;
    }
    var restored = deserializeCallouts(tpl.callouts, { keepIds: false });
    if (!restored.length) {
      setCalloutTemplateHint(tr('La plantilla no tiene elementos en este mapa.',
        'The template has no features on this map.'), true);
      return;
    }
    state.callouts = restored;
    state.calloutSelected = null;
    state.autoEditingId = null;
    state.calloutPick = false;
    state.calloutDraft = calloutDraftDefaults();
    setCalloutHint(tr('Plantilla aplicada: ', 'Template applied: ') + tpl.name, false);
    refreshCalloutRender();
    setCalloutTemplateHint(tr('Plantilla aplicada: ', 'Template applied: ') + tpl.name, false);
  }
  function deleteSavedCalloutTemplate() {
    var select = document.getElementById('pdfx-callout-template-select');
    var id = select ? select.value : '';
    if (!id) {
      setCalloutTemplateHint(tr('No hay ninguna plantilla que eliminar.', 'There is no template to delete.'), true);
      return;
    }
    var templates = loadCalloutTemplates();
    var removed = null;
    templates = templates.filter(function (t) {
      if (t.id === id) { removed = t; return false; }
      return true;
    });
    if (!removed) return;
    saveCalloutTemplates(templates);
    renderCalloutTemplates(templates.length ? templates[templates.length - 1].id : '');
    setCalloutTemplateHint(tr('Plantilla eliminada: ', 'Template deleted: ') + removed.name, false);
  }
  function updateCalloutUI() {
    var wrap = document.getElementById('pdfx-modal');
    if (!wrap || !state.ctx) return;
    // La UI de gestión de callouts ya no existe: los callouts son automáticos.
    if (!document.getElementById('pdfx-callouts')) return;
    if (!state.calloutDraft) state.calloutDraft = calloutDraftDefaults();
    var draft = state.calloutDraft;
    var select = document.getElementById('pdfx-callout-feature');
    if (select) {
      var opts = calloutFeatureOptions();
      var current = draft.featureIndex != null && calloutFeatureAt(draft.featureIndex) ? String(draft.featureIndex) : '';
      select.innerHTML = '<option value="">' + esc(tr('Elige un elemento…', 'Choose a feature…')) + '</option>' +
        opts.map(function (o) {
          return '<option value="' + o.index + '">' + esc(o.name) + '</option>';
        }).join('');
      select.value = current;
    }
    var text = document.getElementById('pdfx-callout-text');
    if (text && text.value !== (draft.text || '')) text.value = draft.text || '';
    wrap.querySelectorAll('[data-callout-side]').forEach(function (b) {
      var on = b.getAttribute('data-callout-side') === calloutSide(draft.side);
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    wrap.querySelectorAll('[data-callout-line]').forEach(function (b) {
      var on = b.getAttribute('data-callout-line') === calloutLineStyle(draft.lineStyle);
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    var color = document.getElementById('pdfx-callout-color');
    if (color) color.value = sanitizeColor(draft.color, CALLOUT_DEFAULT_COLOR);
    var size = document.getElementById('pdfx-callout-size');
    if (size) size.value = String(calloutSize(draft.size));
    var halo = document.getElementById('pdfx-callout-halo');
    if (halo) {
      halo.checked = draft.halo !== false;
      var haloLabel = halo.closest('.pdfx-check');
      if (haloLabel) haloLabel.classList.toggle('on', draft.halo !== false);
    }
    var editing = !!selectedCallout() || !!autoEditingProposal();
    var save = document.getElementById('pdfx-callout-save');
    if (save) {
      var label = save.querySelector('span');
      if (label) label.textContent = editing ? tr('Guardar cambios', 'Save changes') : tr('Añadir callout', 'Add callout');
    }
    var cancel = document.getElementById('pdfx-callout-cancel');
    if (cancel) cancel.hidden = !editing;
    var count = document.getElementById('pdfx-callout-count');
    if (count) count.textContent = String((state.callouts || []).length);
    renderCalloutList();
    updateAutoCalloutUI(wrap);
    renderCalloutTemplates();
    updateCalloutPickUI();
    layoutCalloutOverlay();
  }
  function refreshCalloutRender() {
    state.cache = {};
    clearShareArtifact();
    persistPdfConfig();
    updateCalloutUI();
    renderPreview();
    renderThumbs();
  }
  function scheduleCalloutRender() {
    if (state.calloutRaf) return;
    var run = function () {
      state.calloutRaf = 0;
      if (!isOpen()) return;
      state.cache = {};
      clearShareArtifact();
      renderPreview();
      renderThumbs();
    };
    if (typeof requestAnimationFrame === 'function') state.calloutRaf = requestAnimationFrame(run);
    else state.calloutRaf = setTimeout(run, 16);
  }
  function setCalloutDraftFeature(index) {
    if (!state.calloutDraft) state.calloutDraft = calloutDraftDefaults();
    var draft = state.calloutDraft;
    if (index == null || index === '') { draft.featureIndex = null; return; }
    var n = Number(index);
    if (!calloutFeatureAt(n)) return;
    var oldName = draft.featureIndex != null ? calloutFeatureName(draft.featureIndex) : '';
    draft.featureIndex = n;
    if (!draft.text || draft.text === oldName) draft.text = calloutFeatureName(n);
  }
  function cancelCalloutEdit() {
    state.calloutSelected = null;
    state.autoEditingId = null;
    var draft = state.calloutDraft || calloutDraftDefaults();
    state.calloutDraft = {
      featureIndex: null, text: '', side: calloutSide(draft.side), lineStyle: calloutLineStyle(draft.lineStyle),
      color: sanitizeColor(draft.color, CALLOUT_DEFAULT_COLOR), size: calloutSize(draft.size), halo: draft.halo !== false
    };
    setCalloutHint('', false);
    updateCalloutUI();
  }
  function saveCalloutDraft() {
    if (state.busy) return;
    var draft = state.calloutDraft || calloutDraftDefaults();
    if (draft.featureIndex == null || !calloutFeatureAt(draft.featureIndex)) {
      setCalloutHint(tr('Elige un elemento del mapa para el callout.', 'Choose a map feature for the callout.'), true);
      return;
    }
    var text = String(draft.text == null ? '' : draft.text).trim();
    if (!text) text = calloutFeatureName(draft.featureIndex);
    if (!text) {
      setCalloutHint(tr('Escribe el texto del callout.', 'Write the callout text.'), true);
      return;
    }
    var values = {
      featureIndex: Math.round(Number(draft.featureIndex)),
      text: text.slice(0, 160),
      side: calloutSide(draft.side),
      lineStyle: calloutLineStyle(draft.lineStyle),
      color: sanitizeColor(draft.color, CALLOUT_DEFAULT_COLOR),
      size: calloutSize(draft.size),
      halo: draft.halo !== false
    };
    var proposal = autoEditingProposal();
    if (proposal) {
      Object.keys(values).forEach(function (k) { proposal[k] = values[k]; });
      state.autoEditingId = null;
      setCalloutHint(tr('Propuesta actualizada.', 'Proposal updated.'), false);
      setAutoHint(tr('Propuesta editada. Acéptala o descártala en Destacados.',
        'Proposal edited. Accept or discard it in Highlights.'), false);
    } else {
      var editing = selectedCallout();
      if (editing) {
        Object.keys(values).forEach(function (k) { editing[k] = values[k]; });
        state.calloutSelected = null;
        setCalloutHint(tr('Callout actualizado.', 'Callout updated.'), false);
      } else {
        state.callouts.push(Object.assign({
          id: 'c' + (++state.calloutSeq),
          visible: true, label: null, anchor: null
        }, values));
        state.calloutSelected = null;
        setCalloutHint(tr('Callout añadido.', 'Callout added.'), false);
      }
    }
    state.calloutDraft = {
      featureIndex: null, text: '', side: values.side, lineStyle: values.lineStyle,
      color: values.color, size: values.size, halo: values.halo
    };
    refreshCalloutRender();
  }
  function selectCalloutForEdit(id) {
    var c = findCallout(id);
    if (!c) return;
    state.calloutSelected = String(c.id);
    state.autoEditingId = null;
    state.calloutPick = false;
    state.calloutDraft = {
      featureIndex: calloutFeatureIndex(c),
      text: c.text || '',
      side: calloutSide(c.side),
      lineStyle: calloutLineStyle(c.lineStyle),
      color: sanitizeColor(c.color, CALLOUT_DEFAULT_COLOR),
      size: calloutSize(c.size),
      halo: c.halo !== false
    };
    setCalloutHint(tr('Callout seleccionado. Con el foco en un asa, las flechas mueven la etiqueta o el ancla.',
      'Callout selected. With focus on a handle, arrow keys move the label or anchor.'), false);
    updateCalloutUI();
    var handle = document.querySelector('#pdfx-callout-overlay [data-callout-handle="label"]');
    if (handle && typeof handle.focus === 'function') {
      try { handle.focus({ preventScroll: true }); } catch (err) { handle.focus(); }
    }
  }
  function toggleCalloutVisible(id) {
    var c = findCallout(id);
    if (!c) return;
    c.visible = c.visible === false;
    setCalloutHint(c.visible === false ? tr('Callout oculto.', 'Callout hidden.') : tr('Callout visible.', 'Callout shown.'), false);
    refreshCalloutRender();
  }
  function deleteCallout(id) {
    var c = findCallout(id);
    if (!c) return;
    state.callouts = state.callouts.filter(function (item) { return String(item.id) !== String(id); });
    if (String(state.calloutSelected) === String(id)) {
      state.calloutSelected = null;
      var draft = state.calloutDraft || calloutDraftDefaults();
      state.calloutDraft = {
        featureIndex: null, text: '', side: calloutSide(draft.side), lineStyle: calloutLineStyle(draft.lineStyle),
        color: sanitizeColor(draft.color, CALLOUT_DEFAULT_COLOR), size: calloutSize(draft.size), halo: draft.halo !== false
      };
    }
    setCalloutHint(tr('Callout eliminado.', 'Callout deleted.'), false);
    refreshCalloutRender();
  }
  function previewPagePoint(e) {
    var img = document.querySelector('#pdfx-preview img');
    if (!img) return null;
    var r = img.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    var tpl = activeTemplate();
    return { x: (e.clientX - r.left) / r.width * tpl.designW, y: (e.clientY - r.top) / r.height * tpl.designH };
  }
  function pagePointToGeo(x, y, p) {
    if (!p || !p.s) return null;
    var lon = p.minX + (x - p.ox) / p.s;
    var m = p.maxY - (y - p.oy) / p.s;
    var lat = (2 * Math.atan(Math.exp(m / DEG)) - Math.PI / 2) * DEG;
    if (!isFinite(lon) || !isFinite(lat)) return null;
    return { lon: wrapLon(lon), lat: Math.max(-90, Math.min(90, lat)) };
  }
  function nearestCalloutFeature(pt) {
    var layout = state.mapLayout;
    var ctx = state.ctx;
    if (!layout || !ctx) return null;
    var all = ctx.allFeats || [];
    var source = (ctx.feats && ctx.feats.length) ? ctx.feats : all;
    var best = null, bestD = Infinity;
    source.forEach(function (f) {
      var idx = all.indexOf(f);
      if (idx < 0) return;
      var a = labelAnchor(f.geometry, layout.p);
      if (!a) return;
      var dx = a.x - pt.x, dy = a.y - pt.y;
      var d = Math.sqrt(dx * dx + dy * dy);
      if (d < bestD) { bestD = d; best = { index: idx }; }
    });
    return best;
  }
  function onCalloutPreviewClick(e) {
    if (!state.calloutPick || state.busy) return;
    if (e.target && e.target.closest && e.target.closest('[data-callout-handle]')) return;
    var pt = previewPagePoint(e);
    if (!pt) return;
    var hit = nearestCalloutFeature(pt);
    if (!hit) {
      setCalloutHint(tr('No hay ningún elemento en el encuadre.', 'There is no feature in this frame.'), true);
      return;
    }
    setCalloutDraftFeature(hit.index);
    state.calloutPick = false;
    updateCalloutUI();
    setCalloutHint(tr('Elemento elegido en el mapa.', 'Feature picked on the map.'), false);
  }
  function onCalloutHandleDown(e) {
    var handle = e.target && e.target.closest ? e.target.closest('[data-callout-handle]') : null;
    if (!handle) return;
    var c = selectedCallout();
    if (!c) return;
    e.preventDefault();
    e.stopPropagation();
    if (typeof handle.focus === 'function') {
      try { handle.focus({ preventScroll: true }); } catch (err) { handle.focus(); }
    }
    state.calloutDrag = {
      id: String(c.id),
      kind: handle.getAttribute('data-callout-handle'),
      pointerId: e.pointerId
    };
    try { if (handle.setPointerCapture) handle.setPointerCapture(e.pointerId); } catch (err) { /* sin captura */ }
  }
  // Mover con teclado: las asas son botones enfocables y las flechas desplazan
  // la etiqueta (en coordenadas de página) o el ancla (en coordenadas
  // geográficas). El paso base es fino y con Mayús se multiplica por 4.
  function moveCalloutByPageDelta(kind, dx, dy) {
    var c = selectedCallout();
    var layout = state.mapLayout;
    if (!c || !layout || !layout.p || !layout.rect) return false;
    var p = layout.p, rect = layout.rect;
    var cached = calloutLayoutCache && calloutLayoutCache.map ? calloutLayoutCache.map[String(c.id)] : null;
    if (kind === 'label') {
      var baseCx, baseCy;
      if (c.label && isFinite(Number(c.label.u)) && isFinite(Number(c.label.v))) {
        baseCx = rect.x + Number(c.label.u) * rect.w;
        baseCy = rect.y + Number(c.label.v) * rect.h;
      } else if (cached) {
        baseCx = cached.cx;
        baseCy = cached.cy;
      } else {
        var L = calloutLayout(c, p, rect);
        if (!L) return false;
        baseCx = L.cx;
        baseCy = L.cy;
      }
      var u = Math.max(0.02, Math.min(0.98, (baseCx + dx - rect.x) / rect.w));
      var v = Math.max(0.02, Math.min(0.98, (baseCy + dy - rect.y) / rect.h));
      c.label = { u: u, v: v };
      setCalloutHint(tr('Etiqueta movida: ' + Math.round(u * 100) + ' % horizontal, ' + Math.round(v * 100) + ' % vertical.',
        'Label moved: ' + Math.round(u * 100) + '% across, ' + Math.round(v * 100) + '% down.'), false);
    } else {
      var curX, curY;
      if (Array.isArray(c.anchor) && c.anchor.length >= 2 &&
          isFinite(Number(c.anchor[0])) && isFinite(Number(c.anchor[1]))) {
        curX = p.tx(wrapLonNear(Number(c.anchor[0]), p.lonCenter));
        curY = p.ty(mercY(Number(c.anchor[1])));
      } else if (cached) {
        curX = cached.anchor.x;
        curY = cached.anchor.y;
      } else {
        var LA = calloutLayout(c, p, rect);
        if (!LA) return false;
        curX = LA.anchor.x;
        curY = LA.anchor.y;
      }
      var geo = pagePointToGeo(curX + dx, curY + dy, p);
      if (!geo) return false;
      c.anchor = [geo.lon, geo.lat];
      setCalloutHint(tr('Ancla movida: ' + num(geo.lat, 2) + '°, ' + num(geo.lon, 2) + '°.',
        'Anchor moved: ' + num(geo.lat, 2) + '°, ' + num(geo.lon, 2) + '°.'), false);
    }
    scheduleCalloutRender();
    persistPdfConfig();
    return true;
  }
  function onCalloutHandleKeyDown(e) {
    var handle = e.target && e.target.closest ? e.target.closest('[data-callout-handle]') : null;
    if (!handle) return;
    var dir = null;
    if (e.key === 'ArrowLeft') dir = [-1, 0];
    else if (e.key === 'ArrowRight') dir = [1, 0];
    else if (e.key === 'ArrowUp') dir = [0, -1];
    else if (e.key === 'ArrowDown') dir = [0, 1];
    if (!dir) return;
    if (state.busy) return;
    e.preventDefault();
    e.stopPropagation();
    var step = e.shiftKey ? 16 : 4;
    moveCalloutByPageDelta(handle.getAttribute('data-callout-handle'), dir[0] * step, dir[1] * step);
  }
  function onCalloutDragMove(e) {
    var d = state.calloutDrag;
    if (!d) return;
    if (d.pointerId != null && e.pointerId != null && d.pointerId !== e.pointerId) return;
    var c = findCallout(d.id);
    var layout = state.mapLayout;
    if (!c || !layout) return;
    var pt = previewPagePoint(e);
    if (!pt) return;
    if (d.kind === 'label') {
      var u = (pt.x - layout.rect.x) / layout.rect.w;
      var v = (pt.y - layout.rect.y) / layout.rect.h;
      c.label = { u: Math.max(0.02, Math.min(0.98, u)), v: Math.max(0.02, Math.min(0.98, v)) };
    } else if (d.kind === 'anchor') {
      var geo = pagePointToGeo(pt.x, pt.y, layout.p);
      if (geo) c.anchor = [geo.lon, geo.lat];
    }
    scheduleCalloutRender();
  }
  function onCalloutDragEnd() {
    if (!state.calloutDrag) return;
    state.calloutDrag = null;
    if (state.calloutRaf) {
      try { if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(state.calloutRaf); } catch (e) {}
      clearTimeout(state.calloutRaf);
      state.calloutRaf = 0;
    }
    if (!isOpen()) return;
    state.cache = {};
    clearShareArtifact();
    persistPdfConfig();
    setCalloutHint(tr('Posición del callout actualizada.', 'Callout position updated.'), false);
    renderPreview();
    renderThumbs();
  }
  function resetCalloutState() {
    if (state.calloutRaf) {
      try { if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(state.calloutRaf); } catch (e) {}
      clearTimeout(state.calloutRaf);
      state.calloutRaf = 0;
    }
    state.callouts = [];
    state.calloutSeq = 0;
    state.calloutSelected = null;
    state.calloutPick = false;
    state.calloutDraft = calloutDraftDefaults();
    state.calloutDrag = null;
    state.autoProposals = [];
    state.autoProposalSeq = 0;
    state.autoLimit = AUTO_CALLOUT_DEFAULT;
    state.autoMode = 'top';
    state.autoEditingId = null;
    state.mapLayout = null;
    var overlay = document.getElementById('pdfx-callout-overlay');
    if (overlay) { overlay.hidden = true; overlay.innerHTML = ''; }
    var autoHint = document.getElementById('pdfx-auto-callout-hint');
    if (autoHint) { autoHint.textContent = ''; autoHint.classList.remove('is-warning'); }
    var prev = document.getElementById('pdfx-preview');
    if (prev) prev.classList.remove('is-picking-callout');
  }
  function bindCalloutControls(wrap) {
    if (!wrap || !wrap.querySelector('#pdfx-callouts')) return;
    var select = wrap.querySelector('#pdfx-callout-feature');
    if (select) select.addEventListener('change', function (e) {
      setCalloutDraftFeature(e.target.value);
      updateCalloutUI();
    });
    var textInput = wrap.querySelector('#pdfx-callout-text');
    if (textInput) textInput.addEventListener('input', function (e) {
      if (!state.calloutDraft) state.calloutDraft = calloutDraftDefaults();
      state.calloutDraft.text = e.target.value;
    });
    wrap.querySelectorAll('[data-callout-side]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (state.busy) return;
        if (!state.calloutDraft) state.calloutDraft = calloutDraftDefaults();
        state.calloutDraft.side = calloutSide(btn.getAttribute('data-callout-side'));
        updateCalloutUI();
      });
    });
    wrap.querySelectorAll('[data-callout-line]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (state.busy) return;
        if (!state.calloutDraft) state.calloutDraft = calloutDraftDefaults();
        state.calloutDraft.lineStyle = calloutLineStyle(btn.getAttribute('data-callout-line'));
        updateCalloutUI();
      });
    });
    var color = wrap.querySelector('#pdfx-callout-color');
    if (color) color.addEventListener('input', function (e) {
      if (!state.calloutDraft) state.calloutDraft = calloutDraftDefaults();
      state.calloutDraft.color = e.target.value;
    });
    var size = wrap.querySelector('#pdfx-callout-size');
    if (size) size.addEventListener('input', function (e) {
      if (!state.calloutDraft) state.calloutDraft = calloutDraftDefaults();
      state.calloutDraft.size = e.target.value;
    });
    var halo = wrap.querySelector('#pdfx-callout-halo');
    if (halo) halo.addEventListener('change', function (e) {
      if (!state.calloutDraft) state.calloutDraft = calloutDraftDefaults();
      state.calloutDraft.halo = !!e.target.checked;
      var label = e.target.closest('.pdfx-check');
      if (label) label.classList.toggle('on', !!e.target.checked);
    });
    var save = wrap.querySelector('#pdfx-callout-save');
    if (save) save.addEventListener('click', saveCalloutDraft);
    var cancel = wrap.querySelector('#pdfx-callout-cancel');
    if (cancel) cancel.addEventListener('click', cancelCalloutEdit);
    var pick = wrap.querySelector('#pdfx-callout-pick');
    if (pick) pick.addEventListener('click', function () {
      if (state.busy) return;
      state.calloutPick = !state.calloutPick;
      updateCalloutPickUI();
      setCalloutHint(state.calloutPick
        ? tr('Haz clic en un elemento de la vista previa.', 'Click a feature in the preview.')
        : '', false);
    });
    var list = wrap.querySelector('#pdfx-callout-list');
    if (list) list.addEventListener('click', function (e) {
      var edit = e.target.closest('[data-callout-edit]');
      if (edit) { selectCalloutForEdit(edit.getAttribute('data-callout-edit')); return; }
      var toggle = e.target.closest('[data-callout-toggle]');
      if (toggle) { toggleCalloutVisible(toggle.getAttribute('data-callout-toggle')); return; }
      var del = e.target.closest('[data-callout-delete]');
      if (del) { deleteCallout(del.getAttribute('data-callout-delete')); }
    });
    var autoLimit = wrap.querySelector('#pdfx-auto-callout-limit');
    if (autoLimit) autoLimit.addEventListener('input', function (e) {
      var n = Math.round(Number(e.target.value));
      state.autoLimit = isFinite(n) ? Math.max(AUTO_CALLOUT_MIN, Math.min(AUTO_CALLOUT_MAX, n)) : AUTO_CALLOUT_DEFAULT;
      persistPdfConfig();
    });
    if (autoLimit) autoLimit.addEventListener('change', function (e) {
      var n = Math.round(Number(e.target.value));
      state.autoLimit = isFinite(n) ? Math.max(AUTO_CALLOUT_MIN, Math.min(AUTO_CALLOUT_MAX, n)) : AUTO_CALLOUT_DEFAULT;
      e.target.value = String(state.autoLimit);
      persistPdfConfig();
    });
    wrap.querySelectorAll('[data-auto-mode]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (state.busy) return;
        state.autoMode = btn.getAttribute('data-auto-mode') === 'bottom' ? 'bottom' : 'top';
        persistPdfConfig();
        updateAutoCalloutUI(wrap);
      });
    });
    var autoGenerate = wrap.querySelector('#pdfx-auto-callout-generate');
    if (autoGenerate) autoGenerate.addEventListener('click', generateAutoCallouts);
    var autoList = wrap.querySelector('#pdfx-auto-callout-list');
    if (autoList) autoList.addEventListener('click', function (e) {
      var accept = e.target.closest('[data-auto-accept]');
      if (accept) { acceptAutoProposal(accept.getAttribute('data-auto-accept')); return; }
      var edit = e.target.closest('[data-auto-edit]');
      if (edit) { editAutoProposal(edit.getAttribute('data-auto-edit')); return; }
      var discard = e.target.closest('[data-auto-discard]');
      if (discard) { discardAutoProposal(discard.getAttribute('data-auto-discard')); }
    });
    var preview = wrap.querySelector('#pdfx-preview');
    if (preview) preview.addEventListener('click', onCalloutPreviewClick);
    var templateSave = wrap.querySelector('#pdfx-callout-template-save');
    if (templateSave) templateSave.addEventListener('click', saveCurrentCalloutTemplate);
    var templateApply = wrap.querySelector('#pdfx-callout-template-apply');
    if (templateApply) templateApply.addEventListener('click', applySavedCalloutTemplate);
    var templateDelete = wrap.querySelector('#pdfx-callout-template-delete');
    if (templateDelete) templateDelete.addEventListener('click', deleteSavedCalloutTemplate);
    var templateName = wrap.querySelector('#pdfx-callout-template-name');
    if (templateName) templateName.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); saveCurrentCalloutTemplate(); }
    });
    var overlay = wrap.querySelector('#pdfx-callout-overlay');
    if (overlay) overlay.addEventListener('pointerdown', onCalloutHandleDown);
    if (overlay) overlay.addEventListener('keydown', onCalloutHandleKeyDown);
    window.addEventListener('pointermove', onCalloutDragMove);
    window.addEventListener('pointerup', onCalloutDragEnd);
    window.addEventListener('pointercancel', onCalloutDragEnd);
  }

  // ── Encuadre por capa ──
  // El desplegable «Ajustar a…» lista cada `_manaGroupName` visible (sanitizeGeo
  // ya descartó las capas ocultas) y encuadra el mapa sobre sus bounds, sin
  // dibujar la zona a mano.
  function groupNameOf(f) {
    var p = (f && f.properties) || {};
    return p._manaGroupName == null ? '' : String(p._manaGroupName).trim();
  }
  function visibleGroupNames() {
    var seen = {}, names = [];
    ((state.ctx && state.ctx.allFeats) || []).forEach(function (f) {
      var name = groupNameOf(f);
      if (!name || seen[name]) return;
      seen[name] = true;
      names.push(name);
    });
    return names.sort(function (a, b) {
      try { return a.localeCompare(b, lang() === 'en' ? 'en' : 'es'); } catch (e) { return a < b ? -1 : (a > b ? 1 : 0); }
    });
  }
  function groupBounds(name) {
    var subset = ((state.ctx && state.ctx.allFeats) || []).filter(function (f) {
      return name != null && groupNameOf(f) === name;
    });
    if (!subset.length) return null;
    return fitBounds(bounds({ type: 'FeatureCollection', features: subset }));
  }
  function renderGroupOptions() {
    var box = document.getElementById('pdfx-area-layers');
    var head = document.getElementById('pdfx-area-layers-head');
    var sep = document.getElementById('pdfx-area-layers-sep');
    if (!box) return;
    var names = visibleGroupNames();
    if (!names.length) {
      box.innerHTML = '';
      if (head) head.hidden = true;
      if (sep) sep.hidden = true;
      if (state.frame === 'group') {
        state.frame = 'fit';
        state.group = null;
        state.groupBounds = null;
      }
      return;
    }
    if (head) head.hidden = false;
    if (sep) sep.hidden = false;
    if (state.frame === 'group' && (!state.group || names.indexOf(state.group) === -1)) {
      state.frame = 'fit';
      state.group = null;
      state.groupBounds = null;
    }
    box.innerHTML = names.map(function (n) {
      var on = state.frame === 'group' && state.group === n;
      return '<button type="button" class="pdfx-area-item' + (on ? ' on' : '') + '" role="menuitemradio" aria-checked="' +
        (on ? 'true' : 'false') + '" data-area-group="' + esc(n) + '">' +
        icon('layers') + '<span class="pdfx-area-item-text">' + esc(n) + '</span></button>';
    }).join('');
    if (state.frame === 'group' && state.group && !validBounds(state.groupBounds)) {
      state.groupBounds = groupBounds(state.group);
    }
  }
  function chooseGroup(name) {
    if (state.busy) return;
    dismissRegionPicker();
    var b = name ? groupBounds(name) : null;
    var groupError = !!(name && !b);
    if (groupError) {
      state.frame = 'fit';
      state.group = null;
      state.groupBounds = null;
      setStatus(tr('Esa capa no tiene elementos que encuadrar; se usará todo el mapa.',
        'That layer has no items to frame; the whole map will be used.'), 'warning');
    } else {
      state.frame = b ? 'group' : 'fit';
      state.group = b ? name : null;
      state.groupBounds = b || null;
    }
    rebuildContextForFrame();
    updateFrameUI();
    if (!groupError) showDataStatus();
    track('pdf_frame', { frame: state.frame, requested: 'group' });
    renderPreview();
    renderThumbs();
  }
  function labelMax() {
    if (!state.includeLabels || state.labelDensity === 'none') return 0;
    return state.labelDensity === 'all' ? 500 : 80;
  }
  function updateDensityUI() {
    var wrap = document.getElementById('pdfx-modal');
    if (!wrap) return;
    var box = document.getElementById('pdfx-density');
    if (box) box.hidden = !state.includeLabels;
    wrap.querySelectorAll('[data-density]').forEach(function (b) {
      // Con las etiquetas desactivadas ningún modo aparece elegido: el
      // segmentado no debe contradecir a la casilla. Pulsar un modo vuelve a
      // activar las etiquetas (ver el handler de densidad).
      var on = !!state.includeLabels && b.getAttribute('data-density') === state.labelDensity;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  // «Vista actual» desde el menú: usa el rectángulo visible sin cerrar el
  // estudio. «Ajustar la vista…» es el antiguo botón de captura y permite
  // mover/ampliar el mapa antes de fijarlo.
  function chooseViewFromMenu() {
    if (state.busy) return;
    chooseFrame('view');
  }
  function chooseFrame(frame) {
    if (state.busy) return;
    if (frame === 'region') { openRegionPicker(); return; }
    // Elegir otro encuadre estando en el selector equivale a descartarlo.
    dismissRegionPicker();
    // Un encuadre por capa deja de aplicar al elegir Todo o Vista actual.
    state.group = null;
    state.groupBounds = null;
    var viewError = false;
    if (frame === 'view') {
      var vb = currentMapViewBounds();
      if (!vb) {
        state.frame = 'fit';
        viewError = true;
        setStatus(tr('No se pudo leer la vista actual; se usará todo el mapa.', 'Could not read the current view; using the whole map.'), 'warning');
      } else {
        state.frame = 'view';
        state.mapViewBounds = vb;
      }
    } else {
      state.frame = 'fit';
    }
    rebuildContextForFrame();
    updateFrameUI();
    // Al volver de un encuadre vacío el aviso debe desaparecer.
    if (!viewError) showDataStatus();
    track('pdf_frame', { frame: state.frame, requested: frame });
    renderPreview();
    renderThumbs();
  }
  // Limpia el encuadre activo (zona, vista o capa) y vuelve a «Todo el mapa».
  // Es el atajo del chip: la zona deja de estar aplicada y el selector de
  // región se cierra sin restaurar nada.
  function clearFrame() {
    if (state.busy) return;
    if (pickerOpen()) dismissRegionPicker();
    state.frame = 'fit';
    state.region = null;
    state.regionSource = null;
    state.group = null;
    state.groupBounds = null;
    rebuildContextForFrame();
    updateFrameUI();
    showDataStatus();
    track('pdf_frame', { frame: 'fit', requested: 'clear' });
    renderPreview();
    renderThumbs();
  }
  // Acción compartida por los estados vacíos y los fallos de generación:
  // vuelve al encuadre completo y repinta todo el estudio.
  function useWholeMap() {
    state.frame = 'fit';
    state.region = null;
    state.regionSource = null;
    state.group = null;
    state.groupBounds = null;
    rebuildContextForFrame();
    updateFrameUI();
    showDataStatus();
    renderPreview();
    renderThumbs();
  }

  // ── Capturar la vista sin cerrar el estudio ──
  // El modal tapa el mapa, así que «Vista actual» solo podía leer el encuadre
  // que ya estaba puesto antes de abrirlo. «Capturar vista actual» minimiza el
  // estudio: el mapa recupera los gestos y un segundo toque fija el encuadre con
  // exactamente lo que se ve en ese momento. Cancelar restaura la instantánea.
  function captureBar() { return document.getElementById('pdfx-capture-bar'); }
  function setCaptureNote(message, warning) {
    var note = document.getElementById('pdfx-capture-note');
    if (!note) return;
    note.textContent = message;
    note.classList.toggle('is-warning', !!warning);
  }
  function enterCaptureView() {
    if (state.busy || state.capturing) return;
    var wrap = document.getElementById('pdfx-modal');
    if (!wrap || wrap.hidden) return;
    closeAreaMenu(false);
    closeAreaInfo();
    if (pickerOpen()) cancelRegionPicker();
    state.capturing = {
      frame: state.frame,
      region: state.region,
      regionSource: state.regionSource,
      group: state.group,
      groupBounds: state.groupBounds,
      mapViewBounds: state.mapViewBounds
    };
    setCaptureNote(tr('Mueve y amplía el mapa; después pulsa «Capturar vista».',
      'Move and zoom the map, then press “Capture view”.'), false);
    wrap.classList.add('is-capturing');
    document.documentElement.classList.add('pdfx-capturing');
    var bar = captureBar();
    if (bar) {
      bar.hidden = false;
      var apply = bar.querySelector('[data-capture-apply]');
      if (apply && typeof apply.focus === 'function') apply.focus();
    }
  }
  function restoreCaptureSnapshot() {
    var snap = state.capturing;
    if (!snap) return;
    state.frame = snap.frame;
    state.region = snap.region;
    state.regionSource = snap.regionSource;
    state.group = snap.group;
    state.groupBounds = snap.groupBounds;
    state.mapViewBounds = snap.mapViewBounds;
    state.capturing = null;
  }
  function exitCaptureView(focusBack) {
    var wrap = document.getElementById('pdfx-modal');
    if (wrap) wrap.classList.remove('is-capturing');
    document.documentElement.classList.remove('pdfx-capturing');
    var bar = captureBar();
    if (bar) bar.hidden = true;
    if (focusBack) {
      var open = document.getElementById('pdfx-area-trigger');
      if (open && typeof open.focus === 'function') open.focus();
    }
  }
  function cancelCaptureView() {
    if (!state.capturing) return;
    restoreCaptureSnapshot();
    exitCaptureView(true);
    updateFrameUI();
  }
  function applyCaptureView() {
    if (!state.capturing) return;
    var vb = currentMapViewBounds();
    if (!vb) {
      restoreCaptureSnapshot();
      exitCaptureView(true);
      updateFrameUI();
      setStatus(tr('No se pudo leer la vista actual; se mantiene el encuadre anterior.',
        'Could not read the current view; the previous frame is kept.'), 'warning');
      return;
    }
    state.capturing = null;
    exitCaptureView(true);
    state.frame = 'view';
    state.mapViewBounds = vb;
    state.group = null;
    state.groupBounds = null;
    rebuildContextForFrame();
    updateFrameUI();
    showDataStatus();
    track('pdf_frame', { frame: 'view', requested: 'capture' });
    renderPreview();
    renderThumbs();
  }

  // ── Selector de región ──
  // La miniatura de 1000×625 mantiene su propio encuadre geográfico para poder
  // acercarse a una isla o una provincia pequeña sin tocar el mapa del editor:
  // rueda y doble clic hacen zoom, +/− y el botón de reinicio lo acompañan, y
  // los tiradores recortan o mueven la zona ya dibujada. El desplazamiento por
  // arrastre se reserva a Espacio, botón central o dos dedos para no chocar con
  // el gesto de dibujar un rectángulo nuevo.
  var PICKER_W = 1000, PICKER_H = 625;
  var PICKER_MAX_ZOOM = 256;
  var PICKER_MIN_SEL_PX = 16;
  var PICKER_CLICK_SLOP = 4;
  var pickerRaf = 0;
  function pickerOpen() {
    var picker = document.getElementById('pdfx-picker');
    return !!(state.picker && picker && !picker.hidden);
  }
  function cloneBounds(b) {
    return b ? { minX: b.minX, maxX: b.maxX, minY: b.minY, maxY: b.maxY } : null;
  }
  function pickerRect() { return { x: 0, y: 0, w: PICKER_W, h: PICKER_H }; }
  function pickerGeom() {
    var el = document.getElementById('pdfx-picker-map');
    if (!el) return null;
    var box = el.getBoundingClientRect();
    if (!box.width || !box.height) return null;
    var scale = Math.min(box.width / PICKER_W, box.height / PICKER_H);
    return { scale: scale, dx: (box.width - PICKER_W * scale) / 2, dy: (box.height - PICKER_H * scale) / 2, box: box };
  }
  function pickerPoint(e, raw) {
    var g = pickerGeom();
    if (!g) return null;
    var x = (e.clientX - g.box.left - g.dx) / g.scale;
    var y = (e.clientY - g.box.top - g.dy) / g.scale;
    if (!raw) {
      x = Math.max(0, Math.min(PICKER_W, x));
      y = Math.max(0, Math.min(PICKER_H, y));
    }
    return { x: x, y: y, g: g };
  }
  // El encuadre del selector y el rectángulo de la hoja comparten proporción:
  // así el zoom no deja franjas vacías y el arrastre se traduce directamente.
  function normalizeAspectBounds(b, aspect) {
    if (!validBounds(b)) return null;
    var out = cloneBounds(b);
    var spanX = out.maxX - out.minX, spanY = out.maxY - out.minY;
    if (spanX / spanY < aspect) {
      var wantX = spanY * aspect, cx = (out.minX + out.maxX) / 2;
      out.minX = cx - wantX / 2; out.maxX = cx + wantX / 2;
    } else {
      var wantY = spanX / aspect, cy = (out.minY + out.maxY) / 2;
      out.minY = cy - wantY / 2; out.maxY = cy + wantY / 2;
    }
    return out;
  }
  function pickerProjection() {
    if (!state.picker || !validBounds(state.picker.view)) return null;
    return fit(state.picker.view, pickerRect(), true);
  }
  function geoAtScreen(pt, p) {
    if (!pt || !p) return null;
    return { x: p.minX + (pt.x - p.ox) / p.s, y: p.maxY - (pt.y - p.oy) / p.s };
  }
  function clampGeoPoint(pt) {
    var full = state.picker && state.picker.full;
    if (!full || !pt) return pt;
    return {
      x: Math.max(full.minX, Math.min(full.maxX, pt.x)),
      y: Math.max(full.minY, Math.min(full.maxY, pt.y))
    };
  }
  function geoRect(a, b) {
    return {
      minX: Math.min(a.x, b.x), maxX: Math.max(a.x, b.x),
      minY: Math.min(a.y, b.y), maxY: Math.max(a.y, b.y)
    };
  }
  // Rectángulo con la proporción del marco de la plantilla que nace en
  // `anchor` y crece hacia (sx, sy). Respeta el tamaño mínimo y encaja dentro
  // del mapa completo sin desbordar: es la base de Mayús al dibujar o
  // redimensionar desde una esquina.
  function aspectRectSigned(anchor, sx, sy, w, h, aspect, full, minW, minH) {
    if (!(aspect > 0) || !isFinite(aspect)) return null;
    w = Math.max(0, w || 0);
    h = Math.max(0, h || 0);
    if (!(w > 0) && !(h > 0)) { w = minW || 1; h = w / aspect; }
    else if (!(w > 0)) w = h * aspect;
    else if (!(h > 0)) h = w / aspect;
    else if (w / h > aspect) h = w / aspect;
    else w = h * aspect;
    var needW = Math.max(minW || 0, (minH || 0) * aspect);
    if (w < needW) { w = needW; h = w / aspect; }
    if (full) {
      var maxW = Math.max(0, sx > 0 ? full.maxX - anchor.x : anchor.x - full.minX);
      var maxH = Math.max(0, sy > 0 ? full.maxY - anchor.y : anchor.y - full.minY);
      var fit = Math.min(1, maxW / w, maxH / h);
      if (fit < 1) { w *= fit; h *= fit; }
    }
    if (!(w > 0) || !(h > 0)) return null;
    return geoRect(anchor, { x: anchor.x + sx * w, y: anchor.y + sy * h });
  }
  function pickerAspectRect(anchor, pt, aspect, full) {
    if (!anchor || !pt) return null;
    var dx = pt.x - anchor.x, dy = pt.y - anchor.y;
    var sx = dx < 0 ? -1 : 1;
    var sy = dy < 0 ? -1 : 1;
    if (dx === 0 && full && anchor.x >= full.maxX) sx = -1;
    if (dy === 0 && full && anchor.y >= full.maxY) sy = -1;
    return aspectRectSigned(anchor, sx, sy, Math.abs(dx), Math.abs(dy), aspect, full, 0, 0);
  }
  function clampBounds(b) {
    var full = state.picker && state.picker.full;
    if (!validBounds(b)) return null;
    if (!full) return b;
    var out = {
      minX: Math.max(full.minX, Math.min(full.maxX, b.minX)),
      maxX: Math.max(full.minX, Math.min(full.maxX, b.maxX)),
      minY: Math.max(full.minY, Math.min(full.maxY, b.minY)),
      maxY: Math.max(full.minY, Math.min(full.maxY, b.maxY))
    };
    return validBounds(out) ? out : null;
  }
  function pickerSelPx(b) {
    var p = state.picker && state.picker.p;
    if (!validBounds(b) || !p) return { w: 0, h: 0 };
    return { w: (b.maxX - b.minX) * p.s, h: (b.maxY - b.minY) * p.s };
  }
  // La vista previa flotante puede tapar justo la esquina que se está
  // ajustando. Se oculta con un botón del pie sin salir del selector.
  function setPickerPreviewVisible(visible) {
    var wrap = document.getElementById('pdfx-modal');
    if (!wrap) return;
    var holder = wrap.querySelector('.pdfx-preview-wrap');
    if (holder) holder.classList.toggle('is-preview-off', !visible);
    var btn = wrap.querySelector('[data-picker-preview]');
    if (!btn) return;
    btn.setAttribute('aria-pressed', visible ? 'true' : 'false');
    btn.innerHTML = icon(visible ? 'eye' : 'eyeOff') + '<span>' +
      esc(visible ? tr('Ocultar vista previa', 'Hide preview') : tr('Mostrar vista previa', 'Show preview')) + '</span>';
  }
  function setPickerRecenterVisible(visible) {
    var btn = document.getElementById('pdfx-picker-recenter');
    if (btn) btn.hidden = !visible;
  }
  function clearPickerDragUI() {
    var pickerMap = document.getElementById('pdfx-picker-map');
    if (pickerMap) pickerMap.classList.remove('is-panning', 'is-moving', 'is-resizing', 'is-drawing');
    var sel = document.getElementById('pdfx-picker-sel');
    if (sel) sel.querySelectorAll('.pdfx-picker-handle.is-active').forEach(function (h) {
      h.classList.remove('is-active');
    });
  }
  // Centra el encuadre del selector en la zona existente con margen para
  // seguir ajustando. El rectángulo calculado siempre contiene la selección y
  // queda dentro del mapa base (sin mostrar huecos vacíos).
  function focusPickerSelection(pad) {
    var pk = state.picker;
    if (!pk || !validBounds(pk.sel) || !validBounds(pk.base)) return false;
    var aspect = PICKER_W / PICKER_H;
    var sel = pk.sel, base = pk.base;
    var spanX = sel.maxX - sel.minX, spanY = sel.maxY - sel.minY;
    if (!(spanX > 0) || !(spanY > 0)) return false;
    var wantW = Math.max(spanX * pad, spanY * pad * aspect);
    var wantH = wantW / aspect;
    var baseW = base.maxX - base.minX, baseH = base.maxY - base.minY;
    if (wantW > baseW || wantH > baseH) { wantW = baseW; wantH = baseH; }
    var x0 = (sel.minX + sel.maxX) / 2 - wantW / 2;
    var xMin = Math.max(base.minX, sel.maxX - wantW);
    var xMax = Math.min(base.maxX - wantW, sel.minX);
    if (xMin <= xMax) x0 = Math.max(xMin, Math.min(xMax, x0));
    var y0 = (sel.minY + sel.maxY) / 2 - wantH / 2;
    var yMin = Math.max(base.minY, sel.maxY - wantH);
    var yMax = Math.min(base.maxY - wantH, sel.minY);
    if (yMin <= yMax) y0 = Math.max(yMin, Math.min(yMax, y0));
    pk.view = { minX: x0, maxX: x0 + wantW, minY: y0, maxY: y0 + wantH };
    return true;
  }
  // «Limpiar zona» solo tiene sentido con una selección viva: sin ella el
  // botón aparece deshabilitado en vez de fingir una acción imposible.
  function syncPickerReset() {
    var reset = document.querySelector('[data-picker-reset]');
    if (!reset) return;
    reset.disabled = !(state.picker && validBounds(state.picker.sel));
  }
  function updatePickerNote() {
    syncPickerReset();
    var note = document.getElementById('pdfx-picker-note');
    if (!note) return;
    note.textContent = selectionBounds()
      ? tr('Zona seleccionada', 'Selected area')
      : tr('Ninguna zona seleccionada', 'No area selected');
  }
  function updatePickerApply() {
    var apply = document.querySelector('[data-picker-apply]');
    if (!apply) return;
    var size = pickerSelPx(state.picker && state.picker.sel);
    apply.disabled = !(size.w >= PICKER_MIN_SEL_PX && size.h >= PICKER_MIN_SEL_PX);
  }
  function updatePickerZoomUI() {
    var pk = state.picker;
    if (!pk) return;
    var baseW = pk.base.maxX - pk.base.minX;
    var viewW = pk.view.maxX - pk.view.minX;
    var zoom = baseW / viewW;
    var out = document.querySelector('[data-picker-zoom="out"]');
    var reset = document.querySelector('[data-picker-zoom="reset"]');
    var into = document.querySelector('[data-picker-zoom="in"]');
    if (out) out.disabled = zoom <= 1.0001;
    if (reset) reset.disabled = zoom <= 1.0001;
    if (into) into.disabled = zoom >= PICKER_MAX_ZOOM - 0.001;
    debugPatch({ pickerZoom: Math.round(zoom * 1000) / 1000 });
  }
  function drawPickerSel() {
    var el = document.getElementById('pdfx-picker-sel');
    var g = pickerGeom();
    var pk = state.picker;
    if (!el || !g) return;
    if (!pk || !validBounds(pk.sel) || !pk.p) {
      el.hidden = true;
      setPickerRecenterVisible(false);
      updatePickerGuide();
      return;
    }
    var p = pk.p, v = pk.view, sel = pk.sel;
    // Una zona fuera del encuadre actual no se pinta, pero sigue aplicada:
    // se ofrece «Centrar zona» para no perderla al hacer zoom o desplazar.
    if (sel.maxX < v.minX || sel.minX > v.maxX || sel.maxY < v.minY || sel.minY > v.maxY) {
      el.hidden = true;
      setPickerRecenterVisible(true);
      updatePickerGuide();
      return;
    }
    setPickerRecenterVisible(false);
    var x1 = Math.max(0, Math.min(PICKER_W, p.tx(sel.minX)));
    var x2 = Math.max(0, Math.min(PICKER_W, p.tx(sel.maxX)));
    var y1 = Math.max(0, Math.min(PICKER_H, p.ty(sel.maxY)));
    var y2 = Math.max(0, Math.min(PICKER_H, p.ty(sel.minY)));
    el.style.left = (g.dx + x1 * g.scale) + 'px';
    el.style.top = (g.dy + y1 * g.scale) + 'px';
    el.style.width = Math.max(0, (x2 - x1) * g.scale) + 'px';
    el.style.height = Math.max(0, (y2 - y1) * g.scale) + 'px';
    el.hidden = false;
    // Los tiradores viven dentro del rectángulo: se colocan en su espacio local
    // para que el borde y las esquinas se muevan con el propio elemento.
    var anchors = {
      nw: [x1, y1], n: [(x1 + x2) / 2, y1], ne: [x2, y1], e: [x2, (y1 + y2) / 2],
      se: [x2, y2], s: [(x1 + x2) / 2, y2], sw: [x1, y2], w: [x1, (y1 + y2) / 2]
    };
    el.querySelectorAll('[data-handle]').forEach(function (h) {
      var a = anchors[h.getAttribute('data-handle')];
      if (!a) return;
      h.style.left = ((a[0] - x1) * g.scale) + 'px';
      h.style.top = ((a[1] - y1) * g.scale) + 'px';
    });
    updatePickerGuide();
  }
  // Proporción del marco de mapa de la plantilla vigente. Se toma del
  // rectángulo real capturado al componer la hoja y, si aún no hay, del
  // respaldo estático por plantilla.
  function frameAspect() {
    var a = state.mapFrameAspect;
    if (isFinite(a) && a > 0) return a;
    return FRAME_ASPECT_FALLBACK[state.template] || (1123 / 794);
  }
  // Dibuja el marco de la plantilla sobre el selector y avisa de si el recorte
  // tiene la misma proporción. El marco se dimensiona para contener el encuadre
  // actual (o el visor completo si aún no hay zona), que es exactamente el área
  // que verá el PDF tras ajustar las proporciones.
  function updatePickerGuide() {
    var frameEl = document.getElementById('pdfx-picker-frame');
    var warning = document.getElementById('pdfx-picker-warning');
    var g = pickerGeom();
    var pk = state.picker;
    if (!frameEl) return;
    if (!pickerOpen() || !g || !pk || !validBounds(pk.view)) {
      frameEl.hidden = true;
      if (warning) { warning.textContent = ''; warning.className = 'pdfx-picker-warning'; }
      return;
    }
    var p = pk.p || pickerProjection();
    if (!p) { frameEl.hidden = true; return; }
    var tpl = activeTemplate();
    var aspect = frameAspect();
    var sel = validBounds(pk.sel) ? pk.sel : pk.view;
    var sx1 = p.tx(sel.minX), sx2 = p.tx(sel.maxX);
    var sy1 = p.ty(sel.maxY), sy2 = p.ty(sel.minY);
    var w = Math.abs(sx2 - sx1), h = Math.abs(sy2 - sy1);
    if (!(w > 0) || !(h > 0)) { frameEl.hidden = true; return; }
    var gw, gh;
    if (w / h >= aspect) { gw = w; gh = w / aspect; }
    else { gh = h; gw = h * aspect; }
    var cx = (sx1 + sx2) / 2, cy = (sy1 + sy2) / 2;
    var cssX = g.dx + (cx - gw / 2) * g.scale;
    var cssY = g.dy + (cy - gh / 2) * g.scale;
    var cssW = gw * g.scale;
    var cssH = gh * g.scale;
    var ratio = (w / h) / aspect;
    var matches = Math.abs(ratio - 1) <= FRAME_ASPECT_TOLERANCE;
    frameEl.style.left = cssX + 'px';
    frameEl.style.top = cssY + 'px';
    frameEl.style.width = Math.max(0, cssW) + 'px';
    frameEl.style.height = Math.max(0, cssH) + 'px';
    frameEl.style.setProperty('--pdfx-safe-inset', (Math.min(cssW, cssH) * SAFE_AREA_INSET).toFixed(1) + 'px');
    frameEl.classList.toggle('is-match', matches);
    frameEl.classList.toggle('is-mismatch', !matches);
    // Con una zona ya dibujada, su borde sólido es la única referencia: la
    // guía discontinua solo se muestra antes de elegir zona. Si no coincide la
    // proporción, el aviso de debajo ya explica que se ajustará al marco.
    frameEl.classList.toggle('has-selection', validBounds(pk.sel));
    frameEl.hidden = false;
    var label = document.getElementById('pdfx-picker-frame-label');
    if (label) {
      label.textContent = templateName(tpl) + ' · ' + tpl.size;
      label.classList.toggle('is-match', matches);
      // El rótulo se pega al borde superior del marco, pero se mete dentro si
      // el marco toca el borde del mapa para que nunca quede recortado.
      var mapW = g.box.width || (PICKER_W * g.scale);
      var mapH = g.box.height || (PICKER_H * g.scale);
      var lw = label.offsetWidth || 0;
      var lh = label.offsetHeight || 16;
      var lx = cssX;
      if (lx + lw > mapW - 4) lx = Math.max(4, mapW - lw - 4);
      if (lx < 4) lx = 4;
      var ly = cssY - lh + 3;
      if (ly < 4) ly = cssY + 8;
      if (ly + lh > mapH - 4) ly = Math.max(4, mapH - lh - 4);
      label.style.left = (lx - cssX) + 'px';
      label.style.top = (ly - cssY) + 'px';
    }
    if (warning) {
      warning.classList.toggle('is-match', matches);
      warning.classList.toggle('is-mismatch', !matches);
      warning.textContent = matches
        ? tr('El encuadre coincide con el marco ' + tpl.size + '.', 'The framing matches the ' + tpl.size + ' area.')
        : tr('El encuadre se ajustará al marco ' + tpl.size + ' para llenar la hoja.', 'The framing will be fitted to the ' + tpl.size + ' frame to fill the page.');
    }
    if (debug.last) debugPatch({ frameAspect: aspect, frameMatch: matches, frameGuide: { w: Math.round(gw), h: Math.round(gh) } });
  }
  function schedulePickerPaint() {
    if (pickerRaf) return;
    pickerRaf = window.requestAnimationFrame(function () {
      pickerRaf = 0;
      paintPicker();
    });
  }
  function paintPicker() {
    var canvas = document.getElementById('pdfx-picker-canvas');
    var note = document.getElementById('pdfx-picker-note');
    var apply = document.querySelector('[data-picker-apply]');
    var pk = state.picker;
    if (!canvas) return;
    if (!pk || !validBounds(pk.view)) {
      canvas.innerHTML = '<div class="pdfx-picker-empty">' + icon('map') +
        '<b>' + esc(tr('No hay mapa que encuadrar', 'No map to frame')) + '</b>' +
        '<span>' + esc(tr('Cierra el selector y usa todo el mapa.', 'Close the picker and use the whole map.')) + '</span></div>';
      if (note) note.textContent = tr('No hay mapa que encuadrar', 'No map to frame');
      if (apply) apply.disabled = true;
      setPickerRecenterVisible(false);
      clearPickerDragUI();
      syncPickerReset();
      return;
    }
    var rect = pickerRect();
    pk.p = pickerProjection();
    if (!pk.p) return;
    // El selector es una miniatura de 1000×625: se dibuja con geometría
    // muestreada para no reconstruir decenas de miles de puntos en el DOM.
    var pickerSample = sampledContext(state.ctx, 'picker');
    var inner = renderMap(pickerSample.ctx.geo, rect, {
      id: 'picker', graticule: true, viewBounds: pk.view, cover: true
    });
    canvas.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + PICKER_W + ' ' + PICKER_H +
      '" preserveAspectRatio="xMidYMid meet">' + inner + '</svg>';
    debugPatch({ pickerCost: pickerSample.cost });
    drawPickerSel();
    updatePickerNote();
    updatePickerApply();
    updatePickerZoomUI();
  }
  function initPickerSession() {
    var b = bounds(state.ctx && state.ctx.geo);
    if (!b) { state.picker = null; return false; }
    var base = normalizeAspectBounds(b, PICKER_W / PICKER_H);
    state.picker = {
      full: cloneBounds(b),
      base: base,
      view: cloneBounds(base),
      sel: validBounds(state.regionSource) ? cloneBounds(state.regionSource)
        : (validBounds(state.region) ? cloneBounds(state.region) : null),
      prevFrame: state.frame,
      pointerId: null,
      drag: null,
      touches: null,
      space: false
    };
    // Si se reabre el selector con una zona ya aplicada, el encuadre arranca
    // centrado en ella para poder ajustarla sin buscar una isla o provincia
    // diminuta en el mapa completo.
    focusPickerSelection(1.45);
    return true;
  }
  function setPickerView(view) {
    var pk = state.picker;
    if (!pk || !validBounds(view)) return;
    var base = pk.base;
    var bw = base.maxX - base.minX, bh = base.maxY - base.minY;
    var spanX = view.maxX - view.minX, spanY = view.maxY - view.minY;
    var zoom = bw / spanX;
    if (!isFinite(zoom) || zoom <= 0) return;
    zoom = Math.max(1, Math.min(PICKER_MAX_ZOOM, zoom));
    var w = bw / zoom, h = bh / zoom;
    var cx = (view.minX + view.maxX) / 2;
    var cy = (view.minY + view.maxY) / 2;
    cx = Math.max(base.minX + w / 2, Math.min(base.maxX - w / 2, cx));
    cy = Math.max(base.minY + h / 2, Math.min(base.maxY - h / 2, cy));
    pk.view = { minX: cx - w / 2, maxX: cx + w / 2, minY: cy - h / 2, maxY: cy + h / 2 };
  }
  function zoomPicker(factor, pt) {
    var pk = state.picker;
    if (!pk || !(factor > 0)) return;
    var p = pk.p || pickerProjection();
    if (!p) return;
    var view = pk.view;
    var spanX = view.maxX - view.minX, spanY = view.maxY - view.minY;
    var anchor = pt ? geoAtScreen(pt, p) : { x: (view.minX + view.maxX) / 2, y: (view.minY + view.maxY) / 2 };
    if (!anchor) return;
    var rx = pt ? (anchor.x - view.minX) / spanX : 0.5;
    var ry = pt ? (view.maxY - anchor.y) / spanY : 0.5;
    var w = spanX / factor, h = spanY / factor;
    var minX = anchor.x - rx * w, maxY = anchor.y + ry * h;
    setPickerView({ minX: minX, maxX: minX + w, minY: maxY - h, maxY: maxY });
  }
  function resetPickerView() {
    if (!state.picker) return;
    state.picker.view = cloneBounds(state.picker.base);
    paintPicker();
  }
  // Teclado en el selector de zona: todo el flujo (crear, mover,
  // redimensionar, zoom y aplicar) se completa sin ratón. Las flechas crean
  // una selección centrada si aún no hay ninguna; Mayús+flechas tiran de la
  // esquina inferior derecha reutilizando `resizePickerSelection`.
  function onPickerKeyDown(e) {
    if (!pickerOpen()) return;
    var pk = state.picker;
    if (!pk || !pk.p || !validBounds(pk.view)) return;
    if (e.key === 'Enter') {
      var apply = document.querySelector('[data-picker-apply]');
      if (apply && !apply.disabled) { e.preventDefault(); applyRegionPicker(); }
      return;
    }
    if (e.key === '+' || e.key === '=') { e.preventDefault(); onPickerZoom('in'); return; }
    if (e.key === '-' || e.key === '_') { e.preventDefault(); onPickerZoom('out'); return; }
    var stepX = (pk.view.maxX - pk.view.minX) * 0.05;
    var stepY = (pk.view.maxY - pk.view.minY) * 0.05;
    var dx = e.key === 'ArrowRight' ? stepX : e.key === 'ArrowLeft' ? -stepX : 0;
    var dy = e.key === 'ArrowUp' ? stepY : e.key === 'ArrowDown' ? -stepY : 0;
    if (!dx && !dy) return;
    e.preventDefault();
    if (!validBounds(pk.sel)) {
      var vw = (pk.view.maxX - pk.view.minX) * 0.5, vh = (pk.view.maxY - pk.view.minY) * 0.5;
      var cx = (pk.view.minX + pk.view.maxX) / 2, cy = (pk.view.minY + pk.view.maxY) / 2;
      pk.sel = clampBounds({ minX: cx - vw / 2, maxX: cx + vw / 2, minY: cy - vh / 2, maxY: cy + vh / 2 });
    } else if (e.shiftKey) {
      var corner = { x: pk.sel.maxX + dx, y: pk.sel.maxY + dy };
      pk.sel = resizePickerSelection(pk.sel, 'se', clampGeoPoint(corner), pk);
    } else {
      var moved = cloneBounds(pk.sel);
      moved.minX += dx; moved.maxX += dx; moved.minY += dy; moved.maxY += dy;
      var full = pk.full;
      if (full) {
        var ox = Math.max(full.minX - moved.minX, Math.min(full.maxX - moved.maxX, 0));
        var oy = Math.max(full.minY - moved.minY, Math.min(full.maxY - moved.maxY, 0));
        moved.minX += ox; moved.maxX += ox; moved.minY += oy; moved.maxY += oy;
      }
      pk.sel = moved;
    }
    drawPickerSel();
    updatePickerApply();
    updatePickerNote();
    updateCropPreview();
  }
  function onPickerZoom(action) {
    if (!pickerOpen()) return;
    if (action === 'reset') { resetPickerView(); return; }
    zoomPicker(action === 'in' ? 1.6 : 1 / 1.6, null);
    paintPicker();
  }
  function onPickerWheel(e) {
    if (!pickerOpen()) return;
    if (e.target && e.target.closest && e.target.closest('.pdfx-picker-zoom')) return;
    e.preventDefault();
    var pt = pickerPoint(e);
    if (!pt) return;
    var dy = e.deltaY;
    if (e.deltaMode === 1) dy *= 16;
    else if (e.deltaMode === 2) dy *= PICKER_H;
    var factor = Math.max(0.5, Math.min(2, Math.exp(-dy * 0.0016)));
    zoomPicker(factor, pt);
    schedulePickerPaint();
  }
  function onPickerDblClick(e) {
    if (!pickerOpen()) return;
    if (e.target && e.target.closest && e.target.closest('.pdfx-picker-zoom')) return;
    var pt = pickerPoint(e);
    if (!pt) return;
    e.preventDefault();
    zoomPicker((e.shiftKey || e.altKey) ? 0.5 : 2, pt);
    schedulePickerPaint();
  }
  function pickerTouchPoints() {
    var pk = state.picker;
    if (!pk || !pk.touches) return [];
    return Object.keys(pk.touches).map(function (id) {
      return { id: id, x: pk.touches[id].x, y: pk.touches[id].y };
    });
  }
  function pickerTouchDistance(a, b) {
    return Math.sqrt(Math.pow(a.x - b.x, 2) + Math.pow(a.y - b.y, 2));
  }
  function startPickerPinch() {
    var pk = state.picker;
    var pts = pickerTouchPoints();
    if (!pk || pts.length < 2) return;
    clearPickerDragUI();
    // Si había un rectángulo a medio dibujar, se descarta y se conserva el
    // anterior: el gesto de dos dedos nunca debe dejar una selección a medias.
    if (pk.drag && pk.drag.mode === 'draw') pk.sel = cloneBounds(pk.drag.orig);
    pk.drag = {
      mode: 'pinch', ids: [pts[0].id, pts[1].id],
      startDist: pickerTouchDistance(pts[0], pts[1]),
      startMid: { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 },
      view: cloneBounds(pk.view), p: pk.p || pickerProjection()
    };
    drawPickerSel();
    updatePickerApply();
    updatePickerNote();
  }
  function updatePickerPinch() {
    var pk = state.picker, d = pk && pk.drag;
    if (!d || d.mode !== 'pinch' || !pk.touches || !d.p) return;
    var a = pk.touches[d.ids[0]], b = pk.touches[d.ids[1]];
    if (!a || !b) return;
    var mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    var dist = pickerTouchDistance(a, b);
    var factor = d.startDist > 0 ? dist / d.startDist : 1;
    var spanX = d.view.maxX - d.view.minX, spanY = d.view.maxY - d.view.minY;
    var anchor = geoAtScreen(d.startMid, d.p);
    if (!anchor) return;
    var w = spanX / factor, h = spanY / factor;
    var rx = (anchor.x - d.view.minX) / spanX;
    var ry = (d.view.maxY - anchor.y) / spanY;
    var minX = anchor.x - rx * w, maxY = anchor.y + ry * h;
    var dLon = -(mid.x - d.startMid.x) / d.p.s;
    var dMer = (mid.y - d.startMid.y) / d.p.s;
    setPickerView({
      minX: minX + dLon, maxX: minX + w + dLon,
      minY: maxY - h + dMer, maxY: maxY + dMer
    });
    schedulePickerPaint();
  }
  function onPickerPointerDown(e) {
    if (!pickerOpen()) return;
    if (e.button !== 0 && e.button !== 1) return;
    if (e.target && e.target.closest && (e.target.closest('.pdfx-picker-zoom') || e.target.closest('.pdfx-picker-recenter'))) return;
    var pt = pickerPoint(e);
    if (!pt) return;
    e.preventDefault();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch (_) {}
    var pk = state.picker;
    pk.pointerId = e.pointerId;
    if (e.pointerType === 'touch') {
      pk.touches = pk.touches || {};
      pk.touches[e.pointerId] = { x: pt.x, y: pt.y };
      var touches = Object.keys(pk.touches).length;
      if (touches >= 2) {
        if (touches === 2) startPickerPinch();
        return;
      }
    }
    if (pk.drag && pk.drag.mode === 'pinch') return;
    var handle = e.target && e.target.closest ? e.target.closest('[data-handle]') : null;
    var inSel = e.target && e.target.closest ? e.target.closest('#pdfx-picker-sel') : null;
    var geo = clampGeoPoint(geoAtScreen(pt, pk.p));
    if (!geo) return;
    var mapEl = document.getElementById('pdfx-picker-map');
    clearPickerDragUI();
    if (e.button === 1 || (e.button === 0 && pk.space)) {
      pk.drag = { mode: 'pan', start: { x: pt.x, y: pt.y }, view: cloneBounds(pk.view), p: pk.p, pointerId: e.pointerId };
      if (mapEl) mapEl.classList.add('is-panning');
    } else if (handle) {
      handle.classList.add('is-active');
      if (mapEl) mapEl.classList.add('is-resizing');
      pk.drag = {
        mode: 'resize', handle: handle.getAttribute('data-handle'),
        orig: cloneBounds(pk.sel), pointerId: e.pointerId
      };
    } else if (inSel && validBounds(pk.sel)) {
      if (mapEl) mapEl.classList.add('is-moving');
      pk.drag = { mode: 'move', orig: cloneBounds(pk.sel), startGeo: geo, pointerId: e.pointerId };
    } else {
      if (mapEl) mapEl.classList.add('is-drawing');
      pk.drag = {
        mode: 'draw', start: { x: pt.x, y: pt.y }, startGeo: geo,
        moved: false, orig: cloneBounds(pk.sel), pointerId: e.pointerId
      };
    }
  }
  function onPickerPointerMove(e) {
    var pk = state.picker;
    if (!pk) return;
    if (e.pointerType === 'touch' && pk.touches && pk.touches[e.pointerId]) {
      var touchPt = pickerPoint(e, true);
      if (touchPt) pk.touches[e.pointerId] = { x: touchPt.x, y: touchPt.y };
      if (pk.drag && pk.drag.mode === 'pinch') {
        e.preventDefault();
        updatePickerPinch();
        return;
      }
    }
    var d = pk.drag;
    if (!d || d.mode === 'pinch') return;
    var pt = pickerPoint(e, d.mode === 'pan');
    if (!pt) return;
    e.preventDefault();
    if (d.mode === 'pan') {
      var dx = pt.x - d.start.x, dy = pt.y - d.start.y;
      var dLon = -dx / d.p.s, dMer = dy / d.p.s;
      setPickerView({
        minX: d.view.minX + dLon, maxX: d.view.maxX + dLon,
        minY: d.view.minY + dMer, maxY: d.view.maxY + dMer
      });
      schedulePickerPaint();
      return;
    }
    var geo = clampGeoPoint(geoAtScreen(pt, pk.p));
    if (!geo) return;
    if (d.mode === 'draw') {
      if (!d.moved && Math.abs(pt.x - d.start.x) < PICKER_CLICK_SLOP && Math.abs(pt.y - d.start.y) < PICKER_CLICK_SLOP) return;
      if (!d.moved) {
        d.moved = true;
        pk.sel = null;
        var note = document.getElementById('pdfx-picker-note');
        if (note) note.textContent = tr('Arrastra para definir la zona', 'Drag to define the area');
      }
      var end = geo;
      if (e.shiftKey) {
        var locked = pickerAspectRect(d.startGeo, geo, frameAspect(), pk.full);
        if (locked) {
          end = {
            x: locked.minX === d.startGeo.x ? locked.maxX : locked.minX,
            y: locked.minY === d.startGeo.y ? locked.maxY : locked.minY
          };
        }
      }
      pk.sel = clampBounds(geoRect(d.startGeo, end));
    } else if (d.mode === 'move') {
      var ox = geo.x - d.startGeo.x, oy = geo.y - d.startGeo.y;
      var full = pk.full, orig = d.orig;
      ox = Math.max(full.minX - orig.minX, Math.min(full.maxX - orig.maxX, ox));
      oy = Math.max(full.minY - orig.minY, Math.min(full.maxY - orig.maxY, oy));
      pk.sel = {
        minX: orig.minX + ox, maxX: orig.maxX + ox,
        minY: orig.minY + oy, maxY: orig.maxY + oy
      };
    } else if (d.mode === 'resize') {
      pk.sel = resizePickerSelection(d.orig, d.handle, geo, pk, e.shiftKey);
    }
    drawPickerSel();
    updatePickerApply();
  }
  function resizePickerSelection(orig, handle, geo, pk, lockAspect) {
    if (!validBounds(orig)) return null;
    var minW = PICKER_MIN_SEL_PX / pk.p.s;
    var minH = PICKER_MIN_SEL_PX / pk.p.s;
    // Mayús en las esquinas mantiene la proporción exacta del marco: así la
    // zona nace ya ajustada a la plantilla y no hay que corregirla después.
    if (lockAspect && (handle === 'nw' || handle === 'ne' || handle === 'se' || handle === 'sw')) {
      var anchor = {
        x: handle.indexOf('w') >= 0 ? orig.maxX : orig.minX,
        y: handle.indexOf('n') >= 0 ? orig.minY : orig.maxY
      };
      var sx = handle.indexOf('e') >= 0 ? 1 : -1;
      var sy = handle.indexOf('n') >= 0 ? 1 : -1;
      var w = Math.max(0, sx > 0 ? geo.x - anchor.x : anchor.x - geo.x);
      var h = Math.max(0, sy > 0 ? geo.y - anchor.y : anchor.y - geo.y);
      var locked = aspectRectSigned(anchor, sx, sy, w, h, frameAspect(), pk.full, minW, minH);
      if (locked && validBounds(locked)) return locked;
    }
    var b = cloneBounds(orig);
    if (handle.indexOf('w') >= 0) b.minX = Math.min(geo.x, b.maxX - minW);
    if (handle.indexOf('e') >= 0) b.maxX = Math.max(geo.x, b.minX + minW);
    if (handle.indexOf('n') >= 0) b.maxY = Math.max(geo.y, b.minY + minH);
    if (handle.indexOf('s') >= 0) b.minY = Math.min(geo.y, b.maxY - minH);
    var full = pk.full;
    b.minX = Math.max(full.minX, b.minX);
    b.maxX = Math.min(full.maxX, b.maxX);
    b.minY = Math.max(full.minY, b.minY);
    b.maxY = Math.min(full.maxY, b.maxY);
    return validBounds(b) ? b : cloneBounds(orig);
  }
  function onPickerPointerUp(e) {
    var pk = state.picker;
    if (!pk) return;
    if (e.pointerType === 'touch' && pk.touches) delete pk.touches[e.pointerId];
    var d = pk.drag;
    if (d && d.mode === 'pinch') {
      if (!pk.touches || Object.keys(pk.touches).length < 2) {
        pk.drag = null;
        clearPickerDragUI();
        updatePickerApply();
        updatePickerNote();
      }
      return;
    }
    if (!d) return;
    pk.drag = null;
    try {
      if (e.currentTarget.hasPointerCapture && e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch (_) {}
    clearPickerDragUI();
    if (d.mode === 'pan') { schedulePickerPaint(); return; }
    if (d.mode === 'draw') {
      var size = pickerSelPx(pk.sel);
      if (size.w < PICKER_MIN_SEL_PX || size.h < PICKER_MIN_SEL_PX) {
        pk.sel = d.orig;
        drawPickerSel();
        updatePickerApply();
        updatePickerNote();
        if (!d.moved) return;
        return;
      }
      updatePickerApply();
      updatePickerNote();
      updateCropPreview();
      return;
    }
    drawPickerSel();
    updatePickerApply();
    updatePickerNote();
    updateCropPreview();
  }
  function onPickerPointerCancel(e) {
    var pk = state.picker;
    if (!pk) return;
    if (e && pk.touches) delete pk.touches[e.pointerId];
    pk.drag = null;
    clearPickerDragUI();
    drawPickerSel();
    updatePickerApply();
    updatePickerNote();
  }
  function selectionBounds() {
    var pk = state.picker;
    if (!pk || !validBounds(pk.sel)) return null;
    return cloneBounds(pk.sel);
  }
  // Mientras se elige la región el preview sigue visible como miniatura y se
  // refresca con la zona marcada, para no perder la referencia del encuadre.
  function updateCropPreview() {
    var b = selectionBounds();
    if (!b) { renderPreview(); return; }
    // La miniatura se compone con el encuadre ya ajustado al marco de la
    // plantilla, igual que la guía y que el PDF final.
    var fitted = normalizeAspectBounds(b, frameAspect()) || b;
    try { renderPreview(fitted); } catch (e) { renderPreview(); }
  }
  // ── Selector de región ──
  // Al abrirlo se guarda una instantánea de plantilla, encuadre y opciones:
  // «Cancelar» (o Escape) devuelve exactamente ese estado, aunque el usuario
  // haya tocado la plantilla o las casillas mientras elegía la zona.
  function pickerSnapshot() {
    return {
      template: state.template,
      paper: state.paper,
      orientation: state.orientation,
      quality: state.quality,
      includeLegend: state.includeLegend,
      includeLabels: state.includeLabels,
      includeTable: state.includeTable,
      includeCallouts: state.includeCallouts === true,
      autoLimit: state.autoLimit,
      autoMode: state.autoMode,
      includeLogo: state.includeLogo,
      includeNotes: state.includeNotes,
      includeCredit: state.includeCredit,
      includeQr: state.includeQr,
      includeScale: state.includeScale,
      bleed: !!state.bleed,
      cropMarks: !!state.cropMarks,
      bw: !!state.bw,
      meta: Object.assign ? Object.assign({}, state.meta) : (function () {
        var copy = {};
        META_FIELDS.forEach(function (key) { copy[key] = state.meta ? state.meta[key] : null; });
        return copy;
      })(),
      labelDensity: state.labelDensity,
      frame: state.frame,
      region: validBounds(state.region) ? {
        minX: state.region.minX, maxX: state.region.maxX,
        minY: state.region.minY, maxY: state.region.maxY
      } : null,
      regionSource: validBounds(state.regionSource) ? {
        minX: state.regionSource.minX, maxX: state.regionSource.maxX,
        minY: state.regionSource.minY, maxY: state.regionSource.maxY
      } : null,
      group: state.group,
      groupBounds: validBounds(state.groupBounds) ? {
        minX: state.groupBounds.minX, maxX: state.groupBounds.maxX,
        minY: state.groupBounds.minY, maxY: state.groupBounds.maxY
      } : null
    };
  }
  function syncFormatUI(wrap) {
    wrap = wrap || document.getElementById('pdfx-modal');
    if (!wrap) return;
    var paperSel = wrap.querySelector('#pdfx-paper');
    if (paperSel) paperSel.value = state.paper;
    wrap.querySelectorAll('[data-orientation]').forEach(function (b) {
      var on = b.getAttribute('data-orientation') === state.orientation;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  function syncControls(wrap) {
    wrap = wrap || document.getElementById('pdfx-modal');
    if (!wrap) return;
    wrap.querySelectorAll('.pdfx-card').forEach(function (b) {
      var on = b.getAttribute('data-id') === state.template;
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    var lg = wrap.querySelector('#pdfx-opt-legend');
    if (lg) lg.checked = !!state.includeLegend;
    var lb = wrap.querySelector('#pdfx-opt-labels');
    if (lb) lb.checked = !!state.includeLabels;
    var tb = wrap.querySelector('#pdfx-opt-table');
    if (tb) tb.checked = !!state.includeTable;
    var co = wrap.querySelector('#pdfx-opt-callouts');
    if (co) co.checked = state.includeCallouts === true;
    var lgo = wrap.querySelector('#pdfx-opt-logo');
    if (lgo) lgo.checked = state.includeLogo !== false;
    var nts = wrap.querySelector('#pdfx-opt-notes');
    if (nts) nts.checked = state.includeNotes !== false;
    var crd = wrap.querySelector('#pdfx-opt-credit');
    if (crd) crd.checked = state.includeCredit !== false;
    var qr = wrap.querySelector('#pdfx-opt-qr');
    if (qr) qr.checked = !!state.includeQr;
    var scl = wrap.querySelector('#pdfx-opt-scale');
    if (scl) scl.checked = state.includeScale !== false;
    var bld = wrap.querySelector('#pdfx-opt-bleed');
    if (bld) bld.checked = !!state.bleed;
    var crm = wrap.querySelector('#pdfx-opt-cropmarks');
    if (crm) crm.checked = !!state.cropMarks;
    var bw = wrap.querySelector('#pdfx-opt-bw');
    if (bw) bw.checked = !!state.bw;
    syncFormatUI(wrap);
    syncMetaUI(wrap);
    updateQualityUI();
    updateDensityUI();
    updateContentUI();
    updateMoreUI();
  }
  // Deja el selector cerrado y sin selección: se usa tanto al cancelar como al
  // cerrar el modal para no arrastrar rectángulo, nota ni captura de puntero.
  function hidePickerUI() {
    if (pickerRaf) { window.cancelAnimationFrame(pickerRaf); pickerRaf = 0; }
    var pickerMap = document.getElementById('pdfx-picker-map');
    if (pickerMap && state.picker) {
      var ids = [];
      if (state.picker.pointerId != null) ids.push(state.picker.pointerId);
      if (state.picker.touches) Object.keys(state.picker.touches).forEach(function (id) { ids.push(Number(id)); });
      ids.forEach(function (id) {
        try {
          if (pickerMap.hasPointerCapture && pickerMap.hasPointerCapture(id)) pickerMap.releasePointerCapture(id);
        } catch (e) { /* el puntero ya se había liberado */ }
      });
      state.picker.drag = null;
      state.picker.touches = null;
      state.picker.space = false;
      state.picker.pointerId = null;
    }
    clearPickerDragUI();
    if (pickerMap) pickerMap.classList.remove('is-pan');
    setPickerPreviewVisible(true);
    setPickerRecenterVisible(false);
    var picker = document.getElementById('pdfx-picker');
    if (picker) picker.hidden = true;
    var selEl = document.getElementById('pdfx-picker-sel');
    if (selEl) selEl.hidden = true;
    var apply = document.querySelector('[data-picker-apply]');
    if (apply) apply.disabled = true;
    var resetBtn = document.querySelector('[data-picker-reset]');
    if (resetBtn) resetBtn.disabled = true;
    var note = document.getElementById('pdfx-picker-note');
    if (note) note.textContent = tr('Ninguna zona seleccionada', 'No area selected');
    var preview = document.getElementById('pdfx-preview');
    if (preview && preview.parentNode && preview.parentNode.classList) {
      preview.parentNode.classList.remove('is-picking');
    }
    if (preview) preview.removeAttribute('data-tag');
  }
  function restorePickerSnapshot() {
    var snap = state.pickerSnapshot;
    state.pickerSnapshot = null;
    state.picker = null;
    if (!snap) return false;
    state.template = snap.template;
    if (snap.paper) state.paper = snap.paper;
    if (snap.orientation) state.orientation = snap.orientation;
    state.quality = snap.quality || 'vector';
    state.includeLegend = snap.includeLegend;
    state.includeLabels = snap.includeLabels;
    state.includeTable = snap.includeTable;
    if (typeof snap.includeCallouts === 'boolean') state.includeCallouts = snap.includeCallouts;
    if (isFinite(Number(snap.autoLimit))) {
      state.autoLimit = Math.max(AUTO_CALLOUT_MIN, Math.min(AUTO_CALLOUT_MAX, Math.round(Number(snap.autoLimit)) || AUTO_CALLOUT_DEFAULT));
    }
    if (snap.autoMode === 'bottom' || snap.autoMode === 'top') state.autoMode = snap.autoMode;
    if (typeof snap.includeLogo === 'boolean') state.includeLogo = snap.includeLogo;
    if (typeof snap.includeNotes === 'boolean') state.includeNotes = snap.includeNotes;
    if (typeof snap.includeCredit === 'boolean') state.includeCredit = snap.includeCredit;
    if (typeof snap.includeQr === 'boolean') state.includeQr = snap.includeQr;
    if (typeof snap.includeScale === 'boolean') state.includeScale = snap.includeScale;
    if (typeof snap.bleed === 'boolean') state.bleed = snap.bleed;
    if (typeof snap.cropMarks === 'boolean') state.cropMarks = snap.cropMarks;
    if (typeof snap.bw === 'boolean') state.bw = snap.bw;
    if (snap.meta && typeof snap.meta === 'object') {
      state.meta = defaultMeta();
      META_FIELDS.forEach(function (key) {
        if (typeof snap.meta[key] === 'string') state.meta[key] = snap.meta[key];
        else if (snap.meta[key] === null) state.meta[key] = null;
      });
    }
    state.labelDensity = snap.labelDensity || 'auto';
    state.frame = snap.frame;
    state.region = snap.region ? {
      minX: snap.region.minX, maxX: snap.region.maxX,
      minY: snap.region.minY, maxY: snap.region.maxY
    } : null;
    state.regionSource = snap.regionSource ? {
      minX: snap.regionSource.minX, maxX: snap.regionSource.maxX,
      minY: snap.regionSource.minY, maxY: snap.regionSource.maxY
    } : null;
    state.group = snap.group || null;
    state.groupBounds = snap.groupBounds ? {
      minX: snap.groupBounds.minX, maxX: snap.groupBounds.maxX,
      minY: snap.groupBounds.minY, maxY: snap.groupBounds.maxY
    } : null;
    state.mapFrameAspect = null;
    state.cache = {};
    syncControls();
    rebuildContextForFrame();
    syncControls();
    showDataStatus();
    return true;
  }
  function openRegionPicker() {
    var wrap = document.getElementById('pdfx-modal');
    if (!wrap) return;
    var preview = document.getElementById('pdfx-preview');
    var picker = document.getElementById('pdfx-picker');
    if (!picker) return;
    var fresh = picker.hidden;
    // Si el selector ya estaba abierto no se sobrescribe la instantánea: sigue
    // siendo el estado previo a la primera apertura.
    if (fresh) state.pickerSnapshot = pickerSnapshot();
    var holder = preview ? preview.parentNode : null;
    if (holder && holder.classList) holder.classList.add('is-picking');
    if (preview) preview.setAttribute('data-tag', tr('Vista previa', 'Preview'));
    var calloutOverlay = document.getElementById('pdfx-callout-overlay');
    if (calloutOverlay) { calloutOverlay.hidden = true; calloutOverlay.innerHTML = ''; }
    picker.hidden = false;
    if (fresh) { initPickerSession(); paintPicker(); }
    updateFrameUI();
    var hint = document.getElementById('pdfx-frame-hint');
    if (hint) hint.textContent = validBounds(state.region)
      ? tr('Se usará la zona seleccionada.', 'The selected area will be used.')
      : tr('Arrastra sobre el mapa para elegir la zona.', 'Drag over the map to choose the area.');
    // El foco entra en el mapa del selector: desde ahí las flechas mueven la
    // zona sin tabulaciones previas. Con ratón es inocuo.
    var pickerMapEl = document.getElementById('pdfx-picker-map');
    if (pickerMapEl) { try { pickerMapEl.focus({ preventScroll: true }); } catch (e) { pickerMapEl.focus(); } }
  }
  function closeRegionPicker(restore) {
    hidePickerUI();
    if (restore) {
      if (!restorePickerSnapshot()) {
        state.frame = state.picker && state.picker.prevFrame ? state.picker.prevFrame : 'fit';
        if (state.frame === 'region' && !validBounds(state.region)) state.frame = 'fit';
        state.picker = null;
      }
    }
    updateFrameUI();
  }
  function dismissRegionPicker() {
    var picker = document.getElementById('pdfx-picker');
    if (!picker || picker.hidden) return;
    hidePickerUI();
    state.picker = null;
    state.pickerSnapshot = null;
  }
  function cancelRegionPicker() {
    closeRegionPicker(true);
    renderPreview();
    renderThumbs();
  }
  function applyRegionPicker() {
    var b = selectionBounds();
    if (!b) return;
    // El encuadre adopta la proporción exacta del marco de la plantilla: así
    // el mapa llena la hoja sin bandas vacías y coincide con la guía del
    // selector. Se amplía el lado corto (nunca se recorta lo seleccionado).
    var fitted = normalizeAspectBounds(b, frameAspect()) || b;
    state.regionSource = cloneBounds(b);
    state.region = fitted;
    if (debug.last) {
      var spanX = fitted.maxX - fitted.minX, spanY = fitted.maxY - fitted.minY;
      if (spanY > 0) debugPatch({ regionAspect: Math.round((spanX / spanY) * 1000) / 1000 });
    }
    state.frame = 'region';
    state.pickerSnapshot = null;
    state.picker = null;
    closeRegionPicker(false);
    rebuildContextForFrame();
    updateFrameUI();
    showDataStatus();
    track('pdf_frame', { frame: 'region', requested: 'region' });
    renderPreview();
    renderThumbs();
  }
  function resetRegionPicker() {
    if (state.picker) {
      state.picker.sel = null;
      state.picker.drag = null;
    }
    drawPickerSel();
    updatePickerApply();
    updatePickerNote();
    renderPreview();
  }
  // Esqueleto de carga de la vista previa: mantiene la proporción de la hoja y
  // evita que el hueco quede en blanco mientras se compone el SVG.
  function previewSkeletonHtml(tpl) {
    tpl = tpl || activeTemplate();
    var kind = (tpl && tpl.w > tpl.h) ? ' land' : ' port';
    return '<div class="pdfx-skeleton pdfx-sheet-skeleton' + kind + '" role="status" aria-label="' +
      esc(tr('Preparando vista previa…', 'Preparing preview…')) + '">' +
      '<span class="pdfx-skeleton-line pdfx-skeleton-line--short"></span>' +
      '<span class="pdfx-skeleton-map"></span>' +
      '<span class="pdfx-skeleton-line"></span>' +
      '<span class="pdfx-skeleton-line pdfx-skeleton-line--mid"></span>' +
    '</div>';
  }
  // Las miniaturas se generan de forma perezosa: al cambiar de opciones o
  // cerrar el modal se incrementa la generación para descartar cargas en vuelo
  // y se desconecta el observer de visibilidad.
  function clearThumbWork() {
    state.thumbGeneration = (state.thumbGeneration || 0) + 1;
    if (state.thumbObserver) {
      try { state.thumbObserver.disconnect(); } catch (e) { /* ya desconectado */ }
      state.thumbObserver = null;
    }
  }
  function formatEstimateDecimal(value, digits) {
    var s = Number(value || 0).toFixed(digits == null ? 1 : digits);
    return lang() === 'es' ? s.replace('.', ',') : s;
  }
  function estimateSizeText(bytes) {
    if (bytes >= 1048576) return formatEstimateDecimal(bytes / 1048576, 1) + ' MB';
    return num(Math.max(1, Math.round(bytes / 1024)), 0) + ' KB';
  }
  // Estimación del documento antes de descargar: número de páginas, peso y
  // tiempo aproximado. Se apoya en el SVG ya compuesto cuando existe (bytes
  // reales de la hoja) y, mientras carga, en el coste de la geometría; nunca
  // recorre el mapa más de lo necesario ni bloquea la interfaz.
  function estimateFor(tpl, opts) {
    var ctx = state.ctx;
    if (!ctx) return null;
    var pages = Math.max(1, tpl.pages || 1);
    var cost = measureGeometry(ctx.geo);
    var svgKey = optionsKey(tpl);
    var cached = state.cache && state.cache[svgKey];
    var svgBytes = cached ? cached.length : 0;
    if (svgBytes) {
      if (pages > 1) svgBytes = svgBytes * pages;
    } else {
      var perPage = 42000 + Math.min(ctx.feats.length, 4000) * 160 + Math.min(cost.total, 60000) * 34;
      svgBytes = perPage * pages;
    }
    var dense = false;
    try { dense = plainPointLayers(ctx.geo).count >= CANVAS_POINTS_MIN; } catch (e) { dense = false; }
    var mode = qualityMode((opts && opts.quality) || state.quality || 'vector');
    var vectorLikely = !dense && mode.preferVector && canBuildVectorPdf();
    var bytes, seconds;
    if (vectorLikely) {
      bytes = Math.max(24000, svgBytes * 0.95 + 52000 * (1 + (pages - 1) * 0.5));
      seconds = 0.45 + cost.total / 55000 + svgBytes / 2500000;
      if (pages > 1) seconds += 0.25;
    } else {
      var factor = rasterFactor(tpl, mode, 1);
      var pixelW = Math.max(320, Math.round(tpl.w * tpl.scale * factor));
      var pixelH = Math.max(320, Math.round(tpl.h * tpl.scale * factor));
      var pixels = pixelW * pixelH * pages;
      var density = (mode && mode.format === 'flate') ? 0.24 : 0.052;
      if (mode.id === 'draft') density *= 0.75;
      bytes = Math.max(18000, pixels * density + svgBytes * 0.08);
      seconds = 0.75 + cost.total / 18000 + pixels / 9000000;
      if (mode && mode.format === 'flate') seconds += 0.35;
    }
    bytes = Math.round(bytes / 1024) * 1024;
    seconds = Math.max(0.4, Math.min(30, Math.round(seconds * 10) / 10));
    return { pages: pages, bytes: bytes, seconds: seconds };
  }
  function updateEstimate() {
    var el = document.getElementById('pdfx-estimate');
    if (!el) return;
    var est = (isOpen() && state.ctx) ? estimateFor(activeTemplate(), currentOptions()) : null;
    if (!est) {
      el.textContent = '';
      el.removeAttribute('data-pages');
      el.removeAttribute('data-bytes');
      el.removeAttribute('data-seconds');
      return;
    }
    var pagesText = est.pages === 1 ? tr('1 página', '1 page') : est.pages + ' ' + tr('páginas', 'pages');
    el.textContent = pagesText + ' · ' + tr('Peso estimado: ', 'Estimated size: ') +
      '~' + estimateSizeText(est.bytes) + ' · ~' + formatEstimateDecimal(est.seconds, 1) + ' s';
    el.setAttribute('data-pages', String(est.pages));
    el.setAttribute('data-bytes', String(est.bytes));
    el.setAttribute('data-seconds', String(est.seconds));
  }
  function paintPreview(svg, tpl, crop) {
    var box = document.getElementById('pdfx-preview');
    if (!box || !isOpen()) return;
    if (state.previewUrl) revokeUrl(state.previewUrl);
    state.previewUrl = svgUrl(svg);
    box.innerHTML = '<img alt="' + esc(templateName(tpl)) + '" src="' + state.previewUrl + '">';
    var previewImg = box.querySelector('img');
    if (previewImg) {
      previewImg.addEventListener('load', layoutCalloutOverlay);
      if (previewImg.complete) layoutCalloutOverlay();
      else if (typeof requestAnimationFrame === 'function') requestAnimationFrame(layoutCalloutOverlay);
    }
    var cap = document.getElementById('pdfx-caption');
    var pagesSuffix = tpl.pages > 1 ? ' · ' + tpl.pages + ' ' + tr('páginas', 'pages') : '';
    if (cap) cap.textContent = (crop ? tr('Zona', 'Area') + ' · ' : '') + templateName(tpl) + ' · ' + tpl.size + pagesSuffix;
    if (debug.last && debug.last.firstPaintMs == null) {
      debug.last.firstPaintMs = Math.round((debugTime() - debug.last.startedAt) * 10) / 10;
    }
    if (pickerOpen()) updatePickerGuide();
  }

  // `renderMap` llama aquí con el rectángulo real que ocupa el mapa en la hoja:
  // su proporción fija la guía del selector y el ajuste del encuadre.
  function captureMapFrame(p, rect) {
    if (!rect || !(rect.w > 0) || !(rect.h > 0)) return;
    var aspect = rect.w / rect.h;
    if (isFinite(aspect) && aspect > 0) state.mapFrameAspect = aspect;
    if (p) {
      state.mapLayout = {
        p: p,
        rect: { x: rect.x, y: rect.y, w: rect.w, h: rect.h },
        template: state.template
      };
    }
  }

  function renderPreview(cropBounds) {
    var box = document.getElementById('pdfx-preview');
    if (!box || !isOpen()) return;
    var crop = validBounds(cropBounds) ? cropBounds : null;
    // El contexto se libera al cerrar: sin mapa no hay nada que componer.
    if (!crop && !state.ctx) return;
    var tpl = activeTemplate();
    updateEstimate();
    var key = crop ? ('crop:' + flagsKey(tpl) + ':' + boundsKey(crop)) : optionsKey(tpl);
    if (crop) {
      // Solo se conserva el último recorte: evita acumular SVG en memoria
      // mientras el usuario redibuja el rectángulo.
      Object.keys(state.cache).forEach(function (k) {
        if (k.indexOf('crop:') === 0 && k !== key) delete state.cache[k];
      });
    }
    var opts = {
      includeLegend: state.includeLegend,
      includeLabels: state.includeLabels,
      includeTable: state.includeTable,
      includeLogo: state.includeLogo !== false,
      includeNotes: state.includeNotes !== false,
      includeCredit: state.includeCredit !== false,
      includeQr: !!state.includeQr,
      includeScale: state.includeScale !== false,
      includeCallouts: state.includeCallouts === true,
      bw: !!state.bw,
      proposals: state.autoProposals,
      viewBounds: crop || frameBounds(),
      maxLabels: labelMax(),
      // La composición entrega el rectángulo real del mapa en la hoja: su
      // proporción es la que debe tener el encuadre para no dejar bandas.
      onLayout: captureMapFrame
    };
    var svg = state.cache[key];
    if (svg) {
      state.previewKey = key;
      paintPreview(svg, tpl, crop);
      updateEstimate();
      if (!crop) scheduleShareArtifact();
      return;
    }
    if (crop) {
      // La miniatura del recorte se compone con su propio contexto para que
      // leyenda y tabla describan solo la zona elegida.
      var cropCtx = buildContext(crop);
      var cropSample = sampledContext(cropCtx, 'fast');
      svg = buildSvg(cropSample.ctx, tpl, opts);
      state.cache[key] = svg;
      state.previewKey = key;
      paintPreview(svg, tpl, crop);
      updateEstimate();
      scheduleShareArtifact();
      return;
    }
    var cost = measureGeometry(state.ctx.geo);
    state.previewKey = key;
    // Mapas ligeros: vista previa completa de una vez.
    if (cost.total <= PREVIEW_FAST_MIN_COST) {
      svg = buildSvg(state.ctx, tpl, opts);
      state.cache[key] = svg;
      paintPreview(svg, tpl, null);
      updateEstimate();
      debugPatch({ mode: 'direct', cost: cost, previewCost: cost });
      scheduleShareArtifact();
      return;
    }
    // Mapas densos: primero una vista muestreada (se pinta en el siguiente
    // frame) y después la versión de detalle, para no congelar la interfaz
    // mientras el usuario ve el modal y cambia de plantilla.
    var fast = sampledContext(state.ctx, 'fast');
    var fastSvg = buildSvg(fast.ctx, tpl, {
      includeLegend: opts.includeLegend,
      includeLabels: false,
      includeTable: opts.includeTable,
      includeLogo: opts.includeLogo,
      includeNotes: opts.includeNotes,
      includeCredit: opts.includeCredit,
      includeQr: opts.includeQr,
      includeScale: opts.includeScale,
      includeCallouts: opts.includeCallouts,
      bw: opts.bw,
      proposals: state.autoProposals,
      viewBounds: opts.viewBounds,
      onLayout: captureMapFrame
    });
    paintPreview(fastSvg, tpl, null);
    updateEstimate();
    debugPatch({ mode: 'progressive', cost: cost, previewCost: fast.cost, fastBytes: fastSvg.length });
    sessionTimer(function () {
      if (state.previewKey !== key || state.cache[key] || !state.ctx) return;
      var detail = sampledContext(state.ctx, 'detail');
      var detailSvg = buildSvg(detail.ctx, tpl, opts);
      state.cache[key] = detailSvg;
      if (state.previewKey !== key || !isOpen()) return;
      paintPreview(detailSvg, tpl, null);
      updateEstimate();
      debugPatch({ detailCost: detail.cost, detailBytes: detailSvg.length, detailRendered: true });
      scheduleShareArtifact();
    }, 220);
  }

  function renderThumbs() {
    var wrap = document.getElementById('pdfx-modal');
    if (!wrap || wrap.hidden || !state.ctx) return;
    clearThumbWork();
    var generation = state.thumbGeneration;
    var session = state.session;
    var cards = Array.prototype.slice.call(wrap.querySelectorAll('.pdfx-card'));
    if (!cards.length) return;
    var list = wrap.querySelector('.pdfx-templates');

    function current() {
      return generation === state.thumbGeneration && session === state.session && state.ctx && isOpen();
    }
    function ensureSkeleton(thumb) {
      var sk = thumb.querySelector('.pdfx-thumb-skeleton');
      if (!sk) {
        sk = document.createElement('span');
        sk.className = 'pdfx-thumb-skeleton';
        sk.setAttribute('aria-hidden', 'true');
        thumb.appendChild(sk);
      }
      return sk;
    }
    function cardVisible(btn) {
      if (!list) return true;
      var r = btn.getBoundingClientRect();
      var lr = list.getBoundingClientRect();
      if (!r.width || !r.height) return true;
      return r.right > lr.left - 24 && r.left < lr.right + 24;
    }
    function queueCard(btn, delay) {
      if (!btn || btn.__thumbPending || btn.__thumbDone) return;
      btn.__thumbPending = true;
      sessionTimer(function () {
        if (!current() || generation !== state.thumbGeneration) return;
        btn.__thumbPending = false;
        btn.__thumbDone = true;
        renderThumbCard(btn);
      }, delay);
    }
    function renderThumbCard(btn) {
      if (!current()) return;
      try {
        var tpl = templateById(btn.getAttribute('data-id'));
        // Las miniaturas viven en su propio espacio de caché: usan geometría
        // muestreada y sin etiquetas, así que nunca deben reutilizar (ni
        // contaminar) el SVG a tamaño completo de la vista previa.
        var key = 'thumb:' + optionsKey(tpl);
        var svg = state.cache[key];
        if (!svg) {
          var sample = sampledContext(state.ctx, 'thumb');
          var thumbOpts = currentOptions();
          thumbOpts.includeLabels = false;
          thumbOpts.includeCallouts = false;
          svg = buildSvg(sample.ctx, tpl, thumbOpts);
          state.cache[key] = svg;
          if (debug.last) {
            debug.last.thumbs = debug.last.thumbs || [];
            debug.last.thumbs.push({ id: tpl.id, cost: sample.cost, bytes: svg.length });
          }
        }
        var thumb = btn.querySelector('.pdfx-thumb');
        if (!thumb) return;
        var id = btn.getAttribute('data-id');
        if (state.thumbUrls[id]) revokeUrl(state.thumbUrls[id]);
        var url = svgUrl(svg);
        state.thumbUrls[id] = url;
        var reveal = function () {
          if (!current() || state.thumbUrls[id] !== url) return;
          thumb.style.backgroundImage = 'url("' + url + '")';
          thumb.classList.add('has-img');
          thumb.classList.remove('is-loading');
          thumb.setAttribute('data-thumb-state', 'ready');
          var sk = thumb.querySelector('.pdfx-thumb-skeleton');
          if (sk) sk.remove();
        };
        var failed = function () {
          if (!current() || state.thumbUrls[id] !== url) return;
          thumb.classList.remove('is-loading');
          thumb.setAttribute('data-thumb-state', 'error');
          var sk = thumb.querySelector('.pdfx-thumb-skeleton');
          if (sk) sk.remove();
        };
        // La imagen real se revela cuando el navegador la tiene decodificada:
        // mientras tanto el skeleton sigue visible y la interfaz no se bloquea.
        if (typeof Image === 'function') {
          var img = new Image();
          img.onload = reveal;
          img.onerror = failed;
          img.src = url;
        } else {
          reveal();
        }
      } catch (e) { /* mantiene el mock CSS si falla */ }
    }

    cards.forEach(function (btn) {
      btn.__thumbPending = false;
      btn.__thumbDone = false;
      var thumb = btn.querySelector('.pdfx-thumb');
      if (!thumb) return;
      thumb.classList.remove('has-img');
      thumb.classList.add('is-loading');
      thumb.setAttribute('data-thumb-state', 'loading');
      thumb.style.backgroundImage = '';
      ensureSkeleton(thumb);
    });

    var deferred = [];
    var immediate = 0;
    cards.forEach(function (btn) {
      if (btn.classList.contains('on') || cardVisible(btn)) {
        queueCard(btn, 30 + immediate * 45);
        immediate += 1;
      } else {
        deferred.push(btn);
      }
    });
    if (deferred.length) {
      if (typeof IntersectionObserver === 'function' && list) {
        try {
          var observer = new IntersectionObserver(function (entries) {
            entries.forEach(function (entry) {
              if (!entry.isIntersecting) return;
              try { observer.unobserve(entry.target); } catch (e) {}
              queueCard(entry.target, 0);
            });
          }, { root: list, rootMargin: '80px' });
          state.thumbObserver = observer;
          deferred.forEach(function (btn) { observer.observe(btn); });
        } catch (e) { state.thumbObserver = null; }
      }
      // Respaldo sin bloquear: aunque no haya observer o la tarjeta quede
      // fuera de la vista, todas acaban cargando en segundo plano.
      deferred.forEach(function (btn, i) { queueCard(btn, 700 + i * 50); });
    }
  }

  function setStatus(msg, level) {
    var el = document.getElementById('pdfx-status');
    if (el) {
      var isError = level === true || level === 'error';
      var isWarning = level === 'warning';
      el.innerHTML = msg
        ? ((isError || isWarning) ? icon('alert') : '') + '<span>' + esc(msg) + '</span>'
        : '';
      el.classList.toggle('is-error', isError);
      el.classList.toggle('is-warning', isWarning);
    }
    clearFallback();
  }
  // Aviso persistente de datos corregidos o de un encuadre sin elementos.
  // Comparte el `role="status"` del pie, así que también se anuncia solo.
  function showDataStatus() {
    if (!state.ctx || state.busy) return;
    if (!state.ctx.feats.length) {
      setStatus(emptyDataMessage(state.ctx), 'warning');
      // Un encuadre vacío no bloquea: se ofrece la salida útil en el mismo pie,
      // con el mismo patrón que los fallos de generación.
      if (state.frame !== 'fit' && state.ctx.allFeats.length) {
        var wrap = document.getElementById('pdfx-fallback');
        if (wrap && !wrap.children.length) {
          addFallbackButton(wrap, tr('Usar todo el mapa', 'Use the whole map'), useWholeMap);
          wrap.hidden = false;
        }
      }
      return;
    }
    var warning = dataWarningMessage(state.ctx.issues);
    setStatus(warning || '', warning ? 'warning' : '');
  }
  function clearFallback() {
    var el = document.getElementById('pdfx-fallback');
    if (!el) return;
    el.innerHTML = '';
    el.hidden = true;
  }
  // Alternativas tras un fallo de generación: reintentar con menos resolución,
  // descargar PNG o imprimir el SVG directamente (esta última no depende del
  // canvas ni de blob URLs, así que funciona incluso en Safari/iOS al límite).
  function fallbackMessage(e) {
    switch (e && e.code) {
      case 'empty': return (e && e.message) || tr('No hay elementos para exportar en este encuadre.', 'There are no items to export in this frame.');
      case 'memory': return tr('El navegador se quedó sin memoria para esta resolución.', 'The browser ran out of memory at this resolution.');
      case 'canvas': return tr('El navegador no pudo crear el lienzo del PDF.', 'The browser could not create the PDF canvas.');
      case 'svg': return tr('No se pudo cargar la imagen del mapa.', 'The map image could not be loaded.');
      case 'url': return tr('El navegador no pudo preparar los archivos temporales.', 'The browser could not prepare temporary files.');
      case 'encode': return tr('El navegador no pudo codificar la imagen del PDF.', 'The browser could not encode the PDF image.');
      case 'pdf': return tr('No se pudo ensamblar el archivo PDF.', 'Could not assemble the PDF file.');
      case 'download': return tr('El navegador no pudo iniciar la descarga.', 'The browser could not start the download.');
      default: return tr('No se pudo generar el PDF.', 'Could not generate the PDF.');
    }
  }
  function addFallbackButton(wrap, label, fn) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'mana-btn mana-btn--ghost mana-btn--xs pdfx-btn';
    btn.textContent = label;
    btn.addEventListener('click', function () { if (!state.busy) fn(); });
    wrap.appendChild(btn);
  }
  function showGenerationFallback(e, scale) {
    var code = (e && e.code) || 'unknown';
    var factor = Math.max(0.3, Math.round((scale || 1) * 0.6 * 100) / 100);
    setStatus(fallbackMessage(e) + ' ' + tr('Prueba otra alternativa:', 'Try another option:'), true);
    var wrap = document.getElementById('pdfx-fallback');
    if (!wrap) return;
    // Un encuadre sin elementos no tiene PDF que reintentar: se ofrece volver
    // al mapa completo, que es la alternativa útil.
    if (code === 'empty') {
      if (state.ctx && state.ctx.allFeats.length && state.frame !== 'fit') {
        addFallbackButton(wrap, tr('Usar todo el mapa', 'Use the whole map'), useWholeMap);
      }
      wrap.hidden = !wrap.children.length;
      return;
    }
    if (code !== 'svg' && code !== 'url') {
      addFallbackButton(wrap, tr('Reintentar con menos resolución', 'Retry at lower resolution'), function () {
        onDownload(factor);
      });
      addFallbackButton(wrap, tr('Descargar PNG', 'Download PNG'), function () {
        onDownloadPng(factor);
      });
    }
    if (code !== 'empty') {
      addFallbackButton(wrap, tr('Imprimir', 'Print'), function () { printFallback(); });
    }
    wrap.hidden = !wrap.children.length;
  }
  // Imprime el SVG en un iframe oculto: no usa canvas, blob URLs ni codificador
  // de imágenes, por lo que sigue disponible cuando esos pasos fallan.
  function printFallback() {
    if (state.busy || !state.ctx) return;
    var tpl = activeTemplate();
    var svg;
    try {
      svg = buildSvgPages(state.ctx, tpl, currentOptions()).map(function (one) {
        return '<div class="pdfx-print-page">' + one + '</div>';
      }).join('');
    } catch (e) {
      console.error('[pdf-export]', e);
      setStatus(tr('No se pudo preparar la impresión.', 'Could not prepare printing.'), true);
      return;
    }
    var frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
    document.body.appendChild(frame);
    try {
      var doc = frame.contentDocument || (frame.contentWindow && frame.contentWindow.document);
      if (!doc) throw new Error('sin documento');
      doc.open();
      doc.write('<!doctype html><html><head><meta charset="utf-8"><title>' + esc(state.ctx.title || 'Maña Maps') +
        '</title><style>@page{margin:0}html,body{margin:0;padding:0;background:#fff}svg{display:block;width:100%;height:auto}.pdfx-print-page{break-after:page;page-break-after:always}.pdfx-print-page:last-child{break-after:auto;page-break-after:auto}</style></head><body>' +
        svg + '</body></html>');
      doc.close();
    } catch (e) {
      frame.remove();
      console.error('[pdf-export]', e);
      setStatus(tr('El navegador no permitió preparar la impresión. Descarga el PNG.', 'The browser did not allow printing. Download the PNG instead.'), true);
      return;
    }
    setStatus(tr('Abriendo el diálogo de impresión…', 'Opening the print dialog…'));
    setTimeout(function () {
      try {
        frame.contentWindow.focus();
        frame.contentWindow.print();
        setStatus(tr('Elige «Guardar como PDF» en el diálogo de impresión.', 'Choose “Save as PDF” in the print dialog.'));
      } catch (e) {
        setStatus(tr('El navegador bloqueó la impresión. Descarga el PNG como alternativa.', 'The browser blocked printing. Download the PNG instead.'), true);
      }
      setTimeout(function () { frame.remove(); }, 60000);
    }, 350);
  }
  // Parámetros anónimos de la exportación: identifican plantilla, encuadre y
  // opciones, nunca el contenido del mapa. `via` distingue descarga y share.
  function exportParams(tpl, started, via) {
    return {
      format: 'pdf',
      via: via,
      template: tpl.id,
      frame: state.frame,
      quality: state.quality,
      legend: state.includeLegend,
      labels: state.includeLabels,
      table: state.includeTable,
      bw: !!state.bw,
      featureCount: featureBucket(state.ctx && state.ctx.feats ? state.ctx.feats.length : 0),
      durationMs: Date.now() - started
    };
  }
  async function onDownload(scaleFactor) {
    if (state.busy) return;
    var factor = (typeof scaleFactor === 'number' && scaleFactor > 0) ? Math.min(1, scaleFactor) : 1;
    var btn = document.getElementById('pdfx-download');
    var tpl = activeTemplate();
    var started = Date.now();
    // Token de la apertura actual: si el modal se cierra durante la
    // generación, el PDF se descarta (no se descarga ni toca la UI).
    var token = state.session;
    var cancelled = function () { return isStale(token); };
    var status = function (msg) { if (!cancelled()) setStatus(msg); };
    state.busy = true;
    if (btn) { btn.disabled = true; btn.classList.add('is-busy'); }
    try {
      await new Promise(function (r) { setTimeout(r, 30); });
      var artifact = await buildPdfArtifact(tpl, currentOptions(), status, cancelled, factor);
      if (cancelled()) return;
      downloadBlob(artifact.blob, artifact.filename);
      track('export', exportParams(tpl, started, 'download'));
      setStatus(tr('PDF descargado ✓', 'PDF downloaded ✓'));
      closeLater(700);
    } catch (e) {
      if (cancelled() || (e && e.name === 'AbortError')) return;
      console.error('[pdf-export]', e);
      track('pdf_error', { stage: 'download', template: tpl.id, frame: state.frame, reason: errorReason(e) });
      showGenerationFallback(e, factor);
    } finally {
      state.busy = false;
      if (btn) { btn.disabled = false; btn.classList.remove('is-busy'); }
    }
  }

  // PNG de respaldo: mismo SVG y mismas capas de puntos, sin ensamblar PDF.
  async function onDownloadPng(scaleFactor) {
    if (state.busy) return;
    var factor = (typeof scaleFactor === 'number' && scaleFactor > 0) ? Math.min(1, scaleFactor) : 1;
    var btn = document.getElementById('pdfx-download');
    var tpl = activeTemplate();
    var started = Date.now();
    var token = state.session;
    var cancelled = function () { return isStale(token); };
    var status = function (msg) { if (!cancelled()) setStatus(msg); };
    state.busy = true;
    if (btn) { btn.disabled = true; btn.classList.add('is-busy'); }
    try {
      await new Promise(function (r) { setTimeout(r, 30); });
      var artifact = await buildPngArtifact(tpl, currentOptions(), status, cancelled, factor);
      if (cancelled()) return;
      downloadBlob(artifact.blob, artifact.filename);
      track('export', { format: 'png', via: 'download', template: tpl.id, frame: state.frame, durationMs: Date.now() - started });
      setStatus(tr('PNG descargado ✓', 'PNG downloaded ✓'));
      closeLater(700);
    } catch (e) {
      if (cancelled() || (e && e.name === 'AbortError')) return;
      console.error('[pdf-export]', e);
      track('pdf_error', { stage: 'png', template: tpl.id, frame: state.frame, reason: errorReason(e) });
      showGenerationFallback(e, factor);
    } finally {
      state.busy = false;
      if (btn) { btn.disabled = false; btn.classList.remove('is-busy'); }
    }
  }

  // ── Compartir en móvil ──
  // El PDF se prepara en segundo plano (solo en pantallas táctiles) para que
  // al tocar «Compartir PDF» la hoja nativa del sistema se abra dentro del
  // gesto del usuario: iOS descarta `navigator.share` si se llama tarde. Si no
  // hay artefacto listo se genera en el momento y, si el navegador lo rechaza,
  // la exportación cae en la descarga normal.
  function isCoarsePointer() {
    try { return !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches); } catch (e) { return false; }
  }
  function shareArtifactKey() {
    return optionsKey(activeTemplate()) + ':' + state.quality;
  }
  function clearShareArtifact() {
    if (state.shareTimer) { clearTimeout(state.shareTimer); state.shareTimer = null; }
    state.shareArtifact = null;
    state.shareKey = null;
  }
  function prefetchShareArtifact() {
    if (!canSharePdfFile() || state.busy || !state.ctx || !state.ctx.feats || !state.ctx.feats.length) return;
    // En mapas muy densos la rasterización en segundo plano competiría con la
    // vista previa y la descarga: se genera al tocar el botón.
    if (state.ctx.feats.length > 200) return;
    var key = shareArtifactKey();
    if (state.shareKey === key) return;
    state.shareKey = key;
    state.shareArtifact = null;
    var tpl = activeTemplate();
    var token = state.session;
    var cancelled = function () { return isStale(token); };
    buildPdfArtifact(tpl, currentOptions(), null, cancelled).then(function (artifact) {
      if (isStale(token)) return;
      if (state.shareKey === key) state.shareArtifact = artifact;
    }).catch(function () {
      if (isStale(token)) return;
      if (state.shareKey === key) state.shareArtifact = null;
    });
  }
  function scheduleShareArtifact() {
    if (!isCoarsePointer() || !canSharePdfFile()) return;
    if (state.shareTimer) clearTimeout(state.shareTimer);
    var token = state.session;
    state.shareTimer = setTimeout(function () {
      state.shareTimer = null;
      if (isStale(token)) return;
      prefetchShareArtifact();
    }, 700);
  }

  function finishShare(artifact, tpl, started, cancelled) {
    if (isCancelled(cancelled)) return;
    try {
      downloadBlob(artifact.blob, artifact.filename);
    } catch (e) {
      console.error('[pdf-export]', e);
      track('pdf_error', { stage: 'download', template: tpl.id, frame: state.frame, reason: errorReason(e) });
      showGenerationFallback(e, 1);
      return;
    }
    track('export', exportParams(tpl, started, 'download'));
    setStatus(tr('No se pudo compartir; PDF descargado ✓', 'Could not share; PDF downloaded ✓'));
    closeLater(800);
  }

  async function onShare() {
    if (state.busy) return;
    if (!canSharePdfFile()) {
      // El navegador dejó de soportarlo (o cambió): la descarga es el fallback.
      onDownload();
      return;
    }
    var shareBtn = document.getElementById('pdfx-share');
    var dlBtn = document.getElementById('pdfx-download');
    var tpl = activeTemplate();
    var started = Date.now();
    var token = state.session;
    var cancelled = function () { return isStale(token); };
    var status = function (msg) { if (!cancelled()) setStatus(msg); };
    var key = shareArtifactKey();
    var cached = (state.shareArtifact && state.shareKey === key) ? state.shareArtifact : null;
    if (cached && cached.file) {
      // Sin awaits antes del share: conserva la activación del gesto en iOS.
      return shareNow(cached, tpl, started, shareBtn, dlBtn, cancelled);
    }
    state.busy = true;
    if (shareBtn) { shareBtn.disabled = true; shareBtn.classList.add('is-busy'); }
    if (dlBtn) dlBtn.disabled = true;
    var artifact = null;
    try {
      artifact = await buildPdfArtifact(tpl, currentOptions(), status, cancelled);
      if (cancelled()) return;
      if (!artifact.file || !canSharePdfFile(artifact.file)) {
        downloadBlob(artifact.blob, artifact.filename);
        track('export', exportParams(tpl, started, 'download'));
        setStatus(tr('Compartir no está disponible; PDF descargado ✓', 'Sharing is not available; PDF downloaded ✓'));
        closeLater(800);
        return;
      }
      await navigator.share({
        files: [artifact.file],
        title: (state.ctx && state.ctx.title) || 'Maña Maps',
        text: tr('Mapa creado con Maña Maps', 'Map made with Maña Maps')
      });
      if (cancelled()) return;
      track('export', exportParams(tpl, started, 'share'));
      setStatus(tr('PDF compartido ✓', 'PDF shared ✓'));
      closeLater(700);
    } catch (e) {
      if (cancelled()) return;
      if (e && e.name === 'AbortError') {
        setStatus(tr('Compartir cancelado.', 'Sharing cancelled.'));
      } else if (artifact) {
        // El PDF existe: la descarga es el fallback cuando el share falla.
        console.error('[pdf-export]', e);
        track('pdf_error', { stage: 'share', template: tpl.id, frame: state.frame, reason: errorReason(e) });
        finishShare(artifact, tpl, started, cancelled);
      } else {
        console.error('[pdf-export]', e);
        track('pdf_error', { stage: 'share', template: tpl.id, frame: state.frame, reason: errorReason(e) });
        showGenerationFallback(e, 1);
      }
    } finally {
      state.busy = false;
      if (shareBtn) { shareBtn.disabled = false; shareBtn.classList.remove('is-busy'); }
      if (dlBtn) dlBtn.disabled = false;
    }
  }

  function shareNow(artifact, tpl, started, shareBtn, dlBtn, cancelled) {
    state.busy = true;
    if (shareBtn) { shareBtn.disabled = true; shareBtn.classList.add('is-busy'); }
    if (dlBtn) dlBtn.disabled = true;
    var done = function () {
      state.busy = false;
      if (shareBtn) { shareBtn.disabled = false; shareBtn.classList.remove('is-busy'); }
      if (dlBtn) dlBtn.disabled = false;
    };
    var sharePromise;
    try {
      sharePromise = navigator.share({
        files: [artifact.file],
        title: (state.ctx && state.ctx.title) || 'Maña Maps',
        text: tr('Mapa creado con Maña Maps', 'Map made with Maña Maps')
      });
    } catch (e) {
      sharePromise = Promise.reject(e);
    }
    return Promise.resolve(sharePromise).then(function () {
      done();
      if (isCancelled(cancelled)) return;
      track('export', exportParams(tpl, started, 'share'));
      setStatus(tr('PDF compartido ✓', 'PDF shared ✓'));
      closeLater(700);
    }).catch(function (e) {
      done();
      if (isCancelled(cancelled)) return;
      if (e && e.name === 'AbortError') {
        setStatus(tr('Compartir cancelado.', 'Sharing cancelled.'));
        return;
      }
      track('pdf_error', { stage: 'share', template: tpl.id, frame: state.frame, reason: errorReason(e) });
      finishShare(artifact, tpl, started, cancelled);
    });
  }

  // ── Repintado del mapa del editor ──
  // El modal oculta el mapa y bloquea el scroll (html.pdfx-open). Al cerrarlo
  // el contenedor recupera su ancho real un frame después, así que Leaflet, el
  // puente MapLibre de la capa activa y el globo 3D deben recalcular tamaño o
  // se quedan con zonas grises/recortadas hasta el siguiente gesto.
  function refreshEditorMaps() {
    var seen = [];
    function resizeGl(gl, syncToLeaflet) {
      if (!gl || typeof gl.resize !== 'function' || seen.indexOf(gl) !== -1) return;
      seen.push(gl);
      try { gl.resize(); } catch (e) { /* sin WebGL disponible */ }
      if (syncToLeaflet) {
        try {
          if (typeof map !== 'undefined' && map && typeof map.getCenter === 'function' && typeof gl.jumpTo === 'function') {
            var c = map.getCenter();
            gl.jumpTo({ center: [c.lng, c.lat], zoom: map.getZoom() });
          }
        } catch (e) { /* el globo conserva su propia cámara */ }
      }
      try { if (typeof gl.triggerRepaint === 'function') gl.triggerRepaint(); } catch (e) {}
    }
    setTimeout(function () {
      try {
        if (typeof map !== 'undefined' && map && typeof map.invalidateSize === 'function') {
          map.invalidateSize();
        }
      } catch (e) { /* páginas sin mapa Leaflet */ }
      var gl = null;
      try {
        gl = typeof _getActiveGLMap === 'function' ? _getActiveGLMap() : null;
      } catch (e) { gl = null; }
      resizeGl(gl, true);
      try {
        if (typeof globeMap !== 'undefined') resizeGl(globeMap, false);
      } catch (e) { /* el globo aún no se ha creado */ }
    }, 50);
  }

  function openPdfExport(opts) {
    // Se captura el foco saliente una sola vez por apertura; si el estudio ya
    // estaba abierto, el elemento recordado sigue siendo el original.
    if (!isOpen()) state.returnFocus = document.activeElement || null;
    if (document.querySelectorAll('#export-menu.open, .drop-menu.open').length) {
      document.querySelectorAll('.drop-menu.open').forEach(function (x) { x.classList.remove('open'); });
    }
    // Nueva sesión: cualquier resto de la anterior (timers, blob URLs,
    // miniaturas y artefacto de share) se descarta antes de montar la vista.
    state.session += 1;
    state.previewKey = null;
    // Una captura de vista de una sesión anterior nunca debe sobrevivir.
    if (state.capturing) { state.capturing = null; exitCaptureView(false); }
    // Modo público (galería): los datos llegan ya publicados y sin editor.
    state.publicCtx = (opts && opts.public && opts.public.geo &&
      Array.isArray(opts.public.geo.features)) ? opts.public : null;
    debug.last = { startedAt: debugTime(), firstPaintMs: null, mode: 'none', cost: null, thumbs: [] };
    clearSessionTimers();
    clearThumbWork();
    releaseUrls();
    clearShareArtifact();
    hidePickerUI();
    state.frame = 'fit';
    state.region = null;
    state.regionSource = null;
    state.group = null;
    state.groupBounds = null;
    state.picker = null;
    state.pickerSnapshot = null;
    state.mapFrameAspect = null;
    resetCalloutState();
    state.mapViewBounds = state.publicCtx ? publicViewBounds(state.publicCtx) : getMapViewBounds();
    var initial = buildContext(null);
    if (!initial.feats.length) {
      var reason = initial.issues.hidden ? 'all-hidden' : (initial.issues.total ? 'no-visible-features' : 'no-features');
      var message = emptyDataMessage(initial);
      state.ctx = null;
      track('pdf_error', { stage: 'empty', template: 'none', frame: 'fit', reason: reason });
      if (typeof showToast === 'function') showToast(message, 'warning');
      else if (typeof manaAlert === 'function') manaAlert(message, 'warning');
      return;
    }
    state.ctx = initial;
    state.cache = {};
    state.template = 'dossier';
    state.paper = TEMPLATE_LAYOUT.dossier.paper;
    state.orientation = TEMPLATE_LAYOUT.dossier.orientation;
    state.quality = 'vector';
    state.includeLegend = true;
    state.includeLabels = !!state.ctx.labelsEnabled && state.ctx.feats.length <= 120;
    state.includeTable = true;
    state.includeCallouts = false;
    state.includeLogo = true;
    state.includeNotes = true;
    state.includeCredit = true;
    state.includeQr = false;
    state.includeScale = true;
    state.bleed = false;
    state.cropMarks = false;
    state.bw = false;
    state.meta = defaultMeta();
    state.labelDensity = 'auto';
    // Recupera la configuración de exportación y los callouts guardados para
    // este mapa (localStorage o `pdfConfig` del mapa como respaldo).
    applyStoredPdfConfig(loadStoredPdfConfig());
    applyMetaOverrides(state.ctx);
    var wrap = ensureModal();
    Array.prototype.forEach.call(wrap.querySelectorAll('details.pdfx-disclosure'), function (d) { d.open = false; });
    var advanced = document.getElementById('pdfx-advanced');
    if (advanced) advanced.hidden = true;
    updateMoreUI();
    var shareBtn = wrap.querySelector('#pdfx-share');
    if (shareBtn) {
      shareBtn.hidden = !canSharePdfFile();
      shareBtn.disabled = false;
      shareBtn.classList.remove('is-busy');
    }
    var dlBtn = wrap.querySelector('#pdfx-download');
    if (dlBtn) { dlBtn.disabled = false; dlBtn.classList.remove('is-busy'); }
    // Re-sincroniza tarjetas, casillas y anotaciones con el estado restaurado.
    syncControls(wrap);
    updateCalloutUI();
    updateFrameUI();
    showDataStatus();
    track('pdf_open', {
      featureCount: featureBucket(state.ctx.feats.length),
      templates: TEMPLATES.length,
      labels: state.includeLabels,
      quality: state.quality
    });
    wrap.hidden = false;
    document.documentElement.classList.add('pdfx-open');
    // Skeleton inmediato en las tarjetas mientras llegan las miniaturas reales.
    Array.prototype.forEach.call(wrap.querySelectorAll('.pdfx-card .pdfx-thumb'), function (thumb) {
      thumb.classList.remove('has-img');
      thumb.classList.add('is-loading');
      thumb.setAttribute('data-thumb-state', 'loading');
      thumb.style.backgroundImage = '';
      if (!thumb.querySelector('.pdfx-thumb-skeleton')) {
        var sk = document.createElement('span');
        sk.className = 'pdfx-thumb-skeleton';
        sk.setAttribute('aria-hidden', 'true');
        thumb.appendChild(sk);
      }
    });
    updateEstimate();
    // Foco inicial dentro del diálogo (la plantilla elegida): sin esto el
    // teclado empezaba en el <body> detrás del modal.
    var firstFocus = wrap.querySelector('.pdfx-card.on') || wrap.querySelector('.pdfx-close');
    if (firstFocus) { try { firstFocus.focus({ preventScroll: true }); } catch (e) { firstFocus.focus(); } }
    var prev = document.getElementById('pdfx-preview');
    if (prev) prev.innerHTML = previewSkeletonHtml();
    // Deja que el modal se pinte antes de componer el SVG (mapas grandes).
    sessionTimer(function () {
      try { renderPreview(); } catch (e) {
        console.error(e);
        track('pdf_error', { stage: 'preview', template: state.template, frame: state.frame, reason: errorReason(e) });
        setStatus(tr('No se pudo componer la vista previa. Prueba otra plantilla o vuelve a abrir el estudio.', 'Could not build the preview. Try another template or reopen the studio.'), true);
      }
      renderThumbs();
    }, 20);
  }

  // ── Modo público (galería) ──
  // Abre el mismo estudio con el GeoJSON ya publicado. No depende del editor:
  // título, fuente, fecha y leyenda declarada llegan desde el documento de
  // Firestore, y «Vista actual» lee el rectángulo que inyecte el visor.
  function openPublic(cfg) {
    cfg = cfg || {};
    if (!cfg.geo || !Array.isArray(cfg.geo.features) || !cfg.geo.features.length) {
      track('pdf_error', { stage: 'empty', template: 'none', frame: 'fit', reason: 'no-features' });
      return false;
    }
    openPdfExport({ public: cfg });
    var wrap = document.getElementById('pdfx-modal');
    return !!(wrap && !wrap.hidden);
  }

  window.openPdfExport = openPdfExport;
  window.ManaPdfExport = {
    open: openPdfExport,
    openPublic: openPublic,
    buildContext: buildContext,
    getSavedConfig: savedConfigForMap,
    _templates: TEMPLATES,
    _qualities: QUALITY_MODES,
    _ringInteriorPoint: ringInteriorPoint,
    _debug: debug
  };
})();
