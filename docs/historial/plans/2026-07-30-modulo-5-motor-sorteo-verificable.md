# Módulo 5: Motor de sorteo verificable — Plan de Implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cuando llega `eventDate` de un evento `ACTIVA`, determinar automáticamente (BLOCKCHAIN) o registrar manualmente (LOTTERY) el número ganador de forma verificable, enlazarlo con las órdenes `APROBADA` que lo compraron (una o varias, por `maxBuyersPerNumber`), y dejar toda la evidencia persistida y auditada.

**Architecture:** Nuevo módulo NestJS `lottery` (Clean Architecture por capas, mismo patrón de Módulos 2-4), que depende de `campaigns` (lee/muta `Event`), `orders` (lee `Order`/`OrderNumber`), y `payments` (reutiliza `BscRpcClient`, ahora exportado). Extiende el motor RPC dual de Módulo 4 con una consulta de "último bloque finalizado" cross-checkeada. Concurrencia por "claim" optimista (UPDATE/CREATE atómico) en vez de lock de larga duración, porque el trabajo incluye llamadas RPC reales. Scheduler `@Cron(EVERY_MINUTE)` con aislamiento de errores por evento. Ver spec completa en `docs/superpowers/specs/2026-07-30-modulo-5-motor-sorteo-verificable-design.md`.

**Tech Stack:** NestJS 10, TypeScript 5 (strict), PostgreSQL 16 + Prisma 5, `ethers` v6 (ya usado, reutilizado sin cambios), Node `crypto` (SHA256, sin dependencia nueva), React 18 + Vite 5 + Tailwind 3, Jest + supertest (backend), Vitest + React Testing Library (frontend).

## Global Constraints

- Node.js 20 LTS, `pnpm` exclusivamente, TypeScript `strict: true` — mismos que Módulos 1-4.
- Sin comentarios de código salvo que expliquen un porqué no obvio (WHY, no WHAT).
- Conventional Commits (`feat:`, `test:`, `fix:`, `chore:`, `docs:`).
- Revisión proporcional al riesgo (CLAUDE.md §2.1): **rigor máximo** (revisión doble + verificación adversarial ejecutando el sistema real) en Tareas 1-12 — es prácticamente todo el módulo, dado que el cálculo del sorteo y el mecanismo de reintento/finalidad son el corazón de la integridad verificable del proyecto. **Revisión simple** (una sola ronda, ejecutando el sistema real) solo en Tarea 13 (frontend, extensión de una pantalla ya existente sin lógica de negocio propia).
- **Ningún test automatizado depende de red real hacia BSC/Ankr/Chainstack.** `BscProviderClient` se mockea a nivel de interfaz en todos los niveles (unit, integración, e2e) — mismo criterio ya establecido en Módulo 4. La verificación contra BSC Testnet real es exclusiva del checkpoint manual (Tarea 14, CLAUDE.md §9, junto a Módulos 3 y 4).
- Migraciones Prisma: patrón seguro sin TTY (CLAUDE.md §2.2) — editar `schema.prisma`, generar el SQL con `npx prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --shadow-database-url "$SHADOW_DATABASE_URL" --script` contra la base de datos dedicada `verixc_shadow` (**nunca** la base de datos real de desarrollo), escribir manualmente el archivo `migration.sql`, aplicar con `npx prisma migrate deploy`. `npx prisma migrate dev` está bloqueado en este entorno (requiere TTY interactivo).
- Cualquier repositorio que lea `EventDraw` (`blockNumber` es `BigInt`) usa un `select` explícito desde el primer momento, y convierte `BigInt → string` en el propio repositorio antes de devolver el objeto de dominio — el `BigInt` nunca cruza la frontera de infraestructura. Precedente directo: el bug de fuga de `BigInt` de Módulo 4 (`Order.paymentBlockNumber`) que rompió `JSON.stringify` en `GET /orders/:accessToken`, encontrado en el checkpoint manual y corregido después — aquí se evita desde el diseño, no se repara después.
- **Desviación documentada respecto al spec, sección 5** (decisión técnica interna, reversible — CLAUDE.md §3): el spec dice que `EventDraw` se crea "al activar un evento BLOCKCHAIN" extendiendo `ChangeEventStatusUseCase` (Módulo 2, en `campaigns`). Esto requeriría que `CampaignsModule` importe `LotteryModule` (para inyectar `EventDrawRepository`), y `LotteryModule` ya necesita importar `CampaignsModule` (para leer `Event`) — una dependencia circular entre un módulo fundacional (2) y uno mucho más tardío (5), el mismo problema que ya obligó a usar `forwardRef()` entre `campaigns` y `orders` en el fix de `delete-event` de Módulo 4. Se evita por completo: `EventDrawRepository.claimAttempt` hace un `UPDATE` condicional y, si no afecta ninguna fila, intenta un `CREATE` atómico (`eventId` es `@unique`) — si el `CREATE` choca porque la fila ya existía, se trata igual que "no tocaba todavía" (`false`). El resultado observable es idéntico al del spec (la fila termina existiendo, el primer intento real la reclama correctamente); antes de `eventDate` simplemente no hay fila de `EventDraw` todavía — el endpoint de lectura (Tarea 12) lo maneja devolviendo `null`, sin sintetizar un estado `PENDIENTE` falso. `LotteryModule` importa `CampaignsModule`/`OrdersModule`/`PaymentsModule` de forma unidireccional, sin `forwardRef` en ningún lado.
- Toda mutación de este módulo se registra en `AuditLog` (`RecordAuditEventUseCase`), mismo patrón de Módulos 1-4.
- `winningNumber` viaja como `string` con ceros a la izquierda en todo el dominio/aplicación (nunca `number`) — solo se convierte a `number` (`parseInt`) en el único punto que lo necesita: la consulta de `OrderNumber.number` (columna `Int` en Prisma), dentro de `PrismaOrderRepository`.

---

## Fase 0 — Modelo de datos

### Task 1: Migración aditiva — `EventDraw` + `EventDrawWinner`

**Files:**
- Modify: `apps/api/prisma/schema.prisma`
- Create: `apps/api/prisma/migrations/<timestamp>_add_event_draw/migration.sql`

**Interfaces:**
- Consumes: modelos `Event`, `Order` existentes (sin tocarlos salvo la relación inversa en `Order`).
- Produces: tablas `EventDraw`/`EventDrawWinner` + enum `EventDrawStatus` — consumidas por `EventDrawRepository`/`PrismaEventDrawRepository` (Tarea 5) en adelante.

- [x] **Step 1: Agregar el modelo al schema**

En `apps/api/prisma/schema.prisma`, agregar después del modelo `Order` (antes de `enum CampaignStatus` o donde ya terminen los modelos existentes — mantener el orden: enums de dominio, luego modelos):

```prisma
enum EventDrawStatus {
  PENDIENTE
  SIN_GANADOR_REINTENTANDO
  COMPLETADO
}

model EventDraw {
  id                String          @id @default(uuid())
  eventId           String          @unique
  event             Event           @relation(fields: [eventId], references: [id], onDelete: Cascade)
  method            SelectionMethod
  status            EventDrawStatus @default(PENDIENTE)

  winningNumber     String?
  blockNumber       BigInt?
  blockHash         String?
  sha256Hash        String?
  attemptCount      Int             @default(0)
  nextAttemptAt     DateTime?

  manualReference   String?
  enteredByUserId   String?

  drawnAt           DateTime?
  createdAt         DateTime        @default(now())
  updatedAt         DateTime        @updatedAt

  winners           EventDrawWinner[]

  @@index([status, nextAttemptAt])
}

model EventDrawWinner {
  id          String    @id @default(uuid())
  eventDrawId String
  eventDraw   EventDraw @relation(fields: [eventDrawId], references: [id], onDelete: Cascade)
  orderId     String
  order       Order     @relation(fields: [orderId], references: [id])
  createdAt   DateTime  @default(now())

  @@index([eventDrawId])
}
```

En `model Event { ... }`, agregar la relación inversa junto a `orders Order[]`:

```prisma
  orders    Order[]
  eventDraw EventDraw?
```

En `model Order { ... }`, agregar la relación inversa junto a `numbers OrderNumber[]`:

```prisma
  numbers         OrderNumber[]
  eventDrawWinner EventDrawWinner?
```

- [x] **Step 2: Generar el SQL de la migración contra la base de datos shadow**

Run (desde `apps/api`, con el `.env` de desarrollo cargado, y con `verixc-dev-postgres-1` corriendo):
```bash
set -a && source ../../.env && set +a && npx prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --shadow-database-url "$SHADOW_DATABASE_URL" --script > /tmp/verixc-migration-draft.sql
cat /tmp/verixc-migration-draft.sql
```
Expected: SQL que crea el enum `EventDrawStatus`, las tablas `EventDraw`/`EventDrawWinner`, sus índices, sus foreign keys, y `ALTER TABLE "Order" ADD COLUMN` **no aparece** (la relación inversa en `Order`/`Event` no agrega columnas, solo son campos virtuales de Prisma) — confirmar que el diff no toca `Event` ni `Order` con ningún `ALTER TABLE` que agregue columnas ahí.

- [x] **Step 3: Escribir manualmente el archivo de migración**

Crear `apps/api/prisma/migrations/<timestamp>_add_event_draw/migration.sql` (timestamp real del momento, formato `YYYYMMDDHHmmss`, mismo formato que las migraciones ya existentes en el directorio) con el contenido exacto generado en el Step 2.

- [x] **Step 4: Aplicar la migración**

Run:
```bash
npx prisma migrate deploy
```
Expected: `1 migration found... Applied`. Confirmar que `npx prisma generate` corrió (parte de `migrate deploy`) y el cliente Prisma expone `prisma.eventDraw`/`prisma.eventDrawWinner`.

- [x] **Step 5: Commit**

```bash
git add apps/api/prisma/schema.prisma apps/api/prisma/migrations
git commit -m "feat: add EventDraw/EventDrawWinner tables (additive migration)"
```

---

## Fase 1 — Dominio del sorteo

### Task 2: `draw-formula.ts` — función pura de cálculo del número ganador

**Files:**
- Create: `apps/api/src/modules/lottery/domain/draw-formula.ts`
- Test: `apps/api/src/modules/lottery/domain/draw-formula.spec.ts`

**Interfaces:**
- Consumes: nada (función pura, sin dependencias de RPC/DB).
- Produces: `computeWinningNumber(blockHash: string, eventId: string, digitCount: number): { winningNumber: string; sha256Hash: string }` — consumida por `RunEventDrawUseCase` (Tarea 9), que persiste **ambos** valores (`EventDraw.winningNumber` y `EventDraw.sha256Hash` son columnas separadas, ver Tarea 1 — el hash es evidencia verificable independientemente del número derivado de él, no solo un paso intermedio descartable).

- [x] **Step 1: Escribir los tests que fallan**

```ts
// apps/api/src/modules/lottery/domain/draw-formula.spec.ts
import { computeWinningNumber } from "./draw-formula";
import { createHash } from "crypto";

describe("computeWinningNumber", () => {
  it("calcula el número ganador concatenando blockHash + eventId, SHA256, módulo, con ceros a la izquierda, y devuelve el digest usado", () => {
    const blockHash = "0x1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcd";
    const eventId = "event-abc-123";
    const expectedDigest = createHash("sha256").update(blockHash + eventId).digest("hex");
    const expectedNumber = (BigInt("0x" + expectedDigest) % 100n).toString().padStart(2, "0");

    const result = computeWinningNumber(blockHash, eventId, 2);

    expect(result.winningNumber).toBe(expectedNumber);
    expect(result.sha256Hash).toBe(expectedDigest);
  });

  it("respeta digitCount = 3 y 4, con el módulo correspondiente", () => {
    const blockHash = "0xaaaa";
    const eventId = "event-xyz";
    const digest = createHash("sha256").update(blockHash + eventId).digest("hex");
    const bigInt = BigInt("0x" + digest);

    expect(computeWinningNumber(blockHash, eventId, 3).winningNumber).toBe((bigInt % 1000n).toString().padStart(3, "0"));
    expect(computeWinningNumber(blockHash, eventId, 4).winningNumber).toBe((bigInt % 10000n).toString().padStart(4, "0"));
  });

  it("siempre devuelve una cadena de exactamente digitCount dígitos, incluso si el resultado es 0", () => {
    // blockHash + eventId elegidos para que el resultado real sea pequeño no es práctico de
    // forzar a mano — en su lugar se verifica la propiedad general: longitud y solo dígitos.
    const result = computeWinningNumber("0xhash-cualquiera", "evento-cualquiera", 4);
    expect(result.winningNumber).toHaveLength(4);
    expect(result.winningNumber).toMatch(/^\d{4}$/);
  });

  it("es determinístico: mismo blockHash + eventId + digitCount siempre da el mismo resultado", () => {
    const a = computeWinningNumber("0xdeadbeef", "event-1", 3);
    const b = computeWinningNumber("0xdeadbeef", "event-1", 3);
    expect(a).toEqual(b);
  });

  it("distintos eventId con el mismo blockHash dan números distintos (en la inmensa mayoría de los casos)", () => {
    const a = computeWinningNumber("0xdeadbeef", "event-1", 4);
    const b = computeWinningNumber("0xdeadbeef", "event-2", 4);
    expect(a.winningNumber).not.toBe(b.winningNumber);
  });
});
```

- [x] **Step 2: Confirmar que falla**

Run: `cd apps/api && npx jest draw-formula.spec.ts`
Expected: FAIL — `Cannot find module './draw-formula'`.

- [x] **Step 3: Implementar**

```ts
// apps/api/src/modules/lottery/domain/draw-formula.ts
import { createHash } from "crypto";

export interface WinningNumberResult {
  winningNumber: string;
  sha256Hash: string;
}

// Fórmula pública y verificable (VERIXC.docx §5/§18): concatenación literal
// de blockHash (formato 0x-prefixed en minúsculas, tal como lo devuelve el
// proveedor RPC) + eventId (UUID como string), sin separador — cualquier
// otro formato de concatenación rompe la verificabilidad independiente por
// terceros, que es el principio central del proyecto ("la transparencia no
// se promete, se verifica"). sha256Hash se devuelve junto al número porque
// es evidencia pública propia (EventDraw.sha256Hash, columna separada),
// no solo un paso intermedio descartable.
export function computeWinningNumber(blockHash: string, eventId: string, digitCount: number): WinningNumberResult {
  const input = blockHash + eventId;
  const sha256Hash = createHash("sha256").update(input).digest("hex");
  const bigIntValue = BigInt("0x" + sha256Hash);
  const modulus = 10n ** BigInt(digitCount);
  const winningNumber = (bigIntValue % modulus).toString().padStart(digitCount, "0");
  return { winningNumber, sha256Hash };
}
```

- [x] **Step 4: Confirmar que pasa**

Run: `npx jest draw-formula.spec.ts`
Expected: PASS — los 5 tests en verde.

- [x] **Step 5: Commit**

```bash
git add apps/api/src/modules/lottery
git commit -m "feat: add pure winning-number formula (SHA256(blockHash+eventId) mod 10^digitCount)"
```

---

## Fase 2 — Motor RPC dual extendido (Módulo 4, reutilizado)

### Task 3: `BscProviderClient.getLatestFinalizedBlock()`

**Files:**
- Modify: `apps/api/src/modules/payments/infrastructure/bsc-provider.client.ts`
- Test: `apps/api/src/modules/payments/infrastructure/bsc-provider.client.spec.ts` (crear si no existe; si ya existe un spec para `getTransfer`, agregar los tests nuevos ahí)

**Interfaces:**
- Consumes: `ethers.Provider` (ya inyectado en `EthersBscProviderClient`, sin cambios en su constructor).
- Produces: `BscProviderClient.getLatestFinalizedBlock(): Promise<LatestFinalizedBlockLookup>` — consumida por `BscRpcClient.getLatestFinalizedBlockCrossChecked()` (Tarea 4).

**Nota:** `apps/api/src/modules/payments/infrastructure/bsc-provider.client.ts` ya existe (Módulo 4) con la interfaz `BscProviderClient`, el tipo `RawTransferLookup`, y la clase `EthersBscProviderClient` con `getTransfer(txHash, criteria)`. Esta tarea **agrega** un método nuevo a la interfaz y a la clase — no toca `getTransfer` ni `RawTransferLookup`.

- [x] **Step 1: Escribir el test que falla**

Si no existe `bsc-provider.client.spec.ts`, crearlo con un mock mínimo de `ethers.Provider` (solo lo que este método usa: `getBlock`). Si ya existe (de Módulo 4), agregar este `describe` al archivo:

```ts
// apps/api/src/modules/payments/infrastructure/bsc-provider.client.spec.ts
import { EthersBscProviderClient } from "./bsc-provider.client";

describe("EthersBscProviderClient.getLatestFinalizedBlock", () => {
  it("devuelve available:true con el número y hash del bloque 'finalized'", async () => {
    const provider = {
      getBlock: jest.fn().mockResolvedValue({ number: 123456, hash: "0xblockhashabc" }),
    } as unknown as ConstructorParameters<typeof EthersBscProviderClient>[0];
    const client = new EthersBscProviderClient(provider);

    const result = await client.getLatestFinalizedBlock();

    expect(provider.getBlock).toHaveBeenCalledWith("finalized");
    expect(result).toEqual({ available: true, blockNumber: 123456n, blockHash: "0xblockhashabc" });
  });

  it("devuelve available:false si el proveedor no puede resolver el bloque finalizado", async () => {
    const provider = {
      getBlock: jest.fn().mockResolvedValue(null),
    } as unknown as ConstructorParameters<typeof EthersBscProviderClient>[0];
    const client = new EthersBscProviderClient(provider);

    const result = await client.getLatestFinalizedBlock();

    expect(result).toEqual({ available: false });
  });
});
```

- [x] **Step 2: Confirmar que falla**

Run: `cd apps/api && npx jest bsc-provider.client.spec.ts`
Expected: FAIL — `client.getLatestFinalizedBlock is not a function`.

- [x] **Step 3: Implementar**

En `apps/api/src/modules/payments/infrastructure/bsc-provider.client.ts`, agregar el tipo nuevo junto a `RawTransferLookup`:

```ts
export type LatestFinalizedBlockLookup =
  | { available: true; blockNumber: bigint; blockHash: string }
  | { available: false };
```

Extender la interfaz:

```ts
export interface BscProviderClient {
  getTransfer(txHash: string, criteria: ExpectedTransferCriteria): Promise<RawTransferLookup>;
  getLatestFinalizedBlock(): Promise<LatestFinalizedBlockLookup>;
}
```

Agregar el método a `EthersBscProviderClient` (mismo tag nativo `"finalized"` que ya usa `getTransfer` para validar finalidad — CLAUDE.md §5, no un número arbitrario de confirmaciones):

```ts
  async getLatestFinalizedBlock(): Promise<LatestFinalizedBlockLookup> {
    const block = await this.provider.getBlock("finalized");
    if (!block) return { available: false };
    return { available: true, blockNumber: BigInt(block.number), blockHash: block.hash! };
  }
```

- [x] **Step 4: Confirmar que pasa**

Run: `npx jest bsc-provider.client.spec.ts`
Expected: PASS.

- [x] **Step 5: Correr la suite completa de `payments` para confirmar que no hay regresión**

Run: `npx jest src/modules/payments`
Expected: PASS — todos los specs de Módulo 4 (`getTransfer`, `getConfirmedTransfer`, casos de uso de pago) siguen en verde, sin haber sido tocados por esta tarea.

- [x] **Step 6: Commit**

```bash
git add apps/api/src/modules/payments/infrastructure/bsc-provider.client.ts apps/api/src/modules/payments/infrastructure/bsc-provider.client.spec.ts
git commit -m "feat: add getLatestFinalizedBlock to BscProviderClient"
```

---

### Task 4: `BscRpcClient.getLatestFinalizedBlockCrossChecked()` + exportar `BscRpcClient`

**Files:**
- Modify: `apps/api/src/modules/payments/infrastructure/bsc-rpc.client.ts`
- Modify: `apps/api/src/modules/payments/infrastructure/bsc-rpc.client.spec.ts` (o crearlo si `bsc-rpc.client.ts` no tenía spec propio — confirmar leyendo el directorio primero)
- Modify: `apps/api/src/modules/payments/payments.module.ts`

