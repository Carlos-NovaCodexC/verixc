# Módulo 7 — Auditoría pública, API pública de verificación y PDF oficial: Plan de Implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Exponer públicamente (sin autenticación) los datos de auditoría que Módulos 2-6 ya producen — participantes, sorteo, ganador, entrega de premio, wallets — más un PDF oficial pre-sorteo con su SHA256 y una función de verificación de integridad, sin tocar código de Módulos 2-6 salvo un único enlace de descubrimiento en el frontend.

**Architecture:** Módulo NestJS nuevo y aislado, `apps/api/src/modules/public-audit/`, Clean Architecture por capas (domain/application/infrastructure/presentation). No importa `CampaignsModule`, `OrdersModule`, `LotteryModule`, `PaymentsModule` ni `PrizesModule` — lee `Campaign`/`Event`/`Order`/`OrderNumber`/`EventDraw`/`EventDrawWinner`/`PrizeDelivery`/`EventReceivingWallet`/`AuditLog` directamente vía Prisma propio, mismo patrón que `PrizesModule` (Módulo 6) ya estableció para leer `EventDrawWinner`/`Order` sin importar `LotteryModule`.

**Tech Stack:** NestJS + Prisma + Postgres (backend), `pdfkit` (generación de PDF, dependencia nueva), React + Vite + TanStack Query (frontend), Jest+supertest / Vitest+RTL (testing).

## Global Constraints

- Frontera de módulos (spec §2): cero cambios a código de Módulos 2-6, con una única excepción explícita y ya aprobada: un `<Link>` nuevo en `apps/web/src/features/public/PublicEventScreen.tsx` (Tarea 13). Ningún otro archivo de Módulos 2-6 se modifica.
- Migración Prisma segura sin TTY (CLAUDE.md §2.2): editar `schema.prisma` → generar SQL con `npx prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --shadow-database-url "$SHADOW_DATABASE_URL" --script` contra `verixc_shadow` (nunca contra la base de datos real) → escribir el archivo de migración a mano → aplicar con `npx prisma migrate deploy`.
- Rigor proporcional (CLAUDE.md §2.1): revisión simple en todo el módulo, salvo la Tarea 6 (`GetOrGenerateEventAuditReportUseCase` — concurrencia real) y la Tarea 10 (`VerifyPdfIntegrityUseCase` — falsos positivos de autenticidad), que llevan verificación adversarial real ejecutando el sistema.
- Privacidad (spec §5, §11): en ningún endpoint/pantalla/PDF de este módulo se expone `whatsapp`/`telegram`/`email` de ningún participante, ni siquiera del ganador. Solo `publicName` + números.
- Whitelist de `AuditLog` (spec §5.1): nunca se exponen `actorUserId`/`ip`/`userAgent` en la respuesta pública del historial de intentos.
- Sin checkpoint manual obligatorio de BSC Testnet (CLAUDE.md §9) — el módulo cierra con la suite automatizada en verde.

---

### Task 1: Migración aditiva — `EventAuditReport`

**Files:**
- Modify: `apps/api/prisma/schema.prisma`
- Create: `apps/api/prisma/migrations/<timestamp>_add_event_audit_report/migration.sql`

**Interfaces:**
- Produce: tabla `EventAuditReport` (`id`, `eventId` único, `pdfPath`, `pdfSha256` único, `participantCount`, `generatedAt`), relación 1:1 con `Event` vía `event.auditReport`.

- [ ] **Step 1: Editar `schema.prisma`**

Agregar el modelo nuevo (después de `EventReceivingWallet`, antes de `PrizeDelivery`, o al final del archivo — el orden no importa a Prisma):

```prisma
model EventAuditReport {
  id               String   @id @default(uuid())
  eventId          String   @unique
  event            Event    @relation(fields: [eventId], references: [id], onDelete: Cascade)
  pdfPath          String
  pdfSha256        String   @unique
  participantCount Int
  generatedAt      DateTime @default(now())
}
```

Agregar la relación inversa en `model Event` (junto a `receivingWallets EventReceivingWallet[]`, línea 144 actual):

```prisma
  orders           Order[]
  eventDraw        EventDraw?
  receivingWallets EventReceivingWallet[]
  auditReport      EventAuditReport?
```

- [ ] **Step 2: Generar el SQL contra la base shadow**

Run:
```bash
cd apps/api
set -a && source ../../.env && set +a
npx prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --shadow-database-url "$SHADOW_DATABASE_URL" --script > /tmp/event-audit-report-diff.sql
cat /tmp/event-audit-report-diff.sql
```
Expected: SQL que crea la tabla `EventAuditReport` con `CONSTRAINT "EventAuditReport_pkey" PRIMARY KEY ("id")`, dos índices únicos (`EventAuditReport_eventId_key`, `EventAuditReport_pdfSha256_key`), y la FK a `Event` con `ON DELETE CASCADE`. Ambas restricciones son expresables directamente en `schema.prisma` (a diferencia del índice parcial de Módulo 6) — no hace falta ningún SQL adicional escrito a mano.

- [ ] **Step 3: Escribir el archivo de migración**

Crear `apps/api/prisma/migrations/<timestamp>_add_event_audit_report/migration.sql` (usar el timestamp real del momento, formato `YYYYMMDDHHmmss`) con el contenido exacto generado en el Step 2:

```sql
-- CreateTable
CREATE TABLE "EventAuditReport" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "pdfPath" TEXT NOT NULL,
    "pdfSha256" TEXT NOT NULL,
    "participantCount" INTEGER NOT NULL,
    "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EventAuditReport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EventAuditReport_eventId_key" ON "EventAuditReport"("eventId");

-- CreateIndex
CREATE UNIQUE INDEX "EventAuditReport_pdfSha256_key" ON "EventAuditReport"("pdfSha256");

-- AddForeignKey
ALTER TABLE "EventAuditReport" ADD CONSTRAINT "EventAuditReport_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;
```

(Si el SQL real generado en el Step 2 difiere en algún detalle menor, usar el real — este es el resultado esperado, no una plantilla a copiar ciegamente sin comparar.)

- [ ] **Step 4: Aplicar la migración**

Run:
```bash
npx prisma migrate deploy
npx prisma generate
```
Expected: `1 migration found... Applied`. Confirmar que `npx prisma studio` o una consulta directa muestra la tabla `EventAuditReport` vacía.

- [ ] **Step 5: Commit**

```bash
git add apps/api/prisma
git commit -m "feat: add EventAuditReport model (additive migration)"
```

---

### Task 2: Dependencia `pdfkit` + generador de PDF (dominio puro)

**Files:**
- Modify: `apps/api/package.json`
- Create: `apps/api/src/modules/public-audit/domain/generate-audit-pdf.ts` (+ `.spec.ts`)

**Interfaces:**
- Produce: `AuditPdfParticipant { publicName: string; numbers: number[] }`, `AuditPdfData { campaignName, eventName, eventDate: Date, selectionMethod: "BLOCKCHAIN" | "LOTTERY", currency: string, numberPrice: number, participants: AuditPdfParticipant[] }`, `generateAuditPdf(data: AuditPdfData): Promise<Buffer>`.

- [ ] **Step 1: Instalar la dependencia**

Run:
```bash
cd apps/api && pnpm add pdfkit && pnpm add -D @types/pdfkit
```
(Ya aprobada explícitamente por el usuario durante el brainstorming — librería sin dependencias nativas pesadas, a diferencia de puppeteer.)

- [ ] **Step 2: Escribir el test que falla**

`apps/api/src/modules/public-audit/domain/generate-audit-pdf.spec.ts`:
```ts
import { generateAuditPdf } from "./generate-audit-pdf";

describe("generateAuditPdf", () => {
  it("produce un buffer con la firma mágica de PDF (%PDF)", async () => {
    const buffer = await generateAuditPdf({
      campaignName: "Festival Cripto", eventName: "Evento 1", eventDate: new Date("2026-12-01T20:00:00.000Z"),
      selectionMethod: "BLOCKCHAIN", currency: "USDT_BEP20", numberPrice: 2,
      participants: [{ publicName: "Ana Pérez", numbers: [7, 42] }],
    });

    expect(buffer.subarray(0, 4).toString("ascii")).toBe("%PDF");
    expect(buffer.length).toBeGreaterThan(0);
  });

  it("nunca incluye datos de contacto en el buffer generado (solo publicName viaja en la entrada)", async () => {
    const buffer = await generateAuditPdf({
      campaignName: "Festival Cripto", eventName: "Evento 1", eventDate: new Date("2026-12-01T20:00:00.000Z"),
      selectionMethod: "LOTTERY", currency: "USDC_BEP20", numberPrice: 1,
      participants: [{ publicName: "Beto Gómez", numbers: [3] }],
    });

    // AuditPdfParticipant no tiene campo whatsapp/telegram/email — la firma
    // de tipos ya impide pasarlos. Esta prueba confirma que el PDF se genera
    // igual sin ellos.
    expect(buffer.subarray(0, 4).toString("ascii")).toBe("%PDF");
  });
});
```

- [ ] **Step 3: Confirmar que falla**

Run: `set -a && source ../../.env && set +a && npx jest generate-audit-pdf.spec --runInBand`
Expected: FAIL — el módulo no existe.

- [ ] **Step 4: Implementar**

`apps/api/src/modules/public-audit/domain/generate-audit-pdf.ts`:
```ts
import PDFDocument from "pdfkit";

export interface AuditPdfParticipant {
  publicName: string;
  numbers: number[];
}

export interface AuditPdfData {
  campaignName: string;
  eventName: string;
  eventDate: Date;
  selectionMethod: "BLOCKCHAIN" | "LOTTERY";
  currency: string;
  numberPrice: number;
  participants: AuditPdfParticipant[];
}

export function generateAuditPdf(data: AuditPdfData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 50 });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    doc.fontSize(18).text(data.campaignName, { align: "center" });
    doc.fontSize(14).text(data.eventName, { align: "center" });
    doc.moveDown();
    doc.fontSize(10).text(`Fecha del evento: ${data.eventDate.toLocaleString("es")}`);
    doc.text(`Método de selección: ${data.selectionMethod === "BLOCKCHAIN" ? "Blockchain verificable" : "Lotería oficial"}`);
    doc.text(`Precio por número: ${data.numberPrice} ${data.currency}`);
    doc.moveDown();

    doc.fontSize(12).text("Participantes", { underline: true });
    doc.moveDown(0.5);
    data.participants.forEach((p) => {
      doc.fontSize(10).text(`${p.publicName} — números: ${p.numbers.join(", ")}`);
    });

    doc.moveDown();
    doc.fontSize(9).text(`Generado el ${new Date().toLocaleString("es")} — ${data.participants.length} participante(s).`);
    doc.text(
      "Incluye órdenes creadas antes del cierre de ventas de este evento y aprobadas, " +
      "independientemente de cuándo se validó el pago.",
    );

    doc.end();
  });
}
```

- [ ] **Step 5: Confirmar que pasa**

Run: `npx jest generate-audit-pdf.spec --runInBand`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add apps/api/package.json apps/api/pnpm-lock.yaml apps/api/src/modules/public-audit
git commit -m "feat: add pdfkit dependency and pure audit PDF generator"
```

---

### Task 3: `EventAuditReportRepository` + módulo NestJS inicial

**Files:**
- Create: `apps/api/src/modules/public-audit/domain/event-audit-report.ts`
- Create: `apps/api/src/modules/public-audit/domain/event-audit-report.repository.ts`
- Create: `apps/api/src/modules/public-audit/infrastructure/prisma-event-audit-report.repository.ts` (+ `.integration-spec.ts`)
- Create: `apps/api/src/modules/public-audit/public-audit.module.ts`
- Modify: `apps/api/src/app.module.ts`

**Interfaces:**
- Produce: `EventAuditReport { id, eventId, pdfPath, pdfSha256, participantCount, generatedAt: Date }`, `NewEventAuditReport { eventId, pdfPath, pdfSha256, participantCount }`, `EVENT_AUDIT_REPORT_REPOSITORY`, `EventAuditReportRepository { findByEventId, findByPdfSha256, create }`.

- [ ] **Step 1: Dominio**

`apps/api/src/modules/public-audit/domain/event-audit-report.ts`:
```ts
export interface EventAuditReport {
  id: string;
  eventId: string;
  pdfPath: string;
  pdfSha256: string;
  participantCount: number;
  generatedAt: Date;
}

export interface NewEventAuditReport {
  eventId: string;
  pdfPath: string;
  pdfSha256: string;
  participantCount: number;
}
```

`apps/api/src/modules/public-audit/domain/event-audit-report.repository.ts`:
```ts
import { EventAuditReport, NewEventAuditReport } from "./event-audit-report";

export const EVENT_AUDIT_REPORT_REPOSITORY = Symbol("EventAuditReportRepository");

export interface EventAuditReportRepository {
  findByEventId(eventId: string): Promise<EventAuditReport | null>;
  findByPdfSha256(pdfSha256: string): Promise<EventAuditReport | null>;
  create(input: NewEventAuditReport): Promise<EventAuditReport>;
}
```

- [ ] **Step 2: Test de integración que falla**

`apps/api/src/modules/public-audit/infrastructure/prisma-event-audit-report.repository.integration-spec.ts`:
```ts
import { PrismaService } from "../../../core/prisma/prisma.service";
import { PrismaEventAuditReportRepository } from "./prisma-event-audit-report.repository";

