# Módulo 9 — Analíticas de Administrador — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un panel de solo-lectura agregada en `/admin` (reemplaza `DashboardPlaceholderScreen`) que da al Super Admin KPIs de conversión, ingresos, participación por campaña y salud operativa, calculados en tiempo real desde datos ya existentes — sin tracking nuevo, sin librería de gráficos, sin caché.

**Architecture:** Módulo hexagonal aislado `apps/api/src/modules/analytics/` (domain → application → infrastructure → presentation), calcado de `public-audit`/`public-winners`. Frontend: una pantalla nueva `apps/web/src/features/analytics/AnalyticsScreen.tsx` con una rama interna por rol (mismo patrón que `RootScreen.tsx`), integrada en `/admin` con una única línea de cambio en `AppRouter.tsx`.

**Tech Stack:** NestJS + Prisma (backend), React + TanStack Query + shadcn/ui primitives ya existentes (`Card`, `Badge`, `Table`) (frontend). Cero dependencias nuevas.

## Global Constraints

- **Spec:** `docs/superpowers/specs/2026-07-31-modulo-9-analiticas-admin-design.md` (aprobado sin cambios).
- Estrictamente lectura agregada — cero cambios a lógica de negocio existente, cero escrituras nuevas, sin caché.
- Cero dependencias nuevas (ni librería de gráficos, ni ninguna otra).
- **Ingresos** = suma de `totalValue` solo de órdenes `APROBADA`, agrupada por moneda, nunca sumadas entre sí.
- **Tasa de conversión** = `APROBADA` / total de órdenes creadas en el ámbito (0..1, nunca `NaN`/`Infinity`).
- **Premios pendientes** = `EventDrawWinner` sin `PrizeDelivery`. **Premios entregados** = con `PrizeDelivery`.
- **Sorteos completados** = `EventDraw` con `status = COMPLETADO`.
- División por cero en cualquier ámbito → 0%/0/todo-en-cero, nunca `NaN`/`Infinity`/`undefined`.
- **Condición no negociable:** la tasa de conversión NUNCA se muestra sin la distribución de órdenes por estado en la misma vista, tanto a nivel global como por fila de campaña.
- La exclusión de los 6 estados no-`APROBADA` del cálculo de ingresos es una regla de **dominio** (`sumRevenueByCurrency`), no un filtro SQL oculto en el repositorio — debe ser verificable con un test unitario puro por cada estado excluido.
- El Operador ve el mismo mensaje de bienvenida de siempre en `/admin`, y **no dispara ninguna petición HTTP** a `/analytics/*` — no solo oculta el resultado.
- Único punto de enrutamiento modificado: la línea de `/admin` en `apps/web/src/app/AppRouter.tsx`. `DashboardPlaceholderScreen.tsx` se elimina (no tiene test propio; su único uso era esa línea).
- TDD rojo-verde real en cada tarea. Revisión simple (una sola ronda, ejecutando el sistema real). Commit al final de cada tarea.

---

## Mapa de archivos

```
apps/api/src/modules/analytics/
  domain/
    analytics-calculations.ts            # Task 1
    analytics-calculations.spec.ts       # Task 1
    analytics-overview.ts                # Task 1
    campaign-analytics.ts                # Task 1
    analytics.repository.ts              # Task 2
  infrastructure/
    prisma-analytics.repository.ts               # Task 2
    prisma-analytics.repository.integration-spec.ts  # Task 2
  application/
    get-analytics-overview.use-case.ts        # Task 3
    get-analytics-overview.use-case.spec.ts   # Task 3
    list-campaign-analytics.use-case.ts       # Task 4
    list-campaign-analytics.use-case.spec.ts  # Task 4
  presentation/
    analytics.controller.ts            # Task 5
    analytics.controller.e2e-spec.ts   # Task 5
  analytics.module.ts                  # Task 5

apps/api/src/app.module.ts             # Task 5 (2 líneas: import + registro)

apps/web/src/features/analytics/
  AnalyticsScreen.tsx                  # Tasks 6, 7
  AnalyticsScreen.test.tsx             # Tasks 6, 7

apps/web/src/shared/copy.ts            # Task 6 (namespace `analytics`)
apps/web/src/app/AppRouter.tsx         # Task 8 (1 línea)
apps/web/src/app/DashboardPlaceholderScreen.tsx  # Task 8 (eliminado)
```

---

### Task 1: Funciones puras de cálculo + tipos de dominio

**Files:**
- Create: `apps/api/src/modules/analytics/domain/analytics-calculations.ts`
- Create: `apps/api/src/modules/analytics/domain/analytics-calculations.spec.ts`
- Create: `apps/api/src/modules/analytics/domain/analytics-overview.ts`
- Create: `apps/api/src/modules/analytics/domain/campaign-analytics.ts`

**Interfaces:**
- Produces: `OrderStatus`, `Currency` (tipos), `calculateConversionRate(approvedCount: number, totalCount: number): number`, `sumRevenueByCurrency(totalValueByStatusAndCurrency: Partial<Record<OrderStatus, Partial<Record<Currency, number>>>>): Record<Currency, number>`, `summarizeOrderStatuses(rawCountsByStatus: Partial<Record<OrderStatus, number>>): Record<OrderStatus, number>`, `summarizePrizeDeliveries(deliveredCount: number, pendingCount: number): PrizeDeliverySummary`, `AnalyticsOverview`, `CampaignAnalytics` — todo consumido por las Tasks 2-4.

**Decisión de right-sizing:** las 4 funciones comparten un solo archivo (son pequeñas, sin dependencias entre sí más allá de los tipos, y su test natural es un solo archivo de spec) — una sola tarea, no cuatro.

- [ ] **Step 1: Escribir el test que falla**

```typescript
// apps/api/src/modules/analytics/domain/analytics-calculations.spec.ts
import {
  calculateConversionRate,
  summarizeOrderStatuses,
  summarizePrizeDeliveries,
  sumRevenueByCurrency,
} from "./analytics-calculations";

describe("calculateConversionRate", () => {
  it("devuelve 0 cuando no hay órdenes, sin NaN ni Infinity", () => {
    expect(calculateConversionRate(0, 0)).toBe(0);
  });

  it("devuelve 1 cuando el 100% de las órdenes están aprobadas", () => {
    expect(calculateConversionRate(10, 10)).toBe(1);
  });

  it("devuelve 0 cuando ninguna orden está aprobada", () => {
    expect(calculateConversionRate(0, 10)).toBe(0);
  });

  it("calcula una proporción realista", () => {
    expect(calculateConversionRate(3, 12)).toBe(0.25);
  });
});

describe("sumRevenueByCurrency", () => {
  it("excluye RESERVADA del ingreso", () => {
    expect(sumRevenueByCurrency({ RESERVADA: { USDT_BEP20: 500 } })).toEqual({ USDT_BEP20: 0, USDC_BEP20: 0 });
  });

  it("excluye PAGO_EN_VERIFICACION del ingreso", () => {
    expect(sumRevenueByCurrency({ PAGO_EN_VERIFICACION: { USDT_BEP20: 500 } })).toEqual({ USDT_BEP20: 0, USDC_BEP20: 0 });
  });

  it("excluye RECHAZADA del ingreso", () => {
    expect(sumRevenueByCurrency({ RECHAZADA: { USDT_BEP20: 500 } })).toEqual({ USDT_BEP20: 0, USDC_BEP20: 0 });
  });

  it("excluye EXPIRADA del ingreso", () => {
    expect(sumRevenueByCurrency({ EXPIRADA: { USDT_BEP20: 500 } })).toEqual({ USDT_BEP20: 0, USDC_BEP20: 0 });
  });

  it("excluye CANCELADA del ingreso", () => {
    expect(sumRevenueByCurrency({ CANCELADA: { USDT_BEP20: 500 } })).toEqual({ USDT_BEP20: 0, USDC_BEP20: 0 });
  });

  it("excluye REQUIERE_REVISION del ingreso", () => {
    expect(sumRevenueByCurrency({ REQUIERE_REVISION: { USDT_BEP20: 500 } })).toEqual({ USDT_BEP20: 0, USDC_BEP20: 0 });
  });

  it("cuenta solo APROBADA, separado correctamente por moneda", () => {
    const result = sumRevenueByCurrency({
      APROBADA: { USDT_BEP20: 300, USDC_BEP20: 150 },
      RECHAZADA: { USDT_BEP20: 999 },
    });
    expect(result).toEqual({ USDT_BEP20: 300, USDC_BEP20: 150 });
  });

  it("devuelve 0 en ambas monedas sin ninguna orden aprobada", () => {
    expect(sumRevenueByCurrency({})).toEqual({ USDT_BEP20: 0, USDC_BEP20: 0 });
  });
});

describe("summarizeOrderStatuses", () => {
  it("devuelve los 7 estados en cero cuando no hay órdenes", () => {
    expect(summarizeOrderStatuses({})).toEqual({
      RESERVADA: 0, PAGO_EN_VERIFICACION: 0, APROBADA: 0, RECHAZADA: 0, EXPIRADA: 0, CANCELADA: 0, REQUIERE_REVISION: 0,
    });
  });

  it("normaliza un resultado disperso a los 7 estados completos", () => {
    expect(summarizeOrderStatuses({ APROBADA: 5, EXPIRADA: 2 })).toEqual({
      RESERVADA: 0, PAGO_EN_VERIFICACION: 0, APROBADA: 5, RECHAZADA: 0, EXPIRADA: 2, CANCELADA: 0, REQUIERE_REVISION: 0,
    });
  });
});

describe("summarizePrizeDeliveries", () => {
  it("devuelve 0/0 cuando no hay ganadores", () => {
    expect(summarizePrizeDeliveries(0, 0)).toEqual({ delivered: 0, pending: 0 });
  });

  it("refleja entregados y pendientes por separado", () => {
    expect(summarizePrizeDeliveries(3, 1)).toEqual({ delivered: 3, pending: 1 });
  });

  it("nunca produce NaN/undefined ante entradas no numéricas", () => {
    expect(summarizePrizeDeliveries(undefined as unknown as number, undefined as unknown as number)).toEqual({
      delivered: 0, pending: 0,
    });
  });
});
```

