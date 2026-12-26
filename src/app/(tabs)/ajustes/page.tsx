import Link from "next/link";
import { Suspense } from "react";
import { todayAR } from "@/lib/dates";
import { APP_VERSION } from "@/lib/version";
import { defaultBackupDir } from "@/ops/backup";
import { vapidPublicKeyFromEnv } from "@/push/keys";
import { requireUser } from "@/server/auth";
import { getAppDb } from "@/server/db";
import { Loading } from "@/ui/components/loading";
import { formatAgo, formatInt, formatLongDate, formatTimeAR } from "@/ui/format";
import { ALIMENTOS_HREF, COMIDAS_HREF, NOMBRES_APRENDIDOS_HREF } from "@/ui/params";
import { getAjustesView } from "@/ui/view-models/ajustes";
import { defaultHeartbeatPath } from "@/worker/heartbeat";
import { PushSetup } from "./push-setup";
import { ReminderToggles } from "./reminder-toggles";
import { ThemePicker } from "./theme-picker";

export default function AjustesPage() {
  return (
    <main>
      <h1 className="mt-1 mb-4 font-titulo text-[34px] leading-tight tracking-tight">Ajustes</h1>
      <Suspense fallback={<Loading />}>
        <AjustesContent />
      </Suspense>
    </main>
  );
}

function NavRow({ href, label, detail }: { href: string; label: string; detail?: string }) {
  return (
    <li className="fila p-0">
      <Link href={href} className="flex w-full items-center justify-between gap-3 px-4 py-[11px] text-[17px]">
        {label}
        <span className="flex items-center gap-2 text-texto-2">
          {detail && <span className="font-dato text-[13px]">{detail}</span>}
          <span aria-hidden="true">›</span>
        </span>
      </Link>
    </li>
  );
}

async function AjustesContent() {
  await requireUser();
  const view = getAjustesView(getAppDb(), todayAR(), defaultBackupDir(), defaultHeartbeatPath());
  // Se lee en el request, después de requireUser(): no queda en el shell prerenderizado.
  const publicKey = vapidPublicKeyFromEnv();
  return (
    <>
      <ul className="lista">
        <NavRow href="/metas" label="Perfil y metas" />
        <NavRow href={ALIMENTOS_HREF} label="Alimentos propios" detail={view.ownFoods > 0 ? formatInt(view.ownFoods) : undefined} />
        <NavRow href={COMIDAS_HREF} label="Comidas guardadas" detail={view.savedMeals > 0 ? formatInt(view.savedMeals) : undefined} />
        <NavRow
          href={NOMBRES_APRENDIDOS_HREF}
          label="Nombres aprendidos"
          detail={view.learnedAliases > 0 ? formatInt(view.learnedAliases) : undefined}
        />
      </ul>

      <h2 className="mx-4 mt-6 mb-1.5 font-dato text-xs text-texto-2">Apariencia</h2>
      <ThemePicker />

      <h2 className="mx-4 mt-6 mb-1.5 font-dato text-xs text-texto-2">Avisos</h2>
      <div className="tarjeta text-[15px]">
        {publicKey ? (
          <PushSetup publicKey={publicKey} devices={view.avisos.devices} />
        ) : (
          <p className="text-texto-2">Los avisos no están configurados en el servidor: faltan las claves VAPID.</p>
        )}
      </div>
      <ReminderToggles reminders={view.avisos.reminders} />

      <h2 className="mx-4 mt-6 mb-1.5 font-dato text-xs text-texto-2">Backup</h2>
      <div className="tarjeta text-[15px]">
        {view.backup.status === "ok" && (
          <>
            <p>Último backup: {formatLongDate(view.backup.date)}</p>
            {view.backup.ageDays >= 2 && (
              <p className="aviso mt-2">Tiene {view.backup.ageDays} días. Revisá el timer del backup en el servidor.</p>
            )}
          </>
        )}
        {view.backup.status === "none" && <p className="text-texto-2">Todavía no hay backups en este equipo.</p>}
        {view.backup.status === "unreadable" && (
          <p className="aviso">No se pudo leer la carpeta de backups. Revisá sus permisos en el servidor.</p>
        )}
      </div>

      <h2 className="mx-4 mt-6 mb-1.5 font-dato text-xs text-texto-2">Texto libre</h2>
      <div className="tarjeta text-[15px]">
        {view.worker.heartbeat === null ? (
          <p className="text-texto-2">El worker todavía no arrancó en este equipo.</p>
        ) : view.worker.heartbeat.minutesAgo > 10 ? (
          <p className="aviso">El worker no da señales {formatAgo(view.worker.heartbeat.minutesAgo)}. Revisá su contenedor en el servidor.</p>
        ) : (
          <p>
            Worker activo
            {view.worker.heartbeat.model ? ` · ${view.worker.heartbeat.model}` : ""}
            {view.worker.heartbeat.claudeVersion ? ` · claude ${view.worker.heartbeat.claudeVersion}` : ""}
          </p>
        )}
        {view.worker.lastDoneAt && (
          <p className="mt-2 text-texto-2">
            Último texto interpretado: {formatLongDate(todayAR(new Date(view.worker.lastDoneAt)))}, {formatTimeAR(view.worker.lastDoneAt)}
          </p>
        )}
        {view.worker.open > 0 && <p className="mt-2 text-texto-2">En cola: {formatInt(view.worker.open)}</p>}
        {view.worker.failed > 0 && <p className="aviso mt-2">Fallaron {formatInt(view.worker.failed)}: están en su comida, en Hoy.</p>}
        {view.worker.tokenExpiresInDays !== null && view.worker.tokenExpiresInDays <= 30 && (
          <p className="aviso mt-2">
            {view.worker.tokenExpiresInDays < 0
              ? "El token de Claude venció."
              : view.worker.tokenExpiresInDays === 0
                ? "El token de Claude vence hoy."
                : view.worker.tokenExpiresInDays === 1
                  ? "El token de Claude vence mañana."
                  : `El token de Claude vence en ${formatInt(view.worker.tokenExpiresInDays)} días.`}{" "}
            Generá otro con claude setup-token.
          </p>
        )}
      </div>

      <h2 className="mx-4 mt-6 mb-1.5 font-dato text-xs text-texto-2">Datos</h2>
      <div className="tarjeta text-[15px] leading-relaxed">
        <p>
          Tabla de composición de alimentos <strong>ARGENFOODS</strong>, Universidad Nacional de Luján (todos los derechos de la UNLu).{" "}
          <a href="https://www.argenfood.unlu.edu.ar/" className="text-acento underline" target="_blank" rel="noreferrer">
            argenfood.unlu.edu.ar
          </a>
          . Uso personal y no comercial. Algunos valores faltantes se dedujeron de las kcal al importar.
        </p>
        <p className="mt-3">
          Productos envasados: <strong>Open Food Facts</strong>, con licencia ODbL.{" "}
          <a href="https://world.openfoodfacts.org/" className="text-acento underline" target="_blank" rel="noreferrer">
            openfoodfacts.org
          </a>
        </p>
        <p className="mt-3">
          Alimentos genéricos traducidos al castellano: <strong>USDA FoodData Central</strong>, de dominio público (CC0). U.S. Department
          of Agriculture, Agricultural Research Service. FoodData Central, SR Legacy (2018).{" "}
          <a href="https://fdc.nal.usda.gov/" className="text-acento underline" target="_blank" rel="noreferrer">
            fdc.nal.usda.gov
          </a>
        </p>
      </div>

      <p className="etiqueta mt-6 text-center">Versión {APP_VERSION}</p>
    </>
  );
}
