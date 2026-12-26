# Trackers de comidas open source frente a mi-amigo-el-fit

> Relevamiento del 2026-11-10, pedido por el usuario: ver si ya existe algo open source que haga esto, qué tomar y qué diferencial justifica hacerla propia. Las estrellas y el "último push" salen de la API de GitHub (`stargazers_count`, `pushed_at` en UTC). Un push puede ser de un bot, así que el dato muestra actividad y no garantiza mantenimiento. **s. v.** quiere decir "sin verificar": no lo encontré en la fuente o la fuente no lo dice.
>
> **Control por muestreo** (el mismo día, contra la API de GitHub y los archivos del repo de cada proyecto):
> - **Licencias, estrellas y fechas:** coinciden en NutriTrace, SparkyFitness (licencia propia: GitHub la marca `NOASSERTION`), OpenNutriTracker, tdeemon, FoodKcalNotes, wger y zxing-wasm.
> - **Contenido:** también se confirmaron cinco afirmaciones:
>   - FoodKcalNotes menciona `tailscale serve` y OAuth;
>   - el CHANGELOG de NutriTrace tiene el español y la 1.4.0;
>   - el README de NutriTrace nombra a Claude y la AGPL;
>   - la metodología de tdeemon usa 7700 y la media exponencial;
>   - la frase de OpenNutriTracker "reads language, not nutrition" es textual.
>
> El resto de las afirmaciones lleva su link y no se volvió a controlar una por una.

## 1. Resumen

- **Hay proyectos que hacen casi lo mismo.** El más cercano es **NutriTrace**: AGPL-3.0, un solo contenedor con Node, Express y SQLite (better-sqlite3), PWA, Open Food Facts y USDA, TDEE adaptativo, asistente compatible con Claude e interfaz en español desde la 1.4.0 (octubre de 2026). Le falta ARGENFOODS, y tiene login propio.
- **SparkyFitness** es el más completo (6.757 estrellas), pero su licencia es no comercial y está pensado para familias, con Postgres y apps nativas. **wger** es maduro (existe desde 2013), aunque gira alrededor del entrenamiento. **OpenNutriTracker** es una app nativa sin servidor, y su IA usa el mismo principio que el ADR-0006: el modelo lee el texto y los números salen de la base.
- **Conclusión: seguir con la propia y no forkear.** Los planes 1 y 2a ya están hechos y lo que falta de la v1 es acotado. Ningún proyecto trae una base argentina ni interpreta texto rioplatense contra ella. Forkear NutriTrace obliga a cambiar a Svelte y Express y a seguir a un único mantenedor que publica muy seguido.
- **Un diferencial pesa menos de lo que parece.** El acceso sin login también se logra con OIDC y `tsidp`, el proveedor de identidad de Tailscale.
- **Si solo importara tener un tracker andando mañana, convendría NutriTrace con ARGENFOODS cargado por su MCP.** Probarlo una tarde antes del plan 5 sirve de control: si su carga por texto alcanza, el plan 5 se puede achicar.

## 2. Tabla comparativa

### 2.1 Ficha de cada proyecto

