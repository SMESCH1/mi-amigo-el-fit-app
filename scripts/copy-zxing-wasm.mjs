// Copia el .wasm del lector de códigos de barras a public/: se sirve desde la app y no desde un CDN,
// así la CSP no se abre a otro origen. Lo corren `npm run dev` y `npm run build`; public/zxing no va a git.
import { copyFileSync, mkdirSync } from "node:fs";

mkdirSync("public/zxing", { recursive: true });
copyFileSync("node_modules/zxing-wasm/dist/reader/zxing_reader.wasm", "public/zxing/zxing_reader.wasm");
console.log("zxing_reader.wasm copiado a public/zxing");
