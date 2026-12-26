import { LABEL_MAX_BYTES, LABEL_MAX_SIDE, LABEL_TARGET_BYTES } from "@/lib/label-limits";

/** Calidades que se prueban, de mejor a más liviana (decisión 10). */
const QUALITIES = [0.85, 0.75, 0.65, 0.55];

/** Un problema con la foto, con el mensaje para mostrarle al usuario tal cual. */
export class LabelPhotoProblem extends Error {
  override name = "LabelPhotoProblem";
}

/** Tamaño dentro de `max` píxeles de lado mayor, sin deformar y sin agrandar. */
export function fitWithin(width: number, height: number, max = LABEL_MAX_SIDE): { width: number; height: number } {
  if (!(width > 0) || !(height > 0)) throw new LabelPhotoProblem("No se pudo abrir la foto. Probá sacarla de nuevo.");
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/**
 * Prueba las calidades hasta que el JPEG entra en el objetivo (700 KB). Si ninguna entra, vale la última mientras no
 * pase el tope del servidor (900 KB).
 */
export async function encodeWithin(encode: (quality: number) => Promise<Blob>): Promise<Blob> {
  let last: Blob | null = null;
  for (const quality of QUALITIES) {
    last = await encode(quality);
    if (last.size <= LABEL_TARGET_BYTES) return last;
  }
  if (last && last.size <= LABEL_MAX_BYTES) return last;
  throw new LabelPhotoProblem("La foto quedó muy pesada. Probá más cerca de la tabla.");
}

type Decoded = { source: CanvasImageSource; width: number; height: number; close: () => void };

/**
 * Abre la foto. Primero con createImageBitmap, que respeta la orientación del EXIF (las fotos del iPhone vienen
 * rotadas). Si falla, por ejemplo con una HEIC, con un <img> sobre blob:, que Safari sí decodifica; blob: ya está en
 * img-src de la CSP.
 */
async function decode(file: Blob): Promise<Decoded> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
  } catch {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
    } catch {
      URL.revokeObjectURL(url);
      throw new LabelPhotoProblem("No se pudo abrir la foto. Probá sacarla de nuevo.");
    }
  }
}

function toJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new LabelPhotoProblem("No se pudo preparar la foto. Probá de nuevo."))),
      "image/jpeg",
      quality,
    );
  });
}

/**
 * La foto de la etiqueta, lista para subir (decisión 10): un JPEG de 1600 px como máximo de lado mayor y menos de
 * 900 KB. El canvas no copia los metadatos: no salen el EXIF ni la ubicación.
 */
export async function prepareLabelPhoto(file: Blob): Promise<Blob> {
  const image = await decode(file);
  try {
    const { width, height } = fitWithin(image.width, image.height);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new LabelPhotoProblem("Este navegador no puede preparar la foto.");
    // Fondo blanco: un PNG con transparencia saldría negro en JPEG.
    context.fillStyle = "#fff";
    context.fillRect(0, 0, width, height);
    context.drawImage(image.source, 0, 0, width, height);
    return await encodeWithin((quality) => toJpeg(canvas, quality));
  } finally {
    image.close();
  }
}