| Proyecto | Licencia | Stack | Plataforma | Self-hosted | Multiusuario | Estrellas | Último push |
|---|---|---|---|---|---|---|---|
| [NutriTrace](https://github.com/TraceApps/nutritrace) | AGPL-3.0 | Svelte 5 y Vite; Node, Express 5 y SQLite (better-sqlite3); Android con Capacitor | PWA y Android | Sí, un contenedor | Sí, con modo de un solo usuario | 377 | 2026-11-10 (creado 2026-04-09) |
| [SparkyFitness](https://github.com/CodeWithCJ/SparkyFitness) | Propia, no comercial ("source-available") | React 19; Node, Express 5 y PostgreSQL; apps iOS y Android | Web, nativas y relojes | Sí, Docker Compose | Sí, familias con permisos | 6.757 | 2026-11-11 |
| [wger](https://github.com/wger-project/wger) | AGPL-3.0; datos CC | Python y Django; [app Flutter](https://github.com/wger-project/flutter) (AGPL-3.0, 991 estrellas) | Web, iOS y Android | Sí | Sí | 7.261 | 2026-11-10 |
| [OpenNutriTracker](https://github.com/simonoppowa/OpenNutriTracker) | GPL-3.0 | Flutter; Hive cifrado; backend de alimentos en Supabase | iOS y Android | No: los datos viven en el teléfono | No | 2.876 | 2026-11-10 |
| [tdeemon](https://github.com/tdeemon/tdeemon) | AGPL-3.0 | Go y SQLite, un binario | PWA | Sí | Sí, hogares | 3 | 2026-11-05 (creado 2026-10-19) |
| [foodlog](https://github.com/Chrishalaby/foodlog) | AGPL-3.0 | Angular, NestJS, PostgreSQL con Prisma | PWA | Sí | Sí, con aprobación del admin | 3 | 2026-10-23 |
| [FoodKcalNotes](https://github.com/brian901106/FoodKcalNotes) | MIT | Express, `node:sqlite`, React y Vite | PWA servida con `tailscale serve` | Sí, local | s. v. | 21 | 2026-10-28 (creado 2026-10-27) |
| [fud-ai](https://github.com/apoorvdarshan/fud-ai) | MIT | SwiftUI; Kotlin y Compose | iOS y Android | No | No | 524 | 2026-11-09 |
| [Waistline](https://github.com/davidhealey/waistline) | GPL-3.0 ([F-Droid](https://f-droid.org/en/packages/com.waist.line/)) | Cordova | Android | No | No | 757 | 2026-10-21 |
| [Energize](https://codeberg.org/epinez/Energize) | AGPL-3.0 ([ficha](https://linuxphoneapps.org/apps/com.flasskamp.energize/)) | Flutter | Android y Flatpak; iOS s. v. | No | No | 99 (Codeberg) | 2026-10-26 |
| [FoodYou](https://github.com/maksimowiczm/FoodYou) | GPL-3.0 | Kotlin | Android | No | No | 623 | 2026-11-01 |
| [kcal](https://github.com/kcal-app/kcal) | MPL-2.0 | PHP y Laravel; MySQL o PostgreSQL | Web | Sí | Sí | 357 | 2026-10-24 |
| [FitBook](https://github.com/brandonp2412/FitBook) | MIT | Flutter | Android y Windows | No | No | 177 | 2026-11-10 |

### 2.2 Contra las funciones de la v1

| Proyecto | Diario por comidas | Metas desde el perfil | Agua | Peso y medidas | Base regional | Código de barras | Texto libre con LLM | Guardadas / copiar | Español | Export / API |
|---|---|---|---|---|---|---|---|---|---|---|
| **mi-amigo-el-fit (v1)** | Sí, 5 comidas | Sí | Sí | Sí, media móvil de 7 días | ARGENFOODS (Argentina) | OFF (plan 4) | Sí (plan 5) | Sí | Rioplatense | Backup al VPS |
| NutriTrace | Sí, franjas configurables | Mifflin-St Jeor y modo adaptativo | Sí | Peso sí; medidas parcial, vía integraciones | No (USDA y OFF, con espejo local de OFF) | Sí; la cámara necesita HTTPS | Sí ("Smart Log"); el usuario trae su clave | Comidas, recetas y "Copy To" | Sí, desde 1.4.0 | API REST y MCP; importa MyFitnessPal, Cronometer, Lose It y Waistline |
| SparkyFitness | Sí, categorías propias | Varias fórmulas de BMR y % de grasa | Sí | Sí | Suiza, Canadá y Suecia | Sí | Sí, chat y foto | Comidas propias; copiar s. v. | README en español; interfaz s. v. | CSV y API en beta |
| wger | Planes y diario | Mifflin-St Jeor y factor por horas de actividad | No lo encontré | Sí, medidas libres | No (OFF e importador de USDA) | En la app Flutter | No lo encontré | Comidas dentro de planes | Sí | API REST |
| OpenNutriTracker | Sí, 4 comidas | Sí (IOM 2005, OMS) | Sí | Peso sí; medidas no lo encontré | BLS (Alemania); TBCA (Brasil) en el esquema, sin datos | Sí | Experimental, con clave propia; el modelo no da nutrientes | Comidas y recetas | Sí | JSON y CSV |
| tdeemon | Sí | TDEE medido, no por fórmula | s. v. | Peso sí | No | Sí | Por MCP; el modelo no hace cuentas | Recetas pesadas | No (inglés y croata) | ZIP con JSON y CSV; MCP |
| foodlog | Sí | Sí, con gasto adaptativo | s. v. | Peso sí | No (13.331 alimentos de USDA) | Sí | Foto, etiqueta y texto; el LLM estima | Comidas pasadas | s. v. | Import y export |
| fud-ai | Sí | Mifflin-St Jeor o Katch-McArdle, y adaptativo | Sí | Peso sí | No; fuera de OFF estima el LLM | Sí | Foto, texto y voz | s. v. | Sí | s. v. |
| Waistline | Sí | s. v. | s. v. | Peso | No (OFF y USDA) | Sí | No | s. v. | s. v. | Import y export |
| Energize | Sí | Metas calculables | s. v. | s. v. | Suiza | Sí | No | Sugerencias de comidas recientes | s. v. | Backups cifrados, también por WebDAV |
| kcal | Sí, hasta 8 comidas | Manuales, por día de la semana | No | No lo encontré | Sin fuente externa | No | No | Recetas | s. v. | s. v. |

## 3. Detalle por proyecto

### NutriTrace: el más cercano

- **Qué es:** un tracker self-hosted en un solo contenedor, con PWA y app de Android. Promete "no accounts, no telemetry" ([README](https://github.com/TraceApps/nutritrace)). Lo mantiene una sola persona y fue creado el 2026-04-09 ([API](https://api.github.com/repos/TraceApps/nutritrace)). La última versión estable es la 1.4.0, del 2026-10-09 ([CHANGELOG](https://github.com/TraceApps/nutritrace/blob/main/CHANGELOG.md)).
- **Stack:** Svelte 5, Vite 6, Node con Express 5 y better-sqlite3. Las migraciones corren al arrancar, y DuckDB es opcional para el espejo local de OFF ([README](https://github.com/TraceApps/nutritrace)).
- **Alimentos:** OFF y USDA. Para OFF se puede usar un espejo local en Parquet sin conexión, y hay escaneo de etiquetas con IA ([README](https://github.com/TraceApps/nutritrace)). El escáner por cámara no anda por HTTP plano ([CHANGELOG 1.3.0-dev01](https://github.com/TraceApps/nutritrace/blob/main/CHANGELOG.md)). La librería web que usa es s. v.
- **Metas:** ofrece tres modos: fijo, dinámico (según el gasto medido por un wearable) y adaptativo. El adaptativo hace una regresión lineal del peso sobre 35 días, usa 7700 kcal/kg y exige 21 días con datos. El asistente inicial usa Mifflin-St Jeor ([guía de metas](https://traceapps.github.io/docs/nutritrace/goals/)).
- **IA ("Trace"):** funciona con Claude, OpenAI, Gemini o un endpoint compatible con OpenAI, con la clave del usuario. Smart Log mira primero los alimentos, comidas y recetas guardados y lo comido ayer, y reparte lo dicho entre las comidas según palabras clave. Las herramientas `propose_*` muestran una tarjeta y no escriben hasta que el usuario confirma ([guía de Trace](https://traceapps.github.io/docs/nutritrace/trace/)).
- **Español:** se puede elegir desde la 1.4.0. La traducción es comunitaria, en Weblate ([CHANGELOG](https://github.com/TraceApps/nutritrace/blob/main/CHANGELOG.md)).
- **Auth:** tiene login propio con JWT y OIDC, y un modo de un solo usuario. No encontré autenticación por un header de proxy de confianza ([README](https://github.com/TraceApps/nutritrace), [CHANGELOG](https://github.com/TraceApps/nutritrace/blob/main/CHANGELOG.md)).
- **API:** la REST permite sumar comida, agua, comidas guardadas y datos corporales al diario. Crear un alimento del catálogo solo se puede por MCP (`create_food`) ([public-api.md](https://github.com/TraceApps/nutritrace/blob/main/docs/public-api.md)). Por ahí entraría ARGENFOODS (s. v. en la práctica).

### SparkyFitness: el más grande, con licencia no comercial

- La licencia permite usarlo sin fines comerciales, y las obras derivadas tienen que conservar esas condiciones ([LICENSE](https://github.com/CodeWithCJ/SparkyFitness/blob/main/LICENSE)). El README lo dice así: "source-available, not open source" ([README](https://github.com/CodeWithCJ/SparkyFitness)).
- **Stack:** el servidor es Express 5 con `pg` y el AI SDK de Vercel, con proveedores de Anthropic, Google y OpenAI ([package.json](https://github.com/CodeWithCJ/SparkyFitness/blob/main/SparkyFitnessServer/package.json)). La web es React 19 ([docs](https://codewithcj.github.io/SparkyFitness/)).
- **Alimentos:** OFF, USDA, FatSecret, Nutritionix, Mealie, Tandoor y las tablas suiza, canadiense y sueca ([README](https://github.com/CodeWithCJ/SparkyFitness)). El código de barras busca primero un alimento local y después el proveedor por defecto. Cambiar de fuente no pisa entradas pasadas ([búsqueda de alimentos](https://codewithcj.github.io/SparkyFitness/features/food/food-search)).
- **IA:** registra por chat y por foto, y pide confirmación antes de cargar. Los ítems sin emparejar quedan en borrador "with incomplete nutrition" ([asistente](https://codewithcj.github.io/SparkyFitness/features/ai-assistant)).
- **Metas:** ofrece varias fórmulas de BMR, el % de grasa por el método de la Marina de EE. UU. y un piso para que la meta no quede debajo del gasto en reposo ([ajustes de cálculo](https://codewithcj.github.io/SparkyFitness/features/settings/calculation-settings)).
- Para un solo usuario es demasiado: tiene Postgres, apps nativas, relojes, familias e integraciones con Garmin, Fitbit y otros.

### wger: maduro, centrado en el entrenamiento

- AGPL-3.0 y en desarrollo desde 2013 ([API](https://api.github.com/repos/wger-project/wger)). Registra calorías contra una base de OFF ([README](https://github.com/wger-project/wger)).
- Trae comandos para importar OFF y USDA (`import-off-products`, `import-usda-products`) ([comandos](https://github.com/wger-project/wger/tree/master/wger/nutrition/management/commands)).
- El BMR usa Mifflin-St Jeor. El factor de actividad promedia horas de sueño, trabajo, deporte y tiempo libre ([profile.py](https://github.com/wger-project/wger/blob/master/wger/core/models/profile.py)).
- La app Flutter escanea códigos de barras; el pedido se cerró con el PR #115 ([issue #5](https://github.com/wger-project/flutter/issues/5)). Hay traducción al español ([locale](https://github.com/wger-project/wger/tree/master/wger/locale)).
- El manual oficial todavía no tiene un capítulo de nutrición ([manual](https://wger.readthedocs.io/en/latest/manual/index.html)).

### OpenNutriTracker: la alternativa sin servidor, con la IA mejor pensada

- Está en la App Store y Google Play, sin cuenta, con los datos cifrados en el teléfono ([README](https://github.com/simonoppowa/OpenNutriTracker)). Las búsquedas van a un backend en Supabase con USDA y la BLS alemana. TBCA (Brasil) figura en el esquema pero todavía sin datos ([README](https://github.com/simonoppowa/OpenNutriTracker)).
- **IA:** está apagada por defecto y usa la clave del usuario. Según el README, "The model reads *language*, not nutrition". El pedido no tiene campos de nutrientes, y las cantidades se validan con los mismos límites que el parser sin IA ([README](https://github.com/simonoppowa/OpenNutriTracker)).
- **Implementación:**
  - Fija el modelo (`claude-haiku-5-5`) en vez de usar "latest" y fuerza la respuesta por herramienta para poder parsearla.
  - Clasifica los errores en auth, rechazado, facturación, no soportado y transitorio ([anthropic_meal_items_api.dart](https://github.com/simonoppowa/OpenNutriTracker/blob/main/lib/features/add_meal/data/anthropic_meal_items_api.dart)).
  - Si falla el LLM, cae al parser determinístico ([meal_text_interpreter.dart](https://github.com/simonoppowa/OpenNutriTracker/blob/main/lib/features/add_meal/domain/meal_text_interpreter.dart)).
- Tiene traducción al español ([l10n](https://github.com/simonoppowa/OpenNutriTracker/tree/main/lib/l10n)).
- **Por qué no reemplaza a la propia:** no tiene servidor ni backup automático al VPS, no trae base argentina y depende del backend del autor para buscar.

### tdeemon: misma filosofía, recién nacido

- Es un binario de Go con SQLite y una PWA. El modelo carga comidas por MCP, pero "does not do the arithmetic" ([README](https://github.com/tdeemon/tdeemon)). Tiene 3 estrellas y fue creado en octubre de 2026 ([API](https://api.github.com/repos/tdeemon/tdeemon)).
- Su valor está en la [metodología del TDEE adaptativo](https://github.com/tdeemon/tdeemon/blob/main/docs/methodology.md), clara y con constantes explícitas. Está resumida en la sección 4.

### foodlog, fud-ai y FoodKcalNotes: IA como centro

- **foodlog:** AGPL-3.0, Angular, NestJS y Postgres. Trae 13.331 alimentos de USDA FDC y busca códigos en OFF. Estima fotos, etiquetas y texto con el LLM y deja editar el resultado. El autor estima unos US$7 por mes con seis fotos por día ([README](https://github.com/Chrishalaby/foodlog)).
- **fud-ai:** MIT, nativa para iOS y Android, con 16 proveedores de LLM y la clave del usuario. Usa Mifflin-St Jeor o Katch-McArdle, metas adaptativas y 19 idiomas, entre ellos el español. Salvo lo que viene de OFF, los valores los estima el LLM ([README](https://github.com/apoorvdarshan/fud-ai)).
- **FoodKcalNotes:** MIT, es el más parecido en arquitectura ([README](https://github.com/brian901106/FoodKcalNotes)).
  - Es una PWA con SQLite servida con `tailscale serve`.
  - El LLM devuelve JSON con nombres y porciones, y el programa calcula las kcal: "熱量＝重量 × 每100g熱量 ÷ 100，由程式計算，不由模型給".
  - Cada ítem lleva su fuente: etiqueta, base local, web o estimación.
  - Una lista de términos excluyentes impide emparejar frito con al vapor o crudo con cocido.
  - Aprende alias.
  - Usa la suscripción de ChatGPT por OAuth en vez de una clave de API.
  - Los datos son de Taiwán.

### Los que no sirven para iPhone o para este caso

- **Waistline:** GPL-3.0, solo Android. Usa OFF y USDA y deja los datos en el dispositivo. La última versión, la 3.11.1, salió el 2026-08-15 ([F-Droid](https://f-droid.org/en/packages/com.waist.line/), [release](https://api.github.com/repos/davidhealey/waistline/releases/latest)).
- **Energize:** AGPL-3.0, en Flutter y alojado en Codeberg. Usa OFF, USDA y la tabla suiza, y hace backups cifrados por WebDAV ([ficha](https://linuxphoneapps.org/apps/com.flasskamp.energize/)).
- **FoodYou:** GPL-3.0, para Android. Usa OFF, USDA y la tabla suiza, y el autor "not accepting any code contributions" ([README](https://github.com/maksimowiczm/FoodYou)).
- **kcal:** MPL-2.0, Laravel. Es un diario con recetas y metas por día de la semana, sin fuente externa de alimentos ([README](https://github.com/kcal-app/kcal)).
- **FitBook:** MIT, Flutter, sin conexión. Trae más de 7.000 alimentos del dataset CORGIS y busca en OFF ([README](https://github.com/brandonp2412/FitBook)).
- **Proyectos chicos de 2026:** hay self-hosted con PWA y SQLite de 0 a 17 estrellas, como [macrotracker](https://github.com/jacobstephens2/macrotracker) (MIT, Express y SQLite), [macrotrackr](https://github.com/arogan178/macrotrackr) (AGPL-3.0) y [LibreLog](https://github.com/longestmt/librelog) (GPL-3.0). No conviene adoptarlos.
- **Integraciones conversacionales:** [nutrition-mcp](https://github.com/akutishevsky/nutrition-mcp) (MIT, unas 60 herramientas MCP sobre Supabase) y [home-assistant-calorie-tracker](https://github.com/kgstorm/home-assistant-calorie-tracker) (MIT, carga por voz con Home Assistant).

### Recetas, solo como referencia

- **Mealie:** AGPL-3.0, 13.873 estrellas ([API](https://api.github.com/repos/mealie-recipes/mealie)). Tiene "Import with AI", que arma recetas desde URL, imagen o texto ([features](https://mealie.io/documentation/getting-started/features/)).
- **Tandoor:** AGPL-3.0 con una cláusula que restringe la venta ([README](https://github.com/TandoorRecipes/recipes)).
- Solo sirven si las recetas entran al alcance. SparkyFitness y NutriTrace ya importan desde Mealie.

### Lo que no encontré

No encontré ningún tracker open source en español ni que use una tabla argentina. La búsqueda web dio apps cerradas de la App Store y [LibreCalories](https://sourceforge.net/projects/librecalories/), sin datos argentinos a la vista. En GitHub, los topics `calorie-tracker` (335 repos), `nutrition-tracker` (229), `food-tracker` (88) y `macro-tracker` (68) tienen muchos proyectos de 2026 con IA y casi todos con menos de 30 estrellas ([API de búsqueda](https://api.github.com/search/repositories?q=topic:calorie-tracker&sort=stars&order=desc)).

## 4. Qué podemos tomar

**Sobre licencias:** de proyectos MIT o Apache se puede copiar código, conservando el aviso. De proyectos GPL o AGPL conviene tomar solo ideas. Copiar su código obliga a licenciar lo derivado igual al distribuirlo, y en AGPL también al ofrecerlo por red a terceros. Un repo privado de uso propio no dispara esa obligación, pero así el repo queda limpio.

### Plan 2b: cuerpo y ajustes

| Qué | De dónde | Tipo | Comentario |
|---|---|---|---|
| Aceptar coma decimal en peso y medidas ("72,5") | [CHANGELOG de NutriTrace, 1.2.0](https://github.com/TraceApps/nutritrace/blob/main/CHANGELOG.md) | Idea | En Argentina se escribe con coma. Verificar que los inputs actuales lo acepten. |
| Tendencia del peso con media exponencial: `T = T + 0,1 · (W − T)` | [Hacker's Diet](https://fourmilab.ch/hackdiet/www/subsection1_4_1_0_8.html) | Fórmula publicada | Con días sin pesarse, tdeemon avanza `1 − 0,9ⁿ` de la diferencia ([methodology.md](https://github.com/tdeemon/tdeemon/blob/main/docs/methodology.md)). No deja huecos y es la base del TDEE adaptativo. El spec dice media móvil de 7 días, así que cambiarla requiere tu OK. |
| % de grasa estimado desde cuello, cintura y cadera (método de la Marina de EE. UU.) | [SparkyFitness](https://codewithcj.github.io/SparkyFitness/features/settings/calculation-settings) | Fórmula pública | La v1 ya pide esas medidas. Calcular el % sería ampliar el alcance: va al backlog salvo que lo apruebes. |
| Exportar CSV o JSON desde Ajustes | [OpenNutriTracker](https://github.com/simonoppowa/OpenNutriTracker), [tdeemon](https://github.com/tdeemon/tdeemon) | Idea | Para el backlog. El backup al VPS cubre la recuperación, no la portabilidad. |

### Plan 4: código de barras

| Qué | De dónde | Licencia | Comentario |
|---|---|---|---|
| Lector: `barcode-detector` como ponyfill, sobre `zxing-wasm` | [barcode-detector](https://github.com/Sec-ant/barcode-detector), [zxing-wasm](https://github.com/Sec-ant/zxing-wasm) | MIT | Safari de iOS trae `BarcodeDetector` "disabled by default" ([caniuse](https://caniuse.com/mdn-api_barcodedetector)), así que hace falta el ponyfill. Lee EAN-13, EAN-8, UPC-A y UPC-E. |
| Servir el `.wasm` desde la app | [zxing-wasm](https://github.com/Sec-ant/zxing-wasm) | MIT | Por defecto se baja de jsDelivr. Con `prepareZXingModule` y `locateFile` se sirve local, sin depender de un CDN y sin abrir la CSP. El lector pesa unos 1,04 MiB: cargarlo solo en la pantalla del escáner. |
| Descartar `html5-qrcode` | [releases](https://api.github.com/repos/mebjas/html5-qrcode/releases/latest) | Apache-2.0 | Su última versión es la v2.3.8, de abril de 2023. Si se quiere solo 1D, la alternativa activa es [quagga2](https://github.com/ericblade/quagga2) (MIT). |
| Cuidar la cámara en la PWA instalada | [WebKit 215884](https://bugs.webkit.org/show_bug.cgi?id=215884), [WebKit 212040](https://bugs.webkit.org/show_bug.cgi?id=212040) | — | En modo standalone, iOS vuelve a pedir el permiso si cambia el hash, y el stream se corta al cambiar de ruta. Conviene abrir la cámara en una sola vista sin navegar y cerrarla al salir. Probarlo en el iPhone real. |
| Respaldo sin cámara en vivo | [zxing-wasm](https://github.com/Sec-ant/zxing-wasm) (`readBarcodes` acepta `File` o `Blob`); [OpenNutriTracker](https://github.com/simonoppowa/OpenNutriTracker) deja pegar el código | MIT / idea | Un `<input type="file" accept="image/*" capture="environment">` saca la foto, la decodifica y, si falla, deja tipear el número. |
| Respetar los límites de OFF | [API de OFF](https://openfoodfacts.github.io/openfoodfacts-server/api/) | ODbL (datos), CC BY-SA (imágenes) | Los límites son 15 consultas de producto por minuto y 10 búsquedas por minuto por IP, y piden un User-Agent `App/Versión (contacto)`. La cache ya está en el diseño. Agregar la atribución de OFF en Ajustes, junto a la de ARGENFOODS. |
| Esperar faltantes | [OFF Argentina](https://ar.openfoodfacts.org/) | — | OFF tiene 16.963 productos argentinos, así que muchos códigos no van a estar. Flujo sugerido: si no aparece, crear un alimento propio desde la etiqueta con el código asociado. OpenNutriTracker y foodlog hacen algo así. |
| Primero lo local, después OFF | [SparkyFitness](https://codewithcj.github.io/SparkyFitness/features/food/food-search) | Idea | Al escanear, buscar primero en alimentos propios y en la cache. Cambiar la fuente nunca reescribe entradas pasadas, algo que la v1 ya cumple al copiar los macros a la entrada. |
| SDK oficial de OFF | [openfoodfacts-js](https://github.com/openfoodfacts/openfoodfacts-js) (`@openfoodfacts/openfoodfacts-nodejs`) | Apache-2.0 | Es opcional: con un `fetch` a la API alcanza para leer un producto por código. |

### Plan 5: texto libre con LLM

| Qué | De dónde | Tipo | Comentario |
|---|---|---|---|
| Confirmación del principio del ADR-0006 | [OpenNutriTracker](https://github.com/simonoppowa/OpenNutriTracker), [tdeemon](https://github.com/tdeemon/tdeemon), [FoodKcalNotes](https://github.com/brian901106/FoodKcalNotes) | Validación | Tres proyectos independientes llegaron a lo mismo: el modelo interpreta y el código calcula. |
| Fuente visible por ítem (base, propio, OFF, estimación) | [FoodKcalNotes](https://github.com/brian901106/FoodKcalNotes) | Idea (MIT) | Encaja con `sin_revisar`: el detalle de la entrada muestra de dónde salió el número. |
| Términos excluyentes para descartar candidatos ("frito" contra "hervido", "crudo" contra "cocido") | [FoodKcalNotes](https://github.com/brian901106/FoodKcalNotes) (`EXCLUSIVE` en `server/journal.js`) | Código o idea (MIT) | Sirve con los nombres de ARGENFOODS ("hervido", "crudo"). Se puede aplicar antes de la segunda llamada para no ofrecer candidatos contradictorios. |
| Recalcular al editar los gramos sin volver a llamar al LLM | [FoodKcalNotes](https://github.com/brian901106/FoodKcalNotes) | Idea | Probablemente ya salga del diseño, porque los macros son por 100 g. |
| Modelo fijo, respuesta forzada al schema, cantidades con límites y errores clasificados (reintentar solo los transitorios) | [OpenNutriTracker](https://github.com/simonoppowa/OpenNutriTracker/blob/main/lib/features/add_meal/data/anthropic_meal_items_api.dart) | Idea (GPL) | Con `claude -p`, la validación con zod ya está prevista. Los tipos de error sirven para los estados del job y el ping a Healthchecks. |
| Atajo antes del LLM: comidas guardadas, alimentos propios y lo de ayer | [Smart Log de NutriTrace](https://traceapps.github.io/docs/nutritrace/trace/) | Idea (AGPL) | Si "lo mismo que ayer" o un alimento propio empareja exacto, no hace falta llamar al LLM. También separa por comida según palabras clave ("a la noche", "en el almuerzo"). |
| Parser determinístico de respaldo | [OpenNutriTracker](https://github.com/simonoppowa/OpenNutriTracker/blob/main/lib/features/add_meal/domain/meal_text_interpreter.dart); en JS, [parse-ingredient](https://github.com/jakeboone02/parse-ingredient) (MIT, unidades configurables) | Idea / librería | Resuelve casos como "200 g de arroz" sin LLM. No es necesario para la v1. [ingredient-parser](https://github.com/strangetom/ingredient-parser) (Python, MIT) apunta a recetas en inglés; el soporte de español es s. v. |
| Porciones argentinas para estimar gramos | [AFDAA, Atlas Fotográfico Digital de Alimentos Argentinos](https://www.renhyd.org/renhyd/article/view/1925) | Dato | Tiene 292 fotos en 103 series y se validó con 277 adultos. Lo desarrolló la UNLaM con apoyo de UNICEF y se usó en la ENNyS 2. El abstract lo describe como "digital y gratuito"; la licencia del atlas es s. v. y la del artículo es CC BY-NC-SA 4.0. Sirve para armar una tabla corta de porciones típicas (empanada, milanesa, porción de tarta) para la primera llamada. |
| Set de evaluación propio | [NutriBench](https://arxiv.org/abs/2407.12843) (ICLR 2025) | Método | NutriBench tiene 11.857 descripciones de comidas armadas desde USDA FDC, con sesgo a la dieta de EE. UU. La licencia del dataset es s. v. Lo útil es el método: 50 a 100 frases rioplatenses con los ítems y gramos esperados, corridas en cada cambio de prompt. Las fixtures del ADR-0006 prueban el código; este set mide la precisión. |

### Backlog

| Ítem del backlog | Qué tomar | De dónde |
|---|---|---|
| 5. TDEE adaptativo | La metodología de tdeemon, con constantes explícitas. (1) Media exponencial con α = 0,1. (2) Regresión sobre 42 días, con `TDEE = ingesta − pendiente × 7700 / 7`. (3) Excluye 14 días después de un cambio de ingesta mayor al 10 %. (4) Un día sin registro cuenta como desconocido, no como cero. (5) Exige al menos 14 días, 7 con registro y 6 pesajes. (6) Da un intervalo del 80 %. NutriTrace usa 35 días y exige 21. Para entender por qué 7700 kcal/kg fijo es una simplificación, ver el modelo dinámico de Hall, que simula la adaptación del gasto. | [methodology.md](https://github.com/tdeemon/tdeemon/blob/main/docs/methodology.md), [metas de NutriTrace](https://traceapps.github.io/docs/nutritrace/goals/), [Hall et al., Lancet 2011](https://pubmed.ncbi.nlm.nih.gov/21872751/), [apéndice con ecuaciones](https://www.niddk.nih.gov/-/media/Files/BWP/Hall_Lancet_Web_Appendix.pdf) |
| 6. USDA FoodData Central | Los datos son CC0 ("in the public domain"), se bajan en CSV o JSON, y la API permite 1.000 consultas por hora. foodlog muestra que alcanza un subconjunto curado de unos 13.000 alimentos. wger tiene un importador (AGPL, solo de referencia). Los nombres están en inglés: hay que traducir el subconjunto una vez. | [API de FDC](https://fdc.nal.usda.gov/api-guide/), [descargas](https://fdc.nal.usda.gov/download-datasets/), [foodlog](https://github.com/Chrishalaby/foodlog), [wger](https://github.com/wger-project/wger/tree/master/wger/nutrition/management/commands) |
| 7. Ollama | Diseñar el proveedor para que acepte un endpoint compatible con OpenAI. Es lo que soportan OpenNutriTracker, SparkyFitness, NutriTrace, foodlog y fud-ai. | READMEs de cada uno (sección 3) |
| 8. Recordatorios push | iOS y iPadOS 16.4 o más nuevos aceptan Web Push en apps agregadas a la pantalla de inicio, con el permiso pedido tras un toque del usuario. | [WebKit](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/) |
| 9. Foto de la etiqueta | "Scan Label" de NutriTrace llena el editor de alimentos desde la foto con un modelo de visión. foodlog guarda productos desconocidos desde una foto de la etiqueta. Si `claude -p` acepta imágenes en este esquema es s. v. | [Trace](https://traceapps.github.io/docs/nutritrace/trace/), [foodlog](https://github.com/Chrishalaby/foodlog) |
| 3. Chat sobre mis datos | NutriTrace (20 herramientas, escritura apagada por defecto), tdeemon (23) y nutrition-mcp (unas 60, MIT) exponen MCP. Choca con el worker sin herramientas, así que sería otra superficie, solo de lectura y con su propio ADR. | [NutriTrace](https://github.com/TraceApps/nutritrace), [tdeemon](https://github.com/tdeemon/tdeemon), [nutrition-mcp](https://github.com/akutishevsky/nutrition-mcp) |
| 4. Carga por Telegram | tdeemon manda notificaciones por Telegram. [eait-telegram](https://github.com/kirmalyshev/eait-telegram) (MIT) es un bot que evalúa fotos de comidas. | [tdeemon](https://github.com/tdeemon/tdeemon) |
| 10. Rutinas deportivas | Antes de construirlas, conviene evaluar wger self-hosted: tiene rutinas con progresión, base de ejercicios y API REST, y la app solo leería su API. | [wger](https://github.com/wger-project/wger) |
| Acceso | Si alguna vez se adopta una app con OIDC, `tsidp` da login con la identidad de Tailscale. Es un proyecto comunitario. | [tsidp](https://github.com/tailscale/tsidp), [docs](https://tailscale.com/docs/features/tsidp) |

### Datos de alimentos de la región

| Base | Qué es | Licencia | Utilidad |
|---|---|---|---|
| ARGENFOODS (UNLu) | Ya está en uso | No comercial, con atribución (ADR-0004 del repo, `docs/adr/0004-base-de-alimentos.md`) | Base principal |
| [OFF Argentina](https://ar.openfoodfacts.org/) | 16.963 productos | ODbL | Código de barras |
| [OFF en Parquet](https://huggingface.co/datasets/openfoodfacts/product-database) | 4,9 millones de filas de alimentos | ODbL (y AGPL en la ficha) | Espejo local filtrado por Argentina, si OFF falla seguido. Es demasiado para la v1. |
| [TBCA](https://www.tbca.net.br/) (USP, Brasil) | Unos 3.500 alimentos | Según la búsqueda, la consulta es gratuita y el uso de la base en otra herramienta requiere licencia paga; los materiales complementarios son CC BY-NC-ND 4.0 (s. v. en el sitio) | Poca: es comida brasileña |
| TACO (NEPA-UNICAMP, Brasil) | Tabla brasileña | s. v. | Poca |
| [BEDCA](https://www.bedca.net/bdpub/UsoBD.pdf) (España) | Base española | Permitida para uso personal o educativo; el resto requiere autorización | Nombres en castellano, comida de España. Poca. |
| LATINFOODS (FAO/INFOODS) | Red regional; tabla preliminar de América Latina de 1998 | s. v. | No encontré una descarga vigente ([ALAN](https://www.alanrevista.org/ediciones/2014/3/art-8)) |
| [AFDAA](https://www.renhyd.org/renhyd/article/view/1925) | Porciones fotografiadas y validadas | Atlas: s. v. | Gramos por porción para el LLM (plan 5) |

## 5. Diferenciales

### 5.1 Los que ya tiene

| Diferencial | ¿Alguien más lo tiene? | Peso | Por qué |
|---|---|---|---|
| Texto rioplatense ("2 empanadas de carne y una coca de 500") emparejado contra una base argentina | Otros tienen texto libre con LLM (NutriTrace, OpenNutriTracker, SparkyFitness, foodlog, tdeemon), pero ninguno contra una tabla argentina ni ajustado al castellano de acá | **Alto** | Es la función que más baja la fricción diaria y es donde una app genérica falla más: unidades como "una coca de 500" o "un cuarto de helado", nombres locales y porciones. |
| ARGENFOODS y búsqueda en castellano tolerante a plurales, género y palabras vacías | Nadie trae ARGENFOODS. Cualquier app con OFF tiene los 16.963 productos argentinos. | **Medio** | La importación trae 427 alimentos (`PROXIMOS-PASOS.md`) y se podría cargar en NutriTrace por MCP. La búsqueda ajustada al castellano no se lleva fácil a otra app. |
| Interfaz a medida (Hoy con lo que te queda, una mano, dirección visual B) | Por definición, no | **Alto, pero subjetivo** | El criterio de éxito de la v1 es usarla 7 días seguidos. La herramienta que da gusto usar es la que se sigue usando. |
| Entradas `sin_revisar` que cuentan igual, y alimentos que se aprenden al confirmarlos | FoodKcalNotes guarda resultados y aprende alias. NutriTrace exige confirmar antes de escribir. | **Medio** | Es una decisión de producto razonable y propia. No es exclusiva. |
| Control total: stack conocido, backup al VPS y Healthchecks | Cualquiera self-hosted lo da a medias | **Medio** | Ninguna actualización ajena rompe nada. La contracara es que el mantenedor único pasás a ser vos. |
| Sin login: identidad por el header de `tailscale serve` | Ninguno usa el header, pero NutriTrace y SparkyFitness aceptan OIDC y `tsidp` lo resuelve con la identidad de Tailscale | **Bajo** | Es cómodo, pero no justifica una app propia. |

### 5.2 Los que podría tener

| Diferencial posible | ¿Alguien lo tiene? | Peso | Comentario |
|---|---|---|---|
| Porciones argentinas (AFDAA) en la primera llamada | No | **Medio-alto** | Los gramos son la parte que el modelo adivina. Una tabla corta de porciones locales debería bajar el error. Medirlo con el set de evaluación. |
| Platos argentinos compuestos (empanada, milanesa napolitana, tarta, pizza por porción) armados como comidas guardadas desde ARGENFOODS | No | **Alto** | Primero hay que verificar qué platos trae ARGENFOODS. Sin esto, el LLM estima justo lo que más se come. |
| Set de evaluación rioplatense | No (NutriBench es de EE. UU.) | **Medio** | Permite cambiar prompts o modelo, incluido Ollama, sabiendo si mejora o empeora. |
| TDEE adaptativo transparente | NutriTrace, tdeemon, fud-ai y foodlog | **Bajo como diferencial** | Es útil como función, pero ya existe. Conviene copiar la metodología de tdeemon. |
| Chat sobre los datos, resumen semanal, Telegram | NutriTrace, tdeemon y nutrition-mcp tienen variantes | **Bajo** | Valen como funciones, no como razón para construir. |

### 5.3 Balance honesto

- **Lo que ninguna alternativa da** es lo argentino y lo rioplatense, junto con una interfaz hecha para vos. Si eso pesa poco, lo racional es adoptar NutriTrace: cubre casi toda la v1, está en español y corre en un contenedor sobre SQLite.
- **Si pesa,** seguir tiene sentido porque lo caro ya está hecho: diario, búsqueda FTS en castellano, ARGENFOODS, metas, guardadas y copiar de ayer, con 260 tests. Lo que falta (deploy, cuerpo, código de barras y texto libre) es acotado, y las secciones 4 y 5 dan atajos concretos para cada parte.
- **Forkear no conviene.** NutriTrace usa otro stack, publica muy seguido (llegó a la [1.0.0-rc.42](https://deddit.petersanchez.com/g/selfhosted@lemmy.world/p/2JphPyHjPwMBcXHXxC-NutriTrace-v100rc42-released-selfhosted-nutritio) y a la 1.4.0 en seis meses) y su IA se basa en herramientas con escritura, que choca con el worker sin herramientas. SparkyFitness tiene licencia no comercial y es demasiado grande. wger tiene la nutrición como función secundaria.

## 6. Fuentes

**Proyectos**
- NutriTrace: [repo](https://github.com/TraceApps/nutritrace) · [API de GitHub](https://api.github.com/repos/TraceApps/nutritrace) · [CHANGELOG](https://github.com/TraceApps/nutritrace/blob/main/CHANGELOG.md) · [metas](https://traceapps.github.io/docs/nutritrace/goals/) · [Trace](https://traceapps.github.io/docs/nutritrace/trace/) · [API pública](https://github.com/TraceApps/nutritrace/blob/main/docs/public-api.md)
- SparkyFitness: [repo](https://github.com/CodeWithCJ/SparkyFitness) · [LICENSE](https://github.com/CodeWithCJ/SparkyFitness/blob/main/LICENSE) · [docs](https://codewithcj.github.io/SparkyFitness/) · [asistente](https://codewithcj.github.io/SparkyFitness/features/ai-assistant) · [comidas](https://codewithcj.github.io/SparkyFitness/features/diary/meals) · [búsqueda de alimentos](https://codewithcj.github.io/SparkyFitness/features/food/food-search) · [ajustes de cálculo](https://codewithcj.github.io/SparkyFitness/features/settings/calculation-settings) · [package.json del servidor](https://github.com/CodeWithCJ/SparkyFitness/blob/main/SparkyFitnessServer/package.json)
- wger: [repo](https://github.com/wger-project/wger) · [profile.py](https://github.com/wger-project/wger/blob/master/wger/core/models/profile.py) · [comandos de nutrición](https://github.com/wger-project/wger/tree/master/wger/nutrition/management/commands) · [locale](https://github.com/wger-project/wger/tree/master/wger/locale) · [app Flutter](https://github.com/wger-project/flutter) · [issue de código de barras](https://github.com/wger-project/flutter/issues/5) · [manual](https://wger.readthedocs.io/en/latest/manual/index.html)
- OpenNutriTracker: [repo](https://github.com/simonoppowa/OpenNutriTracker) · [anthropic_meal_items_api.dart](https://github.com/simonoppowa/OpenNutriTracker/blob/main/lib/features/add_meal/data/anthropic_meal_items_api.dart) · [meal_text_interpreter.dart](https://github.com/simonoppowa/OpenNutriTracker/blob/main/lib/features/add_meal/domain/meal_text_interpreter.dart) · [l10n](https://github.com/simonoppowa/OpenNutriTracker/tree/main/lib/l10n)
- tdeemon: [repo](https://github.com/tdeemon/tdeemon) · [methodology.md](https://github.com/tdeemon/tdeemon/blob/main/docs/methodology.md)
- [foodlog](https://github.com/Chrishalaby/foodlog) · [fud-ai](https://github.com/apoorvdarshan/fud-ai) · [FoodKcalNotes](https://github.com/brian901106/FoodKcalNotes) · [nutrition-mcp](https://github.com/akutishevsky/nutrition-mcp) · [home-assistant-calorie-tracker](https://github.com/kgstorm/home-assistant-calorie-tracker)
- [Waistline](https://github.com/davidhealey/waistline) · [Waistline en F-Droid](https://f-droid.org/en/packages/com.waist.line/) · [Energize](https://codeberg.org/epinez/Energize) · [ficha de Energize](https://linuxphoneapps.org/apps/com.flasskamp.energize/) · [FoodYou](https://github.com/maksimowiczm/FoodYou) · [kcal](https://github.com/kcal-app/kcal) · [FitBook](https://github.com/brandonp2412/FitBook)
- [macrotracker](https://github.com/jacobstephens2/macrotracker) · [macrotrackr](https://github.com/arogan178/macrotrackr) · [LibreLog](https://github.com/longestmt/librelog) · [eait-telegram](https://github.com/kirmalyshev/eait-telegram) · [LibreCalories](https://sourceforge.net/projects/librecalories/)
- Mealie: [repo](https://github.com/mealie-recipes/mealie) · [features](https://mealie.io/documentation/getting-started/features/) · Tandoor: [repo](https://github.com/TandoorRecipes/recipes)
- Búsquedas por topic en GitHub: [calorie-tracker](https://github.com/topics/calorie-tracker) · [nutrition-tracker](https://github.com/topics/nutrition-tracker) · [food-tracker](https://github.com/topics/food-tracker) · [macro-tracker](https://github.com/topics/macro-tracker)

**Código de barras y PWA**
- [barcode-detector](https://github.com/Sec-ant/barcode-detector) · [zxing-wasm](https://github.com/Sec-ant/zxing-wasm) · [html5-qrcode](https://github.com/mebjas/html5-qrcode) · [quagga2](https://github.com/ericblade/quagga2) · [caniuse: BarcodeDetector](https://caniuse.com/mdn-api_barcodedetector)
- [WebKit bug 215884](https://bugs.webkit.org/show_bug.cgi?id=215884) · [WebKit bug 212040](https://bugs.webkit.org/show_bug.cgi?id=212040) · [Web Push en iOS 16.4](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)
- [tsidp](https://github.com/tailscale/tsidp) · [docs de tsidp](https://tailscale.com/docs/features/tsidp)

**Datos de alimentos**
- Open Food Facts: [API, límites y licencias](https://openfoodfacts.github.io/openfoodfacts-server/api/) · [Argentina](https://ar.openfoodfacts.org/) · [SDK de JS](https://github.com/openfoodfacts/openfoodfacts-js) · [dump en Parquet](https://huggingface.co/datasets/openfoodfacts/product-database)
- USDA FDC: [guía de la API y licencia](https://fdc.nal.usda.gov/api-guide/) · [descargas](https://fdc.nal.usda.gov/download-datasets/)
- [AFDAA (RENHyD 2023)](https://www.renhyd.org/renhyd/article/view/1925) · [TBCA](https://www.tbca.net.br/) · [BEDCA, condiciones de uso](https://www.bedca.net/bdpub/UsoBD.pdf) · [LATINFOODS (ALAN)](https://www.alanrevista.org/ediciones/2014/3/art-8)

**LLM, parsers y TDEE**
- [NutriBench (arXiv)](https://arxiv.org/abs/2407.12843) · [página del proyecto](https://mehak126.github.io/nutribench.html)
- [ingredient-parser](https://github.com/strangetom/ingredient-parser) · [parse-ingredient](https://github.com/jakeboone02/parse-ingredient)
- [The Hacker's Diet](https://www.fourmilab.ch/hackdiet/) · [cálculo de la tendencia](https://fourmilab.ch/hackdiet/www/subsection1_4_1_0_8.html)
- [Hall et al., Lancet 2011](https://pubmed.ncbi.nlm.nih.gov/21872751/) · [apéndice](https://www.niddk.nih.gov/-/media/Files/BWP/Hall_Lancet_Web_Appendix.pdf) · [Body Weight Planner (NIDDK)](https://www.niddk.nih.gov/research-funding/at-niddk/labs-branches/laboratory-biological-modeling/integrative-physiology-section/research/body-weight-planner)
