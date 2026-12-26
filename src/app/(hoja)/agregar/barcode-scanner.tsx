"use client";

import { useEffect, useId, useRef, useState, type ChangeEvent } from "react";
import type { Meal } from "@/db/schema";
import { RETAIL_FORMATS } from "@/foods/barcode";
import { resolveBarcodeAction } from "@/server/actions/barcode";
import { ActionMessage } from "@/ui/components/action-message";
import { useActionForm } from "@/ui/use-action-form";

/** El .wasm lo sirve la app (scripts/copy-zxing-wasm.mjs): sin CDN, la CSP no se abre a otro origen. */
const WASM_PATH = "/zxing/zxing_reader.wasm";
const SCAN_EVERY_MS = 250;
const READER_OPTIONS = { formats: [...RETAIL_FORMATS], tryHarder: true, maxNumberOfSymbols: 1 };

type CameraState = "starting" | "on" | "off" | "paused" | "error";

const STATUS: Record<CameraState, string> = {
  starting: "Abriendo la cámara…",
  on: "Apuntá al código de barras",
  off: "Sin cámara: sacá una foto del código o escribilo",
  paused: "La cámara se cerró",
  error: "No se pudo cargar el lector. Escribí el código o probá de nuevo.",
};

/**
 * 1920×1080 como ideal, no como exigencia. Sin pedir nada, WebKit da 640×480, y un EAN-13 a la distancia
 * de foco queda con alrededor de un píxel por barra.
 */
const VIDEO: MediaTrackConstraints = { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 } };

/**
 * Franja del cuadro que se decodifica: el centro, donde está el recuadro guía, con margen. Se reduce a lo
 * sumo a 1280 px de ancho: con 1920×1080 en horizontal la franja mide 1728 px y pasa a 1280 (74 %); en
 * vertical mide 972 y no se toca. Cada lectura corre en el hilo principal, cada 250 ms: menos píxeles,
 * menos tiempo.
 */
const BAND = { x: 0.05, y: 0.2, width: 0.9, height: 0.6 };
const MAX_DECODE_WIDTH = 1280;

/** Un solo objeto: prepareZXingModule compara las overrides y, si cambian, descarta el módulo y recompila el wasm. */
const ZXING_OVERRIDES = {
  locateFile: (path: string, prefix: string) => (path.endsWith(".wasm") ? WASM_PATH : prefix + path),
};

type ReadBarcodes = (typeof import("zxing-wasm/reader"))["readBarcodes"];

let readerPromise: Promise<ReadBarcodes> | null = null;

/**
 * El lector pesa alrededor de 1 MB: se carga recién en esta pestaña, y una sola vez por sesión de la app.
 * Si falla (sin red, por ejemplo), no queda nada guardado y el próximo intento lo vuelve a bajar. zxing-wasm
 * guarda la promesa del módulo aunque se rechace: por eso se purga.
 */
function loadReader() {
  readerPromise ??= import("zxing-wasm/reader")
    .then(async (zxing) => {
      try {
        await zxing.prepareZXingModule({ overrides: ZXING_OVERRIDES, fireImmediately: true });
      } catch (err) {
        zxing.purgeZXingModule();
        throw err;
      }
      return zxing.readBarcodes;
    })
    .catch((err: unknown) => {
      readerPromise = null;
      throw err;
    });
  return readerPromise;
}

/**
 * Escanear (spec 6.4). La cámara se abre solo acá y se apaga antes de navegar o si la app pasa a segundo
 * plano: en la PWA instalada, WebKit corta el stream al cambiar de ruta (WebKit 215884 y 212040).
 * Sin cámara, una foto del código o el código tipeado hacen lo mismo.
 */
