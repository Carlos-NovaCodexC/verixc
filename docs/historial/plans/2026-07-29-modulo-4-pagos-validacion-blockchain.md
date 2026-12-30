# Módulo 4: Pagos y validación blockchain — Plan de Implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cerrar el ciclo de vida de una orden reservada — el participante envía el hash de su pago, el sistema lo valida contra BNB Smart Chain (wallet, token, monto, finalidad de bloque, unicidad), y decide `APROBADA`/`RECHAZADA`/`REQUIERE_REVISION`, con cola de revisión manual para Operador/Super Admin.

**Architecture:** Nuevo módulo NestJS `payments` (Clean Architecture por capas, mismo patrón de Módulos 2-3), que depende de `orders` (lee `Order` vía `OrderRepository` ya existente) y `campaigns` (agrega `Event.receivingWalletAddress`, protegido por `StepUpGuard` ya existente). Cliente RPC dual Ankr/Chainstack sobre `ethers` v6, con cross-check en paralelo. Frontend: extensión de `OrderConfirmationScreen`/`EventFormScreen` ya existentes + una pantalla admin nueva. Ver spec completa en `docs/superpowers/specs/2026-07-29-modulo-4-pagos-validacion-blockchain-design.md`.

**Tech Stack:** NestJS 10, TypeScript 5 (strict), PostgreSQL 16 + Prisma 5, `ethers` v6 (RPC/decodificación BEP20), `decimal.js` (comparación de montos sin error de punto flotante), React 18 + Vite 5 + Tailwind 3, Jest + supertest (backend), Vitest + React Testing Library + `@playwright/test` (frontend).

## Global Constraints

- Node.js 20 LTS, `pnpm` exclusivamente, TypeScript `strict: true` — mismos que Módulos 1-3.
- Sin comentarios de código salvo que expliquen un porqué no obvio (WHY, no WHAT).
- Conventional Commits (`feat:`, `test:`, `fix:`, `chore:`, `docs:`).
- Revisión proporcional al riesgo (CLAUDE.md §2.1): **rigor máximo** (revisión doble + verificación adversarial ejecutando el sistema real) en Tareas 3-12 (todo lo que valide montos/hashes/wallet/token/transacciones, y el cambio de wallet receptora); **revisión simple** (una sola ronda, ejecutando el sistema real) solo en Tarea 14 (`PaymentsReviewScreen`, listado sin lógica de validación propia).
- **Ningún test automatizado depende de red real hacia BSC/Ankr/Chainstack.** `BscProviderClient` se mockea a nivel de interfaz en todos los niveles (unit, integración, e2e) — nunca se mockea `fetch` crudo ni se golpea un RPC real. La verificación contra BSC Testnet real es exclusiva del checkpoint manual (Tarea 16, CLAUDE.md §9, CERRADO).
- Patrón de repositorio con puerto (`XxxRepository` + símbolo `XXX_REPOSITORY`, ver `EventRepository`/`OrderRepository`) para `PaymentRepository` — es un repositorio de datos. `BscRpcClient`/`EthersBscProviderClient` son clases inyectables planas sin símbolo de DI (mismo patrón que `TurnstileVerificationService` de Módulo 3) — son clientes de API externa, no repositorios.
- `Order.unitPrice`/`Order.totalValue` son `number` en el dominio (conversión `Decimal → Number` ya aplicada en `toDomainOrder`, Módulo 3) — **no** `Decimal`. La comparación de monto de pago (Tarea 4) usa `decimal.js` únicamente en el punto de comparación, para no perder precisión en montos on-chain de 18 decimales; el resto del módulo sigue usando `number` como el resto del dominio.
- `paymentAmountReceived` usa `@db.Decimal(30, 18)`, no `(18, 6)` como `unitPrice`/`totalValue` — necesita almacenar la precisión real on-chain de BEP20 (18 decimales), no la precisión contable de 6 decimales que basta para el precio esperado.
- Direcciones de wallet/contrato se normalizan siempre a su forma checksummed (`ethers.getAddress(...)`) antes de comparar o guardar — comparación de direcciones nunca sensible a mayúsculas/minúsculas por accidente.
- Variables de entorno nuevas van a `.env.example` en la tarea que las introduce, con los valores mainnet ya verificados contra BscScan (Tarea 6) y las variables testnet vacías con comentario "completar antes del checkpoint".
- Toda mutación de este módulo se registra en `AuditLog` (`RecordAuditEventUseCase`), mismo patrón de Módulos 1-3.

---

## Fase 0 — Modelo de datos

### Task 1: Migración aditiva — `Event.receivingWalletAddress`

**Files:**
- Modify: `apps/api/prisma/schema.prisma`

**Interfaces:**
- Consumes: modelo `Event` existente (Módulos 2-3, no se toca nada más).
- Produces: columna `Event.receivingWalletAddress String?` — consumida por el hilado de dominio + `change-event-status.use-case.ts` extendido (Tarea 3), `set-receiving-wallet.use-case.ts` (Tarea 9), `submit-payment-hash.use-case.ts` (Tarea 8).

- [ ] **Step 1: Agregar el campo al modelo `Event`**

En `apps/api/prisma/schema.prisma`, dentro de `model Event { ... }`, agregar la línea nueva junto a `salesCutoffMinutes` (no reordenar nada más):

```prisma
model Event {
  id                     String          @id @default(uuid())
  campaignId             String
  campaign               Campaign        @relation(fields: [campaignId], references: [id], onDelete: Cascade)
  name                   String
  prizeDescription       String
  eventDate              DateTime
  selectionMethod        SelectionMethod
  digitCount             Int
  maxBuyersPerNumber     Int
  numberPrice            Decimal         @db.Decimal(18, 6)
  salesCutoffMinutes     Int             @default(120)
  receivingWalletAddress String?
  status                 EventStatus     @default(BORRADOR)
  createdAt              DateTime        @default(now())
  updatedAt              DateTime        @updatedAt

  orders Order[]

  @@index([campaignId])
  @@index([status])
}
```

- [ ] **Step 2: Generar y aplicar la migración**

Run (desde `apps/api`, con el `.env` de desarrollo cargado):
```bash
set -a && source ../../.env && set +a && npx prisma migrate dev --name add_event_receiving_wallet_address
```
Expected: migración aplicada, `migration.sql` contiene únicamente `ALTER TABLE "Event" ADD COLUMN "receivingWalletAddress" TEXT;` (columna nullable, sin default — aditiva, no reabre Módulo 2/3, no requiere backfill).

- [ ] **Step 3: Commit**

```bash
git add apps/api/prisma/schema.prisma apps/api/prisma/migrations
git commit -m "feat: add Event.receivingWalletAddress (additive migration)"
```

---

### Task 2: Migración aditiva — campos de pago en `Order`

**Files:**
- Modify: `apps/api/prisma/schema.prisma`

**Interfaces:**
- Consumes: modelo `Order` existente (Módulo 3, no se toca nada más).
- Produces: `paymentTxHash`, `paymentTokenContract`, `paymentAmountReceived`, `paymentBlockNumber`, `paymentSubmittedAt`, `paymentValidatedAt`, `paymentSubmissionAttempts`, `staffReviewNote` — consumidos por `PaymentRepository` (Tarea 7).

- [ ] **Step 1: Agregar los campos al modelo `Order`**

En `apps/api/prisma/schema.prisma`, dentro de `model Order { ... }`, agregar después de `numbers OrderNumber[]` (antes de los `@@index`):

```prisma
model Order {
  id          String      @id @default(uuid())
  accessToken String      @unique @default(uuid())
  eventId     String
  event       Event       @relation(fields: [eventId], references: [id])

  publicName  String
  whatsapp    String
  telegram    String?
  email       String?

  quantity    Int
  unitPrice   Decimal     @db.Decimal(18, 6)
  totalValue  Decimal     @db.Decimal(18, 6)
  currency    CampaignCurrency

  status      OrderStatus @default(RESERVADA)
  expiresAt   DateTime

  ip          String?
  userAgent   String?

  paymentTxHash             String?   @unique
  paymentTokenContract      String?
  paymentAmountReceived     Decimal?  @db.Decimal(30, 18)
  paymentBlockNumber        BigInt?
  paymentSubmittedAt        DateTime?
  paymentValidatedAt        DateTime?
  paymentSubmissionAttempts Int       @default(0)
  staffReviewNote           String?

  createdAt   DateTime    @default(now())
  updatedAt   DateTime    @updatedAt

  numbers     OrderNumber[]

  @@index([eventId, status])
  @@index([accessToken])
  @@index([expiresAt])
  @@index([whatsapp])
}
```

- [ ] **Step 2: Generar y aplicar la migración**

Run:
```bash
set -a && source ../../.env && set +a && npx prisma migrate dev --name add_order_payment_fields
```
Expected: migración aplicada, todos los campos nuevos nullable o con `@default(0)` (`paymentSubmissionAttempts`) — ninguna fila existente requiere backfill. Confirmar que `npx prisma generate` corrió automáticamente (parte del comando `migrate dev`) y el cliente Prisma tiene los nuevos campos.

- [ ] **Step 3: Commit**

```bash
git add apps/api/prisma/schema.prisma apps/api/prisma/migrations
git commit -m "feat: add Order payment fields (additive migration)"
```

---

### Task 3: Hilar `Event.receivingWalletAddress` por el dominio de `campaigns` + regla "ACTIVA requiere wallet"

**Files:**
- Modify: `apps/api/src/modules/campaigns/domain/event.ts`
- Modify: `apps/api/src/modules/campaigns/infrastructure/prisma-event.repository.ts`
- Modify: `apps/api/src/modules/campaigns/application/change-event-status.use-case.ts`
- Modify: `apps/api/src/modules/campaigns/application/change-event-status.use-case.spec.ts`

**Interfaces:**
- Consumes: columna `Event.receivingWalletAddress` (Tarea 1).
- Produces: `Event.receivingWalletAddress: string | null` en el tipo de dominio — consumido por `submit-payment-hash.use-case.ts` (Tarea 8), `set-receiving-wallet.use-case.ts` (Tarea 9); regla de dominio "no se puede activar un evento sin wallet receptora" en `ChangeEventStatusUseCase`.

**Nota:** esta tarea solo agrega la **lectura** del campo (tipo `Event` + confirmación de que `PrismaEventRepository` ya lo expone sin cambios). La **escritura** es intencionalmente distinta a la del resto de los campos de `Event`: en vez de sumarlo a `UpdatableEventFields` (lo que lo dejaría escribible desde `update-event.use-case.ts` de Módulo 2, sin `StepUpGuard`), la Tarea 9 agrega un método dedicado `EventRepository.updateReceivingWalletAddress(id, address)`, separado de `update()`, para que la única vía de escritura pase por el endpoint protegido con step-up. `UpdatableEventFields`/`NewEvent`/`CreateEventInput`/`UpdateEventInput` **no** se tocan en esta tarea ni en la 9.

- [ ] **Step 1: Agregar el campo al tipo `Event` de dominio**

En `apps/api/src/modules/campaigns/domain/event.ts`, agregar `receivingWalletAddress` a la interfaz `Event` (no a `NewEvent` ni `UpdatableEventFields` — ver nota arriba):

```ts
export interface Event {
  id: string;
  campaignId: string;
  name: string;
  prizeDescription: string;
  eventDate: Date;
  selectionMethod: SelectionMethod;
  digitCount: number;
  maxBuyersPerNumber: number;
  numberPrice: number;
  salesCutoffMinutes: number;
  receivingWalletAddress: string | null;
  status: EventStatus;
  createdAt: Date;
  updatedAt: Date;
}
```

- [ ] **Step 2: Confirmar que `PrismaEventRepository` ya expone el campo sin cambios de código**

`receivingWalletAddress` es un `String?` en Prisma (no `Decimal`), así que `toDomainEvent` (la función que convierte `numberPrice: Decimal → number`) no necesita tocarlo — Prisma ya lo entrega como `string | null` directamente. Confirmar leyendo `apps/api/src/modules/campaigns/infrastructure/prisma-event.repository.ts`: como `create`/`findById`/`listByCampaign`/`update` hacen spread del row de Prisma (`{ ...raw, numberPrice: Number(raw.numberPrice) }`), el campo nuevo ya viaja correctamente sin ningún cambio en este archivo. No hay Step de código aquí — solo confirmar (leer el archivo) que no hace falta tocarlo.

- [ ] **Step 3: Escribir el test que falla para la regla "ACTIVA requiere wallet"**

En `apps/api/src/modules/campaigns/application/change-event-status.use-case.spec.ts`, agregar `receivingWalletAddress: "0xWallet0000000000000000000000000000000"` al `baseEvent` existente (para que los tests ya existentes seguir pasando sin cambiar su intención), y agregar un test nuevo:

```ts
const baseEvent = {
  id: "event-1", campaignId: "campaign-1", name: "x", prizeDescription: "x",
  eventDate: new Date(), selectionMethod: "BLOCKCHAIN" as const, digitCount: 3,
  maxBuyersPerNumber: 5, numberPrice: 2, salesCutoffMinutes: 120,
  receivingWalletAddress: "0xWallet0000000000000000000000000000000",
  createdAt: new Date(), updatedAt: new Date(),
};
```

```ts
  it("lanza ConflictException al intentar activar un evento sin wallet receptora configurada", async () => {
    const eventRepository = makeRepository({ findById: jest.fn().mockResolvedValue({ ...baseEvent, receivingWalletAddress: null }) });
    const campaignRepository = makeCampaignRepository();
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new ChangeEventStatusUseCase(eventRepository, campaignRepository, recordAuditEvent);

    await expect(useCase.execute("campaign-1", "event-1", "ACTIVA", "actor-1")).rejects.toThrow(
      "el evento debe tener una wallet receptora configurada para activarse",
    );
  });
```

(Usar los nombres exactos de los helpers `makeRepository`/`makeCampaignRepository` ya presentes en el archivo — si el archivo actual solo tiene un helper combinado, adaptar la llamada a la forma real existente sin cambiar su comportamiento.)

- [ ] **Step 4: Ejecutar y confirmar que falla**

Run: `cd apps/api && npx jest change-event-status.use-case.spec.ts`
Expected: FAIL — el test nuevo falla porque la regla todavía no existe (la activación no lanza el error esperado).

- [ ] **Step 5: Implementar la regla en `ChangeEventStatusUseCase`**

En `apps/api/src/modules/campaigns/application/change-event-status.use-case.ts`, agregar el chequeo junto al de campaña `ACTIVA`:

```ts
    if (status === "ACTIVA") {
      const campaign = await this.campaignRepository.findById(campaignId);
      if (!campaign || campaign.status !== "ACTIVA") {
        throw new ConflictException("la campaña debe estar ACTIVA para activar el evento");
      }
      if (!event.receivingWalletAddress) {
        throw new ConflictException("el evento debe tener una wallet receptora configurada para activarse");
      }
    }
```

- [ ] **Step 6: Ejecutar y confirmar que pasa, incluidos los tests existentes (regresión)**

Run: `npx jest change-event-status.use-case.spec.ts`
Expected: PASS — **todos** los tests del archivo (los ya existentes de Módulo 2 más el nuevo), confirmando que agregar `receivingWalletAddress` al `baseEvent` no rompió ningún caso previo.

- [ ] **Step 7: Correr la suite completa de `campaigns` para confirmar que no hay regresión más amplia**

Run: `npx jest src/modules/campaigns`
Expected: PASS — todos los specs de Módulo 2 (incluyendo `events.controller.e2e-spec.ts`, `create-event.use-case.spec.ts`, `update-event.use-case.spec.ts`) siguen en verde sin haber sido tocados por esta tarea.

- [ ] **Step 8: Commit**

```bash
git add apps/api/src/modules/campaigns
git commit -m "feat: require receivingWalletAddress to activate an Event"
```

---

## Fase 1 — Dominio: tipos, mapeo de contratos, y la regla de decisión

### Task 4: `token-registry.ts` + `payment-validation-result.ts` (`decidePayment`)

**Files:**
- Create: `apps/api/src/modules/payments/domain/token-registry.ts`
- Create: `apps/api/src/modules/payments/domain/token-registry.spec.ts`
- Create: `apps/api/src/modules/payments/domain/payment-validation-result.ts`
- Create: `apps/api/src/modules/payments/domain/payment-validation-result.spec.ts`
- Modify: `apps/api/package.json` (agregar `decimal.js`)

**Interfaces:**
- Consumes: `OrderCurrency` de `apps/api/src/modules/orders/domain/order.ts` (tipo `"USDT_BEP20" | "USDC_BEP20"`, ya existente).
- Produces:
  - `getTokenContractAddress(currency: OrderCurrency, network: "mainnet" | "testnet"): string` — usada por `submit-payment-hash.use-case.ts` (Tarea 8).
  - `TransferLookupResult` (tipo discriminado) y `decidePayment(input: PaymentEvaluationInput): PaymentDecision` — usados por `submit-payment-hash.use-case.ts` (Tarea 8) y producidos/consumidos por `BscRpcClient` (Tareas 5-6).

- [ ] **Step 1: Agregar `decimal.js` como dependencia**

```bash
cd apps/api && pnpm add decimal.js && pnpm add -D @types/decimal.js
```

- [ ] **Step 2: Escribir el test que falla para `token-registry.ts`**

```ts
// apps/api/src/modules/payments/domain/token-registry.spec.ts
import { getTokenContractAddress } from "./token-registry";

describe("getTokenContractAddress", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it("devuelve la dirección de USDT mainnet verificada contra BscScan", () => {
    process.env.BSC_USDT_CONTRACT_ADDRESS_MAINNET = "0x55d398326f99059fF775485246999027B3197955";
    expect(getTokenContractAddress("USDT_BEP20", "mainnet")).toBe(
      "0x55d398326f99059fF775485246999027B3197955",
    );
  });

  it("devuelve la dirección de USDC mainnet verificada contra BscScan", () => {
    process.env.BSC_USDC_CONTRACT_ADDRESS_MAINNET = "0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d";
    expect(getTokenContractAddress("USDC_BEP20", "mainnet")).toBe(
      "0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d",
    );
  });

  it("lee la variable de testnet correspondiente cuando network=testnet", () => {
    process.env.BSC_USDT_CONTRACT_ADDRESS_TESTNET = "0xTestAddress";
    expect(getTokenContractAddress("USDT_BEP20", "testnet")).toBe("0xTestAddress");
  });

  it("lanza un error claro si la variable de entorno no está configurada", () => {
    delete process.env.BSC_USDT_CONTRACT_ADDRESS_TESTNET;
    expect(() => getTokenContractAddress("USDT_BEP20", "testnet")).toThrow(
      "falta configurar BSC_USDT_CONTRACT_ADDRESS_TESTNET",
    );
  });
});
```

- [ ] **Step 3: Ejecutar y confirmar que falla**

Run: `cd apps/api && npx jest token-registry.spec.ts`
Expected: FAIL — `Cannot find module './token-registry'`.

- [ ] **Step 4: Implementar `token-registry.ts`**

```ts
// apps/api/src/modules/payments/domain/token-registry.ts
import { OrderCurrency } from "../../orders/domain/order";

export type BscNetwork = "mainnet" | "testnet";

// Direcciones de contrato mainnet verificadas directamente contra BscScan
// (páginas de contrato indican explícitamente "18 Decimals" para ambas,
// consultado el 2026-07-29):
//   USDT BEP20 (Binance-Peg BSC-USD): https://bscscan.com/token/0x55d398326f99059ff775485246999027b3197955
//   USDC BEP20 (Binance-Peg USD Coin): https://bscscan.com/token/0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d
// BSC Testnet NO tiene un contrato oficial único de USDT/USDC (se hallaron
// 6+ despliegues "USDT" independientes en testnet.bscscan.com, cada uno con
// distinto totalSupply) — por eso las variables *_TESTNET no tienen default
// y los decimales nunca se hardcodean en ningún lado de este módulo, se leen
// on-chain vía decimals() (ver infrastructure/bsc-provider.client.ts).
const CURRENCY_TOKEN_KEY: Record<OrderCurrency, "USDT" | "USDC"> = {
  USDT_BEP20: "USDT",
  USDC_BEP20: "USDC",
};

export function getTokenContractAddress(currency: OrderCurrency, network: BscNetwork): string {
  const tokenKey = CURRENCY_TOKEN_KEY[currency];
  const envVar = `BSC_${tokenKey}_CONTRACT_ADDRESS_${network.toUpperCase()}`;
  const address = process.env[envVar];
  if (!address) throw new Error(`falta configurar ${envVar}`);
  return address;
}
```

- [ ] **Step 5: Ejecutar y confirmar que pasa**

Run: `npx jest token-registry.spec.ts`
Expected: PASS (4 tests).

- [ ] **Step 6: Escribir el test que falla para `decidePayment`**

```ts
// apps/api/src/modules/payments/domain/payment-validation-result.spec.ts
import Decimal from "decimal.js";
import { decidePayment } from "./payment-validation-result";
import { TransferLookupResult } from "./payment-validation-result";

const WALLET = "0xReceivingWallet0000000000000000000000";
const TOKEN = "0xTokenContract00000000000000000000000000";

function confirmed(overrides: Partial<Extract<TransferLookupResult, { kind: "confirmed" }>> = {}): TransferLookupResult {
  return {
    kind: "confirmed",
    blockNumber: 100n,
    to: WALLET,
    tokenContract: TOKEN,
    amount: new Decimal("10"),
    ...overrides,
  };
}

describe("decidePayment", () => {
  it("aprueba cuando wallet, token y monto exacto coinciden", () => {
    const result = decidePayment({
      transfer: confirmed({ amount: new Decimal("10") }),
      expectedWallet: WALLET,
      expectedTokenContract: TOKEN,
      expectedAmount: 10,
    });
    expect(result).toEqual({ outcome: "aprobado" });
  });

  it("aprueba con nota de excedente cuando el monto es mayor al esperado", () => {
    const result = decidePayment({
      transfer: confirmed({ amount: new Decimal("10.5") }),
      expectedWallet: WALLET,
      expectedTokenContract: TOKEN,
      expectedAmount: 10,
    });
    expect(result).toEqual({ outcome: "aprobado", note: "monto-excedente" });
  });

  it("compara direcciones sin sensibilidad a mayúsculas/minúsculas", () => {
    const result = decidePayment({
      transfer: confirmed({ to: WALLET.toUpperCase(), tokenContract: TOKEN.toUpperCase() }),
      expectedWallet: WALLET.toLowerCase(),
      expectedTokenContract: TOKEN.toLowerCase(),
      expectedAmount: 10,
    });
    expect(result).toEqual({ outcome: "aprobado" });
  });

  it("requiere revisión cuando el monto es insuficiente", () => {
    const result = decidePayment({
      transfer: confirmed({ amount: new Decimal("9.999999") }),
      expectedWallet: WALLET,
      expectedTokenContract: TOKEN,
      expectedAmount: 10,
    });
    expect(result).toEqual({ outcome: "requiere-revision", reason: "monto-insuficiente" });
  });

  it("no pierde precisión con montos on-chain de 18 decimales (float nativo fallaría aquí)", () => {
    const result = decidePayment({
      transfer: confirmed({ amount: new Decimal("10.000000000000000001") }),
      expectedWallet: WALLET,
      expectedTokenContract: TOKEN,
      expectedAmount: 10,
    });
    expect(result).toEqual({ outcome: "aprobado", note: "monto-excedente" });
  });

  it("rechaza automáticamente cuando la wallet destino no coincide", () => {
    const result = decidePayment({
      transfer: confirmed({ to: "0xOtraWalletDistinta00000000000000000" }),
      expectedWallet: WALLET,
      expectedTokenContract: TOKEN,
      expectedAmount: 10,
    });
    expect(result).toEqual({ outcome: "rechazado", reason: "wallet-incorrecta" });
  });

  it("rechaza automáticamente cuando el contrato de token no coincide", () => {
    const result = decidePayment({
      transfer: confirmed({ tokenContract: "0xOtroTokenDistinto0000000000000000000" }),
      expectedWallet: WALLET,
      expectedTokenContract: TOKEN,
      expectedAmount: 10,
    });
    expect(result).toEqual({ outcome: "rechazado", reason: "token-incorrecto" });
  });

  it("requiere revisión cuando los proveedores RPC no coinciden (anomalía)", () => {
    const result = decidePayment({
      transfer: { kind: "anomaly", ankrSummary: "bloque 100", chainstackSummary: "bloque 101" },
      expectedWallet: WALLET,
      expectedTokenContract: TOKEN,
      expectedAmount: 10,
    });
    expect(result).toEqual({ outcome: "requiere-revision", reason: "anomalia-proveedores" });
  });

  it("queda pendiente cuando la transacción todavía no se encuentra", () => {
    const result = decidePayment({
      transfer: { kind: "not-found" },
      expectedWallet: WALLET,
      expectedTokenContract: TOKEN,
      expectedAmount: 10,
    });
    expect(result).toEqual({ outcome: "pendiente", reason: "no-encontrada" });
  });

  it("queda pendiente cuando el bloque todavía no alcanzó finalidad", () => {
    const result = decidePayment({
      transfer: { kind: "pending-finality" },
      expectedWallet: WALLET,
      expectedTokenContract: TOKEN,
      expectedAmount: 10,
    });
    expect(result).toEqual({ outcome: "pendiente", reason: "finalidad-pendiente" });
  });
});
```

