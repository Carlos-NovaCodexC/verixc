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
  numberPrice        Decimal @db.Decimal(18, 6)   // precio por número, en la moneda de la Campaign
  salesCutoffMinutes Int     @default(120)          // ver sección 11 — margen de corte de ventas antes del sorteo

  orders             Order[]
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
  get-available-numbers.use-case.ts — público, ocupación por número: cuántos compradores activos
                                  tiene cada número con al menos 1 (no solo los agotados) — ver sección 11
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
2. **El margen de corte de ventas no ha pasado** — `now() < eventDate - salesCutoffMinutes` (ver sección 11). Si ya pasó, `ConflictException("las ventas para este evento ya cerraron")`, mismo tipo de error que el chequeo de `status`.
3. Los números están dentro de `[0, 10^digitCount)`, sin duplicados dentro de la misma orden.
4. La cantidad de números solicitados no supera `MAX_NUMBERS_PER_ORDER = 50` (hallazgo de la autorrevisión: el rate limiting de la sección 7 acota la *frecuencia* de solicitudes, no el *tamaño* de una sola — sin este tope, un único request con CAPTCHA válido podría pedir los 10.000 números de un evento de 4 dígitos de una vez. 50 es generoso para un comprador legítimo mayorista y acota el daño de un solo abuso; valor reversible vía constante, no vía migración).
5. El token de Turnstile es válido.
6. `unitPrice`/`totalValue`/`currency` se calculan como snapshot de `Event.numberPrice`/`Campaign.currency` en ese momento.
7. `expiresAt = now() + ORDER_RESERVATION_MINUTES minutos` (variable de entorno, default `15` — ver sección 8).

**Endpoints:**
- `POST /events/:eventId/orders` — público, sin auth, throttle `{ limit: 3, ttl: 300_000 }` propio (sobrescribe el global solo en esta ruta), requiere token de Turnstile en el body.
- `GET /orders/:accessToken` — público, sin auth (404 si no existe).
- `GET /events/:eventId/orders` — `SUPER_ADMIN` + `OPERATOR`.
- `PATCH /orders/:id/cancel` — `SUPER_ADMIN` + `OPERATOR`.
- `GET /public/campaigns`, `GET /public/campaigns/:id`, `GET /public/events/:id` — catálogo, solo `status: ACTIVA`, sin auth, sin exponer campañas/eventos en otros estados.
- `GET /public/events/:id/numbers` — ocupación por número: `{ number, count }[]`, solo para números con al menos 1 comprador activo (no el rango completo — ver sección 11). El frontend compara `count` contra `maxBuyersPerNumber` para decidir si un número está agotado, parcialmente ocupado, o libre.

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
- **`PublicEventScreen`** (`/participar/:campaignId/:eventId`) — ver sección 11 para el rediseño de la selección de números (campo de texto + carrito, no grilla) y el gate de cierre de ventas. Total corriente (`cantidad × numberPrice`), formulario (nombre público, WhatsApp, Telegram opcional, correo opcional), widget de Turnstile, botón "Crear orden". Si el backend responde 409, se muestran los números que dejaron de estar disponibles y se refresca la ocupación sin perder la selección todavía válida.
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
- **División del premio entre compradores múltiples de un número ganador** — cuando `maxBuyersPerNumber > 1` y el número ganador tiene más de un comprador, el premio se reparte entre todos ellos. Es una nota para Módulo 6 (Entrega de premios), documentada aquí porque el hallazgo surgió durante el checkpoint de validación manual de este módulo — **no se implementa nada de esto en Módulo 3**, la mecánica de reserva/repetición de números no cambia.
- Cancelación forzada de órdenes `RESERVADA` al llegar el margen de corte de ventas (sección 11) — se dejan expirar por el mecanismo de expiración de 15 minutos ya existente, decidido explícitamente para no duplicar lógica de cierre de ciclo de vida de la orden.

## 10. Checkpoint de validación

Este módulo **cae** dentro del checkpoint de validación manual obligatoria de CLAUDE.md sección 9. A diferencia de Módulos 4 y 5 (que validan transacciones blockchain reales, PDF y hash del sorteo), el checkpoint de Módulo 3 se enfoca en el ciclo de vida completo de la orden y la reserva con datos reales — detallado en la sección 8 — sin necesitar todavía el entorno de blockchain/pagos, que entra en Módulo 4.

## 11. Cambios de diseño post-checkpoint (decididos durante la validación manual)

Dos cambios decididos por el usuario durante su primera pasada del checkpoint de validación manual (sección 10), antes de darlo por cerrado. Ambos son aditivos: no reabren el mecanismo de lock de advisory de la sección 5 (que sigue siendo la única fuente de verdad de disponibilidad), ni el resto de Módulo 2.

### 11.1 Selección de números por texto en vez de grilla clickeable

**Motivo:** la grilla de botones (un `<button>` por número del rango completo, hasta 10.000 para `digitCount=4`) era la limitación "UI mínima funcional" ya documentada como aceptada en la sección 6 original, con la nota explícita de que Módulo 8 la rediseñaría. El checkpoint manual adelantó parte de ese rediseño: un campo de texto donde el participante escribe el número que quiere es más usable de inmediato y evita el problema de rendimiento de renderizar miles de botones, sin esperar a Módulo 8.

