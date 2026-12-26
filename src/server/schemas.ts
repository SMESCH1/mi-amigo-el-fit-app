import "server-only";
import { z } from "zod";
import { ACTIVITY_LEVELS, MEALS, MEASUREMENT_TYPES, OBJECTIVES, SEXES } from "@/db/schema";
import { normalizeBarcode } from "@/foods/barcode";
import { GOALS_CHAT_MAX_TEXT } from "@/lib/goals-chat-limits";
import { isAuthSecret, isP256PublicKey } from "@/push/keys";
import { REMINDER_KINDS } from "@/push/reminders";
import { isAllowedPushEndpoint } from "@/push/subscriptions";
import { parseDecimal } from "@/ui/format";

/** FormData → objeto plano de strings. Los archivos se ignoran; si una clave se repite, queda la última. */
export function formValues(formData: FormData): Record<string, string> {
  const values: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string") values[key] = value;
  }
  return values;
}

/** Número con coma o punto decimal, dentro de [min, max]. */
function decimalField(o: { missing: string; notNumber: string; range: string; min: number; max: number }) {
  return z
    .string({ error: o.missing })
    .refine((value) => value.length <= 12 && parseDecimal(value) !== null, o.notNumber)
    .transform((value) => parseDecimal(value) as number)
    .pipe(z.number().min(o.min, o.range).max(o.max, o.range));
}

/** Entero sin decimales, dentro de [min, max]. */
function integerField(o: { missing: string; notNumber: string; range: string; min: number; max: number }) {
  return z
    .string({ error: o.missing })
    .refine((value) => /^\d+$/.test(value.trim()), o.notNumber)
    .transform((value) => Number(value.trim()))
    .pipe(z.number().min(o.min, o.range).max(o.max, o.range));
}

/** Vacío o solo espacios → undefined, para que `.optional()` lo tome como ausente. */
function blankToUndefined(value: unknown): unknown {
  return typeof value === "string" && value.trim() === "" ? undefined : value;
}

const WEIGHT = {
  missing: "Falta el peso",
  notNumber: "Escribí el peso con números",
  range: "El peso tiene que estar entre 20 y 400 kg",
  min: 20,
  max: 400,
};

const fecha = z.iso.date({ error: "Fecha inválida" });
const comida = z.enum(MEALS, { error: "Comida inválida" });
const id = z
  .string({ error: "Falta el id" })
  .regex(/^[1-9]\d{0,8}$/, "Id inválido")
  .transform(Number);

const grams = z
  .string({ error: "Faltan los gramos" })
  .refine((value) => value.length <= 12 && parseDecimal(value) !== null, "Escribí los gramos con números")
  .transform((value) => parseDecimal(value) as number)
  .pipe(z.number().positive("Los gramos tienen que ser mayores que cero").max(5000, "Una entrada no puede superar los 5000 g"));

export const idSchema = z.object({ id });
export const addEntrySchema = z.object({ fecha, comida, foodId: id, grams });
export const entryGramsSchema = z.object({ id, grams });
export const copyMealSchema = z.object({ fecha, comida });
export const applySavedMealSchema = z.object({ fecha, comida, savedMealId: id });
const mealName = z
  .string({ error: "Poné un nombre" })
  .trim()
  .min(1, "Poné un nombre")
  .max(60, "El nombre puede tener hasta 60 letras")
  .regex(/^[^\p{Cc}]*$/u, "El nombre tiene caracteres que no se pueden usar");

export const saveMealSchema = z.object({ fecha, comida, name: mealName });
export const renameSavedMealSchema = z.object({ id, name: mealName });

export const addWaterSchema = z.object({
  fecha,
  ml: integerField({
    missing: "Faltan los mililitros",
    notNumber: "Escribí los mililitros con números enteros",
    range: "Entre 1 y 5000 ml",
    min: 1,
    max: 5000,
  }),
});

