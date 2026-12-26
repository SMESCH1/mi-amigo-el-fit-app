// Set de evaluación del texto libre (plan 9): corre las frases de eval/texto-libre.jsonl por el pipeline real
// (processParseJob) y muestra el acierto. Con Claude gasta cuota, unas 2 llamadas por frase: se corre a demanda, antes y
// después de tocar un prompt o de cambiar de modelo. Nunca en CI ni en los tests.
//
// En el servidor, dentro del contenedor del worker (el token, la versión de claude y la base de producción):
//   docker compose exec worker node_modules/.bin/tsx scripts/eval-texto.ts --proveedor claude [--solo N] [--casos ruta]
// En la PC, sin gastar cuota, para probar el script o un caso nuevo: npm run eval:texto -- --proveedor fake
//
// --proveedor no tiene valor por defecto (H20 de la revisión del plan 9): sin él, el script explica las dos opciones y
// termina, así nunca gasta cuota por olvido.
//
// La base solo se lee: cada frase corre sobre una copia en memoria de los alimentos, sin el diario.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "@/db/schema";
import { formatCase, formatSummary, parseCases, runCase, snapshotFoods, summarize, type CaseOutcome } from "@/eval/texto-libre";
import { ClaudeCliProvider, DEFAULT_CLAUDE_PATH } from "@/llm/claude-cli";
import { FakeProvider } from "@/llm/fake-provider";
import type { LlmProvider } from "@/llm/provider";
import { loadWorkerConfig } from "@/worker/config";

// El mismo valor que lee loadWorkerConfig (con trim): así se lo saca de cualquier mensaje.
const token = process.env.CLAUDE_CODE_OAUTH_TOKEN?.trim();
const scrub = (text: string) => (token ? text.split(token).join("<token>") : text);

function option(name: string): string | undefined {
  const args = process.argv.slice(2);
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
}

/** Sin --proveedor, o con uno desconocido: las dos opciones y cuánto gasta la de Claude con estas frases. */
function usage(phrases: number, given: string | undefined): string {
  const these = phrases === 1 ? "esta frase" : `estas ${phrases} frases`;
  return [
    given === undefined ? "Falta --proveedor: no tiene valor por defecto. Elegí uno:" : `Proveedor desconocido: ${given}. Elegí uno:`,
    "  --proveedor fake    sin gastar cuota, con el proveedor falso: para probar el script o un caso nuevo, en la PC.",
    "  --proveedor claude  con el Claude real y el token del worker, solo en el servidor, dentro de su contenedor.",
    `                      Gasta unas ${2 * phrases} llamadas a Claude con ${these} (2 por frase, más los reintentos).`,
  ].join("\n");
}

function chooseProvider(which: "claude" | "fake"): { provider: LlmProvider; label: string; databasePath: string } {
  if (which === "claude") {
    // Las mismas variables y controles que el worker: sin ANTHROPIC_API_KEY, con el token y el modelo de worker.env.
    const config = loadWorkerConfig();
    if (config.provider !== "claude") throw new Error("LLM_PROVIDER no es claude");
    const provider = new ClaudeCliProvider({ token: config.token ?? "", model: config.model, bin: config.claudeBin, path: DEFAULT_CLAUDE_PATH });
    return { provider, label: `claude (${config.model})`, databasePath: config.databasePath };
  }
  const databasePath = process.env.DATABASE_PATH || path.join(process.cwd(), "data", "fit.db");
  return { provider: new FakeProvider(), label: "el proveedor falso", databasePath };
}

async function main() {
  const file = path.resolve(option("--casos") ?? "eval/texto-libre.jsonl");
  let cases = parseCases(readFileSync(file, "utf8"));
  const only = option("--solo");
  if (only !== undefined) {
    const n = Number(only);
    if (!Number.isInteger(n) || n < 1 || n > cases.length) throw new Error(`--solo va de 1 a ${cases.length}`);
    cases = [cases[n - 1]];
  }
  const which = option("--proveedor");
  if (which !== "claude" && which !== "fake") {
    console.error(usage(cases.length, which));
    process.exitCode = 1;
    return;
  }
  const { provider, label, databasePath } = chooseProvider(which);
  if (!existsSync(databasePath)) throw new Error(`no existe la base: ${databasePath}`);
  // De solo lectura: la evaluación nunca escribe en la base real, ni migra (solo la app migra).
  const sqlite = new Database(databasePath, { readonly: true, fileMustExist: true });
  const snapshot = snapshotFoods(drizzle(sqlite, { schema }));
  sqlite.close();
  console.log(`Texto libre: ${cases.length} frase(s) con ${label}, sobre ${snapshot.foods.length} alimentos de la base`);
  const outcomes: CaseOutcome[] = [];
  for (const [index, evalCase] of cases.entries()) {
    const outcome = await runCase(snapshot, evalCase, provider);
    outcomes.push(outcome);
    for (const line of formatCase(only === undefined ? index + 1 : Number(only), outcome)) console.log(scrub(line));
  }
  for (const line of formatSummary(summarize(outcomes))) console.log(line);
}

main().catch((err: unknown) => {
  console.error(`la evaluación no pudo seguir: ${scrub(err instanceof Error ? err.message : String(err))}`);
  process.exit(1);
});