**Interfaces:**
- Consumes: `BscProviderClient.getLatestFinalizedBlock()` (Tarea 3), `ANKR_PROVIDER_CLIENT`/`CHAINSTACK_PROVIDER_CLIENT` (ya inyectados en `BscRpcClient`, sin cambios).
- Produces: `BscRpcClient.getLatestFinalizedBlockCrossChecked(): Promise<DrawBlockLookupResult>` — consumida por `RunEventDrawUseCase` (Tarea 9). `PaymentsModule` exporta `BscRpcClient` — consumido por `LotteryModule` (Tarea 11).

- [x] **Step 1: Escribir los tests que fallan**

```ts
// apps/api/src/modules/payments/infrastructure/bsc-rpc.client.spec.ts (agregar este describe)
import { BscRpcClient, ANKR_PROVIDER_CLIENT, CHAINSTACK_PROVIDER_CLIENT } from "./bsc-rpc.client";
import { BscProviderClient } from "./bsc-provider.client";

function makeProvider(overrides: Partial<jest.Mocked<BscProviderClient>> = {}): jest.Mocked<BscProviderClient> {
  return { getTransfer: jest.fn(), getLatestFinalizedBlock: jest.fn(), ...overrides };
}

describe("BscRpcClient.getLatestFinalizedBlockCrossChecked", () => {
  it("devuelve confirmed cuando Ankr y Chainstack coinciden", async () => {
    const ankr = makeProvider({ getLatestFinalizedBlock: jest.fn().mockResolvedValue({ available: true, blockNumber: 100n, blockHash: "0xabc" }) });
    const chainstack = makeProvider({ getLatestFinalizedBlock: jest.fn().mockResolvedValue({ available: true, blockNumber: 100n, blockHash: "0xabc" }) });
    const client = new BscRpcClient(ankr, chainstack);

    const result = await client.getLatestFinalizedBlockCrossChecked();

    expect(result).toEqual({ kind: "confirmed", blockNumber: 100n, blockHash: "0xabc" });
  });

  it("devuelve anomaly cuando Ankr y Chainstack difieren en el bloque", async () => {
    const ankr = makeProvider({ getLatestFinalizedBlock: jest.fn().mockResolvedValue({ available: true, blockNumber: 100n, blockHash: "0xabc" }) });
    const chainstack = makeProvider({ getLatestFinalizedBlock: jest.fn().mockResolvedValue({ available: true, blockNumber: 99n, blockHash: "0xdef" }) });
    const client = new BscRpcClient(ankr, chainstack);

    const result = await client.getLatestFinalizedBlockCrossChecked();

    expect(result.kind).toBe("anomaly");
  });

  it("devuelve confirmed usando el único proveedor disponible si el otro falla", async () => {
    const ankr = makeProvider({ getLatestFinalizedBlock: jest.fn().mockResolvedValue({ available: true, blockNumber: 100n, blockHash: "0xabc" }) });
    const chainstack = makeProvider({ getLatestFinalizedBlock: jest.fn().mockRejectedValue(new Error("timeout")) });
    const client = new BscRpcClient(ankr, chainstack);

    const result = await client.getLatestFinalizedBlockCrossChecked();

    expect(result).toEqual({ kind: "confirmed", blockNumber: 100n, blockHash: "0xabc" });
  });

  it("devuelve unavailable si ambos proveedores fallan", async () => {
    const ankr = makeProvider({ getLatestFinalizedBlock: jest.fn().mockRejectedValue(new Error("timeout")) });
    const chainstack = makeProvider({ getLatestFinalizedBlock: jest.fn().mockRejectedValue(new Error("timeout")) });
    const client = new BscRpcClient(ankr, chainstack);

    const result = await client.getLatestFinalizedBlockCrossChecked();

    expect(result).toEqual({ kind: "unavailable" });
  });

  it("devuelve unavailable si ambos proveedores responden available:false", async () => {
    const ankr = makeProvider({ getLatestFinalizedBlock: jest.fn().mockResolvedValue({ available: false }) });
    const chainstack = makeProvider({ getLatestFinalizedBlock: jest.fn().mockResolvedValue({ available: false }) });
    const client = new BscRpcClient(ankr, chainstack);

    const result = await client.getLatestFinalizedBlockCrossChecked();

    expect(result).toEqual({ kind: "unavailable" });
  });
});
```

(Los símbolos `ANKR_PROVIDER_CLIENT`/`CHAINSTACK_PROVIDER_CLIENT` importados arriba son solo para paridad con el resto del archivo si el spec existente los usa vía DI de Nest — si el spec de Módulo 4 instancia `BscRpcClient` directo con `new BscRpcClient(ankr, chainstack)` como en los ejemplos, seguir ese mismo patrón exacto.)

- [x] **Step 2: Confirmar que falla**

Run: `cd apps/api && npx jest bsc-rpc.client.spec.ts`
Expected: FAIL — `client.getLatestFinalizedBlockCrossChecked is not a function`.

- [x] **Step 3: Implementar**

En `apps/api/src/modules/payments/infrastructure/bsc-rpc.client.ts`, agregar el tipo de resultado:

```ts
export type DrawBlockLookupResult =
  | { kind: "confirmed"; blockNumber: bigint; blockHash: string }
  | { kind: "anomaly"; ankrSummary: string; chainstackSummary: string }
  | { kind: "unavailable" };
```

Agregar el método a la clase `BscRpcClient` (mismo patrón `Promise.allSettled` + comparación que ya usa `getConfirmedTransfer`):

```ts
  async getLatestFinalizedBlockCrossChecked(): Promise<DrawBlockLookupResult> {
    const [ankrSettled, chainstackSettled] = await Promise.allSettled([
      this.ankr.getLatestFinalizedBlock(),
      this.chainstack.getLatestFinalizedBlock(),
    ]);

    const ankr = ankrSettled.status === "fulfilled" ? ankrSettled.value : null;
    const chainstack = chainstackSettled.status === "fulfilled" ? chainstackSettled.value : null;

    const ankrAvailable = ankr?.available === true ? ankr : null;
    const chainstackAvailable = chainstack?.available === true ? chainstack : null;

    if (!ankrAvailable && !chainstackAvailable) return { kind: "unavailable" };

    if (ankrAvailable && chainstackAvailable) {
      const match = ankrAvailable.blockNumber === chainstackAvailable.blockNumber
        && ankrAvailable.blockHash.toLowerCase() === chainstackAvailable.blockHash.toLowerCase();
      if (!match) {
        return {
          kind: "anomaly",
          ankrSummary: `bloque ${ankrAvailable.blockNumber}, hash=${ankrAvailable.blockHash}`,
          chainstackSummary: `bloque ${chainstackAvailable.blockNumber}, hash=${chainstackAvailable.blockHash}`,
        };
      }
    }

    const primary = ankrAvailable ?? chainstackAvailable!;
    return { kind: "confirmed", blockNumber: primary.blockNumber, blockHash: primary.blockHash };
  }
```

- [x] **Step 4: Confirmar que pasa**

Run: `npx jest bsc-rpc.client.spec.ts`
Expected: PASS — los 5 tests en verde.

- [x] **Step 5: Exportar `BscRpcClient` desde `PaymentsModule`**

En `apps/api/src/modules/payments/payments.module.ts`, agregar el bloque `exports` que hoy no existe:

```ts
  exports: [BscRpcClient],
```

(Se agrega como propiedad nueva del objeto `@Module({...})`, junto a `imports`/`controllers`/`providers` ya existentes — no se reordena nada más del archivo.)

- [x] **Step 6: Correr la suite completa de `payments` para confirmar que no hay regresión**

Run: `npx jest src/modules/payments`
Expected: PASS.

- [x] **Step 7: Commit**

```bash
git add apps/api/src/modules/payments
git commit -m "feat: add cross-checked latest-finalized-block lookup, export BscRpcClient"
```

---

## Fase 3 — Persistencia del sorteo

### Task 5: Dominio `EventDraw` + `PrismaEventDrawRepository` — claim optimista y concurrencia real

**Files:**
- Create: `apps/api/src/modules/lottery/domain/event-draw.ts`
- Create: `apps/api/src/modules/lottery/domain/event-draw.repository.ts`
- Create: `apps/api/src/modules/lottery/infrastructure/prisma-event-draw.repository.ts`
- Test: `apps/api/src/modules/lottery/infrastructure/prisma-event-draw.repository.integration-spec.ts`

**Interfaces:**
- Consumes: tablas `EventDraw`/`EventDrawWinner` (Tarea 1).
- Produces: `EventDrawRepository` (interfaz + símbolo `EVENT_DRAW_REPOSITORY`) con `claimAttempt`, `findByEventId`, `rescheduleWithoutProgress`, `recordFailedAttempt`, `completeDraw` — consumidos por `FinalizeEventDrawUseCase` (Tarea 8), `RunEventDrawUseCase` (Tarea 9), `RecordManualDrawResultUseCase` (Tarea 10), `GetEventDrawUseCase` (Tarea 12).

- [x] **Step 1: Tipos de dominio**

```ts
// apps/api/src/modules/lottery/domain/event-draw.ts
import { SelectionMethod } from "../../campaigns/domain/event";

export type EventDrawStatus = "PENDIENTE" | "SIN_GANADOR_REINTENTANDO" | "COMPLETADO";

export interface EventDrawWinnerView {
  orderId: string;
  publicName: string;
}

export interface EventDraw {
  id: string;
  eventId: string;
  method: SelectionMethod;
  status: EventDrawStatus;
  winningNumber: string | null;
  blockNumber: string | null; // BigInt convertido a string en el repositorio — nunca BigInt fuera de infra
  blockHash: string | null;
  sha256Hash: string | null;
  attemptCount: number;
  nextAttemptAt: Date | null;
  manualReference: string | null;
  enteredByUserId: string | null;
  drawnAt: Date | null;
  winners: EventDrawWinnerView[];
}

export interface CompleteDrawInput {
  winningNumber: string;
  blockNumber: bigint | null;
  blockHash: string | null;
  sha256Hash: string | null;
  manualReference: string | null;
  enteredByUserId: string | null;
  winnerOrderIds: string[];
}

export interface FailedAttemptEvidence {
  blockNumber: bigint;
  blockHash: string;
  computedNumber: string;
}
```

- [x] **Step 2: Interfaz del repositorio**

```ts
// apps/api/src/modules/lottery/domain/event-draw.repository.ts
import { CompleteDrawInput, EventDraw, FailedAttemptEvidence } from "./event-draw";

export const EVENT_DRAW_REPOSITORY = Symbol("EventDrawRepository");

export interface EventDrawRepository {
  // Reclama el próximo intento para eventId: crea la fila si no existe
  // (primer intento) o la actualiza si ya tocaba (updateMany condicional).
  // Devuelve false si otro proceso ya lo reclamó, o si todavía no toca.
  claimAttempt(eventId: string, now: Date): Promise<boolean>;
  findByEventId(eventId: string): Promise<EventDraw | null>;
  // Sin órdenes aprobadas todavía, o anomalía/RPC caído — no fue un
  // intento real de bloque, attemptCount no se incrementa.
  rescheduleWithoutProgress(eventId: string, nextAttemptAt: Date): Promise<void>;
  // Se consultó un bloque real y nadie tenía el número — attemptCount++.
  recordFailedAttempt(eventId: string, evidence: FailedAttemptEvidence, nextAttemptAt: Date): Promise<void>;
  completeDraw(eventId: string, input: CompleteDrawInput): Promise<void>;
}
```

- [x] **Step 3: Escribir los tests de integración que fallan (Postgres real)**

```ts
// apps/api/src/modules/lottery/infrastructure/prisma-event-draw.repository.integration-spec.ts
import { PrismaService } from "../../../core/prisma/prisma.service";
import { PrismaEventDrawRepository } from "./prisma-event-draw.repository";

describe("PrismaEventDrawRepository (integración)", () => {
  let prisma: PrismaService;
  let repository: PrismaEventDrawRepository;
  let campaignId: string;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaEventDrawRepository(prisma);

    const campaign = await prisma.campaign.create({
      data: { name: "Campaña sorteo integración", description: "desc", currency: "USDT_BEP20", rules: "reglas" },
    });
    campaignId = campaign.id;
  });

  afterAll(async () => {
    const events = await prisma.event.findMany({ where: { campaignId }, select: { id: true } });
    await prisma.order.deleteMany({ where: { eventId: { in: events.map((e) => e.id) } } }).catch(() => undefined);
    await prisma.campaign.delete({ where: { id: campaignId } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  async function createActiveBlockchainEvent() {
    return prisma.event.create({
      data: {
        campaignId,
        name: `Evento sorteo ${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
        prizeDescription: "100 USDT",
        eventDate: new Date(Date.now() - 60_000),
        selectionMethod: "BLOCKCHAIN",
        digitCount: 2,
        maxBuyersPerNumber: 3,
        numberPrice: 1,
        status: "ACTIVA",
        receivingWalletAddress: "0xWallet0000000000000000000000000000000",
      },
    });
  }

  it("claimAttempt crea la fila en el primer intento y devuelve true", async () => {
    const event = await createActiveBlockchainEvent();

    const claimed = await repository.claimAttempt(event.id, new Date());

    expect(claimed).toBe(true);
    const draw = await prisma.eventDraw.findUnique({ where: { eventId: event.id } });
    expect(draw).not.toBeNull();
    expect(draw!.status).toBe("SIN_GANADOR_REINTENTANDO");
  });

  it("claimAttempt devuelve false si ya fue reclamado y el horizonte de claim no venció", async () => {
    const event = await createActiveBlockchainEvent();
    await repository.claimAttempt(event.id, new Date());

    const second = await repository.claimAttempt(event.id, new Date());

    expect(second).toBe(false);
  });

  it("claimAttempt devuelve true de nuevo una vez que nextAttemptAt ya pasó", async () => {
    const event = await createActiveBlockchainEvent();
    await repository.claimAttempt(event.id, new Date());
    await repository.rescheduleWithoutProgress(event.id, new Date(Date.now() - 1000));

    const claimed = await repository.claimAttempt(event.id, new Date());

    expect(claimed).toBe(true);
  });

  it("claimAttempt devuelve false si el sorteo ya está COMPLETADO", async () => {
    const event = await createActiveBlockchainEvent();
    await repository.claimAttempt(event.id, new Date());
    await repository.completeDraw(event.id, {
      winningNumber: "07", blockNumber: 111n, blockHash: "0xhash", sha256Hash: "0xdigest",
      manualReference: null, enteredByUserId: null, winnerOrderIds: [],
    });

    const claimed = await repository.claimAttempt(event.id, new Date());

    expect(claimed).toBe(false);
  });

  it("recordFailedAttempt incrementa attemptCount y guarda la evidencia del bloque", async () => {
    const event = await createActiveBlockchainEvent();
    await repository.claimAttempt(event.id, new Date());

    await repository.recordFailedAttempt(
      event.id,
      { blockNumber: 123456789n, blockHash: "0xdeadbeef", computedNumber: "42" },
      new Date(Date.now() + 20 * 60_000),
    );

    const draw = await repository.findByEventId(event.id);
    expect(draw!.attemptCount).toBe(1);
    expect(draw!.winningNumber).toBe("42");
    expect(draw!.status).toBe("SIN_GANADOR_REINTENTANDO");
  });

  it("no filtra blockNumber como BigInt hacia el objeto de dominio, ni rompe JSON.stringify", async () => {
    const event = await createActiveBlockchainEvent();
    await repository.claimAttempt(event.id, new Date());
    await repository.recordFailedAttempt(
      event.id,
      { blockNumber: 123456789n, blockHash: "0xdeadbeef", computedNumber: "42" },
      new Date(Date.now() + 20 * 60_000),
    );

    const draw = await repository.findByEventId(event.id);

    expect(typeof draw!.blockNumber).toBe("string");
    expect(draw!.blockNumber).toBe("123456789");
    expect(() => JSON.stringify(draw)).not.toThrow();
  });

  it("completeDraw marca COMPLETADO y crea una fila EventDrawWinner por cada orden ganadora", async () => {
    const event = await createActiveBlockchainEvent();
    await repository.claimAttempt(event.id, new Date());
    const order1 = await prisma.order.create({
      data: {
        eventId: event.id, publicName: "Ana", whatsapp: "+50688887777", quantity: 1, unitPrice: 1, totalValue: 1,
        currency: "USDT_BEP20", status: "APROBADA", expiresAt: new Date(Date.now() + 15 * 60_000),
      },
    });
    const order2 = await prisma.order.create({
      data: {
        eventId: event.id, publicName: "Beto", whatsapp: "+50688887778", quantity: 1, unitPrice: 1, totalValue: 1,
        currency: "USDT_BEP20", status: "APROBADA", expiresAt: new Date(Date.now() + 15 * 60_000),
      },
    });

    await repository.completeDraw(event.id, {
      winningNumber: "07", blockNumber: 999n, blockHash: "0xwinner", sha256Hash: "0xdigest",
      manualReference: null, enteredByUserId: null, winnerOrderIds: [order1.id, order2.id],
    });

    const draw = await repository.findByEventId(event.id);
    expect(draw!.status).toBe("COMPLETADO");
    expect(draw!.winners.map((w) => w.orderId).sort()).toEqual([order1.id, order2.id].sort());
  });

  it("completeDraw con cero ganadores marca COMPLETADO sin filas EventDrawWinner", async () => {
    const event = await createActiveBlockchainEvent();
    await repository.claimAttempt(event.id, new Date());

    await repository.completeDraw(event.id, {
      winningNumber: "99", blockNumber: 999n, blockHash: "0xwinner", sha256Hash: "0xdigest",
      manualReference: "Lotería Nacional, sorteo #123", enteredByUserId: "admin-1", winnerOrderIds: [],
    });

    const draw = await repository.findByEventId(event.id);
    expect(draw!.status).toBe("COMPLETADO");
    expect(draw!.winners).toEqual([]);
  });

  it("PRUEBA DE CONCURRENCIA REAL: 10 claimAttempt simultáneos para el mismo evento — exactamente 1 debe tener éxito", async () => {
    const event = await createActiveBlockchainEvent();
    const now = new Date();

    const results = await Promise.all(Array.from({ length: 10 }, () => repository.claimAttempt(event.id, now)));

    expect(results.filter((r) => r === true)).toHaveLength(1);
    expect(results.filter((r) => r === false)).toHaveLength(9);
    const draws = await prisma.eventDraw.findMany({ where: { eventId: event.id } });
    expect(draws).toHaveLength(1);
  });
});
```

- [x] **Step 4: Confirmar que falla**

Run: `set -a && source ../../.env && set +a && npx jest prisma-event-draw.repository.integration-spec.ts`
Expected: FAIL — `Cannot find module './prisma-event-draw.repository'`.

- [x] **Step 5: Implementar `PrismaEventDrawRepository`**

```ts
// apps/api/src/modules/lottery/infrastructure/prisma-event-draw.repository.ts
import { Inject, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { CompleteDrawInput, EventDraw, FailedAttemptEvidence } from "../domain/event-draw";
import { EventDrawRepository } from "../domain/event-draw.repository";

const CLAIM_TIMEOUT_MS = 5 * 60_000;

const EVENT_DRAW_SELECT = {
  id: true, eventId: true, method: true, status: true, winningNumber: true,
  blockNumber: true, blockHash: true, sha256Hash: true, attemptCount: true, nextAttemptAt: true,
  manualReference: true, enteredByUserId: true, drawnAt: true,
  winners: { select: { orderId: true, order: { select: { publicName: true } } } },
} as const;

type EventDrawRow = Prisma.EventDrawGetPayload<{ select: typeof EVENT_DRAW_SELECT }>;

function toDomainEventDraw(row: EventDrawRow): EventDraw {
  return {
    id: row.id,
    eventId: row.eventId,
    method: row.method,
    status: row.status,
    winningNumber: row.winningNumber,
    blockNumber: row.blockNumber === null ? null : row.blockNumber.toString(),
    blockHash: row.blockHash,
    sha256Hash: row.sha256Hash,
    attemptCount: row.attemptCount,
    nextAttemptAt: row.nextAttemptAt,
    manualReference: row.manualReference,
    enteredByUserId: row.enteredByUserId,
    drawnAt: row.drawnAt,
    winners: row.winners.map((w) => ({ orderId: w.orderId, publicName: w.order.publicName })),
  };
}

@Injectable()
export class PrismaEventDrawRepository implements EventDrawRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async claimAttempt(eventId: string, now: Date): Promise<boolean> {
    const claimHorizon = new Date(now.getTime() + CLAIM_TIMEOUT_MS);

    const updated = await this.prisma.eventDraw.updateMany({
      where: { eventId, status: { in: ["PENDIENTE", "SIN_GANADOR_REINTENTANDO"] }, nextAttemptAt: { lte: now } },
      data: { nextAttemptAt: claimHorizon },
    });
    if (updated.count === 1) return true;

    try {
      await this.prisma.eventDraw.create({
        data: { eventId, method: "BLOCKCHAIN", status: "SIN_GANADOR_REINTENTANDO", nextAttemptAt: claimHorizon, attemptCount: 0 },
      });
      return true;
    } catch (error) {
      // P2002: la fila ya existía (otro proceso ganó la carrera del CREATE,
      // o ya existía sin estar due) — en ambos casos, no lo reclamamos.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return false;
      throw error;
    }
  }

  async findByEventId(eventId: string): Promise<EventDraw | null> {
    const row = await this.prisma.eventDraw.findUnique({ where: { eventId }, select: EVENT_DRAW_SELECT });
    return row ? toDomainEventDraw(row) : null;
  }

  async rescheduleWithoutProgress(eventId: string, nextAttemptAt: Date): Promise<void> {
    await this.prisma.eventDraw.update({
      where: { eventId },
      data: { status: "SIN_GANADOR_REINTENTANDO", nextAttemptAt },
    });
  }

  async recordFailedAttempt(eventId: string, evidence: FailedAttemptEvidence, nextAttemptAt: Date): Promise<void> {
    await this.prisma.eventDraw.update({
      where: { eventId },
      data: {
        status: "SIN_GANADOR_REINTENTANDO",
        blockNumber: evidence.blockNumber,
        blockHash: evidence.blockHash,
        winningNumber: evidence.computedNumber,
        attemptCount: { increment: 1 },
        nextAttemptAt,
      },
    });
  }

  async completeDraw(eventId: string, input: CompleteDrawInput): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.eventDraw.update({
        where: { eventId },
        data: {
          status: "COMPLETADO",
          winningNumber: input.winningNumber,
          blockNumber: input.blockNumber,
          blockHash: input.blockHash,
          sha256Hash: input.sha256Hash,
          manualReference: input.manualReference,
          enteredByUserId: input.enteredByUserId,
          drawnAt: new Date(),
          nextAttemptAt: null,
        },
        select: { id: true },
      });
      if (input.winnerOrderIds.length > 0) {
        await tx.eventDrawWinner.createMany({
          data: input.winnerOrderIds.map((orderId) => ({ eventDrawId: updated.id, orderId })),
        });
      }
    });
  }
}
```

- [x] **Step 6: Confirmar que pasa**

Run: `npx jest prisma-event-draw.repository.integration-spec.ts`
Expected: PASS — los 9 tests en verde, incluida la prueba de concurrencia real.

- [x] **Step 7: Commit**

```bash
git add apps/api/src/modules/lottery
git commit -m "feat: add EventDrawRepository with optimistic claim and real concurrency test"
```

---

## Fase 4 — Métodos de repositorio auxiliares

### Task 6: `OrderRepository.existsApprovedByEvent` + `findApprovedByEventAndNumber`

**Files:**
- Modify: `apps/api/src/modules/orders/domain/order.repository.ts`
- Modify: `apps/api/src/modules/orders/infrastructure/prisma-order.repository.ts`
- Modify: `apps/api/src/modules/orders/infrastructure/prisma-order.repository.integration-spec.ts`

**Interfaces:**
- Consumes: `Order`/`OrderNumber` existentes, `ORDER_SELECT` (constante ya existente en `prisma-order.repository.ts`, corrige la fuga de `BigInt` de Módulo 4 — reutilizar, no redefinir).
- Produces: `OrderRepository.existsApprovedByEvent(eventId): Promise<boolean>`, `OrderRepository.findApprovedByEventAndNumber(eventId, number): Promise<Order[]>` — consumidos por `RunEventDrawUseCase` (Tarea 9) y `FinalizeEventDrawUseCase` (Tarea 8) respectivamente.

**Nota:** no confundir `existsApprovedByEvent` (nuevo, filtra por `status === "APROBADA"`) con `existsByEvent` (ya existente desde el fix de `delete-event` de Módulo 4, sin filtro de estado — verifica cualquier orden asociada al evento) — son métodos distintos con propósitos distintos, ambos permanecen en la interfaz.

- [x] **Step 1: Escribir los tests que fallan**

Agregar al describe existente en `prisma-order.repository.integration-spec.ts` ("PrismaOrderRepository (integración) — operaciones básicas"):

```ts
  it("existsApprovedByEvent es false sin órdenes APROBADA, true con al menos una", async () => {
    expect(await repository.existsApprovedByEvent(eventId)).toBe(false);

    await prisma.order.update({ where: { id: orderId }, data: { status: "APROBADA" } });
    expect(await repository.existsApprovedByEvent(eventId)).toBe(true);

    await prisma.order.update({ where: { id: orderId }, data: { status: "RESERVADA" } });
  });

  it("findApprovedByEventAndNumber solo devuelve órdenes APROBADA con ese número exacto", async () => {
    await prisma.order.update({ where: { id: orderId }, data: { status: "APROBADA" } });

    const winners = await repository.findApprovedByEventAndNumber(eventId, 42);
    expect(winners.map((o) => o.id)).toEqual([orderId]);

    const noOne = await repository.findApprovedByEventAndNumber(eventId, 999);
    expect(noOne).toEqual([]);

    await prisma.order.update({ where: { id: orderId }, data: { status: "RESERVADA" } });
  });

  it("findApprovedByEventAndNumber devuelve varias órdenes cuando varias compraron el mismo número (maxBuyersPerNumber)", async () => {
    const second = await prisma.order.create({
      data: {
        eventId, publicName: "Beto", whatsapp: "+50688887778", quantity: 1, unitPrice: 2, totalValue: 2,
        currency: "USDT_BEP20", status: "APROBADA", expiresAt: new Date(Date.now() + 15 * 60_000),
        numbers: { create: [{ eventId, number: 42 }] },
      },
    });
    await prisma.order.update({ where: { id: orderId }, data: { status: "APROBADA" } });

    const winners = await repository.findApprovedByEventAndNumber(eventId, 42);

    expect(winners.map((o) => o.id).sort()).toEqual([orderId, second.id].sort());

    await prisma.order.update({ where: { id: orderId }, data: { status: "RESERVADA" } });
    await prisma.order.delete({ where: { id: second.id } });
  });
