# ADR-0002 — El LLM es Claude Code en modo no interactivo, detrás de un adaptador y con cola

**Estado:** Aceptada.
**Fecha:** 2026-11-10

## Contexto

El uso de la v1 es interpretar texto libre ("2 empanadas y una coca"), y puede quedar en cola si el LLM no está disponible. El hardware siempre prendido es el servidor, sin GPU. Los datos de esta app pueden llegar a un proveedor externo.

## Alternativas evaluadas

**A. Claude Code en modo no interactivo (`claude -p`).** A favor: es el mejor con nombres rioplatenses y estimando porciones, y el aislamiento del harness es conocido. En contra: latencia de 5 a 20 s y un límite de uso. **Elegida.**

**B. Ollama en el servidor (CPU)**, con un modelo de 3-4B. A favor: sin límite de uso. En contra: de decenas de segundos a minutos por respuesta, y estima peor las porciones.

**C. Messages API** (modelo chico). A favor: rápida, sin harness. No se eligió para la v1; el adaptador deja la puerta abierta.

**D. Proveedor gratuito de modelos abiertos.** Descartada: límites cambiantes y un tercero nuevo sin necesidad.

## Decisión

**A**, con dos piezas que la hacen reemplazable y tolerante a fallas:

1. **Adaptador `LlmProvider`.** El resto de la app no sabe qué modelo responde. Pasar a B o C es otra implementación y una variable de entorno.
2. **Cola en SQLite (`llm_jobs`)** con reintentos y backoff hasta 24 horas. Si se llega al límite de uso o el worker se cae, los textos esperan y la carga manual sigue funcionando.

## Consecuencias

- **Credencial:** la pone quien despliega la app, por variable de entorno y fuera del repositorio. No hay ninguna credencial en el código ni en la imagen.
- **Aislamiento:**
  - usuario sin privilegios con `HOME` vacío, en un directorio sin archivos de instrucciones;
  - herramientas deshabilitadas;
  - lectura del evento de inicio para abortar si aparece alguna herramienta;
  - versión fija de Claude Code.
- **Qué recibe Claude:** el texto de la comida y los nombres de los candidatos. El peso, las medidas y el perfil no salen.
  - El resumen semanal y "¿Qué como?" mandan las metas de proteína y agua, o lo que falta del día. Esas metas son proporcionales al peso, así que **el peso se puede deducir**, aunque nunca se mande. Es una decisión aceptada y documentada.
  - **El asistente de metas sí manda el perfil y el peso,** solo mientras se usa ([ADR-0010](0010-perfil-a-claude-en-el-asistente-de-metas.md)).