describe("PrismaEventAuditReportRepository (integración)", () => {
  let prisma: PrismaService;
  let repository: PrismaEventAuditReportRepository;
  let campaignId: string;
  const createdEventIds: string[] = [];

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaEventAuditReportRepository(prisma);
    const campaign = await prisma.campaign.create({
      data: { name: "Campaña audit report integración", description: "desc", currency: "USDT_BEP20", rules: "reglas" },
    });
    campaignId = campaign.id;
  });

  afterAll(async () => {
    await prisma.eventAuditReport.deleteMany({ where: { eventId: { in: createdEventIds } } }).catch(() => undefined);
    await prisma.event.deleteMany({ where: { id: { in: createdEventIds } } }).catch(() => undefined);
    await prisma.campaign.delete({ where: { id: campaignId } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  async function createEvent() {
    const event = await prisma.event.create({
      data: {
        campaignId, name: "Evento audit report", prizeDescription: "premio", eventDate: new Date(),
        selectionMethod: "BLOCKCHAIN", digitCount: 2, maxBuyersPerNumber: 1, numberPrice: 1, status: "ACTIVA",
      },
    });
    createdEventIds.push(event.id);
    return event;
  }

  it("create/findByEventId/findByPdfSha256 funcionan sobre Postgres real", async () => {
    const event = await createEvent();

    const created = await repository.create({
      eventId: event.id, pdfPath: `/uploads/events/${event.id}/audit-reports/x.pdf`,
      pdfSha256: "a".repeat(64), participantCount: 3,
    });

    const byEventId = await repository.findByEventId(event.id);
    const byHash = await repository.findByPdfSha256("a".repeat(64));

    expect(byEventId).toEqual(created);
    expect(byHash).toEqual(created);
  });

  it("findByEventId y findByPdfSha256 devuelven null si no existen", async () => {
    const notFoundById = await repository.findByEventId("00000000-0000-0000-0000-000000000000");
    const notFoundByHash = await repository.findByPdfSha256("f".repeat(64));

    expect(notFoundById).toBeNull();
    expect(notFoundByHash).toBeNull();
  });

  it("rechaza un segundo reporte para el mismo evento (unicidad real de eventId)", async () => {
    const event = await createEvent();
    await repository.create({
      eventId: event.id, pdfPath: `/uploads/events/${event.id}/audit-reports/x.pdf`,
      pdfSha256: "b".repeat(64), participantCount: 1,
    });

    await expect(
      repository.create({
        eventId: event.id, pdfPath: `/uploads/events/${event.id}/audit-reports/y.pdf`,
        pdfSha256: "c".repeat(64), participantCount: 2,
      }),
    ).rejects.toThrow();
  });
});
```

- [ ] **Step 3: Confirmar que falla**

Run: `set -a && source ../../.env && set +a && npx jest prisma-event-audit-report.repository.integration-spec --runInBand`
Expected: FAIL.

- [ ] **Step 4: Implementar**

`apps/api/src/modules/public-audit/infrastructure/prisma-event-audit-report.repository.ts`:
```ts
import { Inject, Injectable } from "@nestjs/common";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { EventAuditReport, NewEventAuditReport } from "../domain/event-audit-report";
import { EventAuditReportRepository } from "../domain/event-audit-report.repository";

@Injectable()
export class PrismaEventAuditReportRepository implements EventAuditReportRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async findByEventId(eventId: string): Promise<EventAuditReport | null> {
    return this.prisma.eventAuditReport.findUnique({ where: { eventId } });
  }

  async findByPdfSha256(pdfSha256: string): Promise<EventAuditReport | null> {
    return this.prisma.eventAuditReport.findUnique({ where: { pdfSha256 } });
  }

  async create(input: NewEventAuditReport): Promise<EventAuditReport> {
    return this.prisma.eventAuditReport.create({ data: input });
  }
}
```

- [ ] **Step 5: Confirmar que pasa**

Run: `npx jest prisma-event-audit-report.repository.integration-spec --runInBand`
Expected: PASS.

- [ ] **Step 6: Módulo NestJS inicial + registro en `app.module.ts`**

`apps/api/src/modules/public-audit/public-audit.module.ts`:
```ts
import { Module } from "@nestjs/common";
import { EVENT_AUDIT_REPORT_REPOSITORY } from "./domain/event-audit-report.repository";
import { PrismaEventAuditReportRepository } from "./infrastructure/prisma-event-audit-report.repository";

@Module({
  imports: [],
  controllers: [],
  providers: [
    { provide: EVENT_AUDIT_REPORT_REPOSITORY, useClass: PrismaEventAuditReportRepository },
  ],
})
export class PublicAuditModule {}
```

En `apps/api/src/app.module.ts`, agregar el import y registrarlo al final de `imports` (después de `SupportModule`, mismo orden cronológico ya usado):
```ts
import { PublicAuditModule } from "./modules/public-audit/public-audit.module";
```
```ts
    SupportModule,
    PublicAuditModule,
```

- [ ] **Step 7: Regresión completa**

Run: `npx jest --runInBand`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add apps/api/src/modules/public-audit apps/api/src/app.module.ts
git commit -m "feat: add EventAuditReportRepository and PublicAuditModule skeleton"
```

---

### Task 4: `LocalAuditPdfStorageService`

**Files:**
- Create: `apps/api/src/modules/public-audit/infrastructure/local-audit-pdf-storage.service.ts` (+ `.spec.ts`)
- Modify: `apps/api/src/modules/public-audit/public-audit.module.ts`

**Interfaces:**
- Produce: `LocalAuditPdfStorageService.saveAuditPdf(eventId: string, buffer: Buffer): Promise<string>` (devuelve la ruta pública, ej. `/uploads/events/{eventId}/audit-reports/{uuid}.pdf`).

- [ ] **Step 1: Test que falla**

`apps/api/src/modules/public-audit/infrastructure/local-audit-pdf-storage.service.spec.ts`:
```ts
import { readFile, rm } from "fs/promises";
import { join } from "path";
import { LocalAuditPdfStorageService } from "./local-audit-pdf-storage.service";

describe("LocalAuditPdfStorageService", () => {
  const service = new LocalAuditPdfStorageService();
  const eventId = "test-event-storage-id";

  afterAll(async () => {
    await rm(join(process.cwd(), process.env.UPLOADS_DIR ?? "uploads", "events", eventId), { recursive: true, force: true });
  });

  it("escribe el buffer a disco y devuelve una ruta pública con el patrón esperado", async () => {
    const buffer = Buffer.from("%PDF-1.4 contenido de prueba");

    const path = await service.saveAuditPdf(eventId, buffer);

    expect(path).toMatch(new RegExp(`^/uploads/events/${eventId}/audit-reports/[0-9a-f-]+\\.pdf$`));
    const filename = path.split("/").pop()!;
    const written = await readFile(
      join(process.cwd(), process.env.UPLOADS_DIR ?? "uploads", "events", eventId, "audit-reports", filename),
    );
    expect(written.equals(buffer)).toBe(true);
  });
});
```

- [ ] **Step 2: Confirmar que falla**

Run: `set -a && source ../../.env && set +a && npx jest local-audit-pdf-storage.service.spec --runInBand`
Expected: FAIL — el módulo no existe.

- [ ] **Step 3: Implementar**

`apps/api/src/modules/public-audit/infrastructure/local-audit-pdf-storage.service.ts`:
```ts
import { Injectable } from "@nestjs/common";
import { randomUUID } from "crypto";
import { mkdir, writeFile } from "fs/promises";
import { join } from "path";

@Injectable()
export class LocalAuditPdfStorageService {
  async saveAuditPdf(eventId: string, buffer: Buffer): Promise<string> {
    const uploadsRoot = join(process.cwd(), process.env.UPLOADS_DIR ?? "uploads", "events");
    const dir = join(uploadsRoot, eventId, "audit-reports");
    await mkdir(dir, { recursive: true });
    const filename = `${randomUUID()}.pdf`;
    await writeFile(join(dir, filename), buffer);
    return `/uploads/events/${eventId}/audit-reports/${filename}`;
  }
}
```

- [ ] **Step 4: Confirmar que pasa**

Run: `npx jest local-audit-pdf-storage.service.spec --runInBand`
Expected: PASS.

- [ ] **Step 5: Registrar en el módulo**

En `apps/api/src/modules/public-audit/public-audit.module.ts`, agregar el import y el provider:
```ts
import { LocalAuditPdfStorageService } from "./infrastructure/local-audit-pdf-storage.service";
```
```ts
  providers: [
    { provide: EVENT_AUDIT_REPORT_REPOSITORY, useClass: PrismaEventAuditReportRepository },
    LocalAuditPdfStorageService,
  ],
```

- [ ] **Step 6: Regresión completa**

Run: `npx jest --runInBand`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add apps/api/src/modules/public-audit
git commit -m "feat: add LocalAuditPdfStorageService"
```

---

### Task 5: `PublicAuditDataRepository` — agregación de lectura de Módulos 2-6

**Files:**
- Create: `apps/api/src/modules/public-audit/domain/public-audit-data.ts`
- Create: `apps/api/src/modules/public-audit/domain/public-audit-data.repository.ts`
- Create: `apps/api/src/modules/public-audit/infrastructure/prisma-public-audit-data.repository.ts` (+ `.integration-spec.ts`)
- Modify: `apps/api/src/modules/public-audit/public-audit.module.ts`

**Nota de frontera**: este archivo es el único punto de contacto con las tablas de Módulos 2-6 (`Campaign`, `Event`, `Order`, `OrderNumber`, `EventDraw`, `EventDrawWinner`, `PrizeDelivery`, `EventReceivingWallet`) — todo vía Prisma propio, sin importar ningún módulo de esos. `AuditLog` (historial de intentos) se cubre en la Tarea 7, separado por su propia preocupación de privacidad.

**Interfaces:**
- Produce: `EventForAudit`, `AuditParticipant`, `DrawResultForAudit`, `WinnerForAudit`, `PrizeDeliveryForAudit`, `ReceivingWalletForAudit`, `PUBLIC_AUDIT_DATA_REPOSITORY`, `PublicAuditDataRepository { findEventForAudit, listApprovedParticipantsBeforeCutoff, countApprovedParticipantsLive, findDrawResult, findWinner, findPrizeDelivery, listReceivingWallets }`.

- [ ] **Step 1: Dominio**

`apps/api/src/modules/public-audit/domain/public-audit-data.ts`:
```ts
export interface EventForAudit {
  id: string;
  campaignId: string;
  campaignName: string;
  eventName: string;
  eventDate: Date;
  salesCutoffMinutes: number;
  selectionMethod: "BLOCKCHAIN" | "LOTTERY";
  currency: string;
  numberPrice: number;
  digitCount: number;
}

export interface AuditParticipant {
  publicName: string;
  numbers: number[];
}

export interface DrawResultForAudit {
  method: "BLOCKCHAIN" | "LOTTERY";
  status: "PENDIENTE" | "SIN_GANADOR_REINTENTANDO" | "COMPLETADO";
  winningNumber: string | null;
  blockNumber: string | null;
  blockHash: string | null;
  sha256Hash: string | null;
  lotteryName: string | null;
  officialUrl: string | null;
  screenshotUrl: string | null;
}

export interface WinnerForAudit {
  eventDrawWinnerId: string;
  publicName: string;
  numbers: number[];
  quantity: number;
}

export interface PrizeDeliveryForAudit {
  destinationWallet: string;
  deliveryTxHash: string;
  deliveredAt: Date;
}

export interface ReceivingWalletForAudit {
  address: string;
  label: string | null;
  isActive: boolean;
  createdAt: Date;
  deactivatedAt: Date | null;
}
```

`apps/api/src/modules/public-audit/domain/public-audit-data.repository.ts`:
```ts
import {
  AuditParticipant, DrawResultForAudit, EventForAudit, PrizeDeliveryForAudit, ReceivingWalletForAudit, WinnerForAudit,
} from "./public-audit-data";

export const PUBLIC_AUDIT_DATA_REPOSITORY = Symbol("PublicAuditDataRepository");

export interface PublicAuditDataRepository {
  findEventForAudit(eventId: string): Promise<EventForAudit | null>;
  listApprovedParticipantsBeforeCutoff(eventId: string, cutoffAt: Date): Promise<AuditParticipant[]>;
  countApprovedParticipantsLive(eventId: string): Promise<number>;
  findDrawResult(eventId: string): Promise<DrawResultForAudit | null>;
  findWinner(eventId: string): Promise<WinnerForAudit | null>;
  findPrizeDelivery(eventDrawWinnerId: string): Promise<PrizeDeliveryForAudit | null>;
  listReceivingWallets(eventId: string): Promise<ReceivingWalletForAudit[]>;
}
```

- [ ] **Step 2: Test de integración que falla**

`apps/api/src/modules/public-audit/infrastructure/prisma-public-audit-data.repository.integration-spec.ts`:
```ts
import { PrismaService } from "../../../core/prisma/prisma.service";
import { PrismaPublicAuditDataRepository } from "./prisma-public-audit-data.repository";

describe("PrismaPublicAuditDataRepository (integración)", () => {
  let prisma: PrismaService;
  let repository: PrismaPublicAuditDataRepository;
  let campaignId: string;
  const createdEventIds: string[] = [];

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaPublicAuditDataRepository(prisma);
    const campaign = await prisma.campaign.create({
      data: { name: "Campaña public-audit-data integración", description: "desc", currency: "USDT_BEP20", rules: "reglas" },
    });
    campaignId = campaign.id;
  });

  afterAll(async () => {
    await prisma.order.deleteMany({ where: { eventId: { in: createdEventIds } } }).catch(() => undefined);
    await prisma.event.deleteMany({ where: { id: { in: createdEventIds } } }).catch(() => undefined);
    await prisma.campaign.delete({ where: { id: campaignId } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  it("findEventForAudit devuelve campaña + evento agregados, con numberPrice como number", async () => {
    const event = await prisma.event.create({
      data: {
        campaignId, name: "Evento agregado", prizeDescription: "premio", eventDate: new Date("2026-12-01T20:00:00.000Z"),
        selectionMethod: "BLOCKCHAIN", digitCount: 3, maxBuyersPerNumber: 1, numberPrice: 2.5, salesCutoffMinutes: 90, status: "ACTIVA",
      },
    });
    createdEventIds.push(event.id);

    const result = await repository.findEventForAudit(event.id);

    expect(result).toEqual({
      id: event.id, campaignId, campaignName: "Campaña public-audit-data integración", eventName: "Evento agregado",
      eventDate: new Date("2026-12-01T20:00:00.000Z"), salesCutoffMinutes: 90, selectionMethod: "BLOCKCHAIN",
      currency: "USDT_BEP20", numberPrice: 2.5, digitCount: 3,
    });
  });

  it("findEventForAudit devuelve null si el evento no existe", async () => {
    const result = await repository.findEventForAudit("00000000-0000-0000-0000-000000000000");
    expect(result).toBeNull();
  });

  it("listApprovedParticipantsBeforeCutoff incluye solo APROBADA creadas antes del corte, con publicName + números, sin datos de contacto", async () => {
    const event = await prisma.event.create({
      data: {
        campaignId, name: "Evento participantes", prizeDescription: "premio", eventDate: new Date(),
        selectionMethod: "BLOCKCHAIN", digitCount: 2, maxBuyersPerNumber: 1, numberPrice: 1, status: "ACTIVA",
      },
    });
    createdEventIds.push(event.id);
    const cutoffAt = new Date("2026-01-15T00:00:00.000Z");

    const beforeCutoffApproved = await prisma.order.create({
      data: {
        eventId: event.id, publicName: "Ana Pérez", whatsapp: "+50688887777", email: "ana@example.com",
        quantity: 1, unitPrice: 1, totalValue: 1, currency: "USDT_BEP20", status: "APROBADA",
        expiresAt: new Date(Date.now() + 15 * 60_000), createdAt: new Date("2026-01-10T00:00:00.000Z"),
        numbers: { create: [{ eventId: event.id, number: 7 }] },
      },
    });
    await prisma.order.create({
      data: {
        eventId: event.id, publicName: "Beto tarde", whatsapp: "+50688887778",
        quantity: 1, unitPrice: 1, totalValue: 1, currency: "USDT_BEP20", status: "APROBADA",
        expiresAt: new Date(Date.now() + 15 * 60_000), createdAt: new Date("2026-01-20T00:00:00.000Z"),
        numbers: { create: [{ eventId: event.id, number: 8 }] },
      },
    });
    await prisma.order.create({
      data: {
        eventId: event.id, publicName: "Carla rechazada", whatsapp: "+50688887779",
        quantity: 1, unitPrice: 1, totalValue: 1, currency: "USDT_BEP20", status: "RECHAZADA",
        expiresAt: new Date(Date.now() + 15 * 60_000), createdAt: new Date("2026-01-10T00:00:00.000Z"),
        numbers: { create: [{ eventId: event.id, number: 9 }] },
      },
    });

    const result = await repository.listApprovedParticipantsBeforeCutoff(event.id, cutoffAt);

    expect(result).toEqual([{ publicName: "Ana Pérez", numbers: [7] }]);
    // Confirmación positiva de privacidad: ningún campo de contacto en la salida.
    expect(JSON.stringify(result)).not.toContain("whatsapp");
    expect(JSON.stringify(result)).not.toContain("+50688887777");
    expect(JSON.stringify(result)).not.toContain("ana@example.com");
    void beforeCutoffApproved;
  });

  it("countApprovedParticipantsLive cuenta todas las APROBADA sin filtro de fecha", async () => {
    const event = await prisma.event.create({
      data: {
        campaignId, name: "Evento conteo vivo", prizeDescription: "premio", eventDate: new Date(),
        selectionMethod: "BLOCKCHAIN", digitCount: 2, maxBuyersPerNumber: 1, numberPrice: 1, status: "ACTIVA",
      },
    });
    createdEventIds.push(event.id);
    await prisma.order.create({
      data: {
        eventId: event.id, publicName: "X", whatsapp: "+1", quantity: 1, unitPrice: 1, totalValue: 1,
        currency: "USDT_BEP20", status: "APROBADA", expiresAt: new Date(Date.now() + 15 * 60_000),
      },
    });
    await prisma.order.create({
      data: {
        eventId: event.id, publicName: "Y", whatsapp: "+2", quantity: 1, unitPrice: 1, totalValue: 1,
        currency: "USDT_BEP20", status: "RESERVADA", expiresAt: new Date(Date.now() + 15 * 60_000),
      },
    });

    const count = await repository.countApprovedParticipantsLive(event.id);

    expect(count).toBe(1);
  });

  it("findDrawResult, findWinner, findPrizeDelivery y listReceivingWallets devuelven null/[] cuando no hay datos", async () => {
    const event = await prisma.event.create({
      data: {
        campaignId, name: "Evento sin sorteo", prizeDescription: "premio", eventDate: new Date(),
        selectionMethod: "BLOCKCHAIN", digitCount: 2, maxBuyersPerNumber: 1, numberPrice: 1, status: "ACTIVA",
      },
    });
    createdEventIds.push(event.id);

    expect(await repository.findDrawResult(event.id)).toBeNull();
    expect(await repository.findWinner(event.id)).toBeNull();
    expect(await repository.listReceivingWallets(event.id)).toEqual([]);
  });

  it("findDrawResult, findWinner y findPrizeDelivery devuelven los datos reales de un sorteo completado", async () => {
    const event = await prisma.event.create({
      data: {
        campaignId, name: "Evento completo", prizeDescription: "premio", eventDate: new Date(),
        selectionMethod: "BLOCKCHAIN", digitCount: 2, maxBuyersPerNumber: 1, numberPrice: 1, status: "FINALIZADA",
      },
    });
    createdEventIds.push(event.id);
    const order = await prisma.order.create({
      data: {
        eventId: event.id, publicName: "Ganador Real", whatsapp: "+50688880000", quantity: 1, unitPrice: 1, totalValue: 1,
        currency: "USDT_BEP20", status: "APROBADA", expiresAt: new Date(Date.now() + 15 * 60_000),
        numbers: { create: [{ eventId: event.id, number: 7 }] },
      },
    });
    const draw = await prisma.eventDraw.create({
      data: {
        eventId: event.id, method: "BLOCKCHAIN", status: "COMPLETADO", winningNumber: "07",
        blockNumber: 123456n, blockHash: "0xabc", sha256Hash: "deadbeef",
      },
    });
    const winner = await prisma.eventDrawWinner.create({ data: { eventDrawId: draw.id, orderId: order.id } });
    await prisma.prizeDelivery.create({
      data: {
        eventDrawWinnerId: winner.id, destinationWallet: "0x1111111111111111111111111111111111111111",
        deliveryTxHash: "0xdeliveryhash", deliveredAt: new Date("2026-08-01T12:00:00.000Z"), registeredByUserId: "admin-1",
      },
    });

    const drawResult = await repository.findDrawResult(event.id);
    const winnerResult = await repository.findWinner(event.id);
    const deliveryResult = await repository.findPrizeDelivery(winner.id);

    expect(drawResult).toEqual({
      method: "BLOCKCHAIN", status: "COMPLETADO", winningNumber: "07", blockNumber: "123456", blockHash: "0xabc",
      sha256Hash: "deadbeef", lotteryName: null, officialUrl: null, screenshotUrl: null,
    });
    expect(winnerResult).toEqual({ eventDrawWinnerId: winner.id, publicName: "Ganador Real", numbers: [7], quantity: 1 });
    expect(deliveryResult).toEqual({
      destinationWallet: "0x1111111111111111111111111111111111111111", deliveryTxHash: "0xdeliveryhash",
      deliveredAt: new Date("2026-08-01T12:00:00.000Z"),
    });
    expect(JSON.stringify(winnerResult)).not.toContain("+50688880000");
  });

  it("listReceivingWallets devuelve el historial completo", async () => {
    const event = await prisma.event.create({
      data: {
        campaignId, name: "Evento wallets", prizeDescription: "premio", eventDate: new Date(),
        selectionMethod: "BLOCKCHAIN", digitCount: 2, maxBuyersPerNumber: 1, numberPrice: 1, status: "ACTIVA",
      },
    });
    createdEventIds.push(event.id);
    await prisma.eventReceivingWallet.create({
      data: { eventId: event.id, address: "0xAAA", label: "Principal", isActive: true },
    });

    const wallets = await repository.listReceivingWallets(event.id);

    expect(wallets).toEqual([
      expect.objectContaining({ address: "0xAAA", label: "Principal", isActive: true, deactivatedAt: null }),
    ]);
  });
});
```

- [ ] **Step 3: Confirmar que falla**

Run: `set -a && source ../../.env && set +a && npx jest prisma-public-audit-data.repository.integration-spec --runInBand`
Expected: FAIL.

- [ ] **Step 4: Implementar**

`apps/api/src/modules/public-audit/infrastructure/prisma-public-audit-data.repository.ts`:
```ts
import { Inject, Injectable } from "@nestjs/common";
import { PrismaService } from "../../../core/prisma/prisma.service";
import {
  AuditParticipant, DrawResultForAudit, EventForAudit, PrizeDeliveryForAudit, ReceivingWalletForAudit, WinnerForAudit,
} from "../domain/public-audit-data";
import { PublicAuditDataRepository } from "../domain/public-audit-data.repository";

@Injectable()
export class PrismaPublicAuditDataRepository implements PublicAuditDataRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async findEventForAudit(eventId: string): Promise<EventForAudit | null> {
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      select: {
        id: true, campaignId: true, name: true, eventDate: true, salesCutoffMinutes: true, selectionMethod: true,
        numberPrice: true, digitCount: true, campaign: { select: { name: true, currency: true } },
      },
    });
    if (!event) return null;
    return {
      id: event.id, campaignId: event.campaignId, campaignName: event.campaign.name, eventName: event.name,
      eventDate: event.eventDate, salesCutoffMinutes: event.salesCutoffMinutes, selectionMethod: event.selectionMethod,
      currency: event.campaign.currency, numberPrice: Number(event.numberPrice), digitCount: event.digitCount,
    };
  }

  async listApprovedParticipantsBeforeCutoff(eventId: string, cutoffAt: Date): Promise<AuditParticipant[]> {
    const orders = await this.prisma.order.findMany({
      where: { eventId, status: "APROBADA", createdAt: { lte: cutoffAt } },
      select: { publicName: true, numbers: { select: { number: true } } },
      orderBy: { createdAt: "asc" },
    });
    return orders.map((o) => ({ publicName: o.publicName, numbers: o.numbers.map((n) => n.number) }));
  }

  async countApprovedParticipantsLive(eventId: string): Promise<number> {
    return this.prisma.order.count({ where: { eventId, status: "APROBADA" } });
  }

  async findDrawResult(eventId: string): Promise<DrawResultForAudit | null> {
    const draw = await this.prisma.eventDraw.findUnique({ where: { eventId } });
    if (!draw) return null;
    return {
      method: draw.method, status: draw.status, winningNumber: draw.winningNumber,
      blockNumber: draw.blockNumber === null ? null : draw.blockNumber.toString(), blockHash: draw.blockHash,
      sha256Hash: draw.sha256Hash, lotteryName: draw.lotteryName, officialUrl: draw.officialUrl, screenshotUrl: draw.screenshotUrl,
    };
  }

  async findWinner(eventId: string): Promise<WinnerForAudit | null> {
    const draw = await this.prisma.eventDraw.findUnique({ where: { eventId }, select: { id: true } });
    if (!draw) return null;
    const winner = await this.prisma.eventDrawWinner.findFirst({
      where: { eventDrawId: draw.id },
      select: { id: true, order: { select: { publicName: true, quantity: true, numbers: { select: { number: true } } } } },
    });
    if (!winner) return null;
    return {
      eventDrawWinnerId: winner.id, publicName: winner.order.publicName, quantity: winner.order.quantity,
      numbers: winner.order.numbers.map((n) => n.number),
    };
  }

  async findPrizeDelivery(eventDrawWinnerId: string): Promise<PrizeDeliveryForAudit | null> {
    const delivery = await this.prisma.prizeDelivery.findUnique({ where: { eventDrawWinnerId } });
    if (!delivery) return null;
    return { destinationWallet: delivery.destinationWallet, deliveryTxHash: delivery.deliveryTxHash, deliveredAt: delivery.deliveredAt };
  }

  async listReceivingWallets(eventId: string): Promise<ReceivingWalletForAudit[]> {
    const wallets = await this.prisma.eventReceivingWallet.findMany({
      where: { eventId }, orderBy: { createdAt: "desc" },
      select: { address: true, label: true, isActive: true, createdAt: true, deactivatedAt: true },
    });
    return wallets;
  }
}
```

- [ ] **Step 5: Confirmar que pasa**

Run: `npx jest prisma-public-audit-data.repository.integration-spec --runInBand`
Expected: PASS.

- [ ] **Step 6: Registrar en el módulo**

En `apps/api/src/modules/public-audit/public-audit.module.ts`:
```ts
import { PUBLIC_AUDIT_DATA_REPOSITORY } from "./domain/public-audit-data.repository";
import { PrismaPublicAuditDataRepository } from "./infrastructure/prisma-public-audit-data.repository";
```
```ts
  providers: [
    { provide: EVENT_AUDIT_REPORT_REPOSITORY, useClass: PrismaEventAuditReportRepository },
    { provide: PUBLIC_AUDIT_DATA_REPOSITORY, useClass: PrismaPublicAuditDataRepository },
    LocalAuditPdfStorageService,
  ],
