# Módulo 3: Participación pública y órdenes — Diseño

- **Fecha:** 2026-07-28
- **Estado:** Aprobado — listo para `writing-plans`
- **Módulo:** 3 de 10 (ver CLAUDE.md, sección 7 — orden de construcción)
- **Depende de:** Módulo 1 (auth, `AuditLog`, `ThrottlerModule`, identidad visual), Módulo 2 (modelo `Campaign`/`Event`, `digitCount`, `maxBuyersPerNumber`)
- **Módulos futuros que dependen de este:** 4 (pagos referencia `Order`/`OrderStatus`), 5 (motor de sorteo lee las órdenes ganadoras), 6 (entrega de premios), 7 (PDF/auditoría pública incluye órdenes), 8 (landing page final reemplaza la UI pública mínima de este módulo)

## 1. Objetivo del módulo

Flujo completo de participación pública sin registro: un visitante ve las campañas/eventos activos, elige números, y crea una **orden** que reserva esos números por 15 minutos. Incluye:

- Catálogo público de campañas/eventos `ACTIVA` (UI mínima funcional, no la landing page final).
- Creación de órdenes con reserva de números, respetando `maxBuyersPerNumber` (repetición de números) definido por evento en Módulo 2.
- Expiración automática de reservas no pagadas a los 15 minutos.
- Protección anti-bot: CAPTCHA (Cloudflare Turnstile) + rate limiting por IP.
- Cancelación admin de órdenes reservadas (Super Admin + Operador).
- Modelo de datos de `Order` que contempla desde ya los estados de pago de Módulo 4, sin requerir migración destructiva futura.

Fuera de este objetivo: validación de pagos/blockchain, motor de sorteo, wallets, PDF/auditoría pública, landing page final. Ver sección 10.

## 2. Contexto relevante

- VERIXC.docx secciones 9-14 definen el contenido funcional: compra de participaciones (sin registro), órdenes, reserva de números, configuración de repetición de números, pagos (proceso general, no implementado aquí), y los 7 estados de orden.
- VERIXC.docx sección 8 confirma que `digitCount` define el rango completo de números del evento (2 dígitos → 00-99, 3 → 000-999, 4 → 0000-9999) — no hay una lista de "números disponibles" precargada.
- Un hallazgo del propio brainstorming: "repetición de números" (`maxBuyersPerNumber`) no es una reserva exclusiva — el mismo número puede aparecer en varias órdenes distintas hasta alcanzar el límite configurado por evento; solo entonces se considera agotado.
- Módulo 2 ya deja construidos: `Campaign`/`Event` en Prisma (con `digitCount`, `maxBuyersPerNumber`, `selectionMethod`, `eventDate`), Clean Architecture por capas por módulo NestJS, `AuditLog` inmutable con `RecordAuditEventUseCase`, `ThrottlerModule` global (`{ ttl: 60_000, limit: 5 }`), autenticación con roles `SUPER_ADMIN`/`OPERATOR`, identidad visual V1.0 en Tailwind, patrón de pantallas con TanStack Query + `apiFetch`.
- El `Event` de Módulo 2 **no tiene** campo de precio — se descubrió durante el brainstorming que VERIXC.docx §10 requiere un "valor unitario" que hoy no existe en el modelo.

## 3. Decisiones tomadas con el usuario (umbral de la sección 3 de CLAUDE.md)