- [ ] **Step 7: Ejecutar y confirmar que falla**

Run: `npx jest payment-validation-result.spec.ts`
Expected: FAIL — `Cannot find module './payment-validation-result'`.

- [ ] **Step 8: Implementar `payment-validation-result.ts`**

```ts
// apps/api/src/modules/payments/domain/payment-validation-result.ts
import Decimal from "decimal.js";

export type TransferLookupResult =
  | { kind: "not-found" }
  | { kind: "pending-finality" }
  | { kind: "anomaly"; ankrSummary: string; chainstackSummary: string }
  | { kind: "confirmed"; blockNumber: bigint; to: string; tokenContract: string; amount: Decimal };

export type PaymentDecision =
  | { outcome: "aprobado"; note?: "monto-excedente" }
  | { outcome: "rechazado"; reason: "wallet-incorrecta" | "token-incorrecto" }
  | { outcome: "requiere-revision"; reason: "monto-insuficiente" | "anomalia-proveedores" }
  | { outcome: "pendiente"; reason: "no-encontrada" | "finalidad-pendiente" };

export interface PaymentEvaluationInput {
  transfer: TransferLookupResult;
  expectedWallet: string;
  expectedTokenContract: string;
  expectedAmount: number;
}

export function decidePayment(input: PaymentEvaluationInput): PaymentDecision {
  const { transfer, expectedWallet, expectedTokenContract, expectedAmount } = input;

  if (transfer.kind === "not-found") return { outcome: "pendiente", reason: "no-encontrada" };
  if (transfer.kind === "pending-finality") return { outcome: "pendiente", reason: "finalidad-pendiente" };
  if (transfer.kind === "anomaly") return { outcome: "requiere-revision", reason: "anomalia-proveedores" };

  if (transfer.to.toLowerCase() !== expectedWallet.toLowerCase()) {
    return { outcome: "rechazado", reason: "wallet-incorrecta" };
  }
  if (transfer.tokenContract.toLowerCase() !== expectedTokenContract.toLowerCase()) {
    return { outcome: "rechazado", reason: "token-incorrecto" };
  }

  const expected = new Decimal(expectedAmount);
  if (transfer.amount.lessThan(expected)) {
    return { outcome: "requiere-revision", reason: "monto-insuficiente" };
  }
  if (transfer.amount.greaterThan(expected)) {
    return { outcome: "aprobado", note: "monto-excedente" };
  }
  return { outcome: "aprobado" };
}
```

- [ ] **Step 9: Ejecutar y confirmar que pasa**

Run: `npx jest payment-validation-result.spec.ts`
Expected: PASS (10 tests).

- [ ] **Step 10: Commit**

```bash
git add apps/api/package.json apps/api/pnpm-lock.yaml apps/api/src/modules/payments
git commit -m "feat: add token-registry and decidePayment domain logic for payments"
```

---

## Fase 2 — Cliente RPC dual (Ankr + Chainstack)

### Task 5: `BscProviderClient` — decodificación de transferencias BEP20 sobre un solo proveedor

**Files:**
- Create: `apps/api/src/modules/payments/infrastructure/bsc-provider.client.ts`
- Create: `apps/api/src/modules/payments/infrastructure/bsc-provider.client.spec.ts`
- Modify: `apps/api/package.json` (agregar `ethers`)

**Interfaces:**
- Consumes: nada de tareas anteriores (tipos propios).
- Produces: `RawTransferLookup` (tipo), `BscProviderClient` (interfaz con `getTransfer(txHash): Promise<RawTransferLookup>`), `EthersBscProviderClient` (implementación) — consumidos por `BscRpcClient` (Tarea 6), que se instancia dos veces (una por Ankr, una por Chainstack) sobre la misma clase.

**Corrección aplicada durante la ejecución (hallazgo señalado por el usuario en el checkpoint de la Fase 1, corregido de inmediato en vez de diferirlo):** el código de abajo (tal como quedó escrito en el plan original) tomaba el *primer* log `Transfer` del recibo sin más criterio — si una transacción real emite varios (ej. un swap que termina en el pago), podía tomar el equivocado. **El archivo real ya no es este código tal cual** — se corrigió agregando un segundo parámetro `criteria: ExpectedTransferCriteria` (`{ to: string; tokenContract: string }`) a `getTransfer`, y una función `selectTransferLog` que prioriza: coincide en wallet+token > solo wallet > solo token > si nada coincide, el primer log (mismo comportamiento que el código de abajo, preservado como fallback). La Tarea 6 y la Tarea 8 reciben y propagan `criteria`. Ver el archivo real (`bsc-provider.client.ts`) para la versión vigente — el bloque de código de este documento se deja como referencia histórica de la primera pasada, no como la fuente de verdad.

- [ ] **Step 1: Agregar `ethers` como dependencia**

```bash
cd apps/api && pnpm add ethers
```

- [ ] **Step 2: Escribir los tests que fallan**

```ts
// apps/api/src/modules/payments/infrastructure/bsc-provider.client.spec.ts
import { ethers } from "ethers";
import { EthersBscProviderClient } from "./bsc-provider.client";

const TRANSFER_TOPIC = ethers.id("Transfer(address,address,uint256)");
const TX_HASH = "0xabc0000000000000000000000000000000000000000000000000000000000abc";
const TOKEN_CONTRACT = "0x55d398326f99059fF775485246999027B3197955";
const TO_ADDRESS = "0x1234567890123456789012345678901234567890";

function topicFromAddress(address: string): string {
  return "0x" + "0".repeat(24) + address.slice(2).toLowerCase();
}

function makeReceipt(overrides: Partial<{ blockNumber: number; logs: unknown[] }> = {}) {
  return {
    blockNumber: 1000,
    logs: [
      {
        address: TOKEN_CONTRACT,
        topics: [TRANSFER_TOPIC, topicFromAddress("0xSender0000000000000000000000000000"), topicFromAddress(TO_ADDRESS)],
        data: ethers.toBeHex(5_000_000_000_000_000_000n, 32), // 5 tokens, 18 decimales
      },
    ],
    ...overrides,
  };
}

function makeMockProvider(overrides: {
  receipt?: ReturnType<typeof makeReceipt> | null;
  finalizedBlockNumber?: number | null;
  decimalsHexReturn?: string;
} = {}) {
  const receipt = "receipt" in overrides ? overrides.receipt : makeReceipt();
  const finalizedBlockNumber = "finalizedBlockNumber" in overrides ? overrides.finalizedBlockNumber : 2000;
  const decimalsHexReturn = overrides.decimalsHexReturn ?? ethers.toBeHex(18, 32);

  return {
    getTransactionReceipt: jest.fn().mockResolvedValue(receipt),
    getBlock: jest.fn().mockResolvedValue(finalizedBlockNumber === null ? null : { number: finalizedBlockNumber }),
    call: jest.fn().mockResolvedValue(decimalsHexReturn),
  } as unknown as ethers.Provider;
}

describe("EthersBscProviderClient", () => {
  it("devuelve found=false cuando la transacción no existe", async () => {
    const provider = makeMockProvider({ receipt: null });
    const client = new EthersBscProviderClient(provider);
    expect(await client.getTransfer(TX_HASH)).toEqual({ found: false });
  });

  it("devuelve found=false cuando la transacción no emitió un evento Transfer", async () => {
    const provider = makeMockProvider({ receipt: makeReceipt({ logs: [] }) });
    const client = new EthersBscProviderClient(provider);
    expect(await client.getTransfer(TX_HASH)).toEqual({ found: false });
  });

  it("devuelve blockIsFinal=false cuando el bloque de la tx aún no es final", async () => {
    const provider = makeMockProvider({ finalizedBlockNumber: 999 }); // < 1000
    const client = new EthersBscProviderClient(provider);
    expect(await client.getTransfer(TX_HASH)).toEqual({ found: true, blockIsFinal: false, blockNumber: 1000n });
  });

  it("decodifica to/tokenContract/amount y consulta decimals() cuando el bloque ya es final", async () => {
    const provider = makeMockProvider();
    const client = new EthersBscProviderClient(provider);
    const result = await client.getTransfer(TX_HASH);
    expect(result.found).toBe(true);
    if (!result.found || !result.blockIsFinal) throw new Error("se esperaba blockIsFinal=true");
    expect(result.blockNumber).toBe(1000n);
    expect(result.to.toLowerCase()).toBe(TO_ADDRESS.toLowerCase());
    expect(result.tokenContract).toBe(TOKEN_CONTRACT);
    expect(result.amount.toString()).toBe("5");
  });

  it("cachea el resultado de decimals() — solo una llamada RPC para dos consultas del mismo contrato", async () => {
    const provider = makeMockProvider();
    const client = new EthersBscProviderClient(provider);
    await client.getTransfer(TX_HASH);
    await client.getTransfer(TX_HASH);
    expect((provider.call as jest.Mock).mock.calls.length).toBe(1);
  });
});
```

- [ ] **Step 3: Ejecutar y confirmar que falla**

Run: `cd apps/api && npx jest bsc-provider.client.spec.ts`
Expected: FAIL — `Cannot find module './bsc-provider.client'`.

- [ ] **Step 4: Implementar `bsc-provider.client.ts`**

```ts
// apps/api/src/modules/payments/infrastructure/bsc-provider.client.ts
import { ethers } from "ethers";
import Decimal from "decimal.js";

const TRANSFER_EVENT_TOPIC = ethers.id("Transfer(address,address,uint256)");
const DECIMALS_SELECTOR = "0x313ce567"; // decimals() — función estándar ERC20/BEP20, sin argumentos

export type RawTransferLookup =
  | { found: false }
  | { found: true; blockIsFinal: false; blockNumber: bigint }
  | { found: true; blockIsFinal: true; blockNumber: bigint; to: string; tokenContract: string; amount: Decimal };

export interface BscProviderClient {
  getTransfer(txHash: string): Promise<RawTransferLookup>;
}

// Finalidad se verifica contra el tag de bloque "finalized" nativo de BSC
// Fast Finality (mismo mecanismo que reutilizará el motor de sorteo de
// Módulo 5, CLAUDE.md §5 — nunca un número arbitrario de confirmaciones).
// Este cliente se valida contra RPC real de Ankr/Chainstack únicamente en
// el checkpoint manual de la Tarea 16 — ningún test automatizado depende
// de red real.
export class EthersBscProviderClient implements BscProviderClient {
  private readonly decimalsCache = new Map<string, number>();

  constructor(private readonly provider: ethers.Provider) {}

  async getTransfer(txHash: string): Promise<RawTransferLookup> {
    const receipt = await this.provider.getTransactionReceipt(txHash);
    if (!receipt) return { found: false };

    const transferLog = receipt.logs.find((log) => log.topics[0] === TRANSFER_EVENT_TOPIC);
    if (!transferLog) return { found: false };

    const blockNumber = BigInt(receipt.blockNumber);
    const finalizedBlock = await this.provider.getBlock("finalized");
    const blockIsFinal = finalizedBlock !== null && BigInt(finalizedBlock.number) >= blockNumber;
    if (!blockIsFinal) return { found: true, blockIsFinal: false, blockNumber };

    const to = ethers.getAddress("0x" + transferLog.topics[2].slice(-40));
    const tokenContract = transferLog.address;
    const rawAmount = BigInt(transferLog.data);
    const decimals = await this.getDecimals(tokenContract);
    const amount = new Decimal(rawAmount.toString()).div(new Decimal(10).pow(decimals));

    return { found: true, blockIsFinal: true, blockNumber, to, tokenContract, amount };
  }

  private async getDecimals(contractAddress: string): Promise<number> {
    const key = contractAddress.toLowerCase();
    const cached = this.decimalsCache.get(key);
    if (cached !== undefined) return cached;

    const result = await this.provider.call({ to: contractAddress, data: DECIMALS_SELECTOR });
    const decimals = Number(BigInt(result));
    this.decimalsCache.set(key, decimals);
    return decimals;
  }
}
```

- [ ] **Step 5: Ejecutar y confirmar que pasa**

Run: `npx jest bsc-provider.client.spec.ts`
Expected: PASS (5 tests).

- [ ] **Step 6: Commit**

```bash
git add apps/api/package.json apps/api/pnpm-lock.yaml apps/api/src/modules/payments
git commit -m "feat: add EthersBscProviderClient (single-provider BEP20 transfer lookup)"
```

---

### Task 6: `BscRpcClient` — cross-check dual Ankr/Chainstack + variables de entorno

**Files:**
- Create: `apps/api/src/modules/payments/infrastructure/bsc-rpc.client.ts`
- Create: `apps/api/src/modules/payments/infrastructure/bsc-rpc.client.spec.ts`
- Modify: `.env.example`
- Modify: `.env` (agregar las mismas claves con placeholders locales, sin las direcciones reales de producción)

**Interfaces:**
- Consumes: `BscProviderClient`/`RawTransferLookup` de la Tarea 4, `TransferLookupResult` de la Tarea 3.
- Produces: `BscRpcClient.getConfirmedTransfer(txHash, criteria): Promise<TransferLookupResult>` — **firma corregida durante la ejecución, ver nota en la Tarea 5**: recibe y reenvía `criteria: ExpectedTransferCriteria` a ambos proveedores — símbolos `ANKR_PROVIDER_CLIENT`/`CHAINSTACK_PROVIDER_CLIENT` — consumido por `submit-payment-hash.use-case.ts` (Tarea 8, debe pasar `{ to: event.receivingWalletAddress, tokenContract: <resuelto antes de llamar> }`), instanciado en `payments.module.ts` (Tarea 11).

- [ ] **Step 1: Agregar variables de entorno nuevas**

En `.env.example`, agregar al final:
```bash
# Blockchain (BNB Smart Chain) — validación de pagos
BSC_NETWORK=testnet
BSC_RPC_ANKR_URL=
BSC_RPC_CHAINSTACK_URL=
BSC_USDT_CONTRACT_ADDRESS_MAINNET=0x55d398326f99059fF775485246999027B3197955
BSC_USDC_CONTRACT_ADDRESS_MAINNET=0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d
# Sin default — BSC Testnet no tiene un contrato oficial único de USDT/USDC.
# Completar antes del checkpoint manual (Módulo 4, CLAUDE.md §9) con el
# contrato real de la wallet de prueba.
BSC_USDT_CONTRACT_ADDRESS_TESTNET=
BSC_USDC_CONTRACT_ADDRESS_TESTNET=
```

En `.env` (desarrollo local), agregar el mismo bloque con `BSC_NETWORK=testnet` y las URLs de Ankr/Chainstack que el usuario ya tenga disponibles para desarrollo (o vacías hasta el checkpoint — el módulo compila y los tests automatizados pasan igual, ya que ningún test depende de estas variables reales).

- [ ] **Step 2: Escribir los tests que fallan**

```ts
// apps/api/src/modules/payments/infrastructure/bsc-rpc.client.spec.ts
import Decimal from "decimal.js";
import { ServiceUnavailableException } from "@nestjs/common";
import { BscRpcClient } from "./bsc-rpc.client";
import { BscProviderClient, RawTransferLookup } from "./bsc-provider.client";

function makeProvider(result: RawTransferLookup | Error): BscProviderClient {
  return {
    getTransfer: jest.fn().mockImplementation(() => (result instanceof Error ? Promise.reject(result) : Promise.resolve(result))),
  };
}

const CONFIRMED: RawTransferLookup = {
  found: true,
  blockIsFinal: true,
  blockNumber: 100n,
  to: "0xWallet0000000000000000000000000000000",
  tokenContract: "0xToken00000000000000000000000000000000",
  amount: new Decimal("10"),
};

describe("BscRpcClient", () => {
  it("devuelve confirmed cuando ambos proveedores coinciden", async () => {
    const client = new BscRpcClient(makeProvider(CONFIRMED), makeProvider({ ...CONFIRMED }));
    const result = await client.getConfirmedTransfer("0xhash");
    expect(result).toEqual({
      kind: "confirmed",
      blockNumber: 100n,
      to: CONFIRMED.to,
      tokenContract: CONFIRMED.tokenContract,
      amount: CONFIRMED.amount,
    });
  });

  it("hace failover a Chainstack cuando Ankr falla", async () => {
    const client = new BscRpcClient(makeProvider(new Error("timeout")), makeProvider(CONFIRMED));
    const result = await client.getConfirmedTransfer("0xhash");
    expect(result.kind).toBe("confirmed");
  });

  it("hace failover a Ankr cuando Chainstack falla", async () => {
    const client = new BscRpcClient(makeProvider(CONFIRMED), makeProvider(new Error("timeout")));
    const result = await client.getConfirmedTransfer("0xhash");
    expect(result.kind).toBe("confirmed");
  });

  it("lanza ServiceUnavailableException cuando ambos proveedores fallan", async () => {
    const client = new BscRpcClient(makeProvider(new Error("timeout")), makeProvider(new Error("timeout")));
    await expect(client.getConfirmedTransfer("0xhash")).rejects.toThrow(ServiceUnavailableException);
  });

  it("devuelve anomaly cuando ambos responden pero el monto difiere", async () => {
    const client = new BscRpcClient(
      makeProvider(CONFIRMED),
      makeProvider({ ...CONFIRMED, amount: new Decimal("999") }),
    );
    const result = await client.getConfirmedTransfer("0xhash");
    expect(result.kind).toBe("anomaly");
  });

  it("devuelve anomaly cuando uno encuentra la tx y el otro no", async () => {
    const client = new BscRpcClient(makeProvider(CONFIRMED), makeProvider({ found: false }));
    const result = await client.getConfirmedTransfer("0xhash");
    expect(result.kind).toBe("anomaly");
  });

  it("devuelve not-found cuando ambos coinciden en que no existe", async () => {
    const client = new BscRpcClient(makeProvider({ found: false }), makeProvider({ found: false }));
    const result = await client.getConfirmedTransfer("0xhash");
    expect(result).toEqual({ kind: "not-found" });
  });

  it("devuelve pending-finality cuando ambos coinciden en que el bloque no es final", async () => {
    const pending: RawTransferLookup = { found: true, blockIsFinal: false, blockNumber: 50n };
    const client = new BscRpcClient(makeProvider(pending), makeProvider({ ...pending }));
    const result = await client.getConfirmedTransfer("0xhash");
    expect(result).toEqual({ kind: "pending-finality" });
  });
});
```

- [ ] **Step 3: Ejecutar y confirmar que falla**

Run: `cd apps/api && npx jest bsc-rpc.client.spec.ts`
Expected: FAIL — `Cannot find module './bsc-rpc.client'`.

- [ ] **Step 4: Implementar `bsc-rpc.client.ts`**

```ts
// apps/api/src/modules/payments/infrastructure/bsc-rpc.client.ts
import { Inject, Injectable, ServiceUnavailableException } from "@nestjs/common";
import { BscProviderClient, RawTransferLookup } from "./bsc-provider.client";
import { TransferLookupResult } from "../domain/payment-validation-result";

export const ANKR_PROVIDER_CLIENT = Symbol("AnkrProviderClient");
export const CHAINSTACK_PROVIDER_CLIENT = Symbol("ChainstackProviderClient");

function summarize(result: RawTransferLookup): string {
  if (!result.found) return "no encontrada";
  if (!result.blockIsFinal) return `bloque ${result.blockNumber} aún no final`;
  return `bloque ${result.blockNumber}, to=${result.to}, token=${result.tokenContract}, monto=${result.amount.toString()}`;
}

function resultsMatch(a: RawTransferLookup, b: RawTransferLookup): boolean {
  if (a.found !== b.found) return false;
  if (!a.found) return true;
  if (a.blockIsFinal !== b.blockIsFinal) return false;
  if (!a.blockIsFinal) return a.blockNumber === (b as Extract<RawTransferLookup, { found: true; blockIsFinal: false }>).blockNumber;
  const bFinal = b as Extract<RawTransferLookup, { found: true; blockIsFinal: true }>;
  return (
    a.blockNumber === bFinal.blockNumber &&
    a.to.toLowerCase() === bFinal.to.toLowerCase() &&
    a.tokenContract.toLowerCase() === bFinal.tokenContract.toLowerCase() &&
    a.amount.equals(bFinal.amount)
  );
}

@Injectable()
export class BscRpcClient {
  constructor(
    @Inject(ANKR_PROVIDER_CLIENT) private readonly ankr: BscProviderClient,
    @Inject(CHAINSTACK_PROVIDER_CLIENT) private readonly chainstack: BscProviderClient,
  ) {}

  async getConfirmedTransfer(txHash: string): Promise<TransferLookupResult> {
    const [ankrSettled, chainstackSettled] = await Promise.allSettled([
      this.ankr.getTransfer(txHash),
      this.chainstack.getTransfer(txHash),
    ]);

    const ankr = ankrSettled.status === "fulfilled" ? ankrSettled.value : null;
    const chainstack = chainstackSettled.status === "fulfilled" ? chainstackSettled.value : null;

    if (!ankr && !chainstack) {
      throw new ServiceUnavailableException("no se pudo consultar la blockchain, intenta de nuevo");
    }

    if (ankr && chainstack && !resultsMatch(ankr, chainstack)) {
      return { kind: "anomaly", ankrSummary: summarize(ankr), chainstackSummary: summarize(chainstack) };
    }

    const primary = ankr ?? chainstack!;
    if (!primary.found) return { kind: "not-found" };
    if (!primary.blockIsFinal) return { kind: "pending-finality" };
    return {
      kind: "confirmed",
      blockNumber: primary.blockNumber,
      to: primary.to,
      tokenContract: primary.tokenContract,
      amount: primary.amount,
    };
  }
}
```

