import { lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { LABEL_MAX_BYTES } from "@/lib/label-limits";

/** Menos que esto no es una foto. */
const LABEL_MIN_BYTES = 100;
/** `<id del job>.jpg`: el único nombre que puede tener una foto en la carpeta. */
const PHOTO_NAME = /^([1-9]\d{0,15})\.jpg$/;

/** `etiquetas/` al lado de la base. En el servidor es /data/etiquetas: el mismo volumen para la app, que escribe, y el worker, que lee y borra. */
export function labelsDirFor(databasePath: string): string {
  return path.join(path.dirname(databasePath), "etiquetas");
}

/** La carpeta de la app: sale de DATABASE_PATH, como defaultHeartbeatPath. El turbopackIgnore, como en src/db/client.ts. */
export function defaultLabelsDir(): string {
  return labelsDirFor(process.env.DATABASE_PATH || path.join(/* turbopackIgnore: true */ process.cwd(), "data", "fit.db"));
}

/**
 * Ruta de la foto de un job (decisión 6). El nombre sale del id, nunca de un dato del cliente: con un entero no puede
 * salir de la carpeta, y aun así se verifica.
 */
export function labelImagePath(dir: string, jobId: number): string {
  if (!Number.isSafeInteger(jobId) || jobId <= 0) throw new Error(`Id de job inválido para una foto: ${jobId}`);
  const root = path.resolve(dir);
  const file = path.join(root, `${jobId}.jpg`);
  if (path.dirname(file) !== root) throw new Error("La foto quedaría fuera de la carpeta de etiquetas");
  return file;
}

/** null si la foto sirve; si no, el mensaje para el usuario. Solo JPEG: el teléfono convierte todo, y Claude no acepta HEIC. */
export function checkLabelPhoto(bytes: Uint8Array): string | null {
  if (bytes.length < LABEL_MIN_BYTES) return "La foto llegó vacía. Probá de nuevo.";
  if (bytes.length > LABEL_MAX_BYTES) return "La foto pesa demasiado. Probá de nuevo.";
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return "La foto tiene que ser un JPEG.";
  return null;
}

/**
 * No se pudo escribir la foto: disco lleno, permisos, `etiquetas` que es un archivo. El error de fs (con la ruta y el
 * syscall) va en `cause`: la acción lo loguea y muestra un mensaje genérico, nunca el de fs.
 */
export class LabelPhotoWriteError extends Error {
  override name = "LabelPhotoWriteError";
}

/**
 * Escribe a un temporal y renombra: el worker nunca lee una foto a medias. Carpeta 700 y archivo 600, del usuario
 * node (UID 1000) en los dos contenedores. Con `wx`, el temporal no sigue un symlink que ya estuviera ahí. Cualquier
 * error de disco, la carpeta incluida, sale como LabelPhotoWriteError y sin dejar el temporal.
 */
export function writeLabelImage(dir: string, jobId: number, bytes: Uint8Array): void {
  const file = labelImagePath(dir, jobId);
  const tmp = `${file}.tmp`;
  try {
    mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    rmSync(tmp, { force: true }); // resto de una escritura revertida (el id vuelve con el rollback); rm no sigue symlinks
    writeFileSync(tmp, bytes, { mode: 0o600, flag: "wx" });
    renameSync(tmp, file);
  } catch (err) {
    try {
      rmSync(tmp, { force: true });
    } catch {
      // la carpeta no se puede usar: no quedó temporal, o lo barre el worker
    }
    throw new LabelPhotoWriteError("No se pudo guardar la foto", { cause: err });
  }
}

/** La foto, o null si no está. */
export function readLabelImage(dir: string, jobId: number): Buffer | null {
  try {
    return readFileSync(labelImagePath(dir, jobId));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}

/** Borra la foto y su temporal. Nunca tira: corre en un finally y no puede tapar el error de la lectura. */
export function removeLabelImage(dir: string, jobId: number): void {
  const file = labelImagePath(dir, jobId);
  for (const target of [file, `${file}.tmp`]) {
    try {
      rmSync(target, { force: true, maxRetries: 5, retryDelay: 50 });
    } catch (err) {
      console.warn(`no se pudo borrar la foto ${path.basename(target)}: ${(err as NodeJS.ErrnoException).code ?? "error"}`);
    }
  }
}

/**
 * Barrido (decisión 8): borra lo que haya en la carpeta y no sea la foto de un job de `keep`, si tiene más de
 * `minAgeMs`. La gracia cubre una foto recién escrita cuyo job la app todavía no confirmó. Solo archivos comunes:
 * un symlink o una carpeta no se tocan. Devuelve cuántos borró. Si la carpeta no se puede leer (permisos, no es una
 * carpeta), tira: el worker lo loguea y vuelve a probar en el próximo barrido.
 */
export function removeStaleLabelImages(dir: string, keep: ReadonlySet<number>, minAgeMs: number, now: Date = new Date()): number {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return 0; // la carpeta todavía no existe
    throw err;
  }
  let removed = 0;
  for (const name of names) {
    const id = PHOTO_NAME.exec(name)?.[1];
    if (id !== undefined && keep.has(Number(id))) continue;
    const file = path.join(dir, name);
    try {
      const stat = lstatSync(file);
      if (!stat.isFile() || now.getTime() - stat.mtimeMs < minAgeMs) continue;
      rmSync(file, { force: true });
      removed++;
    } catch {
      // ya no estaba
    }
  }
  return removed;
}
