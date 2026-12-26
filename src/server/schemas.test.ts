import { describe, expect, it } from "vitest";
import {
  addEntrySchema, addWaterSchema, aliasSchema, createFoodSchema, formValues, goalsSchema, idSchema, measurementSchema, profileSchema, saveMealSchema, searchQuerySchema,
  applySuggestionSchema, goalsChatMessageSchema, labelPhotoSchema, parseTextSchema, pushSubscriptionSchema, reminderSchema, resolveBarcodeSchema, weightSchema,
  measuredGoalsSchema,
} from "@/server/schemas";
import { invalidInput } from "@/server/errors";
import { PUSH_ENDPOINT, pushKeys } from "@/test/factories";
import { form } from "@/test/next-mocks";

function messages(result: { success: boolean; error?: { issues: { message: string }[] } }): string[] {
  return result.error?.issues.map((i) => i.message) ?? [];
}

describe("formValues", () => {
  it("pasa el FormData a un objeto de strings", () => {
    expect(formValues(form({ fecha: "2026-11-10", grams: "150" }))).toEqual({ fecha: "2026-11-10", grams: "150" });
  });
});

describe("addEntrySchema", () => {
  it("acepta gramos con coma y convierte los números", () => {
    const parsed = addEntrySchema.parse({ fecha: "2026-11-10", comida: "almuerzo", foodId: "12", grams: "150,5" });
    expect(parsed).toEqual({ fecha: "2026-11-10", comida: "almuerzo", foodId: 12, grams: 150.5 });
  });

  it("descarta campos que no pidió, como status o source", () => {
    const parsed = addEntrySchema.parse({
      fecha: "2026-11-10", comida: "cena", foodId: "1", grams: "10", status: "sin_revisar", source: "custom",
    });
    expect(parsed).toEqual({ fecha: "2026-11-10", comida: "cena", foodId: 1, grams: 10 });
  });

  it("explica en castellano qué está mal", () => {
    expect(messages(addEntrySchema.safeParse({ fecha: "2026-02-30", comida: "brunch", foodId: "x", grams: "0" }))).toEqual([
      "Fecha inválida", "Comida inválida", "Id inválido", "Los gramos tienen que ser mayores que cero",
    ]);
    expect(messages(addEntrySchema.safeParse({ fecha: "2026-11-10", comida: "cena", foodId: "1", grams: "mucho" }))).toEqual([
      "Escribí los gramos con números",
    ]);
    expect(messages(addEntrySchema.safeParse({ fecha: "2026-11-10", comida: "cena", foodId: "1", grams: "5001" }))).toEqual([
      "Una entrada no puede superar los 5000 g",
    ]);
    expect(messages(addEntrySchema.safeParse({ fecha: "2026-11-10", comida: "cena", foodId: "1" }))).toEqual([
      "Faltan los gramos",
    ]);
  });
});

describe("idSchema", () => {
  it("acepta solo enteros positivos", () => {
    expect(idSchema.parse({ id: "7" })).toEqual({ id: 7 });
    expect(idSchema.safeParse({ id: "0" }).success).toBe(false);
    expect(idSchema.safeParse({ id: "1 OR 1=1" }).success).toBe(false);
  });
});

describe("addWaterSchema", () => {
  it("pide mililitros enteros entre 1 y 5000", () => {
    expect(addWaterSchema.parse({ fecha: "2026-11-10", ml: "250" })).toEqual({ fecha: "2026-11-10", ml: 250 });
    expect(messages(addWaterSchema.safeParse({ fecha: "2026-11-10", ml: "12,5" }))).toEqual(["Escribí los mililitros con números enteros"]);
    expect(messages(addWaterSchema.safeParse({ fecha: "2026-11-10", ml: "0" }))).toEqual(["Entre 1 y 5000 ml"]);
  });
});

describe("saveMealSchema", () => {
  it("recorta el nombre y lo exige", () => {
    expect(saveMealSchema.parse({ fecha: "2026-11-10", comida: "desayuno", name: "  Desayuno de siempre " }).name).toBe(
      "Desayuno de siempre",
    );
    expect(messages(saveMealSchema.safeParse({ fecha: "2026-11-10", comida: "desayuno", name: "   " }))).toEqual([
      "Poné un nombre",
    ]);
  });
});

