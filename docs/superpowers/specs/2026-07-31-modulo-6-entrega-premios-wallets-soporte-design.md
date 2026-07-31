# Módulo 6: Entrega de premios, wallets administrables, soporte configurable — Diseño

## 1. Resumen y alcance

Tres piezas independientes pero relacionadas por el mismo patrón de seguridad (step-up 2FA en todo lo que toca dinero/wallets):

1. **Historial completo de wallets receptoras** por evento — reemplaza el campo simple sin historial de Módulo 4 (VERIXC.docx §17: agregar/editar/activar/desactivar, nunca sobrescribir).
2. **Entrega de premios** — el Super Admin contacta al ganador (identificado en Módulo 5), obtiene su wallet destino, transfiere manualmente fuera del sistema, y registra hash + fecha/hora de entrega (VERIXC.docx §19).
3. **Canal de soporte configurable** — tabla de canales WhatsApp/Telegram gestionable desde el panel, el botón público "Contactar soporte" genera el link dinámicamente según el canal activo.

**Fuera de alcance de este módulo** (confirmado explícitamente durante el brainstorming):
- Envío automático de notificaciones al ganador o al comprador (WhatsApp/Telegram/email) — requeriría una API de mensajería paga (Twilio u otro proveedor para WhatsApp Business API); no se contrata para este módulo.
- Verificación on-chain de que una entrega de premio realmente ocurrió, o de que `destinationWallet`/`deliveryTxHash` son consistentes entre sí — VERIXC nunca tiene custodia de fondos ni firma transacciones (regla cerrada del proyecto, CLAUDE.md §5); el registro de entrega es un acto de buena fe del Super Admin, protegido por step-up 2FA y auditoría inmutable, no una verificación automática.
- UI pública que muestre historial de wallets o entregas (Módulo 7 — auditoría pública). Este módulo solo genera y persiste la evidencia.

**Checkpoint de cierre**: este módulo NO cae en el checkpoint de validación manual obligatoria en BSC Testnet de CLAUDE.md §9 (reservado a Módulos 3, 4 y 5, ya cerrados) — se cierra con la suite automatizada en verde.

**Rigor de revisión (CLAUDE.md §2.1)**: rigor máximo en todo lo que crea o cambia cuál wallet está activa (`EventReceivingWallet`, `PrizeDelivery`) y en el step-up asociado — dinero tangencial real, un error aquí tiene impacto financiero directo para usuarios reales. Revisión simple en el resto (soporte configurable, listados, pantallas sin lógica de negocio propia).

---

## 2. Historial de wallets receptoras (`EventReceivingWallet`)

