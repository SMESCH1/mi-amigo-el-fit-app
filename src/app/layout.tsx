import type { Metadata, Viewport } from "next";
import { Fraunces, IBM_Plex_Mono, Source_Sans_3 } from "next/font/google";
import { THEME_COLORS } from "@/ui/tema";
import "./globals.css";

// next/font/google baja las fuentes en el build (necesita red) y las sirve desde la app.
const fraunces = Fraunces({ subsets: ["latin"], weight: "600", variable: "--font-fraunces" });
const sourceSans = Source_Sans_3({ subsets: ["latin"], weight: ["400", "600"], variable: "--font-source-sans" });
const plexMono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-plex-mono" });

export const metadata: Metadata = {
  title: "Mi amigo el fit",
  description: "Comidas, metas y agua del día.",
  appleWebApp: { capable: true, title: "Fit", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  // Por media, para Automático. Con el tema forzado, public/tema.js elige uno por su color: tienen que
  // ser los de THEME_COLORS.
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: THEME_COLORS.claro },
    { media: "(prefers-color-scheme: dark)", color: THEME_COLORS.oscuro },
  ],
  viewportFit: "cover",
};

/** suppressHydrationWarning: public/tema.js pone data-tema en <html> antes de que React hidrate. */
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="es-AR"
      className={`${fraunces.variable} ${sourceSans.variable} ${plexMono.variable}`}
      suppressHydrationWarning
    >
      <head>
        {/* Sincrónico a propósito: tiene que poner el tema antes del primer pintado para que no parpadee. */}
        {/* eslint-disable-next-line @next/next/no-sync-scripts */}
        <script src="/tema.js" />
      </head>
      <body className="min-h-dvh bg-fondo font-cuerpo text-texto antialiased">{children}</body>
    </html>
  );
}
