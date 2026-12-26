# ADR-0011 — Sumar la USDA (SR Legacy), curada y traducida, a la base de alimentos

**Estado:** Aceptada (2026-11-12). El usuario respondió "Sí, planearla con 2, 3 y 4" a la pregunta de sumar la USDA curada y traducida.
**Fecha:** 2026-11-12
**Modifica:** el [ADR-0004](0004-base-de-alimentos.md) en su criterio para la USDA ("se importa si en las dos primeras semanas de uso el LLM estima ingredientes básicos con frecuencia"). El resto del ADR-0004 sigue igual: ARGENFOODS no se commitea, Open Food Facts recibe solo el código y lo propio manda.

## Contexto

El ADR-0004 eligió ARGENFOODS, Open Food Facts, los alimentos propios y las estimaciones del LLM. Dejó la USDA en el backlog, con un criterio medible: importarla solo si en las dos primeras semanas Claude estimaba seguido ingredientes básicos (fideos, avena, yerba).

Lo que se sabe hoy, sin esas dos semanas:
- **ARGENFOODS es chica:** la importación deja 427 alimentos. Faltan platos, yerba, fideos, facturas y alfajores, y unos 40 cortes de carne no tienen kcal (ADR-0004).
- **La búsqueda arma los candidatos de Claude** en el texto libre (plan 5). Un ingrediente que no está en la base no tiene candidato, y Claude crea un alimento estimado y sin verificar.
- **Lo mismo pasa en "Cargar a mano":** si no está, hay que crearlo.

El usuario decidió planearla ahora, sin esperar la medición.

Lo que se verificó de la USDA el 2026-11-13, en `fdc.nal.usda.gov`:
- **SR Legacy** es la última versión del Standard Reference y no se actualiza más: `FoodData_Central_sr_legacy_food_csv_2018-04.zip` (CSV, 6,1 MB comprimido) o su versión JSON (12,3 MB).
- **Tiene 7.793 alimentos,** todos con kcal (nutriente 1008), proteína (1003), grasa (1004) y carbohidratos por diferencia (1005). Además, fibra (1079) y sodio (1093).
- **Licencia:** "in the public domain and they are not copyrighted", con CC0 1.0. No hace falta permiso; piden citar a FoodData Central.
- **Incluye mucho que no sirve acá:** 345 alimentos para bebés, 312 de comida rápida, 109 de restaurante, marcas de EE. UU. y cortes importados de Nueva Zelanda y Australia.

## Alternativas evaluadas

**A. Esperar las dos semanas,** como decía el ADR-0004.
- **A favor:** se decide con datos y, si no hace falta, no se trabaja.
- **En contra:**
  - mientras tanto, cada ingrediente que falta queda como una estimación sin verificar, y esas estimaciones ya quedan en la base;
  - los huecos de ARGENFOODS ya se conocen;
  - la medición cuenta alimentos `llm`, pero no ve lo que el usuario cargó a mano porque no lo encontró.
- **Descartada.**

**B. La base entera, sin curar** (7.793 alimentos).
- **A favor:** la mayor cobertura, sin decidir qué entra.
- **En contra:**
  - unos 4.000 sobran: bebés, comida rápida, marcas, platos de restaurante y variantes del mismo alimento (calidades de carne, con y sin sal);
  - ensucian la lista y ocupan los 5 lugares de candidatos de Claude;
  - traducir 7.800 nombres cuesta el doble. Sin traducir, los nombres en inglés no aparecen al buscar en castellano.
- **Descartada.**

**C. Traducción automática al vuelo:** al importar o al buscar, con un LLM o un servicio de traducción.
- **A favor:** no hay datos traducidos en el repo.
- **En contra:**
  - cada importación (o cada búsqueda) sale a un servicio externo, y el ADR-0002 no tiene ese flujo;
  - el nombre puede cambiar de una corrida a otra, y con él lo que el usuario reconoce, sus búsquedas y sus alias;
  - no hay una traducción fija que revisar y corregir;
  - con `claude -p`, gasta cuota en cada instalación.
- **Descartada.**

**D. Un subconjunto curado, traducido una sola vez y commiteado como datos.**
- **A favor:**
  - la traducción se revisa una vez y queda: nombres fijos, en rioplatense, corregibles en un archivo;
  - es dominio público y la traducción es trabajo propio, así que se puede commitear, al revés que ARGENFOODS;
  - en el servidor se importa sin red y sin gastar cuota;
  - el curado deja afuera lo que no se come acá, con reglas que se pueden leer.