### 2.1 Modelo de datos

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
```

`createdByUserId` es nullable a nivel de esquema (dato desconocido posible solo para filas migradas de datos históricos, ver abajo) pero **la aplicación siempre lo exige** al crear una fila nueva desde cualquier caso de uso de este módulo — nunca queda `null` para escritura nueva, solo puede serlo en filas preexistentes migradas.

`Event.receivingWalletAddress` (Módulo 4) **se mantiene sin cambios estructurales** — pasa a ser un campo espejo que siempre refleja la dirección de la fila `isActive: true` vigente. Esto es deliberado: evita tocar `SubmitPaymentHashUseCase` ni ninguna otra lógica de validación de pagos de Módulo 4, que ya está cerrada y verificada manualmente en BSC Testnet real — el riesgo de reabrir esa lógica no se justifica cuando un campo espejo resuelve el mismo problema sin tocarla.

**Migración de datos**: cada `Event.receivingWalletAddress` no-nulo existente se convierte en la primera fila histórica (`isActive: true`). `createdByUserId` se completa con el actor del `EVENT_RECEIVING_WALLET_CHANGED` más antiguo en `AuditLog` para ese evento si existe; si no hay ningún registro de auditoría previo para ese evento (wallet configurada antes de que existiera ese tipo de auditoría, o dato de desarrollo), queda `null` — caso legítimo cubierto por la nulabilidad del campo, no un placeholder pendiente de definir.

**Invariante de unicidad**: como máximo una fila `isActive: true` por evento. Se aplica en dos capas:
- **Aplicación**: toda acción que activa una wallet lo hace dentro de una transacción de Prisma que primero desactiva la actualmente activa (`deactivatedAt = now()`) y luego activa/crea la nueva — nunca hay una ventana donde ambas estén activas.
- **Base de datos** (defensa en profundidad): índice único parcial escrito a mano en la migración (mismo patrón ya usado en este proyecto para SQL no soportado directamente por la sintaxis de `schema.prisma`):
  ```sql
  CREATE UNIQUE INDEX "EventReceivingWallet_eventId_active_unique"
  ON "EventReceivingWallet" ("eventId") WHERE "isActive" = true;
  ```

**Interpretación de "editar" (VERIXC.docx §17)**: la dirección (`address`) nunca se sobrescribe ni se elimina una vez creada — "nunca sobrescribir registros" aplica literalmente a ese campo. "Editar" se limita a metadata no crítica (`label`, ej. "Wallet fría principal", "Wallet de respaldo Q3"). Cambiar cuál wallet está activa no es "editar" — es una acción propia (activar), con su propio endpoint y step-up.

**Sin "desactivar sin reemplazo"**: no existe una acción que deje a un evento sin ninguna wallet activa una vez que tuvo alguna. Desactivar es siempre un efecto secundario atómico de activar otra (nueva o del historial). Esto evita que un evento `ACTIVA` quede momentáneamente sin wallet vigente para validar pagos entrantes.

### 2.2 Casos de uso y endpoints

Todos bajo `campaigns/:campaignId/events/:eventId/receiving-wallets`, guardados con `JwtAuthGuard, RolesGuard` + `Roles(SUPER_ADMIN)` (OPERATOR no gestiona wallets, igual que hoy); los que cambian cuál wallet está activa añaden `StepUpGuard`.

| Caso de uso | Endpoint | Step-up | Efecto |
|---|---|---|---|
| `AddReceivingWalletUseCase` | `POST .../receiving-wallets` | Sí | Crea fila nueva `isActive: true`, desactiva la anterior (si existe) en la misma transacción, actualiza `Event.receivingWalletAddress` (espejo), audita `EVENT_RECEIVING_WALLET_CHANGED` (metadata: `previousAddress`, `newAddress`, `newWalletId`), reutiliza `NotificationPort.sendSecurityAlert({ type: "RECEIVING_WALLET_CHANGED", ... })` ya existente. |
| `ActivateReceivingWalletUseCase` | `PATCH .../receiving-wallets/:id/activate` | Sí | Reactiva una fila del historial (`isActive: true`, `deactivatedAt: null`), desactiva la actual, mismo efecto de auditoría/notificación que arriba. 404 si la fila no pertenece al evento. |
| `UpdateReceivingWalletLabelUseCase` | `PATCH .../receiving-wallets/:id` | No | Solo `label`. Audita `EVENT_RECEIVING_WALLET_LABEL_UPDATED`. |
| `ListReceivingWalletsUseCase` | `GET .../receiving-wallets` | No (SUPER_ADMIN + OPERATOR) | Lista completa, ordenada por `createdAt desc`. |

DTOs de `Add`/`Activate` incluyen `stepUpToken` (patrón idéntico a Módulo 4/5 — el guard lo lee de `request.body`). `address` se valida con `ethers.isAddress` y se normaliza con `ethers.getAddress` (checksum), igual que hoy.

### 2.3 Frontend

`EventFormScreen`: la sección de wallet deja de ser un input único con "Guardar wallet" y pasa a:
- Lista del historial: dirección (truncada con copiar), label, badge "Activa"/fecha de desactivación.
- Botón "Agregar wallet" → formulario (dirección + label opcional) → step-up (mismo modal ya usado, reutilizando el patrón visual existente).
- Botón "Activar" en cada fila inactiva → step-up directo (sin formulario adicional, ya se conoce la dirección).

---

## 3. Entrega de premios (`PrizeDelivery`)

### 3.1 Modelo de datos

```prisma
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
```

Y en `EventDrawWinner`, la relación inversa: `prizeDelivery PrizeDelivery?`.

**Sin campo de estado**: la existencia de la fila **es** la señal de "entregado". "Pendiente de entrega" se deriva de un `EventDrawWinner` sin `PrizeDelivery` asociada — una consulta `LEFT JOIN`/`is null`, no un enum. Esto mantiene el modelo aditivo puro sobre Módulo 5: **no se toca `FinalizeEventDrawUseCase` ni ningún otro código ya cerrado y checkpointeado de Módulo 5** — `PrizeDelivery` solo se crea desde este módulo nuevo, nunca desde el flujo de cierre del sorteo.

**Inmutable una vez creado**, mismo patrón que `EventDraw.COMPLETADO`: un segundo intento de `POST .../delivery` para el mismo `eventDrawWinnerId` devuelve `409 Conflict`. Una corrección real (dato mal tecleado) es una escalación humana fuera del flujo normal de la app, no una función soportada — mismo criterio ya aplicado a `EventDraw` en Módulo 5.

### 3.2 Confirmación explícita sobre `destinationWallet`

**`destinationWallet` se ingresa manualmente por el Super Admin** — es la dirección que el ganador le proporcionó por fuera del sistema (ej. por WhatsApp, en la conversación de contacto que el propio Super Admin inicia). El sistema:

- **Valida únicamente el formato** de la dirección (`ethers.isAddress`) — que sea una dirección EVM sintácticamente válida, nada más.
- **No tiene ningún vínculo estructurado** entre `destinationWallet` y los datos de contacto de la `Order` ganadora (`publicName`, `whatsapp`, `telegram`, `email`) — no existe campo alguno en `Order` para "wallet del comprador", y no se espera que exista; el comprador nunca tuvo que dar una wallet para participar (compró con la wallet que quiso, la wallet receptora del evento es la del organizador, no del comprador).
- **No verifica de ninguna forma** que `destinationWallet` sea correcta, que le pertenezca realmente al ganador, ni que `deliveryTxHash` corresponda efectivamente a una transferencia hacia esa dirección, ese monto, o ese token — el sistema no lee el hash contra la blockchain para confirmarlo. Es un campo de texto libre con validación de formato, igual que `deliveryTxHash`.

Esto es **coherente por diseño** con que VERIXC nunca tiene custodia de fondos ni firma transacciones (CLAUDE.md §5, regla cerrada): el sistema no puede verificar una transferencia que él mismo nunca ejecutó ni presenció on-chain con certeza de las partes involucradas. La protección real contra un registro incorrecto o malicioso es el step-up 2FA (obliga a que sea genuinamente el Super Admin autenticado quien registra) y el `AuditLog` inmutable (deja rastro permanente de quién registró qué y cuándo) — no una validación automática de la transferencia en sí, que queda fuera del alcance de lo que el sistema puede garantizar.

### 3.3 Casos de uso y endpoints

Bajo `campaigns/:campaignId/events/:eventId/draw/winners`:

| Caso de uso | Endpoint | Guard | Step-up |
|---|---|---|---|
| `ListEventDrawWinnersUseCase` | `GET .../draw/winners` | `SUPER_ADMIN, OPERATOR` | No |
| `RegisterPrizeDeliveryUseCase` | `POST .../draw/winners/:eventDrawWinnerId/delivery` | `SUPER_ADMIN` | Sí |

`ListEventDrawWinnersUseCase` reemplaza la proyección mínima actual de `EventDrawWinnerView` (hoy solo `orderId`/`publicName`) por una vista extendida:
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
```
Este es un endpoint **nuevo y separado** de `GET .../draw` (que sigue devolviendo `EventDrawWinnerView[]` sin cambios, para no romper el contrato ya usado por `CampaignDetailScreen` de Módulo 5) — evita modificar la forma de respuesta de un endpoint ya cerrado.

