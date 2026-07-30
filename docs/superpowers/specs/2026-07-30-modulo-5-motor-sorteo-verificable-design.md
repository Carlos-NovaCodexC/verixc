# Módulo 5: Motor de sorteo verificable — Diseño

- **Fecha:** 2026-07-30
- **Estado:** Aprobado — listo para `writing-plans`
- **Módulo:** 5 de 10 (ver CLAUDE.md, sección 7 — orden de construcción)
- **Depende de:** Módulo 1 (`StepUpGuard`/`StepUpAuthUseCase`, `AuditLog`, roles), Módulo 2 (`Event`/`Campaign`, `EventStatus`/`canTransitionEventStatus`, `ChangeEventStatusUseCase`), Módulo 3 (`Order`/`OrderNumber`, patrón de scheduler de `ExpireOrdersScheduler`), Módulo 4 (`BscRpcClient`/`BscProviderClient`, mecanismo de finalidad nativa de BSC, `Order.status === "APROBADA"`)
- **Módulos futuros que dependen de este:** 6 (Entrega de premios — consume `EventDraw`/`EventDrawWinner` para saber a quién contactar y con qué evidencia), 7 (Auditoría pública — expone `EventDraw` + el detalle de `AuditLog` vía la API pública de verificación), 9 (Analíticas — puede usar `EventDraw` para métricas de sorteos)

## 1. Objetivo del módulo

Cuando llega `eventDate` de un evento activo, el sistema determina automáticamente el número ganador de forma verificable, y lo enlaza con las órdenes que efectivamente lo compraron:

- **Selección BLOCKCHAIN** (automática): consulta el último bloque finalizado de BSC (mismo mecanismo de finalidad del Módulo 4, mismo cliente RPC dual Ankr/Chainstack con cross-check), calcula el número ganador con una fórmula determinística y pública (`SHA256(hash_del_bloque + id_evento) mod 10^digitCount`), y lo enlaza con las órdenes `APROBADA` que lo compraron.
- **Selección LOTTERY** (manual, agregada en este brainstorming a pedido explícito del usuario): un Super Admin registra el número ganador de una lotería oficial externa, protegido con step-up 2FA (mismo criterio que el cambio de wallet receptora), y el sistema hace el mismo enlace con las órdenes que lo compraron.
- **Sin coincidencia** (solo BLOCKCHAIN): si el número calculado no fue comprado por nadie, se publica "no hay ganador" y se reintenta a los 20 minutos con un bloque nuevo — indefinidamente, hasta encontrar ganador (VERIXC.docx §18, texto literal, sin excepciones).
- **Múltiples ganadores**: si `maxBuyersPerNumber > 1` y varias órdenes compraron el número ganador, todas quedan registradas como ganadoras — resuelve la nota pendiente del Módulo 3.
- Toda la evidencia (bloque, hash, fórmula, resultado, intentos fallidos) queda persistida de forma consultable y en el log de auditoría inmutable, lista para que el Módulo 7 la exponga públicamente sin retrabajo.

Fuera de este objetivo: UI pública de verificación (Módulo 7), cálculo y entrega del monto de premio (Módulo 6), PDF oficial + su propio SHA256 (Módulo 7 — distinto del SHA256 del bloque que sí calcula este módulo). Ver sección 9.

## 2. Contexto relevante