```

(Usa el mismo `orderId`/`eventId` ya declarados en el `beforeAll` de ese describe — la orden base ya tiene el número `42` según el fixture existente de la Tarea 3 de Módulo 3. Confirmar el número real leyendo el `beforeAll` del archivo si difiere; ajustar `42` en los tests al número real usado ahí.)

- [x] **Step 2: Confirmar que falla**

Run: `cd apps/api && set -a && source ../../.env && set +a && npx jest prisma-order.repository.integration-spec.ts`
Expected: FAIL — `repository.existsApprovedByEvent is not a function`.

- [x] **Step 3: Extender la interfaz**

En `apps/api/src/modules/orders/domain/order.repository.ts`:

```ts
export interface OrderRepository {
  reserveOrder(input: ReserveOrderInput): Promise<ReserveOrderResult>;
  findById(id: string): Promise<OrderWithNumbers | null>;
  findByAccessToken(accessToken: string): Promise<OrderWithNumbers | null>;
  listByEvent(eventId: string): Promise<Order[]>;
  existsByEvent(eventId: string): Promise<boolean>;
  existsApprovedByEvent(eventId: string): Promise<boolean>;
  findApprovedByEventAndNumber(eventId: string, number: number): Promise<Order[]>;
  updateStatus(id: string, status: OrderStatus): Promise<Order>;
  listNumbersByEvent(eventId: string): Promise<OrderNumberRow[]>;
  findExpiredReserved(now: Date): Promise<Order[]>;
}
```

- [x] **Step 4: Implementar en `PrismaOrderRepository`**

En `apps/api/src/modules/orders/infrastructure/prisma-order.repository.ts`, agregar junto a `existsByEvent` (reutiliza la constante `ORDER_SELECT` ya definida en este archivo desde el fix de Módulo 4):

```ts
  async existsApprovedByEvent(eventId: string): Promise<boolean> {
    const order = await this.prisma.order.findFirst({ where: { eventId, status: "APROBADA" }, select: { id: true } });
    return order !== null;
  }

  async findApprovedByEventAndNumber(eventId: string, number: number): Promise<Order[]> {
    const rows = await this.prisma.orderNumber.findMany({
      where: { eventId, number, order: { status: "APROBADA" } },
      select: { order: { select: ORDER_SELECT } },
    });
    return rows.map((r) => toDomainOrder(r.order)) as unknown as Order[];
  }
```

- [x] **Step 5: Confirmar que pasa, incluida la suite completa (regresión)**

Run: `npx jest prisma-order.repository.integration-spec.ts`
Expected: PASS — todos los tests del archivo, incluidos los ya existentes de Módulos 3-4.

- [x] **Step 6: Commit**

```bash
git add apps/api/src/modules/orders
git commit -m "feat: add existsApprovedByEvent and findApprovedByEventAndNumber to OrderRepository"
```

---

### Task 7: `EventRepository.findDueForBlockchainDraw`

**Files:**
- Modify: `apps/api/src/modules/campaigns/domain/event.repository.ts`
- Modify: `apps/api/src/modules/campaigns/infrastructure/prisma-event.repository.ts`
- Modify: `apps/api/src/modules/campaigns/infrastructure/prisma-event.repository.integration-spec.ts`

**Interfaces:**
- Consumes: `Event` existente.
- Produces: `EventRepository.findDueForBlockchainDraw(now: Date): Promise<Event[]>` — consumido por `EventDrawScheduler` (Tarea 11). **Deliberadamente no sabe nada de `EventDraw`** (respeta el límite entre `campaigns` y `lottery`, ver Global Constraints) — devuelve `ACTIVA` + `selectionMethod === "BLOCKCHAIN"` + `eventDate <= now`, sin filtrar por si ya tiene o no una fila `EventDraw`; es `RunEventDrawUseCase` (vía `claimAttempt`) quien decide si hay trabajo real que hacer ahora mismo.

- [x] **Step 1: Escribir el test que falla**

Agregar al `prisma-event.repository.integration-spec.ts` existente (mismo `beforeAll`/`campaignId` ya declarados en el archivo — leer el archivo primero para usar los nombres exactos de sus helpers):

```ts
  it("findDueForBlockchainDraw devuelve eventos ACTIVA + BLOCKCHAIN con eventDate ya pasada, y excluye los demás", async () => {
    const due = await prisma.event.create({
      data: {
        campaignId, name: `Due ${Date.now()}`, prizeDescription: "100 USDT",
        eventDate: new Date(Date.now() - 60_000), selectionMethod: "BLOCKCHAIN",
        digitCount: 2, maxBuyersPerNumber: 1, numberPrice: 1, status: "ACTIVA",
        receivingWalletAddress: "0xWallet0000000000000000000000000000000",
      },
    });
    const notYetDue = await prisma.event.create({
      data: {
        campaignId, name: `NotYetDue ${Date.now()}`, prizeDescription: "100 USDT",
        eventDate: new Date(Date.now() + 60 * 60_000), selectionMethod: "BLOCKCHAIN",
        digitCount: 2, maxBuyersPerNumber: 1, numberPrice: 1, status: "ACTIVA",
        receivingWalletAddress: "0xWallet0000000000000000000000000000000",
      },
    });
    const lottery = await prisma.event.create({
      data: {
        campaignId, name: `Lottery ${Date.now()}`, prizeDescription: "100 USDT",
        eventDate: new Date(Date.now() - 60_000), selectionMethod: "LOTTERY",
        digitCount: 2, maxBuyersPerNumber: 1, numberPrice: 1, status: "ACTIVA",
      },
    });
    const notActive = await prisma.event.create({
      data: {
        campaignId, name: `NotActive ${Date.now()}`, prizeDescription: "100 USDT",
        eventDate: new Date(Date.now() - 60_000), selectionMethod: "BLOCKCHAIN",
        digitCount: 2, maxBuyersPerNumber: 1, numberPrice: 1, status: "BORRADOR",
      },
    });

    const due2 = await repository.findDueForBlockchainDraw(new Date());
    const dueIds = due2.map((e) => e.id);

    expect(dueIds).toContain(due.id);
    expect(dueIds).not.toContain(notYetDue.id);
    expect(dueIds).not.toContain(lottery.id);
    expect(dueIds).not.toContain(notActive.id);
  });
```

- [x] **Step 2: Confirmar que falla**

Run: `cd apps/api && set -a && source ../../.env && set +a && npx jest prisma-event.repository.integration-spec.ts`
Expected: FAIL — `repository.findDueForBlockchainDraw is not a function`.

- [x] **Step 3: Extender la interfaz**

En `apps/api/src/modules/campaigns/domain/event.repository.ts`:

```ts
export interface EventRepository {
  create(input: NewEvent): Promise<Event>;
  findById(id: string): Promise<Event | null>;
  listByCampaign(campaignId: string): Promise<Event[]>;
  update(id: string, patch: Partial<UpdatableEventFields>): Promise<Event>;
  updateReceivingWalletAddress(id: string, address: string): Promise<Event>;
  findDueForBlockchainDraw(now: Date): Promise<Event[]>;
  delete(id: string): Promise<void>;
}
```

- [x] **Step 4: Implementar en `PrismaEventRepository`**

```ts
  async findDueForBlockchainDraw(now: Date): Promise<Event[]> {
    const events = await this.prisma.event.findMany({
      where: { status: "ACTIVA", selectionMethod: "BLOCKCHAIN", eventDate: { lte: now } },
    });
    return events.map((e) => toDomainEvent(e)) as unknown as Event[];
  }
```

- [x] **Step 5: Confirmar que pasa, incluida la suite completa (regresión)**

Run: `npx jest prisma-event.repository.integration-spec.ts`
Expected: PASS — todos los tests del archivo, incluidos los ya existentes de Módulos 2-4.

- [x] **Step 6: Commit**

```bash
git add apps/api/src/modules/campaigns
git commit -m "feat: add findDueForBlockchainDraw to EventRepository"
```

---

## Fase 5 — Casos de uso

### Task 8: `FinalizeEventDrawUseCase` — cierre compartido BLOCKCHAIN/LOTTERY

**Files:**
- Create: `apps/api/src/modules/lottery/application/finalize-event-draw.use-case.ts`
- Test: `apps/api/src/modules/lottery/application/finalize-event-draw.use-case.spec.ts`

**Interfaces:**
- Consumes: `EventDrawRepository` (Tarea 5), `OrderRepository.findApprovedByEventAndNumber` (Tarea 6), `EventRepository.update` (ya existente), `RecordAuditEventUseCase` (ya existente, Módulo 1).
- Produces: `FinalizeEventDrawUseCase.execute(input): Promise<{ winnersCount: number }>` — consumido por `RunEventDrawUseCase` (Tarea 9) y `RecordManualDrawResultUseCase` (Tarea 10). **Ambos** deben haber validado ya `event.status === "ACTIVA"` antes de llamar a este use-case — no lo revalida (helper interno, no expuesto en ningún controller).

- [x] **Step 1: Escribir los tests que fallan**

```ts
// apps/api/src/modules/lottery/application/finalize-event-draw.use-case.spec.ts
import { EventDrawRepository } from "../domain/event-draw.repository";
import { EventRepository } from "../../campaigns/domain/event.repository";
import { OrderRepository } from "../../orders/domain/order.repository";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { FinalizeEventDrawUseCase } from "./finalize-event-draw.use-case";

function makeEventDrawRepository(overrides: Partial<jest.Mocked<EventDrawRepository>> = {}): jest.Mocked<EventDrawRepository> {
  return {
    claimAttempt: jest.fn(), findByEventId: jest.fn(), rescheduleWithoutProgress: jest.fn(),
    recordFailedAttempt: jest.fn(), completeDraw: jest.fn(), ...overrides,
  };
}

function makeOrderRepository(overrides: Partial<jest.Mocked<OrderRepository>> = {}): jest.Mocked<OrderRepository> {
  return {
    reserveOrder: jest.fn(), findById: jest.fn(), findByAccessToken: jest.fn(), listByEvent: jest.fn(),
    existsByEvent: jest.fn(), existsApprovedByEvent: jest.fn(),
    findApprovedByEventAndNumber: jest.fn().mockResolvedValue([]),
    updateStatus: jest.fn(), listNumbersByEvent: jest.fn(), findExpiredReserved: jest.fn(), ...overrides,
  };
}

function makeEventRepository(overrides: Partial<jest.Mocked<EventRepository>> = {}): jest.Mocked<EventRepository> {
  return {
    create: jest.fn(), findById: jest.fn(), listByCampaign: jest.fn(), update: jest.fn(),
    updateReceivingWalletAddress: jest.fn(), findDueForBlockchainDraw: jest.fn(), delete: jest.fn(), ...overrides,
  };
}

describe("FinalizeEventDrawUseCase", () => {
  it("con un ganador: crea el registro, marca FINALIZADA, y audita DRAW_COMPLETED con winnersCount=1", async () => {
    const eventDrawRepository = makeEventDrawRepository();
    const orderRepository = makeOrderRepository({
      findApprovedByEventAndNumber: jest.fn().mockResolvedValue([{ id: "order-1" }]),
    });
    const eventRepository = makeEventRepository();
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new FinalizeEventDrawUseCase(eventDrawRepository, orderRepository, eventRepository, recordAuditEvent);

    const result = await useCase.execute({
      eventId: "event-1", winningNumber: "07", method: "BLOCKCHAIN",
      blockNumber: 123n, blockHash: "0xabc", sha256Hash: "0xdigest",
      actorUserId: null, ip: null, userAgent: null,
    });

    expect(result).toEqual({ winnersCount: 1 });
    expect(orderRepository.findApprovedByEventAndNumber).toHaveBeenCalledWith("event-1", 7);
    expect(eventDrawRepository.completeDraw).toHaveBeenCalledWith("event-1", expect.objectContaining({
      winningNumber: "07", blockNumber: 123n, blockHash: "0xabc", sha256Hash: "0xdigest",
      winnerOrderIds: ["order-1"],
    }));
    expect(eventRepository.update).toHaveBeenCalledWith("event-1", { status: "FINALIZADA" });
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(expect.objectContaining({
      action: "DRAW_COMPLETED",
      entityType: "Event",
      entityId: "event-1",
      metadata: expect.objectContaining({ winnerOrderIds: ["order-1"], winnersCount: 1 }),
    }));
  });

  it("con múltiples ganadores (maxBuyersPerNumber): incluye todos los orderId", async () => {
    const eventDrawRepository = makeEventDrawRepository();
    const orderRepository = makeOrderRepository({
      findApprovedByEventAndNumber: jest.fn().mockResolvedValue([{ id: "order-1" }, { id: "order-2" }]),
    });
    const eventRepository = makeEventRepository();
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new FinalizeEventDrawUseCase(eventDrawRepository, orderRepository, eventRepository, recordAuditEvent);

    const result = await useCase.execute({
      eventId: "event-1", winningNumber: "07", method: "BLOCKCHAIN",
      blockNumber: 123n, blockHash: "0xabc", sha256Hash: "0xdigest",
      actorUserId: null, ip: null, userAgent: null,
    });

    expect(result).toEqual({ winnersCount: 2 });
    expect(eventDrawRepository.completeDraw).toHaveBeenCalledWith("event-1", expect.objectContaining({
      winnerOrderIds: ["order-1", "order-2"],
    }));
  });

  it("LOTTERY con cero ganadores: igual queda FINALIZADA, y AuditLog.metadata.winnersCount es 0 explícito, no inferido de winnerOrderIds.length", async () => {
    const eventDrawRepository = makeEventDrawRepository();
    const orderRepository = makeOrderRepository({ findApprovedByEventAndNumber: jest.fn().mockResolvedValue([]) });
    const eventRepository = makeEventRepository();
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new FinalizeEventDrawUseCase(eventDrawRepository, orderRepository, eventRepository, recordAuditEvent);

    const result = await useCase.execute({
      eventId: "event-1", winningNumber: "99", method: "LOTTERY",
      manualReference: "Lotería Nacional, sorteo #123", enteredByUserId: "admin-1",
      actorUserId: "admin-1", ip: "127.0.0.1", userAgent: "test",
    });

    expect(result).toEqual({ winnersCount: 0 });
    expect(eventRepository.update).toHaveBeenCalledWith("event-1", { status: "FINALIZADA" });
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(expect.objectContaining({
      action: "MANUAL_DRAW_RECORDED",
      metadata: expect.objectContaining({ winnerOrderIds: [], winnersCount: 0 }),
    }));
  });

  it("el metadata de auditoría nunca contiene un BigInt crudo (blockNumber se convierte a string)", async () => {
    const eventDrawRepository = makeEventDrawRepository();
    const orderRepository = makeOrderRepository({ findApprovedByEventAndNumber: jest.fn().mockResolvedValue([{ id: "order-1" }]) });
    const eventRepository = makeEventRepository();
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new FinalizeEventDrawUseCase(eventDrawRepository, orderRepository, eventRepository, recordAuditEvent);

    await useCase.execute({
      eventId: "event-1", winningNumber: "07", method: "BLOCKCHAIN",
      blockNumber: 123n, blockHash: "0xabc", sha256Hash: "0xdigest",
      actorUserId: null, ip: null, userAgent: null,
    });

    const call = (recordAuditEvent.execute as jest.Mock).mock.calls[0][0];
    expect(() => JSON.stringify(call.metadata)).not.toThrow();
    expect(typeof call.metadata.blockNumber).toBe("string");
  });
});
```

- [x] **Step 2: Confirmar que falla**

Run: `cd apps/api && npx jest finalize-event-draw.use-case.spec.ts`
Expected: FAIL — `Cannot find module './finalize-event-draw.use-case'`.

- [x] **Step 3: Implementar**

```ts
// apps/api/src/modules/lottery/application/finalize-event-draw.use-case.ts
import { Inject, Injectable } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { EVENT_REPOSITORY, EventRepository } from "../../campaigns/domain/event.repository";
import { ORDER_REPOSITORY, OrderRepository } from "../../orders/domain/order.repository";
import { EVENT_DRAW_REPOSITORY, EventDrawRepository } from "../domain/event-draw.repository";

