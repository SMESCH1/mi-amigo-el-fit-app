import { describe, expect, it } from "vitest";
import { hasValidCheckDigit, isRestrictedBarcode, normalizeBarcode } from "@/foods/barcode";

describe("hasValidCheckDigit", () => {
  it("acepta códigos con el dígito verificador correcto", () => {
    expect(hasValidCheckDigit("7791234567898")).toBe(true); // EAN-13
    expect(hasValidCheckDigit("7790000000003")).toBe(true);
    expect(hasValidCheckDigit("96385074")).toBe(true); // EAN-8
    expect(hasValidCheckDigit("0036000291452")).toBe(true); // UPC-A con el 0 adelante
  });

  it("rechaza un dígito cambiado", () => {
    expect(hasValidCheckDigit("7791234567890")).toBe(false);
    expect(hasValidCheckDigit("96385075")).toBe(false);
  });
});

describe("normalizeBarcode", () => {
  it("deja EAN-13 y EAN-8 como están, sin espacios ni guiones", () => {
    expect(normalizeBarcode(" 779 1234 567898 ")).toBe("7791234567898");
    expect(normalizeBarcode("9638-5074")).toBe("96385074");
  });

  it("pasa UPC-A a EAN-13 con un 0 adelante, como lo guarda Open Food Facts", () => {
    expect(normalizeBarcode("036000291452")).toBe("0036000291452");
  });

  it("devuelve null si no son dígitos, si el largo no es de un producto o si el verificador no da", () => {
    expect(normalizeBarcode("")).toBeNull();
    expect(normalizeBarcode("abc")).toBeNull();
    expect(normalizeBarcode("12345")).toBeNull();
    expect(normalizeBarcode("77912345678989")).toBeNull();
    expect(normalizeBarcode("7791234567890")).toBeNull();
  });
});

describe("isRestrictedBarcode", () => {
  it("marca los EAN-13 que empiezan con 2: etiquetas de balanza", () => {
    expect(isRestrictedBarcode("2001234000000")).toBe(true);
  });

  it("no marca los productos de góndola", () => {
    expect(isRestrictedBarcode("7791234567898")).toBe(false);
    expect(isRestrictedBarcode("0036000291452")).toBe(false); // UPC-A con el 0 adelante
    expect(isRestrictedBarcode("96385074")).toBe(false); // EAN-8
  });
});
