# Módulo 2: Gestión de campañas y eventos — Plan de Implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** CRUD completo de Campañas y Eventos para Super Admin — backend NestJS (Clean Architecture, mismo patrón de Módulo 1) + frontend React, incluyendo subida de imagen de campaña (validada realmente por `sharp`, no por mimetype) y configuración de repetición de números por evento.

**Architecture:** Un módulo NestJS `campaigns` (Campaign y Event juntos, Clean Architecture por capas `domain`/`application`/`infrastructure`/`presentation`) sobre el Postgres+Prisma ya existente. Frontend feature-based en `apps/web/src/features/campaigns/`, reutilizando `apiFetch`/TanStack Query/`RequireRole`/`AppShell` de Módulo 1. Ver spec completa en `docs/superpowers/specs/2026-07-28-modulo-2-gestion-campanas-eventos-design.md`.

**Tech Stack:** NestJS 10, TypeScript 5 (strict), PostgreSQL 16 + Prisma 5, React 18 + Vite 5 + Tailwind 3, `sharp` (procesamiento de imagen), `multer` (multipart), Jest + supertest (backend), Vitest + React Testing Library + `@playwright/test` (frontend).

## Global Constraints

- Node.js 20 LTS, `pnpm` exclusivamente, TypeScript `strict: true` — mismos que Módulo 1.
- Sin comentarios de código salvo que expliquen un porqué no obvio (WHY, no WHAT).
- Conventional Commits (`feat:`, `test:`, `fix:`, `chore:`, `docs:`).
- Acceso a todos los endpoints de este módulo exclusivo de `SUPER_ADMIN` — el Operador no alcanza ningún endpoint (CLAUDE.md, sección 6; ver spec sección 3).
- Toda creación, edición, cambio de estado o eliminación de Campaña/Evento se registra en el `AuditLog` existente (`RecordAuditEventUseCase`) — obligatorio en cada caso de uso mutador, sin excepción.
- Validación real de imagen vía `sharp` procesando el buffer — el `mimetype` del header nunca es la validación de fondo (es falsificable).
- Sin borrado físico de Campaña o Evento fuera de `BORRADOR`. Borrado de una Campaña `BORRADOR` cascada a nivel de base de datos (`onDelete: Cascade`) hacia sus Eventos (garantizados `BORRADOR` por la regla de dependencia de estado).
- `ValidationPipe` global ya activo (`whitelist`, `forbidNonWhitelisted`, `transform`) — todos los DTOs nuevos usan `class-validator`.
- Ningún endpoint público en este módulo — todo bajo `JwtAuthGuard` + `RolesGuard` + `@Roles(Role.SUPER_ADMIN)`.
- Revisión proporcional al riesgo (CLAUDE.md sección 2.1): módulo CRUD sin dinero/blockchain — una sola ronda de revisión por tarea, pero siempre ejecutando el sistema real, nunca solo lectura de código ni autorreporte (CLAUDE.md sección 2).

---

## Fase 0 — Modelo de datos

### Task 1: Extender `schema.prisma` con Campaign y Event + migración

**Files:**
- Modify: `apps/api/prisma/schema.prisma`

**Interfaces:**
- Consumes: `schema.prisma` existente (User, BackupCode, RefreshToken, StepUpToken, AuditLog de Módulo 1 — no se tocan).
- Produces: modelos Prisma `Campaign`, `Event` y enums `CampaignStatus`, `EventStatus`, `SelectionMethod`, `CampaignCurrency` — consumidos por `PrismaCampaignRepository` (Task 2) y `PrismaEventRepository` (Task 10).

- [ ] **Step 1: Agregar los enums y modelos al final de `apps/api/prisma/schema.prisma`**

Añadir (sin tocar nada de lo existente arriba en el archivo):

```prisma
enum CampaignStatus {
  BORRADOR
  ACTIVA
  FINALIZADA
  CANCELADA
}

enum EventStatus {
  BORRADOR
  ACTIVA
  FINALIZADA
  CANCELADA
}

enum SelectionMethod {
  BLOCKCHAIN
  LOTTERY
}

enum CampaignCurrency {
  USDT_BEP20
  USDC_BEP20
}

model Campaign {
  id          String           @id @default(uuid())
  name        String
  description String
  imageUrl    String?
  status      CampaignStatus   @default(BORRADOR)
  currency    CampaignCurrency
  rules       String
  createdAt   DateTime         @default(now())
  updatedAt   DateTime         @updatedAt

  events Event[]

  @@index([status])
}

model Event {
  id                 String          @id @default(uuid())
  campaignId         String
  campaign           Campaign        @relation(fields: [campaignId], references: [id], onDelete: Cascade)
  name               String
  prizeDescription   String
  eventDate          DateTime
  selectionMethod    SelectionMethod
  digitCount         Int
  maxBuyersPerNumber Int
  status             EventStatus     @default(BORRADOR)
  createdAt          DateTime        @default(now())
  updatedAt          DateTime        @updatedAt

  @@index([campaignId])
  @@index([status])
}
```

- [ ] **Step 2: Generar la migración**

Run:
```bash
docker compose --env-file .env -f docker/docker-compose.dev.yml up -d postgres
pnpm --filter api prisma:migrate --name add_campaigns_and_events
```
Expected: migración `add_campaigns_and_events` creada en `apps/api/prisma/migrations/`, tablas `Campaign` y `Event` creadas en la DB de dev.

- [ ] **Step 3: Regenerar el cliente Prisma**

Run: `pnpm --filter api prisma:generate`
Expected: sin errores; `Campaign`/`Event`/los 4 enums nuevos disponibles vía `@prisma/client`.

- [ ] **Step 4: Commit**

```bash
git add apps/api/prisma
git commit -m "feat: add Campaign and Event models to Prisma schema"
```

---

## Fase 1 — Backend: Campaign (dominio y casos de uso)

### Task 2: Dominio `Campaign` + `CampaignRepository` + `PrismaCampaignRepository`

**Files:**
- Create: `apps/api/src/modules/campaigns/domain/campaign.ts`
- Create: `apps/api/src/modules/campaigns/domain/campaign.spec.ts`
- Create: `apps/api/src/modules/campaigns/domain/campaign.repository.ts`
- Create: `apps/api/src/modules/campaigns/infrastructure/prisma-campaign.repository.ts`
- Create: `apps/api/src/modules/campaigns/infrastructure/prisma-campaign.repository.integration-spec.ts`

**Interfaces:**
- Consumes: `PrismaService` (Módulo 1, `apps/api/src/core/prisma/prisma.service.ts`).
- Produces: tipo `Campaign`, `CampaignSummary`, `CampaignStatus`, `CampaignCurrency`, función `canTransitionCampaignStatus(from, to): boolean`, interfaz `CampaignRepository` + token `CAMPAIGN_REPOSITORY` — consumidos por todos los casos de uso de campañas (Tasks 3-7, 9) y por `EventRepository`/casos de uso de eventos (Tasks 10-14, para la regla de dependencia de estado).

- [ ] **Step 1: Escribir el test de dominio que falla**

`apps/api/src/modules/campaigns/domain/campaign.spec.ts`:
```ts
import { canTransitionCampaignStatus } from "./campaign";

describe("canTransitionCampaignStatus", () => {
  it("permite BORRADOR -> ACTIVA", () => {
    expect(canTransitionCampaignStatus("BORRADOR", "ACTIVA")).toBe(true);
  });

  it("permite ACTIVA -> FINALIZADA", () => {
    expect(canTransitionCampaignStatus("ACTIVA", "FINALIZADA")).toBe(true);
  });

  it("permite BORRADOR -> CANCELADA y ACTIVA -> CANCELADA", () => {
    expect(canTransitionCampaignStatus("BORRADOR", "CANCELADA")).toBe(true);
    expect(canTransitionCampaignStatus("ACTIVA", "CANCELADA")).toBe(true);
  });

  it("rechaza BORRADOR -> FINALIZADA (debe pasar por ACTIVA)", () => {
    expect(canTransitionCampaignStatus("BORRADOR", "FINALIZADA")).toBe(false);
  });

  it("rechaza cualquier transición desde FINALIZADA o CANCELADA (terminales)", () => {
    expect(canTransitionCampaignStatus("FINALIZADA", "ACTIVA")).toBe(false);
    expect(canTransitionCampaignStatus("CANCELADA", "BORRADOR")).toBe(false);
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter api test campaign.spec`
Expected: FAIL — `Cannot find module './campaign'`

- [ ] **Step 3: Implementar `campaign.ts`**

`apps/api/src/modules/campaigns/domain/campaign.ts`:
```ts
export type CampaignStatus = "BORRADOR" | "ACTIVA" | "FINALIZADA" | "CANCELADA";
export type CampaignCurrency = "USDT_BEP20" | "USDC_BEP20";

export interface Campaign {
  id: string;
  name: string;
  description: string;
  imageUrl: string | null;
  status: CampaignStatus;
  currency: CampaignCurrency;
  rules: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface CampaignSummary {
  id: string;
  name: string;
  status: CampaignStatus;
  currency: CampaignCurrency;
  eventCount: number;
}

export interface NewCampaign {
  name: string;
  description: string;
  currency: CampaignCurrency;
  rules: string;
}

export interface UpdatableCampaignFields {
  name: string;
  description: string;
  currency: CampaignCurrency;
  rules: string;
  status: CampaignStatus;
  imageUrl: string;
}

const VALID_TRANSITIONS: Record<CampaignStatus, CampaignStatus[]> = {
  BORRADOR: ["ACTIVA", "CANCELADA"],
  ACTIVA: ["FINALIZADA", "CANCELADA"],
  FINALIZADA: [],
  CANCELADA: [],
};

export function canTransitionCampaignStatus(from: CampaignStatus, to: CampaignStatus): boolean {
  return VALID_TRANSITIONS[from].includes(to);
}
```

- [ ] **Step 4: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test campaign.spec`
Expected: PASS — 5 tests verdes.

- [ ] **Step 5: Implementar `campaign.repository.ts`**

`apps/api/src/modules/campaigns/domain/campaign.repository.ts`:
```ts
import { Campaign, CampaignSummary, NewCampaign, UpdatableCampaignFields } from "./campaign";

export const CAMPAIGN_REPOSITORY = Symbol("CampaignRepository");

export interface CampaignRepository {
  create(input: NewCampaign): Promise<Campaign>;
  findById(id: string): Promise<Campaign | null>;
  listWithEventCount(): Promise<CampaignSummary[]>;
  update(id: string, patch: Partial<UpdatableCampaignFields>): Promise<Campaign>;
  delete(id: string): Promise<void>;
}
```

- [ ] **Step 6: Escribir el test de integración que falla**

`apps/api/src/modules/campaigns/infrastructure/prisma-campaign.repository.integration-spec.ts`:
```ts
import { PrismaService } from "../../../core/prisma/prisma.service";
import { PrismaCampaignRepository } from "./prisma-campaign.repository";

