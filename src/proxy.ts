import { NextResponse, type NextRequest } from "next/server";
import { checkIdentity } from "@/auth/tailscale";

/** Corta con 403 todo request sin la identidad de Tailscale permitida (ADR-0005). */
export function proxy(request: NextRequest) {
  const identity = checkIdentity(request.headers, {
    ALLOWED_TAILSCALE_LOGIN: process.env.ALLOWED_TAILSCALE_LOGIN,
    DEV_TAILSCALE_LOGIN: process.env.DEV_TAILSCALE_LOGIN,
    NODE_ENV: process.env.NODE_ENV,
  });
  if (!identity.ok) return new NextResponse("Forbidden", { status: 403, headers: { "Cache-Control": "no-store" } });
  return NextResponse.next();
}