- VERIXC.docx §18 ("GANADORES SIN COINCIDENCIA"), texto completo verificado directamente en el documento (no de memoria, extraído con `textutil`): *"Si el número ganador no fue comprado: el sistema publica 'No existe ganador para este evento. Se realizará una nueva búsqueda en 20 minutos.' A los 20 minutos: se utiliza un nuevo bloque. El proceso se repite hasta encontrar ganador. Todo queda registrado en auditoría."* No hay ningún límite de tiempo ni de intentos en ninguna parte del documento (se buscó explícitamente "cancelar", "desierto", "límite", "caduca" — sin resultados).
- CLAUDE.md §5 fija como regla cerrada, no modificable sin aprobación explícita: el motor de sorteo solo actúa sobre bloques finalizados según el mecanismo nativo de BSC, nunca un número arbitrario de confirmaciones — mecanismo ya construido en Módulo 4 (`provider.getBlock("finalized")`), este módulo lo reutiliza.
- `BscRpcClient`/`BscProviderClient` (Módulo 4) hoy solo saben buscar una transacción específica por hash (`getConfirmedTransfer`/`getTransfer`) — no tienen forma de pedir "el último bloque finalizado" en sí, que es lo que este módulo necesita. Se extienden, no se reconstruyen.
- `PaymentsModule` no exporta `BscRpcClient` hoy (confirmado por inspección directa — no tiene bloque `exports`), es privado al módulo. Se agrega `exports: [BscRpcClient]`.
- `ExpireOrdersScheduler` (Módulo 3) es el precedente directo de scheduler: `@Cron` de `@nestjs/schedule`, delega a un use-case, sin aislamiento de errores por ítem dentro del batch. Este módulo reutiliza el mismo mecanismo de cron pero **sí** aísla errores por evento (ver sección 5) dado el mayor riesgo.
- `reserveOrder` (Módulo 3) usa `pg_advisory_xact_lock` dentro de una transacción para concurrencia seguridad — no aplica igual aquí porque el trabajo del sorteo incluye llamadas RPC reales (mantener una transacción de DB abierta durante una llamada de red es mala práctica). Este módulo usa un mecanismo de "claim" optimista distinto (sección 5).
- `Event.selectionMethod` (`BLOCKCHAIN` | `LOTTERY`) ya existe en el schema desde Módulo 2, sin ningún consumidor todavía — es terreno completamente nuevo de este módulo.
- `Event.prizeDescription` es texto libre (ej. "100 USDT"), no hay ningún monto numérico de premio en el schema — confirma que este módulo no puede ni debe calcular una división monetaria del premio (ver decisión en sección 3).
- `EventStatus.FINALIZADA` ya existe en el enum desde Módulo 2 (transición válida `ACTIVA → FINALIZADA`) pero ningún módulo lo dispara todavía — este módulo lo hace por primera vez, al completar un sorteo.

## 3. Decisiones tomadas con el usuario (umbral de la sección 3 de CLAUDE.md)

| Decisión | Opción elegida |
|---|---|
| Alcance de `SelectionMethod.LOTTERY` en este módulo | Se incluye un flujo manual completo (no solo BLOCKCHAIN) — el usuario lo pidió explícitamente como alternativa real del sistema, no diferido a un módulo futuro. |
| Seguridad del registro manual de un resultado LOTTERY | Step-up 2FA obligatorio, mismo patrón exacto que el cambio de wallet receptora (CLAUDE.md §5) — un número ganador incorrecto tiene el mismo peso que una wallet incorrecta: determina quién recibe un premio real. |
| Qué estados de `Order` cuentan como compra válida al momento del sorteo | Únicamente `APROBADA`. Una orden en `PAGO_EN_VERIFICACION` o `REQUIERE_REVISION` al momento del intento se trata igual que "nadie compró ese número" para ese intento — más estricto y verificable, evita el problema de "¿qué pasa si una orden gana y luego es rechazada?", que no tiene regla definida. |
| Límite del módulo respecto a la división de premio | Módulo 5 identifica y marca **todas** las órdenes ganadoras (cuando varias compraron el número por `maxBuyersPerNumber`) — ningún cálculo de monto/porcentaje aquí, eso es Módulo 6 ("Entrega de premios"), que además es el único lugar del sistema con contacto real al ganador. |
| Dónde vive la evidencia y el estado del sorteo | Tabla dedicada `EventDraw` (+ `EventDrawWinner`), no campos sueltos en `Event` ni solo `AuditLog`. Separa el log inmutable (cada intento, incluidos los fallidos) del estado consultable y tipado que necesitará la API pública del Módulo 7 — mismo criterio que ya usa `Order` con sus campos de pago propios, aplicado aquí como tabla separada porque el sorteo es multi-intento por diseño. |
| Evento BLOCKCHAIN que nunca llega a tener ninguna orden `APROBADA` | Reintenta cada 20 minutos para siempre, sin excepción — fiel al texto literal de VERIXC.docx §18, que no contempla ningún límite. Es barato de sostener (el diseño ya salta la llamada RPC cuando no hay ninguna orden aprobada, sección 5). El botón "Cancelar" ya existente en `EventStatus` (Módulo 2, disponible siempre para el Super Admin, independiente del estado del sorteo) es la válvula de escape manual si un evento queda así indefinidamente. |

