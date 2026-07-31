# Módulo 8 — Landing Page + Rediseño Visual Integral — Spec

## 1. Contexto y alcance

VERIXC completó los Módulos 1-7 (fundación técnica, campañas/eventos, participación pública, pagos/blockchain, motor de sorteo, entrega de premios, auditoría pública). Un diagnóstico realizado al cierre del Módulo 7 confirmó que **ninguna skill de diseño (`ui-ux-pro-max`, `ui-styling`) se invocó en ningún módulo anterior**: todas las pantallas (públicas y de administración) se construyeron con Tailwind plano, aplicando a mano los tokens de la Guía de Identidad Visual V1.0, sin shadcn/ui, sin Radix, sin `components.json`, sin capa de design tokens de tres niveles. El resultado visual actual es funcional pero no alcanza el estándar "plataforma premium real" (Stripe/Linear/Vercel) que la propia Guía V1.0 pedía desde el inicio del proyecto.

Este módulo tiene dos objetivos:

1. **Construir la landing page** descrita en `VERIXC.docx` §24 (no existe hoy).
2. **Rediseñar visualmente** las pantallas ya construidas, con prioridad explícita:
   - **Prioridad alta**: pantallas públicas orientadas al participante (`PublicCatalogScreen`, `PublicCampaignScreen`, `PublicEventScreen`, `OrderConfirmationScreen`, `EventAuditScreen`) + la landing nueva.
   - **Prioridad media**: panel de administración completo (Super Admin/Operador).

Es la primera vez que se usan `ui-ux-pro-max:ui-ux-pro-max` y `ui-ux-pro-max:ui-styling` en el proyecto — las únicas 2 de las 7 skills del paquete aprobadas por CLAUDE.md §4, siempre subordinadas a la Guía V1.0 (fuente de verdad inquebrantable de marca).

## 2. Principio rector — regla de "solo capa visual" (no negociable)

Este módulo toca **exclusivamente la capa de presentación**: JSX de presentación, clases de Tailwind, composición, espaciado, tipografía, jerarquía visual, micro-interacciones puramente visuales (hover, focus, transiciones CSS). Cero cambios de lógica de negocio, cero cambios de datos, cero cambios de comportamiento funcional. Ningún cambio en use cases, controllers, hooks de datos/queries (más allá de envolver su output en JSX distinto), lógica de validación, ni estructura de props/estado que afecte comportamiento observable.

Esto es más estricto que el "principio de frontera de módulos" de módulos anteriores (que prohibía tocar *código* de otros módulos): aquí sí se tocan archivos de todos los módulos anteriores, pero solo su capa visual.

### 2.1 Excepciones explícitamente aprobadas (2, ambas documentadas aquí con el mismo nivel de explicitud)

1. **`RootScreen`** (nuevo componente en la ruta `"/"`): lee `useAuth().status` (ya existente, sin modificarlo) para decidir entre renderizar la landing pública (sin sesión) o redirigir a `/admin` (con sesión). Es enrutamiento condicional nuevo, no lógica de negocio. No modifica `Gate.tsx`, `resolve-redirect.ts`, ni ninguna lógica de autenticación real.
2. **Módulo de backend nuevo `apps/api/src/modules/public-winners/`**: expone `GET /public/winners/recent`, estrictamente de solo lectura, mismo patrón exacto que `public-audit` (Módulo 7) — módulo aislado, sin importar ni modificar ningún módulo existente (2-7). Necesario porque no existe ningún endpoint público que agregue "los últimos ganadores" a través de todas las campañas (el único endpoint de ganadores existente requiere sesión de Super Admin/Operador y un evento específico ya conocido).

Ninguna otra excepción está permitida. Cualquier necesidad de tocar lógica no visual que surja durante la implementación debe detenerse y escalarse al usuario, no resolverse en silencio.

## 3. Decisión de uso de skills de diseño