describe("profileSchema", () => {
  it("convierte altura y peso y valida los enums", () => {
    expect(
      profileSchema.parse({
        sex: "hombre", birthDate: "1990-05-20", heightCm: "178", activityLevel: "moderada", objective: "bajar_suave", weightKg: "82,5",
      }),
    ).toEqual({ sex: "hombre", birthDate: "1990-05-20", heightCm: 178, activityLevel: "moderada", objective: "bajar_suave", weightKg: 82.5 });
    expect(
      messages(profileSchema.safeParse({ sex: "x", birthDate: "", heightCm: "90", activityLevel: "x", objective: "x", weightKg: "500" })),
    ).toEqual([
      "Elegí el sexo", "Fecha de nacimiento inválida", "La altura tiene que estar entre 100 y 250 cm",
      "Elegí el nivel de actividad", "Elegí un objetivo", "El peso tiene que estar entre 20 y 400 kg",
    ]);
  });
});

describe("goalsSchema", () => {
  it("pide enteros dentro de los topes", () => {
    expect(goalsSchema.parse({ kcal: "2000", proteinG: "150", carbsG: "200", fatG: "60", waterMl: "2500" })).toEqual({
      kcal: 2000, proteinG: 150, carbsG: 200, fatG: 60, waterMl: 2500,
    });
    expect(messages(goalsSchema.safeParse({ kcal: "0", proteinG: "1,5", carbsG: "200", fatG: "60", waterMl: "20000" }))).toEqual([
      "Las calorías tienen que estar entre 1 y 10000", "Escribí la proteína con números enteros", "El agua tiene que estar entre 0 y 10000 ml",
    ]);
  });
});

describe("límites de entrada", () => {
  it("rechaza números decimales de más de 12 caracteres", () => {
    expect(messages(addEntrySchema.safeParse({ fecha: "2026-11-10", comida: "cena", foodId: "1", grams: "1".repeat(13) }))).toEqual([
      "Escribí los gramos con números",
    ]);
    expect(
      messages(profileSchema.safeParse({ sex: "hombre", birthDate: "1990-05-20", heightCm: "178", activityLevel: "moderada", objective: "bajar_suave", weightKg: "8".repeat(13) })),
    ).toEqual(["Escribí el peso con números"]);
  });

  it("rechaza caracteres de control en el nombre", () => {
    expect(messages(saveMealSchema.safeParse({ fecha: "2026-11-10", comida: "desayuno", name: "Ho\u0000la" }))).toEqual([
      "El nombre tiene caracteres que no se pueden usar",
    ]);
  });
});

describe("searchQuerySchema", () => {
  it("recorta y limita el largo", () => {
    expect(searchQuerySchema.parse("  arroz ")).toBe("arroz");
    expect(searchQuerySchema.safeParse("a".repeat(81)).success).toBe(false);
  });
});

describe("esquemas de cuerpo", () => {
  const PERFIL = { sex: "hombre", birthDate: "1990-05-20", heightCm: "178", activityLevel: "moderada", objective: "bajar_suave" };

  it("el peso del perfil es opcional: vacío o ausente queda undefined", () => {
    expect(profileSchema.parse({ ...PERFIL, weightKg: "" }).weightKg).toBeUndefined();
    expect(profileSchema.parse({ ...PERFIL, weightKg: "  " }).weightKg).toBeUndefined();
    expect(profileSchema.parse(PERFIL).weightKg).toBeUndefined();
    expect(profileSchema.parse({ ...PERFIL, weightKg: "82,5" }).weightKg).toBe(82.5);
  });

  it("peso y medidas aceptan coma decimal", () => {
    expect(weightSchema.parse({ fecha: "2026-11-10", kg: "72,5" })).toEqual({ fecha: "2026-11-10", kg: 72.5 });
    expect(measurementSchema.parse({ fecha: "2026-11-10", type: "cintura", value: "88,5" })).toEqual({
      fecha: "2026-11-10",
      type: "cintura",
      value: 88.5,
    });
  });

  it("explica qué está mal", () => {
    expect(messages(weightSchema.safeParse({ fecha: "2026-11-10", kg: "15" }))).toEqual(["El peso tiene que estar entre 20 y 400 kg"]);
    expect(messages(measurementSchema.safeParse({ fecha: "x", type: "brazo", value: "0" }))).toEqual([
      "Fecha inválida",
      "Elegí la medida",
      "La medida tiene que estar entre 0,1 y 300",
    ]);
  });
});