Todas las demás decisiones de este documento son internas, reversibles, y sin impacto en seguridad/dinero/datos públicos — decididas directamente y documentadas con su razonamiento breve a continuación.

## 4. Modelo de datos (Prisma)

**Tablas nuevas** (aditivo puro, sin tocar `Event`/`Order` salvo la relación inversa de `EventDrawWinner`):

```prisma
enum EventDrawStatus {
  PENDIENTE                // eventDate aún no llega, o llegó pero no corrió el primer intento
  SIN_GANADOR_REINTENTANDO // solo BLOCKCHAIN: al menos un intento sin comprador válido, esperando el próximo
  COMPLETADO               // número final determinado — BLOCKCHAIN con ganador(es), o LOTTERY ya registrado (con 0 o más ganadores)
}

model EventDraw {
  id                String          @id @default(uuid())
  eventId           String          @unique
  event             Event           @relation(fields: [eventId], references: [id], onDelete: Cascade)
  method            SelectionMethod // copiado de Event.selectionMethod al crear la fila — evidencia autocontenida
  status            EventDrawStatus @default(PENDIENTE)

  // BLOCKCHAIN — mientras SIN_GANADOR_REINTENTANDO representan el intento
  // MÁS RECIENTE (exitoso o no: un intento fallido también es evidencia
  // pública real). Al llegar a COMPLETADO representan el intento ganador.
  winningNumber     String?         // ya con ceros a la izquierda (ej. "07")
  blockNumber       BigInt?
  blockHash         String?
  sha256Hash        String?         // el hash SHA256 calculado — verificable independientemente
  attemptCount      Int             @default(0)
  nextAttemptAt     DateTime?

  // LOTTERY — solo se llenan al registrar el resultado manual
  manualReference   String?         // fuente/descripción del resultado oficial, texto libre
  enteredByUserId   String?

  drawnAt           DateTime?       // momento en que status pasó a COMPLETADO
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

Decisiones internas documentadas:

- `EventDrawWinner` es una instantánea inmutable de qué órdenes ganaron en el momento exacto del sorteo — no se deriva dinámicamente de `OrderNumber` en cada consulta, para que la evidencia pública nunca cambie aunque el estado de una orden cambiara después por alguna razón administrativa futura.
- `blockNumber` es `BigInt` (no `Int`), mismo criterio ya usado en `Order.paymentBlockNumber` (Módulo 4) — y aplica la misma lección aprendida en el checkpoint de Módulo 4: cualquier repositorio que lea `EventDraw` debe usar un `select` explícito (nunca un spread crudo de la fila de Prisma) para no repetir el bug de serialización de `BigInt` que rompió `JSON.stringify`.
- `EventDraw` se crea automáticamente (una fila por evento, `status: PENDIENTE`) cuando un evento `BLOCKCHAIN` pasa a `ACTIVA` (extensión de `ChangeEventStatusUseCase`, ver sección 5) — así el mecanismo de "claim" del scheduler (sección 5) nunca tiene que decidir entre crear o actualizar, siempre existe la fila de antemano. Para `LOTTERY` no se crea de antemano — se crea recién al registrar el resultado manual, porque no hay proceso automático que la necesite antes.
- Sin migración de `EventStatus` ni `OrderStatus` — `FINALIZADA` ya existe y es la transición natural al completar un sorteo; ningún estado nuevo de `Order` (una orden ganadora sigue siendo `APROBADA`, la relación con `EventDrawWinner` es lo que la marca como ganadora).

## 5. Backend — arquitectura

Nuevo módulo NestJS `apps/api/src/modules/lottery/`, mismo patrón por capas de los módulos anteriores. Depende de `campaigns` (lee/muta `Event`), `orders` (lee `Order`/`OrderNumber`), y `payments` (reutiliza `BscRpcClient`, ahora exportado).

```
domain/
  draw-formula.ts              — función pura, sin dependencias: computeWinningNumber(blockHash, eventId, digitCount)
  event-draw.repository.ts     — interfaz: claim de intento, lectura/escritura de EventDraw + EventDrawWinner
