# Módulo 6: Entrega de premios, wallets administrables, soporte configurable — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Historial completo de wallets receptoras por evento, registro de entrega de premios por ganador individual, y canal de soporte configurable con link público dinámico.

**Architecture:** Dos módulos NestJS nuevos siguiendo Clean Architecture por capas (domain/application/infrastructure/presentation), mismo patrón que Módulos 2-5: `PrizesModule` (wallets + entrega de premios, ambos de mayor rigor) y `SupportModule` (canales de soporte, rigor simple). `PrizesModule` lee `EventDrawWinner`/`Order` (Módulo 5) solo vía queries Prisma directas en su propia capa de infraestructura — nunca modifica archivos de `lottery/`, así que no importa `LotteryModule`.

**Tech Stack:** NestJS + Prisma (backend), React + Vite + TanStack Query (frontend), mismo stack ya usado en Módulos 1-5.

## Global Constraints

- `Event.receivingWalletAddress` se mantiene como campo espejo — ningún caso de uso de este módulo toca `SubmitPaymentHashUseCase` ni ningún otro archivo de `apps/api/src/modules/payments/` relacionado con validación de pagos.
- `destinationWallet` en `PrizeDelivery` es texto libre validado solo en formato (`ethers.isAddress`) — sin vínculo estructurado a `Order`, sin verificación on-chain. Confirmado y aprobado en el spec.
- `PrizeDelivery` no toca `FinalizeEventDrawUseCase` ni ningún archivo existente de `apps/api/src/modules/lottery/application/` — estrictamente aditivo.
- Step-up 2FA (`StepUpGuard`, mismo patrón que Módulos 4/5) en: agregar wallet, activar wallet del historial, registrar entrega de premio. Sin step-up en: editar label de wallet, CRUD de canales de soporte, todos los listados de solo lectura.
- Cada módulo NestJS nuevo que use `StepUpGuard` debe importar `AuthModule` **y** re-declarar `StepUpGuard` como provider propio — gotcha de NestJS ya documentado en `PaymentsModule` y `LotteryModule`.
- Migraciones Prisma sin TTY (CLAUDE.md §2.2): editar `schema.prisma`, generar SQL con `npx prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --shadow-database-url "$SHADOW_DATABASE_URL" --script` contra `verixc_shadow` (nunca la DB real), escribir el archivo de migración a mano, aplicar con `npx prisma migrate deploy`.
- Rigor de revisión (CLAUDE.md §2.1): máximo en Tareas 2-7 (wallets + entrega de premios — dinero tangencial real); simple en Tareas 8-13 (soporte configurable + frontend sin lógica de negocio propia).
- `AuditLog` en toda escritura: `EVENT_RECEIVING_WALLET_CHANGED` (reutilizada), `EVENT_RECEIVING_WALLET_LABEL_UPDATED`, `PRIZE_DELIVERY_REGISTERED`, `SUPPORT_CHANNEL_CREATED`, `SUPPORT_CHANNEL_UPDATED`, `SUPPORT_CHANNEL_DELETED` (nuevas).
- Este módulo no tiene checkpoint de validación manual en BSC Testnet (CLAUDE.md §9) — se cierra con la suite automatizada en verde.

---

### Task 1: Migración aditiva — `EventReceivingWallet`, `PrizeDelivery`, `SupportChannel`

**Files:**
- Modify: `apps/api/prisma/schema.prisma`
- Create: `apps/api/prisma/migrations/<timestamp>_add_prizes_wallets_support/migration.sql`

**Interfaces:**
- Produce: modelos `EventReceivingWallet`, `PrizeDelivery`, `SupportChannel` + enum `SupportChannelType`; relaciones inversas `Event.receivingWallets`, `EventDrawWinner.prizeDelivery`.

- [ ] **Step 1: Editar schema.prisma**

En `model Event`, agregar la relación inversa (junto a `orders`/`eventDraw`):
```prisma
  receivingWallets EventReceivingWallet[]
```

En `model EventDrawWinner`, agregar la relación inversa:
```prisma
  prizeDelivery PrizeDelivery?
```

Agregar los 3 modelos nuevos + enum, en cualquier posición razonable del archivo (ej. después de `EventDrawWinner`):
```prisma
model EventReceivingWallet {
  id              String    @id @default(uuid())
  eventId         String
  event           Event     @relation(fields: [eventId], references: [id], onDelete: Cascade)
  address         String
  label           String?
  isActive        Boolean   @default(true)
  createdByUserId String?
  createdAt       DateTime  @default(now())
  deactivatedAt   DateTime?

  @@index([eventId])
}

model PrizeDelivery {
  id                 String   @id @default(uuid())
  eventDrawWinnerId  String   @unique
  eventDrawWinner    EventDrawWinner @relation(fields: [eventDrawWinnerId], references: [id], onDelete: Cascade)
  destinationWallet  String
  deliveryTxHash     String   @unique
  deliveredAt        DateTime
  registeredByUserId String
  createdAt          DateTime @default(now())
}

enum SupportChannelType {
  WHATSAPP
  TELEGRAM
}

model SupportChannel {
  id        String             @id @default(uuid())
  type      SupportChannelType
  handle    String
  isActive  Boolean            @default(false)
  createdAt DateTime           @default(now())
  updatedAt DateTime           @updatedAt
}
```

- [ ] **Step 2: Generar el SQL de la migración**

Run (patrón CLAUDE.md §2.2):
```bash
cd apps/api && npx prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --shadow-database-url "$SHADOW_DATABASE_URL" --script
```

- [ ] **Step 3: Escribir el archivo de migración completo (SQL generado + índice único parcial + migración de datos)**

Crear `apps/api/prisma/migrations/<timestamp>_add_prizes_wallets_support/migration.sql` con el SQL generado en el Step 2, **más** estas dos secciones agregadas a mano al final del mismo archivo:

```sql
-- Índice único parcial: como máximo una EventReceivingWallet activa por
-- evento. Defensa en profundidad además de la transacción atómica de
-- aplicación (Tarea 2) — no soportado directamente por la sintaxis de
-- schema.prisma, se escribe a mano (mismo patrón ya usado en este proyecto
-- para SQL no generable automáticamente).
CREATE UNIQUE INDEX "EventReceivingWallet_eventId_active_unique"
ON "EventReceivingWallet" ("eventId") WHERE "isActive" = true;

-- Migración de datos: cada Event.receivingWalletAddress no-nulo existente
-- se convierte en su primera fila histórica activa. createdByUserId se
-- completa desde el actor del EVENT_RECEIVING_WALLET_CHANGED más antiguo
-- en AuditLog para ese evento si existe; si no hay ninguno, queda NULL
-- (caso legítimo, ver spec Módulo 6 sección 2.1 — no es un placeholder).
INSERT INTO "EventReceivingWallet" (id, "eventId", address, "isActive", "createdByUserId", "createdAt")
SELECT
  gen_random_uuid()::text,
  e.id,
  e."receivingWalletAddress",
  true,
  (
    SELECT a."actorUserId" FROM "AuditLog" a
    WHERE a."entityId" = e.id AND a.action = 'EVENT_RECEIVING_WALLET_CHANGED'
    ORDER BY a."createdAt" ASC LIMIT 1
  ),
  now()
FROM "Event" e
WHERE e."receivingWalletAddress" IS NOT NULL;
```

- [ ] **Step 4: Aplicar y verificar**

Run: `npx prisma migrate deploy && npx prisma validate && npx prisma generate`

Verificación real (no solo confiar en que corrió sin error) — con el stack de desarrollo arriba, confirmar en `psql`:
```sql
-- Confirmar que cada Event con receivingWalletAddress no nulo tiene ahora
-- exactamente una EventReceivingWallet activa con la misma dirección:
SELECT e.id, e."receivingWalletAddress", w.address, w."isActive"
FROM "Event" e JOIN "EventReceivingWallet" w ON w."eventId" = e.id AND w."isActive" = true
WHERE e."receivingWalletAddress" IS NOT NULL
LIMIT 5;
-- Ambas columnas de dirección deben coincidir en cada fila.
```

- [ ] **Step 5: Commit**

```bash
git add apps/api/prisma/schema.prisma apps/api/prisma/migrations
git commit -m "feat: add EventReceivingWallet, PrizeDelivery, SupportChannel models"
```

---

### Task 2: `PrizesModule` — dominio + repositorio de `EventReceivingWallet` (rigor máximo)

**Files:**
- Create: `apps/api/src/modules/prizes/domain/event-receiving-wallet.ts`
- Create: `apps/api/src/modules/prizes/domain/event-receiving-wallet.repository.ts`
- Create: `apps/api/src/modules/prizes/infrastructure/prisma-event-receiving-wallet.repository.ts`
- Create: `apps/api/src/modules/prizes/infrastructure/prisma-event-receiving-wallet.repository.integration-spec.ts`
- Create: `apps/api/src/modules/prizes/prizes.module.ts`
- Modify: `apps/api/src/app.module.ts`

**Interfaces:**
- Produce: `EventReceivingWallet`, `NewEventReceivingWallet`, `EVENT_RECEIVING_WALLET_REPOSITORY`, `EventReceivingWalletRepository { listByEvent, findById, addAndActivate, activateExisting, updateLabel }`.

- [ ] **Step 1: Dominio**

`apps/api/src/modules/prizes/domain/event-receiving-wallet.ts`:
```ts
export interface EventReceivingWallet {
  id: string;
  eventId: string;
  address: string;
  label: string | null;
  isActive: boolean;
  createdByUserId: string | null;
  createdAt: Date;
  deactivatedAt: Date | null;
}

export interface NewEventReceivingWallet {
  eventId: string;
  address: string;
  label: string | null;
  createdByUserId: string;
}
```

`apps/api/src/modules/prizes/domain/event-receiving-wallet.repository.ts`:
```ts
import { EventReceivingWallet, NewEventReceivingWallet } from "./event-receiving-wallet";

export const EVENT_RECEIVING_WALLET_REPOSITORY = Symbol("EventReceivingWalletRepository");

export interface EventReceivingWalletRepository {
  listByEvent(eventId: string): Promise<EventReceivingWallet[]>;
  findById(id: string): Promise<EventReceivingWallet | null>;
  addAndActivate(input: NewEventReceivingWallet): Promise<EventReceivingWallet>;
  activateExisting(id: string, eventId: string): Promise<EventReceivingWallet | null>;
  updateLabel(id: string, label: string | null): Promise<EventReceivingWallet>;
}
```

- [ ] **Step 2: Escribir el test de integración que falla (incluye la prueba adversarial del índice)**

`apps/api/src/modules/prizes/infrastructure/prisma-event-receiving-wallet.repository.integration-spec.ts`:
```ts
import { PrismaService } from "../../../core/prisma/prisma.service";
import { PrismaEventReceivingWalletRepository } from "./prisma-event-receiving-wallet.repository";

describe("PrismaEventReceivingWalletRepository (integración)", () => {
  let prisma: PrismaService;
  let repository: PrismaEventReceivingWalletRepository;
  let campaignId: string;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaEventReceivingWalletRepository(prisma);
    const campaign = await prisma.campaign.create({
      data: { name: "Campaña wallets integración", description: "desc", currency: "USDT_BEP20", rules: "reglas" },
    });
    campaignId = campaign.id;
  });

  afterAll(async () => {
    await prisma.campaign.delete({ where: { id: campaignId } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  async function createEvent() {
    return prisma.event.create({
      data: {
        campaignId, name: `Evento wallet ${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
        prizeDescription: "100 USDT", eventDate: new Date(Date.now() + 24 * 60 * 60_000),
        selectionMethod: "BLOCKCHAIN", digitCount: 2, maxBuyersPerNumber: 1, numberPrice: 1, status: "BORRADOR",
      },
    });
  }

  it("addAndActivate crea la primera wallet activa y sincroniza Event.receivingWalletAddress", async () => {
    const event = await createEvent();

    const wallet = await repository.addAndActivate({
      eventId: event.id, address: "0x1111111111111111111111111111111111111111", label: "Principal", createdByUserId: "admin-1",
    });

    expect(wallet.isActive).toBe(true);
    const updatedEvent = await prisma.event.findUnique({ where: { id: event.id } });
    expect(updatedEvent!.receivingWalletAddress).toBe("0x1111111111111111111111111111111111111111");
  });

  it("addAndActivate desactiva la wallet anterior atómicamente al agregar una nueva", async () => {
    const event = await createEvent();
    const first = await repository.addAndActivate({
      eventId: event.id, address: "0x2222222222222222222222222222222222222222", label: null, createdByUserId: "admin-1",
    });

    const second = await repository.addAndActivate({
      eventId: event.id, address: "0x3333333333333333333333333333333333333333", label: null, createdByUserId: "admin-1",
    });

    const firstReloaded = await repository.findById(first.id);
    expect(firstReloaded!.isActive).toBe(false);
    expect(firstReloaded!.deactivatedAt).not.toBeNull();
    expect(second.isActive).toBe(true);
    const activeCount = await prisma.eventReceivingWallet.count({ where: { eventId: event.id, isActive: true } });
    expect(activeCount).toBe(1);
  });

  it("activateExisting reactiva una wallet del historial y desactiva la vigente", async () => {
    const event = await createEvent();
    const first = await repository.addAndActivate({
      eventId: event.id, address: "0x4444444444444444444444444444444444444444", label: null, createdByUserId: "admin-1",
    });
    await repository.addAndActivate({
      eventId: event.id, address: "0x5555555555555555555555555555555555555555", label: null, createdByUserId: "admin-1",
    });

    const reactivated = await repository.activateExisting(first.id, event.id);

    expect(reactivated!.isActive).toBe(true);
    expect(reactivated!.address).toBe("0x4444444444444444444444444444444444444444");
    const updatedEvent = await prisma.event.findUnique({ where: { id: event.id } });
    expect(updatedEvent!.receivingWalletAddress).toBe("0x4444444444444444444444444444444444444444");
    const activeCount = await prisma.eventReceivingWallet.count({ where: { eventId: event.id, isActive: true } });
    expect(activeCount).toBe(1);
  });

  it("activateExisting devuelve null si la wallet no pertenece al evento", async () => {
    const eventA = await createEvent();
    const eventB = await createEvent();
    const walletOfA = await repository.addAndActivate({
      eventId: eventA.id, address: "0x6666666666666666666666666666666666666666", label: null, createdByUserId: "admin-1",
    });

    const result = await repository.activateExisting(walletOfA.id, eventB.id);

    expect(result).toBeNull();
  });

  it("PRUEBA ADVERSARIAL REAL: N addAndActivate concurrentes para el mismo evento nunca dejan más de una wallet activa", async () => {
    const event = await createEvent();

    const results = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        repository.addAndActivate({
          eventId: event.id, address: `0x${String(i).padStart(40, "7")}`, label: null, createdByUserId: "admin-1",
        }),
      ),
    );

    expect(results).toHaveLength(10);
    const activeCount = await prisma.eventReceivingWallet.count({ where: { eventId: event.id, isActive: true } });
    expect(activeCount).toBe(1);
    const totalCount = await prisma.eventReceivingWallet.count({ where: { eventId: event.id } });
    expect(totalCount).toBe(10);
  });

  it("PRUEBA ADVERSARIAL DIRECTA DEL ÍNDICE: un INSERT crudo que intenta una segunda fila activa es rechazado por Postgres, no solo por la aplicación", async () => {
    const event = await createEvent();
    await repository.addAndActivate({
      eventId: event.id, address: "0x8888888888888888888888888888888888888888", label: null, createdByUserId: "admin-1",
    });

    await expect(
      prisma.$executeRaw`INSERT INTO "EventReceivingWallet" (id, "eventId", address, "isActive", "createdAt")
        VALUES (gen_random_uuid()::text, ${event.id}, '0x9999999999999999999999999999999999999999', true, now())`,
    ).rejects.toThrow(/unique constraint/i);
  });

  it("updateLabel actualiza solo el label, sin tocar address ni isActive", async () => {
    const event = await createEvent();
    const wallet = await repository.addAndActivate({
      eventId: event.id, address: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", label: "Original", createdByUserId: "admin-1",
    });

    const updated = await repository.updateLabel(wallet.id, "Corregido");

    expect(updated.label).toBe("Corregido");
    expect(updated.address).toBe("0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
    expect(updated.isActive).toBe(true);
  });
});
```

- [ ] **Step 3: Confirmar que falla**

Run: `cd apps/api && set -a && source ../../.env && set +a && npx jest prisma-event-receiving-wallet.repository.integration-spec --runInBand`
Expected: FAIL — `PrismaEventReceivingWalletRepository` no existe todavía.

- [ ] **Step 4: Implementar el repositorio**

`apps/api/src/modules/prizes/infrastructure/prisma-event-receiving-wallet.repository.ts`:
```ts
import { Inject, Injectable } from "@nestjs/common";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { EventReceivingWallet, NewEventReceivingWallet } from "../domain/event-receiving-wallet";
import { EventReceivingWalletRepository } from "../domain/event-receiving-wallet.repository";

function toDomain(row: {
  id: string; eventId: string; address: string; label: string | null; isActive: boolean;
  createdByUserId: string | null; createdAt: Date; deactivatedAt: Date | null;
}): EventReceivingWallet {
  return { ...row };
}

@Injectable()
export class PrismaEventReceivingWalletRepository implements EventReceivingWalletRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async listByEvent(eventId: string): Promise<EventReceivingWallet[]> {
    const rows = await this.prisma.eventReceivingWallet.findMany({ where: { eventId }, orderBy: { createdAt: "desc" } });
    return rows.map(toDomain);
  }

  async findById(id: string): Promise<EventReceivingWallet | null> {
    const row = await this.prisma.eventReceivingWallet.findUnique({ where: { id } });
    return row ? toDomain(row) : null;
  }

  async addAndActivate(input: NewEventReceivingWallet): Promise<EventReceivingWallet> {
    return this.prisma.$transaction(async (tx) => {
      // Serializa cambios concurrentes de wallet para el MISMO evento —
      // sin esto, dos requests concurrentes podrían leer "sin wallet
      // activa" antes de que ninguna haya confirmado, y ambas terminar
      // creando su propia fila isActive:true (el índice único parcial
      // de la Tarea 1 actúa como defensa final si esto llegara a pasar).
      await tx.$queryRaw`SELECT id FROM "Event" WHERE id = ${input.eventId} FOR UPDATE`;
      await tx.eventReceivingWallet.updateMany({
        where: { eventId: input.eventId, isActive: true },
        data: { isActive: false, deactivatedAt: new Date() },
      });
      const created = await tx.eventReceivingWallet.create({
        data: {
          eventId: input.eventId, address: input.address, label: input.label,
          isActive: true, createdByUserId: input.createdByUserId,
        },
      });
      await tx.event.update({ where: { id: input.eventId }, data: { receivingWalletAddress: input.address } });
      return toDomain(created);
    });
  }

  async activateExisting(id: string, eventId: string): Promise<EventReceivingWallet | null> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Event" WHERE id = ${eventId} FOR UPDATE`;
      const target = await tx.eventReceivingWallet.findUnique({ where: { id } });
      if (!target || target.eventId !== eventId) return null;
      await tx.eventReceivingWallet.updateMany({
        where: { eventId, isActive: true },
        data: { isActive: false, deactivatedAt: new Date() },
      });
      const activated = await tx.eventReceivingWallet.update({
        where: { id }, data: { isActive: true, deactivatedAt: null },
      });
      await tx.event.update({ where: { id: eventId }, data: { receivingWalletAddress: activated.address } });
      return toDomain(activated);
    });
  }

  async updateLabel(id: string, label: string | null): Promise<EventReceivingWallet> {
    const updated = await this.prisma.eventReceivingWallet.update({ where: { id }, data: { label } });
    return toDomain(updated);
  }
}
```

- [ ] **Step 5: Confirmar que pasa**

Run: `set -a && source ../../.env && set +a && npx jest prisma-event-receiving-wallet.repository.integration-spec --runInBand`
Expected: PASS — las 7 pruebas, incluidas las dos adversariales.

- [ ] **Step 6: Crear `PrizesModule` (vacío por ahora) y registrarlo en `AppModule`**

`apps/api/src/modules/prizes/prizes.module.ts`:
```ts
import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module";
import { AuthModule } from "../auth/auth.module";
import { CampaignsModule } from "../campaigns/campaigns.module";
import { EVENT_RECEIVING_WALLET_REPOSITORY } from "./domain/event-receiving-wallet.repository";
import { PrismaEventReceivingWalletRepository } from "./infrastructure/prisma-event-receiving-wallet.repository";

@Module({
  imports: [AuditModule, AuthModule, CampaignsModule],
  providers: [
    { provide: EVENT_RECEIVING_WALLET_REPOSITORY, useClass: PrismaEventReceivingWalletRepository },
  ],
})
export class PrizesModule {}
```

En `apps/api/src/app.module.ts`, agregar el import y registrarlo junto a los demás módulos de dominio (después de `LotteryModule`):
```ts
import { PrizesModule } from "./modules/prizes/prizes.module";
// ...
    PrizesModule,
