# Restyling de la interfaz

> Pedido del usuario (2026-11-11), con la app ya instalada en el servidor: un restyling general con su gusto (`gusto-visual`, una guía de estilo propia). Parte de la [dirección B](2a-direccion-visual.md), que se mantiene: estructura de iOS, papel y grafito, Fraunces, Source Sans 3, IBM Plex Mono y ultramar para lo que se toca.

## Diagnóstico

Capturas de la app real en el servidor, el 2026-11-11, en claro y en oscuro.

- **Sin metas no se ve ningún rasgo propio.** El usuario todavía no las cargó, y es el estado en el que va a estar el primer día. El resaltador y los instrumentos solo aparecen cuando hay metas. Sin ellos, Hoy es una columna de tarjetas genéricas: falla el "¿podría ser de cualquiera?" del checklist.
- **Los botones son pastel.** El fondo de "+250 ml", "Definí tus metas" y "Otra" es ultramar al 12 %: un celeste lavado, justo lo que el usuario descartó al definir la paleta.
- **Cada comida vacía ocupa una tarjeta entera** con un solo "Agregar". Cinco comidas son cinco tarjetas: mucho scroll y poca información.
- **El dato del día está chico.** "Llevás N kcal" está en el cuerpo de texto, al mismo tamaño que el resto.

## Idea base

**Lo que importa del día es cuánto te queda, y se lee como en un instrumento.** El número va primero y grande. Debajo, una sola escala muestra dónde estás respecto de la meta.

## Mini filosofía

- **Fondo:** claro por defecto, porque es una app (A y B). La variante C prueba el oscuro como principal, con el norte de 3B1B: el fondo oscuro deja brillar lo importante.
- **Roles de color:**
  - **A, lima:** el dato del día (lo que queda o, sin metas, lo que llevás) y su medición en la escala. Dos apariciones por pantalla, no más.
  - **B, ultramar:** lo que se toca, siempre sólido o como texto, nunca lavado.
  - **C, bermellón:** pasarse de la meta y los errores, siempre con una etiqueta de texto.
- **Firma:** el resaltador detrás del número del día, en todos los estados, también sin metas.
- **Mejora a probar:** **la medición del instrumento**. Es un punto con halo lima sobre la escala de kcal del día, con su guía punteada hasta el eje y la lectura en mono sobre un bloque lima. Está en el gusto y todavía no se probó en ninguna pieza.

## Lo que cambia en las tres variantes

- Los botones primarios pasan a ultramar sólido con texto en papel. Los secundarios quedan como texto ultramar.
- Una comida vacía es una fila con su nombre y "+ Agregar", no una tarjeta.
- Sin metas, el número grande es lo que llevás, con el resaltador, y la invitación a definir metas queda debajo.

## Las tres variantes

| | A · Tablero | B · Cuaderno | C · Grafito |
|---|---|---|---|
| Fondo | Papel, con tarjetas | Papel, sin tarjetas: filetes finos como en un paper | Grafito por defecto |
| Composición | La de iOS de hoy, más compacta: el número y la escala arriba, y las comidas en una sola lista agrupada | Editorial: el número en Fraunces muy grande, las comidas como una planilla con números en mono alineados a la derecha y los encabezados en Fraunces | La de A, sobre grafito |
| Número del día | Fraunces con resaltador | Fraunces más grande, con resaltador | Lima sin bloque (en grafito se permite el dato en lima) |
| Agua | Escala con una marca cada 250 ml y botones sólidos | Fila de marcas, una por vaso, y acciones como texto | Igual que A |

La maqueta de las tres variantes no se incluye en esta copia.

## Implementación (2026-11-11)

El usuario aprobó las variantes ("me gusta cómo quedan, están bien, implementá"). Se implementó **A · Tablero en claro y C · Grafito en oscuro**: la app sigue el modo del iPhone (`prefers-color-scheme`). B · Cuaderno quedó sin elegir.

**Qué quedó en el código:**

- **La medición:** `DayScale` (`src/ui/components/day-scale.tsx`) dibuja la escala que calcula `dayScale` (`src/ui/instrument.ts`). La escala va de 0 a un poco más que la meta, redondeada a 500. Es decorativa (`aria-hidden`), así que la cuenta "Comiste X de Y kcal" queda en texto para el lector de pantalla.
- **Agua:** un vaso por cada 250 ml hasta la meta (`waterGlasses`). Si la meta no entra en 16 vasos, los vasos pasan a 500 ml. "+250 ml" y "+500 ml" van en ultramar sólido; "Otra", con borde.
- **Botones:** `.boton` es el sólido; `.boton-suave` pasó de tinte lavado a borde ultramar de 1,5 px.
- **Comidas:** una sola lista agrupada. Cada comida tiene una fila de cabecera con nombre, kcal (o "—") y un "+" circular de 28 px dentro de un blanco de toque de 44 px.
- **Hoja de carga:** cada resultado lleva una línea con kcal/100 g, la fuente y si está sin verificar, y el chevrón de Ajustes.
- **Borrar:** el bermellón también marca los borrados (`.boton-peligro`, siempre con su texto). Al pie de un detalle (variante `bloque` de `ConfirmDelete`) marca los dos pasos: "Borrar…" y "Sí, borrar". En una fila (variante `fila`) marca solo la confirmación; el primer paso es texto ultramar.

**Diferencias con la maqueta:**

| Qué | Maqueta | Implementado | Por qué |
|---|---|---|---|
| Rótulo "meta X" | Arriba del eje, a la izquierda de la marca | Debajo, con las marcas, centrado en la marca | Arriba choca con la lectura de lo comido cuando el día se acerca a la meta, que es el caso de todas las noches |
| Marcas de la escala | Cada 1.000 | Cada 1.000, o cada 500 si la escala no llega a 2.000. Si quedarían más de 7, el paso se duplica. Se saltea la marca cuyo rótulo tocaría el de la meta | Los rótulos se miden en el iPhone más angosto: "meta 2.207" ocupa unos 60 px y "1.000" unos 30. Un error de tipeo grande, como 5.000 g de aceite, lleva la escala a 47.500: con el paso fijo serían 47 marcas encimadas |
| "Guardar como comida" | No aparecía | Una fila más al final de cada comida con algo cargado | Es una función que ya existía y no podía quedar sin acceso |
| Lectura en los bordes | Centrada | Se alinea a la izquierda cerca del 0 y a la derecha cerca del final | Para que no se salga de la tarjeta |

**Capturas:** se miraron en claro y en oscuro contra el build de producción, en cuatro estados: con metas, sin metas, la hoja buscando y pasado de la meta.