export interface FinalizeEventDrawInput {
  eventId: string;
  winningNumber: string;
  method: "BLOCKCHAIN" | "LOTTERY";
  blockNumber?: bigint;
  blockHash?: string;
  sha256Hash?: string;
  manualReference?: string;
  enteredByUserId?: string;
  actorUserId: string | null;
  ip: string | null;
  userAgent: string | null;
}

@Injectable()
export class FinalizeEventDrawUseCase {
  constructor(
    @Inject(EVENT_DRAW_REPOSITORY) private readonly eventDrawRepository: EventDrawRepository,
    @Inject(ORDER_REPOSITORY) private readonly orderRepository: OrderRepository,
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(input: FinalizeEventDrawInput): Promise<{ winnersCount: number }> {
    const numberAsInt = parseInt(input.winningNumber, 10);
    const winningOrders = await this.orderRepository.findApprovedByEventAndNumber(input.eventId, numberAsInt);
    const winnerOrderIds = winningOrders.map((o) => o.id);

    await this.eventDrawRepository.completeDraw(input.eventId, {
      winningNumber: input.winningNumber,
      blockNumber: input.blockNumber ?? null,
      blockHash: input.blockHash ?? null,
      sha256Hash: input.sha256Hash ?? null,
      manualReference: input.manualReference ?? null,
      enteredByUserId: input.enteredByUserId ?? null,
      winnerOrderIds,
    });

    await this.eventRepository.update(input.eventId, { status: "FINALIZADA" });

    await this.recordAuditEvent.execute({
      actorUserId: input.actorUserId,
      action: input.method === "BLOCKCHAIN" ? "DRAW_COMPLETED" : "MANUAL_DRAW_RECORDED",
      entityType: "Event",
      entityId: input.eventId,
      ip: input.ip,
      userAgent: input.userAgent,
      metadata: {
        winningNumber: input.winningNumber,
        blockNumber: input.blockNumber !== undefined ? input.blockNumber.toString() : null,
        blockHash: input.blockHash ?? null,
        sha256Hash: input.sha256Hash ?? null,
        manualReference: input.manualReference ?? null,
        winnerOrderIds,
        winnersCount: winnerOrderIds.length,
      },
    });

    return { winnersCount: winnerOrderIds.length };
  }
}
```

- [x] **Step 4: Confirmar que pasa**

Run: `npx jest finalize-event-draw.use-case.spec.ts`
Expected: PASS — los 4 tests en verde.

- [x] **Step 5: Commit**

```bash
git add apps/api/src/modules/lottery
git commit -m "feat: add FinalizeEventDrawUseCase shared between BLOCKCHAIN and LOTTERY closing"
```

---

### Task 9: `RunEventDrawUseCase` — un intento BLOCKCHAIN completo

**Files:**
- Create: `apps/api/src/modules/lottery/application/run-event-draw.use-case.ts`
- Test: `apps/api/src/modules/lottery/application/run-event-draw.use-case.spec.ts`

**Interfaces:**
- Consumes: `EventDrawRepository` (Tarea 5), `EventRepository.findById` (existente), `OrderRepository.existsApprovedByEvent`/`findApprovedByEventAndNumber` (Tarea 6), `BscRpcClient.getLatestFinalizedBlockCrossChecked` (Tarea 4), `computeWinningNumber` (Tarea 2), `FinalizeEventDrawUseCase` (Tarea 8), `RecordAuditEventUseCase` (existente).
- Produces: `RunEventDrawUseCase.execute(eventId: string): Promise<void>` — consumido por `EventDrawScheduler` (Tarea 11).

- [x] **Step 1: Escribir los tests que fallan**

```ts
// apps/api/src/modules/lottery/application/run-event-draw.use-case.spec.ts
import { EventDrawRepository } from "../domain/event-draw.repository";
import { EventRepository } from "../../campaigns/domain/event.repository";
import { OrderRepository } from "../../orders/domain/order.repository";
import { BscRpcClient } from "../../payments/infrastructure/bsc-rpc.client";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { FinalizeEventDrawUseCase } from "./finalize-event-draw.use-case";
import { RunEventDrawUseCase } from "./run-event-draw.use-case";

const baseEvent = {
  id: "event-1", campaignId: "campaign-1", name: "x", prizeDescription: "x", eventDate: new Date(),
  selectionMethod: "BLOCKCHAIN" as const, digitCount: 2, maxBuyersPerNumber: 3, numberPrice: 1,
  salesCutoffMinutes: 120, receivingWalletAddress: "0xWallet0000000000000000000000000000000",
  status: "ACTIVA" as const, createdAt: new Date(), updatedAt: new Date(),
};

function makeEventDrawRepository(overrides: Partial<jest.Mocked<EventDrawRepository>> = {}): jest.Mocked<EventDrawRepository> {
  return {
    claimAttempt: jest.fn().mockResolvedValue(true), findByEventId: jest.fn(),
    rescheduleWithoutProgress: jest.fn(), recordFailedAttempt: jest.fn(), completeDraw: jest.fn(), ...overrides,
  };
}

function makeEventRepository(overrides: Partial<jest.Mocked<EventRepository>> = {}): jest.Mocked<EventRepository> {
  return {
    create: jest.fn(), findById: jest.fn().mockResolvedValue(baseEvent), listByCampaign: jest.fn(),
    update: jest.fn(), updateReceivingWalletAddress: jest.fn(), findDueForBlockchainDraw: jest.fn(),
    delete: jest.fn(), ...overrides,
  };
}

function makeOrderRepository(overrides: Partial<jest.Mocked<OrderRepository>> = {}): jest.Mocked<OrderRepository> {
  return {
    reserveOrder: jest.fn(), findById: jest.fn(), findByAccessToken: jest.fn(), listByEvent: jest.fn(),
    existsByEvent: jest.fn(), existsApprovedByEvent: jest.fn().mockResolvedValue(true),
    findApprovedByEventAndNumber: jest.fn().mockResolvedValue([]),
    updateStatus: jest.fn(), listNumbersByEvent: jest.fn(), findExpiredReserved: jest.fn(), ...overrides,
  };
}

function makeBscRpcClient(overrides: Partial<jest.Mocked<BscRpcClient>> = {}): jest.Mocked<BscRpcClient> {
  return { getConfirmedTransfer: jest.fn(), getLatestFinalizedBlockCrossChecked: jest.fn(), ...overrides } as unknown as jest.Mocked<BscRpcClient>;
}

describe("RunEventDrawUseCase", () => {
  it("no hace nada si el claim falla (ya reclamado, o no toca todavía)", async () => {
    const eventDrawRepository = makeEventDrawRepository({ claimAttempt: jest.fn().mockResolvedValue(false) });
    const eventRepository = makeEventRepository();
    const orderRepository = makeOrderRepository();
    const bscRpcClient = makeBscRpcClient();
    const finalizeEventDraw = { execute: jest.fn() } as unknown as FinalizeEventDrawUseCase;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new RunEventDrawUseCase(eventDrawRepository, eventRepository, orderRepository, bscRpcClient, finalizeEventDraw, recordAuditEvent);

    await useCase.execute("event-1");

    expect(eventRepository.findById).not.toHaveBeenCalled();
  });

  it("no hace nada si el evento ya no está ACTIVA", async () => {
    const eventDrawRepository = makeEventDrawRepository();
    const eventRepository = makeEventRepository({ findById: jest.fn().mockResolvedValue({ ...baseEvent, status: "CANCELADA" }) });
    const orderRepository = makeOrderRepository();
    const bscRpcClient = makeBscRpcClient();
    const finalizeEventDraw = { execute: jest.fn() } as unknown as FinalizeEventDrawUseCase;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new RunEventDrawUseCase(eventDrawRepository, eventRepository, orderRepository, bscRpcClient, finalizeEventDraw, recordAuditEvent);

    await useCase.execute("event-1");

    expect(bscRpcClient.getLatestFinalizedBlockCrossChecked).not.toHaveBeenCalled();
  });

  it("sin ninguna orden APROBADA: salta la llamada RPC y reprograma sin incrementar attemptCount", async () => {
    const eventDrawRepository = makeEventDrawRepository();
    const eventRepository = makeEventRepository();
    const orderRepository = makeOrderRepository({ existsApprovedByEvent: jest.fn().mockResolvedValue(false) });
    const bscRpcClient = makeBscRpcClient();
    const finalizeEventDraw = { execute: jest.fn() } as unknown as FinalizeEventDrawUseCase;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new RunEventDrawUseCase(eventDrawRepository, eventRepository, orderRepository, bscRpcClient, finalizeEventDraw, recordAuditEvent);

    await useCase.execute("event-1");

    expect(bscRpcClient.getLatestFinalizedBlockCrossChecked).not.toHaveBeenCalled();
    expect(eventDrawRepository.rescheduleWithoutProgress).toHaveBeenCalledWith("event-1", expect.any(Date));
    expect(eventDrawRepository.recordFailedAttempt).not.toHaveBeenCalled();
  });

  it("anomaly: reprograma, audita DRAW_PROVIDER_ANOMALY, no incrementa attemptCount", async () => {
    const eventDrawRepository = makeEventDrawRepository();
    const eventRepository = makeEventRepository();
    const orderRepository = makeOrderRepository();
    const bscRpcClient = makeBscRpcClient({
      getLatestFinalizedBlockCrossChecked: jest.fn().mockResolvedValue({ kind: "anomaly", ankrSummary: "a", chainstackSummary: "b" }),
    });
    const finalizeEventDraw = { execute: jest.fn() } as unknown as FinalizeEventDrawUseCase;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new RunEventDrawUseCase(eventDrawRepository, eventRepository, orderRepository, bscRpcClient, finalizeEventDraw, recordAuditEvent);

    await useCase.execute("event-1");

    expect(eventDrawRepository.rescheduleWithoutProgress).toHaveBeenCalledWith("event-1", expect.any(Date));
    expect(eventDrawRepository.recordFailedAttempt).not.toHaveBeenCalled();
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(expect.objectContaining({ action: "DRAW_PROVIDER_ANOMALY" }));
  });

  it("unavailable: reprograma, audita DRAW_RPC_UNAVAILABLE", async () => {
    const eventDrawRepository = makeEventDrawRepository();
    const eventRepository = makeEventRepository();
    const orderRepository = makeOrderRepository();
    const bscRpcClient = makeBscRpcClient({
      getLatestFinalizedBlockCrossChecked: jest.fn().mockResolvedValue({ kind: "unavailable" }),
    });
    const finalizeEventDraw = { execute: jest.fn() } as unknown as FinalizeEventDrawUseCase;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new RunEventDrawUseCase(eventDrawRepository, eventRepository, orderRepository, bscRpcClient, finalizeEventDraw, recordAuditEvent);

    await useCase.execute("event-1");

    expect(recordAuditEvent.execute).toHaveBeenCalledWith(expect.objectContaining({ action: "DRAW_RPC_UNAVAILABLE" }));
  });

  it("bloque consultado, nadie tenía el número calculado: recordFailedAttempt (attemptCount++) + DRAW_NO_WINNER", async () => {
    const eventDrawRepository = makeEventDrawRepository();
    const eventRepository = makeEventRepository();
    const orderRepository = makeOrderRepository({ findApprovedByEventAndNumber: jest.fn().mockResolvedValue([]) });
    const bscRpcClient = makeBscRpcClient({
      getLatestFinalizedBlockCrossChecked: jest.fn().mockResolvedValue({ kind: "confirmed", blockNumber: 100n, blockHash: "0xhash" }),
    });
    const finalizeEventDraw = { execute: jest.fn() } as unknown as FinalizeEventDrawUseCase;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new RunEventDrawUseCase(eventDrawRepository, eventRepository, orderRepository, bscRpcClient, finalizeEventDraw, recordAuditEvent);

    await useCase.execute("event-1");

    expect(eventDrawRepository.recordFailedAttempt).toHaveBeenCalledWith(
      "event-1",
      expect.objectContaining({ blockNumber: 100n, blockHash: "0xhash" }),
      expect.any(Date),
    );
    expect(finalizeEventDraw.execute).not.toHaveBeenCalled();
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(expect.objectContaining({ action: "DRAW_NO_WINNER" }));
  });

  it("hay ganador: llama a FinalizeEventDrawUseCase con la evidencia completa, sin reprogramar", async () => {
    const eventDrawRepository = makeEventDrawRepository();
    const eventRepository = makeEventRepository();
    const orderRepository = makeOrderRepository({ findApprovedByEventAndNumber: jest.fn().mockResolvedValue([{ id: "order-1" }]) });
    const bscRpcClient = makeBscRpcClient({
      getLatestFinalizedBlockCrossChecked: jest.fn().mockResolvedValue({ kind: "confirmed", blockNumber: 100n, blockHash: "0xhash" }),
    });
    const finalizeEventDraw = { execute: jest.fn() } as unknown as FinalizeEventDrawUseCase;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new RunEventDrawUseCase(eventDrawRepository, eventRepository, orderRepository, bscRpcClient, finalizeEventDraw, recordAuditEvent);

    await useCase.execute("event-1");

    expect(finalizeEventDraw.execute).toHaveBeenCalledWith(expect.objectContaining({
      eventId: "event-1", method: "BLOCKCHAIN", blockNumber: 100n, blockHash: "0xhash",
    }));
    expect(eventDrawRepository.rescheduleWithoutProgress).not.toHaveBeenCalled();
    expect(eventDrawRepository.recordFailedAttempt).not.toHaveBeenCalled();
  });
});
```

- [x] **Step 2: Confirmar que falla**

Run: `cd apps/api && npx jest run-event-draw.use-case.spec.ts`
Expected: FAIL — `Cannot find module './run-event-draw.use-case'`.

- [x] **Step 3: Implementar**

```ts
// apps/api/src/modules/lottery/application/run-event-draw.use-case.ts
import { Injectable, Inject } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { EVENT_REPOSITORY, EventRepository } from "../../campaigns/domain/event.repository";
import { ORDER_REPOSITORY, OrderRepository } from "../../orders/domain/order.repository";
import { BscRpcClient } from "../../payments/infrastructure/bsc-rpc.client";
import { computeWinningNumber } from "../domain/draw-formula";
import { EVENT_DRAW_REPOSITORY, EventDrawRepository } from "../domain/event-draw.repository";
import { FinalizeEventDrawUseCase } from "./finalize-event-draw.use-case";

const RETRY_DELAY_MS = 20 * 60_000; // VERIXC.docx §18, literal — no es la propia decisión del equipo

@Injectable()
export class RunEventDrawUseCase {
  constructor(
    @Inject(EVENT_DRAW_REPOSITORY) private readonly eventDrawRepository: EventDrawRepository,
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
    @Inject(ORDER_REPOSITORY) private readonly orderRepository: OrderRepository,
    private readonly bscRpcClient: BscRpcClient,
    private readonly finalizeEventDraw: FinalizeEventDrawUseCase,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(eventId: string): Promise<void> {
    const now = new Date();
    const claimed = await this.eventDrawRepository.claimAttempt(eventId, now);
    if (!claimed) return;

    const event = await this.eventRepository.findById(eventId);
    if (!event || event.status !== "ACTIVA") return;

    const nextAttemptAt = new Date(now.getTime() + RETRY_DELAY_MS);

    const hasApprovedOrder = await this.orderRepository.existsApprovedByEvent(eventId);
    if (!hasApprovedOrder) {
      await this.eventDrawRepository.rescheduleWithoutProgress(eventId, nextAttemptAt);
      return;
    }

    const blockResult = await this.bscRpcClient.getLatestFinalizedBlockCrossChecked();

    if (blockResult.kind === "anomaly") {
      await this.eventDrawRepository.rescheduleWithoutProgress(eventId, nextAttemptAt);
      await this.recordAuditEvent.execute({
        actorUserId: null, action: "DRAW_PROVIDER_ANOMALY", entityType: "Event", entityId: eventId,
        ip: null, userAgent: null,
        metadata: { ankrSummary: blockResult.ankrSummary, chainstackSummary: blockResult.chainstackSummary },
      });
      return;
    }

    if (blockResult.kind === "unavailable") {
      await this.eventDrawRepository.rescheduleWithoutProgress(eventId, nextAttemptAt);
      await this.recordAuditEvent.execute({
        actorUserId: null, action: "DRAW_RPC_UNAVAILABLE", entityType: "Event", entityId: eventId,
        ip: null, userAgent: null,
      });
      return;
    }

    const { winningNumber, sha256Hash } = computeWinningNumber(blockResult.blockHash, eventId, event.digitCount);
    const numberAsInt = parseInt(winningNumber, 10);
    const winningOrders = await this.orderRepository.findApprovedByEventAndNumber(eventId, numberAsInt);

    if (winningOrders.length === 0) {
      await this.eventDrawRepository.recordFailedAttempt(
        eventId,
        { blockNumber: blockResult.blockNumber, blockHash: blockResult.blockHash, computedNumber: winningNumber },
        nextAttemptAt,
      );
      await this.recordAuditEvent.execute({
        actorUserId: null, action: "DRAW_NO_WINNER", entityType: "Event", entityId: eventId,
        ip: null, userAgent: null,
        metadata: {
          blockNumber: blockResult.blockNumber.toString(), blockHash: blockResult.blockHash,
          computedNumber: winningNumber, sha256Hash,
        },
      });
      return;
    }

    await this.finalizeEventDraw.execute({
      eventId, winningNumber, method: "BLOCKCHAIN",
      blockNumber: blockResult.blockNumber, blockHash: blockResult.blockHash, sha256Hash,
      actorUserId: null, ip: null, userAgent: null,
    });
  }
}
```

- [x] **Step 4: Confirmar que pasa**

Run: `npx jest run-event-draw.use-case.spec.ts`
Expected: PASS — los 7 tests en verde.

- [x] **Step 5: Commit**

```bash
git add apps/api/src/modules/lottery
git commit -m "feat: add RunEventDrawUseCase (automatic BLOCKCHAIN draw attempt)"
```

---

### Task 10: `RecordManualDrawResultUseCase` — registro manual LOTTERY

**Files:**
- Modify: `apps/api/src/modules/lottery/domain/event-draw.repository.ts`
- Modify: `apps/api/src/modules/lottery/infrastructure/prisma-event-draw.repository.ts`
- Modify: `apps/api/src/modules/lottery/infrastructure/prisma-event-draw.repository.integration-spec.ts`
- Create: `apps/api/src/modules/lottery/application/record-manual-draw-result.use-case.ts`
- Test: `apps/api/src/modules/lottery/application/record-manual-draw-result.use-case.spec.ts`

**Interfaces:**
- Consumes: `EventRepository.findById` (existente), `EventDrawRepository` (Tarea 5, extendida aquí con `ensureExistsForManualEntry`), `FinalizeEventDrawUseCase` (Tarea 8).
- Produces: `RecordManualDrawResultUseCase.execute(input): Promise<{ winnersCount: number }>` — consumido por `EventDrawController` (Tarea 12).

- [x] **Step 1: Extender `EventDrawRepository` — `ensureExistsForManualEntry`**

En `apps/api/src/modules/lottery/domain/event-draw.repository.ts`, agregar a la interfaz:

```ts
  // LOTTERY: garantiza que exista la fila antes del registro manual — a
  // diferencia de BLOCKCHAIN (claimAttempt), aquí no hay scheduler que la
  // reclame antes; el propio caso de uso manual la crea en su primer uso.
  // Idempotente (upsert por eventId, que es @unique).
  ensureExistsForManualEntry(eventId: string): Promise<void>;
```

En `apps/api/src/modules/lottery/infrastructure/prisma-event-draw.repository.ts`, implementar:

```ts
  async ensureExistsForManualEntry(eventId: string): Promise<void> {
    await this.prisma.eventDraw.upsert({
      where: { eventId },
      create: { eventId, method: "LOTTERY", status: "PENDIENTE" },
      update: {},
    });
  }
```

Agregar un test de integración en `prisma-event-draw.repository.integration-spec.ts`:

```ts
  it("ensureExistsForManualEntry crea la fila LOTTERY solo si no existe, es idempotente", async () => {
    const event = await createActiveBlockchainEvent(); // método/nombre reutilizado solo por la fixture, el method real que se guarda es LOTTERY

    await repository.ensureExistsForManualEntry(event.id);
    await repository.ensureExistsForManualEntry(event.id);

    const draw = await prisma.eventDraw.findUnique({ where: { eventId: event.id } });
    expect(draw).not.toBeNull();
    expect(draw!.method).toBe("LOTTERY");
    const count = await prisma.eventDraw.count({ where: { eventId: event.id } });
    expect(count).toBe(1);
  });
```

Run: `cd apps/api && set -a && source ../../.env && set +a && npx jest prisma-event-draw.repository.integration-spec.ts`
Expected: primero FAIL (`ensureExistsForManualEntry is not a function`), luego PASS tras implementar.

- [x] **Step 2: Escribir los tests que fallan para `RecordManualDrawResultUseCase`**

```ts
// apps/api/src/modules/lottery/application/record-manual-draw-result.use-case.spec.ts
import { ConflictException, NotFoundException, BadRequestException } from "@nestjs/common";
import { EventDrawRepository } from "../domain/event-draw.repository";
import { EventRepository } from "../../campaigns/domain/event.repository";
import { FinalizeEventDrawUseCase } from "./finalize-event-draw.use-case";
import { RecordManualDrawResultUseCase } from "./record-manual-draw-result.use-case";

const baseEvent = {
  id: "event-1", campaignId: "campaign-1", name: "x", prizeDescription: "x",
  eventDate: new Date(Date.now() - 60_000), selectionMethod: "LOTTERY" as const, digitCount: 2,
  maxBuyersPerNumber: 3, numberPrice: 1, salesCutoffMinutes: 120, receivingWalletAddress: null,
  status: "ACTIVA" as const, createdAt: new Date(), updatedAt: new Date(),
};

function makeEventRepository(overrides: Partial<jest.Mocked<EventRepository>> = {}): jest.Mocked<EventRepository> {
  return {
    create: jest.fn(), findById: jest.fn().mockResolvedValue(baseEvent), listByCampaign: jest.fn(),
    update: jest.fn(), updateReceivingWalletAddress: jest.fn(), findDueForBlockchainDraw: jest.fn(),
    delete: jest.fn(), ...overrides,
  };
}

function makeEventDrawRepository(overrides: Partial<jest.Mocked<EventDrawRepository>> = {}): jest.Mocked<EventDrawRepository> {
  return {
    claimAttempt: jest.fn(), findByEventId: jest.fn().mockResolvedValue(null),
    rescheduleWithoutProgress: jest.fn(), recordFailedAttempt: jest.fn(), completeDraw: jest.fn(),
    ensureExistsForManualEntry: jest.fn(), ...overrides,
  };
}

describe("RecordManualDrawResultUseCase", () => {
  it("rechaza con ConflictException si el evento no usa selectionMethod LOTTERY", async () => {
    const eventRepository = makeEventRepository({ findById: jest.fn().mockResolvedValue({ ...baseEvent, selectionMethod: "BLOCKCHAIN" }) });
    const eventDrawRepository = makeEventDrawRepository();
    const finalizeEventDraw = { execute: jest.fn() } as unknown as FinalizeEventDrawUseCase;
    const useCase = new RecordManualDrawResultUseCase(eventRepository, eventDrawRepository, finalizeEventDraw);

    await expect(useCase.execute({
      campaignId: "campaign-1", eventId: "event-1", winningNumber: "07", reference: "ref",
      actorUserId: "admin-1", ip: null, userAgent: null,
    })).rejects.toThrow(ConflictException);
  });

  it("lanza NotFoundException si el evento pertenece a otra campaña", async () => {
    const eventRepository = makeEventRepository({ findById: jest.fn().mockResolvedValue({ ...baseEvent, campaignId: "otra" }) });
    const eventDrawRepository = makeEventDrawRepository();
    const finalizeEventDraw = { execute: jest.fn() } as unknown as FinalizeEventDrawUseCase;
    const useCase = new RecordManualDrawResultUseCase(eventRepository, eventDrawRepository, finalizeEventDraw);

    await expect(useCase.execute({
      campaignId: "campaign-1", eventId: "event-1", winningNumber: "07", reference: "ref",
      actorUserId: "admin-1", ip: null, userAgent: null,
    })).rejects.toThrow(NotFoundException);
  });

  it("rechaza con ConflictException si el evento no está ACTIVA", async () => {
    const eventRepository = makeEventRepository({ findById: jest.fn().mockResolvedValue({ ...baseEvent, status: "BORRADOR" }) });
    const eventDrawRepository = makeEventDrawRepository();
    const finalizeEventDraw = { execute: jest.fn() } as unknown as FinalizeEventDrawUseCase;
    const useCase = new RecordManualDrawResultUseCase(eventRepository, eventDrawRepository, finalizeEventDraw);

    await expect(useCase.execute({
      campaignId: "campaign-1", eventId: "event-1", winningNumber: "07", reference: "ref",
      actorUserId: "admin-1", ip: null, userAgent: null,
    })).rejects.toThrow(ConflictException);
  });

  it("rechaza con ConflictException si aún no llega eventDate", async () => {
    const eventRepository = makeEventRepository({ findById: jest.fn().mockResolvedValue({ ...baseEvent, eventDate: new Date(Date.now() + 60 * 60_000) }) });
    const eventDrawRepository = makeEventDrawRepository();
    const finalizeEventDraw = { execute: jest.fn() } as unknown as FinalizeEventDrawUseCase;
    const useCase = new RecordManualDrawResultUseCase(eventRepository, eventDrawRepository, finalizeEventDraw);

    await expect(useCase.execute({
      campaignId: "campaign-1", eventId: "event-1", winningNumber: "07", reference: "ref",
      actorUserId: "admin-1", ip: null, userAgent: null,
    })).rejects.toThrow(ConflictException);
  });

  it("rechaza con BadRequestException si winningNumber no tiene exactamente digitCount dígitos", async () => {
    const eventRepository = makeEventRepository(); // digitCount: 2
    const eventDrawRepository = makeEventDrawRepository();
    const finalizeEventDraw = { execute: jest.fn() } as unknown as FinalizeEventDrawUseCase;
    const useCase = new RecordManualDrawResultUseCase(eventRepository, eventDrawRepository, finalizeEventDraw);

    await expect(useCase.execute({
      campaignId: "campaign-1", eventId: "event-1", winningNumber: "7", reference: "ref",
      actorUserId: "admin-1", ip: null, userAgent: null,
    })).rejects.toThrow(BadRequestException);
  });

  it("rechaza con ConflictException si el sorteo ya está COMPLETADO — inmutable", async () => {
    const eventRepository = makeEventRepository();
    const eventDrawRepository = makeEventDrawRepository({
      findByEventId: jest.fn().mockResolvedValue({ status: "COMPLETADO" }),
    });
    const finalizeEventDraw = { execute: jest.fn() } as unknown as FinalizeEventDrawUseCase;
    const useCase = new RecordManualDrawResultUseCase(eventRepository, eventDrawRepository, finalizeEventDraw);

    await expect(useCase.execute({
      campaignId: "campaign-1", eventId: "event-1", winningNumber: "07", reference: "ref",
      actorUserId: "admin-1", ip: null, userAgent: null,
    })).rejects.toThrow(ConflictException);
    expect(finalizeEventDraw.execute).not.toHaveBeenCalled();
  });

  it("éxito: asegura la fila, y llama a FinalizeEventDrawUseCase con method LOTTERY y la referencia", async () => {
    const eventRepository = makeEventRepository();
    const eventDrawRepository = makeEventDrawRepository();
    const finalizeEventDraw = { execute: jest.fn().mockResolvedValue({ winnersCount: 1 }) } as unknown as FinalizeEventDrawUseCase;
    const useCase = new RecordManualDrawResultUseCase(eventRepository, eventDrawRepository, finalizeEventDraw);

    const result = await useCase.execute({
      campaignId: "campaign-1", eventId: "event-1", winningNumber: "07", reference: "Lotería Nacional, sorteo #123",
      actorUserId: "admin-1", ip: "127.0.0.1", userAgent: "test",
    });

    expect(result).toEqual({ winnersCount: 1 });
    expect(eventDrawRepository.ensureExistsForManualEntry).toHaveBeenCalledWith("event-1");
    expect(finalizeEventDraw.execute).toHaveBeenCalledWith(expect.objectContaining({
      eventId: "event-1", winningNumber: "07", method: "LOTTERY",
      manualReference: "Lotería Nacional, sorteo #123", enteredByUserId: "admin-1",
      actorUserId: "admin-1", ip: "127.0.0.1", userAgent: "test",
    }));
  });
});
```

- [x] **Step 3: Confirmar que falla**

Run: `npx jest record-manual-draw-result.use-case.spec.ts`
Expected: FAIL — `Cannot find module './record-manual-draw-result.use-case'`.

- [x] **Step 4: Implementar**

```ts
// apps/api/src/modules/lottery/application/record-manual-draw-result.use-case.ts
import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { EVENT_REPOSITORY, EventRepository } from "../../campaigns/domain/event.repository";
import { EVENT_DRAW_REPOSITORY, EventDrawRepository } from "../domain/event-draw.repository";
import { FinalizeEventDrawUseCase } from "./finalize-event-draw.use-case";

export interface RecordManualDrawResultInput {
  campaignId: string;
  eventId: string;
  winningNumber: string;
  reference: string;
  actorUserId: string;
  ip: string | null;
  userAgent: string | null;
}

@Injectable()
export class RecordManualDrawResultUseCase {
  constructor(
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
    @Inject(EVENT_DRAW_REPOSITORY) private readonly eventDrawRepository: EventDrawRepository,
    private readonly finalizeEventDraw: FinalizeEventDrawUseCase,
  ) {}

