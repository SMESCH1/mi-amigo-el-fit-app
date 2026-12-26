# mi-amigo-el-fit — diseño de la v1

> **Estado:** aprobado por el usuario el 2026-11-10, sección por sección, en la sesión de brainstorming.
> Las decisiones de arquitectura, con las alternativas descartadas, están en [`docs/adr/`](../adr/).

## 1. Objetivo

Una app personal para registrar lo que como, compararlo contra metas de calorías y macros, y llevar agua, peso y medidas. Es del estilo de MyFitnessPal, pero hecha a medida: usuario único, comida argentina, carga por texto libre con un LLM y sin costo por uso.

Las rutinas deportivas quedan fuera de este diseño. Son una idea para más adelante.

**Criterio de éxito de la v1:** la uso todos los días durante 7 días seguidos desde el iPhone sin volver a otra app ni a una planilla.

## 2. Alcance

### 2.1 Entra en la v1

| Área | Qué incluye |
|---|---|
| Diario | Un día por pantalla, con desayuno, almuerzo, merienda, cena y colaciones; totales del día contra las metas (kcal, proteína, carbohidratos y grasa); navegación entre días |
| Carga | Búsqueda en la base, código de barras (Open Food Facts), texto libre interpretado por Claude, comidas guardadas y "copiar de ayer" |
| Alimentos propios | Crear y editar alimentos, desde la etiqueta o desde una estimación del LLM |
| Metas | Calculadas a partir del perfil (sección 7) y editables a mano |
| Agua | Botones de +250 y +500 ml, cantidad libre y meta diaria |
| Cuerpo | Peso y medidas (cintura, cadera, cuello, % de grasa), con gráfico de peso y media móvil de 7 días |
| Operación | Backup diario fuera del servidor y pings a Healthchecks |

### 2.2 Backlog, en orden tentativo

El detalle de cada ítem (qué es, para qué sirve, qué implica y cuánto cuesta) y el orden recomendado están en un backlog interno, que no forma parte de esta copia.

1. ~~Sugerencias de qué comer para cerrar el día~~. Hecho en el plan 6 (2026-11-12).
2. ~~Resumen semanal con el LLM~~. Hecho en el plan 6 (2026-11-12).
3. Chat sobre mis datos.
4. Carga por Telegram.
5. ~~TDEE adaptativo, que ajusta las metas con la tendencia del peso~~. Hecho en el plan 11 (2026-11-13).
6. ~~Importar la USDA FoodData Central~~. Hecho en el plan 10 (2026-11-13, [ADR-0011](../adr/0011-base-usda.md)), sin esperar las dos semanas.
7. Ollama como segundo proveedor del LLM.
8. ~~Recordatorios push (agua, comidas)~~. Hecho en el plan 6 (2026-11-12).
9. ~~Foto de la etiqueta nutricional → alimento propio~~. Hecho en el plan 7 (2026-11-13).
10. Rutinas deportivas.
11. ~~Mejora visual de toda la interfaz~~. Hecha en dos pasos: el restyling del 2026-11-11 quedó, y el 2026-11-12 el usuario decidió no aplicar el gusto visual nuevo ([propuesta](../diseno/gusto-2026-11-12/README.md)). Lo que moleste en el uso diario se corrige puntual.
12. ~~Búsqueda más tolerante~~. Hecho en el plan 10 (2026-11-13). Desde el plan 9, lo que se corrige en una entrada sin revisar queda como otro nombre del alimento.
13. ~~Asistente de metas con Claude: una charla que propone las metas y las guarda~~. Hecho en el plan 8 (2026-11-13).

### 2.3 Fuera de alcance

Multiusuario, acceso público sin Tailscale, foto del plato, micronutrientes en pantalla, integración con Apple Health y plan de comidas de nutricionista.

## 3. Arquitectura