```

- [ ] **Step 7: Regresión completa del backend**

Run: `set -a && source ../../.env && set +a && npx jest --runInBand`
Expected: PASS, sin regresión.

- [ ] **Step 8: Commit**

```bash
git add apps/api/src/modules/prizes apps/api/src/app.module.ts
git commit -m "feat: add EventReceivingWallet domain/repository with atomic activation and partial-index defense"
```

---

### Task 3: `AddReceivingWalletUseCase` + endpoint — reemplaza el flujo de wallet única de Módulo 4

**Files:**
- Create: `apps/api/src/modules/prizes/application/add-receiving-wallet.use-case.ts`
- Create: `apps/api/src/modules/prizes/application/add-receiving-wallet.use-case.spec.ts`
- Create: `apps/api/src/modules/prizes/presentation/event-receiving-wallets.controller.ts`
- Create: `apps/api/src/modules/prizes/presentation/event-receiving-wallets.e2e-spec.ts`
- Modify: `apps/api/src/modules/prizes/prizes.module.ts`
- Delete: `apps/api/src/modules/payments/application/set-receiving-wallet.use-case.ts` (+ `.spec.ts`)
- Delete: `apps/api/src/modules/payments/presentation/event-receiving-wallet.controller.ts` (+ su `.e2e-spec.ts`, buscar con `find apps/api/src/modules/payments -iname "*receiving-wallet*"`)
- Modify: `apps/api/src/modules/payments/payments.module.ts` (quitar los providers/controller del use case y controller eliminados)
- Modify: `apps/api/src/modules/campaigns/domain/event.repository.ts` (quitar `updateReceivingWalletAddress`, ya sin usuarios)
- Modify: `apps/api/src/modules/campaigns/infrastructure/prisma-event.repository.ts` (quitar la implementación correspondiente)

**Interfaces:**
- Consumes: `EVENT_RECEIVING_WALLET_REPOSITORY` (Tarea 2), `EVENT_REPOSITORY`, `NOTIFICATION_PORT`, `USER_REPOSITORY`, `RecordAuditEventUseCase`.
- Produces: `POST /campaigns/:campaignId/events/:eventId/receiving-wallets`.

**Nota importante de secuencia**: esta tarea elimina el endpoint viejo `PATCH .../receiving-wallet` (singular) antes de que el frontend se actualice (Tarea 10). Esto es intencional — entre esta tarea y la Tarea 10, la sección de wallet de `EventFormScreen` en un navegador real quedaría rota (llamando a un endpoint que ya no existe). Los tests automatizados de frontend no se ven afectados (usan `apiFetch` mockeado), así que la regresión automatizada sigue en verde durante ese intervalo — es esperado, no un descuido.

- [ ] **Step 1: Escribir el test que falla**

`apps/api/src/modules/prizes/application/add-receiving-wallet.use-case.spec.ts`:
```ts
import { BadRequestException, NotFoundException } from "@nestjs/common";
import { EventRepository } from "../../campaigns/domain/event.repository";
import { EventReceivingWalletRepository } from "../domain/event-receiving-wallet.repository";
import { NotificationPort } from "../../auth/domain/notification.port";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { UserRepository } from "../../users/domain/user.repository";
import { AddReceivingWalletUseCase } from "./add-receiving-wallet.use-case";

const baseEvent = {
  id: "event-1", campaignId: "campaign-1", name: "x", prizeDescription: "x",
  eventDate: new Date(), selectionMethod: "BLOCKCHAIN" as const, digitCount: 2,
  maxBuyersPerNumber: 1, numberPrice: 1, salesCutoffMinutes: 120, receivingWalletAddress: null,
  lotteryName: null, status: "BORRADOR" as const, createdAt: new Date(), updatedAt: new Date(),
};

const baseWallet = {
  id: "wallet-1", eventId: "event-1", address: "0x1111111111111111111111111111111111111111",
  label: null, isActive: true, createdByUserId: "admin-1", createdAt: new Date(), deactivatedAt: null,
};

function makeDeps() {
  const eventRepository = { findById: jest.fn().mockResolvedValue(baseEvent) } as unknown as jest.Mocked<EventRepository>;
  const walletRepository = { addAndActivate: jest.fn().mockResolvedValue(baseWallet) } as unknown as jest.Mocked<EventReceivingWalletRepository>;
  const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
  const notificationPort = { sendSecurityAlert: jest.fn().mockResolvedValue(undefined) } as unknown as jest.Mocked<NotificationPort>;
  const userRepository = { findById: jest.fn().mockResolvedValue({ id: "admin-1", email: "admin@verixc.local" }) } as unknown as jest.Mocked<UserRepository>;
  return { eventRepository, walletRepository, recordAuditEvent, notificationPort, userRepository };
}

describe("AddReceivingWalletUseCase", () => {
  it("lanza NotFoundException si el evento no existe o pertenece a otra campaña", async () => {
    const deps = makeDeps();
    deps.eventRepository.findById.mockResolvedValue({ ...baseEvent, campaignId: "otra-campaña" });
    const useCase = new AddReceivingWalletUseCase(deps.eventRepository, deps.walletRepository, deps.recordAuditEvent, deps.notificationPort, deps.userRepository);

    await expect(useCase.execute({
      campaignId: "campaign-1", eventId: "event-1", address: baseWallet.address, label: null,
      actorUserId: "admin-1", ip: null, userAgent: null,
    })).rejects.toThrow(NotFoundException);
  });

  it("lanza BadRequestException si la dirección no es válida", async () => {
    const deps = makeDeps();
    const useCase = new AddReceivingWalletUseCase(deps.eventRepository, deps.walletRepository, deps.recordAuditEvent, deps.notificationPort, deps.userRepository);

    await expect(useCase.execute({
      campaignId: "campaign-1", eventId: "event-1", address: "no-es-una-wallet", label: null,
      actorUserId: "admin-1", ip: null, userAgent: null,
    })).rejects.toThrow(BadRequestException);
    expect(deps.walletRepository.addAndActivate).not.toHaveBeenCalled();
  });

  it("éxito: agrega la wallet, audita EVENT_RECEIVING_WALLET_CHANGED, y notifica la alerta de seguridad", async () => {
    const deps = makeDeps();
    const useCase = new AddReceivingWalletUseCase(deps.eventRepository, deps.walletRepository, deps.recordAuditEvent, deps.notificationPort, deps.userRepository);

    const result = await useCase.execute({
      campaignId: "campaign-1", eventId: "event-1", address: baseWallet.address, label: "Principal",
      actorUserId: "admin-1", ip: "127.0.0.1", userAgent: "test",
    });

    expect(result).toEqual(baseWallet);
    expect(deps.walletRepository.addAndActivate).toHaveBeenCalledWith({
      eventId: "event-1", address: baseWallet.address, label: "Principal", createdByUserId: "admin-1",
    });
    expect(deps.recordAuditEvent.execute).toHaveBeenCalledWith(expect.objectContaining({
      action: "EVENT_RECEIVING_WALLET_CHANGED", entityType: "Event", entityId: "event-1",
      metadata: expect.objectContaining({ previousAddress: null, newAddress: baseWallet.address, newWalletId: "wallet-1" }),
    }));
    expect(deps.notificationPort.sendSecurityAlert).toHaveBeenCalledWith(expect.objectContaining({
      type: "RECEIVING_WALLET_CHANGED", userEmail: "admin@verixc.local", newAddress: baseWallet.address,
    }));
  });

  it("una falla al notificar no rompe el caso de uso (fire-and-forget, mismo patrón ya establecido)", async () => {
    const deps = makeDeps();
    deps.notificationPort.sendSecurityAlert.mockRejectedValue(new Error("SMTP caído"));
    const useCase = new AddReceivingWalletUseCase(deps.eventRepository, deps.walletRepository, deps.recordAuditEvent, deps.notificationPort, deps.userRepository);

    await expect(useCase.execute({
      campaignId: "campaign-1", eventId: "event-1", address: baseWallet.address, label: null,
      actorUserId: "admin-1", ip: null, userAgent: null,
    })).resolves.toEqual(baseWallet);
  });
});
```

- [ ] **Step 2: Confirmar que falla**

Run: `set -a && source ../../.env && set +a && npx jest add-receiving-wallet.use-case.spec --runInBand`
Expected: FAIL — el archivo de implementación no existe.

- [ ] **Step 3: Implementar el caso de uso**

`apps/api/src/modules/prizes/application/add-receiving-wallet.use-case.ts`:
```ts
import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { ethers } from "ethers";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { NOTIFICATION_PORT, NotificationPort } from "../../auth/domain/notification.port";
import { EVENT_REPOSITORY, EventRepository } from "../../campaigns/domain/event.repository";
import { USER_REPOSITORY, UserRepository } from "../../users/domain/user.repository";
import { EventReceivingWallet } from "../domain/event-receiving-wallet";
import { EVENT_RECEIVING_WALLET_REPOSITORY, EventReceivingWalletRepository } from "../domain/event-receiving-wallet.repository";

export interface AddReceivingWalletInput {
  campaignId: string;
  eventId: string;
  address: string;
  label: string | null;
  actorUserId: string;
  ip: string | null;
  userAgent: string | null;
}

@Injectable()
export class AddReceivingWalletUseCase {
  constructor(
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
    @Inject(EVENT_RECEIVING_WALLET_REPOSITORY) private readonly walletRepository: EventReceivingWalletRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
    @Inject(NOTIFICATION_PORT) private readonly notificationPort: NotificationPort,
    @Inject(USER_REPOSITORY) private readonly userRepository: UserRepository,
  ) {}

  async execute(input: AddReceivingWalletInput): Promise<EventReceivingWallet> {
    const event = await this.eventRepository.findById(input.eventId);
    if (!event || event.campaignId !== input.campaignId) throw new NotFoundException("evento no encontrado");
    if (!ethers.isAddress(input.address)) throw new BadRequestException("dirección de wallet inválida");
    const checksummed = ethers.getAddress(input.address);
    const previousAddress = event.receivingWalletAddress;

    const created = await this.walletRepository.addAndActivate({
      eventId: input.eventId, address: checksummed, label: input.label, createdByUserId: input.actorUserId,
    });

    await this.recordAuditEvent.execute({
      actorUserId: input.actorUserId, action: "EVENT_RECEIVING_WALLET_CHANGED", entityType: "Event", entityId: input.eventId,
      ip: input.ip, userAgent: input.userAgent,
      metadata: { previousAddress, newAddress: checksummed, newWalletId: created.id },
    });

    const actor = await this.userRepository.findById(input.actorUserId);
    if (actor) {
      try {
        await this.notificationPort.sendSecurityAlert({
          type: "RECEIVING_WALLET_CHANGED", userEmail: actor.email, occurredAt: new Date(),
          eventId: input.eventId, eventName: event.name, previousAddress, newAddress: checksummed,
        });
      } catch {
        // No bloquea el caso de uso — mismo patrón ya establecido en
        // SetReceivingWalletUseCase (Módulo 4) para REFRESH_TOKEN_REUSE_DETECTED.
      }
    }

    return created;
  }
}
```

- [ ] **Step 4: Confirmar que pasa**

Run: `set -a && source ../../.env && set +a && npx jest add-receiving-wallet.use-case.spec --runInBand`
Expected: PASS.

- [ ] **Step 5: Endpoint y wiring**

`apps/api/src/modules/prizes/presentation/event-receiving-wallets.controller.ts`:
```ts
import { Body, Controller, Headers, Inject, Ip, Post, UseGuards } from "@nestjs/common";
import { IsNotEmpty, IsOptional, IsString, MaxLength } from "class-validator";
import { Role } from "@verixc/shared";
import { CurrentUser, AuthenticatedUser } from "../../auth/presentation/current-user.decorator";
import { JwtAuthGuard } from "../../auth/presentation/jwt-auth.guard";
import { Roles } from "../../auth/presentation/roles.decorator";
import { RolesGuard } from "../../auth/presentation/roles.guard";
import { StepUpGuard } from "../../auth/presentation/step-up.guard";
import { Param } from "@nestjs/common";
import { AddReceivingWalletUseCase } from "../application/add-receiving-wallet.use-case";

class AddReceivingWalletDto {
  @IsString() @IsNotEmpty() stepUpToken!: string;
  @IsString() @IsNotEmpty() address!: string;
  @IsOptional() @IsString() @MaxLength(200) label?: string;
}

@Controller("campaigns/:campaignId/events/:eventId/receiving-wallets")
export class EventReceivingWalletsController {
  constructor(private readonly addReceivingWallet: AddReceivingWalletUseCase) {}

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard, StepUpGuard)
  @Roles(Role.SUPER_ADMIN)
  add(
    @Param("campaignId") campaignId: string,
    @Param("eventId") eventId: string,
    @Body() dto: AddReceivingWalletDto,
    @CurrentUser() actor: AuthenticatedUser,
    @Ip() ip: string,
    @Headers("user-agent") userAgent: string,
  ) {
    return this.addReceivingWallet.execute({
      campaignId, eventId, address: dto.address, label: dto.label ?? null,
      actorUserId: actor.id, ip, userAgent,
    });
  }
}
```

Actualizar `apps/api/src/modules/prizes/prizes.module.ts` — agregar `AuditModule` ya está, agregar imports `UsersModule` (para `USER_REPOSITORY`) si no viene ya transitivamente exportado por `AuthModule` (verificar con `grep -n "USER_REPOSITORY" apps/api/src/modules/auth/auth.module.ts` — si `AuthModule` ya lo exporta, no hace falta importar `UsersModule` aparte; si no, agregarlo a `imports`), registrar `AddReceivingWalletUseCase` en `providers`, registrar el controller:
```ts
  imports: [AuditModule, AuthModule, CampaignsModule /* + UsersModule si hace falta */],
  controllers: [EventReceivingWalletsController],
  providers: [
    { provide: EVENT_RECEIVING_WALLET_REPOSITORY, useClass: PrismaEventReceivingWalletRepository },
    StepUpGuard,
    AddReceivingWalletUseCase,
  ],
```
(recordar: `StepUpGuard` se re-declara como provider propio, gotcha de NestJS ya documentado — ver Global Constraints.)

- [ ] **Step 6: e2e real**

`apps/api/src/modules/prizes/presentation/event-receiving-wallets.e2e-spec.ts` — seguir el mismo patrón exacto que `event-draw.e2e-spec.ts` de Módulo 5 (usuario SUPER_ADMIN real con 2FA real, `issueStepUpToken()` vía `stepUpTokenRepository.create`, cleanup en `afterAll`):
```ts
import { randomBytes } from "crypto";
import { Test } from "@nestjs/testing";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import request from "supertest";
import { Role } from "@verixc/shared";
import { AppModule } from "../../../app.module";
import { AccessTokenService } from "../../auth/infrastructure/access-token.service";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { hashOpaqueToken } from "../../../shared/security/hash-opaque-token";
import { STEP_UP_TOKEN_REPOSITORY, StepUpTokenRepository } from "../../auth/domain/step-up-token.repository";

describe("EventReceivingWalletsController (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let accessTokenService: AccessTokenService;
  let stepUpTokenRepository: StepUpTokenRepository;
  let superAdminToken: string;
  let superAdminUserId: string;
  let operatorToken: string;
  const createdCampaignIds: string[] = [];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();

    accessTokenService = moduleRef.get(AccessTokenService);
    prisma = moduleRef.get(PrismaService);
    stepUpTokenRepository = moduleRef.get(STEP_UP_TOKEN_REPOSITORY);

    const superAdminUser = await prisma.user.create({
      data: { email: `super-admin-wallets-e2e-${Date.now()}@verixc.local`, passwordHash: "irrelevante", role: "SUPER_ADMIN" },
    });
    superAdminUserId = superAdminUser.id;
    superAdminToken = accessTokenService.sign({ sub: superAdminUserId, role: Role.SUPER_ADMIN });
    operatorToken = accessTokenService.sign({ sub: "operator-1", role: Role.OPERATOR });
  });

  afterAll(async () => {
    const events = await prisma.event.findMany({ where: { campaignId: { in: createdCampaignIds } }, select: { id: true } });
    await prisma.eventReceivingWallet.deleteMany({ where: { eventId: { in: events.map((e) => e.id) } } }).catch(() => undefined);
    await prisma.campaign.deleteMany({ where: { id: { in: createdCampaignIds } } }).catch(() => undefined);
    await prisma.stepUpToken.deleteMany({ where: { userId: superAdminUserId } }).catch(() => undefined);
    await prisma.user.delete({ where: { id: superAdminUserId } }).catch(() => undefined);
    await app.close();
  });

  async function createEvent() {
    const campaign = await prisma.campaign.create({
      data: { name: `Campaña wallets e2e ${Date.now()}`, description: "desc", currency: "USDT_BEP20", rules: "reglas", status: "ACTIVA" },
    });
    createdCampaignIds.push(campaign.id);
    const event = await prisma.event.create({
      data: {
        campaignId: campaign.id, name: "Evento wallets e2e", prizeDescription: "100 USDT",
        eventDate: new Date(Date.now() + 24 * 60 * 60_000),
        selectionMethod: "BLOCKCHAIN", digitCount: 2, maxBuyersPerNumber: 1, numberPrice: 1, status: "BORRADOR",
      },
    });
    return { campaign, event };
  }

  async function issueStepUpToken() {
    const plainStepUpToken = randomBytes(32).toString("base64url");
    await stepUpTokenRepository.create({
      userId: superAdminUserId, tokenHash: hashOpaqueToken(plainStepUpToken), expiresAt: new Date(Date.now() + 60_000),
    });
    return plainStepUpToken;
  }

  it("401 sin token, 403 para Operador, en POST .../receiving-wallets", async () => {
    const { campaign, event } = await createEvent();

    const noToken = await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/events/${event.id}/receiving-wallets`)
      .send({ stepUpToken: "x", address: "0x1111111111111111111111111111111111111111" });
    expect(noToken.status).toBe(401);

    const asOperator = await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/events/${event.id}/receiving-wallets`)
      .set("Authorization", `Bearer ${operatorToken}`)
      .send({ stepUpToken: "x", address: "0x1111111111111111111111111111111111111111" });
    expect(asOperator.status).toBe(403);
  });

  it("401 con stepUpToken inválido para SUPER_ADMIN", async () => {
    const { campaign, event } = await createEvent();

    const res = await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/events/${event.id}/receiving-wallets`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ stepUpToken: "token-invalido", address: "0x1111111111111111111111111111111111111111" });

    expect(res.status).toBe(401);
  });

  it("flujo real: agrega la wallet con step-up válido, queda activa, y Event.receivingWalletAddress se sincroniza", async () => {
    const { campaign, event } = await createEvent();
    const stepUpToken = await issueStepUpToken();

    const res = await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/events/${event.id}/receiving-wallets`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ stepUpToken, address: "0x1111111111111111111111111111111111111111", label: "Principal" });

    expect(res.status).toBe(201);
    expect(res.body.isActive).toBe(true);
    const eventAfter = await prisma.event.findUnique({ where: { id: event.id } });
    expect(eventAfter!.receivingWalletAddress).toBe("0x1111111111111111111111111111111111111111");
  });
});
```

Run: `set -a && source ../../.env && set +a && npx jest --config ./test/jest-e2e.json event-receiving-wallets.e2e-spec --runInBand`
Expected: PASS.

- [ ] **Step 7: Eliminar el código viejo de Módulo 4**

Confirmar exactamente qué archivos existen antes de borrar:
```bash
find apps/api/src/modules/payments -iname "*receiving-wallet*"
grep -rn "SetReceivingWalletUseCase\|EventReceivingWalletController" apps/api/src/modules/payments/payments.module.ts
grep -rn "updateReceivingWalletAddress" apps/api/src/modules/campaigns/
```

Borrar `set-receiving-wallet.use-case.ts` (+ `.spec.ts`) y `event-receiving-wallet.controller.ts` (+ su `.e2e-spec.ts`) de `apps/api/src/modules/payments/`. Quitar sus imports/registros de `payments.module.ts` (`providers`/`controllers`). Quitar `updateReceivingWalletAddress` de la interfaz `EventRepository` (`apps/api/src/modules/campaigns/domain/event.repository.ts`) y de `PrismaEventRepository` (`apps/api/src/modules/campaigns/infrastructure/prisma-event.repository.ts`) — ya no tiene ningún llamador tras el borrado anterior.

- [ ] **Step 8: Regresión completa del backend**

Run: `set -a && source ../../.env && set +a && npx jest --runInBand && npx jest --config ./test/jest-e2e.json --runInBand`
Expected: PASS. Si algún mock de `EventRepository` en otros archivos de test todavía incluye `updateReceivingWalletAddress: jest.fn()`, dejarlo (una propiedad de más en un mock no rompe TypeScript ni el test) o quitarlo por limpieza — no es bloqueante.

- [ ] **Step 9: Commit**

```bash
git add apps/api/src/modules/prizes apps/api/src/modules/payments apps/api/src/modules/campaigns
git commit -m "feat: add wallet history POST endpoint, remove superseded single-wallet flow"
```

---

### Task 4: `ActivateReceivingWalletUseCase` + endpoint

**Files:**
- Create: `apps/api/src/modules/prizes/application/activate-receiving-wallet.use-case.ts`
- Create: `apps/api/src/modules/prizes/application/activate-receiving-wallet.use-case.spec.ts`
- Modify: `apps/api/src/modules/prizes/presentation/event-receiving-wallets.controller.ts`
- Modify: `apps/api/src/modules/prizes/presentation/event-receiving-wallets.e2e-spec.ts`
- Modify: `apps/api/src/modules/prizes/prizes.module.ts`

**Interfaces:**
- Consumes: `EventReceivingWalletRepository.activateExisting` (Tarea 2).
- Produces: `PATCH /campaigns/:campaignId/events/:eventId/receiving-wallets/:walletId/activate`.

- [ ] **Step 1: Escribir el test que falla**

`apps/api/src/modules/prizes/application/activate-receiving-wallet.use-case.spec.ts`:
```ts
import { NotFoundException } from "@nestjs/common";
import { EventRepository } from "../../campaigns/domain/event.repository";
import { EventReceivingWalletRepository } from "../domain/event-receiving-wallet.repository";
import { NotificationPort } from "../../auth/domain/notification.port";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { UserRepository } from "../../users/domain/user.repository";
import { ActivateReceivingWalletUseCase } from "./activate-receiving-wallet.use-case";

