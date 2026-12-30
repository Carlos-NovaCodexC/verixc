# Módulo 9 — Analíticas de Administrador — Spec

## 1. Contexto y alcance

VERIXC completó los Módulos 1-8 (fundación técnica, campañas/eventos, participación pública, pagos/blockchain, motor de sorteo, entrega de premios, auditoría pública, landing + rediseño visual integral). Este módulo corresponde al punto 9 de CLAUDE.md §7: **panel de analíticas para el Super Administrador**.

A diferencia de los módulos anteriores, `VERIXC.docx` **no tiene ninguna sección dedicada a analíticas o reportes** (el documento tiene 25 secciones numeradas, de "1. OBJETIVO DEL PROYECTO" a "25. PRINCIPIOS FUNDAMENTALES DEL PROYECTO"; ninguna las menciona). CLAUDE.md §6 lo describe como parte del alcance del MVP pero sin especificación funcional propia — es, por tanto, el primer módulo de este proyecto diseñado completamente desde los datos ya existentes, sin un documento de referencia previo que fije sus reglas de negocio.

**Objetivo:** una sola pantalla en `/admin` (reemplaza al placeholder actual) que dé al Super Admin visibilidad agregada sobre el desempeño de la plataforma — conversión de órdenes, ingresos, participación por campaña, y salud operativa (distribución de estados de orden, premios entregados vs. pendientes) — usando exclusivamente datos que ya existen en el sistema desde los Módulos 2-8. Sin tracking nuevo, sin servicios externos, sin librería de gráficos nueva.

## 2. Principio de frontera — regla de "solo lectura agregada" (no negociable)

Mismo principio ya aplicado en el Módulo 7 (`public-audit`) y el backend del Módulo 8 (`public-winners`): este módulo es **estrictamente de lectura agregada** sobre datos ya existentes y ya validados por la lógica de negocio de módulos anteriores (`Campaign`, `Event`, `Order`, `EventDraw`, `EventDrawWinner`, `PrizeDelivery`). Cero cambios a lógica de negocio existente, cero escrituras nuevas — ni siquiera de caché (ver §7, decisión explícita de no cachear en este MVP).

El módulo vive completamente aislado en `apps/api/src/modules/analytics/` (nuevo) y `apps/web/src/features/analytics/` (nuevo) más una única modificación de enrutamiento en `apps/web/src/app/AppRouter.tsx` (apuntar `/admin` al nuevo componente en vez de `DashboardPlaceholderScreen`) y la eliminación de `DashboardPlaceholderScreen.tsx` (su única razón de existir era ser reemplazado por contenido real de un módulo futuro — este módulo es ese reemplazo). No se modifica ningún módulo existente 2-8 más allá de ese único punto de enrutamiento.

## 3. Decisión de alcance — sin librería de gráficos

Confirmado explícitamente con el usuario: **cero dependencias nuevas**. El panel usa tarjetas de KPI (números grandes) y tablas, reutilizando `Card`/`Badge`/`Table` ya construidos en el Módulo 8 — consistente con el criterio conservador de dependencias ya aplicado en todo el proyecto y apropiado para un módulo "nice-to-have" sin especificación funcional original. Una librería de charting queda explícitamente fuera de alcance de este módulo (no descartada para el futuro, solo no incluida aquí).

## 4. Arquitectura de backend

Nuevo módulo `apps/api/src/modules/analytics/`, mismo patrón hexagonal ya usado en `public-audit` (Módulo 7) y `public-winners` (Módulo 8):

```
apps/api/src/modules/analytics/
  domain/
    analytics-calculations.ts       # funciones puras de cálculo
    analytics-calculations.spec.ts
    analytics-overview.ts           # tipo: forma de la respuesta de overview
    campaign-analytics.ts           # tipo: forma de una fila de la tabla por campaña
    analytics.repository.ts         # interfaz del repositorio
  infrastructure/
    prisma-analytics.repository.ts
    prisma-analytics.repository.integration-spec.ts
  application/
    get-analytics-overview.use-case.ts
    get-analytics-overview.use-case.spec.ts
    list-campaign-analytics.use-case.ts
    list-campaign-analytics.use-case.spec.ts
  presentation/
    analytics.controller.ts
    analytics.controller.e2e-spec.ts
  analytics.module.ts
```

