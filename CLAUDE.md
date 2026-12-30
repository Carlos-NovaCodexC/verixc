# VERIXC — Instrucciones de Proyecto para Claude Code

## Contexto del proyecto

VERIXC es una plataforma web PWA Mobile First de campañas promocionales verificables mediante blockchain y loterías oficiales. El principio rector del proyecto es: **"La transparencia no se promete, se verifica."** Toda decisión técnica debe evaluarse contra ese principio antes que contra conveniencia de implementación.

Documentos de referencia obligatorios (en `docs/`):
- `docs/decisiones-2026-12.md` — **decisiones vigentes (dic 2026); prevalecen sobre la especificación original.** Léelo primero.
- `docs/especificacion-funcional.md` — especificación funcional original (flujos, estados, reglas de negocio).
- `docs/contexto-fase-2.md` — contexto completo y plan por etapas E0–E10 de la Fase 2 (también en PDF: `docs/VERIXC-contexto-fase-2.pdf`).
- `docs/deuda-tecnica.md` — deuda confirmada pendiente.
- `docs/historial/` — specs y planes de los módulos 1–9 (ya cerrados), como referencia.

Estado: módulos 1–9 implementados. Fase actual: **Fase 2 — cierre para lanzamiento** (ver `docs/decisiones-2026-12.md`).

Stack: React + Vite + TypeScript + Tailwind (PWA) / NestJS + TypeScript / PostgreSQL con **Prisma** como ORM / BNB Smart Chain (USDT y USDC BEP20) / **Docker** para contenerización (desarrollo local y despliegue) / VPS Linux (Hostinger) con Nginx + SSL.

---

## 1. Rol de Claude Code

Actúa como ingeniero senior full stack dentro de un equipo liderado por un arquitecto humano (el usuario, en diálogo con Claude vía chat). No tomes decisiones de alcance, seguridad crítica o arquitectura financiera por tu cuenta sin aprobación — para eso está la regla de la sección 3.

---

## 2. Metodología de trabajo

Equipo: un **arquitecto** (Claude Opus) que planifica, divide el trabajo y revisa, y **desarrolladores** (Claude Sonnet) que implementan. Carlos aprueba.

1. **Plan antes de código.** Para cada etapa: diseño breve (alcance, archivos, riesgos, casos borde) → aprobación explícita de Carlos → implementación.
2. **TDD:** ningún cambio de comportamiento sin un test que falle primero (red → green → refactor).
3. **Paralelismo controlado:** máximo **3** hilos de desarrollo en paralelo (2 por defecto), cada uno con carpetas asignadas que no se cruzan. Los archivos compartidos (`schema.prisma`, tokens de diseño, router, `copy.ts`/i18n) los toca un solo hilo a la vez, coordinado por el arquitecto.
4. **Un solo hilo, en secuencia y con checkpoint de Carlos en cada etapa** para: pagos, motor de sorteo, esquema de base de datos, auth/2FA/roles y despliegue.
5. Ramas por etapa (`fase2/<etapa>`) con merge a `main` solo tras revisión.

### 2.1 Ajuste de ritmo de ejecución (vigente desde el Módulo 2 en adelante)

El Módulo 1 (fundación técnica) se ejecutó con Subagent-Driven Development y doble revisión uniforme en las 41 tareas, lo cual tomó un tiempo total considerado excesivo por el usuario (~15 horas). Gran parte de ese costo vino de construir la infraestructura Docker/monorepo desde cero (no se repite en módulos futuros) y del máximo escrutinio de seguridad aplicado a todo el módulo de autenticación (que sí encontró un bypass real de 2FA — la doble revisión demostró su valor ahí, pero no debe aplicarse con esa misma uniformidad a todo módulo futuro). Ajustes acordados con el usuario:

1. **Modo de ejecución por defecto: Inline Execution**, no Subagent-Driven — se ejecuta en la misma sesión, por lotes, con checkpoints del usuario entre lotes, evitando el overhead de despachar un subagente nuevo por tarea.
2. **Revisión proporcional al riesgo real, no uniforme por módulo:**
   - Rigor máximo (revisión doble + verificación adversarial ejecutando el sistema real, incluyendo intentos de explotación cuando aplique) **solo** sobre las piezas de cada módulo que manejen dinero, wallets, criptografía/blockchain o autenticación/autorización — no sobre el módulo completo.
   - Revisión simple (una sola ronda, pero que ejecute el sistema real, nunca solo lectura de código ni confianza en el autorreporte del implementador) para el resto: CRUDs, pantallas, configuración, textos, analíticas, i18n.
   - Los módulos 3, 4 y 5 mantienen además el checkpoint de validación manual en BSC Testnet de la sección 9 (no se relaja).
