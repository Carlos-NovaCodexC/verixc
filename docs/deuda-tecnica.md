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

## Higiene de datos de test / DB compartida de desarrollo

- **Patrón confirmado de `afterAll` roto que contamina permanentemente la DB compartida de desarrollo.** Archivo confirmado con evidencia reproducida (no solo lectura de código): `apps/api/src/modules/prizes/infrastructure/prisma-event-draw-winner-list.repository.integration-spec.ts`. Su `afterAll` intenta `prisma.campaign.delete({ where: { id: campaignId } })` directamente, sin borrar antes los hijos (`EventDrawWinner`/`Order`/`EventDraw`/`Event`) que dependen de esa campaña mediante FK `RESTRICT`. El `delete` falla siempre, pero el error queda silenciado por `.catch(() => undefined)`, así que cada corrida de este archivo deja una campaña+evento+orden+sorteo+ganador huérfanos y permanentes. Encontrado y corregido incidentalmente durante el cierre del Módulo 8 (2026-07-31): se rastrearon 24 campañas huérfanas acumuladas solo en esa sesión de trabajo (nombre `"Campaña ganadores integración"`), causando que un test no relacionado de `public-winners` (que consulta correctamente "el ganador más reciente de toda la plataforma", sin scope por campaña) fallara de forma intermitente al recoger el huérfano más reciente en vez del propio seed del test. Los datos huérfanos ya fueron limpiados manualmente (borrado FK-ordenado) al cerrar el Módulo 8, pero **el archivo de test en sí no fue corregido** — arreglarlo es lógica de negocio/test, fuera del alcance puramente visual de ese módulo.
- **Síntoma observado más amplio, aún sin auditar archivo por archivo:** al hacer el checkpoint visual del panel de administración del Módulo 8, tanto el listado de campañas como el de usuarios (`UsersScreen`) mostraron cientos de filas con nombres/emails de patrones `*-e2e-*`, `desactivar-*`, `resetpassword-*`, `listado-*`, `operador-e2e-*`, etc. — muchos más de los que el único archivo confirmado arriba explica. Es evidencia de que el mismo tipo de gap de limpieza (o uno relacionado) probablemente existe en otros specs de integración/e2e que también escriben contra la DB compartida, pero **no se ha verificado archivo por archivo cuáles tienen el bug real** (a diferencia del hallazgo de arriba, que sí está reproducido) — no añadir esos otros archivos aquí como "confirmados" hasta auditarlos.

**Pendiente concreto — sesión dedicada de hardening de datos de test** (antes o después del Módulo 9, a decidir por el usuario):
1. Auditar todos los `*.integration-spec.ts` y `*.e2e-spec.ts` de `apps/api` que crean filas en tablas con dependientes por FK `RESTRICT` (cualquiera que toque `Campaign`/`Event`/`Order`/`User`), buscando específicamente el patrón "se borra el padre sin borrar los hijos primero" combinado con `.catch(() => undefined)` u otro manejo que silencie el error de la FK.
2. Corregir el orden de borrado en cada archivo confirmado, siguiendo el orden ya establecido en este proyecto: `EventDrawWinner`/`EventReceivingWallet`/`OrderNumber`/`PrizeDelivery` → `Order`/`EventDraw` → `Event` → `Campaign`; y `BackupCode`/`RefreshToken`/`StepUpToken` → `User`.
3. Limpiar la DB compartida de desarrollo una vez más a fondo después de las correcciones (para no volver a acumular sobre datos ya viejos), y confirmar con una corrida limpia de la suite completa (`--runInBand` incluido, para descartar contaminación entre archivos en la misma corrida) que ningún test depende accidentalmente de ser "el más reciente" en una tabla compartida sin scope propio.

## Historial

Este documento se creó al cerrar el Módulo 1 (2026-07-28), tras una revisión final de rama de 3 rondas de escrutinio adversarial que encontró y cerró un bypass crítico de 2FA (ver `.superpowers/sdd/` — directorio de trabajo ya eliminado tras el cierre del módulo, el historial completo de esa revisión vive en los mensajes de commit `4bd9d98`..`7eaed10`).

Sección "Higiene de datos de test / DB compartida de desarrollo" añadida al cerrar el Módulo 8 (2026-07-31).
