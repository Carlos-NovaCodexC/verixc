# VERIXC

Plataforma de campañas promocionales verificables mediante blockchain y loterías oficiales.

"La transparencia no se promete, se verifica."

Ver `CLAUDE.md` para las reglas de desarrollo del proyecto, `docs/decisiones-2026-12.md` para las decisiones vigentes y `docs/historial/` para los specs y planes de los módulos 1–9.

## Estructura

- `apps/api` — backend NestJS (Clean Architecture por capas dentro de cada módulo de feature).
- `apps/web` — frontend React + Vite + Tailwind, PWA.
- `packages/shared` — tipos compartidos entre backend y frontend.
- `packages/config` — configuración compartida de TypeScript/ESLint/Prettier.
- `docker/` — Dockerfiles y Docker Compose (desarrollo y producción).
- `docs/runbooks/` — procedimientos operativos manuales (p. ej. aprovisionamiento del VPS).

## Desarrollo local

```bash
pnpm install
pnpm --filter shared build
cp .env.example .env
docker compose --env-file .env -f docker/docker-compose.dev.yml up -d
pnpm dev
```

Backend: http://localhost:3000 — Frontend: http://localhost:5173

## Crear el primer Super Admin

```bash
SEED_SUPER_ADMIN_EMAIL=tu-email@verixc.local pnpm --filter api seed:super-admin
```
Guarda la contraseña temporal impresa en consola — no se vuelve a mostrar. El primer login exige cambiarla y enrolar 2FA (TOTP), sin excepción.

## Tests

```bash
# Backend (unitarios + integración + e2e HTTP)
pnpm --filter api test
pnpm --filter api test:e2e

# Frontend (componentes/hooks)
pnpm --filter web test

# Frontend (e2e en navegador real — requiere el stack de dev corriendo)
pnpm --filter web test:e2e
```

## Producción

Ver `docs/runbooks/vps-provisioning.md` para el aprovisionamiento manual del VPS. `docker/docker-compose.prod.yml` levanta Postgres, el backend, y Nginx (sirve el frontend y hace reverse proxy a `/api/`).
