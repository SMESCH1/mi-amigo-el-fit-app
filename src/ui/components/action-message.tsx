import type { ActionResult } from "@/server/errors";

/** Mensaje de una acción que no salió. "error" lleva la marca bermellón; "info" es texto neutro. */
export function ActionMessage({ state, tone = "error" }: { state: ActionResult; tone?: "error" | "info" }) {
  if (state.ok) return null;
  return (
    <p role={tone === "error" ? "alert" : "status"} className={`mt-2 text-[15px] ${tone === "error" ? "aviso" : "text-texto-2"}`}>
      {state.error}
    </p>
  );
}
