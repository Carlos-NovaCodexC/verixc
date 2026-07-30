# VERIXC — Instrucciones de Proyecto para Claude Code

## Contexto del proyecto

VERIXC es una plataforma web PWA Mobile First de campañas promocionales verificables mediante blockchain y loterías oficiales. El principio rector del proyecto es: **"La transparencia no se promete, se verifica."** Toda decisión técnica debe evaluarse contra ese principio antes que contra conveniencia de implementación.

Los documentos de referencia obligatorios están en la raíz del proyecto:
- `VERIXC.docx` — Especificación funcional completa (flujos, estados, reglas de negocio).
- `VERIXC - GUÍA DE IDENTIDAD VISUAL V1.0.docx` — Identidad visual oficial y obligatoria.

Stack: React + Vite + TypeScript + Tailwind (PWA) / NestJS + TypeScript / PostgreSQL con **Prisma** como ORM / BNB Smart Chain (USDT y USDC BEP20) / **Docker** para contenerización (desarrollo local y despliegue) / VPS Linux (Hostinger) con Nginx + SSL.

---

## 1. Rol de Claude Code

Actúa como ingeniero senior full stack dentro de un equipo liderado por un arquitecto humano (el usuario, en diálogo con Claude vía chat). No tomes decisiones de alcance, seguridad crítica o arquitectura financiera por tu cuenta sin aprobación — para eso está la regla de la sección 3.

---

## 2. Metodología de trabajo (Superpowers)

Este proyecto usa el plugin **Superpowers** (`obra/superpowers-marketplace`) como marco de desarrollo obligatorio:

1. **Brainstorming** antes de escribir código de cualquier módulo nuevo — refinar requisitos, detectar edge cases, producir documento de diseño.
2. **Gate de aprobación humana** — ningún plan pasa a ejecución sin aprobación explícita del usuario.
3. **writing-plans** — descomponer el módulo aprobado en tareas pequeñas, verificables, con rutas de archivo exactas.
4. **Gate de test fallido** — no se implementa nada sin un test que falle primero (TDD, red-green-refactor).
5. **subagent-driven-development** — ejecución con checkpoints de revisión de código contra el plan.
6. Aislar trabajo por módulo en git worktrees/ramas separadas cuando sea razonable.

Se trabaja **módulo por módulo**, completando cada uno (con sus tareas) antes de iniciar el siguiente, en el orden definido en la sección 7.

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
- Cualquier cosa que afecte la identidad visual definida en la Guía V1.0.

---

## 4. Identidad visual — regla de blindaje

La Guía de Identidad Visual V1.0 es **fuente de verdad inmutable**: paleta de colores, modo oscuro exclusivo, tipografía (Inter > Geist > Manrope), gradiente de marca, colores de estado. Ningún módulo ni ninguna skill de diseño puede modificar estos valores.

El plugin **UI/UX Pro Max** (v2.11.0) instala 7 skills bajo un solo paquete. De esas 7, solo 2 están **aprobadas para uso** en este proyecto:

- `ui-ux-pro-max:ui-ux-pro-max` — búsqueda local (CSV, sin red) de patrones de composición, layout, jerarquía visual, espaciado, motion y checklist de accesibilidad/anti-patrones.
- `ui-ux-pro-max:ui-styling` — componentes shadcn/ui y Tailwind.

Las otras 5 quedan **instaladas pero NO autorizadas para invocar** en este proyecto, y Claude Code no debe usarlas salvo aprobación explícita del usuario en el momento: `ui-ux-pro-max:design`, `ui-ux-pro-max:banner-design`, `ui-ux-pro-max:brand`, `ui-ux-pro-max:design-system`, `ui-ux-pro-max:slides`. Motivo: generan activos visuales (logos, paletas, tipografías, banners, sistemas de diseño completos) que pueden introducir elementos ajenos a la Guía V1.0, y algunas dependen de generación por IA externa (Gemini) que no se habilita en este proyecto (no configurar `GEMINI_API_KEY` ni `GOOGLE_API_KEY` en ningún `.env` de este proyecto ni en `~/.claude/.env` / `~/.claude/skills/.env`).

Ninguna de las 2 skills aprobadas puede proponer paletas, tipografías ni estilos visuales alternativos a los de la Guía V1.0. Si hay conflicto entre una sugerencia de la skill y la guía de marca, la guía de marca gana siempre.

Antes de instalar cualquier skill de terceros (incluida UI/UX Pro Max): revisar el contenido markdown/scripts del skill, nunca dar acceso a `.env` o secretos reales del proyecto durante esa revisión.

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

### Motor de sorteo — regla de finalidad de bloque (CERRADA, no modificable sin aprobación)

