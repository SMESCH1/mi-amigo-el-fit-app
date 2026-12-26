import { createECDH } from "node:crypto";
import { eq } from "drizzle-orm";
import { logWeight } from "@/body/service";
import type { Db } from "@/db/client";
import { llmJobs, type Meal, type Objective } from "@/db/schema";
import { addEntry, type DiaryEntry } from "@/diary/entries";
import { createFood, getFood, type Food, type NewFood } from "@/foods/repo";
import { addDays, todayAR } from "@/lib/dates";
import type { GoalsChatResult } from "@/llm/goals-chat-reply";
import type { LlmJob } from "@/llm/jobs";
import type { ParseTextResult } from "@/llm/parse-result";
import { saveProfile } from "@/profile/service";
import type { SuggestionResult } from "@/llm/suggest";
import { macrosForGrams } from "@/nutrition/macros";
import type { WeeklyStats } from "@/summary/weekly-stats";
import { savePushSubscription, type StoredPushSubscription } from "@/push/subscriptions";

/** Alimento propio de prueba: 100 kcal, 2 g de proteína, 20 g de carbohidratos y 1 g de grasa por 100 g. */
export function makeFood(db: Db, overrides: Partial<NewFood> = {}): Food {
  return createFood(db, {
    name: "Arroz hervido",
    source: "custom",
    kcal: 100,
    proteinG: 2,
    carbsG: 20,
    fatG: 1,
    ...overrides,
  });
}

/** Un endpoint de Apple de prueba. El path es inventado. */
export const PUSH_ENDPOINT = "https://web.push.apple.com/QXBwbGUgZGUgcHJ1ZWJh";

/** Claves de una suscripción de prueba. p256dh es un punto P-256 de verdad: uno inventado no pasa isP256PublicKey. */
export function pushKeys(): { p256dh: string; auth: string } {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  return { p256dh: ecdh.getPublicKey("base64url"), auth: Buffer.alloc(16, 7).toString("base64url") };
}

export function makePushSubscription(db: Db, endpoint: string = PUSH_ENDPOINT): StoredPushSubscription {
  return savePushSubscription(db, { endpoint, ...pushKeys() });
}

/** Los números de la semana del lunes 2 al domingo 8 de noviembre de 2026 de weekly-stats.test.ts. */
export const WEEK_STATS: WeeklyStats = {
  weekStart: "2026-11-02",
  weekEnd: "2026-11-08",
  daysLogged: 5,
  kcal: { avg: 2020, goal: 2000 },
  daysOverGoal: 2,
  proteinG: { avg: 140, goal: 150 },
  waterMl: { avg: 1750, goal: 2500, days: 4 },
  weight: { first: 82.8, last: 82.3, change: -0.5, firstDate: "2026-11-02", lastDate: "2026-11-08" },
  unreviewed: 3,
};

/**
 * Una sugerencia lista, como la deja el worker: un job suggest en done, con una opción de un alimento. Los totales
 * salen del alimento, como en el worker (applySuggestion los compara); con un id que no existe, los de makeFood.
 */
export function makeSuggestion(db: Db, o: { date: string; foodId: number; meal?: Meal; name?: string; grams?: number }): LlmJob {
  const grams = o.grams ?? 120;
  const food = getFood(db, o.foodId);
  const result: SuggestionResult = {
    remaining: { kcal: 600, proteinG: 40, carbsG: 60, fatG: 20 },
    options: [
      {
        title: "Algo liviano",
        items: [{ foodId: o.foodId, name: o.name ?? "Alimento", grams }],
        totals: food ? macrosForGrams(food, grams) : { kcal: 120, proteinG: 2.4, carbsG: 24, fatG: 1.2 },
      },
    ],
  };
  return db
    .insert(llmJobs)
    .values({ kind: "suggest", inputText: "", date: o.date, meal: o.meal ?? "cena", status: "done", resultJson: JSON.stringify(result) })
    .returning()
    .get();
}

/**
 * Bytes con la firma de un JPEG (FF D8 FF … FF D9). No es una imagen: alcanza para los controles del plan 7.
 * Con ArrayBuffer en el tipo, para que entre en un `new File([...])` (BlobPart no acepta un SharedArrayBuffer).
 */
