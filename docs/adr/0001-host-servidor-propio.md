# ADR-0001 — La app corre en un servidor propio, en casa

**Estado:** Aceptada. Confirmada por el usuario el 2026-11-10.
**Fecha:** 2026-11-10

## Contexto

La app es de un solo usuario y se usa desde el iPhone por Tailscale. Hacen falta una máquina siempre prendida para la app, la base y el worker del LLM. Las candidatas son las máquinas de la red de casa y un VPS que ya uso para otro proyecto.

La carga de trabajo es chica: un proceso Next.js, un worker y un archivo SQLite. La inferencia ocurre en los servidores de Anthropic ([ADR-0002](0002-llm-claude-code-headless.md)), así que la potencia del host no cambia la calidad.

## Alternativas evaluadas

**A. El servidor.** PC vieja sin GPU, Ubuntu, siempre prendida, con Docker y en la tailnet. A favor: costo cero, datos en casa y el mismo patrón que ya uso en otro proyecto. En contra: si se corta la luz o internet en casa, no hay app; el hardware es viejo y tenía actualizaciones pendientes. **Elegida.**

**B. Un VPS** (1 vCPU, 2 GB). A favor: energía y red redundantes. En contra: comparte memoria con otro proyecto y es un disco de un tercero. Esto último no era un bloqueo, porque el usuario decidió que estos datos pueden salir.

**C. La notebook.** Solo está prendida cuando el usuario trabaja. Descartada.

## Decisión

**A**, con backup diario de la base al VPS (spec, sección 10).

## Consecuencias

- Costo adicional cero.
- Mudarse al VPS es copiar `fit.db` y levantar el mismo `docker compose`. Queda como salida si el servidor falla seguido.
- ~~`next build` puede quedarse sin memoria en el servidor. La imagen se construye en la notebook y se carga en el servidor.~~ Ver la actualización de abajo.
- El puerto de `tailscale serve` es el 8443, para no chocar con otro servicio del mismo servidor.

## Actualización del 2026-11-10 (plan 3)

**La imagen se construye en el servidor**, con el mismo patrón que otro proyecto propio: el código llega con `git archive` y `docker compose build` corre allá. Lo aprobó el usuario al escribir el plan 3.
- **Por qué cambió:** se midió el servidor y tiene 13 GB de RAM, con 10 GB disponibles. Otro proyecto ya construye sus imágenes ahí.
- **Qué se evita:** construir en la notebook pedía Docker Desktop prendido y mover la imagen entera (`docker save | ssh <servidor> docker load`) en cada deploy.
- **Puerto local:** el 3000 del servidor lo usa otro servicio, así que la app publica en `127.0.0.1:3100`.
