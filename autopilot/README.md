# Autopilot

Esta carpeta contiene la **configuración versionada del autopilot**:

```text
autopilot/
├── README.md              # este archivo
├── CHARTER.md             # estrategia de producto a largo plazo
├── agents/*.md            # prompts = única fuente de verdad
├── monthly/               # directiva operativa mensual
│   ├── README.md
│   ├── TEMPLATE.md
│   ├── current.md
│   └── <YYYY-MM>.md
└── reports/monthly/*.md   # informes canónicos
```

El loop del iMac sincroniza los prompts de `agents/*.md` a
`~/autopilot/agents/` y `~/.config/opencode/agents/` al inicio de cada
ejecución. El **sistema que ejecuta esos agentes vive únicamente en el iMac**,
en `~/autopilot` (no es un repo): loop, configuración real, scripts, panel, bot
de Telegram y datos crudos. Nada de eso se versiona aquí.

## Agentes

- `agents/autopilot.md` — trabaja la primera tarea `- [ ]` en la rama de trabajo `autopilot/work`; implementa, ejecuta tests y commitea. El **loop** (no el agente) decide cuándo aterrizar en `main`.

## Modelo de rama de trabajo (loop)

El trabajo parcial **nunca** se empuja a `main`. El loop mantiene una única rama
`autopilot/work`:

- Al empezar cada ciclo: crea/recupera `autopilot/work`, **mergea `main` dentro
  de la rama** (nunca al revés todavía) y deja al agente trabajar en ella.
- Los archivos meta/generados (`BACKLOG.md`, `site/tasks.html`, changelog,
  sitemap, landings) son de `main`: se descartan de la rama y se regeneran al
  aterrizar, para evitar conflictos.
- Si la tarea **no** está terminada (el agente no incluye `Autopilot-Done: yes`
  en su último commit), solo se hace *checkpoint*: se empuja la rama y `main`
  queda intacto. El siguiente ciclo retoma la misma rama.
- Si la tarea **termina**, el loop valida la rama (misma batería que CI), hace
  fast-forward de `main`, marca el BACKLOG, regenera la página y hace el único
  push a `main`. Después espera el CI y despliega; si el CI falla, conserva la
  rama y añade una tarea de arreglo.
- El estado (tarea + fase `work|done`) vive en `~/autopilot/state/<repo>.json`,
  fuera del repo, para reanudar sin ensuciar `main`.
- `agents/mapmaker.md` — crea mapas nuevos (pipelina dato real → Firestore).
- `agents/ideator.md` — audita la galería y propone tareas en `BACKLOG.md`.
- `agents/reviewer.md` — subagente que revisa `git diff` sin modificar (`agents/chat.md` vive solo en el iMac).
- `agents/blogger.md` — escribe cada día una pieza bilingüe de News (ES/EN) en `site/news/<slug>/` y `site/en/news/<slug>/` con un mapa interactivo. La primera ejecución de cada mes escribe el informe mensual de estado.

## Ciclo mensual

El mes se cierra en la **primera ejecución de News del último día del mes**
(07:00). Si falla, se genera el informe completo del mes anterior en los días
1-3 como fallback. El cierre del último día es provisional (datos hasta la mañana);
el fallback de los días 1-3 usa el mes completo. El `blogger` genera:

1. `autopilot/reports/monthly/<YYYY-MM>.md` — informe canónico del mes cerrado.
2. Un artículo público ES/EN, como primera tarjeta de News, con gráficas y una
   versión resumida para dirección. Se registra en `site/news/posts.json` con
   `type: "report"` y `mapSlug: null` para que el loop valide la publicación.

Después, en el primer ciclo del día 1 (o en los dos días siguientes si el
informe falla), `autopilot` lee el informe del mes anterior **antes de tocar el
BACKLOG**, escribe `autopilot/monthly/current.md` en la rama de trabajo (aterriza
en `main` al completarse la tarea) para que `ideator`, `mapmaker`, `blogger` y
`reviewer` lo lean en su siguiente ejecución. Si el informe falta, `autopilot`
no lo inventa: usa la directiva
anterior y deja constancia.

El loop ya ejecuta `blogger` antes que `autopilot` en cada ciclo; **ese orden es
obligatorio el día 1**. No hace falta cambiar `run_loop.sh`.

Los scripts y formatos están en `reports/monthly/README.md` y
`monthly/README.md`. Las métricas se generan con
`node scripts/tools/monthly-report-metrics.js`.

## News diario (en el iMac)

El loop `~/autopilot/run_loop.sh` se ejecuta a las **07:00, 13:00, 19:00 y
01:00**. El primer trabajo de cada ciclo es el News del día (o el informe mensual el
último día del mes): se intenta a las 07:00 y, si falta, se reintenta a las
13:00 y a las 19:00 (máximo 3 intentos).
No hay runner ni LaunchAgent propios del blog. Instrucciones completas en
`autopilot/agents/blogger.md`.

## Configuración (en el iMac)

La configuración real —modelo, intervalos y `telegram.botToken` /
`telegram.ownerChatId`— está en `~/autopilot/config.json` del iMac y **no se
versiona** (contiene datos personales). El modelo se define **solo** ahí; el
loop lo lee y lo pasa a todos los agentes con `--model`.

## Pistas editoriales y material preparado

- `autopilot/pista-editorial.md` es la **pista puntual del día** que lee
  `blogger` antes de elegir tema y formato. Solo se aplica si su encabezado
  `fecha: AAAA-MM-DD` coincide con la fecha de ejecución; se sustituye cada vez
  que se prepara una pieza nueva. Puede fijar tema, enfoque, formato y
  extensión, y autorizar excepciones puntuales (por ejemplo, publicar sin mapa).
- `autopilot/pistas/<AAAA-MM-DD>/` guarda el **material preparado** para esa
  pieza: páginas ES/EN listas para copiar a `site/`, ilustración, snippets de
  integración (índices, `posts.json`, `sitemap.xml`), previsualización
  autocontenida e instrucciones de publicación en su `README.md`. El agente
  `blogger` integra, valida y publica en `main`; el material de la carpeta no se
  publica tal cual.
