# Módulo 1: Fundación Técnica — Plan de Implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Levantar la base técnica completa de VERIXC — monorepo, backend NestJS por capas, frontend React/Vite/Tailwind PWA, PostgreSQL+Prisma, y autenticación Super Admin/Operador con 2FA TOTP obligatorio desde el día uno — sobre la que se construirán los módulos 2 a 10.

**Architecture:** Monorepo pnpm workspaces (`apps/api`, `apps/web`, `packages/shared`, `packages/config`). Backend en capas Clean Architecture (`domain`/`application`/`infrastructure`/`presentation`) dentro de feature-modules (`auth`, `users`, `audit`). Frontend feature-based, guards de ruta encadenados por estado de cuenta. Ver spec completa en `docs/superpowers/specs/2026-07-27-modulo-1-fundacion-tecnica-design.md`.

**Tech Stack:** NestJS 10, TypeScript 5 (strict), PostgreSQL 16 + Prisma 5, React 18 + Vite 5 + Tailwind 3, pnpm workspaces, Jest + supertest (backend), Vitest + React Testing Library + `@playwright/test` (frontend), `argon2`, `otplib`, `@nestjs/jwt`, `@nestjs/throttler`, `resend`, Docker + Docker Compose.

## Global Constraints

- Node.js 20 LTS en todo el monorepo (`.nvmrc` = `20`).
- Gestor de paquetes: `pnpm` exclusivamente — nunca `npm`/`yarn` (evita lockfiles duplicados).
- TypeScript `strict: true` en todos los `tsconfig.json` (raíz y por paquete/app).
- Sin comentarios de código salvo que expliquen un porqué no obvio (WHY, no WHAT) — mismo estándar del resto del proyecto.
- Mensajes de commit: Conventional Commits (`feat:`, `test:`, `fix:`, `chore:`, `docs:`) en español o inglés, consistentes por commit.
- Ningún `.env` real se commitea; todo secreto vive en variables de entorno con `.env.example` documentado.
- `AuditLog` es append-only a nivel de aplicación: ningún repositorio expone update/delete sobre esa entidad (CLAUDE.md sección 5).
- 2FA (TOTP) obligatorio para `SUPER_ADMIN` y `OPERATOR`, sin excepción y sin camino de omisión (CLAUDE.md sección 5).
- `packages/shared` se consume vía protocolo `workspace:*`, sin paso de build propio — cada consumidor (Vite en `web`, ts-node/webpack de Nest en `api`) transpila su TypeScript directamente.
- Fuera de alcance de este plan: aprovisionar el VPS real de Hostinger (ver Tarea 39) — requiere credenciales que no están disponibles en este entorno; queda documentado como runbook, no como tarea ejecutable.

---

## Fase 0 — Bootstrap del monorepo

### Task 1: Inicializar repositorio y workspace pnpm

**Files:**
- Create: `.gitignore`
- Create: `.dockerignore`
- Create: `.nvmrc`
- Create: `package.json` (raíz)
- Create: `pnpm-workspace.yaml`
- Create: `README.md`

**Interfaces:**
- Consumes: nada (primera tarea del proyecto).
- Produces: estructura de workspace pnpm (`apps/*`, `packages/*`) que todas las tareas siguientes asumen.

- [ ] **Step 1: Inicializar git**

Run: `git init && git branch -M main`
Expected: rama `main` creada, sin commits todavía.

- [ ] **Step 2: Crear `.gitignore`**

```gitignore
node_modules/
dist/
build/
.env
.env.*
!.env.example
*.log
.DS_Store
coverage/
.turbo/
apps/web/dev-dist/
```

- [ ] **Step 3: Crear `.dockerignore`**

Evita que secretos locales o `node_modules` terminen dentro de las capas de una imagen Docker (las tareas 5 y 38 construyen imágenes con `COPY . .`, que por defecto incluiría archivos ignorados por git a menos que este archivo los excluya explícitamente):

```dockerignore
node_modules
**/node_modules
.env
.env.*
!.env.example
.git
dist
build
coverage
apps/web/dev-dist
```

- [ ] **Step 4: Crear `.nvmrc`**

```
20
```

- [ ] **Step 5: Crear `pnpm-workspace.yaml`**

```yaml
packages:
  - "apps/*"
  - "packages/*"
```

- [ ] **Step 6: Crear `package.json` raíz**

```json
{
  "name": "verixc",
  "private": true,
  "engines": {
    "node": ">=20"
  },
  "scripts": {
    "dev": "pnpm --parallel --filter ./apps/* dev",
    "build": "pnpm --recursive --filter ./apps/* build",
    "test": "pnpm --recursive --filter ./apps/* test",
    "lint": "pnpm --recursive --filter ./apps/* lint"
  },
  "packageManager": "pnpm@9.0.0"
}
```

- [ ] **Step 7: Crear `README.md` mínimo**

```markdown
# VERIXC

Plataforma de campañas promocionales verificables mediante blockchain y loterías oficiales.

Ver `CLAUDE.md` para las reglas de desarrollo del proyecto y `docs/superpowers/` para specs y planes.

## Desarrollo local

\`\`\`bash
pnpm install
docker compose -f docker/docker-compose.dev.yml up -d
pnpm dev
\`\`\`
```

- [ ] **Step 8: Primer commit**

```bash
git add .gitignore .dockerignore .nvmrc package.json pnpm-workspace.yaml README.md
git commit -m "chore: initialize verixc monorepo workspace"
```

---

### Task 2: `packages/config` — configuración compartida de TypeScript/ESLint/Prettier

**Files:**
- Create: `packages/config/package.json`
- Create: `packages/config/tsconfig.base.json`
- Create: `packages/config/eslint.base.cjs`
- Create: `packages/config/prettier.base.cjs`

**Interfaces:**
- Consumes: nada.
- Produces: `@verixc/config` — `tsconfig.base.json`, `eslint.base.cjs`, `prettier.base.cjs` extendidos por `apps/api`, `apps/web`, `packages/shared`.

- [ ] **Step 1: Crear `packages/config/package.json`**

```json
{
  "name": "@verixc/config",
  "version": "0.0.0",
  "private": true,
  "files": [
    "tsconfig.base.json",
    "eslint.base.cjs",
    "prettier.base.cjs"
  ]
}
```

- [ ] **Step 2: Crear `packages/config/tsconfig.base.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "resolveJsonModule": true,
    "declaration": false,
    "sourceMap": true
  }
}
```

- [ ] **Step 3: Crear `packages/config/eslint.base.cjs`**

```js
module.exports = {
  root: false,
  parser: "@typescript-eslint/parser",
  plugins: ["@typescript-eslint"],
  extends: [
    "eslint:recommended",
    "plugin:@typescript-eslint/recommended",
  ],
  rules: {
    "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
  },
};
```

- [ ] **Step 4: Crear `packages/config/prettier.base.cjs`**

```js
module.exports = {
  semi: true,
  singleQuote: true,
  trailingComma: "all",
  printWidth: 100,
};
```

- [ ] **Step 5: Commit**

```bash
git add packages/config
git commit -m "chore: add shared tsconfig/eslint/prettier config package"
```

---

### Task 3: `packages/shared` — enum `Role` y tipos base compartidos

**Files:**
- Create: `packages/shared/package.json`
- Create: `packages/shared/tsconfig.json`
- Create: `packages/shared/src/role.ts`
- Create: `packages/shared/src/role.test.ts`
- Create: `packages/shared/src/index.ts`

**Interfaces:**
- Consumes: `@verixc/config` (Task 2).
- Produces: `Role` enum (`SUPER_ADMIN`, `OPERATOR`), `isValidRole(value: string): value is Role` — usado por `users` (Task 13+) y todo el frontend de auth (Task 29+).

- [ ] **Step 1: Escribir el test que falla**

`packages/shared/src/role.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { Role, isValidRole } from "./role";

describe("isValidRole", () => {
  it("acepta los roles válidos del sistema", () => {
    expect(isValidRole(Role.SUPER_ADMIN)).toBe(true);
    expect(isValidRole(Role.OPERATOR)).toBe(true);
  });

  it("rechaza valores que no son roles", () => {
    expect(isValidRole("ADMIN")).toBe(false);
    expect(isValidRole("")).toBe(false);
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter @verixc/shared test`
Expected: FAIL — `Cannot find module './role'`

- [ ] **Step 3: Implementar `role.ts`**

`packages/shared/src/role.ts`:
```ts
export enum Role {
  SUPER_ADMIN = "SUPER_ADMIN",
  OPERATOR = "OPERATOR",
}

export function isValidRole(value: string): value is Role {
  return Object.values(Role).includes(value as Role);
}
```

- [ ] **Step 4: Crear `packages/shared/src/index.ts`**

```ts
export * from "./role";
```

- [ ] **Step 5: Crear `packages/shared/package.json`**

```json
{
  "name": "@verixc/shared",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "main": "src/index.ts",
  "types": "src/index.ts",
  "scripts": {
    "test": "vitest run"
  },
  "devDependencies": {
    "vitest": "^2.0.0",
    "typescript": "^5.5.0"
  }
}
```

- [ ] **Step 6: Crear `packages/shared/tsconfig.json`**

```json
{
  "extends": "../config/tsconfig.base.json",
  "include": ["src"]
}
```

- [ ] **Step 7: Instalar dependencias y ejecutar**

Run: `pnpm install && pnpm --filter @verixc/shared test`
Expected: PASS — 2 tests verdes.

- [ ] **Step 8: Commit**

```bash
git add packages/shared pnpm-lock.yaml
git commit -m "feat: add Role enum in packages/shared"
```

---

## Fase 1 — Backend: esqueleto NestJS, Docker dev, Prisma

### Task 4: Esqueleto NestJS con endpoint de salud

**Files:**
- Create: `apps/api/package.json`
- Create: `apps/api/tsconfig.json`
- Create: `apps/api/src/main.ts`
- Create: `apps/api/src/app.module.ts`
- Create: `apps/api/src/health/health.controller.ts`
- Test: `apps/api/test/health.e2e-spec.ts`

**Interfaces:**
- Consumes: nada nuevo.
- Produces: `AppModule` — módulo raíz al que Task 6, 9, 15, 19+ le agregan imports (`PrismaModule`, `AuditModule`, `UsersModule`, `AuthModule`).

- [ ] **Step 1: Escribir el test e2e que falla**

`apps/api/test/health.e2e-spec.ts`:
```ts
import { Test } from "@nestjs/testing";
import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { AppModule } from "../src/app.module";

describe("GET /health", () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it("responde 200 con status ok", async () => {
    const res = await request(app.getHttpServer()).get("/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter api test:e2e`
Expected: FAIL — `Cannot find module '../src/app.module'`

- [ ] **Step 3: Implementar `HealthController`**

`apps/api/src/health/health.controller.ts`:
```ts
import { Controller, Get } from "@nestjs/common";

@Controller("health")
export class HealthController {
  @Get()
  check() {
    return { status: "ok" };
  }
}
```

- [ ] **Step 4: Implementar `AppModule`**

`apps/api/src/app.module.ts`:
```ts
import { Module } from "@nestjs/common";
import { HealthController } from "./health/health.controller";

@Module({
  imports: [],
  controllers: [HealthController],
})
export class AppModule {}
```

- [ ] **Step 5: Implementar `main.ts`**

`apps/api/src/main.ts`:
```ts
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.enableCors({ origin: process.env.WEB_ORIGIN ?? "http://localhost:5173", credentials: true });
  await app.listen(process.env.PORT ?? 3000);
}
bootstrap();
```

- [ ] **Step 6: Crear `apps/api/package.json`**

```json
{
  "name": "api",
  "version": "0.0.0",
  "private": true,
  "scripts": {
    "dev": "nest start --watch",
    "build": "nest build",
    "start:prod": "node dist/main",
    "test": "jest",
    "test:e2e": "jest --config ./test/jest-e2e.json",
    "lint": "eslint \"src/**/*.ts\""
  },
  "dependencies": {
    "@nestjs/common": "^10.4.0",
    "@nestjs/core": "^10.4.0",
    "@nestjs/platform-express": "^10.4.0",
    "reflect-metadata": "^0.2.0",
    "rxjs": "^7.8.0"
  },
  "devDependencies": {
    "@nestjs/cli": "^10.4.0",
    "@nestjs/testing": "^10.4.0",
    "@types/jest": "^29.5.0",
    "@types/node": "^20.14.0",
    "@types/supertest": "^6.0.0",
    "jest": "^29.7.0",
    "supertest": "^7.0.0",
    "ts-jest": "^29.2.0",
    "typescript": "^5.5.0"
  }
}
```

- [ ] **Step 7: Crear `apps/api/test/jest-e2e.json`**

```json
{
  "moduleFileExtensions": ["js", "json", "ts"],
  "rootDir": "..",
  "testEnvironment": "node",
  "testRegex": ".e2e-spec.ts$",
  "transform": { "^.+\\.(t|j)s$": "ts-jest" }
}
```

- [ ] **Step 8: Crear `apps/api/tsconfig.json`**

```json
{
  "extends": "../../packages/config/tsconfig.base.json",
  "compilerOptions": {
    "module": "CommonJS",
    "moduleResolution": "Node",
    "experimentalDecorators": true,
    "emitDecoratorMetadata": true,
    "outDir": "./dist",
    "baseUrl": "./"
  },
  "include": ["src", "test"]
}
```

- [ ] **Step 9: Instalar y ejecutar**

Run: `pnpm install && pnpm --filter api test:e2e`
Expected: PASS — `GET /health` responde 200.

- [ ] **Step 10: Commit**

```bash
git add apps/api pnpm-lock.yaml
git commit -m "feat: bootstrap NestJS app with health endpoint"
```

---

### Task 5: Docker Compose de desarrollo (Postgres + API)

**Files:**
- Create: `docker/docker-compose.dev.yml`
- Create: `apps/api/Dockerfile.dev`
- Create: `.env.example`

**Interfaces:**
- Consumes: `apps/api` (Task 4).
- Produces: contenedor `postgres` en `localhost:5432` (credenciales de `.env.example`) que Task 6+ usa para migraciones y tests de integración; contenedor `api` con hot-reload.

- [ ] **Step 1: Crear `.env.example`**

```dotenv
# Postgres
POSTGRES_USER=verixc
POSTGRES_PASSWORD=verixc_dev_password
POSTGRES_DB=verixc
DATABASE_URL=postgresql://verixc:verixc_dev_password@localhost:5432/verixc?schema=public

# API
PORT=3000
WEB_ORIGIN=http://localhost:5173
JWT_ACCESS_SECRET=change-me-in-production
JWT_ACCESS_TTL=15m
TOTP_ENCRYPTION_KEY=change-me-32-bytes-base64-in-production
PENDING_AUTH_SECRET=change-me-in-production

# Notificaciones (email transaccional)
RESEND_API_KEY=
NOTIFICATION_FROM_EMAIL=alerts@verixc.local
SUPER_ADMIN_ALERT_EMAIL=
```

- [ ] **Step 2: Crear `apps/api/Dockerfile.dev`**

```dockerfile
FROM node:20-slim
WORKDIR /workspace
RUN corepack enable
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY apps/api/package.json apps/api/package.json
COPY packages/shared/package.json packages/shared/package.json
COPY packages/config/package.json packages/config/package.json
RUN pnpm install --frozen-lockfile
COPY . .
WORKDIR /workspace/apps/api
CMD ["pnpm", "dev"]
```

- [ ] **Step 3: Crear `docker/docker-compose.dev.yml`**

```yaml
services:
  postgres:
    image: postgres:16-alpine
    restart: unless-stopped
    environment:
      POSTGRES_USER: ${POSTGRES_USER}
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
      POSTGRES_DB: ${POSTGRES_DB}
    ports:
      - "5432:5432"
    volumes:
      - verixc_postgres_dev:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U ${POSTGRES_USER}"]
      interval: 5s
      timeout: 5s
      retries: 10

  api:
    build:
      context: ..
      dockerfile: apps/api/Dockerfile.dev
    restart: unless-stopped
    env_file:
      - ../.env
    ports:
      - "3000:3000"
    volumes:
      - ..:/workspace
      - /workspace/node_modules
    depends_on:
      postgres:
        condition: service_healthy

volumes:
  verixc_postgres_dev:
```

- [ ] **Step 4: Verificar que levanta**

Run:
```bash
cp .env.example .env
docker compose -f docker/docker-compose.dev.yml up -d postgres
docker compose -f docker/docker-compose.dev.yml ps
```
Expected: contenedor `postgres` en estado `healthy`.

- [ ] **Step 5: Commit**

```bash
git add docker/docker-compose.dev.yml apps/api/Dockerfile.dev .env.example
git commit -m "chore: add dev docker compose with postgres and api"
```

---

### Task 6: Esquema Prisma completo + migración inicial + `PrismaService`

**Files:**
- Create: `apps/api/prisma/schema.prisma`
- Create: `apps/api/src/core/prisma/prisma.service.ts`
- Create: `apps/api/src/core/prisma/prisma.module.ts`
- Test: `apps/api/src/core/prisma/prisma.service.integration-spec.ts`
- Modify: `apps/api/src/app.module.ts`
- Modify: `apps/api/package.json`

**Interfaces:**
- Consumes: Docker Postgres (Task 5).
- Produces: `PrismaService` (extiende `PrismaClient`, con `onModuleInit`/`onModuleDestroy`) — inyectado por todos los repositorios `infrastructure` de Task 8 en adelante. Modelos `User`, `BackupCode`, `RefreshToken`, `AuditLog` disponibles vía `PrismaClient`.

- [ ] **Step 1: Crear `apps/api/prisma/schema.prisma`**

```prisma
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

enum Role {
  SUPER_ADMIN
  OPERATOR
}

model User {
  id                 String    @id @default(uuid())
  email              String    @unique
  passwordHash       String
  role               Role
  totpSecret         String?
  totpEnabled        Boolean   @default(false)
  mustChangePassword Boolean   @default(false)
  isActive           Boolean   @default(true)
  lastLoginAt        DateTime?
  createdAt          DateTime  @default(now())
  updatedAt          DateTime  @updatedAt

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
  id          String   @id @default(uuid())
  actorUserId String?
  action      String
  entityType  String
  entityId    String?
  ip          String?
  userAgent   String?
  metadata    Json?
  createdAt   DateTime @default(now())

  @@index([entityType, entityId])
}
```

- [ ] **Step 2: Añadir dependencias Prisma**

`apps/api/package.json` — agregar a `dependencies`: `"@prisma/client": "^5.18.0"`; a `devDependencies`: `"prisma": "^5.18.0"`. Y agregar scripts:
```json
"prisma:migrate": "prisma migrate dev",
"prisma:generate": "prisma generate",
"seed:super-admin": "ts-node prisma/seed-super-admin.ts"
```

- [ ] **Step 3: Generar cliente y correr la migración inicial**

Run:
```bash
pnpm install
pnpm --filter api prisma:migrate --name init
```
Expected: migración `init` creada en `apps/api/prisma/migrations/`, tablas `User`, `BackupCode`, `RefreshToken`, `AuditLog` creadas en la DB de dev.

- [ ] **Step 4: Escribir el test de integración que falla**

`apps/api/src/core/prisma/prisma.service.integration-spec.ts`:
```ts
import { PrismaService } from "./prisma.service";

describe("PrismaService (integración)", () => {
  let prisma: PrismaService;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("conecta y puede consultar la tabla User", async () => {
    const count = await prisma.user.count();
    expect(typeof count).toBe("number");
  });
});
```

- [ ] **Step 5: Ejecutar y verificar que falla**

Run: `pnpm --filter api test prisma.service.integration-spec`
Expected: FAIL — `Cannot find module './prisma.service'`

- [ ] **Step 6: Implementar `PrismaService`**

`apps/api/src/core/prisma/prisma.service.ts`:
```ts
import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
```

- [ ] **Step 7: Implementar `PrismaModule`**

`apps/api/src/core/prisma/prisma.module.ts`:
```ts
import { Global, Module } from "@nestjs/common";
import { PrismaService } from "./prisma.service";

@Global()
@Module({
  providers: [PrismaService],
  exports: [PrismaService],
})
export class PrismaModule {}
```

- [ ] **Step 8: Registrar `PrismaModule` en `AppModule`**

`apps/api/src/app.module.ts` — agregar `PrismaModule` a `imports`:
```ts
import { Module } from "@nestjs/common";
import { HealthController } from "./health/health.controller";
import { PrismaModule } from "./core/prisma/prisma.module";

@Module({
  imports: [PrismaModule],
  controllers: [HealthController],
})
export class AppModule {}
```

- [ ] **Step 9: Ejecutar y verificar que pasa**

Run: `pnpm --filter api prisma:generate && pnpm --filter api test prisma.service.integration-spec`
Expected: PASS.

- [ ] **Step 10: Commit**

```bash
git add apps/api/prisma apps/api/src/core apps/api/src/app.module.ts apps/api/package.json pnpm-lock.yaml
git commit -m "feat: add prisma schema, initial migration and PrismaService"
```

---

## Fase 2 — Servicios de seguridad transversales

### Task 7: `PasswordHasher`, `SecretCipher` y `TotpService`

**Files:**
- Create: `apps/api/src/shared/security/password-hasher.ts`
- Create: `apps/api/src/shared/security/password-hasher.spec.ts`
- Create: `apps/api/src/shared/security/secret-cipher.ts`
- Create: `apps/api/src/shared/security/secret-cipher.spec.ts`
- Create: `apps/api/src/shared/security/totp.service.ts`
- Create: `apps/api/src/shared/security/totp.service.spec.ts`
- Create: `apps/api/src/shared/security/security.module.ts`
- Modify: `apps/api/package.json`

**Interfaces:**
- Consumes: nada (servicios puros, sin dependencia de Prisma/HTTP).
- Produces: `PasswordHasher.hash(plain: string): Promise<string>` / `.verify(hash: string, plain: string): Promise<boolean>` — usado por Task 13 (Users) y Task 19+ (Auth). `SecretCipher.encrypt(plain: string): string` / `.decrypt(cipherText: string): string` — usado por Task 21 (enroll TOTP) para `User.totpSecret`. `TotpService.generateSecret(): string`, `.verifyCode(secret: string, code: string): boolean`, `.buildOtpAuthUri(secret: string, email: string): string` — usado por Task 21.

- [ ] **Step 1: Añadir dependencias**

`apps/api/package.json` — agregar a `dependencies`: `"argon2": "^0.40.0"`, `"otplib": "^12.0.1"`, `"@nestjs/config": "^3.2.0"`.

Run: `pnpm install`

- [ ] **Step 2: Escribir el test de `PasswordHasher` que falla**

`apps/api/src/shared/security/password-hasher.spec.ts`:
```ts
import { PasswordHasher } from "./password-hasher";

describe("PasswordHasher", () => {
  const hasher = new PasswordHasher();

  it("verifica correctamente una contraseña contra su hash", async () => {
    const hash = await hasher.hash("Sup3rS3gura!2026");
    expect(await hasher.verify(hash, "Sup3rS3gura!2026")).toBe(true);
  });

  it("rechaza una contraseña incorrecta", async () => {
    const hash = await hasher.hash("Sup3rS3gura!2026");
    expect(await hasher.verify(hash, "otra-cosa")).toBe(false);
  });

  it("nunca produce el mismo hash dos veces (salt aleatorio)", async () => {
    const a = await hasher.hash("Sup3rS3gura!2026");
    const b = await hasher.hash("Sup3rS3gura!2026");
    expect(a).not.toBe(b);
  });
});
```

- [ ] **Step 3: Ejecutar y verificar que falla**

Run: `pnpm --filter api test password-hasher`
Expected: FAIL — `Cannot find module './password-hasher'`

- [ ] **Step 4: Implementar `PasswordHasher`**

`apps/api/src/shared/security/password-hasher.ts`:
```ts
import { Injectable } from "@nestjs/common";
import * as argon2 from "argon2";

@Injectable()
export class PasswordHasher {
  hash(plain: string): Promise<string> {
    return argon2.hash(plain, { type: argon2.argon2id });
  }

  verify(hash: string, plain: string): Promise<boolean> {
    return argon2.verify(hash, plain);
  }
}
```

- [ ] **Step 5: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test password-hasher`
Expected: PASS — 3 tests verdes.

- [ ] **Step 6: Escribir el test de `SecretCipher` que falla**

`apps/api/src/shared/security/secret-cipher.spec.ts`:
```ts
import { SecretCipher } from "./secret-cipher";

describe("SecretCipher", () => {
  const key = "0123456789abcdef0123456789abcdef"; // 32 bytes en el constructor de prueba
  const cipher = new SecretCipher(key);

  it("descifra exactamente lo que cifró", () => {
    const plain = "JBSWY3DPEHPK3PXP";
    const encrypted = cipher.encrypt(plain);
    expect(encrypted).not.toBe(plain);
    expect(cipher.decrypt(encrypted)).toBe(plain);
  });

  it("produce un texto cifrado distinto cada vez (IV aleatorio)", () => {
    const plain = "JBSWY3DPEHPK3PXP";
    expect(cipher.encrypt(plain)).not.toBe(cipher.encrypt(plain));
  });
});
```

- [ ] **Step 7: Ejecutar y verificar que falla**

Run: `pnpm --filter api test secret-cipher`
Expected: FAIL — `Cannot find module './secret-cipher'`

- [ ] **Step 8: Implementar `SecretCipher`**

`apps/api/src/shared/security/secret-cipher.ts`:
```ts
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "crypto";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;

export class SecretCipher {
  private readonly key: Buffer;

  constructor(rawKey: string) {
    this.key = scryptSync(rawKey, "verixc-totp-secret-cipher", 32);
  }

  encrypt(plain: string): string {
    const iv = randomBytes(IV_LENGTH);
    const cipher = createCipheriv(ALGORITHM, this.key, iv);
    const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return Buffer.concat([iv, authTag, encrypted]).toString("base64");
  }

  decrypt(cipherText: string): string {
    const raw = Buffer.from(cipherText, "base64");
    const iv = raw.subarray(0, IV_LENGTH);
    const authTag = raw.subarray(IV_LENGTH, IV_LENGTH + 16);
    const encrypted = raw.subarray(IV_LENGTH + 16);
    const decipher = createDecipheriv(ALGORITHM, this.key, iv);
    decipher.setAuthTag(authTag);
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
  }
}
```

- [ ] **Step 9: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test secret-cipher`
Expected: PASS — 2 tests verdes.

- [ ] **Step 10: Escribir el test de `TotpService` que falla**

`apps/api/src/shared/security/totp.service.spec.ts`:
```ts
import { authenticator } from "otplib";
import { TotpService } from "./totp.service";

describe("TotpService", () => {
  const service = new TotpService();

  it("genera un secreto válido para otplib", () => {
    const secret = service.generateSecret();
    expect(secret.length).toBeGreaterThan(10);
  });

  it("verifica un código generado con el mismo secreto", () => {
    const secret = service.generateSecret();
    const code = authenticator.generate(secret);
    expect(service.verifyCode(secret, code)).toBe(true);
  });

  it("rechaza un código inválido", () => {
    const secret = service.generateSecret();
    expect(service.verifyCode(secret, "000000")).toBe(false);
  });

  it("construye una URI otpauth:// con el email y el nombre de la app", () => {
    const uri = service.buildOtpAuthUri("ABCDEFGH", "admin@verixc.com");
    expect(uri).toContain("otpauth://totp/");
    expect(uri).toContain("admin%40verixc.com");
    expect(uri).toContain("VERIXC");
  });
});
```

- [ ] **Step 11: Ejecutar y verificar que falla**

Run: `pnpm --filter api test totp.service`
Expected: FAIL — `Cannot find module './totp.service'`

- [ ] **Step 12: Implementar `TotpService`**

`apps/api/src/shared/security/totp.service.ts`:
```ts
import { Injectable } from "@nestjs/common";
import { authenticator } from "otplib";

@Injectable()
export class TotpService {
  generateSecret(): string {
    return authenticator.generateSecret();
  }

  verifyCode(secret: string, code: string): boolean {
    try {
      return authenticator.verify({ token: code, secret });
    } catch {
      return false;
    }
  }

  buildOtpAuthUri(secret: string, email: string): string {
    return authenticator.keyuri(email, "VERIXC", secret);
  }
}
```

- [ ] **Step 13: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test totp.service`
Expected: PASS — 4 tests verdes.

- [ ] **Step 14: Crear `SecurityModule`**

`apps/api/src/shared/security/security.module.ts`:
```ts
import { Global, Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PasswordHasher } from "./password-hasher";
import { SecretCipher } from "./secret-cipher";
import { TotpService } from "./totp.service";

@Global()
@Module({
  providers: [
    PasswordHasher,
    TotpService,
    {
      provide: SecretCipher,
      useFactory: (config: ConfigService) => new SecretCipher(config.getOrThrow("TOTP_ENCRYPTION_KEY")),
      inject: [ConfigService],
    },
  ],
  exports: [PasswordHasher, TotpService, SecretCipher],
})
export class SecurityModule {}
```

- [ ] **Step 15: Registrar `ConfigModule` y `SecurityModule` en `AppModule`**

`apps/api/src/app.module.ts`:
```ts
import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { HealthController } from "./health/health.controller";
import { PrismaModule } from "./core/prisma/prisma.module";
import { SecurityModule } from "./shared/security/security.module";

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true }), PrismaModule, SecurityModule],
  controllers: [HealthController],
})
export class AppModule {}
```

- [ ] **Step 16: Verificar que la app sigue arrancando**

Run: `pnpm --filter api test:e2e`
Expected: PASS — `GET /health` sigue respondiendo 200 con `ConfigModule`/`SecurityModule` cargados.

- [ ] **Step 17: Commit**

```bash
git add apps/api/src/shared/security apps/api/src/app.module.ts apps/api/package.json pnpm-lock.yaml
git commit -m "feat: add PasswordHasher, SecretCipher and TotpService"
```

---

## Fase 3 — Módulo `audit`

### Task 8: Entidad de dominio + repositorio Prisma (append-only)

**Files:**
- Create: `apps/api/src/modules/audit/domain/audit-log-entry.ts`
- Create: `apps/api/src/modules/audit/domain/audit-log-entry.spec.ts`
- Create: `apps/api/src/modules/audit/domain/audit-log.repository.ts`
- Create: `apps/api/src/modules/audit/infrastructure/prisma-audit-log.repository.ts`
- Create: `apps/api/src/modules/audit/infrastructure/prisma-audit-log.repository.integration-spec.ts`

**Interfaces:**
- Consumes: `PrismaService` (Task 6).
- Produces: `createAuditLogEntry(input): NewAuditLogEntry`; token `AUDIT_LOG_REPOSITORY` y la interfaz `AuditLogRepository` con `record(entry: NewAuditLogEntry): Promise<void>` y `findByEntity(entityType: string, entityId: string): Promise<AuditLogEntry[]>` — usado por Task 9 (`RecordAuditEventUseCase`) y, vía ese caso de uso, por todo el módulo `auth` desde Task 19 en adelante.

- [ ] **Step 1: Escribir el test de dominio que falla**

`apps/api/src/modules/audit/domain/audit-log-entry.spec.ts`:
```ts
import { createAuditLogEntry } from "./audit-log-entry";