| Decisión | Opción elegida |
|---|---|
| Alcance de UI pública en este módulo | Página pública mínima y funcional (catálogo → evento → grilla de números → orden), que Módulo 8 rediseña con la identidad visual completa sin cambiar la lógica. |
| Acceso a la orden sin cuenta de usuario | Enlace único con token opaco no adivinable (`accessToken`), no búsqueda por número de orden + WhatsApp. |
| Proveedor de CAPTCHA (dependencia externa nueva) | Cloudflare Turnstile — gratuito, invisible en la mayoría de los casos, sin enviar datos del visitante a Google. |
| Cancelación admin de órdenes | En alcance de este módulo (no diferida a Módulo 4), accesible a `SUPER_ADMIN` y `OPERATOR`. |
| Ubicación del "valor unitario" (precio por número) | Campo nuevo `numberPrice` en `Event` (migración aditiva, no reabre Módulo 2), no en `Campaign`. |
| Roles con acceso a `GET /events/:eventId/orders` y `PATCH /orders/:id/cancel` | `SUPER_ADMIN` **y** `OPERATOR` — a diferencia de Módulo 2 (exclusivo de Super Admin), porque gestión de órdenes cae directamente en el alcance de Operador definido en CLAUDE.md §6. El resto de endpoints de `orders` (crear orden pública, consultar por `accessToken`) son públicos, sin guard de rol, por diseño. |
| Límite del throttle en creación pública de órdenes | `3 solicitudes por IP cada 5 minutos` en `POST /events/:eventId/orders`, sobrescribiendo el límite global de Módulo 1 solo en esa ruta. Un participante real rara vez necesita más de 1-2 intentos en 5 minutos (reintento típico: números ya no disponibles); más de eso, sumado a que cada intento ya exige CAPTCHA válido, es señal fuerte de bot. |
| Índice adicional | `@@index([whatsapp])` en `Order`, para búsquedas de soporte futuras ("todas las órdenes de este número"), más barato definirlo ahora que migrar con datos reales después. |

Ajuste de mecanismo de concurrencia, resuelto explícitamente durante el brainstorming (no una decisión trivial — ver sección 5): la disponibilidad de números se calcula al vuelo, pero la creación de orden usa `pg_advisory_xact_lock` de Postgres para serializar el chequeo-y-escritura por número y evitar sobreventa bajo solicitudes concurrentes. Se descartó un `UNIQUE` constraint (no expresa "como máximo N", solo "sin duplicados") y aislamiento `SERIALIZABLE` con reintento (más torpe: aborta la transacción completa ante cualquier conflicto, no solo en el número en disputa, y requiere lógica de reintento).

Todas las demás decisiones de este documento son internas, reversibles, y sin impacto en seguridad/dinero/datos públicos — fueron decididas directamente y se documentan con su razonamiento breve a continuación.

## 4. Modelo de datos (Prisma)

**Extensión aditiva a `Event`** (no reabre Módulo 2, no requiere migración destructiva):

```prisma
model Event {
  // ...campos existentes sin cambios...
  numberPrice Decimal @db.Decimal(18, 6)   // precio por número, en la moneda de la Campaign

  orders      Order[]
}
```

**Nuevo enum `OrderStatus`** — los 7 estados completos de VERIXC.docx §14. Este módulo solo implementa las transiciones marcadas; el resto queda reservado para que Módulo 4 los use sin necesitar otra migración:

```prisma
enum OrderStatus {
  RESERVADA             // implementado en M3
  PAGO_EN_VERIFICACION  // reservado para M4
  APROBADA              // reservado para M4
  RECHAZADA             // reservado para M4
  EXPIRADA              // implementado en M3 (automático)
  CANCELADA             // implementado en M3 (admin)
  REQUIERE_REVISION     // reservado para M4
}
```

**`Order`** — snapshot de precio/moneda al momento de crear (un cambio posterior de `Event.numberPrice` nunca altera retroactivamente una orden ya reservada, mismo principio de inmutabilidad que `AuditLog`):

```prisma
model Order {
  id          String      @id @default(uuid())
  accessToken String      @unique @default(uuid())  // enlace público de acceso sin cuenta
  eventId     String
  event       Event       @relation(fields: [eventId], references: [id])

  publicName  String    // visible públicamente
  whatsapp    String    // privado
  telegram    String?   // privado, opcional
  email       String?   // privado, opcional

  quantity    Int
  unitPrice   Decimal     @db.Decimal(18, 6)  // snapshot de Event.numberPrice
  totalValue  Decimal     @db.Decimal(18, 6)  // snapshot = unitPrice * quantity
  currency    CampaignCurrency                 // snapshot de Campaign.currency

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
```

**`OrderNumber`** — una fila por número elegido en una orden (permite repetición: el mismo `number` puede aparecer en varias filas, de distintas órdenes):

