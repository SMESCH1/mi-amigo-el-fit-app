import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

/**
 * Tabla virtual FTS5 creada a mano en drizzle/0001_foods_fts.sql.
 * Vive fuera de schema.ts para que drizzle-kit no intente crearla como tabla común.
 */
export const foodsFts = sqliteTable("foods_fts", {
  foodId: integer("food_id").notNull(),
  text: text("text").notNull(),
});