```
iPhone (PWA instalada, Tailscale con VPN On Demand)
   │  HTTPS con certificado ts.net, puerto 8443 de tailscale serve
El servidor (Ubuntu, siempre prendido, sin GPU)
 ├─ tailscale serve :8443 ──▶ 127.0.0.1:3100   (agrega Tailscale-User-Login)
 ├─ contenedor app     Next.js: UI + server actions          ─┐
 ├─ contenedor worker  misma imagen, procesa llm_jobs         ├──▶ SQLite /data/fit.db
 │                     llama a claude -p, aislado (ADR-0002) ─┘
 ├─ salida HTTPS a Open Food Facts (con cache en SQLite)
 └─ timer de systemd: backup diario → VPS por Tailscale, ping a Healthchecks
```

- **Host:** un servidor propio, en casa ([ADR-0001](../adr/0001-host-servidor-propio.md)).
- **Stack:** Next.js (App Router) + TypeScript + SQLite con Drizzle y better-sqlite3, imagen basada en `node:24-bookworm-slim`, salida `standalone` ([ADR-0003](../adr/0003-stack.md)).
- **LLM:** Claude Code en modo no interactivo (`claude -p`), detrás de un adaptador y con cola ([ADR-0002](../adr/0002-llm-claude-code-headless.md)).
- **Acceso:** solo por Tailscale; la app acepta un único login ([ADR-0005](../adr/0005-acceso-por-tailscale.md)).
- **Puerto 8443:** para no chocar con otro servicio del mismo servidor, que puede usar el 443 del servidor. El plan verifica que esté libre antes de usarlo.

### 3.1 Módulos

Cada módulo tiene una responsabilidad y se prueba solo.

| Módulo | Responsabilidad | Depende de |
|---|---|---|
| `nutrition` | Cálculo de metas, macros por entrada y totales. Funciones puras | nada |
| `foods` | Búsqueda (FTS5), alimentos propios, porciones, sinónimos, importador de ARGENFOODS, cliente de Open Food Facts | `db` |
| `diary` | Entradas del diario, comidas guardadas, copiar de ayer | `db`, `nutrition`, `foods` |
| `llm` | Adaptador de proveedor, prompts, validación de respuestas, matcher contra la base, worker | `db`, `foods` |
| `body` | Peso y medidas | `db` |
| `water` | Registro de agua | `db` |
| `auth` | Verificación del header de identidad de Tailscale | nada |
| `db` | Esquema Drizzle, migraciones y conexión | nada |

El adaptador del LLM es una interfaz `LlmProvider` con un método `complete(prompt, schema)`. La v1 tiene dos implementaciones: `ClaudeCliProvider` (producción) y `FakeProvider` (tests). Sumar Ollama es otra implementación más su configuración.

## 4. Modelo de datos (SQLite)

Valores nutricionales por 100 g. En la v1, 1 ml se trata como 1 g (ver la sección 11).

| Tabla | Campos principales |
|---|---|
| `foods` | `id`, `name`, `brand`, `source` (`argenfoods`, `off`, `custom` o `llm`), `source_ref` (N° de ARGENFOODS o código de barras), `kcal`, `protein_g`, `carbs_g`, `fat_g`, `fiber_g`, `sodium_mg`, `kcal_computed` (bool), `default_serving_g`, `verified` (bool), `use_count`, `last_used_at`, `created_at` |
| `food_servings` | `food_id`, `label` ("1 unidad", "1 taza"), `grams` |
| `food_aliases` | `food_id`, `alias` |
| `foods_fts` | Tabla virtual FTS5 sobre `name`, `brand` y los alias, con el tokenizer `unicode61 remove_diacritics 2` |
| `diary_entries` | `id`, `date` (YYYY-MM-DD, hora argentina), `meal` (`desayuno`, `almuerzo`, `merienda`, `cena` o `colacion`), `food_id`, `grams`, `kcal`, `protein_g`, `carbs_g`, `fat_g` (copiados al cargar), `status` (`ok` o `sin_revisar`), `llm_job_id`, `created_at` |
| `saved_meals` / `saved_meal_items` | Nombre del combo; ítems con `food_id` y `grams` |
| `llm_jobs` | `id`, `kind` (`parse_text`; `suggest` y `weekly_summary` del plan 6; `label` del plan 7), `input_text`, `date`, `meal`, `status` (`pending`, `running`, `done` o `failed`), `attempts`, `next_attempt_at`, `last_error`, `result_json`, `created_at`, `updated_at` |
| `profile` | `sex`, `birth_date`, `height_cm`, `activity_level`, `objective` |
| `goals` | `effective_from` (fecha), `kcal`, `protein_g`, `carbs_g`, `fat_g`, `water_ml`, `source` (`calculated` o `manual`) |
| `water_entries` | `date`, `ml`, `created_at` |
| `body_weights` | `date`, `kg` |
| `body_measurements` | `date`, `type` (`cintura`, `cadera`, `cuello` o `grasa_pct`), `value` |
| `off_cache` | `barcode`, `raw_json`, `found` (bool), `fetched_at` |