describe("createAuditLogEntry", () => {
  it("crea una entrada válida", () => {
    const entry = createAuditLogEntry({
      actorUserId: "user-1",
      action: "LOGIN_SUCCESS",
      entityType: "User",
      entityId: "user-1",
    });
    expect(entry.action).toBe("LOGIN_SUCCESS");
  });

  it("rechaza una acción vacía", () => {
    expect(() =>
      createAuditLogEntry({ actorUserId: null, action: "", entityType: "User", entityId: null }),
    ).toThrow("action no puede estar vacío");
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter api test audit-log-entry.spec`
Expected: FAIL — `Cannot find module './audit-log-entry'`

- [ ] **Step 3: Implementar la entidad de dominio**

`apps/api/src/modules/audit/domain/audit-log-entry.ts`:
```ts
export interface NewAuditLogEntry {
  actorUserId: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  ip?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, unknown> | null;
}

export interface AuditLogEntry extends NewAuditLogEntry {
  id: string;
  createdAt: Date;
}

export function createAuditLogEntry(input: NewAuditLogEntry): NewAuditLogEntry {
  if (!input.action.trim()) {
    throw new Error("action no puede estar vacío");
  }
  return input;
}
```

- [ ] **Step 4: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test audit-log-entry.spec`
Expected: PASS — 2 tests verdes.

- [ ] **Step 5: Definir el puerto `AuditLogRepository`**

`apps/api/src/modules/audit/domain/audit-log.repository.ts`:
```ts
import { AuditLogEntry, NewAuditLogEntry } from "./audit-log-entry";

export const AUDIT_LOG_REPOSITORY = Symbol("AuditLogRepository");

export interface AuditLogRepository {
  record(entry: NewAuditLogEntry): Promise<void>;
  findByEntity(entityType: string, entityId: string): Promise<AuditLogEntry[]>;
}
```

- [ ] **Step 6: Escribir el test de integración que falla**

`apps/api/src/modules/audit/infrastructure/prisma-audit-log.repository.integration-spec.ts`:
```ts
import { PrismaService } from "../../../core/prisma/prisma.service";
import { PrismaAuditLogRepository } from "./prisma-audit-log.repository";

describe("PrismaAuditLogRepository (integración)", () => {
  let prisma: PrismaService;
  let repository: PrismaAuditLogRepository;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaAuditLogRepository(prisma);
  });

  afterAll(async () => {
    await prisma.auditLog.deleteMany({ where: { entityType: "TestEntity" } });
    await prisma.$disconnect();
  });

  it("registra y luego encuentra la entrada por entidad", async () => {
    await repository.record({
      actorUserId: null,
      action: "TEST_EVENT",
      entityType: "TestEntity",
      entityId: "entity-1",
    });

    const found = await repository.findByEntity("TestEntity", "entity-1");
    expect(found).toHaveLength(1);
    expect(found[0].action).toBe("TEST_EVENT");
  });

  it("no expone métodos de actualización o borrado (append-only)", () => {
    expect((repository as unknown as { update?: unknown }).update).toBeUndefined();
    expect((repository as unknown as { delete?: unknown }).delete).toBeUndefined();
  });
});
```

- [ ] **Step 7: Ejecutar y verificar que falla**

Run: `pnpm --filter api test prisma-audit-log.repository.integration-spec`
Expected: FAIL — `Cannot find module './prisma-audit-log.repository'`

- [ ] **Step 8: Implementar `PrismaAuditLogRepository`**

`apps/api/src/modules/audit/infrastructure/prisma-audit-log.repository.ts`:
```ts
import { Inject, Injectable } from "@nestjs/common";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { AuditLogEntry, NewAuditLogEntry } from "../domain/audit-log-entry";
import { AuditLogRepository } from "../domain/audit-log.repository";

@Injectable()
export class PrismaAuditLogRepository implements AuditLogRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async record(entry: NewAuditLogEntry): Promise<void> {
    await this.prisma.auditLog.create({
      data: {
        actorUserId: entry.actorUserId,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId,
        ip: entry.ip ?? null,
        userAgent: entry.userAgent ?? null,
        metadata: entry.metadata ?? undefined,
      },
    });
  }

  async findByEntity(entityType: string, entityId: string): Promise<AuditLogEntry[]> {
    return this.prisma.auditLog.findMany({ where: { entityType, entityId } });
  }
}
```

- [ ] **Step 9: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test prisma-audit-log.repository.integration-spec`
Expected: PASS — 2 tests verdes.

- [ ] **Step 10: Commit**

```bash
git add apps/api/src/modules/audit
git commit -m "feat: add audit log domain entity and prisma repository"
```

---

### Task 9: Caso de uso `RecordAuditEventUseCase` + `AuditModule`

**Files:**
- Create: `apps/api/src/modules/audit/application/record-audit-event.use-case.ts`
- Create: `apps/api/src/modules/audit/application/record-audit-event.use-case.spec.ts`
- Create: `apps/api/src/modules/audit/audit.module.ts`
- Modify: `apps/api/src/app.module.ts`

**Interfaces:**
- Consumes: `AuditLogRepository` / `AUDIT_LOG_REPOSITORY` (Task 8).
- Produces: `RecordAuditEventUseCase.execute(input: NewAuditLogEntry): Promise<void>` — inyectado y llamado por los casos de uso de `users` (Task 13-15) y `auth` (Task 19-27) en cada evento que la spec exige auditar.

- [ ] **Step 1: Escribir el test unitario que falla**

`apps/api/src/modules/audit/application/record-audit-event.use-case.spec.ts`:
```ts
import { AuditLogRepository } from "../domain/audit-log.repository";
import { RecordAuditEventUseCase } from "./record-audit-event.use-case";

describe("RecordAuditEventUseCase", () => {
  it("delega el registro al repositorio", async () => {
    const repository: jest.Mocked<AuditLogRepository> = {
      record: jest.fn().mockResolvedValue(undefined),
      findByEntity: jest.fn(),
    };
    const useCase = new RecordAuditEventUseCase(repository);

    await useCase.execute({
      actorUserId: "user-1",
      action: "LOGIN_SUCCESS",
      entityType: "User",
      entityId: "user-1",
    });

    expect(repository.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: "LOGIN_SUCCESS" }),
    );
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter api test record-audit-event.use-case`
Expected: FAIL — `Cannot find module './record-audit-event.use-case'`

- [ ] **Step 3: Implementar el caso de uso**

`apps/api/src/modules/audit/application/record-audit-event.use-case.ts`:
```ts
import { Inject, Injectable } from "@nestjs/common";
import { createAuditLogEntry, NewAuditLogEntry } from "../domain/audit-log-entry";
import { AUDIT_LOG_REPOSITORY, AuditLogRepository } from "../domain/audit-log.repository";

@Injectable()
export class RecordAuditEventUseCase {
  constructor(
    @Inject(AUDIT_LOG_REPOSITORY) private readonly repository: AuditLogRepository,
  ) {}

  execute(input: NewAuditLogEntry): Promise<void> {
    return this.repository.record(createAuditLogEntry(input));
  }
}
```

- [ ] **Step 4: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test record-audit-event.use-case`
Expected: PASS.

- [ ] **Step 5: Crear `AuditModule`**

`apps/api/src/modules/audit/audit.module.ts`:
```ts
import { Module } from "@nestjs/common";
import { AUDIT_LOG_REPOSITORY } from "./domain/audit-log.repository";
import { PrismaAuditLogRepository } from "./infrastructure/prisma-audit-log.repository";
import { RecordAuditEventUseCase } from "./application/record-audit-event.use-case";

@Module({
  providers: [
    { provide: AUDIT_LOG_REPOSITORY, useClass: PrismaAuditLogRepository },
    RecordAuditEventUseCase,
  ],
  exports: [RecordAuditEventUseCase],
})
export class AuditModule {}
```

- [ ] **Step 6: Registrar `AuditModule` en `AppModule`**

`apps/api/src/app.module.ts` — agregar `AuditModule` a `imports`.

- [ ] **Step 7: Verificar que la app sigue arrancando**

Run: `pnpm --filter api test:e2e`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add apps/api/src/modules/audit apps/api/src/app.module.ts
git commit -m "feat: add RecordAuditEventUseCase and AuditModule"
```

---

## Fase 4 — Cimientos de `auth` reutilizados por `users` (refresh tokens, notificaciones)

### Task 10: `hashOpaqueToken` + dominio y repositorio Prisma de `RefreshToken`

**Files:**
- Create: `apps/api/src/shared/security/hash-opaque-token.ts`
- Create: `apps/api/src/shared/security/hash-opaque-token.spec.ts`
- Create: `apps/api/src/modules/auth/domain/refresh-token.ts`
- Create: `apps/api/src/modules/auth/domain/refresh-token.repository.ts`
- Create: `apps/api/src/modules/auth/infrastructure/prisma-refresh-token.repository.ts`
- Create: `apps/api/src/modules/auth/infrastructure/prisma-refresh-token.repository.integration-spec.ts`

**Interfaces:**
- Consumes: `PrismaService` (Task 6).
- Produces: `hashOpaqueToken(token: string): string`; token `REFRESH_TOKEN_REPOSITORY` y la interfaz `RefreshTokenRepository` con `create(input: NewRefreshToken): Promise<RefreshToken>`, `findByTokenHash(tokenHash: string): Promise<RefreshToken | null>`, `revoke(id: string): Promise<void>`, `revokeAllForUser(userId: string): Promise<void>` — usado por Task 15 (`ResetOperatorPasswordUseCase`) y Task 24-26 (`auth`: refresh/rotación/logout/revoke-all).

- [ ] **Step 1: Escribir el test de `hashOpaqueToken` que falla**

`apps/api/src/shared/security/hash-opaque-token.spec.ts`:
```ts
import { hashOpaqueToken } from "./hash-opaque-token";

describe("hashOpaqueToken", () => {
  it("es determinístico para el mismo input", () => {
    expect(hashOpaqueToken("abc")).toBe(hashOpaqueToken("abc"));
  });

  it("produce hashes distintos para inputs distintos", () => {
    expect(hashOpaqueToken("abc")).not.toBe(hashOpaqueToken("abd"));
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter api test hash-opaque-token`
Expected: FAIL — `Cannot find module './hash-opaque-token'`

- [ ] **Step 3: Implementar `hashOpaqueToken`**

`apps/api/src/shared/security/hash-opaque-token.ts`:
```ts
import { createHash } from "crypto";

export function hashOpaqueToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
```

Nota: los refresh tokens son strings opacos de alta entropía (generados con `crypto.randomBytes`, no contraseñas de baja entropía), por eso se hashean con SHA-256 (rápido) en vez de `argon2` (deliberadamente lento) — decisión estándar, sin trade-off real, no requiere aprobación aparte.

- [ ] **Step 4: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test hash-opaque-token`
Expected: PASS.

- [ ] **Step 5: Definir la entidad y el puerto `RefreshTokenRepository`**

`apps/api/src/modules/auth/domain/refresh-token.ts`:
```ts
export interface NewRefreshToken {
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  ip?: string | null;
  userAgent?: string | null;
}

export interface RefreshToken extends NewRefreshToken {
  id: string;
  revokedAt: Date | null;
  createdAt: Date;
}
```

`apps/api/src/modules/auth/domain/refresh-token.repository.ts`:
```ts
import { NewRefreshToken, RefreshToken } from "./refresh-token";

export const REFRESH_TOKEN_REPOSITORY = Symbol("RefreshTokenRepository");

export interface RefreshTokenRepository {
  create(input: NewRefreshToken): Promise<RefreshToken>;
  findByTokenHash(tokenHash: string): Promise<RefreshToken | null>;
  revoke(id: string): Promise<void>;
  revokeAllForUser(userId: string): Promise<void>;
}
```

- [ ] **Step 6: Escribir el test de integración que falla**

`apps/api/src/modules/auth/infrastructure/prisma-refresh-token.repository.integration-spec.ts`:
```ts
import { PrismaService } from "../../../core/prisma/prisma.service";
import { PrismaRefreshTokenRepository } from "./prisma-refresh-token.repository";

describe("PrismaRefreshTokenRepository (integración)", () => {
  let prisma: PrismaService;
  let repository: PrismaRefreshTokenRepository;
  let userId: string;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaRefreshTokenRepository(prisma);
    const user = await prisma.user.create({
      data: { email: "refresh-token-test@verixc.local", passwordHash: "x", role: "OPERATOR" },
    });
    userId = user.id;
  });

  afterAll(async () => {
    await prisma.refreshToken.deleteMany({ where: { userId } });
    await prisma.user.delete({ where: { id: userId } });
    await prisma.$disconnect();
  });

  it("crea, encuentra por hash, revoca, y revoca todos los de un usuario", async () => {
    const created = await repository.create({
      userId,
      tokenHash: "hash-1",
      expiresAt: new Date(Date.now() + 60_000),
    });
    expect(created.revokedAt).toBeNull();

    const found = await repository.findByTokenHash("hash-1");
    expect(found?.id).toBe(created.id);

    await repository.revoke(created.id);
    const afterRevoke = await repository.findByTokenHash("hash-1");
    expect(afterRevoke?.revokedAt).not.toBeNull();

    const second = await repository.create({
      userId,
      tokenHash: "hash-2",
      expiresAt: new Date(Date.now() + 60_000),
    });
    await repository.revokeAllForUser(userId);
    const afterRevokeAll = await repository.findByTokenHash("hash-2");
    expect(afterRevokeAll?.id).toBe(second.id);
    expect(afterRevokeAll?.revokedAt).not.toBeNull();
  });
});
```

- [ ] **Step 7: Ejecutar y verificar que falla**

Run: `pnpm --filter api test prisma-refresh-token.repository.integration-spec`
Expected: FAIL — `Cannot find module './prisma-refresh-token.repository'`

- [ ] **Step 8: Implementar `PrismaRefreshTokenRepository`**

`apps/api/src/modules/auth/infrastructure/prisma-refresh-token.repository.ts`:
```ts
import { Inject, Injectable } from "@nestjs/common";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { NewRefreshToken, RefreshToken } from "../domain/refresh-token";
import { RefreshTokenRepository } from "../domain/refresh-token.repository";

@Injectable()
export class PrismaRefreshTokenRepository implements RefreshTokenRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  create(input: NewRefreshToken): Promise<RefreshToken> {
    return this.prisma.refreshToken.create({
      data: {
        userId: input.userId,
        tokenHash: input.tokenHash,
        expiresAt: input.expiresAt,
        ip: input.ip ?? null,
        userAgent: input.userAgent ?? null,
      },
    });
  }

  findByTokenHash(tokenHash: string): Promise<RefreshToken | null> {
    return this.prisma.refreshToken.findFirst({ where: { tokenHash } });
  }

  async revoke(id: string): Promise<void> {
    await this.prisma.refreshToken.update({ where: { id }, data: { revokedAt: new Date() } });
  }

  async revokeAllForUser(userId: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}
```

- [ ] **Step 9: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test prisma-refresh-token.repository.integration-spec`
Expected: PASS.

- [ ] **Step 10: Commit**

```bash
git add apps/api/src/shared/security/hash-opaque-token.ts apps/api/src/shared/security/hash-opaque-token.spec.ts apps/api/src/modules/auth/domain/refresh-token.ts apps/api/src/modules/auth/domain/refresh-token.repository.ts apps/api/src/modules/auth/infrastructure/prisma-refresh-token.repository.ts apps/api/src/modules/auth/infrastructure/prisma-refresh-token.repository.integration-spec.ts
git commit -m "feat: add RefreshToken domain and prisma repository"
```

---

### Task 11: `NotificationPort` + adaptador de email (Resend) + `AuthModule` (shell)

**Files:**
- Create: `apps/api/src/modules/auth/domain/notification.port.ts`
- Create: `apps/api/src/modules/auth/infrastructure/resend-notification.adapter.ts`
- Create: `apps/api/src/modules/auth/infrastructure/resend-notification.adapter.spec.ts`
- Create: `apps/api/src/modules/auth/auth.module.ts`
- Modify: `apps/api/package.json`
- Modify: `apps/api/src/app.module.ts`

**Interfaces:**
- Consumes: `RefreshTokenRepository` (Task 10), `ConfigService`.
- Produces: token `NOTIFICATION_PORT` y la interfaz `NotificationPort` con `sendSecurityAlert(event: SecurityAlertEvent): Promise<void>` — usado por Task 23 (uso de código de respaldo) y Task 24 (reuso de refresh token). `AuthModule` exporta `REFRESH_TOKEN_REPOSITORY` y `NOTIFICATION_PORT` para que `UsersModule` (Task 12+) los importe.

- [ ] **Step 1: Añadir dependencia**

`apps/api/package.json` — agregar a `dependencies`: `"resend": "^4.0.0"`.

Run: `pnpm install`

- [ ] **Step 2: Definir el puerto `NotificationPort`**

`apps/api/src/modules/auth/domain/notification.port.ts`:
```ts
export const NOTIFICATION_PORT = Symbol("NotificationPort");

export type SecurityAlertEvent =
  | { type: "BACKUP_CODE_USED"; userEmail: string; occurredAt: Date }
  | { type: "REFRESH_TOKEN_REUSE_DETECTED"; userEmail: string; occurredAt: Date };

export interface NotificationPort {
  sendSecurityAlert(event: SecurityAlertEvent): Promise<void>;
}
```

- [ ] **Step 3: Escribir el test del adaptador que falla**

`apps/api/src/modules/auth/infrastructure/resend-notification.adapter.spec.ts`:
```ts
import { ResendNotificationAdapter } from "./resend-notification.adapter";

describe("ResendNotificationAdapter", () => {
  it("envía un email con asunto y cuerpo describiendo el evento", async () => {
    const send = jest.fn().mockResolvedValue({ data: { id: "email-1" }, error: null });
    const fakeResendClient = { emails: { send } };
    const adapter = new ResendNotificationAdapter(
      fakeResendClient as never,
      "alerts@verixc.local",
      "super-admin@verixc.local",
    );

    await adapter.sendSecurityAlert({
      type: "BACKUP_CODE_USED",
      userEmail: "operador@verixc.local",
      occurredAt: new Date("2026-07-27T12:00:00Z"),
    });

    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        from: "alerts@verixc.local",
        to: "super-admin@verixc.local",
        subject: expect.stringContaining("código de respaldo"),
      }),
    );
  });
});
```

- [ ] **Step 4: Ejecutar y verificar que falla**

Run: `pnpm --filter api test resend-notification.adapter`
Expected: FAIL — `Cannot find module './resend-notification.adapter'`

- [ ] **Step 5: Implementar `ResendNotificationAdapter`**

`apps/api/src/modules/auth/infrastructure/resend-notification.adapter.ts`:
```ts
import { Inject, Injectable } from "@nestjs/common";
import { Resend } from "resend";
import { NotificationPort, SecurityAlertEvent } from "../domain/notification.port";

const SUBJECTS: Record<SecurityAlertEvent["type"], string> = {
  BACKUP_CODE_USED: "VERIXC: uso de código de respaldo 2FA",
  REFRESH_TOKEN_REUSE_DETECTED: "VERIXC: reuso de sesión detectado (posible robo)",
};

@Injectable()
export class ResendNotificationAdapter implements NotificationPort {
  constructor(
    @Inject("RESEND_CLIENT") private readonly client: Resend,
    @Inject("NOTIFICATION_FROM_EMAIL") private readonly fromEmail: string,
    @Inject("SUPER_ADMIN_ALERT_EMAIL") private readonly toEmail: string,
  ) {}

  async sendSecurityAlert(event: SecurityAlertEvent): Promise<void> {
    await this.client.emails.send({
      from: this.fromEmail,
      to: this.toEmail,
      subject: SUBJECTS[event.type],
      text: `Cuenta: ${event.userEmail}\nEvento: ${event.type}\nMomento: ${event.occurredAt.toISOString()}`,
    });
  }
}
```

- [ ] **Step 6: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test resend-notification.adapter`
Expected: PASS.

- [ ] **Step 7: Crear `AuthModule` (shell)**

`apps/api/src/modules/auth/auth.module.ts`:
```ts
import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Resend } from "resend";
import { REFRESH_TOKEN_REPOSITORY } from "./domain/refresh-token.repository";
import { NOTIFICATION_PORT } from "./domain/notification.port";
import { PrismaRefreshTokenRepository } from "./infrastructure/prisma-refresh-token.repository";
import { ResendNotificationAdapter } from "./infrastructure/resend-notification.adapter";

@Module({
  providers: [
    { provide: REFRESH_TOKEN_REPOSITORY, useClass: PrismaRefreshTokenRepository },
    {
      provide: "RESEND_CLIENT",
      useFactory: (config: ConfigService) => new Resend(config.get("RESEND_API_KEY") ?? ""),
      inject: [ConfigService],
    },
    {
      provide: "NOTIFICATION_FROM_EMAIL",
      useFactory: (config: ConfigService) => config.getOrThrow<string>("NOTIFICATION_FROM_EMAIL"),
      inject: [ConfigService],
    },
    {
      provide: "SUPER_ADMIN_ALERT_EMAIL",
      useFactory: (config: ConfigService) => config.getOrThrow<string>("SUPER_ADMIN_ALERT_EMAIL"),
      inject: [ConfigService],
    },
    { provide: NOTIFICATION_PORT, useClass: ResendNotificationAdapter },
  ],
  exports: [REFRESH_TOKEN_REPOSITORY, NOTIFICATION_PORT],
})
export class AuthModule {}
```

- [ ] **Step 8: Registrar `AuthModule` en `AppModule`**

`apps/api/src/app.module.ts` — agregar `AuthModule` a `imports`.

- [ ] **Step 9: Verificar que la app sigue arrancando**

Run: `pnpm --filter api test:e2e`
Expected: PASS.

- [ ] **Step 10: Commit**

```bash
git add apps/api/src/modules/auth apps/api/src/app.module.ts apps/api/package.json pnpm-lock.yaml
git commit -m "feat: add NotificationPort with Resend adapter and AuthModule shell"
```

---

## Fase 5 — Módulo `users`

### Task 12: Entidad de dominio `User` + repositorio Prisma

**Files:**
- Create: `apps/api/src/modules/users/domain/user.ts`
- Create: `apps/api/src/modules/users/domain/user.spec.ts`
- Create: `apps/api/src/modules/users/domain/user.repository.ts`
- Create: `apps/api/src/modules/users/infrastructure/prisma-user.repository.ts`
- Create: `apps/api/src/modules/users/infrastructure/prisma-user.repository.integration-spec.ts`

**Interfaces:**
- Consumes: `PrismaService` (Task 6), `Role` de `@verixc/shared` (Task 3).
- Produces: `validateEmail(email: string): void` (lanza si inválido); token `USER_REPOSITORY` y la interfaz `UserRepository` con `create(input: NewUser): Promise<User>`, `findByEmail(email: string): Promise<User | null>`, `findById(id: string): Promise<User | null>`, `listByRole(role: Role): Promise<User[]>`, `update(id: string, patch: Partial<UpdatableUserFields>): Promise<User>` — usado por Task 15-17 (`users`, casos de uso) y Task 19-22 (`auth`, login/2FA).

- [ ] **Step 1: Escribir el test de dominio que falla**

`apps/api/src/modules/users/domain/user.spec.ts`:
```ts
import { validateEmail } from "./user";

describe("validateEmail", () => {
  it("acepta un email válido", () => {
    expect(() => validateEmail("admin@verixc.com")).not.toThrow();
  });

  it("rechaza un string sin arroba", () => {
    expect(() => validateEmail("no-es-un-email")).toThrow("email inválido");
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter api test modules/users/domain/user.spec`
Expected: FAIL — `Cannot find module './user'`

- [ ] **Step 3: Implementar la entidad de dominio**

`apps/api/src/modules/users/domain/user.ts`:
```ts
import { Role } from "@verixc/shared";

export interface NewUser {
  email: string;
  passwordHash: string;
  role: Role;
  mustChangePassword?: boolean;
}

export interface UpdatableUserFields {
  passwordHash: string;
  totpSecret: string | null;
  totpEnabled: boolean;
  mustChangePassword: boolean;
  isActive: boolean;
  lastLoginAt: Date;
}

export interface User extends NewUser {
  id: string;
  totpSecret: string | null;
  totpEnabled: boolean;
  mustChangePassword: boolean;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateEmail(email: string): void {
  if (!EMAIL_PATTERN.test(email)) {
    throw new Error("email inválido");
  }
}
```

- [ ] **Step 4: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test modules/users/domain/user.spec`
Expected: PASS.

- [ ] **Step 5: Definir el puerto `UserRepository`**

`apps/api/src/modules/users/domain/user.repository.ts`:
```ts
import { Role } from "@verixc/shared";
import { NewUser, UpdatableUserFields, User } from "./user";

export const USER_REPOSITORY = Symbol("UserRepository");

export interface UserRepository {
  create(input: NewUser): Promise<User>;
  findByEmail(email: string): Promise<User | null>;
  findById(id: string): Promise<User | null>;
  listByRole(role: Role): Promise<User[]>;
  update(id: string, patch: Partial<UpdatableUserFields>): Promise<User>;
}
```

- [ ] **Step 6: Escribir el test de integración que falla**

`apps/api/src/modules/users/infrastructure/prisma-user.repository.integration-spec.ts`:
```ts
import { Role } from "@verixc/shared";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { PrismaUserRepository } from "./prisma-user.repository";

describe("PrismaUserRepository (integración)", () => {
  let prisma: PrismaService;
  let repository: PrismaUserRepository;
  let userId: string;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaUserRepository(prisma);
  });

  afterAll(async () => {
    if (userId) await prisma.user.delete({ where: { id: userId } });
    await prisma.$disconnect();
  });

  it("crea, encuentra por email/id, lista por rol y actualiza", async () => {
    const created = await repository.create({
      email: "operador-repo-test@verixc.local",
      passwordHash: "hash",
      role: Role.OPERATOR,
    });
    userId = created.id;
    expect(created.isActive).toBe(true);
    expect(created.totpEnabled).toBe(false);

    expect((await repository.findByEmail("operador-repo-test@verixc.local"))?.id).toBe(userId);
    expect((await repository.findById(userId))?.id).toBe(userId);

    const operators = await repository.listByRole(Role.OPERATOR);
    expect(operators.some((u) => u.id === userId)).toBe(true);

    const updated = await repository.update(userId, { isActive: false });
    expect(updated.isActive).toBe(false);
  });
});
```

- [ ] **Step 7: Ejecutar y verificar que falla**

Run: `pnpm --filter api test prisma-user.repository.integration-spec`
Expected: FAIL — `Cannot find module './prisma-user.repository'`

- [ ] **Step 8: Implementar `PrismaUserRepository`**

`apps/api/src/modules/users/infrastructure/prisma-user.repository.ts`:
```ts
import { Inject, Injectable } from "@nestjs/common";
import { Role } from "@verixc/shared";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { NewUser, UpdatableUserFields, User } from "../domain/user";
import { UserRepository } from "../domain/user.repository";

@Injectable()
export class PrismaUserRepository implements UserRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  create(input: NewUser): Promise<User> {
    return this.prisma.user.create({
      data: {
        email: input.email,
        passwordHash: input.passwordHash,
        role: input.role,
        mustChangePassword: input.mustChangePassword ?? false,
      },
    });
  }

  findByEmail(email: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { email } });
  }

  findById(id: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { id } });
  }

  listByRole(role: Role): Promise<User[]> {
    return this.prisma.user.findMany({ where: { role } });
  }

  update(id: string, patch: Partial<UpdatableUserFields>): Promise<User> {
    return this.prisma.user.update({ where: { id }, data: patch });
  }
}
```

- [ ] **Step 9: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test prisma-user.repository.integration-spec`
Expected: PASS.

- [ ] **Step 10: Commit**

```bash
git add apps/api/src/modules/users/domain apps/api/src/modules/users/infrastructure
git commit -m "feat: add User domain entity and prisma repository"
```

---

## Fase 6 — Guards de autenticación/autorización

### Task 13: `AccessTokenService` + `JwtAuthGuard`

**Files:**
- Create: `apps/api/src/modules/auth/infrastructure/access-token.service.ts`
- Create: `apps/api/src/modules/auth/infrastructure/access-token.service.spec.ts`
- Create: `apps/api/src/modules/auth/presentation/jwt-auth.guard.ts`
- Create: `apps/api/src/modules/auth/presentation/jwt-auth.guard.spec.ts`
- Create: `apps/api/src/modules/auth/presentation/current-user.decorator.ts`
- Modify: `apps/api/src/modules/auth/auth.module.ts`
- Modify: `apps/api/package.json`

**Interfaces:**
- Consumes: `ConfigService`.
- Produces: `AccessTokenService.sign(payload: AccessTokenPayload): string`, `.verify(token: string): AccessTokenPayload` (`AccessTokenPayload = { sub: string; role: Role }`) — usado por Task 19-22 (emisión) y por `JwtAuthGuard` (verificación). `JwtAuthGuard` — protege cualquier controller/endpoint que requiera sesión autenticada, usado desde Task 15 en adelante. `@CurrentUser()` — decorator de parámetro que extrae `{ id, role }` del request.

- [ ] **Step 1: Añadir dependencia**

`apps/api/package.json` — agregar a `dependencies`: `"@nestjs/jwt": "^10.2.0"`.

Run: `pnpm install`

- [ ] **Step 2: Escribir el test de `AccessTokenService` que falla**

`apps/api/src/modules/auth/infrastructure/access-token.service.spec.ts`:
```ts
import { JwtService } from "@nestjs/jwt";
import { Role } from "@verixc/shared";
import { AccessTokenService } from "./access-token.service";

describe("AccessTokenService", () => {
  const jwtService = new JwtService({ secret: "test-secret", signOptions: { expiresIn: "15m" } });
  const service = new AccessTokenService(jwtService);

  it("firma y luego verifica el mismo payload", () => {
    const token = service.sign({ sub: "user-1", role: Role.SUPER_ADMIN });
    const payload = service.verify(token);
    expect(payload.sub).toBe("user-1");
    expect(payload.role).toBe(Role.SUPER_ADMIN);
  });

  it("lanza al verificar un token inválido", () => {
    expect(() => service.verify("token-invalido")).toThrow();
  });
});
```

- [ ] **Step 3: Ejecutar y verificar que falla**

Run: `pnpm --filter api test access-token.service`
Expected: FAIL — `Cannot find module './access-token.service'`

- [ ] **Step 4: Implementar `AccessTokenService`**

`apps/api/src/modules/auth/infrastructure/access-token.service.ts`:
```ts
import { Injectable } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { Role } from "@verixc/shared";

export interface AccessTokenPayload {
  sub: string;
  role: Role;
}

@Injectable()
export class AccessTokenService {
  constructor(private readonly jwtService: JwtService) {}

  sign(payload: AccessTokenPayload): string {
    return this.jwtService.sign(payload);
  }

  verify(token: string): AccessTokenPayload {
    return this.jwtService.verify<AccessTokenPayload>(token);
  }
}
```

- [ ] **Step 5: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test access-token.service`
Expected: PASS.

- [ ] **Step 6: Escribir el test de `JwtAuthGuard` que falla**

`apps/api/src/modules/auth/presentation/jwt-auth.guard.spec.ts`:
```ts
import { ExecutionContext, UnauthorizedException } from "@nestjs/common";
import { Role } from "@verixc/shared";
import { AccessTokenService } from "../infrastructure/access-token.service";
import { JwtAuthGuard } from "./jwt-auth.guard";

function contextWithHeader(authorization?: string): ExecutionContext {
  const request: { headers: Record<string, string>; user?: unknown } = {
    headers: authorization ? { authorization } : {},
  };
  return {
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

describe("JwtAuthGuard", () => {
  const tokenService = { verify: jest.fn() } as unknown as AccessTokenService;
  const guard = new JwtAuthGuard(tokenService);

  afterEach(() => jest.resetAllMocks());

  it("permite el paso y adjunta el usuario si el token es válido", () => {
    (tokenService.verify as jest.Mock).mockReturnValue({ sub: "user-1", role: Role.OPERATOR });
    const context = contextWithHeader("Bearer valid-token");

    expect(guard.canActivate(context)).toBe(true);
    expect(context.switchToHttp().getRequest().user).toEqual({ id: "user-1", role: Role.OPERATOR });
  });

  it("rechaza si no hay header Authorization", () => {
    expect(() => guard.canActivate(contextWithHeader())).toThrow(UnauthorizedException);
  });

  it("rechaza si el token es inválido", () => {
    (tokenService.verify as jest.Mock).mockImplementation(() => {
      throw new Error("invalid");
    });
    expect(() => guard.canActivate(contextWithHeader("Bearer bad"))).toThrow(UnauthorizedException);
  });
});
```

- [ ] **Step 7: Ejecutar y verificar que falla**

Run: `pnpm --filter api test jwt-auth.guard`
Expected: FAIL — `Cannot find module './jwt-auth.guard'`

- [ ] **Step 8: Implementar `JwtAuthGuard`**

`apps/api/src/modules/auth/presentation/jwt-auth.guard.ts`:
```ts
import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from "@nestjs/common";
import { AccessTokenService } from "../infrastructure/access-token.service";

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly accessTokenService: AccessTokenService) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const header: string | undefined = request.headers.authorization;
    if (!header?.startsWith("Bearer ")) {
      throw new UnauthorizedException("Falta el token de acceso");
    }

    try {
      const payload = this.accessTokenService.verify(header.slice("Bearer ".length));
      request.user = { id: payload.sub, role: payload.role };
      return true;
    } catch {
      throw new UnauthorizedException("Token de acceso inválido o expirado");
    }
  }
}
```

- [ ] **Step 9: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test jwt-auth.guard`
Expected: PASS — 3 tests verdes.

- [ ] **Step 10: Implementar `@CurrentUser()`**

`apps/api/src/modules/auth/presentation/current-user.decorator.ts`:
```ts
import { createParamDecorator, ExecutionContext } from "@nestjs/common";
import { Role } from "@verixc/shared";

export interface AuthenticatedUser {
  id: string;
  role: Role;
}

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthenticatedUser => {
  return ctx.switchToHttp().getRequest().user;
});
```

- [ ] **Step 11: Registrar `JwtModule` y los nuevos providers en `AuthModule`**

`apps/api/src/modules/auth/auth.module.ts` — agregar import de `JwtModule` y los providers nuevos:
```ts
import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtModule } from "@nestjs/jwt";
import { Resend } from "resend";
import { REFRESH_TOKEN_REPOSITORY } from "./domain/refresh-token.repository";
import { NOTIFICATION_PORT } from "./domain/notification.port";
import { PrismaRefreshTokenRepository } from "./infrastructure/prisma-refresh-token.repository";
import { ResendNotificationAdapter } from "./infrastructure/resend-notification.adapter";
import { AccessTokenService } from "./infrastructure/access-token.service";
import { JwtAuthGuard } from "./presentation/jwt-auth.guard";

@Module({
  imports: [
    JwtModule.registerAsync({
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow<string>("JWT_ACCESS_SECRET"),
        signOptions: { expiresIn: config.get<string>("JWT_ACCESS_TTL") ?? "15m" },
      }),
      inject: [ConfigService],
    }),
  ],
  providers: [
    { provide: REFRESH_TOKEN_REPOSITORY, useClass: PrismaRefreshTokenRepository },
    {
      provide: "RESEND_CLIENT",
      useFactory: (config: ConfigService) => new Resend(config.get("RESEND_API_KEY") ?? ""),
      inject: [ConfigService],
    },
    {
      provide: "NOTIFICATION_FROM_EMAIL",
      useFactory: (config: ConfigService) => config.getOrThrow<string>("NOTIFICATION_FROM_EMAIL"),
      inject: [ConfigService],
    },
    {
      provide: "SUPER_ADMIN_ALERT_EMAIL",
      useFactory: (config: ConfigService) => config.getOrThrow<string>("SUPER_ADMIN_ALERT_EMAIL"),
      inject: [ConfigService],
    },
    { provide: NOTIFICATION_PORT, useClass: ResendNotificationAdapter },
    AccessTokenService,
    JwtAuthGuard,
  ],
  exports: [REFRESH_TOKEN_REPOSITORY, NOTIFICATION_PORT, AccessTokenService, JwtAuthGuard],
})
export class AuthModule {}
```

- [ ] **Step 12: Verificar que la app sigue arrancando**

Run: `pnpm --filter api test:e2e`
Expected: PASS.

- [ ] **Step 13: Commit**

```bash
git add apps/api/src/modules/auth apps/api/package.json pnpm-lock.yaml
git commit -m "feat: add AccessTokenService and JwtAuthGuard"
```

---

### Task 14: `@Roles()` + `RolesGuard`

**Files:**
- Create: `apps/api/src/modules/auth/presentation/roles.decorator.ts`
- Create: `apps/api/src/modules/auth/presentation/roles.guard.ts`
- Create: `apps/api/src/modules/auth/presentation/roles.guard.spec.ts`
- Modify: `apps/api/src/modules/auth/auth.module.ts`

**Interfaces:**
- Consumes: `AuthenticatedUser` (`req.user`, adjuntado por `JwtAuthGuard`, Task 13).
- Produces: `@Roles(...roles: Role[])` + `RolesGuard` — usado junto a `JwtAuthGuard` en todos los endpoints de `users` (Task 15-17) y de `auth` que requieren un rol específico.

- [ ] **Step 1: Escribir el test que falla**

`apps/api/src/modules/auth/presentation/roles.guard.spec.ts`:
```ts
import { ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { Role } from "@verixc/shared";
import { RolesGuard } from "./roles.guard";
import { ROLES_KEY } from "./roles.decorator";

function contextWithUserRole(role: Role): ExecutionContext {
  const request = { user: { id: "user-1", role } };
  return {
    switchToHttp: () => ({ getRequest: () => request }),
    getHandler: () => ({}),
    getClass: () => ({}),
  } as unknown as ExecutionContext;
}

describe("RolesGuard", () => {
  it("permite el paso si el rol del usuario está en la lista requerida", () => {
    const reflector = { getAllAndOverride: jest.fn().mockReturnValue([Role.SUPER_ADMIN]) } as unknown as Reflector;
    const guard = new RolesGuard(reflector);
    expect(guard.canActivate(contextWithUserRole(Role.SUPER_ADMIN))).toBe(true);
  });

  it("rechaza si el rol del usuario no está en la lista requerida", () => {
    const reflector = { getAllAndOverride: jest.fn().mockReturnValue([Role.SUPER_ADMIN]) } as unknown as Reflector;
    const guard = new RolesGuard(reflector);
    expect(guard.canActivate(contextWithUserRole(Role.OPERATOR))).toBe(false);
  });

  it("permite el paso si el endpoint no declara @Roles()", () => {
    const reflector = { getAllAndOverride: jest.fn().mockReturnValue(undefined) } as unknown as Reflector;
    const guard = new RolesGuard(reflector);
    expect(guard.canActivate(contextWithUserRole(Role.OPERATOR))).toBe(true);
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter api test roles.guard`
Expected: FAIL — `Cannot find module './roles.guard'`

- [ ] **Step 3: Implementar `@Roles()`**

`apps/api/src/modules/auth/presentation/roles.decorator.ts`:
```ts
import { SetMetadata } from "@nestjs/common";
import { Role } from "@verixc/shared";

export const ROLES_KEY = "roles";
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);
```

- [ ] **Step 4: Implementar `RolesGuard`**

`apps/api/src/modules/auth/presentation/roles.guard.ts`:
```ts
import { CanActivate, ExecutionContext, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { Role } from "@verixc/shared";
import { ROLES_KEY } from "./roles.decorator";

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!requiredRoles || requiredRoles.length === 0) return true;

    const { user } = context.switchToHttp().getRequest();
    return requiredRoles.includes(user.role);
  }
}
```

- [ ] **Step 5: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test roles.guard`
Expected: PASS — 3 tests verdes.

- [ ] **Step 6: Exportar `RolesGuard` desde `AuthModule`**

`apps/api/src/modules/auth/auth.module.ts` — agregar `RolesGuard` a `providers` y a `exports`.

- [ ] **Step 7: Commit**

```bash
git add apps/api/src/modules/auth
git commit -m "feat: add Roles decorator and RolesGuard"
```

---

### Task 15: `generateTemporaryPassword` + `CreateOperatorUseCase` + controller

**Files:**
- Create: `apps/api/src/shared/security/generate-temporary-password.ts`
- Create: `apps/api/src/shared/security/generate-temporary-password.spec.ts`
- Create: `apps/api/src/modules/users/application/create-operator.use-case.ts`
- Create: `apps/api/src/modules/users/application/create-operator.use-case.spec.ts`
- Create: `apps/api/src/modules/users/presentation/users.controller.ts`
- Create: `apps/api/src/modules/users/presentation/users.controller.e2e-spec.ts`
- Create: `apps/api/src/modules/users/users.module.ts`
- Modify: `apps/api/src/app.module.ts`

**Interfaces:**
- Consumes: `UserRepository`/`USER_REPOSITORY` (Task 12), `PasswordHasher` (Task 7), `RecordAuditEventUseCase` (Task 9), `JwtAuthGuard`/`RolesGuard`/`@Roles`/`@CurrentUser` (Task 13-14).
- Produces: `generateTemporaryPassword(): string` — reutilizado por Task 17 (`ResetOperatorPasswordUseCase`). `CreateOperatorUseCase.execute(input: { email: string }): Promise<{ operatorId: string; temporaryPassword: string }>`. `POST /users` (solo `SUPER_ADMIN`).

Nota de implementación (sin impacto de seguridad/alcance, se documenta y no requiere pregunta): la cuenta Operador se crea igual que un reset — con contraseña temporal generada y `mustChangePassword: true` desde el inicio — así el Super Admin nunca tiene que inventar ni transmitir una contraseña real, reutilizando el mismo mecanismo ya aprobado para el reset.

- [ ] **Step 1: Escribir el test de `generateTemporaryPassword` que falla**

`apps/api/src/shared/security/generate-temporary-password.spec.ts`:
```ts
import { generateTemporaryPassword } from "./generate-temporary-password";

