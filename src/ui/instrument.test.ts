import { describe, expect, it } from "vitest";
import { dayScale, instrumentReading, instrumentScale, waterGlasses } from "@/ui/instrument";

describe("instrumentScale", () => {
  it("pone la meta en 1/1,2 de la pista y mide hasta ahí", () => {
    expect(instrumentScale(62, 144)).toEqual({ fillPct: 35.9, overPct: 0, markPct: 83.3, overAmount: 0 });
  });

  it("dibuja el tramo pasado desde la marca de la meta", () => {
    expect(instrumentScale(65, 61)).toEqual({ fillPct: 83.3, overPct: 5.5, markPct: 83.3, overAmount: 4 });
  });

  it("topa el exceso al final de la pista", () => {
    expect(instrumentScale(300, 100)).toEqual({ fillPct: 83.3, overPct: 16.7, markPct: 83.3, overAmount: 200 });
  });

  it("no cuenta como exceso lo que se va al redondear", () => {
    expect(instrumentScale(61.4, 61)).toEqual({ fillPct: 83.3, overPct: 0, markPct: 83.3, overAmount: 0 });
  });

  it("con meta 0, todo lo consumido es exceso", () => {
    expect(instrumentScale(0, 0)).toEqual({ fillPct: 0, overPct: 0, markPct: 0, overAmount: 0 });
    expect(instrumentScale(12, 0)).toEqual({ fillPct: 0, overPct: 100, markPct: 0, overAmount: 12 });
  });

  it("ignora valores negativos", () => {
    expect(instrumentScale(-5, 100)).toEqual({ fillPct: 0, overPct: 0, markPct: 83.3, overAmount: 0 });
  });
});

describe("instrumentReading", () => {
  it("lee lo consumido contra la meta", () => {
    expect(instrumentReading(62.4, 144, "g")).toEqual({ text: "62 de 144 g", overText: null });
    expect(instrumentReading(1250, 2800, "ml")).toEqual({ text: "1.250 de 2.800 ml", overText: null });
  });

  it("si se pasó, dice por cuánto", () => {
    expect(instrumentReading(65, 61, "g")).toEqual({ text: "65 de 61 g", overText: "4 g de más" });
  });
});

describe("guardas contra valores raros", () => {
  it("trata NaN e Infinity como 0", () => {
    expect(instrumentScale(NaN, 100)).toEqual({ fillPct: 0, overPct: 0, markPct: 83.3, overAmount: 0 });
    expect(instrumentScale(10, Infinity)).toEqual({ fillPct: 0, overPct: 100, markPct: 0, overAmount: 10 });
    expect(instrumentReading(NaN, 100, "g")).toEqual({ text: "0 de 100 g", overText: null });
    expect(instrumentReading(10, Infinity, "g")).toEqual({ text: "10 de 0 g", overText: "10 g de más" });
  });

  it("un valor negativo se lee como 0", () => {
    expect(instrumentReading(-5, 100, "g")).toEqual({ text: "0 de 100 g", overText: null });
  });
});