- **`ui-ux-pro-max:ui-ux-pro-max`**: consulta de patrones de composición/layout/jerarquía/espaciado/motion/accesibilidad durante el diseño de cada pantalla.
- **`ui-ux-pro-max:ui-styling`**: instalación real de **shadcn/ui** — `components.json`, `apps/web/src/shared/components/ui/` como destino de componentes generados, dependencias nuevas de producción (`@radix-ui/*` según componente, `class-variance-authority`, `clsx`, `tailwind-merge`), helper `cn()` en `apps/web/src/shared/lib/utils.ts`.
- **Sin alias de rutas `@/`**: el proyecto no tiene ninguno configurado (confirmado en `tsconfig.json`/`vite.config.ts`); añadirlo tocaría configuración de build. Los componentes shadcn se generan con imports relativos, igual que el resto del proyecto.
- **Los tokens de color NO se duplican**: `components.json` se configura con `"cssVariables": false`. Cada componente shadcn generado se remapea a mano a los tokens ya existentes en `tailwind.config.ts` (`surface`, `surface-secondary`, `brand-primary`, `brand-secondary`, `brand-premium`, `text-primary`, `text-secondary`, `success`/`warning`/`danger`, `brand-gradient`). Esto evita crear un segundo sistema de color paralelo y evita invocar territorio de `ui-ux-pro-max:design-system` (no aprobada por CLAUDE.md §4). La Guía V1.0 sigue siendo la única fuente de verdad de color.

## 4. Lenguaje visual

- **Base general** (landing, catálogo, flujo de compra, y demás pantallas públicas/admin): **flat premium minimalista** — fondos sólidos (`#0B1120`/`#111827`), bordes sutiles `rgba(255,255,255,0.08)`, radio `16px` en tarjetas (valores ya fijados por la Guía V1.0), tipografía como protagonista de la jerarquía, gradiente de marca usado con moderación (logo, hero, CTAs clave — nunca como fondo completo de una sección), casi sin sombras.
- **Excepción de estilo — `EventAuditScreen`**: **data-dense técnico** — tipografía monoespaciada para hashes/bloques/direcciones de wallet, `Badge` de estado por cada intento del historial, el hash SHA256 del PDF destacado en monoespaciado grande. Refuerza la credibilidad del acto de verificación en sí. **No introduce el componente `Table`** aquí (se reserva para admin, ver §7) — se mantiene como lista de filas con `Card`/tipografía técnica.
- **Descartado explícitamente**: glassmorphism (`backdrop-blur`, transparencias) — riesgo real de deslizarse hacia "brillos excesivos", que la Guía V1.0 pide evitar expresamente junto con sombras exageradas, animaciones innecesarias, efectos tipo casino y colores neón agresivos.

## 5. Fundación del design system (construida antes de tocar cualquier pantalla)

Estrategia de secuenciación: **fundación mínima compartida primero, componentes específicos de cada capa al llegar a ella** (evita tanto el rework de construir todo incrementalmente sin plan, como la sobre-inversión de construir por adelantado componentes que solo una capa de menor prioridad va a usar).

Primitivos de la fundación (compartidos por las tres capas — landing, públicas, admin):

- **`Button`**: variantes primary (gradiente de marca, texto blanco, hover con ligero aumento de brillo) / secondary (fondo `#111827`, borde `#60A5FA`, texto `#F8FAFC`) — mapeadas 1:1 a la sección "Botones" de la Guía V1.0.
- **`Card`**: fondo `#111827`, borde `rgba(255,255,255,0.08)`, radio `16px`, sombras muy sutiles — mapeado 1:1 a la sección "Tarjetas" de la Guía V1.0.
- **`Badge`**: variantes success/warning/danger/neutral, usando los colores de estado ya existentes (`#22C55E`/`#F59E0B`/`#EF4444`).

Verificación de la fundación: tras instalar dependencias y agregar estos 3 primitivos, correr la suite completa de frontend (137 tests a la fecha de este spec) antes de tocar ninguna pantalla. Un fallo aquí es un problema de la fundación, no de una pantalla, y se resuelve antes de avanzar.

Componentes específicos de capa (se construyen solo al llegar a la pantalla que los necesita, nunca antes):

- `Accordion` — landing (bloque FAQ).
- `Input`/`Label`/`Separator` — pantallas públicas (formulario de `PublicEventScreen`) y formularios de admin/auth.
- `Table` — admin (listados).

## 6. Landing page

**Ruta**: `"/"`, vía `RootScreen`. **Wrapper**: reutiliza `PublicShell` (nav superior + botón flotante de soporte), no un header nuevo.

**Backend nuevo — `GET /public/winners/recent`** (excepción §2.1.2): módulo `apps/api/src/modules/public-winners/` con estructura domain/application/infrastructure/presentation, calcado de `public-audit`. `ListRecentWinnersUseCase` consulta `EventDrawWinner` (cuya sola existencia como fila ya implica un ganador real — los casos "sin ganador" del Módulo 5 nunca crean esta fila) ordenado por `createdAt desc`, límite 10, uniendo `Order` (solo `publicName` + números — mismo principio de privacidad del Módulo 7, nunca whatsapp/telegram/email), `Event`/`Campaign` (nombre, premio), y `PrizeDelivery` si existe (wallet destino + hash + fecha, ya público hoy vía auditoría por evento). Sin autenticación, mismo rate limiting que los demás endpoints públicos de solo lectura. Cero escritura, cero import de módulos existentes.

