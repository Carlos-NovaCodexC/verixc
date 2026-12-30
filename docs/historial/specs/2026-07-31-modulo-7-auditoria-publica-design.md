# Módulo 7 — Auditoría pública, API pública de verificación y PDF oficial: Diseño

**Estado**: aprobado por el usuario, sección por sección, el 2026-07-31.

## 1. Contexto y alcance

VERIXC construye su credibilidad sobre "la transparencia no se promete, se verifica". Los Módulos 2-6 ya generan y persisten todos los datos necesarios para demostrar esto públicamente (participantes, pagos, sorteo, entrega de premios, wallets), pero hoy son solo visibles para el panel administrativo autenticado. Módulo 7 no genera datos nuevos de negocio — expone públicamente, por primera vez, datos que el sistema ya produce, y añade dos piezas nuevas y acotadas: un PDF oficial pre-sorteo con su hash SHA256, y una función de verificación de integridad de ese PDF.

Alcance exacto (VERIXC.docx §20-23, CLAUDE.md §6):
1. Módulo de auditoría independiente, público, sin autenticación: bloque utilizado, hash blockchain, ID del evento, fórmula utilizada, resultado calculado, PDF oficial, SHA256 del PDF, historial de intentos (incluye los "sin ganador" del Módulo 5), ganador final, hash de entrega del premio.
2. Transparencia pública general: participantes, cantidad de participantes, ganadores, wallet receptora, resultado, método utilizado, historial.
3. PDF oficial generado antes de cada evento: participantes, números, fechas.
4. Hash SHA256 del PDF, publicado públicamente, con función de verificación de integridad.
5. API pública de verificación (REST, sin autenticación, rate limiting estricto) exponiendo los mismos datos del módulo de auditoría en JSON.

## 2. Principio de frontera: solo lectura agregada

Módulo 7 no toca código de Módulos 2-6. Todo el backend nuevo vive en un módulo NestJS propio (`apps/api/src/modules/public-audit/`) que **no importa** `CampaignsModule`, `OrdersModule`, `LotteryModule`, `PaymentsModule` ni `PrizesModule` — lee `Campaign`, `Event`, `Order`, `OrderNumber`, `EventDraw`, `EventDrawWinner`, `PrizeDelivery`, `EventReceivingWallet` y `AuditLog` directamente vía Prisma propio en su propia capa de infraestructura. Este es exactamente el mismo patrón que Módulo 6 ya estableció (`PrizesModule` lee `EventDrawWinner`/`Order` sin importar `LotteryModule`) — no es un patrón nuevo, es continuidad.

La única excepción acordada explícitamente con el usuario es de **frontend**, no de backend: un `<Link>` nuevo ("Ver auditoría de este evento") agregado a `apps/web/src/features/public/PublicEventScreen.tsx` (Módulo 3) para que la pantalla de auditoría sea descubrible desde la pantalla pública de un evento. No escribe datos, no toca lógica de negocio — una línea de navegación.

Ningún cambio de código a Módulos 2-6 fuera de esa única línea. Se confirmó durante el diseño que ni siquiera hace falta tocar el `AuditModule` de Módulo 1 (fundación técnica, no cubierto por la restricción de "2-6" pero igual se evitó): el historial de intentos se lee directamente de la tabla `AuditLog` vía Prisma propio del módulo nuevo, mismo patrón de lectura directa.

## 3. Modelo de datos nuevo

Una sola tabla nueva, aditiva, relación 1:1 con `Event` — mismo patrón que `EventDraw`/`EventReceivingWallet` en módulos anteriores (nunca columnas nuevas sobre `Event` mismo):

```prisma
model EventAuditReport {
  id               String   @id @default(uuid())
  eventId          String   @unique
  event            Event    @relation(fields: [eventId], references: [id], onDelete: Cascade)
  pdfPath          String   // "/uploads/events/{eventId}/audit-reports/{uuid}.pdf"
  pdfSha256        String   @unique // hex, 64 caracteres, minúsculas
  participantCount Int
  generatedAt      DateTime @default(now())
}
```

