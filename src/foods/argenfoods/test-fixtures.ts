/** Planillas sintéticas con la forma de las de ARGENFOODS. Solo para tests. */

const TITLE_ROWS: unknown[][] = [[], [], [null, "LECHE Y DERIVADOS"], [null, null, null, "Por 100 gramos de porción comestible"]];

export const LECHE_HEADER: unknown[] = [
  " Nº", "Alimento", "Género - especie - variedad", null, "Energía        (kj)", "Energía        (Kcal)",
  " Agua         (g)", "Proteínas      (g)", "Grasa Total     (g)", "Carbohidratos totales   (g)",
  "Fibra dietética    (g)", "Sodio     (mg)",
];

export const LECHE_CODES: unknown[] = [
  null, null, null, null, "<ENERC>", "<ENERC> ", "<WATER>", "<PROTCNT>", "<FAT>", "<CHOCDF >", "<FIBTG>", "<NA>",
];

export function lecheSheet(...data: unknown[][]): unknown[][] {
  return [...TITLE_ROWS, LECHE_HEADER, LECHE_CODES, [null, "Leches"], ...data];
}

/** Columnas: N°, nombre, especie, -, kJ, kcal, agua, P, G, CHOCDF, fibra, sodio. */
export const LECHE_ROWS: unknown[][] = lecheSheet(
  [101, "Leche fluida entera", "", null, 272, 65, 88, 3, 3, "...", null, 50], // carbohidratos deducidos: 6.5
  [102, "Pan integral", "", null, 1046, 250, 35, 9, 3, 50, 7, 400], // carbohidratos = 50 - 7 de fibra
  [103, "Carne con solo grasa", "", null, null, null, null, null, 2.5, null, null, null], // se descarta
  [104, "Leche sin kcal", "", null, null, null, 88, 3, 3, 5, null, null], // kcal calculadas: 59
  [105, "Aceite de girasol", "", null, 3766, 900, null, null, 100, null, null, null], // P y C faltan: van en 0
  [106, "Avena", "Avena sativa", null, 1600, 381, 10, 13, 7, "...", 10, 2], // carbohidratos deducidos: 66.5
  [107, "Dato inconsistente", "", null, 300, 70, 70, 20, "...", 0, null, null], // grasa deducida negativa: 0
);

export const CEREALES_ROWS: unknown[][] = [
  ...TITLE_ROWS,
  [" Nº", "Alimento", "Género - especie - variedad", null, "Energía (kj)", "Energía (Kcal)", "Agua (g)",
    "Proteínas (g)", "Grasa Total (g)", "Carbohidratos totales (g)", "Carbohidratos disponibles (g)",
    "Fibra dietética (g)", "Sodio (mg)"],
  [null, null, null, null, "<ENERC>", "<ENERC>", "<WATER >", "<PROTCNT>", "<FAT>", "<CHOCDF>", "<CHOAVLDF>",
    "<FIBTG>", "<NA>"],
  [1, "Cereal de prueba, crudo", "", null, 1400, 335, 12, 7, 0.5, 78, 76, 2, 5],
];

export const GRASAS_ROWS: unknown[][] = [
  ...TITLE_ROWS,
  [" Nº", "Alimento", "Género - especie - variedad", null, "Energía (kj)", "Energía (Kcal)", "Agua (g)", "Grasa Total (g)"],
  [null, null, null, null, "<ENERC> ", "<ENERC> ", "<WATER>", "<FAT>"],
  [148, "Aceite de prueba", "", null, 3700, 900, "...", 100],
  [149, "Aceite sin dato de grasa", "", null, 3700, 900, "...", "..."],
];
