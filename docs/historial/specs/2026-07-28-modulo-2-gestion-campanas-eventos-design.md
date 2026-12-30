# Módulo 2: Gestión de campañas y eventos — Diseño

- **Fecha:** 2026-07-28
- **Estado:** Aprobado — listo para `writing-plans`
- **Módulo:** 2 de 10 (ver CLAUDE.md, sección 7 — orden de construcción)
- **Depende de:** Módulo 1 (auth Super Admin/Operador, `AuditLog`, arquitectura base, identidad visual)
- **Módulos futuros que dependen de este:** 3 (participación pública consume el modelo de Campaña/Evento), 4 (pagos referencian el Evento y su moneda), 5 (motor de sorteo lee `selectionMethod`/`digitCount`/`eventDate`), 8 (landing page lista campañas activas)

## 1. Objetivo del módulo

CRUD completo de Campañas y Eventos para administración (Super Admin), con:

- Gestión de campañas: nombre, descripción, imagen, estado, moneda, reglas.
- Gestión de eventos por campaña: nombre, premio, fecha, hora, método de selección, cantidad de dígitos, estado.
- Configuración de repetición de números por evento (máximo de compradores por número).

Fuera de este objetivo: cualquier acceso público (landing, participación), lógica de ejecución del sorteo, órdenes, pagos, wallets. Ver sección 9, "Fuera de alcance".

## 2. Contexto relevante

- VERIXC.docx secciones 6-8 y 12 definen el contenido funcional de este módulo (campañas, eventos, configuración de números). El resto de VERIXC.docx (pagos, órdenes, sorteo) pertenece a módulos posteriores.
- CLAUDE.md sección 6 define el alcance de rol Operador como "gestión de órdenes/pagos/soporte" — no incluye campañas/eventos explícitamente, lo cual generó la decisión de la sección 3 de este documento.
- Módulo 1 ya deja construidos: autenticación con 2FA, `RolesGuard`/`@Roles`, `AuditLog` inmutable con `RecordAuditEventUseCase` reutilizable, Clean Architecture por capas, identidad visual V1.0 aplicada en Tailwind, `apiFetch`/TanStack Query en frontend, patrón de pantallas (`UsersScreen` como referencia directa para las pantallas de este módulo).

## 3. Decisiones tomadas con el usuario (umbral de la sección 3 de CLAUDE.md)

| Decisión | Opción elegida |
|---|---|
| Almacenamiento de imagen de campaña (costo/dependencia externa) | Disco local del VPS, sin S3/servicio externo. Las imágenes **nunca se eliminan** (transparencia histórica, VERIXC.docx sección 20) — control de espacio mediante límite de 2MB por archivo + redimensionado/compresión automática a máx. 1600px de ancho antes de guardar. |
| Alcance del módulo (endpoint público) | Exclusivamente CRUD de administración. Ningún endpoint público en este módulo — el acceso público se construye en los módulos 3 y 8, consumiendo el mismo modelo de datos. |
| Permisos de rol sobre campañas/eventos (seguridad/roles) | Exclusivo de `SUPER_ADMIN`. El Operador no tiene ningún acceso (ni lectura) a este módulo — consistente con que su alcance definido en CLAUDE.md es órdenes/pagos/soporte. |

Ajustes adicionales aprobados sobre el diseño propuesto:

- Índice en `Campaign.status` y en `Event.status` (consultas frecuentes por "activas" en el panel de admin).
- Toda creación, edición y cambio de estado de Campaña o Evento se registra en el `AuditLog` existente del Módulo 1 (actor, acción, entidad, metadata) — obligatorio, no opcional, consecuencia directa del principio de transparencia del proyecto.
- La validación de que un archivo subido es realmente una imagen se basa en que `sharp` logre procesarlo exitosamente, **no** en el `mimetype` declarado en el header (falsificable). Si `sharp` falla al leer el buffer, se rechaza el upload sin importar mimetype/extensión declarados.
- `CampaignFormScreen` maneja explícitamente el caso borde donde la campaña se crea con éxito pero la subida de imagen falla: la UI indica que la campaña sí se creó y ofrece un botón "Reintentar subida" que solo reintenta esa llamada, nunca un error genérico que sugiera que todo falló.

Todas las demás decisiones de este documento son internas, reversibles, y sin impacto en seguridad/dinero/datos públicos — fueron decididas directamente y se documentan con su razonamiento breve a continuación.

## 4. Modelo de datos (Prisma)

