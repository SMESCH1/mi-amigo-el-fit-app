import { describe, expect, it } from "vitest";
import { bodyNumbers } from "@/nutrition/body";
import { carbsFor, checkProposal, proposalLimits, type ProposalInput } from "@/nutrition/proposal";

/** Basal 1780 y gasto 2759 (body.test.ts). */
const NUMBERS = bodyNumbers({
  sex: "hombre", birthDate: "1996-11-10", heightCm: 180, activityLevel: "moderada", objective: "bajar_suave", weightKg: 80, today: "2026-11-13",
});
/** Bajo peso: 50 kg con 170 cm (IMC 17,3). */
const LOW = bodyNumbers({
  sex: "mujer", birthDate: "1996-11-10", heightCm: 170, activityLevel: "moderada", objective: "mantener", weightKg: 50, today: "2026-11-13",
});
const OK: ProposalInput = { objective: "bajar_suave", kcal: 2400, proteinG: 150, fatG: 70, waterMl: 2800 };
const problem = (p: Partial<ProposalInput>, n = NUMBERS) => {
  const result = checkProposal({ ...OK, ...p }, n);
  return "problem" in result ? result.problem : null;
};

/** Hombre de `age` años (cumple el 1 de enero) el 2026-11-13. */
const man = (age: number, o: { heightCm: number; weightKg: number; activityLevel: "sedentaria" | "ligera" | "muy_alta" }) =>
  bodyNumbers({ sex: "hombre", birthDate: `${2026 - age}-01-01`, objective: "mantener", today: "2026-11-13", ...o });

describe("proposalLimits", () => {
  it("kcal entre el basal (o el gasto − 25 %) y el gasto + 15 %, y por objetivo; proteína, grasa y agua por kg; carbohidratos", () => {
    expect(proposalLimits(NUMBERS)).toEqual({
      kcal: { min: 2069, max: 3173 },
      kcalByObjective: {
        bajar: { min: 2069, max: 2758 },
        bajar_suave: { min: 2345, max: 2758 },
        mantener: { min: 2483, max: 3035 },
        subir: { min: 2760, max: 3173 },
      },
      proteinG: { min: 64, max: 200 },
      fatMinG: 48,
      carbsG: { min: 130, max: 1000 },
      waterMl: { min: 2000, max: 4000 },
      lowBmi: false,
    });
  });

  it("el agua no pasa de 5 l, con cualquier peso", () => {
    expect(proposalLimits(man(30, { heightCm: 200, weightKg: 150, activityLevel: "ligera" })).waterMl).toEqual({ min: 3750, max: 5000 });
    expect(proposalLimits(man(30, { heightCm: 200, weightKg: 250, activityLevel: "ligera" })).waterMl).toEqual({ min: 5000, max: 5000 });
  });

  it("el basal manda cuando el 25 % de déficit quedaría debajo (actividad sedentaria)", () => {
    const sedentary = bodyNumbers({
      sex: "hombre", birthDate: "1996-11-10", heightCm: 180, activityLevel: "sedentaria", objective: "bajar", weightKg: 80, today: "2026-11-13",
    });
    expect(proposalLimits(sedentary).kcal.min).toBe(1780);
  });

  it("con IMC menor a 18,5, sin déficit: el mínimo es el gasto y los objetivos de bajar no van", () => {
    expect(proposalLimits(LOW)).toMatchObject({
      lowBmi: true,
      kcal: { min: LOW.tdee },
      kcalByObjective: { bajar: null, bajar_suave: null, mantener: { min: LOW.tdee } },
    });
  });
});

