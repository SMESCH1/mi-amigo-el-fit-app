import { setTimeout as delay } from "node:timers/promises";
import { GOALS_CHAT_SYSTEM } from "@/llm/goals-chat-reply";
import { LABEL_SYSTEM } from "@/llm/label-reading";
import { CHOOSE_SYSTEM, EXTRACT_SYSTEM, SUGGEST_SYSTEM, SUMMARY_SYSTEM } from "@/llm/prompts";
import type { LlmProvider, LlmRequest } from "@/llm/provider";

/** Primera palabra significativa, sin la s final: "2 bananas" → "banana", "un yogur" → "yogur". Alcanza para los tests. */
function nameOf(part: string): string {
  const word = part
    .toLowerCase()
    .split(/\s+/)
    .find((w) => !/^(\d+|un|una|unos|unas|de|del|la|el|los|las)$/.test(w)) ?? part;
  return word.replace(/s$/, "");
}

/** Base64 más corto que esto es la foto ilegible de los E2E (e2e/fixtures/etiqueta-ilegible.jpg, de 64 px). */
const SMALL_IMAGE_BASE64 = 8000;

/** e2e/fixtures/etiqueta-prueba.jpg como la transcribiría Claude: solo por porción (scripts/make-label-fixtures.mjs). */
export const FAKE_LABEL = {
  legible: true, nombre: "Barrita de prueba", marca: "Marca Foto", base: "porcion", porcion_g: 25, kcal: 113, proteina: 1.5, carbohidratos: 15, grasa: 5,
} as const;

export type FakeProviderOptions = {
  /** Cuánto tarda en leer una etiqueta. El worker de los E2E usa 1,5 s, para que se vea "Leyendo la etiqueta…". */
  labelDelayMs?: number;
};

/**
 * Proveedor determinista para tests y E2E (decisión 11): solo con NODE_ENV=test. Extrae un ítem por cada
 * parte separada por "y" o coma; elige el primer candidato cuyo nombre contiene el del ítem.
 * - Sugerencias: 100 g del primer candidato y 150 g del segundo (los más usados).
 * - Resumen: tres oraciones con los días registrados.
 * - Con el prompt de la etiqueta (plan 7): la barrita de prueba por porción, o `legible: false` con una foto chica.
 * - Asistente de metas (plan 8): al primer mensaje, una pregunta con dos opciones; desde el segundo, la propuesta de la
 *   calculadora para "bajar", que viene en el mensaje.
 * - "fallar" en el texto: la extracción nunca valida.
 * - "falla una vez": las dos primeras extracciones de ese texto (el intento y su reintento con el error) no validan,
 *   así el job falla; desde la tercera (Reintentar) responde normal. Se cuenta por instancia.
 */
export class FakeProvider implements LlmProvider {
  readonly name = "fake";
  private readonly extractions = new Map<string, number>();

  constructor(private readonly options: FakeProviderOptions = {}) {}

  async complete(request: LlmRequest): Promise<unknown> {
    if (request.system === LABEL_SYSTEM) return this.readLabel(request);
    if (request.system === GOALS_CHAT_SYSTEM) return fakeGoalsChatReply(request.user);
    if (request.system === EXTRACT_SYSTEM) {
      const text = /<comida>([\s\S]*)<\/comida>/.exec(request.user)?.[1] ?? "";
      if (/fallar/i.test(text)) return { items: [] };
      if (/falla una vez/i.test(text)) {
        const calls = (this.extractions.get(text) ?? 0) + 1;
        this.extractions.set(text, calls);
        if (calls <= 2) return { items: [] };
      }
      const parts = text.split(/\s*(?:,|\by\b)\s*/i).filter(Boolean);
      return {
        items: parts.map((part) => ({
          texto: part,
          nombre: nameOf(part),
          cantidad: 1,
          unidad: "unidad",
          gramos: 100,
          estimacion_100g: { kcal: 100, proteina: 5, carbohidratos: 15, grasa: 2 },
          confianza: "media",
        })),
      };
    }
    if (request.system === CHOOSE_SYSTEM) {
      const blocks = request.user.split(/\n\n/);
      return {
        elecciones: blocks.map((block, item) => {
          const nombre = /^Ítem \d+: (.+?) —/.exec(block)?.[1]?.toLowerCase() ?? "";
          const match = [...block.matchAll(/- id (\d+): (.+) \(/g)].find((m) => m[2].toLowerCase().includes(nombre));
          return { item, food_id: match ? Number(match[1]) : null };
        }),
      };
    }
    if (request.system === SUGGEST_SYSTEM) {
      // Los dos primeros candidatos de la lista, que son los más usados.
      const ids = [...request.user.matchAll(/^- id (\d+):/gm)].map((m) => Number(m[1]));
      if (ids.length === 0) return { opciones: [] };
      return {
        opciones: [
          { titulo: "Algo liviano", items: [{ food_id: ids[0], gramos: 100 }] },
          { titulo: "Algo con más proteína", items: [{ food_id: ids[1] ?? ids[0], gramos: 150 }] },
        ],
      };
    }
    if (request.system === SUMMARY_SYSTEM) {
      const days = /Días con comidas registradas: (\d+) de 7/.exec(request.user)?.[1] ?? "0";
      return { texto: `Registraste ${days} de 7 días. Seguí cargando todo lo que comés. Así el resumen te sirve más.` };
    }
    throw new Error("FakeProvider: prompt desconocido");
  }

  /** Una foto chica (o ninguna) no se puede leer; cualquier otra es la barrita de prueba (plan 7, decisión 12). */
  private async readLabel(request: LlmRequest): Promise<unknown> {
    if (this.options.labelDelayMs) await delay(this.options.labelDelayMs);
    if (!request.image || request.image.base64.length < SMALL_IMAGE_BASE64) return { legible: false };
    return FAKE_LABEL;
  }
}

/** El asistente de metas del proveedor falso: cuenta los mensajes de la charla y, desde el segundo, propone "bajar". */
function fakeGoalsChatReply(user: string): unknown {
  const turns = user.match(/^Usuario: /gm)?.length ?? 0;
  if (turns <= 1) {
    return {
      mensaje: "Bien. Con tus números se puede ir de a poco, sin pasar hambre.",
      pregunta: { texto: "¿A qué ritmo querés ir?", opciones: ["Tranqui", "Más rápido"] },
      propuesta: null,
      consultar: false,
    };
  }
  const line = /^- bajar \(gasto -20 %\): (\d+) kcal, proteína (\d+) g, grasa (\d+) g, carbohidratos \d+ g, agua (\d+) ml/m.exec(user);
  if (!line) throw new Error("FakeProvider: el mensaje no trae la calculadora");
  return {
    mensaje: "Te propongo las metas de la calculadora para bajar: un déficit que se puede sostener.",
    pregunta: null,
    propuesta: { objetivo: "bajar", kcal: Number(line[1]), proteina_g: Number(line[2]), grasa_g: Number(line[3]), agua_ml: Number(line[4]) },
    consultar: false,
  };
}
