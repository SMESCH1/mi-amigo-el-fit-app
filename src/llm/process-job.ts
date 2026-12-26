import { inTransaction, type Db } from "@/db/client";
import { addEntry } from "@/diary/entries";
import { contradiction } from "@/foods/exclusive-terms";
import { createFood, type Food } from "@/foods/repo";
import { searchFoodMatches, type SearchOptions, type SearchResult } from "@/foods/search";
import { foldText } from "@/foods/text";
import { completeJob, type LlmJob } from "@/llm/jobs";
import type { EntryReading, ParseTextResult } from "@/llm/parse-result";
import { buildChooseMessage, buildExtractMessage, CHOOSE_SYSTEM, EXTRACT_SYSTEM, type ItemForPrompt } from "@/llm/prompts";
import type { LlmProvider } from "@/llm/provider";
import { chooseJsonSchema, chooseSchema, extractJsonSchema, extractSchema, type Choice, type Extraction } from "@/llm/schemas";
import { callValidated } from "@/llm/validated";

const MAX_CANDIDATES = 5;
/** Se buscan más, para que queden hasta 5 después de sacar los que contradicen el texto (plan 9). */
const SEARCH_LIMIT = 20;

/**
 * Lo parcial que exige una sola palabra (dos palabras, y una de ellas) no va a Claude (H24 de la revisión del plan 10):
 * casi siempre es otro alimento. "licuado de banana" traía "Banana" y "Manteca batida"; "café con leche", "Leche
 * entera". Sin candidatos, Claude estima y la entrada queda sin revisar. Marcarlos en el mensaje dejaría la decisión a
 * una instrucción del prompt, y ninguna garantía se apoya en el prompt (CLAUDE.md).
 */
const CANDIDATE_SEARCH: SearchOptions = { minPartialWords: 2 };

/** Con todas las palabras (o sus sinónimos), sin corregir tipeos: ni parcial ni corregido (H21). */
const exactMatch = (result: SearchResult) => !result.partial && !result.corrected;

/**
 * Hasta 5 candidatos por ítem, sin los que contradicen lo que se escribió (plan 9): "hervido" no ofrece "frito".
 * Se buscan por el nombre que leyó Claude y, si no queda ninguno con todas las palabras, por el pedazo del texto. Lo
 * corregido por un error de tipeo cuenta como lo parcial (H21): "mate" corregido a "Mote" no corta la búsqueda por el
 * texto. Recién si ninguno de los dos encuentra todas las palabras, van los parciales o corregidos del nombre (plan 10).
 */
function candidatesFor(db: Db, item: Extraction["items"][number]): Food[] {
  const said = `${item.texto} ${item.nombre}`;
  const keep = (found: Food[]) => found.filter((f) => contradiction(said, f.name) === null).slice(0, MAX_CANDIDATES);
  const byName = searchFoodMatches(db, item.nombre, SEARCH_LIMIT, CANDIDATE_SEARCH);
  const fromName = keep(byName.foods);
  if (fromName.length > 0 && exactMatch(byName)) return fromName;
  const byText = searchFoodMatches(db, item.texto, SEARCH_LIMIT, CANDIDATE_SEARCH);
  const fromText = keep(byText.foods);
  if (fromText.length > 0 && exactMatch(byText)) return fromText;
  return fromName.length > 0 ? fromName : fromText;
}

/** Plegado y con los espacios juntos, para comparar textos sin tildes, mayúsculas ni espacios de más. */
const plain = (text: string) => foldText(text).replace(/\s+/g, " ").trim();

/**
 * El pedazo del texto que se guarda para "Lo que escribiste" (H19 de la revisión del plan 9). El `texto` del ítem lo
 * escribe Claude: vale solo si está en lo que escribió el usuario, sin importar tildes, mayúsculas ni espacios. Si lo
 * parafraseó o lo inventó, va el texto entero: la pantalla no le atribuye al usuario algo que no escribió.
 */
export function writtenPart(texto: string, inputText: string): string {
  const part = plain(texto);
  return part && plain(inputText).includes(part) ? texto : inputText;
}

export type ProcessResult = { entries: number; newFoods: number };

/**
 * Spec 6.1: extraer, buscar candidatos, elegir y cargar las entradas sin revisar. Aplicar y marcar el job
 * done van en la misma transacción: si algo se corta, el job no queda a medias ni duplica entradas.
 */
export async function processParseJob(db: Db, job: LlmJob, provider: LlmProvider): Promise<ProcessResult> {
  const extraction = await callValidated(provider, EXTRACT_SYSTEM, buildExtractMessage(job.inputText), extractJsonSchema, extractSchema);

  const items: ItemForPrompt[] = extraction.items.map((item, index) => ({
    index,
    nombre: item.nombre,
    texto: item.texto,
    candidates: candidatesFor(db, item).map((f) => ({ id: f.id, name: f.name, source: f.source })),
  }));

  const checkChoice = (choice: Choice): string | null => {
    if (choice.elecciones.length !== items.length) return `hacen falta ${items.length} elecciones, una por ítem`;
    for (const item of items) {
      const picks = choice.elecciones.filter((e) => e.item === item.index);
      if (picks.length !== 1) return `el ítem ${item.index} necesita exactamente una elección`;
      const id = picks[0].food_id;
      if (id !== null && !item.candidates.some((c) => c.id === id)) return `el id ${id} no es candidato del ítem ${item.index}`;
    }
    return null;
  };
  const choice = await callValidated(provider, CHOOSE_SYSTEM, buildChooseMessage(items), chooseJsonSchema, chooseSchema, checkChoice);

  return inTransaction(db, () => {
    // Dos ítems sin candidato con el mismo nombre ("una empanada de carne y otra empanada de carne") comparten el alimento.
    const created = new Map<string, number>();
    // Lo que leyó Claude para cada entrada (plan 9): el detalle lo muestra y "Cambiar alimento" aprende el nombre.
    const readings: EntryReading[] = [];
    extraction.items.forEach((item, index) => {
      let foodId = choice.elecciones.find((e) => e.item === index)?.food_id ?? null;
      if (foodId === null) {
        const key = item.nombre.trim().toLowerCase();
        foodId = created.get(key) ?? null;
        if (foodId === null) {
          const e = item.estimacion_100g;
          foodId = createFood(db, {
            name: item.nombre,
            source: "llm",
            kcal: e.kcal,
            proteinG: e.proteina,
            carbsG: e.carbohidratos,
            fatG: e.grasa,
            verified: false,
          }).id;
          created.set(key, foodId);
        }
      }
      const entry = addEntry(db, { date: job.date, meal: job.meal, foodId, grams: item.gramos, status: "sin_revisar", llmJobId: job.id });
      readings.push({ entryId: entry.id, texto: writtenPart(item.texto, job.inputText), nombre: item.nombre });
    });
    const result = { entries: extraction.items.length, newFoods: created.size };
    const saved: ParseTextResult = { ...result, items: readings };
    // Si el job volvió a la cola y lo tomó otro, completeJob tira y la transacción revierte las entradas.
    completeJob(db, job, saved);
    return result;
  });
}
