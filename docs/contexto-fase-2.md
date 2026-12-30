# VERIXC — Contexto Fase 2 (cierre para lanzamiento)

Versión 1.0 · 30 dic 2026 · Dueño y aprobador: Carlos Pérez

# 1. Qué es VERIXC

VERIXC es una PWA *mobile first* de **campañas promocionales verificables con blockchain**. Lo usa un grupo cerrado (Telegram) que ya hace sorteos entre sus miembros.

- Los participantes compran números con un **apodo**. Su WhatsApp es privado.
- Pagan en **USDT o USDC (BEP20) en BNB Smart Chain**.
- Un **bloque de BSC anunciado de antemano** decide el ganador.
- Principio rector: **"La transparencia no se promete, se verifica."** Toda decisión se evalúa primero contra ese principio.

**Repositorio:** `github.com/Carlos-NovaCodexC/verixc` (privado, rama `main`). Allí están `CLAUDE.md` y los documentos de `docs/`. Si algo de este PDF difiere del repo, **manda el repo**.

# 2. Estado actual (inventario real, 30 dic 2026)

**Fase 1 cerrada: módulos 1–9.** Son fundación técnica + 2FA, campañas/eventos, participación/órdenes, pagos/validación blockchain, motor de sorteo, entrega de premios/wallets/soporte, auditoría pública + API + PDF/SHA256, landing/rediseño y analíticas.

| Capa | Tecnología | Tamaño |
|---|---|---|
| Backend | NestJS 10, Prisma 5, PostgreSQL 16, ethers 6, otplib, pdfkit, sharp, Resend | 12 módulos · ~11.100 líneas · 87 specs + e2e |
| Frontend | React 18 + **Vite**, React Router 6, TanStack Query, Tailwind, shadcn/Radix, lucide, vite-plugin-pwa | 24 pantallas, cada una con su test · ~7.900 líneas |
| Monorepo | pnpm workspaces: `apps/api`, `apps/web`, `packages/shared`, `packages/config` | 12 migraciones, 16 modelos |
| Infra | Docker (dev y prod), Nginx, VPS Hostinger | `docs/runbooks/vps-provisioning.md` |
| Blockchain | BSC; Ankr (primario) + Chainstack (respaldo) con verificación cruzada | Finalidad nativa (`finalized`) |

**Lo que ya está bien:**

- Hash de pago y hash de entrega son únicos.
- Validación de pago con finalidad BSC.
- Fórmula determinista `sha256(blockHash + eventId)`.
- 2FA TOTP con step-up para wallets.
- Cookie de refresh httpOnly + SameSite=strict.
- `ValidationPipe` con whitelist estricta.
- Imágenes recodificadas a WebP.
- Turnstile en las reservas.
- Log de auditoría inmutable.

**Secretos:** los `.env` nunca se versionaron. Se revisó todo el historial y no hay claves reales; `.env.example` solo tiene valores de ejemplo.

# 3. Decisiones vigentes (aprobadas por Carlos)

El detalle completo está en `docs/decisiones-2026-12.md`. Estas decisiones **prevalecen** sobre `docs/especificacion-funcional.md`.

1. **Privacidad:** no hay política de datos ni términos legales (grupo cerrado). Solo el **apodo** es público. **Se elimina el campo email.** Se agrega la página **"Reglas del sorteo"**.
2. **Sorteo A + B:**
   - **A ·** Bloque = el primero de BSC (número más bajo) con timestamp ≥ hora del sorteo, usado cuando está finalizado. La regla se anuncia desde que se publica el evento.
   - **B ·** Ganador = posición `SHA256(blockHash + eventId) mod N` en la lista congelada y ordenada de los N números vendidos.
   - Sin reintentos de 20 min. Se versiona con `drawRuleVersion`; los eventos existentes conservan la regla vieja.
3. **Cero órdenes en verificación en el sorteo:**
   - Cierre de compras ≥ 60 min antes (T − corte). Las reservas expiran como máximo al cierre.
   - Ventana de resolución con alerta al admin.
   - **Congelamiento a T − 10 min:** lo no aprobado pasa a `EXCLUIDA_DEVOLUCION` (cola de devoluciones); se publican el PDF y el SHA256 **antes de T**.
