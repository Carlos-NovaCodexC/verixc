# Módulo 4: Pagos y validación blockchain — Diseño

- **Fecha:** 2026-07-29
- **Estado:** Aprobado — listo para `writing-plans`
- **Módulo:** 4 de 10 (ver CLAUDE.md, sección 7 — orden de construcción)
- **Depende de:** Módulo 1 (`StepUpGuard`/`StepUpAuthUseCase`, `AuditLog`, `ResendNotificationAdapter`, `ThrottlerModule`, roles), Módulo 2 (`Campaign.currency`, `Event`), Módulo 3 (`Order`/`OrderStatus` con los 7 estados ya reservados en el enum, `OrderConfirmationScreen`, patrón de `accessToken`)
- **Módulos futuros que dependen de este:** 5 (motor de sorteo reutiliza el cliente RPC dual y el mecanismo de finalidad de bloque construidos aquí), 6 (historial de wallets extiende la wallet simple de este módulo), 7 (auditoría pública incluye el detalle de validación de pago)

## 1. Objetivo del módulo

Cierra el ciclo de vida de una orden reservada: el participante envía el hash de su transacción on-chain, el sistema lo valida automáticamente contra BNB Smart Chain, y decide si la orden queda `APROBADA`, `RECHAZADA`, o pasa a revisión humana (`REQUIERE_REVISION`). Incluye:

- Envío del hash de pago desde la misma pantalla de confirmación de orden ya existente (Módulo 3).
- Validación on-chain: existencia y finalidad de la transacción, wallet destino correcta, token correcto (USDT/USDC BEP20), monto correcto, hash no reutilizado.
- Motor RPC dual (Ankr primario, Chainstack respaldo, comparación cruzada) — se construye aquí y lo reutilizará el motor de sorteo de Módulo 5.
- Wallet receptora simple por evento, protegida con step-up auth (2FA) y notificación automática en cada cambio, incluida la primera asignación.
- Cola de revisión para Operador/Super Admin: decisión manual en los casos que el sistema no puede resolver solo, con capacidad de *override* sobre decisiones automáticas.

Fuera de este objetivo: motor de sorteo (Módulo 5), historial completo de wallets con múltiples direcciones por campaña (Módulo 6), PDF/hash SHA256 y auditoría pública (Módulo 7). Ver sección 9.

## 2. Contexto relevante

- VERIXC.docx secciones 13-17 definen el flujo de pago: el participante paga on-chain fuera de la plataforma y luego reporta el hash de su transacción; VERIXC nunca inicia ni firma transacciones, solo las verifica.
- CLAUDE.md sección 5 fija reglas cerradas, no modificables sin aprobación explícita: el backend nunca almacena ni necesita claves privadas de tesorería; validaciones estrictas de hash único, wallet correcta, token correcto, monto correcto, transacción confirmada; Ankr primario + Chainstack de respaldo con comparación cruzada; el motor de sorteo (Módulo 5) solo actúa sobre bloques con finalidad nativa de BSC, nunca un número arbitrario de confirmaciones.
- Módulo 3 ya dejó reservados en el enum `OrderStatus` los 4 estados que este módulo implementa: `PAGO_EN_VERIFICACION`, `APROBADA`, `RECHAZADA`, `REQUIERE_REVISION` — sin necesitar otra migración de enum.
- `Order` ya tiene `unitPrice`/`totalValue`/`currency` como snapshot al momento de la reserva (Módulo 3), y `Campaign.currency` es un solo valor por campaña (`USDT_BEP20` o `USDC_BEP20`) — el token esperado para una orden ya está determinado por los datos existentes, sin campo nuevo.
- No existe ningún campo de wallet en el modelo de datos actual (confirmado por inspección directa del schema) — es terreno completamente nuevo de este módulo.
- Ya existe infraestructura reutilizable de Módulo 1: `StepUpGuard` + `StepUpAuthUseCase` (`POST /auth/step-up/verify` con código TOTP, devuelve un `stepUpToken` de un solo uso válido 2 minutos), `ResendNotificationAdapter`/`NotificationPort` (alertas por email al Super Admin), `RecordAuditEventUseCase` (log interno inmutable).