const baseEvent = {
  id: "event-1", campaignId: "campaign-1", name: "x", prizeDescription: "x",
  eventDate: new Date(), selectionMethod: "BLOCKCHAIN" as const, digitCount: 2,
  maxBuyersPerNumber: 1, numberPrice: 1, salesCutoffMinutes: 120, receivingWalletAddress: "0xaaa",
  lotteryName: null, status: "ACTIVA" as const, createdAt: new Date(), updatedAt: new Date(),
};

const inactiveWallet = {
  id: "wallet-1", eventId: "event-1", address: "0x1111111111111111111111111111111111111111",
  label: null, isActive: false, createdByUserId: "admin-1", createdAt: new Date(), deactivatedAt: new Date(),
};

function makeDeps() {
  const eventRepository = { findById: jest.fn().mockResolvedValue(baseEvent) } as unknown as jest.Mocked<EventRepository>;
  const walletRepository = {
    findById: jest.fn().mockResolvedValue(inactiveWallet),
    activateExisting: jest.fn().mockResolvedValue({ ...inactiveWallet, isActive: true, deactivatedAt: null }),
  } as unknown as jest.Mocked<EventReceivingWalletRepository>;
  const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
  const notificationPort = { sendSecurityAlert: jest.fn().mockResolvedValue(undefined) } as unknown as jest.Mocked<NotificationPort>;
  const userRepository = { findById: jest.fn().mockResolvedValue({ id: "admin-1", email: "admin@verixc.local" }) } as unknown as jest.Mocked<UserRepository>;
  return { eventRepository, walletRepository, recordAuditEvent, notificationPort, userRepository };
}