- [ ] **Step 2: Confirmar que falla**

Run: `cd apps/api && set -a && source ../../.env && set +a && npx jest src/modules/analytics/domain/analytics-calculations.spec.ts`
Expected: FAIL — `Cannot find module './analytics-calculations'`

- [ ] **Step 3: Implementación mínima**

```typescript
// apps/api/src/modules/analytics/domain/analytics-calculations.ts
export type OrderStatus =
  | "RESERVADA" | "PAGO_EN_VERIFICACION" | "APROBADA" | "RECHAZADA" | "EXPIRADA" | "CANCELADA" | "REQUIERE_REVISION";

export type Currency = "USDT_BEP20" | "USDC_BEP20";

export function calculateConversionRate(approvedCount: number, totalCount: number): number {
  if (!totalCount) return 0;
  return approvedCount / totalCount;
}

export function sumRevenueByCurrency(
  totalValueByStatusAndCurrency: Partial<Record<OrderStatus, Partial<Record<Currency, number>>>>,
): Record<Currency, number> {
  const approved = totalValueByStatusAndCurrency.APROBADA ?? {};
  return {
    USDT_BEP20: approved.USDT_BEP20 ?? 0,
    USDC_BEP20: approved.USDC_BEP20 ?? 0,
  };
}

export function summarizeOrderStatuses(rawCountsByStatus: Partial<Record<OrderStatus, number>>): Record<OrderStatus, number> {
  return {
    RESERVADA: rawCountsByStatus.RESERVADA ?? 0,
    PAGO_EN_VERIFICACION: rawCountsByStatus.PAGO_EN_VERIFICACION ?? 0,
    APROBADA: rawCountsByStatus.APROBADA ?? 0,
    RECHAZADA: rawCountsByStatus.RECHAZADA ?? 0,
    EXPIRADA: rawCountsByStatus.EXPIRADA ?? 0,
    CANCELADA: rawCountsByStatus.CANCELADA ?? 0,
    REQUIERE_REVISION: rawCountsByStatus.REQUIERE_REVISION ?? 0,
  };
}

export interface PrizeDeliverySummary {
  delivered: number;
  pending: number;
}

export function summarizePrizeDeliveries(deliveredCount: number, pendingCount: number): PrizeDeliverySummary {
  return {
    delivered: deliveredCount || 0,
    pending: pendingCount || 0,
  };
}
```

```typescript
// apps/api/src/modules/analytics/domain/analytics-overview.ts
import { Currency, OrderStatus, PrizeDeliverySummary } from "./analytics-calculations";

export interface AnalyticsOverview {
  totalOrders: number;
  conversionRate: number;
  revenueByCurrency: Record<Currency, number>;
  ordersByStatus: Record<OrderStatus, number>;
  drawsCompleted: number;
  prizeDeliveries: PrizeDeliverySummary;
}
```

```typescript
// apps/api/src/modules/analytics/domain/campaign-analytics.ts
import { Currency, OrderStatus, PrizeDeliverySummary } from "./analytics-calculations";

export interface CampaignAnalytics {
  campaignId: string;
  campaignName: string;
  campaignStatus: "BORRADOR" | "ACTIVA" | "FINALIZADA" | "CANCELADA";
  currency: Currency;
  totalOrders: number;
  conversionRate: number;
  ordersByStatus: Record<OrderStatus, number>;
  revenue: number;
  drawsCompleted: number;
  prizeDeliveries: PrizeDeliverySummary;
}
```

- [ ] **Step 4: Confirmar que pasa**

Run: `cd apps/api && set -a && source ../../.env && set +a && npx jest src/modules/analytics/domain/analytics-calculations.spec.ts`
Expected: PASS — 17 tests.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/modules/analytics/domain
git commit -m "feat: analytics domain calculations (conversion, revenue, order status, prize deliveries)"
```

---

### Task 2: Repositorio (interfaz + implementación Prisma)

**Files:**
- Create: `apps/api/src/modules/analytics/domain/analytics.repository.ts`
- Create: `apps/api/src/modules/analytics/infrastructure/prisma-analytics.repository.ts`
- Create: `apps/api/src/modules/analytics/infrastructure/prisma-analytics.repository.integration-spec.ts`

**Interfaces:**
- Consumes: `OrderStatus`, `Currency` de `../domain/analytics-calculations` (Task 1).
- Produces: `ANALYTICS_REPOSITORY` (symbol), `AnalyticsRepository` (interfaz con `getOverviewData(): Promise<RawOverviewData>` y `listCampaignData(): Promise<RawCampaignData[]>`), `RawOverviewData`, `RawCampaignData` — consumidos por Tasks 3-4. `PrismaAnalyticsRepository` — consumido por Task 5 (registro en el módulo).

- [ ] **Step 1: Escribir el test de integración que falla**

```typescript
// apps/api/src/modules/analytics/infrastructure/prisma-analytics.repository.integration-spec.ts
import { PrismaClient } from "@prisma/client";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { PrismaAnalyticsRepository } from "./prisma-analytics.repository";

const prisma = new PrismaClient();
const repository = new PrismaAnalyticsRepository(prisma as unknown as PrismaService);
const createdCampaignIds: string[] = [];

type SeedOrderStatus =
  | "RESERVADA" | "PAGO_EN_VERIFICACION" | "APROBADA" | "RECHAZADA" | "EXPIRADA" | "CANCELADA" | "REQUIERE_REVISION";

async function seedCampaignWithOrders(options: {
  currency: "USDT_BEP20" | "USDC_BEP20";
  orders: Array<{ status: SeedOrderStatus; totalValue: number }>;
  withCompletedDraw?: boolean;
  withDelivery?: boolean;
}): Promise<string> {
  const campaign = await prisma.campaign.create({
    data: { name: `Campaña analytics ${Date.now()}-${Math.random()}`, description: "desc", currency: options.currency, rules: "reglas" },
  });
  createdCampaignIds.push(campaign.id);
  const event = await prisma.event.create({
    data: {
      campaignId: campaign.id, name: "Evento analytics", prizeDescription: "premio",
      eventDate: new Date(Date.now() - 60_000), selectionMethod: "BLOCKCHAIN", digitCount: 2,
      maxBuyersPerNumber: 1, numberPrice: 1, status: "ACTIVA",
    },
  });

  let approvedOrderId: string | null = null;
  for (const [index, orderSpec] of options.orders.entries()) {
    const order = await prisma.order.create({
      data: {
        eventId: event.id, publicName: `Comprador ${index}`, whatsapp: `+5068888${index}000`,
        quantity: 1, unitPrice: orderSpec.totalValue, totalValue: orderSpec.totalValue,
        currency: options.currency, status: orderSpec.status, expiresAt: new Date(Date.now() + 60_000),
        numbers: { create: [{ eventId: event.id, number: index }] },
      },
    });
    if (orderSpec.status === "APROBADA") approvedOrderId = order.id;
  }

  if (options.withCompletedDraw && approvedOrderId) {
    const draw = await prisma.eventDraw.create({
      data: { eventId: event.id, method: "BLOCKCHAIN", status: "COMPLETADO", winningNumber: "00" },
    });
    const winner = await prisma.eventDrawWinner.create({ data: { eventDrawId: draw.id, orderId: approvedOrderId } });
    if (options.withDelivery) {
      await prisma.prizeDelivery.create({
        data: {
          eventDrawWinnerId: winner.id, destinationWallet: "0x1111111111111111111111111111111111111111",
          deliveryTxHash: `0xdelivery-${winner.id}`, deliveredAt: new Date(), registeredByUserId: "seed-user",
        },
      });
    }
  }

  return campaign.id;
}

afterAll(async () => {
  const events = await prisma.event.findMany({ where: { campaignId: { in: createdCampaignIds } }, select: { id: true } });
  const eventIds = events.map((e) => e.id);
  const draws = await prisma.eventDraw.findMany({ where: { eventId: { in: eventIds } }, select: { id: true } });
  const drawIds = draws.map((d) => d.id);
  const winners = await prisma.eventDrawWinner.findMany({ where: { eventDrawId: { in: drawIds } }, select: { id: true } });
  await prisma.prizeDelivery.deleteMany({ where: { eventDrawWinnerId: { in: winners.map((w) => w.id) } } });
  await prisma.eventDrawWinner.deleteMany({ where: { eventDrawId: { in: drawIds } } });
  await prisma.eventDraw.deleteMany({ where: { id: { in: drawIds } } });
  await prisma.order.deleteMany({ where: { eventId: { in: eventIds } } });
  await prisma.event.deleteMany({ where: { id: { in: eventIds } } });
  await prisma.campaign.deleteMany({ where: { id: { in: createdCampaignIds } } });
  await prisma.$disconnect();
});