application/
  run-event-draw.use-case.ts       — orquesta un intento BLOCKCHAIN completo (llamado por el scheduler)
  record-manual-draw-result.use-case.ts — registra un resultado LOTTERY manual (llamado por el controller, con step-up)
  finalize-event-draw.use-case.ts  — lógica COMPARTIDA de cierre: busca órdenes APROBADA con el número dado,
                                      crea EventDrawWinner, marca COMPLETADO, pasa Event a FINALIZADA, audita
infrastructure/
  prisma-event-draw.repository.ts
  event-draw.scheduler.ts          — @Cron(EVERY_MINUTE), mismo patrón que ExpireOrdersScheduler
presentation/
  event-draw.controller.ts         — GET de estado (lectura) + PATCH de registro manual LOTTERY
lottery.module.ts
```

**Extensión del motor RPC (Módulo 4, reutilizado no reconstruido):**

```ts
// bsc-provider.client.ts
export type LatestFinalizedBlockLookup =
  | { available: true; blockNumber: bigint; blockHash: string }
  | { available: false };

export interface BscProviderClient {
  getTransfer(txHash: string, criteria: ExpectedTransferCriteria): Promise<RawTransferLookup>; // ya existe
  getLatestFinalizedBlock(): Promise<LatestFinalizedBlockLookup>; // nuevo
}
```

`EthersBscProviderClient.getLatestFinalizedBlock()` usa `provider.getBlock("finalized")` — el mismo tag nativo que `getTransfer` ya usa para validar finalidad, ahora para obtener el bloque en sí.

```ts
// bsc-rpc.client.ts
export type DrawBlockLookupResult =
  | { kind: "confirmed"; blockNumber: bigint; blockHash: string }
  | { kind: "anomaly"; ankrSummary: string; chainstackSummary: string }
  | { kind: "unavailable" };

