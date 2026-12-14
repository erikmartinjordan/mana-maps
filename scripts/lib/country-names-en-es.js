'use strict';

// ── country-names-en-es.js ───────────────────────────────────────
// Diccionario EN → ES de países y territorios usado por los generadores de
// mapas y por la auditoría (AGENTS.md §4: contenido visible en español).
//
// La fuente única vive en `site/js/toponyms.js` porque el PDF del estudio y la
// galería también lo necesitan en el navegador. Este módulo solo reexporta esa
// API para no mantener dos listas que se desincronicen.

module.exports = require('../../site/js/toponyms.js');