```

- [ ] **Step 7: Regresión completa**

Run: `npx jest --runInBand`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add apps/api/src/modules/public-audit
git commit -m "feat: add PublicAuditDataRepository (read-only aggregation over Módulos 2-6)"
```

---

### Task 6: `GetOrGenerateEventAuditReportUseCase` (rigor máximo — generación perezosa + concurrencia)

**Files:**
- Create: `apps/api/src/modules/public-audit/application/get-or-generate-event-audit-report.use-case.ts` (+ `.spec.ts`)
- Modify: `apps/api/src/modules/public-audit/public-audit.module.ts`

**Interfaces:**
- Consumes: `EventAuditReportRepository`, `PublicAuditDataRepository`, `LocalAuditPdfStorageService`, `generateAuditPdf`.
- Produce: `GetOrGenerateEventAuditReportUseCase.execute(eventId: string): Promise<{ status: "pendiente_cierre_ventas" } | { status: "disponible"; report: EventAuditReport }>`.

- [ ] **Step 1: Test que falla**

`apps/api/src/modules/public-audit/application/get-or-generate-event-audit-report.use-case.spec.ts`:
```ts
import { NotFoundException } from "@nestjs/common";
import { EventAuditReportRepository } from "../domain/event-audit-report.repository";
import { PublicAuditDataRepository } from "../domain/public-audit-data.repository";
import { LocalAuditPdfStorageService } from "../infrastructure/local-audit-pdf-storage.service";
import { GetOrGenerateEventAuditReportUseCase } from "./get-or-generate-event-audit-report.use-case";

const baseEventForAudit = {
  id: "event-1", campaignId: "campaign-1", campaignName: "Campaña X", eventName: "Evento X",
  eventDate: new Date("2026-12-01T20:00:00.000Z"), salesCutoffMinutes: 120, selectionMethod: "BLOCKCHAIN" as const,
  currency: "USDT_BEP20", numberPrice: 1, digitCount: 2,
};

const existingReport = {
  id: "report-1", eventId: "event-1", pdfPath: "/uploads/events/event-1/audit-reports/x.pdf",
  pdfSha256: "a".repeat(64), participantCount: 2, generatedAt: new Date("2026-11-01T00:00:00.000Z"),
};

function makeDeps() {
  const eventAuditReportRepository = {
    findByEventId: jest.fn().mockResolvedValue(null),
    findByPdfSha256: jest.fn(),
    create: jest.fn().mockResolvedValue(existingReport),
  } as unknown as jest.Mocked<EventAuditReportRepository>;
  const publicAuditDataRepository = {
    findEventForAudit: jest.fn().mockResolvedValue(baseEventForAudit),
    listApprovedParticipantsBeforeCutoff: jest.fn().mockResolvedValue([{ publicName: "Ana", numbers: [7] }]),
  } as unknown as jest.Mocked<PublicAuditDataRepository>;
  const pdfStorage = {
    saveAuditPdf: jest.fn().mockResolvedValue("/uploads/events/event-1/audit-reports/x.pdf"),
  } as unknown as jest.Mocked<LocalAuditPdfStorageService>;
  return { eventAuditReportRepository, publicAuditDataRepository, pdfStorage };
}

describe("GetOrGenerateEventAuditReportUseCase", () => {
  it("lanza NotFoundException si el evento no existe", async () => {
    const deps = makeDeps();
    deps.publicAuditDataRepository.findEventForAudit.mockResolvedValue(null);
    const useCase = new GetOrGenerateEventAuditReportUseCase(deps.eventAuditReportRepository, deps.publicAuditDataRepository, deps.pdfStorage);

    await expect(useCase.execute("no-existe")).rejects.toThrow(NotFoundException);
  });

  it("devuelve pendiente_cierre_ventas si el cierre de ventas todavía no llega, sin generar nada", async () => {
    const deps = makeDeps();
    deps.publicAuditDataRepository.findEventForAudit.mockResolvedValue({
      ...baseEventForAudit, eventDate: new Date(Date.now() + 3 * 60 * 60_000), salesCutoffMinutes: 120,
    });
    const useCase = new GetOrGenerateEventAuditReportUseCase(deps.eventAuditReportRepository, deps.publicAuditDataRepository, deps.pdfStorage);

    const result = await useCase.execute("event-1");

    expect(result).toEqual({ status: "pendiente_cierre_ventas" });
    expect(deps.eventAuditReportRepository.create).not.toHaveBeenCalled();
  });

  it("si ya existe un reporte, lo devuelve sin regenerar", async () => {
    const deps = makeDeps();
    deps.publicAuditDataRepository.findEventForAudit.mockResolvedValue({
      ...baseEventForAudit, eventDate: new Date(Date.now() - 60_000), salesCutoffMinutes: 0,
    });
    deps.eventAuditReportRepository.findByEventId.mockResolvedValue(existingReport);
    const useCase = new GetOrGenerateEventAuditReportUseCase(deps.eventAuditReportRepository, deps.publicAuditDataRepository, deps.pdfStorage);

    const result = await useCase.execute("event-1");

    expect(result).toEqual({ status: "disponible", report: existingReport });
    expect(deps.pdfStorage.saveAuditPdf).not.toHaveBeenCalled();
    expect(deps.eventAuditReportRepository.create).not.toHaveBeenCalled();
  });

  it("tras el cierre de ventas sin reporte previo, genera el PDF, lo guarda, calcula el SHA256 real y lo persiste", async () => {
    const deps = makeDeps();
    deps.publicAuditDataRepository.findEventForAudit.mockResolvedValue({
      ...baseEventForAudit, eventDate: new Date(Date.now() - 60_000), salesCutoffMinutes: 0,
    });
    const useCase = new GetOrGenerateEventAuditReportUseCase(deps.eventAuditReportRepository, deps.publicAuditDataRepository, deps.pdfStorage);

    const result = await useCase.execute("event-1");

    expect(deps.publicAuditDataRepository.listApprovedParticipantsBeforeCutoff).toHaveBeenCalledWith(
      "event-1", expect.any(Date),
    );
    expect(deps.pdfStorage.saveAuditPdf).toHaveBeenCalledWith("event-1", expect.any(Buffer));
    expect(deps.eventAuditReportRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({ eventId: "event-1", participantCount: 1, pdfPath: "/uploads/events/event-1/audit-reports/x.pdf" }),
    );
    const createCall = deps.eventAuditReportRepository.create.mock.calls[0][0];
    expect(createCall.pdfSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(result).toEqual({ status: "disponible", report: existingReport });
  });

  it("si dos llamadas casi simultáneas intentan generar, la segunda captura el conflicto de unicidad y relee el reporte ya creado por la primera", async () => {
    const deps = makeDeps();
    deps.publicAuditDataRepository.findEventForAudit.mockResolvedValue({
      ...baseEventForAudit, eventDate: new Date(Date.now() - 60_000), salesCutoffMinutes: 0,
    });
    deps.eventAuditReportRepository.create.mockRejectedValueOnce(new Error("Unique constraint failed on the fields: (`eventId`)"));
    deps.eventAuditReportRepository.findByEventId
      .mockResolvedValueOnce(null) // primera lectura: no existe todavía
      .mockResolvedValueOnce(existingReport); // segunda lectura, tras el conflicto: la otra llamada ya lo creó
    const useCase = new GetOrGenerateEventAuditReportUseCase(deps.eventAuditReportRepository, deps.publicAuditDataRepository, deps.pdfStorage);

    const result = await useCase.execute("event-1");

    expect(result).toEqual({ status: "disponible", report: existingReport });
  });
});
```