```prisma
model OrderNumber {
  id        String   @id @default(uuid())
  orderId   String
  order     Order    @relation(fields: [orderId], references: [id], onDelete: Cascade)
  eventId   String   // denormalizado — evita un join extra en la consulta caliente de disponibilidad
  number    Int
  createdAt DateTime @default(now())

  @@index([eventId, number])
}
```

Decisiones internas documentadas:

- `quantity` y `totalValue` se guardan explícitos en vez de derivarlos siempre de `numbers.length` — estabilidad histórica de la orden, mismo motivo que el snapshot de precio.
- `ip`/`userAgent` se capturan en la orden, mismo patrón ya usado en `RefreshToken` de Módulo 1, útil para auditoría anti-bot.
- Sin campo de "razón de cancelación" — VERIXC.docx no lo pide; omitido por YAGNI.
- El borrado en cascada de `OrderNumber` al borrar una `Order` es solo defensivo — en la práctica ninguna orden se borra físicamente (ni siquiera `EXPIRADA`/`CANCELADA`), quedan como historial de transparencia, igual que las campañas de Módulo 2.
- **Definición de "fila activa" (ocupa cupo contra `maxBuyersPerNumber`)** — regla de dominio fijada ahora porque la necesitan tanto `reserve-order` como `get-available-numbers`:
  - Cuentan: `PAGO_EN_VERIFICACION`, `APROBADA`, `REQUIERE_REVISION`, y `RESERVADA` cuyo `expiresAt` todavía no pasó.
  - No cuentan (liberan el cupo): `EXPIRADA`, `CANCELADA`, `RECHAZADA`, y `RESERVADA` ya vencida (aunque la fila todavía no haya sido barrida a `EXPIRADA`).
  - Esta clasificación es reversible si el brainstorming de Módulo 4 revela un matiz distinto en `REQUIERE_REVISION` (ej. si debiera liberar el cupo en vez de retenerlo).
- **Precisión decimal `@db.Decimal(18, 6)`** en `unitPrice`/`totalValue`: es un valor contable de la orden (cuánto *debería* valer), no el monto exacto on-chain que Módulo 4 comparará contra la transacción real — ese módulo define su propia precisión para la validación de monto según los decimales reales del token BEP20 (USDT/USDC en BSC usan 18 decimales, no 6). `(18, 6)` aquí es suficiente para mostrar/registrar el valor esperado de la orden; no es una decisión de seguridad de pagos, es reversible si Módulo 4 necesita otra escala para su propia lógica.

## 5. Backend — arquitectura

Nuevo módulo NestJS `apps/api/src/modules/orders/`, mismo patrón por capas que Módulo 2:

```
domain/
  order.ts                     — Order, OrderStatus, NewOrder, canTransitionOrderStatus,
                                  isHoldingNumber(order): boolean (la regla de "fila activa" de la sección 4,
                                  función pura, única fuente de verdad — reutilizada por reserve-order
                                  y get-available-numbers para que nunca puedan divergir),
                                  validateNumberInRange(number, digitCount)
  order.repository.ts          — OrderRepository. Order y sus OrderNumber son un solo agregado:
                                  se crean juntos, atómicamente, nunca por separado.
application/
  reserve-order.use-case.ts    — caso de uso crítico, ver mecanismo de lock abajo
  cancel-order.use-case.ts     — admin, RESERVADA → CANCELADA, con auditoría
  expire-orders.use-case.ts    — invocado por el scheduler, barrido de higiene (no es la fuente
                                  de verdad de disponibilidad, ver sección 4)
  get-order-by-token.use-case.ts    — público, lookup por accessToken (404 si no existe)
  list-orders-by-event.use-case.ts  — admin
  get-available-numbers.use-case.ts — público, lista de números agotados (no el rango completo)
infrastructure/
  prisma-order.repository.ts        — implementa el lock de advisory (código exacto abajo)
  turnstile-verification.service.ts — valida el token de Cloudflare Turnstile (llamada server-to-server)
  expire-orders.scheduler.ts        — @nestjs/schedule, @Cron cada 1 minuto
presentation/
  orders.controller.ts              — endpoints públicos + admin
  public-catalog.controller.ts      — catálogo público de solo lectura
orders.module.ts
```

