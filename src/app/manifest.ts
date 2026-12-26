import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Mi amigo el fit",
    short_name: "Fit",
    description: "Comidas, metas y agua del día.",
    lang: "es-AR",
    id: "/",
    scope: "/",
    orientation: "portrait",
    start_url: "/",
    display: "standalone",
    background_color: "#F2EFE8",
    theme_color: "#F2EFE8",
    icons: [
      { src: "/icon1", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
