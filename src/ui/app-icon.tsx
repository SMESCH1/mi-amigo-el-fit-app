import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";

/**
 * Fraunces SemiBold, la fuente de los títulos (licencia OFL: src/ui/fonts/OFL.txt). Los íconos son rutas
 * estáticas: se generan en el build, y la fuente se lee una sola vez.
 */
const fraunces = await readFile(join(process.cwd(), "src/ui/fonts/Fraunces-600.ttf"));

const GRAFITO = "#0F1013";
const LIMA = "#C6FF00";
const TINTA = "#111318";

/**
 * Ícono de la app: "fit" en Fraunces con el resaltador lima detrás (la firma de "Te quedan"), sobre grafito.
 * El bloque tiene los bordes de arriba y de abajo apenas inclinados, como el resaltador de la app.
 */
function AppIcon({ size }: { size: number }) {
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: GRAFITO,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          width: size * 0.66,
          height: size * 0.4,
          backgroundImage: `linear-gradient(176deg, transparent 8%, ${LIMA} 8%, ${LIMA} 92%, transparent 92%)`,
          color: TINTA,
          fontFamily: "Fraunces",
          fontWeight: 600,
          fontSize: size * 0.34,
          letterSpacing: -size * 0.008,
          lineHeight: 1,
          paddingBottom: size * 0.02,
        }}
      >
        fit
      </div>
    </div>
  );
}

/** PNG cuadrado del ícono. Lo usan icon.tsx (512), icon1.tsx (192) y apple-icon.tsx (180). */
export function appIconResponse(size: number): ImageResponse {
  return new ImageResponse(<AppIcon size={size} />, {
    width: size,
    height: size,
    fonts: [{ name: "Fraunces", data: fraunces, weight: 600, style: "normal" }],
  });
}