**Mecanismo de concurrencia — `reserve-order.use-case.ts` / `prisma-order.repository.ts`:**

```ts
async reserveOrder(input: ReserveOrderInput): Promise<Order> {
  const sortedNumbers = [...new Set(input.numbers)].sort((a, b) => a - b);
  if (sortedNumbers.length !== input.numbers.length) {
    throw new BadRequestException("números duplicados en la misma orden");
  }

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
      throw new ConflictException({ message: "números no disponibles", numbers: exhausted });
    }

    return tx.order.create({
      data: {
        eventId: input.eventId,
        publicName: input.publicName,
        whatsapp: input.whatsapp,
        telegram: input.telegram,
        email: input.email,
        quantity: sortedNumbers.length,
        unitPrice: input.unitPrice,
        totalValue: input.unitPrice.mul(sortedNumbers.length),
        currency: input.currency,
        expiresAt: input.expiresAt,
        ip: input.ip,
        userAgent: input.userAgent,
        numbers: { create: sortedNumbers.map((number) => ({ eventId: input.eventId, number })) },
      },
      include: { numbers: true },
    });
  });
}
```

`pg_advisory_xact_lock` funciona incluso cuando todavía no existe ninguna fila para ese número (a diferencia de `SELECT ... FOR UPDATE`, que no puede bloquear una fila inexistente) — que es el caso típico, ya que nadie lo ha reservado aún. Los locks se liberan automáticamente al terminar la transacción (`_xact_`), sin necesidad de `unlock` manual. La condición `OR` dentro de `order: {...}` es exactamente `isHoldingNumber` expresada como filtro Prisma — vive en un solo lugar del código (el repositorio), invocada desde el único caso de uso que la necesita a este nivel; `get-available-numbers` reutiliza la misma función de dominio para no divergir nunca.

**Antes de abrir la transacción**, `reserve-order.use-case.ts` valida en este orden (fail-fast, no gastar una transacción de DB en una solicitud inválida o de bot):
1. El evento existe y `status === ACTIVA`.
2. Los números están dentro de `[0, 10^digitCount)`, sin duplicados dentro de la misma orden.
3. La cantidad de números solicitados no supera `MAX_NUMBERS_PER_ORDER = 50` (hallazgo de la autorrevisión: el rate limiting de la sección 7 acota la *frecuencia* de solicitudes, no el *tamaño* de una sola — sin este tope, un único request con CAPTCHA válido podría pedir los 10.000 números de un evento de 4 dígitos de una vez. 50 es generoso para un comprador legítimo mayorista y acota el daño de un solo abuso; valor reversible vía constante, no vía migración).
4. El token de Turnstile es válido.
5. `unitPrice`/`totalValue`/`currency` se calculan como snapshot de `Event.numberPrice`/`Campaign.currency` en ese momento.
6. `expiresAt = now() + ORDER_RESERVATION_MINUTES minutos` (variable de entorno, default `15` — ver sección 8).

**Endpoints:**
- `POST /events/:eventId/orders` — público, sin auth, throttle `{ limit: 3, ttl: 300_000 }` propio (sobrescribe el global solo en esta ruta), requiere token de Turnstile en el body.
- `GET /orders/:accessToken` — público, sin auth (404 si no existe).
- `GET /events/:eventId/orders` — `SUPER_ADMIN` + `OPERATOR`.
- `PATCH /orders/:id/cancel` — `SUPER_ADMIN` + `OPERATOR`.
- `GET /public/campaigns`, `GET /public/campaigns/:id`, `GET /public/events/:id` — catálogo, solo `status: ACTIVA`, sin auth, sin exponer campañas/eventos en otros estados.
- `GET /public/events/:id/numbers` — lista de números **agotados** únicamente (no el rango completo); el frontend calcula "disponibles = rango completo menos agotados".

**Auditoría:** `reserve-order` (`ORDER_CREATED`), `cancel-order` (`ORDER_CANCELLED`), `expire-orders` (`ORDER_EXPIRED`, un registro por orden expirada en el barrido) — mismo patrón `RecordAuditEventUseCase` de Módulo 1/2.

## 6. Frontend — pantallas