describe("ActivateReceivingWalletUseCase", () => {
  it("lanza NotFoundException si el evento no existe o pertenece a otra campaña", async () => {
    const deps = makeDeps();
    deps.eventRepository.findById.mockResolvedValue({ ...baseEvent, campaignId: "otra" });
    const useCase = new ActivateReceivingWalletUseCase(deps.eventRepository, deps.walletRepository, deps.recordAuditEvent, deps.notificationPort, deps.userRepository);

    await expect(useCase.execute({
      campaignId: "campaign-1", eventId: "event-1", walletId: "wallet-1", actorUserId: "admin-1", ip: null, userAgent: null,
    })).rejects.toThrow(NotFoundException);
  });

  it("lanza NotFoundException si la wallet no existe o no pertenece al evento", async () => {
    const deps = makeDeps();
    deps.walletRepository.findById.mockResolvedValue(null);
    const useCase = new ActivateReceivingWalletUseCase(deps.eventRepository, deps.walletRepository, deps.recordAuditEvent, deps.notificationPort, deps.userRepository);

    await expect(useCase.execute({
      campaignId: "campaign-1", eventId: "event-1", walletId: "no-existe", actorUserId: "admin-1", ip: null, userAgent: null,
    })).rejects.toThrow(NotFoundException);
  });

  it("no-op si la wallet ya está activa (sin auditoría ni notificación redundante)", async () => {
    const deps = makeDeps();
    deps.walletRepository.findById.mockResolvedValue({ ...inactiveWallet, isActive: true, deactivatedAt: null });
    const useCase = new ActivateReceivingWalletUseCase(deps.eventRepository, deps.walletRepository, deps.recordAuditEvent, deps.notificationPort, deps.userRepository);

    const result = await useCase.execute({
      campaignId: "campaign-1", eventId: "event-1", walletId: "wallet-1", actorUserId: "admin-1", ip: null, userAgent: null,
    });

    expect(result.isActive).toBe(true);
    expect(deps.walletRepository.activateExisting).not.toHaveBeenCalled();
    expect(deps.recordAuditEvent.execute).not.toHaveBeenCalled();
  });

  it("éxito: reactiva la wallet, audita EVENT_RECEIVING_WALLET_CHANGED, notifica", async () => {
    const deps = makeDeps();
    const useCase = new ActivateReceivingWalletUseCase(deps.eventRepository, deps.walletRepository, deps.recordAuditEvent, deps.notificationPort, deps.userRepository);

    const result = await useCase.execute({
      campaignId: "campaign-1", eventId: "event-1", walletId: "wallet-1", actorUserId: "admin-1", ip: "127.0.0.1", userAgent: "test",
    });

    expect(result.isActive).toBe(true);
    expect(deps.walletRepository.activateExisting).toHaveBeenCalledWith("wallet-1", "event-1");
    expect(deps.recordAuditEvent.execute).toHaveBeenCalledWith(expect.objectContaining({
      action: "EVENT_RECEIVING_WALLET_CHANGED", entityId: "event-1",
      metadata: expect.objectContaining({ previousAddress: "0xaaa", newAddress: inactiveWallet.address, reactivatedWalletId: "wallet-1" }),
    }));
    expect(deps.notificationPort.sendSecurityAlert).toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Confirmar que falla**

Run: `set -a && source ../../.env && set +a && npx jest activate-receiving-wallet.use-case.spec --runInBand`
Expected: FAIL.

- [ ] **Step 3: Implementar**

`apps/api/src/modules/prizes/application/activate-receiving-wallet.use-case.ts`:
```ts
import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { NOTIFICATION_PORT, NotificationPort } from "../../auth/domain/notification.port";
import { EVENT_REPOSITORY, EventRepository } from "../../campaigns/domain/event.repository";
import { USER_REPOSITORY, UserRepository } from "../../users/domain/user.repository";
import { EventReceivingWallet } from "../domain/event-receiving-wallet";
import { EVENT_RECEIVING_WALLET_REPOSITORY, EventReceivingWalletRepository } from "../domain/event-receiving-wallet.repository";

export interface ActivateReceivingWalletInput {
  campaignId: string;
  eventId: string;
  walletId: string;
  actorUserId: string;
  ip: string | null;
  userAgent: string | null;
}

@Injectable()
export class ActivateReceivingWalletUseCase {
  constructor(
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
    @Inject(EVENT_RECEIVING_WALLET_REPOSITORY) private readonly walletRepository: EventReceivingWalletRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
    @Inject(NOTIFICATION_PORT) private readonly notificationPort: NotificationPort,
    @Inject(USER_REPOSITORY) private readonly userRepository: UserRepository,
  ) {}

  async execute(input: ActivateReceivingWalletInput): Promise<EventReceivingWallet> {
    const event = await this.eventRepository.findById(input.eventId);
    if (!event || event.campaignId !== input.campaignId) throw new NotFoundException("evento no encontrado");
    const target = await this.walletRepository.findById(input.walletId);
    if (!target || target.eventId !== input.eventId) throw new NotFoundException("wallet no encontrada");

    if (target.isActive) return target;

    const previousAddress = event.receivingWalletAddress;
    const activated = await this.walletRepository.activateExisting(input.walletId, input.eventId);
    if (!activated) throw new NotFoundException("wallet no encontrada");

    await this.recordAuditEvent.execute({
      actorUserId: input.actorUserId, action: "EVENT_RECEIVING_WALLET_CHANGED", entityType: "Event", entityId: input.eventId,
      ip: input.ip, userAgent: input.userAgent,
      metadata: { previousAddress, newAddress: activated.address, reactivatedWalletId: activated.id },
    });

    const actor = await this.userRepository.findById(input.actorUserId);
    if (actor) {
      try {
        await this.notificationPort.sendSecurityAlert({
          type: "RECEIVING_WALLET_CHANGED", userEmail: actor.email, occurredAt: new Date(),
          eventId: input.eventId, eventName: event.name, previousAddress, newAddress: activated.address,
        });
      } catch {
        // fire-and-forget, mismo patrón que AddReceivingWalletUseCase.
      }
    }

    return activated;
  }
}
```

- [ ] **Step 4: Confirmar que pasa**

Run: `set -a && source ../../.env && set +a && npx jest activate-receiving-wallet.use-case.spec --runInBand`
Expected: PASS.

- [ ] **Step 5: Endpoint**

En `apps/api/src/modules/prizes/presentation/event-receiving-wallets.controller.ts`, agregar el import de `ActivateReceivingWalletUseCase` y `Patch`, inyectarlo en el constructor, y agregar:
```ts
  @Patch(":walletId/activate")
  @UseGuards(JwtAuthGuard, RolesGuard, StepUpGuard)
  @Roles(Role.SUPER_ADMIN)
  activate(
    @Param("campaignId") campaignId: string,
    @Param("eventId") eventId: string,
    @Param("walletId") walletId: string,
    @Body() dto: { stepUpToken: string },
    @CurrentUser() actor: AuthenticatedUser,
    @Ip() ip: string,
    @Headers("user-agent") userAgent: string,
  ) {
    return this.activateReceivingWallet.execute({ campaignId, eventId, walletId, actorUserId: actor.id, ip, userAgent });
  }
```
(el `stepUpToken` en el body basta con un tipo inline aquí ya que `StepUpGuard` solo lee `request.body.stepUpToken` directamente, sin pasar por una clase DTO con decoradores — mismo patrón que el `PATCH .../activate` no tiene otro campo que validar). Agregar `ActivateReceivingWalletUseCase` a `providers` en `prizes.module.ts`.

- [ ] **Step 6: e2e real**

Agregar a `event-receiving-wallets.e2e-spec.ts`:
```ts
  it("flujo real: reactiva una wallet del historial y la marca activa, desactivando la vigente", async () => {
    const { campaign, event } = await createEvent();
    const firstToken = await issueStepUpToken();
    const firstRes = await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/events/${event.id}/receiving-wallets`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ stepUpToken: firstToken, address: "0x1111111111111111111111111111111111111111" });
    const firstWalletId = firstRes.body.id;

    const secondToken = await issueStepUpToken();
    await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/events/${event.id}/receiving-wallets`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ stepUpToken: secondToken, address: "0x2222222222222222222222222222222222222222" });

    const activateToken = await issueStepUpToken();
    const activateRes = await request(app.getHttpServer())
      .patch(`/campaigns/${campaign.id}/events/${event.id}/receiving-wallets/${firstWalletId}/activate`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ stepUpToken: activateToken });

    expect(activateRes.status).toBe(200);
    expect(activateRes.body.isActive).toBe(true);
    const eventAfter = await prisma.event.findUnique({ where: { id: event.id } });
    expect(eventAfter!.receivingWalletAddress).toBe("0x1111111111111111111111111111111111111111");
  });
```

Run: `set -a && source ../../.env && set +a && npx jest --config ./test/jest-e2e.json event-receiving-wallets.e2e-spec --runInBand`
Expected: PASS.

- [ ] **Step 7: Regresión completa**

Run: `set -a && source ../../.env && set +a && npx jest --runInBand && npx jest --config ./test/jest-e2e.json --runInBand`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add apps/api/src/modules/prizes
git commit -m "feat: add wallet re-activation endpoint (reuse a wallet from history)"
```

---

### Task 5: `UpdateReceivingWalletLabelUseCase` + `ListReceivingWalletsUseCase`

**Files:**
- Create: `apps/api/src/modules/prizes/application/update-receiving-wallet-label.use-case.ts` (+ `.spec.ts`)
- Create: `apps/api/src/modules/prizes/application/list-receiving-wallets.use-case.ts` (+ `.spec.ts`)
- Modify: `apps/api/src/modules/prizes/presentation/event-receiving-wallets.controller.ts`
- Modify: `apps/api/src/modules/prizes/presentation/event-receiving-wallets.e2e-spec.ts`
- Modify: `apps/api/src/modules/prizes/prizes.module.ts`

Sin step-up (no cambian cuál wallet está activa ni mueven dinero).

- [ ] **Step 1: Tests que fallan**

`apps/api/src/modules/prizes/application/update-receiving-wallet-label.use-case.spec.ts`:
```ts
import { NotFoundException } from "@nestjs/common";
import { EventRepository } from "../../campaigns/domain/event.repository";
import { EventReceivingWalletRepository } from "../domain/event-receiving-wallet.repository";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { UpdateReceivingWalletLabelUseCase } from "./update-receiving-wallet-label.use-case";

const baseEvent = {
  id: "event-1", campaignId: "campaign-1", name: "x", prizeDescription: "x", eventDate: new Date(),
  selectionMethod: "BLOCKCHAIN" as const, digitCount: 2, maxBuyersPerNumber: 1, numberPrice: 1,
  salesCutoffMinutes: 120, receivingWalletAddress: null, lotteryName: null, status: "BORRADOR" as const,
  createdAt: new Date(), updatedAt: new Date(),
};
const baseWallet = {
  id: "wallet-1", eventId: "event-1", address: "0x1111111111111111111111111111111111111111",
  label: "Original", isActive: true, createdByUserId: "admin-1", createdAt: new Date(), deactivatedAt: null,
};

function makeDeps() {
  const eventRepository = { findById: jest.fn().mockResolvedValue(baseEvent) } as unknown as jest.Mocked<EventRepository>;
  const walletRepository = {
    findById: jest.fn().mockResolvedValue(baseWallet),
    updateLabel: jest.fn().mockResolvedValue({ ...baseWallet, label: "Corregido" }),
  } as unknown as jest.Mocked<EventReceivingWalletRepository>;
  const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
  return { eventRepository, walletRepository, recordAuditEvent };
}

describe("UpdateReceivingWalletLabelUseCase", () => {
  it("lanza NotFoundException si la wallet no pertenece al evento/campaña", async () => {
    const deps = makeDeps();
    deps.walletRepository.findById.mockResolvedValue({ ...baseWallet, eventId: "otro-evento" });
    const useCase = new UpdateReceivingWalletLabelUseCase(deps.eventRepository, deps.walletRepository, deps.recordAuditEvent);

    await expect(useCase.execute({
      campaignId: "campaign-1", eventId: "event-1", walletId: "wallet-1", label: "Corregido", actorUserId: "admin-1",
    })).rejects.toThrow(NotFoundException);
  });

  it("éxito: actualiza el label y audita EVENT_RECEIVING_WALLET_LABEL_UPDATED", async () => {
    const deps = makeDeps();
    const useCase = new UpdateReceivingWalletLabelUseCase(deps.eventRepository, deps.walletRepository, deps.recordAuditEvent);

    const result = await useCase.execute({
      campaignId: "campaign-1", eventId: "event-1", walletId: "wallet-1", label: "Corregido", actorUserId: "admin-1",
    });

    expect(result.label).toBe("Corregido");
    expect(deps.walletRepository.updateLabel).toHaveBeenCalledWith("wallet-1", "Corregido");
    expect(deps.recordAuditEvent.execute).toHaveBeenCalledWith(expect.objectContaining({
      action: "EVENT_RECEIVING_WALLET_LABEL_UPDATED", entityType: "Event", entityId: "event-1",
    }));
  });
});
```

`apps/api/src/modules/prizes/application/list-receiving-wallets.use-case.spec.ts`:
```ts
import { NotFoundException } from "@nestjs/common";
import { EventRepository } from "../../campaigns/domain/event.repository";
import { EventReceivingWalletRepository } from "../domain/event-receiving-wallet.repository";
import { ListReceivingWalletsUseCase } from "./list-receiving-wallets.use-case";

const baseEvent = {
  id: "event-1", campaignId: "campaign-1", name: "x", prizeDescription: "x", eventDate: new Date(),
  selectionMethod: "BLOCKCHAIN" as const, digitCount: 2, maxBuyersPerNumber: 1, numberPrice: 1,
  salesCutoffMinutes: 120, receivingWalletAddress: null, lotteryName: null, status: "BORRADOR" as const,
  createdAt: new Date(), updatedAt: new Date(),
};

describe("ListReceivingWalletsUseCase", () => {
  it("lanza NotFoundException si el evento no pertenece a la campaña", async () => {
    const eventRepository = { findById: jest.fn().mockResolvedValue({ ...baseEvent, campaignId: "otra" }) } as unknown as EventRepository;
    const walletRepository = { listByEvent: jest.fn() } as unknown as EventReceivingWalletRepository;
    const useCase = new ListReceivingWalletsUseCase(eventRepository, walletRepository);

    await expect(useCase.execute("campaign-1", "event-1")).rejects.toThrow(NotFoundException);
  });

  it("devuelve el historial completo del evento", async () => {
    const eventRepository = { findById: jest.fn().mockResolvedValue(baseEvent) } as unknown as EventRepository;
    const wallets = [{ id: "w1" }, { id: "w2" }];
    const walletRepository = { listByEvent: jest.fn().mockResolvedValue(wallets) } as unknown as EventReceivingWalletRepository;
    const useCase = new ListReceivingWalletsUseCase(eventRepository, walletRepository);

    const result = await useCase.execute("campaign-1", "event-1");

    expect(result).toBe(wallets);
    expect(walletRepository.listByEvent).toHaveBeenCalledWith("event-1");
  });
});
```

- [ ] **Step 2: Confirmar que fallan**

Run: `set -a && source ../../.env && set +a && npx jest update-receiving-wallet-label.use-case.spec list-receiving-wallets.use-case.spec --runInBand`
Expected: FAIL.

- [ ] **Step 3: Implementar**

`apps/api/src/modules/prizes/application/update-receiving-wallet-label.use-case.ts`:
```ts
import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { EVENT_REPOSITORY, EventRepository } from "../../campaigns/domain/event.repository";
import { EventReceivingWallet } from "../domain/event-receiving-wallet";
import { EVENT_RECEIVING_WALLET_REPOSITORY, EventReceivingWalletRepository } from "../domain/event-receiving-wallet.repository";

export interface UpdateReceivingWalletLabelInput {
  campaignId: string;
  eventId: string;
  walletId: string;
  label: string | null;
  actorUserId: string;
}

@Injectable()
export class UpdateReceivingWalletLabelUseCase {
  constructor(
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
    @Inject(EVENT_RECEIVING_WALLET_REPOSITORY) private readonly walletRepository: EventReceivingWalletRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(input: UpdateReceivingWalletLabelInput): Promise<EventReceivingWallet> {
    const event = await this.eventRepository.findById(input.eventId);
    if (!event || event.campaignId !== input.campaignId) throw new NotFoundException("evento no encontrado");
    const target = await this.walletRepository.findById(input.walletId);
    if (!target || target.eventId !== input.eventId) throw new NotFoundException("wallet no encontrada");

    const updated = await this.walletRepository.updateLabel(input.walletId, input.label);

    await this.recordAuditEvent.execute({
      actorUserId: input.actorUserId, action: "EVENT_RECEIVING_WALLET_LABEL_UPDATED", entityType: "Event", entityId: input.eventId,
      metadata: { walletId: input.walletId, previousLabel: target.label, newLabel: input.label },
    });

    return updated;
  }
}
```

`apps/api/src/modules/prizes/application/list-receiving-wallets.use-case.ts`:
```ts
import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { EVENT_REPOSITORY, EventRepository } from "../../campaigns/domain/event.repository";
import { EventReceivingWallet } from "../domain/event-receiving-wallet";
import { EVENT_RECEIVING_WALLET_REPOSITORY, EventReceivingWalletRepository } from "../domain/event-receiving-wallet.repository";

@Injectable()
export class ListReceivingWalletsUseCase {
  constructor(
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
    @Inject(EVENT_RECEIVING_WALLET_REPOSITORY) private readonly walletRepository: EventReceivingWalletRepository,
  ) {}

  async execute(campaignId: string, eventId: string): Promise<EventReceivingWallet[]> {
    const event = await this.eventRepository.findById(eventId);
    if (!event || event.campaignId !== campaignId) throw new NotFoundException("evento no encontrado");
    return this.walletRepository.listByEvent(eventId);
  }
}
```

- [ ] **Step 4: Confirmar que pasan**

Run: `set -a && source ../../.env && set +a && npx jest update-receiving-wallet-label.use-case.spec list-receiving-wallets.use-case.spec --runInBand`
Expected: PASS.

- [ ] **Step 5: Endpoints**

En `event-receiving-wallets.controller.ts`, agregar (con sus imports `Patch`/`Get` ya presentes o agregados, `RolesGuard`+`Roles(SUPER_ADMIN, OPERATOR)` para el `Get`, sin `StepUpGuard`):
```ts
class UpdateReceivingWalletLabelDto {
  @IsOptional() @IsString() @MaxLength(200) label?: string;
}

  @Patch(":walletId")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  updateLabel(
    @Param("campaignId") campaignId: string,
    @Param("eventId") eventId: string,
    @Param("walletId") walletId: string,
    @Body() dto: UpdateReceivingWalletLabelDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.updateReceivingWalletLabel.execute({ campaignId, eventId, walletId, label: dto.label ?? null, actorUserId: actor.id });
  }

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.OPERATOR)
  list(@Param("campaignId") campaignId: string, @Param("eventId") eventId: string) {
    return this.listReceivingWallets.execute(campaignId, eventId);
  }
```
Inyectar ambos use cases en el constructor del controller. Registrarlos en `providers` de `prizes.module.ts`.

- [ ] **Step 6: e2e real**

Agregar a `event-receiving-wallets.e2e-spec.ts`:
```ts
  it("GET .../receiving-wallets lista el historial completo (SUPER_ADMIN y OPERATOR)", async () => {
    const { campaign, event } = await createEvent();
    const token1 = await issueStepUpToken();
    await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/events/${event.id}/receiving-wallets`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ stepUpToken: token1, address: "0x1111111111111111111111111111111111111111" });
    const token2 = await issueStepUpToken();
    await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/events/${event.id}/receiving-wallets`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ stepUpToken: token2, address: "0x2222222222222222222222222222222222222222" });

    const res = await request(app.getHttpServer())
      .get(`/campaigns/${campaign.id}/events/${event.id}/receiving-wallets`)
      .set("Authorization", `Bearer ${operatorToken}`);

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(2);
  });

  it("PATCH .../receiving-wallets/:id edita el label sin exigir stepUpToken", async () => {
    const { campaign, event } = await createEvent();
    const token = await issueStepUpToken();
    const created = await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/events/${event.id}/receiving-wallets`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ stepUpToken: token, address: "0x1111111111111111111111111111111111111111" });

    const res = await request(app.getHttpServer())
      .patch(`/campaigns/${campaign.id}/events/${event.id}/receiving-wallets/${created.body.id}`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ label: "Wallet fría principal" });

    expect(res.status).toBe(200);
    expect(res.body.label).toBe("Wallet fría principal");
  });
```

Run: `set -a && source ../../.env && set +a && npx jest --config ./test/jest-e2e.json event-receiving-wallets.e2e-spec --runInBand`
Expected: PASS.

- [ ] **Step 7: Regresión completa**

Run: `set -a && source ../../.env && set +a && npx jest --runInBand && npx jest --config ./test/jest-e2e.json --runInBand`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add apps/api/src/modules/prizes
git commit -m "feat: add wallet label editing and history listing endpoints"
```

---

### Task 6: `PrizeDelivery` dominio + `ListEventDrawWinnersUseCase` (lectura extendida, estrictamente aditiva sobre Módulo 5)

**Files:**
- Create: `apps/api/src/modules/prizes/domain/prize-delivery.ts`
- Create: `apps/api/src/modules/prizes/domain/prize-delivery.repository.ts`
- Create: `apps/api/src/modules/prizes/domain/event-draw-winner-list.repository.ts`
- Create: `apps/api/src/modules/prizes/infrastructure/prisma-prize-delivery.repository.ts`
- Create: `apps/api/src/modules/prizes/infrastructure/prisma-event-draw-winner-list.repository.ts` (+ `.integration-spec.ts`)
- Create: `apps/api/src/modules/prizes/application/list-event-draw-winners.use-case.ts` (+ `.spec.ts`)
- Create: `apps/api/src/modules/prizes/presentation/event-draw-winners.controller.ts`
- Modify: `apps/api/src/modules/prizes/prizes.module.ts`

**Advertencia explícita**: esta tarea **no modifica ningún archivo existente** de `apps/api/src/modules/lottery/` — ni `finalize-event-draw.use-case.ts`, ni `event-draw.controller.ts`, ni la forma de respuesta de `GET .../draw` (que sigue devolviendo `EventDrawWinnerView[]` sin cambios, consumido hoy por `CampaignDetailScreen`). Todo lo de esta tarea es aditivo: tablas/archivos nuevos, un controller nuevo con una ruta nueva (`.../draw/winners`, distinta de `.../draw`).

**Interfaces:**
- Produce: `PrizeDelivery`, `PRIZE_DELIVERY_REPOSITORY`, `EventDrawWinnerListItem`, `EVENT_DRAW_WINNER_LIST_REPOSITORY { listByEvent, findById }`, `GET /campaigns/:campaignId/events/:eventId/draw/winners`.

- [ ] **Step 1: Dominio**

`apps/api/src/modules/prizes/domain/prize-delivery.ts`:
```ts
export interface PrizeDelivery {
  id: string;
  eventDrawWinnerId: string;
  destinationWallet: string;
  deliveryTxHash: string;
  deliveredAt: Date;
  registeredByUserId: string;
  createdAt: Date;
}

export interface NewPrizeDelivery {
  eventDrawWinnerId: string;
  destinationWallet: string;
  deliveryTxHash: string;
  deliveredAt: Date;
  registeredByUserId: string;
}
```

`apps/api/src/modules/prizes/domain/prize-delivery.repository.ts`:
```ts
import { NewPrizeDelivery, PrizeDelivery } from "./prize-delivery";

export const PRIZE_DELIVERY_REPOSITORY = Symbol("PrizeDeliveryRepository");

export interface PrizeDeliveryRepository {
  findByEventDrawWinnerId(eventDrawWinnerId: string): Promise<PrizeDelivery | null>;
  create(input: NewPrizeDelivery): Promise<PrizeDelivery>;
}
```

`apps/api/src/modules/prizes/domain/event-draw-winner-list.repository.ts`:
```ts
export interface EventDrawWinnerListItem {
  eventDrawWinnerId: string;
  orderId: string;
  publicName: string;
  whatsapp: string;
  telegram: string | null;
  email: string | null;
  quantity: number;
  numbers: number[];
  delivery: { destinationWallet: string; deliveryTxHash: string; deliveredAt: string } | null;
}

export interface EventDrawWinnerRef {
  id: string;
  eventId: string;
  orderId: string;
}

export const EVENT_DRAW_WINNER_LIST_REPOSITORY = Symbol("EventDrawWinnerListRepository");

export interface EventDrawWinnerListRepository {
  listByEvent(eventId: string): Promise<EventDrawWinnerListItem[]>;
  findById(eventDrawWinnerId: string): Promise<EventDrawWinnerRef | null>;
}
```

- [ ] **Step 2: Test de integración que falla (lectura real contra Postgres, reutilizando datos ya creados por Módulo 5)**

`apps/api/src/modules/prizes/infrastructure/prisma-event-draw-winner-list.repository.integration-spec.ts`:
```ts
import { PrismaService } from "../../../core/prisma/prisma.service";
import { PrismaEventDrawWinnerListRepository } from "./prisma-event-draw-winner-list.repository";

describe("PrismaEventDrawWinnerListRepository (integración)", () => {
  let prisma: PrismaService;
  let repository: PrismaEventDrawWinnerListRepository;
  let campaignId: string;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaEventDrawWinnerListRepository(prisma);
    const campaign = await prisma.campaign.create({
      data: { name: "Campaña ganadores integración", description: "desc", currency: "USDT_BEP20", rules: "reglas" },
    });
    campaignId = campaign.id;
  });

  afterAll(async () => {
    await prisma.campaign.delete({ where: { id: campaignId } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  it("listByEvent devuelve vacío si el evento no tiene EventDraw todavía", async () => {
    const event = await prisma.event.create({
      data: {
        campaignId, name: "Evento sin sorteo", prizeDescription: "premio", eventDate: new Date(),
        selectionMethod: "BLOCKCHAIN", digitCount: 2, maxBuyersPerNumber: 1, numberPrice: 1, status: "ACTIVA",
      },
    });

    const result = await repository.listByEvent(event.id);

    expect(result).toEqual([]);
  });

  it("listByEvent devuelve el contacto completo del ganador, sus números, y delivery null si no hay entrega registrada", async () => {
    const event = await prisma.event.create({
      data: {
        campaignId, name: "Evento con ganador", prizeDescription: "premio", eventDate: new Date(),
        selectionMethod: "LOTTERY", digitCount: 2, maxBuyersPerNumber: 1, numberPrice: 1, status: "FINALIZADA",
      },
    });
    const order = await prisma.order.create({
      data: {
        eventId: event.id, publicName: "Ana Pérez", whatsapp: "+50688887777", telegram: "@ana", email: "ana@example.com",
        quantity: 1, unitPrice: 1, totalValue: 1, currency: "USDT_BEP20", status: "APROBADA", expiresAt: new Date(Date.now() + 15 * 60_000),
        numbers: { create: [{ eventId: event.id, number: 7 }] },
      },
    });
    const draw = await prisma.eventDraw.create({ data: { eventId: event.id, method: "LOTTERY", status: "COMPLETADO", winningNumber: "07" } });
    const winner = await prisma.eventDrawWinner.create({ data: { eventDrawId: draw.id, orderId: order.id } });

    const result = await repository.listByEvent(event.id);

    expect(result).toEqual([{
      eventDrawWinnerId: winner.id, orderId: order.id, publicName: "Ana Pérez", whatsapp: "+50688887777",
      telegram: "@ana", email: "ana@example.com", quantity: 1, numbers: [7], delivery: null,
    }]);
  });

  it("findById devuelve la referencia mínima (id, eventId, orderId) o null si no existe", async () => {
    const event = await prisma.event.create({
      data: {
        campaignId, name: "Evento findById", prizeDescription: "premio", eventDate: new Date(),
        selectionMethod: "LOTTERY", digitCount: 2, maxBuyersPerNumber: 1, numberPrice: 1, status: "FINALIZADA",
      },
    });
    const order = await prisma.order.create({
      data: {
        eventId: event.id, publicName: "Beto", whatsapp: "+50688887778", quantity: 1, unitPrice: 1, totalValue: 1,
        currency: "USDT_BEP20", status: "APROBADA", expiresAt: new Date(Date.now() + 15 * 60_000),
      },
    });
    const draw = await prisma.eventDraw.create({ data: { eventId: event.id, method: "LOTTERY", status: "COMPLETADO", winningNumber: "09" } });
    const winner = await prisma.eventDrawWinner.create({ data: { eventDrawId: draw.id, orderId: order.id } });

    const found = await repository.findById(winner.id);
    const notFound = await repository.findById("00000000-0000-0000-0000-000000000000");

    expect(found).toEqual({ id: winner.id, eventId: event.id, orderId: order.id });
    expect(notFound).toBeNull();
  });
});
```

- [ ] **Step 3: Confirmar que falla**

Run: `set -a && source ../../.env && set +a && npx jest prisma-event-draw-winner-list.repository.integration-spec --runInBand`
Expected: FAIL.

- [ ] **Step 4: Implementar los repositorios**

`apps/api/src/modules/prizes/infrastructure/prisma-prize-delivery.repository.ts`:
```ts
import { Inject, Injectable } from "@nestjs/common";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { NewPrizeDelivery, PrizeDelivery } from "../domain/prize-delivery";
import { PrizeDeliveryRepository } from "../domain/prize-delivery.repository";

@Injectable()
export class PrismaPrizeDeliveryRepository implements PrizeDeliveryRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async findByEventDrawWinnerId(eventDrawWinnerId: string): Promise<PrizeDelivery | null> {
    return this.prisma.prizeDelivery.findUnique({ where: { eventDrawWinnerId } });
  }

  async create(input: NewPrizeDelivery): Promise<PrizeDelivery> {
    return this.prisma.prizeDelivery.create({ data: input });
  }
}
```

`apps/api/src/modules/prizes/infrastructure/prisma-event-draw-winner-list.repository.ts`:
```ts
import { Inject, Injectable } from "@nestjs/common";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { EventDrawWinnerListItem, EventDrawWinnerListRepository, EventDrawWinnerRef } from "../domain/event-draw-winner-list.repository";

@Injectable()
export class PrismaEventDrawWinnerListRepository implements EventDrawWinnerListRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async listByEvent(eventId: string): Promise<EventDrawWinnerListItem[]> {
    const draw = await this.prisma.eventDraw.findUnique({ where: { eventId }, select: { id: true } });
    if (!draw) return [];

    const winners = await this.prisma.eventDrawWinner.findMany({
      where: { eventDrawId: draw.id },
      select: {
        id: true,
        orderId: true,
        order: {
          select: {
            publicName: true, whatsapp: true, telegram: true, email: true, quantity: true,
            numbers: { select: { number: true } },
          },
        },
        prizeDelivery: { select: { destinationWallet: true, deliveryTxHash: true, deliveredAt: true } },
      },
    });

    return winners.map((w) => ({
      eventDrawWinnerId: w.id,
      orderId: w.orderId,
      publicName: w.order.publicName,
      whatsapp: w.order.whatsapp,
      telegram: w.order.telegram,
      email: w.order.email,
      quantity: w.order.quantity,
      numbers: w.order.numbers.map((n) => n.number),
      delivery: w.prizeDelivery
        ? {
            destinationWallet: w.prizeDelivery.destinationWallet,
            deliveryTxHash: w.prizeDelivery.deliveryTxHash,
            deliveredAt: w.prizeDelivery.deliveredAt.toISOString(),
          }
        : null,
    }));
  }

  async findById(eventDrawWinnerId: string): Promise<EventDrawWinnerRef | null> {
    const winner = await this.prisma.eventDrawWinner.findUnique({
      where: { id: eventDrawWinnerId },
      select: { id: true, orderId: true, eventDraw: { select: { eventId: true } } },
    });
    return winner ? { id: winner.id, eventId: winner.eventDraw.eventId, orderId: winner.orderId } : null;
  }
}
```

- [ ] **Step 5: Confirmar que pasa**

Run: `set -a && source ../../.env && set +a && npx jest prisma-event-draw-winner-list.repository.integration-spec --runInBand`
Expected: PASS.

- [ ] **Step 6: `ListEventDrawWinnersUseCase` — TDD**

`apps/api/src/modules/prizes/application/list-event-draw-winners.use-case.spec.ts`:
```ts
import { NotFoundException } from "@nestjs/common";
import { EventRepository } from "../../campaigns/domain/event.repository";
import { EventDrawWinnerListRepository } from "../domain/event-draw-winner-list.repository";
import { ListEventDrawWinnersUseCase } from "./list-event-draw-winners.use-case";

const baseEvent = {
  id: "event-1", campaignId: "campaign-1", name: "x", prizeDescription: "x", eventDate: new Date(),
  selectionMethod: "LOTTERY" as const, digitCount: 2, maxBuyersPerNumber: 1, numberPrice: 1,
  salesCutoffMinutes: 120, receivingWalletAddress: null, lotteryName: null, status: "FINALIZADA" as const,
  createdAt: new Date(), updatedAt: new Date(),
};

describe("ListEventDrawWinnersUseCase", () => {
  it("lanza NotFoundException si el evento no pertenece a la campaña", async () => {
    const eventRepository = { findById: jest.fn().mockResolvedValue({ ...baseEvent, campaignId: "otra" }) } as unknown as EventRepository;
    const winnerListRepository = { listByEvent: jest.fn(), findById: jest.fn() } as unknown as EventDrawWinnerListRepository;
    const useCase = new ListEventDrawWinnersUseCase(eventRepository, winnerListRepository);

    await expect(useCase.execute("campaign-1", "event-1")).rejects.toThrow(NotFoundException);
  });

  it("devuelve la lista de ganadores del repositorio", async () => {
    const eventRepository = { findById: jest.fn().mockResolvedValue(baseEvent) } as unknown as EventRepository;
    const items = [{ eventDrawWinnerId: "w1" }];
    const winnerListRepository = { listByEvent: jest.fn().mockResolvedValue(items), findById: jest.fn() } as unknown as EventDrawWinnerListRepository;
    const useCase = new ListEventDrawWinnersUseCase(eventRepository, winnerListRepository);

    const result = await useCase.execute("campaign-1", "event-1");

    expect(result).toBe(items);
  });
});
```

Run: `set -a && source ../../.env && set +a && npx jest list-event-draw-winners.use-case.spec --runInBand`
Expected: FAIL, luego implementar:

`apps/api/src/modules/prizes/application/list-event-draw-winners.use-case.ts`:
```ts
import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { EVENT_REPOSITORY, EventRepository } from "../../campaigns/domain/event.repository";
import { EVENT_DRAW_WINNER_LIST_REPOSITORY, EventDrawWinnerListItem, EventDrawWinnerListRepository } from "../domain/event-draw-winner-list.repository";

@Injectable()
export class ListEventDrawWinnersUseCase {
  constructor(
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
    @Inject(EVENT_DRAW_WINNER_LIST_REPOSITORY) private readonly winnerListRepository: EventDrawWinnerListRepository,
  ) {}

  async execute(campaignId: string, eventId: string): Promise<EventDrawWinnerListItem[]> {
    const event = await this.eventRepository.findById(eventId);
    if (!event || event.campaignId !== campaignId) throw new NotFoundException("evento no encontrado");
    return this.winnerListRepository.listByEvent(eventId);
  }
}
```

Run de nuevo: Expected: PASS.

- [ ] **Step 7: Endpoint + wiring**

`apps/api/src/modules/prizes/presentation/event-draw-winners.controller.ts`:
```ts
import { Controller, Get, Param, UseGuards } from "@nestjs/common";
import { Role } from "@verixc/shared";
import { JwtAuthGuard } from "../../auth/presentation/jwt-auth.guard";
import { Roles } from "../../auth/presentation/roles.decorator";
import { RolesGuard } from "../../auth/presentation/roles.guard";
import { ListEventDrawWinnersUseCase } from "../application/list-event-draw-winners.use-case";

@Controller("campaigns/:campaignId/events/:eventId/draw/winners")
export class EventDrawWinnersController {
  constructor(private readonly listEventDrawWinners: ListEventDrawWinnersUseCase) {}

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.OPERATOR)
  list(@Param("campaignId") campaignId: string, @Param("eventId") eventId: string) {
    return this.listEventDrawWinners.execute(campaignId, eventId);
  }
}
```

Actualizar `prizes.module.ts`: agregar `PRIZE_DELIVERY_REPOSITORY`/`EVENT_DRAW_WINNER_LIST_REPOSITORY` a `providers` (con sus implementaciones Prisma), `ListEventDrawWinnersUseCase` a `providers`, `EventDrawWinnersController` a `controllers`.

- [ ] **Step 8: Regresión completa**

Run: `set -a && source ../../.env && set +a && npx jest --runInBand`
Expected: PASS, sin ningún archivo de `apps/api/src/modules/lottery/` modificado (confirmar con `git status apps/api/src/modules/lottery/` — debe estar vacío).

- [ ] **Step 9: Commit**

```bash
git add apps/api/src/modules/prizes
git commit -m "feat: add PrizeDelivery domain and extended winners-list endpoint (additive over Módulo 5)"
```

---

### Task 7: `RegisterPrizeDeliveryUseCase` + endpoint (rigor máximo)

**Files:**
- Create: `apps/api/src/modules/prizes/application/register-prize-delivery.use-case.ts` (+ `.spec.ts`)
- Modify: `apps/api/src/modules/prizes/presentation/event-draw-winners.controller.ts`
- Create: `apps/api/src/modules/prizes/presentation/event-draw-winners.e2e-spec.ts`
- Modify: `apps/api/src/modules/prizes/prizes.module.ts`

**Interfaces:**
- Consumes: `EVENT_DRAW_WINNER_LIST_REPOSITORY.findById` (Tarea 6), `PRIZE_DELIVERY_REPOSITORY` (Tarea 6).
- Produces: `POST /campaigns/:campaignId/events/:eventId/draw/winners/:eventDrawWinnerId/delivery`.

- [ ] **Step 1: Test que falla**

`apps/api/src/modules/prizes/application/register-prize-delivery.use-case.spec.ts`:
```ts
import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { EventRepository } from "../../campaigns/domain/event.repository";
import { EventDrawWinnerListRepository } from "../domain/event-draw-winner-list.repository";
import { PrizeDeliveryRepository } from "../domain/prize-delivery.repository";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { RegisterPrizeDeliveryUseCase } from "./register-prize-delivery.use-case";

const baseEvent = {
  id: "event-1", campaignId: "campaign-1", name: "x", prizeDescription: "x", eventDate: new Date(),
  selectionMethod: "LOTTERY" as const, digitCount: 2, maxBuyersPerNumber: 1, numberPrice: 1,
  salesCutoffMinutes: 120, receivingWalletAddress: null, lotteryName: null, status: "FINALIZADA" as const,
  createdAt: new Date(), updatedAt: new Date(),
};
const baseWinnerRef = { id: "winner-1", eventId: "event-1", orderId: "order-1" };
const baseDelivery = {
  id: "delivery-1", eventDrawWinnerId: "winner-1", destinationWallet: "0x1111111111111111111111111111111111111111",
  deliveryTxHash: "0xabc", deliveredAt: new Date("2026-08-01T12:00:00.000Z"), registeredByUserId: "admin-1", createdAt: new Date(),
};

function makeDeps() {
  const eventRepository = { findById: jest.fn().mockResolvedValue(baseEvent) } as unknown as jest.Mocked<EventRepository>;
  const winnerListRepository = { findById: jest.fn().mockResolvedValue(baseWinnerRef), listByEvent: jest.fn() } as unknown as jest.Mocked<EventDrawWinnerListRepository>;
  const prizeDeliveryRepository = {
    findByEventDrawWinnerId: jest.fn().mockResolvedValue(null),
    create: jest.fn().mockResolvedValue(baseDelivery),
  } as unknown as jest.Mocked<PrizeDeliveryRepository>;
  const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
  return { eventRepository, winnerListRepository, prizeDeliveryRepository, recordAuditEvent };
}

const baseInput = {
  campaignId: "campaign-1", eventId: "event-1", eventDrawWinnerId: "winner-1",
  destinationWallet: "0x1111111111111111111111111111111111111111", deliveryTxHash: "0xabc",
  deliveredAt: new Date("2026-08-01T12:00:00.000Z"), actorUserId: "admin-1", ip: null, userAgent: null,
};

describe("RegisterPrizeDeliveryUseCase", () => {
  it("lanza NotFoundException si el evento no pertenece a la campaña", async () => {
    const deps = makeDeps();
    deps.eventRepository.findById.mockResolvedValue({ ...baseEvent, campaignId: "otra" });
    const useCase = new RegisterPrizeDeliveryUseCase(deps.eventRepository, deps.winnerListRepository, deps.prizeDeliveryRepository, deps.recordAuditEvent);

    await expect(useCase.execute(baseInput)).rejects.toThrow(NotFoundException);
  });

  it("lanza NotFoundException si el ganador no pertenece al evento", async () => {
    const deps = makeDeps();
    deps.winnerListRepository.findById.mockResolvedValue({ ...baseWinnerRef, eventId: "otro-evento" });
    const useCase = new RegisterPrizeDeliveryUseCase(deps.eventRepository, deps.winnerListRepository, deps.prizeDeliveryRepository, deps.recordAuditEvent);

    await expect(useCase.execute(baseInput)).rejects.toThrow(NotFoundException);
  });

  it("lanza BadRequestException si destinationWallet no es una dirección válida", async () => {
    const deps = makeDeps();
    const useCase = new RegisterPrizeDeliveryUseCase(deps.eventRepository, deps.winnerListRepository, deps.prizeDeliveryRepository, deps.recordAuditEvent);

    await expect(useCase.execute({ ...baseInput, destinationWallet: "no-es-una-wallet" })).rejects.toThrow(BadRequestException);
    expect(deps.prizeDeliveryRepository.create).not.toHaveBeenCalled();
  });

  it("lanza ConflictException si el ganador ya tiene una entrega registrada — inmutable", async () => {
    const deps = makeDeps();
    deps.prizeDeliveryRepository.findByEventDrawWinnerId.mockResolvedValue(baseDelivery);
    const useCase = new RegisterPrizeDeliveryUseCase(deps.eventRepository, deps.winnerListRepository, deps.prizeDeliveryRepository, deps.recordAuditEvent);

    await expect(useCase.execute(baseInput)).rejects.toThrow(ConflictException);
    expect(deps.prizeDeliveryRepository.create).not.toHaveBeenCalled();
  });

  it("éxito: registra la entrega y audita PRIZE_DELIVERY_REGISTERED con metadata completa", async () => {
    const deps = makeDeps();
    const useCase = new RegisterPrizeDeliveryUseCase(deps.eventRepository, deps.winnerListRepository, deps.prizeDeliveryRepository, deps.recordAuditEvent);

    const result = await useCase.execute({ ...baseInput, actorUserId: "admin-1", ip: "127.0.0.1", userAgent: "test" });

    expect(result).toEqual(baseDelivery);
    expect(deps.prizeDeliveryRepository.create).toHaveBeenCalledWith({
      eventDrawWinnerId: "winner-1", destinationWallet: "0x1111111111111111111111111111111111111111",
      deliveryTxHash: "0xabc", deliveredAt: baseInput.deliveredAt, registeredByUserId: "admin-1",
    });
    expect(deps.recordAuditEvent.execute).toHaveBeenCalledWith(expect.objectContaining({
      actorUserId: "admin-1", action: "PRIZE_DELIVERY_REGISTERED", entityType: "Event", entityId: "event-1",
      ip: "127.0.0.1", userAgent: "test",
      metadata: expect.objectContaining({
        eventDrawWinnerId: "winner-1", orderId: "order-1",
        destinationWallet: "0x1111111111111111111111111111111111111111", deliveryTxHash: "0xabc",
      }),
    }));
  });
});
```

- [ ] **Step 2: Confirmar que falla**

Run: `set -a && source ../../.env && set +a && npx jest register-prize-delivery.use-case.spec --runInBand`
Expected: FAIL.

- [ ] **Step 3: Implementar**

`apps/api/src/modules/prizes/application/register-prize-delivery.use-case.ts`:
```ts
import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { ethers } from "ethers";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { EVENT_REPOSITORY, EventRepository } from "../../campaigns/domain/event.repository";
import { PrizeDelivery } from "../domain/prize-delivery";
import { PRIZE_DELIVERY_REPOSITORY, PrizeDeliveryRepository } from "../domain/prize-delivery.repository";
import { EVENT_DRAW_WINNER_LIST_REPOSITORY, EventDrawWinnerListRepository } from "../domain/event-draw-winner-list.repository";

export interface RegisterPrizeDeliveryInput {
  campaignId: string;
  eventId: string;
  eventDrawWinnerId: string;
  destinationWallet: string;
  deliveryTxHash: string;
  deliveredAt: Date;
  actorUserId: string;
  ip: string | null;
  userAgent: string | null;
}

@Injectable()
export class RegisterPrizeDeliveryUseCase {
  constructor(
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
    @Inject(EVENT_DRAW_WINNER_LIST_REPOSITORY) private readonly winnerListRepository: EventDrawWinnerListRepository,
    @Inject(PRIZE_DELIVERY_REPOSITORY) private readonly prizeDeliveryRepository: PrizeDeliveryRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(input: RegisterPrizeDeliveryInput): Promise<PrizeDelivery> {
    const event = await this.eventRepository.findById(input.eventId);
    if (!event || event.campaignId !== input.campaignId) throw new NotFoundException("evento no encontrado");

    const winner = await this.winnerListRepository.findById(input.eventDrawWinnerId);
    if (!winner || winner.eventId !== input.eventId) throw new NotFoundException("ganador no encontrado");

    if (!ethers.isAddress(input.destinationWallet)) throw new BadRequestException("dirección de wallet destino inválida");

    const existing = await this.prizeDeliveryRepository.findByEventDrawWinnerId(input.eventDrawWinnerId);
    if (existing) throw new ConflictException("ya se registró la entrega de este premio y no puede modificarse");

    const created = await this.prizeDeliveryRepository.create({
      eventDrawWinnerId: input.eventDrawWinnerId,
      destinationWallet: ethers.getAddress(input.destinationWallet),
      deliveryTxHash: input.deliveryTxHash,
      deliveredAt: input.deliveredAt,
      registeredByUserId: input.actorUserId,
    });

    await this.recordAuditEvent.execute({
      actorUserId: input.actorUserId, action: "PRIZE_DELIVERY_REGISTERED", entityType: "Event", entityId: input.eventId,
      ip: input.ip, userAgent: input.userAgent,
      metadata: {
        eventDrawWinnerId: input.eventDrawWinnerId, orderId: winner.orderId,
        destinationWallet: created.destinationWallet, deliveryTxHash: created.deliveryTxHash,
        deliveredAt: created.deliveredAt.toISOString(),
      },
    });

    return created;
  }
}
```

- [ ] **Step 4: Confirmar que pasa**

Run: `set -a && source ../../.env && set +a && npx jest register-prize-delivery.use-case.spec --runInBand`
Expected: PASS.

- [ ] **Step 5: Endpoint**

En `apps/api/src/modules/prizes/presentation/event-draw-winners.controller.ts`, agregar:
```ts
import { Body, Controller, Get, Headers, Ip, Param, Post, UseGuards } from "@nestjs/common";
import { IsISO8601, IsNotEmpty, IsString } from "class-validator";
import { CurrentUser, AuthenticatedUser } from "../../auth/presentation/current-user.decorator";
import { StepUpGuard } from "../../auth/presentation/step-up.guard";
import { RegisterPrizeDeliveryUseCase } from "../application/register-prize-delivery.use-case";

class RegisterPrizeDeliveryDto {
  @IsString() @IsNotEmpty() stepUpToken!: string;
  @IsString() @IsNotEmpty() destinationWallet!: string;
  @IsString() @IsNotEmpty() deliveryTxHash!: string;
  @IsISO8601() deliveredAt!: string;
}

// dentro de la clase EventDrawWinnersController, agregar al constructor:
//   private readonly registerPrizeDelivery: RegisterPrizeDeliveryUseCase,

  @Post(":eventDrawWinnerId/delivery")
  @UseGuards(JwtAuthGuard, RolesGuard, StepUpGuard)
  @Roles(Role.SUPER_ADMIN)
  registerDelivery(
    @Param("campaignId") campaignId: string,
    @Param("eventId") eventId: string,
    @Param("eventDrawWinnerId") eventDrawWinnerId: string,
    @Body() dto: RegisterPrizeDeliveryDto,
    @CurrentUser() actor: AuthenticatedUser,
    @Ip() ip: string,
    @Headers("user-agent") userAgent: string,
  ) {
    return this.registerPrizeDelivery.execute({
      campaignId, eventId, eventDrawWinnerId,
      destinationWallet: dto.destinationWallet, deliveryTxHash: dto.deliveryTxHash, deliveredAt: new Date(dto.deliveredAt),
      actorUserId: actor.id, ip, userAgent,
    });
  }
```
Registrar `RegisterPrizeDeliveryUseCase` en `providers` de `prizes.module.ts`, agregar `StepUpGuard` si no está ya listado (ya lo está desde la Tarea 3).

- [ ] **Step 6: e2e real**

`apps/api/src/modules/prizes/presentation/event-draw-winners.e2e-spec.ts` — mismo patrón de usuario SUPER_ADMIN real con 2FA que las specs anteriores:
```ts
import { randomBytes } from "crypto";
import { Test } from "@nestjs/testing";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import request from "supertest";
import { Role } from "@verixc/shared";
import { AppModule } from "../../../app.module";
import { AccessTokenService } from "../../auth/infrastructure/access-token.service";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { hashOpaqueToken } from "../../../shared/security/hash-opaque-token";
import { STEP_UP_TOKEN_REPOSITORY, StepUpTokenRepository } from "../../auth/domain/step-up-token.repository";

describe("EventDrawWinnersController (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let accessTokenService: AccessTokenService;
  let stepUpTokenRepository: StepUpTokenRepository;
  let superAdminToken: string;
  let superAdminUserId: string;
  const createdCampaignIds: string[] = [];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();

    accessTokenService = moduleRef.get(AccessTokenService);
    prisma = moduleRef.get(PrismaService);
    stepUpTokenRepository = moduleRef.get(STEP_UP_TOKEN_REPOSITORY);

    const superAdminUser = await prisma.user.create({
      data: { email: `super-admin-winners-e2e-${Date.now()}@verixc.local`, passwordHash: "irrelevante", role: "SUPER_ADMIN" },
    });
    superAdminUserId = superAdminUser.id;
    superAdminToken = accessTokenService.sign({ sub: superAdminUserId, role: Role.SUPER_ADMIN });
  });

  afterAll(async () => {
    const events = await prisma.event.findMany({ where: { campaignId: { in: createdCampaignIds } }, select: { id: true } });
    await prisma.order.deleteMany({ where: { eventId: { in: events.map((e) => e.id) } } }).catch(() => undefined);
    await prisma.campaign.deleteMany({ where: { id: { in: createdCampaignIds } } }).catch(() => undefined);
    await prisma.stepUpToken.deleteMany({ where: { userId: superAdminUserId } }).catch(() => undefined);
    await prisma.user.delete({ where: { id: superAdminUserId } }).catch(() => undefined);
    await app.close();
  });

  async function createEventWithWinner() {
    const campaign = await prisma.campaign.create({
      data: { name: `Campaña ganadores e2e ${Date.now()}`, description: "desc", currency: "USDT_BEP20", rules: "reglas", status: "ACTIVA" },
    });
    createdCampaignIds.push(campaign.id);
    const event = await prisma.event.create({
      data: {
        campaignId: campaign.id, name: "Evento ganador e2e", prizeDescription: "100 USDT",
        eventDate: new Date(Date.now() - 60_000), selectionMethod: "LOTTERY", digitCount: 2,
        maxBuyersPerNumber: 1, numberPrice: 1, status: "FINALIZADA",
      },
    });
    const order = await prisma.order.create({
      data: {
        eventId: event.id, publicName: "Ana Pérez", whatsapp: "+50688887777", quantity: 1, unitPrice: 1, totalValue: 1,
        currency: "USDT_BEP20", status: "APROBADA", expiresAt: new Date(Date.now() + 15 * 60_000),
        numbers: { create: [{ eventId: event.id, number: 7 }] },
      },
    });
    const draw = await prisma.eventDraw.create({ data: { eventId: event.id, method: "LOTTERY", status: "COMPLETADO", winningNumber: "07" } });
    const winner = await prisma.eventDrawWinner.create({ data: { eventDrawId: draw.id, orderId: order.id } });
    return { campaign, event, winner };
  }

  async function issueStepUpToken() {
    const plainStepUpToken = randomBytes(32).toString("base64url");
    await stepUpTokenRepository.create({
      userId: superAdminUserId, tokenHash: hashOpaqueToken(plainStepUpToken), expiresAt: new Date(Date.now() + 60_000),
    });
    return plainStepUpToken;
  }

  it("GET .../draw/winners devuelve el contacto completo del ganador", async () => {
    const { campaign, event } = await createEventWithWinner();

    const res = await request(app.getHttpServer())
      .get(`/campaigns/${campaign.id}/events/${event.id}/draw/winners`)
      .set("Authorization", `Bearer ${superAdminToken}`);

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0]).toEqual(expect.objectContaining({ publicName: "Ana Pérez", whatsapp: "+50688887777", numbers: [7], delivery: null }));
  });

  it("401 sin token en POST .../delivery", async () => {
    const { campaign, event, winner } = await createEventWithWinner();

    const res = await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/events/${event.id}/draw/winners/${winner.id}/delivery`)
      .send({ stepUpToken: "x", destinationWallet: "0x1111111111111111111111111111111111111111", deliveryTxHash: "0xabc", deliveredAt: new Date().toISOString() });

    expect(res.status).toBe(401);
  });

  it("flujo real: registra la entrega con step-up válido, y un segundo intento da 409", async () => {
    const { campaign, event, winner } = await createEventWithWinner();
    const stepUpToken = await issueStepUpToken();

    const res = await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/events/${event.id}/draw/winners/${winner.id}/delivery`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        stepUpToken, destinationWallet: "0x1111111111111111111111111111111111111111",
        deliveryTxHash: "0xrealhash123", deliveredAt: new Date().toISOString(),
      });
    expect(res.status).toBe(201);

    const secondStepUpToken = await issueStepUpToken();
    const secondRes = await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/events/${event.id}/draw/winners/${winner.id}/delivery`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        stepUpToken: secondStepUpToken, destinationWallet: "0x2222222222222222222222222222222222222222",
        deliveryTxHash: "0xotrohash", deliveredAt: new Date().toISOString(),
      });
    expect(secondRes.status).toBe(409);

    const listRes = await request(app.getHttpServer())
      .get(`/campaigns/${campaign.id}/events/${event.id}/draw/winners`)
      .set("Authorization", `Bearer ${superAdminToken}`);
    expect(listRes.body[0].delivery).toEqual(expect.objectContaining({ destinationWallet: "0x1111111111111111111111111111111111111111", deliveryTxHash: "0xrealhash123" }));
  });
});
```