**Los 7 bloques** (contenido literal de `VERIXC.docx` §24):

1. **Hero** — "VERIXC" / "Campañas promocionales verificables con blockchain" / "Cada resultado puede ser verificado por ti mismo." + CTA primario (`Button` gradiente) hacia `/participar`.
2. **¿Cómo funciona?** — grid de 5 `Card` numeradas: Selecciona tus números / Realiza tu pago / El sistema verifica tu transacción / Participas automáticamente / El resultado se genera mediante blockchain o lotería oficial.
3. **Transparencia** — grid de 5 `Card`/`Badge`: Blockchain verificable / Loterías oficiales / Auditoría pública / PDF verificable / Hash SHA256.
4. **Campañas activas** — listado dinámico real, reutiliza `GET /public/campaigns` (ya existente, cero backend nuevo) — grid de `Card` enlazando a `/participar/:campaignId`.
5. **Últimos ganadores** — listado dinámico real vía `GET /public/winners/recent` — `Card` por ganador con nombre público, número, campaña/evento, fecha, y estado de entrega si ya se registró.
6. **Auditoría pública** — bloque explicativo + CTA "Explora las campañas" hacia `/participar` (la auditoría real es por evento, se llega ahí desde cada evento vía el `<Link>` ya construido en Módulo 7 — no se duplica esa información aquí).
7. **FAQ** — `Accordion`. El docx solo trae el título sin contenido; copy redactado en la implementación (decisión no relacionada con marca, CLAUDE.md §3): qué es VERIXC, cómo se garantiza que el sorteo es justo, qué pasa si nadie compró el número ganador, cómo verifico un resultado yo mismo, qué monedas se aceptan, cómo contacto soporte.

**Descartado explícitamente**: mostrar ganadores ficticios/placeholder mientras no exista el endpoint real — contradice directamente el principio de transparencia verificable del proyecto.

## 7. Pantallas públicas de prioridad alta

Todas mantienen sus hooks/queries/mutations exactamente iguales — solo cambia el JSX que las envuelve. Donde un test actual usa `getByRole("link", ...)` o `getByLabelText(...)`, el elemento subyacente sigue siendo un `<a>` real o un `<label htmlFor>` real (shadcn permite estilizar un `Button` como enlace real vía `asChild`) — la semántica HTML no cambia, solo su apariencia.

- **`PublicShell.tsx`**: nav superior refinado, borde inferior sutil, botón flotante de soporte como `Button` primario.
- **`PublicCatalogScreen`**: grid de `Card` (imagen si existe, nombre, moneda, conteo de eventos como `Badge`), estado vacío pulido.
- **`PublicCampaignScreen`**: header tipo hero de campaña (imagen, nombre, descripción), grid de `Card` para eventos activos.
- **`PublicEventScreen`**: `Card` de resumen del evento, selector de números con `Badge` de disponible/parcialmente tomado/agotado, carrito como `Badge`/chips removibles, formulario dentro de un `Card` usando `Input`/`Label`/`Separator`. Widget de Turnstile sin tocar (script externo).
- **`OrderConfirmationScreen`**: `Card` central con QR (misma librería `qrcode`), número de acceso, resumen de compra, `Badge` de estado.
- **`EventAuditScreen`**: estilo data-dense técnico (§4) — monoespaciado, `Badge` por intento, hash SHA256 destacado. Sin `Table`.

## 8. Panel de administración (prioridad media)

**`AppShell.tsx`**: nav superior con mejor jerarquía (logo con gradiente, enlaces activos distinguibles), logout como `Button` secundario. Sigue siendo nav superior simple, sin sidebar nuevo.

**Patrón repetible por tipo de pantalla** (sistemático, sin diseño a medida, mismo esfuerzo por pantalla):