Decisiones del modelo:
- **Los macros se copian en `diary_entries` al cargar.** Si después corrijo un alimento, el historial no cambia.
- **Las metas tienen fecha de vigencia.** Cada día se compara con la meta que regía ese día.
- **Los días se cortan en `America/Argentina/Buenos_Aires`.** La comida se sugiere por la hora (antes de las 11: desayuno; de 11 a 15: almuerzo; de 15 a 19: merienda; desde las 19: cena) y se puede cambiar.

## 5. Base de alimentos

Detalle y alternativas en el [ADR-0004](../adr/0004-base-de-alimentos.md).

| Fuente | Para qué | Cómo entra |
|---|---|---|
| ARGENFOODS (UNLu) | Genéricos y cortes locales, 471 alimentos con datos analíticos | Comando `import:argenfoods`, que baja las 10 planillas `.xls` de proximales y las carga. Se corre una vez al instalar |
| Open Food Facts | Envasados | Por código de barras, a demanda, con cache |
| Propios | Lo que como seguido, viandas y combos | Formulario o confirmación de una estimación del LLM |
| Estimaciones del LLM | Platos sin dato (milanesa, empanada, pizza) | Las crea el flujo de texto libre con `verified = false` |

### 5.1 Importador de ARGENFOODS

- **Lectura:** SheetJS 0.20.x, instalado desde `cdn.sheetjs.com`. La versión 0.18.5 de npm está abandonada y tiene CVEs conocidos.
- **Filas:** son alimento las que tienen un N° numérico en la columna 0. Las de subgrupo se saltean. Los encabezados se leen por los códigos INFOODS de la fila 5 (`<PROTCNT>`, `<FAT>`, `<CHOCDF>`, `<CHOAVLDF>`, `<FIBTG>`, `<NA>`), no por la posición de la columna, porque cada grupo tiene columnas distintas. Hay dos columnas `<ENERC>`, una en kJ y otra en kcal: se usa la que dice "Kcal" en el encabezado de la fila 4.
- **Carbohidratos:** se usa `CHOAVLDF` (disponibles) si está. Si no, `CHOCDF` menos fibra, y si no hay fibra, `CHOCDF`. Coincide con cómo se rotulan los envases en el MERCOSUR.
- **Faltantes:** `...`, una celda vacía o un valor negativo cuentan como dato faltante. Un número escrito como texto ("12,5" o "0.5") se lee como número. Una columna que el grupo no mide (Grasas no tiene proteína ni carbohidratos) no es un faltante: vale 0. Medido el 2026-11-10: faltan carbohidratos en 21 de las 52 leches y en 79 de las 113 carnes, y grasa en 29 de los 93 vegetales.
- **Macros faltantes con kcal presente:**
  - Si falta uno solo de los tres macros, se deduce de las kcal con 4/4/9. Por ejemplo, en la leche: (kcal − 4·P − 9·G) / 4 ≈ 5,6 g de carbohidratos. Si da negativo, va 0. Si supera los 100 g menos los otros macros, se topa ahí.
  - Si faltan dos o tres, los faltantes van en 0 y quedan registrados, para que el resumen del import los cuente.
  - Medido sobre los datos reales el 2026-11-10: hay 141 macros deducidos. Los carbohidratos van de 0 a 10,9 g (el máximo es el de unas salchichas tipo Viena) y la grasa, de 0 a 3 g.
