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

Editar `.env` con valores reales de producción: `POSTGRES_PASSWORD` fuerte y único; `JWT_ACCESS_SECRET`, `PENDING_AUTH_SECRET` y `TOTP_ENCRYPTION_KEY` aleatorios de 32+ bytes cada uno; `RESEND_API_KEY`, `NOTIFICATION_FROM_EMAIL`, `SUPER_ADMIN_ALERT_EMAIL` reales.

## 4. Nginx externo + SSL

El contenedor `web` de este módulo sirve el frontend y reenvía `/api/` al backend, pero no gestiona TLS. En el VPS: instalar Nginx a nivel de sistema como reverse proxy externo hacia el contenedor `web` (puerto 80), y usar Certbot (`certbot --nginx`) para emitir el certificado y forzar HTTPS. Este paso depende de tener el dominio de VERIXC listo — no aplica todavía en este módulo.

## 5. Levantar el stack

```bash
docker compose -f docker/docker-compose.prod.yml up -d
```

El stack levantará automáticamente un servicio `migrations` que aplica las migraciones de Prisma (crea tablas, índices, etc.) antes de iniciar la app API. El servicio `migrations` se ejecuta una sola vez y se detiene cuando completa.

Verificar que las migraciones completaron exitosamente (el servicio `migrations` debe estar en estado `Exited` con código 0):

```bash
docker compose -f docker/docker-compose.prod.yml ps migrations
```

## 6. Crear el primer Super Admin

```bash
docker compose -f docker/docker-compose.prod.yml exec -e SEED_SUPER_ADMIN_EMAIL=tu-email@dominio.com api bash -c 'DATABASE_URL=$(echo $DATABASE_URL | sed "s|localhost|postgres|g") && node apps/api/dist/prisma/seed-super-admin.js'
```

**Guarda la contraseña temporal que imprime la consola — no se muestra de nuevo.** El primer login fuerza el cambio de contraseña y el enrolamiento 2FA.

## 7. Verificación

```bash
curl -I https://tu-dominio.com/api/health
```
Debe responder `200 OK`.