- **Listados** (`CampaignsListScreen`, `UsersScreen`, `SupportChannelsScreen`, `OrdersListScreen`, `PaymentsReviewScreen`): `<ul><li>` → `Table` (mismas columnas exactas, sin agregar ni quitar ninguna), `Badge` para columnas de estado.
- **Detalle** (`CampaignDetailScreen`): secciones agrupadas en `Card`.
- **Formularios** (`CampaignFormScreen`, `EventFormScreen`, y pantallas de `features/auth`: `LoginScreen`, `ChangePasswordScreen`, `EnrollTotpScreen`, `VerifyTotpScreen`, `BackupCodesReveal`): **todas** reciben el mismo tratamiento de rediseño con los primitivos de la fundación — `Card` para el contenedor del formulario, `Button` para las acciones, `Input`/`Label` reemplazando `<input>`/`<label>` manuales, mismos `name`/`id`/`required`/`type`, misma validación HTML nativa y de React Query. Las pantallas de `features/auth` **sí están dentro del alcance del módulo**, con el mismo nivel de esfuerzo que el resto de pantallas admin — la única diferencia respecto a pantallas como `CampaignFormScreen` es que mantienen su estructura standalone (centrada, sin el envoltorio `AppShell`), porque el usuario todavía no tiene sesión iniciada en esas pantallas y por tanto no hay nav/logout que mostrar. Esto es una diferencia de *envoltorio estructural* correcta y ya existente, no una exclusión de alcance ni de nivel de pulido.
- **`DashboardPlaceholderScreen`**: pasa a ser el home de `/admin`, dentro del `AppShell` rediseñado, contenido sin cambios (`copy.dashboard.welcome`).

Sin estados vacíos personalizados, sin iconografía bespoke, sin microinteracciones especiales.

## 9. Verificación sistemática de "cero cambios de comportamiento"

Cada tarea del plan de implementación termina con una verificación de tres capas, no solo "los tests pasan":

1. **Diff review por archivo antes de commitear**: el `git diff` de cada archivo tocado debe mostrar únicamente JSX de presentación, imports de componentes visuales nuevos (`../../shared/components/ui/*`), y clases Tailwind — nunca cambios en imports de hooks de datos, lógica de handlers, estructura de `useState`, ni props pasadas a componentes de datos. Cualquier diff fuera de esa lista detiene la tarea y se escala.
2. **Suite automatizada verde sin modificar la intención de ningún test** — solo se permite ajustar *selectores* que cambien porque el elemento HTML subyacente cambió de posición/contenedor, nunca cambiar *qué* se afirma. Un cambio de aserción real es señal de que el cambio dejó de ser puramente visual.
3. **Verificación visual manual en navegador**, obligatoria al cerrar cada bloque de pantallas relacionadas (landing, públicas, admin) — no solo al final del módulo completo.

## 10. Testing y cierre

- **Backend**: TDD real rojo-verde para `GET /public/winners/recent`, revisión simple (no maneja dinero/wallets/criptografía/auth, no amerita rigor máximo), ejecutado contra el sistema real como el resto del proyecto.
- **Frontend**: cada componente de la fundación y cada componente específico de capa recibe sus tests estándar de shadcn/Vitest; cada pantalla retiene y adapta (no reescribe la intención de) sus tests existentes.
- **Cierre**: sin checkpoint de BSC Testnet (no aplica). Se cierra con la suite automatizada completa en verde **más** verificación visual manual real en navegador de las 3 capas (landing, públicas, admin) — obligatoria en este módulo, no sugerida, porque ningún test automatizado puede juzgar si el resultado alcanza el estándar premium que motivó el módulo.

## 11. Decisiones registradas

- shadcn/ui real (no solo inspiración) — confirmado por el usuario, con el trade-off de costo de dependencias explícitamente aceptado.
- Lenguaje visual: flat premium minimalista como base + data-dense técnico solo en `EventAuditScreen` — glassmorphism descartado explícitamente por riesgo de "brillos excesivos".
- Landing en `"/"` vía `RootScreen` con despacho por sesión; dashboard admin se mueve a `/admin` — única forma de dar a la landing el dominio raíz sin romper el acceso directo de administradores ya autenticados.
- Admin: shell rediseñado + reemplazo sistemático de componentes por tipo de pantalla, sin pulido bespoke — proporcional a su prioridad media.
- Secuenciación: fundación mínima compartida (`Button`/`Card`/`Badge`) primero; componentes específicos de capa (`Accordion`, `Input`/`Label`/`Separator`, `Table`) al llegar a la capa que los necesita.
- Endpoint nuevo `GET /public/winners/recent`, autorizado explícitamente como segunda excepción a la regla de "solo capa visual" — de solo lectura, aislado, mismo patrón que `public-audit`. Placeholder/datos ficticios para este bloque descartados sin dudarlo por contradecir el principio de transparencia verificable.