- **En contra:**
  - traducir unos 3.700 nombres en tandas lleva una sesión de trabajo del agente;
  - el repo suma un archivo de datos de entre 500 y 700 KB;
  - los nombres reflejan cortes y productos de EE. UU.: algunas equivalencias con cortes argentinos son aproximadas.
- **Elegida.**

## Decisión

**D,** con el plan 10:
- **Fuente:** SR Legacy 2018-04, en CSV. El CSV no entra al repo; se baja para armar los candidatos.
- **Curado automático** (`src/foods/usda/curate.ts`): afuera las categorías de bebés, comida rápida, restaurante, platos y marcas; las marcas; los cortes importados; la ternera de leche; lo que no se consigue acá; y, de cada familia de variantes, una sola. Con el CSV real quedan 3.689 candidatos.
- **Traducción:** la hace el agente que implementa el plan, en tandas, con el criterio del plan. Puede descartar con un motivo. Quedan entre 1.500 y 3.000 alimentos.
- **Datos commiteados:** `data-src/usda/usda-curado.json`, con el `fdcId`, el nombre en castellano, el nombre en inglés y los valores por 100 g. Es la fuente de verdad de los nombres.
- **Carbohidratos:** los disponibles (por diferencia menos la fibra), como ARGENFOODS y el rótulo del MERCOSUR (ADR-0004). Las kcal, las de la USDA.
  - **Sin fibra en la USDA, son los totales** (por diferencia), porque no hay qué restar. Nota del 2026-11-13 (H23 de la revisión del plan 10): de los 43 que no traían fibra, se descartaron los 37 con más de 5 g de carbohidratos. Los 6 que quedan (repollo chino, brotes de rabanito, leche de coco en lata, margarina y camarón crudo y cocido) tienen hasta 5 g, así que la diferencia es chica. `curated-file.test.ts` controla que no entre otro.
- **Importación:** `npm run import:usda` hace upsert por `fdcId` con `source = "usda"` y `verified = true`. Es idempotente y no toca ARGENFOODS, Open Food Facts ni lo propio.
- **Orden en la búsqueda:** a igual uso, ARGENFOODS, después Open Food Facts y la USDA al final. Lo que el usuario usa sube, venga de donde venga.
- **Atribución:** "USDA" en la lista y la cita de FoodData Central en Ajustes → Datos.
- **Revisión:** antes de importarla en el servidor, el usuario mira una muestra de 60 traducciones (`docs/datos/usda-muestra.md`).

## Consecuencias

- **Licencia:** CC0, sin condiciones. La cita en Ajustes es por cortesía, como pide FoodData Central. Si la app deja de ser personal, la USDA no cambia nada; ARGENFOODS sí (ADR-0004).
- **Duplicados con ARGENFOODS:** quedan. Quien traduce no ve ARGENFOODS, que no está en el repo. El orden hace que la USDA nunca tape a la tabla argentina sin uso de por medio.
- **Corregir un nombre:** se edita el JSON y se vuelve a correr `import:usda`. El alimento conserva su id, su uso, sus alias y sus porciones. Sacar uno del JSON no lo borra de la base: puede estar en el diario.
  - **El nombre nuevo se ve también en los días pasados** (H25 de la revisión del plan 10). Cada entrada copia los macros al cargarse, pero el nombre lo toma del alimento. Si después se cambian los gramos de una entrada vieja, se recalcula con los valores nuevos del alimento. Con ARGENFOODS pasa lo mismo al reimportar.
- **El criterio de las dos semanas del ADR-0004 queda sin efecto para la USDA.** Sigue sirviendo como señal: si después de importarla Claude sigue estimando ingredientes básicos, falta algo en el curado o en la búsqueda.
- **Fuera de esta decisión:**
  - Foundation Foods (más nueva, con menos alimentos);
  - FNDDS (platos de EE. UU.);
  - las medidas caseras de `food_portion.csv` como porciones;
  - actualizar la traducción con otra versión: SR Legacy no cambia más.
- **Se revisa este ADR si:**
  - se quiere sumar otra base de la USDA o las medidas caseras;
  - la muestra muestra errores de traducción sistemáticos (un corte mal mapeado en toda una familia).