export const profileSchema = z.object({
  sex: z.enum(SEXES, { error: "Elegí el sexo" }),
  birthDate: z.iso.date({ error: "Fecha de nacimiento inválida" }),
  heightCm: decimalField({
    missing: "Falta la altura",
    notNumber: "Escribí la altura con números",
    range: "La altura tiene que estar entre 100 y 250 cm",
    min: 100,
    max: 250,
  }),
  activityLevel: z.enum(ACTIVITY_LEVELS, { error: "Elegí el nivel de actividad" }),
  objective: z.enum(OBJECTIVES, { error: "Elegí un objetivo" }),
  // Opcional: si ya hay un peso registrado, el perfil se puede guardar sin cargar otro (la acción lo verifica).
  weightKg: z.preprocess(blankToUndefined, decimalField(WEIGHT).optional()),
});

export const goalsSchema = z.object({
  kcal: integerField({
    missing: "Faltan las calorías",
    notNumber: "Escribí las calorías con números enteros",
    range: "Las calorías tienen que estar entre 1 y 10000",
    min: 1,
    max: 10000,
  }),
  proteinG: integerField({
    missing: "Falta la proteína",
    notNumber: "Escribí la proteína con números enteros",
    range: "La proteína tiene que estar entre 0 y 1000 g",
    min: 0,
    max: 1000,
  }),
  carbsG: integerField({
    missing: "Faltan los carbohidratos",
    notNumber: "Escribí los carbohidratos con números enteros",
    range: "Los carbohidratos tienen que estar entre 0 y 1000 g",
    min: 0,
    max: 1000,
  }),
  fatG: integerField({
    missing: "Falta la grasa",
    notNumber: "Escribí la grasa con números enteros",
    range: "La grasa tiene que estar entre 0 y 1000 g",
    min: 0,
    max: 1000,
  }),
  waterMl: integerField({
    missing: "Falta el agua",
    notNumber: "Escribí el agua con números enteros",
    range: "El agua tiene que estar entre 0 y 10000 ml",
    min: 0,
    max: 10000,
  }),
});

export const searchQuerySchema = z.string().trim().max(80, "La búsqueda puede tener hasta 80 letras");

export const weightSchema = z.object({ fecha, kg: decimalField(WEIGHT) });
export const weightDateSchema = z.object({ fecha });
export const measurementSchema = z.object({
  fecha,
  type: z.enum(MEASUREMENT_TYPES, { error: "Elegí la medida" }),
  value: decimalField({
    missing: "Falta el valor",
    notNumber: "Escribí la medida con números",
    range: "La medida tiene que estar entre 0,1 y 300",
    min: 0.1,
    max: 300,
  }),
});

const NO_CONTROL = /^[^\p{Cc}]*$/u;
const CONTROL_MESSAGE = "Tiene caracteres que no se pueden usar";

/** Texto obligatorio, recortado, sin caracteres de control. */
function textField(o: { missing: string; max: number; tooLong: string }) {
  return z.string({ error: o.missing }).trim().min(1, o.missing).max(o.max, o.tooLong).regex(NO_CONTROL, CONTROL_MESSAGE);
}

/** Texto opcional: vacío o ausente → null. */
function optionalTextField(o: { max: number; tooLong: string }) {
  return z
    .string()
    .trim()
    .max(o.max, o.tooLong)
    .regex(NO_CONTROL, CONTROL_MESSAGE)
    .optional()
    .transform((value) => (value ? value : null));
}

/** Número opcional: vacío o ausente → null. */
function optionalDecimalField(o: { missing: string; notNumber: string; range: string; min: number; max: number }) {
  return z.preprocess(blankToUndefined, decimalField(o).optional()).transform((value) => value ?? null);
}

