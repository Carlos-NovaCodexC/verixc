# Módulo 1: Fundación técnica — Diseño

- **Fecha:** 2026-07-27
- **Estado:** Aprobado — listo para `writing-plans`
- **Módulo:** 1 de 10 (ver CLAUDE.md, sección 7 — orden de construcción)
- **Depende de:** nada (primer módulo, proyecto en blanco)
- **Módulos futuros que dependen de este:** todos (2–10)

## 1. Objetivo del módulo

Establecer la base técnica sobre la que se construirán los demás módulos de VERIXC:

- Estructura de repositorio (monorepo), backend (NestJS + TypeScript), frontend (React + Vite + TypeScript + Tailwind, PWA), base de datos (PostgreSQL + Prisma), contenerización (Docker).
- Autenticación de Super Administrador y Operador con 2FA (TOTP) obligatorio desde el día uno, sin excepción (CLAUDE.md, sección 5).
- Arquitectura interna (Clean Architecture + SOLID + Feature-Based Structure) que sirva de patrón para todos los módulos siguientes.

Fuera de este objetivo: cualquier lógica de dominio de negocio (campañas, eventos, órdenes, pagos, sorteos, wallets). Ver sección 9, "Fuera de alcance".

## 2. Contexto relevante

- Proyecto en blanco: sin repositorio git, sin código, solo `CLAUDE.md`, `VERIXC.docx` (spec funcional) y `VERIXC - GUÍA DE IDENTIDAD VISUAL V1.0.docx`.
- `VERIXC.docx` (spec funcional original) solo contempla los roles "Público" y "Super Administrador". El rol **Operador** es una adición posterior de `CLAUDE.md` (sección 5) — se toma `CLAUDE.md` como fuente de verdad vigente, así que Operador se implementa desde este módulo.
- Principio rector del proyecto: "la transparencia no se promete, se verifica" — no aplica directamente a este módulo (sin lógica de auditoría pública todavía), pero condiciona el estándar de rigor de todo lo que se construye.

## 3. Decisiones tomadas con el usuario (umbral de la sección 3 de CLAUDE.md)

Estas son las únicas decisiones que requirieron aprobación explícita, por caer en seguridad, dinero o dependencias externas nuevas:

| Decisión | Opción elegida |
|---|---|
| Estrategia de sesión/token | JWT de acceso (15 min) + refresh token rotativo, revocable en DB. Sin Redis. |
| Modelo de cuentas Super Admin / recuperación 2FA | Un solo Super Admin en el MVP + 10 códigos de respaldo de un solo uso al enrolar 2FA. Sin códigos → recuperación manual a nivel de base de datos (no expuesta como función del sistema). |
| Canal de alerta para eventos de alto riesgo (uso de código de respaldo, reuso de refresh token) | Proveedor transaccional de email, tier gratuito (ej. Resend/Postmark/Brevo), vía un `NotificationPort` genérico reutilizable por el módulo 6. |

Ajustes adicionales aprobados sobre el diseño propuesto:

- Índices en `RefreshToken.tokenHash`, `RefreshToken.userId`, e índice compuesto en `AuditLog(entityType, entityId)`.
- `stepUpToken` de un solo uso (se invalida inmediatamente al usarse, no solo por expiración de tiempo).
- Notificación automática (vía el `NotificationPort`) en dos eventos de alto riesgo: uso de código de respaldo, y detección de reuso de un refresh token ya rotado/revocado.
- Super Admin puede resetear la contraseña de una cuenta Operador (genera temporal, fuerza cambio en el próximo login) — cubre el olvido de contraseña, caso distinto a la pérdida del dispositivo TOTP (ya cubierta por códigos de respaldo).

Todas las demás decisiones de este documento son internas, reversibles, y sin impacto en seguridad/dinero/datos públicos — fueron decididas directamente y se documentan con su razonamiento breve a continuación.

## 4. Arquitectura general y estructura de repos

**Monorepo** con **pnpm workspaces** (decisión interna: un repo simplifica coordinar cambios que tocan backend y frontend a la vez, algo frecuente dado el orden de construcción por módulos de CLAUDE.md).

```
verixc/
├── apps/
│   ├── api/                 # NestJS backend
│   └── web/                 # React + Vite + Tailwind (PWA)
├── packages/
│   ├── shared/               # tipos/DTOs/enums compartidos backend↔frontend
│   └── config/                # eslint/tsconfig/prettier compartidos
├── docker/                    # Dockerfiles + docker-compose (dev y prod)
├── docs/superpowers/           # specs y planes (Superpowers)
├── VERIXC.docx
├── VERIXC - GUÍA DE IDENTIDAD VISUAL V1.0.docx
└── CLAUDE.md
```

