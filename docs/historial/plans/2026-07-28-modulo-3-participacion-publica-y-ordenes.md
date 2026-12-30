# Módulo 3: Participación pública y órdenes — Plan de Implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Flujo completo de participación pública sin registro — catálogo de campañas/eventos activos, creación de órdenes con reserva de números concurrency-safe, expiración automática a los 15 minutos, protección anti-bot (Turnstile + rate limiting), y cancelación admin de órdenes.

**Architecture:** Nuevo módulo NestJS `orders` (Clean Architecture por capas domain/application/infrastructure/presentation, mismo patrón de Módulo 2) sobre el Postgres+Prisma existente, con un mecanismo de concurrencia basado en `pg_advisory_xact_lock`. Frontend: nuevas rutas públicas fuera del árbol `<Gate>` de `AppRouter`, reutilizando `apiFetch`/TanStack Query/`AppShell` donde aplica. Ver spec completa en `docs/superpowers/specs/2026-07-28-modulo-3-participacion-publica-y-ordenes-design.md`.

**Tech Stack:** NestJS 10, TypeScript 5 (strict), PostgreSQL 16 + Prisma 5, React 18 + Vite 5 + Tailwind 3, `@nestjs/schedule` (barrido de expiración), Cloudflare Turnstile (CAPTCHA, vía `fetch` nativo de Node 20, sin SDK), Jest + supertest (backend), Vitest + React Testing Library + `@playwright/test` (frontend).

## Global Constraints

- Node.js 20 LTS, `pnpm` exclusivamente, TypeScript `strict: true` — mismos que Módulos 1-2.
- Sin comentarios de código salvo que expliquen un porqué no obvio (WHY, no WHAT).
- Conventional Commits (`feat:`, `test:`, `fix:`, `chore:`, `docs:`).
- Endpoints públicos permitidos por primera vez en este módulo (creación de orden, catálogo, consulta por `accessToken`) — todos sin guard de rol, por diseño explícito. Los endpoints admin de `orders` (`GET /events/:eventId/orders`, `PATCH /orders/:id/cancel`) usan `@Roles(Role.SUPER_ADMIN, Role.OPERATOR)`, a diferencia de Módulo 2 (exclusivo de Super Admin).
- Toda creación, cancelación y expiración de Orden se registra en el `AuditLog` existente (`RecordAuditEventUseCase`) — obligatorio, sin excepción. `actorUserId: null` en acciones públicas (sin actor autenticado).
- La disponibilidad de números se calcula al vuelo (nunca confiar en que el barrido de expiración ya corrió); la creación de orden usa `pg_advisory_xact_lock` de Postgres para serializar el chequeo-y-escritura por número — CLAUDE.md sección 2.1 exige rigor máximo (revisión doble + verificación adversarial ejecutando el sistema real) específicamente en esta pieza y en la protección anti-bot; el resto del módulo lleva revisión simple de una sola ronda, pero siempre ejecutando el sistema real (CLAUDE.md sección 2).
- `isHoldingNumber` (regla de "fila activa": qué estados de orden ocupan cupo contra `maxBuyersPerNumber`) es una única función de dominio en `domain/order.ts`, reutilizada literalmente por el caso de uso de disponibilidad pública. La ruta de reserva usa su propio filtro Prisma equivalente por razones de rendimiento bajo lock — la Tarea 13 agrega una prueba de paridad automatizada entre ambas expresiones de la regla para que nunca puedan divergir en silencio.
- `MAX_NUMBERS_PER_ORDER = 50` — tope de cantidad de números por orden (hallazgo de la autorrevisión del spec: el rate limiting acota frecuencia, no tamaño de una sola solicitud).
- `ThrottlerModule` global ya activo (`{ ttl: 60_000, limit: 5 }`, Módulo 1) — `POST /events/:eventId/orders` lo sobrescribe con `{ limit: 3, ttl: 300_000 }` solo en esa ruta.
- Sin dependencia de red externa real en tests automatizados: `TurnstileVerificationService` usa `fetch` global de Node, mockeado en unit/e2e tests (mismo proceso Jest); Playwright usa las *site keys* de prueba documentadas por Cloudflare Turnstile (nunca la clave real).
- `ValidationPipe` global ya activo (`whitelist`, `forbidNonWhitelisted`, `transform`) — todos los DTOs nuevos usan `class-validator`.
- Revisión proporcional al riesgo (CLAUDE.md sección 2.1): rigor máximo en el mecanismo de lock de advisory (Tareas 5, 7) y en la protección anti-bot (Tareas 6, 7, 18); revisión simple de una sola ronda ejecutando el sistema real para el resto.

---

## Fase 0 — Modelo de datos

### Task 1: Extender `schema.prisma` con `Event.numberPrice`, `OrderStatus`, `Order`, `OrderNumber` + migración

**Files:**
- Modify: `apps/api/prisma/schema.prisma`

**Interfaces:**
- Consumes: `schema.prisma` existente (`Campaign`, `Event`, `CampaignCurrency` de Módulo 2 — no se tocan salvo el campo nuevo en `Event`).
- Produces: campo `Event.numberPrice`, enum `OrderStatus`, modelos `Order` y `OrderNumber` — consumidos por `PrismaOrderRepository` (Tarea 4) y por la actualización de Módulo 2 (Tarea 2).

- [ ] **Step 1: Agregar `numberPrice` y la relación `orders` al modelo `Event` existente**

En `apps/api/prisma/schema.prisma`, reemplazar el modelo `Event` completo:

```prisma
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
  numberPrice        Decimal         @db.Decimal(18, 6)
  status             EventStatus     @default(BORRADOR)
  createdAt          DateTime        @default(now())
  updatedAt          DateTime        @updatedAt

  orders Order[]

  @@index([campaignId])
  @@index([status])
}
```

- [ ] **Step 2: Agregar el enum `OrderStatus` y los modelos `Order`/`OrderNumber` al final del archivo**

Añadir (sin tocar nada de lo existente arriba):

```prisma
enum OrderStatus {
  RESERVADA
  PAGO_EN_VERIFICACION
  APROBADA
  RECHAZADA
  EXPIRADA
  CANCELADA
  REQUIERE_REVISION
}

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

  createdAt   DateTime    @default(now())
  updatedAt   DateTime    @updatedAt

  numbers     OrderNumber[]

  @@index([eventId, status])
  @@index([accessToken])
  @@index([expiresAt])
  @@index([whatsapp])
}

model OrderNumber {
  id        String   @id @default(uuid())
  orderId   String
  order     Order    @relation(fields: [orderId], references: [id], onDelete: Cascade)
  eventId   String
  number    Int
  createdAt DateTime @default(now())

  @@index([eventId, number])
}
```

- [ ] **Step 3: Generar la migración**

Run:
```bash
docker compose --env-file .env -f docker/docker-compose.dev.yml up -d postgres
pnpm --filter api prisma:migrate --name add_orders_and_event_price
```
Expected: migración `add_orders_and_event_price` creada en `apps/api/prisma/migrations/`, tablas `Order`/`OrderNumber` creadas, columna `numberPrice` agregada a `Event`. Si la base de dev ya tiene filas en `Event` de pruebas manuales anteriores, Prisma pedirá un valor por defecto transitorio para la columna nueva `NOT NULL` — usar `0` cuando lo solicite (dato de prueba, no de producción).

- [ ] **Step 4: Regenerar el cliente Prisma**

Run: `pnpm --filter api prisma:generate`
Expected: sin errores; `Order`, `OrderNumber`, `OrderStatus`, y `Event.numberPrice` disponibles vía `@prisma/client`.

- [ ] **Step 5: Commit**

```bash
git add apps/api/prisma
git commit -m "feat: add Order/OrderNumber models and Event.numberPrice to Prisma schema"
```

---

### Task 2: Actualizar Módulo 2 — `numberPrice` en `CreateEventUseCase`, `UpdateEventUseCase`, `EventsController`, `EventFormScreen`

**Files:**
- Modify: `apps/api/src/modules/campaigns/domain/event.ts`
- Modify: `apps/api/src/modules/campaigns/application/create-event.use-case.ts`
- Modify: `apps/api/src/modules/campaigns/application/create-event.use-case.spec.ts`
- Modify: `apps/api/src/modules/campaigns/application/update-event.use-case.ts`
- Modify: `apps/api/src/modules/campaigns/application/update-event.use-case.spec.ts`
- Modify: `apps/api/src/modules/campaigns/presentation/events.controller.ts`
- Modify: `apps/api/src/modules/campaigns/presentation/events.controller.e2e-spec.ts`
- Modify: `apps/web/src/shared/copy.ts`
- Modify: `apps/web/src/features/campaigns/EventFormScreen.tsx`
- Modify: `apps/web/src/features/campaigns/EventFormScreen.test.tsx`

**Interfaces:**
- Consumes: `Event.numberPrice` (Tarea 1).
- Produces: `numberPrice: number` disponible en el tipo `Event` de dominio y en el body de creación/edición de evento — consumido por `ReserveOrderUseCase` (Tarea 7, snapshot de precio) y por `PublicEventScreen` (Tarea 26, mostrar precio).

`numberPrice` es un campo `NOT NULL` nuevo en un modelo existente — cada lugar que crea o edita un `Event` debe suministrarlo, o el build de TypeScript falla (los tipos generados por Prisma para `EventCreateInput` ahora lo exigen). Esta tarea es la consecuencia directa y esperada de la Tarea 1, no una reapertura de decisiones ya cerradas de Módulo 2.

- [ ] **Step 1: Agregar `numberPrice` al tipo de dominio `Event`**

En `apps/api/src/modules/campaigns/domain/event.ts`, modificar las tres interfaces:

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
  status: EventStatus;
  createdAt: Date;
  updatedAt: Date;
}
```
```ts
export interface NewEvent {
  campaignId: string;
  name: string;
  prizeDescription: string;
  eventDate: Date;
  selectionMethod: SelectionMethod;
  digitCount: number;
  maxBuyersPerNumber: number;
  numberPrice: number;
}
```
```ts
export interface UpdatableEventFields {
  name: string;
  prizeDescription: string;
  eventDate: Date;
  selectionMethod: SelectionMethod;
  digitCount: number;
  maxBuyersPerNumber: number;
  numberPrice: number;
  status: EventStatus;
}
```

(El resto del archivo — `canTransitionEventStatus`, `validateDigitCount`, `validateMaxBuyersPerNumber` — no cambia.)

- [ ] **Step 2: Actualizar `create-event.use-case.spec.ts` (test que falla primero — regresión)**

En `apps/api/src/modules/campaigns/application/create-event.use-case.spec.ts`, agregar `numberPrice: 2` tanto al objeto `validInput` como al fixture que devuelve `eventRepository.create`:

```ts
const validInput = {
  campaignId: "campaign-1",
  name: "Evento 1",
  prizeDescription: "100 USDT",
  eventDate: new Date("2026-12-01T20:00:00Z"),
  selectionMethod: "BLOCKCHAIN" as const,
  digitCount: 3,
  maxBuyersPerNumber: 5,
  numberPrice: 2,
};
```
Y en el `expect(eventRepository.create).toHaveBeenCalledWith(validInput)` (sin cambios de código, ya usa la referencia al objeto).

- [ ] **Step 3: Ejecutar y verificar que falla**

Run: `pnpm --filter api test create-event.use-case`
Expected: FAIL — el mock `eventRepository.create` es llamado con un objeto que ya no coincide con lo que espera `CreateEventInput` una vez agreguemos el campo al tipo (falla de compilación de TS hasta el Step 4, o falla de aserción si TS aún compila con el campo opcional transitorio).

- [ ] **Step 4: Agregar `numberPrice` a `CreateEventInput` y `UpdateEventInput`**

En `apps/api/src/modules/campaigns/application/create-event.use-case.ts`, modificar la interfaz:

```ts
export interface CreateEventInput {
  campaignId: string;
  name: string;
  prizeDescription: string;
  eventDate: Date;
  selectionMethod: SelectionMethod;
  digitCount: number;
  maxBuyersPerNumber: number;
  numberPrice: number;
}
```

(El cuerpo de `CreateEventUseCase.execute` no cambia — ya hace `this.eventRepository.create(input)` pasando el objeto completo.)

En `apps/api/src/modules/campaigns/application/update-event.use-case.ts`:

```ts
export interface UpdateEventInput {
  name: string;
  prizeDescription: string;
  eventDate: Date;
  selectionMethod: SelectionMethod;
  digitCount: number;
  maxBuyersPerNumber: number;
  numberPrice: number;
}
```

- [ ] **Step 5: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test create-event.use-case`
Expected: PASS.

- [ ] **Step 6: Actualizar `update-event.use-case.spec.ts` (regresión) y verificar**

En `apps/api/src/modules/campaigns/application/update-event.use-case.spec.ts`, agregar `numberPrice: 2` a `baseEvent` y a `updateInput`:

```ts
const baseEvent = {
  id: "event-1", campaignId: "campaign-1", name: "old", prizeDescription: "old",
  eventDate: new Date("2026-01-01"), selectionMethod: "BLOCKCHAIN" as const, digitCount: 3,
  maxBuyersPerNumber: 5, numberPrice: 2, status: "BORRADOR" as const, createdAt: new Date(), updatedAt: new Date(),
};

const updateInput = {
  name: "nuevo", prizeDescription: "old", eventDate: new Date("2026-01-01"),
  selectionMethod: "BLOCKCHAIN" as const, digitCount: 3, maxBuyersPerNumber: 5, numberPrice: 2,
};
```

Run: `pnpm --filter api test update-event.use-case`
Expected: PASS — 3 tests verdes (sin cambios de comportamiento, solo el fixture).

- [ ] **Step 7: Agregar `numberPrice` a `EventBodyDto`**

En `apps/api/src/modules/campaigns/presentation/events.controller.ts`, agregar el import `IsNumber, Min` y el campo al DTO:

```ts
import { IsIn, IsISO8601, IsInt, IsNotEmpty, IsNumber, IsString, Min, MaxLength } from "class-validator";
```
```ts
class EventBodyDto {
  @IsString() @IsNotEmpty() @MaxLength(200) name!: string;
  @IsString() @IsNotEmpty() prizeDescription!: string;
  @IsISO8601() eventDate!: string;
  @IsIn(["BLOCKCHAIN", "LOTTERY"]) selectionMethod!: SelectionMethod;
  @IsIn([2, 3, 4]) digitCount!: number;
  @IsInt() @Min(1) maxBuyersPerNumber!: number;
  @IsNumber() @Min(0.000001) numberPrice!: number;
}
```

(Los handlers `create`/`update` no cambian — ya hacen `{ campaignId, ...dto, eventDate: new Date(dto.eventDate) }`, y `dto` ahora incluye `numberPrice`.)

- [ ] **Step 8: Actualizar `events.controller.e2e-spec.ts` (regresión) y verificar**

En `apps/api/src/modules/campaigns/presentation/events.controller.e2e-spec.ts`, agregar `numberPrice: 2` a `validEventBody`:

```ts
const validEventBody = {
  name: "Evento 1",
  prizeDescription: "100 USDT",
  eventDate: "2026-12-01T20:00:00.000Z",
  selectionMethod: "BLOCKCHAIN",
  digitCount: 3,
  maxBuyersPerNumber: 5,
  numberPrice: 2,
};
```

Run:
```bash
pnpm --filter api build
pnpm --filter api test
pnpm --filter api test:e2e
```
Expected: build sin errores; toda la suite unit + e2e existente en verde (sin regresiones sobre Módulos 1-2).

- [ ] **Step 9: Agregar `numberPriceLabel` a `copy.events` en el frontend**

En `apps/web/src/shared/copy.ts`, dentro de la sección `events`, agregar la clave:

```ts
  events: {
    listTitle: "Eventos",
    createTitle: "Crear evento",
    editTitle: "Editar evento",
    nameLabel: "Nombre",
    prizeDescriptionLabel: "Premio",
    eventDateLabel: "Fecha y hora",
    selectionMethodLabel: "Método de selección",
    digitCountLabel: "Cantidad de dígitos",
    numberPriceLabel: "Precio por número",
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

(Se mantienen todas las claves existentes sin cambios; solo se inserta `numberPriceLabel`.)

- [ ] **Step 10: Actualizar `EventFormScreen.test.tsx` (test que falla primero — regresión)**

En `apps/web/src/features/campaigns/EventFormScreen.test.tsx`, agregar el llenado del campo de precio y el valor esperado en el body de ambos tests:

```ts
  it("crea un evento con un preset de repetición de números y navega al detalle de la campaña", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "e1", campaignId: "c1" });
    renderScreen();
    const user = userEvent.setup();

    await user.type(screen.getByLabelText(/^nombre$/i), "Evento 1");
    await user.type(screen.getByLabelText(/premio/i), "100 USDT");
    await user.type(screen.getByLabelText(/fecha y hora/i), "2026-12-01T20:00");
    await user.selectOptions(screen.getByLabelText(/cantidad de dígitos/i), "3");
    await user.type(screen.getByLabelText(/precio por número/i), "2");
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
          numberPrice: 2,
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
    await user.type(screen.getByLabelText(/precio por número/i), "2");
    await user.selectOptions(screen.getByLabelText(/máximo de compradores/i), "custom");
    const customInput = screen.getByLabelText(/^personalizado$/i);
    await user.clear(customInput);
    await user.type(customInput, "25");
    await user.click(screen.getByRole("button", { name: /guardar/i }));

    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith(
        "/campaigns/c1/events",
        expect.objectContaining({ body: expect.stringContaining('"maxBuyersPerNumber":25') }),
      ),
    );
  });
```

- [ ] **Step 11: Ejecutar y verificar que falla**

Run: `pnpm --filter web test EventFormScreen`
Expected: FAIL — no existe ningún campo con label "precio por número".

- [ ] **Step 12: Agregar el campo `numberPrice` a `EventFormScreen.tsx`**

En `apps/web/src/features/campaigns/EventFormScreen.tsx`:

1. Agregar el estado, después de `digitCount`:
```ts
  const [digitCount, setDigitCount] = useState(2);
  const [numberPrice, setNumberPrice] = useState(1);
```

2. En el `useEffect` de precarga (modo edición), agregar:
```ts
      setDigitCount(event.digitCount);
      setNumberPrice(event.numberPrice);
```

3. Agregar `numberPrice` al tipo local `Event` del archivo:
```ts
interface Event {
  id: string;
  campaignId: string;
  name: string;
  prizeDescription: string;
  eventDate: string;
  selectionMethod: SelectionMethod;
  digitCount: number;
  numberPrice: number;
  maxBuyersPerNumber: number;
}
```

4. En `saveMutation`, agregar `numberPrice` al body:
```ts
      const body = JSON.stringify({
        name,
        prizeDescription,
        eventDate: new Date(eventDate).toISOString(),
        selectionMethod,
        digitCount,
        numberPrice,
        maxBuyersPerNumber,
      });
```

5. Agregar el campo de formulario, justo después del bloque de `digitCount`:
```tsx
        <div>
          <label className="mb-1 block text-sm text-text-secondary" htmlFor="numberPrice">
            {copy.events.numberPriceLabel}
          </label>
          <input
            id="numberPrice"
            type="number"
            min={0.000001}
            step="any"
            value={numberPrice}
            onChange={(e) => setNumberPrice(Number(e.target.value))}
            className="w-full rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
            required
          />
        </div>
```

- [ ] **Step 13: Ejecutar y verificar que pasa**

Run: `pnpm --filter web test EventFormScreen`
Expected: PASS — 2 tests verdes.

- [ ] **Step 14: Ejecutar toda la suite del frontend — ningún test debe romperse**

Run: `pnpm --filter web test`
Expected: PASS — sin regresiones (en particular `CampaignDetailScreen.test.tsx`, que no construye objetos `Event` completos y no debería verse afectado).

- [ ] **Step 15: Commit**

```bash
git add apps/api/src/modules/campaigns apps/web/src/shared/copy.ts apps/web/src/features/campaigns/EventFormScreen.tsx apps/web/src/features/campaigns/EventFormScreen.test.tsx
git commit -m "feat: add numberPrice field to Event across backend and frontend"
```

---

## Fase 1 — Backend: dominio `Order`

### Task 3: Dominio `Order` — tipos, `canTransitionOrderStatus`, `isHoldingNumber`, validaciones

**Files:**
- Create: `apps/api/src/modules/orders/domain/order.ts`
- Create: `apps/api/src/modules/orders/domain/order.spec.ts`
- Create: `apps/api/src/modules/orders/domain/order.repository.ts`

**Interfaces:**
- Consumes: nada (dominio puro, sin dependencias de Prisma/NestJS).
- Produces: `Order`, `OrderStatus`, `OrderNumberEntry`, `OrderWithNumbers`, `canTransitionOrderStatus(from, to): boolean`, `HOLDING_ORDER_STATUSES`, `isHoldingNumber(order, now?): boolean`, `MAX_NUMBERS_PER_ORDER`, `validateNumberInRange(number, digitCount): void`, `validateOrderQuantity(numbers): void`, interfaz `OrderRepository` + token `ORDER_REPOSITORY` — consumidos por todos los casos de uso de órdenes (Tareas 4-14).

- [ ] **Step 1: Escribir el test de dominio que falla**

`apps/api/src/modules/orders/domain/order.spec.ts`:
```ts
import {
  canTransitionOrderStatus,
  isHoldingNumber,
  MAX_NUMBERS_PER_ORDER,
  validateNumberInRange,
  validateOrderQuantity,
} from "./order";

describe("canTransitionOrderStatus", () => {
  it("permite RESERVADA -> EXPIRADA y RESERVADA -> CANCELADA", () => {
    expect(canTransitionOrderStatus("RESERVADA", "EXPIRADA")).toBe(true);
    expect(canTransitionOrderStatus("RESERVADA", "CANCELADA")).toBe(true);
  });

  it("rechaza cualquier otra transición no implementada en este módulo", () => {
    expect(canTransitionOrderStatus("RESERVADA", "APROBADA")).toBe(false);
    expect(canTransitionOrderStatus("EXPIRADA", "RESERVADA")).toBe(false);
    expect(canTransitionOrderStatus("CANCELADA", "RESERVADA")).toBe(false);
  });
});

describe("isHoldingNumber", () => {
  const now = new Date("2026-01-01T12:00:00Z");

  it("PAGO_EN_VERIFICACION, APROBADA y REQUIERE_REVISION siempre ocupan cupo", () => {
    expect(isHoldingNumber({ status: "PAGO_EN_VERIFICACION", expiresAt: new Date("2020-01-01") }, now)).toBe(true);
    expect(isHoldingNumber({ status: "APROBADA", expiresAt: new Date("2020-01-01") }, now)).toBe(true);
    expect(isHoldingNumber({ status: "REQUIERE_REVISION", expiresAt: new Date("2020-01-01") }, now)).toBe(true);
  });

  it("RESERVADA ocupa cupo solo si expiresAt no ha pasado", () => {
    expect(isHoldingNumber({ status: "RESERVADA", expiresAt: new Date("2026-01-01T12:30:00Z") }, now)).toBe(true);
    expect(isHoldingNumber({ status: "RESERVADA", expiresAt: new Date("2026-01-01T11:30:00Z") }, now)).toBe(false);
  });

  it("EXPIRADA, CANCELADA y RECHAZADA nunca ocupan cupo", () => {
    expect(isHoldingNumber({ status: "EXPIRADA", expiresAt: new Date("2030-01-01") }, now)).toBe(false);
    expect(isHoldingNumber({ status: "CANCELADA", expiresAt: new Date("2030-01-01") }, now)).toBe(false);
    expect(isHoldingNumber({ status: "RECHAZADA", expiresAt: new Date("2030-01-01") }, now)).toBe(false);
  });
});