- [ ] **Step 2: Confirmar que falla**

Run: `set -a && source ../../.env && set +a && npx jest get-or-generate-event-audit-report.use-case.spec --runInBand`
Expected: FAIL.

- [ ] **Step 3: Implementar**

`apps/api/src/modules/public-audit/application/get-or-generate-event-audit-report.use-case.ts`:
```ts
import { createHash } from "crypto";
import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { generateAuditPdf } from "../domain/generate-audit-pdf";
import { EventAuditReport } from "../domain/event-audit-report";
import { EVENT_AUDIT_REPORT_REPOSITORY, EventAuditReportRepository } from "../domain/event-audit-report.repository";
import { PUBLIC_AUDIT_DATA_REPOSITORY, PublicAuditDataRepository } from "../domain/public-audit-data.repository";
import { LocalAuditPdfStorageService } from "../infrastructure/local-audit-pdf-storage.service";

export type EventAuditReportResult =
  | { status: "pendiente_cierre_ventas" }
  | { status: "disponible"; report: EventAuditReport };

@Injectable()
export class GetOrGenerateEventAuditReportUseCase {
  constructor(
    @Inject(EVENT_AUDIT_REPORT_REPOSITORY) private readonly eventAuditReportRepository: EventAuditReportRepository,
    @Inject(PUBLIC_AUDIT_DATA_REPOSITORY) private readonly publicAuditDataRepository: PublicAuditDataRepository,
    private readonly pdfStorage: LocalAuditPdfStorageService,
  ) {}

  async execute(eventId: string): Promise<EventAuditReportResult> {
    const event = await this.publicAuditDataRepository.findEventForAudit(eventId);
    if (!event) throw new NotFoundException("evento no encontrado");

    const cutoffAt = new Date(event.eventDate.getTime() - event.salesCutoffMinutes * 60_000);
    if (Date.now() < cutoffAt.getTime()) return { status: "pendiente_cierre_ventas" };

    const existing = await this.eventAuditReportRepository.findByEventId(eventId);
    if (existing) return { status: "disponible", report: existing };

    const participants = await this.publicAuditDataRepository.listApprovedParticipantsBeforeCutoff(eventId, cutoffAt);
    const pdfBuffer = await generateAuditPdf({
      campaignName: event.campaignName, eventName: event.eventName, eventDate: event.eventDate,
      selectionMethod: event.selectionMethod, currency: event.currency, numberPrice: event.numberPrice, participants,
    });
    const pdfSha256 = createHash("sha256").update(pdfBuffer).digest("hex");
    const pdfPath = await this.pdfStorage.saveAuditPdf(eventId, pdfBuffer);

    try {
      const report = await this.eventAuditReportRepository.create({
        eventId, pdfPath, pdfSha256, participantCount: participants.length,
      });
      return { status: "disponible", report };
    } catch {
      // Conflicto de unicidad: otra request ya generó el reporte entre la
      // lectura y esta escritura. Releemos el que la otra llamada ya creó
      // en vez de fallar — defensa en profundidad sobre la condición de
      // carrera de dos requests casi simultáneas tras el cierre de ventas.
      const winner = await this.eventAuditReportRepository.findByEventId(eventId);
      if (!winner) throw new Error("conflicto de unicidad en EventAuditReport sin reporte legible tras reintentar");
      return { status: "disponible", report: winner };
    }
  }
}
```

- [ ] **Step 4: Confirmar que pasa**

Run: `npx jest get-or-generate-event-audit-report.use-case.spec --runInBand`
Expected: PASS.

- [ ] **Step 5: Registrar en el módulo**

En `apps/api/src/modules/public-audit/public-audit.module.ts`, agregar el import y provider:
```ts
import { GetOrGenerateEventAuditReportUseCase } from "./application/get-or-generate-event-audit-report.use-case";
```
```ts
    LocalAuditPdfStorageService,
    GetOrGenerateEventAuditReportUseCase,
```

- [ ] **Step 6: Regresión completa**

Run: `npx jest --runInBand`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add apps/api/src/modules/public-audit
git commit -m "feat: add GetOrGenerateEventAuditReportUseCase with concurrency guard (rigor máximo)"
```

**Nota para el checkpoint de rigor máximo**: la prueba adversarial de concurrencia REAL contra Postgres (dos requests HTTP casi simultáneas, una sola fila `EventAuditReport` al final) se verifica en la Tarea 9, a nivel e2e — este test unitario ya cubre la lógica de manejo del conflicto de forma aislada, pero el rigor máximo del spec exige además la prueba real end-to-end.

---

### Task 7: Historial de intentos desde `AuditLog` — whitelist y privacidad

**Files:**
- Create: `apps/api/src/modules/public-audit/domain/draw-attempt-history.ts`
- Create: `apps/api/src/modules/public-audit/infrastructure/prisma-draw-attempt-history.repository.ts` (+ `.integration-spec.ts`)
- Modify: `apps/api/src/modules/public-audit/public-audit.module.ts`

**Nota de frontera**: se consulta la tabla `AuditLog` directamente vía Prisma propio de este módulo (mismo patrón de la Tarea 5), sin importar `AuditModule` de Módulo 1 — aunque `AuditLogRepository.findByEntity` ya existe ahí, no se reutiliza, para mantener consistencia total con el principio de lectura directa ya aplicado en el resto del módulo.

**Interfaces:**
- Produce: `DrawAttemptHistoryEntry { action: "DRAW_NO_WINNER" | "DRAW_PROVIDER_ANOMALY" | "DRAW_RPC_UNAVAILABLE" | "DRAW_COMPLETED" | "MANUAL_DRAW_RECORDED"; createdAt: Date; detail: Record<string, unknown> }`, `DrawAttemptHistoryRepository { listByEvent(eventId: string): Promise<DrawAttemptHistoryEntry[]> }`.

- [ ] **Step 1: Dominio**

`apps/api/src/modules/public-audit/domain/draw-attempt-history.ts`:
```ts
export type DrawAttemptAction = "DRAW_NO_WINNER" | "DRAW_PROVIDER_ANOMALY" | "DRAW_RPC_UNAVAILABLE" | "DRAW_COMPLETED" | "MANUAL_DRAW_RECORDED";

export interface DrawAttemptHistoryEntry {
  action: DrawAttemptAction;
  createdAt: Date;
  detail: Record<string, unknown>;
}

export const DRAW_ATTEMPT_HISTORY_REPOSITORY = Symbol("DrawAttemptHistoryRepository");

export interface DrawAttemptHistoryRepository {
  listByEvent(eventId: string): Promise<DrawAttemptHistoryEntry[]>;
}
```

- [ ] **Step 2: Test de integración que falla — siembra `AuditLog` real con datos internos, confirma que nunca se filtran**

`apps/api/src/modules/public-audit/infrastructure/prisma-draw-attempt-history.repository.integration-spec.ts`:
```ts
import { PrismaService } from "../../../core/prisma/prisma.service";
import { PrismaDrawAttemptHistoryRepository } from "./prisma-draw-attempt-history.repository";

