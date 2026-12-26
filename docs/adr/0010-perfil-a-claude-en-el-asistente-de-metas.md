# ADR-0010 — El perfil y el peso van a Claude solo en el asistente de metas

**Estado:** Aceptada (2026-11-13). El usuario lo aprobó al responder "¿Lo habilitamos solo para este asistente?" con "Sí, solo en el asistente".
**Fecha:** 2026-11-13
**Modifica:** el [ADR-0002](0002-llm-claude-code-headless.md) ("El peso, las medidas y el perfil no salen"), solo para el asistente de metas. Fuera de él, el ADR-0002 sigue igual.
**Ampliado por:** el [ADR-0012](0012-tdee-adaptativo.md): el asistente suma el gasto medido (plan 11).

## Contexto

El usuario pidió el 2026-11-13: "Quiero un lugar donde el LLM conectado me ayude a definir mis metas, calcular el IMC, y todas esas cosas para definir mis metas, y que una vez que las definimos, las deja establecidas en mis metas".

Eligió una conversación guiada:
- el código calcula el IMC, el basal y el gasto;
- Claude pregunta qué busca, a qué ritmo y qué le cuesta, propone las metas y las explica;
- un botón, "Guardar estas metas", las deja en Metas.

Para proponer metas que sirvan, Claude necesita los datos de la persona: edad, sexo, altura, peso y actividad. El ADR-0002 dice que nada de eso sale.

Lo que ya sale hoy:
- **Texto libre (plan 5):** el texto de la comida y los nombres de los candidatos.
- **"¿Qué como?" y el resumen semanal (plan 6):** lo que falta del día y las metas de proteína y agua. Esas metas son proporcionales al peso, así que el peso **se puede deducir** aunque no se mande. El usuario lo aceptó el 2026-11-13: es el hallazgo H1 de la revisión de seguridad previa al lanzamiento (interna, no incluida en esta copia), documentado en el ADR-0002.
- **La foto de la etiqueta (plan 7):** la imagen.

## Alternativas evaluadas

**A. Mandar el perfil, el peso y los números del código, solo en el asistente.**
- **A favor:**
  - Claude conversa con los números reales, y la propuesta y su explicación son para esa persona;
  - los números los calcula el código y la propuesta la controla el código (rangos sanos), no Claude;
  - sale solo desde una pantalla que el usuario abre a propósito, y cada mensaje es una llamada que él dispara.
- **En contra:**
  - salen a Anthropic la edad, el sexo, la altura, el peso y la actividad, que son datos de salud en sentido amplio;
  - también sale lo que el usuario escriba en la charla, que puede traer más: una enfermedad, un hábito o una medicación.
- **Elegida.**

**B. Mandar datos aproximados, en rangos** (edad 30 a 39, peso redondeado a 5 kg, IMC entre 25 y 30).
- **A favor:** sale menos precisión.
- **En contra:**
  - la propuesta pierde precisión justo donde importa: 5 kg de peso son 50 kcal de basal y casi 80 de gasto, con actividad moderada;
  - Claude explicaría con números que no coinciden con los de la tarjeta, que el código calcula con los exactos;
  - protege poco: las metas de la calculadora y las vigentes, que el asistente necesita, devuelven el peso exacto (como en H1).
- **Descartada.**

**C. Sin LLM: un asistente con preguntas fijas y reglas en el código.**
- **A favor:** no sale nada.
- **En contra:**
  - El usuario pidió que lo ayude el LLM;
  - lo que suma Claude es la charla: entender "me cuesta la cena", ajustar el ritmo y explicar el porqué;
  - la calculadora paso a paso ya existe en Metas.
- **Descartada.** Si Claude deja de estar disponible, queda la calculadora.

**D. Abrir el perfil para toda la app** (sugerencias, resumen y texto libre).
- **A favor:** Claude podría personalizar más, por ejemplo, comentar la tendencia del peso en el resumen.
- **En contra:**
  - el perfil saldría en cada llamada sin que el usuario lo decida, también en las automáticas, como el resumen de los lunes;
  - hoy ninguna de esas funciones lo necesita;
  - El usuario eligió "solo en el asistente".
- **Descartada.**

## Decisión

**A.** En el asistente de metas (plan 8), cada mensaje del usuario manda a Claude:
- **del perfil:** la edad (la calcula el código), el sexo, la altura, el nivel de actividad y el objetivo;
- **el peso:** el último registrado;
- **lo que calcula el código:**
  - el IMC con su categoría de la OMS;
  - el basal (Mifflin-St Jeor) y el gasto diario;
  - las metas de la calculadora para cada objetivo, con el ritmo esperado;
  - los límites de la propuesta;
- **las metas vigentes;**
- **la charla entera:** lo que escribió el usuario y lo que respondió Claude.

No salen:
- la fecha de nacimiento;
- el historial de peso;
- las medidas (cintura, cadera, cuello y % de grasa);
- el diario de comidas y el agua registrada.

## Consecuencias

- **Un solo lugar arma ese mensaje:** `buildGoalsChatMessage`, que usa solo el job `goals_chat`. Las otras llamadas no cambian.
  - Un test verifica que la fecha de nacimiento no sale.
  - Lo que escribe el usuario, y las respuestas anteriores de Claude, pasan por `asData` (con NFKC) y pierden los dos puntos de los marcadores de turno: van como dato, en una línea, y no pueden armar un turno falso.
- **La pantalla lo dice:** "Tus números" aclara que Claude los recibe, con la edad, el sexo, la altura, el peso y la actividad, solo en esa pantalla. Hay además una línea fija: "No reemplaza a un profesional de la salud".
- **Lo que el usuario escriba también sale.** El prompt pide no dar indicaciones médicas y sugerir consultar ante señales médicas. Con un IMC menor a 18,5, el código no deja proponer bajar de peso. Después de una respuesta que pide consultar, el código no deja guardar una propuesta anterior.
- **La charla queda en la base** (`llm_jobs`) hasta "Empezar de nuevo", y viaja en el backup como el resto de la base. La limpieza diaria del worker la borra entera cuando su primer mensaje tiene más de 30 días.
- **Cuota:** cada intento es una llamada a Claude, dos si la respuesta no valida. Son hasta 12 mensajes por charla.
  - **Solo:** un mensaje se reintenta solo durante su primera hora, hasta 4 intentos. Después falla, y no sale a Claude horas más tarde con los datos de ese momento.
  - **Con un toque:** cada "Probar de nuevo" le da otra hora. No hay un tope fijo por charla, pero ninguna llamada sale sin un toque del usuario.
- **El canario `--metas`** prueba el asistente con datos inventados: ningún dato del usuario sale en las pruebas.
- **Se revisa este ADR si:**
  - se quiere sumar al asistente las medidas o el % de grasa;
  - ~~se suma el gasto del TDEE adaptativo (backlog 4), que sale del historial de peso~~: lo hizo el [ADR-0012](0012-tdee-adaptativo.md);
  - llega el chat sobre los datos (backlog 3), que pide su propia decisión de privacidad.