4. **Integridad del evento:** fecha, cifras, método, precio, corte y compradores por número quedan **bloqueados desde la primera orden aprobada**. Hoy `UpdateEventUseCase` permite cambiarlos: es un bug crítico.
5. **Entrega verificada on-chain:** al registrar la entrega, el backend confirma que la transacción existe, está finalizada, es el token correcto, va a la wallet destino y el monto es ≥ al premio. Nuevos campos `prizeAmount` + `prizeCurrency`. La interfaz muestra **Copiar** y **Ver en BscScan** en cada hash y wallet.
6. **Selección de números:** cuadrícula por bloques de 100 + casilla para escribir el número. La API devuelve solo los números ocupados y el cliente calcula los libres; nada nuevo se guarda en la base de datos.
7. **Consultar mis números solo con WhatsApp:** muestra campañas activas e historial (ganó / no ganó), solo con apodo, números y estado. Protegido con rate limiting estricto + Turnstile. Además, **"Mis órdenes"** se guardan en el dispositivo.
8. **Avisos sin email:** botones "Avisar por WhatsApp" (enlaces `wa.me`) en el admin.
9. **Funciones nuevas:** visor del log de auditoría, exportación CSV, cuenta regresiva, % vendido, compartir y QR de pago con enlace a Trust Wallet/MetaMask.
10. **Identidad visual** (tokens en `tailwind.config.ts`, ver `CLAUDE.md` §4): modo oscuro `#0B1120` / `#111827`, gradiente `#60A5FA → #06B6D4`, dorado `#D4AF37` solo para premios y ganadores, Inter. Referencia visual: el lienzo de mockups aprobado "VERIXC — Mockups v2".

# 4. Forma de trabajo

- **Roles:** Opus = arquitecto (planifica, divide, revisa, integra). Sonnet = desarrolladores. Carlos aprueba cada plan y los checkpoints.
- **Paralelismo:** máximo **3 hilos Sonnet** a la vez, **2 por defecto**, cada uno con carpetas asignadas que no se cruzan. Los archivos compartidos (`schema.prisma`, tokens, router, textos/i18n) los toca un solo hilo, coordinado por Opus.
- **1 solo hilo, en secuencia, con checkpoint de Carlos:** pagos, motor de sorteo, esquema de base de datos, auth/roles y despliegue.
- **TDD obligatorio** y revisión proporcional al riesgo (máximo rigor en dinero, wallets, blockchain y auth). Máximo 2 rondas de corrección por hallazgo; después se escala a Carlos.
- **Preguntar siempre** antes de decidir sobre fondos, wallets, lógica de sorteo, seguridad, costos nuevos o identidad visual. Lo reversible y de bajo impacto se decide sin preguntar.
- **Checkpoint manual en BSC Testnet** (no se puede saltar) para las etapas E3, E4 y E5.
- Ramas por etapa (`fase2/eN-nombre`), merge a `main` solo tras revisión.

# 5. Plan por etapas (Fase 2)