export function fakeJpeg(size = 256): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(Math.max(size, 6)).fill(0x41);
  bytes.set([0xff, 0xd8, 0xff, 0xe0], 0);
  bytes.set([0xff, 0xd9], bytes.length - 2);
  return bytes;
}

/**
 * Perfil y peso del hombre de 30 años (en 2026), 180 cm y 80 kg de goals.test.ts: basal 1780 y gasto 2759 con
 * actividad moderada. Sin metas. Para el asistente de metas (plan 8).
 */
export function makeBodyProfile(db: Db, o: { today?: string; weightKg?: number; objective?: Objective; birthDate?: string } = {}): void {
  const today = o.today ?? todayAR();
  saveProfile(
    db,
    { sex: "hombre", birthDate: o.birthDate ?? "1996-11-10", heightCm: 180, activityLevel: "moderada", objective: o.objective ?? "bajar_suave" },
    today,
  );
  logWeight(db, today, o.weightKg ?? 80);
}

/**
 * Lo justo para el gasto medido con confianza alta (plan 11): 6 semanas de pesajes diarios hasta hoy, que terminan en
 * `kg` (80 por defecto) con `kgPerWeek` de cambio, y 4 semanas de comidas de `kcal` por día hasta ayer, con un alimento
 * de 100 kcal por 100 g. Pisa el peso de hoy.
 */
export function makeTdeeHistory(db: Db, o: { today: string; kcal: number; kg?: number; kgPerWeek?: number }): void {
  const food = makeFood(db, { name: "Comida de prueba" });
  for (let daysAgo = 42; daysAgo >= 0; daysAgo--) {
    const date = addDays(o.today, -daysAgo);
    logWeight(db, date, (o.kg ?? 80) - ((o.kgPerWeek ?? 0) * daysAgo) / 7);
    if (daysAgo >= 1 && daysAgo <= 28) addEntry(db, { date, meal: "almuerzo", foodId: food.id, grams: o.kcal });
  }
}

/** Una respuesta con propuesta del asistente, como la guarda el worker: sana para makeBodyProfile (bajar suave, 2400 kcal). */
export const GOALS_CHAT_PROPOSAL_RESULT: GoalsChatResult = {
  message: "Te propongo esto.",
  question: null,
  proposal: { objective: "bajar_suave", kcal: 2400, proteinG: 150, carbsG: 293, fatG: 70, waterMl: 2800, weeklyChangeKg: -0.3 },
  consult: false,
};

/** Un turno respondido del asistente de metas (plan 8). Por defecto, con GOALS_CHAT_PROPOSAL_RESULT. */
export function makeGoalsChatTurn(db: Db, o: { text?: string; result?: GoalsChatResult; date?: string } = {}): LlmJob {
  return db
    .insert(llmJobs)
    .values({
      kind: "goals_chat",
      inputText: o.text ?? "Bajar de peso",
      date: o.date ?? todayAR(),
      meal: "colacion",
      status: "done",
      resultJson: JSON.stringify(o.result ?? GOALS_CHAT_PROPOSAL_RESULT),
    })
    .returning()
    .get();
}

/**
 * Una entrada sin revisar que salió de un texto libre (plan 9): el job parse_text en done, con lo que leyó Claude para
 * esa entrada en result_json, como lo deja el worker.
 */
export function makeParsedEntry(
  db: Db,
  o: { foodId: number; date?: string; meal?: Meal; grams?: number; texto?: string; nombre?: string },
): DiaryEntry {
  const texto = o.texto ?? "2 bananas";
  const job = db
    .insert(llmJobs)
    .values({ kind: "parse_text", inputText: texto, date: o.date ?? "2026-11-12", meal: o.meal ?? "cena", status: "done" })
    .returning()
    .get();
  const entry = addEntry(db, { date: job.date, meal: job.meal, foodId: o.foodId, grams: o.grams ?? 240, status: "sin_revisar", llmJobId: job.id });
  const result: ParseTextResult = { entries: 1, newFoods: 0, items: [{ entryId: entry.id, texto, nombre: o.nombre ?? "banana" }] };
  db.update(llmJobs).set({ resultJson: JSON.stringify(result) }).where(eq(llmJobs.id, job.id)).run();
  return entry;
}
