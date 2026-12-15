// ── markers.js ─ 100-icon marker system ──

let drawColor = '#e8b86d';
let markerType = 'circle';

// Dark-map data colours need more lightness to stay readable. Keep the hue
// and saturation, but lift dark greens/blues/greys used by older maps.
function manaReadableColor(color) {
  if (typeof isDarkMapTheme !== 'function' || !isDarkMapTheme()) return color;
  var c = String(color || '').trim();
  var m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c);
  if (!m) return color;
  var hex = m[1];
  if (hex.length === 3) hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
  var r = parseInt(hex.slice(0, 2), 16) / 255;
  var g = parseInt(hex.slice(2, 4), 16) / 255;
  var b = parseInt(hex.slice(4, 6), 16) / 255;
  var max = Math.max(r, g, b), min = Math.min(r, g, b);
  var l = (max + min) / 2;
  if (l >= 0.48) return color;
  var h = 0, s = 0, d = max - min;
  if (d) {
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
    else if (max === g) h = ((b - r) / d + 2) / 6;
    else h = ((r - g) / d + 4) / 6;
  }
  var nl = Math.min(0.72, Math.max(0.64, l));
  function hue2rgb(p, q, t) {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  }
  var q = nl < 0.5 ? nl * (1 + s) : nl + s - nl * s;
  var p2 = 2 * nl - q;
  r = Math.round(hue2rgb(p2, q, h + 1 / 3) * 255);
  g = Math.round(hue2rgb(p2, q, h) * 255);
  b = Math.round(hue2rgb(p2, q, h - 1 / 3) * 255);
  function hx(v) { return ('0' + v.toString(16)).slice(-2); }
  return '#' + hx(r) + hx(g) + hx(b);
}

// Dark neutral line colours disappear on the graphite basemap. Use the site
// accent for those, while keeping vivid custom line colours.
function manaReadableLineColor(color) {
  if (typeof isDarkMapTheme !== 'function' || !isDarkMapTheme()) return color;
  var c = String(color || '').trim();
  var m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c);
  if (!m) return color;
  var hex = m[1];
  if (hex.length === 3) hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
  var r = parseInt(hex.slice(0, 2), 16) / 255;
  var g = parseInt(hex.slice(2, 4), 16) / 255;
  var b = parseInt(hex.slice(4, 6), 16) / 255;
  var max = Math.max(r, g, b), min = Math.min(r, g, b);
  var l = (max + min) / 2;
  var d = max - min;
  var sat = d ? (l > 0.5 ? d / (2 - max - min) : d / (max + min)) : 0;
  if (l < 0.48 && sat < 0.24) return '#e8b86d';
  return manaReadableColor(color);
}

function setDrawColor(color, el) {
  drawColor = color;
  document.querySelectorAll('.color-swatch').forEach(s => s.classList.remove('active'));
  el.classList.add('active');
}

function setMarkerType(type, el) {
  markerType = type;
  document.querySelectorAll('#marker-row .marker-opt, .mk-modal-grid .mk-modal-btn').forEach(s => s.classList.remove('active'));
  if (el) el.classList.add('active');
  // Update the active state in the style panel row
  document.querySelectorAll('#marker-row .marker-opt').forEach(s => {
    s.classList.toggle('active', s.dataset.mtype === type);
  });
}