/** Valores de la etiqueta, por 100 g. */
const foodFields = {
  name: textField({ missing: "Poné un nombre", max: 80, tooLong: "El nombre puede tener hasta 80 letras" }),
  brand: optionalTextField({ max: 60, tooLong: "La marca puede tener hasta 60 letras" }),
  kcal: decimalField({
    missing: "Faltan las calorías",
    notNumber: "Escribí las calorías con números",
    range: "Las calorías tienen que estar entre 0 y 900",
    min: 0,
    max: 900,
  }),
  proteinG: decimalField({
    missing: "Falta la proteína",
    notNumber: "Escribí la proteína con números",
    range: "La proteína tiene que estar entre 0 y 100 g",
    min: 0,
    max: 100,
  }),
  carbsG: decimalField({
    missing: "Faltan los carbohidratos",
    notNumber: "Escribí los carbohidratos con números",
    range: "Los carbohidratos tienen que estar entre 0 y 100 g",
    min: 0,
    max: 100,
  }),
  fatG: decimalField({
    missing: "Falta la grasa",
    notNumber: "Escribí la grasa con números",
    range: "La grasa tiene que estar entre 0 y 100 g",
    min: 0,
    max: 100,
  }),
  defaultServingG: optionalDecimalField({
    missing: "Falta la porción",
    notNumber: "Escribí la porción con números",
    range: "La porción tiene que estar entre 0,1 y 5000 g",
    min: 0.1,
    max: 5000,
  }),
};

/** Mismo tope que createFood (101 g, por el redondeo de las etiquetas). */
const MACROS_MESSAGE = "Proteína, carbohidratos y grasa suman más de 100 g";
const macrosFit = (v: { proteinG: number; carbsG: number; fatG: number }) => v.proteinG + v.carbsG + v.fatG <= 101;

const MACRO_KEYS = ["proteinG", "carbsG", "fatG"];
/**
 * La suma se chequea solo si los tres macros son números. Si uno no lo es, su propio error alcanza:
 * sin esto, "abc" llegaba como texto a la suma y agregaba un "suman más de 100 g" falso bajo la grasa.
 */
const macrosRefine = {
  message: MACROS_MESSAGE,
  path: ["fatG"],
  when: (payload: { issues: readonly { path?: readonly PropertyKey[] }[] }) =>
    !payload.issues.some((issue) => MACRO_KEYS.includes(String(issue.path?.[0]))),
};

const BARCODE_MESSAGE = "Ese código no es válido: revisá los números";
/** Código de barras normalizado (EAN-8 o EAN-13). Error si el largo o el dígito verificador no dan. */
const barcode = z
  .string({ error: BARCODE_MESSAGE })
  .max(20, BARCODE_MESSAGE)
  .transform((value) => normalizeBarcode(value))
  .pipe(z.string({ error: BARCODE_MESSAGE }));

export const resolveBarcodeSchema = z.object({ fecha, comida, codigo: barcode });

/** Desde el escáner: el código queda asociado al alimento, y fecha y comida dicen a qué gramos volver. */
const fromScanner = {
  codigo: z.preprocess(blankToUndefined, barcode.optional()),
  fecha: fecha.optional(),
  comida: comida.optional(),
};

export const createFoodSchema = z.object({ ...foodFields, ...fromScanner }).refine(macrosFit, macrosRefine);
export const updateFoodSchema = z.object({ id, ...foodFields }).refine(macrosFit, macrosRefine);

/**
 * Lo que acompaña a la foto de la etiqueta (plan 7): de dónde viene el alta, para volver. La foto va aparte, porque
 * formValues ignora los archivos. El tipo, el estado y el nombre del archivo los pone el servidor.
 */
export const labelPhotoSchema = z.object(fromScanner);

export const servingSchema = z.object({
  foodId: id,
  label: textField({ missing: "Poné un nombre a la porción", max: 40, tooLong: "El nombre de la porción puede tener hasta 40 letras" }),
  grams: decimalField({
    missing: "Faltan los gramos",
    notNumber: "Escribí los gramos con números",
    range: "La porción tiene que estar entre 0,1 y 5000 g",
    min: 0.1,
    max: 5000,
  }),
});
export const deleteServingSchema = z.object({ foodId: id, servingId: id });
export const aliasSchema = z.object({
  foodId: id,
  alias: textField({ missing: "Escribí el otro nombre", max: 60, tooLong: "El nombre puede tener hasta 60 letras" }),
});

