import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";

/**
 * CSP sin nonce: con Cache Components el shell de cada página se prerenderiza en el build y no
 * puede llevar un nonce por request (guía de CSP de Next 16, "Without Nonces"). Por eso
 * script-src necesita 'unsafe-inline' para los scripts inline de React Server Components.
 * Todo sale de la app: next/font baja las fuentes en el build y Open Food Facts se consulta
 * desde el servidor.
 */
const contentSecurityPolicy = [
  "default-src 'self'",
  // 'wasm-unsafe-eval' deja compilar WebAssembly (el lector de códigos) y no habilita eval.
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
  // Los <script> inline de RSC necesitan 'unsafe-inline', pero los handlers inline (onerror=…) no:
  // React no los renderiza en el servidor, y bloquearlos corta el payload típico de una inyección de HTML.
  "script-src-attr 'none'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self'",
  "connect-src 'self'",
  "manifest-src 'self'",
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

/**
 * Headers de seguridad (HS-40 de hardening-seguridad). En desarrollo no van la CSP ni HSTS:
 * el HMR de next dev usa eval y websockets, y la app corre en http://localhost.
 */
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(), payment=()" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  ...(isDev
    ? []
    : [
        { key: "Content-Security-Policy", value: contentSecurityPolicy },
        // Sin includeSubDomains ni preload: ts.net es de Tailscale.
        { key: "Strict-Transport-Security", value: "max-age=63072000" },
      ]),
];

/**
 * Host público detrás de tailscale serve (<host>.<tailnet>.ts.net:8443). Lo pasa el build de Docker.
 * El chequeo de Origin es la única defensa contra CSRF de las server actions: tailscale serve le pone la
 * identidad del usuario a cualquier request de sus equipos. Un comodín (*.ts.net) aceptaría cualquier nodo.
 */
const appOriginHost = process.env.APP_ORIGIN_HOST?.trim() || undefined;
if (appOriginHost && !/^[a-z0-9.-]+(:\d{1,5})?$/i.test(appOriginHost)) {
  throw new Error(`APP_ORIGIN_HOST inválido: "${appOriginHost}". Va host[:puerto], sin esquema ni comodines.`);
}

/** Commit desplegado (build arg DEPLOYMENT_ID). Next lo pone crudo en las URLs de los assets y en un header. */
const deploymentId = process.env.DEPLOYMENT_ID?.trim() || undefined;
if (deploymentId && !/^[A-Za-z0-9_-]{1,64}$/.test(deploymentId)) {
  throw new Error(`DEPLOYMENT_ID inválido: "${deploymentId}".`);
}

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  // Con un deploymentId, un cliente con assets de un build anterior recarga la página entera.
  deploymentId,
  cacheComponents: true,
  partialPrefetching: true,
  experimental: {
    serverActions: {
      // tailscale serve reenvía el host público; si una versión dejara de hacerlo, las acciones fallarían por CSRF.
      allowedOrigins: appOriginHost ? [appOriginHost] : [],
    },
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