describe("PrismaDrawAttemptHistoryRepository (integración)", () => {
  let prisma: PrismaService;
  let repository: PrismaDrawAttemptHistoryRepository;
  const eventId = "audit-log-history-test-event";
  const createdLogIds: string[] = [];

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaDrawAttemptHistoryRepository(prisma);
  });

  afterAll(async () => {
    await prisma.auditLog.deleteMany({ where: { id: { in: createdLogIds } } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  async function seedLog(action: string, metadata: Record<string, unknown> | null, createdAt: Date) {
    const entry = await prisma.auditLog.create({
      data: {
        actorUserId: "admin-interno-secreto", action, entityType: "Event", entityId: eventId,
        ip: "203.0.113.99", userAgent: "Mozilla/5.0 dato interno", metadata: metadata ?? undefined, createdAt,
      },
    });
    createdLogIds.push(entry.id);
  }

  it("lista solo las acciones relevantes de sorteo, en orden cronológico, y JAMÁS expone actorUserId/ip/userAgent", async () => {
    await seedLog("DRAW_NO_WINNER", { blockNumber: "111", blockHash: "0xaaa", computedNumber: "05", sha256Hash: "hash1" }, new Date("2026-01-01T00:00:00.000Z"));
    await seedLog("DRAW_PROVIDER_ANOMALY", { ankrSummary: "bloque 111, hash=0xaaa", chainstackSummary: "bloque 111, hash=0xbbb" }, new Date("2026-01-01T00:05:00.000Z"));
    await seedLog("DRAW_RPC_UNAVAILABLE", null, new Date("2026-01-01T00:10:00.000Z"));
    await seedLog("DRAW_COMPLETED", { winningNumber: "07", blockNumber: "222", blockHash: "0xccc", sha256Hash: "hash2" }, new Date("2026-01-01T00:15:00.000Z"));
    // Acción irrelevante (de otro módulo) — no debe aparecer en el historial de sorteo.
    await seedLog("EVENT_RECEIVING_WALLET_CHANGED", { previousAddress: "0x1", newAddress: "0x2" }, new Date("2026-01-01T00:20:00.000Z"));

    const result = await repository.listByEvent(eventId);

    expect(result).toHaveLength(4);
    expect(result.map((r) => r.action)).toEqual(["DRAW_NO_WINNER", "DRAW_PROVIDER_ANOMALY", "DRAW_RPC_UNAVAILABLE", "DRAW_COMPLETED"]);

    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain("admin-interno-secreto");
    expect(serialized).not.toContain("203.0.113.99");
    expect(serialized).not.toContain("Mozilla/5.0 dato interno");

    expect(result[0].detail).toEqual({ blockNumber: "111", blockHash: "0xaaa", computedNumber: "05", sha256Hash: "hash1" });
    expect(result[1].detail).toEqual({ ankrSummary: "bloque 111, hash=0xaaa", chainstackSummary: "bloque 111, hash=0xbbb" });
    expect(result[2].detail).toEqual({});
    expect(result[3].detail).toEqual({ winningNumber: "07", blockNumber: "222", blockHash: "0xccc", sha256Hash: "hash2" });
  });

  it("MANUAL_DRAW_RECORDED nunca expone enteredByUserId/actorUserId aunque estuviera en metadata", async () => {
    await seedLog("MANUAL_DRAW_RECORDED", {
      winningNumber: "09", lotteryName: "Lotería Nacional", officialUrl: "https://x.example/r", screenshotUrl: null,
      enteredByUserId: "admin-que-no-debe-verse",
    }, new Date("2026-02-01T00:00:00.000Z"));

    const result = await repository.listByEvent(eventId);
    const manualEntry = result.find((r) => r.action === "MANUAL_DRAW_RECORDED")!;

    expect(manualEntry.detail).not.toHaveProperty("enteredByUserId");
    expect(JSON.stringify(manualEntry)).not.toContain("admin-que-no-debe-verse");
  });
});
```

- [ ] **Step 3: Confirmar que falla**

Run: `set -a && source ../../.env && set +a && npx jest prisma-draw-attempt-history.repository.integration-spec --runInBand`
Expected: FAIL.

- [ ] **Step 4: Implementar**

`apps/api/src/modules/public-audit/infrastructure/prisma-draw-attempt-history.repository.ts`:
```ts
import { Inject, Injectable } from "@nestjs/common";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { DrawAttemptAction, DrawAttemptHistoryEntry, DrawAttemptHistoryRepository } from "../domain/draw-attempt-history";

const RELEVANT_ACTIONS: DrawAttemptAction[] = [
  "DRAW_NO_WINNER", "DRAW_PROVIDER_ANOMALY", "DRAW_RPC_UNAVAILABLE", "DRAW_COMPLETED", "MANUAL_DRAW_RECORDED",
];

// Whitelist estricta por acción — nunca se serializa el objeto AuditLog
// completo. actorUserId/ip/userAgent (datos internos) quedan siempre
// fuera, sin importar qué contenga metadata.
const FIELD_WHITELIST: Record<DrawAttemptAction, string[]> = {
  DRAW_NO_WINNER: ["blockNumber", "blockHash", "computedNumber", "sha256Hash"],
  DRAW_PROVIDER_ANOMALY: ["ankrSummary", "chainstackSummary"],
  DRAW_RPC_UNAVAILABLE: [],
  DRAW_COMPLETED: ["winningNumber", "blockNumber", "blockHash", "sha256Hash"],
  MANUAL_DRAW_RECORDED: ["winningNumber", "lotteryName", "officialUrl", "screenshotUrl"],
};

@Injectable()
export class PrismaDrawAttemptHistoryRepository implements DrawAttemptHistoryRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async listByEvent(eventId: string): Promise<DrawAttemptHistoryEntry[]> {
    const rows = await this.prisma.auditLog.findMany({
      where: { entityType: "Event", entityId: eventId, action: { in: RELEVANT_ACTIONS } },
      orderBy: { createdAt: "asc" },
      select: { action: true, createdAt: true, metadata: true },
    });

    return rows.map((row) => {
      const action = row.action as DrawAttemptAction;
      const rawMetadata = (row.metadata as Record<string, unknown> | null) ?? {};
      const detail: Record<string, unknown> = {};
      for (const field of FIELD_WHITELIST[action]) {
        if (field in rawMetadata) detail[field] = rawMetadata[field];
      }
      return { action, createdAt: row.createdAt, detail };
    });
  }
}
```

- [ ] **Step 5: Confirmar que pasa**

Run: `npx jest prisma-draw-attempt-history.repository.integration-spec --runInBand`
Expected: PASS.

- [ ] **Step 6: Registrar en el módulo**

En `apps/api/src/modules/public-audit/public-audit.module.ts`:
```ts
import { DRAW_ATTEMPT_HISTORY_REPOSITORY } from "./domain/draw-attempt-history";
import { PrismaDrawAttemptHistoryRepository } from "./infrastructure/prisma-draw-attempt-history.repository";
```
```ts
    { provide: DRAW_ATTEMPT_HISTORY_REPOSITORY, useClass: PrismaDrawAttemptHistoryRepository },
```

- [ ] **Step 7: Regresión completa**

Run: `npx jest --runInBand`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add apps/api/src/modules/public-audit
git commit -m "feat: add draw attempt history reader with strict AuditLog field whitelist"
```

---

### Task 8: `GetEventAuditDataUseCase` + `GET /public/audit/events/:eventId`

**Files:**
- Create: `apps/api/src/modules/public-audit/application/get-event-audit-data.use-case.ts` (+ `.spec.ts`)
- Create: `apps/api/src/modules/public-audit/presentation/public-audit.controller.ts`
- Create: `apps/api/src/modules/public-audit/presentation/public-audit.controller.e2e-spec.ts`
- Modify: `apps/api/src/modules/public-audit/public-audit.module.ts`

**Interfaces:**
- Produce: `PublicAuditEventData` (forma completa abajo), `GetEventAuditDataUseCase.execute(eventId: string): Promise<PublicAuditEventData>`, endpoint `GET /public/audit/events/:eventId`.

- [ ] **Step 1: Test que falla**

`apps/api/src/modules/public-audit/application/get-event-audit-data.use-case.spec.ts`:
```ts
import { NotFoundException } from "@nestjs/common";
import { EventAuditReportRepository } from "../domain/event-audit-report.repository";
import { PublicAuditDataRepository } from "../domain/public-audit-data.repository";
import { DrawAttemptHistoryRepository } from "../domain/draw-attempt-history";
import { GetOrGenerateEventAuditReportUseCase } from "./get-or-generate-event-audit-report.use-case";
import { GetEventAuditDataUseCase } from "./get-event-audit-data.use-case";

const baseEventForAudit = {
  id: "event-1", campaignId: "campaign-1", campaignName: "Campaña X", eventName: "Evento X",
  eventDate: new Date("2026-12-01T20:00:00.000Z"), salesCutoffMinutes: 120, selectionMethod: "BLOCKCHAIN" as const,
  currency: "USDT_BEP20", numberPrice: 1, digitCount: 2,
};

function makeDeps() {
  const publicAuditDataRepository = {
    findEventForAudit: jest.fn().mockResolvedValue(baseEventForAudit),
    countApprovedParticipantsLive: jest.fn().mockResolvedValue(5),
    findDrawResult: jest.fn().mockResolvedValue(null),
    findWinner: jest.fn().mockResolvedValue(null),
    findPrizeDelivery: jest.fn(),
    listReceivingWallets: jest.fn().mockResolvedValue([]),
  } as unknown as jest.Mocked<PublicAuditDataRepository>;
  const drawAttemptHistoryRepository = {
    listByEvent: jest.fn().mockResolvedValue([]),
  } as unknown as jest.Mocked<DrawAttemptHistoryRepository>;
  const getOrGenerateReport = {
    execute: jest.fn().mockResolvedValue({ status: "pendiente_cierre_ventas" }),
  } as unknown as jest.Mocked<GetOrGenerateEventAuditReportUseCase>;
  return { publicAuditDataRepository, drawAttemptHistoryRepository, getOrGenerateReport };
}

describe("GetEventAuditDataUseCase", () => {
  it("lanza NotFoundException si el evento no existe", async () => {
    const deps = makeDeps();
    deps.publicAuditDataRepository.findEventForAudit.mockResolvedValue(null);
    const useCase = new GetEventAuditDataUseCase(deps.publicAuditDataRepository, deps.drawAttemptHistoryRepository, deps.getOrGenerateReport as unknown as GetOrGenerateEventAuditReportUseCase);

    await expect(useCase.execute("no-existe")).rejects.toThrow(NotFoundException);
  });

  it("agrega todos los datos cuando no hay sorteo ni ganador ni entrega todavía", async () => {
    const deps = makeDeps();
    const useCase = new GetEventAuditDataUseCase(deps.publicAuditDataRepository, deps.drawAttemptHistoryRepository, deps.getOrGenerateReport as unknown as GetOrGenerateEventAuditReportUseCase);

    const result = await useCase.execute("event-1");

    expect(result).toEqual({
      eventId: "event-1", campaignId: "campaign-1", campaignName: "Campaña X", eventName: "Evento X",
      eventDate: "2026-12-01T20:00:00.000Z", selectionMethod: "BLOCKCHAIN",
      liveApprovedParticipantCount: 5, pdfReportStatus: "pendiente_cierre_ventas", pdfReport: null,
      wallets: [], draw: null, attemptHistory: [], winner: null,
    });
  });

  it("incluye el reporte oficial del PDF cuando ya está disponible", async () => {
    const deps = makeDeps();
    deps.getOrGenerateReport.execute.mockResolvedValue({
      status: "disponible",
      report: {
        id: "report-1", eventId: "event-1", pdfPath: "/uploads/events/event-1/audit-reports/x.pdf",
        pdfSha256: "a".repeat(64), participantCount: 3, generatedAt: new Date("2026-11-01T00:00:00.000Z"),
      },
    });
    const useCase = new GetEventAuditDataUseCase(deps.publicAuditDataRepository, deps.drawAttemptHistoryRepository, deps.getOrGenerateReport as unknown as GetOrGenerateEventAuditReportUseCase);

    const result = await useCase.execute("event-1");

    expect(result.pdfReportStatus).toBe("disponible");
    expect(result.pdfReport).toEqual({
      pdfUrl: "/uploads/events/event-1/audit-reports/x.pdf", pdfSha256: "a".repeat(64),
      generatedAt: "2026-11-01T00:00:00.000Z", participantCount: 3,
    });
  });

  it("incluye ganador y entrega de premio cuando existen, con formulaDescription fija y blockNumber como string", async () => {
    const deps = makeDeps();
    deps.publicAuditDataRepository.findDrawResult.mockResolvedValue({
      method: "BLOCKCHAIN", status: "COMPLETADO", winningNumber: "07", blockNumber: "123456", blockHash: "0xabc",
      sha256Hash: "deadbeef", lotteryName: null, officialUrl: null, screenshotUrl: null,
    });
    deps.publicAuditDataRepository.findWinner.mockResolvedValue({
      eventDrawWinnerId: "winner-1", publicName: "Ana Pérez", numbers: [7], quantity: 1,
    });
    deps.publicAuditDataRepository.findPrizeDelivery.mockResolvedValue({
      destinationWallet: "0x1111111111111111111111111111111111111111", deliveryTxHash: "0xdeliveryhash",
      deliveredAt: new Date("2026-08-01T12:00:00.000Z"),
    });
    const useCase = new GetEventAuditDataUseCase(deps.publicAuditDataRepository, deps.drawAttemptHistoryRepository, deps.getOrGenerateReport as unknown as GetOrGenerateEventAuditReportUseCase);

    const result = await useCase.execute("event-1");

    expect(result.draw).toEqual(expect.objectContaining({
      method: "BLOCKCHAIN", winningNumber: "07", blockNumber: "123456",
      formulaDescription: "sha256(blockHash + eventId) mod 10^digitCount",
    }));
    expect(deps.publicAuditDataRepository.findPrizeDelivery).toHaveBeenCalledWith("winner-1");
    expect(result.winner).toEqual({
      publicName: "Ana Pérez", numbers: [7], quantity: 1,
      prizeDelivery: { destinationWallet: "0x1111111111111111111111111111111111111111", deliveryTxHash: "0xdeliveryhash", deliveredAt: "2026-08-01T12:00:00.000Z" },
    });
    // Nunca se expone contacto del ganador.
    expect(JSON.stringify(result.winner)).not.toContain("whatsapp");
  });
});
```

- [ ] **Step 2: Confirmar que falla**

Run: `set -a && source ../../.env && set +a && npx jest get-event-audit-data.use-case.spec --runInBand`
Expected: FAIL.

- [ ] **Step 3: Implementar**

`apps/api/src/modules/public-audit/application/get-event-audit-data.use-case.ts`:
```ts
import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { PUBLIC_AUDIT_DATA_REPOSITORY, PublicAuditDataRepository } from "../domain/public-audit-data.repository";
import { DRAW_ATTEMPT_HISTORY_REPOSITORY, DrawAttemptHistoryRepository } from "../domain/draw-attempt-history";
import { GetOrGenerateEventAuditReportUseCase } from "./get-or-generate-event-audit-report.use-case";

const FORMULA_DESCRIPTION = "sha256(blockHash + eventId) mod 10^digitCount";

export interface PublicAuditEventData {
  eventId: string;
  campaignId: string;
  campaignName: string;
  eventName: string;
  eventDate: string;
  selectionMethod: "BLOCKCHAIN" | "LOTTERY";
  liveApprovedParticipantCount: number;
  pdfReportStatus: "pendiente_cierre_ventas" | "disponible";
  pdfReport: { pdfUrl: string; pdfSha256: string; generatedAt: string; participantCount: number } | null;
  wallets: { address: string; label: string | null; isActive: boolean; createdAt: string; deactivatedAt: string | null }[];
  draw: {
    method: "BLOCKCHAIN" | "LOTTERY";
    status: "PENDIENTE" | "SIN_GANADOR_REINTENTANDO" | "COMPLETADO";
    winningNumber: string | null;
    blockNumber: string | null;
    blockHash: string | null;
    sha256Hash: string | null;
    formulaDescription: string;
    lotteryName: string | null;
    officialUrl: string | null;
    screenshotUrl: string | null;
  } | null;
  attemptHistory: { action: string; createdAt: string; detail: Record<string, unknown> }[];
  winner: {
    publicName: string;
    numbers: number[];
    quantity: number;
    prizeDelivery: { destinationWallet: string; deliveryTxHash: string; deliveredAt: string } | null;
  } | null;
}

@Injectable()
export class GetEventAuditDataUseCase {
  constructor(
    @Inject(PUBLIC_AUDIT_DATA_REPOSITORY) private readonly publicAuditDataRepository: PublicAuditDataRepository,
    @Inject(DRAW_ATTEMPT_HISTORY_REPOSITORY) private readonly drawAttemptHistoryRepository: DrawAttemptHistoryRepository,
    private readonly getOrGenerateReport: GetOrGenerateEventAuditReportUseCase,
  ) {}

  async execute(eventId: string): Promise<PublicAuditEventData> {
    const event = await this.publicAuditDataRepository.findEventForAudit(eventId);
    if (!event) throw new NotFoundException("evento no encontrado");

    const [reportResult, liveCount, drawResult, winner, wallets, attemptHistory] = await Promise.all([
      this.getOrGenerateReport.execute(eventId),
      this.publicAuditDataRepository.countApprovedParticipantsLive(eventId),
      this.publicAuditDataRepository.findDrawResult(eventId),
      this.publicAuditDataRepository.findWinner(eventId),
      this.publicAuditDataRepository.listReceivingWallets(eventId),
      this.drawAttemptHistoryRepository.listByEvent(eventId),
    ]);

    const prizeDelivery = winner ? await this.publicAuditDataRepository.findPrizeDelivery(winner.eventDrawWinnerId) : null;

    return {
      eventId: event.id, campaignId: event.campaignId, campaignName: event.campaignName, eventName: event.eventName,
      eventDate: event.eventDate.toISOString(), selectionMethod: event.selectionMethod,
      liveApprovedParticipantCount: liveCount,
      pdfReportStatus: reportResult.status,
      pdfReport: reportResult.status === "disponible"
        ? {
            pdfUrl: reportResult.report.pdfPath, pdfSha256: reportResult.report.pdfSha256,
            generatedAt: reportResult.report.generatedAt.toISOString(), participantCount: reportResult.report.participantCount,
          }
        : null,
      wallets: wallets.map((w) => ({
        address: w.address, label: w.label, isActive: w.isActive,
        createdAt: w.createdAt.toISOString(), deactivatedAt: w.deactivatedAt ? w.deactivatedAt.toISOString() : null,
      })),
      draw: drawResult
        ? {
            method: drawResult.method, status: drawResult.status, winningNumber: drawResult.winningNumber,
            blockNumber: drawResult.blockNumber, blockHash: drawResult.blockHash, sha256Hash: drawResult.sha256Hash,
            formulaDescription: FORMULA_DESCRIPTION, lotteryName: drawResult.lotteryName,
            officialUrl: drawResult.officialUrl, screenshotUrl: drawResult.screenshotUrl,
          }
        : null,
      attemptHistory: attemptHistory.map((a) => ({ action: a.action, createdAt: a.createdAt.toISOString(), detail: a.detail })),
      winner: winner
        ? {
            publicName: winner.publicName, numbers: winner.numbers, quantity: winner.quantity,
            prizeDelivery: prizeDelivery
              ? { destinationWallet: prizeDelivery.destinationWallet, deliveryTxHash: prizeDelivery.deliveryTxHash, deliveredAt: prizeDelivery.deliveredAt.toISOString() }
              : null,
          }
        : null,
    };
  }
}
```

- [ ] **Step 4: Confirmar que pasa**

Run: `npx jest get-event-audit-data.use-case.spec --runInBand`
Expected: PASS.

- [ ] **Step 5: Controller**

`apps/api/src/modules/public-audit/presentation/public-audit.controller.ts`:
```ts
import { Controller, Get, Param } from "@nestjs/common";
import { GetEventAuditDataUseCase } from "../application/get-event-audit-data.use-case";

@Controller("public/audit")
export class PublicAuditController {
  constructor(private readonly getEventAuditData: GetEventAuditDataUseCase) {}

  @Get("events/:eventId")
  getEventAudit(@Param("eventId") eventId: string) {
    return this.getEventAuditData.execute(eventId);
  }
}
```

(Sin `@UseGuards`, sin `@Throttle` explícito — usa el default global `ThrottlerModule.forRoot([{ ttl: 60_000, limit: 5 }])` de `app.module.ts`, mismo patrón que `PublicCatalogController`/`PublicSupportChannelController`, ninguno de los cuales decora sus rutas de lectura.)

- [ ] **Step 6: Registrar en el módulo**

En `apps/api/src/modules/public-audit/public-audit.module.ts`:
```ts
import { GetEventAuditDataUseCase } from "./application/get-event-audit-data.use-case";
import { PublicAuditController } from "./presentation/public-audit.controller";
```
```ts
@Module({
  imports: [],
  controllers: [PublicAuditController],
  providers: [
    { provide: EVENT_AUDIT_REPORT_REPOSITORY, useClass: PrismaEventAuditReportRepository },
    { provide: PUBLIC_AUDIT_DATA_REPOSITORY, useClass: PrismaPublicAuditDataRepository },
    { provide: DRAW_ATTEMPT_HISTORY_REPOSITORY, useClass: PrismaDrawAttemptHistoryRepository },
    LocalAuditPdfStorageService,
    GetOrGenerateEventAuditReportUseCase,
    GetEventAuditDataUseCase,
  ],
})
```

- [ ] **Step 7: e2e real**

`apps/api/src/modules/public-audit/presentation/public-audit.controller.e2e-spec.ts`:
```ts
import { Test } from "@nestjs/testing";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import request from "supertest";
import { AppModule } from "../../../app.module";
import { PrismaService } from "../../../core/prisma/prisma.service";

describe("PublicAuditController — GET /public/audit/events/:eventId (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const createdCampaignIds: string[] = [];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    prisma = moduleRef.get(PrismaService);
  });

  afterAll(async () => {
    const events = await prisma.event.findMany({ where: { campaignId: { in: createdCampaignIds } }, select: { id: true } });
    const eventIds = events.map((e) => e.id);
    await prisma.eventAuditReport.deleteMany({ where: { eventId: { in: eventIds } } }).catch(() => undefined);
    await prisma.order.deleteMany({ where: { eventId: { in: eventIds } } }).catch(() => undefined);
    await prisma.campaign.deleteMany({ where: { id: { in: createdCampaignIds } } }).catch(() => undefined);
    await app.close();
  });

  it("404 si el evento no existe", async () => {
    const res = await request(app.getHttpServer()).get("/public/audit/events/00000000-0000-0000-0000-000000000000");
    expect(res.status).toBe(404);
  });

  it("flujo real: antes del cierre de ventas devuelve pendiente_cierre_ventas y conteo en vivo, sin generar PDF", async () => {
    const campaign = await prisma.campaign.create({
      data: { name: `Campaña audit e2e ${Date.now()}`, description: "desc", currency: "USDT_BEP20", rules: "reglas" },
    });
    createdCampaignIds.push(campaign.id);
    const event = await prisma.event.create({
      data: {
        campaignId: campaign.id, name: "Evento audit e2e", prizeDescription: "100 USDT",
        eventDate: new Date(Date.now() + 3 * 60 * 60_000), selectionMethod: "BLOCKCHAIN", digitCount: 2,
        maxBuyersPerNumber: 1, numberPrice: 1, salesCutoffMinutes: 120, status: "ACTIVA",
      },
    });
    await prisma.order.create({
      data: {
        eventId: event.id, publicName: "Ana Pérez", whatsapp: "+50688887777", quantity: 1, unitPrice: 1, totalValue: 1,
        currency: "USDT_BEP20", status: "APROBADA", expiresAt: new Date(Date.now() + 15 * 60_000),
        numbers: { create: [{ eventId: event.id, number: 7 }] },
      },
    });

    const res = await request(app.getHttpServer()).get(`/public/audit/events/${event.id}`);

    expect(res.status).toBe(200);
    expect(res.body.pdfReportStatus).toBe("pendiente_cierre_ventas");
    expect(res.body.pdfReport).toBeNull();
    expect(res.body.liveApprovedParticipantCount).toBe(1);
    expect(JSON.stringify(res.body)).not.toContain("+50688887777");
    const reportInDb = await prisma.eventAuditReport.findUnique({ where: { eventId: event.id } });
    expect(reportInDb).toBeNull();
  });

  it("flujo real: tras el cierre de ventas genera el PDF una sola vez y lo reutiliza en la segunda llamada", async () => {
    const campaign = await prisma.campaign.create({
      data: { name: `Campaña audit e2e cierre ${Date.now()}`, description: "desc", currency: "USDT_BEP20", rules: "reglas" },
    });
    createdCampaignIds.push(campaign.id);
    const event = await prisma.event.create({
      data: {
        campaignId: campaign.id, name: "Evento cierre pasado", prizeDescription: "100 USDT",
        eventDate: new Date(Date.now() - 60_000), selectionMethod: "BLOCKCHAIN", digitCount: 2,
        maxBuyersPerNumber: 1, numberPrice: 1, salesCutoffMinutes: 0, status: "ACTIVA",
      },
    });
    await prisma.order.create({
      data: {
        eventId: event.id, publicName: "Beto Gómez", whatsapp: "+50688887778", quantity: 1, unitPrice: 1, totalValue: 1,
        currency: "USDT_BEP20", status: "APROBADA", expiresAt: new Date(Date.now() + 15 * 60_000),
        createdAt: new Date(Date.now() - 2 * 60_000),
        numbers: { create: [{ eventId: event.id, number: 3 }] },
      },
    });

    const first = await request(app.getHttpServer()).get(`/public/audit/events/${event.id}`);
    const second = await request(app.getHttpServer()).get(`/public/audit/events/${event.id}`);

    expect(first.status).toBe(200);
    expect(first.body.pdfReportStatus).toBe("disponible");
    expect(first.body.pdfReport.pdfSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(second.body.pdfReport.pdfSha256).toBe(first.body.pdfReport.pdfSha256);
    const reportsInDb = await prisma.eventAuditReport.count({ where: { eventId: event.id } });
    expect(reportsInDb).toBe(1);
  });
});
```

Run: `set -a && source ../../.env && set +a && npx jest --config ./test/jest-e2e.json public-audit.controller.e2e-spec --runInBand`
Expected: PASS.

- [ ] **Step 8: Regresión completa**

Run: `npx jest --runInBand && npx jest --config ./test/jest-e2e.json --runInBand`
Expected: PASS. Confirmar `git status apps/api/src/modules/campaigns apps/api/src/modules/orders apps/api/src/modules/payments apps/api/src/modules/lottery apps/api/src/modules/prizes apps/api/src/modules/support apps/api/src/modules/audit` vacío — ningún archivo de Módulos 1-6 tocado.

- [ ] **Step 9: Commit**

```bash
git add apps/api/src/modules/public-audit
git commit -m "feat: add GetEventAuditDataUseCase and GET /public/audit/events/:eventId"
```

---

### Task 9: Prueba de concurrencia adversarial real (rigor máximo)

**Files:**
- Modify: `apps/api/src/modules/public-audit/presentation/public-audit.controller.e2e-spec.ts`

**Interfaces:**
- Consumes: `GET /public/audit/events/:eventId` (Tarea 8), `EVENT_AUDIT_REPORT_REPOSITORY` (vía `PrismaService` directo para la aserción final).

- [ ] **Step 1: Escribir y correr la prueba adversarial (no hay "rojo" previo — es una prueba nueva sobre código ya existente, se corre directamente)**

Agregar al final de `describe(...)` en `public-audit.controller.e2e-spec.ts`:
```ts
  it("concurrencia real: dos requests casi simultáneas tras el cierre de ventas generan una sola fila EventAuditReport", async () => {
    const campaign = await prisma.campaign.create({
      data: { name: `Campaña audit e2e concurrencia ${Date.now()}`, description: "desc", currency: "USDT_BEP20", rules: "reglas" },
    });
    createdCampaignIds.push(campaign.id);
    const event = await prisma.event.create({
      data: {
        campaignId: campaign.id, name: "Evento concurrencia", prizeDescription: "100 USDT",
        eventDate: new Date(Date.now() - 60_000), selectionMethod: "BLOCKCHAIN", digitCount: 2,
        maxBuyersPerNumber: 1, numberPrice: 1, salesCutoffMinutes: 0, status: "ACTIVA",
      },
    });
    await prisma.order.create({
      data: {
        eventId: event.id, publicName: "Concurrente", whatsapp: "+50688889999", quantity: 1, unitPrice: 1, totalValue: 1,
        currency: "USDT_BEP20", status: "APROBADA", expiresAt: new Date(Date.now() + 15 * 60_000),
        createdAt: new Date(Date.now() - 2 * 60_000),
        numbers: { create: [{ eventId: event.id, number: 1 }] },
      },
    });

    const results = await Promise.all(
      Array.from({ length: 10 }, () => request(app.getHttpServer()).get(`/public/audit/events/${event.id}`)),
    );

    results.forEach((res) => expect(res.status).toBe(200));
    const hashes = new Set(results.map((res) => res.body.pdfReport.pdfSha256));
    expect(hashes.size).toBe(1); // las 10 respuestas apuntan al mismo PDF/hash único.

    const reportsInDb = await prisma.eventAuditReport.count({ where: { eventId: event.id } });
    expect(reportsInDb).toBe(1); // exactamente una fila, sin importar cuántas requests dispararon la generación.
  });
```

- [ ] **Step 2: Confirmar que pasa contra el sistema real**

Run: `set -a && source ../../.env && set +a && npx jest --config ./test/jest-e2e.json public-audit.controller.e2e-spec --runInBand`
Expected: PASS. Si falla de forma intermitente, es una señal real de que la defensa de concurrencia de la Tarea 6 tiene un hueco — no reintentar ciegamente, investigar la causa raíz antes de continuar (límite de 2 rondas de fix, CLAUDE.md §2.1).

- [ ] **Step 3: Regresión completa**

Run: `npx jest --runInBand && npx jest --config ./test/jest-e2e.json --runInBand`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add apps/api/src/modules/public-audit
git commit -m "test: add adversarial concurrency e2e for lazy PDF generation"
```

---

### Task 10: `VerifyPdfIntegrityUseCase` + `POST /public/audit/verify-pdf` (rigor máximo)

**Files:**
- Create: `apps/api/src/modules/public-audit/application/verify-pdf-integrity.use-case.ts` (+ `.spec.ts`)
- Modify: `apps/api/src/modules/public-audit/presentation/public-audit.controller.ts`
- Modify: `apps/api/src/modules/public-audit/presentation/public-audit.controller.e2e-spec.ts`
- Modify: `apps/api/src/modules/public-audit/public-audit.module.ts`

**Interfaces:**
- Consumes: `EventAuditReportRepository.findByPdfSha256`, `PublicAuditDataRepository.findEventForAudit`.
- Produce: `VerifyPdfIntegrityUseCase.execute(buffer: Buffer): Promise<{ authentic: true; eventId: string; campaignName: string; eventName: string; generatedAt: string; participantCount: number } | { authentic: false }>`, lanza `BadRequestException` si `buffer.length === 0`. Endpoint `POST /public/audit/verify-pdf`.

- [ ] **Step 1: Test que falla**

`apps/api/src/modules/public-audit/application/verify-pdf-integrity.use-case.spec.ts`:
```ts
import { BadRequestException } from "@nestjs/common";
import { createHash } from "crypto";
import { EventAuditReportRepository } from "../domain/event-audit-report.repository";
import { PublicAuditDataRepository } from "../domain/public-audit-data.repository";
import { VerifyPdfIntegrityUseCase } from "./verify-pdf-integrity.use-case";

const matchingBuffer = Buffer.from("%PDF-1.4 contenido real del documento oficial");
const matchingHash = createHash("sha256").update(matchingBuffer).digest("hex");

const matchingReport = {
  id: "report-1", eventId: "event-1", pdfPath: "/uploads/events/event-1/audit-reports/x.pdf",
  pdfSha256: matchingHash, participantCount: 4, generatedAt: new Date("2026-11-01T00:00:00.000Z"),
};

const matchingEvent = {
  id: "event-1", campaignId: "campaign-1", campaignName: "Campaña X", eventName: "Evento X",
  eventDate: new Date(), salesCutoffMinutes: 0, selectionMethod: "BLOCKCHAIN" as const,
  currency: "USDT_BEP20", numberPrice: 1, digitCount: 2,
};

function makeDeps() {
  const eventAuditReportRepository = {
    findByPdfSha256: jest.fn(),
    findByEventId: jest.fn(), create: jest.fn(),
  } as unknown as jest.Mocked<EventAuditReportRepository>;
  const publicAuditDataRepository = {
    findEventForAudit: jest.fn(),
  } as unknown as jest.Mocked<PublicAuditDataRepository>;
  return { eventAuditReportRepository, publicAuditDataRepository };
}

describe("VerifyPdfIntegrityUseCase", () => {
  it("rechaza un archivo vacío con BadRequestException, SIN calcular hash ni consultar el repositorio", async () => {
    const deps = makeDeps();
    const useCase = new VerifyPdfIntegrityUseCase(deps.eventAuditReportRepository, deps.publicAuditDataRepository);

    await expect(useCase.execute(Buffer.alloc(0))).rejects.toThrow(BadRequestException);
    expect(deps.eventAuditReportRepository.findByPdfSha256).not.toHaveBeenCalled();
  });

  it("coincide exacto: reporta authentic true con los datos del evento", async () => {
    const deps = makeDeps();
    deps.eventAuditReportRepository.findByPdfSha256.mockResolvedValue(matchingReport);
    deps.publicAuditDataRepository.findEventForAudit.mockResolvedValue(matchingEvent);
    const useCase = new VerifyPdfIntegrityUseCase(deps.eventAuditReportRepository, deps.publicAuditDataRepository);

    const result = await useCase.execute(matchingBuffer);

    expect(result).toEqual({
      authentic: true, eventId: "event-1", campaignName: "Campaña X", eventName: "Evento X",
      generatedAt: "2026-11-01T00:00:00.000Z", participantCount: 4,
    });
    expect(deps.eventAuditReportRepository.findByPdfSha256).toHaveBeenCalledWith(matchingHash);
  });

  it("un solo byte alterado respecto al PDF real: reporta authentic false", async () => {
    const deps = makeDeps();
    deps.eventAuditReportRepository.findByPdfSha256.mockResolvedValue(null);
    const tampered = Buffer.from(matchingBuffer);
    tampered[tampered.length - 1] = tampered[tampered.length - 1] ^ 0xff; // invierte el último byte
    const useCase = new VerifyPdfIntegrityUseCase(deps.eventAuditReportRepository, deps.publicAuditDataRepository);

    const result = await useCase.execute(tampered);

    expect(result).toEqual({ authentic: false });
  });

  it("un archivo completamente no relacionado: reporta authentic false", async () => {
    const deps = makeDeps();
    deps.eventAuditReportRepository.findByPdfSha256.mockResolvedValue(null);
    const useCase = new VerifyPdfIntegrityUseCase(deps.eventAuditReportRepository, deps.publicAuditDataRepository);

    const result = await useCase.execute(Buffer.from("cualquier otro contenido, jamás generado por este sistema"));

    expect(result).toEqual({ authentic: false });
  });
});
```

- [ ] **Step 2: Confirmar que falla**

Run: `set -a && source ../../.env && set +a && npx jest verify-pdf-integrity.use-case.spec --runInBand`
Expected: FAIL.

- [ ] **Step 3: Implementar**

`apps/api/src/modules/public-audit/application/verify-pdf-integrity.use-case.ts`:
```ts
import { createHash } from "crypto";
import { BadRequestException, Inject, Injectable } from "@nestjs/common";
import { EVENT_AUDIT_REPORT_REPOSITORY, EventAuditReportRepository } from "../domain/event-audit-report.repository";
import { PUBLIC_AUDIT_DATA_REPOSITORY, PublicAuditDataRepository } from "../domain/public-audit-data.repository";

export type VerifyPdfIntegrityResult =
  | { authentic: true; eventId: string; campaignName: string; eventName: string; generatedAt: string; participantCount: number }
  | { authentic: false };

@Injectable()
export class VerifyPdfIntegrityUseCase {
  constructor(
    @Inject(EVENT_AUDIT_REPORT_REPOSITORY) private readonly eventAuditReportRepository: EventAuditReportRepository,
    @Inject(PUBLIC_AUDIT_DATA_REPOSITORY) private readonly publicAuditDataRepository: PublicAuditDataRepository,
  ) {}

  async execute(buffer: Buffer): Promise<VerifyPdfIntegrityResult> {
    // Un archivo vacío no es "un documento que no coincide" — es una entrada
    // inválida. Se rechaza explícitamente ANTES de calcular hash o consultar
    // la base, en vez de dejarlo fluir como una búsqueda normal que "casi
    // con certeza" no encontraría coincidencia (spec §6.2).
    if (buffer.length === 0) throw new BadRequestException("el archivo está vacío");

    // Se hashea el buffer crudo tal cual, sin parsear ni reprocesar el PDF
    // de ninguna forma — cualquier reprocesamiento introduciría riesgo real
    // de falso positivo/negativo (spec §6.1).
    const pdfSha256 = createHash("sha256").update(buffer).digest("hex");

    const report = await this.eventAuditReportRepository.findByPdfSha256(pdfSha256);
    if (!report) return { authentic: false };

    const event = await this.publicAuditDataRepository.findEventForAudit(report.eventId);
    if (!event) return { authentic: false };

    return {
      authentic: true, eventId: report.eventId, campaignName: event.campaignName, eventName: event.eventName,
      generatedAt: report.generatedAt.toISOString(), participantCount: report.participantCount,
    };
  }
}
```

- [ ] **Step 4: Confirmar que pasa**

Run: `npx jest verify-pdf-integrity.use-case.spec --runInBand`
Expected: PASS.

- [ ] **Step 5: Endpoint**

En `apps/api/src/modules/public-audit/presentation/public-audit.controller.ts`, reemplazar el contenido completo:
```ts
import { BadRequestException, Body, Controller, Get, Param, Post, UploadedFile, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { memoryStorage } from "multer";
import { ThrottlerGuard, Throttle } from "@nestjs/throttler";
import { UseGuards } from "@nestjs/common";
import { GetEventAuditDataUseCase } from "../application/get-event-audit-data.use-case";
import { VerifyPdfIntegrityUseCase } from "../application/verify-pdf-integrity.use-case";

@Controller("public/audit")
export class PublicAuditController {
  constructor(
    private readonly getEventAuditData: GetEventAuditDataUseCase,
    private readonly verifyPdfIntegrity: VerifyPdfIntegrityUseCase,
  ) {}

  @Get("events/:eventId")
  getEventAudit(@Param("eventId") eventId: string) {
    return this.getEventAuditData.execute(eventId);
  }

  @Post("verify-pdf")
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 3, ttl: 300_000 } })
  @UseInterceptors(FileInterceptor("file", { storage: memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } }))
  verifyPdf(@UploadedFile() file: Express.Multer.File) {
    if (!file) throw new BadRequestException("falta el archivo");
    return this.verifyPdfIntegrity.execute(file.buffer);
  }
}
```

- [ ] **Step 6: Registrar en el módulo**

En `apps/api/src/modules/public-audit/public-audit.module.ts`:
```ts
import { VerifyPdfIntegrityUseCase } from "./application/verify-pdf-integrity.use-case";
```
```ts
    GetEventAuditDataUseCase,
    VerifyPdfIntegrityUseCase,