## 5. Backend — Clean Architecture + SOLID + Feature-Based Structure

Cada feature module de NestJS se organiza en capas internas, combinando ambas reglas de CLAUDE.md sin contradicción:

```
apps/api/src/
  modules/
    auth/
      domain/            # entidades, interfaces de repositorio (puertos) — sin dependencias de framework/Prisma
      application/       # casos de uso (login, verify-2fa, refresh, enroll-totp, step-up...), DTOs
      infrastructure/    # implementación Prisma, adaptador TOTP (otplib), adaptador JWT, adaptador de notificaciones
      presentation/       # controllers, guards, decorators
      auth.module.ts
    users/                # gestión de cuentas Super Admin / Operador
      domain/ · application/ · infrastructure/ · presentation/
    audit/                # log de auditoría inmutable
      domain/ · application/ · infrastructure/ · presentation/
  shared/                 # guards, decorators (@Roles), filtros, pipes, interceptors comunes
  core/                   # bootstrap, ConfigModule, PrismaService
  main.ts
```

Regla de dependencia (Inversión de Dependencias, SOLID): `application` depende solo de las interfaces de `domain`, nunca de Prisma directamente; `infrastructure` implementa esas interfaces. Esto aísla la lógica de negocio del framework y del ORM.

**Roles:** enum simple (`SUPER_ADMIN`, `OPERATOR`) + `RolesGuard` de NestJS con decorator `@Roles(...)`. Con solo 2 roles fijos por reglas de negocio, un sistema de permisos dinámico sería sobre-ingeniería (YAGNI).

## 6. Modelo de datos (Prisma)

Solo lo necesario para auth/roles/auditoría — campañas, eventos, órdenes, wallets llegan en módulos posteriores.

```prisma
enum Role {
  SUPER_ADMIN
  OPERATOR
}

model User {
  id            String   @id @default(uuid())
  email         String   @unique
  passwordHash  String
  role          Role
  totpSecret    String?  // cifrado con AES-256-GCM (clave en variable de entorno)
  totpEnabled   Boolean  @default(false)
  mustChangePassword Boolean @default(false)
  isActive      Boolean  @default(true)
  lastLoginAt   DateTime?
  createdAt     DateTime @default(now())
  updatedAt     DateTime @updatedAt

  backupCodes   BackupCode[]
  refreshTokens RefreshToken[]
}

model BackupCode {
  id        String    @id @default(uuid())
  userId    String
  user      User      @relation(fields: [userId], references: [id])
  codeHash  String
  usedAt    DateTime?
  createdAt DateTime  @default(now())
}

model RefreshToken {
  id        String    @id @default(uuid())
  userId    String
  user      User      @relation(fields: [userId], references: [id])
  tokenHash String
  expiresAt DateTime
  revokedAt DateTime?
  ip        String?
  userAgent String?
  createdAt DateTime  @default(now())

  @@index([tokenHash])
  @@index([userId])
}

model AuditLog {
  id            String   @id @default(uuid())
  actorUserId   String?
  action        String
  entityType    String
  entityId      String?
  ip            String?
  userAgent     String?
  metadata      Json?
  createdAt     DateTime @default(now())

  @@index([entityType, entityId])
}
```

`AuditLog` es inmutable a nivel de aplicación: ningún repositorio expone update/delete sobre esta entidad (CLAUDE.md, sección 5: "nunca sobrescribir registros").

`totpSecret` se cifra (no se hashea, porque TOTP necesita el secreto en texto reversible para verificar códigos) con AES-256-GCM y una clave de entorno. No es una decisión con trade-offs reales — es la práctica correcta estándar para un secreto reversible, se documenta sin haber requerido pregunta.

## 7. Autenticación y 2FA

**Bootstrapping del primer Super Admin:** nadie puede crear al primer admin vía API (solo un Super Admin puede crear cuentas). Se resuelve con un script de seed/CLI (`pnpm seed:super-admin`), ejecutado manualmente una sola vez durante el despliegue — no expuesto como endpoint HTTP. Crea la cuenta con contraseña temporal y `totpEnabled: false`; el primer login fuerza el enrolamiento 2FA.

**Login en dos pasos** (nunca uno solo si 2FA está activo, y siempre lo está tras el enrolamiento):

