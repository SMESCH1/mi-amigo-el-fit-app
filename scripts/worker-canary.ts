// Canario del worker (decisión 12 del plan 5): una extracción real con claude -p, con el token y los flags de producción.
// Con --imagen (plan 7, ADR-0009) lee además las dos fotos de prueba (la chica y una del tamaño real) por stdin con
// stream-json y las compara con lo esperado.
// Con --metas (plan 8) prueba el asistente de metas con datos inventados.
// En el servidor: docker compose exec worker node_modules/.bin/tsx scripts/worker-canary.ts [--imagen] [--metas]
import { readdirSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { todayAR } from "@/lib/dates";
import { GOALS_CHAT_MAX_TURNS } from "@/lib/goals-chat-limits";
import { ClaudeCliProvider, DEFAULT_CLAUDE_PATH, installedClaudeVersion, versionIsSupported } from "@/llm/claude-cli";
import { askGoalsChat } from "@/llm/goals-chat";
import { readLabel } from "@/llm/label-job";
import type { LabelValues } from "@/llm/label-reading";
import { buildExtractMessage, EXTRACT_SYSTEM } from "@/llm/prompts";
import { extractJsonSchema, extractSchema } from "@/llm/schemas";
import { bodyNumbers } from "@/nutrition/body";
import { loadWorkerConfig } from "@/worker/config";

// El mismo valor que lee loadWorkerConfig (con trim): así se lo saca de cualquier mensaje.
const token = process.env.CLAUDE_CODE_OAUTH_TOKEN?.trim();
const scrub = (text: string) => (token ? text.split(token).join("<token>") : text);

const WITH_IMAGE = process.argv.slice(2).includes("--imagen");
const WITH_GOALS = process.argv.slice(2).includes("--metas");
/**
 * Las fotos y lo que tiene que salir de las dos (scripts/make-label-fixtures.mjs). Están en la imagen del worker: el
 * Dockerfile hace COPY . . y .dockerignore no excluye e2e/.
 * - la chica (608 px, 53 KB), la misma del E2E;
 * - la grande (1600 px, unos 680 KB), del tamaño de lo que sube el teléfono: prueba stdin y stream-json con una línea
 *   de casi 1 MB de base64.
 */
const PHOTOS = [
  { label: "chica", file: path.resolve("e2e/fixtures/etiqueta-prueba.jpg") },
  { label: "grande", file: path.resolve("e2e/fixtures/etiqueta-grande.jpg") },
];
const EXPECTED = path.resolve("e2e/fixtures/etiqueta-prueba.json");
const CHECKED = ["servingG", "kcal", "proteinG", "carbsG", "fatG"] as const;
/** Claude copia los números de la etiqueta y la app los multiplica por 4: más de 1 de diferencia es una mala lectura. */
const TOLERANCE = 1;

function printInit(provider: ClaudeCliProvider, suffix = "") {
  const init = provider.lastInit;
  console.log(
    `evento de inicio${suffix}: herramientas ${init?.tools}, servidores MCP ${init?.mcpServers}, modelo ${init?.model}, permissionMode ${init?.permissionMode}`,
  );
}

/**
 * Las dos fotos de prueba con el prompt y la conversión de producción (readLabel), comparadas con etiqueta-prueba.json.
 * El nombre y la marca no se comparan: Claude puede escribirlos de otra forma, y el alta los deja para revisar.
 */
async function checkImages(provider: ClaudeCliProvider) {
  const expected = JSON.parse(readFileSync(EXPECTED, "utf8")) as Record<(typeof CHECKED)[number], number>;
  for (const photo of PHOTOS) {
    const bytes = readFileSync(photo.file);
    provider.lastInit = null;
    let values: LabelValues;
    try {
      values = await readLabel(provider, bytes);
    } catch (err) {
      // Que se sepa con cuál foto falló: si anda la chica y no la grande, es el tamaño de la línea de stdin.
      throw new Error(`foto ${photo.label} (${Math.round(bytes.length / 1000)} KB): ${err instanceof Error ? err.message : String(err)}`, { cause: err });
    }
    printInit(provider, ` con la foto ${photo.label} (${Math.round(bytes.length / 1000)} KB)`);
    console.log(
      `etiqueta ${photo.label} leída: ${values.name ?? "sin nombre"} (${values.brand ?? "sin marca"}), porción ${values.servingG ?? "?"} g; por 100 g: ` +
        `${values.kcal} kcal, proteína ${values.proteinG} g, carbohidratos ${values.carbsG} g, grasa ${values.fatG} g`,
    );
    // !(… <= …): un null da NaN, y también cuenta como diferencia.
    const wrong = CHECKED.filter((key) => !(Math.abs((values[key] ?? Number.NaN) - expected[key]) <= TOLERANCE));
    if (wrong.length > 0) throw new Error(`la lectura de la foto ${photo.label} no coincide con la de prueba en: ${wrong.join(", ")}`);
  }
}

/**
 * El asistente de metas (plan 8) con el prompt y los controles de producción (askGoalsChat). Los datos son inventados
 * (el hombre de 30 años, 180 cm y 80 kg de los tests): ningún dato del usuario sale en el canario. Es el último
 * turno, así que Claude tendría que proponer; si pregunta, la respuesta igual tiene que validar.
 */
async function checkGoalsChat(provider: ClaudeCliProvider) {
  const numbers = bodyNumbers({
    sex: "hombre", birthDate: "1996-11-10", heightCm: 180, activityLevel: "moderada", objective: "mantener", weightKg: 80, today: todayAR(),
  });
  provider.lastInit = null;
  const result = await askGoalsChat(provider, {
    numbers,
    current: null,
    history: [
      {
        text: "Bajar de peso",
        result: { message: "Dale.", question: { text: "¿A qué ritmo querés ir?", options: ["Tranqui", "Más rápido"] }, proposal: null, consult: false },
      },
    ],
    text: "Tranqui, sin pasar hambre. Me cuesta la cena.",
    turn: GOALS_CHAT_MAX_TURNS,
    maxTurns: GOALS_CHAT_MAX_TURNS,
  });
  printInit(provider, " del asistente de metas");
  const p = result.proposal;
  const detail = p ? `con propuesta (${p.objective}, ${p.kcal} kcal, proteína ${p.proteinG} g, grasa ${p.fatG} g, agua ${p.waterMl} ml)` : "sin propuesta";
  console.log(`asistente de metas: respuesta válida, ${detail}`);
}

async function main() {
  const config = loadWorkerConfig();
  if (config.provider !== "claude") throw new Error("el canario es para claude");
  // El mismo PATH que el worker, para el control de versión y para el proveedor.
  const claudePath = DEFAULT_CLAUDE_PATH;
  const version = installedClaudeVersion(config.claudeBin, claudePath);
  console.log(`claude: ${version?.join(".") ?? "no instalado"} (${version && versionIsSupported(version) ? "ok" : "hace falta 2.1.274 o más"})`);
  const provider = new ClaudeCliProvider({ token: config.token ?? "", model: config.model, bin: config.claudeBin, path: claudePath });
  // Lo que las llamadas dejan en el temporal (en el contenedor, /tmp es un tmpfs de 256 MB): tiene que ser nada.
  const before = new Set(readdirSync(os.tmpdir()));
  try {
    const raw = await provider.complete({ system: EXTRACT_SYSTEM, user: buildExtractMessage("1 banana y un café con leche"), jsonSchema: extractJsonSchema });
    printInit(provider);
    const parsed = extractSchema.safeParse(raw);
    if (!parsed.success) throw new Error("la respuesta no validó");
    console.log(`respuesta válida: ${parsed.data.items.map((i) => `${i.nombre} ${i.gramos} g`).join(", ")}`);
    if (WITH_IMAGE) await checkImages(provider);
    if (WITH_GOALS) await checkGoalsChat(provider);
  } finally {
    const leftovers = readdirSync(os.tmpdir()).filter((name) => !before.has(name));
    console.log(`restos en /tmp: ${leftovers.length === 0 ? "ninguno" : leftovers.join(", ")}`);
  }
  console.log("CANARIO OK");
}

main().catch((err: unknown) => {
  console.error(`CANARIO FALLÓ: ${scrub(err instanceof Error ? err.message : String(err))}`);
  process.exit(1);
});
