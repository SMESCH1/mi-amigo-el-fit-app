import { nameKey, USDA_ATTRIBUTION, USDA_SOURCE, type UsdaCandidate, type UsdaCuratedFile, type UsdaDecision, type UsdaFood } from "./data";

export type Discarded = { fdcId: number; en: string; reason: string };

export type BuildResult = {
  file: UsdaCuratedFile;
  discarded: Discarded[];
  /** Lo que impide armar el archivo: candidatos sin decidir, decisiones repetidas o de más, nombres repetidos. */
  problems: string[];
};

/**
 * Junta los candidatos con las decisiones de las tandas (plan 10). Cada candidato necesita exactamente una: un nombre
 * o un descarte. Los valores salen siempre del candidato (el CSV), nunca de la tanda.
 */
export function buildCurated(candidates: readonly UsdaCandidate[], decisions: readonly UsdaDecision[]): BuildResult {
  const problems: string[] = [];
  const byId = new Map(candidates.map((c) => [c.fdcId, c]));
  const decided = new Map<number, UsdaDecision>();
  for (const decision of decisions) {
    if (!byId.has(decision.fdcId)) problems.push(`La decisión ${decision.fdcId} no es de ningún candidato`);
    else if (decided.has(decision.fdcId)) problems.push(`El candidato ${decision.fdcId} tiene dos decisiones`);
    else decided.set(decision.fdcId, decision);
  }
  const missing = candidates.filter((c) => !decided.has(c.fdcId));
  if (missing.length > 0) {
    problems.push(`Faltan decidir ${missing.length} candidatos (el primero, ${missing[0].fdcId}: ${missing[0].en})`);
  }

  const foods: UsdaFood[] = [];
  const discarded: Discarded[] = [];
  const names = new Map<string, number>();
  for (const candidate of candidates) {
    const decision = decided.get(candidate.fdcId);
    if (!decision) continue;
    if ("descartar" in decision) {
      discarded.push({ fdcId: candidate.fdcId, en: candidate.en, reason: decision.descartar });
      continue;
    }
    const key = nameKey(decision.nombre);
    const other = names.get(key);
    if (other !== undefined) problems.push(`"${decision.nombre}" está en ${other} y en ${candidate.fdcId}`);
    names.set(key, candidate.fdcId);
    const { fdcId, en, kcal, proteinG, carbsG, fatG, fiberG, sodiumMg } = candidate;
    foods.push({ fdcId, nombre: decision.nombre.trim(), en, kcal, proteinG, carbsG, fatG, fiberG, sodiumMg });
  }

  return {
    file: {
      fuente: USDA_SOURCE.name,
      version: USDA_SOURCE.release,
      archivo: USDA_SOURCE.file,
      licencia: USDA_SOURCE.license,
      atribucion: USDA_ATTRIBUTION,
      alimentos: foods,
    },
    discarded,
    problems,
  };
}

/** El JSON con un alimento por línea: así un cambio de nombre es una línea en el diff. */
export function formatCuratedFile(file: UsdaCuratedFile): string {
  const { alimentos, ...header } = file;
  const head = Object.entries(header).map(([key, value]) => ` ${JSON.stringify(key)}: ${JSON.stringify(value)},`);
  return ["{", ...head, ' "alimentos": [', alimentos.map((f) => `  ${JSON.stringify(f)}`).join(",\n"), " ]", "}", ""].join("\n");
}

/**
 * Una muestra para revisar la traducción: repartida por categoría según cuántos tiene cada una (al menos uno), con
 * los elegidos a intervalos parejos. Determinista: con los mismos datos da la misma muestra.
 */
export function reviewSample(foods: readonly UsdaFood[], categoryOf: ReadonlyMap<number, string>, size = 60): UsdaFood[] {
  const byCategory = new Map<string, UsdaFood[]>();
  for (const food of [...foods].sort((a, b) => a.fdcId - b.fdcId)) {
    const category = categoryOf.get(food.fdcId) ?? "?";
    byCategory.set(category, [...(byCategory.get(category) ?? []), food]);
  }
  const sample: UsdaFood[] = [];
  for (const [, list] of [...byCategory].sort((a, b) => b[1].length - a[1].length)) {
    const take = Math.min(list.length, Math.max(1, Math.round((size * list.length) / foods.length)));
    for (let i = 0; i < take; i++) sample.push(list[Math.floor(((i + 0.5) * list.length) / take)]);
  }
  return sample;
}

const cell = (value: string | number) => String(value).replace(/\|/g, "\\|");

/** La muestra en markdown, para `docs/datos/usda-muestra.md`. */
export function reviewMarkdown(
  file: UsdaCuratedFile,
  sample: readonly UsdaFood[],
  discarded: readonly Discarded[],
  categoryOf: ReadonlyMap<number, string>,
  date: string,
): string {
  const reasons = new Map<string, number>();
  for (const d of discarded) reasons.set(d.reason, (reasons.get(d.reason) ?? 0) + 1);
  const reasonText = [...reasons]
    .sort((a, b) => b[1] - a[1])
    .map(([reason, n]) => `${reason}: ${n}`)
    .join(", ");
  return [
    "# USDA: muestra de la traducción",
    "",
    `> Generado por \`scripts/usda-build.ts\` el ${date}, desde \`data-src/usda/usda-curado.json\`. No se edita a mano: se corrige el JSON y se vuelve a generar.`,
    "",
    `**Fuente:** ${file.fuente} (${file.version}), ${file.licencia}. ${file.atribucion}`,
    "",
    `**Para que el usuario mire antes de importar en el servidor**: ${sample.length} de los ${file.alimentos.length} alimentos, repartidos por categoría. Conviene mirar:`,
    "",
    "- si el nombre es como lo buscarías acá;",
    "- si el corte, la cocción y el estado (crudo, hervido, en lata) coinciden con el inglés;",
    "- si hay algo que no comerías nunca y sobra.",
    "",
    `**Descartados al traducir:** ${discarded.length}${reasonText ? ` (${reasonText})` : ""}.`,
    "",
    "| fdcId | Categoría (USDA) | Inglés (USDA) | Nombre | kcal | Prot. | Carb. | Grasa |",
    "|---|---|---|---|---|---|---|---|",
    ...sample.map((f) =>
      `| ${f.fdcId} | ${cell(categoryOf.get(f.fdcId) ?? "?")} | ${cell(f.en)} | ${cell(f.nombre)} | ${f.kcal} | ${f.proteinG} | ${f.carbsG} | ${f.fatG} |`,
    ),
    "",
  ].join("\n");
}