```

- [ ] **Step 7: e2e real — casos adversariales completos**

Agregar al `public-audit.controller.e2e-spec.ts`:
```ts
  describe("POST /public/audit/verify-pdf", () => {
    it("400 si el archivo está vacío, sin llegar a buscar coincidencia", async () => {
      const res = await request(app.getHttpServer())
        .post("/public/audit/verify-pdf")
        .attach("file", Buffer.alloc(0), "vacio.pdf");

      expect(res.status).toBe(400);
    });

    it("flujo real: el PDF oficial real reporta authentic true; el mismo archivo con un byte alterado reporta authentic false", async () => {
      const campaign = await prisma.campaign.create({
        data: { name: `Campaña verify-pdf e2e ${Date.now()}`, description: "desc", currency: "USDT_BEP20", rules: "reglas" },
      });
      createdCampaignIds.push(campaign.id);
      const event = await prisma.event.create({
        data: {
          campaignId: campaign.id, name: "Evento verify-pdf", prizeDescription: "100 USDT",
          eventDate: new Date(Date.now() - 60_000), selectionMethod: "BLOCKCHAIN", digitCount: 2,
          maxBuyersPerNumber: 1, numberPrice: 1, salesCutoffMinutes: 0, status: "ACTIVA",
        },
      });
      await prisma.order.create({
        data: {
          eventId: event.id, publicName: "Verificador", whatsapp: "+50688880001", quantity: 1, unitPrice: 1, totalValue: 1,
          currency: "USDT_BEP20", status: "APROBADA", expiresAt: new Date(Date.now() + 15 * 60_000),
          createdAt: new Date(Date.now() - 2 * 60_000),
          numbers: { create: [{ eventId: event.id, number: 4 }] },
        },
      });

      const audit = await request(app.getHttpServer()).get(`/public/audit/events/${event.id}`);
      const pdfUrl: string = audit.body.pdfReport.pdfUrl;
      const pdfResponse = await request(app.getHttpServer()).get(pdfUrl);
      expect(pdfResponse.status).toBe(200);
      const realPdfBytes: Buffer = pdfResponse.body;

      const authenticRes = await request(app.getHttpServer())
        .post("/public/audit/verify-pdf")
        .attach("file", realPdfBytes, "oficial.pdf");
      expect(authenticRes.body).toEqual(expect.objectContaining({ authentic: true, eventId: event.id }));

      const tampered = Buffer.from(realPdfBytes);
      tampered[tampered.length - 1] = tampered[tampered.length - 1] ^ 0xff;
      const tamperedRes = await request(app.getHttpServer())
        .post("/public/audit/verify-pdf")
        .attach("file", tampered, "alterado.pdf");
      expect(tamperedRes.body).toEqual({ authentic: false });
    });

    it("rate limiting real: la 4ª solicitud en la ventana responde 429", async () => {
      const attempt = () =>
        request(app.getHttpServer()).post("/public/audit/verify-pdf").attach("file", Buffer.from("contenido de prueba"), "x.pdf");

      for (let i = 0; i < 3; i++) {
        const res = await attempt();
        expect(res.status).toBe(200);
      }
      const fourth = await attempt();
      expect(fourth.status).toBe(429);
    });
  });