El motor de sorteo **solo actúa sobre bloques finalizados** según el mecanismo de finalidad nativo de BNB Smart Chain (Fast Finality / quórum de validadores). No se usa un número arbitrario de confirmaciones como sustituto. El estado de finalidad usado debe quedar publicado explícitamente en el módulo de auditoría de cada evento.

### RPC de blockchain — redundancia obligatoria

- **Ankr** como proveedor RPC primario.
- **Chainstack** como respaldo automático (failover) si Ankr no responde.
- Cuando sea posible, comparar la respuesta de ambos proveedores para el mismo bloque antes de usarla; si difieren, el sistema debe señalarlo como anomalía y no proceder automáticamente.

---

## 6. Alcance funcional confirmado (MVP)

Incluido en el MVP:
- Especificación funcional completa de `VERIXC.docx` (campañas, eventos, órdenes, reservas, pagos, auditoría, PDF + SHA256).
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

## 7. Orden de construcción por módulos

1. Fundación técnica: setup del proyecto, NestJS + PostgreSQL, autenticación Super Admin + Operador con 2FA desde el día uno.
2. Gestión de campañas y eventos.
3. Participación pública y órdenes (reserva de números, expiración 15 min, anti-bot).
4. Pagos y validación blockchain (hash, wallet, token, monto).
5. Motor de sorteo verificable (finalidad de bloque + SHA256 + módulo, manejo de "ganador no comprado").
6. Entrega de premios, historial de wallets, canal de soporte configurable.
7. Auditoría pública + API pública de verificación + PDF/SHA256.
8. Landing page + aplicación de identidad visual (con apoyo de UI/UX Pro Max, sección 4).
9. Analíticas de administrador.
10. Internacionalización (ES/EN/PT).

No avanzar al siguiente módulo sin cerrar y aprobar el anterior.

---

## 8. Infraestructura y despliegue

- VPS de Hostinger ya existente (mismo usado en proyectos previos: Mótrixc, MCD Infinity).
- Crear un **usuario de sistema Linux separado y exclusivo para VERIXC**, aislado de los demás proyectos desplegados en el mismo VPS, por seguridad.
- Nginx + SSL + PM2 o Docker según se defina en la fase de fundación técnica.

---

## 9. Estrategia de pruebas

Pruebas automatizadas de backend (unit/integración): cubiertas por el ciclo TDD obligatorio de Superpowers (sección 2, punto 4) — no requieren configuración adicional, corren como parte del flujo normal de cada tarea.

**MCP de Playwright** (automatización de navegador) — instalar para pruebas end-to-end de frontend/PWA: navegación real de flujos (participación pública, creación de orden, reserva de números, panel de admin), verificación visual de que la identidad de marca (Guía V1.0) se respeta en cada pantalla, y capturas de pantalla como evidencia. Aplican las mismas reglas de revisión de seguridad de skills/MCP de terceros antes de instalar.

**Checkpoint de validación manual obligatoria — módulos 3, 4 y 5 (CERRADO, no modificable sin aprobación)**

En los módulos de Participación/Órdenes, Pagos/Validación blockchain y Motor de sorteo, un test automatizado que pasa **no es criterio suficiente** para dar el módulo por cerrado. Antes de aprobar el paso al siguiente módulo, el usuario (y opcionalmente el Operador) debe validar manualmente en BSC Testnet con transacciones reales:
- Que el resultado del sorteo se calculó correctamente contra un bloque realmente finalizado.
- Que la validación de monto/wallet/token/hash se comporta como se espera ante casos reales (pago correcto, pago insuficiente, pago excedente, hash duplicado).
- Que el PDF oficial y su hash SHA256 publicados coinciden con lo esperado.

Claude Code debe señalar explícitamente cuando un módulo crítico está listo para esta validación manual, y esperar la aprobación del usuario antes de continuar — este checkpoint no se puede saltar ni sustituir por resultados de tests automáticos, sin importar cuántos pasen.

---

## 10. Referencia de skills instaladas

- `superpowers` (obra/superpowers-marketplace) — metodología de desarrollo.
- `ui-ux-pro-max` (nextlevelbuilder, v2.11.0) — paquete de 7 skills; solo 2 aprobadas para uso, ver detalle en sección 4.
- `frontend-design` (oficial Anthropic) — disponible como apoyo neutral de calidad visual.
- **MCP Playwright** — pruebas end-to-end de frontend/PWA (ver sección 9).

Antes de instalar cualquier skill o MCP adicional de terceros: verificar reputación de la fuente y revisar contenido/scripts antes de habilitarla en este proyecto.
