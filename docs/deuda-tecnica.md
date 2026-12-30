# Deuda técnica diferida

Hallazgos Minor identificados durante el desarrollo y la revisión final del Módulo 1, que no bloquean el cierre de ningún módulo pero deben agruparse y atenderse en una fase de hardening dedicada — ver CLAUDE.md sección 8 (automatización de migraciones y hardening de producción diferidos hasta antes del despliegue real al VPS).

No añadir entradas nuevas sin evidencia real (reproducida ejecutando el sistema, no solo leyendo código) — este documento debe reflejar deuda confirmada, no sospechas.

## Auditoría y seguridad

- **Cookie de refresh sin `path`/`maxAge` explícitos, `secure` hardcodeado en `true`.** Rompe el flujo de refresh en desarrollo sobre `http://localhost` (la cookie no se envía sin HTTPS). Archivo: `apps/api/src/modules/auth/presentation/auth.controller.ts` (los 3 `res.cookie(...)` de login/2fa-confirm/refresh, y `handleLogout`).
- **`RolesGuard` falla en abierto** (permite acceso) cuando un endpoint no declara `@Roles(...)`. Hoy los endpoints de `/users` sí están correctamente protegidos, pero cualquier endpoint sensible que se añada en Módulos 2-6 (config de wallets, ajustes de sistema) sin recordar `@Roles(SUPER_ADMIN)` quedaría accesible por un Operador. Archivo: `apps/api/src/modules/auth/presentation/roles.guard.ts`. Considerar invertir el default a "deny".
- **Gaps de cobertura del log de auditoría inmutable:** login con usuario inexistente o inactivo no genera ningún evento (`login.use-case.ts`); `PASSWORD_CHANGED` y el flujo de `StepUpAuth` no propagan `ip`/`userAgent`; activar 2FA no tiene un tipo de evento propio (queda implícito bajo `LOGIN_SUCCESS`).
- **Unicidad de los 10 códigos de respaldo** se apoya solo en entropía estadística (96 bits), sin chequeo explícito de colisión contra los ya emitidos para el mismo usuario.
- **`/auth/2fa/enroll` y `/auth/password/change` sin `ThrottlerGuard`**, a diferencia de sus pares (`login`, `2fa/enroll/confirm`, `2fa/verify`, `step-up/verify`). Riesgo bajo hoy porque `EnrollTotpUseCase` ya rechaza re-enrolamiento de cuentas con `totpEnabled=true`, pero conviene uniformar la política de rate limiting en toda la superficie de auth.
- **Alertas de seguridad desactivadas en silencio si `RESEND_API_KEY` falta.** El sistema arranca sano y `/api/health` responde 200, pero las alertas `BACKUP_CODE_USED`/reuso de refresh token no se envían y no hay ningún aviso en los logs de arranque — solo aparece un `console.warn` en el momento exacto en que se pierde una alerta. Considerar un `Logger.warn` explícito al bootear si la clave no está configurada.

## Calidad de código / DX

- **El glob de lint de `apps/api`** (`eslint "src/**/*.ts"`) excluye `test/` y `prisma/` — el propio test e2e que reproduce el exploit de 2FA (Módulo 1) y el script `seed-super-admin.ts` nunca pasan por análisis estático. Ampliar a `eslint "{src,test,prisma}/**/*.ts"`.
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