1. `POST /auth/login` (email + password). Si las credenciales son válidas, emite un `pendingAuthToken` de un solo propósito (~5 min de vida). El resto de la respuesta depende del estado de la cuenta, evaluado en este orden:
   - Si `mustChangePassword = true` (cuenta con contraseña temporal por reset de Super Admin): "requiere cambio de contraseña".
   - Si no, y `totpEnabled = false`: "requiere enrolamiento 2FA".
   - Si no: "requiere código 2FA".
   No existe camino para saltarse ningún gate pendiente, ni siquiera una vez.
2. Si aplica, `POST /auth/password/change` (con `pendingAuthToken` + nueva contraseña) — limpia `mustChangePassword` y continúa al siguiente gate pendiente (enrolamiento o verificación 2FA).
3. `POST /auth/2fa/verify` (con `pendingAuthToken` + código TOTP, o código de respaldo). Válido → emite `accessToken` (JWT, 15 min) + `refreshToken` (opaco, hasheado en DB, rotativo, cookie `httpOnly`/`Secure`/`SameSite=Strict`).

**Reset de contraseña por Super Admin (cuenta Operador):** `POST /users/:id/reset-password` (solo `SUPER_ADMIN`, sobre cuentas `OPERATOR`) genera una contraseña temporal, marca `mustChangePassword = true`, y **revoca todos los refresh tokens activos de esa cuenta** (la contraseña anterior pudo estar comprometida, así que cualquier sesión existente se cierra). Cubre el olvido de contraseña del Operador — caso distinto a la pérdida del dispositivo TOTP (ya cubierta por códigos de respaldo, sección de enrolamiento). Se registra en `AuditLog` (actor = Super Admin, entidad = el Operador afectado).

**Enrolamiento TOTP:** `POST /auth/2fa/enroll` genera secreto (librería `otplib`) y devuelve QR + secreto en texto. `POST /auth/2fa/enroll/confirm` con el primer código válido → activa `totpEnabled`, genera y muestra los 10 códigos de respaldo **una sola vez** (hasheados en DB desde ese momento).

**Refresh y revocación:**

- `POST /auth/refresh`: valida el refresh token contra DB (no revocado, no expirado) → rota: invalida el actual, emite uno nuevo.
- **Detección de reuso**: si se presenta un refresh token ya rotado/revocado, se interpreta como señal de robo → se revocan todos los refresh tokens del usuario, se registra en `AuditLog` como evento de seguridad, **y se dispara una notificación automática vía `NotificationPort`**.
- `POST /auth/logout`: revoca el refresh token actual.
- `POST /auth/sessions/revoke-all`: revoca todos los refresh tokens del usuario.

**Uso de código de respaldo:** además de completar el login, se registra en `AuditLog` y **dispara notificación automática vía `NotificationPort`** (evento de alto riesgo, indica posible pérdida del dispositivo TOTP).

**Step-up auth (primitivo genérico, sin consumidores en este módulo):** decorator `@RequireStepUp()` + `POST /auth/step-up/verify`, re-valida un código TOTP dentro de una sesión ya autenticada y devuelve un `stepUpToken` de corta vida (~2 min) **y de un solo uso** (se invalida inmediatamente tras su primer uso, no solo por expiración). No lo consume nada todavía — CLAUDE.md sección 5 exige re-pedir 2FA exacto al cambiar wallet receptora (módulo 6); construir el primitivo ahora evita retrabajo. Pieza pequeña y genérica, no adelanta funcionalidad de wallets (no viola YAGNI).

**Rate limiting:** `@nestjs/throttler` en `/auth/login` y `/auth/2fa/verify` — 5 intentos, luego backoff exponencial. Todo intento (éxito o fallo) se registra en `AuditLog`.

**Password:** hash `argon2id` (librería `argon2`), mínimo 12 caracteres, sin rotación forzada periódica (no recomendada por guías NIST vigentes).

## 8. Notificaciones (`NotificationPort`)

Puerto genérico en `domain` (interfaz), implementado en `infrastructure` con un adaptador de email vía proveedor transaccional (tier gratuito — Resend/Postmark/Brevo, a definir la marca concreta en el plan de implementación, sin impacto de diseño). El módulo 6 extenderá este puerto con adaptadores WhatsApp/Telegram cuando construya el canal de soporte configurable, sin tocar el código que ya dispara las notificaciones.

Eventos que disparan notificación en este módulo:

- Uso de un código de respaldo.
- Reuso detectado de un refresh token ya rotado/revocado.

## 9. Frontend (React + Vite + TypeScript + Tailwind, PWA)

