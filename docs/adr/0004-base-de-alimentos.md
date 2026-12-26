# ADR-0004 — Base de alimentos: ARGENFOODS + Open Food Facts + propios + estimaciones del LLM

**Estado:** Aceptada. Confirmada por el usuario el 2026-11-10, después de pedir que se investigara ARGENFOODS.
**Fecha:** 2026-11-10
**Modificada por:** [ADR-0011](0011-base-usda.md) (2026-11-12): la USDA se suma curada y traducida, sin esperar las dos semanas de uso.

## Contexto

El usuario come de todo un poco: casero por ingredientes, envasados, comida de afuera y comidas que se repiten. No existe una base libre y completa de alimentos argentinos en español.

**Qué se verificó de ARGENFOODS el 2026-11-10:**
- **Descarga:** una planilla `.xls` por grupo, en `argenfood.unlu.edu.ar/Tablas/Grupo/`. Las planillas se guardaron por última vez en marzo de 2026.
- **Contenido:** 471 alimentos con datos analíticos de fuentes argentinas, por 100 g.
- **Huecos:** no hay platos preparados, yerba, fideos, facturas ni alfajores, y unos 40 cortes de carne no tienen kcal.
- **Condiciones de uso:** todos los derechos son de la UNLu. Se autoriza el uso sin fines comerciales, "sin mutilaciones de la obra" y citando autores, titulares y la referencia electrónica. No se autoriza de forma expresa incorporarla a software ni redistribuirla.

## Alternativas evaluadas

**A. ARGENFOODS + Open Food Facts + propios + estimaciones del LLM.** A favor: nombres y cortes locales con datos analíticos; envasados por código de barras; lo que falta lo estima Claude y queda guardado cuando lo confirmo. En contra: 471 alimentos son pocos; los platos son estimaciones; la licencia no contempla software. **Elegida.**

**B. USDA FoodData Central traducida** (dominio público, unos 8 mil alimentos con medidas caseras). A favor: cobertura amplia y licencia libre. En contra: en inglés, con alimentos y cortes de Estados Unidos, y traducirla suma alrededor de un día de trabajo.

**C. A + B desde la v1.** Cobertura máxima, a costa del día extra y de una base con duplicados entre las dos fuentes.

**D. Solo Open Food Facts y el LLM.** Sin tabla de genéricos, todo ingrediente básico sería una estimación. Descartada.

## Decisión

**A.** La USDA queda en el backlog con un criterio medible: se importa si en las dos primeras semanas de uso el LLM estima ingredientes básicos (fideos, avena, yerba) con frecuencia. Se mide contando los alimentos `llm` creados que no son platos.

## Consecuencias

- **Licencia:** el uso es personal y no comercial.
  - Las planillas y la base derivada no se commitean. Un comando las baja al instalar.
  - La atribución a la UNLu se muestra en Ajustes.
  - Si la app deja de ser personal, hay que pedirle permiso a la UNLu antes.
- **Carbohidratos:** se usan los disponibles (`CHOAVLDF`), que es como se rotula en el MERCOSUR.
- **Kcal faltante:** se calcula con 4/4/9 y queda marcada.
- **Open Food Facts** solo recibe el código de barras y un User-Agent genérico.