Run: `set -a && source ../../.env && set +a && npx jest --config ./test/jest-e2e.json event-draw-winners.e2e-spec --runInBand`
Expected: PASS.

- [ ] **Step 7: Regresión completa**

Run: `set -a && source ../../.env && set +a && npx jest --runInBand && npx jest --config ./test/jest-e2e.json --runInBand`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add apps/api/src/modules/prizes
git commit -m "feat: add prize delivery registration endpoint with step-up 2FA"
```

---

### Task 8: `SupportModule` — CRUD de canales de soporte (revisión simple)

**Files:**
- Create: `apps/api/src/modules/support/domain/support-channel.ts`
- Create: `apps/api/src/modules/support/domain/support-channel.repository.ts`
- Create: `apps/api/src/modules/support/domain/support-link.ts` (+ `.spec.ts`)
- Create: `apps/api/src/modules/support/infrastructure/prisma-support-channel.repository.ts` (+ `.integration-spec.ts`)
- Create: `apps/api/src/modules/support/application/create-support-channel.use-case.ts` (+ `.spec.ts`)
- Create: `apps/api/src/modules/support/application/update-support-channel.use-case.ts` (+ `.spec.ts`)
- Create: `apps/api/src/modules/support/application/delete-support-channel.use-case.ts` (+ `.spec.ts`)
- Create: `apps/api/src/modules/support/application/list-support-channels.use-case.ts`
- Create: `apps/api/src/modules/support/presentation/support-channels.controller.ts` (+ `.e2e-spec.ts`)
- Create: `apps/api/src/modules/support/support.module.ts`
- Modify: `apps/api/src/app.module.ts`

Sin step-up en ningún endpoint de este módulo (no maneja dinero). Tarea más grande y menos fragmentada que las de wallets/entrega, per CLAUDE.md §2.1 (rigor proporcional).

**Interfaces:**
- Produce: `buildSupportLink(type, handle): string`; `SUPPORT_CHANNEL_REPOSITORY { create, findById, list, updateHandle, activate, deactivate, delete, findActive }`; endpoints CRUD bajo `/support-channels`.

- [ ] **Step 1: Función de dominio pura — TDD**

`apps/api/src/modules/support/domain/support-link.spec.ts`:
```ts
import { buildSupportLink } from "./support-link";

describe("buildSupportLink", () => {
  it("construye un link wa.me para WHATSAPP", () => {
    expect(buildSupportLink("WHATSAPP", "50688887777")).toBe("https://wa.me/50688887777");
  });

  it("construye un link t.me para TELEGRAM", () => {
    expect(buildSupportLink("TELEGRAM", "verixc_soporte")).toBe("https://t.me/verixc_soporte");
  });
});
```

Run: `set -a && source ../../.env && set +a && npx jest support-link.spec --runInBand` → FAIL, luego:

`apps/api/src/modules/support/domain/support-link.ts`:
```ts
import { SupportChannelType } from "./support-channel";

export function buildSupportLink(type: SupportChannelType, handle: string): string {
  return type === "WHATSAPP" ? `https://wa.me/${handle}` : `https://t.me/${handle}`;
}
```

`apps/api/src/modules/support/domain/support-channel.ts`:
```ts
export type SupportChannelType = "WHATSAPP" | "TELEGRAM";

export interface SupportChannel {
  id: string;
  type: SupportChannelType;
  handle: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface NewSupportChannel {
  type: SupportChannelType;
  handle: string;
}
```

Run de nuevo: PASS.

- [ ] **Step 2: Repositorio — TDD (integración real)**

`apps/api/src/modules/support/domain/support-channel.repository.ts`:
```ts
import { NewSupportChannel, SupportChannel } from "./support-channel";

export const SUPPORT_CHANNEL_REPOSITORY = Symbol("SupportChannelRepository");

export interface SupportChannelRepository {
  create(input: NewSupportChannel): Promise<SupportChannel>;
  findById(id: string): Promise<SupportChannel | null>;
  list(): Promise<SupportChannel[]>;
  updateHandle(id: string, handle: string): Promise<SupportChannel>;
  activate(id: string): Promise<SupportChannel>;
  deactivate(id: string): Promise<SupportChannel>;
  delete(id: string): Promise<void>;
  findActive(): Promise<SupportChannel | null>;
}
```

`apps/api/src/modules/support/infrastructure/prisma-support-channel.repository.integration-spec.ts`:
```ts
import { PrismaService } from "../../../core/prisma/prisma.service";
import { PrismaSupportChannelRepository } from "./prisma-support-channel.repository";

describe("PrismaSupportChannelRepository (integración)", () => {
  let prisma: PrismaService;
  let repository: PrismaSupportChannelRepository;
  const createdIds: string[] = [];

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaSupportChannelRepository(prisma);
  });