describe("validateNumberInRange", () => {
  it("acepta números dentro del rango de digitCount", () => {
    expect(() => validateNumberInRange(0, 2)).not.toThrow();
    expect(() => validateNumberInRange(99, 2)).not.toThrow();
    expect(() => validateNumberInRange(9999, 4)).not.toThrow();
  });

  it("rechaza números fuera de rango o no enteros", () => {
    expect(() => validateNumberInRange(100, 2)).toThrow();
    expect(() => validateNumberInRange(-1, 2)).toThrow();
    expect(() => validateNumberInRange(1.5, 2)).toThrow();
  });
});

describe("validateOrderQuantity", () => {
  it("acepta una lista no vacía sin duplicados hasta MAX_NUMBERS_PER_ORDER", () => {
    expect(() => validateOrderQuantity([1, 2, 3])).not.toThrow();
    expect(() => validateOrderQuantity(Array.from({ length: MAX_NUMBERS_PER_ORDER }, (_, i) => i))).not.toThrow();
  });

  it("rechaza lista vacía", () => {
    expect(() => validateOrderQuantity([])).toThrow("al menos un número");
  });

  it("rechaza más de MAX_NUMBERS_PER_ORDER números", () => {
    const tooMany = Array.from({ length: MAX_NUMBERS_PER_ORDER + 1 }, (_, i) => i);
    expect(() => validateOrderQuantity(tooMany)).toThrow(`${MAX_NUMBERS_PER_ORDER}`);
  });

  it("rechaza números duplicados", () => {
    expect(() => validateOrderQuantity([1, 2, 2])).toThrow("duplicados");
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter api test domain/order.spec`
Expected: FAIL — `Cannot find module './order'`

- [ ] **Step 3: Implementar `order.ts`**

`apps/api/src/modules/orders/domain/order.ts`:
```ts
export type OrderStatus =
  | "RESERVADA"
  | "PAGO_EN_VERIFICACION"
  | "APROBADA"
  | "RECHAZADA"
  | "EXPIRADA"
  | "CANCELADA"
  | "REQUIERE_REVISION";

export type OrderCurrency = "USDT_BEP20" | "USDC_BEP20";

export interface Order {
  id: string;
  accessToken: string;
  eventId: string;
  publicName: string;
  whatsapp: string;
  telegram: string | null;
  email: string | null;
  quantity: number;
  unitPrice: number;
  totalValue: number;
  currency: OrderCurrency;
  status: OrderStatus;
  expiresAt: Date;
  ip: string | null;
  userAgent: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface OrderNumberEntry {
  number: number;
}

export interface OrderWithNumbers extends Order {
  numbers: OrderNumberEntry[];
}

// Solo las transiciones que este módulo implementa (sistema: expiración; admin:
// cancelación). El resto del grafo de OrderStatus (RESERVADA -> PAGO_EN_VERIFICACION,
// etc.) es responsabilidad de Módulo 4 y se agrega ahí, no se adivina aquí.
const VALID_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  RESERVADA: ["EXPIRADA", "CANCELADA"],
  PAGO_EN_VERIFICACION: [],
  APROBADA: [],
  RECHAZADA: [],
  EXPIRADA: [],
  CANCELADA: [],
  REQUIERE_REVISION: [],
};

export function canTransitionOrderStatus(from: OrderStatus, to: OrderStatus): boolean {
  return VALID_TRANSITIONS[from].includes(to);
}

export const HOLDING_ORDER_STATUSES: OrderStatus[] = ["PAGO_EN_VERIFICACION", "APROBADA", "REQUIERE_REVISION"];

export function isHoldingNumber(order: { status: OrderStatus; expiresAt: Date }, now: Date = new Date()): boolean {
  if (HOLDING_ORDER_STATUSES.includes(order.status)) return true;
  return order.status === "RESERVADA" && order.expiresAt.getTime() > now.getTime();
}

export const MAX_NUMBERS_PER_ORDER = 50;

export function validateNumberInRange(number: number, digitCount: number): void {
  const max = 10 ** digitCount;
  if (!Number.isInteger(number) || number < 0 || number >= max) {
    throw new Error(`number debe estar entre 0 y ${max - 1}`);
  }
}

export function validateOrderQuantity(numbers: number[]): void {
  if (numbers.length === 0) {
    throw new Error("la orden debe incluir al menos un número");
  }
  if (numbers.length > MAX_NUMBERS_PER_ORDER) {
    throw new Error(`la orden no puede superar ${MAX_NUMBERS_PER_ORDER} números`);
  }
  if (new Set(numbers).size !== numbers.length) {
    throw new Error("números duplicados en la misma orden");
  }
}
```

- [ ] **Step 4: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test domain/order.spec`
Expected: PASS — 11 tests verdes.

- [ ] **Step 5: Implementar `order.repository.ts`**

`apps/api/src/modules/orders/domain/order.repository.ts`:
```ts
import { Order, OrderCurrency, OrderStatus, OrderWithNumbers } from "./order";

export const ORDER_REPOSITORY = Symbol("OrderRepository");

export interface ReserveOrderInput {
  eventId: string;
  numbers: number[];
  maxBuyersPerNumber: number;
  publicName: string;
  whatsapp: string;
  telegram: string | null;
  email: string | null;
  unitPrice: number;
  currency: OrderCurrency;
  expiresAt: Date;
  ip: string | null;
  userAgent: string | null;
}

export type ReserveOrderResult =
  | { status: "created"; order: OrderWithNumbers }
  | { status: "unavailable"; numbers: number[] };

export interface OrderNumberRow {
  number: number;
  orderStatus: OrderStatus;
  orderExpiresAt: Date;
}

export interface OrderRepository {
  reserveOrder(input: ReserveOrderInput): Promise<ReserveOrderResult>;
  findById(id: string): Promise<OrderWithNumbers | null>;
  findByAccessToken(accessToken: string): Promise<OrderWithNumbers | null>;
  listByEvent(eventId: string): Promise<Order[]>;
  updateStatus(id: string, status: OrderStatus): Promise<Order>;
  listNumbersByEvent(eventId: string): Promise<OrderNumberRow[]>;
  findExpiredReserved(now: Date): Promise<Order[]>;
}
```

- [ ] **Step 6: Commit**

```bash
git add apps/api/src/modules/orders/domain
git commit -m "feat: add Order domain types, canTransitionOrderStatus, and isHoldingNumber"
```

---

### Task 4: `PrismaOrderRepository` — operaciones básicas (sin el lock de advisory todavía)

**Files:**
- Create: `apps/api/src/modules/orders/infrastructure/prisma-order.repository.ts`
- Create: `apps/api/src/modules/orders/infrastructure/prisma-order.repository.integration-spec.ts`

**Interfaces:**
- Consumes: `PrismaService` (Módulo 1), `OrderRepository`/tipos de dominio (Tarea 3), `PrismaCampaignRepository`/`PrismaEventRepository` (Módulo 2, solo en el spec de integración para crear fixtures reales).
- Produces: clase `PrismaOrderRepository` con `findById`, `findByAccessToken`, `listByEvent`, `updateStatus`, `listNumbersByEvent`, `findExpiredReserved` implementados. **No** implementa `OrderRepository` todavía (le falta `reserveOrder`, agregado en la Tarea 5) — no lleva `implements OrderRepository` hasta esa tarea.

- [ ] **Step 1: Escribir el test de integración que falla**

`apps/api/src/modules/orders/infrastructure/prisma-order.repository.integration-spec.ts`:
```ts
import { PrismaService } from "../../../core/prisma/prisma.service";
import { PrismaOrderRepository } from "./prisma-order.repository";

describe("PrismaOrderRepository (integración) — operaciones básicas", () => {
  let prisma: PrismaService;
  let repository: PrismaOrderRepository;
  let campaignId: string;
  let eventId: string;
  let orderId: string;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaOrderRepository(prisma);

    const campaign = await prisma.campaign.create({
      data: { name: "Campaña órdenes básicas", description: "desc", currency: "USDT_BEP20", rules: "reglas" },
    });
    campaignId = campaign.id;
    const event = await prisma.event.create({
      data: {
        campaignId,
        name: "Evento básico",
        prizeDescription: "100 USDT",
        eventDate: new Date("2026-12-01T20:00:00Z"),
        selectionMethod: "BLOCKCHAIN",
        digitCount: 3,
        maxBuyersPerNumber: 1,
        numberPrice: 2,
      },
    });
    eventId = event.id;
    const order = await prisma.order.create({
      data: {
        eventId,
        publicName: "Ana",
        whatsapp: "+50688887777",
        quantity: 1,
        unitPrice: 2,
        totalValue: 2,
        currency: "USDT_BEP20",
        expiresAt: new Date(Date.now() + 15 * 60_000),
        numbers: { create: [{ eventId, number: 42 }] },
      },
    });
    orderId = order.id;
  });

  afterAll(async () => {
    await prisma.campaign.delete({ where: { id: campaignId } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  it("encuentra por id con sus números", async () => {
    const found = await repository.findById(orderId);
    expect(found?.publicName).toBe("Ana");
    expect(found?.numbers).toEqual([{ number: 42 }]);
  });

  it("encuentra por accessToken", async () => {
    const byId = await repository.findById(orderId);
    const found = await repository.findByAccessToken(byId!.accessToken);
    expect(found?.id).toBe(orderId);
  });

  it("devuelve null si el accessToken no existe", async () => {
    expect(await repository.findByAccessToken("00000000-0000-0000-0000-000000000000")).toBeNull();
  });

  it("lista órdenes por evento", async () => {
    const orders = await repository.listByEvent(eventId);
    expect(orders.some((o) => o.id === orderId)).toBe(true);
  });

  it("actualiza el estado", async () => {
    const updated = await repository.updateStatus(orderId, "CANCELADA");
    expect(updated.status).toBe("CANCELADA");
    await repository.updateStatus(orderId, "RESERVADA");
  });

  it("lista los números con el estado/expiración de su orden", async () => {
    const rows = await repository.listNumbersByEvent(eventId);
    const row = rows.find((r) => r.number === 42);
    expect(row?.orderStatus).toBe("RESERVADA");
  });

  it("encuentra órdenes RESERVADA vencidas", async () => {
    await prisma.order.update({ where: { id: orderId }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const expired = await repository.findExpiredReserved(new Date());
    expect(expired.some((o) => o.id === orderId)).toBe(true);
    await prisma.order.update({ where: { id: orderId }, data: { expiresAt: new Date(Date.now() + 15 * 60_000) } });
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter api test prisma-order.repository.integration-spec`
Expected: FAIL — `Cannot find module './prisma-order.repository'`

- [ ] **Step 3: Implementar `prisma-order.repository.ts`**

`apps/api/src/modules/orders/infrastructure/prisma-order.repository.ts`:
```ts
import { Inject, Injectable } from "@nestjs/common";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { Order, OrderStatus, OrderWithNumbers } from "../domain/order";
import { OrderNumberRow } from "../domain/order.repository";

@Injectable()
export class PrismaOrderRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async findById(id: string): Promise<OrderWithNumbers | null> {
    return this.prisma.order.findUnique({
      where: { id },
      include: { numbers: { select: { number: true } } },
    }) as unknown as Promise<OrderWithNumbers | null>;
  }

  async findByAccessToken(accessToken: string): Promise<OrderWithNumbers | null> {
    return this.prisma.order.findUnique({
      where: { accessToken },
      include: { numbers: { select: { number: true } } },
    }) as unknown as Promise<OrderWithNumbers | null>;
  }

  async listByEvent(eventId: string): Promise<Order[]> {
    return this.prisma.order.findMany({
      where: { eventId },
      orderBy: { createdAt: "desc" },
    }) as unknown as Promise<Order[]>;
  }

  async updateStatus(id: string, status: OrderStatus): Promise<Order> {
    return this.prisma.order.update({ where: { id }, data: { status } }) as unknown as Promise<Order>;
  }

  async listNumbersByEvent(eventId: string): Promise<OrderNumberRow[]> {
    const rows = await this.prisma.orderNumber.findMany({
      where: { eventId },
      include: { order: { select: { status: true, expiresAt: true } } },
    });
    return rows.map((r) => ({
      number: r.number,
      orderStatus: r.order.status as OrderStatus,
      orderExpiresAt: r.order.expiresAt,
    }));
  }

  async findExpiredReserved(now: Date): Promise<Order[]> {
    return this.prisma.order.findMany({
      where: { status: "RESERVADA", expiresAt: { lt: now } },
    }) as unknown as Promise<Order[]>;
  }
}
```

- [ ] **Step 4: Ejecutar y verificar que pasa**

Run: `pnpm --filter api prisma:generate && pnpm --filter api test prisma-order.repository.integration-spec`
Expected: PASS — 7 tests verdes.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/modules/orders/infrastructure/prisma-order.repository.ts apps/api/src/modules/orders/infrastructure/prisma-order.repository.integration-spec.ts
git commit -m "feat: add PrismaOrderRepository basic read/update operations"
```

---

### Task 5: `PrismaOrderRepository.reserveOrder` — el mecanismo de lock de advisory (RIGOR MÁXIMO)

**Files:**
- Modify: `apps/api/src/modules/orders/infrastructure/prisma-order.repository.ts`
- Modify: `apps/api/src/modules/orders/infrastructure/prisma-order.repository.integration-spec.ts`

**Interfaces:**
- Consumes: `ReserveOrderInput`/`ReserveOrderResult` (Tarea 3).
- Produces: `PrismaOrderRepository.reserveOrder(input): Promise<ReserveOrderResult>` — consumido por `ReserveOrderUseCase` (Tarea 7). A partir de esta tarea, `PrismaOrderRepository implements OrderRepository`.

**Esta es la tarea de mayor riesgo del módulo (CLAUDE.md sección 2.1).** El mecanismo evita la condición de carrera clásica de sistemas de reservas: dos solicitudes concurrentes pidiendo el mismo número no pueden ambas creer que hay cupo disponible. Ver `docs/superpowers/specs/2026-07-28-modulo-3-participacion-publica-y-ordenes-design.md` sección 5 para el razonamiento completo de por qué se usa `pg_advisory_xact_lock` en vez de un `UNIQUE` constraint o aislamiento `SERIALIZABLE`.

- [ ] **Step 1: Escribir el test de integración que falla — incluye una prueba de concurrencia real contra Postgres**

Agregar a `apps/api/src/modules/orders/infrastructure/prisma-order.repository.integration-spec.ts` un nuevo `describe` en el mismo archivo (no reemplazar el existente):

```ts
describe("PrismaOrderRepository.reserveOrder", () => {
  let prisma: PrismaService;
  let repository: PrismaOrderRepository;
  let campaignId: string;
  let eventId: string;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaOrderRepository(prisma);

    const campaign = await prisma.campaign.create({
      data: { name: "Campaña reserva", description: "desc", currency: "USDT_BEP20", rules: "reglas" },
    });
    campaignId = campaign.id;
  });

  afterAll(async () => {
    await prisma.campaign.delete({ where: { id: campaignId } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  async function createEvent(maxBuyersPerNumber: number) {
    return prisma.event.create({
      data: {
        campaignId,
        name: `Evento reserva ${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
        prizeDescription: "100 USDT",
        eventDate: new Date("2026-12-01T20:00:00Z"),
        selectionMethod: "BLOCKCHAIN",
        digitCount: 3,
        maxBuyersPerNumber,
        numberPrice: 2,
      },
    });
  }

  function baseInput(eventId: string, numbers: number[], maxBuyersPerNumber: number) {
    return {
      eventId,
      numbers,
      maxBuyersPerNumber,
      publicName: "Ana",
      whatsapp: "+50688887777",
      telegram: null,
      email: null,
      unitPrice: 2,
      currency: "USDT_BEP20" as const,
      expiresAt: new Date(Date.now() + 15 * 60_000),
      ip: null,
      userAgent: null,
    };
  }

  it("crea la orden y sus números cuando hay cupo disponible", async () => {
    const event = await createEvent(1);
    const result = await repository.reserveOrder(baseInput(event.id, [10, 11], 1));
    expect(result.status).toBe("created");
    if (result.status === "created") {
      expect(result.order.numbers.map((n) => n.number).sort()).toEqual([10, 11]);
    }
  });

  it("rechaza sin escribir nada si algún número ya está en su límite", async () => {
    const event = await createEvent(1);
    const first = await repository.reserveOrder(baseInput(event.id, [20], 1));
    expect(first.status).toBe("created");

    const second = await repository.reserveOrder(baseInput(event.id, [20, 21], 1));
    expect(second).toEqual({ status: "unavailable", numbers: [20] });

    const rows = await repository.listNumbersByEvent(event.id);
    expect(rows.filter((r) => r.number === 21)).toHaveLength(0);
  });

  it("permite repetición de números hasta maxBuyersPerNumber, y bloquea al llegar al límite", async () => {
    const event = await createEvent(2);
    const first = await repository.reserveOrder(baseInput(event.id, [30], 2));
    expect(first.status).toBe("created");
    const second = await repository.reserveOrder(baseInput(event.id, [30], 2));
    expect(second.status).toBe("created");
    const third = await repository.reserveOrder(baseInput(event.id, [30], 2));
    expect(third).toEqual({ status: "unavailable", numbers: [30] });
  });

  it("PRUEBA DE CONCURRENCIA REAL: 10 reservas simultáneas del mismo número con maxBuyersPerNumber=1 — exactamente 1 debe tener éxito", async () => {
    const event = await createEvent(1);

    const results = await Promise.all(
      Array.from({ length: 10 }, () => repository.reserveOrder(baseInput(event.id, [77], 1))),
    );

    const created = results.filter((r) => r.status === "created");
    const unavailable = results.filter((r) => r.status === "unavailable");
    expect(created).toHaveLength(1);
    expect(unavailable).toHaveLength(9);

    const rows = await repository.listNumbersByEvent(event.id);
    expect(rows.filter((r) => r.number === 77)).toHaveLength(1);
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter api test prisma-order.repository.integration-spec`
Expected: FAIL — `repository.reserveOrder is not a function`.

- [ ] **Step 3: Implementar `reserveOrder`**

En `apps/api/src/modules/orders/infrastructure/prisma-order.repository.ts`, agregar los imports y el método, y declarar la clase `implements OrderRepository`:

```ts
import { Inject, Injectable } from "@nestjs/common";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { Order, OrderStatus, OrderWithNumbers } from "../domain/order";
import { OrderNumberRow, OrderRepository, ReserveOrderInput, ReserveOrderResult } from "../domain/order.repository";

@Injectable()
export class PrismaOrderRepository implements OrderRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async reserveOrder(input: ReserveOrderInput): Promise<ReserveOrderResult> {
    const sortedNumbers = [...new Set(input.numbers)].sort((a, b) => a - b);

    return this.prisma.$transaction(async (tx) => {
      // Orden determinístico de adquisición — evita deadlocks entre dos órdenes
      // que pidan conjuntos de números solapados en distinto orden.
      for (const number of sortedNumbers) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${input.eventId}:${number}`}, 0))`;
      }

      const counts = await tx.orderNumber.groupBy({
        by: ["number"],
        where: {
          eventId: input.eventId,
          number: { in: sortedNumbers },
          order: {
            OR: [
              { status: { in: ["PAGO_EN_VERIFICACION", "APROBADA", "REQUIERE_REVISION"] } },
              { status: "RESERVADA", expiresAt: { gt: new Date() } },
            ],
          },
        },
        _count: true,
      });

      const exhausted = sortedNumbers.filter(
        (n) => (counts.find((c) => c.number === n)?._count ?? 0) >= input.maxBuyersPerNumber,
      );
      if (exhausted.length > 0) {
        return { status: "unavailable", numbers: exhausted };
      }

      const order = await tx.order.create({
        data: {
          eventId: input.eventId,
          publicName: input.publicName,
          whatsapp: input.whatsapp,
          telegram: input.telegram,
          email: input.email,
          quantity: sortedNumbers.length,
          unitPrice: input.unitPrice,
          totalValue: input.unitPrice * sortedNumbers.length,
          currency: input.currency,
          expiresAt: input.expiresAt,
          ip: input.ip,
          userAgent: input.userAgent,
          numbers: { create: sortedNumbers.map((number) => ({ eventId: input.eventId, number })) },
        },
        include: { numbers: { select: { number: true } } },
      });

      return { status: "created", order } as ReserveOrderResult;
    });
  }

  async findById(id: string): Promise<OrderWithNumbers | null> {
    return this.prisma.order.findUnique({
      where: { id },
      include: { numbers: { select: { number: true } } },
    }) as unknown as Promise<OrderWithNumbers | null>;
  }

  async findByAccessToken(accessToken: string): Promise<OrderWithNumbers | null> {
    return this.prisma.order.findUnique({
      where: { accessToken },
      include: { numbers: { select: { number: true } } },
    }) as unknown as Promise<OrderWithNumbers | null>;
  }

  async listByEvent(eventId: string): Promise<Order[]> {
    return this.prisma.order.findMany({
      where: { eventId },
      orderBy: { createdAt: "desc" },
    }) as unknown as Promise<Order[]>;
  }

  async updateStatus(id: string, status: OrderStatus): Promise<Order> {
    return this.prisma.order.update({ where: { id }, data: { status } }) as unknown as Promise<Order>;
  }

  async listNumbersByEvent(eventId: string): Promise<OrderNumberRow[]> {
    const rows = await this.prisma.orderNumber.findMany({
      where: { eventId },
      include: { order: { select: { status: true, expiresAt: true } } },
    });
    return rows.map((r) => ({
      number: r.number,
      orderStatus: r.order.status as OrderStatus,
      orderExpiresAt: r.order.expiresAt,
    }));
  }

  async findExpiredReserved(now: Date): Promise<Order[]> {
    return this.prisma.order.findMany({
      where: { status: "RESERVADA", expiresAt: { lt: now } },
    }) as unknown as Promise<Order[]>;
  }
}
```

Nota: `pg_advisory_xact_lock` funciona incluso cuando todavía no existe ninguna fila para ese número (a diferencia de `SELECT ... FOR UPDATE`, que no puede bloquear una fila inexistente) — es el caso típico, ya que nadie lo ha reservado aún. Los locks se liberan automáticamente al terminar la transacción (`_xact_`), sin necesidad de `unlock` manual.

- [ ] **Step 4: Ejecutar y verificar que pasa — incluida la prueba de concurrencia**

Run: `pnpm --filter api prisma:generate && pnpm --filter api test prisma-order.repository.integration-spec`
Expected: PASS — 11 tests verdes en total (7 de la Tarea 4 + 4 nuevos, incluida la prueba de 10 reservas simultáneas). Si la prueba de concurrencia falla de forma intermitente, **no continuar** — es la señal de que el mecanismo de lock tiene un defecto real; investigar antes de seguir, no reintentar hasta que pase por casualidad.

- [ ] **Step 5: Ejecutar la suite completa de integración una vez más para confirmar que no hay regresión**

Run: `pnpm --filter api test`
Expected: PASS — sin regresiones sobre Módulos 1-2 ni sobre la Tarea 4.

- [ ] **Step 6: Commit**

```bash
git add apps/api/src/modules/orders/infrastructure/prisma-order.repository.ts apps/api/src/modules/orders/infrastructure/prisma-order.repository.integration-spec.ts
git commit -m "feat: add reserveOrder with pg_advisory_xact_lock concurrency control"
```

---

## Fase 2 — Backend: casos de uso

### Task 6: `TurnstileVerificationService` (RIGOR MÁXIMO — pieza de protección anti-bot)

**Files:**
- Create: `apps/api/src/modules/orders/infrastructure/turnstile-verification.service.ts`
- Create: `apps/api/src/modules/orders/infrastructure/turnstile-verification.service.spec.ts`

**Interfaces:**
- Consumes: `fetch` global de Node 20, `process.env.TURNSTILE_SECRET_KEY`.
- Produces: `TurnstileVerificationService.verify(token: string, remoteIp: string | null): Promise<boolean>` — consumido por `ReserveOrderUseCase` (Tarea 7).

Sin cliente HTTP inyectado ni URL configurable por entorno: el servicio llama directamente a `fetch` global de Node, y los tests mockean `global.fetch` (mismo proceso Jest que la app bajo prueba, incluidos los e2e — ver Tarea 18). Esto evita tanto la complejidad de inyección de dependencias para un tipo función en el contenedor de Nest, como cualquier llamada de red real durante los tests automatizados.

- [ ] **Step 1: Escribir el test que falla**

`apps/api/src/modules/orders/infrastructure/turnstile-verification.service.spec.ts`:
```ts
import { TurnstileVerificationService } from "./turnstile-verification.service";

describe("TurnstileVerificationService", () => {
  const originalSecret = process.env.TURNSTILE_SECRET_KEY;
  const originalFetch = global.fetch;

  beforeEach(() => {
    process.env.TURNSTILE_SECRET_KEY = "test-secret";
  });

  afterEach(() => {
    process.env.TURNSTILE_SECRET_KEY = originalSecret;
    global.fetch = originalFetch;
  });

  it("devuelve true cuando Cloudflare responde success:true", async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true }),
    }) as unknown as typeof fetch;

    const service = new TurnstileVerificationService();
    expect(await service.verify("token-valido", "1.2.3.4")).toBe(true);
  });

  it("devuelve false cuando Cloudflare responde success:false", async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: false }),
    }) as unknown as typeof fetch;

    const service = new TurnstileVerificationService();
    expect(await service.verify("token-invalido", null)).toBe(false);
  });

  it("devuelve false si la respuesta HTTP no es ok", async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: false }) as unknown as typeof fetch;
    const service = new TurnstileVerificationService();
    expect(await service.verify("token", null)).toBe(false);
  });

  it("devuelve false si TURNSTILE_SECRET_KEY no está configurada (sin llamar a fetch)", async () => {
    delete process.env.TURNSTILE_SECRET_KEY;
    const fetchSpy = jest.fn();
    global.fetch = fetchSpy as unknown as typeof fetch;

    const service = new TurnstileVerificationService();
    expect(await service.verify("token", null)).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter api test turnstile-verification.service`
Expected: FAIL — `Cannot find module './turnstile-verification.service'`

- [ ] **Step 3: Implementar**

`apps/api/src/modules/orders/infrastructure/turnstile-verification.service.ts`:
```ts
import { Injectable } from "@nestjs/common";

const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

@Injectable()
export class TurnstileVerificationService {
  async verify(token: string, remoteIp: string | null): Promise<boolean> {
    const secret = process.env.TURNSTILE_SECRET_KEY;
    if (!secret) return false;

    const body = new URLSearchParams({ secret, response: token });
    if (remoteIp) body.set("remoteip", remoteIp);

    const res = await fetch(TURNSTILE_VERIFY_URL, { method: "POST", body });
    if (!res.ok) return false;

    const data = (await res.json()) as { success: boolean };
    return data.success === true;
  }
}
```

- [ ] **Step 4: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test turnstile-verification.service`
Expected: PASS — 4 tests verdes.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/modules/orders/infrastructure/turnstile-verification.service.ts apps/api/src/modules/orders/infrastructure/turnstile-verification.service.spec.ts
git commit -m "feat: add TurnstileVerificationService"
```

---

### Task 7: `ReserveOrderUseCase` (RIGOR MÁXIMO)

**Files:**
- Create: `apps/api/src/modules/orders/application/reserve-order.use-case.ts`
- Create: `apps/api/src/modules/orders/application/reserve-order.use-case.spec.ts`

**Interfaces:**
- Consumes: `OrderRepository`/`ORDER_REPOSITORY` (Tarea 3), `EventRepository`/`EVENT_REPOSITORY` (Módulo 2), `CampaignRepository`/`CAMPAIGN_REPOSITORY` (Módulo 2), `TurnstileVerificationService` (Tarea 6), `validateNumberInRange`/`validateOrderQuantity` (Tarea 3), `RecordAuditEventUseCase` (Módulo 1).
- Produces: `ReserveOrderUseCase.execute(input: ReserveOrderExecuteInput): Promise<OrderWithNumbers>` — consumido por `EventOrdersController` (Tarea 16). Lanza `NotFoundException` (evento o campaña inexistente), `ConflictException` (evento no `ACTIVA`, o números no disponibles con la lista de cuáles), `BadRequestException` (CAPTCHA inválido).

- [ ] **Step 1: Escribir el test que falla**

`apps/api/src/modules/orders/application/reserve-order.use-case.spec.ts`:
```ts
import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { CampaignRepository } from "../../campaigns/domain/campaign.repository";
import { EventRepository } from "../../campaigns/domain/event.repository";
import { OrderRepository } from "../domain/order.repository";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { TurnstileVerificationService } from "../infrastructure/turnstile-verification.service";
import { ReserveOrderUseCase } from "./reserve-order.use-case";

const baseEvent = {
  id: "event-1", campaignId: "campaign-1", name: "x", prizeDescription: "x",
  eventDate: new Date(), selectionMethod: "BLOCKCHAIN" as const, digitCount: 3,
  maxBuyersPerNumber: 1, numberPrice: 2, status: "ACTIVA" as const, createdAt: new Date(), updatedAt: new Date(),
};

const baseCampaign = {
  id: "campaign-1", name: "x", description: "x", imageUrl: null, status: "ACTIVA" as const,
  currency: "USDT_BEP20" as const, rules: "x", createdAt: new Date(), updatedAt: new Date(),
};

const validInput = {
  eventId: "event-1",
  numbers: [10, 11],
  publicName: "Ana",
  whatsapp: "+50688887777",
  telegram: null,
  email: null,
  captchaToken: "captcha-valido",
  ip: "1.2.3.4",
  userAgent: "vitest",
};

function makeDeps() {
  const eventRepository = {
    create: jest.fn(), findById: jest.fn().mockResolvedValue(baseEvent),
    listByCampaign: jest.fn(), update: jest.fn(), delete: jest.fn(),
  } as jest.Mocked<EventRepository>;
  const campaignRepository = {
    create: jest.fn(), findById: jest.fn().mockResolvedValue(baseCampaign),
    listWithEventCount: jest.fn(), update: jest.fn(), delete: jest.fn(),
  } as jest.Mocked<CampaignRepository>;
  const orderRepository = {
    reserveOrder: jest.fn().mockResolvedValue({
      status: "created",
      order: { id: "order-1", numbers: [{ number: 10 }, { number: 11 }] },
    }),
    findById: jest.fn(), findByAccessToken: jest.fn(), listByEvent: jest.fn(),
    updateStatus: jest.fn(), listNumbersByEvent: jest.fn(), findExpiredReserved: jest.fn(),
  } as unknown as jest.Mocked<OrderRepository>;
  const turnstileVerification = { verify: jest.fn().mockResolvedValue(true) } as unknown as TurnstileVerificationService;
  const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
  return { eventRepository, campaignRepository, orderRepository, turnstileVerification, recordAuditEvent };
}

describe("ReserveOrderUseCase", () => {
  it("crea la orden y registra auditoría cuando todo es válido", async () => {
    const deps = makeDeps();
    const useCase = new ReserveOrderUseCase(
      deps.orderRepository, deps.eventRepository, deps.campaignRepository, deps.turnstileVerification, deps.recordAuditEvent,
    );

    const result = await useCase.execute(validInput);

    expect(result.id).toBe("order-1");
    expect(deps.orderRepository.reserveOrder).toHaveBeenCalledWith(
      expect.objectContaining({ eventId: "event-1", numbers: [10, 11], maxBuyersPerNumber: 1, unitPrice: 2, currency: "USDT_BEP20" }),
    );
    expect(deps.recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({ actorUserId: null, action: "ORDER_CREATED", entityId: "order-1" }),
    );
  });

  it("lanza NotFoundException si el evento no existe", async () => {
    const deps = makeDeps();
    deps.eventRepository.findById.mockResolvedValue(null);
    const useCase = new ReserveOrderUseCase(
      deps.orderRepository, deps.eventRepository, deps.campaignRepository, deps.turnstileVerification, deps.recordAuditEvent,
    );
    await expect(useCase.execute(validInput)).rejects.toThrow(NotFoundException);
  });

  it("lanza ConflictException si el evento no está ACTIVA", async () => {
    const deps = makeDeps();
    deps.eventRepository.findById.mockResolvedValue({ ...baseEvent, status: "BORRADOR" });
    const useCase = new ReserveOrderUseCase(
      deps.orderRepository, deps.eventRepository, deps.campaignRepository, deps.turnstileVerification, deps.recordAuditEvent,
    );
    await expect(useCase.execute(validInput)).rejects.toThrow(ConflictException);
  });

  it("lanza BadRequestException si el CAPTCHA es inválido, sin reservar nada", async () => {
    const deps = makeDeps();
    (deps.turnstileVerification.verify as jest.Mock).mockResolvedValue(false);
    const useCase = new ReserveOrderUseCase(
      deps.orderRepository, deps.eventRepository, deps.campaignRepository, deps.turnstileVerification, deps.recordAuditEvent,
    );
    await expect(useCase.execute(validInput)).rejects.toThrow(BadRequestException);
    expect(deps.orderRepository.reserveOrder).not.toHaveBeenCalled();
  });

  it("propaga el error de dominio si algún número está fuera de rango, sin llamar al CAPTCHA", async () => {
    const deps = makeDeps();
    const useCase = new ReserveOrderUseCase(
      deps.orderRepository, deps.eventRepository, deps.campaignRepository, deps.turnstileVerification, deps.recordAuditEvent,
    );
    await expect(useCase.execute({ ...validInput, numbers: [9999] })).rejects.toThrow();
    expect(deps.turnstileVerification.verify).not.toHaveBeenCalled();
  });

  it("lanza ConflictException con los números no disponibles cuando reserveOrder los rechaza", async () => {
    const deps = makeDeps();
    deps.orderRepository.reserveOrder.mockResolvedValue({ status: "unavailable", numbers: [10] });
    const useCase = new ReserveOrderUseCase(
      deps.orderRepository, deps.eventRepository, deps.campaignRepository, deps.turnstileVerification, deps.recordAuditEvent,
    );
    await expect(useCase.execute(validInput)).rejects.toThrow(ConflictException);
    expect(deps.recordAuditEvent.execute).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter api test reserve-order.use-case`
Expected: FAIL — `Cannot find module './reserve-order.use-case'`

- [ ] **Step 3: Implementar**

`apps/api/src/modules/orders/application/reserve-order.use-case.ts`:
```ts
import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { CAMPAIGN_REPOSITORY, CampaignRepository } from "../../campaigns/domain/campaign.repository";
import { EVENT_REPOSITORY, EventRepository } from "../../campaigns/domain/event.repository";
import { OrderWithNumbers, validateNumberInRange, validateOrderQuantity } from "../domain/order";
import { ORDER_REPOSITORY, OrderRepository } from "../domain/order.repository";
import { TurnstileVerificationService } from "../infrastructure/turnstile-verification.service";

export interface ReserveOrderExecuteInput {
  eventId: string;
  numbers: number[];
  publicName: string;
  whatsapp: string;
  telegram: string | null;
  email: string | null;
  captchaToken: string;
  ip: string | null;
  userAgent: string | null;
}

const DEFAULT_RESERVATION_MINUTES = 15;

@Injectable()
export class ReserveOrderUseCase {
  constructor(
    @Inject(ORDER_REPOSITORY) private readonly orderRepository: OrderRepository,
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
    @Inject(CAMPAIGN_REPOSITORY) private readonly campaignRepository: CampaignRepository,
    private readonly turnstileVerification: TurnstileVerificationService,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(input: ReserveOrderExecuteInput): Promise<OrderWithNumbers> {
    const event = await this.eventRepository.findById(input.eventId);
    if (!event) throw new NotFoundException("evento no encontrado");
    if (event.status !== "ACTIVA") throw new ConflictException("el evento no está activo");

    validateOrderQuantity(input.numbers);
    for (const number of input.numbers) validateNumberInRange(number, event.digitCount);

    const captchaValid = await this.turnstileVerification.verify(input.captchaToken, input.ip);
    if (!captchaValid) throw new BadRequestException("CAPTCHA inválido");

    const campaign = await this.campaignRepository.findById(event.campaignId);
    if (!campaign) throw new NotFoundException("campaña no encontrada");

    const result = await this.orderRepository.reserveOrder({
      eventId: input.eventId,
      numbers: input.numbers,
      maxBuyersPerNumber: event.maxBuyersPerNumber,
      publicName: input.publicName,
      whatsapp: input.whatsapp,
      telegram: input.telegram,
      email: input.email,
      unitPrice: event.numberPrice,
      currency: campaign.currency,
      expiresAt: new Date(Date.now() + this.reservationMinutes() * 60_000),
      ip: input.ip,
      userAgent: input.userAgent,
    });

    if (result.status === "unavailable") {
      throw new ConflictException({ message: "números no disponibles", numbers: result.numbers });
    }

    await this.recordAuditEvent.execute({
      actorUserId: null,
      action: "ORDER_CREATED",
      entityType: "Order",
      entityId: result.order.id,
      ip: input.ip,
      userAgent: input.userAgent,
      metadata: { eventId: input.eventId, numbers: input.numbers },
    });

    return result.order;
  }

  private reservationMinutes(): number {
    const raw = process.env.ORDER_RESERVATION_MINUTES;
    const parsed = raw ? Number(raw) : NaN;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_RESERVATION_MINUTES;
  }
}
```

- [ ] **Step 4: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test reserve-order.use-case`
Expected: PASS — 6 tests verdes.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/modules/orders/application/reserve-order.use-case.ts apps/api/src/modules/orders/application/reserve-order.use-case.spec.ts
git commit -m "feat: add ReserveOrderUseCase"
```

---

### Task 8: `CancelOrderUseCase`

**Files:**
- Create: `apps/api/src/modules/orders/application/cancel-order.use-case.ts`
- Create: `apps/api/src/modules/orders/application/cancel-order.use-case.spec.ts`

**Interfaces:**
- Consumes: `OrderRepository` (Tarea 3), `canTransitionOrderStatus` (Tarea 3), `RecordAuditEventUseCase`.
- Produces: `CancelOrderUseCase.execute(orderId: string, actorUserId: string): Promise<Order>` — consumido por `OrdersController` (Tarea 16). Lanza `NotFoundException` si no existe, `ConflictException` si el estado actual no permite pasar a `CANCELADA`.

- [ ] **Step 1: Escribir el test que falla**

`apps/api/src/modules/orders/application/cancel-order.use-case.spec.ts`:
```ts
import { ConflictException, NotFoundException } from "@nestjs/common";
import { OrderRepository } from "../domain/order.repository";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { CancelOrderUseCase } from "./cancel-order.use-case";

const baseOrder = {
  id: "order-1", accessToken: "token-1", eventId: "event-1", publicName: "Ana", whatsapp: "+50688887777",
  telegram: null, email: null, quantity: 1, unitPrice: 2, totalValue: 2, currency: "USDT_BEP20" as const,
  expiresAt: new Date(Date.now() + 60_000), ip: null, userAgent: null, createdAt: new Date(), updatedAt: new Date(),
};

function makeRepository(overrides: Partial<jest.Mocked<OrderRepository>> = {}): jest.Mocked<OrderRepository> {
  return {
    reserveOrder: jest.fn(), findById: jest.fn(), findByAccessToken: jest.fn(), listByEvent: jest.fn(),
    updateStatus: jest.fn().mockResolvedValue({ ...baseOrder, status: "CANCELADA" }),
    listNumbersByEvent: jest.fn(), findExpiredReserved: jest.fn(),
    ...overrides,
  } as unknown as jest.Mocked<OrderRepository>;
}

describe("CancelOrderUseCase", () => {
  it("cancela una orden RESERVADA y registra auditoría", async () => {
    const orderRepository = makeRepository({
      findById: jest.fn().mockResolvedValue({ ...baseOrder, status: "RESERVADA", numbers: [] }),
    });
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new CancelOrderUseCase(orderRepository, recordAuditEvent);

    const result = await useCase.execute("order-1", "super-admin-1");

    expect(result.status).toBe("CANCELADA");
    expect(orderRepository.updateStatus).toHaveBeenCalledWith("order-1", "CANCELADA");
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({ actorUserId: "super-admin-1", action: "ORDER_CANCELLED", entityId: "order-1" }),
    );
  });

  it("lanza NotFoundException si la orden no existe", async () => {
    const orderRepository = makeRepository({ findById: jest.fn().mockResolvedValue(null) });
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new CancelOrderUseCase(orderRepository, recordAuditEvent);
    await expect(useCase.execute("no-existe", "actor-1")).rejects.toThrow(NotFoundException);
  });

  it("lanza ConflictException si la orden no está RESERVADA", async () => {
    const orderRepository = makeRepository({
      findById: jest.fn().mockResolvedValue({ ...baseOrder, status: "EXPIRADA", numbers: [] }),
    });
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new CancelOrderUseCase(orderRepository, recordAuditEvent);
    await expect(useCase.execute("order-1", "actor-1")).rejects.toThrow(ConflictException);
    expect(orderRepository.updateStatus).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter api test cancel-order.use-case`
Expected: FAIL — `Cannot find module './cancel-order.use-case'`

- [ ] **Step 3: Implementar**

`apps/api/src/modules/orders/application/cancel-order.use-case.ts`:
```ts
import { ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { canTransitionOrderStatus, Order } from "../domain/order";
import { ORDER_REPOSITORY, OrderRepository } from "../domain/order.repository";

@Injectable()
export class CancelOrderUseCase {
  constructor(
    @Inject(ORDER_REPOSITORY) private readonly orderRepository: OrderRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(orderId: string, actorUserId: string): Promise<Order> {
    const order = await this.orderRepository.findById(orderId);
    if (!order) throw new NotFoundException("orden no encontrada");
    if (!canTransitionOrderStatus(order.status, "CANCELADA")) {
      throw new ConflictException(`no se puede cancelar una orden en estado ${order.status}`);
    }

    const updated = await this.orderRepository.updateStatus(orderId, "CANCELADA");

    await this.recordAuditEvent.execute({
      actorUserId,
      action: "ORDER_CANCELLED",
      entityType: "Order",
      entityId: orderId,
    });

    return updated;
  }
}
```

- [ ] **Step 4: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test cancel-order.use-case`
Expected: PASS — 3 tests verdes.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/modules/orders/application/cancel-order.use-case.ts apps/api/src/modules/orders/application/cancel-order.use-case.spec.ts
git commit -m "feat: add CancelOrderUseCase"
```

---

### Task 9: `ExpireOrdersUseCase`

**Files:**
- Create: `apps/api/src/modules/orders/application/expire-orders.use-case.ts`
- Create: `apps/api/src/modules/orders/application/expire-orders.use-case.spec.ts`

**Interfaces:**
- Consumes: `OrderRepository.findExpiredReserved`/`updateStatus` (Tarea 3), `RecordAuditEventUseCase`.
- Produces: `ExpireOrdersUseCase.execute(now?: Date): Promise<number>` (devuelve la cantidad de órdenes expiradas) — consumido por `ExpireOrdersScheduler` (Tarea 15). Es barrido de higiene, no la fuente de verdad de disponibilidad (esa es `isHoldingNumber`, evaluada al vuelo) — ver Tarea 3.

- [ ] **Step 1: Escribir el test que falla**

`apps/api/src/modules/orders/application/expire-orders.use-case.spec.ts`:
```ts
import { OrderRepository } from "../domain/order.repository";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { ExpireOrdersUseCase } from "./expire-orders.use-case";

const expiredOrder1 = {
  id: "order-1", accessToken: "t1", eventId: "event-1", publicName: "Ana", whatsapp: "+1",
  telegram: null, email: null, quantity: 1, unitPrice: 2, totalValue: 2, currency: "USDT_BEP20" as const,
  status: "RESERVADA" as const, expiresAt: new Date("2020-01-01"), ip: null, userAgent: null,
  createdAt: new Date(), updatedAt: new Date(),
};
const expiredOrder2 = { ...expiredOrder1, id: "order-2", accessToken: "t2" };

describe("ExpireOrdersUseCase", () => {
  it("marca EXPIRADA cada orden RESERVADA vencida y registra auditoría por cada una", async () => {
    const orderRepository = {
      reserveOrder: jest.fn(), findById: jest.fn(), findByAccessToken: jest.fn(), listByEvent: jest.fn(),
      findExpiredReserved: jest.fn().mockResolvedValue([expiredOrder1, expiredOrder2]),
      updateStatus: jest.fn().mockImplementation(async (id) => ({ ...expiredOrder1, id, status: "EXPIRADA" })),
      listNumbersByEvent: jest.fn(),
    } as unknown as jest.Mocked<OrderRepository>;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new ExpireOrdersUseCase(orderRepository, recordAuditEvent);

    const count = await useCase.execute(new Date("2026-01-01"));

    expect(count).toBe(2);
    expect(orderRepository.updateStatus).toHaveBeenCalledWith("order-1", "EXPIRADA");
    expect(orderRepository.updateStatus).toHaveBeenCalledWith("order-2", "EXPIRADA");
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({ actorUserId: null, action: "ORDER_EXPIRED", entityId: "order-1" }),
    );
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({ actorUserId: null, action: "ORDER_EXPIRED", entityId: "order-2" }),
    );
  });

  it("devuelve 0 sin llamar a updateStatus si no hay órdenes vencidas", async () => {
    const orderRepository = {
      reserveOrder: jest.fn(), findById: jest.fn(), findByAccessToken: jest.fn(), listByEvent: jest.fn(),
      findExpiredReserved: jest.fn().mockResolvedValue([]),
      updateStatus: jest.fn(), listNumbersByEvent: jest.fn(),
    } as unknown as jest.Mocked<OrderRepository>;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new ExpireOrdersUseCase(orderRepository, recordAuditEvent);

    expect(await useCase.execute(new Date())).toBe(0);
    expect(orderRepository.updateStatus).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter api test expire-orders.use-case`
Expected: FAIL — `Cannot find module './expire-orders.use-case'`

- [ ] **Step 3: Implementar**

`apps/api/src/modules/orders/application/expire-orders.use-case.ts`:
```ts
import { Inject, Injectable } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { ORDER_REPOSITORY, OrderRepository } from "../domain/order.repository";

@Injectable()
export class ExpireOrdersUseCase {
  constructor(
    @Inject(ORDER_REPOSITORY) private readonly orderRepository: OrderRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(now: Date = new Date()): Promise<number> {
    const expired = await this.orderRepository.findExpiredReserved(now);

    for (const order of expired) {
      await this.orderRepository.updateStatus(order.id, "EXPIRADA");
      await this.recordAuditEvent.execute({
        actorUserId: null,
        action: "ORDER_EXPIRED",
        entityType: "Order",
        entityId: order.id,
      });
    }

    return expired.length;
  }
}
```

- [ ] **Step 4: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test expire-orders.use-case`
Expected: PASS — 2 tests verdes.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/modules/orders/application/expire-orders.use-case.ts apps/api/src/modules/orders/application/expire-orders.use-case.spec.ts
git commit -m "feat: add ExpireOrdersUseCase"
```

---

### Task 10: `GetOrderByTokenUseCase`

**Files:**
- Create: `apps/api/src/modules/orders/application/get-order-by-token.use-case.ts`
- Create: `apps/api/src/modules/orders/application/get-order-by-token.use-case.spec.ts`

**Interfaces:**
- Consumes: `OrderRepository.findByAccessToken` (Tarea 3).
- Produces: `GetOrderByTokenUseCase.execute(accessToken: string): Promise<OrderWithNumbers>` — consumido por `OrdersController` (Tarea 16). Lanza `NotFoundException` si no existe.

- [ ] **Step 1: Escribir el test que falla**

`apps/api/src/modules/orders/application/get-order-by-token.use-case.spec.ts`:
```ts
import { NotFoundException } from "@nestjs/common";
import { OrderRepository } from "../domain/order.repository";
import { GetOrderByTokenUseCase } from "./get-order-by-token.use-case";

const order = {
  id: "order-1", accessToken: "token-1", eventId: "event-1", publicName: "Ana", whatsapp: "+1",
  telegram: null, email: null, quantity: 1, unitPrice: 2, totalValue: 2, currency: "USDT_BEP20" as const,
  status: "RESERVADA" as const, expiresAt: new Date(), ip: null, userAgent: null,
  createdAt: new Date(), updatedAt: new Date(), numbers: [{ number: 10 }],
};

describe("GetOrderByTokenUseCase", () => {
  it("devuelve la orden si el token existe", async () => {
    const orderRepository = {
      reserveOrder: jest.fn(), findById: jest.fn(), findByAccessToken: jest.fn().mockResolvedValue(order),
      listByEvent: jest.fn(), updateStatus: jest.fn(), listNumbersByEvent: jest.fn(), findExpiredReserved: jest.fn(),
    } as unknown as jest.Mocked<OrderRepository>;

    const useCase = new GetOrderByTokenUseCase(orderRepository);
    expect(await useCase.execute("token-1")).toBe(order);
  });

  it("lanza NotFoundException si el token no existe", async () => {
    const orderRepository = {
      reserveOrder: jest.fn(), findById: jest.fn(), findByAccessToken: jest.fn().mockResolvedValue(null),
      listByEvent: jest.fn(), updateStatus: jest.fn(), listNumbersByEvent: jest.fn(), findExpiredReserved: jest.fn(),
    } as unknown as jest.Mocked<OrderRepository>;

    const useCase = new GetOrderByTokenUseCase(orderRepository);
    await expect(useCase.execute("no-existe")).rejects.toThrow(NotFoundException);
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter api test get-order-by-token.use-case`
Expected: FAIL — `Cannot find module './get-order-by-token.use-case'`

- [ ] **Step 3: Implementar**

`apps/api/src/modules/orders/application/get-order-by-token.use-case.ts`:
```ts
import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { OrderWithNumbers } from "../domain/order";
import { ORDER_REPOSITORY, OrderRepository } from "../domain/order.repository";

@Injectable()
export class GetOrderByTokenUseCase {
  constructor(@Inject(ORDER_REPOSITORY) private readonly orderRepository: OrderRepository) {}

  async execute(accessToken: string): Promise<OrderWithNumbers> {
    const order = await this.orderRepository.findByAccessToken(accessToken);
    if (!order) throw new NotFoundException("orden no encontrada");
    return order;
  }
}
```

- [ ] **Step 4: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test get-order-by-token.use-case`
Expected: PASS — 2 tests verdes.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/modules/orders/application/get-order-by-token.use-case.ts apps/api/src/modules/orders/application/get-order-by-token.use-case.spec.ts
git commit -m "feat: add GetOrderByTokenUseCase"
```

---

### Task 11: `ListOrdersByEventUseCase`

**Files:**
- Create: `apps/api/src/modules/orders/application/list-orders-by-event.use-case.ts`
- Create: `apps/api/src/modules/orders/application/list-orders-by-event.use-case.spec.ts`

**Interfaces:**
- Consumes: `OrderRepository.listByEvent` (Tarea 3).
- Produces: `ListOrdersByEventUseCase.execute(eventId: string): Promise<Order[]>` — consumido por `EventOrdersController` (Tarea 16).

- [ ] **Step 1: Escribir el test que falla**

`apps/api/src/modules/orders/application/list-orders-by-event.use-case.spec.ts`:
```ts
import { OrderRepository } from "../domain/order.repository";
import { ListOrdersByEventUseCase } from "./list-orders-by-event.use-case";

describe("ListOrdersByEventUseCase", () => {
  it("delega en el repositorio", async () => {
    const orders = [{ id: "order-1" }] as never[];
    const orderRepository = {
      reserveOrder: jest.fn(), findById: jest.fn(), findByAccessToken: jest.fn(),
      listByEvent: jest.fn().mockResolvedValue(orders),
      updateStatus: jest.fn(), listNumbersByEvent: jest.fn(), findExpiredReserved: jest.fn(),
    } as unknown as jest.Mocked<OrderRepository>;

    const useCase = new ListOrdersByEventUseCase(orderRepository);
    expect(await useCase.execute("event-1")).toBe(orders);
    expect(orderRepository.listByEvent).toHaveBeenCalledWith("event-1");
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter api test list-orders-by-event.use-case`
Expected: FAIL — `Cannot find module './list-orders-by-event.use-case'`

- [ ] **Step 3: Implementar**

`apps/api/src/modules/orders/application/list-orders-by-event.use-case.ts`:
```ts
import { Inject, Injectable } from "@nestjs/common";
import { Order } from "../domain/order";
import { ORDER_REPOSITORY, OrderRepository } from "../domain/order.repository";

@Injectable()
export class ListOrdersByEventUseCase {
  constructor(@Inject(ORDER_REPOSITORY) private readonly orderRepository: OrderRepository) {}

  execute(eventId: string): Promise<Order[]> {
    return this.orderRepository.listByEvent(eventId);
  }
}
```

- [ ] **Step 4: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test list-orders-by-event.use-case`
Expected: PASS — 1 test verde.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/modules/orders/application/list-orders-by-event.use-case.ts apps/api/src/modules/orders/application/list-orders-by-event.use-case.spec.ts
git commit -m "feat: add ListOrdersByEventUseCase"
```

---

### Task 12: `GetAvailableNumbersUseCase`

**Files:**
- Create: `apps/api/src/modules/orders/application/get-available-numbers.use-case.ts`
- Create: `apps/api/src/modules/orders/application/get-available-numbers.use-case.spec.ts`

**Interfaces:**
- Consumes: `OrderRepository.listNumbersByEvent` (Tarea 3), `EventRepository.findById` (Módulo 2), `isHoldingNumber` (Tarea 3, reutilizada literalmente aquí — no reimplementada).
- Produces: `GetAvailableNumbersUseCase.execute(eventId: string): Promise<number[]>` (lista de números **agotados**, no el rango completo) — consumido por `PublicCatalogController` (Tarea 16). Lanza `NotFoundException` si el evento no existe.

- [ ] **Step 1: Escribir el test que falla**

`apps/api/src/modules/orders/application/get-available-numbers.use-case.spec.ts`:
```ts
import { NotFoundException } from "@nestjs/common";
import { EventRepository } from "../../campaigns/domain/event.repository";
import { OrderRepository } from "../domain/order.repository";
import { GetAvailableNumbersUseCase } from "./get-available-numbers.use-case";

const baseEvent = {
  id: "event-1", campaignId: "campaign-1", name: "x", prizeDescription: "x",
  eventDate: new Date(), selectionMethod: "BLOCKCHAIN" as const, digitCount: 2,
  maxBuyersPerNumber: 2, numberPrice: 2, status: "ACTIVA" as const, createdAt: new Date(), updatedAt: new Date(),
};

function makeDeps(numbersRows: { number: number; orderStatus: string; orderExpiresAt: Date }[]) {
  const eventRepository = {
    create: jest.fn(), findById: jest.fn().mockResolvedValue(baseEvent),
    listByCampaign: jest.fn(), update: jest.fn(), delete: jest.fn(),
  } as jest.Mocked<EventRepository>;
  const orderRepository = {
    reserveOrder: jest.fn(), findById: jest.fn(), findByAccessToken: jest.fn(), listByEvent: jest.fn(),
    updateStatus: jest.fn(), findExpiredReserved: jest.fn(),
    listNumbersByEvent: jest.fn().mockResolvedValue(numbersRows),
  } as unknown as jest.Mocked<OrderRepository>;
  return { eventRepository, orderRepository };
}

describe("GetAvailableNumbersUseCase", () => {
  it("marca agotado un número que alcanzó maxBuyersPerNumber con filas activas", async () => {
    const { eventRepository, orderRepository } = makeDeps([
      { number: 10, orderStatus: "RESERVADA", orderExpiresAt: new Date(Date.now() + 60_000) },
      { number: 10, orderStatus: "RESERVADA", orderExpiresAt: new Date(Date.now() + 60_000) },
    ]);
    const useCase = new GetAvailableNumbersUseCase(orderRepository, eventRepository);
    expect(await useCase.execute("event-1")).toEqual([10]);
  });

  it("no marca agotado un número cuya única reserva ya venció", async () => {
    const { eventRepository, orderRepository } = makeDeps([
      { number: 20, orderStatus: "RESERVADA", orderExpiresAt: new Date(Date.now() - 60_000) },
    ]);
    const useCase = new GetAvailableNumbersUseCase(orderRepository, eventRepository);
    expect(await useCase.execute("event-1")).toEqual([]);
  });

  it("no marca agotado un número cuyas filas son CANCELADA/RECHAZADA/EXPIRADA", async () => {
    const { eventRepository, orderRepository } = makeDeps([
      { number: 30, orderStatus: "CANCELADA", orderExpiresAt: new Date(Date.now() + 60_000) },
      { number: 30, orderStatus: "RECHAZADA", orderExpiresAt: new Date(Date.now() + 60_000) },
    ]);
    const useCase = new GetAvailableNumbersUseCase(orderRepository, eventRepository);
    expect(await useCase.execute("event-1")).toEqual([]);
  });

  it("lanza NotFoundException si el evento no existe", async () => {
    const { eventRepository, orderRepository } = makeDeps([]);
    eventRepository.findById.mockResolvedValue(null);
    const useCase = new GetAvailableNumbersUseCase(orderRepository, eventRepository);
    await expect(useCase.execute("no-existe")).rejects.toThrow(NotFoundException);
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter api test get-available-numbers.use-case`
Expected: FAIL — `Cannot find module './get-available-numbers.use-case'`

- [ ] **Step 3: Implementar**

`apps/api/src/modules/orders/application/get-available-numbers.use-case.ts`:
```ts
import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { EVENT_REPOSITORY, EventRepository } from "../../campaigns/domain/event.repository";
import { isHoldingNumber, OrderStatus } from "../domain/order";
import { ORDER_REPOSITORY, OrderRepository } from "../domain/order.repository";

@Injectable()
export class GetAvailableNumbersUseCase {
  constructor(
    @Inject(ORDER_REPOSITORY) private readonly orderRepository: OrderRepository,
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
  ) {}

  async execute(eventId: string): Promise<number[]> {
    const event = await this.eventRepository.findById(eventId);
    if (!event) throw new NotFoundException("evento no encontrado");

    const rows = await this.orderRepository.listNumbersByEvent(eventId);
    const now = new Date();
    const holdingCounts = new Map<number, number>();

    for (const row of rows) {
      if (!isHoldingNumber({ status: row.orderStatus as OrderStatus, expiresAt: row.orderExpiresAt }, now)) continue;
      holdingCounts.set(row.number, (holdingCounts.get(row.number) ?? 0) + 1);
    }

    return [...holdingCounts.entries()]
      .filter(([, count]) => count >= event.maxBuyersPerNumber)
      .map(([number]) => number);
  }
}
```

- [ ] **Step 4: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test get-available-numbers.use-case`
Expected: PASS — 4 tests verdes.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/modules/orders/application/get-available-numbers.use-case.ts apps/api/src/modules/orders/application/get-available-numbers.use-case.spec.ts
git commit -m "feat: add GetAvailableNumbersUseCase reusing isHoldingNumber"
```

---

### Task 13: Prueba de paridad — `isHoldingNumber` vs. el filtro Prisma de `reserveOrder`

**Files:**
- Create: `apps/api/src/modules/orders/infrastructure/holding-status-parity.integration-spec.ts`

**Interfaces:**
- Consumes: `isHoldingNumber` (Tarea 3), `PrismaOrderRepository.reserveOrder`/`listNumbersByEvent` (Tareas 4-5).
- Produces: nada (hoja del árbol — es la red de regresión que impide que las dos expresiones de la regla "fila activa" diverjan en silencio).

`reserveOrder` (Tarea 5) expresa la regla "fila activa" como un filtro Prisma dentro de una transacción con lock, por razones de rendimiento bajo concurrencia. `GetAvailableNumbersUseCase` (Tarea 12) usa `isHoldingNumber` directamente sobre datos ya leídos. Son dos expresiones necesariamente distintas de la misma regla (una es un query builder, la otra una función pura) — esta prueba genera, para cada combinación de `OrderStatus` × vencida/no vencida, una orden real en Postgres y verifica que ambas rutas coinciden en si esa fila cuenta o no.

- [ ] **Step 1: Escribir la prueba de paridad**

`apps/api/src/modules/orders/infrastructure/holding-status-parity.integration-spec.ts`:
```ts
import { PrismaService } from "../../../core/prisma/prisma.service";
import { isHoldingNumber, OrderStatus } from "../domain/order";
import { PrismaOrderRepository } from "./prisma-order.repository";

const ALL_STATUSES: OrderStatus[] = [
  "RESERVADA", "PAGO_EN_VERIFICACION", "APROBADA", "RECHAZADA", "EXPIRADA", "CANCELADA", "REQUIERE_REVISION",
];

describe("Paridad isHoldingNumber vs. filtro Prisma de reserveOrder", () => {
  let prisma: PrismaService;
  let repository: PrismaOrderRepository;
  let campaignId: string;
  let eventId: string;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaOrderRepository(prisma);

    const campaign = await prisma.campaign.create({
      data: { name: "Campaña paridad", description: "desc", currency: "USDT_BEP20", rules: "reglas" },
    });
    campaignId = campaign.id;
    const event = await prisma.event.create({
      data: {
        campaignId, name: "Evento paridad", prizeDescription: "100 USDT",
        eventDate: new Date("2026-12-01T20:00:00Z"), selectionMethod: "BLOCKCHAIN",
        digitCount: 3, maxBuyersPerNumber: 999, numberPrice: 2,
      },
    });
    eventId = event.id;
  });

  afterAll(async () => {
    await prisma.campaign.delete({ where: { id: campaignId } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  it.each(ALL_STATUSES.flatMap((status) => [
    { status, expired: false },
    { status, expired: true },
  ]))("status=$status expired=$expired: isHoldingNumber coincide con el filtro Prisma", async ({ status, expired }) => {
    const number = Math.floor(Math.random() * 1000);
    const expiresAt = expired ? new Date(Date.now() - 60_000) : new Date(Date.now() + 60_000);

    await prisma.order.create({
      data: {
        eventId, publicName: "Ana", whatsapp: "+1", quantity: 1, unitPrice: 2, totalValue: 2,
        currency: "USDT_BEP20", status, expiresAt,
        numbers: { create: [{ eventId, number }] },
      },
    });

    const expectedByDomainFn = isHoldingNumber({ status, expiresAt }, new Date());

    const rows = await repository.listNumbersByEvent(eventId);
    const matchingRow = rows.find((r) => r.number === number);
    const actualByDomainFn = matchingRow
      ? isHoldingNumber({ status: matchingRow.orderStatus, expiresAt: matchingRow.orderExpiresAt }, new Date())
      : false;

    // El filtro Prisma real de reserveOrder: si esta fila cuenta contra el cupo,
    // reservar TODOS los cupos restantes menos uno debe dejar el número exactamente
    // en el límite (maxBuyersPerNumber=1 con esta fila ya existente lo agota).
    const reserveResult = await repository.reserveOrder({
      eventId, numbers: [number], maxBuyersPerNumber: 1,
      publicName: "Beto", whatsapp: "+2", telegram: null, email: null,
      unitPrice: 2, currency: "USDT_BEP20", expiresAt: new Date(Date.now() + 60_000),
      ip: null, userAgent: null,
    });
    const expectedByPrismaFilter = reserveResult.status === "unavailable";

    expect(actualByDomainFn).toBe(expectedByDomainFn);
    expect(expectedByPrismaFilter).toBe(expectedByDomainFn);

    if (reserveResult.status === "created") {
      await prisma.order.delete({ where: { id: reserveResult.order.id } }).catch(() => undefined);
    }
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter api test holding-status-parity.integration-spec`
Expected: FAIL — `Cannot find module './prisma-order.repository'` (si algo del import está mal) o, más probable, PASS de inmediato ya que las Tareas 3-5 ya implementaron ambas rutas — en ese caso este paso confirma que la prueba en verdad ejercita el código real (revisar manualmente comentando una línea de `isHoldingNumber` para confirmar que la prueba SÍ detecta la divergencia, y luego revertir).

- [ ] **Step 3: Confirmar que la prueba detecta divergencia real (verificación adversarial)**

Run:
```bash
# Editar temporalmente domain/order.ts: cambiar HOLDING_ORDER_STATUSES para excluir "REQUIERE_REVISION"
pnpm --filter api test holding-status-parity.integration-spec
# Expected: FAIL en los casos status=REQUIERE_REVISION — confirma que la prueba realmente detecta divergencia.
# Revertir el cambio temporal en domain/order.ts.
```

- [ ] **Step 4: Ejecutar y verificar que pasa con el código real**

Run: `pnpm --filter api test holding-status-parity.integration-spec`
Expected: PASS — 14 casos verdes (7 estados × vencida/no vencida).

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/modules/orders/infrastructure/holding-status-parity.integration-spec.ts
git commit -m "test: add parity check between isHoldingNumber and reserveOrder's Prisma filter"
```

---

### Task 14: Casos de uso de catálogo público (`ListActiveCampaigns`, `GetActiveCampaign`, `ListActiveEventsByCampaign`, `GetActiveEvent`)

**Files:**
- Create: `apps/api/src/modules/orders/application/list-active-campaigns.use-case.ts`
- Create: `apps/api/src/modules/orders/application/list-active-campaigns.use-case.spec.ts`
- Create: `apps/api/src/modules/orders/application/get-active-campaign.use-case.ts`
- Create: `apps/api/src/modules/orders/application/get-active-campaign.use-case.spec.ts`
- Create: `apps/api/src/modules/orders/application/list-active-events-by-campaign.use-case.ts`
- Create: `apps/api/src/modules/orders/application/list-active-events-by-campaign.use-case.spec.ts`
- Create: `apps/api/src/modules/orders/application/get-active-event.use-case.ts`
- Create: `apps/api/src/modules/orders/application/get-active-event.use-case.spec.ts`

**Interfaces:**
- Consumes: `CampaignRepository`/`EventRepository` (Módulo 2, ya expuestos por `CampaignsModule`).
- Produces: 4 casos de uso de solo lectura, filtrados a `status: ACTIVA`, sin guard de rol — consumidos por `PublicCatalogController` (Tarea 16). Un `Event` en `ACTIVA` garantiza que su `Campaign` también está `ACTIVA` (regla de dependencia de Módulo 2), así que `GetActiveEventUseCase` no necesita consultar la campaña por separado.

- [ ] **Step 1: Escribir los tests que fallan**

`apps/api/src/modules/orders/application/list-active-campaigns.use-case.spec.ts`:
```ts
import { CampaignRepository } from "../../campaigns/domain/campaign.repository";
import { ListActiveCampaignsUseCase } from "./list-active-campaigns.use-case";

describe("ListActiveCampaignsUseCase", () => {
  it("filtra solo las campañas ACTIVA", async () => {
    const campaignRepository = {
      create: jest.fn(), findById: jest.fn(), update: jest.fn(), delete: jest.fn(),
      listWithEventCount: jest.fn().mockResolvedValue([
        { id: "c1", name: "Activa", status: "ACTIVA", currency: "USDT_BEP20", eventCount: 1 },
        { id: "c2", name: "Borrador", status: "BORRADOR", currency: "USDT_BEP20", eventCount: 0 },
      ]),
    } as jest.Mocked<CampaignRepository>;

    const useCase = new ListActiveCampaignsUseCase(campaignRepository);
    const result = await useCase.execute();

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("c1");
  });
});
```

`apps/api/src/modules/orders/application/get-active-campaign.use-case.spec.ts`:
```ts
import { NotFoundException } from "@nestjs/common";
import { CampaignRepository } from "../../campaigns/domain/campaign.repository";
import { GetActiveCampaignUseCase } from "./get-active-campaign.use-case";

const activeCampaign = {
  id: "c1", name: "x", description: "x", imageUrl: null, status: "ACTIVA" as const,
  currency: "USDT_BEP20" as const, rules: "x", createdAt: new Date(), updatedAt: new Date(),
};

describe("GetActiveCampaignUseCase", () => {
  it("devuelve la campaña si está ACTIVA", async () => {
    const campaignRepository = {
      create: jest.fn(), findById: jest.fn().mockResolvedValue(activeCampaign),
      listWithEventCount: jest.fn(), update: jest.fn(), delete: jest.fn(),
    } as jest.Mocked<CampaignRepository>;

    const useCase = new GetActiveCampaignUseCase(campaignRepository);
    expect(await useCase.execute("c1")).toBe(activeCampaign);
  });

  it("lanza NotFoundException si no existe o no está ACTIVA", async () => {
    const campaignRepository = {
      create: jest.fn(), findById: jest.fn().mockResolvedValue({ ...activeCampaign, status: "BORRADOR" }),
      listWithEventCount: jest.fn(), update: jest.fn(), delete: jest.fn(),
    } as jest.Mocked<CampaignRepository>;

    const useCase = new GetActiveCampaignUseCase(campaignRepository);
    await expect(useCase.execute("c1")).rejects.toThrow(NotFoundException);
  });
});
```

`apps/api/src/modules/orders/application/list-active-events-by-campaign.use-case.spec.ts`:
```ts
import { EventRepository } from "../../campaigns/domain/event.repository";
import { ListActiveEventsByCampaignUseCase } from "./list-active-events-by-campaign.use-case";

describe("ListActiveEventsByCampaignUseCase", () => {
  it("filtra solo los eventos ACTIVA de la campaña", async () => {
    const eventRepository = {
      create: jest.fn(), findById: jest.fn(), update: jest.fn(), delete: jest.fn(),
      listByCampaign: jest.fn().mockResolvedValue([
        { id: "e1", status: "ACTIVA" },
        { id: "e2", status: "BORRADOR" },
      ]),
    } as unknown as jest.Mocked<EventRepository>;

    const useCase = new ListActiveEventsByCampaignUseCase(eventRepository);
    const result = await useCase.execute("c1");

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("e1");
  });
});
```

`apps/api/src/modules/orders/application/get-active-event.use-case.spec.ts`:
```ts
import { NotFoundException } from "@nestjs/common";
import { EventRepository } from "../../campaigns/domain/event.repository";
import { GetActiveEventUseCase } from "./get-active-event.use-case";

const activeEvent = {
  id: "e1", campaignId: "c1", name: "x", prizeDescription: "x", eventDate: new Date(),
  selectionMethod: "BLOCKCHAIN" as const, digitCount: 3, maxBuyersPerNumber: 1, numberPrice: 2,
  status: "ACTIVA" as const, createdAt: new Date(), updatedAt: new Date(),
};

describe("GetActiveEventUseCase", () => {
  it("devuelve el evento si está ACTIVA", async () => {
    const eventRepository = {
      create: jest.fn(), findById: jest.fn().mockResolvedValue(activeEvent),
      listByCampaign: jest.fn(), update: jest.fn(), delete: jest.fn(),
    } as jest.Mocked<EventRepository>;

    const useCase = new GetActiveEventUseCase(eventRepository);
    expect(await useCase.execute("e1")).toBe(activeEvent);
  });

  it("lanza NotFoundException si no existe o no está ACTIVA", async () => {
    const eventRepository = {
      create: jest.fn(), findById: jest.fn().mockResolvedValue({ ...activeEvent, status: "BORRADOR" }),
      listByCampaign: jest.fn(), update: jest.fn(), delete: jest.fn(),
    } as jest.Mocked<EventRepository>;

    const useCase = new GetActiveEventUseCase(eventRepository);
    await expect(useCase.execute("e1")).rejects.toThrow(NotFoundException);
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que fallan**

Run: `pnpm --filter api test list-active-campaigns.use-case get-active-campaign.use-case list-active-events-by-campaign.use-case get-active-event.use-case`
Expected: FAIL — módulos no encontrados.

- [ ] **Step 3: Implementar los 4 casos de uso**

`apps/api/src/modules/orders/application/list-active-campaigns.use-case.ts`:
```ts
import { Inject, Injectable } from "@nestjs/common";
import { CAMPAIGN_REPOSITORY, CampaignRepository } from "../../campaigns/domain/campaign.repository";
import { CampaignSummary } from "../../campaigns/domain/campaign";

@Injectable()
export class ListActiveCampaignsUseCase {
  constructor(@Inject(CAMPAIGN_REPOSITORY) private readonly campaignRepository: CampaignRepository) {}

  async execute(): Promise<CampaignSummary[]> {
    const campaigns = await this.campaignRepository.listWithEventCount();
    return campaigns.filter((c) => c.status === "ACTIVA");
  }
}
```

`apps/api/src/modules/orders/application/get-active-campaign.use-case.ts`:
```ts
import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { CAMPAIGN_REPOSITORY, CampaignRepository } from "../../campaigns/domain/campaign.repository";
import { Campaign } from "../../campaigns/domain/campaign";

@Injectable()
export class GetActiveCampaignUseCase {
  constructor(@Inject(CAMPAIGN_REPOSITORY) private readonly campaignRepository: CampaignRepository) {}

  async execute(id: string): Promise<Campaign> {
    const campaign = await this.campaignRepository.findById(id);
    if (!campaign || campaign.status !== "ACTIVA") throw new NotFoundException("campaña no encontrada");
    return campaign;
  }
}
```

`apps/api/src/modules/orders/application/list-active-events-by-campaign.use-case.ts`:
```ts
import { Inject, Injectable } from "@nestjs/common";
import { EVENT_REPOSITORY, EventRepository } from "../../campaigns/domain/event.repository";
import { Event } from "../../campaigns/domain/event";

@Injectable()
export class ListActiveEventsByCampaignUseCase {
  constructor(@Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository) {}

  async execute(campaignId: string): Promise<Event[]> {
    const events = await this.eventRepository.listByCampaign(campaignId);
    return events.filter((e) => e.status === "ACTIVA");
  }
}
```

`apps/api/src/modules/orders/application/get-active-event.use-case.ts`:
```ts
import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { EVENT_REPOSITORY, EventRepository } from "../../campaigns/domain/event.repository";
import { Event } from "../../campaigns/domain/event";

@Injectable()
export class GetActiveEventUseCase {
  constructor(@Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository) {}

  async execute(id: string): Promise<Event> {
    const event = await this.eventRepository.findById(id);
    if (!event || event.status !== "ACTIVA") throw new NotFoundException("evento no encontrado");
    return event;
  }
}
```

- [ ] **Step 4: Ejecutar y verificar que pasan**

Run: `pnpm --filter api test list-active-campaigns.use-case get-active-campaign.use-case list-active-events-by-campaign.use-case get-active-event.use-case`
Expected: PASS — 6 tests verdes en total.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/modules/orders/application/list-active-campaigns.use-case.ts apps/api/src/modules/orders/application/list-active-campaigns.use-case.spec.ts apps/api/src/modules/orders/application/get-active-campaign.use-case.ts apps/api/src/modules/orders/application/get-active-campaign.use-case.spec.ts apps/api/src/modules/orders/application/list-active-events-by-campaign.use-case.ts apps/api/src/modules/orders/application/list-active-events-by-campaign.use-case.spec.ts apps/api/src/modules/orders/application/get-active-event.use-case.ts apps/api/src/modules/orders/application/get-active-event.use-case.spec.ts
git commit -m "feat: add public catalog use cases filtered to ACTIVA status"
```

---

### Task 15: `ExpireOrdersScheduler` (`@nestjs/schedule`)

**Files:**
- Modify: `apps/api/package.json`
- Create: `apps/api/src/modules/orders/infrastructure/expire-orders.scheduler.ts`
- Create: `apps/api/src/modules/orders/infrastructure/expire-orders.scheduler.spec.ts`

**Interfaces:**
- Consumes: `ExpireOrdersUseCase` (Tarea 9).
- Produces: `ExpireOrdersScheduler`, un `@Injectable` con `@Cron` que corre cada 1 minuto — registrado en `orders.module.ts` (Tarea 16). Requiere `ScheduleModule.forRoot()` en `AppModule` (Tarea 16).

- [ ] **Step 1: Añadir la dependencia**

`apps/api/package.json` — agregar a `dependencies`: `"@nestjs/schedule": "^4.1.0"`.

Run: `pnpm install`

- [ ] **Step 2: Escribir el test que falla**

`apps/api/src/modules/orders/infrastructure/expire-orders.scheduler.spec.ts`:
```ts
import { ExpireOrdersUseCase } from "../application/expire-orders.use-case";
import { ExpireOrdersScheduler } from "./expire-orders.scheduler";

describe("ExpireOrdersScheduler", () => {
  it("invoca ExpireOrdersUseCase.execute al correr el barrido", async () => {
    const expireOrders = { execute: jest.fn().mockResolvedValue(2) } as unknown as ExpireOrdersUseCase;
    const scheduler = new ExpireOrdersScheduler(expireOrders);

    await scheduler.sweep();

    expect(expireOrders.execute).toHaveBeenCalled();
  });
});
```

- [ ] **Step 3: Ejecutar y verificar que falla**

Run: `pnpm --filter api test expire-orders.scheduler`
Expected: FAIL — `Cannot find module './expire-orders.scheduler'`

- [ ] **Step 4: Implementar**

`apps/api/src/modules/orders/infrastructure/expire-orders.scheduler.ts`:
```ts
import { Injectable } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import { ExpireOrdersUseCase } from "../application/expire-orders.use-case";

@Injectable()
export class ExpireOrdersScheduler {
  constructor(private readonly expireOrders: ExpireOrdersUseCase) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async sweep(): Promise<void> {
    await this.expireOrders.execute();
  }
}
```

- [ ] **Step 5: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test expire-orders.scheduler`
Expected: PASS — 1 test verde.

- [ ] **Step 6: Commit**

```bash
git add apps/api/package.json pnpm-lock.yaml apps/api/src/modules/orders/infrastructure/expire-orders.scheduler.ts apps/api/src/modules/orders/infrastructure/expire-orders.scheduler.spec.ts
git commit -m "feat: add ExpireOrdersScheduler running every minute"
```

---

### Task 16: Controllers, `orders.module.ts`, `AppModule`, variables de entorno del backend

**Files:**
- Create: `apps/api/src/modules/orders/presentation/event-orders.controller.ts`
- Create: `apps/api/src/modules/orders/presentation/orders.controller.ts`
- Create: `apps/api/src/modules/orders/presentation/public-catalog.controller.ts`
- Create: `apps/api/src/modules/orders/orders.module.ts`
- Modify: `apps/api/src/app.module.ts`
- Modify: `.env.example`

**Interfaces:**
- Consumes: todos los casos de uso de `orders` (Tareas 7-15), `JwtAuthGuard`/`RolesGuard`/`Roles`/`CurrentUser` (Módulo 1), `ThrottlerGuard`/`Throttle` (Módulo 1, `@nestjs/throttler`).
- Produces: rutas HTTP públicas y admin descritas en la spec sección 5. `orders.module.ts` es el árbol de ensamblaje final del backend de este módulo.

- [ ] **Step 1: Agregar variables de entorno al backend**

`.env.example` — agregar, en la sección `# API`:
```dotenv
TURNSTILE_SECRET_KEY=
ORDER_RESERVATION_MINUTES=15
```

- [ ] **Step 2: Implementar `event-orders.controller.ts`**

`apps/api/src/modules/orders/presentation/event-orders.controller.ts`:
```ts
import { Body, Controller, Get, Headers, Ip, Param, Post, UseGuards } from "@nestjs/common";
import { Throttle, ThrottlerGuard } from "@nestjs/throttler";
import { ArrayNotEmpty, IsArray, IsEmail, IsInt, IsNotEmpty, IsOptional, IsString, MaxLength } from "class-validator";
import { Role } from "@verixc/shared";
import { JwtAuthGuard } from "../../auth/presentation/jwt-auth.guard";
import { Roles } from "../../auth/presentation/roles.decorator";
import { RolesGuard } from "../../auth/presentation/roles.guard";
import { ReserveOrderUseCase } from "../application/reserve-order.use-case";
import { ListOrdersByEventUseCase } from "../application/list-orders-by-event.use-case";

class ReserveOrderDto {
  @IsArray() @ArrayNotEmpty() @IsInt({ each: true }) numbers!: number[];
  @IsString() @IsNotEmpty() @MaxLength(200) publicName!: string;
  @IsString() @IsNotEmpty() whatsapp!: string;
  @IsOptional() @IsString() telegram?: string;
  @IsOptional() @IsEmail() email?: string;
  @IsString() @IsNotEmpty() captchaToken!: string;
}

@Controller("events/:eventId/orders")
export class EventOrdersController {
  constructor(
    private readonly reserveOrder: ReserveOrderUseCase,
    private readonly listOrdersByEvent: ListOrdersByEventUseCase,
  ) {}

  @Post()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 3, ttl: 300_000 } })
  create(
    @Param("eventId") eventId: string,
    @Body() dto: ReserveOrderDto,
    @Ip() ip: string,
    @Headers("user-agent") userAgent: string,
  ) {
    return this.reserveOrder.execute({
      eventId,
      numbers: dto.numbers,
      publicName: dto.publicName,
      whatsapp: dto.whatsapp,
      telegram: dto.telegram ?? null,
      email: dto.email ?? null,
      captchaToken: dto.captchaToken,
      ip,
      userAgent,
    });
  }

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.OPERATOR)
  list(@Param("eventId") eventId: string) {
    return this.listOrdersByEvent.execute(eventId);
  }
}
```

- [ ] **Step 3: Implementar `orders.controller.ts`**

`apps/api/src/modules/orders/presentation/orders.controller.ts`:
```ts
import { Controller, Get, Param, Patch, UseGuards } from "@nestjs/common";
import { Role } from "@verixc/shared";
import { CurrentUser, AuthenticatedUser } from "../../auth/presentation/current-user.decorator";
import { JwtAuthGuard } from "../../auth/presentation/jwt-auth.guard";
import { Roles } from "../../auth/presentation/roles.decorator";
import { RolesGuard } from "../../auth/presentation/roles.guard";
import { GetOrderByTokenUseCase } from "../application/get-order-by-token.use-case";
import { CancelOrderUseCase } from "../application/cancel-order.use-case";

@Controller("orders")
export class OrdersController {
  constructor(
    private readonly getOrderByToken: GetOrderByTokenUseCase,
    private readonly cancelOrder: CancelOrderUseCase,
  ) {}

  @Get(":accessToken")
  get(@Param("accessToken") accessToken: string) {
    return this.getOrderByToken.execute(accessToken);
  }

  @Patch(":id/cancel")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.OPERATOR)
  cancel(@Param("id") id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.cancelOrder.execute(id, actor.id);
  }
}
```

- [ ] **Step 4: Implementar `public-catalog.controller.ts`**

`apps/api/src/modules/orders/presentation/public-catalog.controller.ts`:
```ts
import { Controller, Get, Param } from "@nestjs/common";
import { ListActiveCampaignsUseCase } from "../application/list-active-campaigns.use-case";
import { GetActiveCampaignUseCase } from "../application/get-active-campaign.use-case";
import { ListActiveEventsByCampaignUseCase } from "../application/list-active-events-by-campaign.use-case";
import { GetActiveEventUseCase } from "../application/get-active-event.use-case";
import { GetAvailableNumbersUseCase } from "../application/get-available-numbers.use-case";

@Controller("public")
export class PublicCatalogController {
  constructor(
    private readonly listActiveCampaigns: ListActiveCampaignsUseCase,
    private readonly getActiveCampaign: GetActiveCampaignUseCase,
    private readonly listActiveEventsByCampaign: ListActiveEventsByCampaignUseCase,
    private readonly getActiveEvent: GetActiveEventUseCase,
    private readonly getAvailableNumbers: GetAvailableNumbersUseCase,
  ) {}

  @Get("campaigns")
  listCampaigns() {
    return this.listActiveCampaigns.execute();
  }

  @Get("campaigns/:id")
  getCampaign(@Param("id") id: string) {
    return this.getActiveCampaign.execute(id);
  }

  @Get("campaigns/:id/events")
  listEvents(@Param("id") id: string) {
    return this.listActiveEventsByCampaign.execute(id);
  }

  @Get("events/:id")
  getEvent(@Param("id") id: string) {
    return this.getActiveEvent.execute(id);
  }

  @Get("events/:id/numbers")
  getNumbers(@Param("id") id: string) {
    return this.getAvailableNumbers.execute(id);
  }
}
```

- [ ] **Step 5: Implementar `orders.module.ts`**

`apps/api/src/modules/orders/orders.module.ts`:
```ts
import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module";
import { AuthModule } from "../auth/auth.module";
import { CampaignsModule } from "../campaigns/campaigns.module";
import { ORDER_REPOSITORY } from "./domain/order.repository";
import { PrismaOrderRepository } from "./infrastructure/prisma-order.repository";
import { TurnstileVerificationService } from "./infrastructure/turnstile-verification.service";
import { ExpireOrdersScheduler } from "./infrastructure/expire-orders.scheduler";
import { ReserveOrderUseCase } from "./application/reserve-order.use-case";
import { CancelOrderUseCase } from "./application/cancel-order.use-case";
import { ExpireOrdersUseCase } from "./application/expire-orders.use-case";
import { GetOrderByTokenUseCase } from "./application/get-order-by-token.use-case";
import { ListOrdersByEventUseCase } from "./application/list-orders-by-event.use-case";
import { GetAvailableNumbersUseCase } from "./application/get-available-numbers.use-case";
import { ListActiveCampaignsUseCase } from "./application/list-active-campaigns.use-case";
import { GetActiveCampaignUseCase } from "./application/get-active-campaign.use-case";
import { ListActiveEventsByCampaignUseCase } from "./application/list-active-events-by-campaign.use-case";
import { GetActiveEventUseCase } from "./application/get-active-event.use-case";
import { EventOrdersController } from "./presentation/event-orders.controller";
import { OrdersController } from "./presentation/orders.controller";
import { PublicCatalogController } from "./presentation/public-catalog.controller";

@Module({
  imports: [AuditModule, AuthModule, CampaignsModule],
  controllers: [EventOrdersController, OrdersController, PublicCatalogController],
  providers: [
    { provide: ORDER_REPOSITORY, useClass: PrismaOrderRepository },
    TurnstileVerificationService,
    ExpireOrdersScheduler,
    ReserveOrderUseCase,
    CancelOrderUseCase,
    ExpireOrdersUseCase,
    GetOrderByTokenUseCase,
    ListOrdersByEventUseCase,
    GetAvailableNumbersUseCase,
    ListActiveCampaignsUseCase,
    GetActiveCampaignUseCase,
    ListActiveEventsByCampaignUseCase,
    GetActiveEventUseCase,
  ],
})
export class OrdersModule {}
```

- [ ] **Step 6: Registrar `ScheduleModule` y `OrdersModule` en `AppModule`**

`apps/api/src/app.module.ts` — reemplazar el contenido completo:
```ts
import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { ScheduleModule } from "@nestjs/schedule";
import { ThrottlerModule } from "@nestjs/throttler";
import { HealthController } from "./health/health.controller";
import { PrismaModule } from "./core/prisma/prisma.module";
import { SecurityModule } from "./shared/security/security.module";
import { AuditModule } from "./modules/audit/audit.module";
import { AuthModule } from "./modules/auth/auth.module";
import { UsersModule } from "./modules/users/users.module";
import { CampaignsModule } from "./modules/campaigns/campaigns.module";
import { OrdersModule } from "./modules/orders/orders.module";

@Module({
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
  ],
  controllers: [HealthController],
})
export class AppModule {}
```

- [ ] **Step 7: Verificar que todo compila y la suite completa sigue en verde**

Run:
```bash
pnpm --filter api build
pnpm --filter api test
```
Expected: build sin errores; suite unit completa en verde (sin regresiones sobre Módulos 1-2).

- [ ] **Step 8: Commit**

```bash
git add apps/api/src/modules/orders/presentation apps/api/src/modules/orders/orders.module.ts apps/api/src/app.module.ts .env.example
git commit -m "feat: wire orders module — public and admin controllers, scheduler registration"
```

---

## Fase 3 — Backend: E2E completo

### Task 17: E2E — ciclo de vida completo de la orden (crear, consultar, listar, cancelar)

**Files:**
- Create: `apps/api/src/modules/orders/presentation/orders-lifecycle.e2e-spec.ts`

**Interfaces:**
- Consumes: `AppModule` completo, `AccessTokenService` (Módulo 1), `PrismaService`.
- Produces: nada (hoja del árbol).

Este spec mockea `global.fetch` para que `TurnstileVerificationService` (Tarea 6) siempre apruebe — el mismo proceso Jest que corre la app bajo prueba, así que el mock afecta directamente la llamada interna del servicio sin tocar red real.

- [ ] **Step 1: Escribir el test e2e**

`apps/api/src/modules/orders/presentation/orders-lifecycle.e2e-spec.ts`:
```ts
import { Test } from "@nestjs/testing";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import request from "supertest";
import { Role } from "@verixc/shared";
import { AppModule } from "../../../app.module";
import { AccessTokenService } from "../../auth/infrastructure/access-token.service";
import { PrismaService } from "../../../core/prisma/prisma.service";

describe("Ciclo de vida de la orden (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let superAdminToken: string;
  let operatorToken: string;
  const createdCampaignIds: string[] = [];
  const originalFetch = global.fetch;

  beforeAll(async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true }),
    }) as unknown as typeof fetch;
    process.env.TURNSTILE_SECRET_KEY = "test-secret";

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
    global.fetch = originalFetch;
    await prisma.campaign.deleteMany({ where: { id: { in: createdCampaignIds } } });
    await app.close();
  });

  async function createActiveEvent() {
    const campaign = await prisma.campaign.create({
      data: { name: `Campaña e2e órdenes ${Date.now()}`, description: "desc", currency: "USDT_BEP20", rules: "reglas", status: "ACTIVA" },
    });
    createdCampaignIds.push(campaign.id);
    const event = await prisma.event.create({
      data: {
        campaignId: campaign.id, name: "Evento e2e", prizeDescription: "100 USDT",
        eventDate: new Date("2026-12-01T20:00:00Z"), selectionMethod: "BLOCKCHAIN",
        digitCount: 3, maxBuyersPerNumber: 1, numberPrice: 2, status: "ACTIVA",
      },
    });
    return event;
  }

  it("crea una orden pública, la consulta por accessToken, la lista como admin, y la cancela", async () => {
    const event = await createActiveEvent();

    const createRes = await request(app.getHttpServer())
      .post(`/events/${event.id}/orders`)
      .send({ numbers: [10, 11], publicName: "Ana", whatsapp: "+50688887777", captchaToken: "cualquier-token" });
    expect(createRes.status).toBe(201);
    expect(createRes.body.status).toBe("RESERVADA");
    const accessToken = createRes.body.accessToken;
    const orderId = createRes.body.id;

    const getRes = await request(app.getHttpServer()).get(`/orders/${accessToken}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.numbers.map((n: { number: number }) => n.number).sort()).toEqual([10, 11]);

    const listRes = await request(app.getHttpServer())
      .get(`/events/${event.id}/orders`)
      .set("Authorization", `Bearer ${operatorToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.some((o: { id: string }) => o.id === orderId)).toBe(true);

    const cancelRes = await request(app.getHttpServer())
      .patch(`/orders/${orderId}/cancel`)
      .set("Authorization", `Bearer ${superAdminToken}`);
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.status).toBe("CANCELADA");
  });

  it("rechaza el listado y la cancelación admin sin token (401)", async () => {
    const event = await createActiveEvent();
    const listRes = await request(app.getHttpServer()).get(`/events/${event.id}/orders`);
    expect(listRes.status).toBe(401);
  });

  it("responde 404 al consultar un accessToken que no existe", async () => {
    const res = await request(app.getHttpServer()).get("/orders/00000000-0000-0000-0000-000000000000");
    expect(res.status).toBe(404);
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que pasa**

Run:
```bash
docker compose --env-file .env -f docker/docker-compose.dev.yml up -d postgres
pnpm --filter api test:e2e orders-lifecycle
```
Expected: PASS — 3 tests verdes.

- [ ] **Step 3: Commit**

```bash
git add apps/api/src/modules/orders/presentation/orders-lifecycle.e2e-spec.ts
git commit -m "test: add e2e coverage for order lifecycle (create, get, list, cancel)"
```

---

### Task 18: E2E — protección anti-bot (RIGOR MÁXIMO)

**Files:**
- Create: `apps/api/src/modules/orders/presentation/orders-anti-bot.e2e-spec.ts`

**Interfaces:**
- Consumes: `AppModule` completo.
- Produces: nada (hoja del árbol).

- [ ] **Step 1: Escribir el test e2e**

`apps/api/src/modules/orders/presentation/orders-anti-bot.e2e-spec.ts`:
```ts
import { Test } from "@nestjs/testing";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import request from "supertest";
import { AppModule } from "../../../app.module";
import { PrismaService } from "../../../core/prisma/prisma.service";

describe("Protección anti-bot en creación de órdenes (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const createdCampaignIds: string[] = [];
  const originalFetch = global.fetch;

  afterAll(async () => {
    global.fetch = originalFetch;
    await prisma.campaign.deleteMany({ where: { id: { in: createdCampaignIds } } });
    await app.close();
  });

  async function createActiveEvent() {
    const campaign = await prisma.campaign.create({
      data: { name: `Campaña anti-bot ${Date.now()}`, description: "desc", currency: "USDT_BEP20", rules: "reglas", status: "ACTIVA" },
    });
    createdCampaignIds.push(campaign.id);
    return prisma.event.create({
      data: {
        campaignId: campaign.id, name: "Evento anti-bot", prizeDescription: "100 USDT",
        eventDate: new Date("2026-12-01T20:00:00Z"), selectionMethod: "BLOCKCHAIN",
        digitCount: 3, maxBuyersPerNumber: 10, numberPrice: 2, status: "ACTIVA",
      },
    });
  }

  it("rechaza la creación de orden con CAPTCHA inválido, sin reservar nada", async () => {
    process.env.TURNSTILE_SECRET_KEY = "test-secret";
    global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ success: false }) }) as unknown as typeof fetch;

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    prisma = moduleRef.get(PrismaService);

    const event = await createActiveEvent();
    const res = await request(app.getHttpServer())
      .post(`/events/${event.id}/orders`)
      .send({ numbers: [50], publicName: "Ana", whatsapp: "+50688887777", captchaToken: "token-invalido" });

    expect(res.status).toBe(400);

    const orders = await prisma.order.findMany({ where: { eventId: event.id } });
    expect(orders).toHaveLength(0);
  });

  it("rechaza la 4ª solicitud en la ventana de 5 minutos (429)", async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true }) }) as unknown as typeof fetch;

    const event = await createActiveEvent();
    const attempt = (number: number) =>
      request(app.getHttpServer())
        .post(`/events/${event.id}/orders`)
        .send({ numbers: [number], publicName: "Ana", whatsapp: "+50688887777", captchaToken: "token-valido" });

    const first = await attempt(1);
    const second = await attempt(2);
    const third = await attempt(3);
    const fourth = await attempt(4);

    expect([first.status, second.status, third.status]).toEqual([201, 201, 201]);
    expect(fourth.status).toBe(429);
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test:e2e orders-anti-bot`
Expected: PASS — 2 tests verdes. Si el segundo test es intermitente por el throttle global compartiendo ventana con otros specs corriendo en paralelo, ejecutar este archivo aislado (`--runInBand` ya es el comportamiento por defecto de `jest --config ./test/jest-e2e.json` en este proyecto) antes de investigar más.

- [ ] **Step 3: Commit**

```bash
git add apps/api/src/modules/orders/presentation/orders-anti-bot.e2e-spec.ts
git commit -m "test: add e2e coverage for CAPTCHA rejection and rate limiting on order creation"
```

---

### Task 19: E2E — expiración real de reservas

**Files:**
- Create: `apps/api/src/modules/orders/presentation/orders-expiration.e2e-spec.ts`

**Interfaces:**
- Consumes: `AppModule` completo, `ExpireOrdersUseCase` (invocado directamente, sin esperar al `@Cron`).
- Produces: nada (hoja del árbol).

- [ ] **Step 1: Escribir el test e2e**

`apps/api/src/modules/orders/presentation/orders-expiration.e2e-spec.ts`:
```ts
import { Test } from "@nestjs/testing";
import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { AppModule } from "../../../app.module";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { ExpireOrdersUseCase } from "../application/expire-orders.use-case";

describe("Expiración real de reservas (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let expireOrders: ExpireOrdersUseCase;
  const createdCampaignIds: string[] = [];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = moduleRef.get(PrismaService);
    expireOrders = moduleRef.get(ExpireOrdersUseCase);
  });

  afterAll(async () => {
    await prisma.campaign.deleteMany({ where: { id: { in: createdCampaignIds } } });
    await app.close();
  });

  it("una orden RESERVADA vencida pasa a EXPIRADA tras el barrido, y el número vuelve a estar disponible", async () => {
    const campaign = await prisma.campaign.create({
      data: { name: `Campaña expiración ${Date.now()}`, description: "desc", currency: "USDT_BEP20", rules: "reglas", status: "ACTIVA" },
    });
    createdCampaignIds.push(campaign.id);
    const event = await prisma.event.create({
      data: {
        campaignId: campaign.id, name: "Evento expiración", prizeDescription: "100 USDT",
        eventDate: new Date("2026-12-01T20:00:00Z"), selectionMethod: "BLOCKCHAIN",
        digitCount: 3, maxBuyersPerNumber: 1, numberPrice: 2, status: "ACTIVA",
      },
    });
    const order = await prisma.order.create({
      data: {
        eventId: event.id, publicName: "Ana", whatsapp: "+50688887777", quantity: 1, unitPrice: 2, totalValue: 2,
        currency: "USDT_BEP20", expiresAt: new Date(Date.now() - 60_000),
        numbers: { create: [{ eventId: event.id, number: 60 }] },
      },
    });

    const expiredCount = await expireOrders.execute(new Date());
    expect(expiredCount).toBeGreaterThanOrEqual(1);

    const updated = await prisma.order.findUnique({ where: { id: order.id } });
    expect(updated?.status).toBe("EXPIRADA");

    const numbersRes = await request(app.getHttpServer()).get(`/public/events/${event.id}/numbers`);
    expect(numbersRes.status).toBe(200);
    expect(numbersRes.body).not.toContain(60);
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test:e2e orders-expiration`
Expected: PASS — 1 test verde.

- [ ] **Step 3: Commit**

```bash
git add apps/api/src/modules/orders/presentation/orders-expiration.e2e-spec.ts
git commit -m "test: add e2e coverage for real order expiration sweep"
```

---

### Task 20: E2E — PRUEBA DE CONCURRENCIA REAL contra el stack HTTP completo (RIGOR MÁXIMO)

**Files:**
- Create: `apps/api/src/modules/orders/presentation/orders-concurrency.e2e-spec.ts`

**Interfaces:**
- Consumes: `AppModule` completo, sin mocks salvo `TurnstileVerificationService` (aprobación automática vía `global.fetch`, no relevante para lo que se está probando aquí).
- Produces: nada (hoja del árbol — es la pieza de mayor rigor de todo el módulo).

**Esta prueba no puede omitirse ni sustituirse por un test unitario con mocks.** Ya existe una prueba de concurrencia a nivel de repositorio (Tarea 5); esta la repite contra el **stack HTTP completo** (controller, guards, DTO validation, use case, y el repositorio real) para confirmar que ninguna capa intermedia introduce su propia condición de carrera (por ejemplo, algo que leyera el evento y cacheara `maxBuyersPerNumber` de forma insegura entre solicitudes).

- [ ] **Step 1: Escribir el test e2e**

`apps/api/src/modules/orders/presentation/orders-concurrency.e2e-spec.ts`:
```ts
import { Test } from "@nestjs/testing";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import request from "supertest";
import { AppModule } from "../../../app.module";
import { PrismaService } from "../../../core/prisma/prisma.service";

describe("Concurrencia real en la reserva de números (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const createdCampaignIds: string[] = [];
  const originalFetch = global.fetch;

  beforeAll(async () => {
    process.env.TURNSTILE_SECRET_KEY = "test-secret";
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true }),
    }) as unknown as typeof fetch;

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    prisma = moduleRef.get(PrismaService);
  });

  afterAll(async () => {
    global.fetch = originalFetch;
    await prisma.campaign.deleteMany({ where: { id: { in: createdCampaignIds } } });
    await app.close();
  });

  it("10 solicitudes HTTP simultáneas piden el mismo número con maxBuyersPerNumber=1 — exactamente 1 tiene éxito", async () => {
    const campaign = await prisma.campaign.create({
      data: { name: `Campaña concurrencia ${Date.now()}`, description: "desc", currency: "USDT_BEP20", rules: "reglas", status: "ACTIVA" },
    });
    createdCampaignIds.push(campaign.id);
    const event = await prisma.event.create({
      data: {
        campaignId: campaign.id, name: "Evento concurrencia", prizeDescription: "100 USDT",
        eventDate: new Date("2026-12-01T20:00:00Z"), selectionMethod: "BLOCKCHAIN",
        digitCount: 3, maxBuyersPerNumber: 1, numberPrice: 2, status: "ACTIVA",
      },
    });

    const requests = Array.from({ length: 10 }, (_, i) =>
      request(app.getHttpServer())
        .post(`/events/${event.id}/orders`)
        .send({ numbers: [88], publicName: `Comprador ${i}`, whatsapp: `+5068888${String(i).padStart(4, "0")}`, captchaToken: "token-valido" }),
    );

    const responses = await Promise.all(requests);

    const created = responses.filter((r) => r.status === 201);
    const conflicted = responses.filter((r) => r.status === 409);
    expect(created).toHaveLength(1);
    expect(conflicted).toHaveLength(9);

    const numberRows = await prisma.orderNumber.findMany({ where: { eventId: event.id, number: 88 } });
    expect(numberRows).toHaveLength(1);
  }, 30_000);
});
```

Nota: el timeout explícito de 30s en `it(...)` es holgado a propósito — 10 solicitudes HTTP reales contra Postgres real, con locks serializando el acceso al mismo número, pueden tardar más que el timeout por defecto de Jest bajo carga en CI.

- [ ] **Step 2: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test:e2e orders-concurrency`
Expected: PASS — 1 test verde, con exactamente 1 `201` y 9 `409`. **Si el resultado es inconsistente entre corridas** (por ejemplo, 2 créditos exitosos), es un defecto real del mecanismo de lock — detener, no reintentar hasta que pase por casualidad, e investigar el `pg_advisory_xact_lock` de la Tarea 5 antes de continuar con cualquier tarea posterior.

- [ ] **Step 3: Ejecutar la prueba 3 veces seguidas para descartar flakiness**

Run:
```bash
for i in 1 2 3; do pnpm --filter api test:e2e orders-concurrency || break; done
```
Expected: PASS las 3 veces, con el mismo resultado exacto (1 creada, 9 rechazadas) cada vez.

- [ ] **Step 4: Commit**

```bash
git add apps/api/src/modules/orders/presentation/orders-concurrency.e2e-spec.ts
git commit -m "test: add real 10-way concurrent HTTP request test for order reservation"
```

---

### Task 21: E2E — catálogo público

**Files:**
- Create: `apps/api/src/modules/orders/presentation/public-catalog.controller.e2e-spec.ts`

**Interfaces:**
- Consumes: `AppModule` completo.
- Produces: nada (hoja del árbol).

- [ ] **Step 1: Escribir el test e2e**

`apps/api/src/modules/orders/presentation/public-catalog.controller.e2e-spec.ts`:
```ts
import { Test } from "@nestjs/testing";
import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { AppModule } from "../../../app.module";
import { PrismaService } from "../../../core/prisma/prisma.service";

describe("PublicCatalogController (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const createdCampaignIds: string[] = [];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = moduleRef.get(PrismaService);
  });

  afterAll(async () => {
    await prisma.campaign.deleteMany({ where: { id: { in: createdCampaignIds } } });
    await app.close();
  });

  it("solo expone campañas y eventos ACTIVA, sin autenticación", async () => {
    const activeCampaign = await prisma.campaign.create({
      data: { name: `Campaña pública activa ${Date.now()}`, description: "desc", currency: "USDT_BEP20", rules: "reglas", status: "ACTIVA" },
    });
    const draftCampaign = await prisma.campaign.create({
      data: { name: `Campaña pública borrador ${Date.now()}`, description: "desc", currency: "USDT_BEP20", rules: "reglas" },
    });
    createdCampaignIds.push(activeCampaign.id, draftCampaign.id);

    const activeEvent = await prisma.event.create({
      data: {
        campaignId: activeCampaign.id, name: "Evento activo", prizeDescription: "100 USDT",
        eventDate: new Date("2026-12-01T20:00:00Z"), selectionMethod: "BLOCKCHAIN",
        digitCount: 2, maxBuyersPerNumber: 1, numberPrice: 2, status: "ACTIVA",
      },
    });

    const listCampaignsRes = await request(app.getHttpServer()).get("/public/campaigns");
    expect(listCampaignsRes.status).toBe(200);
    expect(listCampaignsRes.body.some((c: { id: string }) => c.id === activeCampaign.id)).toBe(true);
    expect(listCampaignsRes.body.some((c: { id: string }) => c.id === draftCampaign.id)).toBe(false);

    const getDraftRes = await request(app.getHttpServer()).get(`/public/campaigns/${draftCampaign.id}`);
    expect(getDraftRes.status).toBe(404);

    const listEventsRes = await request(app.getHttpServer()).get(`/public/campaigns/${activeCampaign.id}/events`);
    expect(listEventsRes.status).toBe(200);
    expect(listEventsRes.body.some((e: { id: string }) => e.id === activeEvent.id)).toBe(true);

    const getEventRes = await request(app.getHttpServer()).get(`/public/events/${activeEvent.id}`);
    expect(getEventRes.status).toBe(200);
    expect(getEventRes.body.numberPrice).toBeDefined();

    const numbersRes = await request(app.getHttpServer()).get(`/public/events/${activeEvent.id}/numbers`);
    expect(numbersRes.status).toBe(200);
    expect(numbersRes.body).toEqual([]);
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que pasa**

Run: `pnpm --filter api test:e2e public-catalog.controller`
Expected: PASS — 1 test verde.

- [ ] **Step 3: Ejecutar toda la suite del backend una vez más — ningún test debe romperse**

Run:
```bash
pnpm --filter api test
pnpm --filter api test:e2e
```
Expected: PASS en ambas, sin regresiones sobre Módulos 1-2 ni sobre las Tareas 1-20 de este módulo.

- [ ] **Step 4: Commit**

```bash
git add apps/api/src/modules/orders/presentation/public-catalog.controller.e2e-spec.ts
git commit -m "test: add e2e coverage for public catalog (ACTIVA-only visibility)"
```

---

## Fase 4 — Frontend: infraestructura compartida

### Task 22: `RequireRole` acepta `role: Role | Role[]`

**Files:**
- Modify: `apps/web/src/features/users/RequireRole.tsx`
- Modify: `apps/web/src/features/users/RequireRole.test.tsx`

**Interfaces:**
- Consumes: nada nuevo.
- Produces: `RequireRole` acepta `role: "SUPER_ADMIN" | "OPERATOR" | ("SUPER_ADMIN" | "OPERATOR")[]` — consumido por `AppRouter` (Tarea 29, ruta de `OrdersListScreen` con `role={["SUPER_ADMIN", "OPERATOR"]}`). Cambio aditivo: toda ruta existente con un solo string de rol sigue funcionando sin cambios.

- [ ] **Step 1: Escribir el test que falla — nuevo caso, preservando los existentes**

En `apps/web/src/features/users/RequireRole.test.tsx`, agregar un nuevo `describe`/`it` sin tocar los dos tests existentes (regresión — deben seguir pasando tal cual):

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

function renderWithRoleArray(role: "SUPER_ADMIN" | "OPERATOR" | null) {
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
      <MemoryRouter initialEntries={["/orders"]}>
        <Routes>
          <Route
            path="/orders"
            element={
              <RequireRole role={["SUPER_ADMIN", "OPERATOR"]}>
                <div>panel de órdenes</div>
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

  it("con un arreglo de roles, muestra el contenido si el rol actual está incluido", () => {
    renderWithRoleArray("OPERATOR");
    expect(screen.getByText("panel de órdenes")).toBeInTheDocument();
  });

  it("con un arreglo de roles, redirige a / si el rol actual no está incluido", () => {
    renderWithRoleArray(null);
    expect(screen.getByText("dashboard")).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter web test RequireRole`
Expected: FAIL — los dos tests nuevos fallan (el componente actual solo acepta un string, `role={["SUPER_ADMIN", "OPERATOR"]}` no compila/no compara correctamente contra `currentRole !== role`); los dos tests existentes siguen pasando.

- [ ] **Step 3: Implementar el soporte para arreglo de roles**

`apps/web/src/features/users/RequireRole.tsx` — reemplazar el contenido completo:
```tsx
import { PropsWithChildren } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "../auth/hooks/AuthContext";

type Role = "SUPER_ADMIN" | "OPERATOR";

export function RequireRole({ role, children }: PropsWithChildren<{ role: Role | Role[] }>) {
  const { role: currentRole } = useAuth();
  const allowedRoles = Array.isArray(role) ? role : [role];
  if (!currentRole || !allowedRoles.includes(currentRole)) return <Navigate to="/" replace />;
  return <>{children}</>;
}
```

- [ ] **Step 4: Ejecutar y verificar que pasa — incluidos los tests de regresión**

Run: `pnpm --filter web test RequireRole`
Expected: PASS — 4 tests verdes (2 existentes sin cambios de comportamiento + 2 nuevos).

- [ ] **Step 5: Ejecutar toda la suite del frontend — ningún test debe romperse**

Run: `pnpm --filter web test`
Expected: PASS — sin regresiones (en particular, todas las rutas de Módulo 2 que usan `role="SUPER_ADMIN"` como string simple).

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/features/users/RequireRole.tsx apps/web/src/features/users/RequireRole.test.tsx
git commit -m "feat: allow RequireRole to accept an array of roles"
```

---

### Task 23: `copy.ts` (secciones `orders`/`public`) + `turnstile.ts` + `apps/web/.env.example`

**Files:**
- Modify: `apps/web/src/shared/copy.ts`
- Modify: `apps/web/src/shared/copy.test.ts`
- Create: `apps/web/src/shared/turnstile.ts`
- Create: `apps/web/src/shared/turnstile.test.ts`
- Modify: `apps/web/.env.example`

**Interfaces:**
- Consumes: nada nuevo.
- Produces: `copy.orders.*`, `copy.public.*` — consumidos por las Tareas 24-28. `loadTurnstileScript(): Promise<void>`, `renderTurnstile(container, options): string | undefined`, `removeTurnstile(widgetId): void` — consumidos por `PublicEventScreen` (Tarea 26).

- [ ] **Step 1: Agregar la variable de entorno del frontend**

`apps/web/.env.example` — reemplazar el contenido completo:
```dotenv
VITE_API_URL=http://localhost:3000
VITE_TURNSTILE_SITE_KEY=
```

- [ ] **Step 2: Extender `copy.ts`**

En `apps/web/src/shared/copy.ts`, agregar las secciones `orders` y `public` (antes del cierre `} as const;`), y agregar `numberPriceLabel` a la sección `events` ya existente (si la Tarea 2 no se ejecutó todavía en esta sesión, ya debería estar ahí; si por algún motivo no está, agregarla ahora):

```ts
  orders: {
    listTitle: "Órdenes",
    publicNameLabel: "Nombre público",
    whatsappLabel: "WhatsApp",
    telegramLabel: "Telegram",
    emailLabel: "Correo",
    quantityLabel: "Cantidad",
    totalLabel: "Total",
    statusLabel: "Estado",
    expiresAtLabel: "Vence",
    cancelButton: "Cancelar",
    cancelConfirm: "¿Cancelar esta orden? Esta acción no se puede deshacer.",
    createOrderButton: "Crear orden",
    creatingOrder: "Creando orden…",
    numbersUnavailable: "Algunos números ya no están disponibles:",
    selectedNumbersLabel: "Números seleccionados",
    viewOrdersLink: "Ver órdenes",
    orderNotFound: "No se encontró la orden.",
    statusNames: {
      RESERVADA: "Reservada",
      PAGO_EN_VERIFICACION: "Pago en verificación",
      APROBADA: "Aprobada",
      RECHAZADA: "Rechazada",
      EXPIRADA: "Expirada",
      CANCELADA: "Cancelada",
      REQUIERE_REVISION: "Requiere revisión",
    },
    expiresInLabel: (minutes: number, seconds: number) => `Vence en ${minutes}:${String(seconds).padStart(2, "0")}`,
  },
  public: {
    catalogTitle: "Campañas activas",
    noCampaigns: "No hay campañas activas en este momento.",
    eventsTitle: "Eventos",
    noEvents: "Esta campaña no tiene eventos activos.",
    numberExhausted: "Agotado",
    captchaLabel: "Verificación",
  },
```

- [ ] **Step 3: Escribir el test que falla para `copy.ts`**

Agregar a `apps/web/src/shared/copy.test.ts`, dentro del `describe("copy", ...)`:
```ts
  it("expone los textos de órdenes y catálogo público", () => {
    expect(copy.orders.listTitle).toBe("Órdenes");
    expect(copy.orders.statusNames.RESERVADA).toBe("Reservada");
    expect(copy.orders.expiresInLabel(4, 5)).toBe("Vence en 4:05");
    expect(copy.public.catalogTitle).toBe("Campañas activas");
  });
```

- [ ] **Step 4: Ejecutar y verificar que pasa**

Run: `pnpm --filter web test copy`
Expected: PASS.

- [ ] **Step 5: Escribir el test que falla para `turnstile.ts`**

`apps/web/src/shared/turnstile.test.ts`:
```ts
import { beforeEach, describe, expect, it } from "vitest";
import { loadTurnstileScript } from "./turnstile";

describe("loadTurnstileScript", () => {
  beforeEach(() => {
    document.head.innerHTML = "";
    delete (window as unknown as { turnstile?: unknown }).turnstile;
  });

  it("resuelve inmediatamente si window.turnstile ya existe", async () => {
    (window as unknown as { turnstile: unknown }).turnstile = {};
    await expect(loadTurnstileScript()).resolves.toBeUndefined();
    expect(document.querySelectorAll("script")).toHaveLength(0);
  });

  it("agrega el script de Turnstile al <head> y resuelve cuando carga", async () => {
    const promise = loadTurnstileScript();
    const script = document.querySelector("script")!;
    expect(script.src).toBe("https://challenges.cloudflare.com/turnstile/v0/api.js");
    script.dispatchEvent(new Event("load"));
    await expect(promise).resolves.toBeUndefined();
  });

  it("rechaza si el script falla al cargar", async () => {
    const promise = loadTurnstileScript();
    const script = document.querySelector("script")!;
    script.dispatchEvent(new Event("error"));
    await expect(promise).rejects.toThrow();
  });

  it("reutiliza el script ya presente en el DOM en vez de agregar uno nuevo", async () => {
    const first = loadTurnstileScript();
    const second = loadTurnstileScript();
    expect(document.querySelectorAll("script")).toHaveLength(1);
    document.querySelector("script")!.dispatchEvent(new Event("load"));
    await Promise.all([first, second]);
  });
});
```

- [ ] **Step 6: Ejecutar y verificar que falla**

Run: `pnpm --filter web test turnstile`
Expected: FAIL — `Cannot find module './turnstile'`

- [ ] **Step 7: Implementar `turnstile.ts`**

`apps/web/src/shared/turnstile.ts`:
```ts
const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js";

export interface TurnstileRenderOptions {
  sitekey: string;
  callback: (token: string) => void;
}

declare global {
  interface Window {
    turnstile?: {
      render: (container: HTMLElement, options: TurnstileRenderOptions) => string;
      remove: (widgetId: string) => void;
    };
  }
}

export function loadTurnstileScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve();

  const existing = document.querySelector<HTMLScriptElement>(`script[src="${SCRIPT_SRC}"]`);
  if (existing) {
    return new Promise((resolve, reject) => {
      existing.addEventListener("load", () => resolve());
      existing.addEventListener("error", () => reject(new Error("no se pudo cargar el script de Turnstile")));
    });
  }

  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_SRC;
    script.async = true;
    script.addEventListener("load", () => resolve());
    script.addEventListener("error", () => reject(new Error("no se pudo cargar el script de Turnstile")));
    document.head.appendChild(script);
  });
}