  async execute(input: RecordManualDrawResultInput): Promise<{ winnersCount: number }> {
    const event = await this.eventRepository.findById(input.eventId);
    if (!event || event.campaignId !== input.campaignId) throw new NotFoundException("evento no encontrado");
    if (event.selectionMethod !== "LOTTERY") {
      throw new ConflictException("este evento no usa selección por lotería oficial");
    }
    if (event.status !== "ACTIVA") throw new ConflictException("el evento debe estar ACTIVA");
    if (new Date() < event.eventDate) {
      throw new ConflictException("no se puede registrar el resultado antes de la fecha del evento");
    }
    if (!/^\d+$/.test(input.winningNumber) || input.winningNumber.length !== event.digitCount) {
      throw new BadRequestException(`winningNumber debe tener exactamente ${event.digitCount} dígitos`);
    }

    const existingDraw = await this.eventDrawRepository.findByEventId(input.eventId);
    if (existingDraw?.status === "COMPLETADO") {
      throw new ConflictException("el sorteo de este evento ya fue registrado y no puede modificarse");
    }

    await this.eventDrawRepository.ensureExistsForManualEntry(input.eventId);

    return this.finalizeEventDraw.execute({
      eventId: input.eventId,
      winningNumber: input.winningNumber,
      method: "LOTTERY",
      manualReference: input.reference,
      enteredByUserId: input.actorUserId,
      actorUserId: input.actorUserId,
      ip: input.ip,
      userAgent: input.userAgent,
    });
  }
}
```

- [x] **Step 5: Confirmar que pasa**

Run: `npx jest record-manual-draw-result.use-case.spec.ts`
Expected: PASS — los 7 tests en verde.

- [x] **Step 6: Commit**

```bash
git add apps/api/src/modules/lottery
git commit -m "feat: add RecordManualDrawResultUseCase for LOTTERY manual entry"
```

---

## Fase 6 — Scheduler y wiring del módulo

### Task 11: `EventDrawScheduler` + `lottery.module.ts` + registro en `AppModule`

**Files:**
- Create: `apps/api/src/modules/lottery/infrastructure/event-draw.scheduler.ts`
- Test: `apps/api/src/modules/lottery/infrastructure/event-draw.scheduler.spec.ts`
- Create: `apps/api/src/modules/lottery/lottery.module.ts`
- Modify: `apps/api/src/app.module.ts`

**Interfaces:**
- Consumes: `EventRepository.findDueForBlockchainDraw` (Tarea 7), `RunEventDrawUseCase` (Tarea 9).
- Produces: `EventDrawScheduler` corriendo cada minuto (`@Cron(CronExpression.EVERY_MINUTE)`) dentro de `LotteryModule`, registrado en `AppModule`. `lottery.module.ts` se extiende en la Tarea 12 con `controllers: [EventDrawController]` — en esta tarea queda sin controllers (arranca igual, NestJS no lo exige).

- [x] **Step 1: Escribir el test que falla**

```ts
// apps/api/src/modules/lottery/infrastructure/event-draw.scheduler.spec.ts
import { EventRepository } from "../../campaigns/domain/event.repository";
import { RunEventDrawUseCase } from "../application/run-event-draw.use-case";
import { EventDrawScheduler } from "./event-draw.scheduler";

function makeEventRepository(overrides: Partial<jest.Mocked<EventRepository>> = {}): jest.Mocked<EventRepository> {
  return {
    create: jest.fn(), findById: jest.fn(), listByCampaign: jest.fn(), update: jest.fn(),
    updateReceivingWalletAddress: jest.fn(), findDueForBlockchainDraw: jest.fn().mockResolvedValue([]),
    delete: jest.fn(), ...overrides,
  };
}

describe("EventDrawScheduler", () => {
  it("llama a RunEventDrawUseCase por cada evento due, uno por uno", async () => {
    const eventRepository = makeEventRepository({
      findDueForBlockchainDraw: jest.fn().mockResolvedValue([{ id: "event-1" }, { id: "event-2" }]),
    });
    const runEventDraw = { execute: jest.fn().mockResolvedValue(undefined) } as unknown as RunEventDrawUseCase;
    const scheduler = new EventDrawScheduler(runEventDraw, eventRepository);

    await scheduler.sweep();

    expect(runEventDraw.execute).toHaveBeenCalledWith("event-1");
    expect(runEventDraw.execute).toHaveBeenCalledWith("event-2");
    expect(runEventDraw.execute).toHaveBeenCalledTimes(2);
  });

  it("aísla errores por evento: si uno falla, los demás igual se procesan", async () => {
    const eventRepository = makeEventRepository({
      findDueForBlockchainDraw: jest.fn().mockResolvedValue([{ id: "event-1" }, { id: "event-2" }]),
    });
    const runEventDraw = {
      execute: jest.fn()
        .mockRejectedValueOnce(new Error("RPC caído"))
        .mockResolvedValueOnce(undefined),
    } as unknown as RunEventDrawUseCase;
    const scheduler = new EventDrawScheduler(runEventDraw, eventRepository);

    await expect(scheduler.sweep()).resolves.not.toThrow();

    expect(runEventDraw.execute).toHaveBeenCalledTimes(2);
  });
});
```

- [x] **Step 2: Confirmar que falla**

Run: `cd apps/api && npx jest event-draw.scheduler.spec.ts`
Expected: FAIL — `Cannot find module './event-draw.scheduler'`.

- [x] **Step 3: Implementar**

```ts
// apps/api/src/modules/lottery/infrastructure/event-draw.scheduler.ts
import { Inject, Injectable } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import { EVENT_REPOSITORY, EventRepository } from "../../campaigns/domain/event.repository";
import { RunEventDrawUseCase } from "../application/run-event-draw.use-case";

@Injectable()
export class EventDrawScheduler {
  constructor(
    private readonly runEventDraw: RunEventDrawUseCase,
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
  ) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async sweep(): Promise<void> {
    const candidates = await this.eventRepository.findDueForBlockchainDraw(new Date());
    for (const event of candidates) {
      try {
        await this.runEventDraw.execute(event.id);
      } catch (error) {
        // Aislamiento por evento — a diferencia de ExpireOrdersScheduler
        // (Módulo 3), aquí un RPC caído en un evento no debe frenar el
        // procesamiento de los demás en el mismo tick (mayor riesgo real).
        console.error(`Error procesando sorteo del evento ${event.id}:`, error);
      }
    }
  }
}
```

- [x] **Step 4: Confirmar que pasa**

Run: `npx jest event-draw.scheduler.spec.ts`
Expected: PASS — los 2 tests en verde.

- [x] **Step 5: Crear `lottery.module.ts`**

```ts
// apps/api/src/modules/lottery/lottery.module.ts
import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module";
import { CampaignsModule } from "../campaigns/campaigns.module";
import { OrdersModule } from "../orders/orders.module";
import { PaymentsModule } from "../payments/payments.module";
import { EVENT_DRAW_REPOSITORY } from "./domain/event-draw.repository";
import { PrismaEventDrawRepository } from "./infrastructure/prisma-event-draw.repository";
import { EventDrawScheduler } from "./infrastructure/event-draw.scheduler";
import { FinalizeEventDrawUseCase } from "./application/finalize-event-draw.use-case";
import { RunEventDrawUseCase } from "./application/run-event-draw.use-case";
import { RecordManualDrawResultUseCase } from "./application/record-manual-draw-result.use-case";

@Module({
  imports: [AuditModule, CampaignsModule, OrdersModule, PaymentsModule],
  providers: [
    { provide: EVENT_DRAW_REPOSITORY, useClass: PrismaEventDrawRepository },
    EventDrawScheduler,
    FinalizeEventDrawUseCase,
    RunEventDrawUseCase,
    RecordManualDrawResultUseCase,
  ],
})
export class LotteryModule {}
```

(Sin `forwardRef` en ningún import — `LotteryModule` depende de `CampaignsModule`/`OrdersModule`/`PaymentsModule` de forma unidireccional, ver Global Constraints. `BscRpcClient` llega a `RunEventDrawUseCase` a través de `PaymentsModule` ya exportándolo, Tarea 4 — no necesita un provider propio aquí.)

- [x] **Step 6: Registrar `LotteryModule` en `AppModule`**

En `apps/api/src/app.module.ts`, agregar el import y sumarlo al arreglo `imports`, después de `PaymentsModule`:

```ts
import { LotteryModule } from "./modules/lottery/lottery.module";
```

```ts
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
    LotteryModule,
  ],
```

- [x] **Step 7: Confirmar que la app arranca sin errores**

Run (con Postgres corriendo):
```bash
set -a && source ../../.env && set +a && npx nest start > /tmp/verixc-boot-check.log 2>&1 &
sleep 6
curl -s -o /dev/null -w "status: %{http_code}\n" http://localhost:3000/health
grep -i "LotteryModule\|Error\|Cannot resolve" /tmp/verixc-boot-check.log
kill %1
```
Expected: `status: 200`, y el log contiene `LotteryModule dependencies initialized` sin ninguna línea de error — confirma que `LotteryModule` resuelve todas sus dependencias (incluida `BscRpcClient` vía `PaymentsModule` exportado) sin errores de DI al arrancar.

**Corrección real encontrada al ejecutar esta tarea:** `node dist/apps/api/src/main.js` (el comando originalmente planeado) falla con `Cannot find module '@verixc/shared'` — el `dist/` compilado no resuelve el paquete del workspace pnpm cuando se invoca `node` directo, a diferencia de `npx nest start`, que sí lo resuelve correctamente (mismo comando ya usado como `npm run dev` en este proyecto). Usar siempre `npx nest start` para este chequeo, nunca invocar `main.js` compilado directo.

- [x] **Step 8: Commit**

```bash
git add apps/api/src/modules/lottery apps/api/src/app.module.ts
git commit -m "feat: add EventDrawScheduler and wire LotteryModule into AppModule"
```

---

### Task 12: `EventDrawController` — endpoint manual LOTTERY + lectura, con e2e reales

**Files:**
- Create: `apps/api/src/modules/lottery/application/get-event-draw.use-case.ts`
- Test: `apps/api/src/modules/lottery/application/get-event-draw.use-case.spec.ts`
- Create: `apps/api/src/modules/lottery/presentation/event-draw.controller.ts`
- Test: `apps/api/src/modules/lottery/presentation/event-draw.e2e-spec.ts`
- Modify: `apps/api/src/modules/lottery/lottery.module.ts`

**Interfaces:**
- Consumes: `EventDrawRepository.findByEventId` (Tarea 5), `RecordManualDrawResultUseCase` (Tarea 10), `StepUpGuard`/`JwtAuthGuard`/`RolesGuard` (Módulo 1, ya existentes).
- Produces: `PATCH /campaigns/:campaignId/events/:eventId/draw/manual`, `GET /campaigns/:campaignId/events/:eventId/draw`.

- [x] **Step 1: `GetEventDrawUseCase` — test que falla**

```ts
// apps/api/src/modules/lottery/application/get-event-draw.use-case.spec.ts
import { NotFoundException } from "@nestjs/common";
import { EventRepository } from "../../campaigns/domain/event.repository";
import { EventDrawRepository } from "../domain/event-draw.repository";
import { GetEventDrawUseCase } from "./get-event-draw.use-case";

const baseEvent = {
  id: "event-1", campaignId: "campaign-1", name: "x", prizeDescription: "x", eventDate: new Date(),
  selectionMethod: "LOTTERY" as const, digitCount: 2, maxBuyersPerNumber: 1, numberPrice: 1,
  salesCutoffMinutes: 120, receivingWalletAddress: null, status: "ACTIVA" as const,
  createdAt: new Date(), updatedAt: new Date(),
};

function makeEventRepository(overrides = {}): jest.Mocked<EventRepository> {
  return {
    create: jest.fn(), findById: jest.fn().mockResolvedValue(baseEvent), listByCampaign: jest.fn(),
    update: jest.fn(), updateReceivingWalletAddress: jest.fn(), findDueForBlockchainDraw: jest.fn(),
    delete: jest.fn(), ...overrides,
  } as jest.Mocked<EventRepository>;
}

function makeEventDrawRepository(overrides = {}): jest.Mocked<EventDrawRepository> {
  return {
    claimAttempt: jest.fn(), findByEventId: jest.fn().mockResolvedValue(null),
    rescheduleWithoutProgress: jest.fn(), recordFailedAttempt: jest.fn(), completeDraw: jest.fn(),
    ensureExistsForManualEntry: jest.fn(), ...overrides,
  } as jest.Mocked<EventDrawRepository>;
}

describe("GetEventDrawUseCase", () => {
  it("lanza NotFoundException si el evento no pertenece a la campaña", async () => {
    const eventRepository = makeEventRepository({ findById: jest.fn().mockResolvedValue({ ...baseEvent, campaignId: "otra" }) });
    const eventDrawRepository = makeEventDrawRepository();
    const useCase = new GetEventDrawUseCase(eventRepository, eventDrawRepository);

    await expect(useCase.execute("campaign-1", "event-1")).rejects.toThrow(NotFoundException);
  });

  it("devuelve null si todavía no existe ningún EventDraw para el evento", async () => {
    const eventRepository = makeEventRepository();
    const eventDrawRepository = makeEventDrawRepository();
    const useCase = new GetEventDrawUseCase(eventRepository, eventDrawRepository);

    const result = await useCase.execute("campaign-1", "event-1");

    expect(result).toBeNull();
  });
});
```

Run: `cd apps/api && npx jest get-event-draw.use-case.spec.ts` → FAIL, luego implementar:

```ts
// apps/api/src/modules/lottery/application/get-event-draw.use-case.ts
import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { EVENT_REPOSITORY, EventRepository } from "../../campaigns/domain/event.repository";
import { EventDraw } from "../domain/event-draw";
import { EVENT_DRAW_REPOSITORY, EventDrawRepository } from "../domain/event-draw.repository";

@Injectable()
export class GetEventDrawUseCase {
  constructor(
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
    @Inject(EVENT_DRAW_REPOSITORY) private readonly eventDrawRepository: EventDrawRepository,
  ) {}