**Reestructuración necesaria de `AppRouter.tsx`:** hoy todo el árbol de rutas está envuelto en `<Gate>` (que exige sesión). Las rutas públicas de este módulo se sacan de ese árbol:

```tsx
<BrowserRouter>
  <Routes>
    {/* públicas — fuera de Gate, sin auth */}
    <Route path="/participar" element={<PublicCatalogScreen />} />
    <Route path="/participar/:campaignId" element={<PublicCampaignScreen />} />
    <Route path="/participar/:campaignId/:eventId" element={<PublicEventScreen />} />
    <Route path="/ordenes/:accessToken" element={<OrderConfirmationScreen />} />

    {/* autenticadas — todo lo existente, sin cambio de comportamiento */}
    <Route path="/*" element={<Gate><Routes>{/* rutas actuales de Módulo 1/2 */}</Routes></Gate>} />
  </Routes>
</BrowserRouter>
```

`apiFetch` no requiere cambios: sin `accessToken` seteado (visitante nunca autenticado), ya omite el header `Authorization` — sirve tal cual para llamadas públicas.

**Pantallas públicas** (`apps/web/src/features/public/`):
- **`PublicCatalogScreen`** (`/participar`) — campañas `ACTIVA` desde `GET /public/campaigns`.
- **`PublicCampaignScreen`** (`/participar/:campaignId`) — datos de la campaña + sus eventos `ACTIVA`.
- **`PublicEventScreen`** (`/participar/:campaignId/:eventId`) — grilla de números (rango completo calculado en el cliente desde `digitCount`, cruzado contra `GET /public/events/:id/numbers`), selección múltiple con total corriente (`cantidad × numberPrice`), formulario (nombre público, WhatsApp, Telegram opcional, correo opcional), widget de Turnstile, botón "Crear orden". Si el backend responde 409, se muestran los números que dejaron de estar disponibles y se refresca la grilla sin perder la selección todavía válida.
- **`OrderConfirmationScreen`** (`/ordenes/:accessToken`) — `GET /orders/:accessToken`: estado, números, total, cuenta regresiva hasta `expiresAt` si `RESERVADA`. Sin CTA de pago todavía — Módulo 4 la agrega a esta misma pantalla.

**Integración de Turnstile:** sin SDK oficial de React — se carga el script vanilla de Cloudflare y se renderiza vía `window.turnstile.render(...)` en un `useEffect`, evitando sumar una dependencia npm no oficial para algo resoluble en pocas líneas.

**Admin — `OrdersListScreen`** (`/campaigns/:campaignId/events/:eventId/orders`, `SUPER_ADMIN` + `OPERATOR`): tabla de órdenes del evento (nombre público, WhatsApp, cantidad, estado, vencimiento), botón "Cancelar" en las `RESERVADA` (mismo patrón de confirmación de `CampaignsListScreen`). Se enlaza desde la fila de cada evento en `CampaignDetailScreen`.

**Cambio en `RequireRole`:** acepta `role: Role | Role[]` (aditivo — las rutas existentes con un solo rol string siguen funcionando sin cambios) para soportar el acceso combinado `SUPER_ADMIN`/`OPERATOR` de `OrdersListScreen`.

## 7. Infraestructura

Variables de entorno nuevas (`.env.example`):
- `TURNSTILE_SECRET_KEY` — backend, para verificar el token contra la API de Cloudflare.
- `VITE_TURNSTILE_SITE_KEY` — frontend, para renderizar el widget.
- `ORDER_RESERVATION_MINUTES` — default `15`; configurable para acortar la ventana durante el checkpoint de validación manual sin tocar el valor de producción.

Sin cambios de infraestructura Docker adicionales — el barrido de expiración corre dentro del mismo proceso `api` vía `@nestjs/schedule`, no requiere un servicio nuevo.

## 8. Testing

TDD real (rojo→verde), mismo estándar de Módulos 1-2 (ejecución real del sistema desde la ronda 1, CLAUDE.md sección 2). Por CLAUDE.md sección 2.1: rigor máximo (revisión doble + verificación adversarial ejecutando el sistema real) en la reserva de números y la protección anti-bot; revisión simple (una sola ronda, ejecutando el sistema real) para el resto — catálogo público, pantallas admin, textos.