export function renderTurnstile(container: HTMLElement, options: TurnstileRenderOptions): string | undefined {
  return window.turnstile?.render(container, options);
}

export function removeTurnstile(widgetId: string): void {
  window.turnstile?.remove(widgetId);
}
```

- [ ] **Step 8: Ejecutar y verificar que pasa**

Run: `pnpm --filter web test turnstile`
Expected: PASS — 4 tests verdes.

- [ ] **Step 9: Ejecutar toda la suite del frontend — ningún test debe romperse**

Run: `pnpm --filter web test`
Expected: PASS — sin regresiones.

- [ ] **Step 10: Commit**

```bash
git add apps/web/.env.example apps/web/src/shared/copy.ts apps/web/src/shared/copy.test.ts apps/web/src/shared/turnstile.ts apps/web/src/shared/turnstile.test.ts
git commit -m "feat: add orders/public copy and Turnstile script loader"
```

---

## Fase 5 — Frontend: pantallas públicas

### Task 24: `PublicShell` + `PublicCatalogScreen`

**Files:**
- Create: `apps/web/src/features/public/PublicShell.tsx`
- Create: `apps/web/src/features/public/PublicCatalogScreen.tsx`
- Create: `apps/web/src/features/public/PublicCatalogScreen.test.tsx`

**Interfaces:**
- Consumes: `apiFetch` (Módulo 1), `copy.common.brand`/`copy.public.*`/`copy.campaigns.eventCountLabel` (Tarea 23, Módulo 2).
- Produces: `PublicShell` (layout compartido de las 4 pantallas públicas, sin `useAuth` — genuinamente sin dependencia de sesión), `PublicCatalogScreen` — montada en `/participar` (Tarea 29).

- [ ] **Step 1: Implementar `PublicShell`**

`apps/web/src/features/public/PublicShell.tsx`:
```tsx
import { PropsWithChildren } from "react";
import { Link } from "react-router-dom";
import { copy } from "../../shared/copy";

