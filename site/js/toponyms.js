// ── toponyms.js ─ Diccionario EN → ES y abreviaturas de topónimos.
// Lo comparten el navegador (PDF del estudio, galería) y los scripts de Node
// (`scripts/lib/country-names-en-es.js` reexporta este módulo), de modo que la
// lista de países y sus abreviaturas vive en un único sitio.
//
// Solo incluye los nombres cuya etiqueta española difiere del inglés: las
// formas idénticas (Chile, China, Argentina…) no necesitan traducción. Las
// claves extra (United States, Czechia, West Bank, Ivory Coast…) son alias de
// las fuentes OWID/Ember/Natural Earth para casar etiquetas.
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ManaToponyms = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var COUNTRY_NAMES_EN_ES = {
    "Afghanistan": "Afganistán",
    "Algeria": "Argelia",
    "Antigua and Barbuda": "Antigua y Barbuda",
    "Azerbaijan": "Azerbaiyán",
    "Bahrain": "Baréin",
    "Bangladesh": "Bangladés",
    "Belarus": "Bielorrusia",
    "Belgium": "Bélgica",
    "Belize": "Belice",
    "Benin": "Benín",
    "Bermuda": "Bermudas",
    "Bhutan": "Bután",
    "Bosnia and Herzegovina": "Bosnia y Herzegovina",
    "Botswana": "Botsuana",
    "Brazil": "Brasil",
    "Brunei": "Brunéi",
    "Burma": "Birmania",
    "Cambodia": "Camboya",
    "Cameroon": "Camerún",
    "Canada": "Canadá",
    "Cape Verde": "Cabo Verde",
    "Central African Republic": "República Centroafricana",
    "Comoros": "Comoras",
    "Congo": "República del Congo",
    "Côte d'Ivoire": "Costa de Marfil",
    "Croatia": "Croacia",
    "Curaçao": "Curazao",
    "Cyprus": "Chipre",
    "Czech Republic": "República Checa",
    "Czechia": "República Checa",
    "Democratic Republic of Congo": "República Democrática del Congo",
    "Democratic Republic of the Congo": "República Democrática del Congo",
    "Denmark": "Dinamarca",
    "Djibouti": "Yibuti",
    "Dominican Republic": "República Dominicana",
    "East Timor": "Timor Oriental",
    "Egypt": "Egipto",
    "Equatorial Guinea": "Guinea Ecuatorial",
    "eSwatini": "Suazilandia",
    "Ethiopia": "Etiopía",
    "Falkland Islands": "Islas Malvinas",
    "Federated States of Micronesia": "Estados Federados de Micronesia",
    "Fiji": "Fiyi",
    "Finland": "Finlandia",
    "France": "Francia",
    "French Southern and Antarctic Lands": "Tierras Australes y Antárticas Francesas",
    "Gabon": "Gabón",
    "Germany": "Alemania",
    "Greece": "Grecia",
    "Greenland": "Groenlandia",
    "Grenada": "Granada",
    "Guinea-Bissau": "Guinea-Bisáu",
    "Haiti": "Haití",
    "Hungary": "Hungría",
    "Iceland": "Islandia",
    "Iran": "Irán",
    "Iraq": "Irak",
    "Ireland": "Irlanda",
    "Italy": "Italia",
    "Ivory Coast": "Costa de Marfil",
    "Japan": "Japón",
    "Jordan": "Jordania",
    "Kazakhstan": "Kazajistán",
    "Kenya": "Kenia",
    "Kyrgyzstan": "Kirguistán",
    "Latvia": "Letonia",
    "Lebanon": "Líbano",
    "Lesotho": "Lesoto",
    "Libya": "Libia",
    "Lithuania": "Lituania",
    "Luxembourg": "Luxemburgo",
    "Macedonia": "Macedonia del Norte",
    "Malawi": "Malaui",
    "Malaysia": "Malasia",
    "Maldives": "Maldivas",
    "Mali": "Malí",
    "Marshall Islands": "Islas Marshall",
    "Mauritius": "Mauricio",
    "Mexico": "México",
    "Moldova": "Moldavia",
    "Monaco": "Mónaco",
    "Morocco": "Marruecos",
    "Myanmar": "Birmania",
    "Netherlands": "Países Bajos",
    "New Caledonia": "Nueva Caledonia",
    "New Zealand": "Nueva Zelanda",
    "Niger": "Níger",
    "North Korea": "Corea del Norte",
    "North Macedonia": "Macedonia del Norte",
    "Northern Cyprus": "República Turca del Norte de Chipre",
    "Norway": "Noruega",
    "Oman": "Omán",
    "Pakistan": "Pakistán",
    "Palau": "Palaos",
    "Palestine": "Palestina",
    "Panama": "Panamá",
    "Papua New Guinea": "Papúa Nueva Guinea",
    "Peru": "Perú",
    "Philippines": "Filipinas",
    "Poland": "Polonia",
    "Qatar": "Catar",
    "Republic of Serbia": "Serbia",
    "Republic of the Congo": "República del Congo",
    "Romania": "Rumania",
    "Russia": "Rusia",
    "Rwanda": "Ruanda",
    "Saint Kitts and Nevis": "San Cristóbal y Nieves",
    "Saint Lucia": "Santa Lucía",
    "Saint Vincent and the Grenadines": "San Vicente y las Granadinas",
    "São Tomé and Principe": "Santo Tomé y Príncipe",
    "São Tomé and Príncipe": "Santo Tomé y Príncipe",
    "Saudi Arabia": "Arabia Saudita",
    "Sierra Leone": "Sierra Leona",
    "Singapore": "Singapur",
    "Slovakia": "Eslovaquia",
    "Slovenia": "Eslovenia",
    "Solomon Islands": "Islas Salomón",
    "Somaliland": "Somalilandia",
    "South Africa": "Sudáfrica",
    "South Korea": "Corea del Sur",
    "South Sudan": "Sudán del Sur",
    "Spain": "España",
    "Sudan": "Sudán",
    "Suriname": "Surinam",
    "Swaziland": "Suazilandia",
    "Sweden": "Suecia",
    "Switzerland": "Suiza",
    "Syria": "Siria",
    "Taiwan": "Taiwán",
    "Tajikistan": "Tayikistán",
    "Thailand": "Tailandia",
    "The Bahamas": "Bahamas",
    "Timor-Leste": "Timor Oriental",
    "Trinidad and Tobago": "Trinidad y Tobago",
    "Tunisia": "Túnez",
    "Turkey": "Turquía",
    "Turkiye": "Turquía",
    "Turkmenistan": "Turkmenistán",
    "Ukraine": "Ucrania",
    "United Arab Emirates": "Emiratos Árabes Unidos",
    "United Kingdom": "Reino Unido",
    "United Republic of Tanzania": "Tanzania",
    "United States": "Estados Unidos",
    "United States of America": "Estados Unidos",
    "Uzbekistan": "Uzbekistán",
    "Vatican": "Ciudad del Vaticano",
    "Vatican City": "Ciudad del Vaticano",
    "West Bank": "Palestina",
    "Western Sahara": "Sahara Occidental",
    "Zimbabwe": "Zimbabue"
  };

  // Abreviaturas editoriales de topónimos largos. No es truncado: cada forma
  // está pensada para leerse igual de bien en una etiqueta de mapa y en una
  // tabla («Rep. Dem. del Congo», no «República Democrática del…»). Solo se
  // aplican a nombres de lugar, nunca a una clave de datos del usuario.
  var TOPONYM_ABBREVIATIONS = {
    "República Democrática del Congo": "Rep. Dem. del Congo",
    "República del Congo": "Rep. del Congo",
    "República Centroafricana": "Rep. Centroafricana",
    "República Dominicana": "Rep. Dominicana",
    "República Turca del Norte de Chipre": "Rep. Turca del Norte de Chipre",
    "Estados Federados de Micronesia": "Est. Fed. de Micronesia",
    "Estados Unidos de América": "Estados Unidos",
    "Emiratos Árabes Unidos": "Emiratos Á. Unidos",
    "Tierras Australes y Antárticas Francesas": "Tierras Australes y Antárticas Fr.",
    "Bosnia y Herzegovina": "Bosnia y Herz.",
    "San Vicente y las Granadinas": "San Vicente y Granadinas"
  };

  // Campos que el editor pinta como nombre visible del elemento. «name» es la
  // etiqueta fuente de Natural Earth (en inglés) en la mayoría de coropletas.
  var VISIBLE_LABEL_FIELDS = ['_manaName', 'País'];
  var SOURCE_NAME_FIELDS = ['name', 'Name', 'NAME'];

  // Devuelve la etiqueta española de un topónimo inglés, o null si no es un
  // país/territorio del diccionario (incluye los que no cambian de nombre).
  function toSpanishCountryName(name) {
    if (typeof name !== 'string') return null;
    var key = name.trim();
    if (!key) return null;
    return Object.prototype.hasOwnProperty.call(COUNTRY_NAMES_EN_ES, key)
      ? COUNTRY_NAMES_EN_ES[key]
      : null;
  }

  // Abrevia un nombre de lugar largo con la tabla editorial. Los nombres
  // cortos se dejan intactos: abreviar «Mali» o «Chad» no aportaría nada.
  function abbreviateToponym(name, minLength) {
    if (typeof name !== 'string') return name;
    var key = name.replace(/\s+/g, ' ').trim();
    if (!key) return key;
    var min = typeof minLength === 'number' ? minLength : 20;
    if (key.length < min) return key;
    return TOPONYM_ABBREVIATIONS[key] || key;
  }

  function findEnglishToponyms(props) {
    if (!props || typeof props !== 'object') return [];
    var found = [];
    var hasVisible = VISIBLE_LABEL_FIELDS.some(function (f) {
      return typeof props[f] === 'string' && props[f].trim();
    });
    var fields = hasVisible ? VISIBLE_LABEL_FIELDS : ['name'];
    for (var i = 0; i < fields.length; i++) {
      var field = fields[i];
      var value = props[field];
      var es = toSpanishCountryName(value);
      if (es && es !== value.trim()) found.push({ field: field, value: value, spanish: es });
    }
    return found;
  }

  // Idioma del mapa: el explícito, el global de la página o el <html lang>.
  function isSpanish(lang) {
    var raw = lang;
    if (raw == null || raw === '') {
      try { if (typeof LANG !== 'undefined' && LANG) raw = LANG; } catch (e) {}
    }
    if (raw == null || raw === '') {
      try {
        if (typeof document !== 'undefined' && document.documentElement && document.documentElement.lang) {
          raw = document.documentElement.lang;
        }
      } catch (e) {}
    }
    return !(typeof raw === 'string' && /^en\b/i.test(raw.trim()));
  }

  // Traduce un topónimo de país si el mapa está en español. Los nombres que no
  // son países (ciudades, ríos, picos) se devuelven intactos.
  function localizeToponym(value, lang) {
    if (typeof value !== 'string') return value;
    var text = value.replace(/\s+/g, ' ').trim();
    if (!text || !isSpanish(lang)) return text;
    return toSpanishCountryName(text) || text;
  }

  // Nombre visible de una feature, compartido por el editor, el globo, la
  // galería, la imagen para compartir y el PDF. Prioridad `_manaName` → `País`
  // → `Nombre` → `name` fuente; en español traduce los topónimos ingleses y
  // abrevia los nombres largos («Rep. Dem. del Congo»). `opts.line` exime a
  // ríos/rutas (su nombre propio no es el de un país) y `opts.abbreviate:false`
  // devuelve el nombre completo para títulos y popups.
  function featureLabel(props, lang, opts) {
    props = (props && typeof props === 'object') ? props : {};
    opts = opts || {};
    var fields = ['_manaName', 'País', 'Pais', 'Nombre'];
    var value = '';
    for (var i = 0; i < fields.length; i++) {
      if (typeof props[fields[i]] === 'string' && props[fields[i]].trim()) {
        value = props[fields[i]];
        break;
      }
    }
    if (!value) {
      for (var j = 0; j < SOURCE_NAME_FIELDS.length; j++) {
        if (typeof props[SOURCE_NAME_FIELDS[j]] === 'string' && props[SOURCE_NAME_FIELDS[j]].trim()) {
          value = props[SOURCE_NAME_FIELDS[j]];
          break;
        }
      }
    }
    if (!value) return '';
    value = value.replace(/\s+/g, ' ').trim();
    if (!opts.line) value = localizeToponym(value, lang);
    if (opts.abbreviate !== false) value = abbreviateToponym(value);
    return value;
  }

  return {
    COUNTRY_NAMES_EN_ES: COUNTRY_NAMES_EN_ES,
    TOPONYM_ABBREVIATIONS: TOPONYM_ABBREVIATIONS,
    VISIBLE_LABEL_FIELDS: VISIBLE_LABEL_FIELDS,
    SOURCE_NAME_FIELDS: SOURCE_NAME_FIELDS,
    toSpanishCountryName: toSpanishCountryName,
    abbreviateToponym: abbreviateToponym,
    findEnglishToponyms: findEnglishToponyms,
    isSpanish: isSpanish,
    localizeToponym: localizeToponym,
    featureLabel: featureLabel
  };
}));