  afterAll(async () => {
    await prisma.supportChannel.deleteMany({ where: { id: { in: createdIds } } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  it("create/findById/list funcionan sobre Postgres real", async () => {
    const created = await repository.create({ type: "WHATSAPP", handle: "50688887777" });
    createdIds.push(created.id);

    const found = await repository.findById(created.id);
    const all = await repository.list();

    expect(found).toEqual(created);
    expect(all.map((c) => c.id)).toContain(created.id);
  });

  it("activate desactiva atómicamente cualquier otro canal activo", async () => {
    const first = await repository.create({ type: "WHATSAPP", handle: "50688887777" });
    createdIds.push(first.id);
    const second = await repository.create({ type: "TELEGRAM", handle: "verixc_soporte" });
    createdIds.push(second.id);

    await repository.activate(first.id);
    const secondActivated = await repository.activate(second.id);

    const firstReloaded = await repository.findById(first.id);
    expect(firstReloaded!.isActive).toBe(false);
    expect(secondActivated.isActive).toBe(true);
    const activeCount = await prisma.supportChannel.count({ where: { isActive: true, id: { in: [first.id, second.id] } } });
    expect(activeCount).toBe(1);
  });

  it("findActive devuelve null si ninguno está activo", async () => {
    const channel = await repository.create({ type: "WHATSAPP", handle: "50699998888" });
    createdIds.push(channel.id);
    await repository.deactivate((await repository.activate(channel.id)).id);

    const active = await repository.findActive();

    expect(active).toBeNull();
  });
});
```

Run: FAIL, luego implementar:

`apps/api/src/modules/support/infrastructure/prisma-support-channel.repository.ts`:
```ts
import { Inject, Injectable } from "@nestjs/common";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { NewSupportChannel, SupportChannel } from "../domain/support-channel";
import { SupportChannelRepository } from "../domain/support-channel.repository";

@Injectable()
export class PrismaSupportChannelRepository implements SupportChannelRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async create(input: NewSupportChannel): Promise<SupportChannel> {
    return this.prisma.supportChannel.create({ data: input });
  }

  async findById(id: string): Promise<SupportChannel | null> {
    return this.prisma.supportChannel.findUnique({ where: { id } });
  }

  async list(): Promise<SupportChannel[]> {
    return this.prisma.supportChannel.findMany({ orderBy: { createdAt: "desc" } });
  }

  async updateHandle(id: string, handle: string): Promise<SupportChannel> {
    return this.prisma.supportChannel.update({ where: { id }, data: { handle } });
  }

  async activate(id: string): Promise<SupportChannel> {
    return this.prisma.$transaction(async (tx) => {
      await tx.supportChannel.updateMany({ where: { isActive: true }, data: { isActive: false } });
      return tx.supportChannel.update({ where: { id }, data: { isActive: true } });
    });
  }

  async deactivate(id: string): Promise<SupportChannel> {
    return this.prisma.supportChannel.update({ where: { id }, data: { isActive: false } });
  }

  async delete(id: string): Promise<void> {
    await this.prisma.supportChannel.delete({ where: { id } });
  }

  async findActive(): Promise<SupportChannel | null> {
    return this.prisma.supportChannel.findFirst({ where: { isActive: true } });
  }
}
```

Run de nuevo: PASS.

- [ ] **Step 3: Casos de uso — TDD (los 4 en un solo ciclo, mismo criterio de tarea grande)**

`apps/api/src/modules/support/application/create-support-channel.use-case.spec.ts`:
```ts
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { SupportChannelRepository } from "../domain/support-channel.repository";
import { CreateSupportChannelUseCase } from "./create-support-channel.use-case";

describe("CreateSupportChannelUseCase", () => {
  it("crea el canal (inactivo por defecto) y audita SUPPORT_CHANNEL_CREATED", async () => {
    const created = { id: "c1", type: "WHATSAPP" as const, handle: "50688887777", isActive: false, createdAt: new Date(), updatedAt: new Date() };
    const repository = { create: jest.fn().mockResolvedValue(created) } as unknown as SupportChannelRepository;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new CreateSupportChannelUseCase(repository, recordAuditEvent);

    const result = await useCase.execute({ type: "WHATSAPP", handle: "50688887777", actorUserId: "admin-1" });

    expect(result).toEqual(created);
    expect(repository.create).toHaveBeenCalledWith({ type: "WHATSAPP", handle: "50688887777" });
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(expect.objectContaining({
      action: "SUPPORT_CHANNEL_CREATED", entityType: "SupportChannel", entityId: "c1",
    }));
  });
});
```

`apps/api/src/modules/support/application/update-support-channel.use-case.spec.ts`:
```ts
import { NotFoundException } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { SupportChannelRepository } from "../domain/support-channel.repository";
import { UpdateSupportChannelUseCase } from "./update-support-channel.use-case";

const baseChannel = { id: "c1", type: "WHATSAPP" as const, handle: "50688887777", isActive: false, createdAt: new Date(), updatedAt: new Date() };

describe("UpdateSupportChannelUseCase", () => {
  it("lanza NotFoundException si el canal no existe", async () => {
    const repository = { findById: jest.fn().mockResolvedValue(null) } as unknown as SupportChannelRepository;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new UpdateSupportChannelUseCase(repository, recordAuditEvent);

    await expect(useCase.execute({ id: "no-existe", handle: undefined, isActive: undefined, actorUserId: "admin-1" })).rejects.toThrow(NotFoundException);
  });

  it("con isActive:true, llama a repository.activate (desactiva a los demás atómicamente)", async () => {
    const repository = {
      findById: jest.fn().mockResolvedValue(baseChannel),
      activate: jest.fn().mockResolvedValue({ ...baseChannel, isActive: true }),
    } as unknown as SupportChannelRepository;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new UpdateSupportChannelUseCase(repository, recordAuditEvent);

    const result = await useCase.execute({ id: "c1", handle: undefined, isActive: true, actorUserId: "admin-1" });

    expect(result.isActive).toBe(true);
    expect(repository.activate).toHaveBeenCalledWith("c1");
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(expect.objectContaining({ action: "SUPPORT_CHANNEL_UPDATED" }));
  });

  it("con isActive:false, llama a repository.deactivate (sin exigir reemplazo)", async () => {
    const repository = {
      findById: jest.fn().mockResolvedValue({ ...baseChannel, isActive: true }),
      deactivate: jest.fn().mockResolvedValue({ ...baseChannel, isActive: false }),
    } as unknown as SupportChannelRepository;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new UpdateSupportChannelUseCase(repository, recordAuditEvent);

    const result = await useCase.execute({ id: "c1", handle: undefined, isActive: false, actorUserId: "admin-1" });

    expect(result.isActive).toBe(false);
    expect(repository.deactivate).toHaveBeenCalledWith("c1");
  });

  it("con handle nuevo, llama a repository.updateHandle", async () => {
    const repository = {
      findById: jest.fn().mockResolvedValue(baseChannel),
      updateHandle: jest.fn().mockResolvedValue({ ...baseChannel, handle: "50699998888" }),
    } as unknown as SupportChannelRepository;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new UpdateSupportChannelUseCase(repository, recordAuditEvent);

    const result = await useCase.execute({ id: "c1", handle: "50699998888", isActive: undefined, actorUserId: "admin-1" });

    expect(result.handle).toBe("50699998888");
    expect(repository.updateHandle).toHaveBeenCalledWith("c1", "50699998888");
  });
});
```

`apps/api/src/modules/support/application/delete-support-channel.use-case.spec.ts`:
```ts
import { NotFoundException } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { SupportChannelRepository } from "../domain/support-channel.repository";
import { DeleteSupportChannelUseCase } from "./delete-support-channel.use-case";

describe("DeleteSupportChannelUseCase", () => {
  it("lanza NotFoundException si el canal no existe", async () => {
    const repository = { findById: jest.fn().mockResolvedValue(null), delete: jest.fn() } as unknown as SupportChannelRepository;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new DeleteSupportChannelUseCase(repository, recordAuditEvent);

    await expect(useCase.execute("no-existe", "admin-1")).rejects.toThrow(NotFoundException);
  });

  it("elimina el canal y audita SUPPORT_CHANNEL_DELETED", async () => {
    const channel = { id: "c1", type: "WHATSAPP" as const, handle: "50688887777", isActive: false, createdAt: new Date(), updatedAt: new Date() };
    const repository = { findById: jest.fn().mockResolvedValue(channel), delete: jest.fn().mockResolvedValue(undefined) } as unknown as SupportChannelRepository;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new DeleteSupportChannelUseCase(repository, recordAuditEvent);

    await useCase.execute("c1", "admin-1");

    expect(repository.delete).toHaveBeenCalledWith("c1");
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(expect.objectContaining({ action: "SUPPORT_CHANNEL_DELETED", entityId: "c1" }));
  });
});
```

Run los 3 archivos: FAIL, luego implementar:

`apps/api/src/modules/support/application/create-support-channel.use-case.ts`:
```ts
import { Inject, Injectable } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { SupportChannel, SupportChannelType } from "../domain/support-channel";
import { SUPPORT_CHANNEL_REPOSITORY, SupportChannelRepository } from "../domain/support-channel.repository";

export interface CreateSupportChannelInput {
  type: SupportChannelType;
  handle: string;
  actorUserId: string;
}

@Injectable()
export class CreateSupportChannelUseCase {
  constructor(
    @Inject(SUPPORT_CHANNEL_REPOSITORY) private readonly repository: SupportChannelRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(input: CreateSupportChannelInput): Promise<SupportChannel> {
    const created = await this.repository.create({ type: input.type, handle: input.handle });
    await this.recordAuditEvent.execute({
      actorUserId: input.actorUserId, action: "SUPPORT_CHANNEL_CREATED", entityType: "SupportChannel", entityId: created.id,
      metadata: { type: created.type, handle: created.handle },
    });
    return created;
  }
}
```

`apps/api/src/modules/support/application/update-support-channel.use-case.ts`:
```ts
import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { SupportChannel } from "../domain/support-channel";
import { SUPPORT_CHANNEL_REPOSITORY, SupportChannelRepository } from "../domain/support-channel.repository";

export interface UpdateSupportChannelInput {
  id: string;
  handle: string | undefined;
  isActive: boolean | undefined;
  actorUserId: string;
}

@Injectable()
export class UpdateSupportChannelUseCase {
  constructor(
    @Inject(SUPPORT_CHANNEL_REPOSITORY) private readonly repository: SupportChannelRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(input: UpdateSupportChannelInput): Promise<SupportChannel> {
    const existing = await this.repository.findById(input.id);
    if (!existing) throw new NotFoundException("canal de soporte no encontrado");

    let updated = existing;
    if (input.handle !== undefined) updated = await this.repository.updateHandle(input.id, input.handle);
    if (input.isActive === true) updated = await this.repository.activate(input.id);
    if (input.isActive === false) updated = await this.repository.deactivate(input.id);

    await this.recordAuditEvent.execute({
      actorUserId: input.actorUserId, action: "SUPPORT_CHANNEL_UPDATED", entityType: "SupportChannel", entityId: input.id,
      metadata: { handle: input.handle, isActive: input.isActive },
    });

    return updated;
  }
}
```

`apps/api/src/modules/support/application/delete-support-channel.use-case.ts`:
```ts
import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { SUPPORT_CHANNEL_REPOSITORY, SupportChannelRepository } from "../domain/support-channel.repository";

@Injectable()
export class DeleteSupportChannelUseCase {
  constructor(
    @Inject(SUPPORT_CHANNEL_REPOSITORY) private readonly repository: SupportChannelRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(id: string, actorUserId: string): Promise<void> {
    const existing = await this.repository.findById(id);
    if (!existing) throw new NotFoundException("canal de soporte no encontrado");
    await this.repository.delete(id);
    await this.recordAuditEvent.execute({
      actorUserId, action: "SUPPORT_CHANNEL_DELETED", entityType: "SupportChannel", entityId: id,
      metadata: { type: existing.type, handle: existing.handle },
    });
  }
}
```

`apps/api/src/modules/support/application/list-support-channels.use-case.ts`:
```ts
import { Inject, Injectable } from "@nestjs/common";
import { SupportChannel } from "../domain/support-channel";
import { SUPPORT_CHANNEL_REPOSITORY, SupportChannelRepository } from "../domain/support-channel.repository";

@Injectable()
export class ListSupportChannelsUseCase {
  constructor(@Inject(SUPPORT_CHANNEL_REPOSITORY) private readonly repository: SupportChannelRepository) {}
  execute(): Promise<SupportChannel[]> {
    return this.repository.list();
  }
}
```

Run los 3 spec: PASS.

- [ ] **Step 4: Controller + módulo + e2e**

`apps/api/src/modules/support/presentation/support-channels.controller.ts`:
```ts
import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from "@nestjs/common";
import { IsBoolean, IsIn, IsOptional, IsString, IsNotEmpty } from "class-validator";
import { Role } from "@verixc/shared";
import { CurrentUser, AuthenticatedUser } from "../../auth/presentation/current-user.decorator";
import { JwtAuthGuard } from "../../auth/presentation/jwt-auth.guard";
import { Roles } from "../../auth/presentation/roles.decorator";
import { RolesGuard } from "../../auth/presentation/roles.guard";
import { SupportChannelType } from "../domain/support-channel";
import { CreateSupportChannelUseCase } from "../application/create-support-channel.use-case";
import { UpdateSupportChannelUseCase } from "../application/update-support-channel.use-case";
import { DeleteSupportChannelUseCase } from "../application/delete-support-channel.use-case";
import { ListSupportChannelsUseCase } from "../application/list-support-channels.use-case";

class CreateSupportChannelDto {
  @IsIn(["WHATSAPP", "TELEGRAM"]) type!: SupportChannelType;
  @IsString() @IsNotEmpty() handle!: string;
}

class UpdateSupportChannelDto {
  @IsOptional() @IsString() @IsNotEmpty() handle?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

@Controller("support-channels")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.SUPER_ADMIN)
export class SupportChannelsController {
  constructor(
    private readonly createSupportChannel: CreateSupportChannelUseCase,
    private readonly updateSupportChannel: UpdateSupportChannelUseCase,
    private readonly deleteSupportChannel: DeleteSupportChannelUseCase,
    private readonly listSupportChannels: ListSupportChannelsUseCase,
  ) {}

  @Get()
  list() {
    return this.listSupportChannels.execute();
  }

  @Post()
  create(@Body() dto: CreateSupportChannelDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.createSupportChannel.execute({ type: dto.type, handle: dto.handle, actorUserId: actor.id });
  }

  @Patch(":id")
  update(@Param("id") id: string, @Body() dto: UpdateSupportChannelDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.updateSupportChannel.execute({ id, handle: dto.handle, isActive: dto.isActive, actorUserId: actor.id });
  }

  @Delete(":id")
  delete(@Param("id") id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.deleteSupportChannel.execute(id, actor.id);
  }
}
```

`apps/api/src/modules/support/support.module.ts`:
```ts
import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module";
import { AuthModule } from "../auth/auth.module";
import { SUPPORT_CHANNEL_REPOSITORY } from "./domain/support-channel.repository";
import { PrismaSupportChannelRepository } from "./infrastructure/prisma-support-channel.repository";
import { CreateSupportChannelUseCase } from "./application/create-support-channel.use-case";
import { UpdateSupportChannelUseCase } from "./application/update-support-channel.use-case";
import { DeleteSupportChannelUseCase } from "./application/delete-support-channel.use-case";
import { ListSupportChannelsUseCase } from "./application/list-support-channels.use-case";
import { SupportChannelsController } from "./presentation/support-channels.controller";

@Module({
  imports: [AuditModule, AuthModule],
  controllers: [SupportChannelsController],
  providers: [
    { provide: SUPPORT_CHANNEL_REPOSITORY, useClass: PrismaSupportChannelRepository },
    CreateSupportChannelUseCase,
    UpdateSupportChannelUseCase,
    DeleteSupportChannelUseCase,
    ListSupportChannelsUseCase,
  ],
})
export class SupportModule {}
```

En `apps/api/src/app.module.ts`, importar y registrar `SupportModule` junto a `PrizesModule`.

`apps/api/src/modules/support/presentation/support-channels.e2e-spec.ts` — patrón estándar (usuario SUPER_ADMIN real, sin step-up):
```ts
import { Test } from "@nestjs/testing";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import request from "supertest";
import { Role } from "@verixc/shared";
import { AppModule } from "../../../app.module";
import { AccessTokenService } from "../../auth/infrastructure/access-token.service";
import { PrismaService } from "../../../core/prisma/prisma.service";

describe("SupportChannelsController (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let superAdminToken: string;
  let operatorToken: string;
  const createdIds: string[] = [];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    const accessTokenService = moduleRef.get(AccessTokenService);
    prisma = moduleRef.get(PrismaService);
    superAdminToken = accessTokenService.sign({ sub: "super-admin-1", role: Role.SUPER_ADMIN });
    operatorToken = accessTokenService.sign({ sub: "operator-1", role: Role.OPERATOR });
  });

  afterAll(async () => {
    await prisma.supportChannel.deleteMany({ where: { id: { in: createdIds } } }).catch(() => undefined);
    await app.close();
  });

  it("403 para Operador en POST /support-channels", async () => {
    const res = await request(app.getHttpServer())
      .post("/support-channels")
      .set("Authorization", `Bearer ${operatorToken}`)
      .send({ type: "WHATSAPP", handle: "50688887777" });
    expect(res.status).toBe(403);
  });

  it("flujo real: crea dos canales, activa uno, activar el otro desactiva atómicamente al primero", async () => {
    const first = await request(app.getHttpServer())
      .post("/support-channels").set("Authorization", `Bearer ${superAdminToken}`)
      .send({ type: "WHATSAPP", handle: "50688887777" });
    createdIds.push(first.body.id);
    const second = await request(app.getHttpServer())
      .post("/support-channels").set("Authorization", `Bearer ${superAdminToken}`)
      .send({ type: "TELEGRAM", handle: "verixc_soporte" });
    createdIds.push(second.body.id);

    await request(app.getHttpServer())
      .patch(`/support-channels/${first.body.id}`).set("Authorization", `Bearer ${superAdminToken}`)
      .send({ isActive: true });
    const activateSecond = await request(app.getHttpServer())
      .patch(`/support-channels/${second.body.id}`).set("Authorization", `Bearer ${superAdminToken}`)
      .send({ isActive: true });

    expect(activateSecond.body.isActive).toBe(true);
    const listRes = await request(app.getHttpServer())
      .get("/support-channels").set("Authorization", `Bearer ${superAdminToken}`);
    const activeOnes = listRes.body.filter((c: { isActive: boolean }) => c.isActive);
    expect(activeOnes).toHaveLength(1);
    expect(activeOnes[0].id).toBe(second.body.id);
  });

  it("DELETE /support-channels/:id elimina el canal", async () => {
    const created = await request(app.getHttpServer())
      .post("/support-channels").set("Authorization", `Bearer ${superAdminToken}`)
      .send({ type: "WHATSAPP", handle: "50611112222" });

    const res = await request(app.getHttpServer())
      .delete(`/support-channels/${created.body.id}`).set("Authorization", `Bearer ${superAdminToken}`);

    expect(res.status).toBe(200);
    const listRes = await request(app.getHttpServer())
      .get("/support-channels").set("Authorization", `Bearer ${superAdminToken}`);
    expect(listRes.body.map((c: { id: string }) => c.id)).not.toContain(created.body.id);
  });
});
```

Run: `set -a && source ../../.env && set +a && npx jest --config ./test/jest-e2e.json support-channels.e2e-spec --runInBand`
Expected: PASS.

- [ ] **Step 5: Regresión completa**

Run: `set -a && source ../../.env && set +a && npx jest --runInBand && npx jest --config ./test/jest-e2e.json --runInBand`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add apps/api/src/modules/support apps/api/src/app.module.ts
git commit -m "feat: add SupportModule with configurable support-channel CRUD"
```

---

### Task 9: Endpoint público `GET /public/support-channel`

**Files:**
- Create: `apps/api/src/modules/support/application/get-active-support-channel.use-case.ts` (+ `.spec.ts`)
- Create: `apps/api/src/modules/support/presentation/public-support-channel.controller.ts`
- Modify: `apps/api/src/modules/support/presentation/support-channels.e2e-spec.ts` (o crear un e2e-spec propio para la ruta pública)
- Modify: `apps/api/src/modules/support/support.module.ts`

Sin autenticación — endpoint de solo lectura, revisión simple.

**Interfaces:**
- Produce: `GET /public/support-channel` → `{ type, handle, link } | null`.

- [ ] **Step 1: Test que falla**

`apps/api/src/modules/support/application/get-active-support-channel.use-case.spec.ts`:
```ts
import { SupportChannelRepository } from "../domain/support-channel.repository";
import { GetActiveSupportChannelUseCase } from "./get-active-support-channel.use-case";

describe("GetActiveSupportChannelUseCase", () => {
  it("devuelve null si no hay ningún canal activo", async () => {
    const repository = { findActive: jest.fn().mockResolvedValue(null) } as unknown as SupportChannelRepository;
    const useCase = new GetActiveSupportChannelUseCase(repository);

    const result = await useCase.execute();

    expect(result).toBeNull();
  });

  it("devuelve type/handle/link del canal activo", async () => {
    const active = { id: "c1", type: "WHATSAPP" as const, handle: "50688887777", isActive: true, createdAt: new Date(), updatedAt: new Date() };
    const repository = { findActive: jest.fn().mockResolvedValue(active) } as unknown as SupportChannelRepository;
    const useCase = new GetActiveSupportChannelUseCase(repository);

    const result = await useCase.execute();

    expect(result).toEqual({ type: "WHATSAPP", handle: "50688887777", link: "https://wa.me/50688887777" });
  });
});
```

- [ ] **Step 2: Confirmar que falla**

Run: `set -a && source ../../.env && set +a && npx jest get-active-support-channel.use-case.spec --runInBand`
Expected: FAIL.

- [ ] **Step 3: Implementar**

`apps/api/src/modules/support/application/get-active-support-channel.use-case.ts`:
```ts
import { Inject, Injectable } from "@nestjs/common";
import { SupportChannelType } from "../domain/support-channel";
import { SUPPORT_CHANNEL_REPOSITORY, SupportChannelRepository } from "../domain/support-channel.repository";
import { buildSupportLink } from "../domain/support-link";

export interface ActiveSupportChannelView {
  type: SupportChannelType;
  handle: string;
  link: string;
}

@Injectable()
export class GetActiveSupportChannelUseCase {
  constructor(@Inject(SUPPORT_CHANNEL_REPOSITORY) private readonly repository: SupportChannelRepository) {}

  async execute(): Promise<ActiveSupportChannelView | null> {
    const active = await this.repository.findActive();
    if (!active) return null;
    return { type: active.type, handle: active.handle, link: buildSupportLink(active.type, active.handle) };
  }
}
```

- [ ] **Step 4: Confirmar que pasa**

Run: `set -a && source ../../.env && set +a && npx jest get-active-support-channel.use-case.spec --runInBand`
Expected: PASS.

- [ ] **Step 5: Endpoint + wiring**

`apps/api/src/modules/support/presentation/public-support-channel.controller.ts`:
```ts
import { Controller, Get } from "@nestjs/common";
import { GetActiveSupportChannelUseCase } from "../application/get-active-support-channel.use-case";

@Controller("public/support-channel")
export class PublicSupportChannelController {
  constructor(private readonly getActiveSupportChannel: GetActiveSupportChannelUseCase) {}

  @Get()
  get() {
    return this.getActiveSupportChannel.execute();
  }
}
```

En `apps/api/src/modules/support/support.module.ts`, agregar `GetActiveSupportChannelUseCase` a `providers` y `PublicSupportChannelController` a `controllers`.

- [ ] **Step 6: e2e real**

Agregar a `support-channels.e2e-spec.ts` (reutiliza el `beforeAll`/`afterAll` ya existentes):
```ts
  it("GET /public/support-channel devuelve null sin canal activo, y el link correcto cuando hay uno activo", async () => {
    const before = await request(app.getHttpServer()).get("/public/support-channel");
    expect(before.status).toBe(200);
    expect(before.body).toBeNull();

    const created = await request(app.getHttpServer())
      .post("/support-channels").set("Authorization", `Bearer ${superAdminToken}`)
      .send({ type: "WHATSAPP", handle: "50677776666" });
    createdIds.push(created.body.id);
    await request(app.getHttpServer())
      .patch(`/support-channels/${created.body.id}`).set("Authorization", `Bearer ${superAdminToken}`)
      .send({ isActive: true });

    const after = await request(app.getHttpServer()).get("/public/support-channel");
    expect(after.status).toBe(200);
    expect(after.body).toEqual({ type: "WHATSAPP", handle: "50677776666", link: "https://wa.me/50677776666" });
  });
```

Run: `set -a && source ../../.env && set +a && npx jest --config ./test/jest-e2e.json support-channels.e2e-spec --runInBand`
Expected: PASS.

- [ ] **Step 7: Regresión completa del backend (cierra todo el backend de Módulo 6)**

Run: `set -a && source ../../.env && set +a && npx jest --runInBand && npx jest --config ./test/jest-e2e.json --runInBand`
Expected: PASS. Confirmar también `git status apps/api/src/modules/lottery/` vacío (Tarea 6/7 no debieron tocarlo) y `git status apps/api/src/modules/payments/` mostrando solo el borrado de la Tarea 3 (nada más).

- [ ] **Step 8: Commit**

```bash
git add apps/api/src/modules/support
git commit -m "feat: add public support-channel endpoint"
```

---

### Task 10: Frontend — `EventFormScreen` reemplaza el input único de wallet por el historial administrable

**Files:**
- Modify: `apps/web/src/shared/copy.ts`
- Modify: `apps/web/src/features/campaigns/EventFormScreen.tsx`
- Modify: `apps/web/src/features/campaigns/EventFormScreen.test.tsx`

**Nota de convención de testing**: antes de escribir los tests nuevos, releer `EventFormScreen.test.tsx` completo — este archivo mezcla `.mockResolvedValueOnce` secuencial (tests simples) con `.mockImplementation` con branching por `path`/`options?.method` (tests de flujos con step-up), confirmar cuál usa cada test existente relacionado con wallet antes de decidir el patrón de los tests nuevos (mismo cuidado ya aplicado repetidamente en Módulo 5).

**Interfaces:**
- Consumes: `GET .../receiving-wallets`, `POST .../receiving-wallets`, `PATCH .../receiving-wallets/:id/activate`, `POST /auth/step-up/verify` (ya existente).

- [ ] **Step 1: Copy**

En `apps/web/src/shared/copy.ts`, dentro de `events`, **quitar** `saveWalletButton`, `savingWallet`, `walletSaved` (ligadas al flujo viejo de un solo PATCH, ya no aplican) y **agregar**:
```ts
    walletHistoryTitle: "Historial de wallets receptoras",
    addWalletButton: "Agregar wallet",
    newWalletAddressLabel: "Nueva dirección de wallet",
    newWalletLabelLabel: "Etiqueta (opcional)",
    activateWalletButton: "Activar",
    walletActiveBadge: "Activa",
    walletInactiveSince: (date: string) => `Inactiva desde ${date}`,
```
(`receivingWalletLabel`, `receivingWalletDisabledNote`, `stepUpTitle`, `stepUpCodeLabel`, `stepUpCancel`, `stepUpConfirm`, `stepUpInvalidCode`, `stepUpRateLimited`, `stepUpGenericError` se mantienen sin cambios — se siguen usando).

- [ ] **Step 2: Test que falla**

Reemplazar en `EventFormScreen.test.tsx` el test `"en modo edición, permite guardar la wallet vía el flujo de step-up"` y el test `"cancelar el modal de step-up a mitad de camino..."` (ambos ligados al endpoint viejo `PATCH .../receiving-wallet`, que ya no existe tras la Tarea 3) por estos nuevos, manteniendo el resto del archivo intacto:
```ts
  it("en modo edición, muestra el historial de wallets y permite agregar una nueva vía step-up", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string, options?: RequestInit) => {
      if (path === "/campaigns/c1/events/e1" && !options) {
        return Promise.resolve({
          id: "e1", campaignId: "c1", name: "Evento 1", prizeDescription: "100 USDT",
          eventDate: "2026-12-01T20:00:00.000Z", selectionMethod: "BLOCKCHAIN", digitCount: 3,
          numberPrice: 2, salesCutoffMinutes: 120, maxBuyersPerNumber: 5, receivingWalletAddress: null, lotteryName: null,
        });
      }
      if (path === "/campaigns/c1/events/e1/receiving-wallets" && !options) {
        return Promise.resolve([]);
      }
      if (path === "/auth/step-up/verify") return Promise.resolve({ stepUpToken: "step-up-token-123" });
      if (path === "/campaigns/c1/events/e1/receiving-wallets" && options?.method === "POST") {
        return Promise.resolve({ id: "wallet-1", eventId: "e1", address: "0x55d398326f99059fF775485246999027B3197955", label: null, isActive: true, createdAt: "2026-07-31T00:00:00.000Z", deactivatedAt: null });
      }
      throw new Error(`ruta no mockeada: ${path} ${options?.method ?? "GET"}`);
    });
    renderScreen("/campaigns/c1/events/e1/edit");
    const user = userEvent.setup();

    await waitFor(() => expect(screen.getByText(copy.events.walletHistoryTitle)).toBeInTheDocument());
    await user.type(screen.getByLabelText(copy.events.newWalletAddressLabel), "0x55d398326f99059fF775485246999027B3197955");
    await user.click(screen.getByRole("button", { name: copy.events.addWalletButton }));

    await waitFor(() => expect(screen.getByLabelText(/código de autenticación/i)).toBeInTheDocument());
    await user.type(screen.getByLabelText(/código de autenticación/i), "123456");
    await user.click(screen.getByRole("button", { name: copy.events.stepUpConfirm }));

    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith(
        "/campaigns/c1/events/e1/receiving-wallets",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ stepUpToken: "step-up-token-123", address: "0x55d398326f99059fF775485246999027B3197955", label: undefined }),
        }),
      ),
    );
  });

  it("muestra el historial existente con badge de activa, y permite activar una wallet inactiva vía step-up", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string, options?: RequestInit) => {
      if (path === "/campaigns/c1/events/e1" && !options) {
        return Promise.resolve({
          id: "e1", campaignId: "c1", name: "Evento 1", prizeDescription: "100 USDT",
          eventDate: "2026-12-01T20:00:00.000Z", selectionMethod: "BLOCKCHAIN", digitCount: 3,
          numberPrice: 2, salesCutoffMinutes: 120, maxBuyersPerNumber: 5, receivingWalletAddress: "0xBBB", lotteryName: null,
        });
      }
      if (path === "/campaigns/c1/events/e1/receiving-wallets" && !options) {
        return Promise.resolve([
          { id: "wallet-active", eventId: "e1", address: "0xBBB", label: "Actual", isActive: true, createdAt: "2026-07-31T00:00:00.000Z", deactivatedAt: null },
          { id: "wallet-old", eventId: "e1", address: "0xAAA", label: "Antigua", isActive: false, createdAt: "2026-07-01T00:00:00.000Z", deactivatedAt: "2026-07-31T00:00:00.000Z" },
        ]);
      }
      if (path === "/auth/step-up/verify") return Promise.resolve({ stepUpToken: "step-up-token-456" });
      if (path === "/campaigns/c1/events/e1/receiving-wallets/wallet-old/activate" && options?.method === "PATCH") {
        return Promise.resolve({ id: "wallet-old", eventId: "e1", address: "0xAAA", label: "Antigua", isActive: true, createdAt: "2026-07-01T00:00:00.000Z", deactivatedAt: null });
      }
      throw new Error(`ruta no mockeada: ${path} ${options?.method ?? "GET"}`);
    });
    renderScreen("/campaigns/c1/events/e1/edit");
    const user = userEvent.setup();

    await waitFor(() => expect(screen.getByText("0xBBB")).toBeInTheDocument());
    expect(screen.getByText(copy.events.walletActiveBadge)).toBeInTheDocument();
    expect(screen.getByText("0xAAA")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: copy.events.activateWalletButton }));
    await waitFor(() => expect(screen.getByLabelText(/código de autenticación/i)).toBeInTheDocument());
    await user.type(screen.getByLabelText(/código de autenticación/i), "123456");
    await user.click(screen.getByRole("button", { name: copy.events.stepUpConfirm }));

    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith(
        "/campaigns/c1/events/e1/receiving-wallets/wallet-old/activate",
        expect.objectContaining({ method: "PATCH", body: JSON.stringify({ stepUpToken: "step-up-token-456" }) }),
      ),
    );
  });
```

También actualizar el test `"el campo de wallet se habilita al entrar a editar un evento recién creado"` — cambiar la aserción final de `toBeEnabled()` sobre un input de wallet (que ya no existe) por una que confirme que la sección de historial es visible/consultable en modo edición:
```ts
    renderScreen("/campaigns/c1/events/e1/edit");
    await waitFor(() => expect(screen.getByText(copy.events.walletHistoryTitle)).toBeInTheDocument());
```
(agregando al mock de ese test la ruta `"/campaigns/c1/events/e1/receiving-wallets"` devolviendo `[]`).

- [ ] **Step 3: Confirmar que falla**

Run: `cd apps/web && npx vitest run src/features/campaigns/EventFormScreen.test.tsx`
Expected: FAIL — la sección de historial no existe todavía.

- [ ] **Step 4: Implementar**

En `EventFormScreen.tsx`, reemplazar el bloque completo de estado/mutación/JSX de wallet (todo lo relacionado a `walletInput`, `walletSaved`, `walletError`, `saveWalletMutation`, y su formulario/sección en el JSX) por:

Interfaz nueva (junto a `interface Event`):
```ts
interface ReceivingWallet {
  id: string;
  address: string;
  label: string | null;
  isActive: boolean;
  createdAt: string;
  deactivatedAt: string | null;
}
```

Estado y queries (reemplaza `walletInput`/`walletSaved`/`walletError`):
```ts
  const [newWalletAddress, setNewWalletAddress] = useState("");
  const [newWalletLabel, setNewWalletLabel] = useState("");
  const [pendingWalletAction, setPendingWalletAction] = useState<{ kind: "add" } | { kind: "activate"; walletId: string } | null>(null);

  const walletsQuery = useQuery({
    queryKey: ["campaigns", campaignId, "events", eventId, "receiving-wallets"],
    queryFn: () => apiFetch<ReceivingWallet[]>(`/campaigns/${campaignId}/events/${eventId}/receiving-wallets`),
    enabled: isEditing,
  });
```
(quitar el `useEffect` que hacía `setWalletSaved(event.receivingWalletAddress); setWalletInput(...)` — ya no hay estado espejo local que precargar, el historial se lee directo de `walletsQuery`).

Mutación (reemplaza `saveWalletMutation`):
```ts
  const walletActionMutation = useMutation({
    mutationFn: async () => {
      const { stepUpToken } = await apiFetch<{ stepUpToken: string }>("/auth/step-up/verify", {
        method: "POST", body: JSON.stringify({ code: stepUpCode }),
      });
      if (pendingWalletAction?.kind === "add") {
        return apiFetch(`/campaigns/${campaignId}/events/${eventId}/receiving-wallets`, {
          method: "POST", body: JSON.stringify({ stepUpToken, address: newWalletAddress, label: newWalletLabel || undefined }),
        });
      }
      return apiFetch(`/campaigns/${campaignId}/events/${eventId}/receiving-wallets/${pendingWalletAction!.walletId}/activate`, {
        method: "PATCH", body: JSON.stringify({ stepUpToken }),
      });
    },
    onSuccess: () => {
      setShowStepUpModal(false); setStepUpCode(""); setStepUpError(null); setPendingWalletAction(null);
      setNewWalletAddress(""); setNewWalletLabel("");
      queryClient.invalidateQueries({ queryKey: ["campaigns", campaignId, "events", eventId, "receiving-wallets"] });
    },
    onError: (error) => {
      const kind = classifyStepUpError(error);
      setStepUpError(kind === "invalid" ? copy.events.stepUpInvalidCode : kind === "rate-limited" ? copy.events.stepUpRateLimited : copy.events.stepUpGenericError);
    },
  });

  function handleOpenAddWallet(event: FormEvent) {
    event.preventDefault();
    if (!newWalletAddress.trim()) return;
    setPendingWalletAction({ kind: "add" });
    setShowStepUpModal(true);
  }

  function handleActivateWallet(walletId: string) {
    setPendingWalletAction({ kind: "activate", walletId });
    setShowStepUpModal(true);
  }
```
(el `showStepUpModal`/`stepUpCode`/`stepUpError` existentes se reutilizan tal cual — ya estaban en el componente para el flujo viejo; el `handleStepUpSubmit`/`handleCancelStepUp` existentes también se reutilizan sin cambios, solo que ahora disparan `walletActionMutation` en vez de `saveWalletMutation`).

JSX — reemplaza la sección `<div className="mt-6 max-w-lg">...wallet...</div>` completa por:
```tsx
      <div className="mt-6 max-w-lg">
        <h2 className="mb-2 text-sm font-semibold text-text-primary">{copy.events.walletHistoryTitle}</h2>
        {!isEditing && <p className="mb-2 text-xs text-text-secondary">{copy.events.receivingWalletDisabledNote}</p>}
        {isEditing && (
          <>
            <ul className="mb-4 space-y-2">
              {walletsQuery.data?.map((wallet) => (
                <li key={wallet.id} className="flex items-center justify-between rounded bg-surface-secondary p-2 text-sm">
                  <div>
                    <p className="text-text-primary">{wallet.address}{wallet.label ? ` — ${wallet.label}` : ""}</p>
                    <p className="text-xs text-text-secondary">
                      {wallet.isActive ? copy.events.walletActiveBadge : copy.events.walletInactiveSince(new Date(wallet.deactivatedAt!).toLocaleString())}
                    </p>
                  </div>
                  {!wallet.isActive && (
                    <button onClick={() => handleActivateWallet(wallet.id)} className="text-sm text-brand-primary">
                      {copy.events.activateWalletButton}
                    </button>
                  )}
                </li>
              ))}
            </ul>
            <form onSubmit={handleOpenAddWallet} className="space-y-2">
              <label className="mb-1 block text-sm text-text-secondary" htmlFor="newWalletAddress">{copy.events.newWalletAddressLabel}</label>
              <input
                id="newWalletAddress" value={newWalletAddress} onChange={(e) => setNewWalletAddress(e.target.value)}
                className="w-full rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
              />
              <label className="mb-1 block text-sm text-text-secondary" htmlFor="newWalletLabel">{copy.events.newWalletLabelLabel}</label>
              <input
                id="newWalletLabel" value={newWalletLabel} onChange={(e) => setNewWalletLabel(e.target.value)}
                className="w-full rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
              />
              <button type="submit" className="rounded border border-white/10 px-4 py-2 text-sm text-text-primary">
                {copy.events.addWalletButton}
              </button>
            </form>
          </>
        )}
      </div>
```

El modal de step-up existente (`{showStepUpModal && (...)}`) se mantiene sin cambios estructurales — sigue llamando a `handleStepUpSubmit`, que ahora dispara `walletActionMutation.mutate()` en vez de `saveWalletMutation.mutate()` (actualizar esa única línea dentro de `handleStepUpSubmit`).

- [ ] **Step 5: Confirmar que pasa**

Run: `npx vitest run src/features/campaigns/EventFormScreen.test.tsx`
Expected: PASS.

- [ ] **Step 6: Regresión completa de frontend**

Run: `npx vitest run`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add apps/web/src/shared/copy.ts apps/web/src/features/campaigns/EventFormScreen.tsx apps/web/src/features/campaigns/EventFormScreen.test.tsx
git commit -m "feat: replace single receiving-wallet input with full history UI in EventFormScreen"
```

---

### Task 11: Frontend — `CampaignDetailScreen` sección "Ganadores" con registro de entrega

**Files:**
- Modify: `apps/web/src/shared/copy.ts`
- Modify: `apps/web/src/features/campaigns/CampaignDetailScreen.tsx`
- Modify: `apps/web/src/features/campaigns/CampaignDetailScreen.test.tsx`

**Nota**: esta sección es method-agnóstica (BLOCKCHAIN o LOTTERY) — a diferencia de `EventDrawSection` (Módulo 5, exclusiva de LOTTERY para el formulario de registro manual del *resultado* del sorteo, que sigue sin cambios), esta nueva sección `PrizeDeliverySection` solo depende de que el evento esté `FINALIZADA` (ya tiene ganador determinado, por cualquier método) — se agrega como componente hermano, no reemplaza nada de Módulo 5.

**Interfaces:**
- Consumes: `GET .../draw/winners` (Tarea 6), `POST .../draw/winners/:id/delivery` (Tarea 7).

- [ ] **Step 1: Copy**

En `apps/web/src/shared/copy.ts`, agregar un namespace nuevo `prizes` (junto a `lottery`):
```ts
  prizes: {
    winnersTitle: "Ganadores",
    winnerNumbersLabel: "Números ganadores",
    registerDeliveryButton: "Registrar entrega",
    destinationWalletLabel: "Wallet destino del ganador",
    deliveryTxHashLabel: "Hash de la transacción de entrega",
    deliveredAtDateLabel: "Fecha de entrega",
    deliveredAtTimeLabel: "Hora de entrega",
    submitButton: "Continuar",
    stepUpTitle: "Confirma tu identidad para registrar la entrega",
    stepUpCodeLabel: "Código de autenticación",
    stepUpCancel: "Cancelar",
    stepUpConfirm: "Confirmar",
    stepUpInvalidCode: "Código inválido.",
    stepUpRateLimited: "Demasiados intentos, espera un minuto e intenta de nuevo.",
    stepUpGenericError: "Ocurrió un error, intenta de nuevo.",
    deliveredSummary: (wallet: string, txHash: string) => `Entregado a ${wallet} — tx: ${txHash}`,
  },
```

- [ ] **Step 2: Test que falla**

Releer `CampaignDetailScreen.test.tsx` completo antes de escribir (ya se confirmó en Módulo 5 que usa `.mockResolvedValueOnce` secuencial para casos simples y `.mockImplementation` con branching por `path`/`options?.method` para flujos con step-up — confirmar que sigue siendo así). Agregar:
```ts
  const finalizedEvent = {
    id: "e1", name: "Evento finalizado", status: "FINALIZADA",
    eventDate: new Date(Date.now() - 60_000).toISOString(), selectionMethod: "BLOCKCHAIN", lotteryName: null,
  };

  it("muestra los ganadores de un evento FINALIZADA con su contacto, y permite registrar la entrega vía step-up", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string, options?: RequestInit) => {
      if (path === "/campaigns/c1" && !options) return Promise.resolve(campaign);
      if (path === "/campaigns/c1/events") return Promise.resolve([finalizedEvent]);
      if (path === "/campaigns/c1/events/e1/draw/winners" && !options) {
        return Promise.resolve([{
          eventDrawWinnerId: "winner-1", orderId: "order-1", publicName: "Ana Pérez", whatsapp: "+50688887777",
          telegram: null, email: null, quantity: 1, numbers: [7], delivery: null,
        }]);
      }
      if (path === "/auth/step-up/verify") return Promise.resolve({ stepUpToken: "step-up-token-real" });
      if (path === "/campaigns/c1/events/e1/draw/winners/winner-1/delivery" && options?.method === "POST") {
        return Promise.resolve({ id: "delivery-1" });
      }
      return Promise.reject(new Error(`ruta no mockeada en el test: ${path} ${options?.method ?? "GET"}`));
    });
    const user = userEvent.setup();
    renderScreen();