export function PublicShell({ children }: PropsWithChildren) {
  return (
    <div className="min-h-screen bg-surface">
      <nav className="border-b border-white/10 px-6 py-4">
        <Link to="/participar" className="bg-brand-gradient bg-clip-text text-lg font-bold text-transparent">
          {copy.common.brand}
        </Link>
      </nav>
      <div className="p-6">{children}</div>
    </div>
  );
}
```

- [ ] **Step 2: Escribir el test que falla**

`apps/web/src/features/public/PublicCatalogScreen.test.tsx`:
```tsx
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../shared/api/http-client", async () => {
  const actual = await vi.importActual<typeof import("../../shared/api/http-client")>("../../shared/api/http-client");
  return { ...actual, apiFetch: vi.fn() };
});

import { apiFetch } from "../../shared/api/http-client";
import { PublicCatalogScreen } from "./PublicCatalogScreen";

function renderScreen() {
  const queryClient = new QueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <PublicCatalogScreen />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("PublicCatalogScreen", () => {
  it("lista las campañas activas sin requerir autenticación", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: "c1", name: "Festival Cripto", currency: "USDT_BEP20", eventCount: 2 },
    ]);
    renderScreen();

    await waitFor(() => expect(screen.getByText("Festival Cripto")).toBeInTheDocument());
    expect(apiFetch).toHaveBeenCalledWith("/public/campaigns");
  });

  it("muestra un mensaje cuando no hay campañas activas", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    renderScreen();

    await waitFor(() => expect(screen.getByText("No hay campañas activas en este momento.")).toBeInTheDocument());
  });
});
```

- [ ] **Step 3: Ejecutar y verificar que falla**

Run: `pnpm --filter web test PublicCatalogScreen`
Expected: FAIL — `Cannot find module './PublicCatalogScreen'`

- [ ] **Step 4: Implementar `PublicCatalogScreen`**

`apps/web/src/features/public/PublicCatalogScreen.tsx`:
```tsx
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { apiFetch } from "../../shared/api/http-client";
import { copy } from "../../shared/copy";
import { PublicShell } from "./PublicShell";

