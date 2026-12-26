import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
    // Next resuelve "server-only" por su cuenta y el paquete no está instalado.
    // En los tests se usa el módulo vacío que usa Next del lado del servidor.
    alias: [{ find: /^server-only$/, replacement: "next/dist/compiled/server-only/empty.js" }],
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
