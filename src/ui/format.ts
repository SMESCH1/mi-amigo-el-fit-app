import { assertDate } from "@/lib/dates";

const intFormat = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 0 });
const decimalFormat = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 1 });
const inputFormat = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 1, useGrouping: false });
const longDateFormat = new Intl.DateTimeFormat("es-AR", {
  weekday: "long",
  day: "numeric",
  month: "long",
  timeZone: "UTC",
});

/** No finito → 0; redondea al decimales pedidos y evita -0. */
function clean(n: number, decimals: number): number {
  if (!Number.isFinite(n)) return 0;
  const f = 10 ** decimals;
  return Math.round(n * f) / f || 0;
}

/** 1436 → "1.436". Redondea al entero. */
export function formatInt(n: number): string {
  return intFormat.format(clean(n, 0));
}

/** 150.5 → "150,5"; 1500 → "1.500". Hasta un decimal. */
export function formatDecimal(n: number): string {
  return decimalFormat.format(clean(n, 1));
}

/** Para el value de un input: sin separador de miles ("1500", "82,5"), así parseDecimal lo vuelve a leer. */
export function formatInputNumber(n: number): string {
  return inputFormat.format(clean(n, 1));
}

/** "150", "150,5" o "150.5" → número. Cualquier otra cosa (vacío, negativos, miles con punto) → null. */
export function parseDecimal(input: string): number | null {
  const value = input.trim();
  if (!/^\d+([.,]\d+)?$/.test(value)) return null;
  const n = Number(value.replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

/** "2026-11-10" → "martes 10 de noviembre". Se formatea en UTC para que la fecha no se corra. */
export function formatLongDate(isoDate: string): string {
  assertDate(isoDate);
  const parts = longDateFormat.formatToParts(new Date(`${isoDate}T00:00:00Z`));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("weekday")} ${part("day")} de ${part("month")}`;
}

/** −1,3 / +0,4 / 0. Con el signo menos tipográfico. Hasta un decimal. */
export function formatSignedDecimal(n: number): string {
  const v = clean(n, 1);
  if (v === 0) return "0";
  return `${v > 0 ? "+" : "−"}${decimalFormat.format(Math.abs(v))}`;
}

/** "2026-11-05" → "5/11". */
export function formatShortDate(isoDate: string): string {
  assertDate(isoDate);
  const [, month, day] = isoDate.split("-");
  return `${Number(day)}/${Number(month)}`;
}

const TIME_AR = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** 45 → "hace 45 minutos"; desde 120 minutos, "hace 3 horas"; desde 48 horas, "hace 3 días". */
export function formatAgo(minutes: number): string {
  const m = Math.max(0, Math.floor(minutes));
  if (m < 120) return `hace ${formatInt(m)} ${m === 1 ? "minuto" : "minutos"}`;
  const hours = Math.floor(m / 60);
  if (hours < 48) return `hace ${formatInt(hours)} horas`;
  return `hace ${formatInt(Math.floor(hours / 24))} días`;
}

/** "14:05" en hora argentina, desde un timestamp ISO. */
export function formatTimeAR(iso: string): string {
  return TIME_AR.format(new Date(iso));
}