describe("PrismaAnalyticsRepository", () => {
  describe("getOverviewData", () => {
    it("agrega conteos de órdenes por estado y suma de ingresos aprobados por moneda a través de campañas", async () => {
      await seedCampaignWithOrders({
        currency: "USDT_BEP20",
        orders: [{ status: "APROBADA", totalValue: 100 }, { status: "EXPIRADA", totalValue: 50 }],
        withCompletedDraw: true,
        withDelivery: true,
      });
      await seedCampaignWithOrders({
        currency: "USDC_BEP20",
        orders: [{ status: "APROBADA", totalValue: 40 }],
        withCompletedDraw: true,
        withDelivery: false,
      });

      const result = await repository.getOverviewData();

      expect(result.ordersByStatus.APROBADA).toBeGreaterThanOrEqual(2);
      expect(result.ordersByStatus.EXPIRADA).toBeGreaterThanOrEqual(1);
      expect(result.totalValueByStatusAndCurrency.APROBADA?.USDT_BEP20).toBeGreaterThanOrEqual(100);
      expect(result.totalValueByStatusAndCurrency.APROBADA?.USDC_BEP20).toBeGreaterThanOrEqual(40);
      expect(result.drawsCompletedCount).toBeGreaterThanOrEqual(2);
      expect(result.prizeDeliveredCount).toBeGreaterThanOrEqual(1);
      expect(result.prizePendingCount).toBeGreaterThanOrEqual(1);
    });
  });

  describe("listCampaignData", () => {
    it("devuelve una fila por campaña con sus propios datos aislados de otras campañas", async () => {
      const campaignAId = await seedCampaignWithOrders({
        currency: "USDT_BEP20",
        orders: [{ status: "APROBADA", totalValue: 75 }, { status: "RECHAZADA", totalValue: 20 }],
        withCompletedDraw: true,
        withDelivery: true,
      });
      const campaignBId = await seedCampaignWithOrders({
        currency: "USDT_BEP20",
        orders: [{ status: "RESERVADA", totalValue: 10 }],
      });

      const result = await repository.listCampaignData();

      const rowA = result.find((r) => r.campaignId === campaignAId);
      const rowB = result.find((r) => r.campaignId === campaignBId);
      expect(rowA).toBeDefined();
      expect(rowA?.ordersByStatus.APROBADA).toBe(1);
      expect(rowA?.ordersByStatus.RECHAZADA).toBe(1);
      expect(rowA?.totalValueByStatusAndCurrency.APROBADA?.USDT_BEP20).toBe(75);
      expect(rowA?.drawsCompletedCount).toBe(1);
      expect(rowA?.prizeDeliveredCount).toBe(1);

      expect(rowB).toBeDefined();
      expect(rowB?.ordersByStatus.RESERVADA).toBe(1);
      expect(rowB?.ordersByStatus.APROBADA ?? 0).toBe(0);
      expect(rowB?.drawsCompletedCount).toBe(0);
    });

    it("devuelve todo en cero para una campaña sin eventos", async () => {
      const campaign = await prisma.campaign.create({
        data: { name: `Campaña sin eventos ${Date.now()}`, description: "desc", currency: "USDT_BEP20", rules: "reglas" },
      });
      createdCampaignIds.push(campaign.id);

      const result = await repository.listCampaignData();

      const row = result.find((r) => r.campaignId === campaign.id);
      expect(row).toBeDefined();
      expect(row?.ordersByStatus).toEqual({});
      expect(row?.drawsCompletedCount).toBe(0);
      expect(row?.prizeDeliveredCount).toBe(0);
      expect(row?.prizePendingCount).toBe(0);
    });
  });
});
```

- [ ] **Step 2: Confirmar que falla**

Run: `cd apps/api && set -a && source ../../.env && set +a && npx jest src/modules/analytics/infrastructure/prisma-analytics.repository.integration-spec.ts`
Expected: FAIL — `Cannot find module './prisma-analytics.repository'`

- [ ] **Step 3: Implementación**

```typescript
// apps/api/src/modules/analytics/domain/analytics.repository.ts
import { Currency, OrderStatus } from "./analytics-calculations";

export const ANALYTICS_REPOSITORY = Symbol("AnalyticsRepository");

export interface RawOverviewData {
  ordersByStatus: Partial<Record<OrderStatus, number>>;
  totalValueByStatusAndCurrency: Partial<Record<OrderStatus, Partial<Record<Currency, number>>>>;
  drawsCompletedCount: number;
  prizeDeliveredCount: number;
  prizePendingCount: number;
}

export interface RawCampaignData {
  campaignId: string;
  campaignName: string;
  campaignStatus: "BORRADOR" | "ACTIVA" | "FINALIZADA" | "CANCELADA";
  currency: Currency;
  ordersByStatus: Partial<Record<OrderStatus, number>>;
  totalValueByStatusAndCurrency: Partial<Record<OrderStatus, Partial<Record<Currency, number>>>>;
  drawsCompletedCount: number;
  prizeDeliveredCount: number;
  prizePendingCount: number;
}

export interface AnalyticsRepository {
  getOverviewData(): Promise<RawOverviewData>;
  listCampaignData(): Promise<RawCampaignData[]>;
}
```

```typescript
// apps/api/src/modules/analytics/infrastructure/prisma-analytics.repository.ts
import { Inject, Injectable } from "@nestjs/common";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { Currency, OrderStatus } from "../domain/analytics-calculations";
import { AnalyticsRepository, RawCampaignData, RawOverviewData } from "../domain/analytics.repository";

function buildOrdersByStatus(groups: Array<{ status: string; _count: { _all: number } }>): Partial<Record<OrderStatus, number>> {
  const result: Partial<Record<OrderStatus, number>> = {};
  for (const group of groups) result[group.status as OrderStatus] = group._count._all;
  return result;
}

function buildTotalValueByStatusAndCurrency(
  groups: Array<{ status: string; currency: string; _sum: { totalValue: { toNumber(): number } | null } }>,
): Partial<Record<OrderStatus, Partial<Record<Currency, number>>>> {
  const result: Partial<Record<OrderStatus, Partial<Record<Currency, number>>>> = {};
  for (const group of groups) {
    const status = group.status as OrderStatus;
    const currency = group.currency as Currency;
    result[status] = { ...result[status], [currency]: group._sum.totalValue?.toNumber() ?? 0 };
  }
  return result;
}

@Injectable()
export class PrismaAnalyticsRepository implements AnalyticsRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async getOverviewData(): Promise<RawOverviewData> {
    const [statusGroups, statusCurrencyGroups, drawsCompletedCount, prizeDeliveredCount, prizePendingCount] = await Promise.all([
      this.prisma.order.groupBy({ by: ["status"], _count: { _all: true } }),
      this.prisma.order.groupBy({ by: ["status", "currency"], _sum: { totalValue: true } }),
      this.prisma.eventDraw.count({ where: { status: "COMPLETADO" } }),
      this.prisma.prizeDelivery.count(),
      this.prisma.eventDrawWinner.count({ where: { prizeDelivery: null } }),
    ]);

    return {
      ordersByStatus: buildOrdersByStatus(statusGroups),
      totalValueByStatusAndCurrency: buildTotalValueByStatusAndCurrency(statusCurrencyGroups),
      drawsCompletedCount,
      prizeDeliveredCount,
      prizePendingCount,
    };
  }

  async listCampaignData(): Promise<RawCampaignData[]> {
    const campaigns = await this.prisma.campaign.findMany({
      select: { id: true, name: true, status: true, currency: true },
      orderBy: { createdAt: "desc" },
    });

    return Promise.all(campaigns.map((campaign) => this.getCampaignData(campaign)));
  }

  private async getCampaignData(campaign: {
    id: string;
    name: string;
    status: string;
    currency: string;
  }): Promise<RawCampaignData> {
    const events = await this.prisma.event.findMany({ where: { campaignId: campaign.id }, select: { id: true } });
    const eventIds = events.map((e) => e.id);

    const [statusGroups, statusCurrencyGroups, drawsCompletedCount, prizePendingCount, prizeDeliveredCount] = await Promise.all([
      this.prisma.order.groupBy({ by: ["status"], where: { eventId: { in: eventIds } }, _count: { _all: true } }),
      this.prisma.order.groupBy({ by: ["status", "currency"], where: { eventId: { in: eventIds } }, _sum: { totalValue: true } }),
      this.prisma.eventDraw.count({ where: { eventId: { in: eventIds }, status: "COMPLETADO" } }),
      this.prisma.eventDrawWinner.count({ where: { eventDraw: { eventId: { in: eventIds } }, prizeDelivery: null } }),
      this.prisma.prizeDelivery.count({ where: { eventDrawWinner: { eventDraw: { eventId: { in: eventIds } } } } }),
    ]);

    return {
      campaignId: campaign.id,
      campaignName: campaign.name,
      campaignStatus: campaign.status as RawCampaignData["campaignStatus"],
      currency: campaign.currency as Currency,
      ordersByStatus: buildOrdersByStatus(statusGroups),
      totalValueByStatusAndCurrency: buildTotalValueByStatusAndCurrency(statusCurrencyGroups),
      drawsCompletedCount,
      prizeDeliveredCount,
      prizePendingCount,
    };
  }
}
```

- [ ] **Step 4: Confirmar que pasa**

Run: `cd apps/api && set -a && source ../../.env && set +a && npx jest src/modules/analytics/infrastructure/prisma-analytics.repository.integration-spec.ts`
Expected: PASS — 3 tests.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/modules/analytics/domain/analytics.repository.ts apps/api/src/modules/analytics/infrastructure
git commit -m "feat: analytics repository (Prisma aggregation queries, global + per campaign)"
```

---

### Task 3: Use case — `GetAnalyticsOverviewUseCase`

**Files:**
- Create: `apps/api/src/modules/analytics/application/get-analytics-overview.use-case.ts`
- Create: `apps/api/src/modules/analytics/application/get-analytics-overview.use-case.spec.ts`

**Interfaces:**
- Consumes: `ANALYTICS_REPOSITORY`, `AnalyticsRepository`, `RawOverviewData` (Task 2); `calculateConversionRate`, `summarizeOrderStatuses`, `sumRevenueByCurrency` (Task 1); `AnalyticsOverview` (Task 1).
- Produces: `GetAnalyticsOverviewUseCase` con `execute(): Promise<AnalyticsOverview>` — consumido por Task 5 (controller).

- [ ] **Step 1: Escribir el test que falla**

