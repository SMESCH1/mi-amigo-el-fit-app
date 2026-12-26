# Mi amigo el fit

Tracker personal de comidas, metas de calorías y macros, agua, peso y medidas. Es una PWA pensada para el teléfono, de un solo usuario y self-hosted. Lo que la distingue de otras apps parecidas es la carga por texto libre: se escribe "2 empanadas de carne y una coca de 500" y un LLM lo separa en alimentos, estima los gramos y lo empareja con la base de alimentos. El resultado entra al diario marcado como "sin revisar".

Esta es una copia pública del repositorio de trabajo, sin historial. Qué se sacó y por qué está en [Qué no incluye esta copia](#qué-no-incluye-esta-copia).

## Qué hace

- **Diario:** cinco comidas por día, con kcal y macros por entrada, comidas guardadas y "copiar la de ayer".
- **Cuatro formas de cargar:** buscar en la base, escanear un código de barras (Open Food Facts), escribir texto libre o usar una comida guardada.
- **Foto de la etiqueta nutricional:** el LLM lee la tabla y precarga el alta de un alimento propio. El alimento lo crea el usuario después de revisarlo.
- **Metas:** calculadora con Mifflin-St Jeor y, opcionalmente, una charla con el LLM que propone kcal, proteína, grasa y agua dentro de rangos que valida el servidor.
- **Gasto medido (TDEE adaptativo):** con varias semanas de pesajes y de comidas registradas, la app estima el gasto real con la tendencia del peso ([ADR-0012](docs/adr/0012-tdee-adaptativo.md)).
- **"¿Qué como?" y resumen semanal:** dos tareas más que resuelve el LLM, con lo que falta del día o con las estadísticas de la semana.
- **Agua, peso y medidas,** con media móvil y gráfico.
- **Avisos por Web Push** desde el worker, y backup en línea de la base SQLite.

## Cómo interpreta y registra el LLM

```
texto libre ──► server action ──► llm_jobs (SQLite, estado pending)
                                        │
                     worker (proceso aparte, sondea la cola)
                                        │
                 1ª llamada: separar en ítems (nombre, gramos, estimación por 100 g)
                                        │
                 búsqueda en la base: hasta 5 candidatos por ítem (FTS5)
                                        │
                 2ª llamada: elegir un candidato por ítem, o "ninguno"
                                        │
        entradas del diario en "sin_revisar"  ◄── el usuario confirma o corrige
```

- **Dos llamadas en vez de una** ([ADR-0006](docs/adr/0006-texto-libre-en-dos-llamadas.md)). La primera separa el texto en ítems, con cantidad, gramos y una estimación de respaldo por 100 g. Después la app busca candidatos en la base. La segunda llamada elige uno por ítem o responde que ninguno coincide. Si el alimento existe en la base, los macros salen de ahí y no del modelo.
- **Sin herramientas.** El modelo no consulta la base ni escribe en ella. Devuelve JSON, que se valida con schemas de zod y se acota en el código (`src/llm/schemas.ts`, `src/llm/process-job.ts`). Un id de candidato que no estaba en la lista se descarta.
- **El texto del usuario es dato.** Va delimitado en el prompt y se limpia antes (`src/llm/prompts.ts`). Ninguna garantía de seguridad depende de una instrucción del prompt.
- **Cola con reintentos.** Los errores transitorios (límite de uso, red, timeout) se reintentan con backoff hasta 24 horas. Los que no se arreglan reintentando fallan en el momento y se ven en el diario (`src/llm/jobs.ts`, `src/worker/run.ts`).
- **Lo confirmado se aprende.** Una estimación confirmada pasa a ser un alimento verificado, y lo que el usuario corrige queda como otro nombre del alimento. Los atajos ("lo mismo que ayer", el nombre de una comida guardada) se resuelven sin llamar al modelo ([ADR-0013](docs/adr/0013-atajos-del-texto-libre-al-crear.md)).

### Modelo y proveedor

- La interfaz es `LlmProvider` (`src/llm/provider.ts`), con dos implementaciones: `ClaudeCliProvider` y `FakeProvider` (tests y E2E).
- `ClaudeCliProvider` ejecuta **Claude Code en modo no interactivo (`claude -p`)** ([ADR-0002](docs/adr/0002-llm-claude-code-headless.md)). Corre sin herramientas, sin MCP y sin sesión, con `HOME` y directorio de trabajo vacíos en cada llamada. El worker verifica el evento de inicio antes de aceptar la respuesta (`src/llm/claude-cli.ts`).
- El modelo por defecto es `claude-sonnet-5-5` y se cambia con `LLM_MODEL`.
- La foto de la etiqueta entra por stdin como un evento `stream-json` ([ADR-0009](docs/adr/0009-imagen-a-claude-por-stream-json.md)).
- **No hay embeddings ni base vectorial.** La búsqueda de alimentos es SQLite FTS5 (`unicode61`, sin diacríticos), con sinónimos, tolerancia a errores de tipeo sobre el vocabulario del índice y términos excluyentes (`src/foods/`).

### Evaluación

`eval/texto-libre.jsonl` tiene 28 frases con lo que debería salir de cada una. `npm run eval:texto -- --proveedor claude` las corre por el pipeline real y cuenta frases perfectas, alimento correcto y gramos dentro de la tolerancia ([eval/README.md](eval/README.md)). Gasta cuota, así que se corre a demanda. Esta copia no incluye resultados de corridas.

## Stack

- Next.js 16 (App Router, server actions) y React 19, con TypeScript.
- SQLite con better-sqlite3 y Drizzle. Búsqueda con FTS5.
- Worker en Node (tsx), que comparte el código con la app.
- zod para validar formularios y respuestas del modelo.
- Vitest (unitarios e integración con SQLite en memoria) y Playwright con viewport de iPhone.
- Docker (`Dockerfile`, `compose.yaml`) para la app, el worker y un contenedor de operaciones.

## Bases de alimentos

| Fuente | Qué aporta | En esta copia |
|---|---|---|
| ARGENFOODS (Universidad Nacional de Luján) | Alimentos argentinos con datos analíticos | Solo el importador, sin los datos |
| USDA FoodData Central, SR Legacy | Alimentos básicos, curados y traducidos ([ADR-0011](docs/adr/0011-base-usda.md)) | `data-src/usda/usda-curado.json` (CC0) |
| Open Food Facts | Envasados, por código de barras | Se consulta en línea (ODbL) |
| Propios y estimados | Los que crea el usuario o estima el LLM | Se generan con el uso |

## Cómo correrlo

Hace falta Node 24 o más.

```bash
npm ci
cp .env.example .env.local   # completar ALLOWED_TAILSCALE_LOGIN y DEV_TAILSCALE_LOGIN con el mismo valor
npm run dev                  # http://127.0.0.1:3000 (crea y migra la base en ./data)
npm run import:usda          # en otra terminal, o después: carga la base USDA curada
```

- **Identidad:** en producción la app espera el header `Tailscale-User-Login` que agrega `tailscale serve`, y deja entrar a un solo login ([ADR-0005](docs/adr/0005-acceso-por-tailscale.md)). En desarrollo, `DEV_TAILSCALE_LOGIN` lo simula. Sin `ALLOWED_TAILSCALE_LOGIN`, responde 403 a todo.
- **ARGENFOODS (opcional):** `npm run import:argenfoods` baja las planillas del sitio de la UNLu y las importa a la base local. Antes, leer las condiciones de uso de la tabla.
- **Worker con Claude:** `npm run worker`, con la credencial de Claude Code en `CLAUDE_CODE_OAUTH_TOKEN` (fuera del repo) y Claude Code 2.1.274 o posterior instalado.
- **Sin Claude:** el proveedor falso solo corre con `NODE_ENV=test`. Es el que usan los E2E.
- **Docker:** `compose.yaml` levanta la app, el worker y el contenedor de operaciones. La configuración (`app.env`, `worker.env`, `compose.env` y la clave de las server actions) va fuera del repo. El encabezado del archivo dice cómo.

### Tests

```bash
npm test            # Vitest: unitarios e integración, sin red ni secretos
npm run lint
npm run typecheck
npm run e2e         # Playwright contra next dev, con el proveedor falso
```

## Documentación

- [`docs/spec/v1-design.md`](docs/spec/v1-design.md): diseño de la v1.
- [`docs/adr/`](docs/adr/): decisiones de arquitectura, con las alternativas descartadas.
- [`docs/investigacion/`](docs/investigacion/2026-11-10-alternativas-open-source.md): qué hacen las apps open source parecidas y qué se tomó de cada una.
- [`docs/diseno/`](docs/diseno/): dirección visual y capturas, con datos de los E2E.

El código y los documentos mencionan "plan 5", "plan 9", etc. Son los planes de implementación internos, que no están en esta copia.

## Qué no incluye esta copia

- **Historial de git.** Es un único commit.
- **Datos de ARGENFOODS.** Todos los derechos son de la UNLu, que autoriza el uso sin fines comerciales y con cita, pero no la redistribución ([ADR-0004](docs/adr/0004-base-de-alimentos.md)). El repositorio nunca tuvo las planillas ni la base derivada. Los tests del importador usan planillas sintéticas.
- **Deploy y operación.** Los scripts de despliegue, las unidades de systemd del backup y el runbook eran propios de mi infraestructura: un servidor en casa y un VPS para el backup. Quedan el `Dockerfile` y `compose.yaml`, sin nombres de máquinas.
- **Planes de implementación, backlog y la revisión de seguridad previa al lanzamiento.** Son documentos internos de trabajo.
- **Datos de uso.** Ni la base, ni backups, ni registros de comidas o de peso. Los valores de fixtures, capturas y ejemplos son inventados.

En los documentos, los nombres de máquinas y de otros proyectos se reemplazaron por descripciones genéricas ("el servidor", "otro proyecto propio").

## Datos de terceros

- Tabla de composición de alimentos **ARGENFOODS**, Universidad Nacional de Luján, https://www.argenfood.unlu.edu.ar/. Uso personal y no comercial. Los datos no se incluyen en este repositorio.
- **USDA FoodData Central, SR Legacy (2018).** U.S. Department of Agriculture, Agricultural Research Service. fdc.nal.usda.gov. Dominio público (CC0 1.0).
- **Open Food Facts,** https://world.openfoodfacts.org/, base de datos bajo licencia ODbL.

## Licencia

El código es MIT ([LICENSE](LICENSE)). Los datos de terceros conservan sus propias condiciones.