## 3. Decisiones tomadas con el usuario (umbral de la sección 3 de CLAUDE.md)

| Decisión | Opción elegida |
|---|---|
| Dónde vive la wallet receptora y si aplica step-up ya en M4 | `Event.receivingWalletAddress`, con step-up auth (2FA) y notificación automática ya exigidos en Módulo 4, incluida la primera asignación — no se difiere a Módulo 6. |
| Criterio de firmeza de una transacción para validar un pago, sin reabrir la regla de finalidad del Módulo 5 | El mismo mecanismo de finalidad nativa de BSC que usará el motor de sorteo — un solo concepto de "firme" en todo el sistema, construido una vez en este módulo. |
| Cuándo se consulta Chainstack respecto a Ankr | Cross-check en paralelo en **cada** validación (no solo failover puro) — ambos proveedores se consultan siempre que sea posible, tal como pide CLAUDE.md §5 literalmente; al correr en paralelo no hay penalidad de latencia. |
| Wallet de testnet con fondos para el checkpoint manual | El usuario ya cuenta con una wallet de BSC Testnet fondeada — sin bloqueo, se usa directamente al llegar al checkpoint (sección 10). |
| Protección anti-abuso del endpoint público de envío de hash | Dos capas: rate limiting por IP (`ThrottlerGuard`, mismo mecanismo de Módulo 3) + límite de 5 intentos por orden (`Order.paymentSubmissionAttempts`), sin CAPTCHA — el recurso protegido no es creación (ya pasó por CAPTCHA en Módulo 3), es hostigamiento de una orden puntual, que el límite por orden cubre mejor. |
| Caso: ambos proveedores RPC coinciden en que la transacción es válida y el monto correcto, pero la wallet destino no coincide con `Event.receivingWalletAddress` | Rechazo automático explícito (`RECHAZADA`), no `REQUIERE_REVISION` ni ningún otro camino por defecto — el dinero nunca llegó a la tesorería de la campaña, no hay ambigüedad que amerite juicio humano (a diferencia de un monto insuficiente, donde el dinero sí llegó a la wallet correcta). Mismo tratamiento para token/contrato incorrecto. |
| Origen de los decimales de USDT/USDC BEP20 usados para validar montos | Verificados contra BscScan en mainnet (18 en ambos, confirmado directamente en la página del contrato — ver sección 7), pero **no hardcodeados**: se leen on-chain vía `decimals()` y se cachean, porque BSC Testnet no tiene un contrato único oficial (se hallaron 6+ despliegues "USDT" distintos e independientes) y no hay garantía de que el que se use en el checkpoint también sea 18. |

Todas las demás decisiones de este documento son internas, reversibles, y sin impacto en seguridad/dinero/datos públicos — decididas directamente y documentadas con su razonamiento breve a continuación.

## 4. Modelo de datos (Prisma)

**Extensión aditiva a `Event`** (nullable, sin default — no reabre Módulo 2/3, no requiere migración destructiva):

```prisma
model Event {
  // ...campos existentes sin cambios...
  receivingWalletAddress String? // dirección pública BEP20; requerida para pasar a ACTIVA (ver sección 5)
}
```

**Extensión aditiva a `Order`** (todos nullable hasta que el participante envía su hash):

```prisma
model Order {
  // ...campos existentes sin cambios...
  paymentTxHash             String?   @unique  // unicidad global, no solo por evento
  paymentTokenContract      String?             // dirección del contrato detectado on-chain
  paymentAmountReceived     Decimal?  @db.Decimal(18, 6)
  paymentBlockNumber        BigInt?
  paymentSubmittedAt        DateTime?
  paymentValidatedAt        DateTime?
  paymentSubmissionAttempts Int       @default(0)
  staffReviewNote           String?             // motivo visible al participante en un override manual
}
```

Decisiones internas documentadas:

- `paymentTxHash` con `@unique` a nivel de columna es la fuente de verdad de "hash no usado antes" — no una comprobación aplicativa que pueda tener una condición de carrera; el propio Postgres rechaza el segundo `INSERT`/`UPDATE` con el mismo hash.
- No se agrega una tabla nueva para el detalle de la validación on-chain (bloque comparado, discrepancia entre Ankr/Chainstack, etc.) — ese detalle vive en el `AuditLog` inmutable ya existente (`metadata: Json`), igual que el resto de mutaciones del sistema. Evita una tabla nueva solo para trazabilidad que el audit log ya cubre.
- `paymentBlockNumber` es `BigInt` (no `Int`) — los números de bloque de una cadena en producción durante años pueden superar el rango de un entero de 32 bits; `BigInt` de Postgres/Prisma lo cubre sin necesidad de revisarlo más adelante.
- `paymentSubmissionAttempts` se incrementa en cada envío que pase la validación de formato del hash (66 caracteres hex con prefijo `0x`) — un hash mal formado se rechaza en el DTO (400) antes de contar como intento, para no penalizar errores de tipeo del participante.
- Sin campo para "motivo de rechazo automático" separado de `staffReviewNote` — los mensajes de rechazo automático (hash duplicado, wallet incorrecta, token incorrecto, monto insuficiente) son deterministas a partir del `OrderStatus` y del resultado de validación ya guardado (`paymentTokenContract`, `paymentAmountReceived`), así que el frontend los deriva con `copy.ts` en vez de guardar un string libre por cada rechazo automático. `staffReviewNote` es solo para cuando un humano interviene con una razón que no es deducible del estado.

## 5. Backend — arquitectura

Nuevo módulo NestJS `apps/api/src/modules/payments/`, mismo patrón por capas de Módulos 2/3. Depende de `orders` (mutan `Order`) y `campaigns` (leen/mutan `Event.receivingWalletAddress`).

```
domain/
  payment-validation-result.ts  — tipo de resultado puro: "aprobado" | "rechazado" | "requiere-revision" |
                                   "pendiente-finalidad", con el motivo tipado (no string libre)
  token-registry.ts             — mapeo CampaignCurrency -> { contractAddress } por red
                                   (mainnet/testnet vía variable de entorno, ver sección 7). Los
                                   decimales NO se hardcodean: se leen on-chain vía decimals()
                                   (ABI estándar ERC20/BEP20) la primera vez que se usa cada
                                   contrato, y se cachean en memoria — ver sección 7 para el porqué.
application/
  submit-payment-hash.use-case.ts   — caso de uso crítico, orquesta todo el flujo síncrono (ver abajo)
  set-receiving-wallet.use-case.ts  — protegido por StepUpGuard a nivel de controller, con notificación
  review-payment.use-case.ts        — override manual de Operador/Super Admin (aprobar/rechazar con nota)
  list-payment-review-queue.use-case.ts — REQUIERE_REVISION + RECHAZADA (últimos 30 días) +
                                   PAGO_EN_VERIFICACION atascadas (>10 min) — ver sección 6
infrastructure/
  bsc-rpc.client.ts              — cliente dual Ankr/Chainstack, ver snippet abajo
  prisma-payment.repository.ts   — persistencia de los campos de pago en Order (transaccional)
presentation/
  payments.controller.ts         — endpoints públicos + admin de este módulo
payments.module.ts
```

**Regla de dominio nueva en `campaigns` (Módulo 2):** un evento no puede transicionar `BORRADOR → ACTIVA` si `receivingWalletAddress` es `null` — se agrega como chequeo adicional en `change-event-status.use-case.ts`, junto a `canTransitionEventStatus`.

**`BscRpcClient.getConfirmedTransfer(txHash)`** — cliente dual con cross-check en paralelo:

```ts
async getConfirmedTransfer(txHash: string): Promise<TransferLookupResult> {
  const [ankrResult, chainstackResult] = await Promise.allSettled([
    this.queryProvider(this.ankrProvider, txHash),
    this.queryProvider(this.chainstackProvider, txHash),
  ]);

  const ankr = ankrResult.status === "fulfilled" ? ankrResult.value : null;
  const chainstack = chainstackResult.status === "fulfilled" ? chainstackResult.value : null;

  if (!ankr && !chainstack) {
    throw new ServiceUnavailableException("no se pudo consultar la blockchain, intenta de nuevo");
  }

  const primary = ankr ?? chainstack!;
  if (ankr && chainstack && !transfersMatch(ankr, chainstack)) {
    return { kind: "anomaly", ankr, chainstack };
  }

  if (!primary.found) return { kind: "not-found" };
  if (!primary.blockIsFinal) return { kind: "pending-finality" };

  return {
    kind: "confirmed",
    blockNumber: primary.blockNumber,
    to: primary.to,
    tokenContract: primary.tokenContract,
    amount: primary.amount, // ya normalizado a unidades decimales del token, no wei
  };
}
```

`queryProvider` hace `eth_getTransactionReceipt`, decodifica el log del evento `Transfer` del contrato ERC20/BEP20 (`to`, `value`) del recibo, y separadamente confirma la finalidad de ese bloque contra el endpoint de finalidad nativo de BSC (mismo mecanismo — no un número fijo de confirmaciones). `transfersMatch` compara bloque, `to`, `tokenContract`, y `amount` con igualdad exacta; cualquier diferencia es la anomalía de la sección 3.

**`submit-payment-hash.use-case.ts` — orden de evaluación** (cada paso corta el flujo si falla):

1. La orden existe (por `accessToken`) y su estado permite envío: `RESERVADA`, `RECHAZADA`, o `REQUIERE_REVISION` (no `APROBADA`/`CANCELADA`/`EXPIRADA`/`PAGO_EN_VERIFICACION`).
2. `paymentSubmissionAttempts < 5` — si no, rechazo con mensaje de contactar soporte, sin gastar una llamada RPC.
3. Formato del hash válido (66 chars hex `0x...`).
4. Persistir el intento: `status = PAGO_EN_VERIFICACION`, `paymentTxHash`, `paymentSubmittedAt`, incrementar `paymentSubmissionAttempts` — **antes** de llamar a `BscRpcClient`, así un crash a mitad de la validación deja la orden visiblemente "a medio verificar" en vez de revertir en silencio.
5. `BscRpcClient.getConfirmedTransfer(hash)`:
   - `not-found` o `pending-finality` → la orden permanece en `PAGO_EN_VERIFICACION`, respuesta indica "aún no confirmado, puedes reintentar más tarde" (no consume un intento adicional al reintentar consultar el mismo hash — solo el *envío* de un hash nuevo o distinto cuenta como intento).
   - `anomaly` → `REQUIERE_REVISION`, detalle de la discrepancia solo en `AuditLog` (no visible al participante).
   - `confirmed` → continúa a los chequeos 6-8.
6. `to === Event.receivingWalletAddress` → si no, `RECHAZADA` ("el pago no se envió a la wallet correcta").
7. `tokenContract === TokenRegistry[order.currency].contractAddress` → si no, `RECHAZADA` ("el token enviado no corresponde al de este evento").
8. `amount` vs. `order.totalValue`: exacto → `APROBADA`; insuficiente → `REQUIERE_REVISION` ("contacta soporte"); excedente → `APROBADA` + aviso de posible devolución del excedente.

Cada transición final (`APROBADA`/`RECHAZADA`/`REQUIERE_REVISION`) actualiza `paymentValidatedAt`, `paymentAmountReceived`, `paymentTokenContract`, `paymentBlockNumber`, y registra en `AuditLog` (`PAYMENT_VALIDATED`, con el resultado y motivo).

**`set-receiving-wallet.use-case.ts`:** valida formato de dirección BEP20 (checksum EIP-55), actualiza `Event.receivingWalletAddress`, registra `AuditLog` (`EVENT_RECEIVING_WALLET_CHANGED`, valor anterior/nuevo, actor, IP), y envía notificación vía `NotificationPort` — se extiende `SecurityAlertEvent` (Módulo 1) con una variante nueva:

```ts
export type SecurityAlertEvent =
  | { type: "BACKUP_CODE_USED"; userEmail: string; occurredAt: Date }
  | { type: "REFRESH_TOKEN_REUSE_DETECTED"; userEmail: string; occurredAt: Date }
  | { type: "RECEIVING_WALLET_CHANGED"; userEmail: string; occurredAt: Date;
      eventId: string; eventName: string; previousAddress: string | null; newAddress: string };
```

**`review-payment.use-case.ts`:** Operador o Super Admin, transición manual desde cualquier estado (`REQUIERE_REVISION`, `RECHAZADA`, o incluso `PAGO_EN_VERIFICACION` atascada) a `APROBADA` o `RECHAZADA`, con `staffReviewNote` obligatoria al rechazar, opcional al aprobar. Registra `AuditLog` (`PAYMENT_MANUALLY_REVIEWED`, actor, estado anterior/nuevo, nota).

**Endpoints:**
- `POST /orders/:accessToken/payment` — público, sin auth, `ThrottlerGuard` propio (5/min por IP), body `{ txHash }`.
- `PATCH /campaigns/:campaignId/events/:eventId/receiving-wallet` — `SUPER_ADMIN`, `@UseGuards(JwtAuthGuard, RolesGuard, StepUpGuard)`, body `{ stepUpToken, receivingWalletAddress }`.
- `GET /payments/review-queue` — `SUPER_ADMIN` + `OPERATOR`.
- `PATCH /orders/:id/payment-review` — `SUPER_ADMIN` + `OPERATOR`, body `{ decision: "APROBADA" | "RECHAZADA", note? }`.

## 6. Frontend — pantallas

**`OrderConfirmationScreen`** (Módulo 3, extendida): cuando `status` es `RESERVADA`, `RECHAZADA`, o `REQUIERE_REVISION`, se muestra un formulario de un solo campo (hash de transacción) + botón "Enviar comprobante"; el mensaje de estado ya existente se adapta al resultado (aprobado, rechazado con motivo — automático o `staffReviewNote` si fue override manual —, en revisión con "contacta soporte", o aviso de excedente cuando aplica). Mientras la request está en curso (la validación es síncrona, puede tardar unos segundos) el botón queda deshabilitado con texto de progreso — mismo patrón ya usado en `saveMutation.isPending` de otras pantallas.

**`EventFormScreen`** (Módulo 2, extendida): campo de wallet receptora. Como el endpoint dedicado (`PATCH .../receiving-wallet`) requiere un `eventId` ya existente, el campo aparece deshabilitado (con nota "guarda el evento primero") en el formulario de **creación**, hasta que el primer guardado exitoso devuelve un `eventId` — a partir de ahí se habilita igual que en edición. Guardar ese campo específico dispara un flujo de step-up (modal pidiendo el código TOTP actual, reutilizando el mismo patrón visual de `VerifyTotpScreen`) que llama a `POST /auth/step-up/verify`, y solo si eso responde con `stepUpToken` se llama al endpoint dedicado. El resto de los campos del evento se guardan por el `PATCH` general existente, sin step-up adicional.

**`PaymentsReviewScreen`** (nueva, `/pagos/revision`, `SUPER_ADMIN` + `OPERATOR`): tres secciones (`REQUIERE_REVISION`, `RECHAZADA` de los últimos 30 días, `PAGO_EN_VERIFICACION` atascadas por más de 10 minutos) desde `GET /payments/review-queue`. Cada fila muestra hash, wallet/token/monto detectado vs. esperado, y el detalle de anomalía si la hubo (leído del `AuditLog` vía el mismo endpoint). Botones "Aprobar"/"Rechazar" (nota obligatoria al rechazar) llaman a `PATCH /orders/:id/payment-review`. Pantalla de listado sin lógica de validación propia — revisión simple (CLAUDE.md §2.1).