```typescript
// apps/api/src/modules/analytics/application/get-analytics-overview.use-case.spec.ts
import { AnalyticsRepository } from "../domain/analytics.repository";
import { GetAnalyticsOverviewUseCase } from "./get-analytics-overview.use-case";

describe("GetAnalyticsOverviewUseCase", () => {
  it("arma los KPIs globales a partir de los datos crudos del repositorio", async () => {
    const repository = {
      getOverviewData: jest.fn().mockResolvedValue({
        ordersByStatus: { APROBADA: 6, EXPIRADA: 3, RESERVADA: 1 },
        totalValueByStatusAndCurrency: { APROBADA: { USDT_BEP20: 120, USDC_BEP20: 40 } },
        drawsCompletedCount: 4,
        prizeDeliveredCount: 3,
        prizePendingCount: 1,
      }),
    } as unknown as jest.Mocked<AnalyticsRepository>;
    const useCase = new GetAnalyticsOverviewUseCase(repository);

    const result = await useCase.execute();

    expect(result).toEqual({
      totalOrders: 10,
      conversionRate: 0.6,
      revenueByCurrency: { USDT_BEP20: 120, USDC_BEP20: 40 },
      ordersByStatus: {
        RESERVADA: 1, PAGO_EN_VERIFICACION: 0, APROBADA: 6, RECHAZADA: 0, EXPIRADA: 3, CANCELADA: 0, REQUIERE_REVISION: 0,
      },
      drawsCompleted: 4,
      prizeDeliveries: { delivered: 3, pending: 1 },
    });
  });

  it("no produce NaN cuando no hay ninguna orden", async () => {
    const repository = {
      getOverviewData: jest.fn().mockResolvedValue({
        ordersByStatus: {},
        totalValueByStatusAndCurrency: {},
        drawsCompletedCount: 0,
        prizeDeliveredCount: 0,
        prizePendingCount: 0,
      }),
    } as unknown as jest.Mocked<AnalyticsRepository>;
    const useCase = new GetAnalyticsOverviewUseCase(repository);

    const result = await useCase.execute();

    expect(result.totalOrders).toBe(0);
    expect(result.conversionRate).toBe(0);
    expect(result.revenueByCurrency).toEqual({ USDT_BEP20: 0, USDC_BEP20: 0 });
  });
});
```

- [ ] **Step 2: Confirmar que falla**

Run: `cd apps/api && set -a && source ../../.env && set +a && npx jest src/modules/analytics/application/get-analytics-overview.use-case.spec.ts`
Expected: FAIL — `Cannot find module './get-analytics-overview.use-case'`

- [ ] **Step 3: Implementación**

```typescript
// apps/api/src/modules/analytics/application/get-analytics-overview.use-case.ts
import { Inject, Injectable } from "@nestjs/common";
import { calculateConversionRate, summarizeOrderStatuses, sumRevenueByCurrency } from "../domain/analytics-calculations";
import { AnalyticsOverview } from "../domain/analytics-overview";
import { ANALYTICS_REPOSITORY, AnalyticsRepository } from "../domain/analytics.repository";

@Injectable()
export class GetAnalyticsOverviewUseCase {
  constructor(@Inject(ANALYTICS_REPOSITORY) private readonly analyticsRepository: AnalyticsRepository) {}

  async execute(): Promise<AnalyticsOverview> {
    const raw = await this.analyticsRepository.getOverviewData();
    const ordersByStatus = summarizeOrderStatuses(raw.ordersByStatus);
    const totalOrders = Object.values(ordersByStatus).reduce((sum, count) => sum + count, 0);

    return {
      totalOrders,
      conversionRate: calculateConversionRate(ordersByStatus.APROBADA, totalOrders),
      revenueByCurrency: sumRevenueByCurrency(raw.totalValueByStatusAndCurrency),
      ordersByStatus,
      drawsCompleted: raw.drawsCompletedCount,
      prizeDeliveries: { delivered: raw.prizeDeliveredCount, pending: raw.prizePendingCount },
    };
  }
}
```

- [ ] **Step 4: Confirmar que pasa**

Run: `cd apps/api && set -a && source ../../.env && set +a && npx jest src/modules/analytics/application/get-analytics-overview.use-case.spec.ts`
Expected: PASS — 2 tests.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/modules/analytics/application/get-analytics-overview.use-case.ts apps/api/src/modules/analytics/application/get-analytics-overview.use-case.spec.ts
git commit -m "feat: GetAnalyticsOverviewUseCase"
```

---

### Task 4: Use case — `ListCampaignAnalyticsUseCase`

**Files:**
- Create: `apps/api/src/modules/analytics/application/list-campaign-analytics.use-case.ts`
- Create: `apps/api/src/modules/analytics/application/list-campaign-analytics.use-case.spec.ts`

**Interfaces:**
- Consumes: `ANALYTICS_REPOSITORY`, `AnalyticsRepository`, `RawCampaignData` (Task 2); `calculateConversionRate`, `summarizeOrderStatuses`, `sumRevenueByCurrency` (Task 1); `CampaignAnalytics` (Task 1).
- Produces: `ListCampaignAnalyticsUseCase` con `execute(): Promise<CampaignAnalytics[]>` — consumido por Task 5 (controller).

- [ ] **Step 1: Escribir el test que falla**

```typescript
// apps/api/src/modules/analytics/application/list-campaign-analytics.use-case.spec.ts
import { AnalyticsRepository } from "../domain/analytics.repository";
import { ListCampaignAnalyticsUseCase } from "./list-campaign-analytics.use-case";

describe("ListCampaignAnalyticsUseCase", () => {
  it("arma una fila por campaña con su propia moneda y métricas", async () => {
    const repository = {
      listCampaignData: jest.fn().mockResolvedValue([
        {
          campaignId: "c1", campaignName: "Festival Cripto", campaignStatus: "ACTIVA", currency: "USDT_BEP20",
          ordersByStatus: { APROBADA: 2, RECHAZADA: 1 },
          totalValueByStatusAndCurrency: { APROBADA: { USDT_BEP20: 80 } },
          drawsCompletedCount: 1, prizeDeliveredCount: 1, prizePendingCount: 0,
        },
      ]),
    } as unknown as jest.Mocked<AnalyticsRepository>;
    const useCase = new ListCampaignAnalyticsUseCase(repository);

    const result = await useCase.execute();

    expect(result).toEqual([
      {
        campaignId: "c1", campaignName: "Festival Cripto", campaignStatus: "ACTIVA", currency: "USDT_BEP20",
        totalOrders: 3, conversionRate: 2 / 3,
        ordersByStatus: {
          RESERVADA: 0, PAGO_EN_VERIFICACION: 0, APROBADA: 2, RECHAZADA: 1, EXPIRADA: 0, CANCELADA: 0, REQUIERE_REVISION: 0,
        },
        revenue: 80, drawsCompleted: 1, prizeDeliveries: { delivered: 1, pending: 0 },
      },
    ]);
  });

  it("no produce NaN para una campaña sin órdenes", async () => {
    const repository = {
      listCampaignData: jest.fn().mockResolvedValue([
        {
          campaignId: "c2", campaignName: "Campaña vacía", campaignStatus: "BORRADOR", currency: "USDC_BEP20",
          ordersByStatus: {}, totalValueByStatusAndCurrency: {},
          drawsCompletedCount: 0, prizeDeliveredCount: 0, prizePendingCount: 0,
        },
      ]),
    } as unknown as jest.Mocked<AnalyticsRepository>;
    const useCase = new ListCampaignAnalyticsUseCase(repository);

    const result = await useCase.execute();

    expect(result[0].totalOrders).toBe(0);
    expect(result[0].conversionRate).toBe(0);
    expect(result[0].revenue).toBe(0);
  });
});
```

- [ ] **Step 2: Confirmar que falla**

Run: `cd apps/api && set -a && source ../../.env && set +a && npx jest src/modules/analytics/application/list-campaign-analytics.use-case.spec.ts`
Expected: FAIL — `Cannot find module './list-campaign-analytics.use-case'`

- [ ] **Step 3: Implementación**

```typescript
// apps/api/src/modules/analytics/application/list-campaign-analytics.use-case.ts
import { Inject, Injectable } from "@nestjs/common";
import { calculateConversionRate, summarizeOrderStatuses, sumRevenueByCurrency } from "../domain/analytics-calculations";
import { CampaignAnalytics } from "../domain/campaign-analytics";
import { ANALYTICS_REPOSITORY, AnalyticsRepository } from "../domain/analytics.repository";

@Injectable()
export class ListCampaignAnalyticsUseCase {
  constructor(@Inject(ANALYTICS_REPOSITORY) private readonly analyticsRepository: AnalyticsRepository) {}

  async execute(): Promise<CampaignAnalytics[]> {
    const rawCampaigns = await this.analyticsRepository.listCampaignData();

    return rawCampaigns.map((raw) => {
      const ordersByStatus = summarizeOrderStatuses(raw.ordersByStatus);
      const totalOrders = Object.values(ordersByStatus).reduce((sum, count) => sum + count, 0);
      const revenueByCurrency = sumRevenueByCurrency(raw.totalValueByStatusAndCurrency);

      return {
        campaignId: raw.campaignId,
        campaignName: raw.campaignName,
        campaignStatus: raw.campaignStatus,
        currency: raw.currency,
        totalOrders,
        conversionRate: calculateConversionRate(ordersByStatus.APROBADA, totalOrders),
        ordersByStatus,
        revenue: revenueByCurrency[raw.currency],
        drawsCompleted: raw.drawsCompletedCount,
        prizeDeliveries: { delivered: raw.prizeDeliveredCount, pending: raw.prizePendingCount },
      };
    });
  }
}
```

- [ ] **Step 4: Confirmar que pasa**

Run: `cd apps/api && set -a && source ../../.env && set +a && npx jest src/modules/analytics/application/list-campaign-analytics.use-case.spec.ts`
Expected: PASS — 2 tests.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/modules/analytics/application/list-campaign-analytics.use-case.ts apps/api/src/modules/analytics/application/list-campaign-analytics.use-case.spec.ts
git commit -m "feat: ListCampaignAnalyticsUseCase"
```