  async execute(campaignId: string, eventId: string): Promise<EventDraw | null> {
    const event = await this.eventRepository.findById(eventId);
    if (!event || event.campaignId !== campaignId) throw new NotFoundException("evento no encontrado");
    return this.eventDrawRepository.findByEventId(eventId);
  }
}
```

Run: `npx jest get-event-draw.use-case.spec.ts` → PASS.

- [x] **Step 2: `EventDrawController` + DTOs**

```ts
// apps/api/src/modules/lottery/presentation/event-draw.controller.ts
import { Body, Controller, Get, Headers, Ip, Param, Patch, UseGuards } from "@nestjs/common";
import { IsNotEmpty, IsString, Matches } from "class-validator";
import { Role } from "@verixc/shared";
import { CurrentUser, AuthenticatedUser } from "../../auth/presentation/current-user.decorator";
import { JwtAuthGuard } from "../../auth/presentation/jwt-auth.guard";
import { Roles } from "../../auth/presentation/roles.decorator";
import { RolesGuard } from "../../auth/presentation/roles.guard";
import { StepUpGuard } from "../../auth/presentation/step-up.guard";
import { GetEventDrawUseCase } from "../application/get-event-draw.use-case";
import { RecordManualDrawResultUseCase } from "../application/record-manual-draw-result.use-case";

class RecordManualDrawResultDto {
  @IsString() @IsNotEmpty() stepUpToken!: string;
  @IsString() @Matches(/^\d+$/) winningNumber!: string;
  @IsString() @IsNotEmpty() reference!: string;
}

@Controller("campaigns/:campaignId/events/:eventId/draw")
export class EventDrawController {
  constructor(
    private readonly recordManualDrawResult: RecordManualDrawResultUseCase,
    private readonly getEventDraw: GetEventDrawUseCase,
  ) {}

  @Patch("manual")
  @UseGuards(JwtAuthGuard, RolesGuard, StepUpGuard)
  @Roles(Role.SUPER_ADMIN)
  recordManual(
    @Param("campaignId") campaignId: string,
    @Param("eventId") eventId: string,
    @Body() dto: RecordManualDrawResultDto,
    @CurrentUser() actor: AuthenticatedUser,
    @Ip() ip: string,
    @Headers("user-agent") userAgent: string,
  ) {
    return this.recordManualDrawResult.execute({
      campaignId, eventId, winningNumber: dto.winningNumber, reference: dto.reference,
      actorUserId: actor.id, ip, userAgent,
    });
  }

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.OPERATOR)
  getDraw(@Param("campaignId") campaignId: string, @Param("eventId") eventId: string) {
    return this.getEventDraw.execute(campaignId, eventId);
  }
}
```

(`StepUpGuard` requiere el guard `JwtAuthGuard` ya haya poblado `request.user` — el orden `[JwtAuthGuard, RolesGuard, StepUpGuard]` es el mismo ya usado en `EventReceivingWalletController`, Módulo 4, no cambiar el orden.)

- [x] **Step 3: Extender `lottery.module.ts`**

```ts
import { EventDrawController } from "./presentation/event-draw.controller";
import { GetEventDrawUseCase } from "./application/get-event-draw.use-case";
```

```ts
@Module({
  imports: [AuditModule, CampaignsModule, OrdersModule, PaymentsModule],
  controllers: [EventDrawController],
  providers: [
    { provide: EVENT_DRAW_REPOSITORY, useClass: PrismaEventDrawRepository },
    EventDrawScheduler,
    FinalizeEventDrawUseCase,
    RunEventDrawUseCase,
    RecordManualDrawResultUseCase,
    GetEventDrawUseCase,
  ],
})
export class LotteryModule {}
```

**`StepUpGuard` necesita `AuthModule`** para resolver `STEP_UP_TOKEN_REPOSITORY` — confirmar que `AuthModule` ya llega transitivamente (vía `CampaignsModule`/`OrdersModule`/`PaymentsModule`, que ya lo importan) o agregarlo explícito a `imports` si NestJS se queja al arrancar (mismo tipo de ajuste que ya documentó Módulo 4 para `StepUpGuard` como provider propio de `PaymentsModule` — si aparece el mismo problema aquí, declarar `StepUpGuard` también como provider de `LotteryModule`).

- [x] **Step 4: Escribir los e2e reales que fallan**

```ts
// apps/api/src/modules/lottery/presentation/event-draw.e2e-spec.ts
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

describe("EventDrawController (e2e)", () => {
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
      data: { email: `super-admin-draw-e2e-${Date.now()}@verixc.local`, passwordHash: "irrelevante", role: "SUPER_ADMIN" },
    });
    superAdminUserId = superAdminUser.id;
    superAdminToken = accessTokenService.sign({ sub: superAdminUserId, role: Role.SUPER_ADMIN });
    operatorToken = accessTokenService.sign({ sub: "operator-1", role: Role.OPERATOR });
  });

  afterAll(async () => {
    const events = await prisma.event.findMany({ where: { campaignId: { in: createdCampaignIds } }, select: { id: true } });
    await prisma.order.deleteMany({ where: { eventId: { in: events.map((e) => e.id) } } }).catch(() => undefined);
    await prisma.campaign.deleteMany({ where: { id: { in: createdCampaignIds } } }).catch(() => undefined);
    await prisma.stepUpToken.deleteMany({ where: { userId: superAdminUserId } }).catch(() => undefined);
    await prisma.user.delete({ where: { id: superAdminUserId } }).catch(() => undefined);
    await app.close();
  });

  async function createLotteryEvent(overrides: { eventDate?: Date } = {}) {
    const campaign = await prisma.campaign.create({
      data: { name: `Campaña sorteo e2e ${Date.now()}`, description: "desc", currency: "USDT_BEP20", rules: "reglas", status: "ACTIVA" },
    });
    createdCampaignIds.push(campaign.id);
    const event = await prisma.event.create({
      data: {
        campaignId: campaign.id, name: "Evento LOTTERY e2e", prizeDescription: "100 USDT",
        eventDate: overrides.eventDate ?? new Date(Date.now() - 60_000),
        selectionMethod: "LOTTERY", digitCount: 2, maxBuyersPerNumber: 1, numberPrice: 1, status: "ACTIVA",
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

  it("401 sin token, 403 para Operador, en el endpoint manual", async () => {
    const { campaign, event } = await createLotteryEvent();

    const noToken = await request(app.getHttpServer())
      .patch(`/campaigns/${campaign.id}/events/${event.id}/draw/manual`)
      .send({ stepUpToken: "x", winningNumber: "07", reference: "ref" });
    expect(noToken.status).toBe(401);

    const asOperator = await request(app.getHttpServer())
      .patch(`/campaigns/${campaign.id}/events/${event.id}/draw/manual`)
      .set("Authorization", `Bearer ${operatorToken}`)
      .send({ stepUpToken: "x", winningNumber: "07", reference: "ref" });
    expect(asOperator.status).toBe(403);
  });

  it("401 con stepUpToken inválido para SUPER_ADMIN", async () => {
    const { campaign, event } = await createLotteryEvent();

    const res = await request(app.getHttpServer())
      .patch(`/campaigns/${campaign.id}/events/${event.id}/draw/manual`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ stepUpToken: "token-invalido", winningNumber: "07", reference: "ref" });

    expect(res.status).toBe(401);
  });

  it("400 si winningNumber no tiene exactamente digitCount dígitos", async () => {
    const { campaign, event } = await createLotteryEvent();
    const stepUpToken = await issueStepUpToken();

    const res = await request(app.getHttpServer())
      .patch(`/campaigns/${campaign.id}/events/${event.id}/draw/manual`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ stepUpToken, winningNumber: "7", reference: "ref" });

    expect(res.status).toBe(400);
  });

  it("409 si todavía no llega eventDate", async () => {
    const { campaign, event } = await createLotteryEvent({ eventDate: new Date(Date.now() + 60 * 60_000) });
    const stepUpToken = await issueStepUpToken();

    const res = await request(app.getHttpServer())
      .patch(`/campaigns/${campaign.id}/events/${event.id}/draw/manual`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ stepUpToken, winningNumber: "07", reference: "ref" });

    expect(res.status).toBe(409);
  });

  it("flujo real completo: registra el resultado con step-up válido, GET refleja COMPLETADO, un segundo intento da 409, Event pasa a FINALIZADA", async () => {
    const { campaign, event } = await createLotteryEvent();

    const beforeGet = await request(app.getHttpServer())
      .get(`/campaigns/${campaign.id}/events/${event.id}/draw`)
      .set("Authorization", `Bearer ${superAdminToken}`);
    expect(beforeGet.status).toBe(200);
    // NestJS trata un valor de retorno `null`/`undefined` del controller
    // como "sin contenido": el body real es una cadena vacía
    // (content-length: 0, sin content-type), no el literal JSON "null" —
    // confirmado con un diagnóstico real contra el servidor durante la
    // ejecución de esta tarea, no supuesto de antemano (el plan original
    // asumía `toBeNull()`, que es incorrecto). apiFetch (frontend) ya
    // normaliza esto a `undefined` desde el fix previo de Módulo 5
    // (PaymentsReviewScreen), así que ningún consumidor aguas abajo
    // distingue esto de un `null` explícito.
    expect(beforeGet.text).toBe("");

    const stepUpToken = await issueStepUpToken();
    const recordRes = await request(app.getHttpServer())
      .patch(`/campaigns/${campaign.id}/events/${event.id}/draw/manual`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ stepUpToken, winningNumber: "07", reference: "Lotería Nacional, sorteo #123" });
    expect(recordRes.status).toBe(200);
    expect(recordRes.body).toEqual({ winnersCount: 0 });

    const afterGet = await request(app.getHttpServer())
      .get(`/campaigns/${campaign.id}/events/${event.id}/draw`)
      .set("Authorization", `Bearer ${operatorToken}`);
    expect(afterGet.status).toBe(200);
    expect(afterGet.body.status).toBe("COMPLETADO");
    expect(afterGet.body.winningNumber).toBe("07");

    const secondStepUpToken = await issueStepUpToken();
    const secondAttempt = await request(app.getHttpServer())
      .patch(`/campaigns/${campaign.id}/events/${event.id}/draw/manual`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ stepUpToken: secondStepUpToken, winningNumber: "08", reference: "otro intento" });
    expect(secondAttempt.status).toBe(409);

    const eventAfter = await prisma.event.findUnique({ where: { id: event.id } });
    expect(eventAfter!.status).toBe("FINALIZADA");
  });
});
```

- [x] **Step 5: Confirmar que falla, luego que pasa**

Run: `set -a && source ../../.env && set +a && npx jest --config ../../test/jest-e2e.json event-draw.e2e-spec`

(Ajustar la ruta de config si el proyecto usa un `jest-e2e.json` en otra ubicación relativa — mismo comando que ya usan el resto de los `*.e2e-spec.ts` de `apps/api`, confirmar leyendo `package.json`/`test/jest-e2e.json` si el comando exacto difiere.)

Expected: primero FAIL (controller no existe), luego PASS — los 5 tests en verde tras completar la implementación.

- [x] **Step 6: Correr la suite completa de `apps/api` para confirmar que no hay regresión**

Run: `npx jest && set -a && source ../../.env && set +a && npx jest --config test/jest-e2e.json`
Expected: PASS en ambas — toda la suite unit+integración y toda la suite e2e, sin regresión en Módulos 1-4.

- [x] **Step 7: Commit**

```bash
git add apps/api/src/modules/lottery
git commit -m "feat: add EventDrawController (manual LOTTERY registration + read endpoint)"
```

---

## Fase 7 — Frontend

### Task 13: `CampaignDetailScreen` — registro manual LOTTERY + visibilidad del sorteo

**Files:**
- Modify: `apps/web/src/shared/copy.ts`
- Modify: `apps/web/src/features/campaigns/CampaignDetailScreen.tsx`
- Modify: `apps/web/src/features/campaigns/CampaignDetailScreen.test.tsx` (crear si no existe)

**Interfaces:**
- Consumes: `GET /campaigns/:campaignId/events/:eventId/draw`, `PATCH /campaigns/:campaignId/events/:eventId/draw/manual`, `POST /auth/step-up/verify` (ya existente) — mismo patrón de `EventFormScreen` (Módulo 4) para el modal de step-up.
- Produces: extensión visual de una pantalla ya existente, sin endpoints nuevos de por medio.

**Nota:** revisión simple para esta tarea (CLAUDE.md §2.1 — pantalla sin lógica de negocio propia), pero igual con TDD real y verificación manual en el navegador antes de darla por cerrada.

- [x] **Step 1: Copy nuevo**

En `apps/web/src/shared/copy.ts`, agregar un namespace nuevo `lottery` (junto a `payments`, mismo nivel):

```ts
  lottery: {
    registerResultButton: "Registrar resultado",
    winningNumberLabel: "Número ganador",
    referenceLabel: "Referencia / fuente del resultado oficial",
    submitButton: "Confirmar",
    submitting: "Guardando…",
    stepUpTitle: "Confirma tu identidad para registrar el resultado",
    stepUpCodeLabel: "Código de autenticación",
    stepUpCancel: "Cancelar",
    stepUpConfirm: "Confirmar",
    stepUpInvalidCode: "Código inválido.",
    noWinnersSummary: (winningNumber: string) => `Número ganador: ${winningNumber} — sin ganadores`,
    winnersSummary: (winningNumber: string, winnersCount: number) => `Número ganador: ${winningNumber} — ${winnersCount} ganador(es)`,
    retryingSummary: (nextAttemptAt: string) => `Reintentando — próximo intento: ${nextAttemptAt}`,
  },
```

- [x] **Step 2: Escribir el test que falla**

```ts
// apps/web/src/features/campaigns/CampaignDetailScreen.test.tsx (agregar a los tests ya existentes, o crear el archivo si no existe todavía)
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

function renderScreen() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/campaigns/campaign-1"]}>
        <Routes>
          <Route path="/campaigns/:id" element={<CampaignDetailScreen />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const campaign = { id: "campaign-1", name: "Campaña X", description: "desc", imageUrl: null, status: "ACTIVA", currency: "USDT_BEP20", rules: "reglas" };
const lotteryEventDue = {
  id: "event-1", name: "Evento lotería", status: "ACTIVA", eventDate: new Date(Date.now() - 60_000).toISOString(), selectionMethod: "LOTTERY",
};

function mockApiByPath(handlers: Record<string, () => unknown>) {
  (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string, options?: RequestInit) => {
    const key = options?.method === "PATCH" ? `${path}_PATCH` : path;
    const handler = handlers[key] ?? handlers[path];
    if (!handler) throw new Error(`ruta no mockeada en el test: ${key}`);
    const result = handler();
    return result instanceof Error ? Promise.reject(result) : Promise.resolve(result);
  });
}

