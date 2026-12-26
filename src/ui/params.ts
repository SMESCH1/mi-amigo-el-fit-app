import type { Meal } from "@/db/schema";
import { isIsoDate } from "@/lib/dates";

/** Lo mismo que MEALS de @/db/schema, sin arrastrar drizzle al bundle del cliente. */
const MEAL_VALUES: readonly string[] = ["desayuno", "almuerzo", "merienda", "cena", "colacion"] satisfies Meal[];

type SearchValue = string | string[] | undefined;

function first(value: SearchValue): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** `?fecha=` válida, o `today` si falta o es inválida. */
export function pickDate(value: SearchValue, today: string): string {
  const v = first(value);
  return v && isIsoDate(v) ? v : today;
}

/** `?comida=` válida, o `fallback`. */
export function pickMeal(value: SearchValue, fallback: Meal): Meal {
  const v = first(value);
  return v && MEAL_VALUES.includes(v) ? (v as Meal) : fallback;
}

/** Id de una ruta (`/entrada/12`): entero positivo de hasta 9 cifras, o null. */
export function pickId(value: SearchValue): number | null {
  const v = first(value);
  return v && /^[1-9]\d{0,8}$/.test(v) ? Number(v) : null;
}

export function hoyHref(date: string): string {
  return `/?fecha=${encodeURIComponent(date)}`;
}

export function agregarHref(date: string, meal: Meal, vista?: "guardadas" | "escanear" | "texto"): string {
  return `/agregar?fecha=${encodeURIComponent(date)}&comida=${encodeURIComponent(meal)}${vista ? `&vista=${vista}` : ""}`;
}

export function guardarComidaHref(date: string, meal: Meal): string {
  return `/guardar-comida?fecha=${encodeURIComponent(date)}&comida=${encodeURIComponent(meal)}`;
}

export function agregarFoodHref(foodId: number, date: string, meal: Meal, entryId?: number): string {
  const base = `/agregar/${foodId}?fecha=${encodeURIComponent(date)}&comida=${encodeURIComponent(meal)}`;
  return entryId === undefined ? base : `${base}&entrada=${entryId}`;
}

export type ProgresoRange = 30 | 90;

/** `?rango=90` para el gráfico de 90 días; cualquier otra cosa, 30. */
export function pickRange(value: SearchValue): ProgresoRange {
  return first(value) === "90" ? 90 : 30;
}

export function progresoHref(range: ProgresoRange): string {
  return range === 30 ? "/progreso" : "/progreso?rango=90";
}

export const ALIMENTOS_HREF = "/ajustes/alimentos";
export const NUEVO_ALIMENTO_HREF = "/nuevo-alimento";
export const COMIDAS_HREF = "/ajustes/comidas";
/** El asistente de metas (plan 8): una hoja, como el alta de alimento. */
export const ASISTENTE_METAS_HREF = "/asistente-metas";

/** `?fecha=` válida, o null si falta o es inválida. */
export function pickDateOrNull(value: SearchValue): string | null {
  const v = first(value);
  return v && isIsoDate(v) ? v : null;
}

/** `?comida=` válida, o null. */
export function pickMealOrNull(value: SearchValue): Meal | null {
  const v = first(value);
  return v && MEAL_VALUES.includes(v) ? (v as Meal) : null;
}

/**
 * Alta de alimento propio. Con código viene del escáner; con fecha y comida, vuelve a los gramos de esa comida.
 * Después de la foto de la etiqueta, solo `?etiqueta=`: lo demás sale del job (plan 7).
 */
export function nuevoAlimentoHref(
  o: { codigo?: string; fecha?: string; comida?: Meal; sinConexion?: boolean; etiqueta?: number } = {},
): string {
  const params = new URLSearchParams();
  if (o.codigo) params.set("codigo", o.codigo);
  if (o.fecha) params.set("fecha", o.fecha);
  if (o.comida) params.set("comida", o.comida);
  if (o.sinConexion) params.set("sinConexion", "1");
  if (o.etiqueta !== undefined) params.set("etiqueta", String(o.etiqueta));
  const query = params.toString();
  return query ? `${NUEVO_ALIMENTO_HREF}?${query}` : NUEVO_ALIMENTO_HREF;
}

export function alimentoHref(id: number): string {
  return `/ajustes/alimentos/${id}`;
}

export function comidaGuardadaHref(id: number): string {
  return `/ajustes/comidas/${id}`;
}

export function entradaHref(id: number): string {
  return `/entrada/${id}`;
}

/** El detalle después de "Cambiar alimento" cuando se aprendió un nombre: dice cuál y deja deshacerlo (plan 9, H13). */
export function entradaAprendidoHref(id: number): string {
  return `/entrada/${id}?aprendido=1`;
}

/** Ajustes > Nombres aprendidos (H13): los otros nombres aprendidos de ARGENFOODS y Open Food Facts, para borrarlos. */
export const NOMBRES_APRENDIDOS_HREF = "/ajustes/nombres-aprendidos";

/** Hoja de búsqueda para reemplazar el alimento de una entrada. La fecha y la comida salen de la entrada. */
export function cambiarAlimentoHref(entryId: number): string {
  return `/agregar?entrada=${entryId}`;
}

/** Hasta `max` unidades UTF-16 sin dejar un surrogate suelto: encodeURIComponent tira URIError con uno. */
export function clipText(text: string, max = 80): string {
  const cut = text.slice(0, max);
  return /[\uD800-\uDBFF]$/.test(cut) ? cut.slice(0, -1) : cut;
}

/** Primer ítem del texto, sin la cantidad: "2 empanadas de carne y una coca" → "empanadas de carne". */
function firstItem(text: string): string {
  const first = text.split(/\s*(?:[,;]|\by\b)\s*/u)[0] ?? text;
  return first.replace(/^\d+([.,]\d+)?\s*/, "").trim() || text;
}

/** "Cargar a mano" de un job fallado: Buscar con el primer ítem del texto ya escrito. */
export function cargarAManoHref(date: string, meal: Meal, text: string): string {
  return `${agregarHref(date, meal)}&q=${encodeURIComponent(clipText(firstItem(text)))}`;
}

/** `?q=` de Buscar ("Cargar a mano" de un job fallado): hasta 80 caracteres, o "". */
export function pickQuery(value: SearchValue): string {
  return clipText(first(value) ?? "");
}