describe("dayScale", () => {
  it("arma la escala de la maqueta: hasta 2.500, meta en 88,3 % y medición en 30,8 %", () => {
    expect(dayScale(771, 2207)).toEqual({
      maxKcal: 2500,
      goalPct: 88.3,
      consumedPct: 30.8,
      fillPct: 30.8,
      overPct: 0,
      // El 2.000 (80 %) se saltea: su rótulo pisaría el de la meta.
      ticks: [
        { kcal: 0, pct: 0 },
        { kcal: 1000, pct: 40 },
      ],
      readingAlign: "center",
      goalAlign: "center",
    });
  });

  it("si te pasaste, el tramo de más va de la meta hasta lo comido", () => {
    const s = dayScale(2600, 2207);
    expect(s.maxKcal).toBe(3000);
    expect(s.goalPct).toBe(73.6);
    expect(s.consumedPct).toBe(86.7);
    expect(s.fillPct).toBe(73.6);
    expect(s.overPct).toBe(13.1);
    // 2.000 (66,7 %) choca con la meta y 3.000 (100 %) se saldría del borde.
    expect(s.ticks.map((t) => t.kcal)).toEqual([0, 1000]);
  });

  it("con metas chicas marca cada 500 kcal", () => {
    expect(dayScale(300, 1300).ticks.map((t) => t.kcal)).toEqual([0, 500, 1000]);
  });

  it("saltea la marca cuyo rótulo tocaría el de la meta en el iPhone", () => {
    // Meta 1.200 en 80 %: "meta 1.200" va de 70 % a 90 %, y "1.000" (66,7 %) llega a 71,7 %.
    expect(dayScale(300, 1200).ticks.map((t) => t.kcal)).toEqual([0, 500]);
  });

  it("el rótulo de la meta va centrado y saltea la marca que lo pisaría", () => {
    // Meta 3.610 en 90,3 % de 4.000: "meta 3.610" va de 80,3 % a 100,3 %, y "3.000" (75 %) quedaría pegado.
    const s = dayScale(0, 3610);
    expect(s.goalAlign).toBe("center");
    expect(s.ticks.map((t) => t.kcal)).toEqual([0, 1000, 2000]);
    // Meta 5.000 en 90,9 % de 5.500: "4.000" (72,7 %) entra; el 5.000 es la meta.
    expect(dayScale(0, 5000).ticks.map((t) => t.kcal)).toEqual([0, 1000, 2000, 3000, 4000]);
  });

  it("si comiste muchísimo más que la meta, las marcas se espacian para que no se pisen", () => {
    // 5.000 g de aceite por un error de tipeo: unas 44.000 kcal.
    const s = dayScale(45000, 2000);
    expect(s.maxKcal).toBe(47500);
    expect(s.ticks.length).toBeLessThanOrEqual(8);
    // La meta queda en 4,2 %: su rótulo se extiende hacia la derecha y saltea el 0 y el 8.000 (16,8 %).
    expect(s.goalAlign).toBe("start");
    expect(s.ticks.map((t) => t.kcal)).toEqual([16000, 24000, 32000, 40000]);
  });

  it("la lectura no se sale de la escala en los extremos", () => {
    expect(dayScale(0, 2000).readingAlign).toBe("start");
    expect(dayScale(2380, 2000).readingAlign).toBe("end");
  });

  it("trata NaN y negativos como 0", () => {
    expect(dayScale(NaN, 2000).consumedPct).toBe(0);
    expect(dayScale(-50, 2000).fillPct).toBe(0);
  });
});

describe("waterGlasses", () => {
  it("un vaso cada 250 ml hasta la meta", () => {
    expect(waterGlasses(1250, 2750)).toEqual({ mlPerGlass: 250, count: 11, filled: 5 });
  });

  it("al llegar a la meta se llenan todos, aunque no sea múltiplo del vaso", () => {
    expect(waterGlasses(2600, 2600)).toEqual({ mlPerGlass: 250, count: 11, filled: 11 });
    // Antes de la meta, el último vaso queda vacío aunque los 250 ml entren.
    expect(waterGlasses(2550, 2600)).toEqual({ mlPerGlass: 250, count: 11, filled: 10 });
  });

  it("pasarse no agrega vasos", () => {
    expect(waterGlasses(3000, 2500)).toEqual({ mlPerGlass: 250, count: 10, filled: 10 });
  });

  it("con metas grandes los vasos son de 500 ml, para que entren", () => {
    expect(waterGlasses(1000, 5000)).toEqual({ mlPerGlass: 500, count: 10, filled: 2 });
  });

  it("sin meta no hay vasos", () => {
    expect(waterGlasses(100, 0)).toBeNull();
    expect(waterGlasses(100, NaN)).toBeNull();
  });
});