// ═══════════════════════════════════════════════════════════════
// ICON REGISTRY — 100 icons organized by category
// Each: { id, cat, label_es, label_en, path (24x24 viewBox) }
// ═══════════════════════════════════════════════════════════════
var MK = [
  // ── Basic shapes (rendered as full custom shapes) ──
  { id:'pin',      cat:'shape', es:'Pin',       en:'Pin',       shape:true },
  { id:'circle',   cat:'shape', es:'Círculo',   en:'Circle',    shape:true },
  { id:'square',   cat:'shape', es:'Cuadrado',  en:'Square',    shape:true },
  { id:'diamond',  cat:'shape', es:'Diamante',  en:'Diamond',   shape:true },
  { id:'triangle', cat:'shape', es:'Triángulo', en:'Triangle',  shape:true },
  { id:'star',     cat:'shape', es:'Estrella',  en:'Star',      shape:true },
  { id:'hexagon',  cat:'shape', es:'Hexágono',  en:'Hexagon',   shape:true },
  { id:'cross',    cat:'shape', es:'Cruz',      en:'Cross',     shape:true },
  { id:'drop',     cat:'shape', es:'Gota',      en:'Drop',      shape:true },
  { id:'flag',     cat:'shape', es:'Bandera',   en:'Flag',      shape:true },
  { id:'bolt',     cat:'shape', es:'Rayo',      en:'Bolt',      shape:true },
  { id:'heart',    cat:'shape', es:'Corazón',   en:'Heart',     shape:true },

  // ── Transport ──
  { id:'car',       cat:'transport', es:'Coche',      en:'Car',       p:'M5 11l1.5-4.5h11L19 11M3 15h18v-3a2 2 0 00-2-2H5a2 2 0 00-2 2v3zm3 3a1.5 1.5 0 100-3 1.5 1.5 0 000 3zm12 0a1.5 1.5 0 100-3 1.5 1.5 0 000 3z' },
  { id:'bus',       cat:'transport', es:'Bus',        en:'Bus',       p:'M6 3h12a2 2 0 012 2v11a2 2 0 01-2 2H6a2 2 0 01-2-2V5a2 2 0 012-2zm0 9h12M8.5 19a1.5 1.5 0 100-3 1.5 1.5 0 000 3zm7 0a1.5 1.5 0 100-3 1.5 1.5 0 000 3z' },
  { id:'train',     cat:'transport', es:'Tren',       en:'Train',     p:'M4 11V5a2 2 0 012-2h12a2 2 0 012 2v6M4 15h16M7 19l-2 2m12-2l2 2M9 11V7h6v4M9.5 16a.5.5 0 100-1 .5.5 0 000 1zm5 0a.5.5 0 100-1 .5.5 0 000 1z' },
  { id:'plane',     cat:'transport', es:'Avión',      en:'Plane',     p:'M21 16v-2l-8-5V3.5a1.5 1.5 0 00-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5z' },
  { id:'ship',      cat:'transport', es:'Barco',      en:'Ship',      p:'M2 21c.6.5 1.2 1 2.5 1 2 0 2.5-1 4.5-1s2.5 1 4.5 1 2.5-1 4.5-1c1.3 0 1.9.5 2.5 1M4 17l1-7h14l1 7M12 3v7m-4 0h8' },
  { id:'bike',      cat:'transport', es:'Bici',       en:'Bike',      p:'M5.5 17a3.5 3.5 0 100-7 3.5 3.5 0 000 7zm13 0a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM5.5 13.5l5-7h4l2 4.5m-6-4.5h4' },
  { id:'walk',      cat:'transport', es:'Peatón',     en:'Walk',      p:'M13.5 5.5a2 2 0 100-4 2 2 0 000 4zM10 23l1-7m3 7l-1.5-7L14 12l-3.5-2-2 4m9-2l-4-2' },
  { id:'anchor',    cat:'transport', es:'Ancla',      en:'Anchor',    p:'M12 8a2 2 0 100-4 2 2 0 000 4zm0 0v12m-5-3a5 5 0 0010 0M7 12h10' },
  { id:'parking',   cat:'transport', es:'Parking',    en:'Parking',   p:'M6 19V5h6a4 4 0 010 8H6' },
  { id:'fuel',      cat:'transport', es:'Gasolina',   en:'Fuel',      p:'M3 22V5a2 2 0 012-2h8a2 2 0 012 2v7h1a2 2 0 012 2v3a1 1 0 002 0v-6l-2-2V6l2.5-2M3 12h12' },

  // ── Places ──
  { id:'home',      cat:'places', es:'Casa',         en:'Home',      p:'M3 12l9-9 9 9M5 10v10h4v-6h6v6h4V10' },
  { id:'building',  cat:'places', es:'Edificio',     en:'Building',  p:'M3 21h18M5 21V7l8-4v18m0 0h6V11l-6-2' },
  { id:'hospital',  cat:'places', es:'Hospital',     en:'Hospital',  p:'M3 21V5a2 2 0 012-2h14a2 2 0 012 2v16M10 9h4m-2-2v4' },
  { id:'school',    cat:'places', es:'Escuela',      en:'School',    p:'M2 10l10-5 10 5-10 5zM6 12v5c0 2 2.7 3 6 3s6-1 6-3v-5' },
  { id:'church',    cat:'places', es:'Iglesia',      en:'Church',    p:'M12 2v4m-3 0h6M8 6v15H4L12 6l8 15h-4V6' },
  { id:'museum',    cat:'places', es:'Museo',        en:'Museum',    p:'M3 21h18M4 17h16M2 10l10-7 10 7M6 10v7m4-7v7m4-7v7m4-7v7' },
  { id:'hotel',     cat:'places', es:'Hotel',        en:'Hotel',     p:'M3 21V7m0 7h18M21 21V7M7 11V7m10 4V7' },
  { id:'shop',      cat:'places', es:'Tienda',       en:'Shop',      p:'M3 6l3-3h12l3 3M3 6v2c0 1.7 1.3 3 3 3s3-1.3 3-3 1.3 3 3 3 3-1.3 3-3 1.3 3 3 3 3-1.3 3-3M5 11v10h14V11' },
  { id:'bank',      cat:'places', es:'Banco',        en:'Bank',      p:'M2 20h20M4 17h16M2 10l10-7 10 7M6 10v7m3-7v7m3-7v7m3-7v7m3-7v7' },
  { id:'pharmacy',  cat:'places', es:'Farmacia',     en:'Pharmacy',  p:'M5 3h14a2 2 0 012 2v14a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2zm7 5v8m-4-4h8' },
  { id:'police',    cat:'places', es:'Policía',      en:'Police',    p:'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z' },
  { id:'fire',      cat:'places', es:'Bomberos',     en:'Fire',      p:'M12 22c-4 0-7-3-7-7 0-4 3-6 4-9 1 3 3 4 5 4 0-2-1-4-2-5 2 2 5 5 5 10 0 4-2 7-5 7z' },
  { id:'library',   cat:'places', es:'Biblioteca',   en:'Library',   p:'M4 19V5a2 2 0 012-2h8a2 2 0 012 2v14m-6 0V5m-6 0h12M16 5h2a2 2 0 012 2v10a2 2 0 01-2 2h-2' },
  { id:'cinema',    cat:'places', es:'Cine',         en:'Cinema',    p:'M4 8V4h16v4M2 8h20v12H2zm7 3v6l5-3z' },
  { id:'restaurant',cat:'places', es:'Restaurante',  en:'Restaurant', p:'M3 2v7c0 1.7 1.3 3 3 3h2v9m8 0V12h2c1.7 0 3-1.3 3-3V2m-4 0v7m4-7v7M10 2l1 7' },
  { id:'cafe',      cat:'places', es:'Cafetería',    en:'Cafe',      p:'M3 14c0 1.7 1.3 3 3 3h8c1.7 0 3-1.3 3-3M3 9h14v5M17 9h2a2 2 0 010 4h-2M5 21h10M8 17v4m4-4v4' },
  { id:'bar',       cat:'places', es:'Bar',          en:'Bar',       p:'M8 21h8m-4-4v4M5 3l7 8 7-8M5 3h14' },
  { id:'gym',       cat:'places', es:'Gimnasio',     en:'Gym',       p:'M2 12h2m16 0h2M6 8v8m12-8v8M6 12h12M4 10v4m16-4v4' },
  { id:'pool',      cat:'places', es:'Piscina',      en:'Pool',      p:'M2 16c1.5 1 3 1 4.5 0s3-1 4.5 0 3 1 4.5 0 3-1 4.5 0M2 20c1.5 1 3 1 4.5 0s3-1 4.5 0 3 1 4.5 0 3-1 4.5 0M12 12a3 3 0 100-6 3 3 0 000 6zm0 0v4' },

  // ── Nature & outdoor ──
  { id:'tree',      cat:'nature', es:'Árbol',        en:'Tree',      p:'M12 22v-7m0 0l-5 0c0-3 2-5 5-8 3 3 5 5 5 8h-5z' },
  { id:'mountain',  cat:'nature', es:'Montaña',      en:'Mountain',  p:'M3 20L9 8l4 5 3-3 5 10z' },
  { id:'water',     cat:'nature', es:'Agua',         en:'Water',     p:'M2 6c2-2 4-2 6 0s4 2 6 0 4-2 6 0M2 12c2-2 4-2 6 0s4 2 6 0 4-2 6 0M2 18c2-2 4-2 6 0s4 2 6 0 4-2 6 0' },
  { id:'flower',    cat:'nature', es:'Flor',         en:'Flower',    p:'M12 16a4 4 0 100-8 4 4 0 000 8zm0 0v6m0-10c0-4-3-4-3-7a3 3 0 016 0c0 3-3 3-3 7z' },
  { id:'leaf',      cat:'nature', es:'Hoja',         en:'Leaf',      p:'M17 8C8 10 5.9 16.2 3.8 19.8M17 8c2-2 3-4 3-7-3 0-5 1-7 3M17 8c-2 4-6.5 8-10.2 10.8' },
  { id:'sun',       cat:'nature', es:'Sol',          en:'Sun',       p:'M12 17a5 5 0 100-10 5 5 0 000 10zM12 1v2m0 18v2M4.2 4.2l1.4 1.4m12.8 12.8l1.4 1.4M1 12h2m18 0h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4' },
  { id:'moon',      cat:'nature', es:'Luna',         en:'Moon',      p:'M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z' },
  { id:'cloud',     cat:'nature', es:'Nube',         en:'Cloud',     p:'M18 10h-1.26A8 8 0 109 20h9a5 5 0 000-10z' },
  { id:'snow',      cat:'nature', es:'Nieve',        en:'Snow',      p:'M20 17.58A5 5 0 0018 8h-1.26A8 8 0 104 16.25M8 16h.01M8 20h.01M12 18h.01M12 22h.01M16 16h.01M16 20h.01' },
  { id:'camping',   cat:'nature', es:'Camping',      en:'Camping',   p:'M3 21l9-16 9 16H3zm9-16v3' },
  { id:'beach',     cat:'nature', es:'Playa',        en:'Beach',     p:'M18 4a3 3 0 00-3 3c0 2 3 6 3 6s3-4 3-6a3 3 0 00-3-3zM5 21l2-8h6l2 8M2 21h20' },
  { id:'fish',      cat:'nature', es:'Pez',          en:'Fish',      p:'M6.5 12c3-5 10-5 14 0-4 5-11 5-14 0zM2 12l3-3v6zM16.5 10.5a.5.5 0 100-1 .5.5 0 000 1z' },
  { id:'paw',       cat:'nature', es:'Huella',       en:'Paw',       p:'M12 17c-1.5 2.5-5 2.5-5 .5s3-3.5 5-3.5 5 1.5 5 3.5-3.5 2-5-.5zM8.5 8.5a2 2 0 100-4 2 2 0 000 4zm7 0a2 2 0 100-4 2 2 0 000 4zM6 13a1.5 1.5 0 100-3 1.5 1.5 0 000 3zm12 0a1.5 1.5 0 100-3 1.5 1.5 0 000 3z' },

  // ── Activity ──
  { id:'camera',    cat:'activity', es:'Cámara',      en:'Camera',    p:'M23 19a2 2 0 01-2 2H3a2 2 0 01-2-2V8a2 2 0 012-2h4l2-3h6l2 3h4a2 2 0 012 2zM12 17a4 4 0 100-8 4 4 0 000 8z' },
  { id:'photo',     cat:'activity', es:'Foto',        en:'Photo',     p:'M5 3h14a2 2 0 012 2v14a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2zm0 18l5-6 2.5 3L16 13l5 6M9.5 10a1.5 1.5 0 100-3 1.5 1.5 0 000 3z' },
  { id:'music',     cat:'activity', es:'Música',      en:'Music',     p:'M9 18V5l12-2v13M9 18a3 3 0 11-6 0 3 3 0 016 0zm12-2a3 3 0 11-6 0 3 3 0 016 0z' },
  { id:'sport',     cat:'activity', es:'Deporte',     en:'Sport',     p:'M12 12a10 10 0 100-20 10 10 0 000 20zm0-20v20M2 12h20M4.93 4.93a14 14 0 010 14.14M19.07 4.93a14 14 0 000 14.14' },
  { id:'trophy',    cat:'activity', es:'Trofeo',      en:'Trophy',    p:'M8 21h8m-4-4v4M6 4h12v4a6 6 0 01-12 0V4zM6 8H3v1a3 3 0 003 3m12-4h3v1a3 3 0 01-3 3' },
  { id:'hiking',    cat:'activity', es:'Senderismo',  en:'Hiking',    p:'M14 4a2 2 0 100-4 2 2 0 000 4zM7 21l3-9m4 9l-1-6-3-3 1-4 4 2 3-2' },
  { id:'ski',       cat:'activity', es:'Esquí',       en:'Ski',       p:'M14.5 4.5a2 2 0 100-4 2 2 0 000 4zM6 21l11-4M11 14l-2 4m3-6l3-5-4-2-2 3M17 5l2.5 1' },
  { id:'bike2',     cat:'activity', es:'Ciclismo',    en:'Cycling',   p:'M5.5 20a3.5 3.5 0 100-7 3.5 3.5 0 000 7zm13 0a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM5.5 16.5L9 9.5h4l3 4M12.5 5a1.5 1.5 0 100-3 1.5 1.5 0 000 3z' },
  { id:'swim',      cat:'activity', es:'Nadar',       en:'Swim',      p:'M2 20c1.5 1 3 1 4.5 0s3-1 4.5 0 3 1 4.5 0 3-1 4.5 0M14 11a3 3 0 100-6 3 3 0 000 6zm-6 5l5-5 4 3' },

  // ── Symbols & signage ──
  { id:'info',      cat:'symbol', es:'Info',          en:'Info',      p:'M12 22a10 10 0 100-20 10 10 0 000 20zM12 16v-4m0-4h.01' },
  { id:'warning',   cat:'symbol', es:'Aviso',         en:'Warning',   p:'M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0zM12 9v4m0 4h.01' },
  { id:'question',  cat:'symbol', es:'Pregunta',      en:'Question',  p:'M12 22a10 10 0 100-20 10 10 0 000 20zM9.09 9a3 3 0 015.83 1c0 2-3 3-3 3m.08 4h.01' },
  { id:'check',     cat:'symbol', es:'Check',         en:'Check',     p:'M22 11.08V12a10 10 0 11-5.93-9.14M22 4L12 14.01l-3-3' },
  { id:'xmark',     cat:'symbol', es:'Error',         en:'Error',     p:'M12 22a10 10 0 100-20 10 10 0 000 20zM15 9l-6 6m0-6l6 6' },
  { id:'prohibit',  cat:'symbol', es:'Prohibido',     en:'Prohibited', p:'M12 22a10 10 0 100-20 10 10 0 000 20zM4.93 4.93l14.14 14.14' },
  { id:'target',    cat:'symbol', es:'Objetivo',      en:'Target',    p:'M12 22a10 10 0 100-20 10 10 0 000 20zm0-4a6 6 0 100-12 6 6 0 000 12zm0-4a2 2 0 100-4 2 2 0 000 4z' },
  { id:'compass',   cat:'symbol', es:'Brújula',       en:'Compass',   p:'M12 22a10 10 0 100-20 10 10 0 000 20zM16.24 7.76l-2.12 6.36-6.36 2.12 2.12-6.36z' },
  { id:'eye',       cat:'symbol', es:'Vista',         en:'View',      p:'M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8zM12 15a3 3 0 100-6 3 3 0 000 6z' },
  { id:'lock',      cat:'symbol', es:'Candado',       en:'Lock',      p:'M5 11h14a2 2 0 012 2v7a2 2 0 01-2 2H5a2 2 0 01-2-2v-7a2 2 0 012-2zm2 0V7a5 5 0 0110 0v4' },
  { id:'key',       cat:'symbol', es:'Llave',         en:'Key',       p:'M21 2l-2 2m-7.61 7.61a5.5 5.5 0 11-7.78 7.78 5.5 5.5 0 017.78-7.78zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4' },
  { id:'tag',       cat:'symbol', es:'Etiqueta',      en:'Tag',       p:'M20.59 13.41l-7.17 7.17a2 2 0 01-2.83 0L2 12V2h10l8.59 8.59a2 2 0 010 2.82zM7 7h.01' },
  { id:'bookmark',  cat:'symbol', es:'Marcador',      en:'Bookmark',  p:'M5 3h14a2 2 0 012 2v16l-9-5-9 5V5a2 2 0 012-2z' },
  { id:'link',      cat:'symbol', es:'Enlace',        en:'Link',      p:'M10 13a5 5 0 007.54.54l3-3a5 5 0 00-7.07-7.07l-1.72 1.71M14 11a5 5 0 00-7.54-.54l-3 3a5 5 0 007.07 7.07l1.71-1.71' },
  { id:'clock',     cat:'symbol', es:'Reloj',         en:'Clock',     p:'M12 22a10 10 0 100-20 10 10 0 000 20zM12 6v6l4 2' },
  { id:'calendar',  cat:'symbol', es:'Calendario',    en:'Calendar',  p:'M5 4h14a2 2 0 012 2v14a2 2 0 01-2 2H5a2 2 0 01-2-2V6a2 2 0 012-2zm3-2v4m8-4v4M3 10h18' },
  { id:'mail',      cat:'symbol', es:'Correo',        en:'Mail',      p:'M3 7a2 2 0 012-2h14a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2V7zm0 0l9 6 9-6' },
  { id:'phone',     cat:'symbol', es:'Teléfono',      en:'Phone',     p:'M22 16.92v3a2 2 0 01-2.18 2 19.79 19.79 0 01-8.63-3.07 19.5 19.5 0 01-6-6 19.79 19.79 0 01-3.07-8.67A2 2 0 014.11 2h3a2 2 0 012 1.72c.13.81.37 1.61.67 2.38a2 2 0 01-.45 2.11L8.09 9.91a16 16 0 006 6l1.27-1.27a2 2 0 012.11-.45c.78.3 1.57.54 2.38.67A2 2 0 0122 16.92z' },
  { id:'wifi',      cat:'symbol', es:'WiFi',          en:'WiFi',      p:'M5 12.55a11 11 0 0114.08 0M1.42 9a16 16 0 0121.16 0M8.53 16.11a6 6 0 016.95 0M12 20h.01' },
  { id:'number',    cat:'symbol', es:'Número',        en:'Number',    p:'M4 9h16M4 15h16M10 3L8 21m8-18l-2 18' },

  // ── Arrows & markers ──
  { id:'arrowup',   cat:'arrow', es:'Flecha arriba',  en:'Arrow up',    p:'M12 19V5m-7 7l7-7 7 7' },
  { id:'arrowdown', cat:'arrow', es:'Flecha abajo',   en:'Arrow down',  p:'M12 5v14m7-7l-7 7-7-7' },
  { id:'arrowleft', cat:'arrow', es:'Flecha izq.',    en:'Arrow left',  p:'M19 12H5m7-7l-7 7 7 7' },
  { id:'arrowright',cat:'arrow', es:'Flecha der.',    en:'Arrow right', p:'M5 12h14m-7-7l7 7-7 7' },
  { id:'navigate',  cat:'arrow', es:'Navegar',        en:'Navigate',    p:'M3 11l19-9-9 19-2-8z' },
  { id:'cursor',    cat:'arrow', es:'Cursor',         en:'Cursor',      p:'M5 3l14 6-5.5 2.5L11 17z' },
  { id:'pin2',      cat:'arrow', es:'Chincheta',      en:'Thumbtack',   p:'M12 17v5m-5-8h10l-2-6h1V4H8v4h1l-2 6zm2-9V4m2 4V4' },
  { id:'mappin',    cat:'arrow', es:'Pin de mapa',    en:'Map pin',     p:'M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 110-5 2.5 2.5 0 010 5z' },

  // ── Infrastructure ──
  { id:'tower',     cat:'infra', es:'Torre',          en:'Tower',     p:'M8 21l2-12M14 21l2-12M10 3h4l2 6H8l2-6zM6 21h12' },
  { id:'bridge',    cat:'infra', es:'Puente',         en:'Bridge',    p:'M2 17h20M4 17c0-4 3.6-7 8-7s8 3 8 7M7 17v-3m5-4v7m5-3v3' },
  { id:'windmill',  cat:'infra', es:'Molino',         en:'Windmill',  p:'M12 8V2L8 6l4 2zm0 0l6-2-2 6m-4-4l-6 2 2 6m4-4v14M8 22h8' },
  { id:'lighthouse',cat:'infra', es:'Faro',           en:'Lighthouse',p:'M10 22h4M12 2v2m0 2l3 14H9L12 6zm5-3l-2 1m-6-1l2 1M6 8l2 1m8-1l2 1' },
  { id:'dam',       cat:'infra', es:'Presa',          en:'Dam',       p:'M3 6h18v3c-2 0-3 1-3 3s1 3 3 3v3H3v-3c2 0 3-1 3-3s-1-3-3-3V6z' },
  { id:'antenna',   cat:'infra', es:'Antena',         en:'Antenna',   p:'M12 4v16m-6 2h12M8.5 7.5A5 5 0 0112 6a5 5 0 013.5 1.5M5.5 4.5a10 10 0 0113 0' },
  { id:'solar',     cat:'infra', es:'Solar',          en:'Solar',     p:'M2 22l4-8h12l4 8H2zm6-8l1-4h6l1 4m-8-4l1-4h4l1 4' },
  { id:'trash',     cat:'infra', es:'Residuos',       en:'Waste',     p:'M3 6h18m-2 0v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2' },
  { id:'recycle',   cat:'infra', es:'Reciclaje',      en:'Recycle',   p:'M7 19l-4-4 4-4m14 4l-4 4-4-4m-2-6l4-4 4 4M12 3v5m5 7h4m-14 0H3' },
  { id:'bench',     cat:'infra', es:'Banco',          en:'Bench',     p:'M3 18v-4h18v4M5 14V9h14v5M7 18v3m10-3v3' },

  // ── Misc ──
  { id:'gift',      cat:'misc', es:'Regalo',          en:'Gift',      p:'M3 10h18v10H3zM3 10l9-5 9 5M12 5v15M7.5 5a2.5 2.5 0 010-5C10 0 12 5 12 5m0 0C12 5 14 0 16.5 0a2.5 2.5 0 010 5' },
  { id:'crown',     cat:'misc', es:'Corona',          en:'Crown',     p:'M2 18l3-12 5 6 2-8 2 8 5-6 3 12z' },
  { id:'feather',   cat:'misc', es:'Pluma',           en:'Feather',   p:'M20.24 12.24a6 6 0 00-8.49-8.49L5 10.5V19h8.5z' },
  { id:'scissors',  cat:'misc', es:'Tijeras',         en:'Scissors',  p:'M6 9a3 3 0 100-6 3 3 0 000 6zm0 12a3 3 0 100-6 3 3 0 000 6zM20 4L8.12 15.88m0-7.76L20 20' },
  { id:'wrench',    cat:'misc', es:'Herramienta',     en:'Tool',      p:'M14.7 6.3a1 1 0 000 1.4l1.6 1.6a1 1 0 001.4 0l3.77-3.77a6 6 0 01-7.94 7.94l-6.91 6.91a2.12 2.12 0 01-3-3l6.91-6.91a6 6 0 017.94-7.94z' },
  { id:'paint',     cat:'misc', es:'Pintura',         en:'Paint',     p:'M19 3H5a2 2 0 00-2 2v4a2 2 0 002 2h14a2 2 0 002-2V5a2 2 0 00-2-2zM12 11v5a2 2 0 01-4 0v-3' },
  { id:'edit',      cat:'misc', es:'Editar',          en:'Edit',      p:'M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7M18.5 2.5a2.12 2.12 0 013 3L12 15l-4 1 1-4 9.5-9.5z' },
  { id:'layers',    cat:'misc', es:'Capas',           en:'Layers',    p:'M2 12l10 5 10-5M2 17l10 5 10-5M12 2L2 7l10 5 10-5z' },
  { id:'globe',     cat:'misc', es:'Globo',           en:'Globe',     p:'M12 22a10 10 0 100-20 10 10 0 000 20zM2 12h20M12 2a15 15 0 014 10 15 15 0 01-4 10 15 15 0 01-4-10A15 15 0 0112 2z' },
  { id:'zap',       cat:'misc', es:'Energía',         en:'Energy',    p:'M13 2L3 14h9l-1 8 10-12h-9z' },

  // ── Telecomunicaciones ──
  { id:'tower_telecom', cat:'telecom', es:'Torre telecomunicaciones', en:'Telecom tower',    p:'M12 2v20M8 22h8M6 6l6 6 6-6M4 10l8 8 8-8M12 8v2' },
  { id:'antenna2',      cat:'telecom', es:'Antena sectorial',  en:'Sector antenna',          p:'M12 2v18M8 22h8M9 2c0 3-3 5-6 6m9-6c0 3 3 5 6 6M12 2a2 2 0 100-4 2 2 0 000 4z' },
  { id:'satellite_dish',cat:'telecom', es:'Parabólica',        en:'Satellite dish',          p:'M4 18V9c0-3 2-6 6-8m8 17c3-2 6-5 6-8V4M2 20a16 16 0 0020-16M7 17a1.5 1.5 0 100-3 1.5 1.5 0 000 3z' },
  { id:'manhole',       cat:'telecom', es:'Arqueta',           en:'Manhole',                 p:'M4 4h16v16H4zM7 7h10v10H7zM4 12h3m10 0h3M12 4v3m0 10v3' },
  { id:'manhole2',      cat:'telecom', es:'Arqueta doble',      en:'Double manhole',          p:'M3 3h18v18H3zM6 6h12v12H6zM9 9h6v6H9zM3 12h3m12 0h3M12 3v3m0 12v3' },
  { id:'splice_box',    cat:'telecom', es:'Caja de empalme',   en:'Splice box',              p:'M4 7h16a1 1 0 011 1v8a1 1 0 01-1 1H4a1 1 0 01-1-1V8a1 1 0 011-1zm0 4h16M2 11h1m18 0h1M7 7V5m10 2V5' },
  { id:'fiber',         cat:'telecom', es:'Fibra óptica',      en:'Fiber optic',             p:'M2 12c4-4 6 4 10 0s6-4 10 0M2 12a2 2 0 100-4 2 2 0 000 4zm20 0a2 2 0 100-4 2 2 0 000 4z' },
  { id:'cabinet',       cat:'telecom', es:'Armario de calle',  en:'Street cabinet',          p:'M5 3h14a1 1 0 011 1v16a1 1 0 01-1 1H5a1 1 0 01-1-1V4a1 1 0 011-1zm7 0v18M4 10h16M9 6h1m4 0h1M9 14h1m4 0h1' },
  { id:'olt',           cat:'telecom', es:'OLT',               en:'OLT',                     p:'M3 6h18a1 1 0 011 1v4a1 1 0 01-1 1H3a1 1 0 01-1-1V7a1 1 0 011-1zm0 8h18a1 1 0 011 1v4a1 1 0 01-1 1H3a1 1 0 01-1-1v-4a1 1 0 011-1zM6 9h1m3 0h1m3 0h1M6 17h1m3 0h1m3 0h1' },
  { id:'router',        cat:'telecom', es:'Router',            en:'Router',                  p:'M4 9h16a2 2 0 012 2v6a2 2 0 01-2 2H4a2 2 0 01-2-2v-6a2 2 0 012-2zm2 5a1 1 0 100-2 1 1 0 000 2zM12 3v6M8 5l4-2 4 2' },
  { id:'cable',         cat:'telecom', es:'Cable',             en:'Cable',                   p:'M4 4l4 4M12 2a2 2 0 110 4 2 2 0 010-4zM8 8c0 4 2 6 4 8s4 4 4 8M20 20l-4-4' },
  { id:'signal',        cat:'telecom', es:'Señal',             en:'Signal',                  p:'M12 20a1 1 0 100-2 1 1 0 000 2zm-4-4a5.66 5.66 0 018 0m-12-4a9.9 9.9 0 0116 0M1 8a14.14 14.14 0 0122 0' },
  { id:'pole',          cat:'telecom', es:'Poste',             en:'Pole',                    p:'M12 2v20M6 6h12M4 6v3m16-3v3M8 22h8M6 6l-2-4m14 4l2-4' },

  // ── Emojis (rendered as large emoji on white circle, iOS-style) ──
  { id:'emoji_home',        cat:'emoji', es:'Casa 🏠',         en:'Home 🏠',                 e:'🏠',  emoji:true },
  { id:'emoji_building',    cat:'emoji', es:'Edificio 🏢',     en:'Building 🏢',             e:'🏢',  emoji:true },
  { id:'emoji_hospital',    cat:'emoji', es:'Hospital 🏥',     en:'Hospital 🏥',             e:'🏥',  emoji:true },
  { id:'emoji_school',      cat:'emoji', es:'Escuela 🏫',      en:'School 🏫',               e:'🏫',  emoji:true },
  { id:'emoji_church',      cat:'emoji', es:'Iglesia ⛪',       en:'Church ⛪',               e:'⛪',   emoji:true },
  { id:'emoji_museum',      cat:'emoji', es:'Museo 🏛️',        en:'Museum 🏛️',              e:'🏛️',  emoji:true },
  { id:'emoji_moai',        cat:'emoji', es:'Estatua 🗿',       en:'Statue 🗿',               e:'🗿',  emoji:true },
  { id:'emoji_library',     cat:'emoji', es:'Biblioteca 📚',    en:'Library 📚',              e:'📚',  emoji:true },
  { id:'emoji_hotel',       cat:'emoji', es:'Hotel 🏨',        en:'Hotel 🏨',                e:'🏨',  emoji:true },
  { id:'emoji_store',       cat:'emoji', es:'Tienda 🏪',       en:'Store 🏪',                e:'🏪',  emoji:true },
  { id:'emoji_bank',        cat:'emoji', es:'Banco 🏦',        en:'Bank 🏦',                 e:'🏦',  emoji:true },
  { id:'emoji_factory',     cat:'emoji', es:'Fábrica 🏭',      en:'Factory 🏭',              e:'🏭',  emoji:true },
  { id:'emoji_restaurant',  cat:'emoji', es:'Restaurante 🍽️',  en:'Restaurant 🍽️',          e:'🍽️',  emoji:true },
  { id:'emoji_burger',      cat:'emoji', es:'Hamburguesa 🍔',  en:'Burger 🍔',               e:'🍔',  emoji:true },
  { id:'emoji_pizza',       cat:'emoji', es:'Pizza 🍕',        en:'Pizza 🍕',                e:'🍕',  emoji:true },
  { id:'emoji_coffee',      cat:'emoji', es:'Café ☕',          en:'Coffee ☕',               e:'☕',   emoji:true },
  { id:'emoji_beer',        cat:'emoji', es:'Cerveza 🍺',      en:'Beer 🍺',                 e:'🍺',  emoji:true },
  { id:'emoji_wine',        cat:'emoji', es:'Vino 🍷',         en:'Wine 🍷',                 e:'🍷',  emoji:true },
  { id:'emoji_cocktail',    cat:'emoji', es:'Cóctel 🍹',       en:'Cocktail 🍹',             e:'🍹',  emoji:true },
  { id:'emoji_sushi',       cat:'emoji', es:'Sushi 🍣',        en:'Sushi 🍣',                e:'🍣',  emoji:true },
  { id:'emoji_icecream',    cat:'emoji', es:'Helado 🍦',       en:'Ice cream 🍦',            e:'🍦',  emoji:true },
  { id:'emoji_tree',        cat:'emoji', es:'Árbol 🌲',        en:'Tree 🌲',                 e:'🌲',  emoji:true },
  { id:'emoji_mountain',    cat:'emoji', es:'Montaña 🏔️',      en:'Mountain 🏔️',            e:'🏔️',  emoji:true },
  { id:'emoji_beach',       cat:'emoji', es:'Playa 🏖️',        en:'Beach 🏖️',               e:'🏖️',  emoji:true },
  { id:'emoji_camping',     cat:'emoji', es:'Camping ⛺',       en:'Camping ⛺',              e:'⛺',   emoji:true },
  { id:'emoji_water',       cat:'emoji', es:'Agua 🌊',         en:'Water 🌊',                e:'🌊',  emoji:true },
  { id:'emoji_rain',        cat:'emoji', es:'Lluvia 🌧️',       en:'Rain 🌧️',                e:'🌧️',  emoji:true },
  { id:'emoji_flower',      cat:'emoji', es:'Flor 🌸',         en:'Flower 🌸',               e:'🌸',  emoji:true },
  { id:'emoji_sun',         cat:'emoji', es:'Sol ☀️',          en:'Sun ☀️',                 e:'☀️',   emoji:true },
  { id:'emoji_moon',        cat:'emoji', es:'Luna 🌙',         en:'Moon 🌙',                 e:'🌙',  emoji:true },
  { id:'emoji_star',        cat:'emoji', es:'Estrella ⭐',      en:'Star ⭐',                 e:'⭐',   emoji:true },
  { id:'emoji_fire',        cat:'emoji', es:'Fuego 🔥',        en:'Fire 🔥',                 e:'🔥',  emoji:true },
  { id:'emoji_collision',   cat:'emoji', es:'Impacto 💥',      en:'Impact 💥',               e:'💥',  emoji:true },
  { id:'emoji_heart',       cat:'emoji', es:'Corazón ❤️',       en:'Heart ❤️',               e:'❤️',   emoji:true },
  { id:'emoji_diamond',     cat:'emoji', es:'Diamante 💎',      en:'Diamond 💎',              e:'💎',  emoji:true },
  { id:'emoji_car',         cat:'emoji', es:'Coche 🚗',        en:'Car 🚗',                  e:'🚗',  emoji:true },
  { id:'emoji_bus',         cat:'emoji', es:'Autobús 🚌',      en:'Bus 🚌',                  e:'🚌',  emoji:true },
  { id:'emoji_train',       cat:'emoji', es:'Tren 🚂',         en:'Train 🚂',                e:'🚂',  emoji:true },
  { id:'emoji_plane',       cat:'emoji', es:'Avión ✈️',        en:'Plane ✈️',               e:'✈️',   emoji:true },
  { id:'emoji_ship',        cat:'emoji', es:'Barco 🚢',        en:'Ship 🚢',                 e:'🚢',  emoji:true },
  { id:'emoji_bike',        cat:'emoji', es:'Bici 🚲',         en:'Bike 🚲',                 e:'🚲',  emoji:true },
  { id:'emoji_walk',        cat:'emoji', es:'Caminar 🚶',      en:'Walk 🚶',                 e:'🚶',  emoji:true },
  { id:'emoji_parking',     cat:'emoji', es:'Parking 🅿️',      en:'Parking 🅿️',             e:'🅿️',   emoji:true },
  { id:'emoji_fuel',        cat:'emoji', es:'Gasolina ⛽',      en:'Fuel ⛽',                 e:'⛽',   emoji:true },
  { id:'emoji_camera',      cat:'emoji', es:'Cámara 📷',       en:'Camera 📷',               e:'📷',  emoji:true },
  { id:'emoji_music',       cat:'emoji', es:'Música 🎵',       en:'Music 🎵',                e:'🎵',  emoji:true },
  { id:'emoji_soccer',      cat:'emoji', es:'Fútbol ⚽',        en:'Soccer ⚽',               e:'⚽',   emoji:true },
  { id:'emoji_trophy',      cat:'emoji', es:'Trofeo 🏆',       en:'Trophy 🏆',               e:'🏆',  emoji:true },
  { id:'emoji_ski',         cat:'emoji', es:'Esquí 🎿',        en:'Ski 🎿',                  e:'🎿',  emoji:true },
  { id:'emoji_swim',        cat:'emoji', es:'Nadar 🏊',        en:'Swim 🏊',                 e:'🏊',  emoji:true },
  { id:'emoji_paint',       cat:'emoji', es:'Pintar 🎨',       en:'Paint 🎨',                e:'🎨',  emoji:true },
  { id:'emoji_game',        cat:'emoji', es:'Videojuego 🎮',   en:'Game 🎮',                 e:'🎮',  emoji:true },
  { id:'emoji_warning',     cat:'emoji', es:'Aviso ⚠️',         en:'Warning ⚠️',             e:'⚠️',   emoji:true },
  { id:'emoji_info',        cat:'emoji', es:'Información ℹ️',   en:'Info ℹ️',               e:'ℹ️',   emoji:true },
  { id:'emoji_question',    cat:'emoji', es:'Pregunta ❓',      en:'Question ❓',             e:'❓',   emoji:true },
  { id:'emoji_check',       cat:'emoji', es:'Check ✅',        en:'Check ✅',                e:'✅',   emoji:true },
  { id:'emoji_cross',       cat:'emoji', es:'Cruz ❌',         en:'Cross ❌',                e:'❌',   emoji:true },
  { id:'emoji_lock',        cat:'emoji', es:'Candado 🔒',      en:'Lock 🔒',                 e:'🔒',  emoji:true },
  { id:'emoji_key',         cat:'emoji', es:'Llave 🔑',        en:'Key 🔑',                  e:'🔑',  emoji:true },
  { id:'emoji_target',      cat:'emoji', es:'Objetivo 🎯',      en:'Target 🎯',              e:'🎯',  emoji:true },
  { id:'emoji_pin',         cat:'emoji', es:'Pin 📍',          en:'Pin 📍',                  e:'📍',  emoji:true },
  { id:'emoji_pushpin',     cat:'emoji', es:'Chincheta 📌',    en:'Pushpin 📌',              e:'📌',  emoji:true },
  { id:'emoji_flag',        cat:'emoji', es:'Bandera 🏁',      en:'Flag 🏁',                 e:'🏁',  emoji:true },
  { id:'emoji_gift',        cat:'emoji', es:'Regalo 🎁',       en:'Gift 🎁',                 e:'🎁',  emoji:true },
  { id:'emoji_money',       cat:'emoji', es:'Dinero 💰',       en:'Money 💰',                e:'💰',  emoji:true },
  { id:'emoji_bulb',        cat:'emoji', es:'Bombilla 💡',     en:'Lightbulb 💡',            e:'💡',  emoji:true },
  { id:'emoji_party',       cat:'emoji', es:'Fiesta 🎉',       en:'Party 🎉',                e:'🎉',  emoji:true },
  { id:'emoji_trash',       cat:'emoji', es:'Basura 🗑️',       en:'Trash 🗑️',               e:'🗑️',  emoji:true },
  { id:'emoji_package',     cat:'emoji', es:'Paquete 📦',      en:'Package 📦',              e:'📦',  emoji:true },

]
// Vector artwork for the emoji markers. Each emoji is stored as an inline
// SVG fragment (viewBox 0 0 36 36) so the PDF studio can draw the same icon on
// macOS, Windows, Linux and iOS without depending on a system emoji font.
// Artwork: Twemoji (https://github.com/jdecked/twemoji), CC-BY 4.0.
var MK_EMOJI_SVG = {
  emoji_home: '<path fill="#A0041E" d="M9.344 14.702h-2c-.276 0-.5-.224-.5-.5v-7c0-.276.224-.5.5-.5h2c.276 0 .5.224.5.5v7c0 .276-.224.5-.5.5z"/><path fill="#FFE8B6" d="M5 16L18 3l13 13v17H5z"/><path fill="#FFCC4D" d="M18 16h1v16h-1z"/><path fill="#66757F" d="M31 17c-.256 0-.512-.098-.707-.293L18 4.414 5.707 16.707c-.391.391-1.023.391-1.414 0s-.391-1.023 0-1.414l13-13c.391-.391 1.023-.391 1.414 0l13 13c.391.391.391 1.023 0 1.414-.195.195-.451.293-.707.293z"/><path fill="#66757F" d="M18 17c-.256 0-.512-.098-.707-.293-.391-.391-.391-1.023 0-1.414l6.5-6.5c.391-.391 1.023-.391 1.414 0s.391 1.023 0 1.414l-6.5 6.5c-.195.195-.451.293-.707.293z"/><path fill="#C1694F" d="M10 26h4v6h-4z"/><path fill="#55ACEE" d="M10 17h4v4h-4zm12.5 0h4v4h-4zm0 9h4v4h-4z"/><path fill="#5C913B" d="M33.5 33.5c0 .828-.672 1.5-1.5 1.5H4c-.828 0-1.5-.672-1.5-1.5S3.172 32 4 32h28c.828 0 1.5.672 1.5 1.5z"/>',
  emoji_building: '<path fill="#DAC8B1" d="M34 13c0 1.104-.896 2-2 2h-6c-1.104 0-2-.896-2-2v-2c0-1.104.896-2 2-2h6c1.104 0 2 .896 2 2v2zm-22 0c0 1.104-.896 2-2 2H4c-1.104 0-2-.896-2-2v-2c0-1.104.896-2 2-2h6c1.104 0 2 .896 2 2v2z"/><path fill="#F1DCC1" d="M36 34c0 1.104-.896 2-2 2H2c-1.104 0-2-.896-2-2V13c0-1.104.896-2 2-2h32c1.104 0 2 .896 2 2v21z"/><path fill="#DAC8B1" d="M22 9V7c0-.738-.404-1.376-1-1.723V5c0-1.104-.896-2-2-2h-2c-1.104 0-2 .896-2 2v.277c-.595.347-1 .985-1 1.723v2h-1v27h10V9h-1z"/><path fill="#55ACEE" d="M14 7h2v2h-2zm6 0h2v2h-2zm-3 0h2v2h-2z"/><path fill="#3B88C3" d="M15 15h2v14h-2zm4 0h2v14h-2z"/><path fill="#55ACEE" d="M24 17h2v12h-2zm4 0h2v12h-2zm4 0h2v12h-2zM2 17h2v12H2zm4 0h2v12H6zm4 0h2v12h-2zM2 30h2v2H2zm4 0h2v2H6zm4 0h2v2h-2z"/><path fill="#3B88C3" d="M15 30h2v2h-2zm4 0h2v2h-2z"/><path fill="#55ACEE" d="M24 30h2v2h-2zm4 0h2v2h-2zm4 0h2v2h-2z"/><path fill="#66757F" d="M2 33h2v3H2zm4 0h2v3H6zm4 0h2v3h-2zm5 0h2v3h-2zm4 0h2v3h-2zm5 0h2v3h-2zm4 0h2v3h-2zm4 0h2v3h-2z"/>',
  emoji_hospital: '<path fill="#CCD6DD" d="M0 9v25a2 2 0 0 0 2 2h32a2 2 0 0 0 2-2V9H0Z"/><path fill="#99AAB5" d="M34 7H2a2 2 0 0 0-2 2h36a2 2 0 0 0-2-2Z"/><path fill="#55ACEE" d="M2 18h32v4H2v-4Zm0-6h32v4H2v-4Zm0 12h32v4H2v-4Z"/><path fill="#55ACEE" d="M34 24H2v4h32v-4Z"/><path fill="#E1E8ED" d="M8 2h20v34H8V2Z"/><path fill="#55ACEE" d="M10 20h16v4H10v-4Zm0-6h16v4H10v-4Zm0 12h16v4H10v-4Z"/><path fill="#3B88C3" d="M13 32h10v4H13v-4Z"/><path fill="#DD2E44" d="M22 6.5v3h-2.5V12h-3V9.5H14v-3h2.5V4h3v2.5H22Zm-4.5 1H15v1h2.5V11h1V8.5H21v-1h-2.5V5h-1v2.5Z"/><path fill="#99AAB5" d="M26 0H10a2 2 0 0 0-2 2h20a2 2 0 0 0-2-2Z"/>',
  emoji_school: '<path fill="#FFCC4D" d="M36 34c0 1.104-.896 2-2 2H2c-1.104 0-2-.896-2-2V15c0-1.104.896-2 2-2h32c1.104 0 2 .896 2 2v19z"/><path fill="#6D6E71" d="M34 13H2c-1.104 0-2 .896-2 2h36c0-1.104-.896-2-2-2z"/><path fill="#3B88C3" d="M2 24h32v4H2zm0-6h32v4H2zm0 12h32v4H2z"/><path fill="#FFCC4D" d="M28 17h2v18h-2z"/><path fill="#FFE8B6" d="M22 0H6C4.896 0 4 .896 4 2v34h20V2c0-1.104-.896-2-2-2z"/><path fill="#808285" d="M22 0H6C4.896 0 4 .896 4 2h20c0-1.104-.896-2-2-2z"/><path fill="#55ACEE" d="M6 18h16v4H6zm0 6h16v4H6zm0 6h16v4H6z"/><path fill="#FFE8B6" d="M10 7h2v29h-2zm6 0h2v29h-2z"/><path fill="#269" d="M12 30h4v6h-4z"/><circle fill="#A7A9AC" cx="14" cy="9" r="6"/><circle fill="#E6E7E8" cx="14" cy="9" r="4"/><path fill="#A0041E" d="M17 10h-3c-.552 0-1-.448-1-1V4c0-.552.448-1 1-1s1 .448 1 1v4h2c.552 0 1 .448 1 1s-.448 1-1 1z"/>',
  emoji_church: '<path fill="#BCBEC0" d="M20 2h-1V1c0-.552-.447-1-1-1s-1 .448-1 1v1h-1c-.553 0-1 .448-1 1s.447 1 1 1h1v6c0 .552.447 1 1 1s1-.448 1-1V4h1c.553 0 1-.448 1-1s-.447-1-1-1z"/><path fill="#FFD983" d="M18 9l-5.143 4H13v9h10v-9h.143z"/><path fill="#662113" d="M19.999 15c0-1.104-.896-2-1.999-2-1.105 0-2 .896-2 2v7h4l-.001-7z"/><path fill="#FFD983" d="M17.999 18L4 26v9c0 .553.448 1 1 1h26c.553 0 1-.447 1-1v-9l-14.001-8z"/><path fill="#DD2E44" d="M31.998 27c-.168 0-.339-.042-.495-.132l-13.504-7.717-13.504 7.717c-.478.276-1.09.107-1.364-.372s-.107-1.09.372-1.364l14-8c.308-.176.685-.176.992 0l14 8c.48.274.647.885.372 1.364-.184.323-.521.504-.869.504zm-8.999-13c-.219 0-.439-.072-.624-.219l-4.376-3.5-4.374 3.5c-.432.343-1.061.275-1.406-.156-.345-.432-.275-1.061.156-1.406l4.999-4c.365-.292.884-.292 1.25 0l5.001 4c.431.345.501.974.156 1.405-.198.247-.488.376-.782.376z"/><path fill="#662113" d="M12.999 31c0-1.104-.895-2-1.999-2-1.105 0-2 .896-2 2v5h4v-5h-.001zm7-2c0-1.104-.896-2-1.999-2-1.105 0-2 .896-2 2v7h4l-.001-7zm7 2c0-1.104-.896-2-1.999-2-1.105 0-2 .896-2 2v5h4l-.001-5z"/>',
  emoji_museum: '<path fill="#292F33" d="M7 11h22v18H7z"/><path fill="#CCD6DD" d="M8 29c0 1.104-.597 2-1.333 2H5.333C4.597 31 4 30.104 4 29V11c0-1.104.597-2 1.333-2h1.333C7.403 9 8 9.896 8 11v18zm24 0c0 1.104-.597 2-1.333 2h-1.334C28.597 31 28 30.104 28 29V11c0-1.104.597-2 1.333-2h1.334C31.403 9 32 9.896 32 11v18zm-16 0c0 1.104-.597 2-1.333 2h-1.333C12.597 31 12 30.104 12 29V11c0-1.104.597-2 1.333-2h1.333C15.403 9 16 9.896 16 11v18zm8 0c0 1.104-.598 2-1.334 2h-1.332C20.598 31 20 30.104 20 29V11c0-1.104.598-2 1.334-2h1.332C23.402 9 24 9.896 24 11v18z"/><path fill="#9AAAB4" d="M33 30c0 1.104-.896 2-2 2H5c-1.104 0-2-.896-2-2s.896-2 2-2h26c1.104 0 2 .896 2 2z"/><path fill="#CCD6DD" d="M35 32c0 1.104-.896 2-2 2H3c-1.104 0-2-.896-2-2s.896-2 2-2h30c1.104 0 2 .896 2 2z"/><path fill="#E1E8ED" d="M36 33.5c0 .828-.672 1.5-1.5 1.5h-33C.671 35 0 34.328 0 33.5S.671 32 1.5 32h33c.828 0 1.5.672 1.5 1.5z"/><path fill="#9AAAB4" d="M33 10c0-1.104-.956-2-2.133-2H5c-1.179 0-2 .896-2 2 0 .751.386 1.398 1 1.74V13h4v-1h4v1h4v-1h4v1h4v-1h4v1h4v-1.312c.599-.354 1-.975 1-1.688z"/><path fill="#CCD6DD" d="M2 8.444C2 7.413 3.012 7 3.012 7l14.904-7 15.047 7S34 7.231 34 8.45V9H2v-.556z"/><path fill="#9AAAB4" d="M18 2.542S7.681 7.407 6.65 7.844C5.619 8.281 5.964 9 6.651 9h22.646c1.062 0 .812-.812-.031-1.25C28.422 7.312 18 2.542 18 2.542z"/><path fill="#CCD6DD" d="M34 9c0 .552-.447 1-1 1H3c-.552 0-1-.448-1-1s.448-1 1-1l30 .006c.553 0 1 .442 1 .994z"/>',
  emoji_moai: '<path fill="#66757F" d="M8 27s-2 4-2 6 4 3 12 3 12-1 12-3-2-6-2-6H8zM9 6C6 6 6 7 5 16c-.994 8.945 0 10 4 10 2 0 2-20 0-20zm18 0c3 0 3 1 4 10 .994 8.945 0 10-4 10-2 0-2-20 0-20z"/><path fill="#CCD6DD" d="M8 3s1-3 10-3 10 3 10 3 1 6 1 14-1 14-1 14-1 2-10 2-10-2-10-2-1-3-1-14S8 3 8 3z"/><path fill="#66757F" d="M28 8c0-1-3-4-10-4S8 7 8 8c0 .807 4.548 1.612 6.311 1.894C14.999 12.548 15 18 15 18c.805-3.218.315-7.079.093-8.467C15.295 8.942 15.941 8 18 8c3 0 3 2 3 2h.002c-.234 1.657-.566 5.089.162 8 0 0 .002-5.491.697-8.134C23.727 9.562 28 8.782 28 8z"/><path fill="#66757F" d="M14 20c0-1 2-3 4-3s4 2 4 3-1 1-4 1-4 0-4-1zm-2 4s2-2 6-2 6 2 6 2-2-1-6-1-6 1-6 1zm0 2c0-1 2-2 6-2s6 1 6 2-1 1-6 1-6 0-6-1z"/>',
  emoji_library: '<path fill="#553788" d="M15 31c0 2.209-.791 4-3 4H5c-4 0-4-14 0-14h7c2.209 0 3 1.791 3 4v6z"/><path fill="#9266CC" d="M34 33h-1V23h1c.553 0 1-.447 1-1s-.447-1-1-1H10c-4 0-4 14 0 14h24c.553 0 1-.447 1-1s-.447-1-1-1z"/><path fill="#CCD6DD" d="M34.172 33H11c-2 0-2-10 0-10h23.172c1.104 0 1.104 10 0 10z"/><path fill="#99AAB5" d="M11.5 25h23.35c-.135-1.175-.36-2-.678-2H11c-1.651 0-1.938 6.808-.863 9.188C9.745 29.229 10.199 25 11.5 25z"/><path fill="#269" d="M12 8c0 2.209-1.791 4-4 4H4C0 12 0 1 4 1h4c2.209 0 4 1.791 4 4v3z"/><path fill="#55ACEE" d="M31 10h-1V3h1c.553 0 1-.447 1-1s-.447-1-1-1H7C3 1 3 12 7 12h24c.553 0 1-.447 1-1s-.447-1-1-1z"/><path fill="#CCD6DD" d="M31.172 10H8c-2 0-2-7 0-7h23.172c1.104 0 1.104 7 0 7z"/><path fill="#99AAB5" d="M8 5h23.925c-.114-1.125-.364-2-.753-2H8C6.807 3 6.331 5.489 6.562 7.5 6.718 6.142 7.193 5 8 5z"/><path fill="#F4900C" d="M20 17c0 2.209-1.791 4-4 4H6c-4 0-4-9 0-9h10c2.209 0 4 1.791 4 4v1z"/><path fill="#FFAC33" d="M35 19h-1v-5h1c.553 0 1-.447 1-1s-.447-1-1-1H15c-4 0-4 9 0 9h20c.553 0 1-.447 1-1s-.447-1-1-1z"/><path fill="#CCD6DD" d="M35.172 19H16c-2 0-2-5 0-5h19.172c1.104 0 1.104 5 0 5z"/><path fill="#99AAB5" d="M16 16h19.984c-.065-1.062-.334-2-.812-2H16c-1.274 0-1.733 2.027-1.383 3.5.198-.839.657-1.5 1.383-1.5z"/>',
  emoji_hotel: '<path fill="#C1694F" d="M21 15c0 2.209-1.791 4-4 4H4c-2.209 0-4-1.791-4-4v-3c0-2.209 1.791-4 4-4h13c2.209 0 4 1.791 4 4v3z"/><path fill="#C1694F" d="M36 6c0 2.209-1.791 4-4 4H20c-2.209 0-4-1.791-4-4V5c0-2.209 1.791-4 4-4h12c2.209 0 4 1.791 4 4v1z"/><path fill="#FFCC4D" d="M0 12v22c0 1.104.896 2 2 2h31V12H0z"/><path fill="#55ACEE" d="M2 32h12v4H2zm0-6h16v4H2z"/><path fill="#FFE8B6" d="M16 5v31h18c1.104 0 2-.896 2-2V5H16z"/><path fill="#55ACEE" d="M18 20h16v4H18zm0-6h16v4H18zm0-6h16v4H18zm0 18h16v4H18z"/><path fill="#FFE8B6" d="M22 7h2v24h-2zm6 0h2v24h-2z"/><path fill="#3B88C3" d="M22 32h8v4h-8zM10 14v4H6v-4H4v10h2v-4h4v4h2V14z"/><path fill="#FFCC4D" d="M7 25h2v6H7zm7 0h2v6h-2z"/>',
  emoji_store: '<path fill="#AAB8C2" d="M17 34c0 1.104.896 2 2 2h14c1.104 0 2-.896 2-2V18c0-1.104-.896-2-2-2H19c-1.104 0-2 .896-2 2v16z"/><path fill="#292F33" d="M33 16H23v2h12c0-1.104-.896-2-2-2z"/><path fill="#3B88C3" d="M3 30h30v4H3z"/><path fill="#CCD6DD" d="M3 16c-1.104 0-2 .896-2 2v16c0 1.104.896 2 2 2h20V16H3z"/><path fill="#66757F" d="M3 16c-1.104 0-2 .896-2 2h22v-2H3z"/><path fill="#55ACEE" d="M3 20h4v4H3zm14 0h4v4h-4zm-7 0h4v4h-4z"/><path fill="#3B88C3" d="M29 20h4v4h-4zm-6 0h4v4h-4z"/><path fill="#55ACEE" d="M3 30h18v6H3z"/><path fill="#3B88C3" d="M7 30h10v6H7z"/><path fill="#DD2E44" d="M1 26h22v4H1z"/><path fill="#F4ABBA" d="M7 27h10v2H7z"/><path fill="#FFF" d="M9 27h6v2H9z"/><path fill="#A0041E" d="M23 26h12v4H23z"/><path fill="#292F33" d="M5 14h2v2H5zm12 0h2v2h-2z"/><path fill="#DD2E44" d="M21 12c0 1.104-.896 2-2 2H5c-1.104 0-2-.896-2-2V2c0-1.104.896-2 2-2h14c1.104 0 2 .896 2 2v10z"/><path d="M10.561 10.151c.616 0 1.093.28 1.093.925 0 .644-.477.924-1.009.924H5.967c-.617 0-1.093-.28-1.093-.924 0-.294.182-.546.322-.714C6.359 8.975 7.62 7.714 8.685 6.173c.252-.364.49-.798.49-1.303 0-.574-.434-1.079-1.009-1.079-1.611 0-.84 2.269-2.185 2.269-.672 0-1.022-.476-1.022-1.022 0-1.765 1.569-3.18 3.292-3.18 1.723 0 3.109 1.135 3.109 2.914 0 1.947-2.171 3.88-3.362 5.379h2.563zm2.363-.35c-.687 0-.981-.462-.981-.826 0-.309.112-.477.196-.617l3.138-5.687c.308-.56.7-.813 1.429-.813.812 0 1.611.519 1.611 1.793v4.3h.238c.546 0 .98.364.98.925 0 .56-.434.924-.98.924h-.238v1.19c0 .743-.295 1.093-1.009 1.093s-1.008-.35-1.008-1.093V9.8h-3.376zM16.3 4.044h-.028l-1.891 3.908H16.3V4.044z" fill="#FFF"/>',
  emoji_bank: '<path fill="#66757F" d="M3 16h30v18H3z"/><path fill="#CCD6DD" d="M2 34h32c1.104 0 2 .896 2 2H0c0-1.104.896-2 2-2z"/><path fill="#292F33" d="M18 23c-1.657 0-3 1.343-3 3v6h6v-6c0-1.657-1.343-3-3-3z"/><path fill="#CCD6DD" d="M3 21h4v11H3zm6 0h4v11H9zm20 0h4v11h-4zm-6 0h4v11h-4z"/><path fill="#AAB8C2" d="M2 32h32v2H2z"/><path fill="#66757F" d="M36 11L18 0 0 11z"/><path fill="#CCD6DD" d="M18 2.4L2 12v4h32v-4z"/><path fill="#8899A6" d="M3 19h4v2H3zm6 0h4v2H9zm14 0h4v2h-4zm6 0h4v2h-4z"/><path fill="#CCD6DD" d="M1 12h34v5H1z"/><path fill="#AAB8C2" d="M36 12c0 .552-.447 1-1 1H1c-.552 0-1-.448-1-1v-1c0-.552.448-1 1-1h34c.553 0 1 .448 1 1v1zm0 6c0 .552-.447 1-1 1H1c-.552 0-1-.448-1-1v-1c0-.552.448-1 1-1h34c.553 0 1 .448 1 1v1z"/><path fill="#E1E8ED" d="M13 32h10v2H13z"/><path fill="#F5F8FA" d="M11 34h14v2H11z"/>',
  emoji_factory: '<path fill="#BE1931" d="M10.308 9H5.692l-.154 2h4.924zM10 5H6l-.154 2h4.308zm.615 8h-5.23l-.154 2h5.538zM5 18h6l-.077-1H5.077zm15.615-5h-5.23l-.154 2h5.538zM15 18h6l-.077-1h-5.846zm5.308-9h-4.616l-.154 2h4.924zM20 5h-4l-.154 2h4.308zm10.308 4h-4.616l-.154 2h4.924zm-5.231 8L25 18h6l-.077-1zm5.538-4h-5.23l-.154 2h5.538zM30 5h-4l-.154 2h4.308z"/><path fill="#E6E7E8" d="M10.462 11H5.538l-.153 2h5.23zm-.308-4H5.846l-.154 2h4.616zm-4.923 8l-.154 2h5.846l-.154-2zm15.231-4h-4.924l-.153 2h5.23zm-.308-4h-4.308l-.154 2h4.616zm-4.923 8l-.154 2h5.846l-.154-2zm15.231-4h-4.924l-.153 2h5.23zm.307 4h-5.538l-.154 2h5.846zm-.615-8h-4.308l-.154 2h4.616z"/><path fill="#A0041E" d="M35 34c0 1.104-.896 2-2 2H3c-1.104 0-2-.896-2-2V20c0-1.104.896-2 2-2h30c1.104 0 2 .896 2 2v14z"/><path fill="#C1694F" d="M1 20h34v2H1z"/><path fill="#AAB8C2" d="M6 24h4v4H6zm10 0h4v4h-4zm10 0h4v4h-4zM6 30h4v4H6zm10 0h4v4h-4zm10 0h4v4h-4z"/><path fill="#D1D3D4" d="M9 0C7.896 0 7 .896 7 2c0 .457.159.873.417 1.209C7.17 3.392 7 3.67 7 4c0 .552.448 1 1 1s1-.448 1-1c1.104 0 2-.896 2-2s-.896-2-2-2zm10 0c-1.104 0-2 .896-2 2 0 .457.159.873.417 1.209C17.17 3.392 17 3.67 17 4c0 .552.448 1 1 1s1-.448 1-1c1.104 0 2-.896 2-2s-.896-2-2-2zm10 0c-1.104 0-2 .896-2 2 0 .457.159.873.417 1.209C27.17 3.392 27 3.67 27 4c0 .552.447 1 1 1s1-.448 1-1c1.104 0 2-.896 2-2s-.896-2-2-2z"/>',
  emoji_restaurant: '<path fill="#E1E8ED" d="M36 18c0 9.941-8.059 18-18 18S0 27.941 0 18 8.059 0 18 0s18 8.059 18 18z"/><path fill="#CCD6DD" d="M30 18c0 6.628-5.372 12-12 12S6 24.628 6 18 11.372 6 18 6s12 5.372 12 12z"/><path fill="#E1E8ED" d="M29 18c0 6.075-4.925 11-11 11-6.076 0-11-4.925-11-11 0-6.076 4.925-11 11-11s11 4.924 11 11z"/><g fill="#99AAB5"><circle cx="1" cy="1" r="1"/><path d="M0 1h2v7H0z"/><circle cx="5" cy="1" r="1"/><path d="M4 1h2v7H4z"/><circle cx="9" cy="1" r="1"/><path d="M8 1h2v7H8zM3 14h4v20H3z"/><circle cx="5" cy="34" r="2"/><path d="M8 8c0 .552-.448 1-1 1s-1-.448-1-1H4c0 .552-.448 1-1 1s-1-.448-1-1H0c0 3.866 1 7 5 7s5-3.134 5-7H8z"/><circle cx="1" cy="8" r="1"/><circle cx="5" cy="8" r="1"/><circle cx="9" cy="8" r="1"/></g><g fill="#99AAB5"><path d="M30 14h4v20h-4z"/><circle cx="32" cy="34" r="2"/><path d="M32 0c1 0 2 1 2 3v16s-7 2-7-8c0-6 3-11 5-11z"/></g>',
  emoji_burger: '<path fill="#D99E82" d="M18 20.411c-9.371 0-16.967-.225-16.967 6.427C1.033 33.487 8.629 35 18 35c9.371 0 16.967-1.513 16.967-8.162 0-6.651-7.596-6.427-16.967-6.427z"/><path fill="#662113" d="M34.47 20.916S26.251 19.932 18 19.89c-8.251.042-16.47 1.026-16.47 1.026C.717 27.39 7.467 30.057 18 30.057s17.283-2.667 16.47-9.141z"/><path fill="#FFCC4D" d="M33.886 18.328l-31.855.646c-1.1 0-2.021 2.229-.854 2.812 8.708 2.708 15.708 5.448 15.708 5.448.962.532 1.287.534 2.25.003 0 0 9.666-3.868 15.875-5.493.881-.23-.025-3.416-1.124-3.416z"/><path fill="#77B255" d="M34.725 18.412c-1.9-1.751-1.79-.819-3.246-1.23-.553-.156-4.51-5.271-13.529-5.271h-.02c-9.019 0-12.976 5.115-13.529 5.271-1.456.411-1.346-.521-3.246 1.23-.872.804-1.108 1.222-.188 1.43 1.386.313 1.26 1.152 2.253 1.444 1.202.353 1.696-.292 3.634-.028 1.653.225 1.761 2.369 3.429 2.369s1.668-.8 3.335-.8 2.653 2.146 4.321 2.146 2.653-2.146 4.321-2.146c1.668 0 1.668.8 3.335.8 1.668 0 1.776-2.144 3.429-2.369 1.938-.263 2.433.381 3.634.028.993-.292.867-1.13 2.253-1.444.922-.207.687-.626-.186-1.43z"/><path fill="#DD2E44" d="M34.077 16.52c0 2.984-7.198 4.393-16.077 4.393S1.923 19.504 1.923 16.52c0-5.403.966-5.403 16.077-5.403s16.077.001 16.077 5.403z"/><path fill="#D99E82" d="M18 .524C8.629.524 1.033 4.915 1.033 11.566c0 6.125 7.596 6.375 16.967 6.375s16.967-.25 16.967-6.375C34.967 4.914 27.371.524 18 .524z"/><path d="M10.784 3.695c-.498-.319-1.159-.173-1.477.325-.318.498-.173 1.16.325 1.477.498.319 1.76.557 2.079.059.318-.498-.429-1.543-.927-1.861zm9.734-1.035c-.562.182-1.549 1.006-1.366 1.568.183.562 1.464.648 2.026.466s.869-.786.686-1.348c-.182-.561-.786-.869-1.346-.686zm10.909 7.035c-.452-.38-1.585.225-1.966.677-.38.453-.321 1.127.131 1.507.452.38 1.127.321 1.507-.131.381-.453.781-1.673.328-2.053zm-3.643-5c-.498-.318-1.159-.172-1.478.326-.318.498-.172 1.159.326 1.477.498.319 1.76.557 2.078.059.319-.499-.428-1.544-.926-1.862zm-15 7c-.498-.318-1.159-.172-1.478.326-.318.497-.172 1.159.326 1.476.498.319 1.76.558 2.078.059.319-.498-.428-1.543-.926-1.861zm3.046-4.808c-.336.486-.62 1.739-.133 2.075.486.336 1.557-.374 1.893-.86.336-.486.213-1.152-.273-1.488-.485-.336-1.152-.213-1.487.273zm7.954 4.808c-.498-.318-1.159-.172-1.478.326-.318.497-.172 1.16.326 1.476.498.319 1.76.558 2.078.059.319-.498-.428-1.543-.926-1.861zM4.948 7.808c-.394.441-.833 1.648-.392 2.042.439.394 1.591-.174 1.985-.615.395-.44.357-1.116-.083-1.511-.439-.394-1.116-.356-1.51.084z" fill="#FFE8B6"/>',
  emoji_pizza: '<path fill="#F4900C" d="M18 4c7.257 0 13 4 14.699 2 .197-.323.301-.657.301-1 0-2-6.716-5-15-5C9.716 0 3 3 3 5c0 .343.104.677.301 1C5 8 10.743 4 18 4z"/><path fill="#FFCC4D" d="M18 3C11.787 3 7.384 4.81 5.727 5.618c-.477.233-.539.84-.415 1.278S16 34 16 34s.896 2 2 2 2-2 2-2L30.704 6.779s.213-.842-.569-1.229C28.392 4.689 24.047 3 18 3z"/><g fill="#BE1931"><path d="M18 31c0-2.208-1.791-4-4-4-.254 0-.5.029-.741.075L16 34s.071.14.19.342C17.279 33.627 18 32.399 18 31zm-1-11c0-2.209-1.792-4-4-4-1.426 0-2.67.752-3.378 1.876l2.362 5.978c.327.086.663.146 1.016.146 2.208 0 4-1.792 4-4z"/><circle cx="16" cy="8" r="4"/><path d="M25 9c-2.208 0-4 1.791-4 4s1.792 4 4 4c.682 0 1.315-.187 1.877-.488l1.89-4.806C28.227 10.135 26.752 9 25 9zm-6 16c0 1.868 1.288 3.425 3.019 3.864l2.893-7.357C24.342 21.194 23.697 21 23 21c-2.208 0-4 1.792-4 4zm-9-13c0-2.209-1.791-4-4-4-.087 0-.169.02-.255.026.55 1.412 1.575 4.016 2.775 7.057C9.416 14.349 10 13.248 10 12z"/></g>',
  emoji_coffee: '<ellipse fill="#99AAB5" cx="18" cy="26" rx="18" ry="10"/><ellipse fill="#CCD6DD" cx="18" cy="24" rx="18" ry="10"/><path fill="#F5F8FA" d="M18 31C3.042 31 1 16 1 12h34c0 2-1.958 19-17 19z"/><path fill="#CCD6DD" d="M34.385 9.644c2.442-10.123-9.781-7.706-12.204-5.799-1.34-.148-2.736-.234-4.181-.234-9.389 0-17 3.229-17 8.444C1 17.271 8.611 21.5 18 21.5s17-4.229 17-9.444c0-.863-.226-1.664-.615-2.412zm-2.503-2.692c-1.357-.938-3.102-1.694-5.121-2.25 1.875-.576 4.551-.309 5.121 2.25z"/><ellipse fill="#8A4B38" cx="18" cy="13" rx="15" ry="7"/><path fill="#D99E82" d="M20 17c-.256 0-.512-.098-.707-.293-2.337-2.337-2.376-4.885-.125-8.262.739-1.109.9-2.246.478-3.377-.461-1.236-1.438-1.996-1.731-2.077-.553 0-.958-.443-.958-.996 0-.552.491-.995 1.043-.995.997 0 2.395 1.153 3.183 2.625 1.034 1.933.91 4.039-.351 5.929-1.961 2.942-1.531 4.332-.125 5.738.391.391.391 1.023 0 1.414-.195.196-.451.294-.707.294zm-6-2c-.256 0-.512-.098-.707-.293-2.337-2.337-2.376-4.885-.125-8.262.727-1.091.893-2.083.494-2.947-.444-.961-1.431-1.469-1.684-1.499-.552 0-.989-.447-.989-1 0-.552.458-1 1.011-1 .997 0 2.585.974 3.36 2.423.481.899 1.052 2.761-.528 5.131-1.961 2.942-1.531 4.332-.125 5.738.391.391.391 1.023 0 1.414-.195.197-.451.295-.707.295z"/>',
  emoji_beer: '<path fill="#FFAC33" d="M31 5.718h-6v4h4s2 0 2 2v12c0 2-2 2-2 2h-4v4h6c2.206 0 4-1.794 4-4v-16c0-2.206-1.794-4-4-4z"/><path fill="#FFCC4D" d="M27 6H3v26c0 2.209 1.791 4 4 4h16c2.209 0 4-1.791 4-4V6z"/><path fill="#F4900C" d="M8.5 32c-.552 0-1-.447-1-1V15c0-.552.448-1 1-1s1 .448 1 1v16c0 .553-.448 1-1 1zm6.5 0c-.552 0-1-.447-1-1V15c0-.552.448-1 1-1s1 .448 1 1v16c0 .553-.448 1-1 1zm6.5 0c-.553 0-1-.447-1-1V15c0-.552.447-1 1-1s1 .448 1 1v16c0 .553-.447 1-1 1z"/><path fill="#FFAC33" d="M3 5v7.445c.59.344 1.268.555 2 .555 1.674 0 3.104-1.031 3.701-2.491.35.302.801.491 1.299.491.677 0 1.273-.338 1.635-.853C12.345 11.258 13.583 12 15 12c1.301 0 2.445-.631 3.176-1.593C18.54 11.338 19.44 12 20.5 12c.949 0 1.765-.535 2.188-1.314l.147-.361c.497.271 1.059.439 1.665.439.981 0 1.865-.406 2.5-1.056V5H3z"/><path fill="#EEE" d="M24 0H4C2.343 0 1 1.343 1 3v4c0 2.209 1.791 4 4 4 1.674 0 3.104-1.031 3.701-2.491.35.302.801.491 1.299.491.677 0 1.273-.338 1.635-.853C12.345 9.258 13.583 10 15 10c1.301 0 2.445-.631 3.176-1.593C18.54 9.338 19.44 10 20.5 10c.949 0 1.765-.535 2.188-1.314.398.195.839.314 1.312.314 1.657 0 3-1.343 3-3V3c0-1.657-1.343-3-3-3z"/>',
  emoji_wine: '<path fill="#8899A6" d="M19 20.255S29.042 18.042 29.042 4.25c0-1.481-1.167-2.25-3.416-2.25H9.129C8.004 2 5.8 1.738 5.8 4.125c0 13.708 10.2 16.13 10.2 16.13v10.123s-4.584 2.34-5.498 2.883c-.984.562-.33 1.462.063 1.617.656.258 2.253 1.102 6.78 1.102 4.641 0 6.202-.914 6.765-1.102.217-.072 1.347-.932.011-1.723C21.743 31.747 19 30.378 19 30.378V20.255z"/><path fill="#CCD6DD" d="M29 3.442c0 1.621-3.547 2.935-11.623 2.935-8.076 0-11.623-1.314-11.623-2.935C5.754 1.82 9.301.507 17.377.507 25.453.507 29 1.821 29 3.442z"/><path fill="#CCD6DD" d="M7.458 3.583c2.042 9.5 5.458 12.792 8.699 13.835 1.11.358 2.026.428 2.801.123 3.5-1.375 7.542-5.667 8.167-13.583.161-2.037-19.667-.375-19.667-.375z"/><path fill="#A0041E" d="M9 9.5C9 13 12.333 18 17.333 18S26 12.542 26 9.542c-6 0-17-.042-17-.042z"/><ellipse fill="#DD2E44" cx="17.5" cy="9.5" rx="8.5" ry="1.5"/><path fill="#FFF" d="M17.168 6.659c-5.03 0-8.783-1.11-9.801-1.587-.5-.234-.715-.83-.481-1.33.234-.501.831-.716 1.33-.481 1.239.582 9.455 2.894 18.596-.127.523-.174 1.088.112 1.262.636.174.524-.111 1.09-.636 1.264-3.676 1.214-7.209 1.625-10.27 1.625z"/>',
  emoji_cocktail: '<path fill="#8899A6" d="M19 27.255s8-.213 9.651-4.075c1.069-2.501-.609-9.554-.609-13.93 0-1.481-1.167-2.25-3.416-2.25H10.129C9.004 7 6.8 6.738 6.8 9.125c0 4.284-1.765 11.341-.634 13.815C8.042 27.042 16 27.255 16 27.255v3.123s-4.584 2.34-5.498 2.883c-.984.562-.33 1.462.063 1.617.656.258 2.253 1.102 6.78 1.102 4.641 0 6.202-.914 6.765-1.102.217-.072 1.347-.932.011-1.723C21.743 31.747 19 30.378 19 30.378v-3.123z"/><path fill="#CCD6DD" d="M28 8.442c0 1.621-2.547 2.935-10.623 2.935-8.076 0-10.623-1.314-10.623-2.935 0-1.622 2.547-2.935 10.623-2.935C25.453 5.507 28 6.821 28 8.442z"/><path fill="#CCD6DD" d="M8.458 8.583c2.042 9.5-2.417 13.583 2.083 15.167 5.432 1.911 8.542 1.593 13.458 0 4.5-1.458 1.5-6.875 2.125-14.792.162-2.037-17.666-.375-17.666-.375z"/><path fill="#F4900C" d="M9.042 14.583c-.083 1.083-1.09 6.129-.625 7.292.5 1.25 1.75 3.25 8.917 3.25 5.25 0 8.583-1.583 9.125-3.583.471-1.74-.25-5.583-.333-7"/><ellipse fill="#FFCC4D" cx="17.5" cy="14.5" rx="8.5" ry="1.5"/><path fill="#C1694F" d="M24.745 4.901s-5.922 13.911-6.231 14.549c-.377.78.601 1.874 1.47.483.868-1.391 6.741-13.698 6.741-13.698l-1.98-1.334z"/><path fill="#FFF" d="M17.31 11.675c-4.291 0-7.672-1.007-8.943-1.603-.5-.234-.715-.83-.481-1.33.234-.501.83-.716 1.33-.481.074.035 7.707 3.276 16.552-.111.514-.199 1.094.06 1.291.576.198.516-.061 1.094-.576 1.292-3.222 1.234-6.389 1.657-9.173 1.657z"/><path fill="#FFAC33" d="M20.698 14.386l-.661 1.544c.697-.02 1.447-.085 2.084-.173l.476-.97c-.617.011-1.236-.116-1.899-.401z"/><path fill="#CC6F00" d="M18.514 19.45c-.377.78.601 1.874 1.47.483.288-.462 1.129-2.129 2.122-4.147-.589.065-1.355.121-2.077.161-.807 1.884-1.421 3.309-1.515 3.503z"/><path fill="#77B255" d="M34.398 9.624c-1.02-1.582-5.397-7.694-5.585-7.957-.188-.261-.491-.417-.813-.417-1.459 0-4.763-.016-7.233-.028-1.481-.007-2.663-.013-2.975-.013-.648 0-1.18.425-1.324 1.059-.336 1.48 1.528 4.291 7.892 7.343 4.216 2.021 6.661 2.446 7.97 2.446h.001c1.474 0 2.038-.551 2.252-1.013.214-.466.144-.991-.185-1.42z"/><path fill="#5C913B" d="M26.141 10.411c3.136 1.328 5.078 1.645 6.188 1.645h.001c1.474 0 2.038-.551 2.252-1.013.215-.465.146-.99-.184-1.419-.653-1.013-2.681-3.881-4.106-5.884.812 2.577 1.111 6.467-4.151 6.671z"/><circle fill="#3E721D" cx="28.188" cy="1.688" r="1.688"/>',
  emoji_sushi: '<path fill="#EEE" d="M29.462 7.969c-.395-.23-.914-.337-1.633-.337-5.581 0-24.582 7.088-25.388 7.39-.177.066-.332.181-.446.332C.755 16.988 1 23 3 26c2.755 4.133 6.821 5.304 8.778 5.495.032.003.108.007.14.007 2.458 0 18.332-10.761 19.524-13.234 1.371-2.843 1.281-8.4-1.98-10.299z"/><path fill="#CCD6DD" d="M26 10c-4 3-13 9-13 9-.714 2.141-1.923 8.343-.748 12.454 3.29-.745 18.042-10.805 19.19-13.186 1.035-2.145 1.235-5.834-.13-8.332C29.564 8.904 27.693 8.73 26 10z"/><path fill="#A0041E" d="M32.018 6.521c-.227-.213-.541-.309-.846-.257L1.796 11.097c-.493.081-.85.514-.837 1.013.026 1.01.019 1.746.01 2.573-.005.46-.01.948-.01 1.525 0 .297.132.58.361.77 2.033 1.687 8.714 6.157 10.233 6.917.141.07.295.105.447.105.216 0 .432-.07.61-.207 2.556-1.967 16.483-9.93 18.663-10.875.335-.145.565-.463.598-.827.125-1.372.458-4.741.458-4.741.03-.311-.084-.617-.311-.829z"/><path fill="#DD2E44" d="M32.085 6.589c-2.02-2.295-9.627-5.574-10.917-5.63-.081-.004-.159.002-.238.018C10.824 2.991 4.211 8.783 1.721 10.964l-.416.362c-.232.2-.359.496-.346.802.014.306.167.589.416.768.339.243 8.316 5.96 10.257 7.058.154.086.323.129.492.129.24 0 .479-.087.667-.254 3.915-3.499 17.1-10.961 18.899-11.644.307-.117.536-.376.615-.694.079-.319-.003-.656-.22-.902z"/><path fill="#EA596E" d="M9.166 17.417c-.478 0-.9-.343-.984-.83l-.046-.267c-.398-2.308-.849-4.925-1.669-7.425-.173-.524.114-1.089.638-1.262.524-.173 1.09.114 1.262.639.866 2.639 1.33 5.332 1.739 7.708l.046.266c.094.544-.271 1.062-.815 1.155-.057.011-.115.016-.171.016zm6.042-.25c-.529 0-.971-.416-.998-.95-.077-1.54-1.186-7.973-2.19-10.705-.19-.519.075-1.093.593-1.284.522-.191 1.094.075 1.284.593 1.064 2.895 2.217 9.435 2.31 11.295.028.551-.397 1.021-.949 1.048-.016.002-.033.003-.05.003zm5.625-3.792c-.487 0-.913-.355-.988-.852l-.113-.787c-.293-2.061-.839-5.897-1.68-8.42-.175-.524.108-1.09.632-1.265.526-.175 1.09.109 1.265.632.898 2.695 1.461 6.647 1.763 8.771l.112.772c.082.546-.295 1.055-.841 1.137-.05.009-.101.012-.15.012zm5.666-3.417c-.508 0-.942-.385-.994-.901-.186-1.863-.473-3.22-.989-4.684-.184-.521.09-1.092.61-1.275.523-.184 1.092.089 1.276.61.565 1.604.893 3.144 1.093 5.15.055.549-.347 1.039-.896 1.094-.034.005-.067.006-.1.006z"/><path fill="#292F33" d="M32.136 23c-1.714-1.235-4.055-2-6.636-2s-4.922.765-6.636 2H16v5c0 3.859 4.262 7 9.5 7s9.5-3.141 9.5-7v-5h-2.864z"/><ellipse fill="#292F33" cx="25.5" cy="23" rx="9.5" ry="7"/><g fill="#E1E8ED"><path d="M32.583 23c0 2.762-3.171 5-7.083 5s-7.083-2.238-7.083-5 3.171-5 7.083-5 7.083 2.238 7.083 5z"/><path d="M25.5 28.833c-4.365 0-7.917-2.616-7.917-5.833s3.552-5.833 7.917-5.833 7.916 2.617 7.916 5.833-3.551 5.833-7.916 5.833zm0-10c-3.446 0-6.25 1.869-6.25 4.167s2.804 4.167 6.25 4.167 6.25-1.869 6.25-4.167-2.804-4.167-6.25-4.167z"/></g><g fill="#77B255"><path d="M21.209 22.542c0-.422 1.806-.335 4.291-.335s4.209-.546 4.209-.124c0 1.775-1.724 3.552-4.209 3.552s-4.291-1.318-4.291-3.093z"/><path d="M25.5 26.135c-2.776 0-4.791-1.511-4.791-3.593 0-.172.069-.336.195-.461.378-.377 1.197-.393 3.503-.378l1.093.004c1.094 0 2.054-.11 2.756-.191.993-.113 1.443-.165 1.746.104l.168.149.039.313c0 1.949-1.801 4.053-4.709 4.053zm-3.777-3.358c.157 1.38 1.697 2.357 3.777 2.357 2.046 0 3.474-1.343 3.683-2.707-.22.013-.528.049-.812.081-.726.084-1.719.198-2.87.198l-1.099-.004c-1.05-.006-2.219-.011-2.679.075z"/></g><g fill="#F4900C"><path d="M30 22s-2-1-5 0c-2.357.786-4 2.56-4 .785s2.015-3.213 4.5-3.213S30 21 30 22z"/><path d="M21.446 24.05c-.167 0-.322-.039-.468-.127-.478-.288-.478-.928-.478-1.138 0-2.047 2.243-3.713 5-3.713 2.77 0 5 1.602 5 2.928 0 .173-.09.334-.237.426-.146.089-.33.099-.484.022-.033-.017-1.887-.886-4.62.026-.757.252-1.435.61-2.032.927-.682.361-1.225.649-1.681.649zm4.054-3.978c-2.206 0-4 1.217-4 2.713 0 .127.01.208.021.257.232-.045.749-.318 1.138-.524.601-.317 1.349-.714 2.184-.992 1.696-.565 3.097-.529 4.043-.366-.676-.543-1.87-1.088-3.386-1.088z"/></g>',
  emoji_icecream: '<path fill="#FFCC4D" d="M17.182 23H9.818s1.353 6.5 2.351 9.752C13.167 36.006 16.773 36 17.591 36c1.635 0 4.424.006 5.422-3.248C24.01 29.5 26.183 23 26.183 23h-9.001z"/><path fill="#FFAC33" d="M18 28c3.46 0 5.831-.751 7.097-1.725.349-1.06.653-1.977.85-2.569-.15-.25-.373-.487-.67-.706H10.723c-.341.252-.585.526-.732.817.109.508.262 1.214.447 2.037C11.527 27.024 14.055 28 18 28z"/><path fill="#FFCC4D" d="M9 20v3c0 1.657 4.03 3 9 3s9-1.343 9-3v-3H9z"/><path fill="#F4900C" d="M26.183 20.5c0 1.381-3.664 2.5-8.183 2.5s-8.182-1.119-8.182-2.5S13.481 18 18 18s8.183 1.119 8.183 2.5z"/><path fill="#FFE8B6" d="M26.902 13.908c.218-.939.159-1.941-.258-2.942-.404-.969-1.106-1.726-1.956-2.239.19-.709.154-1.469-.179-2.228-.501-1.145-1.589-1.903-2.814-2.113.152-.341.214-.76.039-1.288-.595-1.782-2.97-.584-4.751-2.959-1.476.885-1.777 2.208-1.707 3.315-1.352.241-2.132.532-2.132.532v.001c-.808.327-1.379 1.119-1.379 2.044 0 .49.165.939.436 1.305l-.48.179.001.002c-1.384.517-2.36 1.767-2.36 3.229 0 .622.191 1.197.5 1.702C8.176 13.198 7 14.838 7 16.754c0 2.495 1.989 4.518 4.508 4.712 2.663.826 7.99.6 12.076-.091 2.371-.4 4.791-1.82 4.791-4.225 0-1.295-.576-2.445-1.473-3.242z"/><path d="M14.75 18.212c-2.24.634-5.602.796-7.39.314.725 1.744 2.478 2.977 4.535 2.977 6.145 0 12.417-4.183 12.417-4.183 1.969-1.226 2.972-3.16 2.649-5.188-2.042 2.888-9.869 5.417-12.211 6.08zm-1.615-3.981c4.739 0 9.575-3.069 9.575-3.069 1.583-.937 2.372-2.438 2.02-3.994-6.026 3.918-11.564 5.07-14.918 5.198.633 1.104 1.876 1.865 3.323 1.865zm-1.302-7.676c.236.964 1.1 1.681 2.136 1.681.655 0 1.312-.111 1.936-.277.384-.116.764-.24 1.143-.375 1.456-.565 2.517-1.291 2.517-1.291 1.056-.677 2.143-1.873 2.143-1.873s.369-.831-.25-1.319c-1.745 1.748-7.313 3.478-9.625 3.454z" fill="#FFD983"/>',
  emoji_tree: '<path fill="#662113" d="M22 33c0 2.209-1.791 3-4 3s-4-.791-4-3l1-9c0-2.209.791-2 3-2s3-.209 3 2l1 9z"/><path fill="#5C913B" d="M31.406 27.297C24.443 21.332 21.623 12.791 18 12.791c-3.623 0-6.443 8.541-13.405 14.506-2.926 2.507-1.532 3.957 2.479 3.667 3.576-.258 6.919-1.069 10.926-1.069s7.352.812 10.926 1.069c4.012.29 5.405-1.16 2.48-3.667z"/><path fill="#3E721D" d="M29.145 24.934C23.794 20.027 20.787 13 18 13c-2.785 0-5.793 7.027-11.144 11.934-4.252 3.898 5.572 4.773 11.144 0 5.569 4.773 15.396 3.898 11.145 0z"/><path fill="#5C913B" d="M29.145 20.959C23.794 16.375 20.787 9.811 18 9.811c-2.785 0-5.793 6.564-11.144 11.148-4.252 3.642 5.572 4.459 11.144 0 5.569 4.459 15.396 3.642 11.145 0z"/><path fill="#3E721D" d="M26.7 17.703C22.523 14.125 20.176 9 18 9c-2.174 0-4.523 5.125-8.7 8.703-3.319 2.844 4.35 3.482 8.7 0 4.349 3.482 12.02 2.844 8.7 0z"/><path fill="#5C913B" d="M26.7 14.726c-4.177-3.579-6.524-8.703-8.7-8.703-2.174 0-4.523 5.125-8.7 8.703-3.319 2.844 4.35 3.481 8.7 0 4.349 3.481 12.02 2.843 8.7 0z"/><path fill="#3E721D" d="M25.021 12.081C21.65 9.193 19.756 5.057 18 5.057c-1.755 0-3.65 4.136-7.021 7.024-2.679 2.295 3.511 2.809 7.021 0 3.51 2.81 9.701 2.295 7.021 0z"/><path fill="#5C913B" d="M25.021 9.839C21.65 6.951 19.756 2.815 18 2.815c-1.755 0-3.65 4.136-7.021 7.024-2.679 2.295 3.511 2.809 7.021 0 3.51 2.81 9.701 2.295 7.021 0z"/><path fill="#3E721D" d="M23.343 6.54C20.778 4.342 19.336 1.195 18 1.195c-1.335 0-2.778 3.148-5.343 5.345-2.038 1.747 2.671 2.138 5.343 0 2.671 2.138 7.382 1.746 5.343 0z"/><path fill="#5C913B" d="M23.343 5.345C20.778 3.148 19.336 0 18 0c-1.335 0-2.778 3.148-5.343 5.345-2.038 1.747 2.671 2.138 5.343 0 2.671 2.138 7.382 1.746 5.343 0z"/>',
  emoji_mountain: '<path fill="#292F33" d="M19.083 35.5L12.25 12.292s-1.42.761-2.604 1.637c-.313.231-1.977 2.79-2.312 3.04-1.762 1.315-3.552 2.841-3.792 3.167C3.083 20.76 0 36 0 36l19.083-.5z"/><path fill="#4B545D" d="M32 35l-5.5-19.75L18 4.542l-5.373 4.193-.971 1.172C11.25 10.688 10 15.25 10 15.25L8.75 20 3.252 30.054.917 34.791 32 35z"/><path fill="#FFF" d="M3.252 30.054s7.873-10.783 7.894-11.388C11.167 18.062 10 15.25 10 15.25L8.75 20 3.252 30.054z"/><path fill="#292F33" d="M12 34h2l2-15.75 1.234-1.797 3.578-5.234.094-1.469-3.287 4.454L15 17.752l-2.388 7.362L12 27l-1.791 3.134L8 34zm12.059-17.616l-1.965 5.897L21 26l2.792 7.625 3.552-.062S23 26.625 23 26c0-.12.625-2.687.625-2.687l1.094-4.531L25 17.25l-.941-.866z"/><path fill="#F1F1F1" d="M24.059 16.384l-1.778-.665-1.531.875-1.328-1.063-2.188.922 3.578-5.234zm2.871 7.379l-1.711-1.388-1.594.938 1.094-4.532 1.437 2.282z"/><path fill="#FFF" d="M22.094 22.281L21 26l-.25-2.417zM12 27l-1.791 3.134.353-2.431s.682-.578.938-.911c.255-.333 1.112-1.678 1.112-1.678L12 27zm3.208-11l2.411-1.796L15 17.752z"/><path fill="#292F33" d="M36 36s-.384-3.845-.854-7.083c-.369-2.543-2.757-6.303-4.099-7.115l-1.234-3.536-2.023-5.102-2.258-2.289-1.844-1.626-.505-.621L18 4.542l2.289 5.007.524 1.67 3.246 5.165.66 2.397 1.438 2.281.774 2.701L28 27.5 26 34l10 2z"/><path fill="#5C903F" d="M33.708 32.438c-1.345 0-4.958.562-5.458.562-2 0-4.25-1.75-5.25-1.75S19.406 33 17.406 33c-1.688 0-2.406-.812-4.719-.812-.748 0-4.096.871-4.812.781C6.052 32.741 5.115 32 4.656 32 2 32 0 36 0 36h36s-.875-3.562-2.292-3.562z"/><path fill="#F1F1F1" d="M12.627 8.735l2.123-.485.656 1.844 2.125-.875 2.758.33L18 2.25z"/><path fill="#A8B6C0" d="M23.183 8.628l-1.443-.243-1.451 1.164L18 2.25zM27.953 13l1.859 5.266-1.729-2.828-1.614-1.625-.938-2.938zm7.193 15.917S35 25.032 33.875 23.75 31 21.771 31 21.771l1.438 3.271 1.458 1.417 1.25 2.458z"/>',
  emoji_beach: '<ellipse fill="#3B88C3" cx="18" cy="30.54" rx="18" ry="5.36"/><path fill="#88C9F9" d="M33.813 28.538c0 1.616-2.5 2.587-14.482 2.587-10.925 0-13.612-.971-13.612-2.587s5.683-2.926 13.612-2.926 14.482 1.31 14.482 2.926z"/><path fill="#F4900C" d="M7 28.25c0-1 1-5 11-5 12 0 15 4 15 5s0 2-14 2c-12 0-12-1-12-2z"/><path fill="#66757F" d="M20.62 27.667c-.15.692-.835 1.133-1.527.982-.693-.15-1.133-.834-.983-1.527l5.083-25.985c.15-.693.834-1.132 1.527-.982.691.15 1.133.834.981 1.527L20.62 27.667z"/><path fill="#DD2E44" d="M24.358 1.827C16.736.173 9.501 3.7 8.198 9.705c0 0-.363 1.672.474 1.854.836.182 2.872-1.128 2.872-1.128l20.908 4.538s1.309 2.036 2.146 2.218c.837.182 1.199-1.491 1.199-1.491C37.101 9.69 31.979 3.481 24.358 1.827z"/><path fill="#FFE8B6" d="M24.358 1.827C18.584.574 12.847 4.426 11.544 10.43c0 0-.363 1.673 1.31 2.036 1.673.364 4.545-.765 4.545-.765l9.199 1.997s2.146 2.217 3.819 2.581c1.673.362 2.035-1.311 2.035-1.311 1.303-6.004-2.321-11.888-8.094-13.141z"/><path fill="#DD2E44" d="M24.358 1.827c-3.003-.651-5.657 3.87-6.96 9.874 0 0 2.146 2.218 3.818 2.58l.837.183c1.673.362 4.544-.766 4.544-.766 1.304-6.004.764-11.219-2.239-11.871z"/><path fill="#FFAC33" d="M15.844 27.948c.469-.427 1.75-.326 2.5-.602s1.219-.627 1.844-.376.812.627 1.406.678 1.031.402.781.678-2.219.376-3.531.376-3.579-.226-3-.754z"/>',
  emoji_camping: '<path fill="#F4900C" d="M16.812 33c-.588 0-1.112-.37-1.31-.924L8.549 12.608c-.152-.426-.087-.872.173-1.242.261-.369.685-.563 1.137-.563h16.313c.557 0 1.059.305 1.279.817l8.343 19.455c.184.43.14.917-.116 1.307-.259.39-.696.618-1.163.618H16.812z"/><path fill="#FFCC4D" d="M1.515 33c-.467 0-.904-.236-1.162-.625-.256-.391-.3-.885-.116-1.315l8.348-19.479c.218-.51.722-.843 1.278-.843.557 0 1.061.333 1.279.843L19.49 31.06c.184.431.139.924-.117 1.315-.256.389-.693.625-1.161.625H1.515z"/><path fill="#292F33" d="M9.859 14.182L7.077 33h5.563z"/><path fill="#FFAC33" d="M15.46 31.456L16.081 33H12.64zm-11.203 0L3.636 33h3.441z"/><path fill="#FFE8B6" d="M12.64 33s2.529-.645 3.766-1.786L9.859 14.182 12.64 33zm-5.563 0s-2.529-.645-3.766-1.786l6.546-17.031L7.077 33z"/>',
  emoji_water: '<path fill="#269" d="M33.398 23.678c-7.562 4.875-20.062-.438-18.375-8.062 1.479-6.684 9.419-4.763 11.225-3.861 1.806.902.713-3.889-3.475-5.327C17.1 4.48 10.156 4.893 7.961 14.678c-1.5 6.687 1.438 16.062 12.719 16.187 11.281.125 12.718-7.187 12.718-7.187z"/><path fill="#55ACEE" d="M35.988 25.193c0-2.146-2.754-2.334-4-1.119-2.994 2.919-7.402 4.012-13.298 2.861-10.25-2-10.341-14.014-3.333-17.441 3.791-1.854 8.289.341 9.999 1.655 1.488 1.143 4.334 2.66 4.185.752C29.223 7.839 21.262-.86 10.595 4.64-.071 10.14 0 22.553 0 24.803v7.25C0 34.262 1.814 36 4.023 36h28C34.232 36 36 34.262 36 32.053c0 0-.004-6.854-.012-6.86z"/>',
  emoji_rain: '<path fill="#E1E8ED" d="M28 4c-.825 0-1.62.125-2.369.357C24.744 1.822 22.338 0 19.5 0c-3.044 0-5.592 2.096-6.299 4.921C12.447 4.351 11.519 4 10.5 4 8.015 4 6 6.015 6 8.5c0 .604.123 1.178.339 1.704C5.91 10.085 5.467 10 5 10c-2.762 0-5 2.238-5 5s2.238 5 5 5h23c4.418 0 8-3.581 8-8 0-4.418-3.582-8-8-8z"/><path fill="#5DADEC" d="M11.999 24.961l-.113-3.421-2.87 1.708c-.638.345-1.062 1.024-1.036 1.799.037 1.103.966 1.976 2.076 1.953 1.109-.023 1.98-.937 1.943-2.039zm-1.979 7.46L9.907 29l-2.87 1.708c-.638.345-1.062 1.024-1.036 1.799.037 1.103.966 1.976 2.076 1.953 1.11-.023 1.98-.937 1.943-2.039zm-5-4.46l-.113-3.421-2.87 1.708c-.638.345-1.062 1.024-1.036 1.799.037 1.102.966 1.975 2.076 1.953 1.11-.023 1.98-.937 1.943-2.039zm18-3l-.113-3.421-2.869 1.708c-.639.345-1.062 1.024-1.036 1.799.037 1.103.966 1.976 2.076 1.953 1.109-.023 1.979-.937 1.942-2.039zm-6.021 4l-.113-3.421-2.869 1.708c-.639.345-1.062 1.024-1.036 1.799.037 1.103.966 1.976 2.076 1.953 1.109-.023 1.979-.937 1.942-2.039zm5.021 4.46L21.906 30l-2.869 1.708c-.639.345-1.062 1.024-1.036 1.799.037 1.103.966 1.976 2.076 1.953 1.11-.023 1.98-.937 1.943-2.039zm6.979-5.46l-.113-3.421-2.869 1.708c-.639.345-1.062 1.024-1.036 1.799.037 1.103.966 1.976 2.076 1.953 1.109-.023 1.979-.937 1.942-2.039z"/>',
  emoji_flower: '<path fill="#F4ABBA" d="M31.298 20.807c4.197-1.363 5.027-3.182 4.191-6.416-.952.308-2.105-.001-2.272-.518-.168-.513.581-1.443 1.533-1.753-1.223-3.107-2.964-4.089-7.161-2.727-1.606.522-3.238 1.492-4.655 2.635C23.582 10.327 24 8.475 24 6.786c0-4.412-1.473-5.765-4.807-5.968 0 1-.652 2-1.193 2s-1.194-1-1.194-2C13.472 1.021 12 2.374 12 6.786c0 1.689.417 3.541 1.066 5.241-1.416-1.142-3.049-2.111-4.655-2.633-4.197-1.364-5.938-.381-7.162 2.727.951.31 1.701 1.238 1.534 1.753-.167.515-1.32.826-2.271.518-.837 3.233-.005 5.052 4.19 6.415 1.606.521 3.497.697 5.314.605-1.524.994-2.95 2.247-3.943 3.613-2.594 3.57-2.197 5.53.381 7.654.588-.809 1.703-1.235 2.142-.917.438.317.378 1.511-.21 2.32 2.816 1.795 4.803 1.565 7.396-2.003.993-1.366 1.743-3.111 2.218-4.867.475 1.757 1.226 3.501 2.218 4.867 2.594 3.57 4.58 3.798 7.397 2.003-.587-.81-.649-2.002-.21-2.321.437-.317 1.553.107 2.142.917 2.577-2.123 2.973-4.083.381-7.653-.993-1.366-2.42-2.619-3.943-3.613 1.816.092 3.706-.084 5.313-.605zM18 20.337c-.162-.292-.353-.538-.588-.709-.234-.171-.528-.276-.856-.341.228-.244.403-.502.493-.778.09-.275.1-.587.059-.919.302.141.602.228.892.228s.59-.087.894-.229c-.041.332-.031.644.059.919.09.276.265.534.492.778-.327.065-.621.17-.855.341-.236.172-.428.418-.59.71z"/><g fill="#FFF"><path d="M16.795 18.685c-.12.54-.653.88-1.193.76l-5.858-1.302c-.539-.12-.879-.653-.759-1.193.12-.539.654-.879 1.193-.759l5.857 1.302c.54.12.88.653.76 1.192zm.976.218c.12-.54.654-.88 1.193-.76l5.857 1.302c.54.12.879.653.76 1.193-.12.538-.654.879-1.193.759l-5.857-1.302c-.54-.118-.88-.654-.76-1.192z"/><path d="M17.771 18.903c-.466.296-1.083.159-1.38-.308l-3.221-5.061c-.296-.466-.16-1.084.307-1.38.466-.297 1.084-.159 1.38.307l3.222 5.062c.295.466.158 1.083-.308 1.38zm.797 1.252c.466-.296 1.084-.159 1.38.307l3.223 5.062c.296.467.159 1.083-.308 1.381-.466.296-1.084.159-1.381-.307l-3.221-5.062c-.296-.466-.157-1.084.307-1.381z"/><path d="M17.988 17.927c-.539-.12-.879-.654-.759-1.193l1.302-5.857c.119-.539.652-.879 1.192-.759.54.12.879.654.759 1.193l-1.301 5.857c-.119.538-.654.879-1.193.759zm-.217.976c.539.119.879.653.759 1.192l-1.3 5.857c-.121.54-.654.88-1.194.76-.538-.12-.878-.654-.76-1.193l1.303-5.857c.119-.539.653-.879 1.192-.759z"/><path d="M17.771 18.902c-.297-.466-.159-1.083.307-1.38l5.062-3.221c.466-.296 1.084-.16 1.38.307.297.466.159 1.083-.307 1.38l-5.062 3.221c-.466.297-1.084.16-1.38-.307z"/><path d="M17.771 18.902c.296.467.159 1.084-.307 1.381l-5.062 3.222c-.466.296-1.083.16-1.381-.308-.296-.465-.159-1.083.307-1.38l5.062-3.222c.467-.296 1.085-.158 1.381.307z"/></g><path d="M22.012 25.566c.932-.592 2.168-.317 2.762.614.593.932.318 2.168-.614 2.762-.932.593-2.168.318-2.762-.614-.592-.932-.318-2.168.614-2.762zM14.55 13.841c-.932.593-2.168.319-2.761-.613-.593-.932-.318-2.168.614-2.761.932-.593 2.168-.318 2.761.613.593.932.318 2.168-.614 2.761zm1.92 10.918c1.078.241 1.758 1.31 1.52 2.388-.24 1.078-1.308 1.758-2.387 1.519-1.079-.24-1.758-1.309-1.519-2.387.239-1.079 1.308-1.758 2.386-1.52zm3.037-13.665c-1.078-.239-1.758-1.308-1.518-2.386.239-1.078 1.308-1.758 2.386-1.519 1.078.24 1.759 1.308 1.519 2.386-.241 1.079-1.309 1.758-2.387 1.519zm-6.013 10.53c.592.933.317 2.169-.614 2.763-.932.593-2.168.318-2.762-.615-.593-.931-.318-2.167.613-2.761.933-.592 2.169-.318 2.763.613zm9.339-5.943c-.593-.932-.317-2.168.614-2.761.932-.593 2.168-.318 2.761.614s.317 2.168-.613 2.761c-.933.593-2.169.318-2.762-.614zm.795 4.524c.24-1.079 1.309-1.759 2.387-1.52 1.078.24 1.758 1.309 1.519 2.387-.24 1.078-1.309 1.758-2.387 1.518-1.079-.238-1.758-1.307-1.519-2.385zm-12.69-2.821c-.24 1.079-1.308 1.758-2.386 1.519-1.078-.24-1.758-1.309-1.519-2.387.239-1.078 1.308-1.758 2.386-1.519 1.079.241 1.758 1.309 1.519 2.387z" fill="#EA596E"/><circle fill="#FFCC4D" cx="18" cy="18.818" r="4"/>',
  emoji_sun: '<path fill="#FFAC33" d="M16 2s0-2 2-2 2 2 2 2v2s0 2-2 2-2-2-2-2V2zm18 14s2 0 2 2-2 2-2 2h-2s-2 0-2-2 2-2 2-2h2zM4 16s2 0 2 2-2 2-2 2H2s-2 0-2-2 2-2 2-2h2zm5.121-8.707s1.414 1.414 0 2.828-2.828 0-2.828 0L4.878 8.708s-1.414-1.414 0-2.829c1.415-1.414 2.829 0 2.829 0l1.414 1.414zm21 21s1.414 1.414 0 2.828-2.828 0-2.828 0l-1.414-1.414s-1.414-1.414 0-2.828 2.828 0 2.828 0l1.414 1.414zm-.413-18.172s-1.414 1.414-2.828 0 0-2.828 0-2.828l1.414-1.414s1.414-1.414 2.828 0 0 2.828 0 2.828l-1.414 1.414zm-21 21s-1.414 1.414-2.828 0 0-2.828 0-2.828l1.414-1.414s1.414-1.414 2.828 0 0 2.828 0 2.828l-1.414 1.414zM16 32s0-2 2-2 2 2 2 2v2s0 2-2 2-2-2-2-2v-2z"/><circle fill="#FFAC33" cx="18" cy="18" r="10"/>',
  emoji_moon: '<path fill="#FFD983" d="M30.312.776C32 19 20 32 .776 30.312c8.199 7.717 21.091 7.588 29.107-.429C37.9 21.867 38.03 8.975 30.312.776z"/><path d="M30.705 15.915c-.453.454-.453 1.189 0 1.644.454.453 1.189.453 1.643 0 .454-.455.455-1.19 0-1.644-.453-.454-1.189-.454-1.643 0zm-16.022 14.38c-.682.681-.682 1.783 0 2.465.68.682 1.784.682 2.464 0 .681-.682.681-1.784 0-2.465-.68-.682-1.784-.682-2.464 0zm13.968-2.147c-1.135 1.135-2.974 1.135-4.108 0-1.135-1.135-1.135-2.975 0-4.107 1.135-1.136 2.974-1.136 4.108 0 1.135 1.133 1.135 2.973 0 4.107z" fill="#FFCC4D"/>',
  emoji_star: '<path fill="#FFAC33" d="M27.287 34.627c-.404 0-.806-.124-1.152-.371L18 28.422l-8.135 5.834c-.693.496-1.623.496-2.312-.008-.689-.499-.979-1.385-.721-2.194l3.034-9.792-8.062-5.681c-.685-.505-.97-1.393-.708-2.203.264-.808 1.016-1.357 1.866-1.363L12.947 13l3.179-9.549c.268-.809 1.023-1.353 1.874-1.353.851 0 1.606.545 1.875 1.353L23 13l10.036.015c.853.006 1.606.556 1.867 1.363.263.81-.022 1.698-.708 2.203l-8.062 5.681 3.034 9.792c.26.809-.033 1.695-.72 2.194-.347.254-.753.379-1.16.379z"/>',
  emoji_fire: '<path fill="#F4900C" d="M35 19c0-2.062-.367-4.039-1.04-5.868-.46 5.389-3.333 8.157-6.335 6.868-2.812-1.208-.917-5.917-.777-8.164.236-3.809-.012-8.169-6.931-11.794 2.875 5.5.333 8.917-2.333 9.125-2.958.231-5.667-2.542-4.667-7.042-3.238 2.386-3.332 6.402-2.333 9 1.042 2.708-.042 4.958-2.583 5.208-2.84.28-4.418-3.041-2.963-8.333C2.52 10.965 1 14.805 1 19c0 9.389 7.611 17 17 17s17-7.611 17-17z"/><path fill="#FFCC4D" d="M28.394 23.999c.148 3.084-2.561 4.293-4.019 3.709-2.106-.843-1.541-2.291-2.083-5.291s-2.625-5.083-5.708-6c2.25 6.333-1.247 8.667-3.08 9.084-1.872.426-3.753-.001-3.968-4.007C7.352 23.668 6 26.676 6 30c0 .368.023.73.055 1.09C9.125 34.124 13.342 36 18 36s8.875-1.876 11.945-4.91c.032-.36.055-.722.055-1.09 0-2.187-.584-4.236-1.606-6.001z"/>',
  emoji_collision: '<path fill="#BB1A34" d="M22 0l-4 8.028-5-5.018v7.024L3 8.028l8 8.028-11 6.02h12L6 34.118l12-8.028 11 10.035-3-14.049h10l-8-6.021 8-9.031-12 3.01L22 0z"/><path fill="#FCAB40" d="M22.914 12.924l1.86-.467L30 11.146l-3.381 3.816-1.319 1.49 1.59 1.195 2.925 2.202h-5.918l.473 2.218 1.551 7.26-5.845-5.332-1.056-.964-1.188.795-5.24 3.506 2.406-4.828 1.322-2.655H9.564l3.759-2.059 2.145-1.172-1.727-1.735-3.044-3.053 3.221.646 2.186.439V8.686l1.45 1.455 1.794 1.799 1.133-2.276 1.273-2.556"/><path fill="#F5F8FA" d="M21.512 14.301l.767-.193 2.158-.541-1.396 1.576-.545.615.656.493 1.208.909h-2.443l.195.916.641 2.997-2.413-2.201-.437-.398-.49.328-2.163 1.448.993-1.994.546-1.096H16l1.553-.85.885-.484-.713-.716-1.257-1.261 1.329.267.903.181v-1.745l.599.6.74.743.468-.939.525-1.056"/>',
  emoji_heart: '<path fill="#DD2E44" d="M35.885 11.833c0-5.45-4.418-9.868-9.867-9.868-3.308 0-6.227 1.633-8.018 4.129-1.791-2.496-4.71-4.129-8.017-4.129-5.45 0-9.868 4.417-9.868 9.868 0 .772.098 1.52.266 2.241C1.751 22.587 11.216 31.568 18 34.034c6.783-2.466 16.249-11.447 17.617-19.959.17-.721.268-1.469.268-2.242z"/>',
  emoji_diamond: '<path fill="#BDDDF4" d="M13 3H7l-7 9h10z"/><path fill="#5DADEC" d="M36 12l-7-9h-6l3 9z"/><path fill="#4289C1" d="M26 12h10L18 33z"/><path fill="#8CCAF7" d="M10 12H0l18 21zm3-9l-3 9h16l-3-9z"/><path fill="#5DADEC" d="M18 33l-8-21h16z"/>',
  emoji_car: '<path fill="#DD2E44" d="M13 32h20s3 0 3-4c0-2 0-6-1-7s-8-7-11-7h-6c-3 0-10 7-10 7l-4 1s-3 1-3 3v3s-1 .338-1 1.957C0 32 2 32 2 32h11z"/><path fill="#BBDDF5" d="M20 16h-2c-2 0-8 6-8 6s4.997-.263 10-.519V16zm10 3c-1-1-5-3-7-3h-1v5.379c4.011-.204 7.582-.379 8-.379 1 0 1-1 0-2z"/><circle fill="#292F33" cx="10" cy="31" r="4"/><circle fill="#CCD6DD" cx="10" cy="31" r="2"/><circle fill="#292F33" cx="27" cy="31" r="4"/><circle fill="#CCD6DD" cx="27" cy="31" r="2"/>',
  emoji_bus: '<path fill="#808285" d="M0 21v7c0 1.657 1.343 3 3 3h30c1.657 0 3-1.343 3-3v-7H0z"/><path fill="#CCD6DD" d="M36 22v-9c0-1.657-3.343-3-5-3H11c-8 0-11 2.343-11 4v8h36z"/><path fill="#939598" d="M0 22h36v3H0z"/><path fill="#BCBEC0" d="M7 25c-3.063 0-5.586 2.298-5.95 5.263.526.453 1.202.737 1.95.737h10c0-3.313-2.686-6-6-6zm27.95 5.263C34.586 27.298 32.063 25 29 25c-3.313 0-6 2.687-6 6h10c.749 0 1.425-.284 1.95-.737z"/><circle cx="7" cy="31" r="4"/><circle fill="#99AAB5" cx="7" cy="31" r="2"/><circle cx="29" cy="31" r="4"/><circle fill="#99AAB5" cx="29" cy="31" r="2"/><path fill="#F4900C" d="M0 25h1v2H0zm35-2h1v2h-1z"/><path fill="#58595B" d="M1 13h35v10H1z"/><path fill="#292F33" d="M2 13H.342C.11 13.344 0 13.685 0 14v11h2c1.104 0 2-.896 2-2v-8c0-1.104-.896-2-2-2z"/><path fill="#55ACEE" d="M31 20c0 .553-.447 1-1 1H7c-.552 0-1-.447-1-1v-4c0-.552.448-1 1-1h23c.553 0 1 .448 1 1v4z"/><path fill="#FFAC33" d="M35 19h1v2h-1z"/><path fill="#55ACEE" d="M1 15H0v8h1c.552 0 1-.447 1-1v-6c0-.552-.448-1-1-1z"/>',
  emoji_train: '<path fill="#939598" d="M0 34h36v2H0z"/><path fill="#231F20" d="M6 27h29v5H6z"/><circle fill="#58595B" cx="6.999" cy="32" r="3"/><circle fill="#58595B" cx="12.999" cy="32" r="3"/><circle fill="#A0041E" cx="6.999" cy="32" r="1.5"/><circle fill="#A0041E" cx="12.999" cy="32" r="1.5"/><path fill="#DD2E44" d="M5 33H1c-1 0-1.5-.5 0-2l4-4c1-1 2-2.001 2 0v4c0 2-.001 2-2 2z"/><path fill="#231F20" d="M8 20c0 3.313-1.343 6-3 6s-3-2.687-3-6c0-3.314 1.343-6 3-6s3 2.686 3 6z"/><path fill="#6D6E71" d="M11 15H7L5 7h8z"/><path fill="#414042" d="M26 25c0 1.104-.896 2-2 2H6c-1.104 0-2-.896-2-2V15c0-1.104.896-2 2-2h18c1.104 0 2 .896 2 2v10z"/><path fill="#C1694F" d="M13 26c0 .553-.448 1-1 1s-1-.447-1-1V13c0-.552.448-1 1-1s1 .448 1 1v13zm6 0c0 .553-.447 1-1 1-.553 0-1-.447-1-1V13c0-.552.447-1 1-1 .553 0 1 .448 1 1v13z"/><path fill="#808285" d="M36 26c0 .553-.447 1-1 1H7c-.552 0-1-.447-1-1 0-.553.448-1 1-1h28c.553 0 1 .447 1 1z"/><circle fill="#58595B" cx="29.999" cy="31" r="4"/><circle fill="#58595B" cx="21.999" cy="31" r="4"/><circle fill="#A0041E" cx="29.999" cy="31" r="2"/><circle fill="#A0041E" cx="21.999" cy="31" r="2"/><path fill="#414042" d="M12 3H6c-.552 0-1 .448-1 1v3h8V4c0-.552-.448-1-1-1z"/><path fill="#BE1931" d="M23 7h12v18H23z"/><path fill="#A0041E" d="M36 6c0 .552-.447 1-1 1H23c-.553 0-1-.448-1-1s.447-1 1-1h12c.553 0 1 .448 1 1z"/><path fill="#EA596E" d="M25 18h8v5h-8z"/><path fill="#F4900C" d="M30 32h-8c-.127 0-.253-.024-.371-.071L16.807 30H10c-.552 0-1-.447-1-1s.448-1 1-1h7c.128 0 .253.024.372.071L22.192 30H30c.553 0 1 .447 1 1s-.447 1-1 1z"/><path fill="#55ACEE" d="M33 10c0-.552-.447-1-1-1h-6c-.553 0-1 .448-1 1v5c0 .552.447 1 1 1h6c.553 0 1-.448 1-1v-5z"/>',
  emoji_plane: '<path fill="#66757F" d="M30 23.828c-.391.392-1.023.392-1.414 0l-1.414-1.414c-.392-.391-.392-1.024 0-1.414L30 18.172c.391-.391 1.023-.391 1.414 0l1.414 1.414c.392.391.392 1.024 0 1.414L30 23.828zm-15-15c-.391.392-1.023.392-1.414 0l-1.414-1.414c-.392-.391-.392-1.023 0-1.414L15 3.172c.391-.391 1.023-.391 1.414 0l1.414 1.414c.392.391.392 1.023 0 1.414L15 8.828z"/><path fill="#55ACEE" d="M2 22c2 0 11 1 11 1s1 9 1 11-2 2-3 1-4-6-4-6-5-3-6-4-1-3 1-3zM4 6.039C7 6 29 7 29 7s.924 22 .962 25c.038 3-2.763 4.002-3.862.001S21 15 21 15 7.045 10.583 3.995 9.898C0 9 .999 6.077 4 6.039z"/><path fill="#CCD6DD" d="M27 3c2-2 7-3 8-2s0 6-2 8-19 18-19 18-6.5 4.5-8 3 3-8 3-8S25 5 27 3z"/><path fill="#66757F" d="M14 22s.5.5-4 5-5 4-5 4-.5-.5 4-5 5-4 5-4zM29 4c1.657 0 3 1.343 3 3h.805c.114-.315.195-.645.195-1 0-1.657-1.343-3-3-3-.355 0-.685.081-1 .195V4z"/>',
  emoji_ship: '<path fill="#292F33" d="M16 0h4v5h-4z"/><path fill="#D1D3D4" d="M16 2h4v4h-4z"/><path fill="#A7A9AC" d="M18 2h2v4h-2z"/><path fill="#66757F" d="M18 19H5s1.355 8 4.875 14C13.394 39 18 33 18 33s4.606 6 8.125 0C29.645 27 31 19 31 19H18z"/><path fill="#99AAB5" d="M18 19H5s1.355 8 4.875 14C13.394 39 18 33 18 33V19z"/><path fill="#55ACEE" d="M0 30h36v6H0z"/><path fill="#E6E7E8" d="M30 9h-2.45l-.242-4H8.692l-.241 4H6v6h2.088l-.242 4h20.308l-.242-4H30z"/><path fill="#D1D3D4" d="M10 15h16v4H10z"/><path fill="#6D6E71" d="M8 11h20v2H8z"/><path fill="#BCBEC0" d="M10 7h16v2H10z"/><path fill="#BE1931" d="M5.913 23h24.174c.201-.747.368-1.427.5-2H5.413c.132.573.299 1.253.5 2z"/><path fill="#A0041E" d="M18 23h12.087c.201-.747.368-1.427.5-2H18v2z"/><path fill="#BCBEC0" d="M12 17h12v2H12z"/><path fill="#58595B" d="M16 0h2v2h-2z"/>',
  emoji_bike: '<path fill="#EA596E" d="M7 24c1.957 0 3.633 1.135 4.455 2.772l3.477-1.739C13.488 22.058 10.446 20 6.916 20c-1.301 0-2.534.285-3.649.787l1.668 3.67C5.566 24.17 6.262 24 7 24zm22 0c1.467 0 2.772.643 3.688 1.648l2.897-2.635C33.952 21.169 31.573 20 28.916 20c-3.576 0-6.652 2.111-8.073 5.15l3.648 1.722C25.293 25.18 27.003 24 29 24z"/><path fill="#292F33" d="M7 22c-3.866 0-7 3.134-7 7s3.134 7 7 7 7-3.134 7-7-3.133-7-7-7zm0 12c-2.761 0-5-2.238-5-5s2.239-5 5-5 5 2.238 5 5-2.238 5-5 5zm22-12c-3.865 0-7 3.134-7 7s3.135 7 7 7c3.867 0 7-3.134 7-7s-3.133-7-7-7zm0 12c-2.761 0-5-2.238-5-5s2.239-5 5-5c2.762 0 5 2.238 5 5s-2.238 5-5 5z"/><path fill="#DD2E44" d="M29.984 28.922c-.005-.067-.021-.132-.04-.198-.019-.065-.04-.126-.071-.186-.013-.024-.015-.052-.029-.075l-7-11c-.297-.466-.914-.604-1.381-.307-.299.19-.444.513-.445.843H12c-.552 0-1 .447-1 1 0 .553.448 1 1 1h10c.027 0 .05-.014.077-.016L27.178 28H18c-.552 0-1 .447-1 1s.448 1 1 1h11.001c.116 0 .23-.028.343-.069.034-.013.064-.027.097-.043.031-.017.066-.024.097-.044.03-.02.048-.051.075-.072.055-.044.103-.089.147-.143.041-.049.074-.099.104-.154.03-.056.055-.11.075-.172.021-.066.033-.132.04-.201.004-.036.021-.066.021-.102 0-.027-.014-.051-.016-.078z"/><path fill="#DD2E44" d="M21.581 16l-2.899 8.117-5.929-6.775c-.364-.415-.996-.459-1.411-.094-.415.364-.457.995-.094 1.411l6.664 7.615-.854 2.39c-.185.519.086 1.092.606 1.277.111.04.224.059.336.059.411 0 .796-.255.942-.664L23.705 16h-2.124z"/><path fill="#DD2E44" d="M7 30c-.15 0-.303-.034-.446-.105-.494-.247-.694-.848-.447-1.342l3.062-6.106C9.186 22.419 11 19.651 11 17c0-3.242-2.293-4.043-2.316-4.051-.524-.175-.807-.741-.632-1.265.174-.524.739-.81 1.265-.632C9.467 11.102 13 12.333 13 17c0 3.068-1.836 6.042-2.131 6.497l-2.974 5.949C7.72 29.798 7.367 30 7 30z"/><path fill="#292F33" d="M14.612 13.663c-.054 0-.11-.004-.165-.014l-6-1c-.544-.091-.913-.606-.822-1.151.091-.544.601-.913 1.151-.822l6 1c.544.091.913.606.822 1.151-.082.489-.506.836-.986.836zM26.383 17c-.03 0-.059-.002-.089-.006l-5.672-.708c-.372-.046-.644-.374-.62-.748.023-.374.333-.665.707-.665.041 0 4.067-.018 5.989-1.299.25-.167.582-.157.824.026.239.185.337.501.241.788l-.709 2.127c-.096.293-.369.485-.671.485z"/><path fill="#66757F" d="M20 29c0 1.104-.895 2-2 2-1.104 0-2-.896-2-2s.896-2 2-2c1.105 0 2 .896 2 2z"/>',
  emoji_walk: '<path fill="#292F33" d="M18.011 34.975l-.052.016c.018-.068.042-.19.042-.383 0-.303-.156-.869-.199-.95s-.09-.139-.194-.11c-.079.022-.685.326-1.072.341-.719.027-1.066-.618-1.066-.618s-.399.228-.716.413c-.318.185-.687.462-.959.627-.232.141-.497.208-.771.243s-.497.023-.563.029c-.066.006-.621-.061-.641.488l.003.127-.054-.026s-.048.17-.052.202c-.004.033-.024.052.046.096.07.044.378.176.77.274s1.028.243 1.519.243.909-.098 1.151-.156c.243-.058.763-.169.813-.146.05.023.116.191.173.243.058.052 1.61-.081 1.721-.104.112-.023.146-.119.146-.162v-.649c.002-.027-.021-.045-.045-.038zm10.947-3.752l-.504-.429c-.019-.016-.048-.011-.059.012l-.022.051c-.041-.059-.12-.158-.269-.285-.235-.2-.777-.454-.868-.473-.091-.02-.167-.022-.213.077-.035.076-.199.746-.444 1.056-.454.575-1.184.418-1.184.418l-.153.828c-.067.368-.096.838-.148 1.158-.044.273-.167.523-.322.758-.154.236-.31.4-.35.456-.039.055-.457.441-.045.82l.101.081-.055.025s.1.149.122.174c.022.025.025.053.104.028s.386-.177.721-.416c.336-.24.868-.637 1.192-1.018.325-.381.524-.77.64-.996.116-.226.373-.703.424-.727.051-.024.224.036.303.026.078-.01 1.001-1.302 1.057-1.403s.005-.193-.028-.221z"/><path fill="#F9CA55" d="M19.3 12.243c.927.96 3.062 2.89 3.109 3.121.251 1.223.614 2.606.52 3.454-.068.615.376 1.298.551 1.583.218.354.781.898 1.141.86.224-.023.567-.43.384-.636-.357-.4-.298-1.009-.522-1.559-.449-1.105-.045-3.194-.661-4.563-.256-.567-.733-1.693-2.824-3.626-.511.462-1.698 1.366-1.698 1.366z"/><path fill="#2A6797" d="M16.062 34.203c-1.266.109-1.853-.233-1.721-.416.165-.228.128-.397.13-.536C14.499 30.81 14 27.26 14 27.26c0-.348.003-.813.312-1.562.778-1.883 3.951-7.69 3.951-7.69.548-.958 1.771-1.293 2.729-.744.959.548 1.122 1.405.744 2.729-.715 2.508-2.965 5.602-3.903 7.477.224 2.121-.174 3.853.035 5.857.03.288-.54.767-1.806.876z"/><path fill="#4289C1" d="M26.797 31.931c-.364.553-.97.942-1.598.838-1.269-1.924-4.955-5.321-4.955-5.321-.241-.25-.562-.587-.86-1.341-.748-1.895-2.498-8.277-2.498-8.277-.272-1.07.376-2.16 1.446-2.43 1.07-.272 1.783.232 2.43 1.446 1.227 2.301 1.757 6.09 2.384 8.09 1.87 1.568 2.383 3.603 4.275 5.151-.065.857-.26 1.291-.624 1.844z"/><path fill="#FFDC5D" d="M18.604 1.418c-1.616-.481-3.893.53-4.11 2.372-.303 2.57 1.323 4.585 2.901 4.276 1.654-.324 2.648-.782 3.177-2.559.528-1.777-.352-3.608-1.968-4.089z"/><path fill="#FFDC5D" d="M20.165 5.988c2.045-2.867-3.411-2.136-3.411-2.136-1.034.127-.172 1.793-.579 2.778-.279.682 1.16.907 1.16.907s.646-.065.748.716l.001.007c.025.199.024.438-.042.763-.329 1.61 1.862 2.392 2.19.779.13-.638.012-1.18-.124-1.677l-.013-.045c-.205-.74-.435-1.383.07-2.092z"/><path fill="#FFAC33" d="M20.616 1.791c-.861-.977-3.527-1.676-5.056-.215-1.154-.1-1.497 1.019-1.347 1.633.12.49 1.352.514 1.739 1.431.193-.255.207-.744.139-.999.421.341.336 1.339 1.92 1.85 1.532.494 1.382 1.822 1.382 1.822s.747-.435 1.235-1.109c.934-1.286.937-3.336-.012-4.413z"/><path fill="#FA743E" d="M23 20s0 1-2 1h-4.898c1-4.578-.094-5.84.241-8.581.361-2.954 2.287-4.771 3.475-4.34 1.822.661 2.693 2.641 2.932 5.858S23 20 23 20z"/><path fill="#FFDC5D" d="M17.75 11.792c-.167 1.399-.322 4.433-.479 4.625-.833 1.021-1.722 2.24-2.479 2.729-.549.354-.811 1.174-.927 1.507-.144.414-.213 1.238.057 1.507.169.168.73.177.776-.11.09-.559.626-.917.927-1.467.604-1.104 2.583-2.167 3.292-3.584.294-.588.896-1.729 1.083-4.729-.72-.11-2.25-.478-2.25-.478z"/>',
  emoji_parking: '<path fill="#269" d="M36 32c0 2.209-1.791 4-4 4H4c-2.209 0-4-1.791-4-4V4c0-2.209 1.791-4 4-4h28c2.209 0 4 1.791 4 4v28z"/><path fill="#FFF" d="M11 9.496C11 7.992 11.896 7 13.496 7h5.665c4.703 0 8.191 2.944 8.191 7.52 0 4.67-3.617 7.48-8 7.48H16v5.479c0 1.6-1.024 2.496-2.4 2.496s-2.6-.897-2.6-2.496V9.496zM16 18h3.062c2.018 0 3.297-1.465 3.297-3.385 0-1.92-1.279-3.392-3.297-3.392H16V18z"/>',
  emoji_fuel: '<path fill="#99AAB5" d="M30 33c-2.417 0-5-1.313-5-5 0-2.071 1.118-3.478 2.199-4.838.423-.532.851-1.07 1.239-1.666C26.883 20.077 25.172 19 24 19v-2c1.621 0 3.603 1.133 5.382 2.67.378-.995.618-2.177.618-3.67h2c0 2.169-.448 3.816-1.077 5.149 1.445 1.542 2.591 3.23 3.025 4.534.688 2.066.483 4.228-.535 5.642C32.635 32.405 31.422 33 30 33zm-.13-10.052c-.368.53-.747 1.008-1.105 1.458C27.779 25.646 27 26.627 27 28c0 2.479 1.632 3 3 3 .784 0 1.387-.284 1.791-.845.64-.888.741-2.395.261-3.839-.327-.978-1.15-2.202-2.182-3.368z"/><path fill="#FFAC33" d="M21.252 10H9c-2.209 0-3.883 1.791-3.74 4l1.17 18c.144 2.209 1.775 4 3.645 4h10.102c1.869 0 3.501-1.791 3.645-4l1.171-18c.142-2.209-1.532-4-3.741-4z"/><path fill="#AAB8C2" d="M26 33H4c-.552 0-1 .447-1 1v2h24v-2c0-.553-.447-1-1-1z"/><path fill="#FFAC33" d="M31 10c-.553 0-1-.448-1-1V5.764l2.105-4.211c.248-.494.848-.695 1.342-.447.494.247.694.848.447 1.342L32 6.236V9c0 .552-.447 1-1 1z"/><path fill="#BE1931" d="M33.5 16h-.777c.172-.295.277-.634.277-1v-4c0-.738-.404-1.376-1-1.723V9c0-.552-.447-1-1-1s-1 .448-1 1v.277c-.596.347-1 .984-1 1.723v4c0 .366.105.705.277 1H28.5c-.276 0-.5.224-.5.5s.224.5.5.5h5c.276 0 .5-.224.5-.5s-.224-.5-.5-.5z"/><path fill="#99AAB5" d="M25 14c0 .552.447 1 1 1h5c.553 0 1-.448 1-1s-.447-1-1-1h-5c-.553 0-1 .448-1 1z"/><path fill="#E1E8ED" d="M27 14c0 2.209-1.791 4-4 4H7c-2.209 0-4-1.791-4-4V4c0-2.209 1.791-4 4-4h16c2.209 0 4 1.791 4 4v10z"/><path fill="#66757F" d="M25 14c0 1.104-.896 2-2 2H7c-1.104 0-2-.896-2-2V4c0-1.104.896-2 2-2h16c1.104 0 2 .896 2 2v10z"/><path fill="#AAB8C2" d="M13 5h9v3h-9z"/>',
  emoji_camera: '<path fill="#66757F" d="M4 5s0-1 1-1h6s1 0 1 1v2H4V5z"/><path fill="#31373D" d="M0 10s0-4 4-4h28s4 0 4 4v18s0 4-4 4H4s-4 0-4-4V10z"/><circle fill="#CCD6DD" cx="21" cy="19" r="10"/><circle fill="#31373D" cx="21" cy="19" r="8"/><circle fill="#3B88C3" cx="21" cy="19" r="5"/><circle fill="#FFF" cx="32.5" cy="9.5" r="1.5"/><path fill="#F5F8FA" d="M12 9.5c0 .829-.671 1.5-1.5 1.5h-5C4.671 11 4 10.329 4 9.5S4.671 8 5.5 8h5c.829 0 1.5.671 1.5 1.5z"/>',
  emoji_music: '<path fill="#5DADEC" d="M34.209.206L11.791 2.793C10.806 2.907 10 3.811 10 4.803v18.782C9.09 23.214 8.075 23 7 23c-3.865 0-7 2.685-7 6 0 3.314 3.135 6 7 6s7-2.686 7-6V10.539l18-2.077v13.124c-.91-.372-1.925-.586-3-.586-3.865 0-7 2.685-7 6 0 3.314 3.135 6 7 6s7-2.686 7-6V1.803c0-.992-.806-1.71-1.791-1.597z"/>',
  emoji_soccer: '<circle fill="#F5F8FA" cx="18" cy="18" r="18"/><path d="M18 11c-.552 0-1-.448-1-1V3c0-.552.448-1 1-1s1 .448 1 1v7c0 .552-.448 1-1 1zm-6.583 4.5c-.1 0-.202-.015-.302-.047l-8.041-2.542c-.527-.167-.819-.728-.652-1.255.166-.527.73-.818 1.255-.652l8.042 2.542c.527.167.819.729.652 1.255-.136.426-.53.699-.954.699zm13.625-.291c-.434 0-.833-.285-.96-.722-.154-.531.151-1.085.682-1.239l6.75-1.958c.531-.153 1.085.153 1.238.682.154.531-.151 1.085-.682 1.239l-6.75 1.958c-.092.027-.186.04-.278.04zm2.001 14.958c-.306 0-.606-.14-.803-.403l-5.459-7.333c-.33-.442-.238-1.069.205-1.399.442-.331 1.069-.238 1.399.205l5.459 7.333c.33.442.238 1.069-.205 1.399-.179.134-.389.198-.596.198zm-18.294-.083c-.197 0-.395-.058-.57-.179-.454-.316-.565-.938-.25-1.392l5.125-7.375c.315-.454.938-.566 1.392-.251.454.315.565.939.25 1.392l-5.125 7.375c-.194.281-.506.43-.822.43zM3.5 27.062c-.44 0-.844-.293-.965-.738L.347 18.262c-.145-.533.17-1.082.704-1.227.535-.141 1.083.171 1.227.704l2.188 8.062c.145.533-.17 1.082-.704 1.226-.088.025-.176.035-.262.035zM22 34h-9c-.552 0-1-.447-1-1s.448-1 1-1h9c.553 0 1 .447 1 1s-.447 1-1 1zm10.126-6.875c-.079 0-.16-.009-.24-.029-.536-.132-.864-.674-.731-1.21l2.125-8.625c.133-.536.679-.862 1.21-.732.536.132.864.674.731 1.211l-2.125 8.625c-.113.455-.521.76-.97.76zM30.312 7.688c-.17 0-.342-.043-.5-.134L22.25 3.179c-.478-.277-.642-.888-.364-1.367.275-.478.886-.643 1.366-.365l7.562 4.375c.478.277.642.888.364 1.367-.185.32-.521.499-.866.499zm-24.811 0c-.312 0-.618-.145-.813-.417-.322-.45-.22-1.074.229-1.396l6.188-4.438c.449-.322 1.074-.219 1.396.229.322.449.219 1.074-.229 1.396L6.083 7.5c-.177.126-.38.188-.582.188z" fill="#CCD6DD"/><path d="M25.493 13.516l-7.208-5.083c-.348-.245-.814-.243-1.161.006l-7.167 5.167c-.343.248-.494.684-.375 1.091l2.5 8.583c.124.426.515.72.96.72H22c.43 0 .81-.274.948-.681l2.917-8.667c.141-.419-.011-.881-.372-1.136zM1.292 19.542c.058 0 .117-.005.175-.016.294-.052.55-.233.697-.494l3.375-6c.051-.091.087-.188.108-.291L6.98 6.2c.06-.294-.016-.6-.206-.832C6.584 5.135 6.3 5 6 5h-.428C2.145 8.277 0 12.884 0 18c0 .266.028.525.04.788l.602.514c.182.156.413.24.65.24zm9.325-16.547c.106.219.313.373.553.412l6.375 1.042c.04.006.081.01.121.01.04 0 .081-.003.122-.01l6.084-1c.2-.033.38-.146.495-.314.116-.168.158-.375.118-.575l-.292-1.443C22.26.407 20.18 0 18 0c-2.425 0-4.734.486-6.845 1.356l-.521.95c-.117.213-.123.47-.017.689zm20.517 2.724l-1.504-.095c-.228-.013-.455.076-.609.249-.152.173-.218.402-.175.63l1.167 6.198c.017.086.048.148.093.224 1.492 2.504 3.152 5.301 3.381 5.782.024.084.062.079.114.151.14.195.372.142.612.142h.007c.198 0 .323.094 1.768-.753.001-.083.012-.164.012-.247 0-4.753-1.856-9.064-4.866-12.281zM14.541 33.376c.011-.199-.058-.395-.191-.544l-4.5-5c-.06-.066-.131-.122-.211-.163-5.885-3.069-5.994-3.105-6.066-3.13-.078-.025-.161-.039-.242-.039-.537 0-.695.065-1.185 2.024 2.236 4.149 6.053 7.316 10.644 8.703l1.5-1.333c.149-.132.239-.319.251-.518zm17.833-8.567c-.189-.08-.405-.078-.592.005l-6.083 2.667c-.106.046-.2.116-.274.205l-4.25 5.083c-.129.154-.19.352-.172.552.02.2.117.384.272.51.683.559 1.261 1.03 1.767 1.44 4.437-1.294 8.154-4.248 10.454-8.146l-.712-1.889c-.072-.193-.221-.347-.41-.427z" fill="#31373D"/>',
  emoji_trophy: '<path fill="#FFAC33" d="M5.123 5h6C12.227 5 13 4.896 13 6V4c0-1.104-.773-2-1.877-2h-8c-2 0-3.583 2.125-3 5 0 0 1.791 9.375 1.917 9.958C2.373 18.5 4.164 20 6.081 20h6.958c1.105 0-.039-1.896-.039-3v-2c0 1.104-.773 2-1.877 2h-4c-1.104 0-1.833-1.042-2-2S3.539 7.667 3.539 7.667C3.206 5.75 4.018 5 5.123 5zm25.812 0h-6C23.831 5 22 4.896 22 6V4c0-1.104 1.831-2 2.935-2h8c2 0 3.584 2.125 3 5 0 0-1.633 9.419-1.771 10-.354 1.5-2.042 3-4 3h-7.146C21.914 20 22 18.104 22 17v-2c0 1.104 1.831 2 2.935 2h4c1.104 0 1.834-1.042 2-2s1.584-7.333 1.584-7.333C32.851 5.75 32.04 5 30.935 5zM20.832 22c0-6.958-2.709 0-2.709 0s-3-6.958-3 0-3.291 10-3.291 10h12.292c-.001 0-3.292-3.042-3.292-10z"/><path fill="#FFCC4D" d="M29.123 6.577c0 6.775-6.77 18.192-11 18.192-4.231 0-11-11.417-11-18.192 0-5.195 1-6.319 3-6.319 1.374 0 6.025-.027 8-.027l7-.001c2.917-.001 4 .684 4 6.347z"/><path fill="#C1694F" d="M27 33c0 1.104.227 2-.877 2h-16C9.018 35 9 34.104 9 33v-1c0-1.104 1.164-2 2.206-2h13.917c1.042 0 1.877.896 1.877 2v1z"/><path fill="#C1694F" d="M29 34.625c0 .76.165 1.375-1.252 1.375H8.498C7.206 36 7 35.385 7 34.625v-.25C7 33.615 7.738 33 8.498 33h19.25c.759 0 1.252.615 1.252 1.375v.25z"/>',
  emoji_ski: '<path fill="#E1E8ED" d="M36 15.05V32s0 4-4 4H4c-4 0-4-4-4-4v-2s15.958-6.875 36-14.95z"/><path fill="#55ACEE" d="M12.708 26.202c-.139 0-.277-.033-.402-.1-.229-.119-.392-.333-.446-.585-.212-.975-.354-1.747-.354-2.351 0-.223.085-.437.238-.598 1.627-1.715 3.689-3.483 5.058-4.608-1.308-2.187-4.363-7.227-5.038-8.319-.24-.389-.138-.898.234-1.164 1.012-.722 6.832-4.626 7.079-4.792.374-.252.877-.174 1.159.176.639.791 2.349 3.617 4.16 6.609.864 1.428 1.712 2.828 2.382 3.903.046.073.08.153.102.237.01.039 1.029 3.928 1.029 4.847 0 .364-.228.689-.569.815-1.343.494-14.171 5.809-14.301 5.862-.105.046-.218.068-.331.068z"/><path fill="#269" d="M11.75 27.369c-.339 0-.661-.199-.801-.531-.187-.442.02-.952.462-1.139l7.208-3.042c.445-.184.952.021 1.138.463.186.442-.021.952-.463 1.139l-7.208 3.042c-.109.046-.223.068-.336.068zm12.084-5.083c-.335 0-.654-.195-.797-.522-.191-.441.011-.952.45-1.144l4.791-2.083c.439-.19.951.009 1.144.45.191.441-.011.952-.45 1.144l-4.791 2.084c-.114.048-.231.071-.347.071z"/><path fill="#BE1931" d="M5.594 31.657c-.208 0-.411-.014-.61-.042-1.264-.181-2.259-.931-2.878-2.168-.247-.494-.047-1.095.447-1.342.495-.246 1.095-.047 1.342.447.632 1.266 1.864 1.45 3.658.553 1.23-.615 7.657-3.303 14.462-6.148 4.396-1.838 8.793-3.677 11.592-4.876.503-.219 1.095.017 1.312.525.218.507-.017 1.095-.525 1.313-2.802 1.201-7.205 3.042-11.608 4.884-6.474 2.707-13.169 5.507-14.339 6.092-1.015.507-1.972.762-2.853.762z"/><path fill="#3B88C3" d="M26.882 14.611c-.022-.084-.057-.164-.102-.237-.67-1.075-1.518-2.475-2.382-3.903-1.8-2.973-3.498-5.779-4.146-6.589-.007.102-.011.202-.015.297-.051 1.12-.119 2.654-2.999 4.698-.866.577-.682 1.473 1.039 5.043.9 1.867 1.993 3.924 2.489 4.759.184.31.514.49.859.49.1 0 .201-.016.3-.047 1.331-.418 3.16-1.136 4.774-1.77l.78-.305c-.279-1.221-.592-2.414-.597-2.436z"/><path fill="#269" d="M16.69 14.529c-.284 0-.562-.139-.728-.394-.262-.402-.149-.94.253-1.202l2.498-1.629c.403-.263.939-.148 1.202.253.262.402.148.94-.253 1.202l-2.497 1.629c-.148.095-.312.141-.475.141zm1.989 3.076c-.42 0-.789-.305-.857-.733-.075-.474.248-.919.722-.994l2.967-.47c.477-.075.918.248.994.722.074.474-.249.918-.723.994l-2.967.47c-.045.008-.091.011-.136.011zm.862 4.472c-.138 0-.278-.033-.408-.103l-1.731-.925c-.423-.227-.583-.753-.357-1.176.226-.423.75-.583 1.175-.357l1.731.925c.423.227.583.753.357 1.176-.157.293-.456.46-.767.46z"/><path fill="#BBDDF5" d="M23.543 5.535c-.304 0-.599-.159-.758-.442-.235-.418-.087-.948.331-1.183L28.741.743c.418-.236.948-.087 1.183.331.235.418.087.948-.331 1.183l-5.625 3.166c-.135.077-.28.112-.425.112zm2.5 3.709c-.304 0-.599-.159-.758-.443-.235-.418-.087-.948.331-1.183l3.333-1.875c.418-.235.947-.087 1.183.332.235.418.087.948-.331 1.183l-3.333 1.875c-.135.075-.281.111-.425.111zm2 4c-.308 0-.605-.163-.763-.452-.23-.421-.076-.949.345-1.179l2.208-1.208c.419-.231.949-.076 1.179.345.231.421.076.949-.345 1.179l-2.208 1.208c-.132.073-.275.107-.416.107z"/>',
  emoji_swim: '<path fill="#FFDC5D" d="M36 20.363C34.529 19.5 31.846 18 30 17c-2.638-1.429-3.53-5.558-4.14-7.737C25.256 7.11 23.201 3.737 23 3c-.263-.965-3-2-8 0S7 5 5 5 2 7 1 9s0 2 0 2c1 1 2-2 4-3s3 1 5 0c1.493-.747 4.146.009 6.488-.305.794-.107 2.005-.188 2.512-.695 0 0 .572 6.698 2 11 0 0-.209 1.075-1.209 4.075-.5 1.5-1.791 1.425-2.166.8S17 21 17 20c0-2-1-5-5-7-1.789-.894-5.658-.683-7 2-2 4 0 8 2 9s3 2 7 2c1.943 0 17.812.48 22 .364v-6.001z"/><path fill="#FA743E" d="M21 18c3.745 2.204 12.107.993 12.798.897S36 20.363 36 20.363v4.918H19.626s.348-2.123-.23-3.073C20.396 20.754 21 18 21 18z"/><path fill="#DD551F" d="M8.182 16.405c2.186-1.941 5.633-1.688 8.025.472C15.49 15.504 14.201 14.101 12 13c-1.789-.894-5.658-.683-7 2-2 4 0 8 2 9 .239.119.463.239.681.356-1.814-2.621-1.665-6.025.501-7.951z"/><path fill="#FCAB40" d="M12 18.5c-.128 0-.256-.049-.354-.146-.195-.195-.195-.512 0-.707C12.78 16.513 13.951 16.5 14 16.5c.276 0 .5.224.5.5s-.224.5-.5.5c-.028 0-.821.028-1.646.854-.098.097-.226.146-.354.146zm-4 3c-.128 0-.256-.049-.354-.146-.195-.195-.195-.512 0-.707C8.78 19.513 9.951 19.5 10 19.5c.276 0 .5.224.5.5s-.224.5-.5.5c-.028.001-.821.028-1.646.854-.098.097-.226.146-.354.146z"/><path fill="#55ACEE" d="M0 24h36v12H0z"/><path fill="#55ACEE" d="M6 24c3-2 7-5 6-3s-1.001 3 1 2c2-1 5-2 4 0s2 1 3 0 4 0 3 1-9 2-12 2-5-2-5-2z"/>',
  emoji_paint: '<path fill="#D99E82" d="M18 3.143c-9.941 0-18 6.908-18 15.428 0 1.066.126 2.107.367 3.112C2.146 24.744 3.377 22.812 9 20c5.727-2.864 0 4-2 8-.615 1.23-.282 2.271.56 3.124C10.506 32.928 14.104 34 18 34c9.941 0 18-6.907 18-15.429 0-8.52-8.059-15.428-18-15.428zm2.849 24.447c-.395 1.346-2.46 1.924-4.613 1.291-2.153-.632-3.578-2.234-3.183-3.581.395-1.346 2.46-1.924 4.613-1.29 2.153.631 3.578 2.233 3.183 3.58z"/><circle fill="#5C913B" cx="10" cy="11" r="3"/><circle fill="#269" cx="20" cy="9" r="3"/><circle fill="#DD2E44" cx="29" cy="15" r="3"/><circle fill="#FFCC4D" cx="28" cy="24" r="3"/>',
  emoji_game: '<path fill="#31373D" d="M2.13 14.856l-.004-.002S.075 27.271.075 29.061c0 1.824 1.343 3.302 3 3.302.68 0 1.3-.258 1.803-.678l10.166-8.938L2.13 14.856zm31.69 0l.004-.002s2.051 12.417 2.051 14.207c0 1.824-1.343 3.302-3 3.302-.68 0-1.3-.258-1.803-.678l-10.166-8.938 12.914-7.891z"/><g fill="#14171A"><circle cx="25.975" cy="15.551" r="8.5"/><circle cx="9.975" cy="15.551" r="8.5"/><path d="M9.975 7.051h16v16.87h-16z"/></g><circle fill="#14171A" cx="13.075" cy="23.301" r="5"/><circle fill="#14171A" cx="22.875" cy="23.301" r="5"/><circle fill="#67757F" cx="22.875" cy="23.301" r="3"/><circle fill="#67757F" cx="13.075" cy="23.301" r="3"/><circle fill="#FFCC4D" cx="25.735" cy="11.133" r="1.603"/><circle fill="#77B255" cx="25.735" cy="17.607" r="1.603"/><circle fill="#50A5E6" cx="22.498" cy="14.37" r="1.603"/><circle fill="#DD2E44" cx="28.972" cy="14.37" r="1.603"/><path d="M11.148 12.514v-2.168c0-.279-.226-.505-.505-.505H9.085c-.279 0-.505.226-.505.505v2.168l1.284 1.285 1.284-1.285zm-2.569 3.63v2.168c0 .279.226.505.505.505h1.558c.279 0 .505-.226.505-.505v-2.168l-1.284-1.285-1.284 1.285zm5.269-3.1H11.68l-1.285 1.285 1.285 1.285h2.168c.279 0 .505-.227.505-.505V13.55c0-.279-.226-.506-.505-.506zm-5.799 0H5.88c-.279 0-.505.227-.505.505v1.558c0 .279.226.505.505.505h2.168l1.285-1.285-1.284-1.283z" fill="#8899A6"/>',
  emoji_warning: '<path fill="#FFCC4D" d="M2.653 35C.811 35-.001 33.662.847 32.027L16.456 1.972c.849-1.635 2.238-1.635 3.087 0l15.609 30.056c.85 1.634.037 2.972-1.805 2.972H2.653z"/><path fill="#231F20" d="M15.583 28.953c0-1.333 1.085-2.418 2.419-2.418 1.333 0 2.418 1.085 2.418 2.418 0 1.334-1.086 2.419-2.418 2.419-1.334 0-2.419-1.085-2.419-2.419zm.186-18.293c0-1.302.961-2.108 2.232-2.108 1.241 0 2.233.837 2.233 2.108v11.938c0 1.271-.992 2.108-2.233 2.108-1.271 0-2.232-.807-2.232-2.108V10.66z"/>',
  emoji_info: '<path fill="#3B88C3" d="M0 4c0-2.209 1.791-4 4-4h28c2.209 0 4 1.791 4 4v28c0 2.209-1.791 4-4 4H4c-2.209 0-4-1.791-4-4V4z"/><path fill="#FFF" d="M20.512 8.071c0 1.395-1.115 2.573-2.511 2.573-1.333 0-2.511-1.209-2.511-2.573 0-1.271 1.178-2.45 2.511-2.45 1.333.001 2.511 1.148 2.511 2.45zm-4.744 6.728c0-1.488.931-2.481 2.232-2.481 1.302 0 2.232.992 2.232 2.481v11.906c0 1.488-.93 2.48-2.232 2.48s-2.232-.992-2.232-2.48V14.799z"/>',
  emoji_question: '<path fill="#BE1931" d="M17 27c-1.657 0-3-1.343-3-3v-4c0-1.657 1.343-3 3-3 .603-.006 6-1 6-5 0-2-2-4-5-4-2.441 0-4 2-4 3 0 1.657-1.343 3-3 3s-3-1.343-3-3c0-4.878 4.58-9 10-9 8 0 11 5.982 11 11 0 4.145-2.277 7.313-6.413 8.92-.9.351-1.79.587-2.587.747V24c0 1.657-1.343 3-3 3z"/><circle fill="#BE1931" cx="17" cy="32" r="3"/>',
  emoji_check: '<path fill="#77B255" d="M36 32c0 2.209-1.791 4-4 4H4c-2.209 0-4-1.791-4-4V4c0-2.209 1.791-4 4-4h28c2.209 0 4 1.791 4 4v28z"/><path fill="#FFF" d="M29.28 6.362c-1.156-.751-2.704-.422-3.458.736L14.936 23.877l-5.029-4.65c-1.014-.938-2.596-.875-3.533.138-.937 1.014-.875 2.596.139 3.533l7.209 6.666c.48.445 1.09.665 1.696.665.673 0 1.534-.282 2.099-1.139.332-.506 12.5-19.27 12.5-19.27.751-1.159.421-2.707-.737-3.458z"/>',
  emoji_cross: '<path fill="#DD2E44" d="M21.533 18.002L33.768 5.768c.976-.976.976-2.559 0-3.535-.977-.977-2.559-.977-3.535 0L17.998 14.467 5.764 2.233c-.976-.977-2.56-.977-3.535 0-.977.976-.977 2.559 0 3.535l12.234 12.234L2.201 30.265c-.977.977-.977 2.559 0 3.535.488.488 1.128.732 1.768.732s1.28-.244 1.768-.732l12.262-12.263 12.234 12.234c.488.488 1.128.732 1.768.732.64 0 1.279-.244 1.768-.732.976-.977.976-2.559 0-3.535L21.533 18.002z"/>',
  emoji_lock: '<path fill="#AAB8C2" d="M18 0C12.477 0 8 4.477 8 10v10h4V10a6 6 0 0 1 12 0v10h4V10c0-5.523-4.477-10-10-10Z"/><path fill="#FFAC33" d="M32 32a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V18a4 4 0 0 1 4-4h20a4 4 0 0 1 4 4v14Z"/>',
  emoji_key: '<path fill="#C1694F" d="M32.614 3.414C28.31-.89 21.332-.89 17.027 3.414c-3.391 3.392-4.098 8.439-2.144 12.535l-3.916 3.915c-.64.641-.841 1.543-.625 2.359l-1.973 1.972c-.479-.48-1.252-.48-1.731 0l-1.731 1.732c-.479.479-.479 1.253 0 1.732l-.867.864c-.479-.478-1.253-.478-1.731 0l-.866.867c-.479.479-.479 1.253 0 1.732.015.016.036.02.051.033-.794 1.189-.668 2.812.382 3.863 1.195 1.195 3.134 1.195 4.329 0L20.08 21.144c4.097 1.955 9.144 1.247 12.535-2.146 4.302-4.302 4.302-11.28-.001-15.584zm-1.731 5.195c-.957.956-2.509.956-3.464 0-.956-.956-.956-2.507 0-3.464.955-.956 2.507-.956 3.464 0 .956.957.956 2.508 0 3.464z"/>',
  emoji_target: '<circle fill="#DD2E44" cx="18" cy="18" r="18"/><circle fill="#FFF" cx="18" cy="18" r="13.5"/><circle fill="#DD2E44" cx="18" cy="18" r="10"/><circle fill="#FFF" cx="18" cy="18" r="6"/><circle fill="#DD2E44" cx="18" cy="18" r="3"/><path opacity=".2" d="M18.24 18.282l13.144 11.754s-2.647 3.376-7.89 5.109L17.579 18.42l.661-.138z"/><path fill="#FFAC33" d="M18.294 19c-.255 0-.509-.097-.704-.292-.389-.389-.389-1.018 0-1.407l.563-.563c.389-.389 1.018-.389 1.408 0 .388.389.388 1.018 0 1.407l-.564.563c-.194.195-.448.292-.703.292z"/><path fill="#55ACEE" d="M24.016 6.981c-.403 2.079 0 4.691 0 4.691l7.054-7.388c.291-1.454-.528-3.932-1.718-4.238-1.19-.306-4.079.803-5.336 6.935zm5.003 5.003c-2.079.403-4.691 0-4.691 0l7.388-7.054c1.454-.291 3.932.528 4.238 1.718.306 1.19-.803 4.079-6.935 5.336z"/><path fill="#3A87C2" d="M32.798 4.485L21.176 17.587c-.362.362-1.673.882-2.51.046-.836-.836-.419-2.08-.057-2.443L31.815 3.501s.676-.635 1.159-.152-.176 1.136-.176 1.136z"/>',
  emoji_pin: '<ellipse fill="#292F33" cx="18" cy="34.5" rx="4" ry="1.5"/><path fill="#99AAB5" d="M14.339 10.725S16.894 34.998 18.001 35c1.106.001 3.66-24.275 3.66-24.275h-7.322z"/><circle fill="#DD2E44" cx="18" cy="8" r="8"/>',
  emoji_pushpin: '<path fill="#BE1931" d="M23.651 23.297L12.702 12.348l9.386-7.821 9.385 9.385z"/><path fill="#DD2E44" d="M34.6 13.912c-1.727 1.729-4.528 1.729-6.255 0l-6.257-6.256c-1.729-1.727-1.729-4.53 0-6.258 1.726-1.727 4.528-1.727 6.257 0L34.6 7.656c1.728 1.727 1.728 4.529 0 6.256z"/><path fill="#99AAB5" d="M14 17.823S-.593 35.029.188 35.813C.97 36.596 18.177 22 18.177 22L14 17.823z"/><path fill="#DD2E44" d="M25.215 27.991c-1.726 1.729-4.528 1.729-6.258 0L8.009 17.041c-1.727-1.728-1.727-4.528 0-6.256 1.728-1.729 4.53-1.729 6.258 0l10.948 10.949c1.728 1.729 1.728 4.528 0 6.257z"/>',
  emoji_flag: '<path fill="#8899A6" d="M5 36c-1.104 0-2-.896-2-2V3c0-1.104.896-2 2-2s2 .896 2 2v31c0 1.104-.896 2-2 2z"/><path fill="#AAB8C2" d="M5 1c-1.105 0-2 .895-2 2v31c0 .276.224.5.5.5s.5-.224.5-.5V4.414C4 3.633 4.633 3 5.414 3H7c0-1.105-.895-2-2-2z"/><path fill="#8899A6" d="M5 36c-1.104 0-2-.896-2-2V3c0-1.104.896-2 2-2s2 .896 2 2v31c0 1.104-.896 2-2 2z"/><path fill="#AAB8C2" d="M5 1c-1.105 0-2 .895-2 2v31c0 .276.224.5.5.5s.5-.224.5-.5V4.414C4 3.633 4.633 3 5.414 3H7c0-1.105-.895-2-2-2z"/><path fill="#31373D" d="M32.396 3.082C30.732 2.363 28.959 2.006 27 1.974l-1.375.38L21 3l-1-.128c-.237.051-.476.099-.711.15-2.169.469-4.23.894-6.289.982L12 5 6 4v19h6l1 2h.077c2.244-.096 4.472-.556 6.633-1.022l.29-.061.646-.645 5.438-.708.916.41c1.68.032 3.193.335 4.604.944.309.133.665.103.945-.082.282-.186.451-.499.451-.836V4c0-.399-.237-.76-.604-.918z"/><path fill="#E1E8ED" d="M13 4.004c-.239.01-.478.035-.717.035-1.797 0-3.396-.313-4.887-.957-.308-.135-.665-.103-.945.083C6.169 3.349 6 3.664 6 4v6s3.292 1 7 1V4.004zM20 10s-3.75 1-7 1v7c3 0 7-1 7-1v-7zm7-1V1.974c-.096-.002-.186-.013-.283-.013-2.267 0-4.521.442-6.717.911V10s2.167-1 7-1zM6.604 23.918c1.5.648 3.09.993 4.82 1.082H13v-7c-4.167 0-7-1-7-1v6c0 .399.237.76.604.918zM20 17v6.916c2.313-.499 4.511-.955 6.717-.955.097 0 .187.011.283.013V16c-4.5 0-7 1-7 1zm7-1c2.676 0 4.82.56 6 .954V9.908C31.853 9.527 29.769 9 27 9v7z"/>',
  emoji_gift: '<path fill="#FDD888" d="M33 31c0 2.2-1.8 4-4 4H7c-2.2 0-4-1.8-4-4V14c0-2.2 1.8-4 4-4h22c2.2 0 4 1.8 4 4v17z"/><path fill="#FDD888" d="M36 11c0 2.2-1.8 4-4 4H4c-2.2 0-4-1.8-4-4s1.8-4 4-4h28c2.2 0 4 1.8 4 4z"/><path fill="#FCAB40" d="M3 15h30v2H3z"/><path fill="#DA2F47" d="M19 3h-2c-1.657 0-3 1.343-3 3v29h8V6c0-1.656-1.343-3-3-3z"/><path fill="#DA2F47" d="M16 7c1.1 0 1.263-.516.361-1.147L9.639 1.147c-.902-.631-2.085-.366-2.631.589L4.992 5.264C4.446 6.219 4.9 7 6 7h10zm4 0c-1.1 0-1.263-.516-.361-1.147l6.723-4.706c.901-.631 2.085-.366 2.631.589l2.016 3.527C31.554 6.219 31.1 7 30 7H20z"/>',
  emoji_money: '<path fill="#FDD888" d="M31.898 23.938C31.3 17.32 28 14 28 14l-6-8h-8l-6 8s-1.419 1.433-2.567 4.275C3.444 18.935 2 20.789 2 23c0 1.448.625 2.742 1.609 3.655C3.233 27.357 3 28.147 3 29c0 1.958 1.136 3.636 2.775 4.456C7.058 35.378 8.772 36 10 36h16c1.379 0 3.373-.779 4.678-3.31C32.609 31.999 34 30.17 34 28c0-1.678-.834-3.154-2.102-4.062zM18 6c.55 0 1.058-.158 1.5-.416.443.258.951.416 1.5.416 1.657 0 4-2.344 4-4 0 0 0-2-2-2-.788 0-1 1-2 1s-1-1-3-1-2 1-3 1-1.211-1-2-1c-2 0-2 2-2 2 0 1.656 2.344 4 4 4 .549 0 1.057-.158 1.5-.416.443.258.951.416 1.5.416z"/><path fill="#BF6952" d="M24 6c0 .552-.447 1-1 1H13c-.552 0-1-.448-1-1s.448-1 1-1h10c.553 0 1 .448 1 1z"/><path fill="#67757F" d="M23.901 24.542c0-4.477-8.581-4.185-8.581-6.886 0-1.308 1.301-1.947 2.811-1.947 2.538 0 2.99 1.569 4.139 1.569.813 0 1.205-.493 1.205-1.046 0-1.284-2.024-2.256-3.965-2.592V12.4c0-.773-.65-1.4-1.454-1.4-.805 0-1.456.627-1.456 1.4v1.283c-2.116.463-3.937 1.875-3.937 4.176 0 4.299 8.579 4.125 8.579 7.145 0 1.047-1.178 2.093-3.111 2.093-2.901 0-3.867-1.889-5.045-1.889-.574 0-1.087.464-1.087 1.164 0 1.113 1.938 2.451 4.603 2.824l-.001.01v1.398c0 .772.652 1.4 1.456 1.4.804 0 1.455-.628 1.455-1.4v-1.398c0-.017-.008-.03-.009-.045 2.398-.43 4.398-1.932 4.398-4.619z"/>',
  emoji_bulb: '<path fill="#FFD983" d="M29 11.06c0 6.439-5 7.439-5 13.44 0 3.098-3.123 3.359-5.5 3.359-2.053 0-6.586-.779-6.586-3.361C11.914 18.5 7 17.5 7 11.06 7 5.029 12.285.14 18.083.14 23.883.14 29 5.029 29 11.06z"/><path fill="#CCD6DD" d="M22.167 32.5c0 .828-2.234 2.5-4.167 2.5-1.933 0-4.167-1.672-4.167-2.5 0-.828 2.233-.5 4.167-.5 1.933 0 4.167-.328 4.167.5z"/><path fill="#FFCC4D" d="M22.707 10.293c-.391-.391-1.023-.391-1.414 0L18 13.586l-3.293-3.293c-.391-.391-1.023-.391-1.414 0s-.391 1.023 0 1.414L17 15.414V26c0 .553.448 1 1 1s1-.447 1-1V15.414l3.707-3.707c.391-.391.391-1.023 0-1.414z"/><path fill="#99AAB5" d="M24 31c0 1.104-.896 2-2 2h-8c-1.104 0-2-.896-2-2v-6h12v6z"/><path fill="#CCD6DD" d="M11.999 32c-.48 0-.904-.347-.985-.836-.091-.544.277-1.06.822-1.15l12-2c.544-.098 1.06.277 1.15.822.091.544-.277 1.06-.822 1.15l-12 2c-.055.01-.111.014-.165.014zm0-4c-.48 0-.904-.347-.985-.836-.091-.544.277-1.06.822-1.15l12-2c.544-.097 1.06.277 1.15.822.091.544-.277 1.06-.822 1.15l-12 2c-.055.01-.111.014-.165.014z"/>',
  emoji_party: '<path fill="#DD2E44" d="M11.626 7.488c-.112.112-.197.247-.268.395l-.008-.008L.134 33.141l.011.011c-.208.403.14 1.223.853 1.937.713.713 1.533 1.061 1.936.853l.01.01L28.21 24.735l-.008-.009c.147-.07.282-.155.395-.269 1.562-1.562-.971-6.627-5.656-11.313-4.687-4.686-9.752-7.218-11.315-5.656z"/><path fill="#EA596E" d="M13 12L.416 32.506l-.282.635.011.011c-.208.403.14 1.223.853 1.937.232.232.473.408.709.557L17 17l-4-5z"/><path fill="#A0041E" d="M23.012 13.066c4.67 4.672 7.263 9.652 5.789 11.124-1.473 1.474-6.453-1.118-11.126-5.788-4.671-4.672-7.263-9.654-5.79-11.127 1.474-1.473 6.454 1.119 11.127 5.791z"/><path fill="#AA8DD8" d="M18.59 13.609c-.199.161-.459.245-.734.215-.868-.094-1.598-.396-2.109-.873-.541-.505-.808-1.183-.735-1.862.128-1.192 1.324-2.286 3.363-2.066.793.085 1.147-.17 1.159-.292.014-.121-.277-.446-1.07-.532-.868-.094-1.598-.396-2.11-.873-.541-.505-.809-1.183-.735-1.862.13-1.192 1.325-2.286 3.362-2.065.578.062.883-.057 1.012-.134.103-.063.144-.123.148-.158.012-.121-.275-.446-1.07-.532-.549-.06-.947-.552-.886-1.102.059-.549.55-.946 1.101-.886 2.037.219 2.973 1.542 2.844 2.735-.13 1.194-1.325 2.286-3.364 2.067-.578-.063-.88.057-1.01.134-.103.062-.145.123-.149.157-.013.122.276.446 1.071.532 2.037.22 2.973 1.542 2.844 2.735-.129 1.192-1.324 2.286-3.362 2.065-.578-.062-.882.058-1.012.134-.104.064-.144.124-.148.158-.013.121.276.446 1.07.532.548.06.947.553.886 1.102-.028.274-.167.511-.366.671z"/><path fill="#77B255" d="M30.661 22.857c1.973-.557 3.334.323 3.658 1.478.324 1.154-.378 2.615-2.35 3.17-.77.216-1.001.584-.97.701.034.118.425.312 1.193.095 1.972-.555 3.333.325 3.657 1.479.326 1.155-.378 2.614-2.351 3.17-.769.216-1.001.585-.967.702.033.117.423.311 1.192.095.53-.149 1.084.16 1.233.691.148.532-.161 1.084-.693 1.234-1.971.555-3.333-.323-3.659-1.479-.324-1.154.379-2.613 2.353-3.169.77-.217 1.001-.584.967-.702-.032-.117-.422-.312-1.19-.096-1.974.556-3.334-.322-3.659-1.479-.325-1.154.378-2.613 2.351-3.17.768-.215.999-.585.967-.701-.034-.118-.423-.312-1.192-.096-.532.15-1.083-.16-1.233-.691-.149-.53.161-1.082.693-1.232z"/><path fill="#AA8DD8" d="M23.001 20.16c-.294 0-.584-.129-.782-.375-.345-.432-.274-1.061.156-1.406.218-.175 5.418-4.259 12.767-3.208.547.078.927.584.849 1.131-.078.546-.58.93-1.132.848-6.493-.922-11.187 2.754-11.233 2.791-.186.148-.406.219-.625.219z"/><path fill="#77B255" d="M5.754 16c-.095 0-.192-.014-.288-.042-.529-.159-.829-.716-.67-1.245 1.133-3.773 2.16-9.794.898-11.364-.141-.178-.354-.353-.842-.316-.938.072-.849 2.051-.848 2.071.042.551-.372 1.031-.922 1.072-.559.034-1.031-.372-1.072-.923-.103-1.379.326-4.035 2.692-4.214 1.056-.08 1.933.287 2.552 1.057 2.371 2.951-.036 11.506-.542 13.192-.13.433-.528.712-.958.712z"/><circle fill="#5C913B" cx="25.5" cy="9.5" r="1.5"/><circle fill="#9266CC" cx="2" cy="18" r="2"/><circle fill="#5C913B" cx="32.5" cy="19.5" r="1.5"/><circle fill="#5C913B" cx="23.5" cy="31.5" r="1.5"/><circle fill="#FFCC4D" cx="28" cy="4" r="2"/><circle fill="#FFCC4D" cx="32.5" cy="8.5" r="1.5"/><circle fill="#FFCC4D" cx="29.5" cy="12.5" r="1.5"/><circle fill="#FFCC4D" cx="7.5" cy="23.5" r="1.5"/>',
  emoji_trash: '<path fill="#9AAAB4" d="M31.5 4l-1.784 4.542L27.932 4h-4.147l-1.926 4.903L19.932 4h-3.863l-1.926 4.903L12.216 4H8.068L6.284 8.542 4.5 4H2.133l3.735 28.013h24.263L33.867 4H31.5zm-5.642 1.678l2.459 6.425-2.601 6.621-2.457-6.254 2.599-6.792zM18 6.049l2.457 6.42L18 18.723l-2.457-6.254L18 6.049zm-7.858-.371l2.599 6.792-2.457 6.254-2.601-6.621 2.459-6.425zM5.958 16.611l.326-.853 2.549 6.66-1.573 4.004-1.302-9.811zM8.068 32l2.216-5.79L12.5 32H8.068zm3.668-9.582l2.407-6.288 2.406 6.288-2.406 6.126-2.407-6.126zM15.784 32L18 26.21 20.216 32h-4.432zm3.667-9.582l2.406-6.288 2.406 6.288-2.406 6.126-2.406-6.126zM23.5 32l2.216-5.79L27.932 32H23.5zm5.392-5.192l-1.725-4.39 2.549-6.659.411 1.074-1.235 9.975z"/><path fill="#67757F" d="M32 34c0-1.104-.896-2-2-2H6c-1.104 0-2 .896-2 2s.896 2 2 2h24c1.104 0 2-.896 2-2zm4-32c0-1.105-.896-2-2-2H2C.896 0 0 .896 0 2c0 1.105.896 2 2 2h32c1.104 0 2-.895 2-2z"/>',
  emoji_package: '<path fill="#662113" d="M4 11v12.375c0 2.042 1.093 2.484 1.093 2.484l11.574 9.099C18.489 36.39 18 33.375 18 33.375V22L4 11z"/><path fill="#C1694F" d="M32 11v12.375c0 2.042-1.063 2.484-1.063 2.484s-9.767 7.667-11.588 9.099C17.526 36.39 18 33.375 18 33.375V22l14-11z"/><path fill="#D99E82" d="M19.289.5c-.753-.61-1.988-.61-2.742 0L4.565 10.029c-.754.61-.754 1.607 0 2.216l12.023 9.646c.754.609 1.989.609 2.743 0l12.104-9.73c.754-.609.754-1.606 0-2.216L19.289.5z"/><path fill="#D99E82" d="M18 35.75c-.552 0-1-.482-1-1.078V21.745c0-.596.448-1.078 1-1.078.553 0 1 .482 1 1.078v12.927c0 .596-.447 1.078-1 1.078z"/><path fill="#99AAB5" d="M28 18.836c0 1.104.104 1.646-1 2.442l-2.469 1.878c-1.104.797-1.531.113-1.531-.992v-2.961c0-.193-.026-.4-.278-.608C20.144 16.47 10.134 8.519 8.31 7.051l4.625-3.678c1.266.926 10.753 8.252 14.722 11.377.197.156.343.328.343.516v3.57z"/><path fill="#CCD6DD" d="M27.656 14.75C23.688 11.625 14.201 4.299 12.935 3.373l-1.721 1.368-2.904 2.31c1.825 1.468 11.834 9.419 14.412 11.544.151.125.217.25.248.371L27.903 15c-.06-.087-.146-.171-.247-.25z"/><path fill="#CCD6DD" d="M28 18.836v-3.57c0-.188-.146-.359-.344-.516-3.968-3.125-13.455-10.451-14.721-11.377l-2.073 1.649c3.393 2.669 12.481 9.681 14.86 11.573.256.204.278.415.278.608v4.836l1-.761c1.104-.797 1-1.338 1-2.442z"/><path fill="#E1E8ED" d="M27.656 14.75C23.688 11.625 14.201 4.299 12.935 3.373l-2.073 1.649c3.393 2.669 12.481 9.681 14.86 11.573.037.029.06.059.087.088L27.903 15c-.06-.087-.146-.171-.247-.25z"/>',
};
MK.forEach(function (m) {
  if (m.emoji && MK_EMOJI_SVG[m.id]) m.svg = MK_EMOJI_SVG[m.id];
});
;