describe("PrismaCampaignRepository (integración)", () => {
  let prisma: PrismaService;
  let repository: PrismaCampaignRepository;
  let campaignId: string;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaCampaignRepository(prisma);
  });

  afterAll(async () => {
    if (campaignId) await prisma.campaign.delete({ where: { id: campaignId } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  it("crea, encuentra por id, lista con conteo de eventos, y actualiza", async () => {
    const created = await repository.create({
      name: "Festival Cripto 5000 USDT",
      description: "Campaña de prueba",
      currency: "USDT_BEP20",
      rules: "Reglas de prueba",
    });
    campaignId = created.id;
    expect(created.status).toBe("BORRADOR");
    expect(created.imageUrl).toBeNull();

    expect((await repository.findById(campaignId))?.id).toBe(campaignId);

    const summaries = await repository.listWithEventCount();
    const summary = summaries.find((c) => c.id === campaignId);
    expect(summary?.eventCount).toBe(0);

    const updated = await repository.update(campaignId, { status: "ACTIVA" });
    expect(updated.status).toBe("ACTIVA");
  });
});
```

- [ ] **Step 7: Ejecutar y verificar que falla**

Run: `pnpm --filter api test prisma-campaign.repository.integration-spec`
Expected: FAIL — `Cannot find module './prisma-campaign.repository'`

- [ ] **Step 8: Implementar `prisma-campaign.repository.ts`**

`apps/api/src/modules/campaigns/infrastructure/prisma-campaign.repository.ts`:
```ts
import { Inject, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../core/prisma/prisma.service";
import {
  Campaign,
  CampaignCurrency,
  CampaignStatus,
  CampaignSummary,
  NewCampaign,
  UpdatableCampaignFields,
} from "../domain/campaign";
import { CampaignRepository } from "../domain/campaign.repository";

@Injectable()
export class PrismaCampaignRepository implements CampaignRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async create(input: NewCampaign): Promise<Campaign> {
    return this.prisma.campaign.create({ data: input }) as unknown as Promise<Campaign>;
  }

  async findById(id: string): Promise<Campaign | null> {
    return this.prisma.campaign.findUnique({ where: { id } }) as unknown as Promise<Campaign | null>;
  }

  async listWithEventCount(): Promise<CampaignSummary[]> {
    const campaigns = await this.prisma.campaign.findMany({
      orderBy: { createdAt: "desc" },
      include: { _count: { select: { events: true } } },
    });
    return campaigns.map((c) => ({
      id: c.id,
      name: c.name,
      status: c.status as CampaignStatus,
      currency: c.currency as CampaignCurrency,
      eventCount: c._count.events,
    }));
  }

  async update(id: string, patch: Partial<UpdatableCampaignFields>): Promise<Campaign> {
    const data: Prisma.CampaignUpdateInput = patch;
    return this.prisma.campaign.update({ where: { id }, data }) as unknown as Promise<Campaign>;
  }

  async delete(id: string): Promise<void> {
    await this.prisma.campaign.delete({ where: { id } });
  }
}
```

- [ ] **Step 9: Ejecutar y verificar que pasa**

Run: `pnpm --filter api prisma:generate && pnpm --filter api test prisma-campaign.repository.integration-spec`
Expected: PASS.

- [ ] **Step 10: Commit**

```bash
git add apps/api/src/modules/campaigns
git commit -m "feat: add Campaign domain entity and Prisma repository"
```

---

### Task 3: `CreateCampaignUseCase`

**Files:**
- Create: `apps/api/src/modules/campaigns/application/create-campaign.use-case.ts`
- Create: `apps/api/src/modules/campaigns/application/create-campaign.use-case.spec.ts`

**Interfaces:**
- Consumes: `CampaignRepository`/`CAMPAIGN_REPOSITORY` (Task 2), `RecordAuditEventUseCase` (Módulo 1, `apps/api/src/modules/audit/application/record-audit-event.use-case.ts`).
- Produces: `CreateCampaignUseCase.execute(input: CreateCampaignInput, actorUserId: string): Promise<Campaign>` — consumido por `CampaignsController` (Task 16).

- [ ] **Step 1: Escribir el test que falla**

`apps/api/src/modules/campaigns/application/create-campaign.use-case.spec.ts`:
```ts
import { CampaignRepository } from "../domain/campaign.repository";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { CreateCampaignUseCase } from "./create-campaign.use-case";

describe("CreateCampaignUseCase", () => {
  it("crea la campaña y registra el evento de auditoría", async () => {
    const campaignRepository: jest.Mocked<CampaignRepository> = {
      create: jest.fn().mockResolvedValue({
        id: "campaign-1",
        name: "Festival Cripto",
        description: "desc",
        imageUrl: null,
        status: "BORRADOR",
        currency: "USDT_BEP20",
        rules: "reglas",
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
      findById: jest.fn(),
      listWithEventCount: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    };
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;

    const useCase = new CreateCampaignUseCase(campaignRepository, recordAuditEvent);
    const result = await useCase.execute(
      { name: "Festival Cripto", description: "desc", currency: "USDT_BEP20", rules: "reglas" },
      "super-admin-1",
    );

    expect(result.id).toBe("campaign-1");
    expect(campaignRepository.create).toHaveBeenCalledWith({
      name: "Festival Cripto",
      description: "desc",
      currency: "USDT_BEP20",
      rules: "reglas",
    });
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({ action: "CAMPAIGN_CREATED", actorUserId: "super-admin-1", entityId: "campaign-1" }),
    );
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter api test create-campaign.use-case`
Expected: FAIL — `Cannot find module './create-campaign.use-case'`

- [ ] **Step 3: Implementar**

`apps/api/src/modules/campaigns/application/create-campaign.use-case.ts`:
```ts
import { Inject, Injectable } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { Campaign, CampaignCurrency } from "../domain/campaign";
import { CAMPAIGN_REPOSITORY, CampaignRepository } from "../domain/campaign.repository";

export interface CreateCampaignInput {
  name: string;
  description: string;
  currency: CampaignCurrency;
  rules: string;
}

@Injectable()
export class CreateCampaignUseCase {
  constructor(
    @Inject(CAMPAIGN_REPOSITORY) private readonly campaignRepository: CampaignRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(input: CreateCampaignInput, actorUserId: string): Promise<Campaign> {
    const campaign = await this.campaignRepository.create(input);

    await this.recordAuditEvent.execute({
      actorUserId,
      action: "CAMPAIGN_CREATED",
      entityType: "Campaign",
      entityId: campaign.id,
    });

    return campaign;
  }
}
```

- [ ] **Step 4: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test create-campaign.use-case`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/modules/campaigns/application/create-campaign.use-case.ts apps/api/src/modules/campaigns/application/create-campaign.use-case.spec.ts
git commit -m "feat: add CreateCampaignUseCase"
```

---

### Task 4: `UpdateCampaignUseCase`

**Files:**
- Create: `apps/api/src/modules/campaigns/application/update-campaign.use-case.ts`
- Create: `apps/api/src/modules/campaigns/application/update-campaign.use-case.spec.ts`

**Interfaces:**
- Consumes: `CampaignRepository` (Task 2), `RecordAuditEventUseCase`.
- Produces: `UpdateCampaignUseCase.execute(campaignId: string, input: UpdateCampaignInput, actorUserId: string): Promise<Campaign>` — consumido por `CampaignsController` (Task 16). Lanza `NotFoundException` si la campaña no existe.

- [ ] **Step 1: Escribir el test que falla**

`apps/api/src/modules/campaigns/application/update-campaign.use-case.spec.ts`:
```ts
import { NotFoundException } from "@nestjs/common";
import { CampaignRepository } from "../domain/campaign.repository";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { UpdateCampaignUseCase } from "./update-campaign.use-case";

function makeRepository(overrides: Partial<jest.Mocked<CampaignRepository>> = {}): jest.Mocked<CampaignRepository> {
  return {
    create: jest.fn(),
    findById: jest.fn(),
    listWithEventCount: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
    ...overrides,
  };
}

describe("UpdateCampaignUseCase", () => {
  it("actualiza la campaña y registra auditoría", async () => {
    const existing = {
      id: "campaign-1",
      name: "old",
      description: "old",
      imageUrl: null,
      status: "BORRADOR" as const,
      currency: "USDT_BEP20" as const,
      rules: "old",
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const campaignRepository = makeRepository({
      findById: jest.fn().mockResolvedValue(existing),
      update: jest.fn().mockResolvedValue({ ...existing, name: "nuevo" }),
    });
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;

    const useCase = new UpdateCampaignUseCase(campaignRepository, recordAuditEvent);
    const result = await useCase.execute(
      "campaign-1",
      { name: "nuevo", description: "old", currency: "USDT_BEP20", rules: "old" },
      "super-admin-1",
    );

    expect(result.name).toBe("nuevo");
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({ action: "CAMPAIGN_UPDATED", entityId: "campaign-1" }),
    );
  });

  it("lanza NotFoundException si la campaña no existe", async () => {
    const campaignRepository = makeRepository({ findById: jest.fn().mockResolvedValue(null) });
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new UpdateCampaignUseCase(campaignRepository, recordAuditEvent);

    await expect(
      useCase.execute("no-existe", { name: "x", description: "x", currency: "USDT_BEP20", rules: "x" }, "actor-1"),
    ).rejects.toThrow(NotFoundException);
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter api test update-campaign.use-case`
Expected: FAIL — `Cannot find module './update-campaign.use-case'`

- [ ] **Step 3: Implementar**

`apps/api/src/modules/campaigns/application/update-campaign.use-case.ts`:
```ts
import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { Campaign, CampaignCurrency } from "../domain/campaign";
import { CAMPAIGN_REPOSITORY, CampaignRepository } from "../domain/campaign.repository";

export interface UpdateCampaignInput {
  name: string;
  description: string;
  currency: CampaignCurrency;
  rules: string;
}

@Injectable()
export class UpdateCampaignUseCase {
  constructor(
    @Inject(CAMPAIGN_REPOSITORY) private readonly campaignRepository: CampaignRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(campaignId: string, input: UpdateCampaignInput, actorUserId: string): Promise<Campaign> {
    const existing = await this.campaignRepository.findById(campaignId);
    if (!existing) throw new NotFoundException("campaña no encontrada");

    const updated = await this.campaignRepository.update(campaignId, input);

    await this.recordAuditEvent.execute({
      actorUserId,
      action: "CAMPAIGN_UPDATED",
      entityType: "Campaign",
      entityId: campaignId,
    });

    return updated;
  }
}
```

- [ ] **Step 4: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test update-campaign.use-case`
Expected: PASS — 2 tests verdes.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/modules/campaigns/application/update-campaign.use-case.ts apps/api/src/modules/campaigns/application/update-campaign.use-case.spec.ts
git commit -m "feat: add UpdateCampaignUseCase"
```

---

### Task 5: `ChangeCampaignStatusUseCase`

**Files:**
- Create: `apps/api/src/modules/campaigns/application/change-campaign-status.use-case.ts`
- Create: `apps/api/src/modules/campaigns/application/change-campaign-status.use-case.spec.ts`

**Interfaces:**
- Consumes: `CampaignRepository`, `canTransitionCampaignStatus` (Task 2), `RecordAuditEventUseCase`.
- Produces: `ChangeCampaignStatusUseCase.execute(campaignId: string, status: CampaignStatus, actorUserId: string): Promise<Campaign>` — consumido por `CampaignsController` (Task 16) y por `ChangeEventStatusUseCase` (Task 13, que lee el estado de la campaña padre pero no llama a este caso de uso directamente — usa `CampaignRepository.findById` para la regla de dependencia).

- [ ] **Step 1: Escribir el test que falla**

`apps/api/src/modules/campaigns/application/change-campaign-status.use-case.spec.ts`:
```ts
import { ConflictException, NotFoundException } from "@nestjs/common";
import { CampaignRepository } from "../domain/campaign.repository";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { ChangeCampaignStatusUseCase } from "./change-campaign-status.use-case";

function makeRepository(overrides: Partial<jest.Mocked<CampaignRepository>> = {}): jest.Mocked<CampaignRepository> {
  return {
    create: jest.fn(),
    findById: jest.fn(),
    listWithEventCount: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
    ...overrides,
  };
}

const baseCampaign = {
  id: "campaign-1",
  name: "x",
  description: "x",
  imageUrl: null,
  currency: "USDT_BEP20" as const,
  rules: "x",
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe("ChangeCampaignStatusUseCase", () => {
  it("permite una transición válida y registra auditoría con from/to", async () => {
    const campaignRepository = makeRepository({
      findById: jest.fn().mockResolvedValue({ ...baseCampaign, status: "BORRADOR" }),
      update: jest.fn().mockResolvedValue({ ...baseCampaign, status: "ACTIVA" }),
    });
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;

    const useCase = new ChangeCampaignStatusUseCase(campaignRepository, recordAuditEvent);
    const result = await useCase.execute("campaign-1", "ACTIVA", "super-admin-1");

    expect(result.status).toBe("ACTIVA");
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "CAMPAIGN_STATUS_CHANGED",
        metadata: { from: "BORRADOR", to: "ACTIVA" },
      }),
    );
  });

  it("rechaza una transición inválida con ConflictException", async () => {
    const campaignRepository = makeRepository({
      findById: jest.fn().mockResolvedValue({ ...baseCampaign, status: "BORRADOR" }),
    });
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new ChangeCampaignStatusUseCase(campaignRepository, recordAuditEvent);

    await expect(useCase.execute("campaign-1", "FINALIZADA", "actor-1")).rejects.toThrow(ConflictException);
  });

  it("lanza NotFoundException si la campaña no existe", async () => {
    const campaignRepository = makeRepository({ findById: jest.fn().mockResolvedValue(null) });
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new ChangeCampaignStatusUseCase(campaignRepository, recordAuditEvent);

    await expect(useCase.execute("no-existe", "ACTIVA", "actor-1")).rejects.toThrow(NotFoundException);
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter api test change-campaign-status.use-case`
Expected: FAIL — `Cannot find module './change-campaign-status.use-case'`

- [ ] **Step 3: Implementar**

`apps/api/src/modules/campaigns/application/change-campaign-status.use-case.ts`:
```ts
import { ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { Campaign, CampaignStatus, canTransitionCampaignStatus } from "../domain/campaign";
import { CAMPAIGN_REPOSITORY, CampaignRepository } from "../domain/campaign.repository";

@Injectable()
export class ChangeCampaignStatusUseCase {
  constructor(
    @Inject(CAMPAIGN_REPOSITORY) private readonly campaignRepository: CampaignRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(campaignId: string, status: CampaignStatus, actorUserId: string): Promise<Campaign> {
    const campaign = await this.campaignRepository.findById(campaignId);
    if (!campaign) throw new NotFoundException("campaña no encontrada");
    if (!canTransitionCampaignStatus(campaign.status, status)) {
      throw new ConflictException(`no se puede pasar de ${campaign.status} a ${status}`);
    }

    const updated = await this.campaignRepository.update(campaignId, { status });

    await this.recordAuditEvent.execute({
      actorUserId,
      action: "CAMPAIGN_STATUS_CHANGED",
      entityType: "Campaign",
      entityId: campaignId,
      metadata: { from: campaign.status, to: status },
    });

    return updated;
  }
}
```

- [ ] **Step 4: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test change-campaign-status.use-case`
Expected: PASS — 3 tests verdes.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/modules/campaigns/application/change-campaign-status.use-case.ts apps/api/src/modules/campaigns/application/change-campaign-status.use-case.spec.ts
git commit -m "feat: add ChangeCampaignStatusUseCase"
```

---

### Task 6: `ListCampaignsUseCase` + `GetCampaignUseCase`

**Files:**
- Create: `apps/api/src/modules/campaigns/application/list-campaigns.use-case.ts`
- Create: `apps/api/src/modules/campaigns/application/list-campaigns.use-case.spec.ts`
- Create: `apps/api/src/modules/campaigns/application/get-campaign.use-case.ts`
- Create: `apps/api/src/modules/campaigns/application/get-campaign.use-case.spec.ts`

**Interfaces:**
- Consumes: `CampaignRepository` (Task 2).
- Produces: `ListCampaignsUseCase.execute(): Promise<CampaignSummary[]>`, `GetCampaignUseCase.execute(id: string): Promise<Campaign>` (lanza `NotFoundException` si no existe) — ambos consumidos por `CampaignsController` (Task 16).

- [ ] **Step 1: Escribir los tests que fallan**

`apps/api/src/modules/campaigns/application/list-campaigns.use-case.spec.ts`:
```ts
import { CampaignRepository } from "../domain/campaign.repository";
import { ListCampaignsUseCase } from "./list-campaigns.use-case";

describe("ListCampaignsUseCase", () => {
  it("delega en el repositorio", async () => {
    const summaries = [{ id: "c1", name: "x", status: "BORRADOR" as const, currency: "USDT_BEP20" as const, eventCount: 2 }];
    const campaignRepository = {
      create: jest.fn(),
      findById: jest.fn(),
      listWithEventCount: jest.fn().mockResolvedValue(summaries),
      update: jest.fn(),
      delete: jest.fn(),
    } as jest.Mocked<CampaignRepository>;

    const useCase = new ListCampaignsUseCase(campaignRepository);
    expect(await useCase.execute()).toBe(summaries);
  });
});
```

`apps/api/src/modules/campaigns/application/get-campaign.use-case.spec.ts`:
```ts
import { NotFoundException } from "@nestjs/common";
import { CampaignRepository } from "../domain/campaign.repository";
import { GetCampaignUseCase } from "./get-campaign.use-case";

describe("GetCampaignUseCase", () => {
  it("devuelve la campaña si existe", async () => {
    const campaign = {
      id: "c1", name: "x", description: "x", imageUrl: null, status: "BORRADOR" as const,
      currency: "USDT_BEP20" as const, rules: "x", createdAt: new Date(), updatedAt: new Date(),
    };
    const campaignRepository = {
      create: jest.fn(), findById: jest.fn().mockResolvedValue(campaign),
      listWithEventCount: jest.fn(), update: jest.fn(), delete: jest.fn(),
    } as jest.Mocked<CampaignRepository>;

    const useCase = new GetCampaignUseCase(campaignRepository);
    expect(await useCase.execute("c1")).toBe(campaign);
  });

  it("lanza NotFoundException si no existe", async () => {
    const campaignRepository = {
      create: jest.fn(), findById: jest.fn().mockResolvedValue(null),
      listWithEventCount: jest.fn(), update: jest.fn(), delete: jest.fn(),
    } as jest.Mocked<CampaignRepository>;

    const useCase = new GetCampaignUseCase(campaignRepository);
    await expect(useCase.execute("no-existe")).rejects.toThrow(NotFoundException);
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que fallan**

Run: `pnpm --filter api test list-campaigns.use-case get-campaign.use-case`
Expected: FAIL — módulos no encontrados.

- [ ] **Step 3: Implementar**

`apps/api/src/modules/campaigns/application/list-campaigns.use-case.ts`:
```ts
import { Inject, Injectable } from "@nestjs/common";
import { CampaignSummary } from "../domain/campaign";
import { CAMPAIGN_REPOSITORY, CampaignRepository } from "../domain/campaign.repository";

@Injectable()
export class ListCampaignsUseCase {
  constructor(@Inject(CAMPAIGN_REPOSITORY) private readonly campaignRepository: CampaignRepository) {}

  execute(): Promise<CampaignSummary[]> {
    return this.campaignRepository.listWithEventCount();
  }
}
```

`apps/api/src/modules/campaigns/application/get-campaign.use-case.ts`:
```ts
import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { Campaign } from "../domain/campaign";
import { CAMPAIGN_REPOSITORY, CampaignRepository } from "../domain/campaign.repository";

@Injectable()
export class GetCampaignUseCase {
  constructor(@Inject(CAMPAIGN_REPOSITORY) private readonly campaignRepository: CampaignRepository) {}

  async execute(id: string): Promise<Campaign> {
    const campaign = await this.campaignRepository.findById(id);
    if (!campaign) throw new NotFoundException("campaña no encontrada");
    return campaign;
  }
}
```

- [ ] **Step 4: Ejecutar y verificar que pasan**

Run: `pnpm --filter api test list-campaigns.use-case get-campaign.use-case`
Expected: PASS — 3 tests verdes en total.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/modules/campaigns/application/list-campaigns.use-case.ts apps/api/src/modules/campaigns/application/list-campaigns.use-case.spec.ts apps/api/src/modules/campaigns/application/get-campaign.use-case.ts apps/api/src/modules/campaigns/application/get-campaign.use-case.spec.ts
git commit -m "feat: add ListCampaignsUseCase and GetCampaignUseCase"
```

---

### Task 7: `DeleteCampaignUseCase`

**Files:**
- Create: `apps/api/src/modules/campaigns/application/delete-campaign.use-case.ts`
- Create: `apps/api/src/modules/campaigns/application/delete-campaign.use-case.spec.ts`

**Interfaces:**
- Consumes: `CampaignRepository`, `RecordAuditEventUseCase`.
- Produces: `DeleteCampaignUseCase.execute(campaignId: string, actorUserId: string): Promise<void>` — consumido por `CampaignsController` (Task 16). Lanza `NotFoundException` si no existe, `ConflictException` si `status !== "BORRADOR"`. El borrado en cascada de los eventos ocurre a nivel de base de datos (`onDelete: Cascade`, Task 1) — este caso de uso no necesita borrar eventos explícitamente.

- [ ] **Step 1: Escribir el test que falla**

`apps/api/src/modules/campaigns/application/delete-campaign.use-case.spec.ts`:
```ts
import { ConflictException, NotFoundException } from "@nestjs/common";
import { CampaignRepository } from "../domain/campaign.repository";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { DeleteCampaignUseCase } from "./delete-campaign.use-case";

const baseCampaign = {
  id: "campaign-1", name: "x", description: "x", imageUrl: null,
  currency: "USDT_BEP20" as const, rules: "x", createdAt: new Date(), updatedAt: new Date(),
};

describe("DeleteCampaignUseCase", () => {
  it("elimina una campaña BORRADOR y registra auditoría", async () => {
    const campaignRepository = {
      create: jest.fn(), findById: jest.fn().mockResolvedValue({ ...baseCampaign, status: "BORRADOR" }),
      listWithEventCount: jest.fn(), update: jest.fn(), delete: jest.fn(),
    } as jest.Mocked<CampaignRepository>;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;

    const useCase = new DeleteCampaignUseCase(campaignRepository, recordAuditEvent);
    await useCase.execute("campaign-1", "super-admin-1");

    expect(campaignRepository.delete).toHaveBeenCalledWith("campaign-1");
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({ action: "CAMPAIGN_DELETED", entityId: "campaign-1" }),
    );
  });

  it("rechaza con ConflictException si la campaña no está en BORRADOR", async () => {
    const campaignRepository = {
      create: jest.fn(), findById: jest.fn().mockResolvedValue({ ...baseCampaign, status: "ACTIVA" }),
      listWithEventCount: jest.fn(), update: jest.fn(), delete: jest.fn(),
    } as jest.Mocked<CampaignRepository>;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;

    const useCase = new DeleteCampaignUseCase(campaignRepository, recordAuditEvent);
    await expect(useCase.execute("campaign-1", "actor-1")).rejects.toThrow(ConflictException);
    expect(campaignRepository.delete).not.toHaveBeenCalled();
  });

  it("lanza NotFoundException si no existe", async () => {
    const campaignRepository = {
      create: jest.fn(), findById: jest.fn().mockResolvedValue(null),
      listWithEventCount: jest.fn(), update: jest.fn(), delete: jest.fn(),
    } as jest.Mocked<CampaignRepository>;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;

    const useCase = new DeleteCampaignUseCase(campaignRepository, recordAuditEvent);
    await expect(useCase.execute("no-existe", "actor-1")).rejects.toThrow(NotFoundException);
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter api test delete-campaign.use-case`
Expected: FAIL — `Cannot find module './delete-campaign.use-case'`

- [ ] **Step 3: Implementar**

`apps/api/src/modules/campaigns/application/delete-campaign.use-case.ts`:
```ts
import { ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { CAMPAIGN_REPOSITORY, CampaignRepository } from "../domain/campaign.repository";

@Injectable()
export class DeleteCampaignUseCase {
  constructor(
    @Inject(CAMPAIGN_REPOSITORY) private readonly campaignRepository: CampaignRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(campaignId: string, actorUserId: string): Promise<void> {
    const campaign = await this.campaignRepository.findById(campaignId);
    if (!campaign) throw new NotFoundException("campaña no encontrada");
    if (campaign.status !== "BORRADOR") {
      throw new ConflictException("solo se puede eliminar una campaña en estado BORRADOR");
    }

    await this.campaignRepository.delete(campaignId);

    await this.recordAuditEvent.execute({
      actorUserId,
      action: "CAMPAIGN_DELETED",
      entityType: "Campaign",
      entityId: campaignId,
    });
  }
}
```

- [ ] **Step 4: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test delete-campaign.use-case`
Expected: PASS — 3 tests verdes.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/modules/campaigns/application/delete-campaign.use-case.ts apps/api/src/modules/campaigns/application/delete-campaign.use-case.spec.ts
git commit -m "feat: add DeleteCampaignUseCase"
```

---

## Fase 2 — Backend: subida de imagen

### Task 8: `LocalImageStorageService` (validación real vía `sharp` + resize/compresión)

**Files:**
- Modify: `apps/api/package.json`
- Create: `apps/api/src/modules/campaigns/infrastructure/local-image-storage.service.ts`
- Create: `apps/api/src/modules/campaigns/infrastructure/local-image-storage.service.spec.ts`

**Interfaces:**
- Consumes: nada (servicio puro de I/O + procesamiento de imagen).
- Produces: `LocalImageStorageService.saveCampaignImage(campaignId: string, buffer: Buffer): Promise<string>` (devuelve la URL pública relativa, ej. `/uploads/campaigns/<id>/<uuid>.webp`; lanza `UnprocessableEntityException` si `sharp` no puede procesar el buffer) — consumido por `UploadCampaignImageUseCase` (Task 9).

- [ ] **Step 1: Añadir dependencias**

`apps/api/package.json` — agregar a `dependencies`: `"sharp": "^0.33.0"`, `"multer": "^1.4.5-lts.1"`; a `devDependencies`: `"@types/multer": "^1.4.11"`.

Run: `pnpm install`

- [ ] **Step 2: Escribir el test que falla**

`apps/api/src/modules/campaigns/infrastructure/local-image-storage.service.spec.ts`:
```ts
import { readFileSync } from "fs";
import { rm } from "fs/promises";
import { join } from "path";
import { LocalImageStorageService } from "./local-image-storage.service";

const FIXTURES_DIR = join(__dirname, "__fixtures__");

describe("LocalImageStorageService", () => {
  const service = new LocalImageStorageService();

  afterAll(async () => {
    await rm(join(process.cwd(), "uploads", "campaigns", "test-campaign-1"), { recursive: true, force: true });
  });

  it("guarda una imagen real redimensionada a .webp y devuelve la URL relativa", async () => {
    const buffer = readFileSync(join(FIXTURES_DIR, "sample.png"));
    const url = await service.saveCampaignImage("test-campaign-1", buffer);

    expect(url).toMatch(/^\/uploads\/campaigns\/test-campaign-1\/[a-f0-9-]+\.webp$/);
  });

  it("rechaza un buffer que no es una imagen real, aunque el nombre sugiera que sí lo es", async () => {
    const notAnImage = Buffer.from("esto no es una imagen, es texto plano");

    await expect(service.saveCampaignImage("test-campaign-1", notAnImage)).rejects.toThrow(
      "el archivo no es una imagen válida",
    );
  });
});
```

- [ ] **Step 3: Crear el fixture de imagen real**

`apps/api/src/modules/campaigns/infrastructure/__fixtures__/sample.png` — un PNG real y pequeño (1x1 px basta). Generarlo con:

Run:
```bash
mkdir -p apps/api/src/modules/campaigns/infrastructure/__fixtures__
node -e "
const fs = require('fs');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
fs.writeFileSync('apps/api/src/modules/campaigns/infrastructure/__fixtures__/sample.png', png);
"
```
Expected: archivo `sample.png` creado (imagen PNG 1x1 real, válida).

- [ ] **Step 4: Ejecutar y verificar que falla**

Run: `pnpm --filter api test local-image-storage.service`
Expected: FAIL — `Cannot find module './local-image-storage.service'`

- [ ] **Step 5: Implementar**

`apps/api/src/modules/campaigns/infrastructure/local-image-storage.service.ts`:
```ts
import { Injectable, UnprocessableEntityException } from "@nestjs/common";
import { randomUUID } from "crypto";
import { mkdir, writeFile } from "fs/promises";
import { join } from "path";
import sharp from "sharp";

const MAX_WIDTH = 1600;

@Injectable()
export class LocalImageStorageService {
  async saveCampaignImage(campaignId: string, buffer: Buffer): Promise<string> {
    let resized: Buffer;
    try {
      resized = await sharp(buffer).resize({ width: MAX_WIDTH, withoutEnlargement: true }).webp().toBuffer();
    } catch {
      throw new UnprocessableEntityException("el archivo no es una imagen válida");
    }

    const uploadsRoot = join(process.cwd(), process.env.UPLOADS_DIR ?? "uploads", "campaigns");
    const dir = join(uploadsRoot, campaignId);
    await mkdir(dir, { recursive: true });
    const filename = `${randomUUID()}.webp`;
    await writeFile(join(dir, filename), resized);

    return `/uploads/campaigns/${campaignId}/${filename}`;
  }
}
```

- [ ] **Step 6: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test local-image-storage.service`
Expected: PASS — 2 tests verdes.

- [ ] **Step 7: Commit**

```bash
git add apps/api/package.json pnpm-lock.yaml apps/api/src/modules/campaigns/infrastructure/local-image-storage.service.ts apps/api/src/modules/campaigns/infrastructure/local-image-storage.service.spec.ts apps/api/src/modules/campaigns/infrastructure/__fixtures__
git commit -m "feat: add LocalImageStorageService with real sharp-based image validation"
```

---

### Task 9: `UploadCampaignImageUseCase`

**Files:**
- Create: `apps/api/src/modules/campaigns/application/upload-campaign-image.use-case.ts`
- Create: `apps/api/src/modules/campaigns/application/upload-campaign-image.use-case.spec.ts`

**Interfaces:**
- Consumes: `CampaignRepository` (Task 2), `LocalImageStorageService` (Task 8), `RecordAuditEventUseCase`.
- Produces: `UploadCampaignImageUseCase.execute(campaignId: string, fileBuffer: Buffer, actorUserId: string): Promise<{ imageUrl: string }>` — consumido por `CampaignsController` (Task 16). Lanza `NotFoundException` si la campaña no existe, `PayloadTooLargeException` si el buffer supera 2MB (chequeo explícito de la aplicación, no depende del límite de `multer`), o lo que lance `LocalImageStorageService` si el archivo no es una imagen real.

- [ ] **Step 1: Escribir el test que falla**

`apps/api/src/modules/campaigns/application/upload-campaign-image.use-case.spec.ts`:
```ts
import { NotFoundException, PayloadTooLargeException } from "@nestjs/common";
import { CampaignRepository } from "../domain/campaign.repository";
import { LocalImageStorageService } from "../infrastructure/local-image-storage.service";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { UploadCampaignImageUseCase } from "./upload-campaign-image.use-case";

const baseCampaign = {
  id: "campaign-1", name: "x", description: "x", imageUrl: null, status: "BORRADOR" as const,
  currency: "USDT_BEP20" as const, rules: "x", createdAt: new Date(), updatedAt: new Date(),
};

function makeDeps() {
  const campaignRepository = {
    create: jest.fn(), findById: jest.fn().mockResolvedValue(baseCampaign),
    listWithEventCount: jest.fn(), update: jest.fn().mockResolvedValue({ ...baseCampaign, imageUrl: "/uploads/campaigns/campaign-1/x.webp" }),
    delete: jest.fn(),
  } as jest.Mocked<CampaignRepository>;
  const imageStorage = { saveCampaignImage: jest.fn().mockResolvedValue("/uploads/campaigns/campaign-1/x.webp") } as unknown as LocalImageStorageService;
  const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
  return { campaignRepository, imageStorage, recordAuditEvent };
}

describe("UploadCampaignImageUseCase", () => {
  it("guarda la imagen, actualiza imageUrl y registra auditoría", async () => {
    const { campaignRepository, imageStorage, recordAuditEvent } = makeDeps();
    const useCase = new UploadCampaignImageUseCase(campaignRepository, imageStorage, recordAuditEvent);

    const result = await useCase.execute("campaign-1", Buffer.from("fake-image-bytes"), "super-admin-1");

    expect(result.imageUrl).toBe("/uploads/campaigns/campaign-1/x.webp");
    expect(campaignRepository.update).toHaveBeenCalledWith("campaign-1", { imageUrl: "/uploads/campaigns/campaign-1/x.webp" });
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({ action: "CAMPAIGN_IMAGE_UPDATED", entityId: "campaign-1" }),
    );
  });

  it("lanza NotFoundException si la campaña no existe", async () => {
    const { campaignRepository, imageStorage, recordAuditEvent } = makeDeps();
    campaignRepository.findById.mockResolvedValue(null);
    const useCase = new UploadCampaignImageUseCase(campaignRepository, imageStorage, recordAuditEvent);

    await expect(useCase.execute("no-existe", Buffer.from("x"), "actor-1")).rejects.toThrow(NotFoundException);
  });

  it("lanza PayloadTooLargeException si el buffer supera 2MB, sin llegar a llamar a LocalImageStorageService", async () => {
    const { campaignRepository, imageStorage, recordAuditEvent } = makeDeps();
    const useCase = new UploadCampaignImageUseCase(campaignRepository, imageStorage, recordAuditEvent);
    const oversized = Buffer.alloc(2 * 1024 * 1024 + 1);

    await expect(useCase.execute("campaign-1", oversized, "actor-1")).rejects.toThrow(PayloadTooLargeException);
    expect(imageStorage.saveCampaignImage).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter api test upload-campaign-image.use-case`
Expected: FAIL — `Cannot find module './upload-campaign-image.use-case'`

- [ ] **Step 3: Implementar**

`apps/api/src/modules/campaigns/application/upload-campaign-image.use-case.ts`:
```ts
import { Inject, Injectable, NotFoundException, PayloadTooLargeException } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { CAMPAIGN_REPOSITORY, CampaignRepository } from "../domain/campaign.repository";
import { LocalImageStorageService } from "../infrastructure/local-image-storage.service";

const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

@Injectable()
export class UploadCampaignImageUseCase {
  constructor(
    @Inject(CAMPAIGN_REPOSITORY) private readonly campaignRepository: CampaignRepository,
    private readonly imageStorage: LocalImageStorageService,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(campaignId: string, fileBuffer: Buffer, actorUserId: string): Promise<{ imageUrl: string }> {
    const campaign = await this.campaignRepository.findById(campaignId);
    if (!campaign) throw new NotFoundException("campaña no encontrada");
    if (fileBuffer.length > MAX_IMAGE_BYTES) {
      throw new PayloadTooLargeException("la imagen no puede superar 2MB");
    }

    const imageUrl = await this.imageStorage.saveCampaignImage(campaignId, fileBuffer);
    await this.campaignRepository.update(campaignId, { imageUrl });

    await this.recordAuditEvent.execute({
      actorUserId,
      action: "CAMPAIGN_IMAGE_UPDATED",
      entityType: "Campaign",
      entityId: campaignId,
    });

    return { imageUrl };
  }
}
```

- [ ] **Step 4: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test upload-campaign-image.use-case`
Expected: PASS — 3 tests verdes.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/modules/campaigns/application/upload-campaign-image.use-case.ts apps/api/src/modules/campaigns/application/upload-campaign-image.use-case.spec.ts
git commit -m "feat: add UploadCampaignImageUseCase"
```

---

## Fase 3 — Backend: Event (dominio y casos de uso)

### Task 10: Dominio `Event` + `EventRepository` + `PrismaEventRepository`

**Files:**
- Create: `apps/api/src/modules/campaigns/domain/event.ts`
- Create: `apps/api/src/modules/campaigns/domain/event.spec.ts`
- Create: `apps/api/src/modules/campaigns/domain/event.repository.ts`
- Create: `apps/api/src/modules/campaigns/infrastructure/prisma-event.repository.ts`
- Create: `apps/api/src/modules/campaigns/infrastructure/prisma-event.repository.integration-spec.ts`

**Interfaces:**
- Consumes: `PrismaService` (Módulo 1), `PrismaCampaignRepository` (Task 2, solo en el spec de integración para crear una campaña padre real).
- Produces: tipo `Event`, `EventStatus`, `SelectionMethod`, función `canTransitionEventStatus(from, to): boolean`, `validateDigitCount(n): void`, `validateMaxBuyersPerNumber(n): void`, interfaz `EventRepository` + token `EVENT_REPOSITORY` — consumidos por todos los casos de uso de eventos (Tasks 11-15).

- [ ] **Step 1: Escribir el test de dominio que falla**

`apps/api/src/modules/campaigns/domain/event.spec.ts`:
```ts
import { canTransitionEventStatus, validateDigitCount, validateMaxBuyersPerNumber } from "./event";

describe("canTransitionEventStatus", () => {
  it("permite BORRADOR -> ACTIVA, ACTIVA -> FINALIZADA, y {BORRADOR,ACTIVA} -> CANCELADA", () => {
    expect(canTransitionEventStatus("BORRADOR", "ACTIVA")).toBe(true);
    expect(canTransitionEventStatus("ACTIVA", "FINALIZADA")).toBe(true);
    expect(canTransitionEventStatus("BORRADOR", "CANCELADA")).toBe(true);
    expect(canTransitionEventStatus("ACTIVA", "CANCELADA")).toBe(true);
  });

  it("rechaza transiciones inválidas y desde estados terminales", () => {
    expect(canTransitionEventStatus("BORRADOR", "FINALIZADA")).toBe(false);
    expect(canTransitionEventStatus("FINALIZADA", "ACTIVA")).toBe(false);
    expect(canTransitionEventStatus("CANCELADA", "BORRADOR")).toBe(false);
  });
});

describe("validateDigitCount", () => {
  it("acepta 2, 3 y 4", () => {
    expect(() => validateDigitCount(2)).not.toThrow();
    expect(() => validateDigitCount(3)).not.toThrow();
    expect(() => validateDigitCount(4)).not.toThrow();
  });

  it("rechaza cualquier otro valor", () => {
    expect(() => validateDigitCount(5)).toThrow("digitCount debe ser 2, 3 o 4");
    expect(() => validateDigitCount(1)).toThrow("digitCount debe ser 2, 3 o 4");
  });
});

describe("validateMaxBuyersPerNumber", () => {
  it("acepta enteros positivos", () => {
    expect(() => validateMaxBuyersPerNumber(1)).not.toThrow();
    expect(() => validateMaxBuyersPerNumber(10)).not.toThrow();
  });

  it("rechaza cero, negativos y no enteros", () => {
    expect(() => validateMaxBuyersPerNumber(0)).toThrow("maxBuyersPerNumber debe ser un entero positivo");
    expect(() => validateMaxBuyersPerNumber(-1)).toThrow();
    expect(() => validateMaxBuyersPerNumber(1.5)).toThrow();
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter api test domain/event.spec`
Expected: FAIL — `Cannot find module './event'`

- [ ] **Step 3: Implementar `event.ts`**

`apps/api/src/modules/campaigns/domain/event.ts`:
```ts
export type EventStatus = "BORRADOR" | "ACTIVA" | "FINALIZADA" | "CANCELADA";
export type SelectionMethod = "BLOCKCHAIN" | "LOTTERY";

export interface Event {
  id: string;
  campaignId: string;
  name: string;
  prizeDescription: string;
  eventDate: Date;
  selectionMethod: SelectionMethod;
  digitCount: number;
  maxBuyersPerNumber: number;
  status: EventStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface NewEvent {
  campaignId: string;
  name: string;
  prizeDescription: string;
  eventDate: Date;
  selectionMethod: SelectionMethod;
  digitCount: number;
  maxBuyersPerNumber: number;
}

export interface UpdatableEventFields {
  name: string;
  prizeDescription: string;
  eventDate: Date;
  selectionMethod: SelectionMethod;
  digitCount: number;
  maxBuyersPerNumber: number;
  status: EventStatus;
}

const VALID_TRANSITIONS: Record<EventStatus, EventStatus[]> = {
  BORRADOR: ["ACTIVA", "CANCELADA"],
  ACTIVA: ["FINALIZADA", "CANCELADA"],
  FINALIZADA: [],
  CANCELADA: [],
};

export function canTransitionEventStatus(from: EventStatus, to: EventStatus): boolean {
  return VALID_TRANSITIONS[from].includes(to);
}

const VALID_DIGIT_COUNTS = [2, 3, 4];

export function validateDigitCount(digitCount: number): void {
  if (!VALID_DIGIT_COUNTS.includes(digitCount)) {
    throw new Error("digitCount debe ser 2, 3 o 4");
  }
}

export function validateMaxBuyersPerNumber(value: number): void {
  if (!Number.isInteger(value) || value < 1) {
    throw new Error("maxBuyersPerNumber debe ser un entero positivo");
  }
}
```

- [ ] **Step 4: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test domain/event.spec`
Expected: PASS — 6 tests verdes.

- [ ] **Step 5: Implementar `event.repository.ts`**

`apps/api/src/modules/campaigns/domain/event.repository.ts`:
```ts
import { Event, NewEvent, UpdatableEventFields } from "./event";

export const EVENT_REPOSITORY = Symbol("EventRepository");

export interface EventRepository {
  create(input: NewEvent): Promise<Event>;
  findById(id: string): Promise<Event | null>;
  listByCampaign(campaignId: string): Promise<Event[]>;
  update(id: string, patch: Partial<UpdatableEventFields>): Promise<Event>;
  delete(id: string): Promise<void>;
}
```

- [ ] **Step 6: Escribir el test de integración que falla**

`apps/api/src/modules/campaigns/infrastructure/prisma-event.repository.integration-spec.ts`:
```ts
import { PrismaService } from "../../../core/prisma/prisma.service";
import { PrismaCampaignRepository } from "./prisma-campaign.repository";
import { PrismaEventRepository } from "./prisma-event.repository";

describe("PrismaEventRepository (integración)", () => {
  let prisma: PrismaService;
  let repository: PrismaEventRepository;
  let campaignId: string;
  let eventId: string;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaEventRepository(prisma);
    const campaignRepository = new PrismaCampaignRepository(prisma);
    const campaign = await campaignRepository.create({
      name: "Campaña para eventos", description: "desc", currency: "USDT_BEP20", rules: "reglas",
    });
    campaignId = campaign.id;
  });

  afterAll(async () => {
    await prisma.campaign.delete({ where: { id: campaignId } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  it("crea, encuentra por id, lista por campaña, y actualiza", async () => {
    const created = await repository.create({
      campaignId,
      name: "Evento 1",
      prizeDescription: "100 USDT",
      eventDate: new Date("2026-12-01T20:00:00Z"),
      selectionMethod: "BLOCKCHAIN",
      digitCount: 3,
      maxBuyersPerNumber: 5,
    });
    eventId = created.id;
    expect(created.status).toBe("BORRADOR");

    expect((await repository.findById(eventId))?.id).toBe(eventId);

    const events = await repository.listByCampaign(campaignId);
    expect(events.some((e) => e.id === eventId)).toBe(true);

    const updated = await repository.update(eventId, { status: "ACTIVA" });
    expect(updated.status).toBe("ACTIVA");
  });
});
```

- [ ] **Step 7: Ejecutar y verificar que falla**

Run: `pnpm --filter api test prisma-event.repository.integration-spec`
Expected: FAIL — `Cannot find module './prisma-event.repository'`

- [ ] **Step 8: Implementar `prisma-event.repository.ts`**

`apps/api/src/modules/campaigns/infrastructure/prisma-event.repository.ts`:
```ts
import { Inject, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { Event, NewEvent, UpdatableEventFields } from "../domain/event";
import { EventRepository } from "../domain/event.repository";

@Injectable()
export class PrismaEventRepository implements EventRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async create(input: NewEvent): Promise<Event> {
    return this.prisma.event.create({ data: input }) as unknown as Promise<Event>;
  }

  async findById(id: string): Promise<Event | null> {
    return this.prisma.event.findUnique({ where: { id } }) as unknown as Promise<Event | null>;
  }

  async listByCampaign(campaignId: string): Promise<Event[]> {
    return this.prisma.event.findMany({
      where: { campaignId },
      orderBy: { createdAt: "asc" },
    }) as unknown as Promise<Event[]>;
  }

  async update(id: string, patch: Partial<UpdatableEventFields>): Promise<Event> {
    const data: Prisma.EventUpdateInput = patch;
    return this.prisma.event.update({ where: { id }, data }) as unknown as Promise<Event>;
  }

  async delete(id: string): Promise<void> {
    await this.prisma.event.delete({ where: { id } });
  }
}
```

- [ ] **Step 9: Ejecutar y verificar que pasa**

Run: `pnpm --filter api prisma:generate && pnpm --filter api test prisma-event.repository.integration-spec`
Expected: PASS.

- [ ] **Step 10: Commit**

```bash
git add apps/api/src/modules/campaigns/domain/event.ts apps/api/src/modules/campaigns/domain/event.spec.ts apps/api/src/modules/campaigns/domain/event.repository.ts apps/api/src/modules/campaigns/infrastructure/prisma-event.repository.ts apps/api/src/modules/campaigns/infrastructure/prisma-event.repository.integration-spec.ts
git commit -m "feat: add Event domain entity and Prisma repository"
```

---

### Task 11: `CreateEventUseCase`

**Files:**
- Create: `apps/api/src/modules/campaigns/application/create-event.use-case.ts`
- Create: `apps/api/src/modules/campaigns/application/create-event.use-case.spec.ts`

**Interfaces:**
- Consumes: `EventRepository`/`EVENT_REPOSITORY` (Task 10), `CampaignRepository`/`CAMPAIGN_REPOSITORY` (Task 2, para verificar que la campaña padre existe), `validateDigitCount`/`validateMaxBuyersPerNumber` (Task 10), `RecordAuditEventUseCase`.
- Produces: `CreateEventUseCase.execute(input: CreateEventInput, actorUserId: string): Promise<Event>` — consumido por `EventsController` (Task 17). Lanza `NotFoundException` si la campaña no existe.

- [ ] **Step 1: Escribir el test que falla**

`apps/api/src/modules/campaigns/application/create-event.use-case.spec.ts`:
```ts
import { NotFoundException } from "@nestjs/common";
import { CampaignRepository } from "../domain/campaign.repository";
import { EventRepository } from "../domain/event.repository";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { CreateEventUseCase } from "./create-event.use-case";

const baseCampaign = {
  id: "campaign-1", name: "x", description: "x", imageUrl: null, status: "BORRADOR" as const,
  currency: "USDT_BEP20" as const, rules: "x", createdAt: new Date(), updatedAt: new Date(),
};

function makeDeps() {
  const campaignRepository = {
    create: jest.fn(), findById: jest.fn().mockResolvedValue(baseCampaign),
    listWithEventCount: jest.fn(), update: jest.fn(), delete: jest.fn(),
  } as jest.Mocked<CampaignRepository>;
  const eventRepository: jest.Mocked<EventRepository> = {
    create: jest.fn().mockImplementation(async (input) => ({
      id: "event-1", ...input, status: "BORRADOR", createdAt: new Date(), updatedAt: new Date(),
    })),
    findById: jest.fn(), listByCampaign: jest.fn(), update: jest.fn(), delete: jest.fn(),
  };
  const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
  return { campaignRepository, eventRepository, recordAuditEvent };
}

const validInput = {
  campaignId: "campaign-1",
  name: "Evento 1",
  prizeDescription: "100 USDT",
  eventDate: new Date("2026-12-01T20:00:00Z"),
  selectionMethod: "BLOCKCHAIN" as const,
  digitCount: 3,
  maxBuyersPerNumber: 5,
};

describe("CreateEventUseCase", () => {
  it("crea el evento y registra auditoría", async () => {
    const { campaignRepository, eventRepository, recordAuditEvent } = makeDeps();
    const useCase = new CreateEventUseCase(eventRepository, campaignRepository, recordAuditEvent);

    const result = await useCase.execute(validInput, "super-admin-1");

    expect(result.id).toBe("event-1");
    expect(eventRepository.create).toHaveBeenCalledWith(validInput);
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({ action: "EVENT_CREATED", entityId: "event-1" }),
    );
  });

  it("lanza NotFoundException si la campaña padre no existe", async () => {
    const { campaignRepository, eventRepository, recordAuditEvent } = makeDeps();
    campaignRepository.findById.mockResolvedValue(null);
    const useCase = new CreateEventUseCase(eventRepository, campaignRepository, recordAuditEvent);

    await expect(useCase.execute(validInput, "actor-1")).rejects.toThrow(NotFoundException);
  });

  it("propaga el error de dominio si digitCount es inválido", async () => {
    const { campaignRepository, eventRepository, recordAuditEvent } = makeDeps();
    const useCase = new CreateEventUseCase(eventRepository, campaignRepository, recordAuditEvent);

    await expect(useCase.execute({ ...validInput, digitCount: 5 }, "actor-1")).rejects.toThrow(
      "digitCount debe ser 2, 3 o 4",
    );
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter api test create-event.use-case`
Expected: FAIL — `Cannot find module './create-event.use-case'`

- [ ] **Step 3: Implementar**

`apps/api/src/modules/campaigns/application/create-event.use-case.ts`:
```ts
import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { CAMPAIGN_REPOSITORY, CampaignRepository } from "../domain/campaign.repository";
import { Event, SelectionMethod, validateDigitCount, validateMaxBuyersPerNumber } from "../domain/event";
import { EVENT_REPOSITORY, EventRepository } from "../domain/event.repository";

export interface CreateEventInput {
  campaignId: string;
  name: string;
  prizeDescription: string;
  eventDate: Date;
  selectionMethod: SelectionMethod;
  digitCount: number;
  maxBuyersPerNumber: number;
}

@Injectable()
export class CreateEventUseCase {
  constructor(
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
    @Inject(CAMPAIGN_REPOSITORY) private readonly campaignRepository: CampaignRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(input: CreateEventInput, actorUserId: string): Promise<Event> {
    const campaign = await this.campaignRepository.findById(input.campaignId);
    if (!campaign) throw new NotFoundException("campaña no encontrada");

    validateDigitCount(input.digitCount);
    validateMaxBuyersPerNumber(input.maxBuyersPerNumber);

    const event = await this.eventRepository.create(input);

    await this.recordAuditEvent.execute({
      actorUserId,
      action: "EVENT_CREATED",
      entityType: "Event",
      entityId: event.id,
      metadata: { campaignId: input.campaignId },
    });

    return event;
  }
}
```

- [ ] **Step 4: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test create-event.use-case`
Expected: PASS — 3 tests verdes.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/modules/campaigns/application/create-event.use-case.ts apps/api/src/modules/campaigns/application/create-event.use-case.spec.ts
git commit -m "feat: add CreateEventUseCase"
```

---

### Task 12: `UpdateEventUseCase`

**Files:**
- Create: `apps/api/src/modules/campaigns/application/update-event.use-case.ts`
- Create: `apps/api/src/modules/campaigns/application/update-event.use-case.spec.ts`

**Interfaces:**
- Consumes: `EventRepository` (Task 10), `validateDigitCount`/`validateMaxBuyersPerNumber`, `RecordAuditEventUseCase`.
- Produces: `UpdateEventUseCase.execute(campaignId: string, eventId: string, input: UpdateEventInput, actorUserId: string): Promise<Event>` — consumido por `EventsController` (Task 17). Lanza `NotFoundException` si el evento no existe o no pertenece a `campaignId`.

- [ ] **Step 1: Escribir el test que falla**

`apps/api/src/modules/campaigns/application/update-event.use-case.spec.ts`:
```ts
import { NotFoundException } from "@nestjs/common";
import { EventRepository } from "../domain/event.repository";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { UpdateEventUseCase } from "./update-event.use-case";

const baseEvent = {
  id: "event-1", campaignId: "campaign-1", name: "old", prizeDescription: "old",
  eventDate: new Date("2026-01-01"), selectionMethod: "BLOCKCHAIN" as const, digitCount: 3,
  maxBuyersPerNumber: 5, status: "BORRADOR" as const, createdAt: new Date(), updatedAt: new Date(),
};

const updateInput = {
  name: "nuevo", prizeDescription: "old", eventDate: new Date("2026-01-01"),
  selectionMethod: "BLOCKCHAIN" as const, digitCount: 3, maxBuyersPerNumber: 5,
};

function makeRepository(overrides: Partial<jest.Mocked<EventRepository>> = {}): jest.Mocked<EventRepository> {
  return {
    create: jest.fn(), findById: jest.fn().mockResolvedValue(baseEvent),
    listByCampaign: jest.fn(), update: jest.fn().mockResolvedValue({ ...baseEvent, name: "nuevo" }),
    delete: jest.fn(), ...overrides,
  };
}

describe("UpdateEventUseCase", () => {
  it("actualiza el evento y registra auditoría", async () => {
    const eventRepository = makeRepository();
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new UpdateEventUseCase(eventRepository, recordAuditEvent);

    const result = await useCase.execute("campaign-1", "event-1", updateInput, "super-admin-1");

    expect(result.name).toBe("nuevo");
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({ action: "EVENT_UPDATED", entityId: "event-1" }),
    );
  });

  it("lanza NotFoundException si el evento no existe", async () => {
    const eventRepository = makeRepository({ findById: jest.fn().mockResolvedValue(null) });
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new UpdateEventUseCase(eventRepository, recordAuditEvent);

    await expect(useCase.execute("campaign-1", "no-existe", updateInput, "actor-1")).rejects.toThrow(NotFoundException);
  });

  it("lanza NotFoundException si el evento pertenece a otra campaña", async () => {
    const eventRepository = makeRepository({ findById: jest.fn().mockResolvedValue({ ...baseEvent, campaignId: "otra-campaña" }) });
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new UpdateEventUseCase(eventRepository, recordAuditEvent);

    await expect(useCase.execute("campaign-1", "event-1", updateInput, "actor-1")).rejects.toThrow(NotFoundException);
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter api test update-event.use-case`
Expected: FAIL — `Cannot find module './update-event.use-case'`

- [ ] **Step 3: Implementar**

`apps/api/src/modules/campaigns/application/update-event.use-case.ts`:
```ts
import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { Event, SelectionMethod, validateDigitCount, validateMaxBuyersPerNumber } from "../domain/event";
import { EVENT_REPOSITORY, EventRepository } from "../domain/event.repository";

export interface UpdateEventInput {
  name: string;
  prizeDescription: string;
  eventDate: Date;
  selectionMethod: SelectionMethod;
  digitCount: number;
  maxBuyersPerNumber: number;
}

@Injectable()
export class UpdateEventUseCase {
  constructor(
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(campaignId: string, eventId: string, input: UpdateEventInput, actorUserId: string): Promise<Event> {
    const existing = await this.eventRepository.findById(eventId);
    if (!existing || existing.campaignId !== campaignId) throw new NotFoundException("evento no encontrado");

    validateDigitCount(input.digitCount);
    validateMaxBuyersPerNumber(input.maxBuyersPerNumber);

    const updated = await this.eventRepository.update(eventId, input);

    await this.recordAuditEvent.execute({
      actorUserId,
      action: "EVENT_UPDATED",
      entityType: "Event",
      entityId: eventId,
    });

    return updated;
  }
}
```

- [ ] **Step 4: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test update-event.use-case`
Expected: PASS — 3 tests verdes.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/modules/campaigns/application/update-event.use-case.ts apps/api/src/modules/campaigns/application/update-event.use-case.spec.ts
git commit -m "feat: add UpdateEventUseCase"
```

---

### Task 13: `ChangeEventStatusUseCase` (con la regla de dependencia Campaign→Event)

**Files:**
- Create: `apps/api/src/modules/campaigns/application/change-event-status.use-case.ts`
- Create: `apps/api/src/modules/campaigns/application/change-event-status.use-case.spec.ts`

**Interfaces:**
- Consumes: `EventRepository`, `canTransitionEventStatus` (Task 10), `CampaignRepository` (Task 2, para la regla de dependencia), `RecordAuditEventUseCase`.
- Produces: `ChangeEventStatusUseCase.execute(campaignId: string, eventId: string, status: EventStatus, actorUserId: string): Promise<Event>` — consumido por `EventsController` (Task 17). Lanza `NotFoundException` (evento inexistente o de otra campaña), `ConflictException` (transición inválida, o `status === "ACTIVA"` con campaña padre no `ACTIVA`).

- [ ] **Step 1: Escribir el test que falla**

`apps/api/src/modules/campaigns/application/change-event-status.use-case.spec.ts`:
```ts
import { ConflictException, NotFoundException } from "@nestjs/common";
import { CampaignRepository } from "../domain/campaign.repository";
import { EventRepository } from "../domain/event.repository";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { ChangeEventStatusUseCase } from "./change-event-status.use-case";

const baseEvent = {
  id: "event-1", campaignId: "campaign-1", name: "x", prizeDescription: "x",
  eventDate: new Date(), selectionMethod: "BLOCKCHAIN" as const, digitCount: 3,
  maxBuyersPerNumber: 5, createdAt: new Date(), updatedAt: new Date(),
};

const baseCampaign = {
  id: "campaign-1", name: "x", description: "x", imageUrl: null,
  currency: "USDT_BEP20" as const, rules: "x", createdAt: new Date(), updatedAt: new Date(),
};

function makeDeps() {
  const eventRepository = {
    create: jest.fn(), findById: jest.fn().mockResolvedValue({ ...baseEvent, status: "BORRADOR" }),
    listByCampaign: jest.fn(), update: jest.fn().mockResolvedValue({ ...baseEvent, status: "ACTIVA" }),
    delete: jest.fn(),
  } as jest.Mocked<EventRepository>;
  const campaignRepository = {
    create: jest.fn(), findById: jest.fn().mockResolvedValue({ ...baseCampaign, status: "ACTIVA" }),
    listWithEventCount: jest.fn(), update: jest.fn(), delete: jest.fn(),
  } as jest.Mocked<CampaignRepository>;
  const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
  return { eventRepository, campaignRepository, recordAuditEvent };
}

describe("ChangeEventStatusUseCase", () => {
  it("activa el evento cuando la campaña padre ya está ACTIVA", async () => {
    const { eventRepository, campaignRepository, recordAuditEvent } = makeDeps();
    const useCase = new ChangeEventStatusUseCase(eventRepository, campaignRepository, recordAuditEvent);

    const result = await useCase.execute("campaign-1", "event-1", "ACTIVA", "super-admin-1");

    expect(result.status).toBe("ACTIVA");
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({ action: "EVENT_STATUS_CHANGED", metadata: { from: "BORRADOR", to: "ACTIVA" } }),
    );
  });

  it("rechaza activar el evento si la campaña padre no está ACTIVA", async () => {
    const { eventRepository, campaignRepository, recordAuditEvent } = makeDeps();
    campaignRepository.findById.mockResolvedValue({ ...baseCampaign, status: "BORRADOR" });
    const useCase = new ChangeEventStatusUseCase(eventRepository, campaignRepository, recordAuditEvent);

    await expect(useCase.execute("campaign-1", "event-1", "ACTIVA", "actor-1")).rejects.toThrow(ConflictException);
    expect(eventRepository.update).not.toHaveBeenCalled();
  });

  it("rechaza una transición de estado inválida sin consultar la campaña padre", async () => {
    const { eventRepository, campaignRepository, recordAuditEvent } = makeDeps();
    const useCase = new ChangeEventStatusUseCase(eventRepository, campaignRepository, recordAuditEvent);

    await expect(useCase.execute("campaign-1", "event-1", "FINALIZADA", "actor-1")).rejects.toThrow(ConflictException);
    expect(campaignRepository.findById).not.toHaveBeenCalled();
  });

  it("lanza NotFoundException si el evento no pertenece a la campaña indicada", async () => {
    const { eventRepository, campaignRepository, recordAuditEvent } = makeDeps();
    eventRepository.findById.mockResolvedValue({ ...baseEvent, campaignId: "otra-campaña", status: "BORRADOR" });
    const useCase = new ChangeEventStatusUseCase(eventRepository, campaignRepository, recordAuditEvent);

    await expect(useCase.execute("campaign-1", "event-1", "ACTIVA", "actor-1")).rejects.toThrow(NotFoundException);
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter api test change-event-status.use-case`
Expected: FAIL — `Cannot find module './change-event-status.use-case'`

- [ ] **Step 3: Implementar**

`apps/api/src/modules/campaigns/application/change-event-status.use-case.ts`:
```ts
import { ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { CAMPAIGN_REPOSITORY, CampaignRepository } from "../domain/campaign.repository";
import { canTransitionEventStatus, Event, EventStatus } from "../domain/event";
import { EVENT_REPOSITORY, EventRepository } from "../domain/event.repository";

@Injectable()
export class ChangeEventStatusUseCase {
  constructor(
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
    @Inject(CAMPAIGN_REPOSITORY) private readonly campaignRepository: CampaignRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(campaignId: string, eventId: string, status: EventStatus, actorUserId: string): Promise<Event> {
    const event = await this.eventRepository.findById(eventId);
    if (!event || event.campaignId !== campaignId) throw new NotFoundException("evento no encontrado");
    if (!canTransitionEventStatus(event.status, status)) {
      throw new ConflictException(`no se puede pasar de ${event.status} a ${status}`);
    }

    if (status === "ACTIVA") {
      const campaign = await this.campaignRepository.findById(campaignId);
      if (!campaign || campaign.status !== "ACTIVA") {
        throw new ConflictException("la campaña debe estar ACTIVA para activar el evento");
      }
    }

    const updated = await this.eventRepository.update(eventId, { status });

    await this.recordAuditEvent.execute({
      actorUserId,
      action: "EVENT_STATUS_CHANGED",
      entityType: "Event",
      entityId: eventId,
      metadata: { from: event.status, to: status },
    });

    return updated;
  }
}
```

- [ ] **Step 4: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test change-event-status.use-case`
Expected: PASS — 4 tests verdes.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/modules/campaigns/application/change-event-status.use-case.ts apps/api/src/modules/campaigns/application/change-event-status.use-case.spec.ts
git commit -m "feat: add ChangeEventStatusUseCase with Campaign->Event status dependency rule"
```

---

### Task 14: `DeleteEventUseCase`

**Files:**
- Create: `apps/api/src/modules/campaigns/application/delete-event.use-case.ts`
- Create: `apps/api/src/modules/campaigns/application/delete-event.use-case.spec.ts`

**Interfaces:**
- Consumes: `EventRepository`, `RecordAuditEventUseCase`.
- Produces: `DeleteEventUseCase.execute(campaignId: string, eventId: string, actorUserId: string): Promise<void>` — consumido por `EventsController` (Task 17). Lanza `NotFoundException` (inexistente o de otra campaña), `ConflictException` si `status !== "BORRADOR"`.

- [ ] **Step 1: Escribir el test que falla**

`apps/api/src/modules/campaigns/application/delete-event.use-case.spec.ts`:
```ts
import { ConflictException, NotFoundException } from "@nestjs/common";
import { EventRepository } from "../domain/event.repository";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { DeleteEventUseCase } from "./delete-event.use-case";

const baseEvent = {
  id: "event-1", campaignId: "campaign-1", name: "x", prizeDescription: "x",
  eventDate: new Date(), selectionMethod: "BLOCKCHAIN" as const, digitCount: 3,
  maxBuyersPerNumber: 5, createdAt: new Date(), updatedAt: new Date(),
};

function makeRepository(overrides: Partial<jest.Mocked<EventRepository>> = {}): jest.Mocked<EventRepository> {
  return {
    create: jest.fn(), findById: jest.fn().mockResolvedValue({ ...baseEvent, status: "BORRADOR" }),
    listByCampaign: jest.fn(), update: jest.fn(), delete: jest.fn(), ...overrides,
  };
}

describe("DeleteEventUseCase", () => {
  it("elimina un evento BORRADOR y registra auditoría", async () => {
    const eventRepository = makeRepository();
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new DeleteEventUseCase(eventRepository, recordAuditEvent);

    await useCase.execute("campaign-1", "event-1", "super-admin-1");

    expect(eventRepository.delete).toHaveBeenCalledWith("event-1");
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({ action: "EVENT_DELETED", entityId: "event-1" }),
    );
  });

  it("rechaza con ConflictException si el evento no está en BORRADOR", async () => {
    const eventRepository = makeRepository({ findById: jest.fn().mockResolvedValue({ ...baseEvent, status: "ACTIVA" }) });
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new DeleteEventUseCase(eventRepository, recordAuditEvent);

    await expect(useCase.execute("campaign-1", "event-1", "actor-1")).rejects.toThrow(ConflictException);
    expect(eventRepository.delete).not.toHaveBeenCalled();
  });

  it("lanza NotFoundException si el evento pertenece a otra campaña", async () => {
    const eventRepository = makeRepository({ findById: jest.fn().mockResolvedValue({ ...baseEvent, campaignId: "otra-campaña", status: "BORRADOR" }) });
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new DeleteEventUseCase(eventRepository, recordAuditEvent);

    await expect(useCase.execute("campaign-1", "event-1", "actor-1")).rejects.toThrow(NotFoundException);
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter api test delete-event.use-case`
Expected: FAIL — `Cannot find module './delete-event.use-case'`

- [ ] **Step 3: Implementar**

`apps/api/src/modules/campaigns/application/delete-event.use-case.ts`:
```ts
import { ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { EVENT_REPOSITORY, EventRepository } from "../domain/event.repository";

@Injectable()
export class DeleteEventUseCase {
  constructor(
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(campaignId: string, eventId: string, actorUserId: string): Promise<void> {
    const event = await this.eventRepository.findById(eventId);
    if (!event || event.campaignId !== campaignId) throw new NotFoundException("evento no encontrado");
    if (event.status !== "BORRADOR") {
      throw new ConflictException("solo se puede eliminar un evento en estado BORRADOR");
    }

    await this.eventRepository.delete(eventId);

    await this.recordAuditEvent.execute({
      actorUserId,
      action: "EVENT_DELETED",
      entityType: "Event",
      entityId: eventId,
    });
  }
}
```

- [ ] **Step 4: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test delete-event.use-case`
Expected: PASS — 3 tests verdes.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/modules/campaigns/application/delete-event.use-case.ts apps/api/src/modules/campaigns/application/delete-event.use-case.spec.ts
git commit -m "feat: add DeleteEventUseCase"
```

---

### Task 15: `ListEventsByCampaignUseCase` + `GetEventUseCase`

**Files:**
- Create: `apps/api/src/modules/campaigns/application/list-events-by-campaign.use-case.ts`
- Create: `apps/api/src/modules/campaigns/application/list-events-by-campaign.use-case.spec.ts`
- Create: `apps/api/src/modules/campaigns/application/get-event.use-case.ts`
- Create: `apps/api/src/modules/campaigns/application/get-event.use-case.spec.ts`

**Interfaces:**
- Consumes: `EventRepository` (Task 10), `CampaignRepository` (Task 2, `ListEventsByCampaignUseCase` verifica que la campaña exista antes de listar).
- Produces: `ListEventsByCampaignUseCase.execute(campaignId: string): Promise<Event[]>` (lanza `NotFoundException` si la campaña no existe), `GetEventUseCase.execute(campaignId: string, eventId: string): Promise<Event>` (lanza `NotFoundException` si no existe o pertenece a otra campaña) — ambos consumidos por `EventsController` (Task 17).

- [ ] **Step 1: Escribir los tests que fallan**

`apps/api/src/modules/campaigns/application/list-events-by-campaign.use-case.spec.ts`:
```ts
import { NotFoundException } from "@nestjs/common";
import { CampaignRepository } from "../domain/campaign.repository";
import { EventRepository } from "../domain/event.repository";
import { ListEventsByCampaignUseCase } from "./list-events-by-campaign.use-case";

const baseCampaign = {
  id: "campaign-1", name: "x", description: "x", imageUrl: null, status: "BORRADOR" as const,
  currency: "USDT_BEP20" as const, rules: "x", createdAt: new Date(), updatedAt: new Date(),
};

describe("ListEventsByCampaignUseCase", () => {
  it("lista los eventos si la campaña existe", async () => {
    const events = [{ id: "e1" }] as never[];
    const campaignRepository = {
      create: jest.fn(), findById: jest.fn().mockResolvedValue(baseCampaign),
      listWithEventCount: jest.fn(), update: jest.fn(), delete: jest.fn(),
    } as jest.Mocked<CampaignRepository>;
    const eventRepository = {
      create: jest.fn(), findById: jest.fn(), listByCampaign: jest.fn().mockResolvedValue(events),
      update: jest.fn(), delete: jest.fn(),
    } as jest.Mocked<EventRepository>;

    const useCase = new ListEventsByCampaignUseCase(eventRepository, campaignRepository);
    expect(await useCase.execute("campaign-1")).toBe(events);
  });

  it("lanza NotFoundException si la campaña no existe", async () => {
    const campaignRepository = {
      create: jest.fn(), findById: jest.fn().mockResolvedValue(null),
      listWithEventCount: jest.fn(), update: jest.fn(), delete: jest.fn(),
    } as jest.Mocked<CampaignRepository>;
    const eventRepository = {
      create: jest.fn(), findById: jest.fn(), listByCampaign: jest.fn(),
      update: jest.fn(), delete: jest.fn(),
    } as jest.Mocked<EventRepository>;

    const useCase = new ListEventsByCampaignUseCase(eventRepository, campaignRepository);
    await expect(useCase.execute("no-existe")).rejects.toThrow(NotFoundException);
  });
});
```

`apps/api/src/modules/campaigns/application/get-event.use-case.spec.ts`:
```ts
import { NotFoundException } from "@nestjs/common";
import { EventRepository } from "../domain/event.repository";
import { GetEventUseCase } from "./get-event.use-case";

const baseEvent = {
  id: "event-1", campaignId: "campaign-1", name: "x", prizeDescription: "x",
  eventDate: new Date(), selectionMethod: "BLOCKCHAIN" as const, digitCount: 3,
  maxBuyersPerNumber: 5, status: "BORRADOR" as const, createdAt: new Date(), updatedAt: new Date(),
};

describe("GetEventUseCase", () => {
  it("devuelve el evento si existe y pertenece a la campaña", async () => {
    const eventRepository = {
      create: jest.fn(), findById: jest.fn().mockResolvedValue(baseEvent), listByCampaign: jest.fn(),
      update: jest.fn(), delete: jest.fn(),
    } as jest.Mocked<EventRepository>;

    const useCase = new GetEventUseCase(eventRepository);
    expect(await useCase.execute("campaign-1", "event-1")).toBe(baseEvent);
  });

  it("lanza NotFoundException si pertenece a otra campaña", async () => {
    const eventRepository = {
      create: jest.fn(), findById: jest.fn().mockResolvedValue({ ...baseEvent, campaignId: "otra" }),
      listByCampaign: jest.fn(), update: jest.fn(), delete: jest.fn(),
    } as jest.Mocked<EventRepository>;

    const useCase = new GetEventUseCase(eventRepository);
    await expect(useCase.execute("campaign-1", "event-1")).rejects.toThrow(NotFoundException);
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que fallan**

Run: `pnpm --filter api test list-events-by-campaign.use-case get-event.use-case`
Expected: FAIL — módulos no encontrados.

- [ ] **Step 3: Implementar**

`apps/api/src/modules/campaigns/application/list-events-by-campaign.use-case.ts`:
```ts
import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { CAMPAIGN_REPOSITORY, CampaignRepository } from "../domain/campaign.repository";
import { Event } from "../domain/event";
import { EVENT_REPOSITORY, EventRepository } from "../domain/event.repository";

@Injectable()
export class ListEventsByCampaignUseCase {
  constructor(
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
    @Inject(CAMPAIGN_REPOSITORY) private readonly campaignRepository: CampaignRepository,
  ) {}

  async execute(campaignId: string): Promise<Event[]> {
    const campaign = await this.campaignRepository.findById(campaignId);
    if (!campaign) throw new NotFoundException("campaña no encontrada");
    return this.eventRepository.listByCampaign(campaignId);
  }
}
```

`apps/api/src/modules/campaigns/application/get-event.use-case.ts`:
```ts
import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { Event } from "../domain/event";
import { EVENT_REPOSITORY, EventRepository } from "../domain/event.repository";

@Injectable()
export class GetEventUseCase {
  constructor(@Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository) {}

  async execute(campaignId: string, eventId: string): Promise<Event> {
    const event = await this.eventRepository.findById(eventId);
    if (!event || event.campaignId !== campaignId) throw new NotFoundException("evento no encontrado");
    return event;
  }
}
```

- [ ] **Step 4: Ejecutar y verificar que pasan**

Run: `pnpm --filter api test list-events-by-campaign.use-case get-event.use-case`
Expected: PASS — 4 tests verdes en total.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/modules/campaigns/application/list-events-by-campaign.use-case.ts apps/api/src/modules/campaigns/application/list-events-by-campaign.use-case.spec.ts apps/api/src/modules/campaigns/application/get-event.use-case.ts apps/api/src/modules/campaigns/application/get-event.use-case.spec.ts
git commit -m "feat: add ListEventsByCampaignUseCase and GetEventUseCase"
```

---

## Fase 4 — Backend: controllers, módulo, estáticos

### Task 16: `CampaignsController` + `campaigns.module.ts` + `AppModule` + estáticos + ajuste de `Dockerfile`

**Files:**
- Create: `apps/api/src/modules/campaigns/presentation/campaigns.controller.ts`
- Create: `apps/api/src/modules/campaigns/campaigns.module.ts`
- Modify: `apps/api/src/app.module.ts`
- Modify: `apps/api/src/main.ts`
- Modify: `apps/api/Dockerfile`
- Modify: `.env.example`

**Interfaces:**
- Consumes: todos los casos de uso de campañas (Tasks 3-9), `JwtAuthGuard`/`RolesGuard`/`Roles`/`CurrentUser` (Módulo 1).
- Produces: rutas HTTP `GET/POST /campaigns`, `GET/PATCH/DELETE /campaigns/:id`, `PATCH /campaigns/:id/status`, `POST /campaigns/:id/image`; ruta estática pública `GET /uploads/campaigns/...`. `campaigns.module.ts` es consumido/extendido por `EventsController` (Task 17, mismo módulo).

- [ ] **Step 1: Añadir dependencia y variable de entorno**

`.env.example` — agregar, en la sección `# API`:
```dotenv
UPLOADS_DIR=uploads
```

- [ ] **Step 2: Ajustar `apps/api/Dockerfile` para que la ruta de subidas sea consistente entre dev y prod**

El proceso de producción arranca con `WORKDIR /workspace` (`cwd` = `/workspace`), mientras que en desarrollo `pnpm --filter api dev` arranca con `cwd` = `apps/api/` — sin este ajuste, `LocalImageStorageService` (Task 8, que resuelve rutas relativas a `process.cwd()`) escribiría en `/workspace/uploads/...` en producción pero en `<repo>/apps/api/uploads/...` en desarrollo, dos ubicaciones distintas. Se iguala cambiando el `WORKDIR` justo antes del arranque del proceso, sin tocar ninguna instrucción anterior (que ya se ejecutó en tiempo de build con `/workspace` como base):

En `apps/api/Dockerfile`, reemplazar las 2 últimas líneas:
```dockerfile
EXPOSE 3000
CMD ["node", "apps/api/dist/src/main.js"]
```
por:
```dockerfile
WORKDIR /workspace/apps/api
EXPOSE 3000
CMD ["node", "dist/src/main.js"]
```

- [ ] **Step 3: Implementar `campaigns.controller.ts`**

`apps/api/src/modules/campaigns/presentation/campaigns.controller.ts`:
```ts
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { memoryStorage } from "multer";
import { IsIn, IsNotEmpty, IsString, MaxLength } from "class-validator";
import { Role } from "@verixc/shared";
import { CurrentUser, AuthenticatedUser } from "../../auth/presentation/current-user.decorator";
import { JwtAuthGuard } from "../../auth/presentation/jwt-auth.guard";
import { Roles } from "../../auth/presentation/roles.decorator";
import { RolesGuard } from "../../auth/presentation/roles.guard";
import { CampaignStatus } from "../domain/campaign";
import { ChangeCampaignStatusUseCase } from "../application/change-campaign-status.use-case";
import { CreateCampaignUseCase } from "../application/create-campaign.use-case";
import { DeleteCampaignUseCase } from "../application/delete-campaign.use-case";
import { GetCampaignUseCase } from "../application/get-campaign.use-case";
import { ListCampaignsUseCase } from "../application/list-campaigns.use-case";
import { UpdateCampaignUseCase } from "../application/update-campaign.use-case";
import { UploadCampaignImageUseCase } from "../application/upload-campaign-image.use-case";

class CampaignBodyDto {
  @IsString() @IsNotEmpty() @MaxLength(200) name!: string;
  @IsString() @IsNotEmpty() description!: string;
  @IsIn(["USDT_BEP20", "USDC_BEP20"]) currency!: "USDT_BEP20" | "USDC_BEP20";
  @IsString() @IsNotEmpty() rules!: string;
}

class ChangeCampaignStatusDto {
  @IsIn(["BORRADOR", "ACTIVA", "FINALIZADA", "CANCELADA"]) status!: CampaignStatus;
}

@Controller("campaigns")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.SUPER_ADMIN)
export class CampaignsController {
  constructor(
    private readonly createCampaign: CreateCampaignUseCase,
    private readonly updateCampaign: UpdateCampaignUseCase,
    private readonly changeCampaignStatus: ChangeCampaignStatusUseCase,
    private readonly listCampaigns: ListCampaignsUseCase,
    private readonly getCampaign: GetCampaignUseCase,
    private readonly deleteCampaign: DeleteCampaignUseCase,
    private readonly uploadCampaignImage: UploadCampaignImageUseCase,
  ) {}

  @Get()
  list() {
    return this.listCampaigns.execute();
  }

  @Post()
  create(@Body() dto: CampaignBodyDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.createCampaign.execute(dto, actor.id);
  }

  @Get(":id")
  get(@Param("id") id: string) {
    return this.getCampaign.execute(id);
  }

  @Patch(":id")
  update(@Param("id") id: string, @Body() dto: CampaignBodyDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.updateCampaign.execute(id, dto, actor.id);
  }

  @Patch(":id/status")
  changeStatus(
    @Param("id") id: string,
    @Body() dto: ChangeCampaignStatusDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.changeCampaignStatus.execute(id, dto.status, actor.id);
  }

  @Delete(":id")
  delete(@Param("id") id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.deleteCampaign.execute(id, actor.id);
  }

  @Post(":id/image")
  @UseInterceptors(FileInterceptor("file", { storage: memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } }))
  uploadImage(
    @Param("id") id: string,
    @UploadedFile() file: Express.Multer.File,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.uploadCampaignImage.execute(id, file.buffer, actor.id);
  }
}
```

- [ ] **Step 4: Implementar `campaigns.module.ts`**

`apps/api/src/modules/campaigns/campaigns.module.ts`:
```ts
import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module";
import { AuthModule } from "../auth/auth.module";
import { CAMPAIGN_REPOSITORY } from "./domain/campaign.repository";
import { PrismaCampaignRepository } from "./infrastructure/prisma-campaign.repository";
import { LocalImageStorageService } from "./infrastructure/local-image-storage.service";
import { CreateCampaignUseCase } from "./application/create-campaign.use-case";
import { UpdateCampaignUseCase } from "./application/update-campaign.use-case";
import { ChangeCampaignStatusUseCase } from "./application/change-campaign-status.use-case";
import { ListCampaignsUseCase } from "./application/list-campaigns.use-case";
import { GetCampaignUseCase } from "./application/get-campaign.use-case";
import { DeleteCampaignUseCase } from "./application/delete-campaign.use-case";
import { UploadCampaignImageUseCase } from "./application/upload-campaign-image.use-case";
import { CampaignsController } from "./presentation/campaigns.controller";

@Module({
  imports: [AuditModule, AuthModule],
  controllers: [CampaignsController],
  providers: [
    { provide: CAMPAIGN_REPOSITORY, useClass: PrismaCampaignRepository },
    LocalImageStorageService,
    CreateCampaignUseCase,
    UpdateCampaignUseCase,
    ChangeCampaignStatusUseCase,
    ListCampaignsUseCase,
    GetCampaignUseCase,
    DeleteCampaignUseCase,
    UploadCampaignImageUseCase,
  ],
  exports: [CAMPAIGN_REPOSITORY],
})
export class CampaignsModule {}
```

- [ ] **Step 5: Registrar `CampaignsModule` en `AppModule`**

`apps/api/src/app.module.ts` — agregar el import y añadirlo a `imports`:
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
import { CampaignsModule } from "./modules/campaigns/campaigns.module";

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 5 }]),
    PrismaModule,
    SecurityModule,
    AuditModule,
    AuthModule,
    UsersModule,
    CampaignsModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
```

- [ ] **Step 6: Servir las imágenes subidas como ruta estática pública**

`apps/api/src/main.ts` — agregar `useStaticAssets`:
```ts
import { join } from "path";
import { ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { NestExpressApplication } from "@nestjs/platform-express";
import cookieParser from "cookie-parser";
import { AppModule } from "./app.module";

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.set("trust proxy", 1);
  app.use(cookieParser());
  app.enableCors({ origin: process.env.WEB_ORIGIN ?? "http://localhost:5173", credentials: true });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.useStaticAssets(join(process.cwd(), process.env.UPLOADS_DIR ?? "uploads"), { prefix: "/uploads" });
  await app.listen(process.env.PORT ?? 3000);
}
bootstrap();
```

- [ ] **Step 7: Verificar que todo compila y el health check sigue vivo**

Run:
```bash
pnpm --filter api build
pnpm --filter api test
```
Expected: build sin errores; suite unit completa en verde (sin regresiones sobre lo ya existente).

- [ ] **Step 8: Commit**

```bash
git add apps/api/src/modules/campaigns/presentation apps/api/src/modules/campaigns/campaigns.module.ts apps/api/src/app.module.ts apps/api/src/main.ts apps/api/Dockerfile .env.example
git commit -m "feat: add CampaignsController, wire campaigns module, serve uploaded images"
```

---

### Task 17: `EventsController` (anidado bajo `/campaigns/:campaignId/events`)

**Files:**
- Create: `apps/api/src/modules/campaigns/presentation/events.controller.ts`
- Modify: `apps/api/src/modules/campaigns/campaigns.module.ts`

**Interfaces:**
- Consumes: todos los casos de uso de eventos (Tasks 11-15), `JwtAuthGuard`/`RolesGuard`/`Roles`/`CurrentUser`.
- Produces: rutas HTTP `GET/POST /campaigns/:campaignId/events`, `GET/PATCH/DELETE /campaigns/:campaignId/events/:eventId`, `PATCH /campaigns/:campaignId/events/:eventId/status`.

- [ ] **Step 1: Implementar `events.controller.ts`**

`apps/api/src/modules/campaigns/presentation/events.controller.ts`:
```ts
import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from "@nestjs/common";
import { IsIn, IsISO8601, IsInt, IsNotEmpty, IsString, Min, MaxLength } from "class-validator";
import { Role } from "@verixc/shared";
import { CurrentUser, AuthenticatedUser } from "../../auth/presentation/current-user.decorator";
import { JwtAuthGuard } from "../../auth/presentation/jwt-auth.guard";
import { Roles } from "../../auth/presentation/roles.decorator";
import { RolesGuard } from "../../auth/presentation/roles.guard";
import { EventStatus, SelectionMethod } from "../domain/event";
import { ChangeEventStatusUseCase } from "../application/change-event-status.use-case";
import { CreateEventUseCase } from "../application/create-event.use-case";
import { DeleteEventUseCase } from "../application/delete-event.use-case";
import { GetEventUseCase } from "../application/get-event.use-case";
import { ListEventsByCampaignUseCase } from "../application/list-events-by-campaign.use-case";
import { UpdateEventUseCase } from "../application/update-event.use-case";

class EventBodyDto {
  @IsString() @IsNotEmpty() @MaxLength(200) name!: string;
  @IsString() @IsNotEmpty() prizeDescription!: string;
  @IsISO8601() eventDate!: string;
  @IsIn(["BLOCKCHAIN", "LOTTERY"]) selectionMethod!: SelectionMethod;
  @IsIn([2, 3, 4]) digitCount!: number;
  @IsInt() @Min(1) maxBuyersPerNumber!: number;
}

class ChangeEventStatusDto {
  @IsIn(["BORRADOR", "ACTIVA", "FINALIZADA", "CANCELADA"]) status!: EventStatus;
}

@Controller("campaigns/:campaignId/events")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.SUPER_ADMIN)
export class EventsController {
  constructor(
    private readonly createEvent: CreateEventUseCase,
    private readonly updateEvent: UpdateEventUseCase,
    private readonly changeEventStatus: ChangeEventStatusUseCase,
    private readonly listEventsByCampaign: ListEventsByCampaignUseCase,
    private readonly getEvent: GetEventUseCase,
    private readonly deleteEvent: DeleteEventUseCase,
  ) {}

  @Get()
  list(@Param("campaignId") campaignId: string) {
    return this.listEventsByCampaign.execute(campaignId);
  }

  @Post()
  create(@Param("campaignId") campaignId: string, @Body() dto: EventBodyDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.createEvent.execute({ campaignId, ...dto, eventDate: new Date(dto.eventDate) }, actor.id);
  }

  @Get(":eventId")
  get(@Param("campaignId") campaignId: string, @Param("eventId") eventId: string) {
    return this.getEvent.execute(campaignId, eventId);
  }

  @Patch(":eventId")
  update(
    @Param("campaignId") campaignId: string,
    @Param("eventId") eventId: string,
    @Body() dto: EventBodyDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.updateEvent.execute(campaignId, eventId, { ...dto, eventDate: new Date(dto.eventDate) }, actor.id);
  }

  @Patch(":eventId/status")
  changeStatus(
    @Param("campaignId") campaignId: string,
    @Param("eventId") eventId: string,
    @Body() dto: ChangeEventStatusDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.changeEventStatus.execute(campaignId, eventId, dto.status, actor.id);
  }

  @Delete(":eventId")
  delete(@Param("campaignId") campaignId: string, @Param("eventId") eventId: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.deleteEvent.execute(campaignId, eventId, actor.id);
  }
}
```

- [ ] **Step 2: Registrar `EventsController` y los casos de uso de eventos en `campaigns.module.ts`**

`apps/api/src/modules/campaigns/campaigns.module.ts` — reemplazar el contenido completo:
```ts
import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module";
import { AuthModule } from "../auth/auth.module";
import { CAMPAIGN_REPOSITORY } from "./domain/campaign.repository";
import { EVENT_REPOSITORY } from "./domain/event.repository";
import { PrismaCampaignRepository } from "./infrastructure/prisma-campaign.repository";
import { PrismaEventRepository } from "./infrastructure/prisma-event.repository";
import { LocalImageStorageService } from "./infrastructure/local-image-storage.service";
import { CreateCampaignUseCase } from "./application/create-campaign.use-case";
import { UpdateCampaignUseCase } from "./application/update-campaign.use-case";
import { ChangeCampaignStatusUseCase } from "./application/change-campaign-status.use-case";
import { ListCampaignsUseCase } from "./application/list-campaigns.use-case";
import { GetCampaignUseCase } from "./application/get-campaign.use-case";
import { DeleteCampaignUseCase } from "./application/delete-campaign.use-case";
import { UploadCampaignImageUseCase } from "./application/upload-campaign-image.use-case";
import { CreateEventUseCase } from "./application/create-event.use-case";
import { UpdateEventUseCase } from "./application/update-event.use-case";
import { ChangeEventStatusUseCase } from "./application/change-event-status.use-case";
import { ListEventsByCampaignUseCase } from "./application/list-events-by-campaign.use-case";
import { GetEventUseCase } from "./application/get-event.use-case";
import { DeleteEventUseCase } from "./application/delete-event.use-case";
import { CampaignsController } from "./presentation/campaigns.controller";
import { EventsController } from "./presentation/events.controller";

@Module({
  imports: [AuditModule, AuthModule],
  controllers: [CampaignsController, EventsController],
  providers: [
    { provide: CAMPAIGN_REPOSITORY, useClass: PrismaCampaignRepository },
    { provide: EVENT_REPOSITORY, useClass: PrismaEventRepository },
    LocalImageStorageService,
    CreateCampaignUseCase,
    UpdateCampaignUseCase,
    ChangeCampaignStatusUseCase,
    ListCampaignsUseCase,
    GetCampaignUseCase,
    DeleteCampaignUseCase,
    UploadCampaignImageUseCase,
    CreateEventUseCase,
    UpdateEventUseCase,
    ChangeEventStatusUseCase,
    ListEventsByCampaignUseCase,
    GetEventUseCase,
    DeleteEventUseCase,
  ],
  exports: [CAMPAIGN_REPOSITORY, EVENT_REPOSITORY],
})
export class CampaignsModule {}
```

- [ ] **Step 3: Verificar que compila**

Run: `pnpm --filter api build`
Expected: sin errores.

- [ ] **Step 4: Commit**

```bash
git add apps/api/src/modules/campaigns/presentation/events.controller.ts apps/api/src/modules/campaigns/campaigns.module.ts
git commit -m "feat: add EventsController nested under campaigns"
```

---

### Task 18: E2E backend — Campañas (CRUD, transiciones, cascada al eliminar, subida de imagen real)

**Files:**
- Create: `apps/api/src/modules/campaigns/presentation/campaigns.controller.e2e-spec.ts`

**Interfaces:**
- Consumes: `AppModule` completo, `AccessTokenService` (Módulo 1), el fixture `apps/api/src/modules/campaigns/infrastructure/__fixtures__/sample.png` (Task 8).
- Produces: nada (hoja del árbol — es la verificación e2e final de campañas).

- [ ] **Step 1: Escribir el test e2e**

`apps/api/src/modules/campaigns/presentation/campaigns.controller.e2e-spec.ts`:
```ts
import { readFileSync } from "fs";
import { join } from "path";
import { Test } from "@nestjs/testing";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import request from "supertest";
import { Role } from "@verixc/shared";
import { AppModule } from "../../../app.module";
import { AccessTokenService } from "../../auth/infrastructure/access-token.service";
import { PrismaService } from "../../../core/prisma/prisma.service";

const SAMPLE_IMAGE = join(__dirname, "../infrastructure/__fixtures__/sample.png");

describe("CampaignsController (e2e)", () => {
  let app: INestApplication;
  let accessTokenService: AccessTokenService;
  let prisma: PrismaService;
  let superAdminToken: string;
  let operatorToken: string;
  const createdCampaignIds: string[] = [];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    accessTokenService = moduleRef.get(AccessTokenService);
    prisma = moduleRef.get(PrismaService);
    superAdminToken = accessTokenService.sign({ sub: "super-admin-1", role: Role.SUPER_ADMIN });
    operatorToken = accessTokenService.sign({ sub: "operator-1", role: Role.OPERATOR });
  });

  afterAll(async () => {
    await prisma.campaign.deleteMany({ where: { id: { in: createdCampaignIds } } });
    await app.close();
  });

  async function createCampaign() {
    const res = await request(app.getHttpServer())
      .post("/campaigns")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ name: `Campaña e2e ${Date.now()}`, description: "desc", currency: "USDT_BEP20", rules: "reglas" });
    createdCampaignIds.push(res.body.id);
    return res.body as { id: string };
  }

  it("rechaza sin token (401)", async () => {
    const res = await request(app.getHttpServer()).get("/campaigns");
    expect(res.status).toBe(401);
  });

  it("rechaza a un Operador (403)", async () => {
    const res = await request(app.getHttpServer()).get("/campaigns").set("Authorization", `Bearer ${operatorToken}`);
    expect(res.status).toBe(403);
  });

  it("crea, lista con conteo de eventos, obtiene, y actualiza una campaña", async () => {
    const created = await createCampaign();
    expect(created.id).toBeDefined();

    const listRes = await request(app.getHttpServer()).get("/campaigns").set("Authorization", `Bearer ${superAdminToken}`);
    expect(listRes.status).toBe(200);
    const summary = listRes.body.find((c: { id: string }) => c.id === created.id);
    expect(summary.eventCount).toBe(0);

    const getRes = await request(app.getHttpServer())
      .get(`/campaigns/${created.id}`)
      .set("Authorization", `Bearer ${superAdminToken}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.status).toBe("BORRADOR");

    const updateRes = await request(app.getHttpServer())
      .patch(`/campaigns/${created.id}`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ name: "Nombre actualizado", description: "desc", currency: "USDT_BEP20", rules: "reglas" });
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.name).toBe("Nombre actualizado");
  });

  it("cambia el estado BORRADOR -> ACTIVA y rechaza BORRADOR -> FINALIZADA (409)", async () => {
    const campaign = await createCampaign();

    const activateRes = await request(app.getHttpServer())
      .patch(`/campaigns/${campaign.id}/status`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ status: "ACTIVA" });
    expect(activateRes.status).toBe(200);
    expect(activateRes.body.status).toBe("ACTIVA");

    const secondCampaign = await createCampaign();
    const invalidRes = await request(app.getHttpServer())
      .patch(`/campaigns/${secondCampaign.id}/status`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ status: "FINALIZADA" });
    expect(invalidRes.status).toBe(409);
  });

  it("elimina una campaña BORRADOR y en cascada elimina sus eventos BORRADOR", async () => {
    const campaign = await createCampaign();
    const event = await prisma.event.create({
      data: {
        campaignId: campaign.id,
        name: "Evento para cascada",
        prizeDescription: "100 USDT",
        eventDate: new Date("2026-12-01"),
        selectionMethod: "BLOCKCHAIN",
        digitCount: 3,
        maxBuyersPerNumber: 5,
      },
    });

    const deleteRes = await request(app.getHttpServer())
      .delete(`/campaigns/${campaign.id}`)
      .set("Authorization", `Bearer ${superAdminToken}`);
    expect(deleteRes.status).toBe(200);

    expect(await prisma.campaign.findUnique({ where: { id: campaign.id } })).toBeNull();
    expect(await prisma.event.findUnique({ where: { id: event.id } })).toBeNull();
    createdCampaignIds.splice(createdCampaignIds.indexOf(campaign.id), 1);
  });

  it("rechaza eliminar una campaña que no está en BORRADOR (409)", async () => {
    const campaign = await createCampaign();
    await request(app.getHttpServer())
      .patch(`/campaigns/${campaign.id}/status`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ status: "ACTIVA" });

    const deleteRes = await request(app.getHttpServer())
      .delete(`/campaigns/${campaign.id}`)
      .set("Authorization", `Bearer ${superAdminToken}`);
    expect(deleteRes.status).toBe(409);
  });

  it("sube una imagen real, la campaña queda con imageUrl, y la ruta estática la sirve", async () => {
    const campaign = await createCampaign();

    const uploadRes = await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/image`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .attach("file", SAMPLE_IMAGE);
    expect(uploadRes.status).toBe(201);
    expect(uploadRes.body.imageUrl).toMatch(/^\/uploads\/campaigns\/.+\.webp$/);

    const staticRes = await request(app.getHttpServer()).get(uploadRes.body.imageUrl);
    expect(staticRes.status).toBe(200);
  });

  it("rechaza un archivo no-imagen con mimetype falsificado (422), pese al header", async () => {
    const campaign = await createCampaign();

    const uploadRes = await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/image`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .attach("file", Buffer.from("esto no es una imagen"), { filename: "fake.png", contentType: "image/png" });

    expect(uploadRes.status).toBe(422);
  });

  it("rechaza una imagen que supera 2MB (413)", async () => {
    const campaign = await createCampaign();
    const oversized = Buffer.alloc(2 * 1024 * 1024 + 1, 1);

    const uploadRes = await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/image`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .attach("file", oversized, { filename: "big.png", contentType: "image/png" });

    expect(uploadRes.status).toBe(413);
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que pasa**

Run:
```bash
docker compose --env-file .env -f docker/docker-compose.dev.yml up -d postgres
pnpm --filter api test:e2e campaigns.controller
```
Expected: PASS — 9 tests verdes.

- [ ] **Step 3: Ejecutar toda la suite del backend una vez más — ningún test debe romperse**

Run: `pnpm --filter api test && pnpm --filter api test:e2e`
Expected: PASS en ambas, sin regresiones sobre lo ya existente de Módulo 1.

- [ ] **Step 4: Commit**

```bash
git add apps/api/src/modules/campaigns/presentation/campaigns.controller.e2e-spec.ts
git commit -m "test: add e2e coverage for CampaignsController"
```

---

### Task 19: E2E backend — Eventos (CRUD, transiciones, regla de dependencia con la campaña padre)

**Files:**
- Create: `apps/api/src/modules/campaigns/presentation/events.controller.e2e-spec.ts`

**Interfaces:**
- Consumes: `AppModule` completo, `AccessTokenService`, `PrismaService`.
- Produces: nada (hoja del árbol).

- [ ] **Step 1: Escribir el test e2e**

`apps/api/src/modules/campaigns/presentation/events.controller.e2e-spec.ts`:
```ts
import { Test } from "@nestjs/testing";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import request from "supertest";
import { Role } from "@verixc/shared";
import { AppModule } from "../../../app.module";
import { AccessTokenService } from "../../auth/infrastructure/access-token.service";
import { PrismaService } from "../../../core/prisma/prisma.service";

describe("EventsController (e2e)", () => {
  let app: INestApplication;
  let accessTokenService: AccessTokenService;
  let prisma: PrismaService;
  let superAdminToken: string;
  let operatorToken: string;
  const createdCampaignIds: string[] = [];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    accessTokenService = moduleRef.get(AccessTokenService);
    prisma = moduleRef.get(PrismaService);
    superAdminToken = accessTokenService.sign({ sub: "super-admin-1", role: Role.SUPER_ADMIN });
    operatorToken = accessTokenService.sign({ sub: "operator-1", role: Role.OPERATOR });
  });

  afterAll(async () => {
    await prisma.campaign.deleteMany({ where: { id: { in: createdCampaignIds } } });
    await app.close();
  });

  async function createCampaign() {
    const campaign = await prisma.campaign.create({
      data: { name: `Campaña eventos e2e ${Date.now()}`, description: "desc", currency: "USDT_BEP20", rules: "reglas" },
    });
    createdCampaignIds.push(campaign.id);
    return campaign;
  }

  const validEventBody = {
    name: "Evento 1",
    prizeDescription: "100 USDT",
    eventDate: "2026-12-01T20:00:00.000Z",
    selectionMethod: "BLOCKCHAIN",
    digitCount: 3,
    maxBuyersPerNumber: 5,
  };

  it("rechaza sin token (401) y a un Operador (403)", async () => {
    const campaign = await createCampaign();
    const noToken = await request(app.getHttpServer()).get(`/campaigns/${campaign.id}/events`);
    expect(noToken.status).toBe(401);

    const asOperator = await request(app.getHttpServer())
      .get(`/campaigns/${campaign.id}/events`)
      .set("Authorization", `Bearer ${operatorToken}`);
    expect(asOperator.status).toBe(403);
  });

  it("crea, lista, obtiene, y actualiza un evento dentro de una campaña", async () => {
    const campaign = await createCampaign();

    const createRes = await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/events`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send(validEventBody);
    expect(createRes.status).toBe(201);
    expect(createRes.body.status).toBe("BORRADOR");
    const eventId = createRes.body.id;

    const listRes = await request(app.getHttpServer())
      .get(`/campaigns/${campaign.id}/events`)
      .set("Authorization", `Bearer ${superAdminToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.some((e: { id: string }) => e.id === eventId)).toBe(true);

    const updateRes = await request(app.getHttpServer())
      .patch(`/campaigns/${campaign.id}/events/${eventId}`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ ...validEventBody, name: "Evento actualizado" });
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.name).toBe("Evento actualizado");
  });

  it("rechaza digitCount inválido (400)", async () => {
    const campaign = await createCampaign();
    const res = await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/events`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ ...validEventBody, digitCount: 5 });
    expect(res.status).toBe(400);
  });

  it("rechaza activar un evento si la campaña padre no está ACTIVA (409)", async () => {
    const campaign = await createCampaign();
    const createRes = await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/events`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send(validEventBody);
    const eventId = createRes.body.id;

    const activateRes = await request(app.getHttpServer())
      .patch(`/campaigns/${campaign.id}/events/${eventId}/status`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ status: "ACTIVA" });
    expect(activateRes.status).toBe(409);
  });

  it("permite activar un evento cuando la campaña padre ya está ACTIVA", async () => {
    const campaign = await createCampaign();
    await request(app.getHttpServer())
      .patch(`/campaigns/${campaign.id}/status`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ status: "ACTIVA" });

    const createRes = await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/events`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send(validEventBody);
    const eventId = createRes.body.id;

    const activateRes = await request(app.getHttpServer())
      .patch(`/campaigns/${campaign.id}/events/${eventId}/status`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ status: "ACTIVA" });
    expect(activateRes.status).toBe(200);
    expect(activateRes.body.status).toBe("ACTIVA");
  });

  it("elimina un evento BORRADOR (200) y rechaza eliminar uno ACTIVA (409)", async () => {
    const campaign = await createCampaign();
    const createRes = await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/events`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send(validEventBody);
    const eventId = createRes.body.id;

    const deleteRes = await request(app.getHttpServer())
      .delete(`/campaigns/${campaign.id}/events/${eventId}`)
      .set("Authorization", `Bearer ${superAdminToken}`);
    expect(deleteRes.status).toBe(200);

    await request(app.getHttpServer())
      .patch(`/campaigns/${campaign.id}/status`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ status: "ACTIVA" });
    const secondEventRes = await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/events`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send(validEventBody);
    await request(app.getHttpServer())
      .patch(`/campaigns/${campaign.id}/events/${secondEventRes.body.id}/status`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ status: "ACTIVA" });

    const rejectedDeleteRes = await request(app.getHttpServer())
      .delete(`/campaigns/${campaign.id}/events/${secondEventRes.body.id}`)
      .set("Authorization", `Bearer ${superAdminToken}`);
    expect(rejectedDeleteRes.status).toBe(409);
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test:e2e events.controller`
Expected: PASS — 6 tests verdes.

- [ ] **Step 3: Ejecutar toda la suite del backend una vez más**

Run: `pnpm --filter api test && pnpm --filter api test:e2e`
Expected: PASS en ambas, sin regresiones.

- [ ] **Step 4: Commit**

```bash
git add apps/api/src/modules/campaigns/presentation/events.controller.e2e-spec.ts
git commit -m "test: add e2e coverage for EventsController and the Campaign->Event status dependency rule"
```

---

## Fase 5 — Infraestructura: persistencia de imágenes

### Task 20: Volumen Docker para `apps/api/uploads` en producción + `.gitignore`

**Files:**
- Modify: `docker/docker-compose.prod.yml`
- Modify: `.gitignore`

**Interfaces:**
- Consumes: nada.
- Produces: nada (tarea de infraestructura, hoja del árbol).

Nota de implementación (decisión interna, reversible, documentada aquí): `docker-compose.dev.yml` ya bind-monta el repo completo (`- ..:/workspace`) en el contenedor `api` de desarrollo, así que `apps/api/uploads/` ya persiste ahí automáticamente como parte del repo del host — no necesita un volumen nombrado aparte. Agregar uno redundante ahí mancharía el mismo subdirectorio con almacenamiento gestionado por Docker en vez del bind mount real del host, ocultando los archivos subidos por ese contenedor del propio checkout local. Solo producción (que usa una imagen construida, sin bind mount) necesita el volumen nombrado.

- [ ] **Step 1: Agregar el volumen a `docker-compose.prod.yml`**

`docker/docker-compose.prod.yml` — en el servicio `api`, agregar `volumes:`, y declarar el volumen nombrado al final del archivo:

```yaml
  api:
    build:
      context: ..
      dockerfile: apps/api/Dockerfile
    restart: unless-stopped
    env_file:
      - ../.env
    environment:
      DATABASE_URL: postgresql://${POSTGRES_USER}:${POSTGRES_PASSWORD}@postgres:5432/${POSTGRES_DB}?schema=public
    volumes:
      - verixc_uploads_prod:/workspace/apps/api/uploads
    depends_on:
      postgres:
        condition: service_healthy
```

Y al final del archivo, junto a `verixc_postgres_prod`:
```yaml
volumes:
  verixc_postgres_prod:
  verixc_uploads_prod:
```

- [ ] **Step 2: Ignorar los archivos subidos en desarrollo**

`.gitignore` — agregar:
```gitignore
apps/api/uploads/
```

- [ ] **Step 3: Verificar que el volumen persiste entre recreaciones del contenedor**

Run:
```bash
cp .env.example .env
docker compose --env-file .env -f docker/docker-compose.prod.yml build --no-cache
docker compose --env-file .env -f docker/docker-compose.prod.yml up -d
docker compose --env-file .env -f docker/docker-compose.prod.yml exec api sh -c "mkdir -p uploads/campaigns/test && echo probe > uploads/campaigns/test/probe.txt"
docker compose --env-file .env -f docker/docker-compose.prod.yml stop api
docker compose --env-file .env -f docker/docker-compose.prod.yml rm -f api
docker compose --env-file .env -f docker/docker-compose.prod.yml up -d api
docker compose --env-file .env -f docker/docker-compose.prod.yml exec api cat uploads/campaigns/test/probe.txt
docker compose --env-file .env -f docker/docker-compose.prod.yml exec api rm -rf uploads/campaigns/test
docker compose --env-file .env -f docker/docker-compose.prod.yml down
```
Expected: el último `cat` imprime `probe` — confirma que el archivo sobrevivió a que el contenedor `api` se recreara desde cero.

- [ ] **Step 4: Commit**

```bash
git add docker/docker-compose.prod.yml .gitignore
git commit -m "feat: persist uploaded campaign images across container rebuilds in production"
```

---

## Fase 6 — Frontend: infraestructura compartida

### Task 21: `apiFetch` con soporte para `FormData` + `copy.ts` de campañas/eventos

**Files:**
- Modify: `apps/web/src/shared/api/http-client.ts`
- Modify: `apps/web/src/shared/api/http-client.test.ts`
- Modify: `apps/web/src/shared/copy.ts`
- Modify: `apps/web/src/shared/copy.test.ts`

**Interfaces:**
- Consumes: nada nuevo.
- Produces: `apiFetch` acepta `body: FormData` sin forzar `Content-Type: application/json` (deja que el navegador fije el `boundary` del multipart automáticamente) — consumido por `CampaignFormScreen` (Task 23, subida de imagen). `copy.campaigns.*`/`copy.events.*` — consumidos por las Tasks 22-26.

- [ ] **Step 1: Escribir el test que falla para `apiFetch`**

Añadir a `apps/web/src/shared/api/http-client.test.ts` (no reemplazar los tests existentes, agregar dentro del mismo `describe("apiFetch", ...)`):
```ts
  it("no fuerza Content-Type: application/json cuando el body es FormData", async () => {
    setAccessToken("token-123");
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ imageUrl: "/uploads/campaigns/1/x.webp" }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const formData = new FormData();
    formData.append("file", new Blob(["fake"]), "fake.png");
    await apiFetch("/campaigns/1/image", { method: "POST", body: formData });

    const [, options] = fetchMock.mock.calls[0];
    expect(options.headers.has("Content-Type")).toBe(false);
    expect(options.headers.get("Authorization")).toBe("Bearer token-123");
    expect(options.body).toBe(formData);
  });
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter web test http-client`
Expected: FAIL — `options.headers.has("Content-Type")` es `true` (el código actual siempre lo fija).

- [ ] **Step 3: Modificar `apiFetch`**

`apps/web/src/shared/api/http-client.ts` — reemplazar la función completa:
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
  const isFormData = options.body instanceof FormData;
  if (!isFormData) headers.set("Content-Type", "application/json");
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

- [ ] **Step 4: Ejecutar y verificar que pasa**

Run: `pnpm --filter web test http-client`
Expected: PASS — 3 tests verdes (2 existentes + el nuevo).

- [ ] **Step 5: Extender `copy.ts`**

`apps/web/src/shared/copy.ts` — agregar, dentro del objeto `copy` (antes del cierre `} as const;`), las secciones `campaigns` y `events`:
```ts
  campaigns: {
    listTitle: "Campañas",
    createButton: "Crear campaña",
    createTitle: "Crear campaña",
    editTitle: "Editar campaña",
    nameLabel: "Nombre",
    descriptionLabel: "Descripción",
    currencyLabel: "Moneda",
    rulesLabel: "Reglas",
    imageLabel: "Imagen",
    save: "Guardar",
    saving: "Guardando…",
    retryImageUpload: "Reintentar subida de imagen",
    savedImageFailed: "La campaña se guardó correctamente, pero no se pudo subir la imagen.",
    deleteButton: "Eliminar",
    deleteConfirm: "¿Eliminar esta campaña? Esta acción no se puede deshacer.",
    activate: "Activar",
    finalize: "Finalizar",
    cancel: "Cancelar",
    createEventButton: "Crear evento",
    eventCountLabel: (count: number) => `${count} evento${count === 1 ? "" : "s"}`,
  },
  events: {
    listTitle: "Eventos",
    createTitle: "Crear evento",
    editTitle: "Editar evento",
    nameLabel: "Nombre",
    prizeDescriptionLabel: "Premio",
    eventDateLabel: "Fecha y hora",
    selectionMethodLabel: "Método de selección",
    digitCountLabel: "Cantidad de dígitos",
    maxBuyersPerNumberLabel: "Máximo de compradores por número",
    maxBuyersCustomOption: "Personalizado",
    save: "Guardar",
    saving: "Guardando…",
    deleteButton: "Eliminar",
    deleteConfirm: "¿Eliminar este evento? Esta acción no se puede deshacer.",
    activate: "Activar",
    finalize: "Finalizar",
    cancel: "Cancelar",
  },
```

- [ ] **Step 6: Agregar el link de navegación al objeto `shell` ya existente**

`apps/web/src/shared/copy.ts` — el objeto `shell` ya existe desde Módulo 1 (`usersLink`, `logout`); agregarle `campaignsLink` sin tocar sus otras claves:
```ts
  shell: {
    usersLink: "Usuarios",
    campaignsLink: "Campañas",
    logout: "Cerrar sesión",
  },
```

- [ ] **Step 7: Escribir el test que falla para `copy.ts`**

Añadir a `apps/web/src/shared/copy.test.ts`, dentro del `describe("copy", ...)`:
```ts
  it("expone los textos de campañas y eventos", () => {
    expect(copy.campaigns.listTitle).toBe("Campañas");
    expect(copy.campaigns.savedImageFailed).toBe(
      "La campaña se guardó correctamente, pero no se pudo subir la imagen.",
    );
    expect(copy.campaigns.eventCountLabel(1)).toBe("1 evento");
    expect(copy.campaigns.eventCountLabel(3)).toBe("3 eventos");
    expect(copy.events.listTitle).toBe("Eventos");
  });

  it("expone el link de navegación a Campañas en shell", () => {
    expect(copy.shell.campaignsLink).toBe("Campañas");
  });
```

- [ ] **Step 8: Ejecutar y verificar que todo pasa**

Run: `pnpm --filter web test`
Expected: PASS — toda la suite en verde, incluyendo el test nuevo de `copy.ts`.

- [ ] **Step 9: Commit**

```bash
git add apps/web/src/shared/api/http-client.ts apps/web/src/shared/api/http-client.test.ts apps/web/src/shared/copy.ts apps/web/src/shared/copy.test.ts
git commit -m "feat: support FormData uploads in apiFetch, add campaigns/events copy"
```

---

## Fase 7 — Frontend: pantallas de Campaign

### Task 22: `CampaignsListScreen`

**Files:**
- Create: `apps/web/src/features/campaigns/CampaignsListScreen.tsx`
- Create: `apps/web/src/features/campaigns/CampaignsListScreen.test.tsx`

**Interfaces:**
- Consumes: `apiFetch` (Task 21), `copy.campaigns.*` (Task 21), `AppShell` (Módulo 1).
- Produces: componente `CampaignsListScreen` — montado en la ruta `/campaigns` (Task 26).

- [ ] **Step 1: Escribir el test que falla**

`apps/web/src/features/campaigns/CampaignsListScreen.test.tsx`:
```tsx
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../shared/api/http-client", async () => {
  const actual = await vi.importActual<typeof import("../../shared/api/http-client")>("../../shared/api/http-client");
  return { ...actual, apiFetch: vi.fn() };
});

import { apiFetch } from "../../shared/api/http-client";
import { CampaignsListScreen } from "./CampaignsListScreen";

function renderScreen() {
  const queryClient = new QueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <CampaignsListScreen />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("CampaignsListScreen", () => {
  it("lista las campañas con su estado y cantidad de eventos", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: "c1", name: "Festival Cripto", status: "BORRADOR", currency: "USDT_BEP20", eventCount: 2 },
    ]);
    renderScreen();

    await waitFor(() => expect(screen.getByText("Festival Cripto")).toBeInTheDocument());
    expect(screen.getByText("2 eventos")).toBeInTheDocument();
  });

  it("muestra el botón Eliminar solo en campañas BORRADOR, y lo omite en otras", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: "c1", name: "Borrador", status: "BORRADOR", currency: "USDT_BEP20", eventCount: 0 },
      { id: "c2", name: "Activa", status: "ACTIVA", currency: "USDT_BEP20", eventCount: 0 },
    ]);
    renderScreen();

    await waitFor(() => expect(screen.getByText("Borrador")).toBeInTheDocument());
    const deleteButtons = screen.getAllByRole("button", { name: /eliminar/i });
    expect(deleteButtons).toHaveLength(1);
  });

  it("elimina una campaña BORRADOR tras confirmar", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    (apiFetch as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce([{ id: "c1", name: "Borrador", status: "BORRADOR", currency: "USDT_BEP20", eventCount: 0 }])
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce([]);
    renderScreen();
    const user = userEvent.setup();

    await waitFor(() => expect(screen.getByText("Borrador")).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: /eliminar/i }));

    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith("/campaigns/c1", { method: "DELETE" }),
    );
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter web test CampaignsListScreen`
Expected: FAIL — `Cannot find module './CampaignsListScreen'`

- [ ] **Step 3: Implementar**

`apps/web/src/features/campaigns/CampaignsListScreen.tsx`:
```tsx
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { apiFetch } from "../../shared/api/http-client";
import { copy } from "../../shared/copy";
import { AppShell } from "../../shared/components/AppShell";

interface CampaignSummary {
  id: string;
  name: string;
  status: "BORRADOR" | "ACTIVA" | "FINALIZADA" | "CANCELADA";
  currency: "USDT_BEP20" | "USDC_BEP20";
  eventCount: number;
}

export function CampaignsListScreen() {
  const queryClient = useQueryClient();

  const campaignsQuery = useQuery({
    queryKey: ["campaigns"],
    queryFn: () => apiFetch<CampaignSummary[]>("/campaigns"),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/campaigns/${id}`, { method: "DELETE" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["campaigns"] }),
  });

  function handleDelete(id: string) {
    if (window.confirm(copy.campaigns.deleteConfirm)) {
      deleteMutation.mutate(id);
    }
  }

  return (
    <AppShell>
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-xl font-bold text-text-primary">{copy.campaigns.listTitle}</h1>
        <Link to="/campaigns/new" className="rounded bg-brand-gradient px-4 py-2 font-semibold text-white">
          {copy.campaigns.createButton}
        </Link>
      </div>

      <ul className="space-y-2">
        {campaignsQuery.data?.map((campaign) => (
          <li key={campaign.id} className="flex items-center justify-between rounded bg-surface-secondary p-3">
            <Link to={`/campaigns/${campaign.id}`} className="text-text-primary hover:text-brand-primary">
              {campaign.name}
              <span className="ml-2 text-xs text-text-secondary">
                {campaign.status} · {campaign.currency} · {copy.campaigns.eventCountLabel(campaign.eventCount)}
              </span>
            </Link>
            {campaign.status === "BORRADOR" && (
              <button onClick={() => handleDelete(campaign.id)} className="text-sm text-danger">
                {copy.campaigns.deleteButton}
              </button>
            )}
          </li>
        ))}
      </ul>
    </AppShell>
  );
}
```

- [ ] **Step 4: Ejecutar y verificar que pasa**

Run: `pnpm --filter web test CampaignsListScreen`
Expected: PASS — 3 tests verdes.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/features/campaigns/CampaignsListScreen.tsx apps/web/src/features/campaigns/CampaignsListScreen.test.tsx
git commit -m "feat: add CampaignsListScreen"
```

---

### Task 23: `CampaignFormScreen` (crear/editar + subida de imagen con manejo de fallo aislado)

**Files:**
- Create: `apps/web/src/features/campaigns/CampaignFormScreen.tsx`
- Create: `apps/web/src/features/campaigns/CampaignFormScreen.test.tsx`

**Interfaces:**
- Consumes: `apiFetch` (Task 21, con soporte `FormData`), `copy.campaigns.*`, `AppShell`.
- Produces: componente `CampaignFormScreen` — montado en `/campaigns/new` y `/campaigns/:id/edit` (Task 26).

- [ ] **Step 1: Escribir el test que falla**

`apps/web/src/features/campaigns/CampaignFormScreen.test.tsx`:
```tsx
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../shared/api/http-client", async () => {
  const actual = await vi.importActual<typeof import("../../shared/api/http-client")>("../../shared/api/http-client");
  return { ...actual, apiFetch: vi.fn() };
});

import { apiFetch } from "../../shared/api/http-client";
import { CampaignFormScreen } from "./CampaignFormScreen";

function renderScreen(initialPath = "/campaigns/new") {
  const queryClient = new QueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialPath]}>
        <Routes>
          <Route path="/campaigns/new" element={<CampaignFormScreen />} />
          <Route path="/campaigns/:id/edit" element={<CampaignFormScreen />} />
          <Route path="/campaigns/:id" element={<div>detalle de campaña</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("CampaignFormScreen", () => {
  it("crea la campaña sin imagen y navega al detalle", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "c1", name: "Festival Cripto" });
    renderScreen();
    const user = userEvent.setup();

    await user.type(screen.getByLabelText(/nombre/i), "Festival Cripto");
    await user.type(screen.getByLabelText(/descripción/i), "desc");
    await user.type(screen.getByLabelText(/reglas/i), "reglas");
    await user.click(screen.getByRole("button", { name: /guardar/i }));

    await waitFor(() => expect(screen.getByText("detalle de campaña")).toBeInTheDocument());
    expect(apiFetch).toHaveBeenCalledWith(
      "/campaigns",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ name: "Festival Cripto", description: "desc", currency: "USDT_BEP20", rules: "reglas" }),
      }),
    );
  });

  it("si la campaña se crea pero la subida de imagen falla, muestra el aviso y permite reintentar solo la imagen", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({ id: "c1", name: "Festival Cripto" })
      .mockRejectedValueOnce(new Error("fallo de red"))
      .mockResolvedValueOnce({ imageUrl: "/uploads/campaigns/c1/x.webp" });
    renderScreen();
    const user = userEvent.setup();

    await user.type(screen.getByLabelText(/nombre/i), "Festival Cripto");
    await user.type(screen.getByLabelText(/descripción/i), "desc");
    await user.type(screen.getByLabelText(/reglas/i), "reglas");
    const file = new File(["fake"], "imagen.png", { type: "image/png" });
    await user.upload(screen.getByLabelText(/imagen/i), file);
    await user.click(screen.getByRole("button", { name: /guardar/i }));

    await waitFor(() =>
      expect(screen.getByText("La campaña se guardó correctamente, pero no se pudo subir la imagen.")).toBeInTheDocument(),
    );
    expect(screen.queryByText("detalle de campaña")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /reintentar subida/i }));
    await waitFor(() => expect(screen.getByText("detalle de campaña")).toBeInTheDocument());
    expect(apiFetch).toHaveBeenCalledTimes(3);
    expect(apiFetch).not.toHaveBeenCalledWith("/campaigns", expect.anything());
  });

  it("en modo edición, precarga los campos de la campaña existente y guarda con PATCH", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({
        id: "c1", name: "Festival Cripto", description: "desc original", imageUrl: null,
        status: "BORRADOR", currency: "USDT_BEP20", rules: "reglas originales",
      })
      .mockResolvedValueOnce({ id: "c1", name: "Festival Cripto Actualizado" });
    renderScreen("/campaigns/c1/edit");
    const user = userEvent.setup();

    await waitFor(() => expect(screen.getByLabelText(/nombre/i)).toHaveValue("Festival Cripto"));
    expect(screen.getByLabelText(/descripción/i)).toHaveValue("desc original");

    await user.clear(screen.getByLabelText(/nombre/i));
    await user.type(screen.getByLabelText(/nombre/i), "Festival Cripto Actualizado");
    await user.click(screen.getByRole("button", { name: /guardar/i }));

    await waitFor(() => expect(screen.getByText("detalle de campaña")).toBeInTheDocument());
    expect(apiFetch).toHaveBeenCalledWith(
      "/campaigns/c1",
      expect.objectContaining({ method: "PATCH" }),
    );
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter web test CampaignFormScreen`
Expected: FAIL — `Cannot find module './CampaignFormScreen'`

- [ ] **Step 3: Implementar**

`apps/web/src/features/campaigns/CampaignFormScreen.tsx`:
```tsx
import { FormEvent, useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate, useParams } from "react-router-dom";
import { apiFetch } from "../../shared/api/http-client";
import { copy } from "../../shared/copy";
import { AppShell } from "../../shared/components/AppShell";

interface Campaign {
  id: string;
  name: string;
  description: string;
  imageUrl: string | null;
  status: string;
  currency: "USDT_BEP20" | "USDC_BEP20";
  rules: string;
}

type Currency = "USDT_BEP20" | "USDC_BEP20";

export function CampaignFormScreen() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const isEditing = Boolean(id);

  const campaignQuery = useQuery({
    queryKey: ["campaigns", id],
    queryFn: () => apiFetch<Campaign>(`/campaigns/${id}`),
    enabled: isEditing,
  });

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [currency, setCurrency] = useState<Currency>("USDT_BEP20");
  const [rules, setRules] = useState("");
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [savedCampaignId, setSavedCampaignId] = useState<string | null>(null);

  useEffect(() => {
    if (campaignQuery.data) {
      setName(campaignQuery.data.name);
      setDescription(campaignQuery.data.description);
      setCurrency(campaignQuery.data.currency);
      setRules(campaignQuery.data.rules);
    }
  }, [campaignQuery.data]);

  const saveMutation = useMutation({
    mutationFn: () =>
      isEditing
        ? apiFetch<Campaign>(`/campaigns/${id}`, {
            method: "PATCH",
            body: JSON.stringify({ name, description, currency, rules }),
          })
        : apiFetch<Campaign>("/campaigns", {
            method: "POST",
            body: JSON.stringify({ name, description, currency, rules }),
          }),
  });

  const uploadImageMutation = useMutation({
    mutationFn: (campaignId: string) => {
      const formData = new FormData();
      formData.append("file", imageFile as File);
      return apiFetch<{ imageUrl: string }>(`/campaigns/${campaignId}/image`, { method: "POST", body: formData });
    },
    onSuccess: (_data, campaignId) => navigate(`/campaigns/${campaignId}`),
  });

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (savedCampaignId) {
      uploadImageMutation.mutate(savedCampaignId);
      return;
    }
    const campaign = await saveMutation.mutateAsync();
    if (imageFile) {
      setSavedCampaignId(campaign.id);
      uploadImageMutation.mutate(campaign.id);
    } else {
      navigate(`/campaigns/${campaign.id}`);
    }
  }

  return (
    <AppShell>
      <h1 className="mb-6 text-xl font-bold text-text-primary">
        {isEditing ? copy.campaigns.editTitle : copy.campaigns.createTitle}
      </h1>

      {savedCampaignId && uploadImageMutation.isError && (
        <p className="mb-4 rounded bg-surface-secondary p-3 text-sm text-warning">
          {copy.campaigns.savedImageFailed}
        </p>
      )}

      <form onSubmit={handleSubmit} className="max-w-lg space-y-4">
        <div>
          <label className="mb-1 block text-sm text-text-secondary" htmlFor="name">
            {copy.campaigns.nameLabel}
          </label>
          <input
            id="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
            required
          />
        </div>
        <div>
          <label className="mb-1 block text-sm text-text-secondary" htmlFor="description">
            {copy.campaigns.descriptionLabel}
          </label>
          <textarea
            id="description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
            required
          />
        </div>
        <div>
          <label className="mb-1 block text-sm text-text-secondary" htmlFor="currency">
            {copy.campaigns.currencyLabel}
          </label>
          <select
            id="currency"
            value={currency}
            onChange={(e) => setCurrency(e.target.value as Currency)}
            className="w-full rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
          >
            <option value="USDT_BEP20">USDT (BEP20)</option>
            <option value="USDC_BEP20">USDC (BEP20)</option>
          </select>
        </div>
        <div>
          <label className="mb-1 block text-sm text-text-secondary" htmlFor="rules">
            {copy.campaigns.rulesLabel}
          </label>
          <textarea
            id="rules"
            value={rules}
            onChange={(e) => setRules(e.target.value)}
            className="w-full rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
            required
          />
        </div>
        <div>
          <label className="mb-1 block text-sm text-text-secondary" htmlFor="image">
            {copy.campaigns.imageLabel}
          </label>
          <input
            id="image"
            type="file"
            accept="image/*"
            onChange={(e) => setImageFile(e.target.files?.[0] ?? null)}
            className="w-full text-text-primary"
          />
        </div>
        <button
          type="submit"
          disabled={saveMutation.isPending || uploadImageMutation.isPending}
          className="w-full rounded bg-brand-gradient py-2 font-semibold text-white"
        >
          {savedCampaignId
            ? copy.campaigns.retryImageUpload
            : saveMutation.isPending
              ? copy.campaigns.saving
              : copy.campaigns.save}
        </button>
      </form>
    </AppShell>
  );
}
```

- [ ] **Step 4: Ejecutar y verificar que pasa**

Run: `pnpm --filter web test CampaignFormScreen`
Expected: PASS — 3 tests verdes.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/features/campaigns/CampaignFormScreen.tsx apps/web/src/features/campaigns/CampaignFormScreen.test.tsx
git commit -m "feat: add CampaignFormScreen with isolated image-upload-retry UX"
```

---

### Task 24: `CampaignDetailScreen`

**Files:**
- Create: `apps/web/src/features/campaigns/CampaignDetailScreen.tsx`
- Create: `apps/web/src/features/campaigns/CampaignDetailScreen.test.tsx`

**Interfaces:**
- Consumes: `apiFetch` (Task 21), `copy.campaigns.*`/`copy.events.*`, `AppShell`.
- Produces: componente `CampaignDetailScreen` — montado en `/campaigns/:id` (Task 26).

- [ ] **Step 1: Escribir el test que falla**

`apps/web/src/features/campaigns/CampaignDetailScreen.test.tsx`:
```tsx
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../shared/api/http-client", async () => {
  const actual = await vi.importActual<typeof import("../../shared/api/http-client")>("../../shared/api/http-client");
  return { ...actual, apiFetch: vi.fn() };
});

import { apiFetch } from "../../shared/api/http-client";
import { CampaignDetailScreen } from "./CampaignDetailScreen";

const campaign = {
  id: "c1", name: "Festival Cripto", description: "desc", imageUrl: null,
  status: "BORRADOR", currency: "USDT_BEP20", rules: "reglas",
};

function renderScreen() {
  const queryClient = new QueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/campaigns/c1"]}>
        <Routes>
          <Route path="/campaigns/:id" element={<CampaignDetailScreen />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("CampaignDetailScreen", () => {
  it("muestra los datos de la campaña y sus eventos", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce(campaign)
      .mockResolvedValueOnce([{ id: "e1", name: "Evento 1", status: "BORRADOR", eventDate: "2026-12-01T20:00:00.000Z" }]);
    renderScreen();

    await waitFor(() => expect(screen.getByText("Festival Cripto")).toBeInTheDocument());
    expect(screen.getByText("Evento 1")).toBeInTheDocument();
  });

  it("activa la campaña al hacer clic en Activar", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce(campaign)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce({ ...campaign, status: "ACTIVA" });
    renderScreen();
    const user = userEvent.setup();

    await waitFor(() => expect(screen.getByText("Festival Cripto")).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: /^activar$/i }));

    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith("/campaigns/c1/status", {
        method: "PATCH",
        body: JSON.stringify({ status: "ACTIVA" }),
      }),
    );
  });

  it("muestra el botón Eliminar solo en eventos BORRADOR", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce(campaign)
      .mockResolvedValueOnce([
        { id: "e1", name: "Evento borrador", status: "BORRADOR", eventDate: "2026-12-01T20:00:00.000Z" },
        { id: "e2", name: "Evento activo", status: "ACTIVA", eventDate: "2026-12-01T20:00:00.000Z" },
      ]);
    renderScreen();

    await waitFor(() => expect(screen.getByText("Evento borrador")).toBeInTheDocument());
    expect(screen.getAllByRole("button", { name: /eliminar/i })).toHaveLength(1);
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter web test CampaignDetailScreen`
Expected: FAIL — `Cannot find module './CampaignDetailScreen'`

- [ ] **Step 3: Implementar**

`apps/web/src/features/campaigns/CampaignDetailScreen.tsx`:
```tsx
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { apiFetch } from "../../shared/api/http-client";
import { copy } from "../../shared/copy";
import { AppShell } from "../../shared/components/AppShell";

type CampaignStatus = "BORRADOR" | "ACTIVA" | "FINALIZADA" | "CANCELADA";
type EventStatus = "BORRADOR" | "ACTIVA" | "FINALIZADA" | "CANCELADA";

interface Campaign {
  id: string;
  name: string;
  description: string;
  imageUrl: string | null;
  status: CampaignStatus;
  currency: "USDT_BEP20" | "USDC_BEP20";
  rules: string;
}

interface EventSummary {
  id: string;
  name: string;
  status: EventStatus;
  eventDate: string;
}

const NEXT_CAMPAIGN_STATUS: Record<CampaignStatus, { status: CampaignStatus; label: string }[]> = {
  BORRADOR: [
    { status: "ACTIVA", label: copy.campaigns.activate },
    { status: "CANCELADA", label: copy.campaigns.cancel },
  ],
  ACTIVA: [
    { status: "FINALIZADA", label: copy.campaigns.finalize },
    { status: "CANCELADA", label: copy.campaigns.cancel },
  ],
  FINALIZADA: [],
  CANCELADA: [],
};

const NEXT_EVENT_STATUS: Record<EventStatus, { status: EventStatus; label: string }[]> = {
  BORRADOR: [
    { status: "ACTIVA", label: copy.events.activate },
    { status: "CANCELADA", label: copy.events.cancel },
  ],
  ACTIVA: [
    { status: "FINALIZADA", label: copy.events.finalize },
    { status: "CANCELADA", label: copy.events.cancel },
  ],
  FINALIZADA: [],
  CANCELADA: [],
};

export function CampaignDetailScreen() {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();

  const campaignQuery = useQuery({
    queryKey: ["campaigns", id],
    queryFn: () => apiFetch<Campaign>(`/campaigns/${id}`),
  });

  const eventsQuery = useQuery({
    queryKey: ["campaigns", id, "events"],
    queryFn: () => apiFetch<EventSummary[]>(`/campaigns/${id}/events`),
  });

  const changeCampaignStatusMutation = useMutation({
    mutationFn: (status: CampaignStatus) =>
      apiFetch<Campaign>(`/campaigns/${id}/status`, { method: "PATCH", body: JSON.stringify({ status }) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["campaigns", id] }),
  });

  const changeEventStatusMutation = useMutation({
    mutationFn: ({ eventId, status }: { eventId: string; status: EventStatus }) =>
      apiFetch(`/campaigns/${id}/events/${eventId}/status`, { method: "PATCH", body: JSON.stringify({ status }) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["campaigns", id, "events"] }),
  });

  const deleteEventMutation = useMutation({
    mutationFn: (eventId: string) => apiFetch(`/campaigns/${id}/events/${eventId}`, { method: "DELETE" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["campaigns", id, "events"] }),
  });

  function handleDeleteEvent(eventId: string) {
    if (window.confirm(copy.events.deleteConfirm)) {
      deleteEventMutation.mutate(eventId);
    }
  }

  if (!campaignQuery.data) {
    return (
      <AppShell>
        <p className="text-text-secondary">{copy.common.loading}</p>
      </AppShell>
    );
  }

  const campaign = campaignQuery.data;

  return (
    <AppShell>
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-text-primary">{campaign.name}</h1>
          <p className="text-sm text-text-secondary">{campaign.status}</p>
        </div>
        <div className="flex gap-2">
          {NEXT_CAMPAIGN_STATUS[campaign.status].map(({ status, label }) => (
            <button
              key={status}
              onClick={() => changeCampaignStatusMutation.mutate(status)}
              className="rounded bg-surface-secondary px-3 py-2 text-sm text-text-primary"
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {campaign.imageUrl && <img src={campaign.imageUrl} alt={campaign.name} className="mb-6 max-w-md rounded-card" />}

      <p className="mb-6 text-text-secondary">{campaign.description}</p>

      <div className="mb-6 flex items-center justify-between">
        <h2 className="text-lg font-semibold text-text-primary">{copy.events.listTitle}</h2>
        <Link
          to={`/campaigns/${id}/events/new`}
          className="rounded bg-brand-gradient px-3 py-2 text-sm font-semibold text-white"
        >
          {copy.campaigns.createEventButton}
        </Link>
      </div>

      <ul className="space-y-2">
        {eventsQuery.data?.map((event) => (
          <li key={event.id} className="flex items-center justify-between rounded bg-surface-secondary p-3">
            <Link to={`/campaigns/${id}/events/${event.id}/edit`} className="text-text-primary hover:text-brand-primary">
              {event.name} <span className="ml-2 text-xs text-text-secondary">{event.status}</span>
            </Link>
            <div className="flex gap-2">
              {NEXT_EVENT_STATUS[event.status].map(({ status, label }) => (
                <button
                  key={status}
                  onClick={() => changeEventStatusMutation.mutate({ eventId: event.id, status })}
                  className="text-sm text-brand-primary"
                >
                  {label}
                </button>
              ))}
              {event.status === "BORRADOR" && (
                <button onClick={() => handleDeleteEvent(event.id)} className="text-sm text-danger">
                  {copy.events.deleteButton}
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </AppShell>
  );
}
```

- [ ] **Step 4: Ejecutar y verificar que pasa**

Run: `pnpm --filter web test CampaignDetailScreen`
Expected: PASS — 3 tests verdes.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/features/campaigns/CampaignDetailScreen.tsx apps/web/src/features/campaigns/CampaignDetailScreen.test.tsx
git commit -m "feat: add CampaignDetailScreen with events list and status controls"
```

---

## Fase 8 — Frontend: pantallas de Event

### Task 25: `EventFormScreen`

**Files:**
- Create: `apps/web/src/features/campaigns/EventFormScreen.tsx`
- Create: `apps/web/src/features/campaigns/EventFormScreen.test.tsx`

**Interfaces:**
- Consumes: `apiFetch` (Task 21), `copy.events.*`, `AppShell`.
- Produces: componente `EventFormScreen` — montado en `/campaigns/:campaignId/events/new` y `/campaigns/:campaignId/events/:eventId/edit` (Task 26).

- [ ] **Step 1: Escribir el test que falla**

`apps/web/src/features/campaigns/EventFormScreen.test.tsx`:
```tsx
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../shared/api/http-client", async () => {
  const actual = await vi.importActual<typeof import("../../shared/api/http-client")>("../../shared/api/http-client");
  return { ...actual, apiFetch: vi.fn() };
});

import { apiFetch } from "../../shared/api/http-client";
import { EventFormScreen } from "./EventFormScreen";

function renderScreen(initialPath = "/campaigns/c1/events/new") {
  const queryClient = new QueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialPath]}>
        <Routes>
          <Route path="/campaigns/:campaignId/events/new" element={<EventFormScreen />} />
          <Route path="/campaigns/:campaignId/events/:eventId/edit" element={<EventFormScreen />} />
          <Route path="/campaigns/:campaignId" element={<div>detalle de campaña</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("EventFormScreen", () => {
  it("crea un evento con un preset de repetición de números y navega al detalle de la campaña", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "e1", campaignId: "c1" });
    renderScreen();
    const user = userEvent.setup();

    await user.type(screen.getByLabelText(/^nombre$/i), "Evento 1");
    await user.type(screen.getByLabelText(/premio/i), "100 USDT");
    await user.type(screen.getByLabelText(/fecha y hora/i), "2026-12-01T20:00");
    await user.selectOptions(screen.getByLabelText(/máximo de compradores/i), "5");
    await user.click(screen.getByRole("button", { name: /guardar/i }));

    await waitFor(() => expect(screen.getByText("detalle de campaña")).toBeInTheDocument());
    expect(apiFetch).toHaveBeenCalledWith(
      "/campaigns/c1/events",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          name: "Evento 1",
          prizeDescription: "100 USDT",
          eventDate: new Date("2026-12-01T20:00").toISOString(),
          selectionMethod: "BLOCKCHAIN",
          digitCount: 3,
          maxBuyersPerNumber: 5,
        }),
      }),
    );
  });

  it("permite elegir 'Personalizado' y capturar un valor propio de repetición de números", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "e1", campaignId: "c1" });
    renderScreen();
    const user = userEvent.setup();

    await user.type(screen.getByLabelText(/^nombre$/i), "Evento 1");
    await user.type(screen.getByLabelText(/premio/i), "100 USDT");
    await user.type(screen.getByLabelText(/fecha y hora/i), "2026-12-01T20:00");
    await user.selectOptions(screen.getByLabelText(/máximo de compradores/i), "custom");
    await user.type(screen.getByLabelText(/valor personalizado/i), "25");
    await user.click(screen.getByRole("button", { name: /guardar/i }));

    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith(
        "/campaigns/c1/events",
        expect.objectContaining({ body: expect.stringContaining('"maxBuyersPerNumber":25') }),
      ),
    );
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter web test EventFormScreen`
Expected: FAIL — `Cannot find module './EventFormScreen'`

- [ ] **Step 3: Implementar**

`apps/web/src/features/campaigns/EventFormScreen.tsx`:
```tsx
import { FormEvent, useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate, useParams } from "react-router-dom";
import { apiFetch } from "../../shared/api/http-client";
import { copy } from "../../shared/copy";
import { AppShell } from "../../shared/components/AppShell";

type SelectionMethod = "BLOCKCHAIN" | "LOTTERY";
const MAX_BUYERS_PRESETS = ["1", "2", "3", "5", "10"] as const;

interface Event {
  id: string;
  campaignId: string;
  name: string;
  prizeDescription: string;
  eventDate: string;
  selectionMethod: SelectionMethod;
  digitCount: number;
  maxBuyersPerNumber: number;
}

export function EventFormScreen() {
  const { campaignId, eventId } = useParams<{ campaignId: string; eventId?: string }>();
  const navigate = useNavigate();
  const isEditing = Boolean(eventId);

  const eventQuery = useQuery({
    queryKey: ["campaigns", campaignId, "events", eventId],
    queryFn: () => apiFetch<Event>(`/campaigns/${campaignId}/events/${eventId}`),
    enabled: isEditing,
  });

  const [name, setName] = useState("");
  const [prizeDescription, setPrizeDescription] = useState("");
  const [eventDate, setEventDate] = useState("");
  const [selectionMethod, setSelectionMethod] = useState<SelectionMethod>("BLOCKCHAIN");
  const [digitCount, setDigitCount] = useState(2);
  const [maxBuyersPreset, setMaxBuyersPreset] = useState<string>("1");
  const [customMaxBuyers, setCustomMaxBuyers] = useState(1);

  useEffect(() => {
    if (eventQuery.data) {
      const event = eventQuery.data;
      setName(event.name);
      setPrizeDescription(event.prizeDescription);
      setEventDate(event.eventDate.slice(0, 16));
      setSelectionMethod(event.selectionMethod);
      setDigitCount(event.digitCount);
      if ((MAX_BUYERS_PRESETS as readonly string[]).includes(String(event.maxBuyersPerNumber))) {
        setMaxBuyersPreset(String(event.maxBuyersPerNumber));
      } else {
        setMaxBuyersPreset("custom");
        setCustomMaxBuyers(event.maxBuyersPerNumber);
      }
    }
  }, [eventQuery.data]);

  const saveMutation = useMutation({
    mutationFn: () => {
      const maxBuyersPerNumber = maxBuyersPreset === "custom" ? customMaxBuyers : Number(maxBuyersPreset);
      const body = JSON.stringify({
        name,
        prizeDescription,
        eventDate: new Date(eventDate).toISOString(),
        selectionMethod,
        digitCount,
        maxBuyersPerNumber,
      });
      return isEditing
        ? apiFetch<Event>(`/campaigns/${campaignId}/events/${eventId}`, { method: "PATCH", body })
        : apiFetch<Event>(`/campaigns/${campaignId}/events`, { method: "POST", body });
    },
    onSuccess: () => navigate(`/campaigns/${campaignId}`),
  });

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    saveMutation.mutate();
  }

  return (
    <AppShell>
      <h1 className="mb-6 text-xl font-bold text-text-primary">
        {isEditing ? copy.events.editTitle : copy.events.createTitle}
      </h1>

      <form onSubmit={handleSubmit} className="max-w-lg space-y-4">
        <div>
          <label className="mb-1 block text-sm text-text-secondary" htmlFor="name">
            {copy.events.nameLabel}
          </label>
          <input
            id="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
            required
          />
        </div>
        <div>
          <label className="mb-1 block text-sm text-text-secondary" htmlFor="prizeDescription">
            {copy.events.prizeDescriptionLabel}
          </label>
          <input
            id="prizeDescription"
            value={prizeDescription}
            onChange={(e) => setPrizeDescription(e.target.value)}
            className="w-full rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
            required
          />
        </div>
        <div>
          <label className="mb-1 block text-sm text-text-secondary" htmlFor="eventDate">
            {copy.events.eventDateLabel}
          </label>
          <input
            id="eventDate"
            type="datetime-local"
            value={eventDate}
            onChange={(e) => setEventDate(e.target.value)}
            className="w-full rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
            required
          />
        </div>
        <div>
          <label className="mb-1 block text-sm text-text-secondary" htmlFor="selectionMethod">
            {copy.events.selectionMethodLabel}
          </label>
          <select
            id="selectionMethod"
            value={selectionMethod}
            onChange={(e) => setSelectionMethod(e.target.value as SelectionMethod)}
            className="w-full rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
          >
            <option value="BLOCKCHAIN">Blockchain verificable</option>
            <option value="LOTTERY">Lotería oficial</option>
          </select>
        </div>
        <div>
          <label className="mb-1 block text-sm text-text-secondary" htmlFor="digitCount">
            {copy.events.digitCountLabel}
          </label>
          <select
            id="digitCount"
            value={digitCount}
            onChange={(e) => setDigitCount(Number(e.target.value))}
            className="w-full rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
          >
            <option value={2}>2 dígitos (00-99)</option>
            <option value={3}>3 dígitos (000-999)</option>
            <option value={4}>4 dígitos (0000-9999)</option>
          </select>
        </div>
        <div>
          <label className="mb-1 block text-sm text-text-secondary" htmlFor="maxBuyersPerNumber">
            {copy.events.maxBuyersPerNumberLabel}
          </label>
          <select
            id="maxBuyersPerNumber"
            value={maxBuyersPreset}
            onChange={(e) => setMaxBuyersPreset(e.target.value)}
            className="w-full rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
          >
            {MAX_BUYERS_PRESETS.map((preset) => (
              <option key={preset} value={preset}>
                {preset}
              </option>
            ))}
            <option value="custom">{copy.events.maxBuyersCustomOption}</option>
          </select>
        </div>
        {maxBuyersPreset === "custom" && (
          <div>
            <label className="mb-1 block text-sm text-text-secondary" htmlFor="customMaxBuyers">
              {copy.events.maxBuyersCustomOption}
            </label>
            <input
              id="customMaxBuyers"
              type="number"
              min={1}
              value={customMaxBuyers}
              onChange={(e) => setCustomMaxBuyers(Number(e.target.value))}
              className="w-full rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
              required
            />
          </div>
        )}
        <button
          type="submit"
          disabled={saveMutation.isPending}
          className="w-full rounded bg-brand-gradient py-2 font-semibold text-white"
        >
          {saveMutation.isPending ? copy.events.saving : copy.events.save}
        </button>
      </form>
    </AppShell>
  );
}
```

- [ ] **Step 4: Ejecutar y verificar que pasa**

Run: `pnpm --filter web test EventFormScreen`
Expected: PASS — 2 tests verdes.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/features/campaigns/EventFormScreen.tsx apps/web/src/features/campaigns/EventFormScreen.test.tsx
git commit -m "feat: add EventFormScreen with number-repetition presets and custom value"
```

---

## Fase 9 — Frontend: routing y navegación

### Task 26: Rutas en `AppRouter` + link en `AppShell`

**Files:**
- Create: `apps/web/src/shared/components/AppShell.test.tsx`
- Modify: `apps/web/src/shared/components/AppShell.tsx`
- Modify: `apps/web/src/app/AppRouter.tsx`

**Interfaces:**
- Consumes: `CampaignsListScreen` (Task 22), `CampaignFormScreen` (Task 23), `CampaignDetailScreen` (Task 24), `EventFormScreen` (Task 25), `RequireRole` (Módulo 1), `copy.shell.campaignsLink` (Task 21).
- Produces: nada (ensamblaje final del módulo en el frontend — hoja del árbol de rutas).

- [ ] **Step 1: Escribir el test que falla para `AppShell`**

`apps/web/src/shared/components/AppShell.test.tsx` (primer test dedicado a este componente — hasta ahora solo se ejercitaba indirectamente a través de las pantallas que lo usan):
```tsx
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { AuthContext } from "../../features/auth/hooks/AuthContext";
import { AppShell } from "./AppShell";

function renderWithRole(role: "SUPER_ADMIN" | "OPERATOR" | null) {
  const value = {
    status: "AUTHENTICATED" as const,
    pendingAuthToken: null,
    role,
    setPendingAuth: vi.fn(),
    setAuthenticated: vi.fn(),
    clearSession: vi.fn(),
  };
  return render(
    <AuthContext.Provider value={value}>
      <MemoryRouter>
        <AppShell>
          <p>contenido</p>
        </AppShell>
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

describe("AppShell", () => {
  it("muestra el link a Campañas para SUPER_ADMIN", () => {
    renderWithRole("SUPER_ADMIN");
    expect(screen.getByRole("link", { name: "Campañas" })).toBeInTheDocument();
  });

  it("no muestra el link a Campañas para OPERATOR", () => {
    renderWithRole("OPERATOR");
    expect(screen.queryByRole("link", { name: "Campañas" })).not.toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter web test AppShell`
Expected: FAIL — no existe ningún link con nombre accesible "Campañas".

- [ ] **Step 3: Agregar el link en `AppShell`**

`apps/web/src/shared/components/AppShell.tsx` — reemplazar el contenido completo:
```tsx
import { PropsWithChildren } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../../features/auth/hooks/AuthContext";
import { apiFetch } from "../api/http-client";
import { copy } from "../copy";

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
          {copy.common.brand}
        </Link>
        <div className="flex items-center gap-4">
          {role === "SUPER_ADMIN" && (
            <>
              <Link to="/campaigns" className="text-sm text-text-secondary hover:text-text-primary">
                {copy.shell.campaignsLink}
              </Link>
              <Link to="/users" className="text-sm text-text-secondary hover:text-text-primary">
                {copy.shell.usersLink}
              </Link>
            </>
          )}
          <button onClick={handleLogout} className="text-sm text-text-secondary hover:text-text-primary">
            {copy.shell.logout}
          </button>
        </div>
      </nav>
      <div className="p-6">{children}</div>
    </div>
  );
}
```

- [ ] **Step 4: Ejecutar y verificar que pasa**

Run: `pnpm --filter web test AppShell`
Expected: PASS — 2 tests verdes.

- [ ] **Step 5: Agregar las rutas de campañas y eventos a `AppRouter`**

`apps/web/src/app/AppRouter.tsx` — reemplazar el contenido completo:
```tsx
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { LoginScreen } from "../features/auth/screens/LoginScreen";
import { ChangePasswordScreen } from "../features/auth/screens/ChangePasswordScreen";
import { EnrollTotpScreen } from "../features/auth/screens/EnrollTotpScreen";
import { VerifyTotpScreen } from "../features/auth/screens/VerifyTotpScreen";
import { RequireRole } from "../features/users/RequireRole";
import { UsersScreen } from "../features/users/UsersScreen";
import { CampaignsListScreen } from "../features/campaigns/CampaignsListScreen";
import { CampaignFormScreen } from "../features/campaigns/CampaignFormScreen";
import { CampaignDetailScreen } from "../features/campaigns/CampaignDetailScreen";
import { EventFormScreen } from "../features/campaigns/EventFormScreen";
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
          <Route
            path="/campaigns"
            element={
              <RequireRole role="SUPER_ADMIN">
                <CampaignsListScreen />
              </RequireRole>
            }
          />
          <Route
            path="/campaigns/new"
            element={
              <RequireRole role="SUPER_ADMIN">
                <CampaignFormScreen />
              </RequireRole>
            }
          />
          <Route
            path="/campaigns/:id"
            element={
              <RequireRole role="SUPER_ADMIN">
                <CampaignDetailScreen />
              </RequireRole>
            }
          />
          <Route
            path="/campaigns/:id/edit"
            element={
              <RequireRole role="SUPER_ADMIN">
                <CampaignFormScreen />
              </RequireRole>
            }
          />
          <Route
            path="/campaigns/:campaignId/events/new"
            element={
              <RequireRole role="SUPER_ADMIN">
                <EventFormScreen />
              </RequireRole>
            }
          />
          <Route
            path="/campaigns/:campaignId/events/:eventId/edit"
            element={
              <RequireRole role="SUPER_ADMIN">
                <EventFormScreen />
              </RequireRole>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Gate>
    </BrowserRouter>
  );
}
```

- [ ] **Step 6: Ejecutar toda la suite del frontend — ningún test debe romperse**

Run: `pnpm --filter web test`
Expected: PASS — toda la suite en verde, sin regresiones sobre Módulo 1 ni sobre las Tasks 21-25 de este módulo.

- [ ] **Step 7: Commit**

```bash
git add apps/web/src/shared/components/AppShell.tsx apps/web/src/shared/components/AppShell.test.tsx apps/web/src/app/AppRouter.tsx
git commit -m "feat: wire campaigns and events routes into AppRouter and AppShell nav"
```

---

### Task 27: Playwright e2e — camino dorado de campañas y eventos

**Files:**
- Create: `apps/web/tests/e2e/support/auth.ts`
- Modify: `apps/web/tests/e2e/auth-flow.spec.ts`
- Create: `apps/web/tests/e2e/campaigns-events.spec.ts`

**Interfaces:**
- Consumes: todas las pantallas de campañas/eventos (Tasks 22-26) y el backend real completo (Tasks 1-20) contra el stack de desarrollo real — no hay mocks.
- Produces: nada nuevo para otras tasks — es la hoja final del árbol de este módulo.

Este test no sigue el ciclo rojo-verde de TDD: las pantallas que ejercita ya están implementadas y probadas unitariamente (Tasks 22-26). Su propósito es verificar, contra el stack real (navegador + API + Postgres), que el camino dorado end-to-end funciona — igual que `auth-flow.spec.ts` del Módulo 1. Por eso el patrón aquí es escribir → ejecutar contra el stack real → confirmar PASS, no escribir → confirmar FAIL → implementar.

`auth-flow.spec.ts` ya contiene la lógica de sembrar un Super Admin y completar su primer login (contraseña + 2FA); este test la necesita también, así que el primer paso extrae esa lógica a un helper compartido en vez de duplicarla.

- [ ] **Step 1: Extraer el helper de autenticación compartido**

Crear `apps/web/tests/e2e/support/auth.ts`:
```ts
import { execSync } from "child_process";
import path from "path";
import { fileURLToPath } from "url";
import { expect, Page } from "@playwright/test";
import { authenticator } from "otplib";

// apps/web es un paquete ESM ("type": "module" en package.json), por lo que
// Playwright carga este archivo como módulo ES y `__dirname` no existe;
// se reconstruye a partir de `import.meta.url`.
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../../../../..");

export function seedSuperAdmin(email: string): string {
  const output = execSync(`SEED_SUPER_ADMIN_EMAIL=${email} pnpm --filter api exec ts-node prisma/seed-super-admin.ts`, {
    cwd: REPO_ROOT,
    encoding: "utf-8",
  });
  const match = output.match(/contraseña temporal.*:\s*(\S+)/);
  if (!match) throw new Error("no se pudo extraer la contraseña temporal del seed");
  return match[1];
}

export async function completeFirstLogin(page: Page, email: string, temporaryPassword: string): Promise<void> {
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
  // Ver la nota equivalente en auth-flow.spec.ts: se extrae lo que sigue a
  // los dos puntos para no arrastrar la "C" mayúscula de "Código".
  const secret = secretText!.split(":").pop()!.trim();
  const code = authenticator.generate(secret);
  await page.getByLabel(/código de 6 dígitos/i).fill(code);
  await page.getByRole("button", { name: /confirmar/i }).click();

  await expect(page.getByText(/guarda tus códigos de respaldo/i)).toBeVisible();
  await page.getByRole("button", { name: /ya guardé mis códigos/i }).click();

  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("link", { name: "VERIXC" })).toBeVisible();
}
```

Modificar `apps/web/tests/e2e/auth-flow.spec.ts` para usar `seedSuperAdmin` desde el helper en lugar de su copia local — reemplazar el contenido completo:
```ts
import { expect, test } from "@playwright/test";
import { authenticator } from "otplib";
import { seedSuperAdmin } from "./support/auth";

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
  // El texto real es "Código manual: <SECRETO>". `replace(/[^A-Z0-9]/g, "")`
  // deja colarse la "C" mayúscula de "Código", corrompiendo el secreto con un
  // carácter espurio al inicio; se extrae en cambio lo que sigue a los dos
  // puntos, que es exactamente el secreto en base32.
  const secret = secretText!.split(":").pop()!.trim();
  const code = authenticator.generate(secret);
  await page.getByLabel(/código de 6 dígitos/i).fill(code);
  await page.getByRole("button", { name: /confirmar/i }).click();

  await expect(page.getByText(/guarda tus códigos de respaldo/i)).toBeVisible();
  await page.getByRole("button", { name: /ya guardé mis códigos/i }).click();

  await expect(page).toHaveURL(/\/$/);
  // El texto "VERIXC" aparece dos veces en el panel autenticado: el link de
  // marca en AppShell y el saludo "Bienvenido a VERIXC..." de
  // DashboardPlaceholderScreen. getByText("VERIXC") es ambiguo (strict mode
  // violation); se apunta al link de marca, que es el indicador real de que
  // el AppShell autenticado se renderizó.
  await expect(page.getByRole("link", { name: "VERIXC" })).toBeVisible();
});
```

- [ ] **Step 2: Escribir el nuevo spec del camino dorado de campañas y eventos**

Crear `apps/web/tests/e2e/campaigns-events.spec.ts`:
```ts
import { writeFileSync } from "fs";
import os from "os";
import path from "path";
import { expect, test } from "@playwright/test";
import { completeFirstLogin, seedSuperAdmin } from "./support/auth";

// PNG válido mínimo (1x1 px, 67 bytes) codificado en base64 — se decodifica
// a un archivo temporal en vez de versionar un fixture binario en el repo.
// Debe ser una imagen real (no solo un mimetype falso) porque el backend
// valida vía sharp.
const MINIMAL_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

test("camino dorado: crear campaña con imagen, crear evento, y verlo en el detalle", async ({ page }) => {
  const email = `e2e-campaigns-${Date.now()}@verixc.local`;
  const temporaryPassword = seedSuperAdmin(email);
  await completeFirstLogin(page, email, temporaryPassword);

  const imagePath = path.join(os.tmpdir(), `verixc-e2e-${Date.now()}.png`);
  writeFileSync(imagePath, Buffer.from(MINIMAL_PNG_BASE64, "base64"));

  await page.getByRole("link", { name: "Campañas" }).click();
  await expect(page).toHaveURL(/\/campaigns$/);

  await page.getByRole("link", { name: "Crear campaña" }).click();
  await expect(page).toHaveURL(/\/campaigns\/new$/);

  const campaignName = `Festival E2E ${Date.now()}`;
  await page.getByLabel("Nombre").fill(campaignName);
  await page.getByLabel("Descripción").fill("Campaña creada por el test e2e del camino dorado.");
  await page.getByLabel("Reglas").fill("Reglas de prueba para el camino dorado.");
  await page.getByLabel("Imagen").setInputFiles(imagePath);
  await page.getByRole("button", { name: /guardar/i }).click();

  await expect(page).toHaveURL(/\/campaigns\/[^/]+$/);
  await expect(page.getByRole("heading", { name: campaignName })).toBeVisible();
  await expect(page.getByRole("img", { name: campaignName })).toBeVisible();

  await page.getByRole("link", { name: "Crear evento" }).click();
  await expect(page).toHaveURL(/\/campaigns\/[^/]+\/events\/new$/);

  const eventName = `Sorteo E2E ${Date.now()}`;
  await page.getByLabel("Nombre").fill(eventName);
  await page.getByLabel("Premio").fill("100 USDT");
  await page.getByLabel("Fecha y hora").fill("2026-12-01T20:00");
  await page.getByLabel("Máximo de compradores por número").selectOption("5");
  await page.getByRole("button", { name: /guardar/i }).click();

  await expect(page).toHaveURL(/\/campaigns\/[^/]+$/);
  await expect(page.getByText(eventName)).toBeVisible();
});
```

- [ ] **Step 3: Levantar el stack de desarrollo real**

```bash
docker compose --env-file .env -f docker/docker-compose.dev.yml up -d
pnpm dev &
```

Esperar a que `http://localhost:3000` y `http://localhost:5173` respondan antes de continuar (la config de Playwright ya tiene `reuseExistingServer: true` y un `webServer` propio, pero la API y Postgres deben estar arriba de antemano — el `webServer` de Playwright solo levanta el frontend).

- [ ] **Step 4: Ejecutar toda la suite e2e y verificar que pasa**

Run: `pnpm --filter web test:e2e`
Expected: PASS — 2 tests verdes (`auth-flow.spec.ts` refactorizado + el nuevo `campaigns-events.spec.ts`).

- [ ] **Step 5: Detener el stack de desarrollo**

```bash
kill %1  # detiene el proceso `pnpm dev` lanzado en background en el Step 3
docker compose --env-file .env -f docker/docker-compose.dev.yml down
```

- [ ] **Step 6: Commit**

```bash
git add apps/web/tests/e2e/support/auth.ts apps/web/tests/e2e/auth-flow.spec.ts apps/web/tests/e2e/campaigns-events.spec.ts
git commit -m "test: add campaigns/events e2e golden path, extract shared auth helper"
```

---
</content>