`pdfSha256` es `@unique` para permitir la búsqueda inversa de verificación de integridad (Sección 6) sin que el usuario tenga que indicar de antemano a qué evento pertenece el PDF que está verificando.

No se agrega ninguna tabla ni columna a `EventDraw`, `Order`, `EventDrawWinner`, `PrizeDelivery`, `EventReceivingWallet` ni `AuditLog`. Se reutilizan tal cual, en modo lectura, desde el nuevo módulo.

## 4. PDF oficial: contenido, criterio de inclusión, momento de generación

### 4.1 Alcance del PDF — artefacto estrictamente pre-sorteo

El PDF contiene únicamente la lista de participantes/números/fechas — **nunca** el resultado del sorteo. Esta separación es deliberada y es la que le da fuerza probatoria: el PDF y su hash quedan fijados **antes** de que exista el número ganador, de modo que nadie puede alegar que la lista de participantes se ajustó después de conocer el resultado. El resultado del sorteo se publica por separado, más tarde, en el módulo de auditoría (Sección 5).

### 4.2 Contenido exacto

- Encabezado: nombre de campaña, nombre de evento, fecha/hora del evento, método de selección (BLOCKCHAIN/LOTTERY), moneda, precio por número.
- Tabla de participantes: `publicName` + números reservados. **Nunca** whatsapp/telegram/email (ver Sección 5.4, decisión de privacidad).
- Pie: fecha de generación del documento, conteo total de participantes, y una nota fija explicando el criterio de inclusión exacto (texto siguiente).

### 4.3 Criterio de inclusión — determinístico, independiente del momento de generación real

Se incluyen las órdenes que cumplen:

```
Order.status = 'APROBADA' AND Order.createdAt <= (Event.eventDate - Event.salesCutoffMinutes)
```

Es decir: órdenes **creadas** antes del cierre de ventas del evento, sin importar cuándo se resolvió su aprobación (podría validarse minutos o días después del cierre — p. ej. un `REQUIERE_REVISION` resuelto tarde por un Operador). Este criterio hace que el conjunto de participantes sea idéntico sin importar si el PDF se genera 5 minutos o 5 meses después del cierre de ventas — elimina cualquier dependencia entre "cuándo se generó" y "quién aparece".

### 4.4 Momento de generación — perezosa, en la primera consulta pública tras el cierre de ventas

`GET /public/audit/events/:eventId` (Sección 6) es el único disparador — nunca se engancha a endpoints existentes de Módulos 2-6.

- Si `now < eventDate - salesCutoffMinutes`: no se genera nada; la respuesta indica `pdfReport: null` con estado `"pendiente de cierre de ventas"`.
- Si `now >= cierre` y no existe `EventAuditReport` para ese evento: se genera con el criterio de 4.3, se escribe a disco (`uploads/events/{eventId}/audit-reports/{uuid}.pdf`, mismo patrón de `LocalImageStorageService`), se calcula `pdfSha256` sobre el buffer exacto escrito, se persiste.
- Si ya existe: se sirve el registro existente. **El PDF nunca se regenera** una vez creado.

### 4.5 Concurrencia

Dos requests casi simultáneas justo después del cierre de ventas podrían disparar generación en paralelo. Protegido por el `@unique` en `eventId`: la segunda escritura falla por conflicto de unicidad, se captura, y esa request relee el registro que la primera ya creó — mismo patrón defensivo que Módulo 6 usa en activación de wallets. Verificado con una prueba de concurrencia adversarial real (Sección 8).

### 4.6 Por qué no se "regenera y compara" para verificar

`pdfkit` no garantiza bytes idénticos entre dos generaciones del mismo contenido lógico (puede variar metadata interna como fecha de creación embebida). Como el PDF se genera una sola vez y se persiste el hash de esos bytes exactos, esto nunca afecta la corrección del sistema — la verificación de integridad (Sección 6) siempre compara contra el hash ya persistido, nunca regenera un PDF nuevo para comparar.