// Category labels for the picker modal
var MK_CATS = {
  shape:     { es: 'Formas',          en: 'Shapes' },
  emoji:     { es: 'Emojis',          en: 'Emojis' },
  transport: { es: 'Transporte',      en: 'Transport' },
  places:    { es: 'Lugares',         en: 'Places' },
  nature:    { es: 'Naturaleza',      en: 'Nature' },
  activity:  { es: 'Actividades',     en: 'Activities' },
  symbol:    { es: 'Símbolos',        en: 'Symbols' },
  arrow:     { es: 'Flechas',         en: 'Arrows' },
  infra:     { es: 'Infraestructura', en: 'Infrastructure' },
  misc:      { es: 'Varios',          en: 'Miscellaneous' },
  telecom:   { es: 'Telecomunicaciones', en: 'Telecommunications' },
};

// Quick-access defaults (shown in compact row)
var MK_DEFAULTS = ['circle','pin','square','star','emoji_pin','emoji_star','emoji_heart'];

// ── Parse area string (e.g. "~18.5M ha", "~424,000 ha") to numeric hectares ──
function _parseArea(str) {
  if (!str || typeof str !== 'string') return 0;
  var s = str.replace(/[~, ]/g, '').toLowerCase();
  var m;
  if ((m = s.match(/^([\d.]+)m(?:ha)?$/))) return parseFloat(m[1]) * 1000000;
  if ((m = s.match(/^([\d.]+)k(?:ha)?$/))) return parseFloat(m[1]) * 1000;
  if ((m = s.match(/^([\d.]+)ha$/))) return parseFloat(m[1]);
  return 0;
}

