import { readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";

/** Lo escribe el worker en cada vuelta; lo leen el healthcheck del contenedor y Ajustes. */
const heartbeatSchema = z.object({
  at: z.iso.datetime(),
  provider: z.string(),
  model: z.string().nullable(),
  claudeVersion: z.string().nullable(),
  tokenIssued: z.string().nullable(),
});
export type Heartbeat = z.infer<typeof heartbeatSchema>;

/** Al lado de la base: /data/worker-heartbeat.json en el servidor. El turbopackIgnore, como en src/db/client.ts. */
export function defaultHeartbeatPath(): string {
  const database = process.env.DATABASE_PATH || path.join(/* turbopackIgnore: true */ process.cwd(), "data", "fit.db");
  return path.join(path.dirname(database), "worker-heartbeat.json");
}

/** Escribe a un temporal y renombra: quien lee nunca ve un archivo a medias. */
export function writeHeartbeat(file: string, beat: Heartbeat): void {
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(beat));
  renameSync(tmp, file);
}

export function readHeartbeat(file: string): Heartbeat | null {
  try {
    const parsed = heartbeatSchema.safeParse(JSON.parse(readFileSync(file, "utf8")));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