- **Unit (dominio):** `canTransitionOrderStatus`, `validateNumberInRange`, `isHoldingNumber` (esta última es la función que después reutilizan dos casos de uso distintos — se prueba una vez, a fondo, aquí).
- **Unit (casos de uso):** repositorios mockeados — los 6 casos de uso listados en la sección 5, incluyendo el rechazo cuando algún número está agotado (sin efectos secundarios), números duplicados en la misma orden, y solicitar más de `MAX_NUMBERS_PER_ORDER` (50) números en una sola orden.
- **Integración:** `PrismaOrderRepository` contra Postgres real — crear orden con varios números, verificar conteo de disponibilidad, verificar que `EXPIRADA`/`CANCELADA`/`RECHAZADA` no cuentan para el cupo.
- **E2E backend (HTTP real):** camino feliz (crear orden pública → aparece reservada → cancelar como admin), CAPTCHA inválido (rechazo sin crear nada), throttle (4ª solicitud en la ventana de 5 min → 429), 403 para roles no autorizados, barrido de expiración (orden con `expiresAt` en el pasado → `expire-orders` la marca `EXPIRADA` y libera el número).
- **Prueba de concurrencia real — la pieza de mayor rigor de este módulo:** contra el stack real (Nest + Postgres, sin mocks), evento con `maxBuyersPerNumber = 1`, **10 solicitudes HTTP simultáneas** (`Promise.all` + `supertest`) pidiendo el mismo número. Se afirma: exactamente **1** responde `201`, las otras **9** responden `409`, y existe **exactamente 1** fila `OrderNumber` activa para ese `(eventId, number)` en la base de datos. Verifica el lock de advisory bajo la condición de carrera real, no con mocks.
- **Frontend unit (Vitest + RTL):** un test por pantalla — envolver siempre en `AuthContext.Provider` en pantallas admin que renderizan `AppShell`; `vi.clearAllMocks()` entre tests que comparten historial de mock (lecciones de Módulo 2).
- **Playwright e2e:** camino dorado público completo. Turnstile ofrece *site keys* de prueba documentadas que siempre aprueban/rechazan — se usan esas en el entorno de test, nunca la clave real.
- **Checkpoint de validación manual (CLAUDE.md sección 9, confirmado con el usuario):** para este módulo se enfoca en crear una orden real contra una campaña/evento real, verificar que los números quedan bloqueados para otros, verificar expiración real (con `ORDER_RESERVATION_MINUTES` acortado) y liberación del número, verificar que se respeta `maxBuyersPerNumber`, y probar CAPTCHA/rate limiting real en el navegador — sin transacciones blockchain, que entran recién en Módulo 4.

## 9. Explícitamente fuera de alcance de este módulo

- Validación de pagos (hash, wallet, monto) y las transiciones `PAGO_EN_VERIFICACION → APROBADA/RECHAZADA/REQUIERE_REVISION` — Módulo 4.
- Motor de sorteo (consulta de bloque, SHA256, determinación de ganador) — Módulo 5.
- Wallets receptoras, historial de wallets — Módulo 6.
- PDF oficial + hash SHA256, módulo de auditoría pública — Módulo 7.
- Landing page final con identidad visual completa V1.0 — Módulo 8 (este módulo entrega solo la UI pública mínima funcional aprobada en sección 3).
- Analíticas de administrador — Módulo 9. Internacionalización más allá de español — Módulo 10.
- Notificaciones al participante (WhatsApp/email) tras crear la orden — no forma parte del alcance descrito ni de VERIXC.docx §9-14.
- Device fingerprinting más allá de rate limiting por IP — decidido explícitamente que no aplica.

## 10. Checkpoint de validación

Este módulo **cae** dentro del checkpoint de validación manual obligatoria de CLAUDE.md sección 9. A diferencia de Módulos 4 y 5 (que validan transacciones blockchain reales, PDF y hash del sorteo), el checkpoint de Módulo 3 se enfoca en el ciclo de vida completo de la orden y la reserva con datos reales — detallado en la sección 8 — sin necesitar todavía el entorno de blockchain/pagos, que entra en Módulo 4.