// ── Compute emoji marker size (px) from area in hectares ──
function _emojiSizeFromArea(ha) {
  if (ha >= 10000000) return 66;  // Gigafire
  if (ha >= 1000000)  return 58;  // Mega
  if (ha >= 100000)   return 50;  // Large
  if (ha >= 10000)    return 42;  // Medium
  return 34;                       // Small
}

// ── Die-cut emoji sticker (double contour: legend-color ring + white halo) ──
// Renders once per (emoji, color, size) and caches the PNG data URL.
var _emojiStickerCache = {};
function _emojiStickerDataURL(ch, color, sz) {
  if (typeof document === 'undefined') return '';
  var dpr = Math.min(window.devicePixelRatio || 1, 2);
  var key = ch + '|' + color + '|' + sz + '|' + dpr;
  if (_emojiStickerCache[key] !== undefined) return _emojiStickerCache[key];
  var emojiPx = sz * 0.78;
  var cssFont = 'px Apple Color Emoji, Segoe UI Emoji, Noto Color Emoji, sans-serif';
  var canvas = document.createElement('canvas');
  canvas.width = Math.round(sz * dpr);
  canvas.height = Math.round(sz * dpr);
  var ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  var cx = sz / 2, cy = sz / 2;
  function tint(col) {
    var c = document.createElement('canvas');
    c.width = sz; c.height = sz;
    var g = c.getContext('2d');
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = emojiPx + cssFont;
    g.fillStyle = '#000';
    try { g.fillText(ch, cx, cy); } catch (e) {}
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = col;
    g.fillRect(0, 0, sz, sz);
    return c;
  }
  function dilate(img, r) {
    var n = Math.max(20, Math.round(r * 8));
    for (var i = 0; i < n; i++) {
      var a = (i / n) * Math.PI * 2;
      ctx.drawImage(img, Math.cos(a) * r, Math.sin(a) * r);
    }
  }
  dilate(tint('#ffffff'), emojiPx * 0.106);
  dilate(tint(color || '#ffffff'), emojiPx * 0.0625);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = emojiPx + cssFont;
  try { ctx.fillText(ch, cx, cy); } catch (e) {}
  var url = '';
  try { url = canvas.toDataURL('image/png'); } catch (e) {}
  _emojiStickerCache[key] = url;
  return url;
}

