# ADR-0008 — Las tareas programadas corren en el ciclo del worker

**Estado:** Propuesta. Falta el OK del usuario.
**Fecha:** 2026-11-12

## Contexto

El plan 6 suma dos cosas que dependen de la hora y no de un pedido del usuario:
- **El resumen semanal:** los lunes desde las 08:00, hora argentina, sobre la semana anterior. El usuario eligió "Lunes 8:00, Progreso + aviso".
- **Los avisos con hora:**
  - almuerzo sin registrar a las 15:00;
  - cena sin registrar a las 22:30;
  - agua a las 18:00;
  - pesarse a las 09:00, apagado por defecto.

Cada uno tiene que correr **a lo sumo una vez**. Si el servidor o el worker estuvieron caídos, tiene que haber una regla clara de qué pasa al volver.

Lo que ya existe:
- **El worker** ([ADR-0002](0002-llm-claude-code-headless.md), plan 5) corre siempre. Tiene un ciclo que mira la cola cada 5 segundos, escribe un latido y avisa a Healthchecks.
- **El backup** usa un timer de systemd con `Persistent=true`, copiado a mano en `/etc/systemd/system`.
- **Argentina no tiene horario de verano desde 2009,** pero la app ya calcula la hora con `Intl` y `America/Argentina/Buenos_Aires` (`todayAR`, `hourAR`).

## Alternativas evaluadas

**A. Un `runScheduler(db, now, deps)` en cada vuelta del ciclo del worker,** con una tabla `scheduled_runs` de clave única.
- **A favor:**
  - un solo proceso, con la base, el proveedor de Claude y el envío de avisos ya abiertos;
  - es una función de `now`: se prueba con fechas fijas, sin esperar ni simular relojes;
  - sin contenedores, units ni dependencias nuevas;
  - la clave única (`resumen:2026-11-09`, `aviso:almuerzo:2026-11-13`) garantiza una sola corrida, aunque el worker se reinicie.
- **En contra:**
  - si el worker está caído, no hay avisos;
  - el ciclo no se puede trabar: un envío lento demora la cola. Cada suscripción tiene 10 s de timeout de socket y 20 s en total, y hay hasta 5 suscripciones: en el peor caso, unos 100 s por aviso;
  - consulta la base en cada vuelta. Son lecturas por clave primaria, despreciables.
- **Elegida.**

**B. Timers de systemd en el servidor** que corran `compose run --rm ops …`, como el backup.
- **A favor:** son del sistema operativo, y `Persistent=true` recupera lo que se perdió.
- **En contra:**
  - cada cambio pide reinstalar units copiadas a mano, en dos lugares;
  - levanta un contenedor y tsx por corrida;
  - el contenedor `ops` necesitaría el token de Claude y la clave VAPID;
  - se prueba peor, y la regla "una sola vez" igual hay que escribirla.

**C. Un contenedor aparte con cron** (por ejemplo, supercronic).
- **En contra:** otro servicio que vigilar, con los mismos secretos que el worker y las mismas reglas que A.

**D. Una librería de cron dentro del worker** (`node-cron` o parecida).
- **A favor:** expresiones de cron conocidas.
- **En contra:**
  - una dependencia para cinco horarios fijos;
  - no resuelve "una sola vez" ni "qué pasa si estuvo caído": hay que escribirlo igual.

**E. Disparar desde la app cuando se abre una pantalla.**
- **En contra:** sin abrir la app no hay avisos, que es justo cuando hacen falta.

## Decisión

**A**, con estas reglas:

1. **`runScheduler` se llama en cada vuelta del ciclo,** antes de tomar un job, dentro de un `try/catch`. Un error se loguea y avisa a Healthchecks una vez por error distinto, sin cortar el ciclo.
   - Cada tarea (el resumen, la limpieza, el aviso de prueba y cada aviso con hora) va en su propio `try/catch`: una rota no frena a las demás.
   - Mientras haya un error sin resolver, el ping periódico a Healthchecks manda `fail`. Vuelve a `ok` con la primera vuelta sin errores.
2. **Hora argentina** con un helper nuevo, `timeAR(now)`: fecha, hora, minutos y día de la semana (1 es lunes).
3. **"A lo sumo una vez":** antes de hacer la tarea, un `INSERT … ON CONFLICT DO NOTHING` en `scheduled_runs` (el `INSERT OR IGNORE` de Drizzle, limitado a la clave única).
   - Si no insertó, la tarea ya corrió.
   - Si el worker se cae a la mitad de un envío, ese aviso se pierde, pero nunca llega dos veces.
4. **Avisos, con ventana de 2 horas:**
   - si el worker vuelve dentro de las 2 horas siguientes a la hora del aviso, lo manda igual; si vuelve después, lo saltea;
   - la cena de las 22:30 cruza la medianoche: a las 00:10 todavía es el aviso del día anterior, con la fecha de ese día;
   - la condición se mira una sola vez, en la primera vuelta dentro de la ventana. Si no hacía falta avisar, queda anotado y no se vuelve a mirar.
5. **El resumen no tiene ventana:** se crea la primera vez que el ciclo corre después del lunes a las 08:00, en cualquier momento hasta el domingo. Un worker caído el lunes no pierde la semana.
6. **Limpieza diaria** con la misma tabla (`limpieza:<fecha>`): borra las sugerencias de días anteriores.
7. **En los E2E, las tareas programadas se apagan** con `WORKER_SCHEDULER=off`, que solo vale con `NODE_ENV=test`. En producción no se pueden apagar.

## Consecuencias

- **Tabla nueva `scheduled_runs`:** unas 4 filas por día, sin poda.
- **Todo depende del worker:**
  - si está caído más de 2 horas, los avisos de esa ventana no llegan;
  - Healthchecks del worker ya avisa si no da señales.
- **Las tareas se prueban como funciones de la hora** (`src/worker/scheduler.test.ts`), sin timers ni esperas.
- **Agregar una tarea** es otra clave y otra rama en `runScheduler`, no un unit nuevo.
- **Lo que sale a Claude crece** con el resumen semanal: los promedios de comidas y agua de la semana y cuántas entradas quedaron sin revisar.
  - **El peso no sale** (decisión 4 del plan 6), como pide el ADR-0002. La tarjeta de Progreso muestra su tendencia con los números del código.
  - Si el usuario quiere que el texto la comente, es una línea de `buildSummaryMessage`.
