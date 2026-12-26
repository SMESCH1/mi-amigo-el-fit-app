/**
 * Topes de la foto de la etiqueta (plan 7). Las server actions aceptan 1 MB por defecto, multipart incluido:
 * con 900 KB queda margen y no hay que subir el límite.
 */
export const LABEL_MAX_BYTES = 900_000;
/** A lo que apunta el teléfono al comprimir. */
export const LABEL_TARGET_BYTES = 700_000;
/** Lado mayor de la foto, en píxeles. Claude acepta hasta 8000, y más resolución no lee mejor una tabla. */
export const LABEL_MAX_SIDE = 1600;