// ═══════════════════════════════════════════════════════════════
// MAKE MARKER ICON — renders colored map marker
// ═══════════════════════════════════════════════════════════════
function makeMarkerIcon(color, type, emojiSize) {
  var def = _mkFind(type);
  var svg, size = [24, 24], anchor = [12, 12], popup = [0, -14];

  // Emoji markers: die-cut sticker (legend-color ring + white halo, AGENTS.md §9)
  if (def && def.emoji) {
    var sz = emojiSize || 50;
    var stickerUrl = _emojiStickerDataURL(def.e, color, sz);
    if (stickerUrl) {
      svg = '<img src="' + stickerUrl + '" width="' + sz + '" height="' + sz
        + '" alt="" draggable="false" style="display:block;filter:drop-shadow(0 3px 6px rgba(0,0,0,0.2));">';
    } else {
      var fs = Math.max(10, Math.round(sz * 0.8));
      svg = '<div style="display:flex;align-items:center;justify-content:center;width:' + sz
        + 'px;height:' + sz + 'px;font-size:' + fs + 'px;line-height:1;">' + def.e + '</div>';
    }
    return L.divIcon({ html: svg, className: '', iconSize: [sz, sz], iconAnchor: [sz/2, sz/2], popupAnchor: [0, -sz/2 - 4] });
  }

  // Basic shapes: custom full-shape SVGs
  if (def && def.shape) {
    return _mkShapeIcon(color, type);
  }

  // POI icons: colored circle + white icon path
  var path = def ? def.p : '';
  if (!path) return _mkShapeIcon(color, 'pin'); // fallback

  svg = '<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28">'
    + '<circle cx="14" cy="14" r="13" fill="' + color + '" stroke="white" stroke-width="2"/>'
    + '<g transform="translate(4.5,4.5) scale(0.79)" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'
    + '<path d="' + path + '"/></g></svg>';
  size = [28, 28]; anchor = [14, 14]; popup = [0, -16];

  return L.divIcon({ html: svg, className: '', iconSize: size, iconAnchor: anchor, popupAnchor: popup });
}

