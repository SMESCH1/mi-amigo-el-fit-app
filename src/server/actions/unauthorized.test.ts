import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  appSettings, bodyMeasurements, bodyWeights, diaryEntries, foodAliases, foods, foodServings, goals, llmJobs, offCache, profile, pushSubscriptions,
  savedMeals, scheduledRuns, waterEntries, weeklySummaries,
} from "@/db/schema";
import { logMeasurement, logWeight } from "@/body/service";
import type { Db } from "@/db/client";
import { addEntry } from "@/diary/entries";
import { saveMealFromDay } from "@/diary/saved-meals";
import { addAlias, addServing } from "@/foods/repo";
import { createGoalsChatTurn } from "@/llm/goals-chat";
import { createParseJob, failJob } from "@/llm/jobs";
import { defaultLabelsDir } from "@/llm/label-images";
import { resolveBarcodeAction } from "@/server/actions/barcode";
import { deleteMeasurementAction, deleteWeightAction, logMeasurementAction, logWeightAction } from "@/server/actions/body";
import {
  addEntryAction, changeEntryFoodAction, confirmEntryAction, copyMealAction, deleteEntryAction, updateEntryGramsAction,
} from "@/server/actions/diary";
import {
  addAliasAction, addServingAction, createFoodAction, deleteAliasAction, deleteFoodAction, deleteLearnedAliasAction, deleteServingAction,
  updateFoodAction,
} from "@/server/actions/foods";
import {
  discardGoalsChatTurnAction, resetGoalsChatAction, saveGoalsChatProposalAction, sendGoalsChatAction,
} from "@/server/actions/goals-chat";
import { readLabelAction } from "@/server/actions/label";
import {
  applySuggestionAction, createParseJobAction, createSuggestJobAction, discardJobAction, discardSuggestionAction, retryJobAction,
} from "@/server/actions/llm";
import { saveGoalsAction, saveProfileAction } from "@/server/actions/metas";
import { requestTestPushAction, savePushSubscriptionAction, setReminderAction, syncPushSubscriptionAction } from "@/server/actions/push";
import { applySavedMealAction, deleteSavedMealAction, renameSavedMealAction, saveMealAction } from "@/server/actions/saved-meals";
import { addWaterAction, undoWaterAction } from "@/server/actions/water";
import { FORBIDDEN_RESULT, type ActionResult } from "@/server/errors";
import { saveGoals } from "@/profile/service";
import { measuredGoalsState } from "@/profile/measured-goals";
import { applyMeasuredGoalsAction } from "@/server/actions/gasto";
import { todayAR } from "@/lib/dates";
import { fakeJpeg, makeBodyProfile, makeFood, makeGoalsChatTurn, makeSuggestion, makeTdeeHistory, PUSH_ENDPOINT, pushKeys } from "@/test/factories";
import { form, refreshMock, resetNextMocks } from "@/test/next-mocks";
import { addWater } from "@/water/service";

vi.mock("next/headers", async () => (await import("@/test/next-mocks")).nextMocks.headers);
vi.mock("next/cache", async () => (await import("@/test/next-mocks")).nextMocks.cache);
vi.mock("next/navigation", async () => (await import("@/test/next-mocks")).nextMocks.navigation);
vi.mock("@/server/db", async () => (await import("@/test/next-mocks")).nextMocks.db);

const IDLE = { ok: true } as const;
const DAY = "2026-11-10";
/** Las fotos de readLabelAction irían acá (DATABASE_PATH). Sin identidad, la carpeta tiene que seguir vacía. */
const LABELS_ROOT = mkdtempSync(path.join(os.tmpdir(), "fit-sin-identidad-"));
afterAll(() => rmSync(LABELS_ROOT, { recursive: true, force: true }));

type Case = {
  name: string;
  run: (data: FormData) => Promise<ActionResult>;
  fields: (ids: { foodId: number; entryId: number; waterId: number; savedId: number; measurementId: number; servingId: number; jobId: number; suggestId: number; chatId: number; chatFailedId: number; measuredKcal: number }) => Record<string, string>;
};

