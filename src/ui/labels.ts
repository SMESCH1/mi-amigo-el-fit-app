import type { ActivityLevel, FoodSource, Meal, MeasurementType, Objective, Sex } from "@/db/schema";
import type { BmiCategory } from "@/nutrition/body";

export const MEAL_LABELS: Record<Meal, string> = {
  desayuno: "Desayuno",
  almuerzo: "Almuerzo",
  merienda: "Merienda",
  cena: "Cena",
  colacion: "Colación",
};

/** "la cena", "el almuerzo": para "Para la cena" en las sugerencias. */
export const MEAL_WITH_ARTICLE: Record<Meal, string> = {
  desayuno: "el desayuno",
  almuerzo: "el almuerzo",
  merienda: "la merienda",
  cena: "la cena",
  colacion: "la colación",
};

export const SEX_LABELS: Record<Sex, string> = { hombre: "Hombre", mujer: "Mujer" };

export const ACTIVITY_LABELS: Record<ActivityLevel, string> = {
  sedentaria: "Sedentaria",
  ligera: "Ligera (1 a 3 días por semana)",
  moderada: "Moderada (3 a 5 días por semana)",
  alta: "Alta (6 o 7 días por semana)",
  muy_alta: "Muy alta (doble turno o trabajo físico)",
};

export const OBJECTIVE_LABELS: Record<Objective, string> = {
  bajar: "Bajar (−20 %)",
  bajar_suave: "Bajar suave (−10 %)",
  mantener: "Mantener",
  subir: "Subir (+10 %)",
};

/** El objetivo sin el porcentaje de la calculadora: en una propuesta de Claude, las kcal pueden ser otras (plan 8). */
export const OBJECTIVE_SHORT_LABELS: Record<Objective, string> = {
  bajar: "Bajar",
  bajar_suave: "Bajar suave",
  mantener: "Mantener",
  subir: "Subir",
};

/** Categorías del IMC de la OMS para adultos (plan 8). */
export const BMI_CATEGORY_LABELS: Record<BmiCategory, string> = {
  bajo_peso: "Bajo peso",
  normal: "Peso normal",
  sobrepeso: "Sobrepeso",
  obesidad_1: "Obesidad grado 1",
  obesidad_2: "Obesidad grado 2",
  obesidad_3: "Obesidad grado 3",
};

/** Etiqueta corta de la fuente de un alimento, en la lista de búsqueda. */
export const SOURCE_LABELS: Record<FoodSource, string> = {
  argenfoods: "ARGENFOODS",
  off: "Open Food Facts",
  custom: "Propio",
  llm: "Estimado",
  usda: "USDA",
};

/**
 * De dónde sale el número de una entrada, en su detalle (plan 9). El plan 10 suma USDA FoodData Central: al agregar
 * "usda" a FOOD_SOURCES, el typecheck y sync.test.ts piden su texto acá y en SOURCE_LABELS ("USDA FoodData Central").
 */
export const SOURCE_DETAILS: Record<FoodSource, string> = {
  argenfoods: "ARGENFOODS, la tabla de la UNLu",
  off: "Open Food Facts, por el código de barras",
  custom: "Un alimento tuyo",
  llm: "Estimado por Claude",
  usda: "USDA FoodData Central",
};

export const MEASUREMENT_LABELS: Record<MeasurementType, string> = {
  cintura: "Cintura",
  cadera: "Cadera",
  cuello: "Cuello",
  grasa_pct: "Grasa corporal",
};

export const MEASUREMENT_UNITS: Record<MeasurementType, string> = {
  cintura: "cm",
  cadera: "cm",
  cuello: "cm",
  grasa_pct: "%",
};