Se agrega al `schema.prisma` existente (no reemplaza nada de Módulo 1):

```prisma
enum CampaignStatus {
  BORRADOR
  ACTIVA
  FINALIZADA
  CANCELADA
}

enum EventStatus {
  BORRADOR
  ACTIVA
  FINALIZADA
  CANCELADA
}

enum SelectionMethod {
  BLOCKCHAIN
  LOTTERY
}

enum CampaignCurrency {
  USDT_BEP20
  USDC_BEP20
}

model Campaign {
  id          String           @id @default(uuid())
  name        String
  description String
  imageUrl    String?
  status      CampaignStatus   @default(BORRADOR)
  currency    CampaignCurrency
  rules       String
  createdAt   DateTime         @default(now())
  updatedAt   DateTime         @updatedAt

  events Event[]

  @@index([status])
}

model Event {
  id                 String          @id @default(uuid())
  campaignId         String
  campaign           Campaign        @relation(fields: [campaignId], references: [id])
  name               String
  prizeDescription   String
  eventDate          DateTime
  selectionMethod    SelectionMethod
  digitCount         Int             // restringido a 2 | 3 | 4 a nivel de aplicación
  maxBuyersPerNumber Int             // repetición de números: 1, 2, 3, 5, 10, o valor personalizado
  status             EventStatus     @default(BORRADOR)
  createdAt          DateTime        @default(now())
  updatedAt          DateTime        @updatedAt

  @@index([campaignId])
  @@index([status])
}
```

Decisiones internas documentadas:

- `EventStatus` reutiliza el mismo set de valores que `CampaignStatus` — VERIXC.docx sección 7 solo dice "Estado" sin enumerar valores; por consistencia y porque nada lo contradice.
- **Sin borrado físico** de Campaña o Evento una vez que sale de `BORRADOR` — VERIXC.docx nunca define un estado "Eliminada" (solo `CANCELADA`), y el requisito de historial público completo (sección 20) lo exige. Un Evento en `BORRADOR` sí puede eliminarse físicamente (nunca fue público, corrige errores de captura).
- `digitCount` es `Int` validado en la capa de aplicación a `{2, 3, 4}`, no un enum Prisma — se usa directamente en aritmética modular en el Módulo 5 (motor de sorteo), un `Int` es más natural que mapear un enum a esos valores numéricos.
- `eventDate` sin restricción de pasado/futuro a nivel de validación — este módulo no ejecuta el sorteo, restringir fechas ahora solo estorbaría datos de prueba; se puede endurecer en el Módulo 5 si hace falta.

## 5. Backend — arquitectura

Un solo módulo NestJS `campaigns` (Campaign y Event viven juntos — un Evento nunca existe sin su Campaña, mismo criterio que los sub-recursos de `auth` en Módulo 1), Clean Architecture por capas ya establecida:

```
apps/api/src/modules/campaigns/
  domain/
    campaign.ts, campaign.repository.ts
    event.ts, event.repository.ts
  application/
    create-campaign.use-case.ts
    update-campaign.use-case.ts
    change-campaign-status.use-case.ts
    upload-campaign-image.use-case.ts
    list-campaigns.use-case.ts
    get-campaign.use-case.ts
    delete-campaign.use-case.ts        # solo permite borrar CampaignStatus.BORRADOR; en cascada borra sus eventos (garantizado BORRADOR, ver regla de dependencia abajo)
    create-event.use-case.ts
    update-event.use-case.ts
    change-event-status.use-case.ts
    delete-event.use-case.ts          # solo permite borrar EventStatus.BORRADOR
    list-events-by-campaign.use-case.ts
    get-event.use-case.ts
  infrastructure/
    prisma-campaign.repository.ts
    prisma-event.repository.ts
    local-image-storage.service.ts    # validación real vía sharp + resize/compresión + escritura a disco
  presentation/
    campaigns.controller.ts           # /campaigns
    events.controller.ts              # /campaigns/:campaignId/events
  campaigns.module.ts
```

Ambos controllers: `@UseGuards(JwtAuthGuard, RolesGuard)` + `@Roles(Role.SUPER_ADMIN)` a nivel de clase (mismo patrón que `UsersController`) — el Operador no alcanza ningún endpoint de este módulo.

