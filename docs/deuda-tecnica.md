# Deuda técnica diferida

Hallazgos Minor identificados durante el desarrollo y la revisión final del Módulo 1, que no bloquean el cierre de ningún módulo pero deben agruparse y atenderse en una fase de hardening dedicada — ver CLAUDE.md sección 8 (automatización de migraciones y hardening de producción diferidos hasta antes del despliegue real al VPS).

No añadir entradas nuevas sin evidencia real (reproducida ejecutando el sistema, no solo leyendo código) — este documento debe reflejar deuda confirmada, no sospechas.

## Auditoría y seguridad — RESUELTO en E1 (2026-12-30), salvo lo indicado

- Cookie de refresh: ya tenía `path`/`maxAge` y `secure` según `NODE_ENV` (verificado). ✔
- `RolesGuard` ahora **deniega por defecto** (sin `@Roles` ni `@Public()` → 403); un test recorre todas las rutas y falla si alguna no es `@Public()` ni exige sesión. ✔
- Huecos del log de auditoría: login con usuario inexistente/inactivo, `ip`/`userAgent` en `PASSWORD_CHANGED` y step-up, y eventos `TOTP_ENABLED` / `STEP_UP_SUCCESS` / `STEP_UP_FAILURE`. ✔
- `/auth/2fa/enroll` y `/auth/password/change` con límite (5/min). Además hay Throttler global (120/min por IP) y `limit_req` en Nginx. ✔
- Aviso con `Logger.warn` al arrancar si falta `RESEND_API_KEY`. ✔
- Pendiente (riesgo bajo): unicidad explícita de los 10 códigos de respaldo (hoy solo entropía de 96 bits).

## Calidad de código / DX

- ~~Glob de lint de `apps/api`~~ — resuelto en E1: ahora cubre `src`, `test` y `prisma` (`tsconfig.eslint.json`).
- **`EnrollTotpScreen`** muestra el secreto TOTP en texto plano sin mecanismo de "revelar al hacer clic" — diseño intencional del brief original como fallback manual, pero vale la pena revisarlo en un futuro pase de UX/seguridad.
- **`BackupCodesReveal`** usa `key={code}` en el listado de códigos sin fallback de índice ante un duplicado improbable.
- **Task 3** (fundación del monorepo): el reporte original no documentó los outputs de terminal del ciclo TDD rojo→verde — el código en sí es correcto, es solo un gap de trazabilidad histórica.

## Higiene de datos de test / DB compartida de desarrollo — RESUELTA en E0 (2026-12-30)

- **Causa confirmada:** specs que borraban la `Campaign` sin borrar antes `Order`/`EventDrawWinner` (FK `RESTRICT`) con `.catch(() => undefined)`, más el `AuditLog` que escriben los e2e (sin FK, nunca se borraba).
- **Solución:** (1) los tests corren ahora contra una base propia `<nombre>_test` (`apps/api/test/global-setup.js`: la crea si falta, aplica migraciones y la vacía al empezar; se niega a correr si el nombre no termina en `_test`), así la base de desarrollo ya no se contamina nunca; (2) helper `src/test-support/cleanup.ts` (`deleteCampaignCascade`) que borra en orden de FK sin silenciar errores, usado en los 3 specs que dejaban basura; (3) el e2e de auth borra también sus `AuditLog`.
- **Además:** las fechas de evento fijas (`2026-12-01`) en los e2e de órdenes ya estaban en el pasado y hacían fallar 4 tests (reservas rechazadas con 409); ahora usan `now + 30 días`.
- Los demás specs conservan su `.catch(() => undefined)`; ya no contaminan porque la base de pruebas se vacía en cada corrida.

## Historial

Este documento se creó al cerrar el Módulo 1 (2026-07-28), tras una revisión final de rama de 3 rondas de escrutinio adversarial que encontró y cerró un bypass crítico de 2FA (ver `.superpowers/sdd/` — directorio de trabajo ya eliminado tras el cierre del módulo, el historial completo de esa revisión vive en los mensajes de commit `4bd9d98`..`7eaed10`).

Sección "Higiene de datos de test / DB compartida de desarrollo" añadida al cerrar el Módulo 8 (2026-07-31).