---

### Task 5: Controller + módulo + registro en `AppModule`

**Files:**
- Create: `apps/api/src/modules/analytics/presentation/analytics.controller.ts`
- Create: `apps/api/src/modules/analytics/presentation/analytics.controller.e2e-spec.ts`
- Create: `apps/api/src/modules/analytics/analytics.module.ts`
- Modify: `apps/api/src/app.module.ts` (import + entrada en el array `imports`, mismo patrón exacto de `PublicWinnersModule`)

**Interfaces:**
- Consumes: `GetAnalyticsOverviewUseCase` (Task 3), `ListCampaignAnalyticsUseCase` (Task 4), `ANALYTICS_REPOSITORY` + `PrismaAnalyticsRepository` (Task 2).
- Produces: `GET /analytics/overview`, `GET /analytics/campaigns` — ambos protegidos por `@UseGuards(JwtAuthGuard, RolesGuard)` + `@Roles(Role.SUPER_ADMIN)`. Consumido por el frontend (Tasks 6-7).

Antes de escribir este código, si no lo tienes ya en contexto, lee `apps/api/src/modules/auth/presentation/jwt-auth.guard.ts`, `roles.decorator.ts` y `roles.guard.ts` para confirmar sus nombres de export exactos (ya usados sin cambios en `UsersController`, así que solo hace falta confirmar las rutas de import).

- [ ] **Step 1: Escribir el e2e test que falla**

```typescript
// apps/api/src/modules/analytics/presentation/analytics.controller.e2e-spec.ts
import { Test } from "@nestjs/testing";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import request from "supertest";
import { Role } from "@verixc/shared";
import { AppModule } from "../../../app.module";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { AccessTokenService } from "../../auth/infrastructure/access-token.service";

describe("AnalyticsController (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let accessTokenService: AccessTokenService;
  const createdCampaignIds: string[] = [];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    prisma = moduleRef.get(PrismaService);
    accessTokenService = moduleRef.get(AccessTokenService);
  });

  afterAll(async () => {
    const events = await prisma.event.findMany({ where: { campaignId: { in: createdCampaignIds } }, select: { id: true } });
    const eventIds = events.map((e) => e.id);
    await prisma.order.deleteMany({ where: { eventId: { in: eventIds } } });
    await prisma.event.deleteMany({ where: { id: { in: eventIds } } });
    await prisma.campaign.deleteMany({ where: { id: { in: createdCampaignIds } } });
    await app.close();
  });

  it("GET /analytics/overview rechaza sin token (401)", async () => {
    const res = await request(app.getHttpServer()).get("/analytics/overview");
    expect(res.status).toBe(401);
  });

  it("GET /analytics/overview rechaza a un Operador (403)", async () => {
    const token = accessTokenService.sign({ sub: "operator-1", role: Role.OPERATOR });
    const res = await request(app.getHttpServer()).get("/analytics/overview").set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(403);
  });

  it("GET /analytics/campaigns rechaza a un Operador (403)", async () => {
    const token = accessTokenService.sign({ sub: "operator-1", role: Role.OPERATOR });
    const res = await request(app.getHttpServer()).get("/analytics/campaigns").set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(403);
  });

  it("flujo real: un Super Admin ve una campaña recién sembrada con sus métricas correctas", async () => {
    const superAdminToken = accessTokenService.sign({ sub: "super-admin-1", role: Role.SUPER_ADMIN });
    const campaign = await prisma.campaign.create({
      data: { name: `Campaña analytics e2e ${Date.now()}`, description: "desc", currency: "USDT_BEP20", rules: "reglas" },
    });
    createdCampaignIds.push(campaign.id);
    const event = await prisma.event.create({
      data: {
        campaignId: campaign.id, name: "Evento analytics e2e", prizeDescription: "premio",
        eventDate: new Date(Date.now() - 60_000), selectionMethod: "BLOCKCHAIN", digitCount: 2,
        maxBuyersPerNumber: 1, numberPrice: 1, status: "ACTIVA",
      },
    });
    await prisma.order.create({
      data: {
        eventId: event.id, publicName: "Comprador E2E", whatsapp: "+50688880000", quantity: 1, unitPrice: 60, totalValue: 60,
        currency: "USDT_BEP20", status: "APROBADA", expiresAt: new Date(Date.now() + 60_000),
        numbers: { create: [{ eventId: event.id, number: 1 }] },
      },
    });

    const overviewRes = await request(app.getHttpServer()).get("/analytics/overview").set("Authorization", `Bearer ${superAdminToken}`);
    expect(overviewRes.status).toBe(200);
    expect(overviewRes.body.ordersByStatus.APROBADA).toBeGreaterThanOrEqual(1);

    const campaignsRes = await request(app.getHttpServer()).get("/analytics/campaigns").set("Authorization", `Bearer ${superAdminToken}`);
    expect(campaignsRes.status).toBe(200);
    const found = campaignsRes.body.find((c: { campaignId: string }) => c.campaignId === campaign.id);
    expect(found).toBeDefined();
    expect(found.totalOrders).toBe(1);
    expect(found.conversionRate).toBe(1);
    expect(found.revenue).toBe(60);
  });
});
```

- [ ] **Step 2: Confirmar que falla**

Run: `cd apps/api && npm run test:e2e -- src/modules/analytics/presentation/analytics.controller.e2e-spec.ts`
Expected: FAIL — 404 (ninguna ruta `/analytics/*` registrada todavía)

- [ ] **Step 3: Implementación**

```typescript
// apps/api/src/modules/analytics/presentation/analytics.controller.ts
import { Controller, Get, UseGuards } from "@nestjs/common";
import { Role } from "@verixc/shared";
import { JwtAuthGuard } from "../../auth/presentation/jwt-auth.guard";
import { Roles } from "../../auth/presentation/roles.decorator";
import { RolesGuard } from "../../auth/presentation/roles.guard";
import { GetAnalyticsOverviewUseCase } from "../application/get-analytics-overview.use-case";
import { ListCampaignAnalyticsUseCase } from "../application/list-campaign-analytics.use-case";

@Controller("analytics")
@UseGuards(JwtAuthGuard, RolesGuard)
export class AnalyticsController {
  constructor(
    private readonly getOverview: GetAnalyticsOverviewUseCase,
    private readonly listCampaigns: ListCampaignAnalyticsUseCase,
  ) {}

  @Get("overview")
  @Roles(Role.SUPER_ADMIN)
  overview() {
    return this.getOverview.execute();
  }

  @Get("campaigns")
  @Roles(Role.SUPER_ADMIN)
  campaigns() {
    return this.listCampaigns.execute();
  }
}
```

```typescript
// apps/api/src/modules/analytics/analytics.module.ts
import { Module } from "@nestjs/common";
import { ANALYTICS_REPOSITORY } from "./domain/analytics.repository";
import { PrismaAnalyticsRepository } from "./infrastructure/prisma-analytics.repository";
import { GetAnalyticsOverviewUseCase } from "./application/get-analytics-overview.use-case";
import { ListCampaignAnalyticsUseCase } from "./application/list-campaign-analytics.use-case";
import { AnalyticsController } from "./presentation/analytics.controller";

@Module({
  imports: [],
  controllers: [AnalyticsController],
  providers: [
    { provide: ANALYTICS_REPOSITORY, useClass: PrismaAnalyticsRepository },
    GetAnalyticsOverviewUseCase,
    ListCampaignAnalyticsUseCase,
  ],
})
export class AnalyticsModule {}
```

Modificar `apps/api/src/app.module.ts` — 2 líneas, mismo patrón exacto de `PublicWinnersModule`:

```typescript
import { AnalyticsModule } from "./modules/analytics/analytics.module";
// ... en el array imports, junto a los demás módulos:
AnalyticsModule,
```

- [ ] **Step 4: Confirmar que pasa**

Run: `cd apps/api && npm run test:e2e -- src/modules/analytics/presentation/analytics.controller.e2e-spec.ts`
Expected: PASS — 4 tests.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/modules/analytics/presentation apps/api/src/modules/analytics/analytics.module.ts apps/api/src/app.module.ts
git commit -m "feat: analytics controller (SUPER_ADMIN only) + module registration"
```

---

### Task 6: `AnalyticsScreen.tsx` — rama de rol + KPIs globales + par conversión/distribución

**Files:**
- Create: `apps/web/src/features/analytics/AnalyticsScreen.tsx`
- Create: `apps/web/src/features/analytics/AnalyticsScreen.test.tsx`
- Modify: `apps/web/src/shared/copy.ts` (nuevo namespace `analytics`)

**Interfaces:**
- Consumes: `GET /analytics/overview` (Task 5), `useAuth()` (existente), `AppShell` (existente), `Card`/`CardHeader`/`CardTitle`/`CardContent`/`Badge` (existentes, Módulo 8), `copy.orders.statusNames` (existente), `copy.dashboard.welcome` (existente).
- Produces: `AnalyticsScreen` (componente) — consumido por Task 8 (enrutamiento) y extendido por Task 7 (tabla).

Antes de escribir este código, si no lo tienes ya en contexto, relee `apps/web/src/app/RootScreen.tsx` (patrón de branch por rol) y `apps/web/src/features/campaigns/OrdersListScreen.tsx` (mapeo `ORDER_STATUS_BADGE_VARIANT` de los 7 estados — ya reproducido abajo con los mismos valores exactos, pero confírmalo contra el archivo real si algo no calza).

- [ ] **Step 1: Añadir el namespace `analytics` a `copy.ts`**

Editar `apps/web/src/shared/copy.ts`, agregando (en cualquier punto del objeto `copy`, junto a los demás namespaces):

```typescript
  analytics: {
    title: "Analíticas",
    loading: "Cargando analíticas…",
    totalOrdersLabel: "Total de órdenes",
    conversionRateLabel: "Tasa de conversión",
    revenueLabel: "Ingresos",
    drawsCompletedLabel: "Sorteos completados",
    prizeDeliveriesLabel: "Premios entregados / pendientes",
    orderStatusDistributionTitle: "Distribución de órdenes por estado",
    campaignsTableTitle: "Campañas",
    campaignNameColumn: "Nombre",
    statusColumn: "Estado",
    ordersColumn: "Órdenes",
    conversionColumn: "Conversión",
    statusesColumn: "Estados",
    revenueColumn: "Ingresos",
    drawsColumn: "Sorteos",
    prizesColumn: "Premios",
    noCampaigns: "Todavía no hay campañas.",
  },