describe("generateTemporaryPassword", () => {
  it("genera contraseñas de al menos 16 caracteres", () => {
    expect(generateTemporaryPassword().length).toBeGreaterThanOrEqual(16);
  });

  it("nunca genera la misma contraseña dos veces", () => {
    expect(generateTemporaryPassword()).not.toBe(generateTemporaryPassword());
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter api test generate-temporary-password`
Expected: FAIL — `Cannot find module './generate-temporary-password'`

- [ ] **Step 3: Implementar `generateTemporaryPassword`**

`apps/api/src/shared/security/generate-temporary-password.ts`:
```ts
import { randomBytes } from "crypto";

export function generateTemporaryPassword(): string {
  return randomBytes(12).toString("base64url");
}
```

- [ ] **Step 4: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test generate-temporary-password`
Expected: PASS.

- [ ] **Step 5: Escribir el test unitario de `CreateOperatorUseCase` que falla**

`apps/api/src/modules/users/application/create-operator.use-case.spec.ts`:
```ts
import { Role } from "@verixc/shared";
import { PasswordHasher } from "../../../shared/security/password-hasher";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { UserRepository } from "../domain/user.repository";
import { CreateOperatorUseCase } from "./create-operator.use-case";

describe("CreateOperatorUseCase", () => {
  it("crea un Operador con contraseña temporal y mustChangePassword=true", async () => {
    const userRepository: jest.Mocked<UserRepository> = {
      create: jest.fn().mockImplementation(async (input) => ({
        id: "operator-1",
        ...input,
        totpSecret: null,
        totpEnabled: false,
        mustChangePassword: true,
        isActive: true,
        lastLoginAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      })),
      findByEmail: jest.fn(),
      findById: jest.fn(),
      listByRole: jest.fn(),
      update: jest.fn(),
    };
    const passwordHasher = { hash: jest.fn().mockResolvedValue("hashed"), verify: jest.fn() } as unknown as PasswordHasher;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;

    const useCase = new CreateOperatorUseCase(userRepository, passwordHasher, recordAuditEvent);
    const result = await useCase.execute({ email: "nuevo-operador@verixc.local" }, "super-admin-1");

    expect(result.operatorId).toBe("operator-1");
    expect(result.temporaryPassword.length).toBeGreaterThanOrEqual(16);
    expect(userRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({ email: "nuevo-operador@verixc.local", role: Role.OPERATOR, mustChangePassword: true }),
    );
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({ action: "USER_CREATED", actorUserId: "super-admin-1", entityId: "operator-1" }),
    );
  });
});
```

- [ ] **Step 6: Ejecutar y verificar que falla**

Run: `pnpm --filter api test create-operator.use-case`
Expected: FAIL — `Cannot find module './create-operator.use-case'`

- [ ] **Step 7: Implementar `CreateOperatorUseCase`**

`apps/api/src/modules/users/application/create-operator.use-case.ts`:
```ts
import { Inject, Injectable } from "@nestjs/common";
import { Role } from "@verixc/shared";
import { generateTemporaryPassword } from "../../../shared/security/generate-temporary-password";
import { PasswordHasher } from "../../../shared/security/password-hasher";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { validateEmail } from "../domain/user";
import { USER_REPOSITORY, UserRepository } from "../domain/user.repository";

export interface CreateOperatorInput {
  email: string;
}

export interface CreateOperatorResult {
  operatorId: string;
  temporaryPassword: string;
}

@Injectable()
export class CreateOperatorUseCase {
  constructor(
    @Inject(USER_REPOSITORY) private readonly userRepository: UserRepository,
    private readonly passwordHasher: PasswordHasher,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(input: CreateOperatorInput, actorUserId: string): Promise<CreateOperatorResult> {
    validateEmail(input.email);
    const temporaryPassword = generateTemporaryPassword();
    const passwordHash = await this.passwordHasher.hash(temporaryPassword);

    const operator = await this.userRepository.create({
      email: input.email,
      passwordHash,
      role: Role.OPERATOR,
      mustChangePassword: true,
    });

    await this.recordAuditEvent.execute({
      actorUserId,
      action: "USER_CREATED",
      entityType: "User",
      entityId: operator.id,
    });

    return { operatorId: operator.id, temporaryPassword };
  }
}
```

- [ ] **Step 8: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test create-operator.use-case`
Expected: PASS.

- [ ] **Step 9: Escribir el test e2e del controller que falla**

`apps/api/src/modules/users/presentation/users.controller.e2e-spec.ts`:
```ts
import { Test } from "@nestjs/testing";
import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { AppModule } from "../../../app.module";
import { AccessTokenService } from "../../auth/infrastructure/access-token.service";
import { Role } from "@verixc/shared";

describe("POST /users (e2e)", () => {
  let app: INestApplication;
  let accessTokenService: AccessTokenService;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    accessTokenService = moduleRef.get(AccessTokenService);
  });

  afterAll(async () => {
    await app.close();
  });

  it("rechaza sin token (401)", async () => {
    const res = await request(app.getHttpServer()).post("/users").send({ email: "x@verixc.local" });
    expect(res.status).toBe(401);
  });

  it("rechaza a un Operador (403)", async () => {
    const token = accessTokenService.sign({ sub: "operator-1", role: Role.OPERATOR });
    const res = await request(app.getHttpServer())
      .post("/users")
      .set("Authorization", `Bearer ${token}`)
      .send({ email: "otro@verixc.local" });
    expect(res.status).toBe(403);
  });

  it("crea un Operador cuando lo pide un Super Admin (201)", async () => {
    const token = accessTokenService.sign({ sub: "super-admin-1", role: Role.SUPER_ADMIN });
    const res = await request(app.getHttpServer())
      .post("/users")
      .set("Authorization", `Bearer ${token}`)
      .send({ email: `operador-e2e-${Date.now()}@verixc.local` });
    expect(res.status).toBe(201);
    expect(res.body.temporaryPassword).toBeDefined();
  });
});
```

- [ ] **Step 10: Ejecutar y verificar que falla**

Run: `pnpm --filter api test:e2e users.controller`
Expected: FAIL — `Cannot find module '../../../app.module'` con `UsersModule` sin registrar, o 404 en `/users`.

- [ ] **Step 11: Implementar `UsersController`**

`apps/api/src/modules/users/presentation/users.controller.ts`:
```ts
import { Body, Controller, Post, UseGuards } from "@nestjs/common";
import { Role } from "@verixc/shared";
import { CurrentUser, AuthenticatedUser } from "../../auth/presentation/current-user.decorator";
import { JwtAuthGuard } from "../../auth/presentation/jwt-auth.guard";
import { Roles } from "../../auth/presentation/roles.decorator";
import { RolesGuard } from "../../auth/presentation/roles.guard";
import { CreateOperatorUseCase } from "../application/create-operator.use-case";

class CreateOperatorDto {
  email!: string;
}

@Controller("users")
@UseGuards(JwtAuthGuard, RolesGuard)
export class UsersController {
  constructor(private readonly createOperator: CreateOperatorUseCase) {}

  @Post()
  @Roles(Role.SUPER_ADMIN)
  create(@Body() dto: CreateOperatorDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.createOperator.execute({ email: dto.email }, actor.id);
  }
}
```

- [ ] **Step 12: Crear `UsersModule`**

`apps/api/src/modules/users/users.module.ts`:
```ts
import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module";
import { AuthModule } from "../auth/auth.module";
import { USER_REPOSITORY } from "./domain/user.repository";
import { PrismaUserRepository } from "./infrastructure/prisma-user.repository";
import { CreateOperatorUseCase } from "./application/create-operator.use-case";
import { UsersController } from "./presentation/users.controller";

@Module({
  imports: [AuditModule, AuthModule],
  controllers: [UsersController],
  providers: [
    { provide: USER_REPOSITORY, useClass: PrismaUserRepository },
    CreateOperatorUseCase,
  ],
  exports: [USER_REPOSITORY],
})
export class UsersModule {}
```

- [ ] **Step 13: Registrar `UsersModule` en `AppModule`**

`apps/api/src/app.module.ts` — agregar `UsersModule` a `imports`.

- [ ] **Step 14: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test:e2e users.controller`
Expected: PASS — 3 tests verdes.

- [ ] **Step 15: Commit**

```bash
git add apps/api/src/shared/security/generate-temporary-password.ts apps/api/src/shared/security/generate-temporary-password.spec.ts apps/api/src/modules/users apps/api/src/app.module.ts
git commit -m "feat: add CreateOperatorUseCase and POST /users endpoint"
```

---

### Task 16: `DeactivateOperatorUseCase` + controller

**Files:**
- Create: `apps/api/src/modules/users/application/deactivate-operator.use-case.ts`
- Create: `apps/api/src/modules/users/application/deactivate-operator.use-case.spec.ts`
- Modify: `apps/api/src/modules/users/presentation/users.controller.ts`
- Modify: `apps/api/src/modules/users/presentation/users.controller.e2e-spec.ts`
- Modify: `apps/api/src/modules/users/users.module.ts`

**Interfaces:**
- Consumes: `UserRepository` (Task 12), `RefreshTokenRepository`/`REFRESH_TOKEN_REPOSITORY` (Task 10, exportado por `AuthModule`), `RecordAuditEventUseCase` (Task 9).
- Produces: `DeactivateOperatorUseCase.execute(operatorId: string, actorUserId: string): Promise<void>`. `PATCH /users/:id/deactivate` (solo `SUPER_ADMIN`).

- [ ] **Step 1: Escribir el test unitario que falla**

`apps/api/src/modules/users/application/deactivate-operator.use-case.spec.ts`:
```ts
import { Role } from "@verixc/shared";
import { RefreshTokenRepository } from "../../auth/domain/refresh-token.repository";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { User } from "../domain/user";
import { UserRepository } from "../domain/user.repository";
import { DeactivateOperatorUseCase } from "./deactivate-operator.use-case";

const operator: User = {
  id: "operator-1",
  email: "operador@verixc.local",
  passwordHash: "hash",
  role: Role.OPERATOR,
  totpSecret: null,
  totpEnabled: true,
  mustChangePassword: false,
  isActive: true,
  lastLoginAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe("DeactivateOperatorUseCase", () => {
  it("desactiva al Operador, revoca sus sesiones y audita", async () => {
    const userRepository: jest.Mocked<UserRepository> = {
      create: jest.fn(),
      findByEmail: jest.fn(),
      findById: jest.fn().mockResolvedValue(operator),
      listByRole: jest.fn(),
      update: jest.fn().mockResolvedValue({ ...operator, isActive: false }),
    };
    const refreshTokenRepository: jest.Mocked<RefreshTokenRepository> = {
      create: jest.fn(),
      findByTokenHash: jest.fn(),
      revoke: jest.fn(),
      revokeAllForUser: jest.fn(),
    };
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;

    const useCase = new DeactivateOperatorUseCase(userRepository, refreshTokenRepository, recordAuditEvent);
    await useCase.execute("operator-1", "super-admin-1");

    expect(userRepository.update).toHaveBeenCalledWith("operator-1", { isActive: false });
    expect(refreshTokenRepository.revokeAllForUser).toHaveBeenCalledWith("operator-1");
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({ action: "USER_DEACTIVATED", actorUserId: "super-admin-1", entityId: "operator-1" }),
    );
  });

  it("rechaza si el objetivo no es un Operador", async () => {
    const superAdmin: User = { ...operator, id: "super-admin-2", role: Role.SUPER_ADMIN };
    const userRepository: jest.Mocked<UserRepository> = {
      create: jest.fn(),
      findByEmail: jest.fn(),
      findById: jest.fn().mockResolvedValue(superAdmin),
      listByRole: jest.fn(),
      update: jest.fn(),
    };
    const refreshTokenRepository = {} as RefreshTokenRepository;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;

    const useCase = new DeactivateOperatorUseCase(userRepository, refreshTokenRepository, recordAuditEvent);
    await expect(useCase.execute("super-admin-2", "super-admin-1")).rejects.toThrow(
      "el usuario objetivo no es un Operador",
    );
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter api test deactivate-operator.use-case`
Expected: FAIL — `Cannot find module './deactivate-operator.use-case'`

- [ ] **Step 3: Implementar `DeactivateOperatorUseCase`**

`apps/api/src/modules/users/application/deactivate-operator.use-case.ts`:
```ts
import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { Role } from "@verixc/shared";
import { REFRESH_TOKEN_REPOSITORY, RefreshTokenRepository } from "../../auth/domain/refresh-token.repository";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { USER_REPOSITORY, UserRepository } from "../domain/user.repository";

@Injectable()
export class DeactivateOperatorUseCase {
  constructor(
    @Inject(USER_REPOSITORY) private readonly userRepository: UserRepository,
    @Inject(REFRESH_TOKEN_REPOSITORY) private readonly refreshTokenRepository: RefreshTokenRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(operatorId: string, actorUserId: string): Promise<void> {
    const target = await this.userRepository.findById(operatorId);
    if (!target) throw new NotFoundException("usuario no encontrado");
    if (target.role !== Role.OPERATOR) throw new Error("el usuario objetivo no es un Operador");

    await this.userRepository.update(operatorId, { isActive: false });
    await this.refreshTokenRepository.revokeAllForUser(operatorId);
    await this.recordAuditEvent.execute({
      actorUserId,
      action: "USER_DEACTIVATED",
      entityType: "User",
      entityId: operatorId,
    });
  }
}
```

- [ ] **Step 4: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test deactivate-operator.use-case`
Expected: PASS — 2 tests verdes.

- [ ] **Step 5: Agregar el endpoint al `UsersController`**

`apps/api/src/modules/users/presentation/users.controller.ts` — agregar el import de `DeactivateOperatorUseCase`, inyectarlo en el constructor, y agregar el método:
```ts
  @Patch(":id/deactivate")
  @Roles(Role.SUPER_ADMIN)
  deactivate(@Param("id") id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.deactivateOperator.execute(id, actor.id);
  }
```
(recordar importar `Patch` y `Param` desde `@nestjs/common`).

- [ ] **Step 6: Registrar el caso de uso en `UsersModule`**

`apps/api/src/modules/users/users.module.ts` — agregar `DeactivateOperatorUseCase` a `providers` y al constructor de `UsersController`.

- [ ] **Step 7: Agregar el test e2e**

`apps/api/src/modules/users/presentation/users.controller.e2e-spec.ts` — agregar:
```ts
describe("PATCH /users/:id/deactivate (e2e)", () => {
  it("desactiva a un Operador existente (200)", async () => {
    const superAdminToken = accessTokenService.sign({ sub: "super-admin-1", role: Role.SUPER_ADMIN });
    const created = await request(app.getHttpServer())
      .post("/users")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ email: `desactivar-${Date.now()}@verixc.local` });

    const res = await request(app.getHttpServer())
      .patch(`/users/${created.body.operatorId}/deactivate`)
      .set("Authorization", `Bearer ${superAdminToken}`);
    expect(res.status).toBe(200);
  });
});
```

- [ ] **Step 8: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test:e2e users.controller`
Expected: PASS.

- [ ] **Step 9: Commit**

```bash
git add apps/api/src/modules/users
git commit -m "feat: add DeactivateOperatorUseCase and PATCH /users/:id/deactivate"
```

---

### Task 17: `ResetOperatorPasswordUseCase` + controller

**Files:**
- Create: `apps/api/src/modules/users/application/reset-operator-password.use-case.ts`
- Create: `apps/api/src/modules/users/application/reset-operator-password.use-case.spec.ts`
- Modify: `apps/api/src/modules/users/presentation/users.controller.ts`
- Modify: `apps/api/src/modules/users/presentation/users.controller.e2e-spec.ts`
- Modify: `apps/api/src/modules/users/users.module.ts`

**Interfaces:**
- Consumes: `UserRepository` (Task 12), `RefreshTokenRepository` (Task 10), `PasswordHasher` (Task 7), `generateTemporaryPassword` (Task 15), `RecordAuditEventUseCase` (Task 9).
- Produces: `ResetOperatorPasswordUseCase.execute(operatorId: string, actorUserId: string): Promise<{ temporaryPassword: string }>`. `POST /users/:id/reset-password` (solo `SUPER_ADMIN`) — cierra el gap de diseño de la sección 3 del spec (olvido de contraseña del Operador).

- [ ] **Step 1: Escribir el test unitario que falla**

`apps/api/src/modules/users/application/reset-operator-password.use-case.spec.ts`:
```ts
import { Role } from "@verixc/shared";
import { PasswordHasher } from "../../../shared/security/password-hasher";
import { RefreshTokenRepository } from "../../auth/domain/refresh-token.repository";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { User } from "../domain/user";
import { UserRepository } from "../domain/user.repository";
import { ResetOperatorPasswordUseCase } from "./reset-operator-password.use-case";

const operator: User = {
  id: "operator-1",
  email: "operador@verixc.local",
  passwordHash: "old-hash",
  role: Role.OPERATOR,
  totpSecret: "encrypted-secret",
  totpEnabled: true,
  mustChangePassword: false,
  isActive: true,
  lastLoginAt: new Date(),
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe("ResetOperatorPasswordUseCase", () => {
  it("genera contraseña temporal, fuerza cambio, revoca sesiones y audita", async () => {
    const userRepository: jest.Mocked<UserRepository> = {
      create: jest.fn(),
      findByEmail: jest.fn(),
      findById: jest.fn().mockResolvedValue(operator),
      listByRole: jest.fn(),
      update: jest.fn().mockResolvedValue({ ...operator, mustChangePassword: true }),
    };
    const refreshTokenRepository: jest.Mocked<RefreshTokenRepository> = {
      create: jest.fn(),
      findByTokenHash: jest.fn(),
      revoke: jest.fn(),
      revokeAllForUser: jest.fn(),
    };
    const passwordHasher = { hash: jest.fn().mockResolvedValue("new-hash"), verify: jest.fn() } as unknown as PasswordHasher;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;

    const useCase = new ResetOperatorPasswordUseCase(
      userRepository,
      refreshTokenRepository,
      passwordHasher,
      recordAuditEvent,
    );
    const result = await useCase.execute("operator-1", "super-admin-1");

    expect(result.temporaryPassword.length).toBeGreaterThanOrEqual(16);
    expect(userRepository.update).toHaveBeenCalledWith("operator-1", {
      passwordHash: "new-hash",
      mustChangePassword: true,
    });
    expect(refreshTokenRepository.revokeAllForUser).toHaveBeenCalledWith("operator-1");
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({ action: "USER_PASSWORD_RESET", actorUserId: "super-admin-1", entityId: "operator-1" }),
    );
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter api test reset-operator-password.use-case`
Expected: FAIL — `Cannot find module './reset-operator-password.use-case'`

- [ ] **Step 3: Implementar `ResetOperatorPasswordUseCase`**

`apps/api/src/modules/users/application/reset-operator-password.use-case.ts`:
```ts
import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { Role } from "@verixc/shared";
import { generateTemporaryPassword } from "../../../shared/security/generate-temporary-password";
import { PasswordHasher } from "../../../shared/security/password-hasher";
import { REFRESH_TOKEN_REPOSITORY, RefreshTokenRepository } from "../../auth/domain/refresh-token.repository";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { USER_REPOSITORY, UserRepository } from "../domain/user.repository";

@Injectable()
export class ResetOperatorPasswordUseCase {
  constructor(
    @Inject(USER_REPOSITORY) private readonly userRepository: UserRepository,
    @Inject(REFRESH_TOKEN_REPOSITORY) private readonly refreshTokenRepository: RefreshTokenRepository,
    private readonly passwordHasher: PasswordHasher,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(operatorId: string, actorUserId: string): Promise<{ temporaryPassword: string }> {
    const target = await this.userRepository.findById(operatorId);
    if (!target) throw new NotFoundException("usuario no encontrado");
    if (target.role !== Role.OPERATOR) throw new Error("el usuario objetivo no es un Operador");

    const temporaryPassword = generateTemporaryPassword();
    const passwordHash = await this.passwordHasher.hash(temporaryPassword);

    await this.userRepository.update(operatorId, { passwordHash, mustChangePassword: true });
    await this.refreshTokenRepository.revokeAllForUser(operatorId);
    await this.recordAuditEvent.execute({
      actorUserId,
      action: "USER_PASSWORD_RESET",
      entityType: "User",
      entityId: operatorId,
    });

    return { temporaryPassword };
  }
}
```

- [ ] **Step 4: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test reset-operator-password.use-case`
Expected: PASS.

- [ ] **Step 5: Agregar el endpoint al `UsersController`**

`apps/api/src/modules/users/presentation/users.controller.ts` — agregar el import de `ResetOperatorPasswordUseCase`, inyectarlo en el constructor, y agregar:
```ts
  @Post(":id/reset-password")
  @Roles(Role.SUPER_ADMIN)
  resetPassword(@Param("id") id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.resetOperatorPassword.execute(id, actor.id);
  }
```

- [ ] **Step 6: Registrar el caso de uso en `UsersModule`**

`apps/api/src/modules/users/users.module.ts` — agregar `ResetOperatorPasswordUseCase` a `providers` y al constructor de `UsersController`.

- [ ] **Step 7: Agregar el test e2e**

`apps/api/src/modules/users/presentation/users.controller.e2e-spec.ts` — agregar un test análogo al de `deactivate`, verificando `res.status === 201` y `res.body.temporaryPassword` definido.

- [ ] **Step 8: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test:e2e users.controller`
Expected: PASS.

- [ ] **Step 9: Commit**

```bash
git add apps/api/src/modules/users
git commit -m "feat: add ResetOperatorPasswordUseCase and POST /users/:id/reset-password"
```

---

## Fase 7 — Flujo de login (gates encadenados) y 2FA

### Task 18: `PendingAuthTokenService`

**Files:**
- Create: `apps/api/src/modules/auth/infrastructure/pending-auth-token.service.ts`
- Create: `apps/api/src/modules/auth/infrastructure/pending-auth-token.service.spec.ts`
- Modify: `apps/api/src/modules/auth/auth.module.ts`

**Interfaces:**
- Consumes: `ConfigService` (`PENDING_AUTH_SECRET`, ya en `.env.example` desde Task 5).
- Produces: `PendingAuthTokenService.sign(userId: string): string`, `.verify(token: string): { userId: string }` — token de un solo propósito (~5 min), usado por Task 19 (login), Task 20 (change-password) y Task 21-22 (2FA) para encadenar los gates sin exponer un token de acceso hasta completarlos todos.

- [ ] **Step 1: Escribir el test que falla**

`apps/api/src/modules/auth/infrastructure/pending-auth-token.service.spec.ts`:
```ts
import { PendingAuthTokenService } from "./pending-auth-token.service";

describe("PendingAuthTokenService", () => {
  const service = new PendingAuthTokenService("test-pending-secret");

  it("firma y verifica el mismo userId", () => {
    const token = service.sign("user-1");
    expect(service.verify(token).userId).toBe("user-1");
  });

  it("lanza al verificar un token inválido", () => {
    expect(() => service.verify("no-es-un-token")).toThrow();
  });

  it("lanza al verificar un token firmado con otro secreto", () => {
    const other = new PendingAuthTokenService("otro-secreto");
    const token = other.sign("user-1");
    expect(() => service.verify(token)).toThrow();
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter api test pending-auth-token.service`
Expected: FAIL — `Cannot find module './pending-auth-token.service'`

- [ ] **Step 3: Implementar `PendingAuthTokenService`**

`apps/api/src/modules/auth/infrastructure/pending-auth-token.service.ts`:
```ts
import { Inject, Injectable } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { ConfigService } from "@nestjs/config";

export interface PendingAuthPayload {
  userId: string;
}

@Injectable()
export class PendingAuthTokenService {
  private readonly jwt: JwtService;

  constructor(secretOrConfig: string | ConfigService) {
    const secret =
      typeof secretOrConfig === "string"
        ? secretOrConfig
        : secretOrConfig.getOrThrow<string>("PENDING_AUTH_SECRET");
    this.jwt = new JwtService({ secret, signOptions: { expiresIn: "5m" } });
  }

  sign(userId: string): string {
    return this.jwt.sign({ userId } satisfies PendingAuthPayload);
  }

  verify(token: string): PendingAuthPayload {
    return this.jwt.verify<PendingAuthPayload>(token);
  }
}
```

- [ ] **Step 4: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test pending-auth-token.service`
Expected: PASS — 3 tests verdes.

- [ ] **Step 5: Registrar el provider en `AuthModule`**

`apps/api/src/modules/auth/auth.module.ts` — agregar a `providers`:
```ts
{
  provide: PendingAuthTokenService,
  useFactory: (config: ConfigService) => new PendingAuthTokenService(config),
  inject: [ConfigService],
},
```
y agregar `PendingAuthTokenService` a `exports`. Importar la clase desde `./infrastructure/pending-auth-token.service`.

- [ ] **Step 6: Verificar que la app sigue arrancando**

Run: `pnpm --filter api test:e2e`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add apps/api/src/modules/auth
git commit -m "feat: add PendingAuthTokenService"
```

---

### Task 19: `LoginUseCase` (gates encadenados) + `POST /auth/login`

**Files:**
- Create: `apps/api/src/modules/auth/application/login.use-case.ts`
- Create: `apps/api/src/modules/auth/application/login.use-case.spec.ts`
- Create: `apps/api/src/modules/auth/presentation/auth.controller.ts`
- Create: `apps/api/src/modules/auth/presentation/auth.controller.e2e-spec.ts`
- Modify: `apps/api/src/modules/auth/auth.module.ts`
- Modify: `apps/api/src/app.module.ts`

**Interfaces:**
- Consumes: `UserRepository` (Task 12, importado desde `UsersModule`), `PasswordHasher` (Task 7), `PendingAuthTokenService` (Task 18), `RecordAuditEventUseCase` (Task 9).
- Produces: `LoginUseCase.execute(input: { email: string; password: string }, ip?: string, userAgent?: string): Promise<LoginResult>` donde `LoginResult = { status: "CHANGE_PASSWORD_REQUIRED" | "TOTP_ENROLLMENT_REQUIRED" | "TOTP_VERIFICATION_REQUIRED"; pendingAuthToken: string }`. `POST /auth/login` (público) — usado por Task 20 (`change-password`) y Task 21-22 (`2fa/enroll`, `2fa/verify`) como primer paso de la cadena.

Nota: la evaluación de gates sigue exactamente el orden de la spec (sección 7): `mustChangePassword` → `totpEnabled` → verificación 2FA. Ningún estado puede saltarse.

- [ ] **Step 1: Escribir el test unitario que falla**

`apps/api/src/modules/auth/application/login.use-case.spec.ts`:
```ts
import { UnauthorizedException } from "@nestjs/common";
import { Role } from "@verixc/shared";
import { PasswordHasher } from "../../../shared/security/password-hasher";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { User } from "../../users/domain/user";
import { UserRepository } from "../../users/domain/user.repository";
import { PendingAuthTokenService } from "../infrastructure/pending-auth-token.service";
import { LoginUseCase } from "./login.use-case";

function buildUser(overrides: Partial<User> = {}): User {
  return {
    id: "user-1",
    email: "admin@verixc.local",
    passwordHash: "hash",
    role: Role.SUPER_ADMIN,
    totpSecret: null,
    totpEnabled: false,
    mustChangePassword: false,
    isActive: true,
    lastLoginAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function buildDeps(user: User | null) {
  const userRepository = {
    create: jest.fn(),
    findByEmail: jest.fn().mockResolvedValue(user),
    findById: jest.fn(),
    listByRole: jest.fn(),
    update: jest.fn(),
  } as unknown as jest.Mocked<UserRepository>;
  const passwordHasher = { hash: jest.fn(), verify: jest.fn().mockResolvedValue(true) } as unknown as PasswordHasher;
  const pendingAuthTokenService = { sign: jest.fn().mockReturnValue("pending-token"), verify: jest.fn() } as unknown as PendingAuthTokenService;
  const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
  return { userRepository, passwordHasher, pendingAuthTokenService, recordAuditEvent };
}

describe("LoginUseCase", () => {
  it("rechaza si el usuario no existe", async () => {
    const deps = buildDeps(null);
    const useCase = new LoginUseCase(deps.userRepository, deps.passwordHasher, deps.pendingAuthTokenService, deps.recordAuditEvent);
    await expect(useCase.execute({ email: "x@verixc.local", password: "x" })).rejects.toThrow(UnauthorizedException);
  });

  it("rechaza y audita LOGIN_FAILURE si la contraseña es incorrecta", async () => {
    const deps = buildDeps(buildUser());
    (deps.passwordHasher.verify as jest.Mock).mockResolvedValue(false);
    const useCase = new LoginUseCase(deps.userRepository, deps.passwordHasher, deps.pendingAuthTokenService, deps.recordAuditEvent);
    await expect(useCase.execute({ email: "admin@verixc.local", password: "mala" })).rejects.toThrow(UnauthorizedException);
    expect(deps.recordAuditEvent.execute).toHaveBeenCalledWith(expect.objectContaining({ action: "LOGIN_FAILURE" }));
  });

  it("exige cambio de contraseña si mustChangePassword=true", async () => {
    const deps = buildDeps(buildUser({ mustChangePassword: true }));
    const useCase = new LoginUseCase(deps.userRepository, deps.passwordHasher, deps.pendingAuthTokenService, deps.recordAuditEvent);
    const result = await useCase.execute({ email: "admin@verixc.local", password: "ok" });
    expect(result.status).toBe("CHANGE_PASSWORD_REQUIRED");
  });

  it("exige enrolamiento 2FA si totpEnabled=false y no hay cambio de contraseña pendiente", async () => {
    const deps = buildDeps(buildUser({ totpEnabled: false }));
    const useCase = new LoginUseCase(deps.userRepository, deps.passwordHasher, deps.pendingAuthTokenService, deps.recordAuditEvent);
    const result = await useCase.execute({ email: "admin@verixc.local", password: "ok" });
    expect(result.status).toBe("TOTP_ENROLLMENT_REQUIRED");
  });

  it("exige verificación 2FA si la cuenta ya está completamente configurada", async () => {
    const deps = buildDeps(buildUser({ totpEnabled: true }));
    const useCase = new LoginUseCase(deps.userRepository, deps.passwordHasher, deps.pendingAuthTokenService, deps.recordAuditEvent);
    const result = await useCase.execute({ email: "admin@verixc.local", password: "ok" });
    expect(result.status).toBe("TOTP_VERIFICATION_REQUIRED");
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter api test login.use-case`
Expected: FAIL — `Cannot find module './login.use-case'`

- [ ] **Step 3: Implementar `LoginUseCase`**

`apps/api/src/modules/auth/application/login.use-case.ts`:
```ts
import { Inject, Injectable, UnauthorizedException } from "@nestjs/common";
import { PasswordHasher } from "../../../shared/security/password-hasher";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { USER_REPOSITORY, UserRepository } from "../../users/domain/user.repository";
import { PendingAuthTokenService } from "../infrastructure/pending-auth-token.service";

export interface LoginInput {
  email: string;
  password: string;
}

export type LoginStatus = "CHANGE_PASSWORD_REQUIRED" | "TOTP_ENROLLMENT_REQUIRED" | "TOTP_VERIFICATION_REQUIRED";

export interface LoginResult {
  status: LoginStatus;
  pendingAuthToken: string;
}

@Injectable()
export class LoginUseCase {
  constructor(
    @Inject(USER_REPOSITORY) private readonly userRepository: UserRepository,
    private readonly passwordHasher: PasswordHasher,
    private readonly pendingAuthTokenService: PendingAuthTokenService,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(input: LoginInput, ip?: string, userAgent?: string): Promise<LoginResult> {
    const user = await this.userRepository.findByEmail(input.email);
    if (!user || !user.isActive) {
      throw new UnauthorizedException("credenciales inválidas");
    }

    const passwordValid = await this.passwordHasher.verify(user.passwordHash, input.password);
    if (!passwordValid) {
      await this.recordAuditEvent.execute({
        actorUserId: user.id,
        action: "LOGIN_FAILURE",
        entityType: "User",
        entityId: user.id,
        ip,
        userAgent,
      });
      throw new UnauthorizedException("credenciales inválidas");
    }

    await this.recordAuditEvent.execute({
      actorUserId: user.id,
      action: "LOGIN_PASSWORD_VALID",
      entityType: "User",
      entityId: user.id,
      ip,
      userAgent,
    });

    const pendingAuthToken = this.pendingAuthTokenService.sign(user.id);

    if (user.mustChangePassword) {
      return { status: "CHANGE_PASSWORD_REQUIRED", pendingAuthToken };
    }
    if (!user.totpEnabled) {
      return { status: "TOTP_ENROLLMENT_REQUIRED", pendingAuthToken };
    }
    return { status: "TOTP_VERIFICATION_REQUIRED", pendingAuthToken };
  }
}
```

- [ ] **Step 4: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test login.use-case`
Expected: PASS — 5 tests verdes.

- [ ] **Step 5: Escribir el test e2e que falla**

`apps/api/src/modules/auth/presentation/auth.controller.e2e-spec.ts`:
```ts
import { Test } from "@nestjs/testing";
import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { AppModule } from "../../../app.module";

describe("POST /auth/login (e2e)", () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it("rechaza credenciales inexistentes (401)", async () => {
    const res = await request(app.getHttpServer())
      .post("/auth/login")
      .send({ email: "no-existe@verixc.local", password: "x" });
    expect(res.status).toBe(401);
  });
});
```

- [ ] **Step 6: Ejecutar y verificar que falla**

Run: `pnpm --filter api test:e2e auth.controller`
Expected: FAIL — 404, no existe `/auth/login` todavía.

- [ ] **Step 7: Implementar `AuthController` (con el primer endpoint)**

`apps/api/src/modules/auth/presentation/auth.controller.ts`:
```ts
import { Body, Controller, Ip, Post, Headers } from "@nestjs/common";
import { LoginUseCase } from "../application/login.use-case";

class LoginDto {
  email!: string;
  password!: string;
}

@Controller("auth")
export class AuthController {
  constructor(private readonly login: LoginUseCase) {}

  @Post("login")
  handleLogin(@Body() dto: LoginDto, @Ip() ip: string, @Headers("user-agent") userAgent: string) {
    return this.login.execute({ email: dto.email, password: dto.password }, ip, userAgent);
  }
}
```

- [ ] **Step 8: Registrar `LoginUseCase`, `AuthController` y `UsersModule` (por `USER_REPOSITORY`) en `AuthModule`**

`apps/api/src/modules/auth/auth.module.ts` — importar `LoginUseCase`, agregarlo a `providers`; importar `AuthController` y agregarlo a `controllers`. `AuthModule` necesita `USER_REPOSITORY`: para evitar el ciclo `AuthModule ↔ UsersModule` (`UsersModule` ya importa `AuthModule`), `AuthModule` importa únicamente el símbolo de dominio, no `UsersModule` completo — se resuelve registrando `{ provide: USER_REPOSITORY, useClass: PrismaUserRepository }` también dentro de `AuthModule` (mismo provider, dos módulos, sin dependencia circular). Agregar el import de `USER_REPOSITORY` y `PrismaUserRepository` desde `../users/...`.

- [ ] **Step 9: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test:e2e auth.controller`
Expected: PASS.

- [ ] **Step 10: Commit**

```bash
git add apps/api/src/modules/auth apps/api/src/app.module.ts
git commit -m "feat: add LoginUseCase with chained gates and POST /auth/login"
```

---

### Task 20: `validatePasswordStrength` + `ChangePasswordUseCase` + `POST /auth/password/change`

**Files:**
- Create: `apps/api/src/shared/security/validate-password-strength.ts`
- Create: `apps/api/src/shared/security/validate-password-strength.spec.ts`
- Create: `apps/api/src/modules/auth/application/change-password.use-case.ts`
- Create: `apps/api/src/modules/auth/application/change-password.use-case.spec.ts`
- Modify: `apps/api/src/modules/auth/presentation/auth.controller.ts`
- Modify: `apps/api/src/modules/auth/presentation/auth.controller.e2e-spec.ts`
- Modify: `apps/api/src/modules/auth/auth.module.ts`

