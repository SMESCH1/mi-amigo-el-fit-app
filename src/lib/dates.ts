import type { Meal } from "@/db/schema";

export const APP_TIMEZONE = "America/Argentina/Buenos_Aires";

const dateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: APP_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const hourFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: APP_TIMEZONE,
  hour: "2-digit",
  hourCycle: "h23",
});

/** Fecha de hoy en Argentina, YYYY-MM-DD. */
export function todayAR(now: Date = new Date()): string {
  return dateFormatter.format(now);
}

export function hourAR(now: Date = new Date()): number {
  return Number(hourFormatter.format(now));
}

const minuteFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: APP_TIMEZONE,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** Hora argentina, para las tareas programadas del worker (plan 6). `weekday`: 1 es lunes y 7, domingo. */
export type TimeAR = { date: string; hour: number; minute: number; weekday: number };

export function timeAR(now: Date = new Date()): TimeAR {
  const parts = minuteFormatter.formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === type)?.value);
  const date = todayAR(now);
  return { date, hour: part("hour"), minute: part("minute"), weekday: isoWeekday(date) };
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function assertDate(date: string): void {
  if (!isIsoDate(date)) throw new Error(`Fecha inválida: ${date}`);
}

export function addDays(date: string, days: number): string {
  assertDate(date);
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  assertDate(from);
  assertDate(to);
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** Día de la semana de una fecha YYYY-MM-DD, como en ISO 8601: 1 es lunes y 7, domingo. */
export function isoWeekday(date: string): number {
  assertDate(date);
  const day = new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 es domingo
  return day === 0 ? 7 : day;
}

/** Antes de las 11 desayuno, de 11 a 15 almuerzo, de 15 a 19 merienda, desde las 19 cena (spec, sección 4). */
export function suggestMeal(now: Date = new Date()): Meal {
  const hour = hourAR(now);
  if (hour < 11) return "desayuno";
  if (hour < 15) return "almuerzo";
  if (hour < 19) return "merienda";
  return "cena";
}