- [ ] **Step 5: Ejecutar y confirmar que pasa**

Run: `npx jest bsc-rpc.client.spec.ts`
Expected: PASS (8 tests).

- [ ] **Step 6: Commit**

```bash
git add .env.example apps/api/src/modules/payments
git commit -m "feat: add BscRpcClient with parallel Ankr/Chainstack cross-check"
```

**Nota de rigor máximo (CLAUDE.md §2.1):** esta tarea y la Tarea 8 son las de mayor riesgo del módulo — antes de marcar la tarea como cerrada, ejecutar una segunda ronda de revisión adversarial sobre `resultsMatch`/`summarize` (¿hay alguna combinación de `RawTransferLookup` que produzca un falso "coinciden"? ej. dos bloques finales distintos con el mismo `to`/`tokenContract`/`amount` mostrarían `blockNumber` distinto, correctamente detectado como anomalía — confirmar con un test adicional si la revisión encuentra un hueco).

---

## Fase 3 — Persistencia de pago

### Task 7: `PaymentRepository` — persistencia transaccional de los campos de pago

**Files:**
- Create: `apps/api/src/modules/payments/domain/payment.repository.ts`
- Create: `apps/api/src/modules/payments/infrastructure/prisma-payment.repository.ts`
- Create: `apps/api/src/modules/payments/infrastructure/prisma-payment.repository.integration-spec.ts`

**Interfaces:**
- Consumes: cliente Prisma (`PrismaService`, ya existente en `core/prisma/`), `OrderStatus`/`OrderCurrency` de `orders/domain/order.ts`.
- Produces: `PaymentRepository` (interfaz) + `PAYMENT_REPOSITORY` (símbolo), `PrismaPaymentRepository` (implementación), `PaymentReviewRow`, `PaymentPersistedDecision` — consumidos por `submit-payment-hash.use-case.ts` (Tarea 8), `review-payment.use-case.ts`/`list-payment-review-queue.use-case.ts` (Tarea 10).

- [ ] **Step 1: Definir la interfaz `PaymentRepository`**

```ts
// apps/api/src/modules/payments/domain/payment.repository.ts
import { OrderCurrency, OrderStatus } from "../../orders/domain/order";

export const PAYMENT_REPOSITORY = Symbol("PaymentRepository");

export interface PaymentReviewRow {
  orderId: string;
  accessToken: string;
  publicName: string;
  eventId: string;
  totalValue: number;
  currency: OrderCurrency;
  status: OrderStatus;
  paymentTxHash: string | null;
  paymentTokenContract: string | null;
  paymentAmountReceived: number | null;
  paymentSubmittedAt: Date | null;
  staffReviewNote: string | null;
}

export interface PaymentPersistedDecision {
  status: "APROBADA" | "RECHAZADA" | "REQUIERE_REVISION";
  paymentAmountReceived?: string; // string decimal (evita precisión perdida al pasar por number)
  paymentTokenContract?: string;
  paymentBlockNumber?: bigint;
}

export type RecordPaymentSubmissionResult = { status: "recorded" } | { status: "duplicate-hash" };

export interface PaymentReviewQueue {
  requiresReview: PaymentReviewRow[];
  recentlyRejected: PaymentReviewRow[];
  stalePendingVerification: PaymentReviewRow[];
}

export interface PaymentRepository {
  incrementSubmissionAttempts(orderId: string): Promise<number>;
  recordPaymentSubmission(orderId: string, txHash: string): Promise<RecordPaymentSubmissionResult>;
  finalizePaymentDecision(orderId: string, decision: PaymentPersistedDecision): Promise<void>;
  reviewPayment(orderId: string, status: "APROBADA" | "RECHAZADA", note: string | null): Promise<void>;
  listReviewQueue(now: Date): Promise<PaymentReviewQueue>;
}
```

- [ ] **Step 2: Escribir el test de integración que falla**

```ts
// apps/api/src/modules/payments/infrastructure/prisma-payment.repository.integration-spec.ts
import { PrismaService } from "../../../core/prisma/prisma.service";
import { PrismaPaymentRepository } from "./prisma-payment.repository";

describe("PrismaPaymentRepository (integración)", () => {
  let prisma: PrismaService;
  let repository: PrismaPaymentRepository;
  let campaignId: string;
  let eventId: string;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaPaymentRepository(prisma);

    const campaign = await prisma.campaign.create({
      data: { name: "Campaña pagos", description: "desc", currency: "USDT_BEP20", rules: "reglas" },
    });
    campaignId = campaign.id;
    const event = await prisma.event.create({
      data: {
        campaignId, name: "Evento pagos", prizeDescription: "100 USDT",
        eventDate: new Date("2026-12-01T20:00:00Z"), selectionMethod: "BLOCKCHAIN",
        digitCount: 2, maxBuyersPerNumber: 5, numberPrice: 2,
        receivingWalletAddress: "0xWallet0000000000000000000000000000000",
      },
    });
    eventId = event.id;
  });

  afterAll(async () => {
    // Corrección aplicada durante la ejecución: Order.eventId -> Event es
    // onDelete: Restrict (a diferencia de Campaign -> Event, que sí
    // cascada) — borrar la Campaign directo dejaba las Orders huérfanas en
    // silencio (el .catch() se comía el error de FK) y filtraba datos de
    // una corrida de tests a la siguiente, causando colisiones reales con
    // los hashes literales de los tests de abajo (flakiness reproducida y
    // confirmada durante la ejecución de esta tarea). Se borran las Orders
    // del evento primero (OrderNumber cascada desde Order).
    await prisma.order.deleteMany({ where: { eventId } }).catch(() => undefined);
    await prisma.campaign.delete({ where: { id: campaignId } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  async function createOrder(overrides: Partial<{ status: string }> = {}) {
    return prisma.order.create({
      data: {
        eventId, publicName: "Ana", whatsapp: "+1", quantity: 1, unitPrice: 2, totalValue: 2,
        currency: "USDT_BEP20", status: (overrides.status ?? "RESERVADA") as never,
        expiresAt: new Date(Date.now() + 15 * 60_000),
      },
    });
  }

  it("incrementa paymentSubmissionAttempts y devuelve el nuevo conteo", async () => {
    const order = await createOrder();
    expect(await repository.incrementSubmissionAttempts(order.id)).toBe(1);
    expect(await repository.incrementSubmissionAttempts(order.id)).toBe(2);
  });

  it("recordPaymentSubmission guarda el hash y pasa a PAGO_EN_VERIFICACION", async () => {
    const order = await createOrder();
    const result = await repository.recordPaymentSubmission(order.id, "0xhash-unico-1");
    expect(result).toEqual({ status: "recorded" });
    const updated = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(updated.status).toBe("PAGO_EN_VERIFICACION");
    expect(updated.paymentTxHash).toBe("0xhash-unico-1");
    expect(updated.paymentSubmittedAt).not.toBeNull();
  });

  it("recordPaymentSubmission devuelve duplicate-hash si el hash ya fue usado por OTRA orden", async () => {
    const orderA = await createOrder();
    const orderB = await createOrder();
    await repository.recordPaymentSubmission(orderA.id, "0xhash-duplicado");
    const result = await repository.recordPaymentSubmission(orderB.id, "0xhash-duplicado");
    expect(result).toEqual({ status: "duplicate-hash" });
    const untouchedB = await prisma.order.findUniqueOrThrow({ where: { id: orderB.id } });
    expect(untouchedB.status).toBe("RESERVADA");
  });

  it("finalizePaymentDecision persiste el resultado y paymentValidatedAt", async () => {
    const order = await createOrder({ status: "PAGO_EN_VERIFICACION" });
    await repository.finalizePaymentDecision(order.id, {
      status: "APROBADA",
      paymentAmountReceived: "2.000000000000000000",
      paymentTokenContract: "0xToken0000000000000000000000000000000",
      paymentBlockNumber: 123n,
    });
    const updated = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(updated.status).toBe("APROBADA");
    expect(updated.paymentValidatedAt).not.toBeNull();
    expect(Number(updated.paymentAmountReceived)).toBe(2);
    expect(updated.paymentBlockNumber).toBe(123n);
  });

  it("reviewPayment aplica un override manual con nota", async () => {
    const order = await createOrder({ status: "REQUIERE_REVISION" });
    await repository.reviewPayment(order.id, "RECHAZADA", "duplicado detectado manualmente");
    const updated = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(updated.status).toBe("RECHAZADA");
    expect(updated.staffReviewNote).toBe("duplicado detectado manualmente");
  });

  it("listReviewQueue agrupa REQUIERE_REVISION, RECHAZADA reciente, y PAGO_EN_VERIFICACION atascada", async () => {
    const requiresReview = await createOrder({ status: "REQUIERE_REVISION" });
    const rejected = await createOrder({ status: "RECHAZADA" });
    const staleOrder = await createOrder({ status: "PAGO_EN_VERIFICACION" });
    await prisma.order.update({
      where: { id: staleOrder.id },
      data: { paymentSubmittedAt: new Date(Date.now() - 15 * 60_000) }, // 15 min > umbral de 10 min
    });
    const freshOrder = await createOrder({ status: "PAGO_EN_VERIFICACION" });
    await prisma.order.update({
      where: { id: freshOrder.id },
      data: { paymentSubmittedAt: new Date(Date.now() - 1 * 60_000) }, // 1 min, no atascada todavía
    });

    const queue = await repository.listReviewQueue(new Date());

    expect(queue.requiresReview.map((r) => r.orderId)).toContain(requiresReview.id);
    expect(queue.recentlyRejected.map((r) => r.orderId)).toContain(rejected.id);
    expect(queue.stalePendingVerification.map((r) => r.orderId)).toContain(staleOrder.id);
    expect(queue.stalePendingVerification.map((r) => r.orderId)).not.toContain(freshOrder.id);
  });
});
```

- [ ] **Step 3: Ejecutar y confirmar que falla**

Run: `cd apps/api && set -a && source ../../.env && set +a && npx jest prisma-payment.repository.integration-spec.ts`
Expected: FAIL — `Cannot find module './prisma-payment.repository'`.

- [ ] **Step 4: Implementar `prisma-payment.repository.ts`**

```ts
// apps/api/src/modules/payments/infrastructure/prisma-payment.repository.ts
import { Inject, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../core/prisma/prisma.service";
import {
  PaymentRepository, PaymentReviewRow, PaymentReviewQueue,
  PaymentPersistedDecision, RecordPaymentSubmissionResult,
} from "../domain/payment.repository";

const STALE_PENDING_VERIFICATION_MINUTES = 10;
const RECENTLY_REJECTED_DAYS = 30;

type OrderRow = {
  id: string; accessToken: string; publicName: string; eventId: string;
  totalValue: Prisma.Decimal; currency: string; status: string;
  paymentTxHash: string | null; paymentTokenContract: string | null;
  paymentAmountReceived: Prisma.Decimal | null; paymentSubmittedAt: Date | null;
  staffReviewNote: string | null;
};

function toReviewRow(order: OrderRow): PaymentReviewRow {
  return {
    orderId: order.id,
    accessToken: order.accessToken,
    publicName: order.publicName,
    eventId: order.eventId,
    totalValue: Number(order.totalValue),
    currency: order.currency as PaymentReviewRow["currency"],
    status: order.status as PaymentReviewRow["status"],
    paymentTxHash: order.paymentTxHash,
    paymentTokenContract: order.paymentTokenContract,
    paymentAmountReceived: order.paymentAmountReceived ? Number(order.paymentAmountReceived) : null,
    paymentSubmittedAt: order.paymentSubmittedAt,
    staffReviewNote: order.staffReviewNote,
  };
}

@Injectable()
export class PrismaPaymentRepository implements PaymentRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async incrementSubmissionAttempts(orderId: string): Promise<number> {
    const updated = await this.prisma.order.update({
      where: { id: orderId },
      data: { paymentSubmissionAttempts: { increment: 1 } },
      select: { paymentSubmissionAttempts: true },
    });
    return updated.paymentSubmissionAttempts;
  }

  async recordPaymentSubmission(orderId: string, txHash: string): Promise<RecordPaymentSubmissionResult> {
    try {
      await this.prisma.order.update({
        where: { id: orderId },
        data: { paymentTxHash: txHash, status: "PAGO_EN_VERIFICACION", paymentSubmittedAt: new Date() },
      });
      return { status: "recorded" };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        return { status: "duplicate-hash" };
      }
      throw error;
    }
  }

  async finalizePaymentDecision(orderId: string, decision: PaymentPersistedDecision): Promise<void> {
    await this.prisma.order.update({
      where: { id: orderId },
      data: {
        status: decision.status,
        paymentValidatedAt: new Date(),
        ...(decision.paymentAmountReceived !== undefined && { paymentAmountReceived: decision.paymentAmountReceived }),
        ...(decision.paymentTokenContract !== undefined && { paymentTokenContract: decision.paymentTokenContract }),
        ...(decision.paymentBlockNumber !== undefined && { paymentBlockNumber: decision.paymentBlockNumber }),
      },
    });
  }

  async reviewPayment(orderId: string, status: "APROBADA" | "RECHAZADA", note: string | null): Promise<void> {
    await this.prisma.order.update({ where: { id: orderId }, data: { status, staffReviewNote: note } });
  }

  async listReviewQueue(now: Date): Promise<PaymentReviewQueue> {
    const staleThreshold = new Date(now.getTime() - STALE_PENDING_VERIFICATION_MINUTES * 60_000);
    const rejectedSince = new Date(now.getTime() - RECENTLY_REJECTED_DAYS * 24 * 60 * 60_000);

    const [requiresReview, recentlyRejected, stalePendingVerification] = await Promise.all([
      this.prisma.order.findMany({ where: { status: "REQUIERE_REVISION" } }),
      this.prisma.order.findMany({ where: { status: "RECHAZADA", updatedAt: { gte: rejectedSince } } }),
      this.prisma.order.findMany({
        where: { status: "PAGO_EN_VERIFICACION", paymentSubmittedAt: { lte: staleThreshold } },
      }),
    ]);

    return {
      requiresReview: requiresReview.map(toReviewRow),
      recentlyRejected: recentlyRejected.map(toReviewRow),
      stalePendingVerification: stalePendingVerification.map(toReviewRow),
    };
  }
}
```

- [ ] **Step 5: Ejecutar y confirmar que pasa**

Run: `set -a && source ../../.env && set +a && npx jest prisma-payment.repository.integration-spec.ts`
Expected: PASS (6 tests).

- [ ] **Step 6: Commit**

```bash
git add apps/api/src/modules/payments
git commit -m "feat: add PaymentRepository (Prisma implementation)"
```

---

## Fase 4 — Casos de uso

### Task 8: `submit-payment-hash.use-case.ts` — el caso de uso crítico

**Files:**
- Create: `apps/api/src/modules/payments/application/submit-payment-hash.use-case.ts`
- Create: `apps/api/src/modules/payments/application/submit-payment-hash.use-case.spec.ts`

**Interfaces:**
- Consumes: `OrderRepository`/`ORDER_REPOSITORY` (`orders/domain/order.repository.ts`, ya existente — solo `findByAccessToken`), `EventRepository`/`EVENT_REPOSITORY` (`campaigns/domain/event.repository.ts`, con `receivingWalletAddress` ya hilado en Tarea 3), `PaymentRepository`/`PAYMENT_REPOSITORY` (Tarea 7), `BscRpcClient` (Tarea 6), `decidePayment`/`getTokenContractAddress` (Tarea 4), `RecordAuditEventUseCase` (Módulo 1).
- Produces: `SubmitPaymentHashUseCase.execute(input: SubmitPaymentHashInput): Promise<SubmitPaymentHashResult>` — consumido por `payments.controller.ts` (Tarea 11).

- [ ] **Step 1: Escribir los tests que fallan**

```ts
// apps/api/src/modules/payments/application/submit-payment-hash.use-case.spec.ts
import Decimal from "decimal.js";
import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { EventRepository } from "../../campaigns/domain/event.repository";
import { OrderRepository } from "../../orders/domain/order.repository";
import { PaymentRepository } from "../domain/payment.repository";
import { BscRpcClient } from "../infrastructure/bsc-rpc.client";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { SubmitPaymentHashUseCase } from "./submit-payment-hash.use-case";

const VALID_HASH = "0x" + "a".repeat(64);
const WALLET = "0xReceivingWallet0000000000000000000000";
const TOKEN = "0x55d398326f99059fF775485246999027B3197955";

const baseOrder = {
  id: "order-1", accessToken: "token-1", eventId: "event-1", publicName: "Ana",
  whatsapp: "+1", telegram: null, email: null, quantity: 1, unitPrice: 10, totalValue: 10,
  currency: "USDT_BEP20" as const, status: "RESERVADA" as const, expiresAt: new Date(Date.now() + 60_000),
  ip: null, userAgent: null, createdAt: new Date(), updatedAt: new Date(), numbers: [{ number: 5 }],
};

const baseEvent = {
  id: "event-1", campaignId: "campaign-1", name: "x", prizeDescription: "x",
  eventDate: new Date(Date.now() + 24 * 60 * 60_000), selectionMethod: "BLOCKCHAIN" as const,
  digitCount: 2, maxBuyersPerNumber: 5, numberPrice: 2, salesCutoffMinutes: 120,
  receivingWalletAddress: WALLET, status: "ACTIVA" as const, createdAt: new Date(), updatedAt: new Date(),
};

function makeDeps() {
  const orderRepository = {
    reserveOrder: jest.fn(), findById: jest.fn(), findByAccessToken: jest.fn().mockResolvedValue(baseOrder),
    listByEvent: jest.fn(), updateStatus: jest.fn(), listNumbersByEvent: jest.fn(), findExpiredReserved: jest.fn(),
  } as unknown as jest.Mocked<OrderRepository>;
  const eventRepository = {
    create: jest.fn(), findById: jest.fn().mockResolvedValue(baseEvent),
    listByCampaign: jest.fn(), update: jest.fn(), delete: jest.fn(),
  } as jest.Mocked<EventRepository>;
  const paymentRepository = {
    incrementSubmissionAttempts: jest.fn().mockResolvedValue(1),
    recordPaymentSubmission: jest.fn().mockResolvedValue({ status: "recorded" }),
    finalizePaymentDecision: jest.fn().mockResolvedValue(undefined),
    reviewPayment: jest.fn(), listReviewQueue: jest.fn(),
  } as jest.Mocked<PaymentRepository>;
  const bscRpcClient = { getConfirmedTransfer: jest.fn() } as unknown as jest.Mocked<BscRpcClient>;
  const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
  return { orderRepository, eventRepository, paymentRepository, bscRpcClient, recordAuditEvent };
}

function makeUseCase(deps: ReturnType<typeof makeDeps>) {
  return new SubmitPaymentHashUseCase(
    deps.orderRepository, deps.eventRepository, deps.paymentRepository, deps.bscRpcClient, deps.recordAuditEvent,
  );
}

function confirmedTransfer(overrides: Partial<{ to: string; tokenContract: string; amount: Decimal }> = {}) {
  return {
    kind: "confirmed" as const,
    blockNumber: 100n,
    to: WALLET,
    tokenContract: TOKEN,
    amount: new Decimal("10"),
    ...overrides,
  };
}

const validInput = { accessToken: "token-1", txHash: VALID_HASH, ip: "1.2.3.4", userAgent: "vitest" };

describe("SubmitPaymentHashUseCase", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv, BSC_USDT_CONTRACT_ADDRESS_TESTNET: TOKEN, BSC_NETWORK: "testnet" };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it("lanza NotFoundException si la orden no existe", async () => {
    const deps = makeDeps();
    deps.orderRepository.findByAccessToken.mockResolvedValue(null);
    await expect(makeUseCase(deps).execute(validInput)).rejects.toThrow(NotFoundException);
  });

  it.each(["APROBADA", "CANCELADA", "EXPIRADA", "PAGO_EN_VERIFICACION"] as const)(
    "lanza ConflictException si la orden está %s (no admite reenvío)",
    async (status) => {
      const deps = makeDeps();
      deps.orderRepository.findByAccessToken.mockResolvedValue({ ...baseOrder, status });
      await expect(makeUseCase(deps).execute(validInput)).rejects.toThrow(ConflictException);
      expect(deps.paymentRepository.incrementSubmissionAttempts).not.toHaveBeenCalled();
    },
  );

  it.each(["RESERVADA", "RECHAZADA", "REQUIERE_REVISION"] as const)(
    "permite reenviar cuando la orden está %s",
    async (status) => {
      const deps = makeDeps();
      deps.orderRepository.findByAccessToken.mockResolvedValue({ ...baseOrder, status });
      deps.bscRpcClient.getConfirmedTransfer.mockResolvedValue(confirmedTransfer());
      const result = await makeUseCase(deps).execute(validInput);
      expect(result.orderStatus).toBe("APROBADA");
    },
  );

  it("lanza BadRequestException si el hash no tiene formato válido, sin incrementar intentos", async () => {
    const deps = makeDeps();
    await expect(makeUseCase(deps).execute({ ...validInput, txHash: "no-es-un-hash" })).rejects.toThrow(
      BadRequestException,
    );
    expect(deps.paymentRepository.incrementSubmissionAttempts).not.toHaveBeenCalled();
  });

  it("lanza ConflictException al superar el límite de 5 intentos, sin llamar a BscRpcClient", async () => {
    const deps = makeDeps();
    deps.paymentRepository.incrementSubmissionAttempts.mockResolvedValue(6);
    await expect(makeUseCase(deps).execute(validInput)).rejects.toThrow(ConflictException);
    expect(deps.bscRpcClient.getConfirmedTransfer).not.toHaveBeenCalled();
  });

  it("rechaza automáticamente un hash duplicado, sin llamar a BscRpcClient", async () => {
    const deps = makeDeps();
    deps.paymentRepository.recordPaymentSubmission.mockResolvedValue({ status: "duplicate-hash" });
    const result = await makeUseCase(deps).execute(validInput);
    expect(result).toEqual({ orderStatus: "RECHAZADA", outcome: "rechazado", reason: "hash-duplicado" });
    expect(deps.bscRpcClient.getConfirmedTransfer).not.toHaveBeenCalled();
    expect(deps.paymentRepository.finalizePaymentDecision).toHaveBeenCalledWith("order-1", { status: "RECHAZADA" });
  });

  it("queda pendiente (sin finalizar) cuando la transacción todavía no se encuentra on-chain", async () => {
    const deps = makeDeps();
    deps.bscRpcClient.getConfirmedTransfer.mockResolvedValue({ kind: "not-found" });
    const result = await makeUseCase(deps).execute(validInput);
    expect(result).toEqual({ orderStatus: "PAGO_EN_VERIFICACION", outcome: "pendiente", reason: "no-encontrada" });
    expect(deps.paymentRepository.finalizePaymentDecision).not.toHaveBeenCalled();
  });

  it("queda pendiente cuando el bloque todavía no alcanzó finalidad", async () => {
    const deps = makeDeps();
    deps.bscRpcClient.getConfirmedTransfer.mockResolvedValue({ kind: "pending-finality" });
    const result = await makeUseCase(deps).execute(validInput);
    expect(result.outcome).toBe("pendiente");
    expect(deps.paymentRepository.finalizePaymentDecision).not.toHaveBeenCalled();
  });

  it("rechaza automáticamente cuando la wallet destino no coincide (no requiere-revision)", async () => {
    const deps = makeDeps();
    deps.bscRpcClient.getConfirmedTransfer.mockResolvedValue(confirmedTransfer({ to: "0xOtraWallet00000000000000000000000000" }));
    const result = await makeUseCase(deps).execute(validInput);
    expect(result).toEqual({ orderStatus: "RECHAZADA", outcome: "rechazado", reason: "wallet-incorrecta" });
  });

  it("rechaza automáticamente cuando el token no coincide", async () => {
    const deps = makeDeps();
    deps.bscRpcClient.getConfirmedTransfer.mockResolvedValue(confirmedTransfer({ tokenContract: "0xOtroToken000000000000000000000000000" }));
    const result = await makeUseCase(deps).execute(validInput);
    expect(result).toEqual({ orderStatus: "RECHAZADA", outcome: "rechazado", reason: "token-incorrecto" });
  });

  it("requiere revisión cuando el monto es insuficiente", async () => {
    const deps = makeDeps();
    deps.bscRpcClient.getConfirmedTransfer.mockResolvedValue(confirmedTransfer({ amount: new Decimal("5") }));
    const result = await makeUseCase(deps).execute(validInput);
    expect(result).toEqual({ orderStatus: "REQUIERE_REVISION", outcome: "requiere-revision", reason: "monto-insuficiente" });
  });

  it("aprueba con nota de excedente cuando el monto es mayor al esperado", async () => {
    const deps = makeDeps();
    deps.bscRpcClient.getConfirmedTransfer.mockResolvedValue(confirmedTransfer({ amount: new Decimal("15") }));
    const result = await makeUseCase(deps).execute(validInput);
    expect(result).toEqual({ orderStatus: "APROBADA", outcome: "aprobado", reason: "monto-excedente" });
  });

  it("aprueba con monto exacto y persiste blockNumber/tokenContract/amount", async () => {
    const deps = makeDeps();
    deps.bscRpcClient.getConfirmedTransfer.mockResolvedValue(confirmedTransfer());
    const result = await makeUseCase(deps).execute(validInput);
    expect(result).toEqual({ orderStatus: "APROBADA", outcome: "aprobado", reason: undefined });
    expect(deps.paymentRepository.finalizePaymentDecision).toHaveBeenCalledWith("order-1", {
      status: "APROBADA",
      paymentAmountReceived: "10.000000000000000000",
      paymentTokenContract: TOKEN,
      paymentBlockNumber: 100n,
    });
  });

  it("requiere revisión cuando los proveedores RPC no coinciden (anomalía)", async () => {
    const deps = makeDeps();
    deps.bscRpcClient.getConfirmedTransfer.mockResolvedValue({
      kind: "anomaly", ankrSummary: "bloque 100", chainstackSummary: "bloque 101",
    });
    const result = await makeUseCase(deps).execute(validInput);
    expect(result).toEqual({ orderStatus: "REQUIERE_REVISION", outcome: "requiere-revision", reason: "anomalia-proveedores" });
  });

  it("registra auditoría en cada transición final", async () => {
    const deps = makeDeps();
    deps.bscRpcClient.getConfirmedTransfer.mockResolvedValue(confirmedTransfer());
    await makeUseCase(deps).execute(validInput);
    expect(deps.recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({ action: "PAYMENT_VALIDATED", entityType: "Order", entityId: "order-1" }),
    );
  });

  it("lanza ConflictException si el evento no tiene wallet receptora configurada (defensivo)", async () => {
    const deps = makeDeps();
    deps.eventRepository.findById.mockResolvedValue({ ...baseEvent, receivingWalletAddress: null });
    await expect(makeUseCase(deps).execute(validInput)).rejects.toThrow(ConflictException);
    expect(deps.bscRpcClient.getConfirmedTransfer).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Ejecutar y confirmar que falla**

Run: `cd apps/api && npx jest submit-payment-hash.use-case.spec.ts`
Expected: FAIL — `Cannot find module './submit-payment-hash.use-case'`.

- [ ] **Step 3: Implementar `submit-payment-hash.use-case.ts`**

```ts
// apps/api/src/modules/payments/application/submit-payment-hash.use-case.ts
import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { EVENT_REPOSITORY, EventRepository } from "../../campaigns/domain/event.repository";
import { OrderStatus } from "../../orders/domain/order";
import { ORDER_REPOSITORY, OrderRepository } from "../../orders/domain/order.repository";
import { decidePayment } from "../domain/payment-validation-result";
import { PAYMENT_REPOSITORY, PaymentPersistedDecision, PaymentRepository } from "../domain/payment.repository";
import { BscNetwork, getTokenContractAddress } from "../domain/token-registry";
import { BscRpcClient } from "../infrastructure/bsc-rpc.client";

