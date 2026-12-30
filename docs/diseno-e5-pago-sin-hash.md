# E5 · Pago automático sin enviar el hash — diseño para aprobación

Estado: **solo diseño, sin código.** Toca la validación de pagos, así que necesita la aprobación de Carlos antes de implementarse (docs/contexto-fase-2.md §7).

## Idea
Cada orden reservada recibe un **monto único** (el total más una "firma" en los decimales, ej. 4.013700 USDT). Un vigilante revisa las transferencias entrantes de USDT/USDC a la wallet receptora; si llega una transferencia **finalizada** con ese monto exacto dentro del plazo de la reserva, la orden se aprueba sola con las mismas validaciones de siempre. Pegar el hash se mantiene como respaldo.

## Reglas
1. **Monto único:** `totalValue` real + sufijo de 4 decimales (0.0001–0.0099 por orden, máx. ~0.01 USDT de más por orden) elegido al azar entre los no usados por órdenes abiertas (RESERVADA / PAGO_EN_VERIFICACION) del mismo evento y moneda. Se guarda en `Order.payableAmount` (nuevo campo, único parcial entre órdenes abiertas por evento+moneda). El precio de la orden (`totalValue`) no cambia; la UI muestra el monto exacto a pagar con aviso "paga exactamente este monto".
2. **Aprobación automática:** transferencia finalizada (tag `finalized`, Ankr/Chainstack cruzados), token y wallet correctos, `amount == payableAmount` exacto, hash no usado antes, y la orden sigue RESERVADA o PAGO_EN_VERIFICACION y no excluida. Se aprueba con el mismo camino de decisión de hoy (`decidePayment`) y se guarda el hash encontrado.
3. **Monto distinto** (comisión de exchange, redondeo, pago de más o de menos): no se aprueba sola. Se muestra "pega tu hash" (flujo actual, que ya decide aprobado / rechazado / revisión) o la transferencia queda como **huérfana** en una lista para el operador.
4. **Transferencias huérfanas:** toda transferencia entrante que no corresponda a ninguna orden se registra (hash, monto, remitente, bloque) y se muestra al operador; así se detectan pagos tardíos o con monto incorrecto y se pueden devolver a mano.
5. **Congelamiento (E3):** el vigilante deja de aprobar órdenes tras T − 10 min (lo que llegue después va a devolución, como hoy).
6. **Idempotencia:** hash único en base de datos; el vigilante guarda el último bloque revisado (cursor) y es seguro reiniciarlo; si el RPC falla, no avanza el cursor.
7. **Seguridad:** solo lee la cadena (`eth_getLogs` Transfer con `to` = wallet receptora); nunca claves privadas. Cada aprobación automática queda en auditoría (`PAYMENT_AUTO_APPROVED`) con el bloque y el hash.

## Piezas
- Migración: `Order.payableAmount`, tabla `IncomingTransfer` (hash único, monto, remitente, bloque, orderId opcional, estado), `WatcherCursor`.
- Backend: asignación del monto único en reserva; `PaymentWatcherScheduler` (cada ~15 s); caso de uso de conciliación; endpoint de transferencias huérfanas (SUPER_ADMIN/OPERATOR).
- Web: pantalla de pago muestra monto exacto y se actualiza sola al aprobarse (polling); respaldo "ya pagué, pegar hash".
- Pruebas: unitarias del emparejamiento, integración con base real y RPC simulado (pago exacto, de menos, de más, duplicado, tardío, cursor/reinicio, carrera con el congelamiento); **checkpoint de Carlos en BSC Testnet**.

## Decisiones que necesito de Carlos
1. ¿Aprueba el sufijo de decimales (hasta ~0.01 USDT de más por orden) o prefiere otro mecanismo?
2. ¿Qué hacer con un pago de monto distinto: dejarlo huérfano para el operador (recomendado) o aprobar si es ≥ al total?
3. ¿Frecuencia del vigilante (15 s recomendado) y límite de consultas del plan RPC?
