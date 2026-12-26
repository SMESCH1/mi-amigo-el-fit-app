// Genera las claves VAPID de los avisos (plan 6, ADR-0007). Imprime dos líneas para worker.env.
// ATENCION: nunca correrlo fuera de ese comando: la clave privada sale por stdout. El chequeo de TTY no alcanza (en Git
// Bash, con un pipe o desde la herramienta de un agente no es una terminal) y la privada acabaría en un log o transcript.
// En el servidor, siempre redirigido, así la privada no pasa por la pantalla:
//   docker compose run --rm -T ops node_modules/.bin/tsx scripts/push-keys.ts >> ~/.config/mi-amigo-el-fit/worker.env
import webpush from "web-push";

// Corrido a mano en una terminal, sin redirigir, no imprime nada. Dentro de `compose run -T` la salida nunca es una
// terminal: ahí lo que cuida la privada es el `>>` del runbook.
if (process.stdout.isTTY) {
  console.error("La clave privada no se muestra en pantalla: redirigí la salida a worker.env.");
  process.exit(1);
}

const { publicKey, privateKey } = webpush.generateVAPIDKeys();
process.stdout.write(`VAPID_PUBLIC_KEY=${publicKey}\nVAPID_PRIVATE_KEY=${privateKey}\n`);