const RESUBMITTABLE_STATUSES: OrderStatus[] = ["RESERVADA", "RECHAZADA", "REQUIERE_REVISION"];
const MAX_SUBMISSION_ATTEMPTS = 5;
const HASH_FORMAT = /^0x[0-9a-fA-F]{64}$/;

const OUTCOME_TO_STATUS: Record<"aprobado" | "rechazado" | "requiere-revision", OrderStatus> = {
  aprobado: "APROBADA",
  rechazado: "RECHAZADA",
  "requiere-revision": "REQUIERE_REVISION",
};

export interface SubmitPaymentHashInput {
  accessToken: string;
  txHash: string;
  ip: string | null;
  userAgent: string | null;
}

export interface SubmitPaymentHashResult {
  orderStatus: OrderStatus;
  outcome: "aprobado" | "rechazado" | "requiere-revision" | "pendiente";
  reason?: string;
}

@Injectable()
export class SubmitPaymentHashUseCase {
  constructor(
    @Inject(ORDER_REPOSITORY) private readonly orderRepository: OrderRepository,
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
    @Inject(PAYMENT_REPOSITORY) private readonly paymentRepository: PaymentRepository,
    private readonly bscRpcClient: BscRpcClient,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(input: SubmitPaymentHashInput): Promise<SubmitPaymentHashResult> {
    const order = await this.orderRepository.findByAccessToken(input.accessToken);
    if (!order) throw new NotFoundException("orden no encontrada");
    if (!RESUBMITTABLE_STATUSES.includes(order.status)) {
      throw new ConflictException("esta orden no admite el envío de un comprobante en su estado actual");
    }
    if (!HASH_FORMAT.test(input.txHash)) {
      throw new BadRequestException("el hash de la transacción no tiene un formato válido");
    }

    const attempts = await this.paymentRepository.incrementSubmissionAttempts(order.id);
    if (attempts > MAX_SUBMISSION_ATTEMPTS) {
      throw new ConflictException("se alcanzó el límite de intentos, contacta soporte");
    }

    const submission = await this.paymentRepository.recordPaymentSubmission(order.id, input.txHash);
    if (submission.status === "duplicate-hash") {
      await this.paymentRepository.finalizePaymentDecision(order.id, { status: "RECHAZADA" });
      await this.recordAuditEvent.execute({
        actorUserId: null, action: "PAYMENT_REJECTED", entityType: "Order", entityId: order.id,
        ip: input.ip, userAgent: input.userAgent,
        metadata: { reason: "hash-duplicado", attemptedHash: input.txHash },
      });
      return { orderStatus: "RECHAZADA", outcome: "rechazado", reason: "hash-duplicado" };
    }

    const event = await this.eventRepository.findById(order.eventId);
    if (!event?.receivingWalletAddress) {
      throw new ConflictException("el evento no tiene wallet receptora configurada");
    }

    const network: BscNetwork = process.env.BSC_NETWORK === "mainnet" ? "mainnet" : "testnet";
    const transfer = await this.bscRpcClient.getConfirmedTransfer(input.txHash);
    const decision = decidePayment({
      transfer,
      expectedWallet: event.receivingWalletAddress,
      expectedTokenContract: getTokenContractAddress(order.currency, network),
      expectedAmount: order.totalValue,
    });

    if (decision.outcome === "pendiente") {
      return { orderStatus: "PAGO_EN_VERIFICACION", outcome: "pendiente", reason: decision.reason };
    }

    const finalStatus = OUTCOME_TO_STATUS[decision.outcome];
    const persisted: PaymentPersistedDecision = { status: finalStatus };
    if (transfer.kind === "confirmed") {
      persisted.paymentAmountReceived = transfer.amount.toFixed(18);
      persisted.paymentTokenContract = transfer.tokenContract;
      persisted.paymentBlockNumber = transfer.blockNumber;
    }
    await this.paymentRepository.finalizePaymentDecision(order.id, persisted);

    const reason = "reason" in decision ? decision.reason : decision.note;
    await this.recordAuditEvent.execute({
      actorUserId: null, action: "PAYMENT_VALIDATED", entityType: "Order", entityId: order.id,
      ip: input.ip, userAgent: input.userAgent,
      metadata: { outcome: decision.outcome, reason },
    });

    return { orderStatus: finalStatus, outcome: decision.outcome, reason };
  }
}
```

- [ ] **Step 4: Ejecutar y confirmar que pasa**

Run: `npx jest submit-payment-hash.use-case.spec.ts`
Expected: PASS (17 tests, incluyendo los 4 casos de `it.each`).

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/modules/payments
git commit -m "feat: add SubmitPaymentHashUseCase (critical payment validation flow)"
```

**Nota de rigor máximo (CLAUDE.md §2.1):** junto a la Tarea 6, esta es la pieza de mayor riesgo del módulo. La revisión doble debe ejecutar el sistema real (Tarea 11 en adelante, con `BscRpcClient` mockeado a nivel de `BscProviderClient`) probando explícitamente: reenvío tras `RECHAZADA`/`REQUIERE_REVISION` funciona end-to-end, el límite de 5 intentos persiste correctamente entre requests reales (no solo en el mock), y que un hash duplicado entre **dos órdenes de eventos distintos** (no solo dos órdenes del mismo evento) se rechaza — la unicidad es global, no por evento.

---

### Task 9: `set-receiving-wallet.use-case.ts` — cambio de wallet con step-up y notificación

**Files:**
- Modify: `apps/api/src/modules/campaigns/domain/event.repository.ts`
- Modify: `apps/api/src/modules/campaigns/infrastructure/prisma-event.repository.ts`
- Modify: `apps/api/src/modules/campaigns/infrastructure/prisma-event.repository.integration-spec.ts`
- Modify: `apps/api/src/modules/auth/domain/notification.port.ts`
- Modify: `apps/api/src/modules/auth/infrastructure/resend-notification.adapter.ts`
- Modify: `apps/api/src/modules/auth/infrastructure/resend-notification.adapter.spec.ts`
- Create: `apps/api/src/modules/payments/application/set-receiving-wallet.use-case.ts`
- Create: `apps/api/src/modules/payments/application/set-receiving-wallet.use-case.spec.ts`

**Interfaces:**
- Consumes: `EventRepository`/`EVENT_REPOSITORY` (extendido en esta tarea), `UserRepository`/`USER_REPOSITORY` (Módulo 1, ya existente), `NotificationPort`/`NOTIFICATION_PORT` (Módulo 1, extendido en esta tarea), `RecordAuditEventUseCase` (Módulo 1).
- Produces: `EventRepository.updateReceivingWalletAddress(id, address): Promise<Event>`, `SetReceivingWalletUseCase.execute(input): Promise<Event>` — consumido por `payments.controller.ts` (Tarea 11). `SecurityAlertEvent` extendido con la variante `"RECEIVING_WALLET_CHANGED"` — consumida por cualquier notificación futura del mismo tipo.

- [ ] **Step 1: Agregar `updateReceivingWalletAddress` a `EventRepository` y su implementación Prisma**

En `apps/api/src/modules/campaigns/domain/event.repository.ts`:

```ts
export interface EventRepository {
  create(input: NewEvent): Promise<Event>;
  findById(id: string): Promise<Event | null>;
  listByCampaign(campaignId: string): Promise<Event[]>;
  update(id: string, patch: Partial<UpdatableEventFields>): Promise<Event>;
  updateReceivingWalletAddress(id: string, address: string): Promise<Event>;
  delete(id: string): Promise<void>;
}
```

En `apps/api/src/modules/campaigns/infrastructure/prisma-event.repository.ts`, agregar el método (reutiliza `toDomainEvent` ya existente):

```ts
  async updateReceivingWalletAddress(id: string, address: string): Promise<Event> {
    const event = await this.prisma.event.update({ where: { id }, data: { receivingWalletAddress: address } });
    return toDomainEvent(event) as unknown as Event;
  }
```

Agregar en `prisma-event.repository.integration-spec.ts` (junto al test de `update` ya existente):

```ts
  it("updateReceivingWalletAddress actualiza solo ese campo", async () => {
    const updated = await repository.updateReceivingWalletAddress(eventId, "0xNuevaWallet00000000000000000000000000");
    expect(updated.receivingWalletAddress).toBe("0xNuevaWallet00000000000000000000000000");
  });
```

- [ ] **Step 2: Extender `SecurityAlertEvent` y `ResendNotificationAdapter`**

En `apps/api/src/modules/auth/domain/notification.port.ts`:

```ts
export type SecurityAlertEvent =
  | { type: "BACKUP_CODE_USED"; userEmail: string; occurredAt: Date }
  | { type: "REFRESH_TOKEN_REUSE_DETECTED"; userEmail: string; occurredAt: Date }
  | {
      type: "RECEIVING_WALLET_CHANGED";
      userEmail: string;
      occurredAt: Date;
      eventId: string;
      eventName: string;
      previousAddress: string | null;
      newAddress: string;
    };
```

En `apps/api/src/modules/auth/infrastructure/resend-notification.adapter.ts`, agregar la entrada de asunto y el cuerpo del correo para el caso nuevo:

```ts
const SUBJECTS: Record<SecurityAlertEvent["type"], string> = {
  BACKUP_CODE_USED: "VERIXC: uso de código de respaldo 2FA",
  REFRESH_TOKEN_REUSE_DETECTED: "VERIXC: reuso de sesión detectado (posible robo)",
  RECEIVING_WALLET_CHANGED: "VERIXC: wallet receptora cambiada en un evento",
};
```

```ts
  async sendSecurityAlert(event: SecurityAlertEvent): Promise<void> {
    if (!this.client) {
      console.warn(`RESEND_API_KEY no configurada — alerta de seguridad no enviada: ${event.type} para ${event.userEmail}`);
      return;
    }

    await this.client.emails.send({
      from: this.fromEmail,
      to: this.toEmail,
      subject: SUBJECTS[event.type],
      text: this.buildBody(event),
    });
  }

  private buildBody(event: SecurityAlertEvent): string {
    if (event.type === "RECEIVING_WALLET_CHANGED") {
      return [
        `Cuenta: ${event.userEmail}`,
        `Evento: ${event.eventName} (${event.eventId})`,
        `Wallet anterior: ${event.previousAddress ?? "(sin configurar)"}`,
        `Wallet nueva: ${event.newAddress}`,
        `Momento: ${event.occurredAt.toISOString()}`,
      ].join("\n");
    }
    return `Cuenta: ${event.userEmail}\nEvento: ${event.type}\nMomento: ${event.occurredAt.toISOString()}`;
  }
```

Agregar en `resend-notification.adapter.spec.ts` un test que confirme que `RECEIVING_WALLET_CHANGED` dispara `client.emails.send` con el asunto correcto y el cuerpo incluyendo `eventName`/`previousAddress`/`newAddress` — seguir el mismo patrón de los tests existentes para `BACKUP_CODE_USED`/`REFRESH_TOKEN_REUSE_DETECTED` en ese archivo.

- [ ] **Step 3: Ejecutar y confirmar que los tests de `resend-notification.adapter.spec.ts` y `prisma-event.repository.integration-spec.ts` pasan (incluidos los ya existentes)**

Run: `cd apps/api && npx jest resend-notification.adapter.spec.ts && set -a && source ../../.env && set +a && npx jest prisma-event.repository.integration-spec.ts`
Expected: PASS en ambos archivos, incluyendo los tests previos a esta tarea (regresión).

- [ ] **Step 4: Escribir el test que falla para `SetReceivingWalletUseCase`**

```ts
// apps/api/src/modules/payments/application/set-receiving-wallet.use-case.spec.ts
import { BadRequestException, NotFoundException } from "@nestjs/common";
import { EventRepository } from "../../campaigns/domain/event.repository";
import { UserRepository } from "../../users/domain/user.repository";
import { NotificationPort } from "../../auth/domain/notification.port";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { SetReceivingWalletUseCase } from "./set-receiving-wallet.use-case";

const VALID_ADDRESS = "0x55d398326f99059fF775485246999027B3197955";

const baseEvent = {
  id: "event-1", campaignId: "campaign-1", name: "Evento X", prizeDescription: "x",
  eventDate: new Date(), selectionMethod: "BLOCKCHAIN" as const, digitCount: 2,
  maxBuyersPerNumber: 5, numberPrice: 2, salesCutoffMinutes: 120,
  receivingWalletAddress: null, status: "BORRADOR" as const, createdAt: new Date(), updatedAt: new Date(),
};

const baseActor = { id: "actor-1", email: "admin@verixc.local", passwordHash: "x", role: "SUPER_ADMIN" as const };

function makeDeps() {
  const eventRepository = {
    create: jest.fn(), findById: jest.fn().mockResolvedValue(baseEvent),
    listByCampaign: jest.fn(), update: jest.fn(),
    updateReceivingWalletAddress: jest.fn().mockResolvedValue({ ...baseEvent, receivingWalletAddress: VALID_ADDRESS }),
    delete: jest.fn(),
  } as jest.Mocked<EventRepository>;
  const userRepository = {
    create: jest.fn(), findByEmail: jest.fn(), findById: jest.fn().mockResolvedValue(baseActor),
    listByRole: jest.fn(), update: jest.fn(),
  } as jest.Mocked<UserRepository>;
  const notificationPort = { sendSecurityAlert: jest.fn() } as jest.Mocked<NotificationPort>;
  const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
  return { eventRepository, userRepository, notificationPort, recordAuditEvent };
}

const validInput = {
  campaignId: "campaign-1", eventId: "event-1", receivingWalletAddress: VALID_ADDRESS,
  actorUserId: "actor-1", ip: "1.2.3.4", userAgent: "vitest",
};

describe("SetReceivingWalletUseCase", () => {
  it("lanza NotFoundException si el evento no existe o pertenece a otra campaña", async () => {
    const deps = makeDeps();
    deps.eventRepository.findById.mockResolvedValue({ ...baseEvent, campaignId: "otra-campaña" });
    const useCase = new SetReceivingWalletUseCase(deps.eventRepository, deps.userRepository, deps.notificationPort, deps.recordAuditEvent);
    await expect(useCase.execute(validInput)).rejects.toThrow(NotFoundException);
  });

  it("lanza BadRequestException si la dirección no es una dirección BEP20 válida", async () => {
    const deps = makeDeps();
    const useCase = new SetReceivingWalletUseCase(deps.eventRepository, deps.userRepository, deps.notificationPort, deps.recordAuditEvent);
    await expect(useCase.execute({ ...validInput, receivingWalletAddress: "no-es-una-direccion" })).rejects.toThrow(
      BadRequestException,
    );
    expect(deps.eventRepository.updateReceivingWalletAddress).not.toHaveBeenCalled();
  });

  it("actualiza la wallet, registra auditoría, y notifica al Super Admin — incluida la primera asignación", async () => {
    const deps = makeDeps();
    const useCase = new SetReceivingWalletUseCase(deps.eventRepository, deps.userRepository, deps.notificationPort, deps.recordAuditEvent);

    const result = await useCase.execute(validInput);

    expect(result.receivingWalletAddress).toBe(VALID_ADDRESS);
    expect(deps.eventRepository.updateReceivingWalletAddress).toHaveBeenCalledWith("event-1", VALID_ADDRESS);
    expect(deps.recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: "actor-1", action: "EVENT_RECEIVING_WALLET_CHANGED", entityType: "Event", entityId: "event-1",
        metadata: { previousAddress: null, newAddress: VALID_ADDRESS },
      }),
    );
    expect(deps.notificationPort.sendSecurityAlert).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "RECEIVING_WALLET_CHANGED", userEmail: "admin@verixc.local",
        eventId: "event-1", eventName: "Evento X", previousAddress: null, newAddress: VALID_ADDRESS,
      }),
    );
  });

  it("normaliza la dirección a su forma checksummed antes de guardar", async () => {
    const deps = makeDeps();
    const useCase = new SetReceivingWalletUseCase(deps.eventRepository, deps.userRepository, deps.notificationPort, deps.recordAuditEvent);
    await useCase.execute({ ...validInput, receivingWalletAddress: VALID_ADDRESS.toLowerCase() });
    expect(deps.eventRepository.updateReceivingWalletAddress).toHaveBeenCalledWith("event-1", VALID_ADDRESS);
  });
});
```

- [ ] **Step 5: Ejecutar y confirmar que falla**

Run: `cd apps/api && npx jest set-receiving-wallet.use-case.spec.ts`
Expected: FAIL — `Cannot find module './set-receiving-wallet.use-case'`.

- [ ] **Step 6: Implementar `set-receiving-wallet.use-case.ts`**

```ts
// apps/api/src/modules/payments/application/set-receiving-wallet.use-case.ts
import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { ethers } from "ethers";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { NOTIFICATION_PORT, NotificationPort } from "../../auth/domain/notification.port";
import { Event } from "../../campaigns/domain/event";
import { EVENT_REPOSITORY, EventRepository } from "../../campaigns/domain/event.repository";
import { USER_REPOSITORY, UserRepository } from "../../users/domain/user.repository";

export interface SetReceivingWalletInput {
  campaignId: string;
  eventId: string;
  receivingWalletAddress: string;
  actorUserId: string;
  ip: string | null;
  userAgent: string | null;
}

@Injectable()
export class SetReceivingWalletUseCase {
  constructor(
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
    @Inject(USER_REPOSITORY) private readonly userRepository: UserRepository,
    @Inject(NOTIFICATION_PORT) private readonly notificationPort: NotificationPort,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(input: SetReceivingWalletInput): Promise<Event> {
    const event = await this.eventRepository.findById(input.eventId);
    if (!event || event.campaignId !== input.campaignId) throw new NotFoundException("evento no encontrado");

    if (!ethers.isAddress(input.receivingWalletAddress)) {
      throw new BadRequestException("dirección de wallet inválida");
    }
    const checksummed = ethers.getAddress(input.receivingWalletAddress);
    const previousAddress = event.receivingWalletAddress;

    const updated = await this.eventRepository.updateReceivingWalletAddress(input.eventId, checksummed);

    await this.recordAuditEvent.execute({
      actorUserId: input.actorUserId,
      action: "EVENT_RECEIVING_WALLET_CHANGED",
      entityType: "Event",
      entityId: input.eventId,
      ip: input.ip,
      userAgent: input.userAgent,
      metadata: { previousAddress, newAddress: checksummed },
    });

    const actor = await this.userRepository.findById(input.actorUserId);
    if (actor) {
      await this.notificationPort.sendSecurityAlert({
        type: "RECEIVING_WALLET_CHANGED",
        userEmail: actor.email,
        occurredAt: new Date(),
        eventId: input.eventId,
        eventName: event.name,
        previousAddress,
        newAddress: checksummed,
      });
    }

    return updated;
  }
}
```

**Corrección aplicada durante la ejecución (hallazgo de rigor máximo):** el código de arriba no envuelve `sendSecurityAlert` en `try/catch` — un fallo real de Resend (API caída, clave inválida) haría que `execute()` lance y la operación parezca fallida al admin, aunque la wallet y la auditoría ya se guardaron. `refresh-token.use-case.ts` (Módulo 1) ya establece el patrón correcto para `REFRESH_TOKEN_REUSE_DETECTED` — Task 9 lo replica: `try/catch` alrededor de `sendSecurityAlert`, `console.error` en el catch, sin relanzar, más un test explícito (`no falla la operación si el envío de la notificación falla`). El archivo real (`set-receiving-wallet.use-case.ts`) ya tiene la versión corregida; el bloque de arriba es la primera pasada, no la fuente de verdad.

- [ ] **Step 7: Ejecutar y confirmar que pasa**

Run: `npx jest set-receiving-wallet.use-case.spec.ts`
Expected: PASS (5 tests, incluido el de resiliencia a fallos de notificación agregado durante la ejecución).

- [ ] **Step 8: Commit**

```bash
git add apps/api/src/modules/campaigns apps/api/src/modules/auth apps/api/src/modules/payments
git commit -m "feat: add SetReceivingWalletUseCase with step-up-gated wallet changes and notification"
```

---

### Task 10: `review-payment.use-case.ts` + `list-payment-review-queue.use-case.ts`

**Files:**
- Create: `apps/api/src/modules/payments/application/review-payment.use-case.ts`
- Create: `apps/api/src/modules/payments/application/review-payment.use-case.spec.ts`
- Create: `apps/api/src/modules/payments/application/list-payment-review-queue.use-case.ts`
- Create: `apps/api/src/modules/payments/application/list-payment-review-queue.use-case.spec.ts`

**Interfaces:**
- Consumes: `OrderRepository`/`ORDER_REPOSITORY` (solo `findById`), `PaymentRepository`/`PAYMENT_REPOSITORY` (Tarea 7), `RecordAuditEventUseCase`.
- Produces: `ReviewPaymentUseCase.execute(input): Promise<void>`, `ListPaymentReviewQueueUseCase.execute(): Promise<PaymentReviewQueue>` — consumidos por `payments.controller.ts` (Tarea 11).

- [ ] **Step 1: Escribir los tests que fallan para `ReviewPaymentUseCase`**

```ts
// apps/api/src/modules/payments/application/review-payment.use-case.spec.ts
import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { OrderRepository } from "../../orders/domain/order.repository";
import { PaymentRepository } from "../domain/payment.repository";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { ReviewPaymentUseCase } from "./review-payment.use-case";

const baseOrder = {
  id: "order-1", accessToken: "token-1", eventId: "event-1", publicName: "Ana",
  whatsapp: "+1", telegram: null, email: null, quantity: 1, unitPrice: 10, totalValue: 10,
  currency: "USDT_BEP20" as const, status: "REQUIERE_REVISION" as const, expiresAt: new Date(),
  ip: null, userAgent: null, createdAt: new Date(), updatedAt: new Date(),
};

function makeDeps() {
  const orderRepository = {
    reserveOrder: jest.fn(), findById: jest.fn().mockResolvedValue(baseOrder), findByAccessToken: jest.fn(),
    listByEvent: jest.fn(), updateStatus: jest.fn(), listNumbersByEvent: jest.fn(), findExpiredReserved: jest.fn(),
  } as unknown as jest.Mocked<OrderRepository>;
  const paymentRepository = {
    incrementSubmissionAttempts: jest.fn(), recordPaymentSubmission: jest.fn(),
    finalizePaymentDecision: jest.fn(), reviewPayment: jest.fn().mockResolvedValue(undefined),
    listReviewQueue: jest.fn(),
  } as jest.Mocked<PaymentRepository>;
  const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
  return { orderRepository, paymentRepository, recordAuditEvent };
}

const validInput = { orderId: "order-1", decision: "APROBADA" as const, note: null, actorUserId: "actor-1", ip: "1.2.3.4", userAgent: "vitest" };

describe("ReviewPaymentUseCase", () => {
  it("lanza NotFoundException si la orden no existe", async () => {
    const deps = makeDeps();
    deps.orderRepository.findById.mockResolvedValue(null);
    const useCase = new ReviewPaymentUseCase(deps.orderRepository, deps.paymentRepository, deps.recordAuditEvent);
    await expect(useCase.execute(validInput)).rejects.toThrow(NotFoundException);
  });

  it.each(["RESERVADA", "APROBADA", "CANCELADA", "EXPIRADA"] as const)(
    "lanza ConflictException si la orden está %s (no admite revisión manual)",
    async (status) => {
      const deps = makeDeps();
      deps.orderRepository.findById.mockResolvedValue({ ...baseOrder, status });
      const useCase = new ReviewPaymentUseCase(deps.orderRepository, deps.paymentRepository, deps.recordAuditEvent);
      await expect(useCase.execute(validInput)).rejects.toThrow(ConflictException);
    },
  );

  it("lanza BadRequestException si se rechaza sin nota", async () => {
    const deps = makeDeps();
    const useCase = new ReviewPaymentUseCase(deps.orderRepository, deps.paymentRepository, deps.recordAuditEvent);
    await expect(useCase.execute({ ...validInput, decision: "RECHAZADA", note: null })).rejects.toThrow(
      BadRequestException,
    );
    expect(deps.paymentRepository.reviewPayment).not.toHaveBeenCalled();
  });

  it("aplica el override, registra auditoría con el estado anterior/nuevo y la nota", async () => {
    const deps = makeDeps();
    const useCase = new ReviewPaymentUseCase(deps.orderRepository, deps.paymentRepository, deps.recordAuditEvent);
    await useCase.execute({ ...validInput, decision: "RECHAZADA", note: "hash inválido tras revisión manual" });
    expect(deps.paymentRepository.reviewPayment).toHaveBeenCalledWith("order-1", "RECHAZADA", "hash inválido tras revisión manual");
    expect(deps.recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: "actor-1", action: "PAYMENT_MANUALLY_REVIEWED", entityType: "Order", entityId: "order-1",
        metadata: { from: "REQUIERE_REVISION", to: "RECHAZADA", note: "hash inválido tras revisión manual" },
      }),
    );
  });
});
```

- [ ] **Step 2: Ejecutar y confirmar que falla**

Run: `cd apps/api && npx jest review-payment.use-case.spec.ts`
Expected: FAIL — `Cannot find module './review-payment.use-case'`.

- [ ] **Step 3: Implementar `review-payment.use-case.ts`**

```ts
// apps/api/src/modules/payments/application/review-payment.use-case.ts
import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { OrderStatus } from "../../orders/domain/order";
import { ORDER_REPOSITORY, OrderRepository } from "../../orders/domain/order.repository";
import { PAYMENT_REPOSITORY, PaymentRepository } from "../domain/payment.repository";

const REVIEWABLE_STATUSES: OrderStatus[] = ["REQUIERE_REVISION", "RECHAZADA", "PAGO_EN_VERIFICACION"];

export interface ReviewPaymentInput {
  orderId: string;
  decision: "APROBADA" | "RECHAZADA";
  note: string | null;
  actorUserId: string;
  ip: string | null;
  userAgent: string | null;
}

@Injectable()
export class ReviewPaymentUseCase {
  constructor(
    @Inject(ORDER_REPOSITORY) private readonly orderRepository: OrderRepository,
    @Inject(PAYMENT_REPOSITORY) private readonly paymentRepository: PaymentRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(input: ReviewPaymentInput): Promise<void> {
    const order = await this.orderRepository.findById(input.orderId);
    if (!order) throw new NotFoundException("orden no encontrada");
    if (!REVIEWABLE_STATUSES.includes(order.status)) {
      throw new ConflictException("esta orden no está en un estado que admita revisión manual de pago");
    }
    if (input.decision === "RECHAZADA" && !input.note) {
      throw new BadRequestException("se requiere un motivo para rechazar manualmente un pago");
    }

    await this.paymentRepository.reviewPayment(input.orderId, input.decision, input.note);

    await this.recordAuditEvent.execute({
      actorUserId: input.actorUserId,
      action: "PAYMENT_MANUALLY_REVIEWED",
      entityType: "Order",
      entityId: input.orderId,
      ip: input.ip,
      userAgent: input.userAgent,
      metadata: { from: order.status, to: input.decision, note: input.note },
    });
  }
}
```

- [ ] **Step 4: Ejecutar y confirmar que pasa**

Run: `npx jest review-payment.use-case.spec.ts`
Expected: PASS (7 tests, incluyendo los 4 de `it.each`).

- [ ] **Step 5: Escribir el test que falla para `ListPaymentReviewQueueUseCase`**

```ts
// apps/api/src/modules/payments/application/list-payment-review-queue.use-case.spec.ts
import { PaymentRepository, PaymentReviewQueue } from "../domain/payment.repository";
import { ListPaymentReviewQueueUseCase } from "./list-payment-review-queue.use-case";

describe("ListPaymentReviewQueueUseCase", () => {
  it("delega en PaymentRepository.listReviewQueue y devuelve los tres grupos", async () => {
    const queue: PaymentReviewQueue = { requiresReview: [], recentlyRejected: [], stalePendingVerification: [] };
    const paymentRepository = {
      incrementSubmissionAttempts: jest.fn(), recordPaymentSubmission: jest.fn(),
      finalizePaymentDecision: jest.fn(), reviewPayment: jest.fn(),
      listReviewQueue: jest.fn().mockResolvedValue(queue),
    } as jest.Mocked<PaymentRepository>;

    const useCase = new ListPaymentReviewQueueUseCase(paymentRepository);
    const result = await useCase.execute();

    expect(result).toBe(queue);
    expect(paymentRepository.listReviewQueue).toHaveBeenCalledWith(expect.any(Date));
  });
});
```

- [ ] **Step 6: Ejecutar y confirmar que falla**

Run: `npx jest list-payment-review-queue.use-case.spec.ts`
Expected: FAIL — `Cannot find module './list-payment-review-queue.use-case'`.

- [ ] **Step 7: Implementar `list-payment-review-queue.use-case.ts`**

```ts
// apps/api/src/modules/payments/application/list-payment-review-queue.use-case.ts
import { Inject, Injectable } from "@nestjs/common";
import { PAYMENT_REPOSITORY, PaymentRepository, PaymentReviewQueue } from "../domain/payment.repository";

@Injectable()
export class ListPaymentReviewQueueUseCase {
  constructor(@Inject(PAYMENT_REPOSITORY) private readonly paymentRepository: PaymentRepository) {}

  execute(): Promise<PaymentReviewQueue> {
    return this.paymentRepository.listReviewQueue(new Date());
  }
}
```

- [ ] **Step 8: Ejecutar y confirmar que pasa**

Run: `npx jest list-payment-review-queue.use-case.spec.ts`
Expected: PASS (1 test).

- [ ] **Step 9: Commit**

```bash
git add apps/api/src/modules/payments
git commit -m "feat: add ReviewPaymentUseCase and ListPaymentReviewQueueUseCase"
```

---

## Fase 5 — Presentación: controllers, módulo, y registro en la app

### Task 11: `payments` — controllers, DTOs, módulo, y e2e reales de los 4 endpoints

**Files:**
- Create: `apps/api/src/modules/payments/presentation/orders-payment.controller.ts`
- Create: `apps/api/src/modules/payments/presentation/event-receiving-wallet.controller.ts`
- Create: `apps/api/src/modules/payments/presentation/payments-review.controller.ts`
- Create: `apps/api/src/modules/payments/payments.module.ts`
- Create: `apps/api/src/modules/payments/presentation/payments.e2e-spec.ts`
- Modify: `apps/api/src/modules/orders/orders.module.ts` (agregar `exports: [ORDER_REPOSITORY]`, faltaba)
- Modify: `apps/api/src/app.module.ts` (registrar `PaymentsModule`)

**Interfaces:**
- Consumes: `SubmitPaymentHashUseCase` (Tarea 8), `SetReceivingWalletUseCase` (Tarea 9), `ReviewPaymentUseCase`/`ListPaymentReviewQueueUseCase` (Tarea 10), `PAYMENT_REPOSITORY` (Tarea 7), `ANKR_PROVIDER_CLIENT`/`CHAINSTACK_PROVIDER_CLIENT`/`BscRpcClient` (Tareas 5-6), `StepUpGuard`/`RolesGuard`/`JwtAuthGuard` (Módulo 1, ya exportados por `AuthModule`).
- Produces: los 4 endpoints HTTP del módulo, ya invocables por el frontend (Tareas 12-14).

- [ ] **Step 1: Exportar `ORDER_REPOSITORY` desde `OrdersModule`**

En `apps/api/src/modules/orders/orders.module.ts`, agregar al final del `@Module({...})`:

```ts
  exports: [ORDER_REPOSITORY],
```

(El archivo hoy no tiene ningún `exports` — este es el primer módulo que necesita consumir `ORDER_REPOSITORY` desde fuera de `orders`.)

- [ ] **Step 2: Implementar los 3 controllers**

```ts
// apps/api/src/modules/payments/presentation/orders-payment.controller.ts
import { Body, Controller, Headers, Ip, Param, Patch, Post, UseGuards } from "@nestjs/common";
import { Throttle, ThrottlerGuard } from "@nestjs/throttler";
import { CurrentUser, AuthenticatedUser } from "../../auth/presentation/current-user.decorator";
import { JwtAuthGuard } from "../../auth/presentation/jwt-auth.guard";
import { Roles } from "../../auth/presentation/roles.decorator";
import { RolesGuard } from "../../auth/presentation/roles.guard";
import { Role } from "@verixc/shared";
import { IsIn, IsNotEmpty, IsOptional, IsString } from "class-validator";
import { SubmitPaymentHashUseCase } from "../application/submit-payment-hash.use-case";
import { ReviewPaymentUseCase } from "../application/review-payment.use-case";

class SubmitPaymentHashDto {
  @IsString() @IsNotEmpty() txHash!: string;
}

class ReviewPaymentDto {
  @IsIn(["APROBADA", "RECHAZADA"]) decision!: "APROBADA" | "RECHAZADA";
  @IsOptional() @IsString() note?: string;
}

@Controller("orders")
export class OrdersPaymentController {
  constructor(
    private readonly submitPaymentHash: SubmitPaymentHashUseCase,
    private readonly reviewPayment: ReviewPaymentUseCase,
  ) {}

  @Post(":accessToken/payment")
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  submit(
    @Param("accessToken") accessToken: string,
    @Body() dto: SubmitPaymentHashDto,
    @Ip() ip: string,
    @Headers("user-agent") userAgent: string,
  ) {
    return this.submitPaymentHash.execute({ accessToken, txHash: dto.txHash, ip, userAgent });
  }

  @Patch(":id/payment-review")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.OPERATOR)
  review(
    @Param("id") id: string,
    @Body() dto: ReviewPaymentDto,
    @CurrentUser() actor: AuthenticatedUser,
    @Ip() ip: string,
    @Headers("user-agent") userAgent: string,
  ) {
    return this.reviewPayment.execute({
      orderId: id, decision: dto.decision, note: dto.note ?? null, actorUserId: actor.id, ip, userAgent,
    });
  }
}
```

```ts
// apps/api/src/modules/payments/presentation/event-receiving-wallet.controller.ts
import { Body, Controller, Headers, Ip, Param, Patch, UseGuards } from "@nestjs/common";
import { IsNotEmpty, IsString } from "class-validator";
import { Role } from "@verixc/shared";
import { CurrentUser, AuthenticatedUser } from "../../auth/presentation/current-user.decorator";
import { JwtAuthGuard } from "../../auth/presentation/jwt-auth.guard";
import { Roles } from "../../auth/presentation/roles.decorator";
import { RolesGuard } from "../../auth/presentation/roles.guard";
import { StepUpGuard } from "../../auth/presentation/step-up.guard";
import { SetReceivingWalletUseCase } from "../application/set-receiving-wallet.use-case";

class SetReceivingWalletDto {
  @IsString() @IsNotEmpty() stepUpToken!: string;
  @IsString() @IsNotEmpty() receivingWalletAddress!: string;
}

@Controller("campaigns/:campaignId/events/:eventId")
@UseGuards(JwtAuthGuard, RolesGuard, StepUpGuard)
@Roles(Role.SUPER_ADMIN)
export class EventReceivingWalletController {
  constructor(private readonly setReceivingWallet: SetReceivingWalletUseCase) {}

  @Patch("receiving-wallet")
  update(
    @Param("campaignId") campaignId: string,
    @Param("eventId") eventId: string,
    @Body() dto: SetReceivingWalletDto,
    @CurrentUser() actor: AuthenticatedUser,
    @Ip() ip: string,
    @Headers("user-agent") userAgent: string,
  ) {
    return this.setReceivingWallet.execute({
      campaignId, eventId, receivingWalletAddress: dto.receivingWalletAddress, actorUserId: actor.id, ip, userAgent,
    });
  }
}
```

```ts
// apps/api/src/modules/payments/presentation/payments-review.controller.ts
import { Controller, Get, UseGuards } from "@nestjs/common";
import { Role } from "@verixc/shared";
import { JwtAuthGuard } from "../../auth/presentation/jwt-auth.guard";
import { Roles } from "../../auth/presentation/roles.decorator";
import { RolesGuard } from "../../auth/presentation/roles.guard";
import { ListPaymentReviewQueueUseCase } from "../application/list-payment-review-queue.use-case";

@Controller("payments")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.SUPER_ADMIN, Role.OPERATOR)
export class PaymentsReviewController {
  constructor(private readonly listPaymentReviewQueue: ListPaymentReviewQueueUseCase) {}

  @Get("review-queue")
  list() {
    return this.listPaymentReviewQueue.execute();
  }
}
```

- [ ] **Step 3: Implementar `payments.module.ts`**

```ts
// apps/api/src/modules/payments/payments.module.ts
import { Module } from "@nestjs/common";
import { ethers } from "ethers";
import { AuditModule } from "../audit/audit.module";
import { AuthModule } from "../auth/auth.module";
import { CampaignsModule } from "../campaigns/campaigns.module";
import { OrdersModule } from "../orders/orders.module";
import { UsersModule } from "../users/users.module";
import { PAYMENT_REPOSITORY } from "./domain/payment.repository";
import { PrismaPaymentRepository } from "./infrastructure/prisma-payment.repository";
import { EthersBscProviderClient } from "./infrastructure/bsc-provider.client";
import { ANKR_PROVIDER_CLIENT, CHAINSTACK_PROVIDER_CLIENT, BscRpcClient } from "./infrastructure/bsc-rpc.client";
import { SubmitPaymentHashUseCase } from "./application/submit-payment-hash.use-case";
import { SetReceivingWalletUseCase } from "./application/set-receiving-wallet.use-case";
import { ReviewPaymentUseCase } from "./application/review-payment.use-case";
import { ListPaymentReviewQueueUseCase } from "./application/list-payment-review-queue.use-case";
import { OrdersPaymentController } from "./presentation/orders-payment.controller";
import { EventReceivingWalletController } from "./presentation/event-receiving-wallet.controller";
import { PaymentsReviewController } from "./presentation/payments-review.controller";

@Module({
  imports: [AuditModule, AuthModule, CampaignsModule, OrdersModule, UsersModule],
  controllers: [OrdersPaymentController, EventReceivingWalletController, PaymentsReviewController],
  providers: [
    { provide: PAYMENT_REPOSITORY, useClass: PrismaPaymentRepository },
    {
      // `|| "http://localhost:8545"`: `BSC_RPC_ANKR_URL` está vacía por
      // defecto hasta el checkpoint (Tarea 6/16). `ethers.JsonRpcProvider`
      // no conecta al construirse (es perezoso), pero SÍ valida que el
      // string sea una URL sintácticamente válida en el constructor — una
      // cadena vacía lanza sincrónicamente y tumbaría el arranque de toda
      // la app en las Tareas 11-15. Este fallback nunca se marca realmente
      // (ningún test automatizado hace una llamada RPC real, ver
      // Restricciones Globales), solo evita el crash de arranque.
      provide: ANKR_PROVIDER_CLIENT,
      useFactory: () => new EthersBscProviderClient(new ethers.JsonRpcProvider(process.env.BSC_RPC_ANKR_URL || "http://localhost:8545")),
    },
    {
      provide: CHAINSTACK_PROVIDER_CLIENT,
      useFactory: () => new EthersBscProviderClient(new ethers.JsonRpcProvider(process.env.BSC_RPC_CHAINSTACK_URL || "http://localhost:8545")),
    },
    BscRpcClient,
    SubmitPaymentHashUseCase,
    SetReceivingWalletUseCase,
    ReviewPaymentUseCase,
    ListPaymentReviewQueueUseCase,
  ],
})
export class PaymentsModule {}
```

- [ ] **Step 4: Registrar `PaymentsModule` en `app.module.ts`**

```ts
import { PaymentsModule } from "./modules/payments/payments.module";
// ...
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ScheduleModule.forRoot(),
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 5 }]),
    PrismaModule,
    SecurityModule,
    AuditModule,
    AuthModule,
    UsersModule,
    CampaignsModule,
    OrdersModule,
    PaymentsModule,
  ],
```

- [ ] **Step 5: Confirmar que la app arranca y el resto de la suite sigue en verde**

Run: `cd apps/api && set -a && source ../../.env && set +a && npx jest --runInBand`
Expected: PASS en todos los specs existentes de Módulos 1-3 (confirma que `PaymentsModule` no rompe el DI graph de `AppModule`), aunque todavía no hay tests del controller nuevo.

- [ ] **Step 6: Escribir el e2e real que falla**

```ts
// apps/api/src/modules/payments/presentation/payments.e2e-spec.ts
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
import { ANKR_PROVIDER_CLIENT, CHAINSTACK_PROVIDER_CLIENT } from "../infrastructure/bsc-rpc.client";
import { RawTransferLookup } from "../infrastructure/bsc-provider.client";
import Decimal from "decimal.js";

const WALLET = "0x1234567890123456789012345678901234567890";
const TOKEN = "0x55d398326f99059fF775485246999027B3197955";

function confirmedLookup(overrides: Partial<Extract<RawTransferLookup, { found: true; blockIsFinal: true }>> = {}): RawTransferLookup {
  return { found: true, blockIsFinal: true, blockNumber: 100n, to: WALLET, tokenContract: TOKEN, amount: new Decimal("2"), ...overrides };
}

describe("Payments (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let accessTokenService: AccessTokenService;
  let stepUpTokenRepository: StepUpTokenRepository;
  let superAdminToken: string;
  let operatorToken: string;
  let mockAnkr: { getTransfer: jest.Mock };
  let mockChainstack: { getTransfer: jest.Mock };
  const createdCampaignIds: string[] = [];

  beforeAll(async () => {
    mockAnkr = { getTransfer: jest.fn() };
    mockChainstack = { getTransfer: jest.fn() };

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ANKR_PROVIDER_CLIENT).useValue(mockAnkr)
      .overrideProvider(CHAINSTACK_PROVIDER_CLIENT).useValue(mockChainstack)
      .compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();

    accessTokenService = moduleRef.get(AccessTokenService);
    prisma = moduleRef.get(PrismaService);
    stepUpTokenRepository = moduleRef.get(STEP_UP_TOKEN_REPOSITORY);
    superAdminToken = accessTokenService.sign({ sub: "super-admin-1", role: Role.SUPER_ADMIN });
    operatorToken = accessTokenService.sign({ sub: "operator-1", role: Role.OPERATOR });

    process.env.BSC_USDT_CONTRACT_ADDRESS_TESTNET = TOKEN;
    process.env.BSC_NETWORK = "testnet";
  });

  afterAll(async () => {
    await prisma.campaign.deleteMany({ where: { id: { in: createdCampaignIds } } }).catch(() => undefined);
    await app.close();
  });

  async function createCampaignEventOrder(overrides: { maxBuyersPerNumber?: number } = {}) {
    const campaign = await prisma.campaign.create({
      data: { name: `Campaña pagos e2e ${Date.now()}`, description: "desc", currency: "USDT_BEP20", rules: "reglas", status: "ACTIVA" },
    });
    createdCampaignIds.push(campaign.id);
    const event = await prisma.event.create({
      data: {
        campaignId: campaign.id, name: "Evento pagos e2e", prizeDescription: "100 USDT",
        eventDate: new Date("2026-12-01T20:00:00Z"), selectionMethod: "BLOCKCHAIN",
        digitCount: 2, maxBuyersPerNumber: overrides.maxBuyersPerNumber ?? 5, numberPrice: 2,
        receivingWalletAddress: WALLET, status: "ACTIVA",
      },
    });
    const order = await prisma.order.create({
      data: {
        eventId: event.id, publicName: "Ana", whatsapp: "+1", quantity: 1, unitPrice: 2, totalValue: 2,
        currency: "USDT_BEP20", status: "RESERVADA", expiresAt: new Date(Date.now() + 15 * 60_000),
      },
    });
    return { campaign, event, order };
  }

  it("camino dorado: envía un hash válido y la orden queda APROBADA", async () => {
    const { order } = await createCampaignEventOrder();
    mockAnkr.getTransfer.mockResolvedValue(confirmedLookup());
    mockChainstack.getTransfer.mockResolvedValue(confirmedLookup());

    const res = await request(app.getHttpServer())
      .post(`/orders/${order.accessToken}/payment`)
      .send({ txHash: "0x" + "a".repeat(64) });

    expect(res.status).toBe(201);
    expect(res.body.orderStatus).toBe("APROBADA");
  });

  it("rechaza un hash ya usado por otra orden (unicidad global)", async () => {
    const { order: orderA } = await createCampaignEventOrder();
    const { order: orderB } = await createCampaignEventOrder();
    mockAnkr.getTransfer.mockResolvedValue(confirmedLookup());
    mockChainstack.getTransfer.mockResolvedValue(confirmedLookup());
    const sharedHash = "0x" + "b".repeat(64);

    const first = await request(app.getHttpServer()).post(`/orders/${orderA.accessToken}/payment`).send({ txHash: sharedHash });
    expect(first.status).toBe(201);
    expect(first.body.orderStatus).toBe("APROBADA");

    const second = await request(app.getHttpServer()).post(`/orders/${orderB.accessToken}/payment`).send({ txHash: sharedHash });
    expect(second.status).toBe(201);
    expect(second.body.orderStatus).toBe("RECHAZADA");
    expect(second.body.reason).toBe("hash-duplicado");
  });

  it("403 para un rol no autorizado en receiving-wallet, y requiere stepUpToken válido para SUPER_ADMIN", async () => {
    const { campaign, event } = await createCampaignEventOrder();

    const asOperator = await request(app.getHttpServer())
      .patch(`/campaigns/${campaign.id}/events/${event.id}/receiving-wallet`)
      .set("Authorization", `Bearer ${operatorToken}`)
      .send({ stepUpToken: "cualquiera", receivingWalletAddress: WALLET });
    expect(asOperator.status).toBe(403);

    const withoutStepUp = await request(app.getHttpServer())
      .patch(`/campaigns/${campaign.id}/events/${event.id}/receiving-wallet`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ stepUpToken: "token-invalido", receivingWalletAddress: WALLET });
    expect(withoutStepUp.status).toBe(401);

    const plainStepUpToken = randomBytes(32).toString("base64url");
    await stepUpTokenRepository.create({
      userId: "super-admin-1", tokenHash: hashOpaqueToken(plainStepUpToken), expiresAt: new Date(Date.now() + 60_000),
    });
    const withStepUp = await request(app.getHttpServer())
      .patch(`/campaigns/${campaign.id}/events/${event.id}/receiving-wallet`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ stepUpToken: plainStepUpToken, receivingWalletAddress: "0x9999999999999999999999999999999999999" });
    expect(withStepUp.status).toBe(200);
    expect(withStepUp.body.receivingWalletAddress).toBe("0x9999999999999999999999999999999999999");
  });

  it("cola de revisión y override manual: REQUIERE_REVISION -> RECHAZADA con nota", async () => {
    const { order } = await createCampaignEventOrder();
    await prisma.order.update({ where: { id: order.id }, data: { status: "REQUIERE_REVISION" } });

    const queueRes = await request(app.getHttpServer())
      .get("/payments/review-queue")
      .set("Authorization", `Bearer ${superAdminToken}`);
    expect(queueRes.status).toBe(200);
    expect(queueRes.body.requiresReview.some((r: { orderId: string }) => r.orderId === order.id)).toBe(true);

    const reviewRes = await request(app.getHttpServer())
      .patch(`/orders/${order.id}/payment-review`)
      .set("Authorization", `Bearer ${operatorToken}`)
      .send({ decision: "RECHAZADA", note: "comprobante ilegible" });
    expect(reviewRes.status).toBe(200);

    const updated = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(updated.status).toBe("RECHAZADA");
    expect(updated.staffReviewNote).toBe("comprobante ilegible");
  });
});
```

- [ ] **Step 7: Ejecutar y confirmar que falla**

Run: `set -a && source ../../.env && set +a && npx jest payments.e2e-spec.ts`
Expected: FAIL — controllers/módulo aún no existían antes de esta tarea, o rutas 404 (si Steps 1-4 no se ejecutaron primero). Si los Steps 1-4 ya se aplicaron (como indica este plan), esta corrida debe fallar por diferencias de comportamiento, no por rutas inexistentes — confirmar leyendo el mensaje de fallo exacto antes de continuar.

- [ ] **Step 8: Ejecutar y confirmar que pasa**

Run: `npx jest payments.e2e-spec.ts`
Expected: PASS (4 tests).

- [ ] **Step 9: Correr la suite backend completa (unit + integración + e2e) y confirmar regresión limpia**

Run: `npx jest --runInBand && npx jest --config ./test/jest-e2e.json --runInBand`
Expected: PASS en absolutamente todo (Módulos 1-4).

- [ ] **Step 10: Commit**

```bash
git add apps/api/src/modules/payments apps/api/src/modules/orders/orders.module.ts apps/api/src/app.module.ts
git commit -m "feat: wire up PaymentsModule (controllers, DI, e2e)"
```

**Nota de rigor máximo (CLAUDE.md §2.1):** esta es la primera vez que `StepUpGuard` protege un endpoint fuera de `auth` — la revisión doble debe confirmar explícitamente, contra el sistema real (no solo el test anterior), que un `stepUpToken` ya usado una vez **no puede reutilizarse** (propiedad de un solo uso de `markUsedIfUnused`), y que expira a los 2 minutos (`STEP_UP_TOKEN_TTL_MS`, Módulo 1) — ninguno de los dos casos está cubierto todavía por el e2e de este archivo, agregar el que falte antes de cerrar la tarea.

**Corrección aplicada durante la ejecución:** el código de este Task, tal como está escrito arriba, es la primera pasada, no la fuente de verdad — el código real en el repositorio difiere en varios puntos, todos descubiertos ejecutando el sistema real (nunca solo leyendo código):

1. **Gap de DI entre módulos para `StepUpGuard`:** usarlo vía `@UseGuards(StepUpGuard)` en `EventReceivingWalletController` (declarado en `PaymentsModule`) no reutiliza automáticamente el singleton ya resuelto en `AuthModule` pese a que `AuthModule` lo exporta — Nest necesita que `StepUpGuard` esté también en `PaymentsModule.providers`, y a su vez `STEP_UP_TOKEN_REPOSITORY` (la dependencia del constructor de `StepUpGuard`) tampoco estaba en el `exports` de `AuthModule` (solo el guard en sí lo estaba). Fix real: `StepUpGuard` agregado a `PaymentsModule.providers`, y `STEP_UP_TOKEN_REPOSITORY` agregado a `AuthModule.exports`. Sin este segundo cambio la app entera fallaba al arrancar (`health.e2e-spec.ts` lo detectó primero).
2. **`StepUpToken.userId` tiene FK real hacia `User`** (a diferencia de `AuditLog.actorUserId`, que es un string libre): el fixture original de `payments.e2e-spec.ts` usaba `sub: "super-admin-1"` sin una fila real de `User` — falla con `Foreign key constraint violated`. Fix real: `beforeAll` crea una fila real de `User` (`role: SUPER_ADMIN`) y firma el JWT con su `id` real; `afterAll` la limpia.
3. **Mismo patrón de fuga del Task 7** (`Order.eventId -> Event` es `onDelete: Restrict`): el `afterAll` original solo borraba `Campaign`, dejando `Order`/`Event` huérfanos entre corridas y colisionando con los `paymentTxHash` hardcodeados (columna `@unique`) de una corrida anterior. Fix real: se agregó `createdEventIds` y se borran las `Order` correspondientes antes de borrar las `Campaign`.
4. **Dirección de wallet inválida en el propio código del plan:** `"0x9999999999999999999999999999999999999"` tiene 39 dígitos hex, no 40 — `ethers.isAddress()` la rechaza correctamente (400 en vez de 200). Fix real: `"0x" + "9".repeat(40)`.
5. Se agregaron las 2 pruebas exigidas por la nota de rigor máximo de arriba (un solo uso, expiración a los 2 minutos) — el archivo real tiene 6 tests, no 4.

**Hallazgo nuevo, no corregido en esta tarea (escalado al usuario):** durante la verificación adversarial del punto anterior se confirmó que `StepUpGuard.canActivate` (Módulo 1) nunca compara el `userId` almacenado en el `StepUpToken` contra el usuario autenticado de la request (`request.user`) — solo valida que el token exista, no haya sido usado y no haya expirado, sin importar quién lo generó. Hasta este Task, `StepUpGuard` solo protegía endpoints propios de `auth` donde este matiz era irrelevante; ahora protege un cambio de wallet receptora (dinero), el escenario exacto que CLAUDE.md §3 exige preguntar antes de decidir. No se modificó `StepUpGuard` — queda pendiente de decisión del usuario.

---

## Fase 6 — Frontend

### Task 12: `OrderConfirmationScreen` — envío de hash y estados de pago

**Hallazgo antes de empezar (gap del spec, resuelto aquí — CLAUDE.md §3, decisión interna reversible):** la sección 6 del spec exige que la pantalla muestre el motivo de rechazo/revisión y el aviso de excedente **en cualquier visita**, no solo justo después de enviar el hash — pero `GET /orders/:accessToken` (Módulo 3) nunca expuso los campos de pago, y `Order`/`OrderWithNumbers` (dominio de `orders`) deliberadamente no los incorpora (Tarea 3). Se agrega un endpoint de solo lectura nuevo, `GET /orders/:accessToken/payment`, servido por `payments` (no por `orders`, evitando una dependencia cruzada invertida entre módulos), con un método de lectura nuevo en `PaymentRepository`.

**Files:**
- Modify: `apps/api/src/modules/payments/domain/payment.repository.ts` (agregar `PaymentStatusView` + `getPaymentStatus`)
- Modify: `apps/api/src/modules/payments/infrastructure/prisma-payment.repository.ts`
- Modify: `apps/api/src/modules/payments/infrastructure/prisma-payment.repository.integration-spec.ts`
- Create: `apps/api/src/modules/payments/application/get-payment-status.use-case.ts`
- Create: `apps/api/src/modules/payments/application/get-payment-status.use-case.spec.ts`
- Modify: `apps/api/src/modules/payments/presentation/orders-payment.controller.ts` (agregar `GET :accessToken/payment`)
- Modify: `apps/api/src/modules/payments/payments.module.ts` (registrar `GetPaymentStatusUseCase`)
- Modify: `apps/web/src/shared/copy.ts`
- Modify: `apps/web/src/features/public/OrderConfirmationScreen.tsx`
- Modify: `apps/web/src/features/public/OrderConfirmationScreen.test.tsx`

**Interfaces:**
- Consumes: `OrderRepository`/`ORDER_REPOSITORY` (`findByAccessToken`), `PaymentRepository`/`PAYMENT_REPOSITORY` (Tarea 7, extendido aquí).
- Produces: `GET /orders/:accessToken/payment` → `{ orderStatus, paymentTxHash, paymentAmountReceived, staffReviewNote }`.

- [ ] **Step 1: Agregar `getPaymentStatus` a `PaymentRepository` — test que falla**

Agregar en `prisma-payment.repository.integration-spec.ts`:

```ts
  it("getPaymentStatus devuelve el estado de pago actual de la orden", async () => {
    const order = await createOrder({ status: "APROBADA" });
    await repository.finalizePaymentDecision(order.id, {
      status: "APROBADA", paymentAmountReceived: "2.500000000000000000",
    });
    const status = await repository.getPaymentStatus(order.id);
    expect(status).toEqual({
      orderStatus: "APROBADA", paymentTxHash: null, paymentAmountReceived: 2.5, staffReviewNote: null,
    });
  });
```

Run: `cd apps/api && set -a && source ../../.env && set +a && npx jest prisma-payment.repository.integration-spec.ts`
Expected: FAIL — `repository.getPaymentStatus is not a function`.

- [ ] **Step 2: Implementar `getPaymentStatus`**

En `apps/api/src/modules/payments/domain/payment.repository.ts`, agregar:

```ts
export interface PaymentStatusView {
  orderStatus: OrderStatus;
  paymentTxHash: string | null;
  paymentAmountReceived: number | null;
  staffReviewNote: string | null;
}

export interface PaymentRepository {
  incrementSubmissionAttempts(orderId: string): Promise<number>;
  recordPaymentSubmission(orderId: string, txHash: string): Promise<RecordPaymentSubmissionResult>;
  finalizePaymentDecision(orderId: string, decision: PaymentPersistedDecision): Promise<void>;
  reviewPayment(orderId: string, status: "APROBADA" | "RECHAZADA", note: string | null): Promise<void>;
  listReviewQueue(now: Date): Promise<PaymentReviewQueue>;
  getPaymentStatus(orderId: string): Promise<PaymentStatusView>;
}
```

En `apps/api/src/modules/payments/infrastructure/prisma-payment.repository.ts`, agregar el método:

```ts
  async getPaymentStatus(orderId: string): Promise<PaymentStatusView> {
    const order = await this.prisma.order.findUniqueOrThrow({
      where: { id: orderId },
      select: { status: true, paymentTxHash: true, paymentAmountReceived: true, staffReviewNote: true },
    });
    return {
      orderStatus: order.status as PaymentStatusView["orderStatus"],
      paymentTxHash: order.paymentTxHash,
      paymentAmountReceived: order.paymentAmountReceived ? Number(order.paymentAmountReceived) : null,
      staffReviewNote: order.staffReviewNote,
    };
  }
```

- [ ] **Step 3: Ejecutar y confirmar que pasa**

Run: `npx jest prisma-payment.repository.integration-spec.ts`
Expected: PASS (7 tests, incluidos los 6 previos de la Tarea 7 sin regresión).

- [ ] **Step 4: Escribir el test que falla para `GetPaymentStatusUseCase`**

```ts
// apps/api/src/modules/payments/application/get-payment-status.use-case.spec.ts
import { NotFoundException } from "@nestjs/common";
import { OrderRepository } from "../../orders/domain/order.repository";
import { PaymentRepository, PaymentStatusView } from "../domain/payment.repository";
import { GetPaymentStatusUseCase } from "./get-payment-status.use-case";

const baseOrder = {
  id: "order-1", accessToken: "token-1", eventId: "event-1", publicName: "Ana",
  whatsapp: "+1", telegram: null, email: null, quantity: 1, unitPrice: 2, totalValue: 2,
  currency: "USDT_BEP20" as const, status: "APROBADA" as const, expiresAt: new Date(),
  ip: null, userAgent: null, createdAt: new Date(), updatedAt: new Date(), numbers: [],
};

describe("GetPaymentStatusUseCase", () => {
  it("lanza NotFoundException si la orden no existe", async () => {
    const orderRepository = {
      reserveOrder: jest.fn(), findById: jest.fn(), findByAccessToken: jest.fn().mockResolvedValue(null),
      listByEvent: jest.fn(), updateStatus: jest.fn(), listNumbersByEvent: jest.fn(), findExpiredReserved: jest.fn(),
    } as unknown as jest.Mocked<OrderRepository>;
    const paymentRepository = { getPaymentStatus: jest.fn() } as unknown as jest.Mocked<PaymentRepository>;
    const useCase = new GetPaymentStatusUseCase(orderRepository, paymentRepository);
    await expect(useCase.execute("token-inexistente")).rejects.toThrow(NotFoundException);
  });

  it("devuelve el estado de pago de la orden encontrada por accessToken", async () => {
    const orderRepository = {
      reserveOrder: jest.fn(), findById: jest.fn(), findByAccessToken: jest.fn().mockResolvedValue(baseOrder),
      listByEvent: jest.fn(), updateStatus: jest.fn(), listNumbersByEvent: jest.fn(), findExpiredReserved: jest.fn(),
    } as unknown as jest.Mocked<OrderRepository>;
    const status: PaymentStatusView = { orderStatus: "APROBADA", paymentTxHash: "0xhash", paymentAmountReceived: 2.5, staffReviewNote: null };
    const paymentRepository = { getPaymentStatus: jest.fn().mockResolvedValue(status) } as unknown as jest.Mocked<PaymentRepository>;
    const useCase = new GetPaymentStatusUseCase(orderRepository, paymentRepository);
    expect(await useCase.execute("token-1")).toBe(status);
    expect(paymentRepository.getPaymentStatus).toHaveBeenCalledWith("order-1");
  });
});
```

- [ ] **Step 5: Ejecutar y confirmar que falla**

Run: `npx jest get-payment-status.use-case.spec.ts`
Expected: FAIL — `Cannot find module './get-payment-status.use-case'`.

- [ ] **Step 6: Implementar `get-payment-status.use-case.ts`**

```ts
// apps/api/src/modules/payments/application/get-payment-status.use-case.ts
import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { ORDER_REPOSITORY, OrderRepository } from "../../orders/domain/order.repository";
import { PAYMENT_REPOSITORY, PaymentRepository, PaymentStatusView } from "../domain/payment.repository";

@Injectable()
export class GetPaymentStatusUseCase {
  constructor(
    @Inject(ORDER_REPOSITORY) private readonly orderRepository: OrderRepository,
    @Inject(PAYMENT_REPOSITORY) private readonly paymentRepository: PaymentRepository,
  ) {}

  async execute(accessToken: string): Promise<PaymentStatusView> {
    const order = await this.orderRepository.findByAccessToken(accessToken);
    if (!order) throw new NotFoundException("orden no encontrada");
    return this.paymentRepository.getPaymentStatus(order.id);
  }
}
```

- [ ] **Step 7: Registrar el endpoint y el caso de uso**

En `apps/api/src/modules/payments/presentation/orders-payment.controller.ts`, cambiar el import de `@nestjs/common` para incluir `Get`, importar `GetPaymentStatusUseCase`, inyectarlo en el constructor, y agregar el handler nuevo:

```ts
import { Body, Controller, Get, Headers, Ip, Param, Patch, Post, UseGuards } from "@nestjs/common";
// ...resto de imports sin cambios...
import { GetPaymentStatusUseCase } from "../application/get-payment-status.use-case";

@Controller("orders")
export class OrdersPaymentController {
  constructor(
    private readonly submitPaymentHash: SubmitPaymentHashUseCase,
    private readonly reviewPayment: ReviewPaymentUseCase,
    private readonly getPaymentStatus: GetPaymentStatusUseCase,
  ) {}

  // ...submit() y review() sin cambios...

  @Get(":accessToken/payment")
  getStatus(@Param("accessToken") accessToken: string) {
    return this.getPaymentStatus.execute(accessToken);
  }
}
```

En `apps/api/src/modules/payments/payments.module.ts`, importar `GetPaymentStatusUseCase` y agregarlo al arreglo `providers` (junto a `SubmitPaymentHashUseCase` y los demás casos de uso ya registrados en la Tarea 11).

- [ ] **Step 8: Ejecutar y confirmar que pasa (backend completo)**

Run: `npx jest get-payment-status.use-case.spec.ts && npx jest --runInBand`
Expected: PASS en todo.

- [ ] **Step 9: Agregar textos nuevos a `copy.ts`**

En `apps/web/src/shared/copy.ts`, agregar una sección nueva:

```ts
  payments: {
    txHashLabel: "Hash de la transacción",
    submitButton: "Enviar comprobante",
    submitting: "Enviando…",
    submitError: "No se pudo enviar el comprobante.",
    excessNotice: "Recibimos un monto mayor al esperado. Es posible que te devolvamos el excedente — contáctanos si tienes dudas.",
    requiresReviewMessage: "Tu pago está en revisión. Si tarda, contacta a soporte.",
    rejectedGenericMessage: "Tu pago fue rechazado. Verifica el comprobante e inténtalo de nuevo, o contacta a soporte.",
  },
```

- [ ] **Step 10: Reescribir el test de `OrderConfirmationScreen` con los casos nuevos**

```tsx
// apps/web/src/features/public/OrderConfirmationScreen.test.tsx
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../shared/api/http-client", async () => {
  const actual = await vi.importActual<typeof import("../../shared/api/http-client")>("../../shared/api/http-client");
  return { ...actual, apiFetch: vi.fn() };
});

import { apiFetch, ApiError } from "../../shared/api/http-client";
import { OrderConfirmationScreen } from "./OrderConfirmationScreen";

function renderScreen() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/ordenes/token-123"]}>
        <Routes>
          <Route path="/ordenes/:accessToken" element={<OrderConfirmationScreen />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function mockApiByPath(handlers: Record<string, () => unknown>) {
  (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string) => {
    const handler = handlers[path];
    if (!handler) throw new Error(`ruta no mockeada en el test: ${path}`);
    const result = handler();
    return result instanceof Error ? Promise.reject(result) : Promise.resolve(result);
  });
}

const baseOrder = {
  id: "order-1", publicName: "Ana", quantity: 2, totalValue: 4, currency: "USDT_BEP20",
  status: "RESERVADA", expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
  numbers: [{ number: 5 }, { number: 12 }],
};

const noPaymentYet = { orderStatus: "RESERVADA", paymentTxHash: null, paymentAmountReceived: null, staffReviewNote: null };

describe("OrderConfirmationScreen", () => {
  it("muestra el estado, la cantidad, el total, y los números de la orden", async () => {
    mockApiByPath({ "/orders/token-123": () => baseOrder, "/orders/token-123/payment": () => noPaymentYet });
    renderScreen();

    await waitFor(() => expect(screen.getByText(/Reservada/)).toBeInTheDocument());
    expect(screen.getByText(/5, 12/)).toBeInTheDocument();
  });

  it("muestra la cuenta regresiva cuando la orden está RESERVADA", async () => {
    mockApiByPath({ "/orders/token-123": () => baseOrder, "/orders/token-123/payment": () => noPaymentYet });
    renderScreen();
    await waitFor(() => expect(screen.getByText(/Vence en/)).toBeInTheDocument());
  });

  it("no muestra cuenta regresiva cuando la orden ya no está RESERVADA", async () => {
    mockApiByPath({
      "/orders/token-123": () => ({ ...baseOrder, status: "EXPIRADA", expiresAt: new Date(Date.now() - 60_000).toISOString() }),
      "/orders/token-123/payment": () => ({ ...noPaymentYet, orderStatus: "EXPIRADA" }),
    });
    renderScreen();
    await waitFor(() => expect(screen.getByText(/Expirada/)).toBeInTheDocument());
    expect(screen.queryByText(/Vence en/)).not.toBeInTheDocument();
  });

  it("muestra un mensaje cuando el accessToken no existe (404)", async () => {
    mockApiByPath({ "/orders/token-123": () => new ApiError(404, "no encontrada") });
    renderScreen();
    await waitFor(() => expect(screen.getByText("No se encontró la orden.")).toBeInTheDocument());
  });

  it("permite enviar el hash cuando la orden está RESERVADA, y refresca el estado", async () => {
    mockApiByPath({
      "/orders/token-123": () => baseOrder,
      "/orders/token-123/payment": () => noPaymentYet,
      "/orders/token-123/payment_POST": () => ({ orderStatus: "APROBADA", outcome: "aprobado" }),
    });
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string, options?: RequestInit) => {
      const key = options?.method === "POST" ? `${path}_POST` : path;
      const handlers: Record<string, () => unknown> = {
        "/orders/token-123": () => baseOrder,
        "/orders/token-123/payment": () => noPaymentYet,
        "/orders/token-123/payment_POST": () => ({ orderStatus: "APROBADA", outcome: "aprobado" }),
      };
      const handler = handlers[key];
      if (!handler) throw new Error(`ruta no mockeada: ${key}`);
      return Promise.resolve(handler());
    });
    renderScreen();
    const user = userEvent.setup();

    await waitFor(() => expect(screen.getByLabelText(/hash de la transacción/i)).toBeInTheDocument());
    await user.type(screen.getByLabelText(/hash de la transacción/i), "0x" + "a".repeat(64));
    await user.click(screen.getByRole("button", { name: /enviar comprobante/i }));

    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith(
        "/orders/token-123/payment",
        expect.objectContaining({ method: "POST", body: JSON.stringify({ txHash: "0x" + "a".repeat(64) }) }),
      ),
    );
  });

  it("no muestra el formulario de hash cuando la orden ya está APROBADA", async () => {
    mockApiByPath({
      "/orders/token-123": () => ({ ...baseOrder, status: "APROBADA" }),
      "/orders/token-123/payment": () => ({ ...noPaymentYet, orderStatus: "APROBADA", paymentAmountReceived: 4 }),
    });
    renderScreen();
    await waitFor(() => expect(screen.getByText(/Aprobada/)).toBeInTheDocument());
    expect(screen.queryByLabelText(/hash de la transacción/i)).not.toBeInTheDocument();
  });

  it("muestra el aviso de excedente cuando el monto recibido supera el total esperado", async () => {
    mockApiByPath({
      "/orders/token-123": () => ({ ...baseOrder, status: "APROBADA" }),
      "/orders/token-123/payment": () => ({ ...noPaymentYet, orderStatus: "APROBADA", paymentAmountReceived: 5 }),
    });
    renderScreen();
    await waitFor(() => expect(screen.getByText(/posible que te devolvamos el excedente/i)).toBeInTheDocument());
  });

  it("muestra la nota de revisión manual cuando REQUIERE_REVISION tiene staffReviewNote", async () => {
    mockApiByPath({
      "/orders/token-123": () => ({ ...baseOrder, status: "REQUIERE_REVISION" }),
      "/orders/token-123/payment": () => ({ ...noPaymentYet, orderStatus: "REQUIERE_REVISION", staffReviewNote: "monto levemente insuficiente, contactando al participante" }),
    });
    renderScreen();
    await waitFor(() => expect(screen.getByText(/monto levemente insuficiente/i)).toBeInTheDocument());
  });
});
```

- [ ] **Step 11: Ejecutar y confirmar que falla**

Run: `cd apps/web && npx vitest run src/features/public/OrderConfirmationScreen.test.tsx`
Expected: FAIL — el componente todavía no hace la segunda query ni renderiza el formulario.

- [ ] **Step 12: Implementar `OrderConfirmationScreen.tsx`**

```tsx
// apps/web/src/features/public/OrderConfirmationScreen.tsx
import { FormEvent, useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "react-router-dom";
import { apiFetch } from "../../shared/api/http-client";
import { copy } from "../../shared/copy";
import { PublicShell } from "./PublicShell";

type OrderStatus =
  | "RESERVADA" | "PAGO_EN_VERIFICACION" | "APROBADA" | "RECHAZADA" | "EXPIRADA" | "CANCELADA" | "REQUIERE_REVISION";

interface OrderDetail {
  id: string;
  publicName: string;
  quantity: number;
  totalValue: number;
  currency: "USDT_BEP20" | "USDC_BEP20";
  status: OrderStatus;
  expiresAt: string;
  numbers: { number: number }[];
}

interface PaymentStatus {
  orderStatus: OrderStatus;
  paymentTxHash: string | null;
  paymentAmountReceived: number | null;
  staffReviewNote: string | null;
}

interface SubmitPaymentResult {
  orderStatus: OrderStatus;
  outcome: "aprobado" | "rechazado" | "requiere-revision" | "pendiente";
  reason?: string;
}

const HASH_SUBMISSION_STATUSES: OrderStatus[] = ["RESERVADA", "RECHAZADA", "REQUIERE_REVISION"];

export function OrderConfirmationScreen() {
  const { accessToken } = useParams<{ accessToken: string }>();
  const queryClient = useQueryClient();

  const orderQuery = useQuery({
    queryKey: ["orders", accessToken],
    queryFn: () => apiFetch<OrderDetail>(`/orders/${accessToken}`),
    refetchInterval: 15_000,
  });
  const paymentStatusQuery = useQuery({
    queryKey: ["orders", accessToken, "payment"],
    queryFn: () => apiFetch<PaymentStatus>(`/orders/${accessToken}/payment`),
    enabled: Boolean(orderQuery.data),
    refetchInterval: 15_000,
  });

  const [txHash, setTxHash] = useState("");
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);

  useEffect(() => {
    if (!orderQuery.data || orderQuery.data.status !== "RESERVADA") {
      setRemainingSeconds(null);
      return;
    }
    const expiresAt = new Date(orderQuery.data.expiresAt).getTime();
    const tick = () => setRemainingSeconds(Math.max(0, Math.floor((expiresAt - Date.now()) / 1000)));
    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [orderQuery.data]);

  const submitPaymentMutation = useMutation({
    mutationFn: () =>
      apiFetch<SubmitPaymentResult>(`/orders/${accessToken}/payment`, {
        method: "POST",
        body: JSON.stringify({ txHash }),
      }),
    onSuccess: () => {
      setTxHash("");
      queryClient.invalidateQueries({ queryKey: ["orders", accessToken] });
    },
    onError: (error) => setSubmitError(error instanceof Error ? error.message : copy.payments.submitError),
  });

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setSubmitError(null);
    submitPaymentMutation.mutate();
  }

  if (orderQuery.isError) {
    return (
      <PublicShell>
        <p className="text-text-secondary">{copy.orders.orderNotFound}</p>
      </PublicShell>
    );
  }

  if (!orderQuery.data) {
    return (
      <PublicShell>
        <p className="text-text-secondary">{copy.common.loading}</p>
      </PublicShell>
    );
  }

  const order = orderQuery.data;
  const paymentStatus = paymentStatusQuery.data;
  const showHashForm = HASH_SUBMISSION_STATUSES.includes(order.status);
  const isExcess =
    order.status === "APROBADA" && paymentStatus?.paymentAmountReceived != null && paymentStatus.paymentAmountReceived > order.totalValue;

  return (
    <PublicShell>
      <h1 className="mb-2 text-xl font-bold text-text-primary">
        {copy.orders.statusLabel}: {copy.orders.statusNames[order.status]}
      </h1>

      {remainingSeconds !== null && (
        <p className="mb-4 text-text-secondary">
          {copy.orders.expiresInLabel(Math.floor(remainingSeconds / 60), remainingSeconds % 60)}
        </p>
      )}

      <p className="mb-2 text-text-primary">
        {copy.orders.quantityLabel}: {order.quantity} — {copy.orders.totalLabel}: {order.totalValue.toFixed(2)} {order.currency}
      </p>

      <p className="mb-4 text-text-secondary">{order.numbers.map((n) => n.number).join(", ")}</p>

      {isExcess && <p className="mb-4 rounded bg-surface-secondary p-3 text-sm text-warning">{copy.payments.excessNotice}</p>}

      {order.status === "REQUIERE_REVISION" && (
        <p className="mb-4 rounded bg-surface-secondary p-3 text-sm text-warning">
          {paymentStatus?.staffReviewNote ?? copy.payments.requiresReviewMessage}
        </p>
      )}

      {order.status === "RECHAZADA" && (
        <p className="mb-4 rounded bg-surface-secondary p-3 text-sm text-warning">
          {paymentStatus?.staffReviewNote ?? copy.payments.rejectedGenericMessage}
        </p>
      )}

      {showHashForm && (
        <form onSubmit={handleSubmit} className="max-w-lg space-y-4">
          <div>
            <label className="mb-1 block text-sm text-text-secondary" htmlFor="txHash">
              {copy.payments.txHashLabel}
            </label>
            <input
              id="txHash"
              value={txHash}
              onChange={(e) => setTxHash(e.target.value)}
              className="w-full rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
              required
            />
          </div>
          {submitError && <p className="text-sm text-warning">{submitError}</p>}
          <button
            type="submit"
            disabled={submitPaymentMutation.isPending}
            className="w-full rounded bg-brand-gradient py-2 font-semibold text-white"
          >
            {submitPaymentMutation.isPending ? copy.payments.submitting : copy.payments.submitButton}
          </button>
        </form>
      )}
    </PublicShell>
  );
}
```

- [ ] **Step 13: Ejecutar y confirmar que pasa**

Run: `cd apps/web && npx vitest run src/features/public/OrderConfirmationScreen.test.tsx`
Expected: PASS (8 tests).

- [ ] **Step 14: Commit**

```bash
git add apps/api/src/modules/payments apps/web/src/shared/copy.ts apps/web/src/features/public
git commit -m "feat: add payment hash submission and status display to OrderConfirmationScreen"
```

---

### Task 13: `EventFormScreen` — campo de wallet receptora con flujo de step-up

**Decisión de secuencia (aclara la Tarea 3):** hoy, al crear un evento, `saveMutation.onSuccess` navega de inmediato a `/campaigns/:campaignId` — no se queda en la pantalla. Para no alterar ese comportamiento ya probado de Módulo 2, la wallet se configura **solo en modo edición** (`isEditing === true`): en el formulario de creación, el campo aparece deshabilitado con una nota ("guarda el evento primero, luego edítalo para configurar la wallet"). Es el flujo admin normal: crear el evento en `BORRADOR`, luego editarlo para asignar la wallet antes de poder activarlo (Tarea 3 ya bloquea `ACTIVA` sin wallet).

**Files:**
- Modify: `apps/web/src/shared/copy.ts`
- Modify: `apps/web/src/features/campaigns/EventFormScreen.tsx`
- Modify: `apps/web/src/features/campaigns/EventFormScreen.test.tsx`

**Interfaces:**
- Consumes: `POST /auth/step-up/verify` (Módulo 1, ya existente), `PATCH /campaigns/:campaignId/events/:eventId/receiving-wallet` (Tarea 11).
- Produces: campo de wallet operativo en `EventFormScreen`, sin cambios en el flujo de guardado del resto de los campos.

- [ ] **Step 1: Agregar textos nuevos a `copy.ts`**

En la sección `events` de `apps/web/src/shared/copy.ts`, agregar:

```ts
    receivingWalletLabel: "Wallet receptora",
    receivingWalletDisabledNote: "Guarda el evento primero, luego edítalo para configurar la wallet.",
    saveWalletButton: "Guardar wallet",
    savingWallet: "Guardando…",
    walletSaved: "Wallet actualizada correctamente.",
    stepUpTitle: "Confirma tu identidad para cambiar la wallet",
    stepUpCodeLabel: "Código de autenticación",
    stepUpInvalidCode: "Código inválido.",
    stepUpCancel: "Cancelar",
    stepUpConfirm: "Confirmar",
```

- [ ] **Step 2: Escribir los tests que fallan**

Agregar en `apps/web/src/features/campaigns/EventFormScreen.test.tsx` (junto a los tests existentes, sin modificarlos):

```tsx
  it("el campo de wallet aparece deshabilitado en modo creación, con la nota explicativa", async () => {
    renderScreen();
    await waitFor(() => expect(screen.getByLabelText(/wallet receptora/i)).toBeDisabled());
    expect(screen.getByText(/guarda el evento primero/i)).toBeInTheDocument();
  });

  it("en modo edición, permite guardar la wallet vía el flujo de step-up", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string, options?: RequestInit) => {
      if (path === "/campaigns/c1/events/e1" && !options) {
        return Promise.resolve({
          id: "e1", campaignId: "c1", name: "Evento 1", prizeDescription: "100 USDT",
          eventDate: "2026-12-01T20:00:00.000Z", selectionMethod: "BLOCKCHAIN", digitCount: 3,
          numberPrice: 2, salesCutoffMinutes: 120, maxBuyersPerNumber: 5, receivingWalletAddress: null,
        });
      }
      if (path === "/auth/step-up/verify") {
        return Promise.resolve({ stepUpToken: "step-up-token-123" });
      }
      if (path === "/campaigns/c1/events/e1/receiving-wallet") {
        return Promise.resolve({ receivingWalletAddress: "0x55d398326f99059fF775485246999027B3197955" });
      }
      throw new Error(`ruta no mockeada: ${path}`);
    });
    renderScreen("/campaigns/c1/events/e1/edit");
    const user = userEvent.setup();

    await waitFor(() => expect(screen.getByLabelText(/wallet receptora/i)).toBeEnabled());
    await user.type(screen.getByLabelText(/wallet receptora/i), "0x55d398326f99059fF775485246999027B3197955");
    await user.click(screen.getByRole("button", { name: /guardar wallet/i }));

    await waitFor(() => expect(screen.getByLabelText(/código de autenticación/i)).toBeInTheDocument());
    await user.type(screen.getByLabelText(/código de autenticación/i), "123456");
    await user.click(screen.getByRole("button", { name: /confirmar/i }));

    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith(
        "/campaigns/c1/events/e1/receiving-wallet",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ stepUpToken: "step-up-token-123", receivingWalletAddress: "0x55d398326f99059fF775485246999027B3197955" }),
        }),
      ),
    );
    await waitFor(() => expect(screen.queryByLabelText(/código de autenticación/i)).not.toBeInTheDocument());
  });
```

(Ajustar `renderScreen` para que acepte un `initialPath` opcional, igual que ya hacen otras pantallas del repositorio — si `renderScreen` en este archivo no lo soporta todavía, agregar el parámetro sin cambiar el comportamiento por defecto de los tests existentes.)

- [ ] **Step 3: Ejecutar y confirmar que falla**

Run: `cd apps/web && npx vitest run src/features/campaigns/EventFormScreen.test.tsx`
Expected: FAIL — el campo de wallet y el flujo de step-up todavía no existen.

- [ ] **Step 4: Implementar el campo y el flujo de step-up en `EventFormScreen.tsx`**

Agregar el tipo `Event` con `receivingWalletAddress: string | null`, nuevo estado, y la sección de wallet dentro del JSX existente, sin modificar el resto del formulario ni su `saveMutation`:

```tsx
// agregar al import existente de useState/useEffect: sin cambios de import necesarios (ya están)
// agregar al tipo Event:
  receivingWalletAddress: string | null;

// agregar junto a los demás useState del componente:
  const [walletInput, setWalletInput] = useState("");
  const [walletSaved, setWalletSaved] = useState<string | null>(null);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [showStepUpModal, setShowStepUpModal] = useState(false);
  const [stepUpCode, setStepUpCode] = useState("");
  const [stepUpError, setStepUpError] = useState<string | null>(null);

// dentro del useEffect que popula el formulario al cargar eventQuery.data, agregar:
      setWalletSaved(event.receivingWalletAddress);
      setWalletInput(event.receivingWalletAddress ?? "");

// nueva mutation, junto a saveMutation:
  const saveWalletMutation = useMutation({
    mutationFn: async () => {
      const { stepUpToken } = await apiFetch<{ stepUpToken: string }>("/auth/step-up/verify", {
        method: "POST",
        body: JSON.stringify({ code: stepUpCode }),
      });
      return apiFetch<{ receivingWalletAddress: string }>(
        `/campaigns/${campaignId}/events/${eventId}/receiving-wallet`,
        { method: "PATCH", body: JSON.stringify({ stepUpToken, receivingWalletAddress: walletInput }) },
      );
    },
    onSuccess: (data) => {
      setWalletSaved(data.receivingWalletAddress);
      setShowStepUpModal(false);
      setStepUpCode("");
      setStepUpError(null);
    },
    onError: () => setStepUpError(copy.events.stepUpInvalidCode),
  });

  function handleOpenStepUp(event: FormEvent) {
    event.preventDefault();
    setWalletError(null);
    if (!walletInput.trim()) {
      setWalletError(copy.events.receivingWalletLabel);
      return;
    }
    setShowStepUpModal(true);
  }

  function handleStepUpSubmit(event: FormEvent) {
    event.preventDefault();
    setStepUpError(null);
    saveWalletMutation.mutate();
  }
```

Agregar el bloque de wallet en el JSX, después del bloque de `salesCutoffMinutes` y antes de `maxBuyersPerNumber` (fuera del `<form onSubmit={handleSubmit}>` principal — es un formulario propio, con su propio submit):

```tsx
        <div>
          <form onSubmit={handleOpenStepUp} className="space-y-2">
            <label className="mb-1 block text-sm text-text-secondary" htmlFor="receivingWalletAddress">
              {copy.events.receivingWalletLabel}
            </label>
            <input
              id="receivingWalletAddress"
              value={walletInput}
              onChange={(e) => setWalletInput(e.target.value)}
              disabled={!isEditing}
              className="w-full rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary disabled:opacity-50"
            />
            {!isEditing && <p className="text-xs text-text-secondary">{copy.events.receivingWalletDisabledNote}</p>}
            {walletError && <p className="text-xs text-warning">{walletError}</p>}
            {walletSaved && <p className="text-xs text-text-secondary">{copy.events.walletSaved}</p>}
            {isEditing && (
              <button type="submit" className="rounded border border-white/10 px-4 py-2 text-sm text-text-primary">
                {copy.events.saveWalletButton}
              </button>
            )}
          </form>
        </div>
```

Agregar el modal de step-up justo antes del `</AppShell>` de cierre:

```tsx
      {showStepUpModal && (
        <div className="fixed inset-0 flex items-center justify-center bg-black/50 px-4">
          <form onSubmit={handleStepUpSubmit} className="w-full max-w-sm rounded-card bg-surface-secondary p-8">
            <h2 className="mb-6 text-xl font-bold text-text-primary">{copy.events.stepUpTitle}</h2>
            <label className="mb-1 block text-sm text-text-secondary" htmlFor="stepUpCode">
              {copy.events.stepUpCodeLabel}
            </label>
            <input
              id="stepUpCode"
              value={stepUpCode}
              onChange={(e) => setStepUpCode(e.target.value)}
              className="mb-4 w-full rounded border border-white/10 bg-surface px-3 py-2 text-text-primary"
              required
            />
            {stepUpError && <p className="mb-4 text-sm text-warning">{stepUpError}</p>}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowStepUpModal(false)}
                className="w-full rounded border border-white/10 py-2 text-text-primary"
              >
                {copy.events.stepUpCancel}
              </button>
              <button
                type="submit"
                disabled={saveWalletMutation.isPending}
                className="w-full rounded bg-brand-gradient py-2 font-semibold text-white"
              >
                {saveWalletMutation.isPending ? copy.events.savingWallet : copy.events.stepUpConfirm}
              </button>
            </div>
          </form>
        </div>
      )}
```

- [ ] **Step 5: Ejecutar y confirmar que pasa, incluidos los tests existentes**

Run: `npx vitest run src/features/campaigns/EventFormScreen.test.tsx`
Expected: PASS — **todos** los tests del archivo (los 2 ya existentes de Módulo 2/3 más los 2 nuevos), sin regresión.

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/shared/copy.ts apps/web/src/features/campaigns
git commit -m "feat: add receiving wallet field with step-up flow to EventFormScreen"
```

---

### Task 14: `PaymentsReviewScreen` — cola de revisión y override manual

**Revisión simple (CLAUDE.md §2.1):** esta pantalla es un listado + dos acciones que delegan en `payments.controller.ts` (ya con rigor máximo aplicado en Tarea 11) — no tiene lógica de validación propia, así que lleva una sola ronda de revisión, ejecutando el sistema real.

**Files:**
- Modify: `apps/web/src/shared/copy.ts`
- Modify: `apps/web/src/app/AppRouter.tsx`
- Create: `apps/web/src/features/campaigns/PaymentsReviewScreen.tsx`
- Create: `apps/web/src/features/campaigns/PaymentsReviewScreen.test.tsx`

**Interfaces:**
- Consumes: `GET /payments/review-queue`, `PATCH /orders/:id/payment-review` (Tarea 11), `RequireRole` (Módulo 3, ya acepta `Role[]`).
- Produces: pantalla `/pagos/revision`, sin consumidores posteriores en este módulo.

- [ ] **Step 1: Agregar textos nuevos a `copy.ts`**

Agregar una sección nueva `payments` en `copy.ts` (además de los textos ya agregados en la Tarea 12, en el mismo objeto):

```ts
    reviewTitle: "Revisión de pagos",
    requiresReviewSection: "Requieren revisión",
    recentlyRejectedSection: "Rechazadas recientes (30 días)",
    stalePendingSection: "En verificación, atascadas (+10 min)",
    approveButton: "Aprobar",
    rejectButton: "Rechazar",
    reviewNotePlaceholder: "Nota (obligatoria para rechazar)",
    reviewNoteRequired: "Se requiere una nota para rechazar manualmente.",
    noPendingReviews: "No hay pagos en esta categoría.",
```

- [ ] **Step 2: Escribir el test que falla**

```tsx
// apps/web/src/features/campaigns/PaymentsReviewScreen.test.tsx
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
import { AuthContext } from "../auth/hooks/AuthContext";
import { PaymentsReviewScreen } from "./PaymentsReviewScreen";

function renderScreen() {
  const queryClient = new QueryClient();
  const value = {
    status: "AUTHENTICATED" as const, pendingAuthToken: null, role: "OPERATOR" as const,
    setPendingAuth: vi.fn(), setAuthenticated: vi.fn(), clearSession: vi.fn(),
  };
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <AuthContext.Provider value={value}>
          <PaymentsReviewScreen />
        </AuthContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const queue = {
  requiresReview: [{
    orderId: "order-1", accessToken: "token-1", publicName: "Ana", eventId: "event-1",
    totalValue: 10, currency: "USDT_BEP20", status: "REQUIERE_REVISION",
    paymentTxHash: "0xhash", paymentTokenContract: null, paymentAmountReceived: 8,
    paymentSubmittedAt: new Date().toISOString(), staffReviewNote: null,
  }],
  recentlyRejected: [],
  stalePendingVerification: [],
};

describe("PaymentsReviewScreen", () => {
  it("lista las órdenes que requieren revisión", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(queue);
    renderScreen();
    await waitFor(() => expect(screen.getByText(/Ana/)).toBeInTheDocument());
    expect(screen.getByText(/0xhash/)).toBeInTheDocument();
  });

  it("aprobar llama a PATCH .../payment-review con decision APROBADA", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(queue);
    renderScreen();
    const user = userEvent.setup();
    await waitFor(() => expect(screen.getByText(/Ana/)).toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: /aprobar/i }));

    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith(
        "/orders/order-1/payment-review",
        expect.objectContaining({ method: "PATCH", body: JSON.stringify({ decision: "APROBADA", note: null }) }),
      ),
    );
  });

  it("rechazar sin nota no llama a la API — exige nota primero", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(queue);
    const originalAlert = window.alert;
    window.alert = vi.fn();
    renderScreen();
    const user = userEvent.setup();
    await waitFor(() => expect(screen.getByText(/Ana/)).toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: /rechazar/i }));

    expect(window.alert).toHaveBeenCalled();
    expect(apiFetch).toHaveBeenCalledTimes(1); // solo el GET inicial, ningún PATCH
    window.alert = originalAlert;
  });

  it("rechazar con nota llama a PATCH .../payment-review con decision RECHAZADA y la nota", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(queue);
    renderScreen();
    const user = userEvent.setup();
    await waitFor(() => expect(screen.getByText(/Ana/)).toBeInTheDocument());

    await user.type(screen.getByPlaceholderText(/nota/i), "hash ilegible");
    await user.click(screen.getByRole("button", { name: /rechazar/i }));

    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith(
        "/orders/order-1/payment-review",
        expect.objectContaining({ method: "PATCH", body: JSON.stringify({ decision: "RECHAZADA", note: "hash ilegible" }) }),
      ),
    );
  });
});
```

- [ ] **Step 3: Ejecutar y confirmar que falla**

Run: `cd apps/web && npx vitest run src/features/campaigns/PaymentsReviewScreen.test.tsx`
Expected: FAIL — `Cannot find module './PaymentsReviewScreen'`.

- [ ] **Step 4: Implementar `PaymentsReviewScreen.tsx`**

```tsx
// apps/web/src/features/campaigns/PaymentsReviewScreen.tsx
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "../../shared/api/http-client";
import { copy } from "../../shared/copy";
import { AppShell } from "../../shared/components/AppShell";

