# ADR-0006 — El texto libre se interpreta en dos llamadas y los ítems entran sin revisar

**Estado:** Aceptada. Confirmada por el usuario el 2026-11-10.
**Fecha:** 2026-11-10

## Contexto

El texto libre ("2 empanadas de carne y una coca de 500") tiene que terminar en entradas del diario con macros. Si el alimento existe en la base, el LLM no debería inventar los valores. Los nombres de la base no se parecen a cómo uno escribe ("Vacuno, carne picada", "Arroz, grano, blanco, pulido, hervido"). El procesamiento es asincrónico, con cola ([ADR-0002](0002-llm-claude-code-headless.md)).

## Alternativas evaluadas

**Cómo emparejar con la base:**

- **A. Una llamada, y la app busca por el nombre que devuelve Claude.** Simple, pero el emparejamiento depende de que el nombre coincida con la base. "Empanada de carne" puede terminar emparejada con "carne picada".
- **B. Dos llamadas.** En la primera, Claude separa los ítems con cantidad, gramos y una estimación de respaldo. Después, la app busca hasta 5 candidatos por ítem. En la segunda, Claude elige uno o responde "ninguno". Es más preciso y la llamada extra no se nota en un proceso asincrónico (unas 10 llamadas por día). **Elegida.**
- **C. Darle a Claude herramientas para buscar en la base.** Contradice el aislamiento sin herramientas del worker. Descartada.

**Qué pasa con el resultado:**

- **Se suma solo, marcado `sin_revisar`.** Funciona aunque el resultado llegue tarde y no obliga a volver a la app. **Elegida.**
- **Espera confirmación en una bandeja.** Es más preciso, pero no cuenta hasta que se aprueba y exige volver a la app.

## Decisión

**B**, con ítems que se suman marcados `sin_revisar`. Al confirmar una estimación del LLM, el alimento queda verificado y la próxima vez se empareja como alimento propio, sin estimar.

## Consecuencias

- Dos prompts con schemas zod, cada uno con fixtures grabadas para los tests.
- La base de alimentos propios crece con el uso y las estimaciones se usan cada vez menos.
