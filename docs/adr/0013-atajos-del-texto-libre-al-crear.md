# ADR-0013 — Los atajos del texto libre se cargan al crear, sin job ni Claude

**Estado:** Aceptada (2026-11-13). El usuario aprobó los atajos al instante, sin Claude, con las entradas en "ok" ("Cargadas sin revisar pendiente"). La escribió el agente del plan 9.
**Fecha:** 2026-11-13
**Relacionado:** [ADR-0002](0002-llm-claude-code-headless.md) (la cola y la cuota) y [ADR-0006](0006-texto-libre-en-dos-llamadas.md) (las dos llamadas y las entradas sin revisar).

## Contexto

El usuario pidió el 2026-11-12 las mejoras del texto libre (backlog, punto 2). La primera son los atajos: "lo mismo que ayer" (con la comida o sin ella), el nombre exacto de una comida guardada y el nombre exacto de un alimento propio (con gramos o porción, si los dice). La idea viene del Smart Log de NutriTrace ([investigación](../investigacion/2026-11-10-alternativas-open-source.md)).

Para esos textos Claude no aporta nada: el código sabe qué cargar y cuántos gramos. Hoy igual hacen dos llamadas a Claude y tardan lo que tarda el worker: hasta 5 segundos en tomar el job, de 10 a 40 en las llamadas, y Hoy se refresca para mostrar el resultado.

La pregunta es dónde se reconoce el atajo.

## Alternativas evaluadas

**A. Al crear: la acción de "Interpretar" busca el atajo y, si lo hay, carga las entradas. Si no, crea el job como hoy.**
- **A favor:**
  - es instantáneo: Hoy ya muestra las entradas al volver;
  - no gasta cuota y anda con el worker caído o el token vencido;
  - no deja un job: la cola, el tope de 20 textos esperando y "Último texto interpretado" siguen siendo de lo que pasa por Claude;
  - un solo lugar (`submitFreeText`) decide atajo o Claude: la carga por Telegram (backlog 9), que crea el job desde el worker, puede llamar a lo mismo.
- **En contra:**
  - el texto libre ya no pasa siempre por el mismo camino: hay que mirar dos (la acción y el worker) para entender qué pasó con un texto;
  - un atajo no queda registrado como job: si carga algo que no era, no hay "texto original" que mirar. Se ve en Hoy y se corrige o se borra.
- **Elegida.**

**B. En el worker, antes de la primera llamada: el job se crea igual y el worker lo resuelve sin Claude.**
- **A favor:** un solo camino para todo texto, y el job queda como registro.
- **En contra:**
  - no es instantáneo: espera a que el worker tome el job (hasta 5 segundos) y a que Hoy se refresque;
  - con el worker caído, ni los atajos se cargan;
  - el job "done" de un atajo contaría como texto interpretado en Ajustes, sin haber probado que Claude anda.
- **Descartada.**

**C. En el cliente, mientras se escribe: la pestaña Texto sugiere "¿Cargar Desayuno de siempre?" y un toque lo carga.**
- **A favor:** el usuario ve qué se va a cargar antes de cargarlo.
- **En contra:**
  - más pantalla y un pedido al servidor mientras se escribe;
  - Buscar y Guardadas ya hacen eso: el atajo sirve justamente para no tener que elegir.
- **Descartada para la v1.** Si los atajos cargan cosas que no eran, es la alternativa a probar.

## Decisión

**A.** `createParseJobAction` llama a `submitFreeText` (plan 9, decisiones 1 a 4):
- con el texto entero, busca un atajo: "lo mismo que ayer", una comida guardada o un alimento propio con gramos, una medida o su porción habitual;
- si lo encuentra, carga las entradas en la misma transacción. Van en "ok", salvo las de "lo mismo que ayer", que conservan su estado;
- si no, crea el job como antes y el texto sigue por las dos llamadas.

## Consecuencias

- **Hay textos que no pasan por Claude ni por la cola:** no cuentan en el tope de 20 esperando ni en "Último texto interpretado".
- **Un atajo mal reconocido carga en "ok":** se corrige en el detalle o se borra. Si pasa seguido, se prueba la alternativa C.
- **La carga por Telegram** (backlog 9) llama a `submitFreeText` desde el worker antes de crear el job.
- **El set de evaluación** (plan 9) mide solo lo que pasa por Claude: los atajos los cubren los tests.
