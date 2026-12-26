# ADR-0007 — Los avisos llegan al iPhone por Web Push, desde el worker

**Estado:** Propuesta. Falta el OK del usuario.
**Fecha:** 2026-11-12

## Contexto

El usuario pidió recordatorios en el iPhone (backlog 8, 2026-11-12). Los que vienen prendidos los eligió él: comida sin registrar, agua y resumen semanal listo. El de pesarse existe, pero viene apagado.

Lo que condiciona la decisión:
- **La app es una PWA:** no hay app nativa ni cuenta de desarrollador de Apple. Se instala desde Safari y se abre desde el ícono, por `tailscale serve` en el 8443 ([ADR-0005](0005-acceso-por-tailscale.md)).
- **iOS acepta Web Push en las apps web instaladas desde la versión 16.4.** Lo hace con las APIs estándar: Push API, Notifications API y service worker, y claves VAPID. En Safari sin instalar no hay `PushManager`.
- **Los avisos tienen condiciones:** "no registraste el almuerzo", "vas por debajo de la mitad del agua". Las tiene que evaluar alguien que lea la base. Cuándo se evalúan lo decide el [ADR-0008](0008-tareas-programadas-en-el-worker.md).
- **El worker ya corre siempre** en el servidor, con salida a internet (Anthropic y Healthchecks). La app no sale a internet salvo Open Food Facts.
- **Los avisos no usan Claude:** no gastan cuota.

## Alternativas evaluadas

**A. Web Push estándar con VAPID, enviado desde el worker con la librería `web-push`.**
- **A favor:**
  - es la notificación nativa del iPhone, la que se ve con el teléfono bloqueado, y tocarla abre la app;
  - no suma una app ni una cuenta de terceros;
  - el contenido viaja cifrado de punta a punta (RFC 8291): el servicio de push de Apple ve el momento y el tamaño, no el texto.
- **En contra:**
  - solo anda con la app instalada en la pantalla de inicio;
  - hay comportamientos de iOS que solo se ven en el iPhone (el plan 6 los lista como "a verificar");
  - dos claves nuevas que cuidar: la privada solo en `worker.env`;
  - una salida nueva del servidor a `web.push.apple.com`;
  - el `endpoint` lo manda el cliente, y el worker le hace un POST. Sin una lista de hosts permitidos sería un SSRF.
- **Elegida.**

**B. Un bot de Telegram.**
- **A favor:** simple, confiable, y el aviso de Healthchecks ya va por Telegram.
- **En contra:**
  - el texto de los avisos pasa por los servidores de Telegram, sin cifrar de punta a punta;
  - hace falta un token de bot nuevo;
  - el aviso llega a otra app: el link abre la PWA, pero el aviso no es de la app.

**C. ntfy (propio en el VPS o ntfy.sh) o Pushover.**
- **A favor:** fácil de mandar con un `curl`.
- **En contra:**
  - otra app en el iPhone;
  - en iOS, un ntfy propio reenvía por ntfy.sh para llegar a APNs: un tercero igual;
  - Pushover es pago.

**D. Recordatorios del iPhone o un atajo de Atajos a hora fija.**
- **A favor:** sin servidor, sin claves y sin salida nueva.
- **En contra:** no saben si ya registraste el almuerzo o cuánta agua llevás. Se pierde la condición, que es lo que hace útil al aviso.

**E. Web Push a mano, sin librería:** el cifrado (RFC 8291) y el JWT de VAPID (ES256) con `node:crypto`.
- **A favor:** sin dependencia nueva.
- **En contra:** es criptografía propia para mantener, y fácil de errarle.

## Decisión

**A**, con estos controles:

1. **`web-push` fijada en `3.6.7`** (licencia MPL-2.0), con los tipos `@types/web-push@3.6.4`.
   - La 4.0.0 salió el 2026-11-06, después de dos años sin versiones: se espera y se evalúa aparte. Dependabot la ignora hasta entonces.
   - MPL-2.0 es copyleft por archivo: se usa sin modificar y no obliga a nada sobre el código de la app.
2. **Solo el worker manda.** La app nunca importa `web-push` ni ve la clave privada.
   - **"Mandar un aviso de prueba"** deja un pedido en la base, y el worker lo manda.
3. **Claves VAPID:**
   - las genera `scripts/push-keys.ts` dentro del contenedor `ops`;
   - la privada va a `worker.env` (600) sin pasar por la pantalla;
   - la pública va también a `app.env`, para suscribir el iPhone;
   - el worker comprueba que las dos formen un par;
   - sin claves, la app y el worker siguen andando y Ajustes dice que los avisos no están configurados.
4. **Subject de VAPID:** `https://${APP_ORIGIN_HOST}`, la URL de la app. Así no viaja un email a Apple.
5. **La suscripción es dato no confiable:**
   - el `endpoint` tiene que ser `https`, sin puerto ni usuario, y de un host de la lista: `web.push.apple.com`, `fcm.googleapis.com` o `updates.push.services.mozilla.com`;
   - `p256dh` tiene que ser un punto P-256 válido y `auth`, 16 bytes, en base64url;
   - la acción empieza con `getUser()` y el dominio vuelve a validar todo;
   - el worker revisa el host otra vez antes de cada envío;
   - hay a lo sumo 5 suscripciones: la más vieja sale.
6. **Envío:**
   - TTL de 1 hora: un aviso de almuerzo que llega a las 17 ya no sirve;
   - una suscripción que responde 404 o 410 se borra;
   - en el log van solo el host y el código, nunca el endpoint.
7. **`public/sw.js`:**
   - maneja solo `push` (muestra el aviso) y `notificationclick` (abre o enfoca la URL);
   - no tiene `fetch` ni cache, así la app se comporta igual que sin service worker;
   - solo abre rutas de la app: una URL de otro origen termina en `/`.
8. **La CSP no cambia:** ya permite `worker-src 'self'`.

## Consecuencias

- **Tablas nuevas:** `push_subscriptions` y `app_settings` (los interruptores de cada aviso).
- **Operación:**
  - un paso nuevo en el runbook: generar las claves, copiar la pública y recrear la app y el worker;
  - si se rotan las claves, cada equipo tiene que volver a activar los avisos.
- **Salida nueva:** el worker habla con el servicio de push de Apple. El contenido va cifrado, pero Apple ve cuándo llega un aviso.
- **Solo en la PWA instalada:** fuera de ella, Ajustes dice "Instalá la app en la pantalla de inicio para recibir avisos".
- **Pruebas:**
  - en WebKit headless no hay push real;
  - el envío se prueba con una `web-push` simulada y el service worker, en una VM de Node;
  - lo propio de iOS se verifica a mano en el iPhone.
- **Tocar el aviso abre la app,** que necesita Tailscale (VPN On Demand). El aviso llega igual sin la VPN, porque viene por Apple.