describe("CampaignDetailScreen — registro manual LOTTERY", () => {
  it("muestra el botón 'Registrar resultado' para un evento LOTTERY, ACTIVA, con eventDate ya pasada y sin sorteo completado", async () => {
    mockApiByPath({
      "/campaigns/campaign-1": () => campaign,
      "/campaigns/campaign-1/events": () => [lotteryEventDue],
      "/campaigns/campaign-1/events/event-1/draw": () => null,
    });
    renderScreen();

    await waitFor(() => expect(screen.getByRole("button", { name: "Registrar resultado" })).toBeInTheDocument());
  });

  it("completa el flujo: abre el formulario, pide step-up, y al confirmar muestra el resumen de ganador", async () => {
    mockApiByPath({
      "/campaigns/campaign-1": () => campaign,
      "/campaigns/campaign-1/events": () => [lotteryEventDue],
      "/campaigns/campaign-1/events/event-1/draw": () => null,
      "/auth/step-up/verify": () => ({ stepUpToken: "step-up-token-real" }),
      "/campaigns/campaign-1/events/event-1/draw/manual_PATCH": () => ({ winnersCount: 2 }),
    });
    const user = userEvent.setup();
    renderScreen();
    await waitFor(() => expect(screen.getByRole("button", { name: "Registrar resultado" })).toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: "Registrar resultado" }));
    await user.type(screen.getByLabelText("Número ganador"), "07");
    await user.type(screen.getByLabelText("Referencia / fuente del resultado oficial"), "Lotería Nacional #123");
    await user.click(screen.getByRole("button", { name: "Confirmar" }));

    await waitFor(() => expect(screen.getByText("Confirma tu identidad para registrar el resultado")).toBeInTheDocument());
    await user.type(screen.getByLabelText("Código de autenticación"), "123456");
    await user.click(screen.getByRole("button", { name: "Confirmar" }));

    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith(
      "/campaigns/campaign-1/events/event-1/draw/manual",
      expect.objectContaining({
        method: "PATCH",
        body: JSON.stringify({ stepUpToken: "step-up-token-real", winningNumber: "07", reference: "Lotería Nacional #123" }),
      }),
    ));
  });

  it("no muestra el botón para un evento BLOCKCHAIN — solo aplica a LOTTERY", async () => {
    mockApiByPath({
      "/campaigns/campaign-1": () => campaign,
      "/campaigns/campaign-1/events": () => [{ ...lotteryEventDue, selectionMethod: "BLOCKCHAIN" }],
    });
    renderScreen();

    await waitFor(() => expect(screen.getByText("Eventos")).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Registrar resultado" })).not.toBeInTheDocument();
  });
});
```

- [x] **Step 3: Confirmar que falla**

Run: `cd apps/web && npx vitest run src/features/campaigns/CampaignDetailScreen.test.tsx`
Expected: FAIL — el botón "Registrar resultado" no existe todavía.

- [x] **Step 4: Implementar**

En `apps/web/src/features/campaigns/CampaignDetailScreen.tsx`, extender `EventSummary` con `selectionMethod`, y agregar un subcomponente `EventDrawSection` que cada fila de evento renderiza (necesario porque cada fila necesita su propio `useQuery`/`useMutation` — no se pueden llamar hooks dentro de un `.map()` inline, hace falta un componente propio por fila):

```ts
type SelectionMethod = "BLOCKCHAIN" | "LOTTERY";

interface EventSummary {
  id: string;
  name: string;
  status: EventStatus;
  eventDate: string;
  selectionMethod: SelectionMethod;
}

interface EventDrawView {
  status: "PENDIENTE" | "SIN_GANADOR_REINTENTANDO" | "COMPLETADO";
  winningNumber: string | null;
  nextAttemptAt: string | null;
  winners: { orderId: string; publicName: string }[];
}
```

Agregar el subcomponente (en el mismo archivo, antes de `CampaignDetailScreen`):

```tsx
function EventDrawSection({ campaignId, event }: { campaignId: string; event: EventSummary }) {
  const queryClient = useQueryClient();
  const eventDatePassed = new Date(event.eventDate).getTime() <= Date.now();
  const [showForm, setShowForm] = useState(false);
  const [winningNumber, setWinningNumber] = useState("");
  const [reference, setReference] = useState("");
  const [showStepUpModal, setShowStepUpModal] = useState(false);
  const [stepUpCode, setStepUpCode] = useState("");
  const [stepUpError, setStepUpError] = useState<string | null>(null);

  const drawQuery = useQuery({
    queryKey: ["campaigns", campaignId, "events", event.id, "draw"],
    queryFn: () => apiFetch<EventDrawView | null>(`/campaigns/${campaignId}/events/${event.id}/draw`),
    enabled: eventDatePassed,
  });

  const recordManualMutation = useMutation({
    mutationFn: async () => {
      const { stepUpToken } = await apiFetch<{ stepUpToken: string }>("/auth/step-up/verify", {
        method: "POST",
        body: JSON.stringify({ code: stepUpCode }),
      });
      return apiFetch(`/campaigns/${campaignId}/events/${event.id}/draw/manual`, {
        method: "PATCH",
        body: JSON.stringify({ stepUpToken, winningNumber, reference }),
      });
    },
    onSuccess: () => {
      setShowStepUpModal(false);
      setShowForm(false);
      setStepUpCode("");
      setStepUpError(null);
      queryClient.invalidateQueries({ queryKey: ["campaigns", campaignId, "events", event.id, "draw"] });
      queryClient.invalidateQueries({ queryKey: ["campaigns", campaignId, "events"] });
    },
    onError: () => setStepUpError(copy.lottery.stepUpInvalidCode),
  });

  if (event.selectionMethod !== "LOTTERY" || !eventDatePassed) return null;

  const draw = drawQuery.data;

  if (draw?.status === "COMPLETADO") {
    return (
      <p className="text-xs text-text-secondary">
        {draw.winners.length === 0
          ? copy.lottery.noWinnersSummary(draw.winningNumber ?? "")
          : copy.lottery.winnersSummary(draw.winningNumber ?? "", draw.winners.length)}
      </p>
    );
  }

  return (
    <div>
      {!showForm && (
        <button onClick={() => setShowForm(true)} className="text-sm text-brand-primary">
          {copy.lottery.registerResultButton}
        </button>
      )}
      {showForm && (
        <div className="mt-2 space-y-2">
          <label className="block text-xs text-text-secondary" htmlFor={`winningNumber-${event.id}`}>
            {copy.lottery.winningNumberLabel}
          </label>
          <input
            id={`winningNumber-${event.id}`}
            value={winningNumber}
            onChange={(e) => setWinningNumber(e.target.value)}
            className="w-full rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
          />
          <label className="block text-xs text-text-secondary" htmlFor={`reference-${event.id}`}>
            {copy.lottery.referenceLabel}
          </label>
          <input
            id={`reference-${event.id}`}
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            className="w-full rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
          />
          <button
            onClick={() => setShowStepUpModal(true)}
            className="rounded bg-brand-gradient px-3 py-2 text-sm font-semibold text-white"
          >
            {copy.lottery.submitButton}
          </button>
        </div>
      )}
      {showStepUpModal && (
        <div className="fixed inset-0 flex items-center justify-center bg-black/50 px-4">
          <form
            onSubmit={(e) => { e.preventDefault(); setStepUpError(null); recordManualMutation.mutate(); }}
            className="w-full max-w-sm rounded-card bg-surface-secondary p-8"
          >
            <h2 className="mb-6 text-xl font-bold text-text-primary">{copy.lottery.stepUpTitle}</h2>
            <label className="mb-1 block text-sm text-text-secondary" htmlFor={`stepUpCode-${event.id}`}>
              {copy.lottery.stepUpCodeLabel}
            </label>
            <input
              id={`stepUpCode-${event.id}`}
              value={stepUpCode}
              onChange={(e) => setStepUpCode(e.target.value)}
              className="mb-4 w-full rounded border border-white/10 bg-surface px-3 py-2 text-text-primary"
              required
            />
            {stepUpError && <p className="mb-4 text-sm text-warning">{stepUpError}</p>}
            <div className="flex gap-2">
              <button type="button" onClick={() => setShowStepUpModal(false)} className="w-full rounded border border-white/10 py-2 text-text-primary">
                {copy.lottery.stepUpCancel}
              </button>
              <button type="submit" disabled={recordManualMutation.isPending} className="w-full rounded bg-brand-gradient py-2 font-semibold text-white">
                {recordManualMutation.isPending ? copy.lottery.submitting : copy.lottery.stepUpConfirm}
              </button>
            </div>
          </form>
        </div>
      )}
      {draw?.status === "SIN_GANADOR_REINTENTANDO" && draw.nextAttemptAt && (
        <p className="mt-1 text-xs text-text-secondary">{copy.lottery.retryingSummary(new Date(draw.nextAttemptAt).toLocaleString())}</p>
      )}
    </div>
  );
}
```

En el `<li>` de cada evento dentro de `CampaignDetailScreen`, agregar `<EventDrawSection campaignId={id!} event={event} />` (después del `<div className="flex gap-2">` de acciones ya existente, dentro del mismo `<li>`).

Nota: el botón "Confirmar" del formulario de captura y el del modal de step-up usan el mismo texto (`copy.lottery.submitButton`/`copy.lottery.stepUpConfirm`, ambos "Confirmar") — el test del Step 2 los distingue por orden de aparición (`user.click` toma el primero disponible en cada momento del flujo, ya que el segundo "Confirmar" solo existe una vez que se abrió el modal). Si `@testing-library` se queja de ambigüedad al haber dos elementos con el mismo texto visibles simultáneamente en algún punto del test, usar `screen.getAllByRole("button", { name: "Confirmar" })` y tomar el último, o renombrar `copy.lottery.stepUpConfirm` a un texto distinto (ej. "Verificar") — decisión reversible sin impacto, ajustar según lo que el test real requiera.

- [x] **Step 5: Confirmar que pasa**

Run: `npx vitest run src/features/campaigns/CampaignDetailScreen.test.tsx`
Expected: PASS — los 3 tests en verde.

- [x] **Step 6: Correr la suite completa de frontend para confirmar que no hay regresión**

Run: `npx vitest run`
Expected: PASS — toda la suite, sin regresión en pantallas de Módulos 2-4.

- [x] **Step 7: Verificación manual en el navegador**

Con el stack de desarrollo corriendo (API + frontend + Postgres), crear una campaña ACTIVA con un evento `LOTTERY` cuya `eventDate` ya haya pasado (se puede setear directo en la DB para esta verificación, ya que el formulario de creación no permite fechas pasadas). Confirmar en el navegador real:
- El botón "Registrar resultado" aparece.
- Al hacer clic, el formulario pide número y referencia.
- Al confirmar, aparece el modal de step-up.
- Con un código TOTP real (Super Admin ya enrolado) o un backup code, el registro se completa y el resumen de ganador/sin ganadores aparece sin recargar la página.
- Un segundo intento de registrar (recargando la pantalla) ya no muestra el botón — solo el resumen de solo lectura.

- [x] **Step 8: Commit**

```bash
git add apps/web/src/shared/copy.ts apps/web/src/features/campaigns/CampaignDetailScreen.tsx apps/web/src/features/campaigns/CampaignDetailScreen.test.tsx
git commit -m "feat: add manual LOTTERY draw registration and draw visibility to CampaignDetailScreen"
```

---

## Fase 8 — Checkpoint de validación manual (CLAUDE.md §9, junto a Módulos 3 y 4)

### Task 14: Validación manual contra BSC Testnet real

**No se cierra el módulo solo con automatizados, sin importar cuántos pasen (CLAUDE.md §9).** Esta tarea es enteramente manual, guiada por Claude Code paso a paso con el usuario, con transacciones y bloques reales de BSC Testnet — no hay código que escribir aquí.

**Prerrequisitos:**
- Stack de desarrollo corriendo (Postgres, API, frontend) con `BSC_RPC_ANKR_URL` configurada con una key real (reutilizar la ya usada en el checkpoint de Módulo 4).
- Al menos una campaña/evento reales para esta validación — **no** reutilizar datos de e2e (ver `[[project-verixc-e2e-test-data-accumulates]]`, memoria de este proyecto) — crear una campaña y evento nuevos, explícitos para este checkpoint.

- [ ] **Caso 1 — Sorteo BLOCKCHAIN con ganador en el primer intento**
  1. Crear un evento `BLOCKCHAIN` con `eventDate` ~2-3 minutos en el futuro (suficiente margen para completar el pago real y su validación de Módulo 4 antes de que el scheduler dispare).
  2. Comprar y aprobar (flujo real de Módulo 4, transacción real de BSC Testnet) una orden para un número específico.
  3. Esperar a que `eventDate` llegue y el scheduler (corre cada minuto) dispare el sorteo real.
  4. Confirmar en la base de datos (`EventDraw`) o en la pantalla que `status` pasa a `COMPLETADO`, `Event.status` pasa a `FINALIZADA`.
  5. **Recalcular manualmente, fuera del sistema** (script aparte, ej. Node directo con `crypto`), el número ganador a partir del `blockHash`/`eventId` reales que VERIXC usó (visibles en `EventDraw.blockHash`/`EventDraw.sha256Hash`), y confirmar coincidencia exacta con `EventDraw.winningNumber` — verificación adversarial real de la fórmula, no solo unit tests.
  6. Confirmar que si el número comprado coincide con el calculado, la orden aparece en `EventDrawWinner`.

- [ ] **Caso 2 — Sorteo BLOCKCHAIN sin ganador en el primer intento, reintento real a los 20 minutos**
  1. Crear un evento `BLOCKCHAIN` con muy pocos números comprados (o ninguno) para maximizar la probabilidad de que el primer bloque consultado no coincida con ningún comprador.
  2. Confirmar en `AuditLog` (`DRAW_NO_WINNER`) la evidencia del primer intento fallido: bloque, hash, número calculado.
  3. Esperar ~20 minutos reales y confirmar que el sistema reintenta automáticamente con un bloque **distinto** — nuevo `AuditLog` (`DRAW_NO_WINNER` de nuevo, o `DRAW_COMPLETED` si esta vez sí hay coincidencia), con `EventDraw.attemptCount` incrementado.

- [ ] **Caso 3 — Flujo LOTTERY manual completo con step-up 2FA real**
  1. Crear un evento `LOTTERY` con `eventDate` ya pasada.
  2. Comprar y aprobar una orden real para un número específico.
  3. Desde `CampaignDetailScreen`, hacer clic en "Registrar resultado", ingresar el mismo número comprado y una referencia real.
  4. Confirmar que el sistema pide el código 2FA real del Super Admin (no un mock) antes de completar.
  5. Confirmar que el registro se completa, la orden aparece como ganadora, y `Event.status` pasa a `FINALIZADA`.
  6. Intentar registrar el resultado de nuevo (mismo o distinto número) y confirmar el `409` — inmutabilidad real, no solo en tests.

- [ ] **Caso 4 — Confirmar el manejo de anomalía/RPC caído (opcional si es reproducible con seguridad)**
  Si es viable sin comprometer el checkpoint (ej. apuntando temporalmente `BSC_RPC_CHAINSTACK_URL` a una URL inválida), confirmar que el sistema reprograma sin marcar un intento real (`DRAW_RPC_UNAVAILABLE` en auditoría) y se recupera solo al restaurar la URL correcta en el siguiente tick. Si no es viable de forma segura en este checkpoint, documentar como validado solo por los tests automatizados de la Tarea 9 y dejarlo anotado para el checkpoint de un módulo futuro que también use el motor RPC.

- [ ] **Cierre del checkpoint**

Una vez completados los Casos 1-3 (y el 4 si aplicó), el usuario da el visto bueno explícito — este paso no se puede saltar ni sustituir por resultados de tests automáticos, sin importar cuántos pasen (CLAUDE.md §9). Solo entonces se considera cerrado el Módulo 5.

---

## Fase 9 — Addendum (decidido durante el checkpoint manual, ver spec §11)

Rigor de revisión: simple (una sola ronda, contra el sistema real) para las Tareas 15-19 — ninguna toca dinero, wallets, criptografía/blockchain ni auth (CLAUDE.md §2.1, ver spec §11 nota de rigor).

### Tarea 15: Migración aditiva — `Event.lotteryName` + evidencia estructurada de `EventDraw`

**Files:**
- Modify: `apps/api/prisma/schema.prisma`
- Create: `apps/api/prisma/migrations/<timestamp>_add_lottery_evidence_fields/migration.sql`

**Interfaces:**
- Produce: columnas `Event.lotteryName String?`, `EventDraw.lotteryName String?`, `EventDraw.officialUrl String?`, `EventDraw.screenshotUrl String?`; elimina `EventDraw.manualReference`.

- [x] **Step 1: Editar schema.prisma**

En `model Event`, agregar (junto a `receivingWalletAddress`):
```prisma
  lotteryName            String?
```

En `model EventDraw`, reemplazar `manualReference String?` por:
```prisma
  lotteryName       String?
  officialUrl       String?
  screenshotUrl     String?
```

- [x] **Step 2: Generar el SQL de la migración**

Run (patrón CLAUDE.md §2.2, `SHADOW_DATABASE_URL` apuntando a `verixc_shadow`, nunca a la DB real):
```bash
cd apps/api && npx prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --shadow-database-url "$SHADOW_DATABASE_URL" --script
```
Escribir el SQL resultante en `prisma/migrations/<timestamp>_add_lottery_evidence_fields/migration.sql`.

- [x] **Step 3: Aplicar**

Run: `npx prisma migrate deploy` (no interactivo, seguro).
Expected: migración aplicada, `npx prisma validate` sin errores.

- [x] **Step 4: Commit**

```bash
git add apps/api/prisma/schema.prisma apps/api/prisma/migrations
git commit -m "feat: add Event.lotteryName and structured EventDraw evidence fields"
```

---

### Tarea 16: Backend — evidencia estructurada en `EventDraw` (dominio, repositorio, `FinalizeEventDrawUseCase`, `RecordManualDrawResultUseCase`, endpoint)

**Files:**
- Modify: `apps/api/src/modules/lottery/domain/event-draw.ts`
- Modify: `apps/api/src/modules/lottery/infrastructure/prisma-event-draw.repository.ts`
- Modify: `apps/api/src/modules/lottery/application/finalize-event-draw.use-case.ts` (+ `.spec.ts`)
- Modify: `apps/api/src/modules/lottery/application/record-manual-draw-result.use-case.ts` (+ `.spec.ts`)
- Modify: `apps/api/src/modules/lottery/presentation/event-draw.controller.ts`
- Modify: `apps/api/src/modules/lottery/presentation/event-draw.e2e-spec.ts`

**Interfaces:**
- Consumes: columnas de la Tarea 15.
- Produce: `EventDraw.lotteryName/officialUrl/screenshotUrl: string | null`; `RecordManualDrawResultInput` con `lotteryName: string`, `officialUrl: string`, `screenshotUrl: string | null` (reemplaza `reference`); `FinalizeEventDrawInput` con los mismos 3 campos + `eventDeclaredLotteryName?: string | null` (reemplaza `manualReference`).

- [x] **Step 1: Actualizar los specs existentes que usan `reference`/`manualReference` (rojo esperado)**

En `record-manual-draw-result.use-case.spec.ts`, reemplazar en cada llamada `reference: "ref"` por `lotteryName: "Lotería Nacional", officialUrl: "https://loterianacional.example/resultados", screenshotUrl: null`, y en el test de éxito, además de lo anterior, cambiar la aserción final:
```ts
expect(finalizeEventDraw.execute).toHaveBeenCalledWith(expect.objectContaining({
  eventId: "event-1", winningNumber: "07", method: "LOTTERY",
  lotteryName: "Lotería Nacional", officialUrl: "https://loterianacional.example/resultados", screenshotUrl: null,
  eventDeclaredLotteryName: null, enteredByUserId: "admin-1",
  actorUserId: "admin-1", ip: "127.0.0.1", userAgent: "test",
}));
```
Agregar un test nuevo para la discrepancia:
```ts
it("cuando lotteryName difiere del declarado en Event, pasa eventDeclaredLotteryName y lo deja auditable (no bloquea)", async () => {
  const eventRepository = makeEventRepository({ findById: jest.fn().mockResolvedValue({ ...baseEvent, lotteryName: "Lotería Nacional" }) });
  const eventDrawRepository = makeEventDrawRepository();
  const finalizeEventDraw = { execute: jest.fn().mockResolvedValue({ winnersCount: 0 }) } as unknown as FinalizeEventDrawUseCase;
  const useCase = new RecordManualDrawResultUseCase(eventRepository, eventDrawRepository, finalizeEventDraw);

  await useCase.execute({
    campaignId: "campaign-1", eventId: "event-1", winningNumber: "07",
    lotteryName: "Lotería Nacional (corregido)", officialUrl: "https://x.example/r", screenshotUrl: null,
    actorUserId: "admin-1", ip: null, userAgent: null,
  });

  expect(finalizeEventDraw.execute).toHaveBeenCalledWith(expect.objectContaining({
    lotteryName: "Lotería Nacional (corregido)", eventDeclaredLotteryName: "Lotería Nacional",
  }));
});
```
Nota: `baseEvent` en este archivo necesita `lotteryName: null` agregado a su definición para que el resto de los tests seleccione el caso "sin declaración previa" por defecto.

En `finalize-event-draw.use-case.spec.ts`, en el test LOTTERY, reemplazar `manualReference: "Lotería Nacional, sorteo #123"` por `lotteryName: "Lotería Nacional", officialUrl: "https://x.example/r", screenshotUrl: null, eventDeclaredLotteryName: "Lotería Nacional"`, y extender la aserción de metadata:
```ts
metadata: expect.objectContaining({
  winnerOrderIds: [], winnersCount: 0,
  lotteryName: "Lotería Nacional", officialUrl: "https://x.example/r", screenshotUrl: null,
  eventDeclaredLotteryName: "Lotería Nacional", lotteryNameMismatch: false,
}),
```

En `event-draw.e2e-spec.ts`, reemplazar el body del `PATCH .../draw/manual` en los 4 tests que lo envían: `reference: "ref"` → `lotteryName: "Lotería Nacional", officialUrl: "https://loterianacional.example/resultados"` (sin `screenshotUrl`, opcional).

Run: `cd apps/api && set -a && source ../../.env && set +a && npx jest record-manual-draw-result.use-case.spec finalize-event-draw.use-case.spec -- --runInBand`
Expected: FAIL — el código de producción todavía usa `reference`/`manualReference`.

- [x] **Step 2: Implementar — dominio y repositorio**

`event-draw.ts`: en `EventDraw` y `CompleteDrawInput`, reemplazar `manualReference: string | null` por:
```ts
  lotteryName: string | null;
  officialUrl: string | null;
  screenshotUrl: string | null;