interface PaymentReviewRow {
  orderId: string;
  accessToken: string;
  publicName: string;
  eventId: string;
  totalValue: number;
  currency: "USDT_BEP20" | "USDC_BEP20";
  status: keyof typeof copy.orders.statusNames;
  paymentTxHash: string | null;
  paymentTokenContract: string | null;
  paymentAmountReceived: number | null;
  paymentSubmittedAt: string | null;
  staffReviewNote: string | null;
}

interface PaymentReviewQueue {
  requiresReview: PaymentReviewRow[];
  recentlyRejected: PaymentReviewRow[];
  stalePendingVerification: PaymentReviewRow[];
}

export function PaymentsReviewScreen() {
  const queryClient = useQueryClient();
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});

  const queueQuery = useQuery({
    queryKey: ["payments", "review-queue"],
    queryFn: () => apiFetch<PaymentReviewQueue>("/payments/review-queue"),
  });

  const reviewMutation = useMutation({
    mutationFn: ({ orderId, decision, note }: { orderId: string; decision: "APROBADA" | "RECHAZADA"; note: string | null }) =>
      apiFetch(`/orders/${orderId}/payment-review`, { method: "PATCH", body: JSON.stringify({ decision, note }) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["payments", "review-queue"] }),
  });

  function handleApprove(orderId: string) {
    reviewMutation.mutate({ orderId, decision: "APROBADA", note: noteDrafts[orderId]?.trim() || null });
  }

  function handleReject(orderId: string) {
    const note = noteDrafts[orderId]?.trim();
    if (!note) {
      window.alert(copy.payments.reviewNoteRequired);
      return;
    }
    reviewMutation.mutate({ orderId, decision: "RECHAZADA", note });
  }

  function renderSection(title: string, rows: PaymentReviewRow[] | undefined) {
    return (
      <section className="mb-6">
        <h2 className="mb-2 text-sm font-semibold text-text-secondary">{title}</h2>
        {rows && rows.length === 0 && <p className="text-sm text-text-secondary">{copy.payments.noPendingReviews}</p>}
        <ul className="space-y-2">
          {rows?.map((row) => (
            <li key={row.orderId} className="rounded bg-surface-secondary p-3">
              <p className="text-text-primary">
                {row.publicName} — {row.totalValue.toFixed(2)} {row.currency} — {copy.orders.statusNames[row.status]}
              </p>
              <p className="text-xs text-text-secondary">
                hash: {row.paymentTxHash ?? "—"} · recibido: {row.paymentAmountReceived ?? "—"}
              </p>
              <textarea
                value={noteDrafts[row.orderId] ?? ""}
                onChange={(e) => setNoteDrafts((current) => ({ ...current, [row.orderId]: e.target.value }))}
                placeholder={copy.payments.reviewNotePlaceholder}
                className="mt-2 w-full rounded border border-white/10 bg-surface px-3 py-2 text-sm text-text-primary"
              />
              <div className="mt-2 flex gap-2">
                <button
                  onClick={() => handleApprove(row.orderId)}
                  className="rounded bg-brand-gradient px-3 py-1 text-sm text-white"
                >
                  {copy.payments.approveButton}
                </button>
                <button
                  onClick={() => handleReject(row.orderId)}
                  className="rounded border border-white/10 px-3 py-1 text-sm text-danger"
                >
                  {copy.payments.rejectButton}
                </button>
              </div>
            </li>
          ))}
        </ul>
      </section>
    );
  }

  return (
    <AppShell>
      <h1 className="mb-6 text-xl font-bold text-text-primary">{copy.payments.reviewTitle}</h1>
      {renderSection(copy.payments.requiresReviewSection, queueQuery.data?.requiresReview)}
      {renderSection(copy.payments.recentlyRejectedSection, queueQuery.data?.recentlyRejected)}
      {renderSection(copy.payments.stalePendingSection, queueQuery.data?.stalePendingVerification)}
    </AppShell>
  );
}
```

- [ ] **Step 5: Ejecutar y confirmar que pasa**

Run: `npx vitest run src/features/campaigns/PaymentsReviewScreen.test.tsx`
Expected: PASS (4 tests).

- [ ] **Step 6: Registrar la ruta en `AppRouter.tsx`**

Agregar el import y la ruta nueva, siguiendo exactamente el patrón ya usado para `/campaigns/:campaignId/events/:eventId/orders` (`RequireRole` con array de roles):

```tsx
import { PaymentsReviewScreen } from "../features/campaigns/PaymentsReviewScreen";
```

```tsx
        <Route
          path="/pagos/revision"
          element={
            <RequireRole role={["SUPER_ADMIN", "OPERATOR"]}>
              <PaymentsReviewScreen />
            </RequireRole>
          }
        />
