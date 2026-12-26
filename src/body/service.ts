import { and, asc, between, desc, eq, lte } from "drizzle-orm";
import type { Db } from "@/db/client";
import { bodyMeasurements, bodyWeights, MEASUREMENT_TYPES, type MeasurementType } from "@/db/schema";
import { assertDate, daysBetween } from "@/lib/dates";
import { round1 } from "@/nutrition/macros";

export type BodyWeight = typeof bodyWeights.$inferSelect;
export type BodyMeasurement = typeof bodyMeasurements.$inferSelect;
export type WeightPoint = { date: string; kg: number; avg7: number };

function assertType(type: string): void {
  if (!(MEASUREMENT_TYPES as readonly string[]).includes(type)) throw new Error(`Tipo de medida inválido: ${type}`);
}

export function logWeight(db: Db, date: string, kg: number): BodyWeight {
  assertDate(date);
  if (!Number.isFinite(kg) || kg < 20 || kg > 400) throw new Error("El peso tiene que estar entre 20 y 400 kg");
  return db
    .insert(bodyWeights)
    .values({ date, kg })
    .onConflictDoUpdate({ target: bodyWeights.date, set: { kg } })
    .returning()
    .get();
}

/** Si fromDate es posterior a toDate, devuelve []. */
export function listWeights(db: Db, fromDate: string, toDate: string): BodyWeight[] {
  assertDate(fromDate);
  assertDate(toDate);
  return db
    .select()
    .from(bodyWeights)
    .where(between(bodyWeights.date, fromDate, toDate))
    .orderBy(asc(bodyWeights.date))
    .all();
}

export function latestWeight(db: Db, onOrBefore: string): BodyWeight | undefined {
  assertDate(onOrBefore);
  return db
    .select()
    .from(bodyWeights)
    .where(lte(bodyWeights.date, onOrBefore))
    .orderBy(desc(bodyWeights.date))
    .limit(1)
    .get();
}

/** Devuelve true si había un peso ese día. */
export function deleteWeight(db: Db, date: string): boolean {
  assertDate(date);
  return db.delete(bodyWeights).where(eq(bodyWeights.date, date)).run().changes > 0;
}

/** Los últimos `limit` pesos, del más nuevo al más viejo. */
export function listRecentWeights(db: Db, limit = 10): BodyWeight[] {
  return db.select().from(bodyWeights).orderBy(desc(bodyWeights.date)).limit(limit).all();
}

export function latestMeasurement(db: Db, type: MeasurementType, onOrBefore: string): BodyMeasurement | undefined {
  assertType(type);
  assertDate(onOrBefore);
  return db
    .select()
    .from(bodyMeasurements)
    .where(and(eq(bodyMeasurements.type, type), lte(bodyMeasurements.date, onOrBefore)))
    .orderBy(desc(bodyMeasurements.date))
    .limit(1)
    .get();
}

/** Las últimas `limit` medidas de cualquier tipo, de la más nueva a la más vieja. */
export function listRecentMeasurements(db: Db, limit = 10): BodyMeasurement[] {
  return db
    .select()
    .from(bodyMeasurements)
    .orderBy(desc(bodyMeasurements.date), desc(bodyMeasurements.id))
    .limit(limit)
    .all();
}

/** Devuelve true si existía. */
export function deleteMeasurement(db: Db, id: number): boolean {
  return db.delete(bodyMeasurements).where(eq(bodyMeasurements.id, id)).run().changes > 0;
}

/** Para cada punto, el promedio de los pesos registrados en sus últimos 7 días calendario (él incluido). */
export function movingAverage7(points: readonly { date: string; kg: number }[]): WeightPoint[] {
  const sorted = [...points].sort((a, b) => a.date.localeCompare(b.date));
  return sorted.map((p) => {
    const window = sorted.filter((q) => {
      const d = daysBetween(q.date, p.date);
      return d >= 0 && d <= 6;
    });
    const avg = window.reduce((acc, q) => acc + q.kg, 0) / window.length;
    return { date: p.date, kg: p.kg, avg7: round1(avg) };
  });
}

export function logMeasurement(
  db: Db,
  input: { date: string; type: MeasurementType; value: number },
): BodyMeasurement {
  assertDate(input.date);
  assertType(input.type);
  if (!Number.isFinite(input.value) || input.value <= 0) throw new Error("La medida tiene que ser mayor que cero");
  if (input.type === "grasa_pct" && input.value > 100) {
    throw new Error("El porcentaje de grasa tiene que estar entre 0 y 100");
  }
  return db
    .insert(bodyMeasurements)
    .values({ date: input.date, type: input.type, value: input.value })
    .onConflictDoUpdate({ target: [bodyMeasurements.date, bodyMeasurements.type], set: { value: input.value } })
    .returning()
    .get();
}

/** Si fromDate es posterior a toDate, devuelve []. */
export function listMeasurements(db: Db, type: MeasurementType, fromDate: string, toDate: string): BodyMeasurement[] {
  assertType(type);
  assertDate(fromDate);
  assertDate(toDate);
  return db
    .select()
    .from(bodyMeasurements)
    .where(and(eq(bodyMeasurements.type, type), between(bodyMeasurements.date, fromDate, toDate)))
    .orderBy(asc(bodyMeasurements.date))
    .all();
}