**Interfaces:**
- Consumes: `PendingAuthTokenService` (Task 18), `UserRepository` (Task 12), `PasswordHasher` (Task 7), `RecordAuditEventUseCase` (Task 9).
- Produces: `validatePasswordStrength(password: string): void` (mínimo 12 caracteres, lanza si no cumple) — reutilizable por módulos futuros. `ChangePasswordUseCase.execute(input: { pendingAuthToken: string; newPassword: string }): Promise<LoginResult>` (mismo tipo de resultado que `LoginUseCase`, sin el estado `CHANGE_PASSWORD_REQUIRED`, que ya quedó resuelto). `POST /auth/password/change` (público, protegido por la posesión del `pendingAuthToken`).

- [ ] **Step 1: Escribir el test de `validatePasswordStrength` que falla**

`apps/api/src/shared/security/validate-password-strength.spec.ts`:
```ts
import { validatePasswordStrength } from "./validate-password-strength";

describe("validatePasswordStrength", () => {
  it("acepta una contraseña de 12 o más caracteres", () => {
    expect(() => validatePasswordStrength("doceCaracteres")).not.toThrow();
  });

  it("rechaza una contraseña de menos de 12 caracteres", () => {
    expect(() => validatePasswordStrength("corta")).toThrow("mínimo 12 caracteres");
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter api test validate-password-strength`
Expected: FAIL — `Cannot find module './validate-password-strength'`

- [ ] **Step 3: Implementar `validatePasswordStrength`**

`apps/api/src/shared/security/validate-password-strength.ts`:
```ts
export function validatePasswordStrength(password: string): void {
  if (password.length < 12) {
    throw new Error("la contraseña debe tener mínimo 12 caracteres");
  }
}
```

- [ ] **Step 4: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test validate-password-strength`
Expected: PASS.

- [ ] **Step 5: Escribir el test unitario de `ChangePasswordUseCase` que falla**

`apps/api/src/modules/auth/application/change-password.use-case.spec.ts`:
```ts
import { Role } from "@verixc/shared";
import { PasswordHasher } from "../../../shared/security/password-hasher";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { User } from "../../users/domain/user";
import { UserRepository } from "../../users/domain/user.repository";
import { PendingAuthTokenService } from "../infrastructure/pending-auth-token.service";
import { ChangePasswordUseCase } from "./change-password.use-case";