```

Run: `set -a && source ../../.env && set +a && npx jest --config ./test/jest-e2e.json public-audit.controller.e2e-spec --runInBand`
Expected: PASS.

- [ ] **Step 8: Regresión completa**

Run: `npx jest --runInBand && npx jest --config ./test/jest-e2e.json --runInBand`
Expected: PASS.

- [ ] **Step 9: Commit**

```bash
git add apps/api/src/modules/public-audit
git commit -m "feat: add VerifyPdfIntegrityUseCase and POST /public/audit/verify-pdf (rigor máximo)"
```

---

### Task 11: Frontend — copy.ts + `EventAuditScreen.tsx`

**Files:**
- Modify: `apps/web/src/shared/copy.ts`
- Create: `apps/web/src/features/public/EventAuditScreen.tsx`
- Create: `apps/web/src/features/public/EventAuditScreen.test.tsx`

**Nota de convención**: releer `apps/web/src/features/public/PublicCampaignScreen.test.tsx` (o el archivo real que corresponda) antes de escribir — este directorio usa `QueryClientProvider` + `MemoryRouter`/`Routes`/`Route` (sin `AuthContext`, son pantallas públicas), y `apiFetch` mockeado con `mockImplementation` branching por `path`, con un `throw new Error` de ruta no mockeada como red de seguridad — confirmar que sigue siendo así antes de asumir.

**Interfaces:**
- Produce: namespace `copy.publicAudit` en `copy.ts`; `EventAuditScreen` (componente, sin props — obtiene `campaignId`/`eventId` de `useParams`).

- [ ] **Step 1: Copy**

En `apps/web/src/shared/copy.ts`, insertar un namespace nuevo justo antes del cierre final `} as const;` (después del bloque `support: { ... }`):
```ts
  publicAudit: {
    title: "Auditoría del evento",
    viewLink: "Ver auditoría de este evento",
    pendingCutoffNote: "El reporte oficial de participantes estará disponible cuando cierren las ventas de este evento.",
    officialParticipantsLabel: (count: number) => `Participantes oficiales: ${count}`,
    liveParticipantsLabel: (count: number) => `Participantes en tiempo real (aún no oficial): ${count}`,
    downloadPdfButton: "Descargar PDF oficial",
    pdfHashLabel: "SHA256 del PDF",
    walletsTitle: "Historial de wallets receptoras",
    walletActiveBadge: "Activa",
    formulaLabel: "Fórmula utilizada",
    resultLabel: "Resultado calculado",
    blockLabel: "Bloque utilizado",
    attemptHistoryTitle: "Historial de intentos",
    winnerTitle: "Ganador",
    deliveredSummary: (wallet: string, txHash: string) => `Entregado a ${wallet} — tx: ${txHash}`,
    deliveryPendingNote: "La entrega del premio todavía no se registró.",
    verifyTitle: "Verificar un PDF",
    verifyFileLabel: "Archivo PDF",
    verifyButton: "Verificar",
    verifyAuthenticResult: "Documento auténtico — coincide con el PDF oficial de este evento.",
    verifyNotAuthenticResult: "Este documento no coincide con ningún PDF oficial conocido.",
  },
```

- [ ] **Step 2: Test que falla**

`apps/web/src/features/public/EventAuditScreen.test.tsx`:
```ts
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
import { copy } from "../../shared/copy";
import { EventAuditScreen } from "./EventAuditScreen";

function renderScreen() {
  const queryClient = new QueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/participar/c1/e1/auditoria"]}>
        <Routes>
          <Route path="/participar/:campaignId/:eventId/auditoria" element={<EventAuditScreen />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const basePendingData = {
  eventId: "e1", campaignId: "c1", campaignName: "Festival Cripto", eventName: "Evento 1",
  eventDate: "2026-12-01T20:00:00.000Z", selectionMethod: "BLOCKCHAIN",
  liveApprovedParticipantCount: 5, pdfReportStatus: "pendiente_cierre_ventas", pdfReport: null,
  wallets: [], draw: null, attemptHistory: [], winner: null,
};

describe("EventAuditScreen", () => {
  it("muestra el estado pendiente de cierre de ventas y el conteo en tiempo real", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string) => {
      if (path === "/public/audit/events/e1") return Promise.resolve(basePendingData);
      throw new Error(`ruta no mockeada: ${path}`);
    });
    renderScreen();

    await waitFor(() => expect(screen.getByText(copy.publicAudit.pendingCutoffNote)).toBeInTheDocument());
    expect(screen.getByText(copy.publicAudit.liveParticipantsLabel(5))).toBeInTheDocument();
  });

  it("muestra el PDF oficial, su hash, el ganador y la entrega cuando ya están disponibles", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string) => {
      if (path === "/public/audit/events/e1") {
        return Promise.resolve({
          ...basePendingData, pdfReportStatus: "disponible",
          pdfReport: { pdfUrl: "/uploads/events/e1/audit-reports/x.pdf", pdfSha256: "a".repeat(64), generatedAt: "2026-11-01T00:00:00.000Z", participantCount: 3 },
          draw: {
            method: "BLOCKCHAIN", status: "COMPLETADO", winningNumber: "07", blockNumber: "123456", blockHash: "0xabc",
            sha256Hash: "deadbeef", formulaDescription: "sha256(blockHash + eventId) mod 10^digitCount",
            lotteryName: null, officialUrl: null, screenshotUrl: null,
          },
          winner: {
            publicName: "Ana Pérez", numbers: [7], quantity: 1,
            prizeDelivery: { destinationWallet: "0x1111111111111111111111111111111111111111", deliveryTxHash: "0xdeliveryhash", deliveredAt: "2026-08-01T12:00:00.000Z" },
          },
        });
      }
      throw new Error(`ruta no mockeada: ${path}`);
    });
    renderScreen();

    await waitFor(() => expect(screen.getByText("a".repeat(64))).toBeInTheDocument());
    expect(screen.getByRole("link", { name: copy.publicAudit.downloadPdfButton })).toHaveAttribute("href", "/uploads/events/e1/audit-reports/x.pdf");
    expect(screen.getByText("Ana Pérez")).toBeInTheDocument();
    expect(screen.getByText(copy.publicAudit.deliveredSummary("0x1111111111111111111111111111111111111111", "0xdeliveryhash"))).toBeInTheDocument();
  });

  it("el formulario de verificación llama a POST /public/audit/verify-pdf y muestra el resultado", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string, options?: RequestInit) => {
      if (path === "/public/audit/events/e1" && !options) return Promise.resolve(basePendingData);
      if (path === "/public/audit/verify-pdf" && options?.method === "POST") return Promise.resolve({ authentic: true, eventId: "e1", campaignName: "Festival Cripto", eventName: "Evento 1", generatedAt: "2026-11-01T00:00:00.000Z", participantCount: 3 });
      throw new Error(`ruta no mockeada: ${path} ${options?.method ?? "GET"}`);
    });
    const user = userEvent.setup();
    renderScreen();
    await waitFor(() => expect(screen.getByLabelText(copy.publicAudit.verifyFileLabel)).toBeInTheDocument());

    const file = new File(["%PDF-1.4 contenido"], "documento.pdf", { type: "application/pdf" });
    await user.upload(screen.getByLabelText(copy.publicAudit.verifyFileLabel), file);
    await user.click(screen.getByRole("button", { name: copy.publicAudit.verifyButton }));

    await waitFor(() => expect(screen.getByText(copy.publicAudit.verifyAuthenticResult)).toBeInTheDocument());
    expect(apiFetch).toHaveBeenCalledWith("/public/audit/verify-pdf", expect.objectContaining({ method: "POST" }));
  });
});
```

- [ ] **Step 3: Confirmar que falla**

Run: `cd apps/web && npx vitest run src/features/public/EventAuditScreen.test.tsx`
Expected: FAIL — el componente no existe.

- [ ] **Step 4: Implementar**

`apps/web/src/features/public/EventAuditScreen.tsx`:
```tsx
import { FormEvent, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useParams } from "react-router-dom";
import { apiFetch } from "../../shared/api/http-client";
import { copy } from "../../shared/copy";
import { PublicShell } from "./PublicShell";

interface PublicAuditEventData {
  eventId: string;
  campaignId: string;
  campaignName: string;
  eventName: string;
  eventDate: string;
  selectionMethod: "BLOCKCHAIN" | "LOTTERY";
  liveApprovedParticipantCount: number;
  pdfReportStatus: "pendiente_cierre_ventas" | "disponible";
  pdfReport: { pdfUrl: string; pdfSha256: string; generatedAt: string; participantCount: number } | null;
  wallets: { address: string; label: string | null; isActive: boolean; createdAt: string; deactivatedAt: string | null }[];
  draw: {
    method: "BLOCKCHAIN" | "LOTTERY"; status: string; winningNumber: string | null; blockNumber: string | null;
    blockHash: string | null; sha256Hash: string | null; formulaDescription: string;
    lotteryName: string | null; officialUrl: string | null; screenshotUrl: string | null;
  } | null;
  attemptHistory: { action: string; createdAt: string; detail: Record<string, unknown> }[];
  winner: {
    publicName: string; numbers: number[]; quantity: number;
    prizeDelivery: { destinationWallet: string; deliveryTxHash: string; deliveredAt: string } | null;
  } | null;
}