## 7. Infraestructura

Nueva dependencia npm en `apps/api`: `ethers` (v6) — cliente RPC/decodificación de logs ERC20, sin costo, mismo criterio que Turnstile/Resend en módulos anteriores (librería, no servicio pago).

Variables de entorno nuevas (`.env.example`):
- `BSC_RPC_ANKR_URL` — endpoint RPC primario.
- `BSC_RPC_CHAINSTACK_URL` — endpoint RPC de respaldo.
- `BSC_NETWORK` — `mainnet` | `testnet`, selecciona qué mapa de contratos usar.
- `BSC_USDT_CONTRACT_ADDRESS_MAINNET=0x55d398326f99059fF775485246999027B3197955` (Binance-Peg BSC-USD — verificado directamente contra BscScan, ver nota abajo).
- `BSC_USDC_CONTRACT_ADDRESS_MAINNET=0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d` (Binance-Peg USD Coin — verificado directamente contra BscScan, ver nota abajo).
- `BSC_USDT_CONTRACT_ADDRESS_TESTNET` / `BSC_USDC_CONTRACT_ADDRESS_TESTNET` — vacías en `.env.example`, a completar antes del checkpoint (sección 10) con el contrato real de la wallet de prueba del usuario. **A diferencia de mainnet, BSC Testnet no tiene un contrato oficial único de USDT/USDC** — existen múltiples despliegues de prueba independientes con distinto `totalSupply` y potencialmente distintos decimales (hallazgo confirmado por búsqueda directa en `testnet.bscscan.com`: al menos 6 contratos BEP-20 llamados "USDT" en testnet, de proyectos distintos, ninguno oficial).

**Decimales — verificados contra BscScan, no asumidos (petición explícita del usuario):**
- Mainnet USDT (`0x55d398...97955`): página del contrato indica "18 Decimals", `decimals()` devuelve `0x12` (hex de 18) — verificado 2026-07-29.
- Mainnet USDC (`0x8AC76a...d580d`): página del contrato indica "Token Contract (WITH 18 Decimals)" — verificado 2026-07-29.
- Testnet: **no se asume ningún valor fijo**, precisamente porque no hay un contrato único que verificar. `token-registry.ts` no hardcodea decimales en ningún caso (ni mainnet ni testnet) — llama a `decimals()` (función estándar del ABI ERC20/BEP20) sobre el contrato configurado la primera vez que se usa y cachea el resultado en memoria. Es la única forma de que el sistema sea correcto automáticamente sin importar qué contrato de prueba termine usándose en testnet, y sigue siendo correcto en mainnet (ya verificado en 18 para ambos tokens). La tarea de implementación de `token-registry.ts` debe dejar esta verificación (direcciones exactas + resultado) documentada como comentario en el propio código, no solo en este spec.

Sin cambios de infraestructura Docker — el flujo es síncrono dentro del proceso `api` existente, no requiere worker ni cola nueva.

## 8. Testing

TDD real (rojo→verde), mismo estándar de Módulos 1-3. Por CLAUDE.md sección 2.1: rigor máximo (revisión doble + verificación adversarial ejecutando el sistema real) en prácticamente todo este módulo — validación de hash/wallet/token/monto, el cliente RPC dual, y el cambio de wallet receptora —; revisión simple (una sola ronda, ejecutando el sistema real) solo en `PaymentsReviewScreen` (listado sin lógica de validación propia).