```
apps/web/src/
  features/
    auth/
      screens/      # Login, ChangePassword (forzado), EnrollTotp, VerifyTotp, BackupCodesReveal
      components/
      hooks/         # useAuth, useLogin, etc.
      api/           # cliente HTTP tipado (usa los DTOs de packages/shared)
    users/            # gestión de cuentas Operador (Super Admin: crear/desactivar/resetear contraseña)
  shared/              # layout, guards de ruta, componentes UI base
  app/                 # router, providers (React Query, etc.)
```

- **TanStack Query** para estado de servidor. Access token en memoria (nunca en `localStorage`); refresh token en cookie `httpOnly`/`Secure`/`SameSite=Strict` puesta por el backend — mitiga robo por XSS. Consecuencia directa de la arquitectura de sesión ya aprobada, no reabre esa decisión.
- **Guard de rutas:** no autenticado → `/login`; contraseña temporal pendiente → `/change-password` (forzado, sin salida); autenticado sin 2FA → `/2fa/enroll` (forzado, sin salida); en 2FA pendiente → `/2fa/verify`; autenticado completo → app.
- Pantallas de este módulo: Login, cambio de contraseña forzado, Enroll 2FA, Verify 2FA, revelado de códigos de respaldo, shell autenticado vacío (placeholder de dashboard, contenido real en módulos futuros), gestión básica de usuarios Operador (crear/desactivar/resetear contraseña) para Super Admin.
- **Tokens de marca de la Guía V1.0 aplicados desde ya** en el tema de Tailwind (modo oscuro exclusivo, paleta exacta tal como está documentada) — no se proponen alternativas, así que no requiere aprobación aparte de la ya dada a este documento.
- Textos de UI en un archivo de constantes (no hardcodeados dispersos) — preparación barata para i18n (módulo 10) sin adelantar esa función.

## 10. Docker / infraestructura

- `docker-compose.dev.yml`: `postgres`, `api` (NestJS con hot-reload, volumen montado), `web` (Vite dev server).
- `docker-compose.prod.yml`: `postgres` (volumen nombrado persistente), `api` (Dockerfile multi-stage), `nginx` (reverse proxy + sirve el build estático de `web`).
- `.env.example` documentado; `.env` real nunca committeado.

**Fuera del alcance de ejecución de este módulo:** aprovisionar el VPS real de Hostinger (usuario Linux aislado y exclusivo para VERIXC, Certbot/SSL, instalar Docker en el servidor) — requiere credenciales reales de acceso al servidor que no están disponibles en este entorno de desarrollo. El plan de implementación incluirá esto como tarea documentada tipo runbook, para ejecución manual supervisada.

## 11. Testing (TDD obligatorio, skill `test-driven-development` de Superpowers)

- **Backend:** Jest. Unitarios por caso de uso (capa `application`, mockeando interfaces de `domain`); integración de `infrastructure` (Prisma) contra Postgres real de test; e2e (supertest) del flujo completo login → 2FA → refresh → revocación, incluyendo casos de riesgo (código de respaldo, reuso de refresh token, rate limiting).
- **Frontend:** Vitest + React Testing Library (componentes/hooks); `@playwright/test` como dependencia de desarrollo para e2e del flujo de login/2FA/guards en CI.
  - Nota: esto es distinto del MCP de Playwright configurado en este proyecto (`.mcp.json`), que es para verificación interactiva de UI durante el desarrollo, no para la suite de tests automatizada del repo.

## 12. Explícitamente fuera de alcance de este módulo

- Cualquier lógica de campañas/eventos/órdenes/wallets/sorteo (módulos 2 a 5).
- UI de configuración del canal de soporte (módulo 6) — solo el `NotificationPort` genérico + adaptador email.
- Landing page y aplicación completa de identidad visual pulida (módulo 8) — pantallas funcionales con los tokens correctos, no la experiencia de marketing final.
- i18n real (módulo 10), analíticas (módulo 9), API pública de verificación (módulo 7).
- RPC blockchain Ankr/Chainstack (módulo 5) — sin código de blockchain en este módulo.
- Aprovisionamiento real del VPS de Hostinger (ver sección 10).

## 13. Checkpoint de validación

Este módulo **no** cae dentro del checkpoint de validación manual obligatoria de CLAUDE.md sección 9 (reservado a los módulos 3, 4 y 5 — participación/órdenes, pagos/blockchain, motor de sorteo). Módulo 1 se cierra con tests automatizados pasando (TDD) más revisión de código estándar (`requesting-code-review` / `subagent-driven-development` de Superpowers), sin necesitar validación manual en BSC Testnet.