## 5. Auditoría pública: contenido y procedencia exacta de cada dato

Endpoint central: `GET /public/audit/events/:eventId`. Disponible en cualquier momento del ciclo de vida del evento — antes del sorteo muestra participantes en tiempo real y wallet vigente; durante reintentos muestra el historial de intentos según van ocurriendo; PDF/ganador/entrega aparecen cuando corresponde. No hay una pantalla "vacía" esperando el final.

| Punto del alcance | Fuente | Nota |
|---|---|---|
| ID del evento, campaña | `Event`/`Campaign` | básico |
| Bloque utilizado, hash blockchain | `EventDraw.blockNumber`/`blockHash` | solo si `method=BLOCKCHAIN` y hay resultado |
| Fórmula utilizada | texto fijo (`sha256(blockHash + eventId) mod 10^digitCount`) + `EventDraw.sha256Hash` real de ese sorteo | para LOTTERY no aplica — se muestra `officialUrl`/`screenshotUrl` en su lugar |
| Resultado calculado | `EventDraw.winningNumber` | — |
| PDF oficial + su SHA256 | `EventAuditReport` | Sección 4 |
| Historial de intentos (incluye "sin ganador") | `AuditLog` filtrado por `entityType='Event', entityId, action IN (DRAW_NO_WINNER, DRAW_PROVIDER_ANOMALY, DRAW_RPC_UNAVAILABLE, DRAW_COMPLETED, MANUAL_DRAW_RECORDED)`, orden cronológico | ver 5.1, whitelist estricta de metadata |
| Ganador final | `EventDrawWinner` + `Order.publicName` + números | sin whatsapp/telegram/email |
| Hash de entrega del premio | `PrizeDelivery` (`destinationWallet`, `deliveryTxHash`, `deliveredAt`) | `null`/"entrega pendiente" si aún no se registró |
| Participantes, cantidad | conteo en vivo de `Order APROBADA` antes del cierre (etiquetado "en tiempo real, aún no oficial"); `EventAuditReport.participantCount` fijo después del cierre (etiquetado "oficial") | evita confundir un número que cambia con el número fijado |
| Wallet receptora, historial | `EventReceivingWallet` completo del evento | mismo shape que ya ve el admin en Módulo 6, expuesto de solo lectura |
| Método utilizado | `Event.selectionMethod` | integrado en los puntos de arriba |

### 5.1 Whitelist de campos del historial de intentos (AuditLog)

`AuditLog` es el log **interno** (CLAUDE.md §5) — contiene `actorUserId`, `ip`, `userAgent`, que **nunca** deben exponerse públicamente. Se mapea explícitamente a una whitelist por tipo de acción, nunca se serializa el objeto completo:

- `DRAW_NO_WINNER`: `blockNumber`, `blockHash`, `computedNumber`, `sha256Hash`, `createdAt`.
- `DRAW_PROVIDER_ANOMALY`: `ankrSummary`, `chainstackSummary` (ya son resúmenes legibles de datos blockchain públicos, sin información sensible), `createdAt`.
- `DRAW_RPC_UNAVAILABLE`: solo `createdAt` (esta acción no tiene metadata).
- `DRAW_COMPLETED` / `MANUAL_DRAW_RECORDED`: ya cubierto por las filas de "resultado calculado"/"ganador" de la tabla de arriba; se incluye también en la línea de tiempo del historial como cierre cronológico.

Nunca se expone `actorUserId` (incluye el caso `MANUAL_DRAW_RECORDED`, donde identificaría a qué administrador entró el resultado — dato interno, no público).

Se verifica con una prueba de integración que siembra filas reales de `AuditLog` con `actorUserId`/`ip`/`userAgent` poblados y confirma **positivamente** que esos campos nunca aparecen en la salida mapeada (Sección 8).

