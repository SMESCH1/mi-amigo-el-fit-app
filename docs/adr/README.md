# Decisiones de arquitectura

Cada decisión registra las alternativas evaluadas y por qué se descartaron. Una decisión queda "Aceptada" solo con el OK explícito del usuario.

| ADR | Decisión | Estado |
|---|---|---|
| [0001](0001-host-servidor-propio.md) | La app corre en un servidor propio, en casa | Aceptada |
| [0002](0002-llm-claude-code-headless.md) | LLM: Claude Code en modo no interactivo, adaptador y cola | Aceptada |
| [0003](0003-stack.md) | Next.js + TypeScript + SQLite (Drizzle) | Aceptada |
| [0004](0004-base-de-alimentos.md) | ARGENFOODS + Open Food Facts + propios + estimaciones del LLM | Aceptada |
| [0005](0005-acceso-por-tailscale.md) | Acceso solo por Tailscale, con la identidad de `tailscale serve` | Aceptada |
| [0006](0006-texto-libre-en-dos-llamadas.md) | Texto libre en dos llamadas; ítems sin revisar | Aceptada |
| [0007](0007-avisos-web-push.md) | Avisos por Web Push desde el worker, con `web-push` 3.6.7 | Propuesta |
| [0008](0008-tareas-programadas-en-el-worker.md) | Tareas programadas en el ciclo del worker, con `scheduled_runs` | Propuesta |
| [0009](0009-imagen-a-claude-por-stream-json.md) | La foto de la etiqueta llega a `claude -p` por stdin, con `stream-json` | Propuesta |
| [0010](0010-perfil-a-claude-en-el-asistente-de-metas.md) | El perfil y el peso van a Claude solo en el asistente de metas | Aceptada |
| [0011](0011-base-usda.md) | La USDA FoodData Central (SR Legacy), curada y traducida, como cuarta base | Aceptada |
| [0012](0012-tdee-adaptativo.md) | Gasto medido con la tendencia del peso y las kcal registradas (6 semanas para la primera estimación) | Aceptada |
| [0013](0013-atajos-del-texto-libre-al-crear.md) | Los atajos del texto libre se resuelven al crear, sin Claude, con las entradas en "ok" | Aceptada |