- **Kcal faltante:** si hay proteína, se calcula con 4/4/9 (los macros faltantes, en 0) y se marca `kcal_computed`. Si faltan kcal y proteína, la fila se descarta y queda en el resumen del import. Son unas 40, casi todas carnes con solo el análisis de grasa.
- **Identificación:** `source_ref` es `<Grupo>-<N°>` (por ejemplo, `Leche-306`). Un N° repetido dentro del grupo se descarta con el motivo "N° duplicado". Si la columna de especie tiene valor, va entre paréntesis en el nombre: "Amaranto, semilla, cruda (Amarantus caudatus)". Así se distinguen variedades que tienen el mismo nombre.
- **Licencia:** las planillas y la base derivada **no se commitean**. La atribución a la UNLu se muestra en Ajustes.

### 5.2 Open Food Facts

- `GET https://world.openfoodfacts.org/api/v2/product/{barcode}.json` con un User-Agent genérico (`mi-amigo-el-fit/0.1`), sin datos personales.
- Mapeo: `energy-kcal_100g` (si falta, `energy_100g` / 4.184), `proteins_100g`, `carbohydrates_100g`, `fat_100g`, `fiber_100g`, `sodium_100g` × 1000.
- Si faltan kcal o alguno de los tres macros, o el producto no existe, se abre el formulario de alimento propio con lo que haya y el código ya cargado. Los "no encontrado" también van a `off_cache`.

### 5.3 Búsqueda

FTS5 sobre nombre, marca y alias, sin acentos. Orden: primero los alimentos propios y los verificados, después más usados y más recientes, después la fuente (ARGENFOODS, Open Food Facts y la USDA) y por último la relevancia de FTS5. Antes de escribir, la hoja de carga muestra los recientes y frecuentes.

Cada palabra se busca como prefijo y se exigen todas. Para no ser tan literal (pedido del usuario, 2026-11-10):
- **Plural:** cada palabra acepta su singular. "huevos" encuentra "Huevo", "panes" encuentra "Pan" y "nueces" encuentra "Nuez". Las palabras de tres letras no se recortan.
- **Género:** las palabras que terminan en o/a aceptan la otra terminación, así "carne vacuna" encuentra "Vacuno, jugo de carne".
- **Palabras vacías:** los artículos, las preposiciones y las conjunciones (de, la, con, y…) no se exigen, salvo que la búsqueda no tenga otra palabra.

Desde el plan 10:
- **Sinónimos:** una tabla curada en `src/foods/synonyms.ts`. "cocido" encuentra "hervido", "aguacate" encuentra "palta" y "judías verdes" encuentra "chaucha". Lo que tiene la palabra escrita va antes que lo que la tiene por un sinónimo: "choclo" trae los choclos antes que el aceite de maíz.
- **Errores de tipeo:** si una palabra no encuentra nada, se cambia por las más parecidas de la base, con hasta 1 error (2 desde 8 letras). Las palabras de menos de 4 letras no se corrigen. Con 4 o 5, solo si coincide la primera letra o si el error es una transposición ("mate" no pasa a "paté"). La lista lo avisa: "No encontré «bannana». Parecidos:".
- **Coincidencia parcial:** si nada tiene todas las palabras, aparecen los que tienen al menos la mitad, primero los que tienen más, con un aviso. Los candidatos de Claude no usan lo parcial que exige una sola de dos palabras.

## 6. Flujos

### 6.1 Texto libre

1. En la pestaña **Texto** de una comida escribo "2 empanadas de carne y una coca de 500". La app crea un `llm_job` en `pending` y muestra un renglón "procesando…" en esa comida.
   - **Atajos (plan 9, [ADR-0013](../adr/0013-atajos-del-texto-libre-al-crear.md)).** Si el texto entero es "lo mismo que ayer" (con la comida o sin ella), el nombre de una comida guardada o el de un alimento propio con gramos, una medida o su porción habitual, se carga al instante, sin job ni Claude. Las entradas van en `ok`, salvo las de "lo mismo que ayer", que conservan su estado.