```

- [ ] **Step 2: Escribir el test que falla**

```typescript
// apps/web/src/features/analytics/AnalyticsScreen.test.tsx
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../shared/api/http-client", async () => {
  const actual = await vi.importActual<typeof import("../../shared/api/http-client")>("../../shared/api/http-client");
  return { ...actual, apiFetch: vi.fn() };
});

import { apiFetch } from "../../shared/api/http-client";
import { AuthContext } from "../auth/hooks/AuthContext";
import { copy } from "../../shared/copy";
import { AnalyticsScreen } from "./AnalyticsScreen";

function renderScreen(role: "SUPER_ADMIN" | "OPERATOR") {
  const queryClient = new QueryClient();
  const value = {
    status: "AUTHENTICATED" as const,
    pendingAuthToken: null,
    role,
    setPendingAuth: vi.fn(),
    setAuthenticated: vi.fn(),
    clearSession: vi.fn(),
  };
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={value}>
        <AnalyticsScreen />
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
}

const OVERVIEW_FIXTURE = {
  totalOrders: 10,
  conversionRate: 0.6,
  revenueByCurrency: { USDT_BEP20: 120, USDC_BEP20: 0 },
  ordersByStatus: {
    RESERVADA: 1, PAGO_EN_VERIFICACION: 0, APROBADA: 6, RECHAZADA: 0, EXPIRADA: 3, CANCELADA: 0, REQUIERE_REVISION: 0,
  },
  drawsCompleted: 4,
  prizeDeliveries: { delivered: 3, pending: 1 },
};

describe("AnalyticsScreen", () => {
  it("Operador ve el mensaje de bienvenida y no llama a ningún endpoint de analíticas", async () => {
    renderScreen("OPERATOR");

    expect(await screen.findByText(copy.dashboard.welcome)).toBeInTheDocument();
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it("Super Admin ve un estado de carga mientras llegan los datos", () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockReturnValue(new Promise(() => undefined));
    renderScreen("SUPER_ADMIN");

    expect(screen.getByText(copy.analytics.loading)).toBeInTheDocument();
  });

  it("Super Admin ve los KPIs globales una vez cargan los datos", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string) =>
      path === "/analytics/overview" ? Promise.resolve(OVERVIEW_FIXTURE) : Promise.resolve([]),
    );
    renderScreen("SUPER_ADMIN");

    expect(await screen.findByText("10")).toBeInTheDocument();
    expect(screen.getByText("4")).toBeInTheDocument();
    expect(screen.getByText("3 / 1")).toBeInTheDocument();
  });

  it("la tasa de conversión nunca aparece sin la distribución de órdenes por estado, en la misma vista", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string) =>
      path === "/analytics/overview" ? Promise.resolve(OVERVIEW_FIXTURE) : Promise.resolve([]),
    );
    renderScreen("SUPER_ADMIN");

    expect(await screen.findByText("60%")).toBeInTheDocument();
    expect(screen.getByText(copy.analytics.orderStatusDistributionTitle)).toBeInTheDocument();
    expect(screen.getByText(`${copy.orders.statusNames.APROBADA}: 6`)).toBeInTheDocument();
    expect(screen.getByText(`${copy.orders.statusNames.EXPIRADA}: 3`)).toBeInTheDocument();
  });
});
```

- [ ] **Step 3: Confirmar que falla**

Run: `cd apps/web && npx vitest run src/features/analytics/AnalyticsScreen.test.tsx`
Expected: FAIL — `Cannot find module './AnalyticsScreen'`

- [ ] **Step 4: Implementación**

```typescript
// apps/web/src/features/analytics/AnalyticsScreen.tsx
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "../../shared/api/http-client";
import { copy } from "../../shared/copy";
import { AppShell } from "../../shared/components/AppShell";
import { useAuth } from "../auth/hooks/AuthContext";
import { Badge } from "../../shared/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "../../shared/components/ui/card";

export type OrderStatus =
  | "RESERVADA" | "PAGO_EN_VERIFICACION" | "APROBADA" | "RECHAZADA" | "EXPIRADA" | "CANCELADA" | "REQUIERE_REVISION";
export type Currency = "USDT_BEP20" | "USDC_BEP20";

export const ORDER_STATUS_BADGE_VARIANT: Record<OrderStatus, "success" | "warning" | "danger" | "neutral"> = {
  RESERVADA: "neutral",
  PAGO_EN_VERIFICACION: "warning",
  APROBADA: "success",
  RECHAZADA: "danger",
  EXPIRADA: "danger",
  CANCELADA: "danger",
  REQUIERE_REVISION: "warning",
};

export const ORDER_STATUSES: OrderStatus[] = [
  "RESERVADA", "PAGO_EN_VERIFICACION", "APROBADA", "RECHAZADA", "EXPIRADA", "CANCELADA", "REQUIERE_REVISION",
];

export interface AnalyticsOverview {
  totalOrders: number;
  conversionRate: number;
  revenueByCurrency: Record<Currency, number>;
  ordersByStatus: Record<OrderStatus, number>;
  drawsCompleted: number;
  prizeDeliveries: { delivered: number; pending: number };
}

export function formatPercent(rate: number): string {
  return `${Math.round(rate * 100)}%`;
}

export function OrderStatusDistribution({ ordersByStatus }: { ordersByStatus: Record<OrderStatus, number> }) {
  return (
    <div className="flex flex-wrap gap-2">
      {ORDER_STATUSES.map((status) => (
        <Badge key={status} variant={ORDER_STATUS_BADGE_VARIANT[status]}>
          {copy.orders.statusNames[status]}: {ordersByStatus[status]}
        </Badge>
      ))}
    </div>
  );
}

export function AnalyticsScreen() {
  const { role } = useAuth();

  if (role === "OPERATOR") {
    return (
      <AppShell>
        <Card>
          <CardContent className="pt-6 text-text-secondary">{copy.dashboard.welcome}</CardContent>
        </Card>
      </AppShell>
    );
  }

  return <SuperAdminAnalytics />;
}

function SuperAdminAnalytics() {
  const overviewQuery = useQuery({
    queryKey: ["analytics", "overview"],
    queryFn: () => apiFetch<AnalyticsOverview>("/analytics/overview"),
  });

  if (overviewQuery.isLoading) {
    return (
      <AppShell>
        <p className="text-text-secondary">{copy.analytics.loading}</p>
      </AppShell>
    );
  }

  const overview = overviewQuery.data;

  return (
    <AppShell>
      <h1 className="mb-6 text-xl font-bold text-text-primary">{copy.analytics.title}</h1>

      {overview && (
        <>
          <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-4">
            <Card>
              <CardHeader>
                <CardTitle>{copy.analytics.totalOrdersLabel}</CardTitle>
              </CardHeader>
              <CardContent className="text-3xl font-bold text-text-primary">{overview.totalOrders}</CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>{copy.analytics.revenueLabel} (USDT)</CardTitle>
              </CardHeader>
              <CardContent className="text-3xl font-bold text-text-primary">{overview.revenueByCurrency.USDT_BEP20.toFixed(2)}</CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>{copy.analytics.revenueLabel} (USDC)</CardTitle>
              </CardHeader>
              <CardContent className="text-3xl font-bold text-text-primary">{overview.revenueByCurrency.USDC_BEP20.toFixed(2)}</CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>{copy.analytics.drawsCompletedLabel}</CardTitle>
              </CardHeader>
              <CardContent className="text-3xl font-bold text-text-primary">{overview.drawsCompleted}</CardContent>
            </Card>
          </div>

          <div className="mb-6 grid grid-cols-1 gap-4 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>{copy.analytics.conversionRateLabel}</CardTitle>
              </CardHeader>
              <CardContent className="text-3xl font-bold text-text-primary">{formatPercent(overview.conversionRate)}</CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>{copy.analytics.orderStatusDistributionTitle}</CardTitle>
              </CardHeader>
              <CardContent>
                <OrderStatusDistribution ordersByStatus={overview.ordersByStatus} />
              </CardContent>
            </Card>
          </div>

          <Card className="mb-6">
            <CardHeader>
              <CardTitle>{copy.analytics.prizeDeliveriesLabel}</CardTitle>
            </CardHeader>
            <CardContent className="text-3xl font-bold text-text-primary">
              {overview.prizeDeliveries.delivered} / {overview.prizeDeliveries.pending}
            </CardContent>
          </Card>
        </>
      )}
    </AppShell>
  );
}
```

**Nota:** este componente todavía no renderiza la tabla de campañas (llega en la Task 7) ni hace la query `/analytics/campaigns`. Los tests de esta tarea no lo requieren.

- [ ] **Step 5: Confirmar que pasa**

Run: `cd apps/web && npx vitest run src/features/analytics/AnalyticsScreen.test.tsx`
Expected: PASS — 4 tests.

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/features/analytics apps/web/src/shared/copy.ts
git commit -m "feat: AnalyticsScreen — rama de rol, KPIs globales, par conversión/distribución"
```

---

### Task 7: `AnalyticsScreen.tsx` — tabla de campañas ordenable