**Diseño:**
- Un campo de texto (no `<select>`, no grilla) donde el participante escribe el número (acepta con o sin padding — `"7"` o `"07"` para `digitCount=2` — se normaliza internamente al entero y se **muestra** siempre con padding) y un botón "Agregar".
- Al agregar un número, el frontend consulta la ocupación actual (`GET /public/events/:id/numbers`, ver sección 11.2) para decidir:
  1. **Agotado** (`count >= maxBuyersPerNumber`): se rechaza agregarlo, mensaje claro de que ya no está disponible. No se agrega al carrito.
  2. **Parcialmente ocupado** (`0 < count < maxBuyersPerNumber`): se agrega igual, con un aviso visible junto al número en el carrito (ej. "Este número ya fue elegido por 1 de 2 cupos disponibles").
  3. **Libre** (`count === 0`, o el número no aparece en la respuesta): se agrega sin aviso.
  4. **Ya está en el carrito**: se rechaza agregarlo de nuevo (evita duplicados sin sentido en la misma orden — el backend ya rechaza duplicados en `validateOrderQuantity`, esto es solo la UX equivalente en el cliente).
  5. **Fuera de rango** (`< 0` o `>= 10^digitCount`) o no numérico: se rechaza con un mensaje de rango válido.
- El carrito lista los números agregados, cada uno con su aviso si aplica y un botón "Quitar" (reemplaza el toggle de clic que tenía la grilla).
- El backend sigue siendo la fuente de verdad final: esta validación en el cliente es solo UX (evita que el participante llegue al final del formulario para enterarse de un rechazo evitable); el 409 real de `reserve-order` con la lista de números no disponibles (sección 5) sigue existiendo tal cual y sigue siendo lo que realmente decide qué se reserva.
- El mecanismo de lock de advisory (sección 5) **no cambia en absoluto** — este es un cambio de superficie (UI/UX del frontend), no de la lógica de reserva.

### 11.2 `GET /public/events/:id/numbers` pasa de lista de agotados a ocupación por número

**Motivo:** el diseño anterior (número agotado o no) no alcanza para mostrar "ya fue elegido por 1 de 2 cupos" — se necesita el conteo real, no solo el booleano de si llegó al límite.

**Diseño:** `GetAvailableNumbersUseCase` devuelve `{ number: number; count: number }[]`, solo para números con `count >= 1` (mismo principio de respuesta dispersa que ya usaba el diseño anterior — no se listan los miles de números sin ninguna orden activa). `count` se calcula reutilizando `isHoldingNumber` exactamente igual que antes (sección 4/5) — el cambio es qué se hace con el resultado (contar en vez de solo comparar contra el máximo), no la regla de qué cuenta como "fila activa". El nombre del caso de uso y del endpoint no cambian, solo la forma de la respuesta.

### 11.3 Margen de corte de ventas (`salesCutoffMinutes`)

**Motivo:** sin un corte, sería posible reservar números minutos antes del sorteo, generando confusión operativa (órdenes que nunca llegan a pagarse a tiempo, o que compiten con el cálculo del resultado). VERIXC.docx no define un valor específico — se deja configurable por evento, con un default razonable.

**Diseño:**
- `Event.salesCutoffMinutes Int @default(120)` (2 horas) — migración aditiva, ver sección 4. Igual que `numberPrice` (Módulo 2 no tenía este campo), se hila a través de `NewEvent`/`UpdatableEventFields`, `CreateEventUseCase`/`UpdateEventUseCase`, y `EventBodyDto` del controller — mismo patrón ya usado para `numberPrice`, tratado como campo requerido de punta a punta (no opcional a nivel de dominio, aunque la columna tenga un default de Postgres que sí mantiene compatibilidad con filas ya sembradas por tests/fixtures que crean `Event` directo vía Prisma sin pasar por el caso de uso).
- `reserve-order.use-case.ts` valida `now() < eventDate - salesCutoffMinutes` como paso 2 de la validación pre-transacción (ver sección 5, lista actualizada) — mismo tipo de error (`ConflictException`) que el chequeo de `status === ACTIVA`, mensaje "las ventas para este evento ya cerraron".
- **No se agrega cancelación forzada de órdenes `RESERVADA` al llegar el corte** — decisión explícita del usuario. Una orden reservada antes del corte sigue su ciclo normal: si no se paga, el barrido de expiración de 15 minutos (sección 5, ya existente) la libera muchísimo antes de la hora real del sorteo. Agregar una segunda ruta de cierre de ciclo de vida (cutoff → cancelación) sería lógica nueva y redundante para un caso que el mecanismo existente ya cubre con margen de sobra.
- Frontend admin (`EventFormScreen`, Módulo 2): nuevo campo `salesCutoffMinutes`, con `120` como valor inicial visible en el formulario de creación (no un campo oculto con default silencioso).
- Frontend público (`PublicEventScreen`): si `now() >= eventDate - salesCutoffMinutes`, se muestra un mensaje claro ("Las ventas para este evento ya cerraron") en vez del formulario de compra — mismo dato (`eventDate`, `salesCutoffMinutes`) que ya devuelve `GET /public/events/:id` sin cambios adicionales al endpoint, ya que el controller público serializa el objeto `Event` completo del dominio. Este chequeo del cliente es puramente informativo/UX; la fuente de verdad sigue siendo la validación del backend en `reserve-order`.

### 11.4 Testing de estos cambios

Mismo estándar TDD real (rojo→verde) que el resto del módulo (sección 8). Rigor proporcional: el chequeo de cutoff en `reserve-order.use-case.ts` toca la pieza de mayor riesgo del módulo (comparte código con la validación ya sujeta a rigor máximo) — se prueba con casos unitarios explícitos (antes del corte permite, exactamente en el borde y después del corte rechaza) más regresión completa de la suite de concurrencia/anti-bot/expiración ya existente, ejecutada de nuevo sin mocks para confirmar que sigue intacta. El resto (UI de carrito, campo de formulario admin) lleva revisión simple de una sola ronda, ejecutando el sistema real (navegador real, no solo tests).
