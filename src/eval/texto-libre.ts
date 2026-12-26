import { z } from "zod";
import { createDb, inTransaction, type Db } from "@/db/client";
import { foodAliases, foods, foodServings, type FoodSource } from "@/db/schema";
import { listDay } from "@/diary/entries";
import { getFood } from "@/foods/repo";
import { sameWord, textWords } from "@/foods/text";
import { claimNextJob, createParseJob } from "@/llm/jobs";
import { processParseJob } from "@/llm/process-job";
import type { LlmProvider } from "@/llm/provider";

/**
 * Set de evaluación del texto libre (plan 9): frases con lo que debería salir, corridas por el pipeline real
 * (processParseJob) con un proveedor elegido. Lo corre scripts/eval-texto.ts, a demanda: gasta cuota. Nunca en CI ni en
 * los tests, que usan un proveedor armado en el test.
 */

/** ±25 % de los gramos, si el caso no dice otra cosa. */
export const DEFAULT_TOLERANCE = 0.25;

const expectedItemSchema = z.object({
  /** Uno o varios (vale cualquiera). Ver foodMatches. */
  alimento: z.union([z.string().trim().min(1), z.array(z.string().trim().min(1)).min(1)]),
  gramos: z.number().positive().max(5000),
  /** Relativa: 0,25 es ±25 %. */
  tolerancia: z.number().min(0).max(1).optional(),
});
export type ExpectedItem = z.infer<typeof expectedItemSchema>;

export const evalCaseSchema = z.object({
  frase: z.string().trim().min(1).max(300),
  items: z.array(expectedItemSchema).min(1).max(15),
  nota: z.string().optional(),
});
export type EvalCase = z.infer<typeof evalCaseSchema>;