interface VerifyPdfResult {
  authentic: boolean;
}

export function EventAuditScreen() {
  const { eventId } = useParams<{ campaignId: string; eventId: string }>();
  const [verifyFile, setVerifyFile] = useState<File | null>(null);

  const auditQuery = useQuery({
    queryKey: ["public", "audit", "events", eventId],
    queryFn: () => apiFetch<PublicAuditEventData>(`/public/audit/events/${eventId}`),
  });

  const verifyMutation = useMutation({
    mutationFn: async () => {
      const formData = new FormData();
      formData.append("file", verifyFile!);
      return apiFetch<VerifyPdfResult>("/public/audit/verify-pdf", { method: "POST", body: formData });
    },
  });

  function handleVerify(event: FormEvent) {
    event.preventDefault();
    if (!verifyFile) return;
    verifyMutation.mutate();
  }

  if (!auditQuery.data) {
    return (
      <PublicShell>
        <p className="text-text-secondary">{copy.common.loading}</p>
      </PublicShell>
    );
  }

  const data = auditQuery.data;

  return (
    <PublicShell>
      <h1 className="mb-2 text-xl font-bold text-text-primary">{copy.publicAudit.title}</h1>
      <p className="mb-6 text-text-secondary">{data.campaignName} — {data.eventName}</p>

      {data.pdfReportStatus === "pendiente_cierre_ventas" && (
        <p className="mb-4 text-sm text-text-secondary">{copy.publicAudit.pendingCutoffNote}</p>
      )}
      <p className="mb-4 text-sm text-text-secondary">
        {data.pdfReportStatus === "disponible" && data.pdfReport
          ? copy.publicAudit.officialParticipantsLabel(data.pdfReport.participantCount)
          : copy.publicAudit.liveParticipantsLabel(data.liveApprovedParticipantCount)}
      </p>

      {data.pdfReport && (
        <div className="mb-6 rounded bg-surface-secondary p-3 text-sm">
          <a href={data.pdfReport.pdfUrl} className="text-brand-primary" target="_blank" rel="noreferrer">
            {copy.publicAudit.downloadPdfButton}
          </a>
          <p className="mt-1 text-xs text-text-secondary">{copy.publicAudit.pdfHashLabel}: {data.pdfReport.pdfSha256}</p>
        </div>
      )}

      <h2 className="mb-2 text-sm font-semibold text-text-secondary">{copy.publicAudit.walletsTitle}</h2>
      <ul className="mb-6 space-y-1">
        {data.wallets.map((w) => (
          <li key={w.address} className="text-xs text-text-secondary">
            {w.address}{w.isActive && <span> — {copy.publicAudit.walletActiveBadge}</span>}
          </li>
        ))}
      </ul>

      {data.draw && (
        <div className="mb-6 space-y-1 text-sm text-text-secondary">
          <p>{copy.publicAudit.formulaLabel}: {data.draw.formulaDescription}</p>
          {data.draw.blockNumber && <p>{copy.publicAudit.blockLabel}: {data.draw.blockNumber} ({data.draw.blockHash})</p>}
          {data.draw.winningNumber && <p>{copy.publicAudit.resultLabel}: {data.draw.winningNumber}</p>}
        </div>
      )}

      {data.attemptHistory.length > 0 && (
        <div className="mb-6">
          <h2 className="mb-2 text-sm font-semibold text-text-secondary">{copy.publicAudit.attemptHistoryTitle}</h2>
          <ul className="space-y-1">
            {data.attemptHistory.map((entry, index) => (
              <li key={index} className="text-xs text-text-secondary">{entry.action} — {new Date(entry.createdAt).toLocaleString()}</li>
            ))}
          </ul>
        </div>
      )}

      {data.winner && (
        <div className="mb-6">
          <h2 className="mb-2 text-sm font-semibold text-text-secondary">{copy.publicAudit.winnerTitle}</h2>
          <p className="text-sm text-text-primary">{data.winner.publicName} — {data.winner.numbers.join(", ")}</p>
          <p className="text-xs text-text-secondary">
            {data.winner.prizeDelivery
              ? copy.publicAudit.deliveredSummary(data.winner.prizeDelivery.destinationWallet, data.winner.prizeDelivery.deliveryTxHash)
              : copy.publicAudit.deliveryPendingNote}
          </p>
        </div>
      )}

      <h2 className="mb-2 text-sm font-semibold text-text-secondary">{copy.publicAudit.verifyTitle}</h2>
      <form onSubmit={handleVerify} className="space-y-2">
        <label className="block text-xs text-text-secondary" htmlFor="verifyFile">{copy.publicAudit.verifyFileLabel}</label>
        <input
          id="verifyFile" type="file" accept="application/pdf"
          onChange={(e) => setVerifyFile(e.target.files?.[0] ?? null)}
          className="text-sm text-text-secondary"
        />
        <button type="submit" className="rounded bg-brand-gradient px-4 py-2 text-sm font-semibold text-white">
          {copy.publicAudit.verifyButton}
        </button>
      </form>
      {verifyMutation.data && (
        <p className="mt-2 text-sm text-text-primary">
          {verifyMutation.data.authentic ? copy.publicAudit.verifyAuthenticResult : copy.publicAudit.verifyNotAuthenticResult}
        </p>
      )}
    </PublicShell>
  );
}
```

- [ ] **Step 5: Confirmar que pasa**

Run: `npx vitest run src/features/public/EventAuditScreen.test.tsx`
Expected: PASS.

- [ ] **Step 6: Regresión completa de frontend**

Run: `npx vitest run`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add apps/web/src/shared/copy.ts apps/web/src/features/public/EventAuditScreen.tsx apps/web/src/features/public/EventAuditScreen.test.tsx
git commit -m "feat: add EventAuditScreen (public audit view + PDF verification form)"
```

---

### Task 12: Frontend — routing

**Files:**
- Modify: `apps/web/src/app/AppRouter.tsx`

**Interfaces:**
- Consumes: `EventAuditScreen` (Tarea 11).
- Produce: ruta pública `/participar/:campaignId/:eventId/auditoria`.

- [ ] **Step 1: Agregar el import y la ruta**

En `apps/web/src/app/AppRouter.tsx`, agregar el import junto a los demás componentes públicos:
```ts
import { EventAuditScreen } from "../features/public/EventAuditScreen";
```

Agregar la ruta dentro del bloque de rutas públicas de `AppRouter()` (junto a `/participar/:campaignId/:eventId`):
```tsx
        <Route path="/participar/:campaignId/:eventId/auditoria" element={<EventAuditScreen />} />
```

- [ ] **Step 2: Verificación manual de la ruta**

Run: `npx vitest run` (confirma que nada existente se rompió por el import nuevo)
Expected: PASS. (Esta tarea no tiene test propio — es solo wiring de routing; se verifica end-to-end en el checkpoint final, Tarea 14.)

- [ ] **Step 3: Commit**

```bash
git add apps/web/src/app/AppRouter.tsx
git commit -m "feat: add /participar/:campaignId/:eventId/auditoria route"
```

---

### Task 13: Frontend — enlace de descubrimiento en `PublicEventScreen.tsx` (única excepción aprobada)

**Nota crítica**: esta es la ÚNICA modificación permitida a un archivo de Módulos 2-6 en todo este plan, explícitamente aprobada por el usuario durante el brainstorming (spec §8). No tocar ninguna otra parte de `PublicEventScreen.tsx` más allá de lo descrito en este task — ni su lógica de captcha, ni el flujo de creación de orden, ni ningún otro JSX.

**Files:**
- Modify: `apps/web/src/features/public/PublicEventScreen.tsx`
- Modify: `apps/web/src/features/public/PublicEventScreen.test.tsx`

**Interfaces:**
- Consumes: ruta `/participar/:campaignId/:eventId/auditoria` (Tarea 12).

**Confirmado leyendo el archivo real**: usa `renderScreen()` con `MemoryRouter initialEntries={["/participar/c1/e1"]}` sobre la ruta `/participar/:campaignId/:eventId`, y un helper propio `mockApiByPath(handlers: Record<string, () => unknown>)` (no `mockResolvedValueOnce` secuencial) que llama a `apiFetch.mockImplementation` internamente — nunca se llama a `mockImplementation` directamente en los tests, siempre a través de `mockApiByPath`. `activeEventFixture` (línea 41-50) no declara `lotteryName` por defecto.

- [ ] **Step 1: Test que falla**

Agregar al final de `describe("PublicEventScreen", ...)` en `apps/web/src/features/public/PublicEventScreen.test.tsx`:
```ts
  it("muestra el link 'Ver auditoría de este evento' apuntando a la ruta correcta", async () => {
    mockApiByPath({
      "/public/events/e1": () => activeEventFixture,
      "/public/events/e1/numbers": () => [],
    });
    renderScreen();

    await waitFor(() => expect(screen.getByText("Evento 1")).toBeInTheDocument());
    expect(screen.getByRole("link", { name: "Ver auditoría de este evento" })).toHaveAttribute(
      "href", "/participar/c1/e1/auditoria",
    );
  });
```

- [ ] **Step 2: Confirmar que falla**

Run: `cd apps/web && npx vitest run src/features/public/PublicEventScreen.test.tsx`
Expected: FAIL — el link no existe todavía.

- [ ] **Step 3: Implementar — el único cambio permitido**

En `apps/web/src/features/public/PublicEventScreen.tsx`:

1. Agregar `Link` al import de `react-router-dom` (línea 3 actual: `import { useNavigate, useParams } from "react-router-dom";` → `import { Link, useNavigate, useParams } from "react-router-dom";`).
2. Destructurar `campaignId` además de `eventId` en la línea del `useParams` (línea 37 actual: `const { eventId } = useParams<{ campaignId: string; eventId: string }>();` → `const { campaignId, eventId } = useParams<{ campaignId: string; eventId: string }>();`).
3. Insertar el `<Link>` inmediatamente después del bloque de la nota de lotería (después de la línea 173 actual, antes del `{salesClosed ? ... }`):

```tsx
      <Link to={`/participar/${campaignId}/${eventId}/auditoria`} className="mb-6 inline-block text-sm text-brand-primary">
        Ver auditoría de este evento
      </Link>
```

No se toca ningún otro archivo, componente, hook, lógica de captcha, ni el flujo de creación de orden en este archivo.

- [ ] **Step 4: Confirmar que pasa**

Run: `npx vitest run src/features/public/PublicEventScreen.test.tsx`
Expected: PASS.

- [ ] **Step 5: Regresión completa de frontend**

Run: `npx vitest run`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/features/public/PublicEventScreen.tsx apps/web/src/features/public/PublicEventScreen.test.tsx
git commit -m "feat: add discovery link to public audit screen on PublicEventScreen (única excepción aprobada a la frontera de módulos)"
```

---

### Task 14: Cierre del módulo — regresión final y verificación manual sugerida

**Files:** ninguno (solo verificación).

- [ ] **Step 1: Regresión completa de todo el proyecto**

Run:
```bash
cd apps/api && set -a && source ../../.env && set +a && npx jest --runInBand && npx jest --config ./test/jest-e2e.json --runInBand
cd ../../apps/web && npx vitest run
```
Expected: PASS en ambos.

- [ ] **Step 2: Confirmar la frontera de módulos respetada**

Run: `git diff --stat 6c5ec16..HEAD -- apps/api/src/modules/campaigns apps/api/src/modules/orders apps/api/src/modules/payments apps/api/src/modules/lottery apps/api/src/modules/prizes apps/api/src/modules/support apps/api/src/modules/audit apps/web/src/features/public/PublicCampaignScreen.tsx apps/web/src/features/public/PublicCatalogScreen.tsx apps/web/src/features/public/PublicShell.tsx apps/web/src/features/public/OrderConfirmationScreen.tsx`
Expected: sin salida, salvo por `PublicEventScreen.tsx`/`PublicEventScreen.test.tsx` (Tarea 13, único cambio aprobado) si se incluyera en el rango — confirmar explícitamente que no aparece ningún otro archivo.

- [ ] **Step 3: Verificación manual real en navegador (sugerida, no bloqueante — CLAUDE.md §9 no exige checkpoint para este módulo)**

Con el stack de desarrollo corriendo: crear una campaña/evento de prueba con al menos una orden `APROBADA`, forzar el cierre de ventas (evento con `salesCutoffMinutes: 0` y `eventDate` en el pasado, o esperar al cierre real), visitar `/participar/:campaignId/:eventId/auditoria`, confirmar que el PDF se genera y es descargable, descargarlo, subirlo de vuelta al formulario de verificación, confirmar `authentic: true`; alterar un byte del archivo descargado y volver a subirlo, confirmar `authentic: false`. Confirmar también el link "Ver auditoría de este evento" desde `/participar/:campaignId/:eventId`.

- [ ] **Step 4: Limpiar cualquier dato de prueba temporal usado en el Step 3**

Mismo criterio ya aplicado al cierre de Módulo 6 — eliminar en el orden correcto de FKs (`EventAuditReport` → `EventDrawWinner`/`PrizeDelivery` si se crearon → `Order`/`OrderNumber` → `Event` → `Campaign`), verificando con consultas frescas que las filas realmente desaparecieron (no asumir que un `psql -c` con múltiples sentencias que reportó éxito realmente comprometió todo si alguna sentencia posterior falló — ver lección ya registrada de Módulo 6).

---

## Autorrevisión del plan

**Cobertura del spec**: los 11 puntos de la sección "Puntos del spec que requieren especial cuidado" del brief están cubiertos — frontera de módulos (Tareas 3, 5, 7, 13), modelo de datos (Tarea 1), PDF oficial con criterio determinístico y generación perezosa (Tareas 2, 4, 6), auditoría pública con whitelist de `AuditLog` (Tareas 7, 8), verificación de integridad con rechazo explícito de archivo vacío (Tarea 10), privacidad verificada con pruebas positivas en cada capa que toca `Order` (Tareas 5, 8, 10), rate limiting con test e2e real (Tarea 10), frontend con convención confirmada antes de escribir (Tareas 11-13), testing por capas con rigor máximo en las dos tareas correctas (Tareas 6, 9, 10), cierre sin checkpoint obligatorio pero con verificación manual sugerida (Tarea 14).

**Escaneo de placeholders**: sin `TBD`/`TODO`/código sin sentido en el plan. La Tarea 13 se escribió inicialmente con una condición de espera genérica dependiente de una convención no confirmada — se corrigió durante esta autorrevisión leyendo `PublicEventScreen.tsx` y `PublicEventScreen.test.tsx` reales (no solo `PublicCampaignScreen.test.tsx`, que es de una pantalla distinta) y reemplazando el Step 1 y las referencias de línea del Step 3 por código y números de línea verificados contra el archivo real, incluido el helper `mockApiByPath` real (no `mockImplementation` directo) que ese archivo específico usa.

**Consistencia de tipos**: `EventAuditReport`/`NewEventAuditReport` (Tarea 3) se usan sin cambios en Tareas 6, 8, 9, 10. `PublicAuditEventData` (Tarea 8) coincide exactamente con lo que consume `EventAuditScreen.tsx` (Tarea 11) campo por campo. `DrawAttemptHistoryEntry`/`DrawAttemptAction` (Tarea 7) se usan sin cambios en Tarea 8. `VerifyPdfIntegrityResult` (Tarea 10) coincide con la interfaz `VerifyPdfResult` del frontend (Tarea 11).