**Auditoría:** cada caso de uso que muta estado (crear, editar, cambiar estado, eliminar borrador, subir imagen) llama a `RecordAuditEventUseCase` (ya existente, inyectado) antes de retornar. Acciones: `CAMPAIGN_CREATED`, `CAMPAIGN_UPDATED`, `CAMPAIGN_STATUS_CHANGED`, `CAMPAIGN_IMAGE_UPDATED`, `CAMPAIGN_DELETED`, `EVENT_CREATED`, `EVENT_UPDATED`, `EVENT_STATUS_CHANGED`, `EVENT_DELETED`.

**Subida de imagen** — `POST /campaigns/:id/image`, `multipart/form-data` vía `FileInterceptor` de `@nestjs/platform-express` (multer). Flujo de validación:
1. `multer` rechaza archivos >2MB antes de procesar (chequeo rápido, configuración de límite).
2. `local-image-storage.service.ts` intenta procesar el buffer con `sharp` (redimensionar a máx. 1600px de ancho, normalizar a `.webp`). **Si `sharp` lanza una excepción al leer el archivo, se rechaza el upload** — el `mimetype` del header nunca es la validación de fondo (es falsificable), solo un filtro rápido no autoritativo antes de leer el archivo completo.
3. Se guarda en `apps/api/uploads/campaigns/<campaignId>/<uuid>.webp`.

**Persistencia de imágenes:** como nunca se borran, se requiere un volumen Docker nombrado montado en esa ruta, tanto en `docker-compose.dev.yml` como en `docker-compose.prod.yml` (mismo patrón que el volumen ya existente de Postgres) — de lo contrario las imágenes se perderían en cada rebuild del contenedor `api`. Se sirven mediante una ruta estática pública sin autenticación (`GET /uploads/campaigns/...`, vía `app.useStaticAssets` de Nest) — es contenido público por diseño (transparencia de campaña).

**Transiciones de estado válidas** (mismas reglas para Campaign y Event): `BORRADOR → ACTIVA`, `ACTIVA → FINALIZADA`, `{BORRADOR, ACTIVA} → CANCELADA`. `FINALIZADA` y `CANCELADA` son terminales — cualquier otra transición se rechaza con `409 Conflict`.

**Regla de dependencia entre Campaign y Event:** un Evento solo puede transicionar a `ACTIVA` si su Campaña ya está en `ACTIVA` (no tiene sentido un evento público bajo una campaña que todavía no lo es) — se valida en `change-event-status.use-case.ts` contra el estado actual de la campaña padre. Consecuencia directa: una Campaña en `BORRADOR` solo puede contener Eventos en `BORRADOR`, lo que hace seguro el borrado en cascada de `delete-campaign.use-case.ts`.

**Validación de campos** (DTOs con `class-validator`, `ValidationPipe` global ya activo desde Módulo 1):
- `name`, `description`, `rules`: requeridos, no vacíos; `name` con máximo 200 caracteres.
- `currency`: uno de los 2 valores del enum.
- `digitCount`: `2`, `3` o `4` únicamente.
- `maxBuyersPerNumber`: entero positivo (≥1) — el backend acepta cualquier entero válido, no solo los presets de la UI, para no bloquear el "valor personalizado" de VERIXC.docx sección 12.
- `eventDate`: fecha ISO válida.

## 6. Frontend — pantallas

Nueva carpeta `apps/web/src/features/campaigns/`, mismo patrón que `features/users/` (TanStack Query vía `apiFetch`, `RequireRole`, formularios controlados):

- **`CampaignsListScreen`** — listado con nombre, estado (badge), moneda, cantidad de eventos; botón "Crear campaña". Acción "Eliminar" visible solo en campañas `BORRADOR` (con confirmación, ya que borra en cascada sus eventos borrador).
- **`CampaignFormScreen`** — un solo componente para crear/editar (nombre, descripción, reglas, moneda, subida de imagen). En creación: primero se guarda la campaña; si se seleccionó imagen, se sube en una segunda llamada encadenada usando el `id` recién creado (un solo clic en "Guardar" para el usuario). Si la creación de campaña tiene éxito pero la subida de imagen falla, la UI lo indica explícitamente (ver sección 3) con botón de reintento aislado.
- **`CampaignDetailScreen`** — datos de la campaña + imagen + listado de sus eventos + control de cambio de estado (Activar/Finalizar/Cancelar, con confirmación) + botón "Crear evento". Cada evento listado con su propio control de estado y, si está en `BORRADOR`, acción "Eliminar" (con confirmación).
- **`EventFormScreen`** — crear/editar evento dentro de una campaña (nombre, premio, fecha/hora, método de selección, cantidad de dígitos {2,3,4}, repetición de números con presets 1/2/3/5/10 + opción "personalizado").