2. **Llamada 1 (extraer).** El worker toma el job y le pide a Claude este JSON, validado con zod:
   ```json
   {"items": [{"texto": "2 empanadas de carne", "nombre": "empanada de carne",
               "cantidad": 2, "unidad": "unidad", "gramos": 240,
               "estimacion_100g": {"kcal": 280, "proteina": 11, "carbohidratos": 27, "grasa": 14},
               "confianza": "media"}]}
   ```
3. **Candidatos.** Por cada ítem, la app busca hasta 5 candidatos en la base con el orden de la sección 5.3. Se buscan 20 y se sacan los que contradicen el texto (términos excluyentes: crudo o cocido, hervido o frito, entero o descremado…), antes de quedarse con 5.
4. **Llamada 2 (elegir).** Claude recibe los ítems con sus candidatos (`id`, nombre y fuente) y devuelve `{"elecciones": [{"item": 0, "food_id": 123}]}`, donde `food_id` puede ser `null`.
5. **Resultado.** Si hay un candidato elegido, se usa ese alimento con los gramos de la llamada 1. Si es `null`, se crea un alimento `llm` con `verified = false` y la estimación de la llamada 1. Las entradas reemplazan al renglón "procesando…" con `status = sin_revisar` y se suman a los totales. El job guarda, por entrada, el pedazo del texto y el nombre que leyó Claude.
6. **Revisión.** Al tocar una entrada `sin_revisar` puedo cambiar el alimento o los gramos y pasa a `ok`. Si el alimento era `llm`, confirmarlo lo marca `verified`, y la próxima vez el matcher lo encuentra como propio. Si se cambia el alimento de una entrada `sin_revisar` que vino de un texto, el nombre que leyó Claude queda como otro nombre del elegido, salvo que la búsqueda ya lo encuentre (plan 9).

Son dos llamadas porque con una sola Claude tendría que adivinar el nombre del alimento en la base ([ADR-0006](../adr/0006-texto-libre-en-dos-llamadas.md)).

### 6.2 Worker y fallas

- Toma de a un job por vez, el más viejo con `status = pending` y `next_attempt_at <= ahora`. Revisa la cola cada 5 segundos.
- **Respuesta que no valida:** se reintenta una vez, pasándole a Claude el error de validación. Si vuelve a fallar, el job pasa a `failed`.
- **Errores transitorios** (límite de uso, red, timeout de 120 s, `claude` que no puede correr o que arranca con un evento de inicio que no coincide): backoff de 1, 5 y 15 minutos y después cada hora, hasta 24 horas desde la creación. Después, `failed`. El otro proyecto propio dejó sin verificar cómo informa `claude -p` el límite de uso, así que el worker no intenta distinguirlo: lo trata como un error transitorio.
- **Errores que no se arreglan reintentando** (claude intentó usar una herramienta, la respuesta trae el token, un error del propio código): el job pasa a `failed` sin reintento y el worker avisa a Healthchecks. Ajuste del plan 5 (2026-11-12): reintentar 24 horas no cambiaría el resultado.
- **Job `failed`:** se ve en el diario con tres botones: "reintentar" (vuelve a `pending`), "cargar a mano" (abre Buscar con el primer ítem del texto) y "descartar" (en dos pasos). No se descarta en silencio.
- **Job que espera:** si ya falló un intento o nadie lo tomó en 10 minutos (token vencido, worker caído), se ve "Todavía no se pudo interpretar" con "cargar a mano" y "descartar". Hoy deja de refrescarse sola mientras espera un backoff largo.
- **Job colgado:** hay un solo worker, así que al arrancar devuelve a `pending` todos los jobs en `running` (Docker lo reinicia en segundos después de un deploy o una caída). Además, antes de tomar cada job devuelve los `running` de más de 10 minutos. Si pasaron 24 horas desde la creación, el job pasa a `failed`. Ajuste del plan 5 (2026-11-12): con "al arrancar, los de más de 10 minutos", un job cortado por un deploy quedaba en `running` para siempre.
- **Heartbeat:** ping a Healthchecks cada 5 minutos. Manda `/fail` en vez del ping mientras `claude` no pueda correr, y al primer error inesperado del ciclo.