export function BarcodeScanner({ date, meal }: { date: string; meal: Meal }) {
  const { state, pending, onSubmit } = useActionForm(resolveBarcodeAction);
  const formRef = useRef<HTMLFormElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [camera, setCamera] = useState<CameraState>("starting");
  const [session, setSession] = useState(0);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  /** Pausa la cámara de la sesión en curso. La foto la usa antes de abrir la cámara de iOS. */
  const pauseCameraRef = useRef<() => void>(() => {});
  const codeId = useId();

  function submitCode(code: string) {
    if (!codeRef.current || !formRef.current) return;
    codeRef.current.value = code;
    formRef.current.requestSubmit();
  }

  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer: number | undefined;
    let stopped = false;
    const stop = () => {
      stopped = true;
      window.clearInterval(timer);
      stream?.getTracks().forEach((track) => track.stop());
      stream = null;
    };
    /**
     * Apaga la cámara y deja el estado. Toda salida pasa por acá y marca `stopped`: si no, pasar a segundo
     * plano sin cámara la mostraría como "La cámara se cerró". Si la sesión ya terminó, no toca nada.
     */
    const halt = (next: CameraState) => {
      if (stopped) return;
      stop();
      setCamera(next);
    };

    async function start() {
      if (!navigator.mediaDevices?.getUserMedia) return halt("off");
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: VIDEO, audio: false });
      } catch {
        return halt("off");
      }
      const video = videoRef.current;
      if (stopped || !video) {
        stop();
        return;
      }
      // iOS corta la cámara si la toma otra cosa (una llamada, Siri, otra app): stop() no dispara "ended".
      for (const track of stream.getVideoTracks()) track.addEventListener("ended", () => halt("paused"));
      video.srcObject = stream;
      await video.play().catch(() => {});
      if (stopped) return;
      setCamera("on");
      let read: ReadBarcodes;
      try {
        read = await loadReader();
      } catch {
        return halt("error");
      }
      if (stopped) return;
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d", { willReadFrequently: true });
      let busy = false;
      timer = window.setInterval(async () => {
        if (busy || stopped || !context || video.videoWidth === 0) return;
        busy = true;
        try {
          const sx = Math.round(video.videoWidth * BAND.x);
          const sy = Math.round(video.videoHeight * BAND.y);
          const sw = Math.round(video.videoWidth * BAND.width);
          const sh = Math.round(video.videoHeight * BAND.height);
          const scale = Math.min(1, MAX_DECODE_WIDTH / sw);
          canvas.width = Math.round(sw * scale);
          canvas.height = Math.round(sh * scale);
          context.drawImage(video, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
          const results = await read(context.getImageData(0, 0, canvas.width, canvas.height), READER_OPTIONS);
          const hit = results.find((result) => result.isValid);
          if (hit && !stopped) {
            // Si la acción falla (sin red, por ejemplo), queda "Abrir la cámara" para volver a escanear.
            halt("paused");
            submitCode(hit.text);
          }
        } catch {
          halt("error");
        } finally {
          busy = false;
        }
      }, SCAN_EVERY_MS);
    }

    const onVisibility = () => {
      if (document.visibilityState === "hidden") halt("paused");
    };
    document.addEventListener("visibilitychange", onVisibility);
    pauseCameraRef.current = () => halt("paused");
    start().catch(() => halt("error"));
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      stop();
    };
  }, [session]);

  async function onPhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setPhotoError(null);
    setPhotoBusy(true);
    try {
      let read: ReadBarcodes;
      try {
        read = await loadReader();
      } catch {
        setPhotoError("No se pudo cargar el lector. Escribí el código.");
        return;
      }
      const hit = (await read(file, READER_OPTIONS)).find((result) => result.isValid);
      if (hit) submitCode(hit.text);
      else setPhotoError("No encontré un código en la foto. Probá más de cerca o escribilo.");
    } catch {
      setPhotoError("No se pudo leer la foto. Escribí el código.");
    } finally {
      setPhotoBusy(false);
    }
  }

  // Un solo status: lo que está pasando ahora le gana al estado de la cámara.
  let status = STATUS[camera];
  if (photoBusy) status = "Leyendo la foto…";
  if (pending) status = "Buscando el código…";
  const canReopen = (camera === "paused" || camera === "error") && !pending && !photoBusy;

  return (
    <div className="flex flex-col gap-3">
      {camera !== "off" && (
        <div className="relative overflow-hidden rounded-[10px] bg-[var(--tinta)]">
          <video ref={videoRef} muted playsInline aria-hidden="true" className="aspect-[4/3] w-full object-cover" />
          <div aria-hidden="true" className="absolute inset-x-[10%] top-1/2 h-[32%] -translate-y-1/2 rounded-lg border-2 border-white/70" />
        </div>
      )}
      <p role="status" className="etiqueta">
        {status}
      </p>
      {canReopen && (
        <button
          type="button"
          onClick={() => {
            setCamera("starting");
            setSession((s) => s + 1);
          }}
          className="boton-suave"
        >
          Abrir la cámara
        </button>
      )}
      {/* El input va adentro del label: así el label muestra el foco del teclado (has-[:focus-visible]). */}
      <label className="boton-suave w-full has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-acento">
        Sacar una foto del código
        <input
          type="file"
          accept="image/*"
          capture="environment"
          // Con la cámara del escáner y la de la foto abiertas a la vez, iOS puede trabarse.
          onClick={() => pauseCameraRef.current()}
          onChange={onPhoto}
          className="sr-only"
        />
      </label>
      {photoError && (
        <p role="alert" className="aviso text-[15px]">
          {photoError}
        </p>
      )}
      <form ref={formRef} onSubmit={onSubmit} className="tarjeta flex flex-col gap-3">
        <input type="hidden" name="fecha" value={date} />
        <input type="hidden" name="comida" value={meal} />
        <div>
          <label htmlFor={codeId} className="etiqueta">
            Código de barras
          </label>
          <input ref={codeRef} id={codeId} name="codigo" inputMode="numeric" autoComplete="off" className="campo mt-1 font-dato" />
        </div>
        <button disabled={pending} className="boton">
          Buscar código
        </button>
        <ActionMessage state={state} />
      </form>
    </div>
  );
}