| Etapa | Objetivo | Hilos | Revisión |
|---|---|---|---|
| **E0 · Arranque** | Leer el repo, levantar el entorno, correr toda la suite y corregir los `afterAll` que contaminan la base de datos (deuda técnica). Entregar un informe de estado. | 1 | Simple |
| **E1 · Seguridad base** | helmet/CSP/HSTS, Throttler global (`APP_GUARD`) + `limit_req` en Nginx, `RolesGuard` con denegar por defecto, cookie de refresh, rate limit en `2fa/enroll` y `password/change`, aviso si falta `RESEND_API_KEY`, glob de lint. | 1 | Máxima · Carlos |
| **E2 · Modelo de datos** | Bloqueo de campos críticos del evento, `prizeAmount`/`prizeCurrency`, `drawRuleVersion`, estado `EXCLUIDA_DEVOLUCION` + cola de devoluciones, quitar el email, validar el formato de hashes en los DTO. | 1 | Máxima · Carlos |
| **E3 · Sorteo A+B + cierre** | Búsqueda de bloque por timestamp (cruzada Ankr/Chainstack), selección entre vendidos, cierre ≥ 60 min, congelamiento a T − 10, PDF + SHA256 antes de T, auditoría pública con todos los datos del cálculo. Casos borde: sin ventas, caída del servidor, RPC que no coinciden. | 1 | Máxima · **Testnet** |
| **E4 · Entrega on-chain** | Verificación on-chain de la entrega antes de registrarla; sello "Verificado"; datos públicos con Copiar y BscScan. | 1 | Máxima · **Testnet** |
| **E5 · Pago sin hash** *(pendiente de aprobación)* | Monto único por orden + vigilante de transferencias entrantes que aprueba solo; pegar el hash queda como respaldo (ver §7). | 1 | Máxima · **Testnet** |
| **E6 · Público según mockups** | Landing, evento (cuadrícula + escribir número), pago (QR, copiar, wallets), confirmación, auditoría, reglas, consulta por WhatsApp, "Mis órdenes", animaciones sutiles con reduced-motion. | 2 | Simple · Carlos visual |
| **E7 · Admin según mockups** | Detalle del evento con línea de tiempo y alerta de pagos por resolver, configuración bloqueada, registro de entrega, visor de auditoría, CSV, botones de WhatsApp, admin móvil. | 2 | Simple · Carlos visual |
| **E8 · PWA completo** | Pantalla offline, aviso de instalación, aviso de nueva versión, revisión de íconos/manifest. | 1 | Simple |
| **E9 · i18n ES/EN/PT** | Migrar `shared/copy.ts` a i18n, selector de idioma, traducciones revisadas por humanos. | hasta 3 | Simple |
| **E10 · Producción** | Hardening de Docker, TLS, backups de Postgres, monitoreo de errores y de uptime, migraciones en el despliegue, usuario Linux aislado, runbook. **Ensayo general completo en Testnet**, luego mainnet. | 1 | Máxima · Carlos |

**Orden obligatorio:** E0 → E1 → E2 → E3 → E4 → (E5) → E6 ∥ E7 → E8 → E9 → E10. E6 y E7 pueden ir en paralelo.

# 6. Checklist de lanzamiento

- [ ] E1–E4 cerradas y validadas en Testnet por Carlos.
- [ ] Ensayo general en Testnet: crear evento → vender → cierre → congelamiento → sorteo → entrega verificada → auditoría recalculada a mano.
- [ ] La wallet receptora es fría y está fuera del servidor (el backend nunca guarda claves privadas).
- [ ] Backups probados (restaurar una copia), monitoreo activo y alertas de RPC caído cerca de un sorteo.
- [ ] `.env` de producción con secretos nuevos, distintos a los de desarrollo; base de datos de desarrollo limpia.
- [ ] Reglas del sorteo publicadas y revisadas por Carlos.

# 7. Pregunta abierta: pago automático sin enviar el hash

**Sí se puede.** Opción recomendada (E5): **monto único por orden + vigilante de la wallet receptora.**

1. Al reservar, cada orden recibe un monto con una "firma" en los decimales (ej. `4.0137 USDT`), única entre las órdenes abiertas.
2. Un proceso consulta cada pocos segundos las transferencias entrantes de USDT/USDC hacia la wallet receptora (`eth_getLogs`, con Ankr/Chainstack).
3. Si llega una transferencia finalizada con ese monto exacto dentro de los 15 min, la orden se aprueba sola con las mismas validaciones de siempre.
4. Si el monto no coincide (por ejemplo, un exchange descontó comisión o redondeó), queda el respaldo de **pegar el hash**, o la orden pasa a revisión.

Alternativas descartadas por ahora:

- **Una dirección de depósito por orden:** obliga a custodiar claves en el servidor y a mover los fondos después. Es un riesgo de seguridad alto.
- **"Conectar wallet":** no sirve a quien paga desde un exchange. Se puede sumar más adelante como opción extra.

*Requiere la aprobación de Carlos antes de diseñarla (toca validación de pagos).*