### 5.2 Disponibilidad progresiva

El endpoint no espera a que el evento termine — es útil en cualquier etapa (ver encabezado de esta sección).

## 6. Verificación de integridad del PDF

`POST /public/audit/verify-pdf` — sin autenticación, `multer` con `memoryStorage()` (mismo patrón que las subidas de imagen/screenshot ya existentes), límite de archivo `10MB`, rate limit `3 solicitudes / 300s` por IP.

### 6.1 Compromiso de diseño contra falsos positivos

El endpoint **nunca procesa ni reinterpreta el PDF subido** — no lo parsea, no lo re-renderiza, no lo normaliza. Calcula `sha256` directamente sobre el buffer crudo recibido de multer, byte por byte, sin pasar por ninguna librería de PDF. Cualquier paso de "reprocesamiento" introduciría la posibilidad de que documentos con el mismo contenido visual generen hashes distintos, o que una normalización agresiva haga converger documentos genuinamente distintos. Con el buffer crudo sin tocar, la única vía real de falso positivo sería una colisión de SHA256 — computacionalmente inviable.

Este mismo cuidado aplica en la generación (Sección 4.4): el hash persistido se calcula sobre el mismo buffer exacto que se escribe a disco, nunca sobre una instancia regenerada en memoria.

### 6.2 Lógica

Antes de cualquier cálculo: si el archivo recibido tiene 0 bytes, se rechaza de inmediato con `400 Bad Request` ("el archivo está vacío") — **nunca** se calcula su hash ni se hace la búsqueda en `EventAuditReport`. Un buffer vacío no es un "documento que no coincide", es una entrada inválida que no debe fluir como si fuera una búsqueda normal; dejarlo pasar solo porque "casi con certeza no encontraría coincidencia" sería depender de una probabilidad, no de una validación explícita.

Solo si el archivo no está vacío se procede: `sha256(buffer)` → `EventAuditReport.findUnique({ where: { pdfSha256: hash } })`.

- **Coincide**: `{ authentic: true, eventId, campaignName, eventName, generatedAt, participantCount }`.
- **No coincide**: `{ authentic: false }` — sin pistas adicionales.

## 7. API pública de verificación — endpoints finales

La "API pública de verificación" no es un conjunto de datos distinto al módulo de auditoría — expone **los mismos datos** (así lo especifica el alcance), sirviendo doble propósito (frontend y terceros programáticos) desde un único endpoint. No se agrega un endpoint de listado/búsqueda: `GET /public/campaigns/:id/events` (Módulo 3, ya existente) ya permite descubrir `eventId`s.

Prefijo `/public/audit/`, mismo estilo que `/public/support-channel` (Módulo 6):

| Endpoint | Rate limit | Propósito |
|---|---|---|
| `GET /public/audit/events/:eventId` | default global (5 req / 60s, sin override — igual que el resto de endpoints públicos de solo lectura) | JSON completo de la Sección 5 |
| `POST /public/audit/verify-pdf` | 3 req / 300s + 10MB máx | Verificación de integridad, Sección 6 |

## 8. Frontend

Pantalla nueva: `apps/web/src/features/public/EventAuditScreen.tsx`, ruta `/participar/:campaignId/:eventId/auditoria`. Consume únicamente `GET /public/audit/events/:eventId` y `POST /public/audit/verify-pdf`.

Contenido: encabezado (campaña/evento), estado del sorteo, resultado + fórmula + hash + bloque usado (cuando existan), línea de tiempo del historial de intentos, ganador + estado de entrega, participantes (conteo + nota de si es "en tiempo real" u "oficial"), historial de wallets receptoras, botón de descarga del PDF con su SHA256 visible junto al botón, y un formulario ("subí tu PDF para verificarlo") que llama a `verify-pdf` y muestra el resultado.

