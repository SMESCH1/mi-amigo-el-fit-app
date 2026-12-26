/**
 * Apariencia (Ajustes): Automático sigue al iPhone; Claro y Oscuro fuerzan el tema.
 *
 * La elección se guarda en localStorage y se aplica como data-tema en <html>. Sin el atributo, el CSS
 * sigue a prefers-color-scheme. public/tema.js hace lo mismo antes del primer pintado y tiene que
 * coincidir con este módulo: lo controla tema.test.ts.
 */

export const TEMA_KEY = "fit-tema";

export type Tema = "auto" | "claro" | "oscuro";

/** El fondo de cada tema (--fondo de globals.css). viewport.themeColor (layout.tsx) los usa por media. */
export const THEME_COLORS = { claro: "#F2EFE8", oscuro: "#0F1013" } as const;

/** Lo guardado, o lo que tenga data-tema, si es un tema válido. Cualquier otra cosa es Automático. */
export function parseTema(value: unknown): Tema {
  return value === "claro" || value === "oscuro" ? value : "auto";
}

/**
 * El media de un meta theme-color. Con el tema forzado, vale el meta que lleva el fondo del tema ("all")
 * y el otro se apaga ("not all"); en Automático, el media original.
 *
 * Se cambia el media y nunca el content: React 19 reconoce los <meta> que ya están en el <head> por su
 * content, y con uno cambiado crea otro y deja el original huérfano.
 */
export function themeColorMedia(tema: Tema, content: string | null, originalMedia: string | null): string | null {
  if (tema === "auto") return originalMedia;
  return content?.toUpperCase() === THEME_COLORS[tema] ? "all" : "not all";
}

/** Pone o saca data-tema y ajusta el media de los meta theme-color (el original queda en data-media). */
export function applyTema(doc: Document, tema: Tema): void {
  const root = doc.documentElement;
  if (tema === "auto") root.removeAttribute("data-tema");
  else root.setAttribute("data-tema", tema);
  for (const meta of doc.querySelectorAll('meta[name="theme-color"]')) {
    if (meta.getAttribute("data-media") === null) meta.setAttribute("data-media", meta.getAttribute("media") ?? "");
    const media = themeColorMedia(tema, meta.getAttribute("content"), meta.getAttribute("data-media") || null);
    if (media === null) meta.removeAttribute("media");
    else meta.setAttribute("media", media);
  }
}

/** El tema guardado. Sin localStorage (bloqueado o lleno), Automático. */
export function readStoredTema(storage: Pick<Storage, "getItem">): Tema {
  try {
    return parseTema(storage.getItem(TEMA_KEY));
  } catch {
    return "auto";
  }
}

/** Guarda el tema; Automático borra la clave. Si localStorage falla, el tema vale solo hasta recargar. */
export function storeTema(storage: Pick<Storage, "setItem" | "removeItem">, tema: Tema): void {
  try {
    if (tema === "auto") storage.removeItem(TEMA_KEY);
    else storage.setItem(TEMA_KEY, tema);
  } catch {
    // Sin dónde guardarlo, igual se aplica en esta página.
  }
}