describe("esquemas de alimentos propios: la suma de los macros", () => {
  const LABEL = { name: "Yogur", kcal: "60", proteinG: "4", carbsG: "6", fatG: "2,5" };

  it("si un macro no es un número, solo se marca ese campo", () => {
    const result = createFoodSchema.safeParse({ ...LABEL, proteinG: "abc" });
    expect(result.success ? null : invalidInput(result.error)).toEqual({
      ok: false,
      error: "Escribí la proteína con números",
      fieldErrors: { proteinG: "Escribí la proteína con números" },
    });
  });

  it("si los tres son números y suman más de 100 g, se marca la grasa", () => {
    const result = createFoodSchema.safeParse({ ...LABEL, proteinG: "50", carbsG: "50", fatG: "20" });
    const message = "Proteína, carbohidratos y grasa suman más de 100 g";
    expect(result.success ? null : invalidInput(result.error)).toEqual({ ok: false, error: message, fieldErrors: { fatG: message } });
  });
});

describe("esquemas de alimentos propios", () => {
  it("descarta el origen y la verificación que mande el formulario", () => {
    const parsed = createFoodSchema.parse({
      name: " Yogur ", brand: "", kcal: "60", proteinG: "4", carbsG: "6", fatG: "2,5", defaultServingG: "",
      source: "argenfoods", verified: "false", kcalComputed: "true",
    });
    expect(parsed).toEqual({ name: "Yogur", brand: null, kcal: 60, proteinG: 4, carbsG: 6, fatG: 2.5, defaultServingG: null });
  });

  it("rechaza caracteres de control en los textos", () => {
    expect(messages(aliasSchema.safeParse({ foodId: "1", alias: "pos\u0007tre" }))).toEqual(["Tiene caracteres que no se pueden usar"]);
  });
});

describe("código de barras", () => {
  it("normaliza y valida el código", () => {
    expect(resolveBarcodeSchema.parse({ fecha: "2026-11-12", comida: "cena", codigo: " 036000291452 " })).toEqual({
      fecha: "2026-11-12",
      comida: "cena",
      codigo: "0036000291452",
    });
    expect(messages(resolveBarcodeSchema.safeParse({ fecha: "2026-11-12", comida: "cena", codigo: "7791234567890" }))).toEqual([
      "Ese código no es válido: revisá los números",
    ]);
  });

  it("en el alta, el código, la fecha y la comida son opcionales", () => {
    const label = { name: "Alfajor", kcal: "450", proteinG: "5", carbsG: "60", fatG: "20" };
    expect(createFoodSchema.parse(label).codigo).toBeUndefined();
    expect(createFoodSchema.parse({ ...label, codigo: "", fecha: "2026-11-12", comida: "cena" })).toMatchObject({
      fecha: "2026-11-12",
      comida: "cena",
    });
    expect(createFoodSchema.parse({ ...label, codigo: "7790000000003" }).codigo).toBe("7790000000003");
  });
});

describe("foto de la etiqueta", () => {
  it("de dónde viene es opcional, con el código normalizado; nada más pasa", () => {
    expect(labelPhotoSchema.parse({})).toEqual({});
    expect(
      labelPhotoSchema.parse({ codigo: "779-0000000010", fecha: "2026-11-12", comida: "merienda", kind: "parse_text", status: "done", id: "9" }),
    ).toEqual({ codigo: "7790000000010", fecha: "2026-11-12", comida: "merienda" });
    expect(messages(labelPhotoSchema.safeParse({ codigo: "123" }))).toEqual(["Ese código no es válido: revisá los números"]);
  });
});

describe("texto libre", () => {
  it("acepta saltos de línea, los junta en espacios y rechaza caracteres de control", () => {
    expect(parseTextSchema.parse({ fecha: "2026-11-12", comida: "cena", texto: " 2 empanadas\ny una coca " }).texto).toBe("2 empanadas y una coca");
    expect(messages(parseTextSchema.safeParse({ fecha: "2026-11-12", comida: "cena", texto: "pan\u0007" }))).toEqual(["Tiene caracteres que no se pueden usar"]);
    expect(messages(parseTextSchema.safeParse({ fecha: "2026-11-12", comida: "cena", texto: "  " }))).toEqual(["Escribí qué comiste"]);
  });

  it("6 renglones de 49 letras unidos por CRLF pasan: se cuentan ya con los espacios juntados", () => {
    const texto = Array.from({ length: 6 }, () => "a".repeat(49)).join("\r\n");
    expect(texto.length).toBe(304);
    expect(parseTextSchema.parse({ fecha: "2026-11-12", comida: "cena", texto }).texto).toHaveLength(299);
  });

  it("rechaza los caracteres bidi", () => {
    expect(messages(parseTextSchema.safeParse({ fecha: "2026-11-12", comida: "cena", texto: "pan‮fdp" }))).toEqual(["Tiene caracteres que no se pueden usar"]);
  });
});

