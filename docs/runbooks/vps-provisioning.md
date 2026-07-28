# Runbook: Aprovisionamiento del VPS de producción (Hostinger)

Guía manual para quien aprovisione el VPS real (tú, o el Operador con acceso al servidor). **No se ejecuta automáticamente** — este entorno de desarrollo no tiene credenciales de acceso al VPS de Hostinger (CLAUDE.md, checkpoint de este módulo).

## 1. Usuario de sistema aislado

Por seguridad (CLAUDE.md sección 8), VERIXC corre bajo un usuario Linux dedicado, separado de otros proyectos en el mismo VPS (Mótrixc, MCD Infinity):

```bash
sudo adduser --disabled-password --gecos "" verixc
sudo usermod -aG docker verixc
sudo su - verixc
```

## 2. Instalar Docker

Seguir la guía oficial (https://docs.docker.com/engine/install/) si el VPS no lo tiene ya instalado a nivel de sistema.

## 3. Clonar y configurar

```bash
git clone <url-del-repo-verixc> /home/verixc/app
cd /home/verixc/app
cp .env.example .env
```

Editar `.env` con valores reales de producción:

- `POSTGRES_USER` = mismo usuario configurado en Postgres (p. ej. `verixc`)
- `POSTGRES_PASSWORD` = contraseña fuerte y única para Postgres
- `POSTGRES_DB` = nombre de la base de datos (p. ej. `verixc`)
- `DATABASE_URL` = **IMPORTANTE**: debe usar `postgres` como host (el nombre del servicio en Docker Compose), no `localhost`. Formato:
  ```
  DATABASE_URL=postgresql://usuario:contraseña@postgres:5432/verixc?schema=public
  ```
- `JWT_ACCESS_SECRET`, `PENDING_AUTH_SECRET`, `TOTP_ENCRYPTION_KEY` = aleatorios de 32+ bytes cada uno (usar `openssl rand -base64 32`)
- `RESEND_API_KEY`, `NOTIFICATION_FROM_EMAIL`, `SUPER_ADMIN_ALERT_EMAIL` = reales

## 4. Nginx externo + SSL

El contenedor `web` de este módulo sirve el frontend y reenvía `/api/` al backend, pero no gestiona TLS. En el VPS: instalar Nginx a nivel de sistema como reverse proxy externo hacia el contenedor `web` (puerto 80), y usar Certbot (`certbot --nginx`) para emitir el certificado y forzar HTTPS. Este paso depende de tener el dominio de VERIXC listo — no aplica todavía en este módulo.

## 5. Levantar el stack

**Importante:** ejecutar estos comandos desde la raíz del repositorio (donde vive el archivo `.env`).

```bash
docker compose --env-file .env -f docker/docker-compose.prod.yml up -d
```

El flag `--env-file .env` es necesario para que Docker Compose cargue las variables de entorno. Esto levanta Postgres, el backend (`api`) y el frontend/Nginx (`web`). La base de datos todavía no tiene tablas en este punto — el backend arranca igual (no consulta el esquema al iniciar), pero cualquier request que toque la base de datos fallará hasta completar el Paso 6.

**Nota de alcance:** las migraciones y el seed del primer Super Admin son pasos manuales, deliberadamente no automatizados todavía. La automatización de este flujo (y el hardening fino de producción en general) se aborda como una fase dedicada, justo antes del despliegue real al VPS — ver CLAUDE.md sección 8.

## 6. Aplicar las migraciones de Prisma (manual)

```bash
docker compose --env-file .env -f docker/docker-compose.prod.yml exec api pnpm --filter api prisma:migrate:deploy
```

Este comando corre `prisma migrate deploy` dentro del contenedor `api` ya en ejecución, aplicando cualquier migración pendiente contra la base de datos de producción (crea tablas, índices, etc.). Es idempotente: correrlo de nuevo en despliegues futuros solo aplica las migraciones nuevas desde el último deploy.

## 7. Crear el primer Super Admin (manual)

```bash
docker compose --env-file .env -f docker/docker-compose.prod.yml exec -e SEED_SUPER_ADMIN_EMAIL=tu-email@dominio.com api node apps/api/dist/prisma/seed-super-admin.js
```

**Guarda la contraseña temporal que imprime la consola — no se muestra de nuevo.** El primer login fuerza el cambio de contraseña y el enrolamiento 2FA.

## 8. Verificación

```bash
curl -I https://tu-dominio.com/api/health
```
Debe responder `200 OK`.