```

(Agregar antes de la ruta comodín `<Route path="*" element={<Navigate to="/" replace />} />`, que debe seguir siendo la última.)

- [ ] **Step 7: Confirmar que el resto de la suite frontend sigue en verde**

Run: `npx vitest run && npx tsc --noEmit`
Expected: PASS en todo, sin errores de tipo.

- [ ] **Step 8: Commit**

```bash
git add apps/web/src/shared/copy.ts apps/web/src/app/AppRouter.tsx apps/web/src/features/campaigns
git commit -m "feat: add PaymentsReviewScreen for manual payment review queue"
```

**Corrección aplicada durante la ejecución:** el código de test del Step 2 (arriba) no incluye `vi.clearAllMocks()` en un `beforeEach`, a diferencia de `EventFormScreen.test.tsx` (Tarea 13). Como `apiFetch` es un mock compartido a nivel de módulo (`vi.mock` una sola vez por archivo), las llamadas se acumulan entre tests en el mismo `describe` — el 3er test ("rechazar sin nota...") esperaba `toHaveBeenCalledTimes(1)` pero veía 5 llamadas acumuladas de los tests anteriores, sin relación con ningún bug del componente. El archivo real agrega `beforeEach(() => { vi.clearAllMocks(); })`, mismo patrón ya establecido.

---

### Task 15: Playwright e2e — flujo de step-up real, y envío de hash con red interceptada

**Decisión de diseño (CLAUDE.md §3, interna/reversible):** a diferencia de Turnstile (Módulo 3), que tiene *site keys* de prueba documentadas por Cloudflare que siempre aprueban vía una llamada real pero determinista, **Ankr/Chainstack no ofrecen un equivalente** — no hay una wallet/hash de prueba "que siempre da tal resultado" en una red RPC real. Y las variables `BSC_RPC_ANKR_URL`/`BSC_RPC_CHAINSTACK_URL` están vacías por defecto hasta el checkpoint (Tarea 6), así que un e2e que dependa de RPC real fallaría en cualquier entorno sin esas variables configuradas — violaría la restricción global de este plan ("ningún test automatizado depende de red real"). Por eso:
- El flujo de **step-up + wallet** (Tarea 13) SÍ se prueba de punta a punta contra el backend real — no toca BSC en absoluto, solo 2FA y Postgres, ya determinista.
- El flujo de **envío de hash** (Tarea 12) se prueba interceptando la respuesta de red del navegador con `page.route()` (técnica estándar de Playwright, documentada, no un mock a nivel de código de producción) — verifica que el formulario del navegador realmente dispara la request y renderiza el resultado, sin depender de qué proveedor RPC esté configurado. La validación real contra RPC real queda para el checkpoint manual (Tarea 16).

**Files:**
- Create: `apps/api/prisma/seed-payment-fixture.ts`
- Modify: `apps/web/tests/e2e/support/auth.ts` (hacer que `completeFirstLogin` devuelva el secreto TOTP)
- Modify: `apps/web/tests/e2e/auth-flow.spec.ts` (adaptar a la nueva firma sin cambiar su comportamiento)
- Create: `apps/web/tests/e2e/payments.spec.ts`

**Interfaces:**
- Consumes: `completeFirstLogin`/`seedSuperAdmin` (`tests/e2e/support/auth.ts`, Módulo 1), endpoints de Tareas 11-14.
- Produces: sin consumidores posteriores — es la última pieza automatizada antes del checkpoint manual (Tarea 16).

- [ ] **Step 1: Crear el script de fixtures**

```ts
// apps/api/prisma/seed-payment-fixture.ts
import { PrismaClient } from "@prisma/client";

