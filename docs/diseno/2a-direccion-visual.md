# Dirección visual del plan 2a

> Pieza: interfaz de la PWA (pantalla Hoy, hoja de carga, agua, calculadora de metas). Formato nuevo, así que van dos variantes (`gusto-visual`, una guía de estilo propia, paso 7).
> Pedido del usuario (2026-11-10): estilo **nativo de iOS**, con tipografía del sistema, listas agrupadas, mucho aire y un solo color de acento. Claro u oscuro según el sistema.

## Decisión

**Variante B, "iOS con firma"**: elegida por el usuario el 2026-11-10. La mejora a probar (barra de progreso como instrumento) quedó aprobada. Captura: [`maquetas/hoy-variantes.png`](maquetas/hoy-variantes.png).

## Idea base

**Lo que importa del día es cuánto te queda.** La pantalla Hoy abre con ese número, y lo demás (macros, agua, comidas) lo explica.

## Mini filosofía

- **Fondo:** claro por defecto, porque es una app. Oscuro con `prefers-color-scheme`.
- **Roles de color:**
  - Rol A, lima: las kcal que quedan. Es el único dato que lleva la firma.
  - Rol B, ultramar: lo que se toca (botones, pestaña activa, links). Es el "un solo color de acento" del pedido.
  - Rol C, bermellón: pasarse de la meta y los errores. Siempre con una etiqueta de texto, para que se entienda sin color.
  - Macros (proteína, carbohidratos, grasa): neutros, distinguidos por su etiqueta y no por color.
- **Firma:**
  - El resaltador detrás del número de kcal que quedan.
  - Las barras de macros como instrumento: la meta es una marca de escala y lo consumido es la medición, con la lectura en mono.
- **Mejora a probar:** la barra de progreso como instrumento, con la meta como marca de escala, en lugar de una barra de color llena.

## Las dos variantes

| | A · iOS puro | B · iOS con firma |
|---|---|---|
| Estructura | Título grande, listas agrupadas con esquinas redondeadas, barra de pestañas, hoja inferior para cargar | Igual |
| Fondo | Grises de iOS (`#F2F2F7` / negro) y tarjetas blancas | Papel `#F2EFE8` y grafito `#0F1013`, tarjetas un tono más claras |
| Tipografía | Del sistema (SF Pro en el iPhone) en todo | Fraunces en el número grande y el título de la pantalla, Source Sans 3 en el texto e IBM Plex Mono en gramos y macros |
| Acento | Ultramar | Ultramar |
| Lima | Solo el resaltador del número | Solo el resaltador del número. La medición de las barras-instrumento va en tinta (lima, una vez por pantalla) |

Las maquetas están en [`maquetas/hoy-variantes.html`](maquetas/hoy-variantes.html). Los valores nutricionales son ilustrativos, no datos.
