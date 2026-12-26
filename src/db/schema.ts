import { sql } from "drizzle-orm";
import { index, integer, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

/** usda: FoodData Central SR Legacy, curada y traducida (plan 10, ADR-0011). */
export const FOOD_SOURCES = ["argenfoods", "off", "custom", "llm", "usda"] as const;
export type FoodSource = (typeof FOOD_SOURCES)[number];

export const MEALS = ["desayuno", "almuerzo", "merienda", "cena", "colacion"] as const;
export type Meal = (typeof MEALS)[number];

export const ENTRY_STATUSES = ["ok", "sin_revisar"] as const;
export type EntryStatus = (typeof ENTRY_STATUSES)[number];

/**
 * parse_text: texto libre (plan 5). suggest y weekly_summary: ¿Qué como? y el resumen semanal (plan 6).
 * label: foto de la etiqueta (plan 7). goals_chat: un turno del asistente de metas (plan 8).
 */
export const JOB_KINDS = ["parse_text", "suggest", "weekly_summary", "label", "goals_chat"] as const;
export type JobKind = (typeof JOB_KINDS)[number];
export const JOB_STATUSES = ["pending", "running", "done", "failed"] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export const MEASUREMENT_TYPES = ["cintura", "cadera", "cuello", "grasa_pct"] as const;
export type MeasurementType = (typeof MEASUREMENT_TYPES)[number];

export const SEXES = ["hombre", "mujer"] as const;
export type Sex = (typeof SEXES)[number];

export const ACTIVITY_LEVELS = ["sedentaria", "ligera", "moderada", "alta", "muy_alta"] as const;
export type ActivityLevel = (typeof ACTIVITY_LEVELS)[number];

export const OBJECTIVES = ["bajar", "bajar_suave", "mantener", "subir"] as const;
export type Objective = (typeof OBJECTIVES)[number];

export const GOAL_SOURCES = ["calculated", "manual"] as const;
export type GoalSource = (typeof GOAL_SOURCES)[number];

const nowIso = sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`;
const id = () => integer("id").primaryKey({ autoIncrement: true });
const createdAt = () => text("created_at").notNull().default(nowIso);

/** Valores nutricionales por 100 g. */
export const foods = sqliteTable(
  "foods",
  {
    id: id(),
    name: text("name").notNull(),
    brand: text("brand"),
    source: text("source", { enum: FOOD_SOURCES }).notNull(),
    sourceRef: text("source_ref"),
    kcal: real("kcal").notNull(),
    proteinG: real("protein_g").notNull(),
    carbsG: real("carbs_g").notNull(),
    fatG: real("fat_g").notNull(),
    fiberG: real("fiber_g"),
    sodiumMg: real("sodium_mg"),
    kcalComputed: integer("kcal_computed", { mode: "boolean" }).notNull().default(false),
    defaultServingG: real("default_serving_g"),
    verified: integer("verified", { mode: "boolean" }).notNull().default(true),
    useCount: integer("use_count").notNull().default(0),
    lastUsedAt: text("last_used_at"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("foods_source_ref_uq").on(t.sourceRef, t.source)],
);

export const foodServings = sqliteTable(
  "food_servings",
  {
    id: id(),
    foodId: integer("food_id").notNull().references(() => foods.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    grams: real("grams").notNull(),
  },
  (t) => [index("food_servings_food_idx").on(t.foodId)],
);

export const foodAliases = sqliteTable(
  "food_aliases",
  {
    id: id(),
    foodId: integer("food_id").notNull().references(() => foods.id, { onDelete: "cascade" }),
    alias: text("alias").notNull(),
  },
  (t) => [uniqueIndex("food_aliases_uq").on(t.foodId, t.alias)],
);

export const llmJobs = sqliteTable(
  "llm_jobs",
  {
    id: id(),
    kind: text("kind", { enum: JOB_KINDS }).notNull(),
    inputText: text("input_text").notNull(),
    date: text("date").notNull(),
    meal: text("meal", { enum: MEALS }).notNull(),
    status: text("status", { enum: JOB_STATUSES }).notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: text("next_attempt_at").notNull().default(nowIso),
    lastError: text("last_error"),
    resultJson: text("result_json"),
    createdAt: createdAt(),
    updatedAt: text("updated_at").notNull().default(nowIso).$onUpdate(() => new Date().toISOString()),
  },
  (t) => [index("llm_jobs_status_idx").on(t.status, t.nextAttemptAt), index("llm_jobs_date_idx").on(t.date)],
);

/** Los macros se copian del alimento al cargar: el historial no cambia si después se corrige el alimento. */
export const diaryEntries = sqliteTable(
  "diary_entries",
  {
    id: id(),
    date: text("date").notNull(),
    meal: text("meal", { enum: MEALS }).notNull(),
    foodId: integer("food_id").notNull().references(() => foods.id),
    grams: real("grams").notNull(),
    kcal: real("kcal").notNull(),
    proteinG: real("protein_g").notNull(),
    carbsG: real("carbs_g").notNull(),
    fatG: real("fat_g").notNull(),
    status: text("status", { enum: ENTRY_STATUSES }).notNull().default("ok"),
    llmJobId: integer("llm_job_id").references(() => llmJobs.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("diary_entries_date_idx").on(t.date), index("diary_entries_food_idx").on(t.foodId)],
);

export const savedMeals = sqliteTable("saved_meals", {
  id: id(),
  name: text("name").notNull(),
  createdAt: createdAt(),
});

export const savedMealItems = sqliteTable(
  "saved_meal_items",
  {
    id: id(),
    savedMealId: integer("saved_meal_id").notNull().references(() => savedMeals.id, { onDelete: "cascade" }),
    foodId: integer("food_id").notNull().references(() => foods.id),
    grams: real("grams").notNull(),
  },
  (t) => [
    index("saved_meal_items_meal_idx").on(t.savedMealId),
    index("saved_meal_items_food_idx").on(t.foodId),
  ],
);

/** Una sola fila, con id 1. */
export const profile = sqliteTable("profile", {
  id: integer("id").primaryKey(),
  sex: text("sex", { enum: SEXES }).notNull(),
  birthDate: text("birth_date").notNull(),
  heightCm: real("height_cm").notNull(),
  activityLevel: text("activity_level", { enum: ACTIVITY_LEVELS }).notNull(),
  objective: text("objective", { enum: OBJECTIVES }).notNull(),
  updatedAt: text("updated_at").notNull().default(nowIso).$onUpdate(() => new Date().toISOString()),
});

/** Cada fila rige desde `effective_from` hasta la siguiente. */
export const goals = sqliteTable(
  "goals",
  {
    id: id(),
    effectiveFrom: text("effective_from").notNull(),
    kcal: integer("kcal").notNull(),
    proteinG: integer("protein_g").notNull(),
    carbsG: integer("carbs_g").notNull(),
    fatG: integer("fat_g").notNull(),
    waterMl: integer("water_ml").notNull(),
    source: text("source", { enum: GOAL_SOURCES }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("goals_effective_from_uq").on(t.effectiveFrom)],
);

export const waterEntries = sqliteTable(
  "water_entries",
  {
    id: id(),
    date: text("date").notNull(),
    ml: integer("ml").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("water_entries_date_idx").on(t.date)],
);

export const bodyWeights = sqliteTable(
  "body_weights",
  {
    id: id(),
    date: text("date").notNull(),
    kg: real("kg").notNull(),
  },
  (t) => [uniqueIndex("body_weights_date_uq").on(t.date)],
);

export const bodyMeasurements = sqliteTable(
  "body_measurements",
  {
    id: id(),
    date: text("date").notNull(),
    type: text("type", { enum: MEASUREMENT_TYPES }).notNull(),
    value: real("value").notNull(),
  },
  (t) => [uniqueIndex("body_measurements_date_type_uq").on(t.date, t.type)],
);

export const offCache = sqliteTable("off_cache", {
  barcode: text("barcode").primaryKey(),
  rawJson: text("raw_json"),
  found: integer("found", { mode: "boolean" }).notNull(),
  fetchedAt: text("fetched_at").notNull().default(nowIso),
});

/** Resumen de una semana (plan 6). Los números son del código; el texto, de Claude (null si no hubo días o no validó). */
export const weeklySummaries = sqliteTable("weekly_summaries", {
  /** El lunes de la semana. */
  weekStart: text("week_start").primaryKey(),
  statsJson: text("stats_json").notNull(),
  text: text("text"),
  createdAt: createdAt(),
});

/** Una fila por tarea programada que ya corrió (ADR-0008): la clave única la hace correr a lo sumo una vez. */
export const scheduledRuns = sqliteTable("scheduled_runs", {
  key: text("key").primaryKey(),
  ranAt: text("ran_at").notNull(),
  result: text("result"),
});

/** Suscripciones de Web Push (ADR-0007): una por equipo. */
export const pushSubscriptions = sqliteTable(
  "push_subscriptions",
  {
    id: id(),
    endpoint: text("endpoint").notNull(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("push_subscriptions_endpoint_uq").on(t.endpoint)],
);

/** Ajustes clave-valor de la app (plan 6): qué avisos mandar y el pedido de un aviso de prueba. */
export const appSettings = sqliteTable("app_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: text("updated_at").notNull().default(nowIso),
});