3. **Límite de 2 rondas de fix por hallazgo.** Si un hallazgo no queda resuelto tras 2 rondas de corrección, Claude Code detiene el intento automático y escala el problema al usuario con el detalle exacto, en vez de seguir reintentando por su cuenta.

### 2.2 Nota técnica: migraciones Prisma en el entorno no interactivo de Claude Code (vigente desde Módulo 4)

`prisma migrate dev` requiere un shell interactivo (TTY) para confirmar advertencias (ej. un `@unique` nuevo) — en el entorno de ejecución de Claude Code se bloquea con `"environment is non-interactive, which is not supported"`, incluso con `--create-only` o con stdin forzado (`yes | ...`). Patrón seguro para generar y aplicar una migración aditiva sin TTY:

1. Editar `schema.prisma` con el cambio.
2. Generar el SQL: `npx prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --shadow-database-url "$SHADOW_DATABASE_URL" --script`.
3. Escribir manualmente el archivo `prisma/migrations/<timestamp>_<nombre>/migration.sql` con ese SQL.
4. Aplicar con `npx prisma migrate deploy` (sí es no interactivo).

**`--shadow-database-url` es obligatorio para `migrate diff` con `--from-migrations`, y la herramienta reinicializa esa base de datos por dentro para calcular el diff — nunca debe apuntar a la base de datos real de desarrollo.** Un incidente real durante Módulo 4 (Tarea 2) pasó por error la URL de la base de datos real como shadow, lo que vació todas las tablas (usuarios, campañas, eventos, órdenes, audit log) sin aviso — sin pérdida real porque era una base local de desarrollo, nunca producción, pero costó una recuperación completa a mitad de tarea. Existe una base de datos dedicada y vacía para este propósito, `verixc_shadow` (mismo servidor Postgres de desarrollo, creada con `CREATE DATABASE verixc_shadow;`), que nunca debe usarse para nada más que este cálculo de diff.

---

### 2.3 Nota técnica: `VITE_API_URL` y las pruebas Playwright de `apps/web` (vigente desde Módulo 4, Tarea 15)

El `.env` de la raíz del monorepo (usado por Docker/Nginx en producción, donde frontend y API comparten origen) define `VITE_API_URL=/api` — una ruta relativa. `apps/web/.env` define, correctamente para desarrollo local, `VITE_API_URL=http://localhost:3000` (frontend y API en puertos separados). Vite da prioridad a las variables ya presentes en `process.env` sobre las de su propio `.env` — así que si se ejecuta `cd apps/web && set -a && source ../../.env && set +a` antes de `npx playwright test` (el patrón ya establecido para levantar `DATABASE_URL` en los scripts de seed de `apps/api`), el `VITE_API_URL=/api` de la raíz sobreescribe silenciosamente el valor correcto de `apps/web/.env`. El servidor de Vite que Playwright levanta hereda ese valor incorrecto, y **todas** las llamadas de `apiFetch` en el navegador quedan mal resueltas contra el propio origen del frontend (`http://localhost:5173/api/...`) en vez de la API real — sin ningún error explícito, solo respuestas 404/HTML inesperadas que rompen cualquier test que dependa de datos reales.

**Patrón correcto para correr Playwright de `apps/web` con el stack local:**

```bash
cd apps/web && set -a && source ../../.env && set +a && unset VITE_API_URL && npx playwright test
```

`unset VITE_API_URL` después de `source` deja intactas las demás variables que sí necesitan los scripts de seed (`DATABASE_URL`, etc., invocados vía `execSync` dentro de los specs), y permite que Vite vuelva a leer el valor correcto directamente de `apps/web/.env`.

---

## 3. Regla de umbral de preguntas (IMPORTANTE)

El usuario NO quiere ser interrumpido con preguntas de bajo impacto. Aplica este criterio estrictamente:

**Decide tú mismo, sin preguntar, y documenta brevemente la decisión en el plan:**
- Nombres de variables, funciones, estructura interna de módulos.
- Elección entre librerías/herramientas técnicamente equivalentes.
- Textos de UI no relacionados con marca (placeholders, mensajes de error genéricos).
- Orden de campos en formularios, detalles de estructura de componentes.
- Cualquier decisión reversible sin impacto en seguridad, dinero o datos públicos de auditoría.

**Pregunta obligatoriamente y espera respuesta antes de continuar:**
- Cualquier cosa relacionada con manejo de fondos, wallets, validación de pagos.
- Cualquier cosa relacionada con la lógica de sorteo/blockchain (finalidad de bloque, fórmula, fuente de aleatoriedad).
- Cambios de alcance o que impliquen costo adicional (servicios pagos, nuevas dependencias externas).
- Decisiones de seguridad (autenticación, roles, permisos, exposición de datos).
- Cualquier cosa que afecte la identidad visual definida en la sección 4.