describe("plan 6", () => {
  it("la suscripción: endpoint de un servicio de push conocido y claves P-256 de verdad", () => {
    const keys = pushKeys();
    expect(pushSubscriptionSchema.safeParse({ endpoint: PUSH_ENDPOINT, ...keys }).success).toBe(true);
    expect(messages(pushSubscriptionSchema.safeParse({ endpoint: "https://169.254.169.254/latest", ...keys }))).toEqual([
      "Ese servicio de avisos no está permitido",
    ]);
    expect(messages(pushSubscriptionSchema.safeParse({ endpoint: PUSH_ENDPOINT, p256dh: "abc", auth: keys.auth }))).toEqual([
      "La suscripción de este equipo no es válida",
    ]);
  });

  it("la suscripción: un auth de 300 caracteres se rechaza", () => {
    const keys = pushKeys();
    const result = pushSubscriptionSchema.safeParse({ endpoint: PUSH_ENDPOINT, p256dh: keys.p256dh, auth: "A".repeat(300) });
    expect(result.success).toBe(false);
    // zod sigue con el refine después del max: el mismo mensaje puede venir dos veces.
    expect(new Set(messages(result))).toEqual(new Set(["La suscripción de este equipo no es válida"]));
  });

  it("un interruptor: aviso conocido y la casilla, que solo viaja marcada", () => {
    expect(reminderSchema.parse({ aviso: "peso", activo: "1" })).toEqual({ aviso: "peso", activo: true });
    expect(reminderSchema.parse({ aviso: "peso" })).toEqual({ aviso: "peso", activo: false });
    expect(messages(reminderSchema.safeParse({ aviso: "siesta" }))).toEqual(["Aviso inválido"]);
  });

  it("Cargar una sugerencia: el job y una opción de 0 a 2", () => {
    expect(applySuggestionSchema.parse({ id: "4", opcion: "2" })).toEqual({ id: 4, opcion: 2 });
    expect(messages(applySuggestionSchema.safeParse({ id: "4", opcion: "3" }))).toEqual(["Opción inválida"]);
  });
});

describe("asistente de metas (plan 8)", () => {
  it("el mensaje: en una línea, hasta 300 letras, sin control ni bidi; nada más pasa", () => {
    expect(goalsChatMessageSchema.parse({ texto: " Me cuesta\r\nla cena ", id: "9", status: "done" })).toEqual({ texto: "Me cuesta la cena" });
    expect(messages(goalsChatMessageSchema.safeParse({ texto: "  " }))).toEqual(["Escribí tu respuesta"]);
    expect(messages(goalsChatMessageSchema.safeParse({}))).toEqual(["Escribí tu respuesta"]);
    expect(messages(goalsChatMessageSchema.safeParse({ texto: "a".repeat(301) }))).toEqual(["Hasta 300 letras"]);
    expect(messages(goalsChatMessageSchema.safeParse({ texto: "hola\u0007" }))).toEqual(["Tiene caracteres que no se pueden usar"]);
    expect(messages(goalsChatMessageSchema.safeParse({ texto: "hola‮" }))).toEqual(["Tiene caracteres que no se pueden usar"]);
  });
});

describe("Usar este gasto (plan 11)", () => {
  it("solo las kcal que vio el usuario, enteras; nada más pasa", () => {
    expect(measuredGoalsSchema.parse({ kcal: "2160", proteinG: "999", objective: "subir" })).toEqual({ kcal: 2160 });
    expect(messages(measuredGoalsSchema.safeParse({}))).toEqual(["Faltan las calorías"]);
    expect(messages(measuredGoalsSchema.safeParse({ kcal: "2160.5" }))).toEqual(["Las calorías no son válidas"]);
    expect(messages(measuredGoalsSchema.safeParse({ kcal: "0" }))).toEqual(["Las calorías no son válidas"]);
  });
});

