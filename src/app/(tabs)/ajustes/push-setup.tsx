"use client";

import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { requestTestPushAction, savePushSubscriptionAction, syncPushSubscriptionAction } from "@/server/actions/push";
import type { ActionResult } from "@/server/errors";
import { ActionMessage } from "@/ui/components/action-message";
import { pushSupport, sameKey, urlBase64ToUint8Array, type PushSupport } from "@/ui/push-client";
import { useActionForm } from "@/ui/use-action-form";

const OK: ActionResult = { ok: true };

// El soporte incluye el permiso, que se lee siempre de Notification.permission y nunca se copia a un estado. Cambia en
// los Ajustes del iPhone, fuera de la app: se vuelve a leer al volver a primer plano (visibilitychange). Después de
// pedirlo en la app, activate() avisa con permissionChanged().
const listeners = new Set<() => void>();
function subscribe(onChange: () => void) {
  listeners.add(onChange);
  document.addEventListener("visibilitychange", onChange);
  return () => {
    listeners.delete(onChange);
    document.removeEventListener("visibilitychange", onChange);
  };
}
const permissionChanged = () => listeners.forEach((listener) => listener());
const clientSupport = (): PushSupport | "checking" => pushSupport(window);
// En el servidor no hay navegador: "checking" y, al hidratar, React lee el valor real sin error (como ThemePicker).
const serverSupport = (): PushSupport | "checking" => "checking";

/** La suscripción del navegador como la esperan las acciones. */
function subscriptionForm(subscription: PushSubscription): FormData {
  const json = subscription.toJSON();
  const data = new FormData();
  data.set("endpoint", json.endpoint ?? "");
  data.set("p256dh", json.keys?.p256dh ?? "");
  data.set("auth", json.keys?.auth ?? "");
  return data;
}

/**
 * "Activar avisos en este iPhone" (ADR-0007). El permiso se pide directo en el toque y no con useActionForm: iOS solo
 * lo acepta dentro del gesto del usuario, y useActionForm corre la acción en una transición.
 *
 * "Avisos activos" no lo decide solo el navegador: la suscripción de esta clave se vuelve a guardar al abrir Ajustes
 * (el servidor pudo perderla), y además el servidor tiene que tener algún equipo (`devices`).
 */
export function PushSetup({ publicKey, devices }: { publicKey: string; devices: number }) {
  const router = useRouter();
  const support = useSyncExternalStore(subscribe, clientSupport, serverSupport);
  /** El navegador tiene una suscripción de esta clave (se sabe después de resincronizarla o de activarla). */
  const [subscribed, setSubscribed] = useState(false);
  /** Y el servidor la guardó. */
  const [active, setActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ActionResult>(OK);
  const inFlight = useRef(false);
  const test = useActionForm(requestTestPushAction);

  // Activity esconde la pestaña sin desmontarla: al esconderla se borra el mensaje, para no verlo al volver.
  useLayoutEffect(() => () => setResult(OK), []);

  const onSynced = useEffectEvent((saved: ActionResult) => {
    setSubscribed(true);
    setActive(saved.ok);
    if (!saved.ok) setResult(saved);
    // La acción no refresca. Si el servidor no tenía ningún equipo (un backup restaurado), se trae la cuenta nueva.
    else if (devices === 0) router.refresh();
  });

  useEffect(() => {
    if (support !== "ready") return;
    let cancelled = false;
    navigator.serviceWorker
      .getRegistration("/")
      .then((registration) => registration?.pushManager.getSubscription())
      .then(async (subscription) => {
        if (cancelled) return;
        if (!subscription || !sameKey(subscription.options.applicationServerKey, publicKey)) {
          setSubscribed(false);
          setActive(false);
          return;
        }
        const saved = await syncPushSubscriptionAction(OK, subscriptionForm(subscription));
        if (!cancelled) onSynced(saved);
      })
      .catch(() => {
        if (cancelled) return;
        setActive(false);
        setResult({ ok: false, error: "No se pudo confirmar que este iPhone esté registrado. Revisá la conexión." });
      });
    return () => {
      cancelled = true;
    };
  }, [support, publicKey]);

  async function activate() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setResult(OK);
    try {
      // Primero el permiso, en el mismo toque.
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        // Si lo negó, el soporte pasa a "denied" y se ve el mensaje de bloqueados.
        permissionChanged();
        setResult({ ok: false, error: "Sin permiso, el iPhone no muestra los avisos." });
        return;
      }
      const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
      await navigator.serviceWorker.ready;
      let subscription = await registration.pushManager.getSubscription();
      // Con las claves rotadas, la suscripción vieja no sirve: se rehace con la clave nueva.
      if (subscription && !sameKey(subscription.options.applicationServerKey, publicKey)) {
        await subscription.unsubscribe();
        subscription = null;
      }
      subscription ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) });
      setSubscribed(true);
      const saved = await savePushSubscriptionAction(OK, subscriptionForm(subscription));
      setResult(saved);
      setActive(saved.ok);
    } catch {
      setResult({ ok: false, error: "No se pudieron activar los avisos. Probá de nuevo." });
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  if (support === "checking") return <p className="text-texto-2">Revisando este equipo…</p>;
  if (support === "install") {
    return (
      <>
        <p>Instalá la app en la pantalla de inicio para recibir avisos.</p>
        <p className="mt-1 text-[13px] text-texto-2">En Safari: Compartir, Agregar a inicio. Después, abrila desde el ícono y volvé acá.</p>
      </>
    );
  }
  if (support === "unsupported") return <p>Este iPhone no recibe avisos de apps web: hace falta iOS 16.4 o más.</p>;
  if (support === "denied") {
    return <p className="aviso">Los avisos están bloqueados. Se activan en Ajustes del iPhone, Notificaciones, Fit.</p>;
  }
  const registered = active && devices > 0;
  return (
    <>
      {registered ? (
        <p role="status">Avisos activos en este iPhone.</p>
      ) : subscribed ? (
        <p className="aviso">Este iPhone no figura registrado: activá los avisos de nuevo.</p>
      ) : (
        <p className="text-texto-2">Los avisos llegan aunque la app esté cerrada.</p>
      )}
      {devices > 0 && (
        <p className="mt-1 font-dato text-[13px] text-texto-2">{devices === 1 ? "1 equipo registrado" : `${devices} equipos registrados`}</p>
      )}
      <button type="button" onClick={activate} disabled={busy} className={`${registered ? "boton-suave" : "boton"} mt-3 w-full`}>
        {busy ? "Activando…" : registered ? "Registrar de nuevo este iPhone" : "Activar avisos en este iPhone"}
      </button>
      <ActionMessage state={result} />
      {registered && (
        <form onSubmit={test.onSubmit} className="mt-2">
          <button disabled={test.pending} className="min-h-11 text-[15px] text-acento">
            Mandar un aviso de prueba
          </button>
          {test.saved && (
            <p role="status" className="text-[13px] text-texto-2">
              Pedido. Llega en unos segundos si el worker anda.
            </p>
          )}
          <ActionMessage state={test.state} />
        </form>
      )}
    </>
  );
}
