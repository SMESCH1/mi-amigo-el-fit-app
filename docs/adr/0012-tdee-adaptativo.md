# ADR-0012 — TDEE adaptativo: el gasto se mide con la tendencia del peso y lo registrado

**Estado:** Aceptada (2026-11-13). El usuario eligió "6 semanas, más preciso": 4 semanas de ventana y 2 de calentamiento.
**Fecha:** 2026-11-13
**Modifica:** el [ADR-0010](0010-perfil-a-claude-en-el-asistente-de-metas.md). El asistente de metas suma el gasto medido, que sale del historial de peso y del diario. Para el resto de las llamadas, el [ADR-0002](0002-llm-claude-code-headless.md) sigue igual.
**Plan:** plan 11.

## Contexto

El usuario pidió implementar el TDEE adaptativo el 2026-11-12. Es el punto 4 del backlog.

Hoy la meta de calorías sale de Mifflin-St Jeor por el factor de actividad ([spec, sección 7](../spec/v1-design.md#7-metas)). Esas fórmulas le erran por un 10 % o más a mucha gente. Con un 10 % de error, un déficit pensado de 550 kcal puede ser de 280: medio kilo por semana pasa a ser un cuarto.

La [investigación de alternativas](../investigacion/2026-11-10-alternativas-open-source.md) recomienda copiar la metodología de tdeemon. Su [`methodology.md`](https://github.com/tdeemon/tdeemon/blob/main/docs/methodology.md) se volvió a leer el 2026-11-13 y dice:
- **la tendencia del peso:** `T ← T + 0,1 · (W − T)`. Después de n días sin pesarse, avanza `1 − 0,9ⁿ` de la diferencia. Es la de [The Hacker's Diet](https://fourmilab.ch/hackdiet/www/subsection1_4_1_0_8.html);
- **el gasto:** `ingesta − pendiente × 7700 / 7`, con la pendiente de una regresión lineal de los pesajes de 42 días;
- **un día sin comidas** cuenta como desconocido, no como 0;
- **el mínimo:** 14 días, 7 con registro y 6 pesajes separados por al menos una semana;
- **la confianza:** un intervalo del 80 %. La página no publica su fórmula exacta;
- **un cambio de más del 10 % en lo que se come** excluye los 14 días siguientes.

Hay dos decisiones: cómo se mide el gasto y qué sale a Claude.

## Alternativas: cómo se mide

**A. La diferencia de la tendencia exponencial en 4 semanas, con 2 semanas de calentamiento.**
- **La cuenta:** `gasto = kcal promedio de los días completos − cambio de la tendencia × 7700 ÷ 28`.
- **A favor:**
  - es lo que describía el backlog;
  - se explica en una línea: "registraste 2.000 kcal por día y la tendencia bajó 2 kg en 4 semanas";
  - una sola tendencia: la que algún día puede mostrar el gráfico de Progreso;
  - los casos de la metodología dan bien: peso estable con 2.000 kcal da 2.000, y bajar 0,5 kg por semana con 2.000 kcal da 2.548 (la cuenta exacta es 2.550).
- **En contra:**
  - **la tendencia atrasa unos 9 días.** Si arranca con la ventana, achica el cambio: con 0,5 kg por semana, subestima el gasto en unas 170 kcal. Por eso se piden 2 semanas de pesajes antes de la ventana: así queda en unas 36 kcal (test);
  - **después de un cambio grande de lo que se come** (empezar o cortar una dieta), tarda unas 6 semanas en acomodarse. El error mayor, de cerca de un 27 % del cambio, es a las 4 (revisión del plan 11, H30);
  - **el primer número tarda:** hacen falta 6 semanas de pesajes.
- **Elegida.**

**B. La regresión lineal de los pesajes de 42 días, como tdeemon.**
- **A favor:**
  - no atrasa ni necesita calentamiento;
  - da un intervalo de confianza.
- **En contra:**
  - se explica peor que "la tendencia bajó 2 kg";
  - el intervalo de tdeemon no está publicado, y habría que diseñarlo;
  - 42 días mezclan fases con más facilidad que 28.
- **Descartada por ahora.** Si con el uso el número salta mucho de una semana a otra, es la alternativa.

**C. Regresión sobre 35 días con 21 de datos, como NutriTrace.**
- Tiene los mismos pros y contras que B.
- **Descartada.**

**D. El modelo dinámico de Hall** ([Lancet, 2011](https://pubmed.ncbi.nlm.nih.gov/21872751/)).
- **A favor:** simula cómo baja el gasto cuando se baja de peso, y 7.700 kcal por kg fijo es una simplificación.
- **En contra:** pide la composición corporal y varios parámetros. Es desproporcionado para una app personal con un gasto que se recalcula cada día.
- **Descartada.**

## Alternativas: qué sale a Claude

**P1. Solo en el asistente: el gasto medido, la ventana, la confianza y el gasto de la fórmula.**
- **A favor:**
  - el asistente propone con el gasto real y no con uno que la app ya sabe que no es;
  - la pantalla y Claude usan el mismo número que "Usar este gasto";
  - sale desde la pantalla que ya manda el perfil y el peso, y que el usuario abre a propósito.
- **En contra:** el gasto medido sale del historial de peso y del diario, que el ADR-0010 dejaba afuera.
  - No salen los pesajes, el cambio de la tendencia ni el promedio de lo registrado: solo el resultado.
  - Con las metas vigentes, que ya salen, Claude no puede reconstruir el historial.
- **Elegida.**

**P2. También en el resumen semanal.**
- **A favor:** el resumen podría comentar "tu gasto real es de 2.550".
- **En contra:**
  - el resumen ya recibe el promedio de kcal de la semana. Con el gasto, se deduce el ritmo de cambio del peso, que el ADR-0002 deja fuera del resumen;
  - el resumen es automático: sale todos los lunes sin que el usuario lo pida;
  - la tarjeta de Progreso ya muestra el gasto, al lado del resumen. Claude no suma nada.
- **Descartada.**

**P3. Nunca: el asistente sigue con la fórmula.**
- **A favor:** no sale nada nuevo.
- **En contra:**
  - el asistente propondría metas con un gasto que la app ya sabe que no es el real;
  - "Usar este gasto" y el asistente propondrían metas distintas para el mismo objetivo.
- **Descartada.** Si el usuario la prefiere, el plan 11 tiene la variante: los números del asistente siguen con la fórmula y la tarjeta de Progreso no cambia.

## Decisión

**A y P1.** Los números y su porqué están en las decisiones 1 a 7 del plan 11.

| Qué | Valor |
|---|---|
| Tendencia | Media exponencial con α = 0,1. Arranca en el primer pesaje y, después de n días sin pesarse, avanza `1 − 0,9ⁿ`. La diferencia de cada pesaje con la tendencia se acota a ±3 kg: uno mal escrito la mueve 0,3 kg como mucho (H27) |
| Ventana | Las comidas de las 4 semanas hasta ayer. La tendencia, de la mañana del primer día a la de hoy |
| Calentamiento | Pesajes desde hace al menos 6 semanas: 2 antes de la ventana |
| Pesajes | Al menos uno en cada una de las últimas 6 semanas, y 8 en las últimas 4 |
| Días completos | 20 de 28. Un día sin comidas no cuenta; uno con menos del 60 % de la mediana de los días cargados, o con más de 2,5 veces la mediana, tampoco (H27). La tarjeta dice cuántos quedaron afuera (H29) |
| Confianza alta | 24 días completos, 16 pesajes en las últimas 4 semanas, menos de 2 días descartados por bajos (H29) y un pesaje en los últimos 3 días (H31). Si falta algo, media |
| No cierra | Un cambio de la tendencia de más de 4 kg en la ventana (H27), o un gasto menor que el basal o de más de 2,5 veces el basal, no se usa |
| "Usar este gasto" | Se ofrece si difiere de la fórmula en más de 150 kcal, o si las metas vigentes están a más de 150 kcal de las que da el gasto medido (H28). No se ofrece si ya están a menos de 50. Recalcula las metas con el mismo objetivo; nunca las cambia solo |

**Lo que recibe Claude en el asistente,** además de lo del ADR-0010:
- "Gasto diario medido con su peso y lo que registró en los últimos 28 días: X kcal (confianza alta)";
- el gasto de la fórmula.

**Lo que no sale:**
- los pesajes y el cambio de la tendencia;
- el promedio de lo registrado y el diario;
- en el resumen semanal y en las otras llamadas, nada del gasto medido.

## Consecuencias

- **La meta deja de depender solo de la fórmula,** pero solo cuando el usuario toca "Usar este gasto" o guarda una propuesta del asistente.
- **Los rangos sanos del plan 8** (`checkProposal`) se calculan sobre el gasto que se use. El basal sigue siendo el de Mifflin-St Jeor, y el piso de las kcal no baja de él.
- **La calculadora de Metas** sigue con la fórmula (spec, sección 7). Una línea debajo dice cuánto da el gasto medido y dónde usarlo.
- **El primer número aparece a las 6 semanas** de pesarse seguido. Mientras tanto, la tarjeta dice cuántos días faltan.
- **Después de un cambio grande de lo que se come,** el número tarda unas 6 semanas en acomodarse, y el error mayor es a las 4 (H30). La tarjeta lo advierte. La exclusión automática de tdeemon queda para después de usarlo (plan 11, decisión 12).
- **Se revisa este ADR si:**
  - el número salta mucho de una semana a otra (ver la alternativa B);
  - se quiere mandar el gasto en otra llamada, como el resumen o el chat sobre los datos (backlog 3);
  - se suma a Claude el promedio de lo registrado o la tendencia del peso.