function buildUser(overrides: Partial<User> = {}): User {
  return {
    id: "user-1",
    email: "operador@verixc.local",
    passwordHash: "old-hash",
    role: Role.OPERATOR,
    totpSecret: null,
    totpEnabled: false,
    mustChangePassword: true,
    isActive: true,
    lastLoginAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

describe("ChangePasswordUseCase", () => {
  it("actualiza la contraseña, limpia mustChangePassword y avanza al siguiente gate", async () => {
    const user = buildUser();
    const userRepository = {
      create: jest.fn(),
      findByEmail: jest.fn(),
      findById: jest.fn().mockResolvedValue(user),
      listByRole: jest.fn(),
      update: jest.fn().mockResolvedValue({ ...user, mustChangePassword: false }),
    } as unknown as jest.Mocked<UserRepository>;
    const passwordHasher = { hash: jest.fn().mockResolvedValue("new-hash"), verify: jest.fn() } as unknown as PasswordHasher;
    const pendingAuthTokenService = {
      verify: jest.fn().mockReturnValue({ userId: "user-1" }),
      sign: jest.fn().mockReturnValue("new-pending-token"),
    } as unknown as PendingAuthTokenService;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;

    const useCase = new ChangePasswordUseCase(userRepository, passwordHasher, pendingAuthTokenService, recordAuditEvent);
    const result = await useCase.execute({ pendingAuthToken: "token", newPassword: "nuevaContraseñaSegura" });

    expect(userRepository.update).toHaveBeenCalledWith("user-1", {
      passwordHash: "new-hash",
      mustChangePassword: false,
    });
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(expect.objectContaining({ action: "PASSWORD_CHANGED" }));
    expect(result.status).toBe("TOTP_ENROLLMENT_REQUIRED");
  });
});
```

- [ ] **Step 6: Ejecutar y verificar que falla**

Run: `pnpm --filter api test change-password.use-case`
Expected: FAIL — `Cannot find module './change-password.use-case'`

- [ ] **Step 7: Implementar `ChangePasswordUseCase`**

`apps/api/src/modules/auth/application/change-password.use-case.ts`:
```ts
import { Inject, Injectable, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { validatePasswordStrength } from "../../../shared/security/validate-password-strength";
import { PasswordHasher } from "../../../shared/security/password-hasher";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { USER_REPOSITORY, UserRepository } from "../../users/domain/user.repository";
import { PendingAuthTokenService } from "../infrastructure/pending-auth-token.service";
import { LoginResult } from "./login.use-case";

export interface ChangePasswordInput {
  pendingAuthToken: string;
  newPassword: string;
}

@Injectable()
export class ChangePasswordUseCase {
  constructor(
    @Inject(USER_REPOSITORY) private readonly userRepository: UserRepository,
    private readonly passwordHasher: PasswordHasher,
    private readonly pendingAuthTokenService: PendingAuthTokenService,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(input: ChangePasswordInput): Promise<LoginResult> {
    let userId: string;
    try {
      userId = this.pendingAuthTokenService.verify(input.pendingAuthToken).userId;
    } catch {
      throw new UnauthorizedException("pendingAuthToken inválido o expirado");
    }

    const user = await this.userRepository.findById(userId);
    if (!user) throw new NotFoundException("usuario no encontrado");

    validatePasswordStrength(input.newPassword);
    const passwordHash = await this.passwordHasher.hash(input.newPassword);
    await this.userRepository.update(userId, { passwordHash, mustChangePassword: false });

    await this.recordAuditEvent.execute({
      actorUserId: userId,
      action: "PASSWORD_CHANGED",
      entityType: "User",
      entityId: userId,
    });

    const pendingAuthToken = this.pendingAuthTokenService.sign(userId);
    return {
      status: user.totpEnabled ? "TOTP_VERIFICATION_REQUIRED" : "TOTP_ENROLLMENT_REQUIRED",
      pendingAuthToken,
    };
  }
}
```

- [ ] **Step 8: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test change-password.use-case`
Expected: PASS.

- [ ] **Step 9: Agregar el endpoint al `AuthController`**

`apps/api/src/modules/auth/presentation/auth.controller.ts` — agregar el import de `ChangePasswordUseCase`, inyectarlo, y agregar:
```ts
  @Post("password/change")
  handleChangePassword(@Body() dto: { pendingAuthToken: string; newPassword: string }) {
    return this.changePassword.execute(dto);
  }
```

- [ ] **Step 10: Registrar `ChangePasswordUseCase` en `AuthModule`**

`apps/api/src/modules/auth/auth.module.ts` — agregar `ChangePasswordUseCase` a `providers` y al constructor de `AuthController`.

- [ ] **Step 11: Agregar el test e2e**

`apps/api/src/modules/auth/presentation/auth.controller.e2e-spec.ts` — agregar:
```ts
describe("POST /auth/password/change (e2e)", () => {
  it("rechaza un pendingAuthToken inválido (401)", async () => {
    const res = await request(app.getHttpServer())
      .post("/auth/password/change")
      .send({ pendingAuthToken: "invalido", newPassword: "nuevaContraseñaSegura" });
    expect(res.status).toBe(401);
  });
});
```

- [ ] **Step 12: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test:e2e auth.controller`
Expected: PASS.

- [ ] **Step 13: Commit**

```bash
git add apps/api/src/shared/security/validate-password-strength.ts apps/api/src/shared/security/validate-password-strength.spec.ts apps/api/src/modules/auth
git commit -m "feat: add ChangePasswordUseCase and POST /auth/password/change"
```

---

### Task 21: `IssueSessionUseCase` + `BackupCodeRepository` + enrolamiento TOTP

**Files:**
- Create: `apps/api/src/modules/auth/application/issue-session.use-case.ts`
- Create: `apps/api/src/modules/auth/application/issue-session.use-case.spec.ts`
- Create: `apps/api/src/modules/auth/domain/backup-code.repository.ts`
- Create: `apps/api/src/modules/auth/infrastructure/prisma-backup-code.repository.ts`
- Create: `apps/api/src/modules/auth/infrastructure/prisma-backup-code.repository.integration-spec.ts`
- Create: `apps/api/src/modules/auth/application/enroll-totp.use-case.ts`
- Create: `apps/api/src/modules/auth/application/enroll-totp.use-case.spec.ts`
- Create: `apps/api/src/modules/auth/application/confirm-totp-enrollment.use-case.ts`
- Create: `apps/api/src/modules/auth/application/confirm-totp-enrollment.use-case.spec.ts`
- Modify: `apps/api/src/modules/auth/presentation/auth.controller.ts`
- Modify: `apps/api/src/modules/auth/presentation/auth.controller.e2e-spec.ts`
- Modify: `apps/api/src/modules/auth/auth.module.ts`

**Interfaces:**
- Consumes: `AccessTokenService` (Task 13), `RefreshTokenRepository` (Task 10), `hashOpaqueToken` (Task 10), `UserRepository` (Task 12), `PendingAuthTokenService` (Task 18), `TotpService`/`SecretCipher`/`PasswordHasher` (Task 7), `generateTemporaryPassword`-adjacent pattern, `RecordAuditEventUseCase` (Task 9).
- Produces: `IssueSessionUseCase.execute(user: User, ip?, userAgent?): Promise<{ accessToken: string; refreshToken: string }>` — reutilizado por Task 22 (`VerifyTotpUseCase`). Token `BACKUP_CODE_REPOSITORY` y la interfaz `BackupCodeRepository` — usado por Task 22 (verificación por código de respaldo). `EnrollTotpUseCase.execute(input): Promise<{ otpAuthUri: string; secret: string }>` y `ConfirmTotpEnrollmentUseCase.execute(input): Promise<{ accessToken: string; refreshToken: string; backupCodes: string[] }>`. `POST /auth/2fa/enroll` y `POST /auth/2fa/enroll/confirm`.

- [ ] **Step 1: Escribir el test de `IssueSessionUseCase` que falla**

`apps/api/src/modules/auth/application/issue-session.use-case.spec.ts`:
```ts
import { Role } from "@verixc/shared";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { User } from "../../users/domain/user";
import { UserRepository } from "../../users/domain/user.repository";
import { AccessTokenService } from "../infrastructure/access-token.service";
import { RefreshTokenRepository } from "../domain/refresh-token.repository";
import { IssueSessionUseCase } from "./issue-session.use-case";

const user: User = {
  id: "user-1",
  email: "admin@verixc.local",
  passwordHash: "hash",
  role: Role.SUPER_ADMIN,
  totpSecret: "secret",
  totpEnabled: true,
  mustChangePassword: false,
  isActive: true,
  lastLoginAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe("IssueSessionUseCase", () => {
  it("emite accessToken y refreshToken, persiste el hash, y marca lastLoginAt", async () => {
    const accessTokenService = { sign: jest.fn().mockReturnValue("access-token"), verify: jest.fn() } as unknown as AccessTokenService;
    const refreshTokenRepository: jest.Mocked<RefreshTokenRepository> = {
      create: jest.fn().mockResolvedValue({ id: "rt-1" }),
      findByTokenHash: jest.fn(),
      revoke: jest.fn(),
      revokeAllForUser: jest.fn(),
    };
    const userRepository = { update: jest.fn() } as unknown as jest.Mocked<UserRepository>;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;

    const useCase = new IssueSessionUseCase(accessTokenService, refreshTokenRepository, userRepository, recordAuditEvent);
    const result = await useCase.execute(user, "127.0.0.1", "jest");

    expect(result.accessToken).toBe("access-token");
    expect(result.refreshToken).toEqual(expect.any(String));
    expect(refreshTokenRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "user-1", ip: "127.0.0.1", userAgent: "jest" }),
    );
    expect(userRepository.update).toHaveBeenCalledWith("user-1", { lastLoginAt: expect.any(Date) });
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(expect.objectContaining({ action: "LOGIN_SUCCESS" }));
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter api test issue-session.use-case`
Expected: FAIL — `Cannot find module './issue-session.use-case'`

- [ ] **Step 3: Implementar `IssueSessionUseCase`**

`apps/api/src/modules/auth/application/issue-session.use-case.ts`:
```ts
import { randomBytes } from "crypto";
import { Inject, Injectable } from "@nestjs/common";
import { hashOpaqueToken } from "../../../shared/security/hash-opaque-token";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { User } from "../../users/domain/user";
import { USER_REPOSITORY, UserRepository } from "../../users/domain/user.repository";
import { AccessTokenService } from "../infrastructure/access-token.service";
import { REFRESH_TOKEN_REPOSITORY, RefreshTokenRepository } from "../domain/refresh-token.repository";

const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

@Injectable()
export class IssueSessionUseCase {
  constructor(
    private readonly accessTokenService: AccessTokenService,
    @Inject(REFRESH_TOKEN_REPOSITORY) private readonly refreshTokenRepository: RefreshTokenRepository,
    @Inject(USER_REPOSITORY) private readonly userRepository: UserRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(user: User, ip?: string, userAgent?: string): Promise<{ accessToken: string; refreshToken: string }> {
    const accessToken = this.accessTokenService.sign({ sub: user.id, role: user.role });

    const refreshToken = randomBytes(32).toString("base64url");
    await this.refreshTokenRepository.create({
      userId: user.id,
      tokenHash: hashOpaqueToken(refreshToken),
      expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
      ip,
      userAgent,
    });

    await this.userRepository.update(user.id, { lastLoginAt: new Date() });
    await this.recordAuditEvent.execute({
      actorUserId: user.id,
      action: "LOGIN_SUCCESS",
      entityType: "User",
      entityId: user.id,
      ip,
      userAgent,
    });

    return { accessToken, refreshToken };
  }
}
```

- [ ] **Step 4: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test issue-session.use-case`
Expected: PASS.

- [ ] **Step 5: Definir el puerto `BackupCodeRepository`**

`apps/api/src/modules/auth/domain/backup-code.repository.ts`:
```ts
export interface BackupCode {
  id: string;
  userId: string;
  codeHash: string;
  usedAt: Date | null;
}

export const BACKUP_CODE_REPOSITORY = Symbol("BackupCodeRepository");

export interface BackupCodeRepository {
  createMany(userId: string, codeHashes: string[]): Promise<void>;
  findUnusedByUser(userId: string): Promise<BackupCode[]>;
  markUsed(id: string): Promise<void>;
}
```

- [ ] **Step 6: Escribir el test de integración que falla**

`apps/api/src/modules/auth/infrastructure/prisma-backup-code.repository.integration-spec.ts`:
```ts
import { PrismaService } from "../../../core/prisma/prisma.service";
import { PrismaBackupCodeRepository } from "./prisma-backup-code.repository";

describe("PrismaBackupCodeRepository (integración)", () => {
  let prisma: PrismaService;
  let repository: PrismaBackupCodeRepository;
  let userId: string;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaBackupCodeRepository(prisma);
    const user = await prisma.user.create({
      data: { email: "backup-code-test@verixc.local", passwordHash: "x", role: "OPERATOR" },
    });
    userId = user.id;
  });

  afterAll(async () => {
    await prisma.backupCode.deleteMany({ where: { userId } });
    await prisma.user.delete({ where: { id: userId } });
    await prisma.$disconnect();
  });

  it("crea varios códigos, los lista como no usados, y marca uno como usado", async () => {
    await repository.createMany(userId, ["hash-1", "hash-2"]);
    const unused = await repository.findUnusedByUser(userId);
    expect(unused).toHaveLength(2);

    await repository.markUsed(unused[0].id);
    const stillUnused = await repository.findUnusedByUser(userId);
    expect(stillUnused).toHaveLength(1);
  });
});
```

- [ ] **Step 7: Ejecutar y verificar que falla**

Run: `pnpm --filter api test prisma-backup-code.repository.integration-spec`
Expected: FAIL — `Cannot find module './prisma-backup-code.repository'`

- [ ] **Step 8: Implementar `PrismaBackupCodeRepository`**

`apps/api/src/modules/auth/infrastructure/prisma-backup-code.repository.ts`:
```ts
import { Inject, Injectable } from "@nestjs/common";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { BackupCode, BackupCodeRepository } from "../domain/backup-code.repository";

@Injectable()
export class PrismaBackupCodeRepository implements BackupCodeRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async createMany(userId: string, codeHashes: string[]): Promise<void> {
    await this.prisma.backupCode.createMany({
      data: codeHashes.map((codeHash) => ({ userId, codeHash })),
    });
  }

  findUnusedByUser(userId: string): Promise<BackupCode[]> {
    return this.prisma.backupCode.findMany({ where: { userId, usedAt: null } });
  }

  async markUsed(id: string): Promise<void> {
    await this.prisma.backupCode.update({ where: { id }, data: { usedAt: new Date() } });
  }
}
```

- [ ] **Step 9: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test prisma-backup-code.repository.integration-spec`
Expected: PASS.

- [ ] **Step 10: Escribir el test de `EnrollTotpUseCase` que falla**

`apps/api/src/modules/auth/application/enroll-totp.use-case.spec.ts`:
```ts
import { Role } from "@verixc/shared";
import { SecretCipher } from "../../../shared/security/secret-cipher";
import { TotpService } from "../../../shared/security/totp.service";
import { User } from "../../users/domain/user";
import { UserRepository } from "../../users/domain/user.repository";
import { PendingAuthTokenService } from "../infrastructure/pending-auth-token.service";
import { EnrollTotpUseCase } from "./enroll-totp.use-case";

const user: User = {
  id: "user-1",
  email: "admin@verixc.local",
  passwordHash: "hash",
  role: Role.SUPER_ADMIN,
  totpSecret: null,
  totpEnabled: false,
  mustChangePassword: false,
  isActive: true,
  lastLoginAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe("EnrollTotpUseCase", () => {
  it("genera un secreto, lo cifra y persiste, y devuelve la URI otpauth", async () => {
    const userRepository = {
      findById: jest.fn().mockResolvedValue(user),
      update: jest.fn().mockResolvedValue(user),
    } as unknown as jest.Mocked<UserRepository>;
    const pendingAuthTokenService = { verify: jest.fn().mockReturnValue({ userId: "user-1" }) } as unknown as PendingAuthTokenService;
    const totpService = {
      generateSecret: jest.fn().mockReturnValue("PLAIN-SECRET"),
      buildOtpAuthUri: jest.fn().mockReturnValue("otpauth://totp/VERIXC:admin@verixc.local?secret=PLAIN-SECRET"),
      verifyCode: jest.fn(),
    } as unknown as TotpService;
    const secretCipher = { encrypt: jest.fn().mockReturnValue("ENCRYPTED"), decrypt: jest.fn() } as unknown as SecretCipher;

    const useCase = new EnrollTotpUseCase(userRepository, pendingAuthTokenService, totpService, secretCipher);
    const result = await useCase.execute({ pendingAuthToken: "token" });

    expect(result.secret).toBe("PLAIN-SECRET");
    expect(result.otpAuthUri).toContain("otpauth://totp/");
    expect(userRepository.update).toHaveBeenCalledWith("user-1", { totpSecret: "ENCRYPTED" });
  });
});
```

- [ ] **Step 11: Ejecutar y verificar que falla**

Run: `pnpm --filter api test enroll-totp.use-case`
Expected: FAIL — `Cannot find module './enroll-totp.use-case'`

- [ ] **Step 12: Implementar `EnrollTotpUseCase`**

`apps/api/src/modules/auth/application/enroll-totp.use-case.ts`:
```ts
import { Inject, Injectable, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { SecretCipher } from "../../../shared/security/secret-cipher";
import { TotpService } from "../../../shared/security/totp.service";
import { USER_REPOSITORY, UserRepository } from "../../users/domain/user.repository";
import { PendingAuthTokenService } from "../infrastructure/pending-auth-token.service";

export interface EnrollTotpInput {
  pendingAuthToken: string;
}

@Injectable()
export class EnrollTotpUseCase {
  constructor(
    @Inject(USER_REPOSITORY) private readonly userRepository: UserRepository,
    private readonly pendingAuthTokenService: PendingAuthTokenService,
    private readonly totpService: TotpService,
    private readonly secretCipher: SecretCipher,
  ) {}

  async execute(input: EnrollTotpInput): Promise<{ secret: string; otpAuthUri: string }> {
    let userId: string;
    try {
      userId = this.pendingAuthTokenService.verify(input.pendingAuthToken).userId;
    } catch {
      throw new UnauthorizedException("pendingAuthToken inválido o expirado");
    }

    const user = await this.userRepository.findById(userId);
    if (!user) throw new NotFoundException("usuario no encontrado");

    const secret = this.totpService.generateSecret();
    await this.userRepository.update(userId, { totpSecret: this.secretCipher.encrypt(secret) });

    return { secret, otpAuthUri: this.totpService.buildOtpAuthUri(secret, user.email) };
  }
}
```

- [ ] **Step 13: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test enroll-totp.use-case`
Expected: PASS.

- [ ] **Step 14: Escribir el test de `ConfirmTotpEnrollmentUseCase` que falla**

`apps/api/src/modules/auth/application/confirm-totp-enrollment.use-case.spec.ts`:
```ts
import { Role } from "@verixc/shared";
import { PasswordHasher } from "../../../shared/security/password-hasher";
import { SecretCipher } from "../../../shared/security/secret-cipher";
import { TotpService } from "../../../shared/security/totp.service";
import { User } from "../../users/domain/user";
import { UserRepository } from "../../users/domain/user.repository";
import { BackupCodeRepository } from "../domain/backup-code.repository";
import { PendingAuthTokenService } from "../infrastructure/pending-auth-token.service";
import { IssueSessionUseCase } from "./issue-session.use-case";
import { ConfirmTotpEnrollmentUseCase } from "./confirm-totp-enrollment.use-case";

const user: User = {
  id: "user-1",
  email: "admin@verixc.local",
  passwordHash: "hash",
  role: Role.SUPER_ADMIN,
  totpSecret: "ENCRYPTED",
  totpEnabled: false,
  mustChangePassword: false,
  isActive: true,
  lastLoginAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe("ConfirmTotpEnrollmentUseCase", () => {
  it("activa totpEnabled, genera 10 códigos de respaldo y emite sesión", async () => {
    const userRepository = {
      findById: jest.fn().mockResolvedValue(user),
      update: jest.fn().mockResolvedValue({ ...user, totpEnabled: true }),
    } as unknown as jest.Mocked<UserRepository>;
    const pendingAuthTokenService = { verify: jest.fn().mockReturnValue({ userId: "user-1" }) } as unknown as PendingAuthTokenService;
    const totpService = { verifyCode: jest.fn().mockReturnValue(true) } as unknown as TotpService;
    const secretCipher = { decrypt: jest.fn().mockReturnValue("PLAIN-SECRET") } as unknown as SecretCipher;
    const passwordHasher = { hash: jest.fn().mockResolvedValue("code-hash") } as unknown as PasswordHasher;
    const backupCodeRepository: jest.Mocked<BackupCodeRepository> = {
      createMany: jest.fn(),
      findUnusedByUser: jest.fn(),
      markUsed: jest.fn(),
    };
    const issueSession = { execute: jest.fn().mockResolvedValue({ accessToken: "at", refreshToken: "rt" }) } as unknown as IssueSessionUseCase;

    const useCase = new ConfirmTotpEnrollmentUseCase(
      userRepository,
      pendingAuthTokenService,
      totpService,
      secretCipher,
      passwordHasher,
      backupCodeRepository,
      issueSession,
    );
    const result = await useCase.execute({ pendingAuthToken: "token", code: "123456" });

    expect(userRepository.update).toHaveBeenCalledWith("user-1", { totpEnabled: true });
    expect(result.backupCodes).toHaveLength(10);
    expect(new Set(result.backupCodes).size).toBe(10);
    expect(backupCodeRepository.createMany).toHaveBeenCalledWith("user-1", expect.arrayContaining([expect.any(String)]));
    expect(result.accessToken).toBe("at");
  });

  it("rechaza un código TOTP incorrecto", async () => {
    const userRepository = { findById: jest.fn().mockResolvedValue(user), update: jest.fn() } as unknown as jest.Mocked<UserRepository>;
    const pendingAuthTokenService = { verify: jest.fn().mockReturnValue({ userId: "user-1" }) } as unknown as PendingAuthTokenService;
    const totpService = { verifyCode: jest.fn().mockReturnValue(false) } as unknown as TotpService;
    const secretCipher = { decrypt: jest.fn().mockReturnValue("PLAIN-SECRET") } as unknown as SecretCipher;
    const passwordHasher = { hash: jest.fn() } as unknown as PasswordHasher;
    const backupCodeRepository = { createMany: jest.fn(), findUnusedByUser: jest.fn(), markUsed: jest.fn() } as unknown as BackupCodeRepository;
    const issueSession = { execute: jest.fn() } as unknown as IssueSessionUseCase;

    const useCase = new ConfirmTotpEnrollmentUseCase(
      userRepository,
      pendingAuthTokenService,
      totpService,
      secretCipher,
      passwordHasher,
      backupCodeRepository,
      issueSession,
    );
    await expect(useCase.execute({ pendingAuthToken: "token", code: "000000" })).rejects.toThrow(
      "código TOTP inválido",
    );
  });
});
```

- [ ] **Step 15: Ejecutar y verificar que falla**

Run: `pnpm --filter api test confirm-totp-enrollment.use-case`
Expected: FAIL — `Cannot find module './confirm-totp-enrollment.use-case'`

- [ ] **Step 16: Implementar `ConfirmTotpEnrollmentUseCase`**

`apps/api/src/modules/auth/application/confirm-totp-enrollment.use-case.ts`:
```ts
import { Inject, Injectable, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { PasswordHasher } from "../../../shared/security/password-hasher";
import { SecretCipher } from "../../../shared/security/secret-cipher";
import { TotpService } from "../../../shared/security/totp.service";
import { generateTemporaryPassword } from "../../../shared/security/generate-temporary-password";
import { USER_REPOSITORY, UserRepository } from "../../users/domain/user.repository";
import { BACKUP_CODE_REPOSITORY, BackupCodeRepository } from "../domain/backup-code.repository";
import { PendingAuthTokenService } from "../infrastructure/pending-auth-token.service";
import { IssueSessionUseCase } from "./issue-session.use-case";

export interface ConfirmTotpEnrollmentInput {
  pendingAuthToken: string;
  code: string;
}

const BACKUP_CODE_COUNT = 10;

@Injectable()
export class ConfirmTotpEnrollmentUseCase {
  constructor(
    @Inject(USER_REPOSITORY) private readonly userRepository: UserRepository,
    private readonly pendingAuthTokenService: PendingAuthTokenService,
    private readonly totpService: TotpService,
    private readonly secretCipher: SecretCipher,
    private readonly passwordHasher: PasswordHasher,
    @Inject(BACKUP_CODE_REPOSITORY) private readonly backupCodeRepository: BackupCodeRepository,
    private readonly issueSession: IssueSessionUseCase,
  ) {}

  async execute(input: ConfirmTotpEnrollmentInput): Promise<{ accessToken: string; refreshToken: string; backupCodes: string[] }> {
    let userId: string;
    try {
      userId = this.pendingAuthTokenService.verify(input.pendingAuthToken).userId;
    } catch {
      throw new UnauthorizedException("pendingAuthToken inválido o expirado");
    }

    const user = await this.userRepository.findById(userId);
    if (!user || !user.totpSecret) throw new NotFoundException("usuario no encontrado o sin enrolamiento iniciado");

    const plainSecret = this.secretCipher.decrypt(user.totpSecret);
    if (!this.totpService.verifyCode(plainSecret, input.code)) {
      throw new UnauthorizedException("código TOTP inválido");
    }

    const updatedUser = await this.userRepository.update(userId, { totpEnabled: true });

    const backupCodes = Array.from({ length: BACKUP_CODE_COUNT }, () => generateTemporaryPassword());
    const codeHashes = await Promise.all(backupCodes.map((code) => this.passwordHasher.hash(code)));
    await this.backupCodeRepository.createMany(userId, codeHashes);

    const session = await this.issueSession.execute(updatedUser);
    return { ...session, backupCodes };
  }
}
```

- [ ] **Step 17: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test confirm-totp-enrollment.use-case`
Expected: PASS — 2 tests verdes.

- [ ] **Step 18: Agregar los endpoints al `AuthController`**

`apps/api/src/modules/auth/presentation/auth.controller.ts` — agregar imports e inyecciones de `EnrollTotpUseCase` y `ConfirmTotpEnrollmentUseCase`, y:
```ts
  @Post("2fa/enroll")
  handleEnroll(@Body() dto: { pendingAuthToken: string }) {
    return this.enrollTotp.execute(dto);
  }

  @Post("2fa/enroll/confirm")
  handleEnrollConfirm(@Body() dto: { pendingAuthToken: string; code: string }, @Res({ passthrough: true }) res: Response) {
    return this.confirmTotpEnrollment.execute(dto).then(({ refreshToken, ...body }) => {
      res.cookie("refreshToken", refreshToken, { httpOnly: true, secure: true, sameSite: "strict" });
      return body;
    });
  }
```
(agregar `import { Res } from "@nestjs/common"; import type { Response } from "express";` al inicio del archivo).

- [ ] **Step 19: Registrar los nuevos providers en `AuthModule`**

`apps/api/src/modules/auth/auth.module.ts` — agregar `IssueSessionUseCase`, `EnrollTotpUseCase`, `ConfirmTotpEnrollmentUseCase` a `providers`, `{ provide: BACKUP_CODE_REPOSITORY, useClass: PrismaBackupCodeRepository }`, y los imports correspondientes; agregarlos al constructor de `AuthController`.

- [ ] **Step 20: Agregar los tests e2e**

`apps/api/src/modules/auth/presentation/auth.controller.e2e-spec.ts` — agregar:
```ts
describe("POST /auth/2fa/enroll (e2e)", () => {
  it("rechaza un pendingAuthToken inválido (401)", async () => {
    const res = await request(app.getHttpServer()).post("/auth/2fa/enroll").send({ pendingAuthToken: "invalido" });
    expect(res.status).toBe(401);
  });
});
```

- [ ] **Step 21: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test:e2e auth.controller`
Expected: PASS.

- [ ] **Step 22: Commit**

```bash
git add apps/api/src/modules/auth
git commit -m "feat: add TOTP enrollment flow with backup codes and session issuance"
```

---

### Task 22: `VerifyTotpUseCase` (código TOTP o de respaldo) + `POST /auth/2fa/verify`

**Files:**
- Create: `apps/api/src/modules/auth/application/verify-totp.use-case.ts`
- Create: `apps/api/src/modules/auth/application/verify-totp.use-case.spec.ts`
- Modify: `apps/api/src/modules/auth/presentation/auth.controller.ts`
- Modify: `apps/api/src/modules/auth/presentation/auth.controller.e2e-spec.ts`
- Modify: `apps/api/src/modules/auth/auth.module.ts`

**Interfaces:**
- Consumes: `IssueSessionUseCase` (Task 21), `BackupCodeRepository` (Task 21), `NotificationPort`/`NOTIFICATION_PORT` (Task 11), `TotpService`/`SecretCipher`/`PasswordHasher` (Task 7), `UserRepository` (Task 12), `PendingAuthTokenService` (Task 18), `RecordAuditEventUseCase` (Task 9).
- Produces: `VerifyTotpUseCase.execute(input: { pendingAuthToken: string; code: string }, ip?, userAgent?): Promise<{ accessToken: string; refreshToken: string }>`. `POST /auth/2fa/verify` — paso final del login para cuentas ya enroladas.

- [ ] **Step 1: Escribir el test unitario que falla**

`apps/api/src/modules/auth/application/verify-totp.use-case.spec.ts`:
```ts
import { Role } from "@verixc/shared";
import { PasswordHasher } from "../../../shared/security/password-hasher";
import { SecretCipher } from "../../../shared/security/secret-cipher";
import { TotpService } from "../../../shared/security/totp.service";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { User } from "../../users/domain/user";
import { UserRepository } from "../../users/domain/user.repository";
import { BackupCodeRepository } from "../domain/backup-code.repository";
import { NotificationPort } from "../domain/notification.port";
import { PendingAuthTokenService } from "../infrastructure/pending-auth-token.service";
import { IssueSessionUseCase } from "./issue-session.use-case";
import { VerifyTotpUseCase } from "./verify-totp.use-case";

const user: User = {
  id: "user-1",
  email: "admin@verixc.local",
  passwordHash: "hash",
  role: Role.SUPER_ADMIN,
  totpSecret: "ENCRYPTED",
  totpEnabled: true,
  mustChangePassword: false,
  isActive: true,
  lastLoginAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

function buildDeps() {
  const userRepository = { findById: jest.fn().mockResolvedValue(user) } as unknown as jest.Mocked<UserRepository>;
  const pendingAuthTokenService = { verify: jest.fn().mockReturnValue({ userId: "user-1" }) } as unknown as PendingAuthTokenService;
  const secretCipher = { decrypt: jest.fn().mockReturnValue("PLAIN-SECRET") } as unknown as SecretCipher;
  const totpService = { verifyCode: jest.fn() } as unknown as TotpService;
  const passwordHasher = { verify: jest.fn() } as unknown as PasswordHasher;
  const backupCodeRepository: jest.Mocked<BackupCodeRepository> = {
    createMany: jest.fn(),
    findUnusedByUser: jest.fn().mockResolvedValue([]),
    markUsed: jest.fn(),
  };
  const notificationPort = { sendSecurityAlert: jest.fn() } as unknown as NotificationPort;
  const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
  const issueSession = { execute: jest.fn().mockResolvedValue({ accessToken: "at", refreshToken: "rt" }) } as unknown as IssueSessionUseCase;
  return { userRepository, pendingAuthTokenService, secretCipher, totpService, passwordHasher, backupCodeRepository, notificationPort, recordAuditEvent, issueSession };
}

describe("VerifyTotpUseCase", () => {
  it("emite sesión con un código TOTP válido", async () => {
    const deps = buildDeps();
    (deps.totpService.verifyCode as jest.Mock).mockReturnValue(true);
    const useCase = new VerifyTotpUseCase(
      deps.userRepository, deps.pendingAuthTokenService, deps.secretCipher, deps.totpService,
      deps.passwordHasher, deps.backupCodeRepository, deps.notificationPort, deps.recordAuditEvent, deps.issueSession,
    );
    const result = await useCase.execute({ pendingAuthToken: "token", code: "123456" });
    expect(result.accessToken).toBe("at");
    expect(deps.notificationPort.sendSecurityAlert).not.toHaveBeenCalled();
  });

  it("emite sesión con un código de respaldo válido, lo marca usado y notifica", async () => {
    const deps = buildDeps();
    (deps.totpService.verifyCode as jest.Mock).mockReturnValue(false);
    (deps.backupCodeRepository.findUnusedByUser as jest.Mock).mockResolvedValue([{ id: "bc-1", userId: "user-1", codeHash: "hash", usedAt: null }]);
    (deps.passwordHasher.verify as jest.Mock).mockResolvedValue(true);

    const useCase = new VerifyTotpUseCase(
      deps.userRepository, deps.pendingAuthTokenService, deps.secretCipher, deps.totpService,
      deps.passwordHasher, deps.backupCodeRepository, deps.notificationPort, deps.recordAuditEvent, deps.issueSession,
    );
    const result = await useCase.execute({ pendingAuthToken: "token", code: "backup-code-1" });

    expect(result.accessToken).toBe("at");
    expect(deps.backupCodeRepository.markUsed).toHaveBeenCalledWith("bc-1");
    expect(deps.notificationPort.sendSecurityAlert).toHaveBeenCalledWith(
      expect.objectContaining({ type: "BACKUP_CODE_USED", userEmail: "admin@verixc.local" }),
    );
    expect(deps.recordAuditEvent.execute).toHaveBeenCalledWith(expect.objectContaining({ action: "BACKUP_CODE_USED" }));
  });

  it("rechaza si ni el TOTP ni ningún código de respaldo coinciden", async () => {
    const deps = buildDeps();
    (deps.totpService.verifyCode as jest.Mock).mockReturnValue(false);
    const useCase = new VerifyTotpUseCase(
      deps.userRepository, deps.pendingAuthTokenService, deps.secretCipher, deps.totpService,
      deps.passwordHasher, deps.backupCodeRepository, deps.notificationPort, deps.recordAuditEvent, deps.issueSession,
    );
    await expect(useCase.execute({ pendingAuthToken: "token", code: "000000" })).rejects.toThrow("código 2FA inválido");
    expect(deps.recordAuditEvent.execute).toHaveBeenCalledWith(expect.objectContaining({ action: "LOGIN_2FA_FAILURE" }));
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter api test verify-totp.use-case`
Expected: FAIL — `Cannot find module './verify-totp.use-case'`

- [ ] **Step 3: Implementar `VerifyTotpUseCase`**

`apps/api/src/modules/auth/application/verify-totp.use-case.ts`:
```ts
import { Inject, Injectable, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { PasswordHasher } from "../../../shared/security/password-hasher";
import { SecretCipher } from "../../../shared/security/secret-cipher";
import { TotpService } from "../../../shared/security/totp.service";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { USER_REPOSITORY, UserRepository } from "../../users/domain/user.repository";
import { BACKUP_CODE_REPOSITORY, BackupCodeRepository } from "../domain/backup-code.repository";
import { NOTIFICATION_PORT, NotificationPort } from "../domain/notification.port";
import { PendingAuthTokenService } from "../infrastructure/pending-auth-token.service";
import { IssueSessionUseCase } from "./issue-session.use-case";

export interface VerifyTotpInput {
  pendingAuthToken: string;
  code: string;
}

@Injectable()
export class VerifyTotpUseCase {
  constructor(
    @Inject(USER_REPOSITORY) private readonly userRepository: UserRepository,
    private readonly pendingAuthTokenService: PendingAuthTokenService,
    private readonly secretCipher: SecretCipher,
    private readonly totpService: TotpService,
    private readonly passwordHasher: PasswordHasher,
    @Inject(BACKUP_CODE_REPOSITORY) private readonly backupCodeRepository: BackupCodeRepository,
    @Inject(NOTIFICATION_PORT) private readonly notificationPort: NotificationPort,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
    private readonly issueSession: IssueSessionUseCase,
  ) {}

  async execute(input: VerifyTotpInput, ip?: string, userAgent?: string): Promise<{ accessToken: string; refreshToken: string }> {
    let userId: string;
    try {
      userId = this.pendingAuthTokenService.verify(input.pendingAuthToken).userId;
    } catch {
      throw new UnauthorizedException("pendingAuthToken inválido o expirado");
    }

    const user = await this.userRepository.findById(userId);
    if (!user || !user.totpSecret) throw new NotFoundException("usuario no encontrado o sin 2FA activo");

    const plainSecret = this.secretCipher.decrypt(user.totpSecret);
    if (this.totpService.verifyCode(plainSecret, input.code)) {
      return this.issueSession.execute(user, ip, userAgent);
    }

    const unusedCodes = await this.backupCodeRepository.findUnusedByUser(userId);
    for (const backupCode of unusedCodes) {
      if (await this.passwordHasher.verify(backupCode.codeHash, input.code)) {
        await this.backupCodeRepository.markUsed(backupCode.id);
        await this.notificationPort.sendSecurityAlert({
          type: "BACKUP_CODE_USED",
          userEmail: user.email,
          occurredAt: new Date(),
        });
        await this.recordAuditEvent.execute({
          actorUserId: userId,
          action: "BACKUP_CODE_USED",
          entityType: "User",
          entityId: userId,
          ip,
          userAgent,
        });
        return this.issueSession.execute(user, ip, userAgent);
      }
    }

    await this.recordAuditEvent.execute({
      actorUserId: userId,
      action: "LOGIN_2FA_FAILURE",
      entityType: "User",
      entityId: userId,
      ip,
      userAgent,
    });
    throw new UnauthorizedException("código 2FA inválido");
  }
}
```

- [ ] **Step 4: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test verify-totp.use-case`
Expected: PASS — 3 tests verdes.

- [ ] **Step 5: Agregar el endpoint al `AuthController`**

`apps/api/src/modules/auth/presentation/auth.controller.ts` — agregar import e inyección de `VerifyTotpUseCase`, y:
```ts
  @Post("2fa/verify")
  handleVerify(
    @Body() dto: { pendingAuthToken: string; code: string },
    @Ip() ip: string,
    @Headers("user-agent") userAgent: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.verifyTotp.execute(dto, ip, userAgent).then(({ refreshToken, ...body }) => {
      res.cookie("refreshToken", refreshToken, { httpOnly: true, secure: true, sameSite: "strict" });
      return body;
    });
  }
```

- [ ] **Step 6: Registrar `VerifyTotpUseCase` en `AuthModule`**

`apps/api/src/modules/auth/auth.module.ts` — agregarlo a `providers` y al constructor de `AuthController`.

- [ ] **Step 7: Agregar el test e2e**

`apps/api/src/modules/auth/presentation/auth.controller.e2e-spec.ts` — agregar:
```ts
describe("POST /auth/2fa/verify (e2e)", () => {
  it("rechaza un pendingAuthToken inválido (401)", async () => {
    const res = await request(app.getHttpServer()).post("/auth/2fa/verify").send({ pendingAuthToken: "invalido", code: "000000" });
    expect(res.status).toBe(401);
  });
});
```

- [ ] **Step 8: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test:e2e auth.controller`
Expected: PASS.

- [ ] **Step 9: Commit**

```bash
git add apps/api/src/modules/auth
git commit -m "feat: add VerifyTotpUseCase with backup code fallback and security alert"
```

---

### Task 23: `cookie-parser` + `RefreshTokenUseCase` (rotación + detección de reuso) + `POST /auth/refresh`

**Files:**
- Create: `apps/api/src/modules/auth/application/refresh-token.use-case.ts`
- Create: `apps/api/src/modules/auth/application/refresh-token.use-case.spec.ts`
- Modify: `apps/api/src/main.ts`
- Modify: `apps/api/src/modules/auth/presentation/auth.controller.ts`
- Modify: `apps/api/src/modules/auth/presentation/auth.controller.e2e-spec.ts`
- Modify: `apps/api/src/modules/auth/auth.module.ts`
- Modify: `apps/api/package.json`

**Interfaces:**
- Consumes: `RefreshTokenRepository` (Task 10), `hashOpaqueToken` (Task 10), `AccessTokenService` (Task 13), `UserRepository` (Task 12), `NotificationPort` (Task 11), `RecordAuditEventUseCase` (Task 9).
- Produces: `RefreshTokenUseCase.execute(plainToken: string, ip?, userAgent?): Promise<{ accessToken: string; refreshToken: string }>`. `POST /auth/refresh` (lee la cookie `refreshToken`, público — el access token pudo haber expirado).

- [ ] **Step 1: Añadir `cookie-parser`**

`apps/api/package.json` — agregar a `dependencies`: `"cookie-parser": "^1.4.6"`; a `devDependencies`: `"@types/cookie-parser": "^1.4.7"`.

Run: `pnpm install`

- [ ] **Step 2: Registrar el middleware en `main.ts`**

`apps/api/src/main.ts`:
```ts
import { NestFactory } from "@nestjs/core";
import cookieParser from "cookie-parser";
import { AppModule } from "./app.module";

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.use(cookieParser());
  app.enableCors({ origin: process.env.WEB_ORIGIN ?? "http://localhost:5173", credentials: true });
  await app.listen(process.env.PORT ?? 3000);
}
bootstrap();
```

- [ ] **Step 3: Escribir el test unitario que falla**

`apps/api/src/modules/auth/application/refresh-token.use-case.spec.ts`:
```ts
import { UnauthorizedException } from "@nestjs/common";
import { Role } from "@verixc/shared";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { User } from "../../users/domain/user";
import { UserRepository } from "../../users/domain/user.repository";
import { AccessTokenService } from "../infrastructure/access-token.service";
import { NotificationPort } from "../domain/notification.port";
import { RefreshTokenRepository } from "../domain/refresh-token.repository";
import { RefreshTokenUseCase } from "./refresh-token.use-case";

const user: User = {
  id: "user-1",
  email: "admin@verixc.local",
  passwordHash: "hash",
  role: Role.SUPER_ADMIN,
  totpSecret: "secret",
  totpEnabled: true,
  mustChangePassword: false,
  isActive: true,
  lastLoginAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

function buildDeps() {
  const refreshTokenRepository: jest.Mocked<RefreshTokenRepository> = {
    create: jest.fn().mockResolvedValue({ id: "rt-2" }),
    findByTokenHash: jest.fn(),
    revoke: jest.fn(),
    revokeAllForUser: jest.fn(),
  };
  const accessTokenService = { sign: jest.fn().mockReturnValue("new-access-token"), verify: jest.fn() } as unknown as AccessTokenService;
  const userRepository = { findById: jest.fn().mockResolvedValue(user) } as unknown as jest.Mocked<UserRepository>;
  const notificationPort = { sendSecurityAlert: jest.fn() } as unknown as NotificationPort;
  const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
  return { refreshTokenRepository, accessTokenService, userRepository, notificationPort, recordAuditEvent };
}

describe("RefreshTokenUseCase", () => {
  it("rota el refresh token y emite un nuevo access token", async () => {
    const deps = buildDeps();
    (deps.refreshTokenRepository.findByTokenHash as jest.Mock).mockResolvedValue({
      id: "rt-1", userId: "user-1", tokenHash: "h", revokedAt: null, expiresAt: new Date(Date.now() + 60_000),
    });
    const useCase = new RefreshTokenUseCase(deps.refreshTokenRepository, deps.accessTokenService, deps.userRepository, deps.notificationPort, deps.recordAuditEvent);

    const result = await useCase.execute("plain-token", "127.0.0.1", "jest");

    expect(result.accessToken).toBe("new-access-token");
    expect(deps.refreshTokenRepository.revoke).toHaveBeenCalledWith("rt-1");
    expect(deps.refreshTokenRepository.create).toHaveBeenCalled();
  });

  it("rechaza y revoca todas las sesiones si detecta reuso de un token ya rotado", async () => {
    const deps = buildDeps();
    (deps.refreshTokenRepository.findByTokenHash as jest.Mock).mockResolvedValue({
      id: "rt-1", userId: "user-1", tokenHash: "h", revokedAt: new Date(), expiresAt: new Date(Date.now() + 60_000),
    });
    const useCase = new RefreshTokenUseCase(deps.refreshTokenRepository, deps.accessTokenService, deps.userRepository, deps.notificationPort, deps.recordAuditEvent);

    await expect(useCase.execute("plain-token")).rejects.toThrow(UnauthorizedException);
    expect(deps.refreshTokenRepository.revokeAllForUser).toHaveBeenCalledWith("user-1");
    expect(deps.notificationPort.sendSecurityAlert).toHaveBeenCalledWith(
      expect.objectContaining({ type: "REFRESH_TOKEN_REUSE_DETECTED" }),
    );
    expect(deps.recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({ action: "REFRESH_TOKEN_REUSE_DETECTED" }),
    );
  });

  it("rechaza un token desconocido", async () => {
    const deps = buildDeps();
    (deps.refreshTokenRepository.findByTokenHash as jest.Mock).mockResolvedValue(null);
    const useCase = new RefreshTokenUseCase(deps.refreshTokenRepository, deps.accessTokenService, deps.userRepository, deps.notificationPort, deps.recordAuditEvent);
    await expect(useCase.execute("desconocido")).rejects.toThrow(UnauthorizedException);
  });

  it("rechaza un token expirado", async () => {
    const deps = buildDeps();
    (deps.refreshTokenRepository.findByTokenHash as jest.Mock).mockResolvedValue({
      id: "rt-1", userId: "user-1", tokenHash: "h", revokedAt: null, expiresAt: new Date(Date.now() - 1000),
    });
    const useCase = new RefreshTokenUseCase(deps.refreshTokenRepository, deps.accessTokenService, deps.userRepository, deps.notificationPort, deps.recordAuditEvent);
    await expect(useCase.execute("expirado")).rejects.toThrow(UnauthorizedException);
  });
});
```

- [ ] **Step 4: Ejecutar y verificar que falla**

Run: `pnpm --filter api test refresh-token.use-case`
Expected: FAIL — `Cannot find module './refresh-token.use-case'`

- [ ] **Step 5: Implementar `RefreshTokenUseCase`**

`apps/api/src/modules/auth/application/refresh-token.use-case.ts`:
```ts
import { randomBytes } from "crypto";
import { Inject, Injectable, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { hashOpaqueToken } from "../../../shared/security/hash-opaque-token";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { USER_REPOSITORY, UserRepository } from "../../users/domain/user.repository";
import { AccessTokenService } from "../infrastructure/access-token.service";
import { NOTIFICATION_PORT, NotificationPort } from "../domain/notification.port";
import { REFRESH_TOKEN_REPOSITORY, RefreshTokenRepository } from "../domain/refresh-token.repository";

const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

@Injectable()
export class RefreshTokenUseCase {
  constructor(
    @Inject(REFRESH_TOKEN_REPOSITORY) private readonly refreshTokenRepository: RefreshTokenRepository,
    private readonly accessTokenService: AccessTokenService,
    @Inject(USER_REPOSITORY) private readonly userRepository: UserRepository,
    @Inject(NOTIFICATION_PORT) private readonly notificationPort: NotificationPort,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(plainToken: string, ip?: string, userAgent?: string): Promise<{ accessToken: string; refreshToken: string }> {
    const tokenHash = hashOpaqueToken(plainToken);
    const stored = await this.refreshTokenRepository.findByTokenHash(tokenHash);
    if (!stored) throw new UnauthorizedException("refresh token desconocido");

    if (stored.revokedAt) {
      await this.refreshTokenRepository.revokeAllForUser(stored.userId);
      const user = await this.userRepository.findById(stored.userId);
      if (user) {
        await this.notificationPort.sendSecurityAlert({
          type: "REFRESH_TOKEN_REUSE_DETECTED",
          userEmail: user.email,
          occurredAt: new Date(),
        });
      }
      await this.recordAuditEvent.execute({
        actorUserId: stored.userId,
        action: "REFRESH_TOKEN_REUSE_DETECTED",
        entityType: "User",
        entityId: stored.userId,
        ip,
        userAgent,
      });
      throw new UnauthorizedException("refresh token inválido");
    }

    if (stored.expiresAt.getTime() < Date.now()) {
      throw new UnauthorizedException("refresh token expirado");
    }

    const user = await this.userRepository.findById(stored.userId);
    if (!user) throw new NotFoundException("usuario no encontrado");

    await this.refreshTokenRepository.revoke(stored.id);

    const newPlainToken = randomBytes(32).toString("base64url");
    await this.refreshTokenRepository.create({
      userId: user.id,
      tokenHash: hashOpaqueToken(newPlainToken),
      expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
      ip,
      userAgent,
    });

    await this.recordAuditEvent.execute({
      actorUserId: user.id,
      action: "REFRESH_TOKEN_ROTATED",
      entityType: "User",
      entityId: user.id,
      ip,
      userAgent,
    });

    return { accessToken: this.accessTokenService.sign({ sub: user.id, role: user.role }), refreshToken: newPlainToken };
  }
}
```

- [ ] **Step 6: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test refresh-token.use-case`
Expected: PASS — 4 tests verdes.

- [ ] **Step 7: Agregar el endpoint al `AuthController`**

`apps/api/src/modules/auth/presentation/auth.controller.ts` — agregar import e inyección de `RefreshTokenUseCase`, y (agregar `import type { Request } from "express";` y `import { Req } from "@nestjs/common";`):
```ts
  @Post("refresh")
  handleRefresh(@Req() req: Request, @Ip() ip: string, @Headers("user-agent") userAgent: string, @Res({ passthrough: true }) res: Response) {
    const token = req.cookies?.refreshToken;
    if (!token) throw new UnauthorizedException("falta la cookie refreshToken");
    return this.refreshTokenUseCase.execute(token, ip, userAgent).then(({ refreshToken, ...body }) => {
      res.cookie("refreshToken", refreshToken, { httpOnly: true, secure: true, sameSite: "strict" });
      return body;
    });
  }
```
(agregar `import { UnauthorizedException } from "@nestjs/common";` si no está ya importado).

- [ ] **Step 8: Registrar `RefreshTokenUseCase` en `AuthModule`**

`apps/api/src/modules/auth/auth.module.ts` — agregarlo a `providers` y al constructor de `AuthController`.

- [ ] **Step 9: Agregar el test e2e**

`apps/api/src/modules/auth/presentation/auth.controller.e2e-spec.ts` — agregar:
```ts
describe("POST /auth/refresh (e2e)", () => {
  it("rechaza sin cookie refreshToken (401)", async () => {
    const res = await request(app.getHttpServer()).post("/auth/refresh");
    expect(res.status).toBe(401);
  });
});
```

- [ ] **Step 10: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test:e2e auth.controller`
Expected: PASS.

- [ ] **Step 11: Commit**

```bash
git add apps/api/src/main.ts apps/api/src/modules/auth apps/api/package.json pnpm-lock.yaml
git commit -m "feat: add refresh token rotation with reuse detection"
```

---

### Task 24: `LogoutUseCase` + `RevokeAllSessionsUseCase` + controllers

**Files:**
- Create: `apps/api/src/modules/auth/application/logout.use-case.ts`
- Create: `apps/api/src/modules/auth/application/logout.use-case.spec.ts`
- Create: `apps/api/src/modules/auth/application/revoke-all-sessions.use-case.ts`
- Create: `apps/api/src/modules/auth/application/revoke-all-sessions.use-case.spec.ts`
- Modify: `apps/api/src/modules/auth/presentation/auth.controller.ts`
- Modify: `apps/api/src/modules/auth/presentation/auth.controller.e2e-spec.ts`
- Modify: `apps/api/src/modules/auth/auth.module.ts`

**Interfaces:**
- Consumes: `RefreshTokenRepository` (Task 10), `hashOpaqueToken` (Task 10), `JwtAuthGuard`/`@CurrentUser` (Task 13), `RecordAuditEventUseCase` (Task 9).
- Produces: `LogoutUseCase.execute(plainToken: string, actorUserId?: string): Promise<void>`. `RevokeAllSessionsUseCase.execute(userId: string): Promise<void>`. `POST /auth/logout` (público, opera sobre la cookie). `POST /auth/sessions/revoke-all` (requiere sesión autenticada).

- [ ] **Step 1: Escribir los tests unitarios que fallan**

`apps/api/src/modules/auth/application/logout.use-case.spec.ts`:
```ts
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { RefreshTokenRepository } from "../domain/refresh-token.repository";
import { LogoutUseCase } from "./logout.use-case";

describe("LogoutUseCase", () => {
  it("revoca el refresh token encontrado por su hash y audita", async () => {
    const refreshTokenRepository: jest.Mocked<RefreshTokenRepository> = {
      create: jest.fn(),
      findByTokenHash: jest.fn().mockResolvedValue({ id: "rt-1", userId: "user-1" }),
      revoke: jest.fn(),
      revokeAllForUser: jest.fn(),
    };
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;

    const useCase = new LogoutUseCase(refreshTokenRepository, recordAuditEvent);
    await useCase.execute("plain-token");

    expect(refreshTokenRepository.revoke).toHaveBeenCalledWith("rt-1");
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(expect.objectContaining({ action: "LOGOUT" }));
  });

  it("no falla si el token ya no existe (logout idempotente)", async () => {
    const refreshTokenRepository: jest.Mocked<RefreshTokenRepository> = {
      create: jest.fn(),
      findByTokenHash: jest.fn().mockResolvedValue(null),
      revoke: jest.fn(),
      revokeAllForUser: jest.fn(),
    };
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;

    const useCase = new LogoutUseCase(refreshTokenRepository, recordAuditEvent);
    await expect(useCase.execute("desconocido")).resolves.toBeUndefined();
    expect(refreshTokenRepository.revoke).not.toHaveBeenCalled();
  });
});
```

`apps/api/src/modules/auth/application/revoke-all-sessions.use-case.spec.ts`:
```ts
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { RefreshTokenRepository } from "../domain/refresh-token.repository";
import { RevokeAllSessionsUseCase } from "./revoke-all-sessions.use-case";

describe("RevokeAllSessionsUseCase", () => {
  it("revoca todas las sesiones del usuario y audita", async () => {
    const refreshTokenRepository: jest.Mocked<RefreshTokenRepository> = {
      create: jest.fn(),
      findByTokenHash: jest.fn(),
      revoke: jest.fn(),
      revokeAllForUser: jest.fn(),
    };
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;

    const useCase = new RevokeAllSessionsUseCase(refreshTokenRepository, recordAuditEvent);
    await useCase.execute("user-1");

    expect(refreshTokenRepository.revokeAllForUser).toHaveBeenCalledWith("user-1");
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({ action: "ALL_SESSIONS_REVOKED", entityId: "user-1" }),
    );
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que fallan**

Run: `pnpm --filter api test logout.use-case revoke-all-sessions.use-case`
Expected: FAIL — módulos no encontrados.

- [ ] **Step 3: Implementar ambos casos de uso**

`apps/api/src/modules/auth/application/logout.use-case.ts`:
```ts
import { Inject, Injectable } from "@nestjs/common";
import { hashOpaqueToken } from "../../../shared/security/hash-opaque-token";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { REFRESH_TOKEN_REPOSITORY, RefreshTokenRepository } from "../domain/refresh-token.repository";

@Injectable()
export class LogoutUseCase {
  constructor(
    @Inject(REFRESH_TOKEN_REPOSITORY) private readonly refreshTokenRepository: RefreshTokenRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(plainToken: string): Promise<void> {
    const stored = await this.refreshTokenRepository.findByTokenHash(hashOpaqueToken(plainToken));
    if (!stored) return;

    await this.refreshTokenRepository.revoke(stored.id);
    await this.recordAuditEvent.execute({
      actorUserId: stored.userId,
      action: "LOGOUT",
      entityType: "User",
      entityId: stored.userId,
    });
  }
}
```

`apps/api/src/modules/auth/application/revoke-all-sessions.use-case.ts`:
```ts
import { Inject, Injectable } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { REFRESH_TOKEN_REPOSITORY, RefreshTokenRepository } from "../domain/refresh-token.repository";

@Injectable()
export class RevokeAllSessionsUseCase {
  constructor(
    @Inject(REFRESH_TOKEN_REPOSITORY) private readonly refreshTokenRepository: RefreshTokenRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(userId: string): Promise<void> {
    await this.refreshTokenRepository.revokeAllForUser(userId);
    await this.recordAuditEvent.execute({
      actorUserId: userId,
      action: "ALL_SESSIONS_REVOKED",
      entityType: "User",
      entityId: userId,
    });
  }
}
```

- [ ] **Step 4: Ejecutar y verificar que pasan**

Run: `pnpm --filter api test logout.use-case revoke-all-sessions.use-case`
Expected: PASS.

- [ ] **Step 5: Agregar los endpoints al `AuthController`**

`apps/api/src/modules/auth/presentation/auth.controller.ts` — agregar imports e inyecciones, y:
```ts
  @Post("logout")
  async handleLogout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token = req.cookies?.refreshToken;
    if (token) await this.logoutUseCase.execute(token);
    res.clearCookie("refreshToken");
    return { success: true };
  }

  @Post("sessions/revoke-all")
  @UseGuards(JwtAuthGuard)
  handleRevokeAll(@CurrentUser() actor: AuthenticatedUser) {
    return this.revokeAllSessions.execute(actor.id);
  }
```
(agregar `import { UseGuards } from "@nestjs/common";`, `import { JwtAuthGuard } from "./jwt-auth.guard";`, `import { CurrentUser, AuthenticatedUser } from "./current-user.decorator";`).

- [ ] **Step 6: Registrar los casos de uso en `AuthModule`**

`apps/api/src/modules/auth/auth.module.ts` — agregar `LogoutUseCase` y `RevokeAllSessionsUseCase` a `providers` y al constructor de `AuthController`.

- [ ] **Step 7: Agregar los tests e2e**

`apps/api/src/modules/auth/presentation/auth.controller.e2e-spec.ts` — agregar:
```ts
describe("POST /auth/logout (e2e)", () => {
  it("responde éxito incluso sin cookie (idempotente)", async () => {
    const res = await request(app.getHttpServer()).post("/auth/logout");
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ success: true });
  });
});

describe("POST /auth/sessions/revoke-all (e2e)", () => {
  it("rechaza sin token de acceso (401)", async () => {
    const res = await request(app.getHttpServer()).post("/auth/sessions/revoke-all");
    expect(res.status).toBe(401);
  });
});
```

- [ ] **Step 8: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test:e2e auth.controller`
Expected: PASS.

- [ ] **Step 9: Commit**

```bash
git add apps/api/src/modules/auth
git commit -m "feat: add LogoutUseCase and RevokeAllSessionsUseCase"
```

---

### Task 25: `StepUpToken` (schema + migración) + `StepUpAuthUseCase` + `StepUpGuard` reutilizable

**Files:**
- Modify: `apps/api/prisma/schema.prisma`
- Create: `apps/api/src/modules/auth/domain/step-up-token.repository.ts`
- Create: `apps/api/src/modules/auth/infrastructure/prisma-step-up-token.repository.ts`
- Create: `apps/api/src/modules/auth/infrastructure/prisma-step-up-token.repository.integration-spec.ts`
- Create: `apps/api/src/modules/auth/application/step-up-auth.use-case.ts`
- Create: `apps/api/src/modules/auth/application/step-up-auth.use-case.spec.ts`
- Create: `apps/api/src/modules/auth/presentation/require-step-up.decorator.ts`
- Create: `apps/api/src/modules/auth/presentation/step-up.guard.ts`
- Create: `apps/api/src/modules/auth/presentation/step-up.guard.spec.ts`
- Modify: `apps/api/src/modules/auth/presentation/auth.controller.ts`
- Modify: `apps/api/src/modules/auth/presentation/auth.controller.e2e-spec.ts`
- Modify: `apps/api/src/modules/auth/auth.module.ts`

**Interfaces:**
- Consumes: `PrismaService` (Task 6), `hashOpaqueToken` (Task 10), `SecretCipher`/`TotpService` (Task 7), `UserRepository` (Task 12), `JwtAuthGuard`/`@CurrentUser` (Task 13).
- Produces: `StepUpAuthUseCase.execute(code: string, userId: string): Promise<{ stepUpToken: string }>`. `@RequireStepUp()` + `StepUpGuard` — primitivo genérico sin consumidores todavía en este módulo (lo usará el módulo 6 al cambiar la wallet receptora, CLAUDE.md sección 5). `POST /auth/step-up/verify` (requiere sesión autenticada).

Nota de implementación (ejecución mecánica de un requisito ya aprobado, no una nueva decisión de política): el "solo uso" exige estado en servidor — un JWT stateless no puede invalidarse tras su primer uso. Se persiste igual que los códigos de respaldo (hash + `usedAt`), mismo patrón ya aprobado en este documento.

- [ ] **Step 1: Agregar el modelo `StepUpToken` al schema**

`apps/api/prisma/schema.prisma` — agregar el modelo y la relación inversa en `User`:
```prisma
model StepUpToken {
  id        String    @id @default(uuid())
  userId    String
  user      User      @relation(fields: [userId], references: [id])
  tokenHash String
  usedAt    DateTime?
  expiresAt DateTime
  createdAt DateTime  @default(now())

  @@index([tokenHash])
}
```
Y en `model User`, agregar dentro del bloque: `stepUpTokens StepUpToken[]`.

- [ ] **Step 2: Generar la migración**

Run: `pnpm --filter api prisma:migrate --name add_step_up_token`
Expected: nueva migración creada, tabla `StepUpToken` en la DB de dev.

- [ ] **Step 3: Definir el puerto `StepUpTokenRepository`**

`apps/api/src/modules/auth/domain/step-up-token.repository.ts`:
```ts
export interface NewStepUpToken {
  userId: string;
  tokenHash: string;
  expiresAt: Date;
}

export interface StepUpToken extends NewStepUpToken {
  id: string;
  usedAt: Date | null;
  createdAt: Date;
}

export const STEP_UP_TOKEN_REPOSITORY = Symbol("StepUpTokenRepository");

export interface StepUpTokenRepository {
  create(input: NewStepUpToken): Promise<StepUpToken>;
  findByTokenHash(tokenHash: string): Promise<StepUpToken | null>;
  markUsed(id: string): Promise<void>;
}
```

- [ ] **Step 4: Escribir el test de integración que falla**

`apps/api/src/modules/auth/infrastructure/prisma-step-up-token.repository.integration-spec.ts`:
```ts
import { PrismaService } from "../../../core/prisma/prisma.service";
import { PrismaStepUpTokenRepository } from "./prisma-step-up-token.repository";

describe("PrismaStepUpTokenRepository (integración)", () => {
  let prisma: PrismaService;
  let repository: PrismaStepUpTokenRepository;
  let userId: string;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaStepUpTokenRepository(prisma);
    const user = await prisma.user.create({
      data: { email: "step-up-test@verixc.local", passwordHash: "x", role: "SUPER_ADMIN" },
    });
    userId = user.id;
  });

  afterAll(async () => {
    await prisma.stepUpToken.deleteMany({ where: { userId } });
    await prisma.user.delete({ where: { id: userId } });
    await prisma.$disconnect();
  });

  it("crea, encuentra por hash y marca como usado", async () => {
    const created = await repository.create({
      userId,
      tokenHash: "step-up-hash-1",
      expiresAt: new Date(Date.now() + 120_000),
    });
    expect(created.usedAt).toBeNull();

    await repository.markUsed(created.id);
    const found = await repository.findByTokenHash("step-up-hash-1");
    expect(found?.usedAt).not.toBeNull();
  });
});
```

- [ ] **Step 5: Ejecutar y verificar que falla**

Run: `pnpm --filter api test prisma-step-up-token.repository.integration-spec`
Expected: FAIL — `Cannot find module './prisma-step-up-token.repository'`

- [ ] **Step 6: Implementar `PrismaStepUpTokenRepository`**

`apps/api/src/modules/auth/infrastructure/prisma-step-up-token.repository.ts`:
```ts
import { Inject, Injectable } from "@nestjs/common";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { NewStepUpToken, StepUpToken, StepUpTokenRepository } from "../domain/step-up-token.repository";

@Injectable()
export class PrismaStepUpTokenRepository implements StepUpTokenRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  create(input: NewStepUpToken): Promise<StepUpToken> {
    return this.prisma.stepUpToken.create({ data: input });
  }

  findByTokenHash(tokenHash: string): Promise<StepUpToken | null> {
    return this.prisma.stepUpToken.findFirst({ where: { tokenHash } });
  }

  async markUsed(id: string): Promise<void> {
    await this.prisma.stepUpToken.update({ where: { id }, data: { usedAt: new Date() } });
  }
}
```

- [ ] **Step 7: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test prisma-step-up-token.repository.integration-spec`
Expected: PASS.

- [ ] **Step 8: Escribir el test de `StepUpAuthUseCase` que falla**

`apps/api/src/modules/auth/application/step-up-auth.use-case.spec.ts`:
```ts
import { UnauthorizedException } from "@nestjs/common";
import { Role } from "@verixc/shared";
import { SecretCipher } from "../../../shared/security/secret-cipher";
import { TotpService } from "../../../shared/security/totp.service";
import { User } from "../../users/domain/user";
import { UserRepository } from "../../users/domain/user.repository";
import { StepUpTokenRepository } from "../domain/step-up-token.repository";
import { StepUpAuthUseCase } from "./step-up-auth.use-case";

const user: User = {
  id: "user-1",
  email: "admin@verixc.local",
  passwordHash: "hash",
  role: Role.SUPER_ADMIN,
  totpSecret: "ENCRYPTED",
  totpEnabled: true,
  mustChangePassword: false,
  isActive: true,
  lastLoginAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe("StepUpAuthUseCase", () => {
  it("devuelve un stepUpToken si el código TOTP es correcto", async () => {
    const userRepository = { findById: jest.fn().mockResolvedValue(user) } as unknown as jest.Mocked<UserRepository>;
    const secretCipher = { decrypt: jest.fn().mockReturnValue("PLAIN-SECRET") } as unknown as SecretCipher;
    const totpService = { verifyCode: jest.fn().mockReturnValue(true) } as unknown as TotpService;
    const stepUpTokenRepository: jest.Mocked<StepUpTokenRepository> = {
      create: jest.fn().mockResolvedValue({ id: "sut-1" }),
      findByTokenHash: jest.fn(),
      markUsed: jest.fn(),
    };

    const useCase = new StepUpAuthUseCase(userRepository, secretCipher, totpService, stepUpTokenRepository);
    const result = await useCase.execute("123456", "user-1");

    expect(result.stepUpToken).toEqual(expect.any(String));
    expect(stepUpTokenRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "user-1" }),
    );
  });

  it("rechaza un código TOTP incorrecto", async () => {
    const userRepository = { findById: jest.fn().mockResolvedValue(user) } as unknown as jest.Mocked<UserRepository>;
    const secretCipher = { decrypt: jest.fn().mockReturnValue("PLAIN-SECRET") } as unknown as SecretCipher;
    const totpService = { verifyCode: jest.fn().mockReturnValue(false) } as unknown as TotpService;
    const stepUpTokenRepository = { create: jest.fn(), findByTokenHash: jest.fn(), markUsed: jest.fn() } as unknown as StepUpTokenRepository;

    const useCase = new StepUpAuthUseCase(userRepository, secretCipher, totpService, stepUpTokenRepository);
    await expect(useCase.execute("000000", "user-1")).rejects.toThrow(UnauthorizedException);
  });
});
```

- [ ] **Step 9: Ejecutar y verificar que falla**

Run: `pnpm --filter api test step-up-auth.use-case`
Expected: FAIL — `Cannot find module './step-up-auth.use-case'`

- [ ] **Step 10: Implementar `StepUpAuthUseCase`**

`apps/api/src/modules/auth/application/step-up-auth.use-case.ts`:
```ts
import { randomBytes } from "crypto";
import { Inject, Injectable, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { hashOpaqueToken } from "../../../shared/security/hash-opaque-token";
import { SecretCipher } from "../../../shared/security/secret-cipher";
import { TotpService } from "../../../shared/security/totp.service";
import { USER_REPOSITORY, UserRepository } from "../../users/domain/user.repository";
import { STEP_UP_TOKEN_REPOSITORY, StepUpTokenRepository } from "../domain/step-up-token.repository";

const STEP_UP_TOKEN_TTL_MS = 2 * 60 * 1000;

@Injectable()
export class StepUpAuthUseCase {
  constructor(
    @Inject(USER_REPOSITORY) private readonly userRepository: UserRepository,
    private readonly secretCipher: SecretCipher,
    private readonly totpService: TotpService,
    @Inject(STEP_UP_TOKEN_REPOSITORY) private readonly stepUpTokenRepository: StepUpTokenRepository,
  ) {}

  async execute(code: string, userId: string): Promise<{ stepUpToken: string }> {
    const user = await this.userRepository.findById(userId);
    if (!user || !user.totpSecret) throw new NotFoundException("usuario no encontrado o sin 2FA activo");

    const plainSecret = this.secretCipher.decrypt(user.totpSecret);
    if (!this.totpService.verifyCode(plainSecret, code)) {
      throw new UnauthorizedException("código TOTP inválido");
    }

    const plainToken = randomBytes(32).toString("base64url");
    await this.stepUpTokenRepository.create({
      userId,
      tokenHash: hashOpaqueToken(plainToken),
      expiresAt: new Date(Date.now() + STEP_UP_TOKEN_TTL_MS),
    });

    return { stepUpToken: plainToken };
  }
}
```

- [ ] **Step 11: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test step-up-auth.use-case`
Expected: PASS — 2 tests verdes.

- [ ] **Step 12: Escribir el test de `StepUpGuard` que falla**

`apps/api/src/modules/auth/presentation/step-up.guard.spec.ts`:
```ts
import { ExecutionContext, UnauthorizedException } from "@nestjs/common";
import { hashOpaqueToken } from "../../../shared/security/hash-opaque-token";
import { StepUpTokenRepository } from "../domain/step-up-token.repository";
import { StepUpGuard } from "./step-up.guard";

function contextWithBody(body: Record<string, unknown>): ExecutionContext {
  const request = { body, headers: {} };
  return { switchToHttp: () => ({ getRequest: () => request }) } as unknown as ExecutionContext;
}

describe("StepUpGuard", () => {
  it("permite el paso y marca el token como usado si es válido y no ha sido usado", async () => {
    const repository: jest.Mocked<StepUpTokenRepository> = {
      create: jest.fn(),
      findByTokenHash: jest.fn().mockResolvedValue({ id: "sut-1", usedAt: null, expiresAt: new Date(Date.now() + 60_000) }),
      markUsed: jest.fn(),
    };
    const guard = new StepUpGuard(repository);

    const result = await guard.canActivate(contextWithBody({ stepUpToken: "plain-token" }));

    expect(result).toBe(true);
    expect(repository.markUsed).toHaveBeenCalledWith("sut-1");
  });

  it("rechaza un token ya usado", async () => {
    const repository: jest.Mocked<StepUpTokenRepository> = {
      create: jest.fn(),
      findByTokenHash: jest.fn().mockResolvedValue({ id: "sut-1", usedAt: new Date(), expiresAt: new Date(Date.now() + 60_000) }),
      markUsed: jest.fn(),
    };
    const guard = new StepUpGuard(repository);
    await expect(guard.canActivate(contextWithBody({ stepUpToken: "plain-token" }))).rejects.toThrow(UnauthorizedException);
  });

  it("rechaza si falta el stepUpToken", async () => {
    const repository = { create: jest.fn(), findByTokenHash: jest.fn(), markUsed: jest.fn() } as unknown as StepUpTokenRepository;
    const guard = new StepUpGuard(repository);
    await expect(guard.canActivate(contextWithBody({}))).rejects.toThrow(UnauthorizedException);
  });
});
```

- [ ] **Step 13: Ejecutar y verificar que falla**

Run: `pnpm --filter api test step-up.guard`
Expected: FAIL — `Cannot find module './step-up.guard'`

- [ ] **Step 14: Implementar `@RequireStepUp()` y `StepUpGuard`**

`apps/api/src/modules/auth/presentation/require-step-up.decorator.ts`:
```ts
import { SetMetadata } from "@nestjs/common";

export const REQUIRE_STEP_UP_KEY = "requireStepUp";
export const RequireStepUp = () => SetMetadata(REQUIRE_STEP_UP_KEY, true);
```

`apps/api/src/modules/auth/presentation/step-up.guard.ts`:
```ts
import { CanActivate, ExecutionContext, Inject, Injectable, UnauthorizedException } from "@nestjs/common";
import { hashOpaqueToken } from "../../../shared/security/hash-opaque-token";
import { STEP_UP_TOKEN_REPOSITORY, StepUpTokenRepository } from "../domain/step-up-token.repository";

@Injectable()
export class StepUpGuard implements CanActivate {
  constructor(@Inject(STEP_UP_TOKEN_REPOSITORY) private readonly repository: StepUpTokenRepository) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const plainToken: string | undefined = request.body?.stepUpToken;
    if (!plainToken) throw new UnauthorizedException("falta stepUpToken");

    const stored = await this.repository.findByTokenHash(hashOpaqueToken(plainToken));
    if (!stored || stored.usedAt || stored.expiresAt.getTime() < Date.now()) {
      throw new UnauthorizedException("stepUpToken inválido, expirado o ya usado");
    }

    await this.repository.markUsed(stored.id);
    return true;
  }
}
```

- [ ] **Step 15: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test step-up.guard`
Expected: PASS — 3 tests verdes.

- [ ] **Step 16: Agregar el endpoint al `AuthController`**

`apps/api/src/modules/auth/presentation/auth.controller.ts` — agregar import e inyección de `StepUpAuthUseCase`, y:
```ts
  @Post("step-up/verify")
  @UseGuards(JwtAuthGuard)
  handleStepUp(@Body() dto: { code: string }, @CurrentUser() actor: AuthenticatedUser) {
    return this.stepUpAuth.execute(dto.code, actor.id);
  }
```

- [ ] **Step 17: Registrar los nuevos providers en `AuthModule`**

`apps/api/src/modules/auth/auth.module.ts` — agregar `{ provide: STEP_UP_TOKEN_REPOSITORY, useClass: PrismaStepUpTokenRepository }`, `StepUpAuthUseCase`, `StepUpGuard` a `providers` (y `StepUpGuard` también a `exports`, para que módulos futuros como el de wallets lo apliquen); agregar `StepUpAuthUseCase` al constructor de `AuthController`.

- [ ] **Step 18: Agregar el test e2e**

`apps/api/src/modules/auth/presentation/auth.controller.e2e-spec.ts` — agregar:
```ts
describe("POST /auth/step-up/verify (e2e)", () => {
  it("rechaza sin token de acceso (401)", async () => {
    const res = await request(app.getHttpServer()).post("/auth/step-up/verify").send({ code: "123456" });
    expect(res.status).toBe(401);
  });
});
```

- [ ] **Step 19: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test:e2e auth.controller`
Expected: PASS.

- [ ] **Step 20: Commit**

```bash
git add apps/api/prisma apps/api/src/modules/auth
git commit -m "feat: add single-use step-up auth primitive"
```

---

### Task 26: Rate limiting con `@nestjs/throttler` en `/auth/login` y `/auth/2fa/verify`

**Files:**
- Modify: `apps/api/src/app.module.ts`
- Modify: `apps/api/src/modules/auth/presentation/auth.controller.ts`
- Create: `apps/api/src/modules/auth/presentation/auth.controller.throttling.e2e-spec.ts`
- Modify: `apps/api/package.json`

**Interfaces:**
- Consumes: `AppModule` (Task 4), `AuthController` (Task 19, 22).
- Produces: `/auth/login` y `/auth/2fa/verify` responden `429 Too Many Requests` al sexto intento en la misma ventana de 60s — protección anti-fuerza-bruta exigida por la spec.

Nota de implementación (simplificación deliberada, sin impacto de seguridad real): `@nestjs/throttler` implementa ventana fija (N solicitudes por TTL), no backoff exponencial verdadero. Una ventana fija de 5 intentos/60s ya cumple el objetivo de mitigar fuerza bruta con la librería estándar del ecosistema NestJS; implementar backoff exponencial a medida sería complejidad innecesaria para el MVP (YAGNI). Se documenta como interpretación práctica de "backoff exponencial" en la spec, no como una reducción de la protección.

- [ ] **Step 1: Añadir dependencia**

`apps/api/package.json` — agregar a `dependencies`: `"@nestjs/throttler": "^6.2.0"`.

Run: `pnpm install`

- [ ] **Step 2: Registrar `ThrottlerModule` en `AppModule`**

`apps/api/src/app.module.ts`:
```ts
import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { ThrottlerModule } from "@nestjs/throttler";
import { HealthController } from "./health/health.controller";
import { PrismaModule } from "./core/prisma/prisma.module";
import { SecurityModule } from "./shared/security/security.module";
import { AuditModule } from "./modules/audit/audit.module";
import { AuthModule } from "./modules/auth/auth.module";
import { UsersModule } from "./modules/users/users.module";

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 5 }]),
    PrismaModule,
    SecurityModule,
    AuditModule,
    AuthModule,
    UsersModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
```

- [ ] **Step 3: Aplicar el guard a los dos endpoints sensibles**

`apps/api/src/modules/auth/presentation/auth.controller.ts` — agregar `import { ThrottlerGuard } from "@nestjs/throttler";` y anotar los dos métodos:
```ts
  @Post("login")
  @UseGuards(ThrottlerGuard)
  handleLogin(...) { ... }
```
```ts
  @Post("2fa/verify")
  @UseGuards(ThrottlerGuard)
  handleVerify(...) { ... }
```
(agregar `UseGuards` a los imports de `@nestjs/common` si no está ya presente en el archivo).

- [ ] **Step 4: Escribir el test e2e que falla**

`apps/api/src/modules/auth/presentation/auth.controller.throttling.e2e-spec.ts`:
```ts
import { Test } from "@nestjs/testing";
import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { AppModule } from "../../../app.module";

describe("Rate limiting en /auth/login (e2e)", () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it("responde 429 al sexto intento en la misma ventana", async () => {
    const attempt = () =>
      request(app.getHttpServer()).post("/auth/login").send({ email: "sin-existir@verixc.local", password: "x" });

    for (let i = 0; i < 5; i++) {
      const res = await attempt();
      expect(res.status).toBe(401);
    }
    const sixth = await attempt();
    expect(sixth.status).toBe(429);
  });
});
```

- [ ] **Step 5: Ejecutar y verificar que falla**

Run: `pnpm --filter api test:e2e auth.controller.throttling`
Expected: FAIL — el sexto intento sigue respondiendo 401, no 429.

- [ ] **Step 6: Verificar que pasa tras el Step 2-3**

Run: `pnpm --filter api test:e2e auth.controller.throttling`
Expected: PASS.

- [ ] **Step 7: Verificar que el resto de la suite del backend sigue en verde**

Run: `pnpm --filter api test && pnpm --filter api test:e2e`
Expected: PASS — ninguna regresión introducida por el guard global.

- [ ] **Step 8: Commit**

```bash
git add apps/api/src/app.module.ts apps/api/src/modules/auth apps/api/package.json pnpm-lock.yaml
git commit -m "feat: add rate limiting to login and 2fa verification endpoints"
```

---

## Fase 8 — Bootstrapping y verificación end-to-end del backend

### Task 27: Script de seed del primer Super Admin

**Files:**
- Create: `apps/api/prisma/seed-super-admin.ts`
- Create: `apps/api/prisma/seed-super-admin.integration-spec.ts`
- Modify: `apps/api/package.json`

**Interfaces:**
- Consumes: `PasswordHasher` (Task 7), `generateTemporaryPassword` (Task 15), `PrismaClient` directo (sin pasar por Nest DI — es un script standalone).
- Produces: `seedSuperAdmin(prisma: PrismaClient, email: string): Promise<{ id: string; temporaryPassword: string }>`, ejecutable vía `pnpm --filter api seed:super-admin` con `SEED_SUPER_ADMIN_EMAIL` en el entorno — resuelve el bootstrapping documentado en la spec (sección 7): nadie puede crear al primer admin vía API.

- [ ] **Step 1: Añadir `ts-node`**

`apps/api/package.json` — agregar a `devDependencies`: `"ts-node": "^10.9.2"`.

Run: `pnpm install`

- [ ] **Step 2: Escribir el test de integración que falla**

`apps/api/prisma/seed-super-admin.integration-spec.ts`:
```ts
import { PrismaClient } from "@prisma/client";
import { seedSuperAdmin } from "./seed-super-admin";

describe("seedSuperAdmin (integración)", () => {
  const prisma = new PrismaClient();
  const email = "seed-test-super-admin@verixc.local";

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email } });
    await prisma.$disconnect();
  });

  it("crea un Super Admin con mustChangePassword=true y totpEnabled=false", async () => {
    const result = await seedSuperAdmin(prisma, email);
    expect(result.temporaryPassword.length).toBeGreaterThanOrEqual(16);

    const created = await prisma.user.findUnique({ where: { id: result.id } });
    expect(created?.role).toBe("SUPER_ADMIN");
    expect(created?.mustChangePassword).toBe(true);
    expect(created?.totpEnabled).toBe(false);
  });

  it("rechaza si el email ya existe", async () => {
    await expect(seedSuperAdmin(prisma, email)).rejects.toThrow("ya existe un usuario");
  });
});
```

- [ ] **Step 3: Ejecutar y verificar que falla**

Run: `pnpm --filter api test seed-super-admin`
Expected: FAIL — `Cannot find module './seed-super-admin'`

- [ ] **Step 4: Implementar el script**

`apps/api/prisma/seed-super-admin.ts`:
```ts
import { PrismaClient } from "@prisma/client";
import { PasswordHasher } from "../src/shared/security/password-hasher";
import { generateTemporaryPassword } from "../src/shared/security/generate-temporary-password";

export async function seedSuperAdmin(
  prisma: PrismaClient,
  email: string,
): Promise<{ id: string; temporaryPassword: string }> {
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) throw new Error(`ya existe un usuario con email ${email}`);

  const hasher = new PasswordHasher();
  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hasher.hash(temporaryPassword);

  const superAdmin = await prisma.user.create({
    data: { email, passwordHash, role: "SUPER_ADMIN", mustChangePassword: true },
  });

  return { id: superAdmin.id, temporaryPassword };
}

async function main() {
  const email = process.env.SEED_SUPER_ADMIN_EMAIL;
  if (!email) {
    console.error("Falta SEED_SUPER_ADMIN_EMAIL en el entorno");
    process.exit(1);
  }

  const prisma = new PrismaClient();
  try {
    const result = await seedSuperAdmin(prisma, email);
    console.log("Super Admin creado:");
    console.log(`  id: ${result.id}`);
    console.log(`  email: ${email}`);
    console.log(`  contraseña temporal (guárdala, no se muestra de nuevo): ${result.temporaryPassword}`);
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main();
}
```

- [ ] **Step 5: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test seed-super-admin`
Expected: PASS — 2 tests verdes.

- [ ] **Step 6: Verificar manualmente el script completo**

Run:
```bash
SEED_SUPER_ADMIN_EMAIL=admin@verixc.local pnpm --filter api seed:super-admin
```
Expected: imprime `id`, `email` y la contraseña temporal en consola; el usuario existe en la DB de dev con `role=SUPER_ADMIN`.

- [ ] **Step 7: Commit**

```bash
git add apps/api/prisma/seed-super-admin.ts apps/api/prisma/seed-super-admin.integration-spec.ts apps/api/package.json pnpm-lock.yaml
git commit -m "feat: add seed script for the first Super Admin account"
```

---

### Task 28: Test e2e del flujo completo (login → cambio de contraseña → enrolamiento 2FA → sesión → refresh con detección de reuso)

**Files:**
- Create: `apps/api/test/full-auth-flow.e2e-spec.ts`
- Modify: `apps/api/package.json`

**Interfaces:**
- Consumes: todos los endpoints de `AuthController` (Task 19-26), `seedSuperAdmin` (Task 27).
- Produces: cobertura e2e de extremo a extremo del camino dorado completo de la spec — no produce interfaces nuevas, es la prueba de integración final del módulo de autenticación.

- [ ] **Step 1: Añadir `otplib` como dependencia de test del propio test (ya está en `dependencies` desde Task 7, se reutiliza)**

Sin cambios de dependencias — `otplib` ya está instalado.

- [ ] **Step 2: Escribir el test e2e completo**

`apps/api/test/full-auth-flow.e2e-spec.ts`:
```ts
import { Test } from "@nestjs/testing";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { authenticator } from "otplib";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { seedSuperAdmin } from "../prisma/seed-super-admin";

function extractRefreshTokenCookie(res: request.Response): string {
  const raw = res.headers["set-cookie"] as unknown as string[];
  const cookie = raw.find((c) => c.startsWith("refreshToken="));
  if (!cookie) throw new Error("no se encontró la cookie refreshToken en la respuesta");
  return cookie.split(";")[0];
}

describe("Flujo completo de autenticación (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  const email = `full-flow-${Date.now()}@verixc.local`;
  let temporaryPassword: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = new PrismaClient();

    const seeded = await seedSuperAdmin(prisma, email);
    temporaryPassword = seeded.temporaryPassword;
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email } });
    await prisma.$disconnect();
    await app.close();
  });

  it("recorre login → cambio de contraseña → enrolamiento 2FA → sesión autenticada → refresh → detección de reuso", async () => {
    const loginRes = await request(app.getHttpServer()).post("/auth/login").send({ email, password: temporaryPassword });
    expect(loginRes.status).toBe(201);
    expect(loginRes.body.status).toBe("CHANGE_PASSWORD_REQUIRED");

    const changePasswordRes = await request(app.getHttpServer())
      .post("/auth/password/change")
      .send({ pendingAuthToken: loginRes.body.pendingAuthToken, newPassword: "unaContraseñaNuevaSegura2026" });
    expect(changePasswordRes.status).toBe(201);
    expect(changePasswordRes.body.status).toBe("TOTP_ENROLLMENT_REQUIRED");

    const enrollRes = await request(app.getHttpServer())
      .post("/auth/2fa/enroll")
      .send({ pendingAuthToken: changePasswordRes.body.pendingAuthToken });
    expect(enrollRes.status).toBe(201);
    expect(enrollRes.body.secret).toBeDefined();

    const validCode = authenticator.generate(enrollRes.body.secret);
    const confirmRes = await request(app.getHttpServer())
      .post("/auth/2fa/enroll/confirm")
      .send({ pendingAuthToken: changePasswordRes.body.pendingAuthToken, code: validCode });
    expect(confirmRes.status).toBe(201);
    expect(confirmRes.body.backupCodes).toHaveLength(10);
    expect(confirmRes.body.accessToken).toBeDefined();

    const firstRefreshCookie = extractRefreshTokenCookie(confirmRes);

    const protectedRes = await request(app.getHttpServer())
      .post("/users")
      .set("Authorization", `Bearer ${confirmRes.body.accessToken}`)
      .send({ email: `operador-full-flow-${Date.now()}@verixc.local` });
    expect(protectedRes.status).toBe(201);

    const refreshRes = await request(app.getHttpServer()).post("/auth/refresh").set("Cookie", firstRefreshCookie);
    expect(refreshRes.status).toBe(201);
    expect(refreshRes.body.accessToken).toBeDefined();

    const reuseRes = await request(app.getHttpServer()).post("/auth/refresh").set("Cookie", firstRefreshCookie);
    expect(reuseRes.status).toBe(401);
  }, 20_000);

  it("un segundo login de la misma cuenta ya configurada exige solo el código 2FA", async () => {
    const secondLoginRes = await request(app.getHttpServer()).post("/auth/login").send({ email, password: "unaContraseñaNuevaSegura2026" });
    expect(secondLoginRes.status).toBe(201);
    expect(secondLoginRes.body.status).toBe("TOTP_VERIFICATION_REQUIRED");
  });
});
```

- [ ] **Step 3: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test:e2e full-auth-flow`
Expected: PASS — 2 tests verdes cubriendo el camino dorado completo de la spec (sección 7 del diseño).

- [ ] **Step 4: Ejecutar toda la suite del backend una última vez**

Run: `pnpm --filter api test && pnpm --filter api test:e2e`
Expected: PASS — todos los tests de las Tareas 1 a 28 en verde, sin regresiones.

- [ ] **Step 5: Commit**

```bash
git add apps/api/test/full-auth-flow.e2e-spec.ts
git commit -m "test: add end-to-end coverage for the full authentication flow"
```

---

## Fase 9 — Frontend: esqueleto, tokens de marca y estado de sesión

### Task 29: Esqueleto Vite + React + Tailwind + PWA con los tokens de la Guía V1.0

**Files:**
- Create: `apps/web/package.json`
- Create: `apps/web/tsconfig.json`
- Create: `apps/web/vite.config.ts`
- Create: `apps/web/index.html`
- Create: `apps/web/tailwind.config.ts`
- Create: `apps/web/postcss.config.js`
- Create: `apps/web/src/main.tsx`
- Create: `apps/web/src/app/App.tsx`
- Create: `apps/web/src/app/App.test.tsx`
- Create: `apps/web/src/index.css`
- Create: `apps/web/src/vite-env.d.ts`

**Interfaces:**
- Consumes: `@verixc/config` (Task 2).
- Produces: `App` — componente raíz sobre el que Task 30-32 agregan providers y router. Clases utilitarias Tailwind con los colores exactos de la Guía V1.0 (`brand-primary`, `brand-secondary`, `brand-premium`, `surface`, `surface-secondary`, `text-primary`, `text-secondary`, `success`, `warning`, `danger`) disponibles para toda pantalla futura.

Nota: los valores de color son una copia literal de la Guía de Identidad Visual V1.0 (`#0B1120`, `#111827`, `#60A5FA`, `#06B6D4`, `#D4AF37`, `#22C55E`, `#F59E0B`, `#EF4444`, `#F8FAFC`, `#CBD5E1`) — no se proponen alternativas, así que no requiere aprobación aparte de la ya dada al documento de diseño.

- [ ] **Step 1: Escribir el test que falla**

`apps/web/src/app/App.test.tsx`:
```tsx
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { App } from "./App";

describe("App", () => {
  it("renderiza el nombre de la plataforma", () => {
    render(<App />);
    expect(screen.getByText("VERIXC")).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter web test`
Expected: FAIL — `Cannot find module './App'` (el proyecto ni siquiera existe todavía).

- [ ] **Step 3: Crear `apps/web/package.json`**

```json
{
  "name": "web",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc -b && vite build",
    "test": "vitest run",
    "lint": "eslint \"src/**/*.{ts,tsx}\""
  },
  "dependencies": {
    "react": "^18.3.0",
    "react-dom": "^18.3.0"
  },
  "devDependencies": {
    "@testing-library/jest-dom": "^6.4.0",
    "@testing-library/react": "^16.0.0",
    "@types/react": "^18.3.0",
    "@types/react-dom": "^18.3.0",
    "@vitejs/plugin-react": "^4.3.0",
    "autoprefixer": "^10.4.0",
    "jsdom": "^25.0.0",
    "postcss": "^8.4.0",
    "tailwindcss": "^3.4.0",
    "typescript": "^5.5.0",
    "vite": "^5.4.0",
    "vite-plugin-pwa": "^0.20.0",
    "vitest": "^2.0.0"
  }
}
```

- [ ] **Step 4: Crear `apps/web/tsconfig.json`**

```json
{
  "extends": "../../packages/config/tsconfig.base.json",
  "compilerOptions": {
    "jsx": "react-jsx",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "types": ["vite/client", "vitest/globals"]
  },
  "include": ["src"]
}
```

- [ ] **Step 5: Crear `apps/web/vite.config.ts`**

```ts
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      manifest: {
        name: "VERIXC",
        short_name: "VERIXC",
        description: "Campañas promocionales verificables con blockchain",
        theme_color: "#0B1120",
        background_color: "#0B1120",
        display: "standalone",
      },
    }),
  ],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: "./src/setup-tests.ts",
  },
});
```

- [ ] **Step 6: Crear `apps/web/src/setup-tests.ts`**

```ts
import "@testing-library/jest-dom/vitest";
```

- [ ] **Step 7: Crear `apps/web/index.html`**

```html
<!doctype html>
<html lang="es" class="dark">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>VERIXC</title>
  </head>
  <body class="bg-surface text-text-primary">
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
```

- [ ] **Step 8: Crear `apps/web/tailwind.config.ts` con los tokens de la Guía V1.0**

```ts
import type { Config } from "tailwindcss";

export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        surface: "#0B1120",
        "surface-secondary": "#111827",
        "brand-primary": "#60A5FA",
        "brand-secondary": "#06B6D4",
        "brand-premium": "#D4AF37",
        success: "#22C55E",
        warning: "#F59E0B",
        danger: "#EF4444",
        "text-primary": "#F8FAFC",
        "text-secondary": "#CBD5E1",
      },
      backgroundImage: {
        "brand-gradient": "linear-gradient(135deg, #60A5FA, #06B6D4)",
      },
      fontFamily: {
        sans: ["Inter", "Geist", "Manrope", "sans-serif"],
      },
      borderRadius: {
        card: "16px",
      },
    },
  },
  plugins: [],
} satisfies Config;
```

- [ ] **Step 9: Crear `apps/web/postcss.config.js`**

```js
export default {
  plugins: { tailwindcss: {}, autoprefixer: {} },
};
```

- [ ] **Step 10: Crear `apps/web/src/index.css`**

```css
@tailwind base;
@tailwind components;
@tailwind utilities;
```

- [ ] **Step 11: Crear `apps/web/src/vite-env.d.ts`**

```ts
/// <reference types="vite/client" />
```

- [ ] **Step 12: Implementar `App`**

`apps/web/src/app/App.tsx`:
```tsx
export function App() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-surface">
      <h1 className="bg-brand-gradient bg-clip-text text-4xl font-bold text-transparent">VERIXC</h1>
    </main>
  );
}
```

- [ ] **Step 13: Crear `apps/web/src/main.tsx`**

```tsx
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
```

- [ ] **Step 14: Instalar y ejecutar**

Run: `pnpm install && pnpm --filter web test`
Expected: PASS.

- [ ] **Step 15: Commit**

```bash
git add apps/web pnpm-lock.yaml
git commit -m "feat: bootstrap Vite/React/Tailwind PWA with VERIXC brand tokens"
```

---

### Task 30: Cliente HTTP tipado + `QueryProvider` (TanStack Query)

**Files:**
- Create: `apps/web/src/shared/api/http-client.ts`
- Create: `apps/web/src/shared/api/http-client.test.ts`
- Create: `apps/web/src/app/QueryProvider.tsx`
- Modify: `apps/web/src/main.tsx`
- Modify: `apps/web/package.json`
- Create: `apps/web/.env.example`

**Interfaces:**
- Consumes: nada nuevo (usa `fetch` del navegador).
- Produces: `apiFetch<T>(path: string, options?: RequestInit): Promise<T>`, `setAccessToken(token: string | null): void`, `ApiError` — usados por Task 31 (`useAuth`) y todas las pantallas de Task 33 en adelante. `QueryProvider` — envuelve `App` con `QueryClientProvider`.

Nota de implementación (decisión interna, sin impacto de seguridad/alcance): el frontend define sus propios tipos de request/response espejo de los DTOs del backend en cada feature, en vez de importar tipos compartidos adicionales desde `packages/shared` — mantiene `packages/shared` mínimo (solo `Role`, ya usado por ambos lados) sin necesidad de retocar las 28 tareas del backend ya escritas para que exporten sus DTOs.

- [ ] **Step 1: Añadir dependencias**

`apps/web/package.json` — agregar a `dependencies`: `"@tanstack/react-query": "^5.56.0"`.

Run: `pnpm install`

- [ ] **Step 2: Crear `apps/web/.env.example`**

```dotenv
VITE_API_URL=http://localhost:3000
```

- [ ] **Step 3: Escribir el test que falla**

`apps/web/src/shared/api/http-client.test.ts`:
```ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiFetch, ApiError, setAccessToken } from "./http-client";

describe("apiFetch", () => {
  beforeEach(() => {
    setAccessToken(null);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("incluye credentials y el header Authorization cuando hay accessToken", async () => {
    setAccessToken("token-123");
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ hello: "world" }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await apiFetch<{ hello: string }>("/ping");

    expect(result).toEqual({ hello: "world" });
    const [, options] = fetchMock.mock.calls[0];
    expect(options.credentials).toBe("include");
    expect(options.headers.get("Authorization")).toBe("Bearer token-123");
  });

  it("lanza ApiError con el status cuando la respuesta no es ok", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      statusText: "Unauthorized",
      json: async () => ({ message: "credenciales inválidas" }),
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(apiFetch("/auth/login")).rejects.toThrow(ApiError);
  });
});
```

- [ ] **Step 4: Ejecutar y verificar que falla**

Run: `pnpm --filter web test http-client`
Expected: FAIL — `Cannot find module './http-client'`

- [ ] **Step 5: Implementar `http-client.ts`**

`apps/web/src/shared/api/http-client.ts`:
```ts
const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:3000";

let accessToken: string | null = null;

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set("Content-Type", "application/json");
  if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);

  const res = await fetch(`${API_URL}${path}`, { ...options, headers, credentials: "include" });

  if (!res.ok) {
    const body = await res.json().catch(() => ({ message: res.statusText }));
    throw new ApiError(res.status, body.message ?? "error de red");
  }
  if (res.status === 204) return undefined as T;
  return res.json();
}
```

- [ ] **Step 6: Ejecutar y verificar que pasa**

Run: `pnpm --filter web test http-client`
Expected: PASS — 2 tests verdes.

- [ ] **Step 7: Crear `QueryProvider`**

`apps/web/src/app/QueryProvider.tsx`:
```tsx
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PropsWithChildren } from "react";

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
});

export function QueryProvider({ children }: PropsWithChildren) {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}
```

- [ ] **Step 8: Envolver `App` con `QueryProvider`**

`apps/web/src/main.tsx`:
```tsx
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import { QueryProvider } from "./app/QueryProvider";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryProvider>
      <App />
    </QueryProvider>
  </StrictMode>,
);
```

- [ ] **Step 9: Verificar que la app sigue renderizando**

Run: `pnpm --filter web test`
Expected: PASS.

- [ ] **Step 10: Commit**

```bash
git add apps/web pnpm-lock.yaml
git commit -m "feat: add typed http client and TanStack Query provider"
```

---

### Task 31: `decodeJwtPayload` + `AuthProvider`/`useAuth` (refresh silencioso al cargar)

**Files:**
- Create: `apps/web/src/features/auth/hooks/decode-jwt-payload.ts`
- Create: `apps/web/src/features/auth/hooks/decode-jwt-payload.test.ts`
- Create: `apps/web/src/features/auth/hooks/AuthContext.tsx`
- Create: `apps/web/src/features/auth/hooks/AuthContext.test.tsx`
- Modify: `apps/web/src/main.tsx`

**Interfaces:**
- Consumes: `apiFetch`/`setAccessToken` (Task 30).
- Produces: `decodeJwtPayload(token: string): { sub: string; role: "SUPER_ADMIN" | "OPERATOR" }`. `AuthProvider`, `useAuth(): { status, pendingAuthToken, role, setPendingAuth, setAuthenticated, clearSession }` — consumido por Task 32 (guard de rutas) y todas las pantallas de Task 33 en adelante. `status` puede ser `"LOADING" | "UNAUTHENTICATED" | "CHANGE_PASSWORD_REQUIRED" | "TOTP_ENROLLMENT_REQUIRED" | "TOTP_VERIFICATION_REQUIRED" | "AUTHENTICATED"`.

Nota: decodificar el payload del JWT en el cliente (sin verificar firma) es solo para saber qué mostrar en la UI (p. ej. el link a gestión de usuarios solo para `SUPER_ADMIN`) — el payload de un JWT ya es visible para quien posee el token por diseño del formato, y la autorización real la sigue exigiendo el backend en cada endpoint (Task 14). No es una decisión de seguridad nueva, es una lectura de algo que ya es público para el propio cliente.

- [ ] **Step 1: Escribir el test de `decodeJwtPayload` que falla**

`apps/web/src/features/auth/hooks/decode-jwt-payload.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { decodeJwtPayload } from "./decode-jwt-payload";

describe("decodeJwtPayload", () => {
  it("decodifica sub y role del payload", () => {
    const payload = { sub: "user-1", role: "SUPER_ADMIN" };
    const token = `header.${btoa(JSON.stringify(payload))}.signature`;
    expect(decodeJwtPayload(token)).toEqual(payload);
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter web test decode-jwt-payload`
Expected: FAIL — `Cannot find module './decode-jwt-payload'`

- [ ] **Step 3: Implementar `decodeJwtPayload`**

`apps/web/src/features/auth/hooks/decode-jwt-payload.ts`:
```ts
export interface AccessTokenPayload {
  sub: string;
  role: "SUPER_ADMIN" | "OPERATOR";
}

export function decodeJwtPayload(token: string): AccessTokenPayload {
  const [, payload] = token.split(".");
  const normalized = payload.replace(/-/g, "+").replace(/_/g, "/");
  return JSON.parse(atob(normalized));
}
```

- [ ] **Step 4: Ejecutar y verificar que pasa**

Run: `pnpm --filter web test decode-jwt-payload`
Expected: PASS.

- [ ] **Step 5: Escribir el test de `AuthProvider`/`useAuth` que falla**

`apps/web/src/features/auth/hooks/AuthContext.test.tsx`:
```tsx
import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../../shared/api/http-client", async () => {
  const actual = await vi.importActual<typeof import("../../../shared/api/http-client")>(
    "../../../shared/api/http-client",
  );
  return { ...actual, apiFetch: vi.fn(), setAccessToken: vi.fn() };
});

import { apiFetch } from "../../../shared/api/http-client";
import { AuthProvider, useAuth } from "./AuthContext";

function StatusProbe() {
  const { status } = useAuth();
  return <span>{status}</span>;
}

describe("AuthProvider", () => {
  it("pasa a AUTHENTICATED si el refresh silencioso al montar tiene éxito", async () => {
    const fakeToken = `header.${btoa(JSON.stringify({ sub: "user-1", role: "SUPER_ADMIN" }))}.sig`;
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ accessToken: fakeToken });

    render(
      <AuthProvider>
        <StatusProbe />
      </AuthProvider>,
    );

    expect(screen.getByText("LOADING")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText("AUTHENTICATED")).toBeInTheDocument());
  });

  it("pasa a UNAUTHENTICATED si el refresh silencioso falla", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("401"));

    render(
      <AuthProvider>
        <StatusProbe />
      </AuthProvider>,
    );

    await waitFor(() => expect(screen.getByText("UNAUTHENTICATED")).toBeInTheDocument());
  });
});
```

- [ ] **Step 6: Ejecutar y verificar que falla**

Run: `pnpm --filter web test AuthContext`
Expected: FAIL — `Cannot find module './AuthContext'`

- [ ] **Step 7: Implementar `AuthContext`**

`apps/web/src/features/auth/hooks/AuthContext.tsx`:
```tsx
import { createContext, PropsWithChildren, useContext, useEffect, useState } from "react";
import { apiFetch, setAccessToken as setHttpClientAccessToken } from "../../../shared/api/http-client";
import { AccessTokenPayload, decodeJwtPayload } from "./decode-jwt-payload";

export type AuthStatus =
  | "LOADING"
  | "UNAUTHENTICATED"
  | "CHANGE_PASSWORD_REQUIRED"
  | "TOTP_ENROLLMENT_REQUIRED"
  | "TOTP_VERIFICATION_REQUIRED"
  | "AUTHENTICATED";

interface AuthContextValue {
  status: AuthStatus;
  pendingAuthToken: string | null;
  role: AccessTokenPayload["role"] | null;
  setPendingAuth: (token: string, nextStatus: AuthStatus) => void;
  setAuthenticated: (accessToken: string) => void;
  clearSession: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: PropsWithChildren) {
  const [status, setStatus] = useState<AuthStatus>("LOADING");
  const [pendingAuthToken, setPendingAuthToken] = useState<string | null>(null);
  const [role, setRole] = useState<AccessTokenPayload["role"] | null>(null);

  useEffect(() => {
    apiFetch<{ accessToken: string }>("/auth/refresh", { method: "POST" })
      .then(({ accessToken }) => {
        setHttpClientAccessToken(accessToken);
        setRole(decodeJwtPayload(accessToken).role);
        setStatus("AUTHENTICATED");
      })
      .catch(() => setStatus("UNAUTHENTICATED"));
  }, []);

  const setPendingAuth = (token: string, nextStatus: AuthStatus) => {
    setPendingAuthToken(token);
    setStatus(nextStatus);
  };

  const setAuthenticated = (accessToken: string) => {
    setHttpClientAccessToken(accessToken);
    setRole(decodeJwtPayload(accessToken).role);
    setPendingAuthToken(null);
    setStatus("AUTHENTICATED");
  };

  const clearSession = () => {
    setHttpClientAccessToken(null);
    setPendingAuthToken(null);
    setRole(null);
    setStatus("UNAUTHENTICATED");
  };

  return (
    <AuthContext.Provider value={{ status, pendingAuthToken, role, setPendingAuth, setAuthenticated, clearSession }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth debe usarse dentro de AuthProvider");
  return ctx;
}
```

- [ ] **Step 8: Ejecutar y verificar que pasa**

Run: `pnpm --filter web test AuthContext`
Expected: PASS — 2 tests verdes.

- [ ] **Step 9: Envolver `App` con `AuthProvider`**

`apps/web/src/main.tsx` — agregar `AuthProvider` dentro de `QueryProvider`:
```tsx
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import { QueryProvider } from "./app/QueryProvider";
import { AuthProvider } from "./features/auth/hooks/AuthContext";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryProvider>
      <AuthProvider>
        <App />
      </AuthProvider>
    </QueryProvider>
  </StrictMode>,
);
```

- [ ] **Step 10: Verificar que la suite completa del frontend sigue en verde**

Run: `pnpm --filter web test`
Expected: PASS.

- [ ] **Step 11: Commit**

```bash
git add apps/web
git commit -m "feat: add AuthProvider with silent refresh on load"
```

---

### Task 32: `resolveRedirect` + `Gate` (guard de rutas encadenado)

**Files:**
- Create: `apps/web/src/app/resolve-redirect.ts`
- Create: `apps/web/src/app/resolve-redirect.test.ts`
- Create: `apps/web/src/app/Gate.tsx`
- Create: `apps/web/src/app/Gate.test.tsx`
- Modify: `apps/web/src/features/auth/hooks/AuthContext.tsx`
- Modify: `apps/web/package.json`

**Interfaces:**
- Consumes: `AuthStatus`, `AuthContext` (Task 31, se exporta el objeto de contexto además de `useAuth`).
- Produces: `resolveRedirect(status: AuthStatus, pathname: string): string | null`. `Gate` — envuelve el árbol completo de `<Routes>` una sola vez en `AppRouter` (Task 33); usado por Task 33 en adelante.

- [ ] **Step 1: Añadir dependencia**

`apps/web/package.json` — agregar a `dependencies`: `"react-router-dom": "^6.26.0"`.

Run: `pnpm install`

- [ ] **Step 2: Escribir el test de `resolveRedirect` que falla**

`apps/web/src/app/resolve-redirect.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { resolveRedirect } from "./resolve-redirect";

describe("resolveRedirect", () => {
  it("no redirige mientras está LOADING", () => {
    expect(resolveRedirect("LOADING", "/cualquier-cosa")).toBeNull();
  });

  it("fuerza /login si no está autenticado y no está ya en /login", () => {
    expect(resolveRedirect("UNAUTHENTICATED", "/")).toBe("/login");
    expect(resolveRedirect("UNAUTHENTICATED", "/login")).toBeNull();
  });

  it("fuerza /change-password si hay contraseña temporal pendiente", () => {
    expect(resolveRedirect("CHANGE_PASSWORD_REQUIRED", "/")).toBe("/change-password");
    expect(resolveRedirect("CHANGE_PASSWORD_REQUIRED", "/change-password")).toBeNull();
  });

  it("fuerza /2fa/enroll si falta enrolamiento", () => {
    expect(resolveRedirect("TOTP_ENROLLMENT_REQUIRED", "/")).toBe("/2fa/enroll");
  });

  it("fuerza /2fa/verify si falta verificación", () => {
    expect(resolveRedirect("TOTP_VERIFICATION_REQUIRED", "/")).toBe("/2fa/verify");
  });

  it("saca a un usuario ya autenticado de cualquier pantalla de gate, hacia /", () => {
    expect(resolveRedirect("AUTHENTICATED", "/login")).toBe("/");
    expect(resolveRedirect("AUTHENTICATED", "/2fa/verify")).toBe("/");
  });

  it("no redirige a un usuario autenticado dentro de la app", () => {
    expect(resolveRedirect("AUTHENTICATED", "/")).toBeNull();
    expect(resolveRedirect("AUTHENTICATED", "/users")).toBeNull();
  });
});
```

- [ ] **Step 3: Ejecutar y verificar que falla**

Run: `pnpm --filter web test resolve-redirect`
Expected: FAIL — `Cannot find module './resolve-redirect'`

- [ ] **Step 4: Implementar `resolveRedirect`**

`apps/web/src/app/resolve-redirect.ts`:
```ts
import { AuthStatus } from "../features/auth/hooks/AuthContext";

const GATE_PATHS: Record<"UNAUTHENTICATED" | "CHANGE_PASSWORD_REQUIRED" | "TOTP_ENROLLMENT_REQUIRED" | "TOTP_VERIFICATION_REQUIRED", string> = {
  UNAUTHENTICATED: "/login",
  CHANGE_PASSWORD_REQUIRED: "/change-password",
  TOTP_ENROLLMENT_REQUIRED: "/2fa/enroll",
  TOTP_VERIFICATION_REQUIRED: "/2fa/verify",
};

export function resolveRedirect(status: AuthStatus, pathname: string): string | null {
  if (status === "LOADING") return null;

  if (status === "AUTHENTICATED") {
    const isGatePath = (Object.values(GATE_PATHS) as string[]).includes(pathname);
    return isGatePath ? "/" : null;
  }

  const canonical = GATE_PATHS[status];
  return pathname === canonical ? null : canonical;
}
```

- [ ] **Step 5: Ejecutar y verificar que pasa**

Run: `pnpm --filter web test resolve-redirect`
Expected: PASS — 7 tests verdes.

- [ ] **Step 6: Exportar el objeto de contexto crudo desde `AuthContext`**

`apps/web/src/features/auth/hooks/AuthContext.tsx` — cambiar `const AuthContext = createContext<AuthContextValue | null>(null);` por `export const AuthContext = createContext<AuthContextValue | null>(null);` (agregar `export`, sin más cambios).

- [ ] **Step 7: Escribir el test de `Gate` que falla**

`apps/web/src/app/Gate.test.tsx`:
```tsx
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AuthContext, AuthStatus } from "../features/auth/hooks/AuthContext";
import { Gate } from "./Gate";

function renderWithStatus(status: AuthStatus, initialPath: string) {
  const value = { status, pendingAuthToken: null, role: null, setPendingAuth: () => {}, setAuthenticated: () => {}, clearSession: () => {} };
  return render(
    <AuthContext.Provider value={value}>
      <MemoryRouter initialEntries={[initialPath]}>
        <Routes>
          <Route path="*" element={<Gate><div>contenido protegido</div></Gate>} />
          <Route path="/login" element={<div>pantalla de login</div>} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

describe("Gate", () => {
  it("redirige a /login si no está autenticado", () => {
    renderWithStatus("UNAUTHENTICATED", "/");
    expect(screen.getByText("pantalla de login")).toBeInTheDocument();
  });

  it("muestra el contenido si el estado ya coincide con la ruta actual", () => {
    renderWithStatus("AUTHENTICATED", "/");
    expect(screen.getByText("contenido protegido")).toBeInTheDocument();
  });

  it("muestra un estado de carga mientras status=LOADING", () => {
    renderWithStatus("LOADING", "/");
    expect(screen.getByText(/cargando/i)).toBeInTheDocument();
  });
});
```

- [ ] **Step 8: Ejecutar y verificar que falla**

Run: `pnpm --filter web test Gate.test`
Expected: FAIL — `Cannot find module './Gate'`

- [ ] **Step 9: Implementar `Gate`**

`apps/web/src/app/Gate.tsx`:
```tsx
import { PropsWithChildren } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../features/auth/hooks/AuthContext";
import { resolveRedirect } from "./resolve-redirect";

export function Gate({ children }: PropsWithChildren) {
  const { status } = useAuth();
  const location = useLocation();

  if (status === "LOADING") {
    return <p className="p-8 text-text-secondary">Cargando…</p>;
  }

  const redirectTo = resolveRedirect(status, location.pathname);
  if (redirectTo) {
    return <Navigate to={redirectTo} replace />;
  }

  return <>{children}</>;
}
```

- [ ] **Step 10: Ejecutar y verificar que pasa**

Run: `pnpm --filter web test Gate.test`
Expected: PASS — 3 tests verdes.

- [ ] **Step 11: Commit**

```bash
git add apps/web pnpm-lock.yaml
git commit -m "feat: add resolveRedirect and Gate for chained route guarding"
```

---

## Fase 10 — Pantallas y ensamblaje final del frontend

### Task 33: `LoginScreen` + `AppRouter` (primer ensamblaje de `App`)

**Files:**
- Create: `apps/web/src/features/auth/screens/LoginScreen.tsx`
- Create: `apps/web/src/features/auth/screens/LoginScreen.test.tsx`
- Create: `apps/web/src/app/AppRouter.tsx`
- Modify: `apps/web/src/app/App.tsx`
- Modify: `apps/web/src/app/App.test.tsx` (reemplaza el smoke test de la Tarea 29, que dejó de aplicar)
- Modify: `apps/web/package.json`

**Interfaces:**
- Consumes: `apiFetch` (Task 30), `useAuth`/`AuthContext`/`AuthStatus` (Task 31), `Gate` (Task 32).
- Produces: `AppRouter` — ensamblado incremental; Task 34-36 lo modifican para agregar cada ruta nueva. `App` pasa a renderizar `AppRouter` en vez del placeholder estático de la Tarea 29.

- [ ] **Step 1: Añadir dependencia de testing**

`apps/web/package.json` — agregar a `devDependencies`: `"@testing-library/user-event": "^14.5.0"`.

Run: `pnpm install`

- [ ] **Step 2: Escribir el test de `LoginScreen` que falla**

`apps/web/src/features/auth/screens/LoginScreen.test.tsx`:
```tsx
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../../shared/api/http-client", async () => {
  const actual = await vi.importActual<typeof import("../../../shared/api/http-client")>(
    "../../../shared/api/http-client",
  );
  return { ...actual, apiFetch: vi.fn() };
});

import { apiFetch } from "../../../shared/api/http-client";
import { AuthContext } from "../hooks/AuthContext";
import { LoginScreen } from "./LoginScreen";

function renderScreen() {
  const setPendingAuth = vi.fn();
  const queryClient = new QueryClient();
  const value = {
    status: "UNAUTHENTICATED" as const,
    pendingAuthToken: null,
    role: null,
    setPendingAuth,
    setAuthenticated: vi.fn(),
    clearSession: vi.fn(),
  };
  render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={value}>
        <LoginScreen />
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  return { setPendingAuth };
}

describe("LoginScreen", () => {
  it("llama a setPendingAuth con el pendingAuthToken y el status devueltos", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      status: "TOTP_VERIFICATION_REQUIRED",
      pendingAuthToken: "token-abc",
    });
    const { setPendingAuth } = renderScreen();
    const user = userEvent.setup();

    await user.type(screen.getByLabelText("Email"), "admin@verixc.local");
    await user.type(screen.getByLabelText("Contraseña"), "unaContraseñaSegura2026");
    await user.click(screen.getByRole("button", { name: /ingresar/i }));

    await waitFor(() => expect(setPendingAuth).toHaveBeenCalledWith("token-abc", "TOTP_VERIFICATION_REQUIRED"));
  });

  it("muestra un mensaje de error si las credenciales son inválidas", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("credenciales inválidas"));
    renderScreen();
    const user = userEvent.setup();

    await user.type(screen.getByLabelText("Email"), "admin@verixc.local");
    await user.type(screen.getByLabelText("Contraseña"), "mala");
    await user.click(screen.getByRole("button", { name: /ingresar/i }));

    await waitFor(() => expect(screen.getByText("Credenciales inválidas.")).toBeInTheDocument());
  });
});
```

- [ ] **Step 3: Ejecutar y verificar que falla**

Run: `pnpm --filter web test LoginScreen`
Expected: FAIL — `Cannot find module './LoginScreen'`

- [ ] **Step 4: Implementar `LoginScreen`**

`apps/web/src/features/auth/screens/LoginScreen.tsx`:
```tsx
import { FormEvent, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { apiFetch } from "../../../shared/api/http-client";
import { AuthStatus, useAuth } from "../hooks/AuthContext";

interface LoginResponse {
  status: AuthStatus;
  pendingAuthToken: string;
}

export function LoginScreen() {
  const { setPendingAuth } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const mutation = useMutation({
    mutationFn: () =>
      apiFetch<LoginResponse>("/auth/login", { method: "POST", body: JSON.stringify({ email, password }) }),
    onSuccess: (data) => setPendingAuth(data.pendingAuthToken, data.status),
  });

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    mutation.mutate();
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-surface px-4">
      <form onSubmit={handleSubmit} className="w-full max-w-sm rounded-card bg-surface-secondary p-8">
        <h1 className="mb-6 bg-brand-gradient bg-clip-text text-2xl font-bold text-transparent">VERIXC</h1>
        <label className="mb-1 block text-sm text-text-secondary" htmlFor="email">
          Email
        </label>
        <input
          id="email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="mb-4 w-full rounded border border-white/10 bg-surface px-3 py-2 text-text-primary"
          required
        />
        <label className="mb-1 block text-sm text-text-secondary" htmlFor="password">
          Contraseña
        </label>
        <input
          id="password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="mb-4 w-full rounded border border-white/10 bg-surface px-3 py-2 text-text-primary"
          required
        />
        {mutation.isError && <p className="mb-4 text-sm text-danger">Credenciales inválidas.</p>}
        <button
          type="submit"
          disabled={mutation.isPending}
          className="w-full rounded bg-brand-gradient py-2 font-semibold text-white"
        >
          {mutation.isPending ? "Ingresando…" : "Ingresar"}
        </button>
      </form>
    </main>
  );
}
```

- [ ] **Step 5: Ejecutar y verificar que pasa**

Run: `pnpm --filter web test LoginScreen`
Expected: PASS — 2 tests verdes.

- [ ] **Step 6: Crear `AppRouter`**

`apps/web/src/app/AppRouter.tsx`:
```tsx
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { LoginScreen } from "../features/auth/screens/LoginScreen";
import { Gate } from "./Gate";

export function AppRouter() {
  return (
    <BrowserRouter>
      <Gate>
        <Routes>
          <Route path="/login" element={<LoginScreen />} />
          <Route path="/" element={<p className="p-8 text-text-secondary">Cargando aplicación…</p>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Gate>
    </BrowserRouter>
  );
}
```

- [ ] **Step 7: Reemplazar `App` para que renderice `AppRouter`**

`apps/web/src/app/App.tsx`:
```tsx
import { AppRouter } from "./AppRouter";

export function App() {
  return <AppRouter />;
}
```

- [ ] **Step 8: Reemplazar el smoke test de `App`**

`apps/web/src/app/App.test.tsx` (el test original de la Tarea 29 verificaba un heading estático que ya no existe; se reemplaza por un test que confirma el flujo real: usuario no autenticado → redirigido a login):
```tsx
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("../shared/api/http-client", async () => {
  const actual = await vi.importActual<typeof import("../shared/api/http-client")>("../shared/api/http-client");
  return { ...actual, apiFetch: vi.fn() };
});

import { apiFetch } from "../shared/api/http-client";
import { AuthProvider } from "../features/auth/hooks/AuthContext";
import { App } from "./App";

describe("App", () => {
  it("redirige a un usuario no autenticado a la pantalla de login", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("401"));
    const queryClient = new QueryClient();

    render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <App />
        </AuthProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => expect(screen.getByLabelText("Email")).toBeInTheDocument());
  });
});
```

- [ ] **Step 9: Ejecutar toda la suite del frontend**

Run: `pnpm --filter web test`
Expected: PASS — todos los tests de las Tareas 29-33 en verde.

- [ ] **Step 10: Commit**

```bash
git add apps/web pnpm-lock.yaml
git commit -m "feat: add LoginScreen and wire AppRouter as the app entrypoint"
```

---

### Task 34: `ChangePasswordScreen` (cambio de contraseña forzado)

**Files:**
- Create: `apps/web/src/features/auth/screens/ChangePasswordScreen.tsx`
- Create: `apps/web/src/features/auth/screens/ChangePasswordScreen.test.tsx`
- Modify: `apps/web/src/app/AppRouter.tsx`

**Interfaces:**
- Consumes: `apiFetch` (Task 30), `useAuth` (Task 31).
- Produces: pantalla montada en `/change-password`; sin producir nada consumido por otra tarea (hoja del árbol de features).

- [ ] **Step 1: Escribir el test que falla**

`apps/web/src/features/auth/screens/ChangePasswordScreen.test.tsx`:
```tsx
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../../shared/api/http-client", async () => {
  const actual = await vi.importActual<typeof import("../../../shared/api/http-client")>(
    "../../../shared/api/http-client",
  );
  return { ...actual, apiFetch: vi.fn() };
});

import { apiFetch } from "../../../shared/api/http-client";
import { AuthContext } from "../hooks/AuthContext";
import { ChangePasswordScreen } from "./ChangePasswordScreen";

function renderScreen() {
  const setPendingAuth = vi.fn();
  const queryClient = new QueryClient();
  const value = {
    status: "CHANGE_PASSWORD_REQUIRED" as const,
    pendingAuthToken: "pending-token",
    role: null,
    setPendingAuth,
    setAuthenticated: vi.fn(),
    clearSession: vi.fn(),
  };
  render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={value}>
        <ChangePasswordScreen />
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  return { setPendingAuth };
}

describe("ChangePasswordScreen", () => {
  it("muestra un error si las contraseñas no coinciden, sin llamar a la API", async () => {
    renderScreen();
    const user = userEvent.setup();

    await user.type(screen.getByLabelText("Nueva contraseña"), "unaContraseñaSegura2026");
    await user.type(screen.getByLabelText("Confirmar contraseña"), "otra-distinta");
    await user.click(screen.getByRole("button", { name: /continuar/i }));

    expect(screen.getByText("Las contraseñas no coinciden.")).toBeInTheDocument();
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it("envía el cambio y avanza al siguiente gate cuando coinciden", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      status: "TOTP_ENROLLMENT_REQUIRED",
      pendingAuthToken: "nuevo-pending-token",
    });
    const { setPendingAuth } = renderScreen();
    const user = userEvent.setup();

    await user.type(screen.getByLabelText("Nueva contraseña"), "unaContraseñaSegura2026");
    await user.type(screen.getByLabelText("Confirmar contraseña"), "unaContraseñaSegura2026");
    await user.click(screen.getByRole("button", { name: /continuar/i }));

    await waitFor(() =>
      expect(setPendingAuth).toHaveBeenCalledWith("nuevo-pending-token", "TOTP_ENROLLMENT_REQUIRED"),
    );
    expect(apiFetch).toHaveBeenCalledWith(
      "/auth/password/change",
      expect.objectContaining({
        body: JSON.stringify({ pendingAuthToken: "pending-token", newPassword: "unaContraseñaSegura2026" }),
      }),
    );
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter web test ChangePasswordScreen`
Expected: FAIL — `Cannot find module './ChangePasswordScreen'`

- [ ] **Step 3: Implementar `ChangePasswordScreen`**

`apps/web/src/features/auth/screens/ChangePasswordScreen.tsx`:
```tsx
import { FormEvent, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { apiFetch } from "../../../shared/api/http-client";
import { AuthStatus, useAuth } from "../hooks/AuthContext";

interface ChangePasswordResponse {
  status: AuthStatus;
  pendingAuthToken: string;
}

export function ChangePasswordScreen() {
  const { pendingAuthToken, setPendingAuth } = useAuth();
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [mismatchError, setMismatchError] = useState(false);

  const mutation = useMutation({
    mutationFn: () =>
      apiFetch<ChangePasswordResponse>("/auth/password/change", {
        method: "POST",
        body: JSON.stringify({ pendingAuthToken, newPassword }),
      }),
    onSuccess: (data) => setPendingAuth(data.pendingAuthToken, data.status),
  });

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (newPassword !== confirmPassword) {
      setMismatchError(true);
      return;
    }
    setMismatchError(false);
    mutation.mutate();
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-surface px-4">
      <form onSubmit={handleSubmit} className="w-full max-w-sm rounded-card bg-surface-secondary p-8">
        <h1 className="mb-2 text-xl font-bold text-text-primary">Establece una nueva contraseña</h1>
        <p className="mb-6 text-sm text-text-secondary">Tu contraseña temporal debe cambiarse antes de continuar.</p>
        <label className="mb-1 block text-sm text-text-secondary" htmlFor="newPassword">
          Nueva contraseña
        </label>
        <input
          id="newPassword"
          type="password"
          minLength={12}
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          className="mb-4 w-full rounded border border-white/10 bg-surface px-3 py-2 text-text-primary"
          required
        />
        <label className="mb-1 block text-sm text-text-secondary" htmlFor="confirmPassword">
          Confirmar contraseña
        </label>
        <input
          id="confirmPassword"
          type="password"
          minLength={12}
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          className="mb-4 w-full rounded border border-white/10 bg-surface px-3 py-2 text-text-primary"
          required
        />
        {mismatchError && <p className="mb-4 text-sm text-danger">Las contraseñas no coinciden.</p>}
        {mutation.isError && <p className="mb-4 text-sm text-danger">No se pudo actualizar la contraseña.</p>}
        <button
          type="submit"
          disabled={mutation.isPending}
          className="w-full rounded bg-brand-gradient py-2 font-semibold text-white"
        >
          {mutation.isPending ? "Guardando…" : "Continuar"}
        </button>
      </form>
    </main>
  );
}
```

- [ ] **Step 4: Ejecutar y verificar que pasa**

Run: `pnpm --filter web test ChangePasswordScreen`
Expected: PASS — 2 tests verdes.

- [ ] **Step 5: Agregar la ruta a `AppRouter`**

`apps/web/src/app/AppRouter.tsx` — agregar el import de `ChangePasswordScreen` y la ruta `<Route path="/change-password" element={<ChangePasswordScreen />} />` dentro de `<Routes>`.

- [ ] **Step 6: Verificar que la suite completa del frontend sigue en verde**

Run: `pnpm --filter web test`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add apps/web
git commit -m "feat: add forced ChangePasswordScreen"
```

---

### Task 35: `BackupCodesReveal` + `EnrollTotpScreen` (con QR) + `VerifyTotpScreen`

**Files:**
- Create: `apps/web/src/features/auth/screens/BackupCodesReveal.tsx`
- Create: `apps/web/src/features/auth/screens/BackupCodesReveal.test.tsx`
- Create: `apps/web/src/features/auth/screens/EnrollTotpScreen.tsx`
- Create: `apps/web/src/features/auth/screens/EnrollTotpScreen.test.tsx`
- Create: `apps/web/src/features/auth/screens/VerifyTotpScreen.tsx`
- Create: `apps/web/src/features/auth/screens/VerifyTotpScreen.test.tsx`
- Modify: `apps/web/src/app/AppRouter.tsx`
- Modify: `apps/web/package.json`

**Interfaces:**
- Consumes: `apiFetch` (Task 30), `useAuth` (Task 31).
- Produces: pantallas montadas en `/2fa/enroll` y `/2fa/verify`. `BackupCodesReveal` es un componente presentacional (no una ruta propia) usado dentro de `EnrollTotpScreen`, tal como lo agrupa la spec (sección 9: ambos viven en `screens/`).

Nota de implementación (dependencia nueva, sin costo ni impacto de seguridad — generación 100% local, sin llamada a servicio externo): se usa el paquete `qrcode` (MIT, sin dependencias de red) para renderizar el QR del enrolamiento TOTP como imagen `data:` en el propio navegador.

- [ ] **Step 1: Añadir dependencia**

`apps/web/package.json` — agregar a `dependencies`: `"qrcode": "^1.5.4"`; a `devDependencies`: `"@types/qrcode": "^1.5.5"`.

Run: `pnpm install`

- [ ] **Step 2: Escribir el test de `BackupCodesReveal` que falla**

`apps/web/src/features/auth/screens/BackupCodesReveal.test.tsx`:
```tsx
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { BackupCodesReveal } from "./BackupCodesReveal";

describe("BackupCodesReveal", () => {
  it("muestra los 10 códigos y llama a onAcknowledge al continuar", async () => {
    const codes = Array.from({ length: 10 }, (_, i) => `codigo-${i}`);
    const onAcknowledge = vi.fn();
    render(<BackupCodesReveal codes={codes} onAcknowledge={onAcknowledge} />);

    codes.forEach((code) => expect(screen.getByText(code)).toBeInTheDocument());

    await userEvent.click(screen.getByRole("button", { name: /ya guardé mis códigos/i }));
    expect(onAcknowledge).toHaveBeenCalled();
  });
});
```

- [ ] **Step 3: Ejecutar y verificar que falla**

Run: `pnpm --filter web test BackupCodesReveal`
Expected: FAIL — `Cannot find module './BackupCodesReveal'`

- [ ] **Step 4: Implementar `BackupCodesReveal`**

`apps/web/src/features/auth/screens/BackupCodesReveal.tsx`:
```tsx
export interface BackupCodesRevealProps {
  codes: string[];
  onAcknowledge: () => void;
}

export function BackupCodesReveal({ codes, onAcknowledge }: BackupCodesRevealProps) {
  return (
    <div>
      <h2 className="mb-2 text-lg font-bold text-text-primary">Guarda tus códigos de respaldo</h2>
      <p className="mb-4 text-sm text-text-secondary">
        Son la única forma de recuperar el acceso si pierdes tu dispositivo de autenticación. Cada uno se usa una
        sola vez. No se mostrarán de nuevo.
      </p>
      <ul className="mb-6 grid grid-cols-2 gap-2 font-mono text-sm text-text-primary">
        {codes.map((code) => (
          <li key={code} className="rounded bg-surface px-2 py-1">
            {code}
          </li>
        ))}
      </ul>
      <button
        onClick={onAcknowledge}
        className="w-full rounded bg-brand-gradient py-2 font-semibold text-white"
      >
        Ya guardé mis códigos, continuar
      </button>
    </div>
  );
}
```

- [ ] **Step 5: Ejecutar y verificar que pasa**

Run: `pnpm --filter web test BackupCodesReveal`
Expected: PASS.

- [ ] **Step 6: Escribir el test de `EnrollTotpScreen` que falla**

`apps/web/src/features/auth/screens/EnrollTotpScreen.test.tsx`:
```tsx
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

vi.mock("qrcode", () => ({ default: { toDataURL: vi.fn().mockResolvedValue("data:image/png;base64,FAKE") } }));

vi.mock("../../../shared/api/http-client", async () => {
  const actual = await vi.importActual<typeof import("../../../shared/api/http-client")>(
    "../../../shared/api/http-client",
  );
  return { ...actual, apiFetch: vi.fn() };
});

import { apiFetch } from "../../../shared/api/http-client";
import { AuthContext } from "../hooks/AuthContext";
import { EnrollTotpScreen } from "./EnrollTotpScreen";

function renderScreen() {
  const setAuthenticated = vi.fn();
  const queryClient = new QueryClient();
  const value = {
    status: "TOTP_ENROLLMENT_REQUIRED" as const,
    pendingAuthToken: "pending-token",
    role: null,
    setPendingAuth: vi.fn(),
    setAuthenticated,
    clearSession: vi.fn(),
  };
  render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={value}>
        <EnrollTotpScreen />
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  return { setAuthenticated };
}

describe("EnrollTotpScreen", () => {
  it("muestra el QR y el secreto manual tras solicitar el enrolamiento", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      secret: "PLAIN-SECRET",
      otpAuthUri: "otpauth://totp/VERIXC:admin@verixc.local?secret=PLAIN-SECRET",
    });
    renderScreen();

    await waitFor(() => expect(screen.getByAltText(/código qr/i)).toBeInTheDocument());
    expect(screen.getByText(/PLAIN-SECRET/)).toBeInTheDocument();
  });

  it("al confirmar con un código válido muestra los códigos de respaldo, y al reconocerlos autentica", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({ secret: "PLAIN-SECRET", otpAuthUri: "otpauth://totp/x" })
      .mockResolvedValueOnce({ accessToken: "final-access-token", backupCodes: Array.from({ length: 10 }, (_, i) => `code-${i}`) });
    const { setAuthenticated } = renderScreen();
    const user = userEvent.setup();

    await waitFor(() => expect(screen.getByLabelText(/código de 6 dígitos/i)).toBeInTheDocument());
    await user.type(screen.getByLabelText(/código de 6 dígitos/i), "123456");
    await user.click(screen.getByRole("button", { name: /confirmar/i }));

    await waitFor(() => expect(screen.getByText("code-0")).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: /ya guardé mis códigos/i }));

    expect(setAuthenticated).toHaveBeenCalledWith("final-access-token");
  });
});
```

- [ ] **Step 7: Ejecutar y verificar que falla**

Run: `pnpm --filter web test EnrollTotpScreen`
Expected: FAIL — `Cannot find module './EnrollTotpScreen'`

- [ ] **Step 8: Implementar `EnrollTotpScreen`**

`apps/web/src/features/auth/screens/EnrollTotpScreen.tsx`:
```tsx
import { FormEvent, useEffect, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import QRCode from "qrcode";
import { apiFetch } from "../../../shared/api/http-client";
import { useAuth } from "../hooks/AuthContext";
import { BackupCodesReveal } from "./BackupCodesReveal";

interface EnrollResponse {
  secret: string;
  otpAuthUri: string;
}

interface ConfirmResponse {
  accessToken: string;
  backupCodes: string[];
}

export function EnrollTotpScreen() {
  const { pendingAuthToken, setAuthenticated } = useAuth();
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [confirmed, setConfirmed] = useState<ConfirmResponse | null>(null);

  useEffect(() => {
    apiFetch<EnrollResponse>("/auth/2fa/enroll", {
      method: "POST",
      body: JSON.stringify({ pendingAuthToken }),
    }).then(async (data) => {
      setSecret(data.secret);
      setQrDataUrl(await QRCode.toDataURL(data.otpAuthUri));
    });
  }, [pendingAuthToken]);

  const confirmMutation = useMutation({
    mutationFn: () =>
      apiFetch<ConfirmResponse>("/auth/2fa/enroll/confirm", {
        method: "POST",
        body: JSON.stringify({ pendingAuthToken, code }),
      }),
    onSuccess: (data) => setConfirmed(data),
  });

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    confirmMutation.mutate();
  }

  if (confirmed) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-surface px-4">
        <div className="w-full max-w-md rounded-card bg-surface-secondary p-8">
          <BackupCodesReveal
            codes={confirmed.backupCodes}
            onAcknowledge={() => setAuthenticated(confirmed.accessToken)}
          />
        </div>
      </main>
    );
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-surface px-4">
      <div className="w-full max-w-sm rounded-card bg-surface-secondary p-8">
        <h1 className="mb-4 text-xl font-bold text-text-primary">Activa la verificación en dos pasos</h1>
        {qrDataUrl ? (
          <img src={qrDataUrl} alt="Código QR para Google Authenticator" className="mx-auto mb-4 h-48 w-48" />
        ) : (
          <p className="mb-4 text-sm text-text-secondary">Generando código…</p>
        )}
        {secret && (
          <p className="mb-4 break-all text-center text-xs text-text-secondary">Código manual: {secret}</p>
        )}
        <form onSubmit={handleSubmit}>
          <label className="mb-1 block text-sm text-text-secondary" htmlFor="code">
            Código de 6 dígitos
          </label>
          <input
            id="code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            className="mb-4 w-full rounded border border-white/10 bg-surface px-3 py-2 text-text-primary"
            required
          />
          {confirmMutation.isError && <p className="mb-4 text-sm text-danger">Código inválido.</p>}
          <button
            type="submit"
            disabled={confirmMutation.isPending}
            className="w-full rounded bg-brand-gradient py-2 font-semibold text-white"
          >
            Confirmar
          </button>
        </form>
      </div>
    </main>
  );
}
```

- [ ] **Step 9: Ejecutar y verificar que pasa**

Run: `pnpm --filter web test EnrollTotpScreen`
Expected: PASS — 2 tests verdes.

- [ ] **Step 10: Escribir el test de `VerifyTotpScreen` que falla**

`apps/web/src/features/auth/screens/VerifyTotpScreen.test.tsx`:
```tsx
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../../shared/api/http-client", async () => {
  const actual = await vi.importActual<typeof import("../../../shared/api/http-client")>(
    "../../../shared/api/http-client",
  );
  return { ...actual, apiFetch: vi.fn() };
});