### 6.3 Aislamiento de `claude -p`

Es un patrón que viene de otro proyecto propio:

- **Usuario:** sin privilegios dentro del contenedor del worker, con `HOME` propio y `~/.claude` vacío. El directorio de trabajo está vacío y sin `CLAUDE.md`.
- **Flags:** herramientas deshabilitadas, sin persistencia de sesión, salida `stream-json` y un turno.
- **Evento de inicio:** el worker lo lee. Si trae alguna herramienta o servidor MCP, o no informa las herramientas, mata el proceso y el job falla como error transitorio.
- **Versión fija** de Claude Code, con la actualización automática desactivada.
- **Credencial:** la pone quien despliega, por variable de entorno; vive fuera del repo, en un archivo del servidor con permisos 600.
- **`ANTHROPIC_API_KEY` no puede estar definida:** cambiaría la credencial que usa el worker. Hay un test que lo verifica.
- **Modelo:** se configura con la variable `LLM_MODEL`. Arranca en Sonnet 5.5.

El plan verifica los nombres exactos de los flags contra la versión que se instale.

### 6.4 Código de barras

1. La pestaña **Escanear** abre la cámara (getUserMedia) y decodifica con zxing-wasm. Safari no trae `BarcodeDetector`.
2. Se busca primero en `foods` por `source_ref`, después en `off_cache` y por último en la API (sección 5.2).
3. Con el alimento resuelto, se piden los gramos o la porción y se carga la entrada con `status = ok`.

### 6.5 Comidas guardadas y copiar de ayer

- **Guardar comida:** toma las entradas de una comida del día y crea un `saved_meal`.
- **Cargar guardada:** inserta sus ítems en la comida elegida.
- **"Copiar de ayer":** copia las entradas de la misma comida del día anterior. Los macros se recalculan con los valores actuales del alimento. Cada entrada conserva su estado: una `sin_revisar` sigue sin revisar, porque una estimación solo queda verificada cuando se confirma (6.1, paso 6).
- **Guardar una comida con entradas sin revisar:** no se permite. Primero hay que revisarlas.

## 7. Metas

- **Metabolismo basal (Mifflin-St Jeor):** hombre `10·kg + 6.25·cm − 5·edad + 5`; mujer `10·kg + 6.25·cm − 5·edad − 161`. El peso es el último registrado.
- **Factor de actividad:** sedentario 1.2, ligera 1.375, moderada 1.55, alta 1.725, muy alta 1.9.
- **Objetivo sobre el TDEE:** bajar −20 %, bajar suave −10 %, mantener 0 %, subir +10 %.
- **Proteína:** 1.8 g por kg de peso corporal.
- **Grasa:** 25 % de las kcal, con un mínimo de 0.6 g/kg.
- **Carbohidratos:** las kcal restantes, divididas por 4.
- **Agua:** 35 ml por kg.
- **Aviso:** si la meta de kcal queda por debajo del metabolismo basal, la app lo avisa y no bloquea.
- **Edición:** la calculadora muestra cada paso y cualquier valor se puede pisar. Guardar crea un registro en `goals` vigente desde hoy, con `source = manual` si hubo cambios a mano.
- **Asistente (plan 8):** en Metas, una charla con Claude que usa estos mismos cálculos. Claude propone kcal, proteína, grasa y agua dentro de rangos sanos; los carbohidratos salen de lo que queda. Guardar crea el registro en `goals` desde hoy, con `source = calculated` si coincide con la calculadora.
- **Gasto medido (plan 11):** con 6 semanas de pesajes y 4 de comidas, la app mide el gasto: el promedio de los días completos menos el cambio de la tendencia del peso (media exponencial, α = 0,1) por 7.700 kcal/kg, en 28 días. Se ve en Progreso al lado de la fórmula. Si difieren en más de 150 kcal, "Usar este gasto" recalcula las metas con el mismo objetivo y la misma calculadora. El asistente usa el gasto medido cuando existe ([ADR-0012](../adr/0012-tdee-adaptativo.md)).