// Renders basic shape icons (pin, circle, square, etc.)
function _mkShapeIcon(color, type) {
  var svg, size = [24,24], anchor = [12,12], popup = [0,-14];
  switch(type) {
    case 'pin':
      svg='<svg xmlns="http://www.w3.org/2000/svg" width="24" height="32" viewBox="0 0 24 32"><path d="M12 0C7.13 0 3 4.13 3 9c0 7.25 9 23 9 23s9-15.75 9-23c0-4.87-4.13-9-9-9z" fill="'+color+'" stroke="white" stroke-width="1.5"/><circle cx="12" cy="9" r="3.5" fill="white"/></svg>';
      size=[24,32];anchor=[12,32];popup=[0,-28]; break;
    case 'circle':
      svg='<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="'+color+'" stroke="white" stroke-width="2"/></svg>'; break;
    case 'square':
      svg='<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="3" fill="'+color+'" stroke="white" stroke-width="2"/></svg>'; break;
    case 'diamond':
      svg='<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="2" transform="rotate(45 12 12)" fill="'+color+'" stroke="white" stroke-width="2"/></svg>'; break;
    case 'triangle':
      svg='<svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" viewBox="0 0 24 24"><polygon points="12,3 22,21 2,21" fill="'+color+'" stroke="white" stroke-width="1.5"/></svg>';
      size=[26,26];anchor=[13,15]; break;
    case 'star':
      svg='<svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" viewBox="0 0 24 24"><polygon points="12,2 15,9 22,9 17,14 19,21 12,17 5,21 7,14 2,9 9,9" fill="'+color+'" stroke="white" stroke-width="1.2"/></svg>';
      size=[26,26];anchor=[13,13]; break;
    case 'hexagon':
      svg='<svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" viewBox="0 0 24 24"><polygon points="12,2 21,7 21,17 12,22 3,17 3,7" fill="'+color+'" stroke="white" stroke-width="1.5"/></svg>';
      size=[26,26];anchor=[13,13]; break;
    case 'cross':
      svg='<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M9 2h6v7h7v6h-7v7H9v-7H2V9h7z" fill="'+color+'" stroke="white" stroke-width="1.2"/></svg>'; break;
    case 'drop':
      svg='<svg xmlns="http://www.w3.org/2000/svg" width="22" height="28" viewBox="0 0 22 28"><path d="M11 0C11 0 0 12 0 18a11 11 0 0022 0C22 12 11 0 11 0z" fill="'+color+'" stroke="white" stroke-width="1.5"/></svg>';
      size=[22,28];anchor=[11,28];popup=[0,-24]; break;
    case 'flag':
      svg='<svg xmlns="http://www.w3.org/2000/svg" width="24" height="28" viewBox="0 0 24 28"><line x1="4" y1="2" x2="4" y2="27" stroke="white" stroke-width="3" stroke-linecap="round"/><line x1="4" y1="2" x2="4" y2="27" stroke="'+color+'" stroke-width="1.5" stroke-linecap="round"/><path d="M4 3L20 7L4 14Z" fill="'+color+'" stroke="white" stroke-width="1.2"/></svg>';
      size=[24,28];anchor=[4,27];popup=[8,-24]; break;
    case 'bolt':
      svg='<svg xmlns="http://www.w3.org/2000/svg" width="24" height="26" viewBox="0 0 24 26"><polygon points="13,1 4,15 11,15 9,25 20,10 13,10" fill="'+color+'" stroke="white" stroke-width="1.3"/></svg>';
      size=[24,26];anchor=[12,13]; break;
    case 'heart':
      svg='<svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" viewBox="0 0 24 24"><path d="M12 21C12 21 3 14 3 8.5A4.5 4.5 0 017.5 4c1.74 0 3.41 1 4.5 2.09C13.09 5 14.76 4 16.5 4A4.5 4.5 0 0121 8.5C21 14 12 21 12 21z" fill="'+color+'" stroke="white" stroke-width="1.3"/></svg>';
      size=[26,26];anchor=[13,22]; break;
    default: return _mkShapeIcon(color,'pin');
  }
  return L.divIcon({ html:svg, className:'', iconSize:size, iconAnchor:anchor, popupAnchor:popup });
}