describe("checkProposal", () => {
  it("una propuesta sana pasa, con los carbohidratos y el ritmo calculados por el código", () => {
    expect(checkProposal(OK, NUMBERS)).toEqual({ goals: { ...OK, carbsG: 293, weeklyChangeKg: -0.3 } });
    expect(carbsFor(2400, 150, 70)).toBe(293);
  });

  it("la calculadora de la app pasa sus propios controles", () => {
    for (const objective of ["bajar", "bajar_suave", "mantener", "subir"] as const) {
      const c = NUMBERS.byObjective[objective];
      expect(problem({ objective, kcal: c.kcal, proteinG: c.proteinG, fatG: c.fatG, waterMl: c.waterMl }), objective).toBeNull();
    }
  });

  it("kcal fuera de rango: debajo del déficit máximo o del basal, o arriba del superávit máximo", () => {
    expect(problem({ kcal: 2000 })).toBe("las kcal (2000) tienen que estar entre 2069 y 3173");
    expect(problem({ objective: "subir", kcal: 3300 })).toBe("las kcal (3300) tienen que estar entre 2069 y 3173");
  });

  it("el objetivo tiene que ser coherente con las kcal", () => {
    expect(problem({ objective: "bajar", kcal: 2800 })).toBe("para bajar, las kcal (2800) tienen que estar entre 2069 y 2758");
    expect(problem({ objective: "subir", kcal: 2700 })).toBe("para subir, las kcal (2700) tienen que estar entre 2760 y 3173");
    expect(problem({ objective: "mantener", kcal: 2400 })).toBe("para mantener, las kcal (2400) tienen que estar entre 2483 y 3035");
    expect(problem({ objective: "mantener", kcal: 2600 })).toBeNull();
  });

  it("bajar suave no pasa del 15 % de déficit (la calculadora usa 10 %); bajar llega al 25 % (la calculadora usa 20 %)", () => {
    // Gasto − 25 %: 2069 kcal, con la proteína y la grasa de la calculadora.
    const deep = { kcal: 2069, proteinG: 144, fatG: 57 };
    expect(problem({ ...deep, objective: "bajar_suave" })).toBe("para bajar_suave, las kcal (2069) tienen que estar entre 2345 y 2758");
    expect(problem({ ...deep, objective: "bajar" })).toBeNull();
    expect(problem({ ...deep, objective: "bajar_suave", kcal: 2345 })).toBeNull();
  });

  it("subir no pasa del 15 % de superávit (la calculadora usa 10 %)", () => {
    expect(problem({ objective: "subir", kcal: 3174 })).toBe("las kcal (3174) tienen que estar entre 2069 y 3173");
    expect(problem({ objective: "subir", kcal: 3173 })).toBeNull();
  });

  it("proteína, grasa y agua dentro de sus rangos", () => {
    expect(problem({ proteinG: 60 })).toBe("la proteína (60 g) tiene que estar entre 64 y 200 g");
    expect(problem({ fatG: 40 })).toBe("la grasa (40 g) tiene que ser de al menos 48 g");
    expect(problem({ fatG: 110 })).toBe("la grasa (110 g) pasa el 40 % de las kcal");
    expect(problem({ waterMl: 1500 })).toBe("el agua (1500 ml) tiene que estar entre 2000 y 4000 ml");
  });

  it("la proteína no pasa del 35 % de las kcal, aunque entre en los g por kg", () => {
    // 2700 kcal: el 35 % son 945 kcal, 236 g. Con 100 kg, el tope por kg es 250 g.
    const heavier = bodyNumbers({
      sex: "hombre", birthDate: "1996-11-10", heightCm: 180, activityLevel: "moderada", objective: "bajar_suave", weightKg: 100, today: "2026-11-13",
    });
    const base = { objective: "bajar" as const, kcal: 2700, fatG: 70, waterMl: 3500 };
    expect(problem({ ...base, proteinG: 237 }, heavier)).toBe("la proteína (237 g) pasa el 35 % de las kcal");
    expect(problem({ ...base, proteinG: 236 }, heavier)).toBeNull();
  });

  it("revisión del plan 8 (H5): 178 cm, 82,5 kg y actividad ligera, con 1817 kcal y 206 g de proteína (45 %), no pasa", () => {
    const n = man(40, { heightCm: 178, weightKg: 82.5, activityLevel: "ligera" });
    const p: ProposalInput = { objective: "bajar", kcal: 1817, proteinG: 206, fatG: 80, waterMl: 2888 };
    expect(carbsFor(p.kcal, p.proteinG, p.fatG)).toBe(68);
    expect(problem(p, n)).toBe("la proteína (206 g) pasa el 35 % de las kcal");
  });

  it("revisión del plan 8 (H5): 120 kg y actividad sedentaria, con 16 g de carbohidratos, no pasa", () => {
    const n = man(46, { heightCm: 180, weightKg: 120, activityLevel: "sedentaria" });
    const p: ProposalInput = { objective: "bajar", kcal: 2100, proteinG: 300, fatG: 93, waterMl: 4200 };
    expect(carbsFor(p.kcal, p.proteinG, p.fatG)).toBe(16);
    expect(problem(p, n)).toBe("la proteína (300 g) pasa el 35 % de las kcal");
  });

  it("con la proteína y la grasa en sus topes, los carbohidratos que quedan no bajan de 130 g", () => {
    // 80 kg sedentario: basal 1780, que es el mínimo de kcal. 155 g de proteína (35 %) y 79 g de grasa (40 %) dejan 112 g.
    const n = man(30, { heightCm: 180, weightKg: 80, activityLevel: "sedentaria" });
    const p: ProposalInput = { objective: "bajar", kcal: 1780, proteinG: 155, fatG: 79, waterMl: 2800 };
    expect(problem(p, n)).toBe("los carbohidratos que quedan (112 g) no llegan a 130 g: bajá la proteína o la grasa, o subí las kcal");
    expect(problem({ ...p, proteinG: 120, fatG: 70 }, n)).toBeNull();
  });

  it("revisión del plan 8 (H9): los carbohidratos no pasan los 1000 g, el tope de las metas guardadas", () => {
    // 200 cm, 150 kg y actividad muy alta: el máximo de kcal con la proteína y la grasa mínimas deja 1112 g.
    const n = man(26, { heightCm: 200, weightKg: 150, activityLevel: "muy_alta" });
    const p: ProposalInput = { objective: "subir", kcal: 5736, proteinG: 120, fatG: 90, waterMl: 4000 };
    expect(proposalLimits(n).kcal.max).toBe(5736);
    expect(problem(p, n)).toBe("los carbohidratos que quedan (1112 g) pasan los 1000 g: subí la proteína o la grasa, o bajá las kcal");
  });

  it("revisión del plan 8 (H5): con 150 kg, el agua no llega a 7,5 l", () => {
    const n = man(30, { heightCm: 200, weightKg: 150, activityLevel: "ligera" });
    const p: ProposalInput = { objective: "mantener", kcal: n.tdee, proteinG: 180, fatG: 90, waterMl: 7500 };
    expect(problem(p, n)).toBe("el agua (7500 ml) tiene que estar entre 3750 y 5000 ml");
    expect(problem({ ...p, waterMl: 5000 }, n)).toBeNull();
  });

  it("con IMC menor a 18,5 no se propone bajar ni un déficit", () => {
    const c = LOW.byObjective.mantener;
    const base = { proteinG: c.proteinG, fatG: c.fatG, waterMl: c.waterMl };
    expect(problem({ ...base, objective: "bajar_suave", kcal: LOW.tdee - 200 }, LOW)).toBe(
      "con un IMC menor a 18,5 no se proponen metas para bajar de peso",
    );
    expect(problem({ ...base, objective: "mantener", kcal: LOW.tdee - 50 }, LOW)).toMatch(/^las kcal \(\d+\) tienen que estar entre/);
    expect(problem({ ...base, objective: "mantener", kcal: LOW.tdee }, LOW)).toBeNull();
  });
});