**Excepción única y aprobada explícitamente al principio de "no tocar Módulos 2-6"**: un `<Link>` nuevo ("Ver auditoría de este evento") en `apps/web/src/features/public/PublicEventScreen.tsx` (no en `PublicCampaignScreen.tsx` — la auditoría es específica de un evento, no de la campaña completa). No escribe datos, no toca lógica de negocio — una línea de navegación agregada a un archivo ya cerrado de Módulo 3.

## 9. Testing

Rigor proporcional (CLAUDE.md §2.1): revisión simple en todo el módulo, salvo `VerifyPdfIntegrityUseCase` (y su e2e) y la protección de concurrencia en la generación perezosa del PDF, que llevan verificación adversarial real.

**Backend (Jest + supertest):**
- Dominio: función de generación del PDF con `pdfkit`.
- Casos de uso: `GetOrGenerateEventAuditReportUseCase` (antes/después del cierre, generación única, reuso en llamadas posteriores), `GetEventAuditDataUseCase` (cada rama: sin sorteo aún, en reintentos, completado, BLOCKCHAIN vs LOTTERY, con/sin entrega registrada), `VerifyPdfIntegrityUseCase` (rigor máximo: coincide exacto, un byte alterado, archivo no relacionado, archivo vacío rechazado con 400 antes de calcular hash o buscar coincidencia — ver 6.2).
- Infraestructura: integration-specs reales contra Postgres, incluyendo la prueba de whitelist de `AuditLog` descrita en 5.1.
- e2e reales: flujo completo de `GET /public/audit/events/:eventId` (antes del cierre, tras el cierre con generación real de PDF verificable en disco, segunda llamada sin regenerar); `POST /public/audit/verify-pdf` con archivo real sin modificar y con archivo con un solo byte alterado; rate limiting real (4ª llamada de `verify-pdf` en la ventana → 429, mismo patrón que `auth.controller.throttling.e2e-spec.ts`); prueba de concurrencia adversarial real disparando dos requests casi simultáneas tras el cierre de ventas, confirmando una sola fila `EventAuditReport` al final (mismo rigor que la activación de wallets en Módulo 6).

**Frontend (Vitest + RTL):** `EventAuditScreen.test.tsx` cubriendo cada estado de la pantalla (pendiente, en reintentos, completo con ganador/entrega, formulario de verificación con resultado positivo/negativo); actualización de `PublicEventScreen.test.tsx` confirmando que el link "Ver auditoría de este evento" apunta a la ruta correcta.

## 10. Cierre del módulo

Sin checkpoint manual de BSC Testnet (CLAUDE.md §9) — se cierra con la suite automatizada en verde, igual que Módulo 6, más una verificación manual real en navegador del flujo completo (generar PDF real tras cierre de ventas, descargarlo, subirlo de vuelta al verificador, confirmar autenticidad) antes de dar el módulo por cerrado.

## 11. Decisiones registradas (resumen)

- Librería PDF: `pdfkit` (sin dependencias nativas pesadas, evita Chromium headless de puppeteer).
- Momento de generación del PDF: perezosa en primera consulta pública tras el cierre de ventas, con criterio de inclusión por `createdAt` de la orden (no por momento de generación) — determinístico sin importar cuándo se genere realmente.
- Finalidad de bloque / comparación Ankr-Chainstack: no se persiste como campo nuevo; se muestran anomalías (`DRAW_PROVIDER_ANOMALY`) solo si existieron en el historial de intentos, sin texto genérico para sorteos limpios.
- Rate limiting: lectura (`GET /public/audit/events/:eventId`) al default global 5/60s; subida (`POST /public/audit/verify-pdf`) al límite más estricto ya usado en el proyecto (3/300s) + tope de 10MB.
- Privacidad de participantes: solo `publicName` + números, nunca whatsapp/telegram/email, en ningún endpoint/pantalla/PDF de este módulo.
- Frontend: pantalla nueva `EventAuditScreen.tsx`, con una única excepción aprobada al principio de no tocar Módulos 2-6 — un `<Link>` de descubrimiento en `PublicEventScreen.tsx`.