const cases: Case[] = [
  { name: "addWaterAction", run: (d) => addWaterAction(IDLE, d), fields: () => ({ fecha: DAY, ml: "250" }) },
  { name: "undoWaterAction", run: (d) => undoWaterAction(IDLE, d), fields: (i) => ({ id: String(i.waterId) }) },
  {
    name: "addEntryAction",
    run: (d) => addEntryAction(IDLE, d),
    fields: (i) => ({ fecha: DAY, comida: "almuerzo", foodId: String(i.foodId), grams: "150" }),
  },
  { name: "updateEntryGramsAction", run: (d) => updateEntryGramsAction(IDLE, d), fields: (i) => ({ id: String(i.entryId), grams: "300" }) },
  { name: "confirmEntryAction", run: (d) => confirmEntryAction(IDLE, d), fields: (i) => ({ id: String(i.entryId) }) },
  { name: "deleteEntryAction", run: (d) => deleteEntryAction(IDLE, d), fields: (i) => ({ id: String(i.entryId) }) },
  { name: "copyMealAction", run: (d) => copyMealAction(IDLE, d), fields: () => ({ fecha: DAY, comida: "desayuno" }) },
  { name: "saveMealAction", run: (d) => saveMealAction(IDLE, d), fields: () => ({ fecha: DAY, comida: "desayuno", name: "Nueva" }) },
  {
    name: "applySavedMealAction",
    run: (d) => applySavedMealAction(IDLE, d),
    fields: (i) => ({ fecha: DAY, comida: "merienda", savedMealId: String(i.savedId) }),
  },
  {
    name: "saveProfileAction",
    run: (d) => saveProfileAction(IDLE, d),
    fields: () => ({ sex: "hombre", birthDate: "1996-11-10", heightCm: "180", activityLevel: "moderada", objective: "bajar", weightKg: "80" }),
  },
  {
    name: "saveGoalsAction",
    run: (d) => saveGoalsAction(IDLE, d),
    fields: () => ({ kcal: "2207", proteinG: "144", carbsG: "271", fatG: "61", waterMl: "2800" }),
  },
  { name: "logWeightAction", run: (d) => logWeightAction(IDLE, d), fields: () => ({ fecha: DAY, kg: "80" }) },
  { name: "deleteWeightAction", run: (d) => deleteWeightAction(IDLE, d), fields: () => ({ fecha: DAY }) },
  {
    name: "logMeasurementAction",
    run: (d) => logMeasurementAction(IDLE, d),
    fields: () => ({ fecha: DAY, type: "cintura", value: "90" }),
  },
  { name: "deleteMeasurementAction", run: (d) => deleteMeasurementAction(IDLE, d), fields: (i) => ({ id: String(i.measurementId) }) },
  {
    name: "changeEntryFoodAction",
    run: (d) => changeEntryFoodAction(IDLE, d),
    fields: (i) => ({ id: String(i.entryId), foodId: String(i.foodId), grams: "200" }),
  },
  { name: "renameSavedMealAction", run: (d) => renameSavedMealAction(IDLE, d), fields: (i) => ({ id: String(i.savedId), name: "Otra" }) },
  { name: "deleteSavedMealAction", run: (d) => deleteSavedMealAction(IDLE, d), fields: (i) => ({ id: String(i.savedId) }) },
  {
    name: "createFoodAction",
    run: (d) => createFoodAction(IDLE, d),
    fields: () => ({ name: "Nuevo", kcal: "60", proteinG: "4", carbsG: "6", fatG: "2" }),
  },
  {
    name: "updateFoodAction",
    run: (d) => updateFoodAction(IDLE, d),
    fields: (i) => ({ id: String(i.foodId), name: "Cambiado", kcal: "60", proteinG: "4", carbsG: "6", fatG: "2" }),
  },
  { name: "deleteFoodAction", run: (d) => deleteFoodAction(IDLE, d), fields: (i) => ({ id: String(i.foodId) }) },
  {
    name: "addServingAction",
    run: (d) => addServingAction(IDLE, d),
    fields: (i) => ({ foodId: String(i.foodId), label: "Pote", grams: "190" }),
  },
  {
    name: "deleteServingAction",
    run: (d) => deleteServingAction(IDLE, d),
    fields: (i) => ({ foodId: String(i.foodId), servingId: String(i.servingId) }),
  },
  { name: "addAliasAction", run: (d) => addAliasAction(IDLE, d), fields: (i) => ({ foodId: String(i.foodId), alias: "otro" }) },
  { name: "deleteAliasAction", run: (d) => deleteAliasAction(IDLE, d), fields: (i) => ({ foodId: String(i.foodId), alias: "copos" }) },
  {
    name: "deleteLearnedAliasAction",
    run: (d) => deleteLearnedAliasAction(IDLE, d),
    fields: (i) => ({ foodId: String(i.foodId), alias: "copos" }),
  },
  {
    name: "resolveBarcodeAction",
    run: (d) => resolveBarcodeAction(IDLE, d),
    fields: () => ({ fecha: DAY, comida: "cena", codigo: "7791234567898" }),
  },
  { name: "createParseJobAction", run: (d) => createParseJobAction(IDLE, d), fields: () => ({ fecha: DAY, comida: "cena", texto: "pan" }) },
  { name: "retryJobAction", run: (d) => retryJobAction(IDLE, d), fields: (i) => ({ id: String(i.jobId) }) },
  { name: "discardJobAction", run: (d) => discardJobAction(IDLE, d), fields: (i) => ({ id: String(i.jobId) }) },
  { name: "createSuggestJobAction", run: (d) => createSuggestJobAction(IDLE, d), fields: () => ({ fecha: todayAR() }) },
  {
    name: "applySuggestionAction",
    run: (d) => applySuggestionAction(IDLE, d),
    fields: (i) => ({ id: String(i.suggestId), opcion: "0" }),
  },
  { name: "discardSuggestionAction", run: (d) => discardSuggestionAction(IDLE, d), fields: (i) => ({ id: String(i.suggestId) }) },
  {
    name: "savePushSubscriptionAction",
    run: (d) => savePushSubscriptionAction(IDLE, d),
    fields: () => ({ endpoint: PUSH_ENDPOINT, ...pushKeys() }),
  },
  {
    name: "syncPushSubscriptionAction",
    run: (d) => syncPushSubscriptionAction(IDLE, d),
    fields: () => ({ endpoint: PUSH_ENDPOINT, ...pushKeys() }),
  },
  { name: "setReminderAction", run: (d) => setReminderAction(IDLE, d), fields: () => ({ aviso: "peso", activo: "1" }) },
  { name: "requestTestPushAction", run: () => requestTestPushAction(), fields: () => ({}) },
  {
    name: "readLabelAction",
    run: (d) => {
      d.set("foto", new File([fakeJpeg(2000)], "etiqueta.jpg", { type: "image/jpeg" }));
      return readLabelAction(IDLE, d);
    },
    fields: () => ({ fecha: DAY, comida: "cena" }),
  },
  { name: "sendGoalsChatAction", run: (d) => sendGoalsChatAction(IDLE, d), fields: () => ({ texto: "Bajar de peso" }) },
  { name: "discardGoalsChatTurnAction", run: (d) => discardGoalsChatTurnAction(IDLE, d), fields: (i) => ({ id: String(i.chatFailedId) }) },
  { name: "resetGoalsChatAction", run: () => resetGoalsChatAction(), fields: () => ({}) },
  { name: "saveGoalsChatProposalAction", run: (d) => saveGoalsChatProposalAction(IDLE, d), fields: (i) => ({ id: String(i.chatId) }) },
  { name: "applyMeasuredGoalsAction", run: (d) => applyMeasuredGoalsAction(IDLE, d), fields: (i) => ({ kcal: String(i.measuredKcal) }) },
];

