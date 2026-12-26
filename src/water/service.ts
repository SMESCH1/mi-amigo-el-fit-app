import { asc, eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { waterEntries } from "@/db/schema";
import { assertDate } from "@/lib/dates";

export type WaterEntry = typeof waterEntries.$inferSelect;

export function addWater(db: Db, date: string, ml: number): WaterEntry {
  assertDate(date);
  if (!Number.isInteger(ml) || ml <= 0 || ml > 5000) {
    throw new Error("La cantidad de agua tiene que estar entre 1 y 5000 ml");
  }
  return db.insert(waterEntries).values({ date, ml }).returning().get();
}

export function listWater(db: Db, date: string): WaterEntry[] {
  assertDate(date);
  return db.select().from(waterEntries).where(eq(waterEntries.date, date)).orderBy(asc(waterEntries.id)).all();
}

export function waterTotal(db: Db, date: string): number {
  return listWater(db, date).reduce((acc, e) => acc + e.ml, 0);
}

/** Devuelve false si el registro no existía. */
export function deleteWater(db: Db, id: number): boolean {
  return db.delete(waterEntries).where(eq(waterEntries.id, id)).run().changes > 0;
}