```

`prisma-event-draw.repository.ts`: en `EVENT_DRAW_SELECT` reemplazar `manualReference: true,` por `lotteryName: true, officialUrl: true, screenshotUrl: true,`; en `toDomainEventDraw` reemplazar `manualReference: row.manualReference,` por los 3 campos equivalentes; en `completeDraw`, reemplazar `manualReference: input.manualReference,` por los 3 campos.

- [x] **Step 3: Implementar — `FinalizeEventDrawUseCase`**

`FinalizeEventDrawInput`: reemplazar `manualReference?: string;` por:
```ts
  lotteryName?: string;
  officialUrl?: string;
  screenshotUrl?: string | null;
  eventDeclaredLotteryName?: string | null;
```
En `execute`, reemplazar el uso de `manualReference` en `completeDraw` por los 3 campos (`?? null` cada uno), y en el metadata de auditoría reemplazar `manualReference: input.manualReference ?? null,` por:
```ts
        lotteryName: input.lotteryName ?? null,
        officialUrl: input.officialUrl ?? null,
        screenshotUrl: input.screenshotUrl ?? null,
        eventDeclaredLotteryName: input.eventDeclaredLotteryName ?? null,
        lotteryNameMismatch: input.method === "LOTTERY"
          ? (input.eventDeclaredLotteryName ?? null) !== null && input.eventDeclaredLotteryName !== input.lotteryName
          : null,
```

- [x] **Step 4: Implementar — `RecordManualDrawResultUseCase`**

`RecordManualDrawResultInput`: reemplazar `reference: string;` por `lotteryName: string; officialUrl: string; screenshotUrl: string | null;`. En `execute`, pasar a `finalizeEventDraw.execute` los 3 campos más `eventDeclaredLotteryName: event.lotteryName` en vez de `manualReference: input.reference`.

- [x] **Step 5: Implementar — DTO del controller**

En `event-draw.controller.ts`, reemplazar en `RecordManualDrawResultDto`:
```ts
class RecordManualDrawResultDto {
  @IsString() @IsNotEmpty() stepUpToken!: string;
  @IsString() @Matches(/^\d+$/) winningNumber!: string;
  @IsString() @IsNotEmpty() @MaxLength(200) lotteryName!: string;
  @IsUrl() officialUrl!: string;
  @IsOptional() @IsString() screenshotUrl?: string;
}
```
(agregar `IsOptional`, `IsUrl`, `MaxLength` al import de `class-validator`). En `recordManual`, reemplazar `reference: dto.reference` por `lotteryName: dto.lotteryName, officialUrl: dto.officialUrl, screenshotUrl: dto.screenshotUrl ?? null`.

- [x] **Step 6: Confirmar que los tests pasan**

Run: `cd apps/api && set -a && source ../../.env && set +a && npx jest record-manual-draw-result.use-case.spec finalize-event-draw.use-case.spec event-draw.e2e-spec -- --runInBand`
Expected: PASS.

- [x] **Step 7: Regresión completa del backend**

Run: `cd apps/api && set -a && source ../../.env && set +a && npx jest -- --runInBand`
Expected: PASS, sin regresión.

- [x] **Step 8: Commit**

```bash
git add apps/api/src/modules/lottery
git commit -m "feat: replace free-text draw reference with structured lottery evidence (name, URL, screenshot)"
```

---

### Tarea 17: Backend — `Event.lotteryName` (crear/editar evento) + subida de captura de pantalla

**Files:**
- Modify: `apps/api/src/modules/campaigns/domain/event.ts`
- Modify: `apps/api/src/modules/campaigns/presentation/events.controller.ts`
- Modify: `apps/api/src/modules/campaigns/application/create-event.use-case.ts` (+ `.spec.ts`), `update-event.use-case.ts` (+ `.spec.ts`)
- Modify: `apps/api/src/modules/campaigns/infrastructure/local-image-storage.service.ts` (+ `.spec.ts`)
- Modify: `apps/api/src/modules/campaigns/campaigns.module.ts` (exportar `LocalImageStorageService`)
- Create: `apps/api/src/modules/lottery/application/upload-event-draw-screenshot.use-case.ts` (+ `.spec.ts`)
- Modify: `apps/api/src/modules/lottery/presentation/event-draw.controller.ts`
- Modify: `apps/api/src/modules/lottery/lottery.module.ts`

**Interfaces:**
- Consumes: `LocalImageStorageService` (Módulo 2), `EVENT_REPOSITORY` (Tarea 15's columna).
- Produce: `Event.lotteryName: string | null`; `POST /campaigns/:campaignId/events/:eventId/draw/screenshot` → `{ screenshotUrl: string }`.

- [x] **Step 1: `Event.lotteryName` — dominio, DTO, use cases (TDD)**

En `event.ts`, agregar `lotteryName: string | null;` a `Event`, `NewEvent`, `UpdatableEventFields`.

En `create-event.use-case.spec.ts` y `update-event.use-case.spec.ts`, extender el input de sus tests existentes con `lotteryName: null` (o un valor real en al menos un test nuevo que confirme que se persiste). Ejemplo de test nuevo en `create-event.use-case.spec.ts`:
```ts
it("persiste lotteryName cuando se provee", async () => {
  const eventRepository = makeEventRepository();
  const campaignRepository = makeCampaignRepository();
  const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
  const useCase = new CreateEventUseCase(eventRepository, campaignRepository, recordAuditEvent);

  await useCase.execute({ ...baseInput, selectionMethod: "LOTTERY", lotteryName: "Lotería Nacional" }, "admin-1");

  expect(eventRepository.create).toHaveBeenCalledWith(expect.objectContaining({ lotteryName: "Lotería Nacional" }));
});
```
Run: confirmar que falla (rojo) antes de implementar.

En `create-event.use-case.ts`/`update-event.use-case.ts`, agregar `lotteryName: string | null;` a `CreateEventInput`/`UpdateEventInput` — no requiere lógica adicional, ya se pasa tal cual a `eventRepository.create`/`.update`.

En `events.controller.ts`, agregar a `EventBodyDto`: `@IsOptional() @IsString() @MaxLength(200) lotteryName?: string;`. En `create`/`update`, pasar `lotteryName: dto.lotteryName ?? null`.

Run: `cd apps/api && set -a && source ../../.env && set +a && npx jest create-event.use-case.spec update-event.use-case.spec -- --runInBand`
Expected: PASS.

- [x] **Step 2: `LocalImageStorageService.saveEventDrawScreenshot` (TDD)**

En `local-image-storage.service.spec.ts`, agregar (siguiendo el mismo patrón que el test existente de `saveCampaignImage`):
```ts
it("guarda una captura de resultado LOTTERY bajo uploads/events/{eventId}/draw-screenshots", async () => {
  const service = new LocalImageStorageService();
  const buffer = await sharp({ create: { width: 10, height: 10, channels: 3, background: "red" } }).png().toBuffer();

  const url = await service.saveEventDrawScreenshot("event-1", buffer);

  expect(url).toMatch(/^\/uploads\/events\/event-1\/draw-screenshots\/[a-f0-9-]+\.webp$/);
});
```
Run: confirmar que falla.

En `local-image-storage.service.ts`, agregar:
```ts
  async saveEventDrawScreenshot(eventId: string, buffer: Buffer): Promise<string> {
    let resized: Buffer;
    try {
      resized = await sharp(buffer).resize({ width: MAX_WIDTH, withoutEnlargement: true }).webp().toBuffer();
    } catch {
      throw new UnprocessableEntityException("el archivo no es una imagen válida");
    }

    const uploadsRoot = join(process.cwd(), process.env.UPLOADS_DIR ?? "uploads", "events");
    const dir = join(uploadsRoot, eventId, "draw-screenshots");
    await mkdir(dir, { recursive: true });
    const filename = `${randomUUID()}.webp`;
    await writeFile(join(dir, filename), resized);

    return `/uploads/events/${eventId}/draw-screenshots/${filename}`;
  }
```
Run: confirmar que pasa.

- [x] **Step 3: `UploadEventDrawScreenshotUseCase` (TDD)**

Crear `upload-event-draw-screenshot.use-case.spec.ts` (mismo patrón que `upload-campaign-image.use-case.spec.ts`): rechaza si el evento no existe (`NotFoundException`), rechaza si supera 2MB (`PayloadTooLargeException`), éxito devuelve `{ screenshotUrl }`. Run: confirmar rojo.

Crear `upload-event-draw-screenshot.use-case.ts`:
```ts
import { Inject, Injectable, NotFoundException, PayloadTooLargeException } from "@nestjs/common";
import { EVENT_REPOSITORY, EventRepository } from "../../campaigns/domain/event.repository";
import { LocalImageStorageService } from "../../campaigns/infrastructure/local-image-storage.service";

const MAX_SCREENSHOT_BYTES = 2 * 1024 * 1024;

@Injectable()
export class UploadEventDrawScreenshotUseCase {
  constructor(
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
    private readonly imageStorage: LocalImageStorageService,
  ) {}

  async execute(eventId: string, fileBuffer: Buffer): Promise<{ screenshotUrl: string }> {
    const event = await this.eventRepository.findById(eventId);
    if (!event) throw new NotFoundException("evento no encontrado");
    if (fileBuffer.length > MAX_SCREENSHOT_BYTES) {
      throw new PayloadTooLargeException("la captura no puede superar 2MB");
    }

    const screenshotUrl = await this.imageStorage.saveEventDrawScreenshot(eventId, fileBuffer);
    return { screenshotUrl };
  }
}
```
Run: confirmar que pasa.

- [x] **Step 4: Wiring — módulo y endpoint**

En `campaigns.module.ts`, agregar `LocalImageStorageService` a `exports`.

En `lottery.module.ts`, agregar `UploadEventDrawScreenshotUseCase` a `providers` (ya importa `CampaignsModule`, que ahora exporta `LocalImageStorageService`).

En `event-draw.controller.ts`, agregar el endpoint (mismo patrón `FileInterceptor` que `campaigns.controller.ts`):
```ts
  @Post("screenshot")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  @UseInterceptors(FileInterceptor("file", { storage: memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } }))
  uploadScreenshot(@Param("eventId") eventId: string, @UploadedFile() file: Express.Multer.File) {
    return this.uploadEventDrawScreenshot.execute(eventId, file.buffer);
  }
```
(agregar los imports correspondientes — `Post`, `UploadedFile`, `UseInterceptors`, `FileInterceptor`, `memoryStorage` — y `UploadEventDrawScreenshotUseCase` al constructor del controller.)

- [x] **Step 5: e2e del endpoint de captura**

Agregar a `event-draw.e2e-spec.ts` un test: sube un PNG real (mismo buffer mínimo válido que ya usan los tests de imagen de campaña, si existen — si no, generar uno con `sharp` directo en el test), confirma `200` y `screenshotUrl` con el formato esperado; confirma `401` sin token.

Run: `cd apps/api && set -a && source ../../.env && set +a && npx jest event-draw.e2e-spec -- --runInBand`
Expected: PASS.

- [x] **Step 6: Regresión completa del backend**

Run: `cd apps/api && set -a && source ../../.env && set +a && npx jest -- --runInBand`
Expected: PASS.

- [x] **Step 7: Commit**

```bash
git add apps/api/src/modules/campaigns apps/api/src/modules/lottery
git commit -m "feat: add Event.lotteryName and LOTTERY draw screenshot upload endpoint"
```

---

### Tarea 18: Frontend — `EventFormScreen` (declaración anticipada) + `PublicEventScreen` (visibilidad pública)

**Files:**
- Modify: `apps/web/src/shared/copy.ts`
- Modify: `apps/web/src/features/campaigns/EventFormScreen.tsx` (+ `.test.tsx`)
- Modify: `apps/web/src/features/public/PublicEventScreen.tsx` (+ `.test.tsx`)

**Interfaces:**
- Consumes: `Event.lotteryName` (Tarea 17), ya incluido sin cambios en las respuestas existentes de `GET /campaigns/:id/events/:eventId` y `GET /public/events/:id` (ambas devuelven el objeto `Event` completo).

- [x] **Step 1: Copy**

En `events` namespace de `copy.ts`, agregar `lotteryNameLabel: "Nombre de la lotería (opcional)"`. En `public` namespace, agregar `lotteryInfoLabel: (name: string) => \`Sorteo realizado por: ${name}\`` `.

- [x] **Step 2: Test que falla — `EventFormScreen`**

Agregar a `EventFormScreen.test.tsx` un test: al elegir `selectionMethod=LOTTERY`, aparece el input de nombre de lotería; al escribir un valor y guardar, el body del POST/PATCH incluye `lotteryName`; al elegir `BLOCKCHAIN`, el input no aparece y `lotteryName` no viaja en el body (o viaja `null`).

Run: confirmar que falla.

- [x] **Step 3: Implementar en `EventFormScreen.tsx`**

Agregar estado `const [lotteryName, setLotteryName] = useState("");`, precargar en el `useEffect` existente (`setLotteryName(event.lotteryName ?? "")`), incluir en el body de `saveMutation` (`lotteryName: selectionMethod === "LOTTERY" ? (lotteryName.trim() || null) : null`), y renderizar el input condicionalmente (`{selectionMethod === "LOTTERY" && (...)}`) inmediatamente después del `<select>` de `selectionMethod`.

Run: confirmar que pasa.

- [x] **Step 4: Test que falla — `PublicEventScreen`**

Agregar a `PublicEventScreen.test.tsx` un test: cuando el evento devuelto tiene `selectionMethod: "LOTTERY"` y `lotteryName: "Lotería Nacional"`, se muestra el texto `copy.public.lotteryInfoLabel("Lotería Nacional")`; cuando `selectionMethod: "BLOCKCHAIN"` o `lotteryName: null`, no se muestra.

Run: confirmar que falla.

- [x] **Step 5: Implementar en `PublicEventScreen.tsx`**

Extender `ActiveEvent` con `selectionMethod: "BLOCKCHAIN" | "LOTTERY"; lotteryName: string | null;`. Renderizar, justo debajo de `prizeDescription`:
```tsx
{activeEvent.selectionMethod === "LOTTERY" && activeEvent.lotteryName && (
  <p className="mb-6 text-sm text-text-secondary">{copy.public.lotteryInfoLabel(activeEvent.lotteryName)}</p>
)}
```
Run: confirmar que pasa.

- [x] **Step 6: Regresión completa de frontend**

Run: `cd apps/web && npx vitest run`
Expected: PASS.

- [x] **Step 7: Commit**

```bash
git add apps/web/src/shared/copy.ts apps/web/src/features/campaigns/EventFormScreen.tsx apps/web/src/features/campaigns/EventFormScreen.test.tsx apps/web/src/features/public/PublicEventScreen.tsx apps/web/src/features/public/PublicEventScreen.test.tsx
git commit -m "feat: capture and display anticipated lottery name (EventFormScreen, PublicEventScreen)"
```

---

### Tarea 19: Frontend — `CampaignDetailScreen` (formulario estructurado + captura + prellenado)

**Files:**
- Modify: `apps/web/src/shared/copy.ts`
- Modify: `apps/web/src/features/campaigns/CampaignDetailScreen.tsx` (+ `.test.tsx`)

**Interfaces:**
- Consumes: `PATCH .../draw/manual` con `{ stepUpToken, winningNumber, lotteryName, officialUrl, screenshotUrl }` (Tarea 16); `POST .../draw/screenshot` (Tarea 17); `EventSummary.lotteryName` (mismo objeto `Event` que ya devuelve `GET .../events`).

- [x] **Step 1: Copy**

En `lottery` namespace, reemplazar `referenceLabel: "Referencia / fuente del resultado oficial"` por:
```ts
    lotteryNameLabel: "Nombre de la lotería",
    officialUrlLabel: "URL oficial del resultado",
    screenshotLabel: "Captura de pantalla (opcional)",
    uploadingScreenshot: "Subiendo…",
    screenshotUploadError: "No se pudo subir la captura.",
```

- [x] **Step 2: Test que falla**

En `CampaignDetailScreen.test.tsx`, actualizar el test "completa el flujo" (mock `mockImplementation`): agregar el handler para `/campaigns/c1/events/e1/draw/screenshot` (POST, sin `options?.method === "PATCH"`) devolviendo `{ screenshotUrl: "/uploads/events/e1/draw-screenshots/x.webp" }`, reemplazar el `user.type` sobre `copy.lottery.referenceLabel` por dos: `copy.lottery.lotteryNameLabel` (texto `"Lotería Nacional"`) y `copy.lottery.officialUrlLabel` (texto `"https://loterianacional.example/resultados"`), y actualizar la aserción final del `PATCH` body a `{ stepUpToken: "step-up-token-real", winningNumber: "07", lotteryName: "Lotería Nacional", officialUrl: "https://loterianacional.example/resultados", screenshotUrl: null }` (sin adjuntar archivo en este test — la subida de captura se cubre en un test aparte más simple, dado que simular un `<input type="file">` con `userEvent.upload` añade complejidad no esencial para este flujo). Agregar `lotteryName` a `lotteryEventDue` (ej. `"Lotería Nacional"`) y confirmar en el test 1 ("muestra el botón...") que el input de nombre aparece prellenado con ese valor.

Run: confirmar que falla.

- [x] **Step 3: Implementar**

En `CampaignDetailScreen.tsx`:
- Extender `EventSummary` con `lotteryName: string | null;`.
- Extender `EventDrawView`... (sin cambios — no expone estos campos al formulario, solo el envío).
- En `EventDrawSection`, reemplazar `reference` por `lotteryName` (inicializado con `event.lotteryName ?? ""`) y `officialUrl`, agregar `screenshotUrl: string | null` y `screenshotFile: File | null` como estado nuevo.
- Agregar una mutación de subida:
```ts
  const uploadScreenshotMutation = useMutation({
    mutationFn: (file: File) => {
      const formData = new FormData();
      formData.append("file", file);
      return apiFetch<{ screenshotUrl: string }>(`/campaigns/${campaignId}/events/${event.id}/draw/screenshot`, { method: "POST", body: formData });
    },
    onSuccess: (data) => setScreenshotUrl(data.screenshotUrl),
  });
```
- Reemplazar el `mutationFn` de `recordManualMutation` para enviar `{ stepUpToken, winningNumber, lotteryName, officialUrl, screenshotUrl }` en vez de `{ stepUpToken, winningNumber, reference }`.
- En el JSX del formulario, reemplazar el input de `reference` por dos inputs (`lotteryName`, `officialUrl`, mismo patrón visual) más un `<input type="file" accept="image/*" onChange={(e) => e.target.files?.[0] && uploadScreenshotMutation.mutate(e.target.files[0])} />` con su label (`copy.lottery.screenshotLabel`) y un indicador de subida (`uploadScreenshotMutation.isPending && copy.lottery.uploadingScreenshot`).

En el `<li>` del evento, pasar `event` ya incluye `lotteryName` desde el fetch existente de `GET .../events` (sin cambios en la query).

- [x] **Step 4: Confirmar que pasa**

Run: `cd apps/web && npx vitest run src/features/campaigns/CampaignDetailScreen.test.tsx`
Expected: PASS.

- [x] **Step 5: Regresión completa de frontend**

Run: `cd apps/web && npx vitest run`
Expected: PASS.

- [ ] **Step 6: Verificación manual en el navegador**

Con el stack corriendo: crear un evento LOTTERY con nombre de lotería desde `EventFormScreen`, confirmar que aparece en `/participar` (`PublicEventScreen`), y registrar el resultado desde `CampaignDetailScreen` con los 3 campos estructurados (incluida una captura real), confirmando el prellenado del nombre y el registro exitoso.

- [x] **Step 7: Commit**

```bash
git add apps/web/src/shared/copy.ts apps/web/src/features/campaigns/CampaignDetailScreen.tsx apps/web/src/features/campaigns/CampaignDetailScreen.test.tsx
git commit -m "feat: structured LOTTERY result form (name, official URL, screenshot) with anticipated-name prefill"
```

---