- **`domain/analytics-calculations.ts`**: funciones puras, sin Prisma, sin efectos secundarios — reciben datos crudos (conteos/sumas agrupados por estado y moneda, tal como los devuelve el repositorio, **sin pre-filtrar por estado**) y devuelven los valores ya normalizados/calculados. Es la única pieza de este módulo con lógica de cálculo real, y por tanto la que lleva el rigor puntual de testing (ver §8). Funciones: `calculateConversionRate(approvedCount, totalCount)`, `sumRevenueByCurrency(totalValueByStatusAndCurrency)` — recibe la suma de `totalValue` agrupada por **los 7 estados de orden y ambas monedas**, y es la propia función la que decide explícitamente quedarse solo con el bucket `APROBADA` y descartar el resto; la exclusión de los otros 6 estados es así una regla de negocio del dominio, verificable en aislamiento, no un `WHERE` de SQL invisible en la capa de infraestructura —, `summarizeOrderStatuses(rawCountsByStatus)`, `summarizePrizeDeliveries(deliveredCount, pendingCount)`.
- **`infrastructure/prisma-analytics.repository.ts`**: implementa `AnalyticsRepository` (interfaz de dominio) con las queries reales de Prisma (`groupBy`/`aggregate`/`count` sobre `Order`, `Event`, `EventDraw`, `EventDrawWinner`, `PrizeDelivery`) — responsabilidad exclusiva de **acceso a datos**, sin ninguna lógica de negocio ni filtros de negocio (el `groupBy` de ingresos agrupa por estado y moneda **sin filtrar por `APROBADA`** — ese filtro es responsabilidad del dominio, ver arriba). Devuelve conteos/sumas crudos tal cual los agrupa Postgres — que por naturaleza de `groupBy` son **dispersos** (un estado de orden sin ninguna fila no aparece en el resultado; una moneda sin órdenes en cierto estado no aparece).
- **`application/`**: dos use cases delgados, mismo nivel de granularidad que `public-audit`, responsables de orquestar: piden los datos crudos al repositorio → llaman a las funciones puras de `domain/analytics-calculations.ts` (que normalizan lo disperso a una forma siempre completa — los 7 estados presentes aunque sea en cero, ambas monedas presentes aunque sea en cero — y calculan los porcentajes) → arman la forma final de la respuesta:
  - `GetAnalyticsOverviewUseCase` → `GET /analytics/overview` — KPIs globales de toda la plataforma.
  - `ListCampaignAnalyticsUseCase` → `GET /analytics/campaigns` — un registro por campaña.
- **`presentation/analytics.controller.ts`**: `@Controller("analytics")`, `@UseGuards(JwtAuthGuard, RolesGuard)`, **`@Roles(Role.SUPER_ADMIN)` en ambos endpoints** (Operador excluido — el alcance del módulo es explícitamente "panel de analíticas para el Super Admin", CLAUDE.md §6).

### 4.1 Definiciones de negocio (fijadas aquí, no ambiguas al implementar)

