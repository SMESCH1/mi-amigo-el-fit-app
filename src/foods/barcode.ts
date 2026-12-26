/** Formatos que lee el escáner: los de los productos de góndola (nombres de zxing-wasm). */
export const RETAIL_FORMATS = ["EAN13", "EAN8", "UPCA"] as const;

/** Dígito verificador GTIN: desde la derecha y sin contar el último, pesos 3 y 1 alternados. */
export function hasValidCheckDigit(code: string): boolean {
  if (!/^\d{2,}$/.test(code)) return false;
  const digits = code.split("").map(Number);
  const check = digits.pop() as number;
  const sum = digits.reverse().reduce((acc, digit, i) => acc + digit * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}

/**
 * Código leído o tipeado → como lo guarda Open Food Facts: solo dígitos, EAN-8 o EAN-13.
 * UPC-A (12 dígitos) pasa a EAN-13 con un 0 adelante. null si el largo o el dígito verificador no dan.
 * Corre también en el navegador: no importa nada.
 */
export function normalizeBarcode(input: string): string | null {
  const digits = input.replace(/[\s-]/g, "");
  if (!/^\d+$/.test(digits)) return null;
  const code = digits.length === 12 ? `0${digits}` : digits;
  if (code.length !== 8 && code.length !== 13) return null;
  return hasValidCheckDigit(code) ? code : null;
}

/**
 * EAN-13 que empieza con 2: lo arma el comercio (una etiqueta de balanza, con el peso o el precio adentro).
 * No es un producto de Open Food Facts. Recibe un código ya normalizado.
 */
export function isRestrictedBarcode(code: string): boolean {
  return code.length === 13 && code.startsWith("2");
}