export const changeEntryFoodSchema = z.object({ id, foodId: id, grams });

/** Caracteres de control que no sean salto de línea, retorno o tabulación. */
const hasControlChars = (value: string) =>
  [...value].some((ch) => /\p{Cc}/u.test(ch) && !"\n\r\t".includes(ch)) || /[‪-‮⁦-⁩]/u.test(value);

/**
 * Texto libre (spec 6.1): hasta 300 letras, con saltos de línea pero sin otros caracteres de control ni bidi.
 * Primero se juntan los espacios y después se valida: el textarea cuenta cada salto como 1 y el multipart lo manda como CRLF.
 */
export const parseTextSchema = z.object({
  fecha,
  comida,
  texto: z
    .string({ error: "Escribí qué comiste" })
    .transform((value) => value.replace(/\s+/g, " ").trim())
    .pipe(
      z
        .string()
        .min(1, "Escribí qué comiste")
        .max(300, "Hasta 300 letras")
        .refine((value) => !hasControlChars(value), "Tiene caracteres que no se pueden usar"),
    ),
});

/** "¿Qué como?" (plan 6): solo la fecha. La comida la pone el servidor según la hora. */
export const suggestRequestSchema = z.object({ fecha });

/** "Cargar" una opción: el job y el número de opción. Qué se carga sale del job, nunca del formulario. */
export const applySuggestionSchema = z.object({
  id,
  opcion: z.enum(["0", "1", "2"], { error: "Opción inválida" }).transform(Number),
});

/**
 * Un mensaje al asistente de metas (plan 8): como el texto libre, en una línea, hasta 300 letras y sin caracteres de
 * control ni bidi. Una opción rápida llega igual, como texto.
 */
export const goalsChatMessageSchema = z.object({
  texto: z
    .string({ error: "Escribí tu respuesta" })
    .transform((value) => value.replace(/\s+/g, " ").trim())
    .pipe(
      z
        .string()
        .min(1, "Escribí tu respuesta")
        .max(GOALS_CHAT_MAX_TEXT, `Hasta ${GOALS_CHAT_MAX_TEXT} letras`)
        .refine((value) => !hasControlChars(value), "Tiene caracteres que no se pueden usar"),
    ),
});

const SUBSCRIPTION_MESSAGE = "La suscripción de este equipo no es válida";

/** La suscripción de Web Push del navegador (ADR-0007). El endpoint, solo de un servicio de push conocido (SSRF). */
export const pushSubscriptionSchema = z.object({
  endpoint: z.string({ error: SUBSCRIPTION_MESSAGE }).refine(isAllowedPushEndpoint, "Ese servicio de avisos no está permitido"),
  p256dh: z.string({ error: SUBSCRIPTION_MESSAGE }).max(200, SUBSCRIPTION_MESSAGE).refine(isP256PublicKey, SUBSCRIPTION_MESSAGE),
  auth: z.string({ error: SUBSCRIPTION_MESSAGE }).max(200, SUBSCRIPTION_MESSAGE).refine(isAuthSecret, SUBSCRIPTION_MESSAGE),
});

/**
 * "Usar este gasto" (plan 11): solo las kcal que vio el usuario en la tarjeta. Las metas se recalculan en el servidor;
 * si dan otras kcal, el gasto cambió y no se guarda.
 */
export const measuredGoalsSchema = z.object({
  kcal: integerField({
    missing: "Faltan las calorías",
    notNumber: "Las calorías no son válidas",
    range: "Las calorías no son válidas",
    min: 1,
    max: 10000,
  }),
});

/** Un interruptor de Ajustes. Una casilla solo viaja si está marcada. */
export const reminderSchema = z.object({
  aviso: z.enum(REMINDER_KINDS, { error: "Aviso inválido" }),
  activo: z
    .literal("1")
    .optional()
    .transform((value) => value === "1"),
});