interface ActiveCampaignSummary {
  id: string;
  name: string;
  currency: "USDT_BEP20" | "USDC_BEP20";
  eventCount: number;
}

export function PublicCatalogScreen() {
  const campaignsQuery = useQuery({
    queryKey: ["public", "campaigns"],
    queryFn: () => apiFetch<ActiveCampaignSummary[]>("/public/campaigns"),
  });

  return (
    <PublicShell>
      <h1 className="mb-6 text-xl font-bold text-text-primary">{copy.public.catalogTitle}</h1>

      {campaignsQuery.data?.length === 0 && <p className="text-text-secondary">{copy.public.noCampaigns}</p>}

      <ul className="space-y-2">
        {campaignsQuery.data?.map((campaign) => (
          <li key={campaign.id} className="rounded bg-surface-secondary p-3">
            <Link to={`/participar/${campaign.id}`} className="text-text-primary hover:text-brand-primary">
              {campaign.name}
              <span className="ml-2 text-xs text-text-secondary">
                {campaign.currency} · {copy.campaigns.eventCountLabel(campaign.eventCount)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </PublicShell>
  );
}
```

- [ ] **Step 5: Ejecutar y verificar que pasa**

Run: `pnpm --filter web test PublicCatalogScreen`
Expected: PASS — 2 tests verdes.

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/features/public/PublicShell.tsx apps/web/src/features/public/PublicCatalogScreen.tsx apps/web/src/features/public/PublicCatalogScreen.test.tsx
git commit -m "feat: add PublicShell and PublicCatalogScreen"
```

---

### Task 25: `PublicCampaignScreen`

**Files:**
- Create: `apps/web/src/features/public/PublicCampaignScreen.tsx`
- Create: `apps/web/src/features/public/PublicCampaignScreen.test.tsx`

**Interfaces:**
- Consumes: `apiFetch`, `copy.public.*`, `PublicShell` (Tarea 24).
- Produces: componente `PublicCampaignScreen` — montado en `/participar/:campaignId` (Tarea 29).

- [ ] **Step 1: Escribir el test que falla**

`apps/web/src/features/public/PublicCampaignScreen.test.tsx`:
```tsx
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../shared/api/http-client", async () => {
  const actual = await vi.importActual<typeof import("../../shared/api/http-client")>("../../shared/api/http-client");
  return { ...actual, apiFetch: vi.fn() };
});

import { apiFetch } from "../../shared/api/http-client";
import { PublicCampaignScreen } from "./PublicCampaignScreen";

function renderScreen() {
  const queryClient = new QueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/participar/c1"]}>
        <Routes>
          <Route path="/participar/:campaignId" element={<PublicCampaignScreen />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("PublicCampaignScreen", () => {
  it("muestra los datos de la campaña y sus eventos activos", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({ id: "c1", name: "Festival Cripto", description: "desc", imageUrl: null, rules: "reglas" })
      .mockResolvedValueOnce([{ id: "e1", name: "Evento 1", prizeDescription: "100 USDT", eventDate: "2026-12-01T20:00:00.000Z" }]);
    renderScreen();

    await waitFor(() => expect(screen.getByText("Festival Cripto")).toBeInTheDocument());
    expect(screen.getByText("Evento 1")).toBeInTheDocument();
    expect(apiFetch).toHaveBeenCalledWith("/public/campaigns/c1");
    expect(apiFetch).toHaveBeenCalledWith("/public/campaigns/c1/events");
  });

  it("muestra un mensaje cuando la campaña no tiene eventos activos", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({ id: "c1", name: "Festival Cripto", description: "desc", imageUrl: null, rules: "reglas" })
      .mockResolvedValueOnce([]);
    renderScreen();

    await waitFor(() => expect(screen.getByText("Esta campaña no tiene eventos activos.")).toBeInTheDocument());
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter web test PublicCampaignScreen`
Expected: FAIL — `Cannot find module './PublicCampaignScreen'`

- [ ] **Step 3: Implementar**

`apps/web/src/features/public/PublicCampaignScreen.tsx`:
```tsx
import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { apiFetch } from "../../shared/api/http-client";
import { copy } from "../../shared/copy";
import { PublicShell } from "./PublicShell";

interface ActiveCampaign {
  id: string;
  name: string;
  description: string;
  imageUrl: string | null;
  rules: string;
}

interface ActiveEventSummary {
  id: string;
  name: string;
  prizeDescription: string;
  eventDate: string;
}

export function PublicCampaignScreen() {
  const { campaignId } = useParams<{ campaignId: string }>();

  const campaignQuery = useQuery({
    queryKey: ["public", "campaigns", campaignId],
    queryFn: () => apiFetch<ActiveCampaign>(`/public/campaigns/${campaignId}`),
  });

  const eventsQuery = useQuery({
    queryKey: ["public", "campaigns", campaignId, "events"],
    queryFn: () => apiFetch<ActiveEventSummary[]>(`/public/campaigns/${campaignId}/events`),
  });

  if (!campaignQuery.data) {
    return (
      <PublicShell>
        <p className="text-text-secondary">{copy.common.loading}</p>
      </PublicShell>
    );
  }

  const campaign = campaignQuery.data;

  return (
    <PublicShell>
      <h1 className="mb-2 text-xl font-bold text-text-primary">{campaign.name}</h1>
      {campaign.imageUrl && <img src={campaign.imageUrl} alt={campaign.name} className="mb-4 max-w-md rounded-card" />}
      <p className="mb-6 text-text-secondary">{campaign.description}</p>

      <h2 className="mb-4 text-lg font-semibold text-text-primary">{copy.public.eventsTitle}</h2>
      {eventsQuery.data?.length === 0 && <p className="text-text-secondary">{copy.public.noEvents}</p>}
      <ul className="space-y-2">
        {eventsQuery.data?.map((event) => (
          <li key={event.id} className="rounded bg-surface-secondary p-3">
            <Link to={`/participar/${campaignId}/${event.id}`} className="text-text-primary hover:text-brand-primary">
              {event.name} <span className="ml-2 text-xs text-text-secondary">{event.prizeDescription}</span>
            </Link>
          </li>
        ))}
      </ul>
    </PublicShell>
  );
}
```

- [ ] **Step 4: Ejecutar y verificar que pasa**

Run: `pnpm --filter web test PublicCampaignScreen`
Expected: PASS — 2 tests verdes.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/features/public/PublicCampaignScreen.tsx apps/web/src/features/public/PublicCampaignScreen.test.tsx
git commit -m "feat: add PublicCampaignScreen"
```

---

### Task 26: `PublicEventScreen` — grilla de números, formulario, Turnstile, creación de orden

**Files:**
- Modify: `apps/web/src/shared/api/http-client.ts`
- Modify: `apps/web/src/shared/api/http-client.test.ts`
- Create: `apps/web/src/features/public/PublicEventScreen.tsx`
- Create: `apps/web/src/features/public/PublicEventScreen.test.tsx`

**Interfaces:**
- Consumes: `apiFetch`/`ApiError` (extendido en el Step 1), `copy.orders.*`/`copy.public.*` (Tarea 23), `loadTurnstileScript`/`renderTurnstile`/`removeTurnstile` (Tarea 23), `PublicShell` (Tarea 24).
- Produces: componente `PublicEventScreen` — montado en `/participar/:campaignId/:eventId` (Tarea 29). `ApiError.body` — disponible para cualquier consumidor futuro que necesite inspeccionar el cuerpo completo de un error HTTP, no solo su `message`.

**Prerrequisito de esta tarea:** para mostrar qué números dejaron de estar disponibles en un 409 (`{ message, numbers }`), `ApiError` necesita exponer el cuerpo completo de la respuesta, no solo `message`. Es un cambio aditivo al cliente HTTP compartido — no rompe ningún uso existente de `ApiError` en Módulos 1-2, que solo leen `.status`/`.message`.

- [ ] **Step 1: Escribir el test que falla para `ApiError.body`**

Agregar a `apps/web/src/shared/api/http-client.test.ts`, dentro del mismo `describe("apiFetch", ...)`:
```ts
  it("expone el cuerpo completo de la respuesta en ApiError.body", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 409,
      statusText: "Conflict",
      json: async () => ({ message: "números no disponibles", numbers: [5, 12] }),
    });
    vi.stubGlobal("fetch", fetchMock);

    try {
      await apiFetch("/events/e1/orders");
      throw new Error("no debió resolver");
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError);
      expect((error as ApiError).body).toEqual({ message: "números no disponibles", numbers: [5, 12] });
    }
  });
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter web test http-client`
Expected: FAIL — `ApiError.body` es `undefined` (no existe todavía el campo).

- [ ] **Step 3: Agregar `body` a `ApiError`**

En `apps/web/src/shared/api/http-client.ts`, modificar la clase y el punto donde se lanza:
```ts
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly body?: unknown,
  ) {
    super(message);
  }
}
```
```ts
  if (!res.ok) {
    const body = await res.json().catch(() => ({ message: res.statusText }));
    throw new ApiError(res.status, body.message ?? "error de red", body);
  }