- **Unit (dominio):** `token-registry` (mapeo correcto por `currency`/red), función pura que decide el resultado de validación a partir de un `TransferLookupResult` + datos de la orden (las 8 reglas de la sección 5, cada combinación con su propio caso — incluida la tabla completa: hash duplicado, wallet incorrecta, token incorrecto, monto exacto/insuficiente/excedente, anomalía de proveedores, pendiente de finalidad).
- **Unit (casos de uso):** `BscRpcClient` mockeado — sin esto, los tests dependerían de red real hacia BSC, imposible de ejecutar en CI de forma determinista. Casos: límite de 5 intentos alcanzado, hash mal formado no cuenta como intento, reenvío permitido desde `RECHAZADA`/`REQUIERE_REVISION` pero no desde `APROBADA`/`CANCELADA`/`EXPIRADA`, `set-receiving-wallet` bloqueado sin `stepUpToken` válido, notificación disparada en cada cambio de wallet (incluida la primera asignación), `review-payment` con nota obligatoria al rechazar.
- **Integración:** `PrismaPaymentRepository` — transición de estado + campos de pago persistidos atómicamente, el `@unique` de `paymentTxHash` realmente rechaza un segundo uso del mismo hash entre órdenes distintas (no solo dentro de la misma orden).
- **E2E backend (HTTP real, RPC mockeado a nivel de red):** camino feliz completo (crear orden → enviar hash válido → `APROBADA`), hash duplicado entre dos órdenes distintas, wallet incorrecta → `RECHAZADA`, monto insuficiente → `REQUIERE_REVISION`, monto excedente → `APROBADA` con aviso, límite de intentos por orden, throttle por IP, `403` para roles no autorizados en `receiving-wallet` y `payment-review`, cola de revisión devuelve exactamente los 3 grupos esperados.
- **Playwright e2e:** envío de hash desde `OrderConfirmationScreen` contra el backend con `BscRpcClient` mockeado (mismo principio que Turnstile en Módulo 3 — nunca contra RPC real ni testnet real en CI), flujo de step-up al configurar la wallet en `EventFormScreen`.
- **Checkpoint de validación manual (CLAUDE.md sección 9, CERRADO) — el más exigente hasta ahora:** contra BSC Testnet real, con la wallet ya fondeada del usuario (sección 3). Casos obligatorios antes de cerrar el módulo: pago correcto exacto (→ `APROBADA`), pago insuficiente (→ `REQUIERE_REVISION`), pago excedente (→ `APROBADA` con aviso), hash duplicado (segundo intento con el mismo hash → rechazo automático), wallet incorrecta (enviar a una dirección distinta → `RECHAZADA`), y confirmar que el cambio de wallet receptora exige el código 2FA real y dispara el email de notificación real.

## 9. Explícitamente fuera de alcance de este módulo

- Motor de sorteo (consulta de bloque para el resultado, SHA256, determinación de ganador) — Módulo 5, aunque reutiliza el cliente RPC dual y el mecanismo de finalidad construidos aquí.
- Historial de múltiples wallets receptoras por campaña/evento, rotación con justificación — Módulo 6; aquí solo hay una dirección vigente por evento, sin historial de valores anteriores más allá de lo que ya queda en `AuditLog`.
- PDF oficial + hash SHA256, módulo de auditoría pública — Módulo 7.
- Reembolso real del excedente al participante — este módulo solo muestra el aviso de que puede haber excedente; el mecanismo de devolución (quién lo ejecuta, cómo) no está definido en VERIXC.docx §13-17 para este módulo y no se inventa aquí.
- Notificación al participante (WhatsApp/email) sobre el resultado de su pago — mismo criterio que Módulo 3: no está en el alcance descrito, el participante se entera consultando `OrderConfirmationScreen`.
- Soporte de tokens o redes distintas a USDT/USDC BEP20 sobre BNB Smart Chain.

## 10. Checkpoint de validación

Este módulo cae dentro del checkpoint de validación manual obligatoria de CLAUDE.md sección 9 (CERRADO, no modificable sin aprobación) — el más exigente de los tres módulos que lo requieren, porque valida dinero real (en testnet) contra la blockchain real, no solo el ciclo de vida interno de una orden. Un test automatizado en verde no es criterio suficiente: antes de dar el módulo por cerrado, el usuario debe ejecutar personalmente en BSC Testnet los seis casos listados en la sección 8 (pago correcto, insuficiente, excedente, hash duplicado, wallet incorrecta, cambio de wallet con 2FA real) y confirmar que el resultado en cada caso coincide con lo diseñado en la sección 5.