- **Ingresos** = suma de `totalValue` únicamente de órdenes en estado `APROBADA`, agrupada por moneda (`USDT_BEP20`/`USDC_BEP20` reportados por separado — nunca sumados entre sí, ya que `Campaign.currency` es fija por campaña). Los otros 6 estados de orden (`RESERVADA`, `PAGO_EN_VERIFICACION`, `RECHAZADA`, `EXPIRADA`, `CANCELADA`, `REQUIERE_REVISION`) quedan explícitamente excluidos del cálculo de ingresos — son dinero no confirmado o rechazado, no ingreso real.
- **Tasa de conversión** = `APROBADA` / total de órdenes creadas para ese ámbito (global o por campaña). Incluye como "no convertidas todavía" las órdenes aún en curso (`RESERVADA`, `PAGO_EN_VERIFICACION`) — es la definición más simple y estable. **Condición aprobada por el usuario, no negociable:** la tasa de conversión nunca se muestra sin la distribución de órdenes por estado en la misma vista, tanto a nivel global como por campaña individual — para que el admin pueda distinguir si el resto de las órdenes son principalmente `EXPIRADA` (fricción de checkout) vs. `RECHAZADA`/`REQUIERE_REVISION` (problemas de validación de pago), que son problemas operativos distintos aunque produzcan la misma cifra de conversión.
- **Premios pendientes** = registros de `EventDrawWinner` sin `PrizeDelivery` asociada (relación 1:1 opcional ya existente en el schema). **Premios entregados** = con `PrizeDelivery`.
- **Sorteos completados** = registros de `EventDraw` con `status = COMPLETADO`.
- **División por cero**: 0 órdenes en un ámbito (global o campaña sin órdenes) → conversión 0%, ingresos 0, distribución de estados todo en cero. Nunca `NaN`/`Infinity`/`undefined` en la respuesta.

## 5. Frontend

`AnalyticsScreen.tsx` (nuevo, en `apps/web/src/features/analytics/`) reemplaza a `DashboardPlaceholderScreen` como componente de la ruta `/admin` en `AppRouter.tsx`. Ambos roles (`SUPER_ADMIN` y `OPERATOR`) siguen aterrizando en `/admin` tras el login — el componente decide internamente qué renderizar según `role` de `useAuth()`, mismo patrón ya usado en `RootScreen.tsx` (Módulo 8):

- **`role === "OPERATOR"`**: renderiza exactamente el mismo mensaje de bienvenida que existe hoy en `DashboardPlaceholderScreen` (`copy.dashboard.welcome` dentro de `Card`/`CardContent`) — **sin llamar a ningún endpoint de `/analytics/*`**, que de todas formas le devolverían 403. No es solo "ocultar el resultado en la UI", es evitar la petición HTTP.
- **`role === "SUPER_ADMIN"`**: carga y muestra el panel completo, con dos `useQuery` (overview + campañas).

No se agrega ningún link de navegación nuevo en `AppShell.tsx` — el logo ya enlaza a `/admin`, que es donde vive este contenido.

### 5.1 Layout (Super Admin)

1. **Fila de KPIs globales** (`Card`/`CardHeader`/`CardTitle`/`CardContent`, números grandes): total de órdenes, una card de ingresos por cada moneda con actividad, sorteos completados, premios entregados vs. pendientes.
2. **Conversión + distribución de estados, siempre emparejadas** (aplicación directa de la condición del usuario en §4.1): una `Card` de conversión (%) posicionada directamente junto a una `Card` "Distribución de órdenes por estado" (7 `Badge` de estado con su conteo, reutilizando los mismos `variant` que ya usa `OrdersListScreen`).
3. **Tabla de campañas** (`Table`, ordenable por columna con estado local de React — sin dependencia nueva): columnas Nombre, Estado (`Badge`), Órdenes, Conversión, **Estados** (columna compacta con las 7 `Badge` de conteo para esa campaña — mismo emparejamiento conversión/distribución aplicado también por fila, no solo a nivel global), Ingresos, Sorteos completados, Premios entregados/pendientes.

Estados de carga y vacío: mientras cargan las queries, texto simple de carga (mismo patrón ya usado en el resto del panel admin); con 0 campañas o 0 órdenes en el sistema, los KPIs muestran 0/0%/— sin romper el layout (cubierto por las definiciones de división por cero de §4.1).

## 6. Fuera de alcance de este módulo (no descartado, diferido)