// ═══════════════════════════════════════════════════════════════
// PREVIEW SVG — for selectors (monochrome, small)
// ═══════════════════════════════════════════════════════════════
function mkPreviewSvg(type) {
  var def = _mkFind(type);
  if (!def) return '';
  if (def.emoji) return '<span class="mk-emoji-preview">' + def.e + '</span>';
  if (def.shape) return _mkShapePreview(type);
  if (!def.p) return '';
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="' + def.p + '"/></svg>';
}

function _mkShapePreview(type) {
  var map = {
    pin:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7z"/><circle cx="12" cy="9" r="2.5" fill="currentColor" stroke="none"/></svg>',
    circle:'<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="12" r="7"/></svg>',
    square:'<svg viewBox="0 0 24 24" fill="currentColor"><rect x="4" y="4" width="16" height="16" rx="3"/></svg>',
    diamond:'<svg viewBox="0 0 24 24" fill="currentColor"><rect x="5" y="5" width="14" height="14" rx="2" transform="rotate(45 12 12)"/></svg>',
    triangle:'<svg viewBox="0 0 24 24" fill="currentColor"><polygon points="12,4 21,20 3,20"/></svg>',
    star:'<svg viewBox="0 0 24 24" fill="currentColor"><polygon points="12,2 15,9 22,9 17,14 19,21 12,17 5,21 7,14 2,9 9,9"/></svg>',
    hexagon:'<svg viewBox="0 0 24 24" fill="currentColor"><polygon points="12,3 20,7 20,17 12,21 4,17 4,7"/></svg>',
    cross:'<svg viewBox="0 0 24 24" fill="currentColor"><path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z"/></svg>',
    drop:'<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C12 2 4 11 4 16a8 8 0 0016 0C20 11 12 2 12 2z"/></svg>',
    flag:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="5" y1="3" x2="5" y2="22"/><path d="M5 3L19 7L5 13Z" fill="currentColor" stroke="none"/></svg>',
    bolt:'<svg viewBox="0 0 24 24" fill="currentColor"><polygon points="13,2 5,14 11,14 9,22 19,9 13,9"/></svg>',
    heart:'<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 21C12 21 3 14 3 8.5A4.5 4.5 0 017.5 4c1.74 0 3.41 1 4.5 2.09C13.09 5 14.76 4 16.5 4A4.5 4.5 0 0121 8.5C21 14 12 21 12 21z"/></svg>',
  };
  return map[type] || '';
}

