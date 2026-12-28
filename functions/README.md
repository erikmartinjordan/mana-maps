# Functions · Proxy de IA (AI-17)

`aiProxy` es una Cloud Function v2 (`onRequest`) que centraliza las llamadas de
Maña AI cuando el usuario elige el proveedor **Maña AI (servidor)** en
`⚙ Configurar IA`. La clave del proveedor vive en el servidor; el navegador
solo envía el ID token de Firebase Auth y los mensajes/herramientas.

## Contrato

- `POST /aiProxy` con `Authorization: Bearer <Firebase ID token>` y JSON
  `{ messages, tools, max_tokens, temperature, stream }`.
- Responde SSE (`text/event-stream`) en formato OpenAI-compatible (también para
  Anthropic) o JSON si `stream: false`.
- La clave nunca aparece en respuestas, cabeceras ni logs; los errores del
  proveedor se sanean y no se reenvían en bruto.
- Cuota diaria atómica por `uid` en Firestore: colección `aiQuota`, documento
  `<uid>` con `{ date, count, limit }`. Al cambiar el día UTC se reinicia.
  Valores por defecto: 20 peticiones/día (free) y 100/día (claim `pro: true`
  en el ID token). Configurables con `AI_DAILY_LIMIT_FREE` y
  `AI_DAILY_LIMIT_PRO`.
- Al agotar la cuota responde `429` con `X-AI-Error: quota_exceeded` y
  `Retry-After`; el cliente muestra un mensaje traducido y no hace reintentos.
- CORS restringido a `maña.com`/`xn--maa-8ma.com`, localhost y orígenes
  extra en `AI_PROXY_ALLOWED_ORIGINS` (lista separada por comas).
- Las reglas de Firestore no necesitan cambios: el Admin SDK ignora las
  reglas y `aiQuota` no tiene `match` público (denegado por defecto).

## Despliegue

```bash
cd functions && npm install
firebase functions:secrets:set ANTHROPIC_API_KEY
firebase functions:secrets:set OPENAI_API_KEY
firebase deploy --only functions:aiProxy
```

Configuración opcional (variables de entorno de la función):
`AI_PROVIDER=anthropic|openai`, `AI_MODEL_ANTHROPIC`, `AI_MODEL_OPENAI`,
`AI_PROXY_REGION` (por defecto `us-central1`), `AI_PROXY_ALLOWED_ORIGINS`,
`AI_DAILY_LIMIT_FREE`, `AI_DAILY_LIMIT_PRO`.

`firebase.json` debe incluir `"functions": { "source": "functions" }` (el
archivo está ignorado por git en este repo).

## Cliente

En `site/js/chat.js`:

- Proveedor `mana` = proxy central. No guarda ni envía clave; obtiene el ID
  token con `firebase.auth().currentUser.getIdToken()` (o `signInAnonymously`
  si no hay sesión) y llama a `https://<region>-<projectId>.cloudfunctions.net/aiProxy`.
  Se puede sobrescribir con `window.MANA_AI_PROXY_URL` o
  `window.MANA_AI_PROXY_FUNCTION`.
- Proveedores `openai`, `anthropic`, `groq`, `together` y `custom` siguen
  siendo **BYO-key** (clave propia en `localStorage`/`sessionStorage`).

## Tests

La lógica pura está en `ai-proxy-core.js` y se prueba en
`tests/predeploy/ai-proxy-functions.spec.js`; no requiere emuladores ni
credenciales.
