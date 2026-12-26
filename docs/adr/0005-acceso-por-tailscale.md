# ADR-0005 — Acceso solo por Tailscale, con la identidad de `tailscale serve`

**Estado:** Aceptada. Confirmada por el usuario el 2026-11-10.
**Fecha:** 2026-11-10

## Contexto

La app guarda datos de salud de un solo usuario y corre en el servidor, que no tiene puertos abiertos en el router (modelo Zero Trust de la red de casa). El iPhone ya está en la tailnet, y otro proyecto propio usa el mismo esquema. La PWA necesita HTTPS: el service worker y la cámara solo funcionan en un contexto seguro.

## Alternativas evaluadas

**A. Solo Tailscale, con `tailscale serve`.** Da HTTPS con un certificado ts.net y agrega el header `Tailscale-User-Login` en cada request. A favor: nada expuesto a internet y no hace falta pantalla de login. En contra: sin la VPN activa, la app no carga; el nombre de la máquina queda en los logs públicos de Certificate Transparency. **Elegida.**

**B. Pública con login (passkeys)**, vía Cloudflare Tunnel. A favor: anda sin VPN. En contra: superficie de ataque expuesta a internet, auth real que construir y hardening completo para un único usuario.

**C. Solo Tailscale, con passkeys además del header.** Defensa en profundidad, pero suma trabajo de auth en la v1 sin un riesgo concreto que lo justifique, porque la tailnet tiene un solo usuario.

## Decisión

**A.**
- El contenedor publica el puerto solo en `127.0.0.1:3100`, así que nadie puede llegar a la app salteándose `tailscale serve` y falsificar el header. Es el 3100 porque el 3000 del servidor lo usa otro servicio (medido el 2026-11-10).
- La app responde 403 si `Tailscale-User-Login` falta o no coincide con `ALLOWED_TAILSCALE_LOGIN`.
- El servicio escucha en el puerto 8443 de `tailscale serve`.

## Consecuencias

- En el iPhone hay que configurar Tailscale con VPN On Demand.
- **El header es confiable solo si `tailscale serve` es el único camino al puerto.** Otros contenedores de la misma red de Docker o procesos locales podrían mandarlo falsificado, así que la app va en una red de Docker propia (plan 3).
- **Verificado en el servidor el 2026-11-11** (Tailscale 1.104.5, plan 3, Task 9):
  - **`tailscale serve` reemplaza el header:** un request desde la notebook con `Tailscale-User-Login: otra@example.com` entra con la identidad real de la notebook (200). Si el header se combinara con el del cliente, daría 403.
  - **Nodos etiquetados:** desde el VPS (`tag:vps`), el 8443 y el 3100 del servidor están cerrados por las reglas de la tailnet.
  - **Puerto local:** el 3100 no responde por la IP de Tailscale (solo escucha en `127.0.0.1`).
  - **Funnel:** está apagado ("tailnet only").
- **Atajo de desarrollo.** `DEV_TAILSCALE_LOGIN` reemplaza al header solo con `NODE_ENV=development`. En producción `NODE_ENV` es `production` y esa variable no se define.
- Si algún día se suma otro usuario a la tailnet, el allowlist sigue protegiendo la app. Si la app se expone fuera de Tailscale, hace falta auth propia (alternativa B o C) y un ADR nuevo.