**Files:**
- Modify: `apps/web/src/features/analytics/AnalyticsScreen.tsx`
- Modify: `apps/web/src/features/analytics/AnalyticsScreen.test.tsx`

**Interfaces:**
- Consumes: `GET /analytics/campaigns` (Task 5); `OrderStatusDistribution`, `ORDER_STATUSES`, `formatPercent`, `Currency`, `OrderStatus` (Task 6, mismo archivo); `Table`/`TableHeader`/`TableBody`/`TableRow`/`TableHead`/`TableCell` (existentes, Módulo 8).
- Produces: `AnalyticsScreen` completo — consumido por Task 8 (enrutamiento).

- [ ] **Step 1: Extender el test con la tabla y el ordenamiento**

Añadir a `apps/web/src/features/analytics/AnalyticsScreen.test.tsx` (junto al fixture ya existente, agregar):

```typescript
const CAMPAIGNS_FIXTURE = [
  {
    campaignId: "c1", campaignName: "Zeta Rifa", campaignStatus: "ACTIVA", currency: "USDT_BEP20",
    totalOrders: 5, conversionRate: 0.4,
    ordersByStatus: { RESERVADA: 1, PAGO_EN_VERIFICACION: 0, APROBADA: 2, RECHAZADA: 1, EXPIRADA: 1, CANCELADA: 0, REQUIERE_REVISION: 0 },
    revenue: 200, drawsCompleted: 1, prizeDeliveries: { delivered: 1, pending: 0 },
  },
  {
    campaignId: "c2", campaignName: "Alfa Rifa", campaignStatus: "BORRADOR", currency: "USDT_BEP20",
    totalOrders: 2, conversionRate: 1,
    ordersByStatus: { RESERVADA: 0, PAGO_EN_VERIFICACION: 0, APROBADA: 2, RECHAZADA: 0, EXPIRADA: 0, CANCELADA: 0, REQUIERE_REVISION: 0 },
    revenue: 90, drawsCompleted: 0, prizeDeliveries: { delivered: 0, pending: 0 },
  },
];

function mockApiFetch(overview = OVERVIEW_FIXTURE, campaigns = CAMPAIGNS_FIXTURE) {
  (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string) =>
    path === "/analytics/overview" ? Promise.resolve(overview) : Promise.resolve(campaigns),
  );
}
```

Y agregar, dentro del `describe("AnalyticsScreen", ...)`:

```typescript
  it("muestra la tabla de campañas con nombre, conversión y su propia distribución de estados", async () => {
    mockApiFetch();
    renderScreen("SUPER_ADMIN");

    expect(await screen.findByText("Zeta Rifa")).toBeInTheDocument();
    expect(screen.getByText("Alfa Rifa")).toBeInTheDocument();
    expect(screen.getByText("40%")).toBeInTheDocument();
    expect(screen.getByText(`${copy.orders.statusNames.RECHAZADA}: 1`)).toBeInTheDocument();
  });

  it("muestra un mensaje cuando no hay campañas", async () => {
    mockApiFetch(OVERVIEW_FIXTURE, []);
    renderScreen("SUPER_ADMIN");

    await waitFor(() => expect(screen.getByText(copy.analytics.noCampaigns)).toBeInTheDocument());
  });

  it("ordena la tabla al hacer clic en el encabezado de una columna", async () => {
    mockApiFetch();
    renderScreen("SUPER_ADMIN");
    const user = userEvent.setup();
    await screen.findByText("Zeta Rifa");

    await user.click(screen.getByRole("button", { name: copy.analytics.campaignNameColumn }));

    const rows = screen.getAllByRole("row").slice(1); // primera fila es el encabezado
    expect(rows[0]).toHaveTextContent("Alfa Rifa");
    expect(rows[1]).toHaveTextContent("Zeta Rifa");
  });
```

Y añadir el import de `userEvent` al inicio del archivo (junto a los demás imports):

```typescript
import userEvent from "@testing-library/user-event";
```

- [ ] **Step 2: Confirmar que falla**

Run: `cd apps/web && npx vitest run src/features/analytics/AnalyticsScreen.test.tsx`
Expected: FAIL — los 3 tests nuevos fallan (no existe tabla ni botón de ordenamiento todavía).

- [ ] **Step 3: Implementación**

En `apps/web/src/features/analytics/AnalyticsScreen.tsx`:

1. Añadir imports:

```typescript
import { useMemo, useState } from "react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../../shared/components/ui/table";
```

2. Añadir, junto a `AnalyticsOverview`, la interfaz de campaña y el tipo de columna ordenable:

```typescript
export interface CampaignAnalytics {
  campaignId: string;
  campaignName: string;
  campaignStatus: "BORRADOR" | "ACTIVA" | "FINALIZADA" | "CANCELADA";
  currency: Currency;
  totalOrders: number;
  conversionRate: number;
  ordersByStatus: Record<OrderStatus, number>;
  revenue: number;
  drawsCompleted: number;
  prizeDeliveries: { delivered: number; pending: number };
}

type SortableColumn = "campaignName" | "totalOrders" | "conversionRate" | "revenue" | "drawsCompleted";

const SORTABLE_COLUMNS: Array<{ key: SortableColumn; label: string }> = [
  { key: "campaignName", label: copy.analytics.campaignNameColumn },
  { key: "totalOrders", label: copy.analytics.ordersColumn },
  { key: "conversionRate", label: copy.analytics.conversionColumn },
  { key: "revenue", label: copy.analytics.revenueColumn },
  { key: "drawsCompleted", label: copy.analytics.drawsColumn },
];
```

3. Reemplazar `function SuperAdminAnalytics()` completo por:

```typescript
function SuperAdminAnalytics() {
  const overviewQuery = useQuery({
    queryKey: ["analytics", "overview"],
    queryFn: () => apiFetch<AnalyticsOverview>("/analytics/overview"),
  });
  const campaignsQuery = useQuery({
    queryKey: ["analytics", "campaigns"],
    queryFn: () => apiFetch<CampaignAnalytics[]>("/analytics/campaigns"),
  });

  const [sortColumn, setSortColumn] = useState<SortableColumn>("campaignName");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("asc");

  const sortedCampaigns = useMemo(() => {
    const rows = campaignsQuery.data ?? [];
    const sorted = [...rows].sort((a, b) => {
      const aValue = a[sortColumn];
      const bValue = b[sortColumn];
      if (typeof aValue === "string" && typeof bValue === "string") return aValue.localeCompare(bValue);
      return (aValue as number) - (bValue as number);
    });
    return sortDirection === "asc" ? sorted : sorted.reverse();
  }, [campaignsQuery.data, sortColumn, sortDirection]);

  function handleSort(column: SortableColumn) {
    if (column === sortColumn) {
      setSortDirection((current) => (current === "asc" ? "desc" : "asc"));
    } else {
      setSortColumn(column);
      setSortDirection("asc");
    }
  }

  if (overviewQuery.isLoading) {
    return (
      <AppShell>
        <p className="text-text-secondary">{copy.analytics.loading}</p>
      </AppShell>
    );
  }

  const overview = overviewQuery.data;

  return (
    <AppShell>
      <h1 className="mb-6 text-xl font-bold text-text-primary">{copy.analytics.title}</h1>

      {overview && (
        <>
          <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-4">
            <Card>
              <CardHeader>
                <CardTitle>{copy.analytics.totalOrdersLabel}</CardTitle>
              </CardHeader>
              <CardContent className="text-3xl font-bold text-text-primary">{overview.totalOrders}</CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>{copy.analytics.revenueLabel} (USDT)</CardTitle>
              </CardHeader>
              <CardContent className="text-3xl font-bold text-text-primary">{overview.revenueByCurrency.USDT_BEP20.toFixed(2)}</CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>{copy.analytics.revenueLabel} (USDC)</CardTitle>
              </CardHeader>
              <CardContent className="text-3xl font-bold text-text-primary">{overview.revenueByCurrency.USDC_BEP20.toFixed(2)}</CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>{copy.analytics.drawsCompletedLabel}</CardTitle>
              </CardHeader>
              <CardContent className="text-3xl font-bold text-text-primary">{overview.drawsCompleted}</CardContent>
            </Card>
          </div>

          <div className="mb-6 grid grid-cols-1 gap-4 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>{copy.analytics.conversionRateLabel}</CardTitle>
              </CardHeader>
              <CardContent className="text-3xl font-bold text-text-primary">{formatPercent(overview.conversionRate)}</CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>{copy.analytics.orderStatusDistributionTitle}</CardTitle>
              </CardHeader>
              <CardContent>
                <OrderStatusDistribution ordersByStatus={overview.ordersByStatus} />
              </CardContent>
            </Card>
          </div>

          <Card className="mb-6">
            <CardHeader>
              <CardTitle>{copy.analytics.prizeDeliveriesLabel}</CardTitle>
            </CardHeader>
            <CardContent className="text-3xl font-bold text-text-primary">
              {overview.prizeDeliveries.delivered} / {overview.prizeDeliveries.pending}
            </CardContent>
          </Card>
        </>
      )}

      <h2 className="mb-2 text-lg font-bold text-text-primary">{copy.analytics.campaignsTableTitle}</h2>
      {campaignsQuery.isLoading ? (
        <p className="text-text-secondary">{copy.analytics.loading}</p>
      ) : sortedCampaigns.length === 0 ? (
        <p className="text-text-secondary">{copy.analytics.noCampaigns}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              {SORTABLE_COLUMNS.map((column) => (
                <TableHead key={column.key}>
                  <button type="button" onClick={() => handleSort(column.key)} className="font-semibold hover:text-text-primary">
                    {column.label}
                  </button>
                </TableHead>
              ))}
              <TableHead>{copy.analytics.statusColumn}</TableHead>
              <TableHead>{copy.analytics.statusesColumn}</TableHead>
              <TableHead>{copy.analytics.prizesColumn}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sortedCampaigns.map((campaign) => (
              <TableRow key={campaign.campaignId}>
                <TableCell>{campaign.campaignName}</TableCell>
                <TableCell>{campaign.totalOrders}</TableCell>
                <TableCell>{formatPercent(campaign.conversionRate)}</TableCell>
                <TableCell>{campaign.revenue.toFixed(2)} {campaign.currency}</TableCell>
                <TableCell>{campaign.drawsCompleted}</TableCell>
                <TableCell>{campaign.campaignStatus}</TableCell>
                <TableCell>
                  <OrderStatusDistribution ordersByStatus={campaign.ordersByStatus} />
                </TableCell>
                <TableCell>{campaign.prizeDeliveries.delivered} / {campaign.prizeDeliveries.pending}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </AppShell>
  );
}
```