## 8. Pantallas

PWA mobile-first, en español, con modo oscuro según el sistema y una barra inferior con tres pestañas. La estética se define al implementar.

1. **Hoy:**
   - fecha con flechas;
   - kcal restantes y barras de P, C y G contra la meta;
   - bloque de agua;
   - lista por comida con subtotales y marcas para `sin_revisar`, "procesando…" y `failed`.

   El "+" de cada comida abre una hoja de carga con las pestañas **Buscar**, **Escanear**, **Texto** y **Guardadas**, más "copiar de ayer".
2. **Detalle de entrada:** gramos o porción, macros calculados, de dónde sale el número (ARGENFOODS, propio, Open Food Facts o estimado por Claude), con la parte del texto si vino de uno (plan 9), cambiar alimento, borrar y confirmar si está `sin_revisar`.
3. **Progreso:** gráfico de peso con media móvil de 7 días, medidas por tipo, y kcal y proteína promedio de los últimos 7 días contra la meta.
4. **Ajustes:**
   - perfil y metas (calculadora);
   - alimentos propios;
   - comidas guardadas;
   - estado del worker (último job procesado y jobs fallidos) y del último backup;
   - atribución de ARGENFOODS y Open Food Facts.

## 9. Seguridad

- **Red:** acceso solo por Tailscale. El contenedor publica el puerto en `127.0.0.1:3100` y lo único que lo expone es `tailscale serve` ([ADR-0005](../adr/0005-acceso-por-tailscale.md)).
- **Identidad:** cada request verifica que `Tailscale-User-Login` sea igual a la variable `ALLOWED_TAILSCALE_LOGIN`. Si no, responde 403. Sin header, también 403.
- **Validación:** zod en cada server action y route handler. Las respuestas llevan los campos mínimos.
- **Secretos:** solo en `~/.config/mi-amigo-el-fit/` del servidor (archivos 600), nunca en el repo. La clave de las server actions entra al build como secreto de BuildKit. El `.gitignore` excluye `.env*`, `data/` y las planillas.
- **Datos de terceros:** a Open Food Facts solo le llega el código de barras. A Claude, el texto de la comida y los nombres de los candidatos. No le llegan el peso, las medidas ni el perfil, salvo en el asistente de metas, que manda el perfil y el peso ([ADR-0010](../adr/0010-perfil-a-claude-en-el-asistente-de-metas.md)), y el gasto medido ([ADR-0012](../adr/0012-tdee-adaptativo.md)).
- **Pre-lanzamiento:** antes de usarla con datos reales corre `hardening-seguridad` en modo pre-lanzamiento. No se da por lista con P0 abiertos.
- **Costos:** no hay APIs pagas, así que no hace falta tope de gasto. Si se pasa a una API key, hay que configurarlo.

## 10. Operación

- **Deploy** (actualizado el 2026-11-10, ver el [ADR-0001](../adr/0001-host-servidor-propio.md)):
  - El código llega al servidor con `git archive` desde la notebook y la imagen se construye allá. Los scripts de deploy no están en esta copia.
  - `docker compose up -d` levanta `app` (y `worker` desde el plan 5). La app corre las migraciones de Drizzle al arrancar.
  - Los comandos en el servidor los pega el usuario: el modo automático frena las escrituras remotas.
  - El procedimiento completo (runbook) no está en esta copia.
- **Backup:**
  - Un timer de systemd a las 03:30 corre el backup en línea de SQLite (API de better-sqlite3) a `/var/lib/mi-amigo-el-fit/backups/fit-YYYYMMDD.db`. Si el servidor estaba apagado a esa hora, corre al prender (`Persistent=true`).
  - Lo copia al VPS por Tailscale con `rsync`, con un usuario restringido (`fit-backup`) que solo puede escribir en `/srv/fit-backups` y no puede borrar. Conserva 14 días en cada lado.
  - Avisa a Healthchecks al empezar, al terminar bien y si falla.
  - La restauración se prueba al instalar.