- Librería de gráficos / visualizaciones (§3).
- Filtro de rango de fechas (el MVP es agregación de todo el histórico).
- Drill-down a nivel de evento individual dentro de una campaña (Enfoque C evaluado y descartado en el brainstorming — la tabla por campaña ya responde "qué campaña convierte mejor"; un nivel adicional de detalle por evento es una extensión natural futura si hace falta).
- Métricas de actividad por operador/usuario staff (este módulo mide desempeño de negocio — campañas, órdenes, premios — no vigilancia de actividad de staff, que sería una feature distinta con implicaciones de privacidad propias).

## 7. Caché

**Decisión: sin caché en este MVP.** Los use cases calculan en cada petición, igual que `public-audit`/`public-winners`. Es un panel de uso interno de bajo tráfico (un solo Super Admin consultándolo ocasionalmente, no un endpoint público de alto volumen), y los volúmenes de datos reales de la plataforma en este punto del proyecto no ameritan la complejidad adicional de invalidación de caché. Si el rendimiento se vuelve un problema real en producción, se revisita — decisión reversible, no compromete la arquitectura.

## 8. Testing

TDD rojo-verde real en todas las capas, revisión simple (una sola ronda, ejecutando el sistema real) — consistente con CLAUDE.md §2.1, ya que este módulo no maneja dinero directamente, solo lee datos ya validados. Rigor puntual concentrado en `domain/analytics-calculations.ts`, la única pieza con lógica de cálculo real:

- **`analytics-calculations.spec.ts`**: `calculateConversionRate` (0 órdenes → 0%, no `NaN`/`Infinity`; 100% aprobadas; 0% aprobadas; mezcla realista); `sumRevenueByCurrency` (un caso de test explícito por cada uno de los 6 estados no-`APROBADA` confirmando que se excluyen del ingreso — protección directa contra regresión futura; separación correcta USDT/USDC; 0 órdenes → sin `NaN`); `summarizeOrderStatuses` (los 7 estados cuentan correctamente, incluyendo el caso de 0 órdenes); `summarizePrizeDeliveries` (ganador sin `PrizeDelivery` → pendiente; con ella → entregado; 0 ganadores → 0/0).
- **`prisma-analytics.repository.integration-spec.ts`**: datos reales sembrados (varias campañas, monedas, estados de orden) verificando que las queries agregan correctamente contra Postgres — `afterAll` con limpieza FK-ordenada correcta (aplicando la lección documentada en `docs/deuda-tecnica.md` tras el cierre del Módulo 8).
- **`get-analytics-overview.use-case.spec.ts` / `list-campaign-analytics.use-case.spec.ts`**: specs delgados contra un repositorio fake, mismo patrón que `list-recent-winners.use-case.spec.ts` — verifican que el use case arma la forma de respuesta correcta, sin repetir la lógica de cálculo ya cubierta arriba.
- **`analytics.controller.e2e-spec.ts`**: 401 sin sesión, 403 para Operador en ambos endpoints (verifica `@Roles(SUPER_ADMIN)`), 200 con forma correcta para Super Admin, más un caso con datos sembrados reales verificando números exactos de punta a punta.
- **`AnalyticsScreen.test.tsx`**: Super Admin ve KPIs + el par conversión/distribución + tabla de campañas con sus columnas; Operador ve el mensaje de bienvenida y **no dispara ninguna llamada a `/analytics/*`** (aserción sobre el mock de `apiFetch`, no solo sobre el DOM); al menos una interacción de orden de columna en la tabla; estado de carga; caso vacío (0 campañas/0 órdenes → 0%, no `NaN`, no tabla rota).

## 9. Checkpoint de cierre

Este módulo **no** cae en el checkpoint de validación manual obligatoria de BSC Testnet (CLAUDE.md §9, reservado a Módulos 3/4/5) — se cierra con la suite automatizada completa en verde (backend unit+integración+e2e, frontend). No requiere verificación visual manual en navegador como el Módulo 8 (no es un módulo de rediseño visual), aunque una revisión visual rápida del layout final antes de cerrar es razonable dado que es una pantalla completamente nueva.
