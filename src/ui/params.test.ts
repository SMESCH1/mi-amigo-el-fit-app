import { describe, expect, it } from "vitest";
import {
  agregarFoodHref, agregarHref, alimentoHref, cambiarAlimentoHref, cargarAManoHref, pickQuery, comidaGuardadaHref, entradaHref, guardarComidaHref,
  hoyHref, nuevoAlimentoHref, pickDate, pickDateOrNull, pickId, pickMeal, pickMealOrNull, pickRange, progresoHref,
} from "@/ui/params";

describe("pickDate", () => {
  it("usa la fecha si es válida y si no, hoy", () => {
    expect(pickDate("2026-11-09", "2026-11-10")).toBe("2026-11-09");
    expect(pickDate(undefined, "2026-11-10")).toBe("2026-11-10");
    expect(pickDate("2026-02-30", "2026-11-10")).toBe("2026-11-10");
    expect(pickDate("ayer", "2026-11-10")).toBe("2026-11-10");
    expect(pickDate(["2026-11-08", "2026-11-09"], "2026-11-10")).toBe("2026-11-08");
  });
});

describe("pickMeal", () => {
  it("usa la comida si existe y si no, la sugerida", () => {
    expect(pickMeal("cena", "almuerzo")).toBe("cena");
    expect(pickMeal("brunch", "almuerzo")).toBe("almuerzo");
    expect(pickMeal(undefined, "desayuno")).toBe("desayuno");
  });
});

describe("pickId", () => {
  it("acepta enteros positivos", () => {
    expect(pickId("12")).toBe(12);
    expect(pickId("0")).toBeNull();
    expect(pickId("-1")).toBeNull();
    expect(pickId("1.5")).toBeNull();
    expect(pickId("12abc")).toBeNull();
    expect(pickId(undefined)).toBeNull();
    expect(pickId("1234567890")).toBeNull();
  });
});

describe("hrefs", () => {
  it("arma las rutas de la app", () => {
    expect(hoyHref("2026-11-10")).toBe("/?fecha=2026-11-10");
    expect(agregarHref("2026-11-10", "cena")).toBe("/agregar?fecha=2026-11-10&comida=cena");
    expect(agregarHref("2026-11-10", "cena", "guardadas")).toBe("/agregar?fecha=2026-11-10&comida=cena&vista=guardadas");
    expect(guardarComidaHref("2026-11-10", "cena")).toBe("/guardar-comida?fecha=2026-11-10&comida=cena");
    expect(agregarFoodHref(12, "2026-11-10", "cena")).toBe("/agregar/12?fecha=2026-11-10&comida=cena");
  });
});

describe("rutas del plan 2b", () => {
  it("arma las rutas de Ajustes, Progreso y cambiar alimento", () => {
    expect(alimentoHref(7)).toBe("/ajustes/alimentos/7");
    expect(comidaGuardadaHref(3)).toBe("/ajustes/comidas/3");
    expect(entradaHref(12)).toBe("/entrada/12");
    expect(cambiarAlimentoHref(12)).toBe("/agregar?entrada=12");
    expect(agregarFoodHref(5, "2026-11-10", "cena", 12)).toBe("/agregar/5?fecha=2026-11-10&comida=cena&entrada=12");
    expect(agregarFoodHref(5, "2026-11-10", "cena")).toBe("/agregar/5?fecha=2026-11-10&comida=cena");
    expect(progresoHref(30)).toBe("/progreso");
    expect(progresoHref(90)).toBe("/progreso?rango=90");
  });

  it("pickRange: 90 si lo piden, si no 30", () => {
    expect(pickRange("90")).toBe(90);
    expect(pickRange(["90", "30"])).toBe(90);
    expect(pickRange("365")).toBe(30);
    expect(pickRange(undefined)).toBe(30);
  });
});

describe("rutas del plan 4", () => {
  it("la pestaña Escanear y el alta desde un código", () => {
    expect(agregarHref("2026-11-12", "cena", "escanear")).toBe("/agregar?fecha=2026-11-12&comida=cena&vista=escanear");
    expect(nuevoAlimentoHref()).toBe("/nuevo-alimento");
    expect(nuevoAlimentoHref({ codigo: "7791234567898", fecha: "2026-11-12", comida: "cena" })).toBe(
      "/nuevo-alimento?codigo=7791234567898&fecha=2026-11-12&comida=cena",
    );
    expect(nuevoAlimentoHref({ codigo: "7791234567898", sinConexion: true })).toBe("/nuevo-alimento?codigo=7791234567898&sinConexion=1");
    expect(nuevoAlimentoHref({ etiqueta: 12 })).toBe("/nuevo-alimento?etiqueta=12");
  });

  it("fecha y comida opcionales", () => {
    expect(pickDateOrNull("2026-11-12")).toBe("2026-11-12");
    expect(pickDateOrNull("2026-13-01")).toBeNull();
    expect(pickDateOrNull(undefined)).toBeNull();
    expect(pickMealOrNull(["cena"])).toBe("cena");
    expect(pickMealOrNull("brunch")).toBeNull();
  });
});

describe("cargarAManoHref", () => {
  it("abre Buscar con el primer ítem, sin la cantidad", () => {
    expect(cargarAManoHref("2026-11-12", "cena", "2 empanadas")).toBe("/agregar?fecha=2026-11-12&comida=cena&q=empanadas");
    expect(cargarAManoHref("2026-11-12", "cena", "2 empanadas de carne y una coca")).toContain("&q=empanadas%20de%20carne");
    expect(cargarAManoHref("2026-11-12", "cena", "2 empanadas de carne y una coca")).toMatch(/&q=empanadas%20de%20carne$/);
    expect(cargarAManoHref("2026-11-12", "cena", "fallar")).toMatch(/&q=fallar$/);
  });
  it("no tira con un emoji partido en el corte", () => {
    const href = cargarAManoHref("2026-11-12", "cena", `${"a".repeat(79)}😀`);
    expect(href).toMatch(new RegExp(`&q=a{79}$`));
  });
  it("corta en 80", () => {
    expect(cargarAManoHref("2026-11-12", "cena", "a".repeat(100)).split("&q=")[1]).toBe("a".repeat(80));
  });
});

describe("pickQuery", () => {
  it("devuelve el texto, vacío si falta, y lo corta en 80", () => {
    expect(pickQuery("2 empanadas")).toBe("2 empanadas");
    expect(pickQuery(undefined)).toBe("");
    expect(pickQuery(["a", "b"])).toBe("a");
    expect(pickQuery("x".repeat(100))).toHaveLength(80);
    expect(pickQuery(`${"a".repeat(79)}😀`)).toBe("a".repeat(79));
  });
});