/** El archivo de casos: un JSON por línea. Se saltean las líneas vacías y las que empiezan con //. */
export function parseCases(content: string): EvalCase[] {
  const cases: EvalCase[] = [];
  content.split(/\r?\n/).forEach((line, index) => {
    const text = line.trim();
    if (!text || text.startsWith("//")) return;
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      throw new Error(`línea ${index + 1}: no es JSON`);
    }
    const parsed = evalCaseSchema.safeParse(raw);
    if (!parsed.success) throw new Error(`línea ${index + 1}: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
    cases.push(parsed.data);
  });
  return cases;
}

/** Una entrada que cargó el pipeline, con lo que hace falta para compararla. */
export type GotItem = { name: string; source: FoodSource; sourceRef: string | null; grams: number };

/** Todas las palabras de `expected` están en el nombre, salvo plural, género, tildes y mayúsculas. */
function hasWords(expected: string, name: string): boolean {
  const words = textWords(name);
  return textWords(expected).every((w) => words.some((n) => sameWord(w, n)));
}

/**
 * Si el alimento cargado es el esperado:
 * - "argenfoods:Cereales-2": ese alimento de ARGENFOODS, por su N° (source_ref);
 * - "estimado": uno que estimó Claude (source llm), nuevo o de antes; "estimado:empanada carne", además con esas palabras;
 * - cualquier otro texto: palabras que tiene que tener el nombre, sea de la fuente que sea.
 */
export function foodMatches(expected: string | string[], got: Pick<GotItem, "name" | "source" | "sourceRef">): boolean {
  return [expected].flat().some((option) => {
    if (option.startsWith("argenfoods:")) return got.source === "argenfoods" && got.sourceRef === option.slice("argenfoods:".length);
    if (option === "estimado") return got.source === "llm";
    if (option.startsWith("estimado:")) return got.source === "llm" && hasWords(option.slice("estimado:".length), got.name);
    return hasWords(option, got.name);
  });
}

const isGeneric = (item: ExpectedItem) => [item.alimento].flat().every((option) => option === "estimado");

export type ItemOutcome = { expected: ExpectedItem; got: GotItem | null; foodOk: boolean; gramsOk: boolean };

/**
 * Empareja lo esperado con lo cargado, sin importar el orden: cada esperado toma el primer cargado libre que coincide.
 * Los "estimado" sin palabras van al final, para que no se lleven uno que otro esperaba por nombre. Los gramos se miran
 * solo si el alimento coincide. Lo cargado que sobra vuelve en `extra`.
 */
export function scoreCase(expected: ExpectedItem[], got: GotItem[]): { items: ItemOutcome[]; extra: GotItem[] } {
  const left = [...got];
  const order = expected.map((item, index) => ({ item, index })).sort((a, b) => Number(isGeneric(a.item)) - Number(isGeneric(b.item)));
  const items: ItemOutcome[] = new Array(expected.length);
  for (const { item, index } of order) {
    const at = left.findIndex((g) => foodMatches(item.alimento, g));
    if (at < 0) {
      items[index] = { expected: item, got: null, foodOk: false, gramsOk: false };
      continue;
    }
    const [match] = left.splice(at, 1);
    const tolerance = item.tolerancia ?? DEFAULT_TOLERANCE;
    items[index] = { expected: item, got: match, foodOk: true, gramsOk: Math.abs(match.grams - item.gramos) <= tolerance * item.gramos };
  }
  return { items, extra: left };
}

/** Los alimentos de la base real, sin el diario ni nada más: cada caso corre sobre una copia en memoria. */
export type FoodsSnapshot = {
  foods: (typeof foods.$inferSelect)[];
  aliases: (typeof foodAliases.$inferSelect)[];
  servings: (typeof foodServings.$inferSelect)[];
};

export function snapshotFoods(db: Db): FoodsSnapshot {
  return {
    foods: db.select().from(foods).all(),
    aliases: db.select().from(foodAliases).all(),
    servings: db.select().from(foodServings).all(),
  };
}

function* chunks<T>(rows: T[], size: number): Generator<T[]> {
  for (let i = 0; i < rows.length; i += size) yield rows.slice(i, i + size);
}

/**
 * Una base nueva en memoria, migrada, con los alimentos de la foto: cada caso empieza igual, y lo que crea uno (un
 * alimento estimado) no cambia los candidatos del siguiente. Los triggers arman foods_fts con los nombres y los alias.
 */
export function freshDb(snapshot: FoodsSnapshot): Db {
  const { db } = createDb(":memory:");
  inTransaction(db, () => {
    for (const rows of chunks(snapshot.foods, 200)) db.insert(foods).values(rows).run();
    for (const rows of chunks(snapshot.aliases, 200)) db.insert(foodAliases).values(rows).run();
    for (const rows of chunks(snapshot.servings, 200)) db.insert(foodServings).values(rows).run();
  });
  return db;
}

export type CaseOutcome = {
  frase: string;
  items: ItemOutcome[];
  extra: GotItem[];
  /** Alimentos que creó Claude con su estimación (plan 9: la métrica para decidir la USDA). */
  newFoods: number;
  calls: number;
  /** El error, en una línea, si el pipeline tiró. */
  error: string | null;
};

const EVAL_DATE = "2026-01-01";

/** Corre una frase por el pipeline real, sobre una copia en memoria, y la compara con lo esperado. */
export async function runCase(snapshot: FoodsSnapshot, evalCase: EvalCase, provider: LlmProvider): Promise<CaseOutcome> {
  const db = freshDb(snapshot);
  let calls = 0;
  const counted: LlmProvider = {
    name: provider.name,
    complete: (request) => {
      calls++;
      return provider.complete(request);
    },
  };
  let newFoods = 0;
  try {
    createParseJob(db, { text: evalCase.frase, date: EVAL_DATE, meal: "almuerzo" });
    const job = claimNextJob(db);
    if (!job) throw new Error("no se pudo tomar el job");
    newFoods = (await processParseJob(db, job, counted)).newFoods;
  } catch (err) {
    const error = `${err instanceof Error ? err.name : "Error"}: ${err instanceof Error ? err.message : String(err)}`.replace(/\s+/g, " ").slice(0, 200);
    return { frase: evalCase.frase, ...scoreCase(evalCase.items, []), newFoods: 0, calls, error };
  }
  const got = listDay(db, EVAL_DATE).map((e) => ({
    name: e.foodName,
    source: e.foodSource,
    sourceRef: getFood(db, e.foodId)?.sourceRef ?? null,
    grams: e.grams,
  }));
  return { frase: evalCase.frase, ...scoreCase(evalCase.items, got), newFoods, calls, error: null };
}

export type EvalSummary = {
  cases: number;
  perfect: number;
  items: number;
  foodOk: number;
  gramsOk: number;
  extra: number;
  errors: number;
  newFoods: number;
  calls: number;
};

/** Perfecta: todos los alimentos y los gramos bien, y nada de más. */
export const isPerfect = (o: CaseOutcome) => o.error === null && o.extra.length === 0 && o.items.every((i) => i.foodOk && i.gramsOk);

export function summarize(outcomes: CaseOutcome[]): EvalSummary {
  const items = outcomes.flatMap((o) => o.items);
  return {
    cases: outcomes.length,
    perfect: outcomes.filter(isPerfect).length,
    items: items.length,
    foodOk: items.filter((i) => i.foodOk).length,
    gramsOk: items.filter((i) => i.gramsOk).length,
    extra: outcomes.reduce((n, o) => n + o.extra.length, 0),
    errors: outcomes.filter((o) => o.error !== null).length,
    newFoods: outcomes.reduce((n, o) => n + o.newFoods, 0),
    calls: outcomes.reduce((n, o) => n + o.calls, 0),
  };
}

const percent = (part: number, total: number) => (total === 0 ? "—" : `${Math.round((part / total) * 100)} %`);
const describeGot = (g: GotItem) => `${g.name} (${g.source === "argenfoods" ? `argenfoods:${g.sourceRef}` : g.source}) ${g.grams} g`;

/** Las líneas de un caso: "ok" o "MAL", y en los MAL qué esperaba y qué salió. */
export function formatCase(n: number, o: CaseOutcome): string[] {
  const lines = [`${isPerfect(o) ? "ok " : "MAL"} ${n}. "${o.frase}" (${o.calls} llamada(s))`];
  if (o.error) lines.push(`      error: ${o.error}`);
  for (const item of o.items) {
    if (item.foodOk && item.gramsOk) continue;
    const want = `${[item.expected.alimento].flat().join(" o ")} ${item.expected.gramos} g ±${Math.round((item.expected.tolerancia ?? DEFAULT_TOLERANCE) * 100)} %`;
    lines.push(`      esperaba ${want}; ${item.got ? `salió ${describeGot(item.got)}` : "no salió"}`);
  }
  for (const extra of o.extra) lines.push(`      de más: ${describeGot(extra)}`);
  return lines;
}

export function formatSummary(s: EvalSummary): string[] {
  return [
    "",
    `Frases perfectas: ${s.perfect} de ${s.cases} (${percent(s.perfect, s.cases)})`,
    `Alimento correcto: ${s.foodOk} de ${s.items} (${percent(s.foodOk, s.items)})`,
    `Gramos dentro de la tolerancia: ${s.gramsOk} de ${s.foodOk} alimentos correctos (${percent(s.gramsOk, s.foodOk)})`,
    `Ítems de más: ${s.extra} · Frases con error: ${s.errors}`,
    `Alimentos nuevos estimados por Claude: ${s.newFoods} · Llamadas: ${s.calls}`,
  ];
}