    await waitFor(() => expect(screen.getByText("Ana Pérez")).toBeInTheDocument());
    expect(screen.getByText(/\+50688887777/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: copy.prizes.registerDeliveryButton }));
    await user.type(screen.getByLabelText(copy.prizes.destinationWalletLabel), "0x1111111111111111111111111111111111111111");
    await user.type(screen.getByLabelText(copy.prizes.deliveryTxHashLabel), "0xrealhash");
    await user.type(screen.getByLabelText(copy.prizes.deliveredAtDateLabel), "2026-08-01");
    await user.type(screen.getByLabelText(copy.prizes.deliveredAtTimeLabel), "12:00");
    await user.click(screen.getByRole("button", { name: copy.prizes.submitButton }));

    await waitFor(() => expect(screen.getByText(copy.prizes.stepUpTitle)).toBeInTheDocument());
    await user.type(screen.getByLabelText(copy.prizes.stepUpCodeLabel), "123456");
    await user.click(screen.getByRole("button", { name: copy.prizes.stepUpConfirm }));

    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith(
      "/campaigns/c1/events/e1/draw/winners/winner-1/delivery",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          stepUpToken: "step-up-token-real", destinationWallet: "0x1111111111111111111111111111111111111111",
          deliveryTxHash: "0xrealhash", deliveredAt: new Date("2026-08-01T12:00").toISOString(),
        }),
      }),
    ));
  });

  it("muestra el resumen de solo lectura cuando la entrega ya está registrada, sin el botón", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce(campaign)
      .mockResolvedValueOnce([finalizedEvent])
      .mockResolvedValueOnce([{
        eventDrawWinnerId: "winner-1", orderId: "order-1", publicName: "Ana Pérez", whatsapp: "+50688887777",
        telegram: null, email: null, quantity: 1, numbers: [7],
        delivery: { destinationWallet: "0x1111111111111111111111111111111111111111", deliveryTxHash: "0xrealhash", deliveredAt: "2026-08-01T12:00:00.000Z" },
      }]);
    renderScreen();

    await waitFor(() => expect(screen.getByText(copy.prizes.deliveredSummary("0x1111111111111111111111111111111111111111", "0xrealhash"))).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: copy.prizes.registerDeliveryButton })).not.toBeInTheDocument();
  });
