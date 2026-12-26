# Imagen de mi-amigo-el-fit. Se construye con docker compose (compose.yaml).
# Debian y no Alpine: el formato es-AR ("1.436") depende del ICU completo de Node, y better-sqlite3
# trae binarios precompilados para glibc.
FROM node:24-bookworm-slim AS base
# Marca todas las imágenes de la app: sirve para podar solo estas (docker image prune --filter label=...), no las de otros servicios.
LABEL mi-amigo-el-fit="true"
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1 \
    NPM_CONFIG_UPDATE_NOTIFIER=false
# /data es del usuario node (UID 1000): así un volumen nuevo hereda el dueño.
RUN install -d -o node -g node /data

# Dependencias, sin scripts de instalación (HS-57): el único que los tiene es esbuild, de desarrollo,
# y anda sin ellos. better-sqlite3 trae sus binarios en prebuilds/.
FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts

FROM deps AS source
COPY . .

# Operaciones: importar ARGENFOODS y hacer el backup. Se usa con `compose run --rm ops ...`.
FROM source AS ops
ENV DATABASE_PATH=/data/fit.db \
    BACKUP_DIR=/data/backups \
    MIGRATIONS_DIR=/app/drizzle
USER node

# Worker del texto libre (plan 5): claude -p, sin herramientas (ADR-0002).
# Versión fijada, sin actualización automática.
FROM deps AS worker
ARG CLAUDE_CODE_VERSION=2.1.285
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl \
    && rm -rf /var/lib/apt/lists/*
RUN curl -fsSL https://claude.ai/install.sh | bash -s "$CLAUDE_CODE_VERSION" \
    && cp -L /root/.local/bin/claude /usr/local/bin/claude \
    && rm -rf /root/.local /root/.claude /root/.claude.json \
    && /usr/local/bin/claude --version
COPY . .
# HOME en /tmp: el resto del disco es de solo lectura (compose.yaml). Cada llamada a claude usa además un HOME propio.
ENV NODE_ENV=production \
    DATABASE_PATH=/data/fit.db \
    DISABLE_AUTOUPDATER=1 \
    HOME=/tmp
USER node
CMD ["node_modules/.bin/tsx", "scripts/worker.ts"]

# Build de producción. Antes corre los tests en Linux: formato es-AR, binario de better-sqlite3, zona UTC.
FROM source AS build
ARG APP_ORIGIN_HOST
ARG DEPLOYMENT_ID
RUN test -n "$APP_ORIGIN_HOST" || { echo "Falta el build arg APP_ORIGIN_HOST" >&2; exit 1; }
RUN test -n "$DEPLOYMENT_ID" || { echo "Falta el build arg DEPLOYMENT_ID" >&2; exit 1; }
RUN npm test
# La clave se usa en next build y queda dentro del build (guía de self-hosting de Next 16).
# Como secreto de BuildKit no queda en una capa ENV, en el historial ni en los logs.
RUN --mount=type=secret,id=actions_key,required=true \
    NEXT_SERVER_ACTIONS_ENCRYPTION_KEY="$(cat /run/secrets/actions_key)" npm run build

FROM base AS runner
# BACKUP_DIR igual que en ops: Ajustes muestra el último backup de esa carpeta.
ENV NODE_ENV=production \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    DATABASE_PATH=/data/fit.db \
    BACKUP_DIR=/data/backups \
    MIGRATIONS_DIR=/app/drizzle
RUN node -e "const s = new Intl.NumberFormat('es-AR').format(1436); if (s !== '1.436') { console.error('Node sin ICU completo: ' + s); process.exit(1); }"
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
# public/ trae el .wasm del lector de códigos (scripts/copy-zxing-wasm.mjs, en npm run build).
COPY --from=build --chown=node:node /app/public ./public
COPY --from=build --chown=node:node /app/drizzle ./drizzle
# El build falla acá si el file tracing no trajo el binario de better-sqlite3 para Linux
# (el standalone solo se probó en Windows): mejor que un contenedor que reinicia en loop.
RUN node -e "new (require('better-sqlite3'))(':memory:').close()"
USER node
EXPOSE 3000
CMD ["node", "server.js"]
