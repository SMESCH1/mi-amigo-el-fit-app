# ADR-0003 — Next.js + TypeScript + SQLite (Drizzle)

**Estado:** Aceptada. Confirmada por el usuario el 2026-11-10 (dejó la elección a Claude y aprobó la propuesta).
**Fecha:** 2026-11-10

## Contexto

PWA para el iPhone, un usuario, v1 en una o dos semanas, y mantenimiento a cargo del usuario con asistentes de código. Corre en Docker en el servidor ([ADR-0001](0001-host-servidor-propio.md)).

## Alternativas evaluadas

**A. Next.js (App Router) + TypeScript + SQLite con Drizzle y better-sqlite3**, en una imagen. La app y el worker son la misma imagen con distinto comando. A favor: un lenguaje y un proyecto; las server actions ahorran escribir una API aparte; el ecosistema es el que mejor conocen los asistentes de código; SQLite hace que el backup sea copiar un archivo. En contra: `next build` es pesado para el servidor (se construye en la notebook) y el framework trae más de lo que la app usa. **Elegida.**

**B. FastAPI + React (Vite).** A favor: Python es más cómodo para la parte de datos y LLM. En contra: dos proyectos, dos lenguajes y una API que diseñar a mano.

**C. Vite + React y un backend chico en Hono.** A favor: más liviano. En contra: hay que armar lo que Next.js resuelve (routing, server actions, PWA), y la v1 tiene poco tiempo.

**Base de datos:** Postgres se descartó. Para un usuario y un proceso de escritura a la vez, SQLite alcanza, no suma un contenedor y simplifica el backup.

## Decisión

**A.**

## Consecuencias

- El worker usa la misma capa `db` que la app. SQLite en modo WAL tolera un lector y un escritor concurrentes sin problema a esta escala.
- El importador de ARGENFOODS lee los `.xls` con SheetJS 0.20.x, desde `cdn.sheetjs.com`. La versión de npm (0.18.5) está abandonada y tiene CVEs.
- Imagen basada en `node:24-bookworm-slim` con salida `standalone`.