- [ ] **Step 4: Confirmar que pasa**

Run: `cd apps/web && npx vitest run src/features/analytics/AnalyticsScreen.test.tsx`
Expected: PASS — 7 tests.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/features/analytics
git commit -m "feat: AnalyticsScreen — tabla de campañas ordenable con distribución por fila"
```

---

### Task 8: Integrar `AnalyticsScreen` en `/admin` — eliminar el placeholder

**Files:**
- Modify: `apps/web/src/app/AppRouter.tsx` (1 línea: import + elemento de la ruta `/admin`)
- Delete: `apps/web/src/app/DashboardPlaceholderScreen.tsx`

**Interfaces:**
- Consumes: `AnalyticsScreen` (Task 7).
- Produces: ruta `/admin` renderiza `AnalyticsScreen` para ambos roles.

Confirmado durante la investigación de este plan: `DashboardPlaceholderScreen.tsx` no tiene archivo de test propio, y su único uso en todo el código es la línea de `AppRouter.tsx` que esta tarea reemplaza — no hay nada más que limpiar.

- [ ] **Step 1: Modificar `AppRouter.tsx`**

En `apps/web/src/app/AppRouter.tsx`, reemplazar:

```typescript
import { DashboardPlaceholderScreen } from "./DashboardPlaceholderScreen";
```

por:

```typescript
import { AnalyticsScreen } from "../features/analytics/AnalyticsScreen";
```

Y reemplazar:

```typescript
        <Route path="/admin" element={<DashboardPlaceholderScreen />} />
```

por:

```typescript
        <Route path="/admin" element={<AnalyticsScreen />} />
```

- [ ] **Step 2: Eliminar el placeholder**

```bash
rm apps/web/src/app/DashboardPlaceholderScreen.tsx
```

- [ ] **Step 3: Correr la regresión completa de frontend**

Run: `cd apps/web && npx vitest run`
Expected: PASS — todos los tests, incluyendo `App.test.tsx` (no depende del contenido de `/admin`, solo verifica la redirección de un usuario no autenticado) y `RootScreen.test.tsx` (renderiza `<div>panel admin</div>` de prueba en `/admin`, no el componente real — no se ve afectado).

- [ ] **Step 4: Commit**

```bash
git add apps/web/src/app/AppRouter.tsx
git rm apps/web/src/app/DashboardPlaceholderScreen.tsx
git commit -m "feat: reemplazar DashboardPlaceholderScreen por AnalyticsScreen en /admin"
```

---

### Task 9: Cierre del módulo

**Files:** ninguno nuevo — solo verificación.

- [ ] **Step 1: Regresión completa de backend (unit + integración)**

Run: `cd apps/api && set -a && source ../../.env && set +a && npx jest`
Expected: todos los tests en verde, incluyendo los del módulo `analytics` de las Tasks 1-4.

- [ ] **Step 2: Regresión completa de backend (e2e)**

Run: `cd apps/api && npm run test:e2e`
Expected: todos los tests en verde, incluyendo `analytics.controller.e2e-spec.ts` de la Task 5.

- [ ] **Step 3: Regresión completa de frontend**

Run: `cd apps/web && npx vitest run`
Expected: todos los tests en verde.

- [ ] **Step 4: Verificar el punto de enrutamiento único**

Run: `git diff --stat 2f35e0f..HEAD -- apps/web/src/app` (`2f35e0f` es el HEAD del repo al momento de escribir este plan — el commit del spec aprobado, justo antes de la Task 1)
Expected: el único archivo modificado en `apps/web/src/app` es `AppRouter.tsx` (más la eliminación de `DashboardPlaceholderScreen.tsx`), confirmando que el spec §2 se respetó — el módulo vive aislado en `apps/api/src/modules/analytics/` y `apps/web/src/features/analytics/`, sin tocar ningún otro módulo existente.

- [ ] **Step 5: Reportar cierre**

Sin checkpoint de validación manual (spec §9 — este módulo no maneja dinero directamente ni lógica de sorteo/blockchain). El módulo se da por cerrado con la suite automatizada completa en verde. Reportar al usuario el conteo final de tests (backend unit+integración, backend e2e, frontend) y confirmar que el módulo está listo para aprobación de cierre.

---

## Autorrevisión

**1. Cobertura del spec:**
- §3 (sin librería de gráficos) → ninguna dependencia nueva en ninguna tarea. ✅
- §4 (arquitectura hexagonal) → Tasks 1-5, mismo patrón de `public-winners`. ✅
- §4.1 (definiciones de negocio: ingresos solo `APROBADA`, conversión, premios pendientes, sorteos completados, división por cero) → todas fijadas verbatim en Task 1 y verificadas con tests explícitos (incluyendo un test por cada uno de los 6 estados excluidos del ingreso). ✅
- §4.1 (condición no negociable: conversión nunca sin distribución) → verificada explícitamente en el test de Task 6 ("la tasa de conversión nunca aparece sin la distribución...") a nivel global, y en Task 7 la misma pareja se repite por fila de campaña (`OrderStatusDistribution` reutilizado). ✅
- §5 (rama de rol, sin llamada HTTP para Operador) → test explícito en Task 6 (`expect(apiFetch).not.toHaveBeenCalled()`). ✅
- §5.1 (layout: KPIs, par conversión/distribución, tabla ordenable) → Tasks 6-7. ✅
- §6 (fuera de alcance: gráficos, filtro de fechas, drill-down, métricas de staff) → ninguna tarea los incluye. ✅
- §7 (sin caché) → ningún use case ni repositorio implementa caché; cada llamada recalcula desde Postgres. ✅
- §8 (testing: rigor puntual en domain, integración con limpieza FK-ordenada, use cases delgados, e2e con guard + flujo real, frontend con aserción de no-llamada-HTTP) → Tasks 1-7 cubren cada punto exactamente. ✅
- §2 (único punto de enrutamiento, eliminación del placeholder) → Task 8. ✅
- §9 (cierre sin checkpoint manual) → Task 9. ✅

**2. Escaneo de placeholders:** ningún "TBD"/"TODO" en ningún paso; todos los pasos de código tienen el código completo, no descripciones. El único punto que deliberadamente no incluye contenido es la Task 6 (la tabla de campañas), y está explícitamente documentado como diferido a la Task 7, no como un placeholder olvidado.

**3. Consistencia de tipos/firmas entre tareas:**
- `RawOverviewData`/`RawCampaignData` (Task 2) usan `Partial<Record<OrderStatus, Partial<Record<Currency, number>>>>` para `totalValueByStatusAndCurrency` — mismo tipo exacto que consume `sumRevenueByCurrency` (Task 1). Verificado.
- `AnalyticsOverview`/`CampaignAnalytics` (Task 1) son el tipo de retorno exacto de `GetAnalyticsOverviewUseCase.execute()`/`ListCampaignAnalyticsUseCase.execute()` (Tasks 3-4) — sin una capa de `...Response` adicional, porque a diferencia de `RecentWinner` (que necesita convertir `Date` a ISO string), estos tipos no contienen fechas y no necesitan reserialización. Documentado explícitamente para que quien implemente no busque un tipo `AnalyticsOverviewResponse` que no existe.
- `OrderStatus`/`Currency` (backend, Task 1) y `OrderStatus`/`Currency` (frontend, Task 6) son declaraciones independientes con los mismos 7/2 valores literales — mismo patrón ya establecido en el proyecto (`OrdersListScreen.tsx` también declara su propio `OrderStatus` local en vez de importar uno compartido entre frontend y backend, que no existe — confirmado que `@verixc/shared` solo exporta `Role`).
- `ORDER_STATUS_BADGE_VARIANT` (Task 6, frontend) usa los mismos 7 valores y el mismo mapeo de variantes que `OrdersListScreen.tsx` ya usa en producción — confirmado leyendo el archivo real durante la investigación de este plan, no asumido.

**4. Decisión de right-sizing (registrada según lo pedido):** las 4 funciones de `domain/analytics-calculations.ts` se agrupan en una sola tarea (Task 1) porque comparten un mismo archivo pequeño, no tienen dependencias entre sí más allá de tipos comunes, y su ciclo de test natural es un solo archivo de spec — dividirlas en 4 tareas separadas habría sido sobre-fragmentación sin beneficio real de revisión (un revisor no aprobaría una función de este grupo mientras rechaza otra por razones distintas). La pantalla de frontend sí se dividió en 2 tareas (Task 6: rama de rol + KPIs; Task 7: tabla ordenable) porque son dos unidades genuinamente separables para revisión — un revisor podría aprobar los KPIs globales mientras señala un problema puramente en la lógica de ordenamiento de la tabla, y son suficientemente grandes en conjunto (formulario completo + tabla con 8 columnas + interacción de click) para justificar dos ciclos TDD en vez de uno solo.

---

## Handoff de ejecución

Dos opciones:

**1. Subagent-Driven (recomendado)** — despacho un subagente fresco por tarea, con revisión entre tareas, iteración rápida.

**2. Inline Execution** — ejecución por lotes en esta misma sesión con checkpoints de revisión, el modo que has usado en todos los módulos anteriores de este proyecto.

¿Cuál prefieres?