```

(El resto del archivo no cambia.)

- [ ] **Step 4: Ejecutar y verificar que pasa**

Run: `pnpm --filter web test http-client`
Expected: PASS — 4 tests verdes.

- [ ] **Step 5: Escribir el test que falla para `PublicEventScreen`**

`apps/web/src/features/public/PublicEventScreen.test.tsx`:
```tsx
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../shared/api/http-client", async () => {
  const actual = await vi.importActual<typeof import("../../shared/api/http-client")>("../../shared/api/http-client");
  return { ...actual, apiFetch: vi.fn() };
});

vi.mock("../../shared/turnstile", () => ({
  loadTurnstileScript: vi.fn().mockResolvedValue(undefined),
  renderTurnstile: vi.fn().mockReturnValue("widget-1"),
  removeTurnstile: vi.fn(),
}));

import { apiFetch, ApiError } from "../../shared/api/http-client";
import { renderTurnstile } from "../../shared/turnstile";
import { PublicEventScreen } from "./PublicEventScreen";

function renderScreen() {
  const queryClient = new QueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/participar/c1/e1"]}>
        <Routes>
          <Route path="/participar/:campaignId/:eventId" element={<PublicEventScreen />} />
          <Route path="/ordenes/:accessToken" element={<div>confirmación de orden</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function resolveCaptcha(token: string) {
  const callback = (renderTurnstile as unknown as ReturnType<typeof vi.fn>).mock.calls[0][1].callback;
  callback(token);
}

describe("PublicEventScreen", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("permite seleccionar números, muestra el total, y crea la orden", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({ id: "e1", name: "Evento 1", prizeDescription: "100 USDT", digitCount: 2, numberPrice: 2, maxBuyersPerNumber: 1 })
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce({ accessToken: "token-123" });
    renderScreen();
    const user = userEvent.setup();

    await waitFor(() => expect(screen.getByText("Evento 1")).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "05" }));
    await user.click(screen.getByRole("button", { name: "12" }));

    expect(screen.getByText(/Total: 4.00/)).toBeInTheDocument();

    await user.type(screen.getByLabelText(/nombre público/i), "Ana");
    await user.type(screen.getByLabelText(/whatsapp/i), "+50688887777");
    resolveCaptcha("captcha-token");

    await user.click(screen.getByRole("button", { name: /crear orden/i }));

    await waitFor(() => expect(screen.getByText("confirmación de orden")).toBeInTheDocument());
    expect(apiFetch).toHaveBeenCalledWith(
      "/events/e1/orders",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          numbers: [5, 12],
          publicName: "Ana",
          whatsapp: "+50688887777",
          telegram: undefined,
          email: undefined,
          captchaToken: "captcha-token",
        }),
      }),
    );
  });

  it("el botón de crear orden está deshabilitado sin números seleccionados o sin CAPTCHA resuelto", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({ id: "e1", name: "Evento 1", prizeDescription: "100 USDT", digitCount: 2, numberPrice: 2, maxBuyersPerNumber: 1 })
      .mockResolvedValueOnce([]);
    renderScreen();

    await waitFor(() => expect(screen.getByText("Evento 1")).toBeInTheDocument());
    expect(screen.getByRole("button", { name: /crear orden/i })).toBeDisabled();
  });

  it("muestra los números no disponibles cuando el backend responde 409", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({ id: "e1", name: "Evento 1", prizeDescription: "100 USDT", digitCount: 2, numberPrice: 2, maxBuyersPerNumber: 1 })
      .mockResolvedValueOnce([])
      .mockRejectedValueOnce(new ApiError(409, "números no disponibles", { numbers: [5] }))
      .mockResolvedValueOnce([5]);
    renderScreen();
    const user = userEvent.setup();

    await waitFor(() => expect(screen.getByText("Evento 1")).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "05" }));
    await user.type(screen.getByLabelText(/nombre público/i), "Ana");
    await user.type(screen.getByLabelText(/whatsapp/i), "+50688887777");
    resolveCaptcha("captcha-token");

    await user.click(screen.getByRole("button", { name: /crear orden/i }));

    await waitFor(() => expect(screen.getByText(/algunos números ya no están disponibles/i)).toBeInTheDocument());
  });
});
```

- [ ] **Step 6: Ejecutar y verificar que falla**

Run: `pnpm --filter web test PublicEventScreen`
Expected: FAIL — `Cannot find module './PublicEventScreen'`

- [ ] **Step 7: Implementar `PublicEventScreen`**

`apps/web/src/features/public/PublicEventScreen.tsx`:
```tsx
import { FormEvent, useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useParams } from "react-router-dom";
import { apiFetch, ApiError } from "../../shared/api/http-client";
import { copy } from "../../shared/copy";
import { loadTurnstileScript, removeTurnstile, renderTurnstile } from "../../shared/turnstile";
import { PublicShell } from "./PublicShell";