async function main() {
  const prisma = new PrismaClient();
  try {
    const campaign = await prisma.campaign.create({
      data: { name: `Campaña e2e pagos ${Date.now()}`, description: "desc", currency: "USDT_BEP20", rules: "reglas", status: "ACTIVA" },
    });
    const walletEvent = await prisma.event.create({
      data: {
        campaignId: campaign.id, name: "Evento e2e wallet", prizeDescription: "10 USDT",
        eventDate: new Date("2026-12-01T20:00:00Z"), selectionMethod: "BLOCKCHAIN",
        digitCount: 2, maxBuyersPerNumber: 5, numberPrice: 2, status: "BORRADOR",
      },
    });
    const paymentEvent = await prisma.event.create({
      data: {
        campaignId: campaign.id, name: "Evento e2e pago", prizeDescription: "10 USDT",
        eventDate: new Date("2026-12-01T20:00:00Z"), selectionMethod: "BLOCKCHAIN",
        digitCount: 2, maxBuyersPerNumber: 5, numberPrice: 2,
        receivingWalletAddress: "0x1234567890123456789012345678901234567890", status: "ACTIVA",
      },
    });
    const order = await prisma.order.create({
      data: {
        eventId: paymentEvent.id, publicName: "Participante E2E", whatsapp: "+50688887777",
        quantity: 1, unitPrice: 2, totalValue: 2, currency: "USDT_BEP20",
        status: "RESERVADA", expiresAt: new Date(Date.now() + 15 * 60_000),
      },
    });
    console.log(
      `fixture creado: campaignId=${campaign.id} walletEventId=${walletEvent.id} orderAccessToken=${order.accessToken}`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main();
```

- [ ] **Step 2: Hacer que `completeFirstLogin` devuelva el secreto TOTP**

En `apps/web/tests/e2e/support/auth.ts`, cambiar la firma y el final de la función:

```ts
export async function completeFirstLogin(page: Page, email: string, temporaryPassword: string): Promise<string> {
```

... (sin cambios en el cuerpo hasta el final) ...

```ts
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("link", { name: "VERIXC" })).toBeVisible();
  return secret;
}
```

En `apps/web/tests/e2e/auth-flow.spec.ts`, este archivo no usa `completeFirstLogin` (repite el flujo inline) — no requiere cambios. Confirmar igualmente que sigue pasando (Step 6).

- [ ] **Step 3: Escribir el test que falla**

```ts
// apps/web/tests/e2e/payments.spec.ts
import { execSync } from "child_process";
import path from "path";
import { fileURLToPath } from "url";
import { expect, test } from "@playwright/test";
import { authenticator } from "otplib";
import { completeFirstLogin, seedSuperAdmin } from "./support/auth";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../../../..");

function seedPaymentFixture(): { campaignId: string; walletEventId: string; orderAccessToken: string } {
  const output = execSync("pnpm --filter api exec ts-node prisma/seed-payment-fixture.ts", {
    cwd: REPO_ROOT,
    encoding: "utf-8",
  });
  const match = output.match(/campaignId=(\S+) walletEventId=(\S+) orderAccessToken=(\S+)/);
  if (!match) throw new Error("no se pudo extraer los ids del fixture de pagos");
  return { campaignId: match[1], walletEventId: match[2], orderAccessToken: match[3] };
}

test("wallet receptora: el flujo de step-up real permite configurarla en modo edición", async ({ page }) => {
  const email = `e2e-wallet-${Date.now()}@verixc.local`;
  const temporaryPassword = seedSuperAdmin(email);
  const totpSecret = await completeFirstLogin(page, email, temporaryPassword);

  const { campaignId, walletEventId } = seedPaymentFixture();
  await page.goto(`/campaigns/${campaignId}/events/${walletEventId}/edit`);

  await expect(page.getByLabel(/wallet receptora/i)).toBeEnabled();
  await page.getByLabel(/wallet receptora/i).fill("0x55d398326f99059fF775485246999027B3197955");
  await page.getByRole("button", { name: /guardar wallet/i }).click();

  await expect(page.getByLabel(/código de autenticación/i)).toBeVisible();
  const code = authenticator.generate(totpSecret);
  await page.getByLabel(/código de autenticación/i).fill(code);
  await page.getByRole("button", { name: /confirmar/i }).click();

  await expect(page.getByText(/wallet actualizada correctamente/i)).toBeVisible();
  await expect(page.getByLabel(/código de autenticación/i)).not.toBeVisible();
});

test("envío de hash: el formulario dispara la request real y muestra el resultado (red interceptada)", async ({ page }) => {
  const { orderAccessToken } = seedPaymentFixture();

  await page.route("**/orders/*/payment", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    await route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ orderStatus: "APROBADA", outcome: "aprobado" }) });
  });

  await page.goto(`/ordenes/${orderAccessToken}`);
  await expect(page.getByLabel(/hash de la transacción/i)).toBeVisible();

  await page.getByLabel(/hash de la transacción/i).fill("0x" + "a".repeat(64));
  await page.getByRole("button", { name: /enviar comprobante/i }).click();

  await expect(page.getByText(/Aprobada/)).toBeVisible();
  await expect(page.getByLabel(/hash de la transacción/i)).not.toBeVisible();
});
```

- [ ] **Step 4: Ejecutar y confirmar que falla**

Prerrequisito: stack de desarrollo completo arriba (Postgres + API + frontend), igual que en los e2e de Módulo 3.

Run: `cd apps/web && set -a && source ../../.env && set +a && npx playwright test tests/e2e/payments.spec.ts`
Expected: FAIL — el campo de wallet/formulario de hash todavía no coinciden con el estado real del backend (o pasan parcialmente si las Tareas 1-14 ya están aplicadas; en ese caso confirmar leyendo el mensaje exacto de fallo antes de continuar, igual que en la Tarea 11).

- [ ] **Step 5: Ejecutar y confirmar que pasa**

Run: `npx playwright test tests/e2e/payments.spec.ts`
Expected: PASS (2 tests).

- [ ] **Step 6: Correr toda la suite de Playwright para confirmar regresión limpia**

Run: `npx playwright test`
Expected: PASS en los 6 archivos de spec (Módulos 1-4: `auth-flow`, `campaigns-events`, `public-order-flow`, `payments`), sin que los cambios de `auth.ts` hayan roto nada.

- [ ] **Step 7: Commit**

```bash
git add apps/api/prisma/seed-payment-fixture.ts apps/web/tests/e2e
git commit -m "test: add Playwright coverage for wallet step-up flow and payment hash submission"
```

**Corrección aplicada durante la ejecución:** el código del Step 3 (arriba) es la primera pasada, no la fuente de verdad. Ejecutar el sistema real (nunca solo el navegador simulado de Vitest) contra el stack completo reveló tres problemas reales, ninguno anticipado por el plan:

1. **`VITE_API_URL` se resuelve mal si se sigue el propio Step 4 al pie de la letra.** El `.env` raíz define `VITE_API_URL=/api` (valor de producción, Docker/Nginx); `apps/web/.env` define correctamente `http://localhost:3000`. Sourcear `../../.env` antes de `npx playwright test` (como indica literalmente el Step 4) filtra el valor de producción al servidor Vite que Playwright levanta, y **todas** las llamadas de `apiFetch` del navegador quedan mal resueltas — sin error explícito, solo respuestas inesperadas. Documentado como patrón permanente en CLAUDE.md §2.3: `unset VITE_API_URL` después de sourcear, antes de `npx playwright test`.
2. **Hallazgo de seguridad pre-existente (Módulo 1), no corregido — escalado al usuario:** el test de wallet del Step 3 hace `page.goto()` directo a una ruta autenticada justo después de `completeFirstLogin`. Esto reveló que la cookie `refreshToken` se emite con `secure: true` (correcto para producción, servida con SSL) — sobre HTTP local el navegador la descarta silenciosamente, así que **cualquier recarga completa de página pierde la sesión** (Gate rebota a `/login`). Ninguna prueba e2e anterior lo había detectado porque todas navegan exclusivamente por clics in-app (sin recarga). Fix aplicado en el test (no en el código de producción, por CLAUDE.md §3 — es una decisión de seguridad): navegar por clics en vez de `page.goto()` directo, igual que el resto de la suite. La causa raíz (si conviene que `secure` dependa de `NODE_ENV` para permitir persistencia de sesión en dev local) queda pendiente de decisión del usuario.
3. **El mock de envío de hash estaba incompleto.** `OrderConfirmationScreen`'s `onSuccess` invalida y refresca `GET /orders/:accessToken` (sin sufijo `/payment`) para decidir qué estado mostrar — el `page.route()` original del Step 3 solo interceptaba `**/orders/*/payment`, dejando ese refetch pegarle al backend real (que nunca cambió, porque el POST se interceptó antes de llegar ahí). Fix real: se agregó un segundo interceptor para `**/orders/${orderAccessToken}` con un flag `approved` compartido, simulando del lado del navegador la persistencia síncrona que el backend real hace dentro del mismo request POST.