import { apiFetch } from "../../../shared/api/http-client";
import { AuthContext } from "../hooks/AuthContext";
import { VerifyTotpScreen } from "./VerifyTotpScreen";

function renderScreen() {
  const setAuthenticated = vi.fn();
  const queryClient = new QueryClient();
  const value = {
    status: "TOTP_VERIFICATION_REQUIRED" as const,
    pendingAuthToken: "pending-token",
    role: null,
    setPendingAuth: vi.fn(),
    setAuthenticated,
    clearSession: vi.fn(),
  };
  render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={value}>
        <VerifyTotpScreen />
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  return { setAuthenticated };
}

describe("VerifyTotpScreen", () => {
  it("autentica con un código válido", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ accessToken: "access-token" });
    const { setAuthenticated } = renderScreen();
    const user = userEvent.setup();

    await user.type(screen.getByLabelText(/código de autenticación/i), "123456");
    await user.click(screen.getByRole("button", { name: /verificar/i }));

    await waitFor(() => expect(setAuthenticated).toHaveBeenCalledWith("access-token"));
  });

  it("muestra un error con un código inválido", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("código 2FA inválido"));
    renderScreen();
    const user = userEvent.setup();

    await user.type(screen.getByLabelText(/código de autenticación/i), "000000");
    await user.click(screen.getByRole("button", { name: /verificar/i }));

    await waitFor(() => expect(screen.getByText("Código inválido.")).toBeInTheDocument());
  });
});
```

- [ ] **Step 11: Ejecutar y verificar que falla**

Run: `pnpm --filter web test VerifyTotpScreen`
Expected: FAIL — `Cannot find module './VerifyTotpScreen'`

- [ ] **Step 12: Implementar `VerifyTotpScreen`**

`apps/web/src/features/auth/screens/VerifyTotpScreen.tsx`:
```tsx
import { FormEvent, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { apiFetch } from "../../../shared/api/http-client";
import { useAuth } from "../hooks/AuthContext";

export function VerifyTotpScreen() {
  const { pendingAuthToken, setAuthenticated } = useAuth();
  const [code, setCode] = useState("");

  const mutation = useMutation({
    mutationFn: () =>
      apiFetch<{ accessToken: string }>("/auth/2fa/verify", {
        method: "POST",
        body: JSON.stringify({ pendingAuthToken, code }),
      }),
    onSuccess: (data) => setAuthenticated(data.accessToken),
  });

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    mutation.mutate();
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-surface px-4">
      <form onSubmit={handleSubmit} className="w-full max-w-sm rounded-card bg-surface-secondary p-8">
        <h1 className="mb-6 text-xl font-bold text-text-primary">Verifica tu identidad</h1>
        <label className="mb-1 block text-sm text-text-secondary" htmlFor="code">
          Código de autenticación o de respaldo
        </label>
        <input
          id="code"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          className="mb-4 w-full rounded border border-white/10 bg-surface px-3 py-2 text-text-primary"
          required
        />
        {mutation.isError && <p className="mb-4 text-sm text-danger">Código inválido.</p>}
        <button
          type="submit"
          disabled={mutation.isPending}
          className="w-full rounded bg-brand-gradient py-2 font-semibold text-white"
        >
          {mutation.isPending ? "Verificando…" : "Verificar"}
        </button>
      </form>
    </main>
  );
}
```

- [ ] **Step 13: Ejecutar y verificar que pasa**

Run: `pnpm --filter web test VerifyTotpScreen`
Expected: PASS — 2 tests verdes.

- [ ] **Step 14: Agregar las rutas a `AppRouter`**

`apps/web/src/app/AppRouter.tsx` — agregar los imports de `EnrollTotpScreen` y `VerifyTotpScreen`, y las rutas `<Route path="/2fa/enroll" element={<EnrollTotpScreen />} />` y `<Route path="/2fa/verify" element={<VerifyTotpScreen />} />`.

- [ ] **Step 15: Verificar que la suite completa del frontend sigue en verde**

Run: `pnpm --filter web test`
Expected: PASS.

- [ ] **Step 16: Commit**

```bash
git add apps/web pnpm-lock.yaml
git commit -m "feat: add TOTP enrollment (with QR) and verification screens"
```

---

### Task 36: `ListOperatorsUseCase` + `GET /users` (backend)

La pantalla de gestión de usuarios (Task 37) necesita poder listar los Operadores existentes, algo implícito en "gestión básica de usuarios Operador" de la spec (sección 9) pero sin una tarea backend dedicada todavía — se cierra aquí antes de construir la UI que depende de ella.

**Files:**
- Create: `apps/api/src/modules/users/application/list-operators.use-case.ts`
- Create: `apps/api/src/modules/users/application/list-operators.use-case.spec.ts`
- Modify: `apps/api/src/modules/users/presentation/users.controller.ts`
- Modify: `apps/api/src/modules/users/presentation/users.controller.e2e-spec.ts`
- Modify: `apps/api/src/modules/users/users.module.ts`

**Interfaces:**
- Consumes: `UserRepository` (Task 12).
- Produces: `ListOperatorsUseCase.execute(): Promise<OperatorSummary[]>` donde `OperatorSummary = { id: string; email: string; isActive: boolean; totpEnabled: boolean; mustChangePassword: boolean; createdAt: Date; lastLoginAt: Date | null }` — **nunca** incluye `passwordHash` ni `totpSecret`. `GET /users` (solo `SUPER_ADMIN`) — consumido por Task 37.

- [ ] **Step 1: Escribir el test unitario que falla**

`apps/api/src/modules/users/application/list-operators.use-case.spec.ts`:
```ts
import { Role } from "@verixc/shared";
import { User } from "../domain/user";
import { UserRepository } from "../domain/user.repository";
import { ListOperatorsUseCase } from "./list-operators.use-case";

