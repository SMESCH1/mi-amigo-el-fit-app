import { expect, type Locator } from "@playwright/test";

/**
 * Después de una carga completa, espera a que React hidrate el control antes de escribir o tocar.
 *
 * `networkidle` no alcanza. El HTML en streaming muestra el contenido de cada `<Suspense>` con un script inline,
 * antes de que React lo hidrate. Además, con la máquina cargada, el chunk del componente se ejecuta después de que
 * la red quedó quieta. Un `input` que llega en ese hueco se pierde, porque React no puede hidratar el Suspense a
 * tiempo para repetirlo. Lo escrito queda en el campo, el estado no cambia y repetir el mismo texto tampoco dispara
 * `onChange`. Así falló "alimentos propios" (2026-11-13): el buscador quedó con "postre" y nunca buscó.
 *
 * La señal es la que deja React al hidratar un elemento: sus props en una propiedad `__reactProps$…` del nodo.
 * Con eso el módulo del componente ya corrió y un evento se procesa.
 */
export async function esperarHidratacion(control: Locator) {
  await expect
    .poll(() => control.evaluate((el) => Object.keys(el).some((key) => key.startsWith("__reactProps$"))), {
      message: "React no hidrató el control",
    })
    .toBe(true);
}