---

## Fase 7 — Checkpoint de validación manual (CLAUDE.md §9, CERRADO)

### Task 16: Validación manual contra BSC Testnet real

**No es una tarea de código.** Un test automatizado en verde (Tareas 1-15) **no es criterio suficiente** para cerrar este módulo — CLAUDE.md §9 lo exige explícitamente para pagos/blockchain, y esta regla está CERRADA (no modificable sin aprobación). Esta tarea es una checklist de validación manual que el usuario ejecuta en el navegador contra BSC Testnet real, con transacciones reales (aunque de prueba), usando la wallet de testnet ya fondeada confirmada en la sección 3 del spec.

**Prerrequisitos antes de empezar:**
1. Completar `BSC_RPC_ANKR_URL`/`BSC_RPC_CHAINSTACK_URL` en `.env` con endpoints reales de BSC Testnet (Ankr y Chainstack tienen tiers gratuitos para testnet).
2. Completar `BSC_USDT_CONTRACT_ADDRESS_TESTNET`/`BSC_USDC_CONTRACT_ADDRESS_TESTNET` en `.env` con el contrato del token de prueba que realmente tiene la wallet fondeada del usuario (Tarea 6 dejó esto explícitamente vacío — no hay un contrato oficial único en testnet).
3. Confirmar `BSC_NETWORK=testnet` en `.env`.
4. Levantar el stack completo (Postgres, API, frontend) — mismo procedimiento ya usado en el checkpoint de Módulo 3.
5. Crear, vía el panel admin real (no un script), una campaña `ACTIVA` con un evento `ACTIVA` en `USDT_BEP20` o `USDC_BEP20` (según qué token tenga fondeado la wallet de prueba), con la wallet receptora configurada al **address real de recepción** que el usuario controla en testnet (a través del flujo de step-up de la Tarea 13 — este mismo paso ya valida en vivo que el step-up + notificación funcionan con 2FA real).

**Casos a validar, uno por uno, con transacciones reales en BSC Testnet:**

- [ ] **Pago correcto (monto exacto):** el usuario envía desde su wallet de prueba el monto exacto esperado al address configurado, copia el hash real de la transacción, lo pega en `OrderConfirmationScreen`. Confirmar: la orden pasa a `APROBADA`, sin aviso de excedente.
- [ ] **Pago insuficiente:** una segunda orden, pago real por debajo del monto esperado. Confirmar: la orden pasa a `REQUIERE_REVISION`, con el mensaje de contactar soporte, y aparece en la cola de `PaymentsReviewScreen`.
- [ ] **Pago excedente:** una tercera orden, pago real por encima del monto esperado. Confirmar: la orden pasa a `APROBADA` automáticamente, con el aviso de posible devolución del excedente visible.
- [ ] **Hash duplicado:** reenviar el mismo hash ya usado en el primer caso, contra una orden distinta. Confirmar: rechazo automático inmediato (`RECHAZADA`, "comprobante ya usado"), sin necesidad de esperar ninguna confirmación de red (el chequeo de unicidad es local).
- [ ] **Wallet incorrecta:** un pago real correcto en monto y token, pero enviado a una dirección de testnet distinta a la configurada (ej. una wallet vacía cualquiera del usuario). Confirmar: rechazo automático (`RECHAZADA`, "no se envió a la wallet correcta"), no revisión manual.
- [ ] **Cambio de wallet con 2FA real:** ya validado como prerrequisito (paso 5) — confirmar explícitamente en este punto que (a) el código 2FA real fue exigido y no pudo omitirse, y (b) llegó el correo de notificación real al Super Admin (`RESEND_API_KEY` debe estar configurada con una clave real de Resend para esta validación específica, no vacía).

**Al completar todos los casos:** el usuario confirma explícitamente que los 6 resultados coincidieron con lo esperado antes de dar Módulo 4 por cerrado — mismo criterio de cierre ya usado en Módulo 3 (el usuario da el visto bueno explícito, no una corrida de tests). Ningún Step de código en esta tarea — es exclusivamente la checklist de aprobación manual.