`RegisterPrizeDeliveryUseCase.execute` valida: el `eventDrawWinnerId` existe y pertenece al evento/campaña de la ruta (404 si no), no tiene ya una `PrizeDelivery` (409 si la tiene), `destinationWallet` es una dirección válida (400 si no). Audita `PRIZE_DELIVERY_REGISTERED` (metadata: `eventDrawWinnerId`, `orderId`, `destinationWallet`, `deliveryTxHash`, `deliveredAt`).

### 3.4 Frontend

Nueva sección "Ganadores" en `CampaignDetailScreen` (o en una pantalla de detalle de evento si la lista crece demasiado — decisión de estructura interna, sin impacto de alcance), visible solo para eventos con `EventDraw.status = COMPLETADO`. Por cada ganador: nombre público, WhatsApp/Telegram/email, números comprados, y:
- Si ya tiene entrega registrada: resumen de solo lectura (wallet destino, hash, fecha).
- Si no: botón "Registrar entrega" → formulario (wallet destino, hash de transacción, fecha/hora de entrega) → step-up.

---

## 4. Canal de soporte configurable (`SupportChannel`)

### 4.1 Modelo de datos

```prisma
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

`handle` es el número (WhatsApp, formato internacional sin símbolos, ej. `50688887777`) o el usuario (Telegram, sin `@`). Mismo patrón de "solo uno activo a la vez" que las wallets: activar un canal desactiva atómicamente cualquier otro. Sin historial obligatorio aquí — VERIXC.docx no lo exige para soporte (a diferencia de wallets, §17), así que `PATCH .../support-channels/:id` sí permite editar `handle` directamente (no hay requisito de "nunca sobrescribir" para esto). Decisión mía, de bajo impacto y reversible.

**A diferencia de las wallets, sí es válido desactivar un canal sin activar un reemplazo** — un evento necesita siempre una wallet vigente para poder validar pagos entrantes (por eso esa restricción existe ahí), pero el sistema puede funcionar perfectamente sin ningún canal de soporte activo: el botón público "Contactar soporte" simplemente no se muestra (`GET /public/support-channel` devuelve `null`). No hay ninguna dependencia funcional aguas abajo que se rompa.

### 4.2 Función de dominio pura

```ts
export function buildSupportLink(type: SupportChannelType, handle: string): string {
  if (type === "WHATSAPP") return `https://wa.me/${handle}`;
  return `https://t.me/${handle}`;
}
```
Testeable en aislamiento, mismo criterio que `computeWinningNumber` de Módulo 5.

### 4.3 Casos de uso y endpoints

CRUD estándar bajo `/support-channels`, `SUPER_ADMIN`, sin step-up (no es dinero):
- `POST /support-channels` (crear, `isActive: false` por defecto)
- `PATCH /support-channels/:id` (editar `handle`, o `isActive: true` — activar desactiva a los demás atómicamente)
- `DELETE /support-channels/:id`
- `GET /support-channels` (listar todos, panel admin)

Público, sin autenticación:
- `GET /public/support-channel` → `{ type, handle, link }` si hay uno activo, `null` si no hay ninguno.

### 4.4 Frontend

- Pantalla nueva `SupportChannelsScreen` (Super Admin), mismo patrón visual que `UsersScreen` de Módulo 1: tabla + formulario de alta, toggle de activo/inactivo por fila.
- `PublicShell`: botón "Contactar soporte" (visible en todas las pantallas públicas, ya que envuelve a todas) — oculto si no hay canal activo, enlaza a `link` en una pestaña nueva si lo hay.

---

## 5. Seguridad

- Step-up 2FA (mismo patrón: `StepUpGuard` + `POST /auth/step-up/verify`, token de un solo uso, TTL 2 min) en: agregar wallet, activar wallet (del historial), registrar entrega de premio. **No** en: editar label de wallet, CRUD de canales de soporte, listados de solo lectura.
- Notificación de seguridad (`NotificationPort.sendSecurityAlert`, reutilizando el tipo `RECEIVING_WALLET_CHANGED` ya existente) en toda acción que cambia cuál wallet está activa — agregar+activar o reactivar una del historial, ambas se tratan igual a efectos de alerta.
- `AuditLog` inmutable en toda acción de escritura de este módulo: `EVENT_RECEIVING_WALLET_CHANGED` (reutilizada), `EVENT_RECEIVING_WALLET_LABEL_UPDATED` (nueva), `PRIZE_DELIVERY_REGISTERED` (nueva). Las acciones de `SupportChannel` también auditan (`SUPPORT_CHANNEL_CREATED`, `SUPPORT_CHANNEL_UPDATED`, `SUPPORT_CHANNEL_DELETED`) por consistencia con el resto del proyecto, aunque no manejen dinero.
- Wiring de módulo: el nuevo `PrizesModule` (o el nombre que se defina en la tarea de estructura de archivos) debe importar `AuthModule` y **re-declarar `StepUpGuard` como provider propio** — gotcha de NestJS ya documentado y repetido en `PaymentsModule` y `LotteryModule`, se repite aquí por consistencia, no por descuido.

---

## 6. Testing

- **Unit (Jest)**: casos de uso de wallets (transacción atómica activar/desactivar, rechazo de dirección inválida, 404 en wallet ajena), `RegisterPrizeDeliveryUseCase` (404/409/400, auditoría con metadata completa), `buildSupportLink` (casos WhatsApp/Telegram).
- **Integración (Postgres real)**: el índice único parcial de `EventReceivingWallet` — intento de forzar dos filas activas simultáneas debe fallar a nivel de DB, no solo de aplicación (verificación adversarial real, mismo criterio que la prueba de concurrencia de Módulo 5).
- **e2e (supertest)**: step-up obligatorio real en agregar/activar wallet y en registrar entrega (401 sin `stepUpToken` válido), 409 en entrega duplicada, canal de soporte público sin autenticación.
- **Frontend (Vitest+RTL)**: flujo completo de agregar wallet con step-up, activar una del historial, registrar entrega con step-up, CRUD de canales, botón de soporte condicional en `PublicShell`.

Regresión completa después de cada tarea, mismo patrón que Módulos 2-5.
