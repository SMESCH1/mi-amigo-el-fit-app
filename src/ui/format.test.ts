import { describe, expect, it } from "vitest";
import {
  formatAgo, formatDecimal, formatInputNumber, formatInt, formatLongDate, formatShortDate, formatSignedDecimal, formatTimeAR, parseDecimal,
} from "@/ui/format";

describe("formatInt", () => {
  it("redondea y agrupa los miles con punto, como en Argentina", () => {
    expect(formatInt(1436)).toBe("1.436");
    expect(formatInt(2206.6)).toBe("2.207");
    expect(formatInt(12345)).toBe("12.345");
    expect(formatInt(62)).toBe("62");
  });

  it("no muestra -0", () => {
    expect(formatInt(-0.3)).toBe("0");
  });
});

describe("formatDecimal", () => {
  it("usa coma decimal y hasta un decimal", () => {
    expect(formatDecimal(150.5)).toBe("150,5");
    expect(formatDecimal(150)).toBe("150");
    expect(formatDecimal(2.46)).toBe("2,5");
    expect(formatDecimal(1500)).toBe("1.500");
  });
});

describe("formatInputNumber", () => {
  it("no agrupa miles, para que el valor se pueda volver a leer", () => {
    expect(formatInputNumber(1500)).toBe("1500");
    expect(formatInputNumber(82.5)).toBe("82,5");
  });
});

describe("parseDecimal", () => {
  it("acepta coma o punto decimal y espacios alrededor", () => {
    expect(parseDecimal("150")).toBe(150);
    expect(parseDecimal(" 150,5 ")).toBe(150.5);
    expect(parseDecimal("82.5")).toBe(82.5);
  });

  it("devuelve null si no es un número simple", () => {
    expect(parseDecimal("")).toBeNull();
    expect(parseDecimal("abc")).toBeNull();
    expect(parseDecimal("-5")).toBeNull();
    expect(parseDecimal("1.500,5")).toBeNull();
    expect(parseDecimal("1e3")).toBeNull();
  });
});

describe("formatLongDate", () => {
  it("arma la fecha larga sin coma después del día", () => {
    expect(formatLongDate("2026-11-10")).toBe("martes 10 de noviembre");
    expect(formatLongDate("2026-01-01")).toBe("jueves 1 de enero");
  });

  it("no corre la fecha por la zona horaria", () => {
    expect(formatLongDate("2026-03-01")).toBe("domingo 1 de marzo");
  });

  it("rechaza fechas inválidas", () => {
    expect(() => formatLongDate("10/11/2026")).toThrow("Fecha inválida");
  });
});

describe("guardas contra valores raros", () => {
  it("trata NaN e Infinity como 0 y no muestra -0", () => {
    expect(formatInt(NaN)).toBe("0");
    expect(formatInt(Infinity)).toBe("0");
    expect(formatDecimal(NaN)).toBe("0");
    expect(formatDecimal(-Infinity)).toBe("0");
    expect(formatDecimal(-0.01)).toBe("0");
    expect(formatInputNumber(NaN)).toBe("0");
    expect(formatInputNumber(-0.01)).toBe("0");
  });

  it("parseDecimal devuelve null si el número no es finito", () => {
    expect(parseDecimal("9".repeat(400))).toBeNull();
  });
});

describe("formatSignedDecimal", () => {
  it("lleva signo, con el menos tipográfico, y 0 sin signo", () => {
    expect(formatSignedDecimal(-1.26)).toBe("−1,3");
    expect(formatSignedDecimal(0.4)).toBe("+0,4");
    expect(formatSignedDecimal(1500)).toBe("+1.500");
    expect(formatSignedDecimal(0)).toBe("0");
    expect(formatSignedDecimal(-0.04)).toBe("0");
    expect(formatSignedDecimal(Number.NaN)).toBe("0");
  });
});

describe("formatShortDate", () => {
  it("día y mes, sin ceros", () => {
    expect(formatShortDate("2026-11-05")).toBe("5/11");
    expect(formatShortDate("2026-01-30")).toBe("30/1");
  });
});

describe("formatTimeAR", () => {
  it("pasa un timestamp ISO a hora argentina", () => {
    expect(formatTimeAR("2026-11-12T17:05:00.000Z")).toBe("14:05");
  });

  it("la medianoche es 00:05, no 24:05", () => {
    expect(formatTimeAR("2026-11-12T03:05:00.000Z")).toBe("00:05");
  });
});

describe("formatAgo", () => {
  it("minutos hasta las 2 horas, horas hasta las 48 y después días", () => {
    expect(formatAgo(1)).toBe("hace 1 minuto");
    expect(formatAgo(45)).toBe("hace 45 minutos");
    expect(formatAgo(119)).toBe("hace 119 minutos");
    expect(formatAgo(120)).toBe("hace 2 horas");
    expect(formatAgo(47 * 60 + 59)).toBe("hace 47 horas");
    expect(formatAgo(48 * 60)).toBe("hace 2 días");
    expect(formatAgo(75 * 60)).toBe("hace 3 días");
  });
});
