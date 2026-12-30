# VERIXC — Decisiones vigentes (diciembre 2026)

Estas decisiones son posteriores a `docs/especificacion-funcional.md` y **prevalecen sobre ella** donde se contradigan. Las aprobó Carlos (dueño del proyecto) entre el 29 y el 30 de diciembre de 2026.

Los mockups aprobados están en el lienzo "VERIXC — Mockups v2" en claude.ai. Son 9 pantallas: landing, evento, pago, consulta, reglas, auditoría y admin, cada una en versión celular y/o escritorio.

---

## 1. Privacidad y datos del participante
- **No hay política de datos ni términos legales.** Es un grupo cerrado (Telegram) que ya hace sorteos entre sus miembros.
- Anonimato: lo único público es el **apodo**. WhatsApp es privado y Telegram es opcional.
- **Se elimina el campo email** del formulario de compra y del modelo de la orden.
- Se agrega la página pública **"Reglas del sorteo"**: cómo participar, la reserva de 15 min, pagos de más o de menos, qué queda bloqueado, cómo se elige el ganador y cómo se entrega el premio.

## 2. Motor de sorteo: regla A + B (cambia la regla cerrada de CLAUDE.md §5)
- **A · Bloque anunciado de antemano.** Desde que se publica el evento queda fija la regla: *"el sorteo usa el primer bloque de BSC (el de número más bajo) cuyo timestamp sea ≥ la fecha y hora del sorteo, y solo cuando ya está finalizado"* (la finalidad nativa de BSC se mantiene). El bloque se busca por timestamp con búsqueda binaria vía RPC, con verificación cruzada Ankr/Chainstack. Si no coinciden, se reintenta **el mismo bloque**; nunca se cambia de bloque.
- **B · Ganador entre los números vendidos.** `índice = SHA256(blockHash + eventId) mod N`, donde N es la cantidad de números vendidos en la lista congelada (ordenada de menor a mayor). El ganador es el número en esa posición (base 0). **Siempre hay ganador con un solo bloque; desaparecen los reintentos de 20 min** de la especificación §18. Si un número tiene varios compradores (maxBuyersPerNumber > 1), comparten el premio, como hoy.
- Se versiona con `drawRuleVersion` en `Event`. **Los eventos que ya existen conservan la regla vieja.**
- La auditoría pública muestra la regla, el bloque, el hash, la hora del bloque, el SHA256, N, la posición y el número, con instrucciones para recalcularlo.

## 3. Cierre, congelamiento y "cero órdenes en verificación"
Siendo T la hora del sorteo:
1. **Cierre de compras: T − corte** (corte mínimo 60 min, configurable por evento). Las reservas se crean con `expiresAt = min(ahora + 15 min, cierre)`, así que al cierre no queda ninguna en RESERVADA.
2. **Ventana de resolución** (del cierre a T − 10 min): el admin ve una alerta prioritaria "X pagos por resolver" y recibe aviso.
3. **Congelamiento: T − 10 min.**
   - Toda orden que no esté APROBADA pasa al estado nuevo **`EXCLUIDA_DEVOLUCION`** y entra a una cola de devoluciones.
   - Se genera la lista congelada en el PDF oficial y **se publica su SHA256 antes de T**.
4. **Sorteo en T** con la regla A + B.

Casos borde que se deben probar: evento sin ventas (se cancela o reprograma con registro en auditoría), servidor caído en T (al volver calcula el mismo bloque) y RPC que no coinciden.

## 4. Integridad del evento
- **Desde la primera orden aprobada quedan bloqueados**: fecha del sorteo, cifras, método, precio, corte de ventas y `maxBuyersPerNumber`. Hoy `UpdateEventUseCase` permite cambiarlos en cualquier estado; es un bug crítico que hay que corregir.

## 5. Entrega del premio verificada en blockchain
- Al registrar la entrega, el backend **verifica on-chain** que la transacción existe, está finalizada, es USDT/USDC BEP20, va a la wallet destino y el monto es ≥ al premio. Si falla, no deja registrarla.
- Se agregan `prizeAmount` + `prizeCurrency` en `Event` (hoy `prizeDescription` es texto libre).
- DTO: validar el formato del hash (`^0x[0-9a-fA-F]{64}$`).
- En la interfaz pública todos los hashes y wallets llevan botones **Copiar** y **Ver en BscScan**, y la entrega muestra el sello "Verificado en blockchain".

## 6. Participación y consulta
- Selección de números: **cuadrícula por bloques de 100** + **casilla para escribir el número** (salta a su bloque). La API devuelve solo los números ocupados y el cliente calcula los libres. Nada nuevo se guarda en la base de datos. Opcional: filtrar por rango con `?from=&to=`.
- **Consultar mis números: solo con el WhatsApp.** Muestra las campañas activas en las que participa y el historial (ganó / no ganó), solo con apodo, números y estado. Protección: rate limiting estricto + Turnstile.
- **"Mis órdenes"** guardadas en el dispositivo (localStorage con try/catch): el comprador ve sus órdenes al volver sin escribir nada.

## 7. Avisos al comprador (sin email)
- Fase 1: botones "Avisar por WhatsApp" en el admin (enlace `wa.me` con mensaje prellenado) para orden aprobada y ganador.
- Fase 2 (futura): WhatsApp Business API.

## 8. Funciones nuevas aprobadas
- Visor del log de auditoría en el admin y exportación CSV de órdenes y ganadores.
- UX pública: cuenta regresiva, barra de % vendido, compartir y QR de pago con enlace a Trust Wallet/MetaMask.

## 9. Seguridad (obligatorio antes de lanzar)
- helmet / CSP / HSTS / Referrer-Policy en Nest y Nginx.
- Throttler global (`APP_GUARD`) + `limit_req` en Nginx. Incluye catálogo público, `GET /orders/:accessToken`, `/auth/2fa/enroll`, `/auth/password/change` y la consulta por WhatsApp.
- `RolesGuard` con **denegar por defecto**.
- Deuda de `docs/deuda-tecnica.md`: cookie de refresh, huecos del log de auditoría, aviso al arrancar si falta `RESEND_API_KEY` y glob de lint.

## 10. Forma de trabajo en la nube
- Opus como arquitecto y Sonnet como desarrollador.
- **Máximo 3 hilos Sonnet en paralelo, 2 por defecto.** Cada hilo tiene carpetas asignadas que no se cruzan.
- **1 solo hilo, en secuencia y con revisión de Carlos en cada etapa**, para: pagos, motor de sorteo, esquema de base de datos, auth/2FA y despliegue.
- Se quitaron los plugins Superpowers y UI/UX Pro Max. La identidad visual vive en los tokens de `apps/web/tailwind.config.ts` (ver CLAUDE.md §4).