function snapshot(db: Db) {
  return {
    diary: db.select().from(diaryEntries).all(),
    water: db.select().from(waterEntries).all(),
    saved: db.select().from(savedMeals).all(),
    profile: db.select().from(profile).all(),
    goals: db.select().from(goals).all(),
    weights: db.select().from(bodyWeights).all(),
    measurements: db.select().from(bodyMeasurements).all(),
    foods: db.select().from(foods).all(),
    servings: db.select().from(foodServings).all(),
    aliases: db.select().from(foodAliases).all(),
    offCache: db.select().from(offCache).all(),
    llmJobs: db.select().from(llmJobs).all(),
    pushSubscriptions: db.select().from(pushSubscriptions).all(),
    appSettings: db.select().from(appSettings).all(),
    weeklySummaries: db.select().from(weeklySummaries).all(),
    scheduledRuns: db.select().from(scheduledRuns).all(),
    labelPhotos: existsSync(defaultLabelsDir()) ? readdirSync(defaultLabelsDir()) : [],
  };
}

beforeEach(() => {
  resetNextMocks();
});

describe("sin identidad, ninguna acción hace nada", () => {
  it.each(cases)("$name devuelve FORBIDDEN_RESULT sin tocar la base ni refrescar", async ({ run, fields }) => {
    const db = resetNextMocks({ login: null });
    vi.stubEnv("DATABASE_PATH", path.join(LABELS_ROOT, "fit.db"));
    const food = makeFood(db, { name: "Avena" });
    const serving = addServing(db, food.id, "Taza", 80);
    addAlias(db, food.id, "copos");
    const entry = addEntry(db, { date: DAY, meal: "cena", foodId: food.id, grams: 100, status: "sin_revisar" });
    addEntry(db, { date: "2026-11-09", meal: "desayuno", foodId: food.id, grams: 40 });
    const water = addWater(db, DAY, 250);
    const saved = saveMealFromDay(db, { name: "Guardada", date: "2026-11-09", meal: "desayuno" });
    logWeight(db, DAY, 80);
    const measurement = logMeasurement(db, { date: DAY, type: "cuello", value: 38 });
    const job = createParseJob(db, { text: "pan", date: DAY, meal: "cena" });
    failJob(db, job.id, "no validó");
    // Con metas, createSuggestJobAction crearía un job si le faltara el getUser().
    saveGoals(db, { effectiveFrom: "2026-01-01", kcal: 2000, proteinG: 150, carbsG: 200, fatG: 60, waterMl: 2500, source: "manual" });
    const suggestion = makeSuggestion(db, { date: DAY, foodId: food.id });
    // Asistente de metas (plan 8): con perfil y peso, un mensaje fallado y, después, una propuesta. Sin el getUser(),
    // cada acción escribiría: un turno nuevo, borrar el fallado, borrar la charla o guardar las metas.
    makeBodyProfile(db, { today: DAY, objective: "mantener" });
    makeGoalsChatTurn(db, { date: DAY });
    const chatFailed = createGoalsChatTurn(db, { text: "hola" });
    failJob(db, chatFailed.id, "no validó");
    const chat = makeGoalsChatTurn(db, { date: DAY });
    // Gasto medido (plan 11): 6 semanas de historia hasta hoy. Sin el getUser(), "Usar este gasto" guardaría las metas.
    makeTdeeHistory(db, { today: todayAR(), kcal: 2400 });
    const measured = measuredGoalsState(db, todayAR());
    if (measured.status !== "ok" || measured.adjust.kind !== "proponer") throw new Error("La historia de prueba tendría que proponer metas");
    const before = snapshot(db);

    const result = await run(
      form(
        fields({
          foodId: food.id, entryId: entry.id, waterId: water.id, savedId: saved.id, measurementId: measurement.id, servingId: serving.id, jobId: job.id,
          suggestId: suggestion.id, chatId: chat.id, chatFailedId: chatFailed.id,
          measuredKcal: measured.adjust.goals.kcal,
        }),
      ),
    );

    expect(result).toEqual(FORBIDDEN_RESULT);
    expect(refreshMock).not.toHaveBeenCalled();
    expect(snapshot(db)).toEqual(before);
  });
});