---

## 4. Identidad visual — regla de blindaje

La identidad visual V1.0 es **fuente de verdad inmutable**. Sus valores viven en `apps/web/tailwind.config.ts` y ninguna skill ni etapa puede cambiarlos sin aprobación de Carlos:

- **Modo oscuro exclusivo.** Fondo `#0B1120`, superficie/tarjetas `#111827` (borde `rgba(255,255,255,0.08)`, radio 16px, sombras muy sutiles).
- **Marca:** primario `#60A5FA`, secundario `#06B6D4`, gradiente oficial `linear-gradient(135deg, #60A5FA, #06B6D4)` (logo, hero, títulos destacados). En botones con texto blanco se usa la variante oscura del mismo gradiente (`#2563EB → #0E7490`) para cumplir contraste AA.
- **Premium `#D4AF37`:** EXCLUSIVO para premio mayor, ganadores y distintivos especiales. Nunca como color principal.
- **Estados:** éxito `#22C55E`, advertencia `#F59E0B`, error `#EF4444`. **Texto:** `#F8FAFC` principal, `#CBD5E1` secundario.
- **Tipografía:** Inter (alternativas Geist, Manrope). Hashes y números en monoespaciada.
- **Estilo:** inspirado en Stripe, Linear, Vercel, Coinbase y Revolut. Nada de estética de casino, neón agresivo ni brillos excesivos. Animaciones sutiles, siempre respetando `prefers-reduced-motion`.
- **Logo:** V con check en degradado azul-cian (`apps/web/public/pwa-*.png`, `favicon.ico`).

Skill de apoyo permitida: `frontend-design` (oficial de Anthropic). La referencia visual de la Fase 2 son los mockups aprobados (lienzo "VERIXC — Mockups v2").

---

## 5. Seguridad — reglas no negociables

- **2FA (TOTP / Google Authenticator) obligatorio** para Super Administrador y Operador, sin excepción.
- **Step-up auth**: re-solicitar código 2FA en el momento exacto de cambiar la wallet receptora de un evento, incluso con sesión ya iniciada.
- **Notificación automática** (WhatsApp/email al Super Admin) cada vez que se cambia una wallet receptora.
- **Log de auditoría interno inmutable** (distinto del log público de transparencia): quién cambió qué, desde qué IP, cuándo. Nunca sobrescribir registros.
- El backend nunca almacena ni necesita claves privadas de la wallet de tesorería (es una wallet fría gestionada fuera del sistema). Solo se usa la dirección pública para mostrarla y para validar transacciones entrantes.
- **Rol Operador**: acceso limitado a gestión de órdenes/pagos/soporte. Sin acceso a configuración de wallets críticas ni ajustes de sistema. Implementar desde el MVP aunque no tenga uso inmediato.
- **Protección anti-bot** en creación de órdenes públicas (rate limiting por IP/dispositivo + CAPTCHA) para evitar reserva sistemática de números sin intención de pago.
- Validaciones estrictas de pago: hash único (rechazar duplicados), wallet correcta, token correcto, monto correcto, transacción confirmada.

### Motor de sorteo — reglas (CERRADAS, no modificables sin aprobación)

- **Finalidad:** el motor **solo actúa sobre bloques finalizados** según la finalidad nativa de BNB Smart Chain (Fast Finality). Nunca un número arbitrario de confirmaciones. El estado de finalidad se publica en la auditoría de cada evento.
- **Regla A + B (aprobada dic 2026, aplica a eventos nuevos vía `drawRuleVersion`):** bloque = el primero con timestamp ≥ hora del sorteo, anunciado desde que se publica el evento. Ganador = posición `SHA256(blockHash + eventId) mod N` en la lista congelada de números vendidos. Sin reintentos. Detalle completo en `docs/decisiones-2026-12.md` §2–§3.
- **Cero órdenes en verificación en el sorteo:** cierre de compras ≥ 60 min antes y congelamiento a T − 10 min (lo no aprobado pasa a `EXCLUIDA_DEVOLUCION`).
- **Campos críticos del evento bloqueados** desde la primera orden aprobada.

### RPC de blockchain — redundancia obligatoria

- **Ankr** como proveedor RPC primario.
- **Chainstack** como respaldo automático (failover) si Ankr no responde.
- Cuando sea posible, comparar la respuesta de ambos proveedores para el mismo bloque antes de usarla; si difieren, el sistema debe señalarlo como anomalía y no proceder automáticamente.

---

## 6. Alcance funcional confirmado (MVP)