**Rutas nuevas en `AppRouter`** (todas envueltas en `RequireRole role="SUPER_ADMIN"`, mismo patrón que `/users`): `/campaigns`, `/campaigns/new`, `/campaigns/:id`, `/campaigns/:id/edit`, `/campaigns/:id/events/new`, `/campaigns/:id/events/:eventId/edit`.

**`AppShell`**: se agrega el link "Campañas" junto al de "Usuarios", con la misma condición `role === "SUPER_ADMIN"`.

**`copy.ts`**: los textos de estas pantallas se extraen a `copy.campaigns.*`/`copy.events.*` desde el primer commit de cada pantalla — a diferencia de Módulo 1, donde hizo falta un retrofit (Tarea 41), aquí se aplica desde el inicio.

**Identidad visual:** tokens de la Guía V1.0 ya aplicados en Tailwind desde Módulo 1, se reutilizan sin cambios — no requiere aprobación aparte.

## 7. Infraestructura (ajuste sobre Módulo 1)

Único cambio de infraestructura respecto a lo ya cerrado en Módulo 1: agregar un volumen Docker nombrado (`verixc_uploads_dev` / `verixc_uploads_prod`) montado en `apps/api/uploads/` en ambos `docker-compose.dev.yml` y `docker-compose.prod.yml`, para persistir las imágenes de campaña entre rebuilds del contenedor `api`.

## 8. Testing

TDD real (rojo→verde) en cada caso de uso, mismo estándar que Módulo 1 (ejecución real del sistema, nunca solo lectura de código ni autorreporte — CLAUDE.md sección 2). Por el ajuste de ritmo de CLAUDE.md sección 2.1: este es un módulo CRUD sin manejo de dinero/blockchain, así que aplica **revisión simple de una sola ronda por tarea** (no doble revisión adversarial uniforme) — se eleva el rigor puntualmente solo si algo específico lo amerita en el camino (p. ej., si la subida de imagen revela un hallazgo real de seguridad).

- **Unit:** un spec por caso de uso (repositorios mockeados), incluyendo cada transición de estado inválida rechazada.
- **Integración:** specs de los repositorios Prisma contra Postgres real (mismo patrón que Módulo 1).
- **E2E backend:** specs de los controllers con DB real, incluyendo un caso real de subida de imagen con un archivo de prueba genuino (confirma que `sharp` la acepta) y un archivo no-imagen con mimetype falsificado (confirma que se rechaza pese al header). Adicionalmente, dos casos explícitos para `delete-campaign.use-case`: (a) crear una campaña `BORRADOR` con eventos `BORRADOR`, eliminarla, y verificar que los eventos también quedan eliminados (borrado en cascada real, no solo la campaña); (b) intentar eliminar una campaña que no está en `BORRADOR` y verificar que responde `409`.
- **Frontend unit:** un test Vitest por pantalla (patrón ya establecido, `apiFetch` mockeado).
- **E2E Playwright:** un único spec de camino dorado (crear campaña con imagen → crear evento → verificar que aparece en el listado) — no una suite extensa, proporcional al riesgo bajo de este módulo.

## 9. Explícitamente fuera de alcance de este módulo

- Cualquier endpoint o pantalla pública (landing, participación) — módulos 3 y 8.
- Lógica de ejecución del sorteo (consulta de bloque, SHA256, determinación de ganador) — módulo 5. Este módulo solo captura `selectionMethod`/`digitCount`/`eventDate` como configuración.
- Órdenes, reserva de números, pagos, validación blockchain — módulos 3 y 4.
- Wallets receptoras, historial de wallets — módulo 6.
- Acceso de Operador a campañas/eventos (decidido explícitamente que no aplica en este módulo, ver sección 3).
- Servicio de almacenamiento de objetos externo (S3-compatible) — decidido explícitamente que no aplica (sección 3); si se necesita escalar a multi-servidor en el futuro, es un cambio de infraestructura posterior, no de este módulo.

## 10. Checkpoint de validación

Este módulo **no** cae dentro del checkpoint de validación manual obligatoria de CLAUDE.md sección 9 (reservado a los módulos 3, 4 y 5). Módulo 2 se cierra con tests automatizados pasando (TDD, ejecución real) más revisión de código proporcional al riesgo (sección 2.1), sin necesitar validación manual en BSC Testnet.