```

- [ ] **Step 3: Confirmar que falla**

Run: `npx vitest run src/features/campaigns/CampaignDetailScreen.test.tsx`
Expected: FAIL — la sección de ganadores no existe todavía.

- [ ] **Step 4: Implementar**

En `CampaignDetailScreen.tsx`, agregar la interfaz nueva y el componente `PrizeDeliverySection` (antes de `CampaignDetailScreen`, junto a `EventDrawSection`):
```ts
interface PrizeDeliveryWinner {
  eventDrawWinnerId: string;
  orderId: string;
  publicName: string;
  whatsapp: string;
  telegram: string | null;
  email: string | null;
  quantity: number;
  numbers: number[];
  delivery: { destinationWallet: string; deliveryTxHash: string; deliveredAt: string } | null;
}
```

```tsx
function PrizeDeliverySection({ campaignId, event }: { campaignId: string; event: EventSummary }) {
  const queryClient = useQueryClient();
  const [registeringFor, setRegisteringFor] = useState<string | null>(null);
  const [destinationWallet, setDestinationWallet] = useState("");
  const [deliveryTxHash, setDeliveryTxHash] = useState("");
  const [deliveredAtDate, setDeliveredAtDate] = useState("");
  const [deliveredAtTime, setDeliveredAtTime] = useState("");
  const [showStepUpModal, setShowStepUpModal] = useState(false);
  const [stepUpCode, setStepUpCode] = useState("");
  const [stepUpError, setStepUpError] = useState<string | null>(null);

  const winnersQuery = useQuery({
    queryKey: ["campaigns", campaignId, "events", event.id, "draw", "winners"],
    queryFn: () => apiFetch<PrizeDeliveryWinner[]>(`/campaigns/${campaignId}/events/${event.id}/draw/winners`),
    enabled: event.status === "FINALIZADA",
  });

  const registerDeliveryMutation = useMutation({
    mutationFn: async () => {
      const { stepUpToken } = await apiFetch<{ stepUpToken: string }>("/auth/step-up/verify", {
        method: "POST", body: JSON.stringify({ code: stepUpCode }),
      });
      return apiFetch(`/campaigns/${campaignId}/events/${event.id}/draw/winners/${registeringFor}/delivery`, {
        method: "POST",
        body: JSON.stringify({
          stepUpToken, destinationWallet, deliveryTxHash,
          deliveredAt: new Date(`${deliveredAtDate}T${deliveredAtTime}`).toISOString(),
        }),
      });
    },
    onSuccess: () => {
      setShowStepUpModal(false); setStepUpCode(""); setStepUpError(null); setRegisteringFor(null);
      setDestinationWallet(""); setDeliveryTxHash(""); setDeliveredAtDate(""); setDeliveredAtTime("");
      queryClient.invalidateQueries({ queryKey: ["campaigns", campaignId, "events", event.id, "draw", "winners"] });
    },
    onError: (error) => {
      const kind = classifyStepUpError(error);
      setStepUpError(kind === "invalid" ? copy.prizes.stepUpInvalidCode : kind === "rate-limited" ? copy.prizes.stepUpRateLimited : copy.prizes.stepUpGenericError);
    },
  });

  if (event.status !== "FINALIZADA") return null;
  const winners = winnersQuery.data;
  if (!winners || winners.length === 0) return null;

  return (
    <div className="mt-2">
      <h3 className="text-xs font-semibold text-text-secondary">{copy.prizes.winnersTitle}</h3>
      <ul className="space-y-2">
        {winners.map((winner) => (
          <li key={winner.eventDrawWinnerId} className="rounded bg-surface p-2 text-xs">
            <p className="text-text-primary">
              {winner.publicName} — {copy.prizes.winnerNumbersLabel}: {winner.numbers.join(", ")}
            </p>
            <p className="text-text-secondary">
              {winner.whatsapp}{winner.telegram ? ` · ${winner.telegram}` : ""}{winner.email ? ` · ${winner.email}` : ""}
            </p>
            {winner.delivery ? (
              <p className="mt-1 text-text-secondary">{copy.prizes.deliveredSummary(winner.delivery.destinationWallet, winner.delivery.deliveryTxHash)}</p>
            ) : registeringFor === winner.eventDrawWinnerId ? (
              <div className="mt-1 space-y-1">
                <label className="block text-text-secondary" htmlFor={`destinationWallet-${winner.eventDrawWinnerId}`}>{copy.prizes.destinationWalletLabel}</label>
                <input
                  id={`destinationWallet-${winner.eventDrawWinnerId}`} value={destinationWallet}
                  onChange={(e) => setDestinationWallet(e.target.value)}
                  className="w-full rounded border border-white/10 bg-surface-secondary px-2 py-1 text-text-primary"
                />
                <label className="block text-text-secondary" htmlFor={`deliveryTxHash-${winner.eventDrawWinnerId}`}>{copy.prizes.deliveryTxHashLabel}</label>
                <input
                  id={`deliveryTxHash-${winner.eventDrawWinnerId}`} value={deliveryTxHash}
                  onChange={(e) => setDeliveryTxHash(e.target.value)}
                  className="w-full rounded border border-white/10 bg-surface-secondary px-2 py-1 text-text-primary"
                />
                <label className="block text-text-secondary" htmlFor={`deliveredAtDate-${winner.eventDrawWinnerId}`}>{copy.prizes.deliveredAtDateLabel}</label>
                <input
                  id={`deliveredAtDate-${winner.eventDrawWinnerId}`} type="date" value={deliveredAtDate}
                  onChange={(e) => setDeliveredAtDate(e.target.value)}
                  className="w-full rounded border border-white/10 bg-surface-secondary px-2 py-1 text-text-primary"
                />
                <label className="block text-text-secondary" htmlFor={`deliveredAtTime-${winner.eventDrawWinnerId}`}>{copy.prizes.deliveredAtTimeLabel}</label>
                <input
                  id={`deliveredAtTime-${winner.eventDrawWinnerId}`} type="time" value={deliveredAtTime}
                  onChange={(e) => setDeliveredAtTime(e.target.value)}
                  className="w-full rounded border border-white/10 bg-surface-secondary px-2 py-1 text-text-primary"
                />
                <button
                  onClick={() => setShowStepUpModal(true)}
                  className="rounded bg-brand-gradient px-3 py-1 text-xs font-semibold text-white"
                >
                  {copy.prizes.submitButton}
                </button>
              </div>
            ) : (
              <button onClick={() => setRegisteringFor(winner.eventDrawWinnerId)} className="mt-1 text-brand-primary">
                {copy.prizes.registerDeliveryButton}
              </button>
            )}
          </li>
        ))}
      </ul>
      {showStepUpModal && (
        <div className="fixed inset-0 flex items-center justify-center bg-black/50 px-4">
          <form
            onSubmit={(e) => { e.preventDefault(); setStepUpError(null); registerDeliveryMutation.mutate(); }}
            className="w-full max-w-sm rounded-card bg-surface-secondary p-8"
          >
            <h2 className="mb-6 text-xl font-bold text-text-primary">{copy.prizes.stepUpTitle}</h2>
            <label className="mb-1 block text-sm text-text-secondary" htmlFor="prizeStepUpCode">{copy.prizes.stepUpCodeLabel}</label>
            <input
              id="prizeStepUpCode" value={stepUpCode} onChange={(e) => setStepUpCode(e.target.value)}
              className="mb-4 w-full rounded border border-white/10 bg-surface px-3 py-2 text-text-primary" required
            />
            {stepUpError && <p className="mb-4 text-sm text-warning">{stepUpError}</p>}
            <div className="flex gap-2">
              <button type="button" onClick={() => setShowStepUpModal(false)} className="w-full rounded border border-white/10 py-2 text-text-primary">
                {copy.prizes.stepUpCancel}
              </button>
              <button type="submit" disabled={registerDeliveryMutation.isPending} className="w-full rounded bg-brand-gradient py-2 font-semibold text-white">
                {copy.prizes.stepUpConfirm}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
```

En el `<li>` de cada evento, agregar `<PrizeDeliverySection campaignId={id!} event={event} />` junto a `<EventDrawSection campaignId={id!} event={event} />`.

- [ ] **Step 5: Confirmar que pasa**

Run: `npx vitest run src/features/campaigns/CampaignDetailScreen.test.tsx`
Expected: PASS.

- [ ] **Step 6: Regresión completa de frontend**

Run: `npx vitest run`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add apps/web/src/shared/copy.ts apps/web/src/features/campaigns/CampaignDetailScreen.tsx apps/web/src/features/campaigns/CampaignDetailScreen.test.tsx
git commit -m "feat: add Ganadores section with prize delivery registration to CampaignDetailScreen"
```

---

### Task 12: Frontend — pantalla `SupportChannelsScreen` (nueva) + routing

**Files:**
- Modify: `apps/web/src/shared/copy.ts`
- Create: `apps/web/src/features/support/SupportChannelsScreen.tsx`
- Create: `apps/web/src/features/support/SupportChannelsScreen.test.tsx`
- Modify: `apps/web/src/app/AppRouter.tsx`
- Modify: `apps/web/src/shared/components/AppShell.tsx`

**Nota de convención**: antes de escribir, leer `apps/web/src/features/users/UsersScreen.tsx` y su `.test.tsx` completos — esta pantalla nueva sigue el mismo patrón visual y de testing (tabla + formulario de alta, `RequireRole` para restringir a SUPER_ADMIN, mismo estilo de mocks). Adaptar si el archivo real difiere de lo aquí descrito.

**Interfaces:**
- Consumes: `GET/POST/PATCH/DELETE /support-channels` (Tarea 8).

- [ ] **Step 1: Copy**

Agregar a `copy.prizes`... no, agregar un namespace nuevo `support` en `copy.ts`:
```ts
  support: {
    title: "Canales de soporte",
    typeLabel: "Tipo",
    handleLabel: "Número / usuario",
    createButton: "Agregar canal",
    activateButton: "Activar",
    deactivateButton: "Desactivar",
    deleteButton: "Eliminar",
    deleteConfirm: "¿Eliminar este canal de soporte? Esta acción no se puede deshacer.",
    activeBadge: "Activo",
    typeNames: { WHATSAPP: "WhatsApp", TELEGRAM: "Telegram" } as Record<string, string>,
  },
```

- [ ] **Step 2: Test que falla**

`apps/web/src/features/support/SupportChannelsScreen.test.tsx`:
```ts
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../shared/api/http-client", async () => {
  const actual = await vi.importActual<typeof import("../../shared/api/http-client")>("../../shared/api/http-client");
  return { ...actual, apiFetch: vi.fn() };
});

import { apiFetch } from "../../shared/api/http-client";
import { copy } from "../../shared/copy";
import { SupportChannelsScreen } from "./SupportChannelsScreen";

function renderScreen() {
  const queryClient = new QueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <SupportChannelsScreen />
    </QueryClientProvider>,
  );
}

describe("SupportChannelsScreen", () => {
  it("lista los canales existentes con su badge de activo", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce([
      { id: "c1", type: "WHATSAPP", handle: "50688887777", isActive: true },
      { id: "c2", type: "TELEGRAM", handle: "verixc_soporte", isActive: false },
    ]);
    renderScreen();

    await waitFor(() => expect(screen.getByText("50688887777")).toBeInTheDocument());
    expect(screen.getByText("verixc_soporte")).toBeInTheDocument();
    expect(screen.getByText(copy.support.activeBadge)).toBeInTheDocument();
  });

  it("crea un canal nuevo", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string, options?: RequestInit) => {
      if (path === "/support-channels" && !options) return Promise.resolve([]);
      if (path === "/support-channels" && options?.method === "POST") return Promise.resolve({ id: "c1", type: "WHATSAPP", handle: "50699998888", isActive: false });
      return Promise.reject(new Error(`ruta no mockeada: ${path} ${options?.method ?? "GET"}`));
    });
    const user = userEvent.setup();
    renderScreen();

    await waitFor(() => expect(screen.getByLabelText(copy.support.handleLabel)).toBeInTheDocument());
    await user.type(screen.getByLabelText(copy.support.handleLabel), "50699998888");
    await user.click(screen.getByRole("button", { name: copy.support.createButton }));

    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith(
      "/support-channels",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ type: "WHATSAPP", handle: "50699998888" }) }),
    ));
  });

  it("activar un canal inactivo llama al PATCH correcto", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string, options?: RequestInit) => {
      if (path === "/support-channels" && !options) return Promise.resolve([{ id: "c1", type: "TELEGRAM", handle: "verixc_soporte", isActive: false }]);
      if (path === "/support-channels/c1" && options?.method === "PATCH") return Promise.resolve({ id: "c1", type: "TELEGRAM", handle: "verixc_soporte", isActive: true });
      return Promise.reject(new Error(`ruta no mockeada: ${path} ${options?.method ?? "GET"}`));
    });
    const user = userEvent.setup();
    renderScreen();

    await waitFor(() => expect(screen.getByText("verixc_soporte")).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: copy.support.activateButton }));

    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith(
      "/support-channels/c1",
      expect.objectContaining({ method: "PATCH", body: JSON.stringify({ isActive: true }) }),
    ));
  });
});
```

- [ ] **Step 3: Confirmar que falla**

Run: `npx vitest run src/features/support/SupportChannelsScreen.test.tsx`
Expected: FAIL — el archivo no existe.

- [ ] **Step 4: Implementar**

`apps/web/src/features/support/SupportChannelsScreen.tsx`:
```tsx
import { FormEvent, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "../../shared/api/http-client";
import { copy } from "../../shared/copy";
import { AppShell } from "../../shared/components/AppShell";

type SupportChannelType = "WHATSAPP" | "TELEGRAM";

interface SupportChannel {
  id: string;
  type: SupportChannelType;
  handle: string;
  isActive: boolean;
}

export function SupportChannelsScreen() {
  const queryClient = useQueryClient();
  const channelsQuery = useQuery({ queryKey: ["support-channels"], queryFn: () => apiFetch<SupportChannel[]>("/support-channels") });

  const [type, setType] = useState<SupportChannelType>("WHATSAPP");
  const [handle, setHandle] = useState("");

  const createMutation = useMutation({
    mutationFn: () => apiFetch<SupportChannel>("/support-channels", { method: "POST", body: JSON.stringify({ type, handle }) }),
    onSuccess: () => { setHandle(""); queryClient.invalidateQueries({ queryKey: ["support-channels"] }); },
  });

  const activateMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/support-channels/${id}`, { method: "PATCH", body: JSON.stringify({ isActive: true }) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["support-channels"] }),
  });

  const deactivateMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/support-channels/${id}`, { method: "PATCH", body: JSON.stringify({ isActive: false }) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["support-channels"] }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/support-channels/${id}`, { method: "DELETE" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["support-channels"] }),
  });

  function handleCreate(event: FormEvent) {
    event.preventDefault();
    if (!handle.trim()) return;
    createMutation.mutate();
  }

  function handleDelete(id: string) {
    if (window.confirm(copy.support.deleteConfirm)) deleteMutation.mutate(id);
  }

  return (
    <AppShell>
      <h1 className="mb-6 text-xl font-bold text-text-primary">{copy.support.title}</h1>

      <ul className="mb-6 space-y-2">
        {channelsQuery.data?.map((channel) => (
          <li key={channel.id} className="flex items-center justify-between rounded bg-surface-secondary p-3">
            <div>
              <p className="text-text-primary">{copy.support.typeNames[channel.type]}: {channel.handle}</p>
              {channel.isActive && <p className="text-xs text-text-secondary">{copy.support.activeBadge}</p>}
            </div>
            <div className="flex gap-2">
              {!channel.isActive && (
                <button onClick={() => activateMutation.mutate(channel.id)} className="text-sm text-brand-primary">
                  {copy.support.activateButton}
                </button>
              )}
              {channel.isActive && (
                <button onClick={() => deactivateMutation.mutate(channel.id)} className="text-sm text-text-secondary">
                  {copy.support.deactivateButton}
                </button>
              )}
              <button onClick={() => handleDelete(channel.id)} className="text-sm text-danger">
                {copy.support.deleteButton}
              </button>
            </div>
          </li>
        ))}
      </ul>

      <form onSubmit={handleCreate} className="max-w-lg space-y-4">
        <div>
          <label className="mb-1 block text-sm text-text-secondary" htmlFor="type">{copy.support.typeLabel}</label>
          <select
            id="type" value={type} onChange={(e) => setType(e.target.value as SupportChannelType)}
            className="w-full rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
          >
            <option value="WHATSAPP">{copy.support.typeNames.WHATSAPP}</option>
            <option value="TELEGRAM">{copy.support.typeNames.TELEGRAM}</option>
          </select>
        </div>
        <div>
          <label className="mb-1 block text-sm text-text-secondary" htmlFor="handle">{copy.support.handleLabel}</label>
          <input
            id="handle" value={handle} onChange={(e) => setHandle(e.target.value)}
            className="w-full rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
          />
        </div>
        <button type="submit" className="rounded bg-brand-gradient px-4 py-2 text-sm font-semibold text-white">
          {copy.support.createButton}
        </button>
      </form>
    </AppShell>
  );
}
```

- [ ] **Step 5: Confirmar que pasa**

Run: `npx vitest run src/features/support/SupportChannelsScreen.test.tsx`
Expected: PASS.

- [ ] **Step 6: Routing**

En `apps/web/src/app/AppRouter.tsx`, agregar el import de `SupportChannelsScreen` y una ruta nueva `/support-channels`, siguiendo exactamente el mismo patrón de envoltura (`RequireRole` u otro guard de rol) que ya usa la ruta `/users` — leer esa ruta existente primero para replicar la envoltura exacta.

En `apps/web/src/shared/components/AppShell.tsx`, agregar un link de navegación "Canales de soporte" (nueva clave `copy.shell.supportChannelsLink` en `copy.ts`, valor `"Soporte"`) junto a los links existentes (`Usuarios`, `Campañas`, `Revisión de pagos`), visible solo para `SUPER_ADMIN` si el resto de los links ya siguen ese criterio (confirmar leyendo `AppShell.tsx` antes de asumir).

- [ ] **Step 7: Regresión completa de frontend**

Run: `npx vitest run`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add apps/web/src/shared/copy.ts apps/web/src/features/support apps/web/src/app/AppRouter.tsx apps/web/src/shared/components/AppShell.tsx
git commit -m "feat: add SupportChannelsScreen with routing and nav link"
```

---

### Task 13: Frontend — botón "Contactar soporte" en `PublicShell`

**Files:**
- Modify: `apps/web/src/shared/copy.ts`
- Modify: `apps/web/src/features/public/PublicShell.tsx`
- Modify: `apps/web/src/features/public/PublicShell.test.tsx` (crear si no existe — verificar primero con `find apps/web/src/features/public -iname "PublicShell.test.tsx"`)

**Interfaces:**
- Consumes: `GET /public/support-channel` (Tarea 9).

- [ ] **Step 1: Copy**

En `copy.public`, agregar:
```ts
    contactSupportButton: "Contactar soporte",
```

- [ ] **Step 2: Test que falla**

Leer `PublicShell.tsx` completo primero para confirmar su estructura real (envoltura de layout compartida por todas las pantallas públicas) antes de decidir dónde insertar el botón. Escribir/extender `PublicShell.test.tsx`:
```ts
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../shared/api/http-client", async () => {
  const actual = await vi.importActual<typeof import("../../shared/api/http-client")>("../../shared/api/http-client");
  return { ...actual, apiFetch: vi.fn() };
});

import { apiFetch } from "../../shared/api/http-client";
import { copy } from "../../shared/copy";
import { PublicShell } from "./PublicShell";

function renderShell() {
  const queryClient = new QueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <PublicShell><p>contenido</p></PublicShell>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("PublicShell — botón de soporte", () => {
  it("no muestra el botón si no hay ningún canal activo", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce(null);
    renderShell();

    await waitFor(() => expect(screen.getByText("contenido")).toBeInTheDocument());
    expect(screen.queryByText(copy.public.contactSupportButton)).not.toBeInTheDocument();
  });

  it("muestra el botón con el link correcto cuando hay un canal activo", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ type: "WHATSAPP", handle: "50688887777", link: "https://wa.me/50688887777" });
    renderShell();

    await waitFor(() => expect(screen.getByText(copy.public.contactSupportButton)).toBeInTheDocument());
    expect(screen.getByText(copy.public.contactSupportButton).closest("a")).toHaveAttribute("href", "https://wa.me/50688887777");
  });
});
```

- [ ] **Step 3: Confirmar que falla**

Run: `npx vitest run src/features/public/PublicShell.test.tsx`
Expected: FAIL.

- [ ] **Step 4: Implementar**

En `PublicShell.tsx`, agregar (adaptando la posición exacta al layout real del archivo — el patrón general es):
```tsx
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "../../shared/api/http-client";
import { copy } from "../../shared/copy";

interface ActiveSupportChannel {
  type: "WHATSAPP" | "TELEGRAM";
  handle: string;
  link: string;
}

// dentro del componente PublicShell, antes del return:
  const supportChannelQuery = useQuery({
    queryKey: ["public", "support-channel"],
    queryFn: () => apiFetch<ActiveSupportChannel | null>("/public/support-channel"),
  });

// en el JSX, agregar donde corresponda según el layout real (ej. junto al resto de elementos fijos del shell):
      {supportChannelQuery.data && (
        <a
          href={supportChannelQuery.data.link}
          target="_blank"
          rel="noreferrer"
          className="fixed bottom-4 right-4 rounded-full bg-brand-gradient px-4 py-2 text-sm font-semibold text-white shadow-lg"
        >
          {copy.public.contactSupportButton}
        </a>
      )}
```

- [ ] **Step 5: Confirmar que pasa**

Run: `npx vitest run src/features/public/PublicShell.test.tsx`
Expected: PASS.

- [ ] **Step 6: Regresión completa de frontend (cierra todo el frontend de Módulo 6)**

Run: `npx vitest run`
Expected: PASS.

- [ ] **Step 7: Verificación manual en el navegador**

Con el stack de desarrollo corriendo: agregar una wallet nueva a un evento y confirmar que aparece en el historial con badge "Activa"; activar una anterior y confirmar que la nueva queda inactiva; para un evento `FINALIZADA` con ganador, registrar una entrega y confirmar el resumen de solo lectura tras recargar; crear un canal de soporte, activarlo, y confirmar que el botón aparece en una pantalla pública real (`/participar/...`) con el link correcto.

- [ ] **Step 8: Commit**

```bash
git add apps/web/src/shared/copy.ts apps/web/src/features/public/PublicShell.tsx apps/web/src/features/public/PublicShell.test.tsx
git commit -m "feat: add dynamic Contactar soporte button to PublicShell"
```

---
