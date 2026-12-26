/**
 * Corre una vez al arrancar el servidor, antes del primer request: migra la base para que la app
 * quede migrada antes de que el healthcheck la dé por sana y antes de que arranque el worker
 * (hoja de ruta de los planes, notas para el plan 3). No corre en el build. Lo que usa APIs de
 * Node va en `instrumentation-node.ts`: este archivo se compila también para el runtime edge.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const { migrateOnBoot } = await import("./instrumentation-node");
  migrateOnBoot();
}