async getLatestFinalizedBlockCrossChecked(): Promise<DrawBlockLookupResult> {
  // mismo Promise.allSettled + comparación Ankr/Chainstack que getConfirmedTransfer
}
```

`PaymentsModule` agrega `exports: [BscRpcClient]`; `LotteryModule` lo importa.

**`draw-formula.ts` — función pura:**

```ts
export function computeWinningNumber(blockHash: string, eventId: string, digitCount: number): string {
  const input = blockHash + eventId; // concatenación literal de strings, sin separador
  const digest = crypto.createHash("sha256").update(input).digest("hex");
  const bigInt = BigInt("0x" + digest);
  const modulus = 10n ** BigInt(digitCount);
  return (bigInt % modulus).toString().padStart(digitCount, "0");
}
```

`blockHash` tal como lo devuelve el proveedor RPC (formato `0x`-prefixed, minúsculas), `eventId` el UUID del evento como string — formato de concatenación documentado explícitamente porque cualquier ambigüedad rompe la verificabilidad pública de terceros, que es el principio central del proyecto.

**Concurrencia — "claim" optimista, no lock de larga duración:**

`reserveOrder` usa `pg_advisory_xact_lock` porque todo su trabajo es DB pura; aquí no aplica igual porque el intento incluye llamadas RPC reales, y mantener una transacción abierta durante una llamada de red agota el pool de conexiones y bloquea otras operaciones si la red tarda. En su lugar, un `UPDATE` condicional corto y atómico:

```ts
// EventDrawRepository.claimAttempt(eventId, now): Promise<boolean>
const claimed = await this.prisma.eventDraw.updateMany({
  where: { eventId, status: { in: ["PENDIENTE", "SIN_GANADOR_REINTENTANDO"] }, nextAttemptAt: { lte: now } },
  data: { nextAttemptAt: new Date(now.getTime() + CLAIM_TIMEOUT_MS) }, // 5 min — horizonte de claim temporal
});
return claimed.count === 1;
```

Si el proceso se cae a mitad del intento, el claim expira solo a los 5 minutos y el próximo tick del scheduler lo retoma — autorecuperable, sin locks huérfanos. Todo el trabajo de red ocurre **fuera** de cualquier transacción; el resultado final se persiste en una transacción corta al terminar.

**`RunEventDrawUseCase.execute(eventId)`** (llamado por el scheduler, un evento a la vez):

1. `claimAttempt` — si `false`, no-op (alguien más lo tomó, o no toca todavía).
2. Carga el evento; si ya no es `ACTIVA`, no-op (se canceló mientras tanto).
3. `OrderRepository.existsApprovedByEvent(eventId)` (método nuevo) — si no hay ninguna orden `APROBADA` todavía, se salta la llamada RPC, registra el intento como "sin órdenes aprobadas" (`attemptCount` **no** se incrementa — no fue un intento real de bloque), reprograma `nextAttemptAt = now + 20min`, `status = SIN_GANADOR_REINTENTANDO`.
4. Si hay al menos una orden `APROBADA`: `BscRpcClient.getLatestFinalizedBlockCrossChecked()`.
   - `anomaly` → `AuditLog` (`DRAW_PROVIDER_ANOMALY`, ambos resúmenes), reprograma a los 20 min, `attemptCount` no se incrementa (fallo de infraestructura, no un intento real).
   - `unavailable` → mismo tratamiento, `AuditLog` (`DRAW_RPC_UNAVAILABLE`).
   - `confirmed` → `computeWinningNumber(...)`, busca `OrderNumber` con ese número para el evento, filtra por `Order.status === "APROBADA"`.
     - Ninguna orden → `AuditLog` (`DRAW_NO_WINNER`, con bloque/hash/número calculado como evidencia — esto también es información pública real, aunque nadie ganó), `attemptCount++`, reprograma a los 20 min, `status = SIN_GANADOR_REINTENTANDO`.
     - Una o más → `FinalizeEventDrawUseCase` (ver abajo).

**`FinalizeEventDrawUseCase`** (compartida entre el cierre automático BLOCKCHAIN y el registro manual LOTTERY, para no duplicar lógica): crea una fila `EventDrawWinner` por cada orden ganadora, marca `EventDraw.status = COMPLETADO` + `drawnAt`, actualiza `Event.status = FINALIZADA` directamente vía `EventRepository.update` (sin pasar por `ChangeEventStatusUseCase`, cuya firma actual exige un `actorUserId` humano no nulo — aquí el actor puede ser `null` para el camino automático, mismo patrón que `ExpireOrdersUseCase`), y registra en `AuditLog` (`DRAW_COMPLETED` o `MANUAL_DRAW_RECORDED` según el método) con toda la evidencia, incluyendo **siempre** `metadata.winnersCount` (número entero, incluido `0`) además de `metadata.winnerOrderIds` — explícito y no inferido del largo del arreglo, para que un cierre `LOTTERY` sin ningún comprador del número oficial sea inconfundible en el log frente a un cierre normal con ganadores, sin que un auditor externo tenga que interpretar un arreglo vacío. Aplica igual a `DRAW_COMPLETED` (aunque en BLOCKCHAIN `winnersCount` nunca es `0` — si lo fuera, ese intento se habría registrado como `DRAW_NO_WINNER`, no como un cierre — mantener el campo por consistencia entre ambas acciones de auditoría).

**`EventDrawScheduler`** (`@Cron(CronExpression.EVERY_MINUTE)` — misma cadencia que `ExpireOrdersScheduler`, decisión propia documentada; no confundir con los 20 minutos de reintento, que sí vienen dados por VERIXC.docx):

```ts
@Cron(CronExpression.EVERY_MINUTE)
async sweep(): Promise<void> {
  const candidates = await this.eventRepository.findDueForBlockchainDraw(new Date());
  for (const event of candidates) {
    try {
      await this.runEventDraw.execute(event.id);
    } catch (error) {
      console.error(`Error procesando sorteo del evento ${event.id}:`, error); // aísla por evento
    }
  }
}
```

`EventRepository.findDueForBlockchainDraw(now)` (método nuevo, vive en `campaigns`) devuelve eventos `ACTIVA` + `selectionMethod === "BLOCKCHAIN"` + `eventDate <= now` — **sin** saber nada de `EventDraw` (respeta el límite entre módulos); es `RunEventDrawUseCase` quien decide internamente, vía el claim, si hay trabajo real que hacer ahora mismo. A diferencia de `ExpireOrdersUseCase`, aquí el aislamiento de errores por evento es explícito: un RPC caído en un evento no debe frenar el procesamiento de los demás en el mismo tick.

**Extensión de `ChangeEventStatusUseCase` (Módulo 2):** al transicionar a `ACTIVA` un evento con `selectionMethod === "BLOCKCHAIN"`, crea la fila `EventDraw` (`status: PENDIENTE`, `nextAttemptAt: event.eventDate`) — mismo patrón de "side-effect adicional" que ya usó Módulo 4 para la validación de wallet en este mismo archivo.

**`RecordManualDrawResultUseCase.execute(input)`:**

1. Evento existe, pertenece a la campaña indicada, `selectionMethod === "LOTTERY"`, `status === "ACTIVA"`.
2. `now >= event.eventDate` — no se puede adelantar el resultado antes de la fecha programada (preserva la misma propiedad de equidad de "esperar hasta el momento indicado").
3. `winningNumber` es una cadena de exactamente `digitCount` dígitos.
4. Si ya existe una fila `EventDraw` con `status === "COMPLETADO"` para este evento → `ConflictException` (409) — inmutable una vez registrado, mismo principio que un `paymentTxHash` consumido: un error real se corrige con una acción nueva, no editando la evidencia ya publicada.
5. Si no existe la fila, se crea (`method: "LOTTERY"`).
6. `FinalizeEventDrawUseCase` — incluso si el número oficial no lo compró nadie, igual queda `COMPLETADO` con cero ganadores (a diferencia de BLOCKCHAIN, aquí no existe "reintentar con otro número": el resultado oficial es fijo, no hay nada que reintentar).

**Endpoints:**

- `PATCH /campaigns/:campaignId/events/:eventId/draw/manual` — `SUPER_ADMIN`, `@UseGuards(JwtAuthGuard, RolesGuard, StepUpGuard)`, body `{ stepUpToken, winningNumber, reference }`.
- `GET /campaigns/:campaignId/events/:eventId/draw` — `SUPER_ADMIN` + `OPERATOR`, lectura del estado actual de `EventDraw` (incluye ganadores con datos básicos de su orden) — consumido por la pantalla de detalle de campaña (sección 6) y, más adelante, por el Módulo 7.

## 6. Frontend — pantallas

Sin pantalla pública nueva (el Módulo 7 construye esa UI) — extensión mínima de `CampaignDetailScreen` (ya lista el detalle de eventos de una campaña):

- Evento `LOTTERY`, `ACTIVA`, `eventDate` ya pasada, sin sorteo `COMPLETADO`: botón "Registrar resultado" → formulario (`winningNumber`, `reference`) → modal de step-up 2FA reutilizando el mismo componente visual ya usado en `EventFormScreen` para el cambio de wallet (patrón de `VerifyTotpScreen`).
- Cualquier evento con sorteo `COMPLETADO`: texto de solo lectura "Número ganador: `07` — N ganador(es)" (o "sin ganadores" si el conteo es cero) junto a la fila del evento.
- Evento `BLOCKCHAIN` en `SIN_GANADOR_REINTENTANDO`: texto de solo lectura "Reintentando — próximo intento: `[hora]`" — dato ya disponible vía el endpoint de lectura, costo casi nulo de agregar y da visibilidad administrativa inmediata sin esperar al Módulo 7.

## 7. Infraestructura

Sin cambios — reutiliza `BSC_RPC_ANKR_URL`/`BSC_RPC_CHAINSTACK_URL` ya configuradas en Módulo 4 y `@nestjs/schedule` ya instalado desde Módulo 3. Sin variables de entorno nuevas, sin dependencias npm nuevas.

## 8. Testing

Rigor máximo (CLAUDE.md §2.1) en prácticamente todo el módulo — la fórmula, el motor RPC extendido, el mecanismo de reintento/finalidad, y la concurrencia son el corazón de la integridad verificable del proyecto.

**Unit (Jest, sin red real — mocks a nivel de interfaz/puerto, mismo criterio que Módulo 4):**
- `draw-formula.ts`: casos exhaustivos (hash + eventId + `digitCount` 2/3/4 conocidos → número esperado; casos con ceros a la izquierda; límites del módulo).
- `RunEventDrawUseCase`: claim falla, evento ya no `ACTIVA`, cero órdenes aprobadas (salta RPC), `anomaly`, `unavailable`, sin ganador (reprograma, `attemptCount++`), un ganador, múltiples ganadores (`maxBuyersPerNumber`).
- `RecordManualDrawResultUseCase`: `selectionMethod` incorrecto, evento no `ACTIVA`, antes de `eventDate`, formato de número inválido, ya `COMPLETADO` (409), éxito con ganadores (`AuditLog.metadata.winnersCount` coincide con el conteo real), éxito con cero ganadores (`AuditLog.metadata.winnersCount === 0` explícito, no inferido de `winnerOrderIds.length` — este es el caso que un auditor externo debe poder distinguir sin ambigüedad).
- Extensión de `BscProviderClient`/`BscRpcClient`: mismos mocks a nivel de interfaz que ya usa Módulo 4.

**Integración (Postgres real):**
- `PrismaEventDrawRepository`: incluye un test que reproduce el patrón de fuga de `BigInt` ya conocido en este proyecto (Módulo 4) — confirmar que `blockNumber` nunca rompe `JSON.stringify` en ninguna consulta.
- **Prueba de concurrencia real** (mismo patrón que la ya existente para `reserveOrder` en `prisma-order.repository.integration-spec.ts`): disparar `RunEventDrawUseCase.execute()` N veces en paralelo para el mismo evento, contra Postgres real, y confirmar que solo una ejecución realmente completa el intento — las demás no-op, sin duplicar `EventDrawWinner` ni sobrescribir resultado.

**e2e (supertest, Postgres real, `BscRpcClient` mockeado a nivel de interfaz):**
- `EventDrawController`: 401 sin token, 403 para Operador en el endpoint manual, 409 si ya `COMPLETADO`, 400 formato de número inválido, 409 antes de `eventDate`, exige step-up (mismo patrón de test ya usado para el cambio de wallet).
- Scheduler: smoke test de arranque, sin depender de esperar un tick real.

## 9. Explícitamente fuera de alcance de este módulo

- UI pública de verificación y auditoría (Módulo 7) — este módulo solo genera y persiste la evidencia.
- Cálculo y entrega del monto de premio, contacto con el ganador (Módulo 6 — "Entrega de premios").
- PDF oficial del sorteo y su propio SHA256 (Módulo 7 — distinto del `sha256Hash` del bloque, que sí calcula este módulo).
- Cualquier límite automático de tiempo/intentos para un evento BLOCKCHAIN sin órdenes aprobadas — decisión explícita: reintenta para siempre (sección 3).
- Corrección/reintento de un resultado LOTTERY ya `COMPLETADO` — inmutable; un error real requiere intervención manual fuera de este flujo.
- Analíticas o dashboards de sorteos (Módulo 9).

## 10. Checkpoint de validación manual obligatoria en BSC Testnet (CLAUDE.md §9, junto a Módulos 3 y 4)

No se cierra el módulo solo con automatizados, sin importar cuántos pasen:

1. Crear un evento `BLOCKCHAIN` con `eventDate` ~2-3 minutos en el futuro, comprar y aprobar (flujo real de Módulo 4) una orden para un número específico, esperar a que el scheduler dispare el sorteo real contra BSC Testnet.
2. Recalcular **manualmente**, fuera del sistema (script aparte), el número ganador a partir del bloque/hash reales que VERIXC usó, y confirmar coincidencia exacta con lo persistido — verificación adversarial real de la fórmula, no solo unit tests.
3. Provocar al menos un intento real de "nadie tenía el número" (evento con pocos números comprados) y confirmar que reintenta ~20 minutos después con un bloque distinto, con evidencia de ambos intentos en auditoría.
4. Probar el flujo LOTTERY manual completo con step-up 2FA real.
5. Confirmar que `Event.status` pasa a `FINALIZADA` correctamente al completar, en ambos métodos.

## 11. Addendum (decidido durante el checkpoint manual de la Tarea 13)

Dos ajustes de diseño decididos por el usuario mientras validaba manualmente el flujo LOTTERY en el navegador, antes de cerrar el módulo.

### 11.1 Gap real contra VERIXC.docx §5 (método LOTTERY) — evidencia estructurada

El registro manual de resultado LOTTERY tenía un solo campo de texto libre `reference`/`manualReference`. El spec de VERIXC.docx exige capturar el nombre de la lotería y la URL oficial del resultado como campos estructurados, más una captura de pantalla opcional. `EventDraw.manualReference` se **elimina** (no se conserva como campo legado) y se reemplaza por tres columnas nuevas, todas opcionales a nivel de schema (la obligatoriedad de `lotteryName`/`officialUrl` se aplica en el DTO del endpoint, no en la base de datos):

- `EventDraw.lotteryName String?` — nombre de la lotería que decidió el resultado.
- `EventDraw.officialUrl String?` — URL de la fuente oficial del resultado (validado como URL en el DTO).
- `EventDraw.screenshotUrl String?` — URL de una captura de pantalla subida por el Super Admin como evidencia adicional (opcional). Reutiliza el mismo patrón de `LocalImageStorageService` (Módulo 2, `sharp` para validar/normalizar a webp, límite 2MB) mediante un método nuevo `saveEventDrawScreenshot`, y un endpoint propio `POST /campaigns/:campaignId/events/:eventId/draw/screenshot` (mismo guard que la subida de imagen de campaña: JWT + rol SUPER_ADMIN, **sin** step-up — el step-up sigue protegiendo únicamente el `PATCH .../draw/manual` que fija el resultado).

`FinalizeEventDrawUseCase` recibe estos tres campos en vez de `manualReference`, y los persiste + audita igual que antes (siempre explícitos en `AuditLog.metadata`, incluyendo `null` cuando no aplican — mismo criterio ya usado para `winnersCount`).

### 11.2 Mejora de transparencia — declaración anticipada del nombre de la lotería

`Event.lotteryName String?` (nuevo campo, solo relevante cuando `selectionMethod=LOTTERY`) se completa opcionalmente al **crear/editar** el evento, para que el nombre de la lotería que decidirá el ganador se conozca públicamente desde antes del sorteo:

- `EventFormScreen` (Módulo 2): campo visible/editable solo cuando `selectionMethod=LOTTERY`.
- `PublicEventScreen` (Módulo 3): se muestra al participante antes de comprar, si el evento es LOTTERY y el campo está completo.
- Al registrar el resultado (`CampaignDetailScreen`, Tarea 13): el campo "Nombre de la lotería" del formulario se prellena con `Event.lotteryName` si existe, pero el Super Admin puede cambiarlo al momento de registrar. `Event.lotteryName` (declaración anticipada) y `EventDraw.lotteryName` (evidencia final) son campos independientes — no se fusionan. Si difieren, `RecordManualDrawResultUseCase` incluye en el `AuditLog` de `MANUAL_DRAW_RECORDED` los campos `eventDeclaredLotteryName` (el valor declarado al crear el evento) y `lotteryNameMismatch: boolean`, dejando la discrepancia auditable sin bloquear el registro — el Super Admin es la autoridad final sobre la evidencia real.

**Rigor de revisión (CLAUDE.md §2.1):** ninguna de las dos piezas de este addendum maneja dinero, wallets, criptografía/blockchain ni autenticación/autorización (la subida de captura reutiliza un patrón de archivo ya revisado en Módulo 2, y el `PATCH .../draw/manual` sigue protegido por el step-up ya existente sin cambios) — revisión simple (una ronda, contra el sistema real) para ambos ajustes.
