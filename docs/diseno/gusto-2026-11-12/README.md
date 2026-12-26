# La app con el gusto visual de hoy (propuesta, 2026-11-12)

> **Decisión del usuario (2026-11-12): no se aplica.** "No apliquemos nada del gusto visual nuevo, como estaba me parece bien." La app se queda con el restyling del 11/11 ([restyling.md](../restyling.md)). Este documento queda como registro.

**Pedido del usuario:** mantener la paleta de la app (Ácida: papel y grafito, ultramar, lima y bermellón) y ver cómo quedan las pantallas con el resto de los elementos de la skill `gusto-visual`. Si le gustan, se implementan.

**Cómo se hizo:** capturas de la app real (build de producción, iPhone 15, datos de los E2E). Los cambios se inyectaron como CSS con Playwright, sin tocar el código.

## Las tres columnas

**A. Actual.**

**B. Gusto, base.** Solo lo que la skill ya tiene aprobado, sin tocar la paleta:
- títulos en **Piazzolla** 600, en vez de Fraunces, que la skill marca como letra típica de IA;
- rótulos y textos chicos en **Source Sans 3**, en vez de mono. Los rótulos chicos en mono también delatan IA;
- la mono queda solo en las lecturas de los instrumentos (la escala de kcal, los macros, el gráfico), como **Source Code Pro**;
- **resaltador recto** y en negrita en claro (antes tenía el borde inclinado). En oscuro, el dato en lima y en negrita;
- **luz ambiente** arriba a la izquierda: blanca en claro y un 10 % de ultramar en oscuro.

**C. B con más firma:**
- **subrayado de firma** en el título de cada pantalla, en ultramar;
- **dendritas de fondo** desde una esquina, al 16 %;
- **mejora a probar:** sombra en capas en las tarjetas, para que floten sobre el fondo.

## Hojas

- [Hoy](hoy.png)
- [Agregar](agregar.png)
- [Progreso](progreso.png)
- [Ajustes](ajustes.png)

## Lo que se ve

- **B es el cambio grande y el que menos riesgo tiene.** Sacar la mono de las listas y los rótulos hace la app más legible y menos "de IA". Piazzolla cambia el carácter de los títulos y del número grande.
- **En C, el título en ultramar se lee como un link.** En la app, el ultramar es "lo que se toca".
- **En C, las dendritas pasan por detrás de textos y botones.** En una placa caen en el aire alrededor del contenido, pero en una pantalla llena se ven como ruido. Si van, iría al 8 % y solo detrás del título.
- **La sombra en capas** apenas se nota en claro y nada en oscuro.