const operator: User = {
  id: "operator-1",
  email: "operador@verixc.local",
  passwordHash: "secret-hash",
  role: Role.OPERATOR,
  totpSecret: "secret-cipher",
  totpEnabled: true,
  mustChangePassword: false,
  isActive: true,
  lastLoginAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe("ListOperatorsUseCase", () => {
  it("lista los Operadores sin exponer passwordHash ni totpSecret", async () => {
    const userRepository = { listByRole: jest.fn().mockResolvedValue([operator]) } as unknown as jest.Mocked<UserRepository>;
    const useCase = new ListOperatorsUseCase(userRepository);

    const result = await useCase.execute();

    expect(userRepository.listByRole).toHaveBeenCalledWith(Role.OPERATOR);
    expect(result).toEqual([
      {
        id: "operator-1",
        email: "operador@verixc.local",
        isActive: true,
        totpEnabled: true,
        mustChangePassword: false,
        createdAt: operator.createdAt,
        lastLoginAt: null,
      },
    ]);
    expect(result[0]).not.toHaveProperty("passwordHash");
    expect(result[0]).not.toHaveProperty("totpSecret");
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter api test list-operators.use-case`
Expected: FAIL — `Cannot find module './list-operators.use-case'`

- [ ] **Step 3: Implementar `ListOperatorsUseCase`**

`apps/api/src/modules/users/application/list-operators.use-case.ts`:
```ts
import { Inject, Injectable } from "@nestjs/common";
import { Role } from "@verixc/shared";
import { USER_REPOSITORY, UserRepository } from "../domain/user.repository";

export interface OperatorSummary {
  id: string;
  email: string;
  isActive: boolean;
  totpEnabled: boolean;
  mustChangePassword: boolean;
  createdAt: Date;
  lastLoginAt: Date | null;
}

@Injectable()
export class ListOperatorsUseCase {
  constructor(@Inject(USER_REPOSITORY) private readonly userRepository: UserRepository) {}

  async execute(): Promise<OperatorSummary[]> {
    const operators = await this.userRepository.listByRole(Role.OPERATOR);
    return operators.map((operator) => ({
      id: operator.id,
      email: operator.email,
      isActive: operator.isActive,
      totpEnabled: operator.totpEnabled,
      mustChangePassword: operator.mustChangePassword,
      createdAt: operator.createdAt,
      lastLoginAt: operator.lastLoginAt,
    }));
  }
}
```

- [ ] **Step 4: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test list-operators.use-case`
Expected: PASS.

- [ ] **Step 5: Agregar el endpoint al `UsersController`**

`apps/api/src/modules/users/presentation/users.controller.ts` — agregar import e inyección de `ListOperatorsUseCase`, y:
```ts
  @Get()
  @Roles(Role.SUPER_ADMIN)
  list() {
    return this.listOperators.execute();
  }
```
(agregar `Get` a los imports de `@nestjs/common`).

- [ ] **Step 6: Registrar el caso de uso en `UsersModule`**

`apps/api/src/modules/users/users.module.ts` — agregar `ListOperatorsUseCase` a `providers` y al constructor de `UsersController`.

- [ ] **Step 7: Agregar el test e2e**

`apps/api/src/modules/users/presentation/users.controller.e2e-spec.ts` — agregar:
```ts
describe("GET /users (e2e)", () => {
  it("lista Operadores sin exponer passwordHash ni totpSecret (200)", async () => {
    const superAdminToken = accessTokenService.sign({ sub: "super-admin-1", role: Role.SUPER_ADMIN });
    await request(app.getHttpServer())
      .post("/users")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ email: `listado-${Date.now()}@verixc.local` });

    const res = await request(app.getHttpServer()).get("/users").set("Authorization", `Bearer ${superAdminToken}`);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body[0]).not.toHaveProperty("passwordHash");
    expect(res.body[0]).not.toHaveProperty("totpSecret");
  });
});
```

- [ ] **Step 8: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test:e2e users.controller`
Expected: PASS.

- [ ] **Step 9: Commit**

```bash
git add apps/api/src/modules/users
git commit -m "feat: add ListOperatorsUseCase and GET /users endpoint"
```

---

### Task 37: `AppShell` + `RequireRole` + `DashboardPlaceholderScreen` + `UsersScreen` (ensamblaje final de rutas)

**Files:**
- Create: `apps/web/src/shared/components/AppShell.tsx`
- Create: `apps/web/src/features/users/RequireRole.tsx`
- Create: `apps/web/src/features/users/RequireRole.test.tsx`
- Create: `apps/web/src/app/DashboardPlaceholderScreen.tsx`
- Create: `apps/web/src/features/users/UsersScreen.tsx`
- Create: `apps/web/src/features/users/UsersScreen.test.tsx`
- Modify: `apps/web/src/app/AppRouter.tsx`

**Interfaces:**
- Consumes: `apiFetch` (Task 30), `useAuth` (Task 31), endpoints `GET/POST /users`, `PATCH /users/:id/deactivate`, `POST /users/:id/reset-password` (Task 15-17, 36).
- Produces: rutas finales `/` y `/users` — cierra el árbol de rutas del módulo. Ninguna tarea posterior de este plan consume nada de aquí.

- [ ] **Step 1: Implementar `AppShell`**

`apps/web/src/shared/components/AppShell.tsx`:
```tsx
import { PropsWithChildren } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../../features/auth/hooks/AuthContext";
import { apiFetch } from "../api/http-client";

export function AppShell({ children }: PropsWithChildren) {
  const { role, clearSession } = useAuth();

  async function handleLogout() {
    await apiFetch("/auth/logout", { method: "POST" }).catch(() => undefined);
    clearSession();
  }

  return (
    <div className="min-h-screen bg-surface">
      <nav className="flex items-center justify-between border-b border-white/10 px-6 py-4">
        <Link to="/" className="bg-brand-gradient bg-clip-text text-lg font-bold text-transparent">
          VERIXC
        </Link>
        <div className="flex items-center gap-4">
          {role === "SUPER_ADMIN" && (
            <Link to="/users" className="text-sm text-text-secondary hover:text-text-primary">
              Usuarios
            </Link>
          )}
          <button onClick={handleLogout} className="text-sm text-text-secondary hover:text-text-primary">
            Cerrar sesión
          </button>
        </div>
      </nav>
      <div className="p-6">{children}</div>
    </div>
  );
}
```

- [ ] **Step 2: Escribir el test de `RequireRole` que falla**

`apps/web/src/features/users/RequireRole.test.tsx`:
```tsx
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { AuthContext } from "../auth/hooks/AuthContext";
import { RequireRole } from "./RequireRole";

function renderWithRole(role: "SUPER_ADMIN" | "OPERATOR" | null) {
  const value = {
    status: "AUTHENTICATED" as const,
    pendingAuthToken: null,
    role,
    setPendingAuth: () => {},
    setAuthenticated: () => {},
    clearSession: () => {},
  };
  return render(
    <AuthContext.Provider value={value}>
      <MemoryRouter initialEntries={["/users"]}>
        <Routes>
          <Route
            path="/users"
            element={
              <RequireRole role="SUPER_ADMIN">
                <div>panel de usuarios</div>
              </RequireRole>
            }
          />
          <Route path="/" element={<div>dashboard</div>} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

describe("RequireRole", () => {
  it("muestra el contenido si el rol coincide", () => {
    renderWithRole("SUPER_ADMIN");
    expect(screen.getByText("panel de usuarios")).toBeInTheDocument();
  });

  it("redirige a / si el rol no coincide", () => {
    renderWithRole("OPERATOR");
    expect(screen.getByText("dashboard")).toBeInTheDocument();
  });
});
```

- [ ] **Step 3: Ejecutar y verificar que falla**

Run: `pnpm --filter web test RequireRole`
Expected: FAIL — `Cannot find module './RequireRole'`

- [ ] **Step 4: Implementar `RequireRole`**

`apps/web/src/features/users/RequireRole.tsx`:
```tsx
import { PropsWithChildren } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "../auth/hooks/AuthContext";

export function RequireRole({ role, children }: PropsWithChildren<{ role: "SUPER_ADMIN" | "OPERATOR" }>) {
  const { role: currentRole } = useAuth();
  if (currentRole !== role) return <Navigate to="/" replace />;
  return <>{children}</>;
}
```

- [ ] **Step 5: Ejecutar y verificar que pasa**

Run: `pnpm --filter web test RequireRole`
Expected: PASS — 2 tests verdes.

- [ ] **Step 6: Implementar `DashboardPlaceholderScreen`**

`apps/web/src/app/DashboardPlaceholderScreen.tsx`:
```tsx
import { AppShell } from "../shared/components/AppShell";

export function DashboardPlaceholderScreen() {
  return (
    <AppShell>
      <p className="text-text-secondary">
        Bienvenido a VERIXC. El contenido de este panel llegará con los próximos módulos.
      </p>
    </AppShell>
  );
}
```

- [ ] **Step 7: Escribir el test de `UsersScreen` que falla**

`apps/web/src/features/users/UsersScreen.test.tsx`:
```tsx
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../shared/api/http-client", async () => {
  const actual = await vi.importActual<typeof import("../../shared/api/http-client")>("../../shared/api/http-client");
  return { ...actual, apiFetch: vi.fn() };
});

import { apiFetch } from "../../shared/api/http-client";
import { AuthContext } from "../auth/hooks/AuthContext";
import { UsersScreen } from "./UsersScreen";

function renderScreen() {
  const queryClient = new QueryClient();
  const value = {
    status: "AUTHENTICATED" as const,
    pendingAuthToken: null,
    role: "SUPER_ADMIN" as const,
    setPendingAuth: vi.fn(),
    setAuthenticated: vi.fn(),
    clearSession: vi.fn(),
  };
  render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={value}>
        <UsersScreen />
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
}

describe("UsersScreen", () => {
  it("lista los Operadores devueltos por la API", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: "op-1", email: "operador@verixc.local", isActive: true, totpEnabled: true, mustChangePassword: false },
    ]);
    renderScreen();
    await waitFor(() => expect(screen.getByText("operador@verixc.local")).toBeInTheDocument());
  });

  it("crea un Operador y muestra la contraseña temporal devuelta", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce({ operatorId: "op-2", temporaryPassword: "temporal-xyz" })
      .mockResolvedValueOnce([]);
    renderScreen();
    const user = userEvent.setup();

    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/users"));
    await user.type(screen.getByPlaceholderText("email@verixc.com"), "nuevo@verixc.local");
    await user.click(screen.getByRole("button", { name: /crear operador/i }));

    await waitFor(() => expect(screen.getByText("temporal-xyz")).toBeInTheDocument());
  });
});
```

- [ ] **Step 8: Ejecutar y verificar que falla**

Run: `pnpm --filter web test UsersScreen`
Expected: FAIL — `Cannot find module './UsersScreen'`

- [ ] **Step 9: Implementar `UsersScreen`**

`apps/web/src/features/users/UsersScreen.tsx`:
```tsx
import { FormEvent, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "../../shared/api/http-client";
import { AppShell } from "../../shared/components/AppShell";

interface OperatorSummary {
  id: string;
  email: string;
  isActive: boolean;
  totpEnabled: boolean;
  mustChangePassword: boolean;
}

export function UsersScreen() {
  const queryClient = useQueryClient();
  const [email, setEmail] = useState("");
  const [lastTemporaryPassword, setLastTemporaryPassword] = useState<string | null>(null);

  const operatorsQuery = useQuery({
    queryKey: ["operators"],
    queryFn: () => apiFetch<OperatorSummary[]>("/users"),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ operatorId: string; temporaryPassword: string }>("/users", {
        method: "POST",
        body: JSON.stringify({ email }),
      }),
    onSuccess: (data) => {
      setLastTemporaryPassword(data.temporaryPassword);
      setEmail("");
      queryClient.invalidateQueries({ queryKey: ["operators"] });
    },
  });

  const deactivateMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/users/${id}/deactivate`, { method: "PATCH" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["operators"] }),
  });

  const resetPasswordMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch<{ temporaryPassword: string }>(`/users/${id}/reset-password`, { method: "POST" }),
    onSuccess: (data) => setLastTemporaryPassword(data.temporaryPassword),
  });

  function handleCreate(event: FormEvent) {
    event.preventDefault();
    createMutation.mutate();
  }

  return (
    <AppShell>
      <h1 className="mb-6 text-xl font-bold text-text-primary">Usuarios Operador</h1>

      <form onSubmit={handleCreate} className="mb-6 flex gap-2">
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="email@verixc.com"
          className="rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
          required
        />
        <button type="submit" className="rounded bg-brand-gradient px-4 py-2 font-semibold text-white">
          Crear Operador
        </button>
      </form>

      {lastTemporaryPassword && (
        <p className="mb-6 rounded bg-surface-secondary p-3 text-sm text-text-primary">
          Contraseña temporal (compártela de forma segura, no se mostrará de nuevo):{" "}
          <span className="font-mono">{lastTemporaryPassword}</span>
        </p>
      )}

      <ul className="space-y-2">
        {operatorsQuery.data?.map((operator) => (
          <li key={operator.id} className="flex items-center justify-between rounded bg-surface-secondary p-3">
            <span className="text-text-primary">
              {operator.email} {!operator.isActive && <span className="text-danger">(inactivo)</span>}
            </span>
            <div className="flex gap-2">
              <button onClick={() => resetPasswordMutation.mutate(operator.id)} className="text-sm text-brand-primary">
                Resetear contraseña
              </button>
              <button onClick={() => deactivateMutation.mutate(operator.id)} className="text-sm text-danger">
                Desactivar
              </button>
            </div>
          </li>
        ))}
      </ul>
    </AppShell>
  );
}
```

- [ ] **Step 10: Ejecutar y verificar que pasa**

Run: `pnpm --filter web test UsersScreen`
Expected: PASS — 2 tests verdes.

- [ ] **Step 11: Ensamblaje final de `AppRouter`**

`apps/web/src/app/AppRouter.tsx`:
```tsx
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { LoginScreen } from "../features/auth/screens/LoginScreen";
import { ChangePasswordScreen } from "../features/auth/screens/ChangePasswordScreen";
import { EnrollTotpScreen } from "../features/auth/screens/EnrollTotpScreen";
import { VerifyTotpScreen } from "../features/auth/screens/VerifyTotpScreen";
import { RequireRole } from "../features/users/RequireRole";
import { UsersScreen } from "../features/users/UsersScreen";
import { DashboardPlaceholderScreen } from "./DashboardPlaceholderScreen";
import { Gate } from "./Gate";

export function AppRouter() {
  return (
    <BrowserRouter>
      <Gate>
        <Routes>
          <Route path="/login" element={<LoginScreen />} />
          <Route path="/change-password" element={<ChangePasswordScreen />} />
          <Route path="/2fa/enroll" element={<EnrollTotpScreen />} />
          <Route path="/2fa/verify" element={<VerifyTotpScreen />} />
          <Route path="/" element={<DashboardPlaceholderScreen />} />
          <Route
            path="/users"
            element={
              <RequireRole role="SUPER_ADMIN">
                <UsersScreen />
              </RequireRole>
            }
          />
        </Routes>
      </Gate>
    </BrowserRouter>
  );
}
```

- [ ] **Step 12: Ejecutar toda la suite del frontend**

Run: `pnpm --filter web test`
Expected: PASS — todos los tests de las Tareas 29-37 en verde.

- [ ] **Step 13: Commit**

```bash
git add apps/web
git commit -m "feat: add AppShell, RequireRole, and UsersScreen; finalize AppRouter"
```

---

## Fase 11 — Despliegue, e2e de frontend y documentación

### Task 38: Docker de producción (Dockerfiles multi-stage, Nginx, `docker-compose.prod.yml`)

**Files:**
- Create: `apps/api/Dockerfile`
- Create: `docker/Dockerfile.web`
- Create: `docker/nginx.conf`
- Create: `docker/docker-compose.prod.yml`
- Modify: `.env.example`

**Interfaces:**
- Consumes: `apps/api` (Task 4-36), `apps/web` (Task 29-37).
- Produces: imagen `api` (Node, solo backend compilado), imagen `web` (Nginx sirviendo el build estático de React y haciendo reverse proxy a `api` bajo `/api/`) — listo para desplegar en el VPS (aprovisionamiento real fuera de alcance, ver Task 40).

- [ ] **Step 1: Añadir `VITE_API_URL` de producción a `.env.example`**

`.env.example` — agregar:
```dotenv
# Frontend (producción, mismo origen vía proxy de Nginx)
VITE_API_URL=/api
```

- [ ] **Step 2: Crear `apps/api/Dockerfile`**

```dockerfile
FROM node:20-slim AS deps
WORKDIR /workspace
RUN corepack enable
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY apps/api/package.json apps/api/package.json
COPY packages/shared/package.json packages/shared/package.json
COPY packages/config/package.json packages/config/package.json
RUN pnpm install --frozen-lockfile

FROM deps AS build
COPY . .
RUN pnpm --filter api prisma:generate
RUN pnpm --filter api build

FROM node:20-slim AS runtime
WORKDIR /workspace
RUN corepack enable
COPY --from=build /workspace/node_modules ./node_modules
COPY --from=build /workspace/apps/api/dist ./apps/api/dist
COPY --from=build /workspace/apps/api/prisma ./apps/api/prisma
COPY --from=build /workspace/apps/api/package.json ./apps/api/package.json
WORKDIR /workspace/apps/api
EXPOSE 3000
CMD ["node", "dist/main.js"]
```

- [ ] **Step 3: Crear `docker/nginx.conf`**

```nginx
server {
  listen 80;
  server_name _;

  root /usr/share/nginx/html;
  index index.html;

  location /api/ {
    proxy_pass http://api:3000/;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  }

  location / {
    try_files $uri /index.html;
  }
}
```

- [ ] **Step 4: Crear `docker/Dockerfile.web`**

```dockerfile
FROM node:20-slim AS build
WORKDIR /workspace
RUN corepack enable
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY apps/web/package.json apps/web/package.json
COPY packages/shared/package.json packages/shared/package.json
COPY packages/config/package.json packages/config/package.json
RUN pnpm install --frozen-lockfile
COPY . .
ARG VITE_API_URL=/api
ENV VITE_API_URL=$VITE_API_URL
RUN pnpm --filter web build

FROM nginx:1.27-alpine AS runtime
COPY --from=build /workspace/apps/web/dist /usr/share/nginx/html
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
```

Nota: Vite incrusta `import.meta.env.VITE_*` en el bundle **en tiempo de build**, no de runtime — por eso `VITE_API_URL` se pasa como `ARG` de Docker (con `/api` como valor por defecto, coherente con el reverse proxy del Paso 3), no como variable de entorno del contenedor en ejecución.

- [ ] **Step 5: Crear `docker/docker-compose.prod.yml`**

```yaml
services:
  postgres:
    image: postgres:16-alpine
    restart: unless-stopped
    environment:
      POSTGRES_USER: ${POSTGRES_USER}
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
      POSTGRES_DB: ${POSTGRES_DB}
    volumes:
      - verixc_postgres_prod:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U ${POSTGRES_USER}"]
      interval: 5s
      timeout: 5s
      retries: 10

  api:
    build:
      context: ..
      dockerfile: apps/api/Dockerfile
    restart: unless-stopped
    env_file:
      - ../.env
    depends_on:
      postgres:
        condition: service_healthy

  web:
    build:
      context: ..
      dockerfile: docker/Dockerfile.web
    restart: unless-stopped
    ports:
      - "80:80"
    depends_on:
      - api

volumes:
  verixc_postgres_prod:
```

Nota: `api` no expone puerto al host — solo `web`/Nginx es alcanzable desde fuera del contenedor, y Nginx llega a `api` por el nombre de servicio dentro de la red interna de Docker Compose. Reduce la superficie expuesta del backend, consistente con el aislamiento que pide CLAUDE.md sección 8.

- [ ] **Step 6: Verificar que las imágenes construyen**

Run:
```bash
docker compose -f docker/docker-compose.prod.yml build
```
Expected: ambas imágenes (`api`, `web`) construyen sin errores.

- [ ] **Step 7: Verificar el stack completo localmente**

Run:
```bash
cp .env.example .env
docker compose -f docker/docker-compose.prod.yml up -d
curl -sf http://localhost/api/health
docker compose -f docker/docker-compose.prod.yml down
```
Expected: `curl` devuelve `{"status":"ok"}`, confirmando que Nginx sirve el frontend y reenvía correctamente al backend.

- [ ] **Step 8: Commit**

```bash
git add apps/api/Dockerfile docker/Dockerfile.web docker/nginx.conf docker/docker-compose.prod.yml .env.example
git commit -m "feat: add production docker images and nginx reverse proxy"
```

---

### Task 39: E2E de frontend con `@playwright/test` (camino dorado completo en navegador real)

**Files:**
- Create: `apps/web/playwright.config.ts`
- Create: `apps/web/tests/e2e/auth-flow.spec.ts`
- Modify: `apps/web/package.json`

**Interfaces:**
- Consumes: la app completa (Task 1-38) corriendo vía `pnpm dev` con el backend y Postgres de `docker/docker-compose.dev.yml` activos, y `seedSuperAdmin` (Task 27) invocado como subproceso para arrancar cada corrida con una cuenta fresca.
- Produces: cobertura e2e en navegador real (Chromium) del mismo camino dorado que Task 28 cubrió a nivel HTTP — confirma que la UI, no solo la API, funciona de punta a punta. No produce interfaces consumidas por otras tareas: es la verificación final del módulo.

Nota: esto es distinto del MCP de Playwright (`.mcp.json`, configurado en una sesión anterior) — el MCP es para que un agente de IA navegue interactivamente durante el desarrollo; `@playwright/test` aquí es la suite de pruebas automatizadas del propio repositorio, la que correría en CI.

- [ ] **Step 1: Añadir dependencias**

`apps/web/package.json` — agregar a `devDependencies`: `"@playwright/test": "^1.47.0"`, `"otplib": "^12.0.1"`; y el script:
```json
"test:e2e": "playwright test"
```

Run: `pnpm install && pnpm --filter web exec playwright install --with-deps chromium`

- [ ] **Step 2: Crear `apps/web/playwright.config.ts`**

```ts
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 30_000,
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:5173",
    trace: "retain-on-failure",
  },
  webServer: {
    command: "pnpm dev",
    url: "http://localhost:5173",
    reuseExistingServer: true,
    timeout: 30_000,
  },
});
```

- [ ] **Step 3: Escribir el test e2e**

`apps/web/tests/e2e/auth-flow.spec.ts`:
```ts
import { execSync } from "child_process";
import path from "path";
import { expect, test } from "@playwright/test";
import { authenticator } from "otplib";

const REPO_ROOT = path.resolve(__dirname, "../../../..");

function seedSuperAdmin(email: string): string {
  const output = execSync(`SEED_SUPER_ADMIN_EMAIL=${email} pnpm --filter api exec ts-node prisma/seed-super-admin.ts`, {
    cwd: REPO_ROOT,
    encoding: "utf-8",
  });
  const match = output.match(/contraseña temporal.*:\s*(\S+)/);
  if (!match) throw new Error("no se pudo extraer la contraseña temporal del seed");
  return match[1];
}

test("camino dorado: login forzado → cambio de contraseña → enrolamiento 2FA → panel autenticado", async ({ page }) => {
  const email = `e2e-${Date.now()}@verixc.local`;
  const temporaryPassword = seedSuperAdmin(email);

  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Contraseña").fill(temporaryPassword);
  await page.getByRole("button", { name: /ingresar/i }).click();

  await expect(page).toHaveURL(/\/change-password/);
  await page.getByLabel("Nueva contraseña").fill("unaContraseñaE2ESegura2026");
  await page.getByLabel("Confirmar contraseña").fill("unaContraseñaE2ESegura2026");
  await page.getByRole("button", { name: /continuar/i }).click();

  await expect(page).toHaveURL(/\/2fa\/enroll/);
  const secretText = await page.getByText(/código manual/i).textContent();
  const secret = secretText!.replace(/[^A-Z0-9]/g, "");
  const code = authenticator.generate(secret);
  await page.getByLabel(/código de 6 dígitos/i).fill(code);
  await page.getByRole("button", { name: /confirmar/i }).click();

  await expect(page.getByText(/guarda tus códigos de respaldo/i)).toBeVisible();
  await page.getByRole("button", { name: /ya guardé mis códigos/i }).click();

  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText("VERIXC")).toBeVisible();
});
```

- [ ] **Step 4: Levantar el stack de desarrollo completo**

Run:
```bash
docker compose -f docker/docker-compose.dev.yml up -d
```
Expected: `postgres` y `api` en estado `healthy`/`running`.

- [ ] **Step 5: Ejecutar el test e2e**

Run: `pnpm --filter web test:e2e`
Expected: PASS — el navegador Chromium recorre el flujo completo real, igual que el test HTTP de la Tarea 28 pero a través de la UI.

- [ ] **Step 6: Commit**

```bash
git add apps/web/playwright.config.ts apps/web/tests apps/web/package.json pnpm-lock.yaml
git commit -m "test: add Playwright e2e coverage for the full authentication flow"
```

---

### Task 40: README final, runbook de aprovisionamiento del VPS, y verificación completa del módulo

**Files:**
- Modify: `README.md`
- Create: `docs/runbooks/vps-provisioning.md`

**Interfaces:**
- Consumes: todo lo construido en las Tareas 1-39.
- Produces: documentación de cierre del módulo. No produce interfaces de código — es la última tarea del plan.

- [ ] **Step 1: Actualizar `README.md`**

`README.md`:
```markdown
# VERIXC

Plataforma de campañas promocionales verificables mediante blockchain y loterías oficiales.

"La transparencia no se promete, se verifica."

Ver `CLAUDE.md` para las reglas de desarrollo del proyecto y `docs/superpowers/` para specs y planes.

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
cp .env.example .env
docker compose -f docker/docker-compose.dev.yml up -d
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
```

- [ ] **Step 2: Crear el runbook de aprovisionamiento**

`docs/runbooks/vps-provisioning.md`:
```markdown
# Runbook: Aprovisionamiento del VPS de producción (Hostinger)

Guía manual para quien aprovisione el VPS real (tú, o el Operador con acceso al servidor). **No se ejecuta automáticamente** — este entorno de desarrollo no tiene credenciales de acceso al VPS de Hostinger (CLAUDE.md, checkpoint de este módulo).

## 1. Usuario de sistema aislado

Por seguridad (CLAUDE.md sección 8), VERIXC corre bajo un usuario Linux dedicado, separado de otros proyectos en el mismo VPS (Mótrixc, MCD Infinity):

\`\`\`bash
sudo adduser --disabled-password --gecos "" verixc
sudo usermod -aG docker verixc
sudo su - verixc
\`\`\`

## 2. Instalar Docker

Seguir la guía oficial (https://docs.docker.com/engine/install/) si el VPS no lo tiene ya instalado a nivel de sistema.

## 3. Clonar y configurar

\`\`\`bash
git clone <url-del-repo-verixc> /home/verixc/app
cd /home/verixc/app
cp .env.example .env
\`\`\`

Editar `.env` con valores reales de producción: `POSTGRES_PASSWORD` fuerte y único; `JWT_ACCESS_SECRET`, `PENDING_AUTH_SECRET` y `TOTP_ENCRYPTION_KEY` aleatorios de 32+ bytes cada uno; `RESEND_API_KEY`, `NOTIFICATION_FROM_EMAIL`, `SUPER_ADMIN_ALERT_EMAIL` reales.

## 4. Nginx externo + SSL

El contenedor `web` de este módulo sirve el frontend y reenvía `/api/` al backend, pero no gestiona TLS. En el VPS: instalar Nginx a nivel de sistema como reverse proxy externo hacia el contenedor `web` (puerto 80), y usar Certbot (`certbot --nginx`) para emitir el certificado y forzar HTTPS. Este paso depende de tener el dominio de VERIXC listo — no aplica todavía en este módulo.

## 5. Levantar el stack

\`\`\`bash
docker compose -f docker/docker-compose.prod.yml up -d
\`\`\`

## 6. Crear el primer Super Admin

\`\`\`bash
docker compose -f docker/docker-compose.prod.yml exec -e SEED_SUPER_ADMIN_EMAIL=tu-email@dominio.com api node -r ts-node/register prisma/seed-super-admin.ts
\`\`\`

**Guarda la contraseña temporal que imprime la consola — no se muestra de nuevo.** El primer login fuerza el cambio de contraseña y el enrolamiento 2FA.

## 7. Verificación

\`\`\`bash
curl -I https://tu-dominio.com/api/health
\`\`\`
Debe responder `200 OK`.
```

- [ ] **Step 3: Verificación final — toda la suite del módulo en verde**

Run:
```bash
pnpm --filter api test
pnpm --filter api test:e2e
pnpm --filter web test
```
Expected: PASS en las tres — ninguna regresión en las tareas anteriores del módulo.

- [ ] **Step 4: Commit**

```bash
git add README.md docs/runbooks
git commit -m "docs: add final README and VPS provisioning runbook"
```

---

### Task 41: Extraer los textos de UI a un archivo de constantes (`copy.ts`)

Autorrevisión del plan contra la spec: la sección 9 del diseño exige "Textos de UI en un archivo de constantes (no hardcodeados dispersos) — preparación barata para i18n". Las pantallas de las Tareas 33-37 se escribieron con los textos en español directamente en el JSX — se corrige aquí antes de cerrar el módulo, sin tocar ningún comportamiento.

**Files:**
- Create: `apps/web/src/shared/copy.ts`
- Create: `apps/web/src/shared/copy.test.ts`
- Modify: `apps/web/src/features/auth/screens/LoginScreen.tsx`
- Modify: `apps/web/src/features/auth/screens/ChangePasswordScreen.tsx`
- Modify: `apps/web/src/features/auth/screens/EnrollTotpScreen.tsx`
- Modify: `apps/web/src/features/auth/screens/VerifyTotpScreen.tsx`
- Modify: `apps/web/src/features/auth/screens/BackupCodesReveal.tsx`
- Modify: `apps/web/src/features/users/UsersScreen.tsx`
- Modify: `apps/web/src/shared/components/AppShell.tsx`
- Modify: `apps/web/src/app/DashboardPlaceholderScreen.tsx`
- Modify: `apps/web/src/app/Gate.tsx`

**Interfaces:**
- Consumes: nada.
- Produces: objeto `copy` con todos los textos visibles de este módulo — punto único de verdad para cuando el módulo 10 (i18n) reemplace este archivo por una librería de traducción real.

- [ ] **Step 1: Escribir el test que falla**

`apps/web/src/shared/copy.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { copy } from "./copy";

describe("copy", () => {
  it("expone los textos del flujo de login", () => {
    expect(copy.login.title).toBe("VERIXC");
    expect(copy.login.submit).toBe("Ingresar");
  });

  it("expone los textos de error compartidos", () => {
    expect(copy.common.loading).toBe("Cargando…");
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter web test shared/copy`
Expected: FAIL — `Cannot find module './copy'`

- [ ] **Step 3: Implementar `copy.ts`**

`apps/web/src/shared/copy.ts`:
```ts
export const copy = {
  common: {
    loading: "Cargando…",
    brand: "VERIXC",
  },
  login: {
    title: "VERIXC",
    emailLabel: "Email",
    passwordLabel: "Contraseña",
    submit: "Ingresar",
    submitting: "Ingresando…",
    invalidCredentials: "Credenciales inválidas.",
  },
  changePassword: {
    title: "Establece una nueva contraseña",
    subtitle: "Tu contraseña temporal debe cambiarse antes de continuar.",
    newPasswordLabel: "Nueva contraseña",
    confirmPasswordLabel: "Confirmar contraseña",
    mismatchError: "Las contraseñas no coinciden.",
    genericError: "No se pudo actualizar la contraseña.",
    submit: "Continuar",
    submitting: "Guardando…",
  },
  enrollTotp: {
    title: "Activa la verificación en dos pasos",
    qrAlt: "Código QR para Google Authenticator",
    manualCode: (secret: string) => `Código manual: ${secret}`,
    codeLabel: "Código de 6 dígitos",
    invalidCode: "Código inválido.",
    submit: "Confirmar",
  },
  verifyTotp: {
    title: "Verifica tu identidad",
    codeLabel: "Código de autenticación o de respaldo",
    invalidCode: "Código inválido.",
    submit: "Verificar",
    submitting: "Verificando…",
  },
  backupCodes: {
    title: "Guarda tus códigos de respaldo",
    description:
      "Son la única forma de recuperar el acceso si pierdes tu dispositivo de autenticación. Cada uno se usa una sola vez. No se mostrarán de nuevo.",
    acknowledge: "Ya guardé mis códigos, continuar",
  },
  users: {
    title: "Usuarios Operador",
    emailPlaceholder: "email@verixc.com",
    createSubmit: "Crear Operador",
    temporaryPasswordNotice: "Contraseña temporal (compártela de forma segura, no se mostrará de nuevo):",
    inactiveTag: "(inactivo)",
    resetPassword: "Resetear contraseña",
    deactivate: "Desactivar",
  },
  shell: {
    usersLink: "Usuarios",
    logout: "Cerrar sesión",
  },
  dashboard: {
    welcome: "Bienvenido a VERIXC. El contenido de este panel llegará con los próximos módulos.",
  },
} as const;
```

- [ ] **Step 4: Ejecutar y verificar que pasa**

Run: `pnpm --filter web test shared/copy`
Expected: PASS.

- [ ] **Step 5: Reemplazar los literales en cada pantalla por `copy`**

Patrón a aplicar en los 9 archivos listados en **Files** — importar `import { copy } from "../../shared/copy";` (ajustar la ruta relativa según la profundidad del archivo) y sustituir cada string literal por su entrada correspondiente. Ejemplo completo para `LoginScreen.tsx` (los demás archivos siguen el mismo patrón mecánico, mapeando cada texto visible a su llave ya definida en el Step 3):

```tsx
import { FormEvent, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { apiFetch } from "../../../shared/api/http-client";
import { copy } from "../../../shared/copy";
import { AuthStatus, useAuth } from "../hooks/AuthContext";

interface LoginResponse {
  status: AuthStatus;
  pendingAuthToken: string;
}

export function LoginScreen() {
  const { setPendingAuth } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const mutation = useMutation({
    mutationFn: () =>
      apiFetch<LoginResponse>("/auth/login", { method: "POST", body: JSON.stringify({ email, password }) }),
    onSuccess: (data) => setPendingAuth(data.pendingAuthToken, data.status),
  });

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    mutation.mutate();
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-surface px-4">
      <form onSubmit={handleSubmit} className="w-full max-w-sm rounded-card bg-surface-secondary p-8">
        <h1 className="mb-6 bg-brand-gradient bg-clip-text text-2xl font-bold text-transparent">
          {copy.login.title}
        </h1>
        <label className="mb-1 block text-sm text-text-secondary" htmlFor="email">
          {copy.login.emailLabel}
        </label>
        <input
          id="email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="mb-4 w-full rounded border border-white/10 bg-surface px-3 py-2 text-text-primary"
          required
        />
        <label className="mb-1 block text-sm text-text-secondary" htmlFor="password">
          {copy.login.passwordLabel}
        </label>
        <input
          id="password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="mb-4 w-full rounded border border-white/10 bg-surface px-3 py-2 text-text-primary"
          required
        />
        {mutation.isError && <p className="mb-4 text-sm text-danger">{copy.login.invalidCredentials}</p>}
        <button
          type="submit"
          disabled={mutation.isPending}
          className="w-full rounded bg-brand-gradient py-2 font-semibold text-white"
        >
          {mutation.isPending ? copy.login.submitting : copy.login.submit}
        </button>
      </form>
    </main>
  );
}
```

Repetir el mismo reemplazo mecánico (JSX literal → `copy.<sección>.<clave>`) en `ChangePasswordScreen.tsx` (`copy.changePassword.*`), `EnrollTotpScreen.tsx` (`copy.enrollTotp.*`, usando `copy.enrollTotp.manualCode(secret)` para el texto del secreto manual), `VerifyTotpScreen.tsx` (`copy.verifyTotp.*`), `BackupCodesReveal.tsx` (`copy.backupCodes.*`), `UsersScreen.tsx` (`copy.users.*`), `AppShell.tsx` (`copy.shell.*`), `DashboardPlaceholderScreen.tsx` (`copy.dashboard.welcome`), y `Gate.tsx` (el texto "Cargando…" → `copy.common.loading`).

- [ ] **Step 6: Ejecutar toda la suite del frontend — ningún test debe cambiar de resultado**

Run: `pnpm --filter web test`
Expected: PASS — mismos tests verdes que al final de la Tarea 37 (los tests existentes ya buscan el texto renderizado, no la fuente del texto, así que no deberían necesitar cambios).

- [ ] **Step 7: Commit**

```bash
git add apps/web
git commit -m "refactor: extract UI copy into a single constants module"
```