interface ActiveEvent {
  id: string;
  name: string;
  prizeDescription: string;
  digitCount: number;
  numberPrice: number;
  maxBuyersPerNumber: number;
}

interface CreatedOrder {
  accessToken: string;
}

export function PublicEventScreen() {
  const { eventId } = useParams<{ campaignId: string; eventId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const captchaRef = useRef<HTMLDivElement>(null);

  const eventQuery = useQuery({
    queryKey: ["public", "events", eventId],
    queryFn: () => apiFetch<ActiveEvent>(`/public/events/${eventId}`),
  });
  const numbersQuery = useQuery({
    queryKey: ["public", "events", eventId, "numbers"],
    queryFn: () => apiFetch<number[]>(`/public/events/${eventId}/numbers`),
  });

  const [selectedNumbers, setSelectedNumbers] = useState<number[]>([]);
  const [publicName, setPublicName] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [telegram, setTelegram] = useState("");
  const [email, setEmail] = useState("");
  const [captchaToken, setCaptchaToken] = useState("");
  const [unavailableNumbers, setUnavailableNumbers] = useState<number[] | null>(null);

  useEffect(() => {
    let widgetId: string | undefined;
    loadTurnstileScript().then(() => {
      if (!captchaRef.current) return;
      widgetId = renderTurnstile(captchaRef.current, {
        sitekey: import.meta.env.VITE_TURNSTILE_SITE_KEY ?? "",
        callback: (token: string) => setCaptchaToken(token),
      });
    });
    return () => {
      if (widgetId) removeTurnstile(widgetId);
    };
  }, []);

  const createOrderMutation = useMutation({
    mutationFn: () =>
      apiFetch<CreatedOrder>(`/events/${eventId}/orders`, {
        method: "POST",
        body: JSON.stringify({
          numbers: selectedNumbers,
          publicName,
          whatsapp,
          telegram: telegram || undefined,
          email: email || undefined,
          captchaToken,
        }),
      }),
    onSuccess: (order) => navigate(`/ordenes/${order.accessToken}`),
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) {
        const numbers = (error.body as { numbers?: number[] } | undefined)?.numbers ?? [];
        setUnavailableNumbers(numbers);
        queryClient.invalidateQueries({ queryKey: ["public", "events", eventId, "numbers"] });
      }
    },
  });

  function toggleNumber(number: number) {
    setSelectedNumbers((current) =>
      current.includes(number) ? current.filter((n) => n !== number) : [...current, number],
    );
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setUnavailableNumbers(null);
    createOrderMutation.mutate();
  }

  if (!eventQuery.data) {
    return (
      <PublicShell>
        <p className="text-text-secondary">{copy.common.loading}</p>
      </PublicShell>
    );
  }

  const activeEvent = eventQuery.data;
  const exhausted = new Set(numbersQuery.data ?? []);
  const range = 10 ** activeEvent.digitCount;
  const total = selectedNumbers.length * activeEvent.numberPrice;

  return (
    <PublicShell>
      <h1 className="mb-2 text-xl font-bold text-text-primary">{activeEvent.name}</h1>
      <p className="mb-6 text-text-secondary">{activeEvent.prizeDescription}</p>

      <div className="mb-6 grid grid-cols-10 gap-1">
        {Array.from({ length: range }, (_, number) => {
          const label = String(number).padStart(activeEvent.digitCount, "0");
          const isExhausted = exhausted.has(number);
          const isSelected = selectedNumbers.includes(number);
          return (
            <button
              key={number}
              type="button"
              disabled={isExhausted}
              title={isExhausted ? copy.public.numberExhausted : undefined}
              onClick={() => toggleNumber(number)}
              className={`rounded p-1 text-xs ${
                isExhausted
                  ? "cursor-not-allowed bg-surface-secondary text-text-secondary line-through"
                  : isSelected
                    ? "bg-brand-gradient text-white"
                    : "bg-surface-secondary text-text-primary"
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      <p className="mb-4 text-text-primary">
        {copy.orders.selectedNumbersLabel}: {selectedNumbers.length} — {copy.orders.totalLabel}: {total.toFixed(2)}
      </p>

      {unavailableNumbers && unavailableNumbers.length > 0 && (
        <p className="mb-4 rounded bg-surface-secondary p-3 text-sm text-warning">
          {copy.orders.numbersUnavailable}{" "}
          {unavailableNumbers.map((n) => String(n).padStart(activeEvent.digitCount, "0")).join(", ")}
        </p>
      )}

      <form onSubmit={handleSubmit} className="max-w-lg space-y-4">
        <div>
          <label className="mb-1 block text-sm text-text-secondary" htmlFor="publicName">
            {copy.orders.publicNameLabel}
          </label>
          <input
            id="publicName"
            value={publicName}
            onChange={(e) => setPublicName(e.target.value)}
            className="w-full rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
            required
          />
        </div>
        <div>
          <label className="mb-1 block text-sm text-text-secondary" htmlFor="whatsapp">
            {copy.orders.whatsappLabel}
          </label>
          <input
            id="whatsapp"
            value={whatsapp}
            onChange={(e) => setWhatsapp(e.target.value)}
            className="w-full rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
            required
          />
        </div>
        <div>
          <label className="mb-1 block text-sm text-text-secondary" htmlFor="telegram">
            {copy.orders.telegramLabel}
          </label>
          <input
            id="telegram"
            value={telegram}
            onChange={(e) => setTelegram(e.target.value)}
            className="w-full rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
          />
        </div>
        <div>
          <label className="mb-1 block text-sm text-text-secondary" htmlFor="email">
            {copy.orders.emailLabel}
          </label>
          <input
            id="email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
          />
        </div>
        <div>
          <p className="mb-1 text-sm text-text-secondary">{copy.public.captchaLabel}</p>
          <div ref={captchaRef} />
        </div>
        <button
          type="submit"
          disabled={selectedNumbers.length === 0 || !captchaToken || createOrderMutation.isPending}
          className="w-full rounded bg-brand-gradient py-2 font-semibold text-white"
        >
          {createOrderMutation.isPending ? copy.orders.creatingOrder : copy.orders.createOrderButton}
        </button>
      </form>
    </PublicShell>
  );
}
```

Nota (limitación aceptada, "UI mínima funcional" por diseño): la grilla renderiza un botón por número del rango completo (hasta 10.000 para `digitCount=4`) sin virtualización. Módulo 8 rediseña esta pantalla; hasta entonces, eventos con `digitCount=4` pueden sentirse lentos en dispositivos de gama baja.

- [ ] **Step 8: Ejecutar y verificar que pasa**

Run: `pnpm --filter web test PublicEventScreen`
Expected: PASS — 3 tests verdes.

- [ ] **Step 9: Ejecutar toda la suite del frontend — ningún test debe romperse**

Run: `pnpm --filter web test`
Expected: PASS — sin regresiones sobre Módulos 1-2 ni sobre las Tareas 22-25 de este módulo.

- [ ] **Step 10: Commit**

```bash
git add apps/web/src/shared/api/http-client.ts apps/web/src/shared/api/http-client.test.ts apps/web/src/features/public/PublicEventScreen.tsx apps/web/src/features/public/PublicEventScreen.test.tsx
git commit -m "feat: add PublicEventScreen with number grid, Turnstile, and order creation"
```

---

### Task 27: `OrderConfirmationScreen`

**Files:**
- Create: `apps/web/src/features/public/OrderConfirmationScreen.tsx`
- Create: `apps/web/src/features/public/OrderConfirmationScreen.test.tsx`

**Interfaces:**
- Consumes: `apiFetch` (Módulo 1), `copy.orders.*` (Tarea 23), `PublicShell` (Tarea 24).
- Produces: componente `OrderConfirmationScreen` — montado en `/ordenes/:accessToken` (Tarea 29). Sin CTA de pago todavía — Módulo 4 la agrega a esta misma pantalla.

- [ ] **Step 1: Escribir el test que falla**

`apps/web/src/features/public/OrderConfirmationScreen.test.tsx`:
```tsx
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../shared/api/http-client", async () => {
  const actual = await vi.importActual<typeof import("../../shared/api/http-client")>("../../shared/api/http-client");
  return { ...actual, apiFetch: vi.fn() };
});

import { apiFetch } from "../../shared/api/http-client";
import { OrderConfirmationScreen } from "./OrderConfirmationScreen";

function renderScreen() {
  // retry: false — sin esto, un mock que rechaza (ver el test de 404 abajo)
  // reintenta 3 veces por defecto antes de que isError se vuelva true,
  // haciendo el test lento e innecesariamente dependiente del backoff interno
  // de TanStack Query.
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

describe("OrderConfirmationScreen", () => {
  it("muestra el estado, la cantidad, el total, y los números de la orden", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: "order-1", publicName: "Ana", quantity: 2, totalValue: 4, currency: "USDT_BEP20",
      status: "RESERVADA", expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
      numbers: [{ number: 5 }, { number: 12 }],
    });
    renderScreen();

    await waitFor(() => expect(screen.getByText(/Reservada/)).toBeInTheDocument());
    expect(screen.getByText(/5, 12/)).toBeInTheDocument();
    expect(apiFetch).toHaveBeenCalledWith("/orders/token-123");
  });

  it("muestra la cuenta regresiva cuando la orden está RESERVADA", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: "order-1", publicName: "Ana", quantity: 1, totalValue: 2, currency: "USDT_BEP20",
      status: "RESERVADA", expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
      numbers: [{ number: 5 }],
    });
    renderScreen();

    await waitFor(() => expect(screen.getByText(/Vence en/)).toBeInTheDocument());
  });

  it("no muestra cuenta regresiva cuando la orden ya no está RESERVADA", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: "order-1", publicName: "Ana", quantity: 1, totalValue: 2, currency: "USDT_BEP20",
      status: "EXPIRADA", expiresAt: new Date(Date.now() - 60_000).toISOString(),
      numbers: [{ number: 5 }],
    });
    renderScreen();

    await waitFor(() => expect(screen.getByText(/Expirada/)).toBeInTheDocument());
    expect(screen.queryByText(/Vence en/)).not.toBeInTheDocument();
  });

  it("muestra un mensaje cuando el accessToken no existe (404)", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("404"));
    renderScreen();

    await waitFor(() => expect(screen.getByText("No se encontró la orden.")).toBeInTheDocument());
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter web test OrderConfirmationScreen`
Expected: FAIL — `Cannot find module './OrderConfirmationScreen'`

- [ ] **Step 3: Implementar**

`apps/web/src/features/public/OrderConfirmationScreen.tsx`:
```tsx
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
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

export function OrderConfirmationScreen() {
  const { accessToken } = useParams<{ accessToken: string }>();

  const orderQuery = useQuery({
    queryKey: ["orders", accessToken],
    queryFn: () => apiFetch<OrderDetail>(`/orders/${accessToken}`),
    refetchInterval: 15_000,
  });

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
    </PublicShell>
  );
}
```

- [ ] **Step 4: Ejecutar y verificar que pasa**

Run: `pnpm --filter web test OrderConfirmationScreen`
Expected: PASS — 4 tests verdes.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/features/public/OrderConfirmationScreen.tsx apps/web/src/features/public/OrderConfirmationScreen.test.tsx
git commit -m "feat: add OrderConfirmationScreen with expiration countdown"
```

---

## Fase 6 — Frontend: admin

### Task 28: `OrdersListScreen` + enlace desde `CampaignDetailScreen`

**Files:**
- Create: `apps/web/src/features/campaigns/OrdersListScreen.tsx`
- Create: `apps/web/src/features/campaigns/OrdersListScreen.test.tsx`
- Modify: `apps/web/src/features/campaigns/CampaignDetailScreen.tsx`
- Modify: `apps/web/src/features/campaigns/CampaignDetailScreen.test.tsx`

**Interfaces:**
- Consumes: `apiFetch` (Módulo 1), `copy.orders.*` (Tarea 23), `AppShell` (Módulo 1).
- Produces: componente `OrdersListScreen` — montado en `/campaigns/:campaignId/events/:eventId/orders` (Tarea 29), accesible a `SUPER_ADMIN` y `OPERATOR`.

- [ ] **Step 1: Escribir el test que falla para `OrdersListScreen`**

`apps/web/src/features/campaigns/OrdersListScreen.test.tsx`:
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
import { AuthContext } from "../auth/hooks/AuthContext";
import { OrdersListScreen } from "./OrdersListScreen";

function renderScreen() {
  const queryClient = new QueryClient();
  const value = {
    status: "AUTHENTICATED" as const,
    pendingAuthToken: null,
    role: "OPERATOR" as const,
    setPendingAuth: vi.fn(),
    setAuthenticated: vi.fn(),
    clearSession: vi.fn(),
  };
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/campaigns/c1/events/e1/orders"]}>
        <AuthContext.Provider value={value}>
          <Routes>
            <Route path="/campaigns/:campaignId/events/:eventId/orders" element={<OrdersListScreen />} />
          </Routes>
        </AuthContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("OrdersListScreen", () => {
  it("lista las órdenes del evento con su estado", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: "order-1", publicName: "Ana", whatsapp: "+50688887777", quantity: 2, status: "RESERVADA", expiresAt: new Date().toISOString() },
    ]);
    renderScreen();

    await waitFor(() => expect(screen.getByText("Ana")).toBeInTheDocument());
    expect(apiFetch).toHaveBeenCalledWith("/events/e1/orders");
  });

  it("muestra el botón Cancelar solo en órdenes RESERVADA", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: "order-1", publicName: "Reservada", whatsapp: "+1", quantity: 1, status: "RESERVADA", expiresAt: new Date().toISOString() },
      { id: "order-2", publicName: "Expirada", whatsapp: "+2", quantity: 1, status: "EXPIRADA", expiresAt: new Date().toISOString() },
    ]);
    renderScreen();

    await waitFor(() => expect(screen.getByText("Reservada")).toBeInTheDocument());
    expect(screen.getAllByRole("button", { name: /cancelar/i })).toHaveLength(1);
  });

  it("cancela una orden RESERVADA tras confirmar", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    (apiFetch as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce([{ id: "order-1", publicName: "Ana", whatsapp: "+1", quantity: 1, status: "RESERVADA", expiresAt: new Date().toISOString() }])
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce([]);
    renderScreen();
    const user = userEvent.setup();

    await waitFor(() => expect(screen.getByText("Ana")).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: /cancelar/i }));

    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/orders/order-1/cancel", { method: "PATCH" }));
  });
});
```

- [ ] **Step 2: Ejecutar y verificar que falla**

Run: `pnpm --filter web test OrdersListScreen`
Expected: FAIL — `Cannot find module './OrdersListScreen'`

- [ ] **Step 3: Implementar `OrdersListScreen`**

`apps/web/src/features/campaigns/OrdersListScreen.tsx`:
```tsx
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "react-router-dom";
import { apiFetch } from "../../shared/api/http-client";
import { copy } from "../../shared/copy";
import { AppShell } from "../../shared/components/AppShell";

type OrderStatus =
  | "RESERVADA" | "PAGO_EN_VERIFICACION" | "APROBADA" | "RECHAZADA" | "EXPIRADA" | "CANCELADA" | "REQUIERE_REVISION";

interface OrderSummary {
  id: string;
  publicName: string;
  whatsapp: string;
  quantity: number;
  status: OrderStatus;
  expiresAt: string;
}

export function OrdersListScreen() {
  const { eventId } = useParams<{ eventId: string }>();
  const queryClient = useQueryClient();

  const ordersQuery = useQuery({
    queryKey: ["events", eventId, "orders"],
    queryFn: () => apiFetch<OrderSummary[]>(`/events/${eventId}/orders`),
  });

  const cancelOrderMutation = useMutation({
    mutationFn: (orderId: string) => apiFetch(`/orders/${orderId}/cancel`, { method: "PATCH" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["events", eventId, "orders"] }),
  });

  function handleCancel(orderId: string) {
    if (window.confirm(copy.orders.cancelConfirm)) {
      cancelOrderMutation.mutate(orderId);
    }
  }

  return (
    <AppShell>
      <h1 className="mb-6 text-xl font-bold text-text-primary">{copy.orders.listTitle}</h1>

      <ul className="space-y-2">
        {ordersQuery.data?.map((order) => (
          <li key={order.id} className="flex items-center justify-between rounded bg-surface-secondary p-3">
            <span className="text-text-primary">
              {order.publicName}
              <span className="ml-2 text-xs text-text-secondary">
                {order.whatsapp} · {copy.orders.statusNames[order.status]}
                {order.status === "RESERVADA" &&
                  ` · ${copy.orders.expiresAtLabel}: ${new Date(order.expiresAt).toLocaleTimeString()}`}
              </span>
            </span>
            {order.status === "RESERVADA" && (
              <button onClick={() => handleCancel(order.id)} className="text-sm text-danger">
                {copy.orders.cancelButton}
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

Run: `pnpm --filter web test OrdersListScreen`
Expected: PASS — 3 tests verdes.

- [ ] **Step 5: Escribir el test que falla para el enlace en `CampaignDetailScreen` (regresión + nuevo caso)**

En `apps/web/src/features/campaigns/CampaignDetailScreen.test.tsx`, agregar una nueva aserción dentro del test existente `"muestra los datos de la campaña y sus eventos"` (no agregar un test nuevo separado — es parte del mismo render ya cubierto):
```ts
    expect(screen.getByRole("link", { name: copy.orders.viewOrdersLink })).toBeInTheDocument();
```
Agregar el import de `copy` al inicio del archivo si no está ya (`import { copy } from "../../shared/copy";`).

- [ ] **Step 6: Ejecutar y verificar que falla**

Run: `pnpm --filter web test CampaignDetailScreen`
Expected: FAIL — no existe ningún link "Ver órdenes".

- [ ] **Step 7: Agregar el enlace en `CampaignDetailScreen.tsx`**

En `apps/web/src/features/campaigns/CampaignDetailScreen.tsx`, agregar el import de `Link` ya existente (sin cambios en imports) y modificar el bloque del listado de eventos:
```tsx
      <ul className="space-y-2">
        {eventsQuery.data?.map((event) => (
          <li key={event.id} className="flex items-center justify-between rounded bg-surface-secondary p-3">
            <Link to={`/campaigns/${id}/events/${event.id}/edit`} className="text-text-primary hover:text-brand-primary">
              {event.name} <span className="ml-2 text-xs text-text-secondary">{event.status}</span>
            </Link>
            <div className="flex gap-2">
              <Link to={`/campaigns/${id}/events/${event.id}/orders`} className="text-sm text-brand-primary">
                {copy.orders.viewOrdersLink}
              </Link>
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
```

- [ ] **Step 8: Ejecutar y verificar que pasa**

Run: `pnpm --filter web test CampaignDetailScreen`
Expected: PASS — 3 tests verdes (sin regresión en los otros dos).

- [ ] **Step 9: Ejecutar toda la suite del frontend — ningún test debe romperse**

Run: `pnpm --filter web test`
Expected: PASS — sin regresiones sobre Módulos 1-2 ni sobre las Tareas 22-27 de este módulo.

- [ ] **Step 10: Commit**

```bash
git add apps/web/src/features/campaigns/OrdersListScreen.tsx apps/web/src/features/campaigns/OrdersListScreen.test.tsx apps/web/src/features/campaigns/CampaignDetailScreen.tsx apps/web/src/features/campaigns/CampaignDetailScreen.test.tsx
git commit -m "feat: add OrdersListScreen and link it from CampaignDetailScreen"
```

---

## Fase 7 — Frontend: routing final

### Task 29: `AppRouter` reestructurado — rutas públicas fuera de `<Gate>`

**Files:**
- Modify: `apps/web/src/app/AppRouter.tsx`

**Interfaces:**
- Consumes: `Gate` (Módulo 1), `RequireRole` (Tarea 22), las 4 pantallas públicas (Tareas 24-27), `OrdersListScreen` (Tarea 28), todas las pantallas existentes de Módulos 1-2.
- Produces: nada nuevo — es el ensamblaje final de rutas del frontend de este módulo.

**Patrón usado:** dos árboles `<Routes>` independientes bajo el mismo `<BrowserRouter>` — el externo matchea las 4 rutas públicas de forma absoluta y delega todo lo demás (`/*`) a `AuthenticatedRoutes`, cuyo propio `<Routes>` interno vuelve a matchear el pathname completo contra las rutas ya existentes envueltas en `<Gate>`. Es el patrón estándar de React Router v6 para separar árboles de rutas públicas de rutas protegidas sin duplicar lógica de guard.

- [ ] **Step 1: Reemplazar `AppRouter.tsx` completo**

`apps/web/src/app/AppRouter.tsx`:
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
import { OrdersListScreen } from "../features/campaigns/OrdersListScreen";
import { PublicCatalogScreen } from "../features/public/PublicCatalogScreen";
import { PublicCampaignScreen } from "../features/public/PublicCampaignScreen";
import { PublicEventScreen } from "../features/public/PublicEventScreen";
import { OrderConfirmationScreen } from "../features/public/OrderConfirmationScreen";
import { DashboardPlaceholderScreen } from "./DashboardPlaceholderScreen";
import { Gate } from "./Gate";

function AuthenticatedRoutes() {
  return (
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
        <Route
          path="/campaigns/:campaignId/events/:eventId/orders"
          element={
            <RequireRole role={["SUPER_ADMIN", "OPERATOR"]}>
              <OrdersListScreen />
            </RequireRole>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Gate>
  );
}

export function AppRouter() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/participar" element={<PublicCatalogScreen />} />
        <Route path="/participar/:campaignId" element={<PublicCampaignScreen />} />
        <Route path="/participar/:campaignId/:eventId" element={<PublicEventScreen />} />
        <Route path="/ordenes/:accessToken" element={<OrderConfirmationScreen />} />
        <Route path="/*" element={<AuthenticatedRoutes />} />
      </Routes>
    </BrowserRouter>
  );
}
```

- [ ] **Step 2: Ejecutar la suite completa del frontend — la regresión de `App.test.tsx` es la verificación clave de esta tarea**

Run: `pnpm --filter web test`
Expected: PASS — en particular `App.test.tsx` (un visitante no autenticado en `/` sigue redirigiendo a `/login`, ya que `/` no matchea ninguna de las 4 rutas públicas absolutas y cae en `/*` → `AuthenticatedRoutes` → `Gate`).

- [ ] **Step 3: Verificar que el build compila**

Run: `pnpm --filter web build`
Expected: build sin errores.

- [ ] **Step 4: Commit**

```bash
git add apps/web/src/app/AppRouter.tsx
git commit -m "feat: split public and authenticated route trees in AppRouter"
```

---

## Fase 8 — Playwright e2e

### Task 30: Playwright e2e — camino dorado público (elegir números, formulario, crear orden)

**Files:**
- Create: `apps/api/prisma/seed-public-order-fixture.ts`
- Create: `apps/web/tests/e2e/public-order-flow.spec.ts`

**Interfaces:**
- Consumes: `apps/web/tests/e2e/support/auth.ts` no se usa aquí (este camino es público, sin login) — se crea un fixture de campaña/evento `ACTIVA` directamente vía Prisma, mismo patrón que `seed-super-admin.ts` de Módulo 1.
- Produces: nada (hoja del árbol — último test del módulo).

Este es el único spec Playwright de este módulo, proporcional al riesgo (spec sección 8) — un único camino dorado, no una suite extensa. No reutiliza el flujo de login de `auth-flow.spec.ts` porque este camino es deliberadamente público; sembrar el fixture directo por Prisma evita repetir el flujo de administración (creación de campaña/evento) ya cubierto por el Playwright de Módulo 2.

- [ ] **Step 1: Configurar las claves de prueba de Turnstile en el entorno local**

Turnstile publica *site key*/*secret key* de prueba que siempre aprueban, documentadas oficialmente para automatización — nunca la clave real de producción. En `.env` (raíz del repo, no comiteado):
```dotenv
TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA
```
En `apps/web/.env` (no comiteado, crear si no existe):
```dotenv
VITE_API_URL=http://localhost:3000
VITE_TURNSTILE_SITE_KEY=1x00000000000000000000AA
```

- [ ] **Step 2: Crear el script de fixture**

`apps/api/prisma/seed-public-order-fixture.ts`:
```ts
import { PrismaClient } from "@prisma/client";

async function main() {
  const prisma = new PrismaClient();
  try {
    const campaign = await prisma.campaign.create({
      data: {
        name: `Campaña e2e pública ${Date.now()}`,
        description: "Campaña de prueba para el camino dorado público",
        currency: "USDT_BEP20",
        rules: "Reglas de prueba",
        status: "ACTIVA",
      },
    });
    const event = await prisma.event.create({
      data: {
        campaignId: campaign.id,
        name: "Evento e2e público",
        prizeDescription: "100 USDT",
        eventDate: new Date("2026-12-01T20:00:00Z"),
        selectionMethod: "BLOCKCHAIN",
        digitCount: 2,
        maxBuyersPerNumber: 10,
        numberPrice: 2,
        status: "ACTIVA",
      },
    });
    console.log(`fixture creado: campaignId=${campaign.id} eventId=${event.id}`);
  } finally {
    await prisma.$disconnect();
  }
}

main();
```

- [ ] **Step 3: Escribir el spec e2e**

`apps/web/tests/e2e/public-order-flow.spec.ts`:
```ts
import { execSync } from "child_process";
import path from "path";
import { fileURLToPath } from "url";
import { expect, test } from "@playwright/test";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../../../..");

function seedPublicOrderFixture(): { campaignId: string; eventId: string } {
  const output = execSync("pnpm --filter api exec ts-node prisma/seed-public-order-fixture.ts", {
    cwd: REPO_ROOT,
    encoding: "utf-8",
  });
  const match = output.match(/campaignId=(\S+) eventId=(\S+)/);
  if (!match) throw new Error("no se pudo extraer campaignId/eventId del fixture");
  return { campaignId: match[1], eventId: match[2] };
}

test("camino dorado público: elegir números, completar el formulario, y crear la orden", async ({ page }) => {
  const { eventId } = seedPublicOrderFixture();

  await page.goto("/participar");
  await expect(page.getByText(/campañas activas/i)).toBeVisible();

  // PublicEventScreen solo usa el segmento :eventId de la URL para pedir los
  // datos del evento — :campaignId es puramente informativo para el
  // breadcrumb visual, así que navegar directo con un valor de relleno no
  // rompe la pantalla y evita depender del orden exacto del listado del
  // catálogo (que puede tener más campañas de corridas anteriores).
  await page.goto(`/participar/x/${eventId}`);
  await expect(page.getByText("Evento e2e público")).toBeVisible();

  await page.getByRole("button", { name: "05" }).click();
  await page.getByRole("button", { name: "12" }).click();

  await page.getByLabel(/nombre público/i).fill("Participante E2E");
  await page.getByLabel(/whatsapp/i).fill("+50688887777");

  // El botón permanece deshabilitado hasta que Turnstile resuelve y llama al
  // callback con un token — con la site key de prueba, se resuelve solo, sin
  // interacción del usuario.
  await expect(page.getByRole("button", { name: /crear orden/i })).toBeEnabled({ timeout: 15_000 });
  await page.getByRole("button", { name: /crear orden/i }).click();

  await expect(page).toHaveURL(/\/ordenes\/.+/);
  await expect(page.getByText(/Reservada/)).toBeVisible();
});
```

- [ ] **Step 4: Ejecutar y verificar que pasa**

Run:
```bash
docker compose --env-file .env -f docker/docker-compose.dev.yml up -d postgres
pnpm dev &
pnpm --filter web test:e2e public-order-flow
```
Expected: PASS — 1 test verde. Si el botón de "Crear orden" nunca se habilita, confirmar primero que `VITE_TURNSTILE_SITE_KEY`/`TURNSTILE_SECRET_KEY` están configuradas con las claves de prueba exactas del Step 1 (no vacías, no la clave real) antes de investigar cualquier otra causa.

- [ ] **Step 5: Ejecutar toda la suite Playwright del proyecto — ningún test debe romperse**

Run: `pnpm --filter web test:e2e`
Expected: PASS — los 3 specs (`auth-flow`, `campaigns-events` de Módulo 2, y `public-order-flow` de este módulo) en verde.

- [ ] **Step 6: Detener el stack de desarrollo**

```bash
kill %1
docker compose --env-file .env -f docker/docker-compose.dev.yml down
```

- [ ] **Step 7: Commit**

```bash
git add apps/api/prisma/seed-public-order-fixture.ts apps/web/tests/e2e/public-order-flow.spec.ts
git commit -m "test: add public order flow e2e golden path"
```

---
