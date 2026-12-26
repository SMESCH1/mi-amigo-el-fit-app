import { describe, expect, it } from "vitest";
import { addDays, assertDate, daysBetween, hourAR, isIsoDate, isoWeekday, suggestMeal, timeAR, todayAR } from "@/lib/dates";

describe("todayAR", () => {
  it("usa la hora argentina, no UTC", () => {
    expect(todayAR(new Date("2026-11-10T02:30:00Z"))).toBe("2026-11-09");
    expect(todayAR(new Date("2026-11-10T03:00:00Z"))).toBe("2026-11-10");
  });
});

describe("suggestMeal", () => {
  it.each([
    ["2026-11-10T12:00:00Z", "desayuno"], // 09:00 en Argentina
    ["2026-11-10T14:00:00Z", "almuerzo"], // 11:00
    ["2026-11-10T18:00:00Z", "merienda"], // 15:00
    ["2026-11-10T22:00:00Z", "cena"], // 19:00
    ["2026-11-10T02:30:00Z", "cena"], // 23:30
    ["2026-11-10T03:00:00Z", "desayuno"], // 00:00: medianoche, h23 no devuelve "24"
    ["2026-11-10T13:59:00Z", "desayuno"], // 10:59
    ["2026-11-10T17:59:00Z", "almuerzo"], // 14:59
    ["2026-11-10T21:59:00Z", "merienda"], // 18:59
  ])("%s → %s", (iso, meal) => {
    expect(suggestMeal(new Date(iso))).toBe(meal);
  });
});

describe("addDays, isIsoDate y daysBetween", () => {
  it("cruza meses y años", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("valida fechas YYYY-MM-DD reales", () => {
    expect(isIsoDate("2026-11-10")).toBe(true);
    expect(isIsoDate("2026-02-30")).toBe(false);
    expect(isIsoDate("10/11/2026")).toBe(false);
    expect(isIsoDate("2028-02-29")).toBe(true);
    expect(isIsoDate("2027-02-29")).toBe(false);
    expect(isIsoDate("2026-1-5")).toBe(false);
  });

  it("rechaza fechas inválidas en addDays", () => {
    expect(() => addDays("ayer", 1)).toThrow("Fecha inválida");
  });

  it("cuenta días entre fechas", () => {
    expect(daysBetween("2026-11-01", "2026-11-08")).toBe(7);
    expect(daysBetween("2026-11-08", "2026-11-01")).toBe(-7);
  });

  it("rechaza fechas inválidas en daysBetween y cruza años", () => {
    expect(() => daysBetween("2026-11-01", "mañana")).toThrow("Fecha inválida");
    expect(daysBetween("2026-12-28", "2027-01-04")).toBe(7);
  });

  it("devuelve la hora 0 a medianoche", () => {
    expect(hourAR(new Date("2026-11-10T03:00:00Z"))).toBe(0);
  });
});

describe("assertDate", () => {
  it("rechaza fechas inexistentes y acepta las válidas", () => {
    expect(() => assertDate("2026-02-30")).toThrow("Fecha inválida");
    expect(() => assertDate("2026-11-10")).not.toThrow();
  });
});

describe("timeAR e isoWeekday", () => {
  it("fecha, hora, minutos y día de la semana en Argentina", () => {
    expect(timeAR(new Date("2026-11-16T11:00:00Z"))).toEqual({ date: "2026-11-16", hour: 8, minute: 0, weekday: 1 });
    expect(timeAR(new Date("2026-11-16T02:59:00Z"))).toEqual({ date: "2026-11-15", hour: 23, minute: 59, weekday: 7 });
    expect(timeAR(new Date("2026-11-16T03:00:00Z"))).toEqual({ date: "2026-11-16", hour: 0, minute: 0, weekday: 1 });
    expect(timeAR(new Date("2026-11-14T01:30:00Z"))).toEqual({ date: "2026-11-13", hour: 22, minute: 30, weekday: 5 });
  });

  it("isoWeekday: 1 es lunes y 7, domingo", () => {
    expect(isoWeekday("2026-11-09")).toBe(1);
    expect(isoWeekday("2026-11-12")).toBe(4);
    expect(isoWeekday("2026-11-15")).toBe(7);
    expect(() => isoWeekday("2026-11-31")).toThrow("Fecha inválida");
  });
});