Incluido en el MVP:
- Especificación funcional (`docs/especificacion-funcional.md`, con los cambios de `docs/decisiones-2026-12.md`) (campañas, eventos, órdenes, reservas, pagos, auditoría, PDF + SHA256).
- Rol Operador con permisos limitados.
- Protección anti-bot en órdenes públicas.
- Canal de soporte **configurable** desde el panel de Super Administrador: tabla de canales (WhatsApp/Telegram) con número/usuario y estado activo/inactivo; el botón público de "Contactar soporte" genera el link dinámicamente según el canal activo.
- **API pública de verificación** (REST, sin autenticación, con rate limiting estricto): expone en JSON los mismos datos del módulo de auditoría (bloque usado, hash, fórmula, resultado, PDF, SHA256, ganador) para que terceros verifiquen programáticamente sin depender de la UI.
- Panel de analíticas para administrador.
- Internacionalización: arquitectura preparada para múltiples idiomas desde el inicio; lanzamiento con **español e inglés** (y portugués si el calendario lo permite), con traducción cuidada — no automática. Otros idiomas se agregan progresivamente tras el lanzamiento.

Excluido del MVP (fase futura, no descartado):
- Programa de referidos/afiliados.
- Marco legal/regulatorio y fiscal (se gestiona fuera del desarrollo técnico, en su momento).

---

## 7. Orden de construcción

Fase 1 (cerrada): módulos 1–9. Fundación técnica, campañas/eventos, participación/órdenes, pagos/blockchain, motor de sorteo, entrega de premios/wallets/soporte, auditoría pública + API, landing/rediseño y analíticas.

Fase 2 (actual), en etapas aprobadas por Carlos una por una:
- Seguridad
- Regla de sorteo A+B
- Cierre y congelamiento
- Entrega verificada on-chain
- Rediseño público y admin según los mockups
- Consulta por WhatsApp y "Mis órdenes"
- PWA completo
- i18n ES/EN/PT
- Deuda técnica
- Despliegue

El plan detallado por etapas lo define el arquitecto y lo aprueba Carlos antes de empezar.

---

## 8. Infraestructura y despliegue

- VPS de Hostinger ya existente (mismo usado en proyectos previos: Mótrixc, MCD Infinity).
- Crear un **usuario de sistema Linux separado y exclusivo para VERIXC**, aislado de los demás proyectos desplegados en el mismo VPS, por seguridad.
- Nginx + SSL + PM2 o Docker según se defina en la fase de fundación técnica.

---

## 9. Estrategia de pruebas

Pruebas automatizadas de backend (unit/integración/e2e): obligatorias por el ciclo TDD (sección 2, punto 2). Corren como parte del flujo normal de cada tarea.

**MCP de Playwright** (automatización de navegador) — instalar para pruebas end-to-end de frontend/PWA: navegación real de flujos (participación pública, creación de orden, reserva de números, panel de admin), verificación visual de que la identidad de marca (sección 4) se respeta en cada pantalla, y capturas de pantalla como evidencia. Aplican las mismas reglas de revisión de seguridad de skills/MCP de terceros antes de instalar.

**Checkpoint de validación manual obligatoria — módulos 3, 4 y 5 (CERRADO, no modificable sin aprobación)**

En los módulos de Participación/Órdenes, Pagos/Validación blockchain y Motor de sorteo, un test automatizado que pasa **no es criterio suficiente** para dar el módulo por cerrado. Antes de aprobar el paso al siguiente módulo, el usuario (y opcionalmente el Operador) debe validar manualmente en BSC Testnet con transacciones reales:
- Que el resultado del sorteo se calculó correctamente contra un bloque realmente finalizado.
- Que la validación de monto/wallet/token/hash se comporta como se espera ante casos reales (pago correcto, pago insuficiente, pago excedente, hash duplicado).
- Que el PDF oficial y su hash SHA256 publicados coinciden con lo esperado.

Claude Code debe señalar explícitamente cuando un módulo crítico está listo para esta validación manual, y esperar la aprobación del usuario antes de continuar — este checkpoint no se puede saltar ni sustituir por resultados de tests automáticos, sin importar cuántos pasen.

---

## 10. Herramientas

- `frontend-design` (skill oficial de Anthropic): apoyo de calidad visual, siempre dentro de la sección 4.
- **MCP Playwright** (`.mcp.json`): pruebas end-to-end de frontend/PWA (ver sección 9).
- Ya **no** se usan los plugins Superpowers ni UI/UX Pro Max.

Antes de instalar cualquier skill o MCP de terceros: verificar la reputación de la fuente, revisar su contenido y scripts, y pedir aprobación a Carlos.