- **Healthchecks:** dos checks, el heartbeat del worker (cada 5 minutos, gracia de 15) y el backup (diario, gracia de 2 horas).

## 11. Limitaciones y riesgos conocidos

| Limitación o riesgo | Consecuencia | Mitigación |
|---|---|---|
| No hay una base libre de platos argentinos | La comida de afuera es una estimación (±20–30 %) | Marca `sin_revisar`, confirmación y reutilización de lo confirmado |
| Open Food Facts tiene cobertura parcial en Argentina y datos cargados por la comunidad | Productos que no aparecen o con errores | Formulario de alimento propio con el código ya cargado |
| Licencia de ARGENFOODS: uso no comercial, sin autorización expresa para software | Riesgo si la app deja de ser personal | No se commitean los datos; atribución visible; pedir permiso a la UNLu si cambia el uso |
| PWA en iOS | Permiso de cámara repetido en modo instalado; push solo con la PWA instalada | Aceptado en la v1; push queda en el backlog |
| Tailscale apagado en el iPhone | La app no carga | VPN On Demand |
| Certificado ts.net | El nombre de la máquina queda en los logs públicos de Certificate Transparency | Aceptado |
| Límite de uso y vencimiento de la credencial | Texto libre demorado | Cola con backoff; carga manual siempre disponible; renovar la credencial antes de que venza |
| El servidor viejo y en casa | Sin app si se corta la luz o internet; riesgo de disco | Backup diario al VPS; mudar al VPS es copiar la base y levantar el compose |
| Fórmula de metas (±10 %) | Meta de kcal imprecisa | Editable; gasto medido con el registro y "Usar este gasto" (plan 11) |
| Mililitros tratados como gramos | Error en líquidos densos o livianos (aceite) | Porciones definidas en gramos por alimento |
| Alcance | La v1 crece y no se termina | Backlog explícito (2.2) |

## 12. Tests

- **Vitest, unitarios:**
  - `nutrition`: basal, TDEE, macros, totales y redondeo;
  - el mapeo de Open Food Facts, con fixtures JSON;
  - el importador de ARGENFOODS, con una planilla sintética que no usa datos de la UNLu;
  - el matcher y el orden de búsqueda;
  - la validación de las respuestas de Claude, con respuestas grabadas que incluyen casos inválidos;
  - el backoff del worker;
  - el middleware de identidad.
- **Integración:** Drizzle sobre SQLite en memoria, y el worker de punta a punta con `FakeProvider`.
- **Canario real:** verifica que `claude -p` arranque sin herramientas y que `ANTHROPIC_API_KEY` no esté definida. Se corre al instalar y después de cada actualización de Claude Code.
- **Set de evaluación del texto libre** (plan 9): `npm run eval:texto` corre frases con lo esperado por el pipeline real. Con el Claude real, a demanda y fuera de los tests y de CI.
- **Playwright** con viewport de iPhone: buscar "arroz", cargar 150 g en el almuerzo y ver los totales; registrar agua; registrar peso.

## 13. Criterios de completitud de la v1

1. La PWA se instala en el iPhone y abre por Tailscale con HTTPS.
2. Buscar "arroz" devuelve alimentos de ARGENFOODS, y cargar uno actualiza los totales del día.
3. Escanear un envasado que está en Open Food Facts crea el alimento y la entrada.
4. "2 empanadas de carne y una coca de 500" termina en entradas `sin_revisar` en menos de 2 minutos, con Claude disponible.
5. Las metas se calculan desde el perfil y se pueden editar. Los totales coinciden con los tests.
6. Se registran agua, peso y medidas, y se ve el gráfico de peso.
7. El backup llega al VPS y se probó una restauración.
8. `hardening-seguridad` en modo pre-lanzamiento sin P0 abiertos.
9. Siete días seguidos de uso real (criterio de éxito, sección 1).
