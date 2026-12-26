import { createDb, type Db } from "@/db/client";

/** Base en memoria, migrada, nueva en cada llamada. */
export function testDb(): Db {
  return createDb(":memory:").db;
}