function _mkFind(type) {
  for (var i = 0; i < MK.length; i++) { if (MK[i].id === type) return MK[i]; }
  return null;
}

// ═══════════════════════════════════════════════════════════════
// MARKER PICKER MODAL — full grid with categories
// ═══════════════════════════════════════════════════════════════
function openMarkerPicker(callback) {
  _mkClosePicker();

  var modal = document.createElement('div');
  modal.id = 'mk-picker-modal';
  modal.className = 'mk-modal-overlay';

  var titleId = 'mk-modal-title';
  var box = '<div class="mk-modal-box" role="dialog" aria-modal="true" aria-labelledby="' + titleId + '">';
  box += '<div class="mk-modal-header"><span id="' + titleId + '">' + (LANG==='en'?'Choose marker':'Elegir marcador') + '</span><button type="button" class="mk-modal-close" aria-label="' + (LANG==='en'?'Close marker picker':'Cerrar selector de marcadores') + '">×</button></div>';

  // Search
  box += '<input type="text" class="mk-modal-search" placeholder="' + (LANG==='en'?'Search...':'Buscar...') + '" oninput="_mkFilterPicker(this.value)">';

  // Grid by category
  box += '<div class="mk-modal-body" id="mk-modal-body">';
  var cats = Object.keys(MK_CATS);
  cats.forEach(function(cat) {
    var label = LANG === 'en' ? MK_CATS[cat].en : MK_CATS[cat].es;
    box += '<div class="mk-modal-cat" data-cat="' + cat + '">';
    box += '<div class="mk-modal-cat-label">' + label + '</div>';
    box += '<div class="mk-modal-grid">';
    MK.forEach(function(m) {
      if (m.cat !== cat) return;
      var title = LANG === 'en' ? m.en : m.es;
      var active = m.id === markerType ? ' active' : '';
      box += '<button type="button" class="mk-modal-btn' + active + '" data-id="' + m.id + '" data-label="' + title.toLowerCase() + '" title="' + title + '" onclick="_mkPick(\'' + m.id + '\')">'
        + mkPreviewSvg(m.id) + '</button>';
    });
    box += '</div></div>';
  });
  box += '</div></div>';

  modal.innerHTML = box;
  document.body.appendChild(modal);

  var search = modal.querySelector('.mk-modal-search');
  var closeBtn = modal.querySelector('.mk-modal-close');
  var focusable = function() {
    return modal.querySelectorAll('button, input, [tabindex]:not([tabindex="-1"])');
  };

  // Store callback
  window._mkPickerCallback = callback || function(id) {
    setMarkerType(id, null);
  };

  modal.addEventListener('click', function(e) {
    if (e.target === modal) _mkClosePicker();
  });
  closeBtn.addEventListener('click', _mkClosePicker);
  modal.addEventListener('keydown', function(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      _mkClosePicker();
      return;
    }
    if (e.key !== 'Tab') return;
    var nodes = focusable();
    if (!nodes.length) return;
    var first = nodes[0];
    var last = nodes[nodes.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  });

  if (search) search.focus();
}

function _mkClosePicker() {
  var modal = document.getElementById('mk-picker-modal');
  if (modal) modal.remove();
}

function _mkPick(id) {
  if (window._mkPickerCallback) window._mkPickerCallback(id);
  _mkClosePicker();
}

function _mkFilterPicker(query) {
  var q = query.toLowerCase().trim();
  var body = document.getElementById('mk-modal-body');
  if (!body) return;
  body.querySelectorAll('.mk-modal-btn').forEach(function(btn) {
    var label = btn.dataset.label || '';
    var id = btn.dataset.id || '';
    btn.style.display = (!q || label.indexOf(q) >= 0 || id.indexOf(q) >= 0) ? '' : 'none';
  });
  // Hide empty categories
  body.querySelectorAll('.mk-modal-cat').forEach(function(cat) {
    var visible = cat.querySelectorAll('.mk-modal-btn:not([style*="display: none"])');
    cat.style.display = visible.length ? '' : 'none';
  });
}

// ═══════════════════════════════════════════════════════════════
// COMPACT MARKER ROW BUILDER (6 defaults + "+" button)
// ═══════════════════════════════════════════════════════════════
function _buildMkRow(container, onPick) {
  var html = '';
  MK_DEFAULTS.forEach(function(id) {
    var active = id === markerType ? ' active' : '';
    var def = _mkFind(id);
    var title = def ? (LANG === 'en' ? def.en : def.es) : id;
    html += '<div class="marker-opt' + active + '" data-mtype="' + id + '" title="' + title + '">'
      + mkPreviewSvg(id) + '</div>';
  });
  html += '<div class="marker-opt mk-more-btn" title="' + (LANG === 'en' ? 'More markers' : 'Más marcadores') + '">+</div>';
  container.innerHTML = html;
  container.querySelectorAll('.marker-opt:not(.mk-more-btn)').forEach(function(opt) {
    opt.onclick = function() {
      container.querySelectorAll('.marker-opt').forEach(function(o) { o.classList.remove('active'); });
      opt.classList.add('active');
      onPick(opt.dataset.mtype);
    };
  });
  container.querySelector('.mk-more-btn').onclick = function() {
    openMarkerPicker(function(id) {
      onPick(id);
      container.querySelectorAll('.marker-opt').forEach(function(o) {
        o.classList.toggle('active', o.dataset.mtype === id);
      });
    });
  };
}
