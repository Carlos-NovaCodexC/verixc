# E5 · Pago automático sin enviar el hash — diseño para aprobación

Estado: **aprobado por Carlos (30 dic) con los ajustes de abajo e implementado en la rama `fase2/e5-pago-sin-hash`.** Falta su validación manual en BSC Testnet.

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


## Ajustes aprobados por Carlos (30 dic)
1. **Firma por wallet+token, no por campaña:** el monto solo debe ser único entre órdenes **abiertas** que pagan a la misma wallet receptora y token (aunque sean de campañas distintas). Al cerrarse la orden (expirada, cancelada, aprobada…) su monto queda libre y puede repetirse en otras campañas. Rango de la firma: 0.0001–0.0099; si se agota, se amplía hasta 0.0999; si también se agota, la reserva responde 409 "demasiadas reservas simultáneas".
2. **Aviso visible en la pantalla de pago:** "Debes pagar el monto exacto para que el sistema reconozca tu pago automáticamente. Si envías otro monto, deberás pegar el hash de la transacción." Botón para copiar el monto exacto.
3. **Monto distinto (siempre vía hash pegado):** si paga **menos** que el total → queda en revisión (ya funcionaba). Si paga **más** → se aprueba, se guarda el excedente (`Order.excessAmount`, en la auditoría `PAYMENT_VALIDATED`) y a la persona se le muestra que pagó de más, que puede pedir el excedente por mensaje privado y que la devolución la paga ella (costo de la transacción). El excedente se mide contra el monto firmado; pagar entre el total y el monto firmado no cuenta como excedente.
4. **Frecuencia 15 s sin cobros:** ver "Consumo y tope" abajo.

## Consumo y tope (nunca debe generar cobros)
- Cada ciclo (15 s) con órdenes abiertas hace **2 llamadas por proveedor** (bloque finalizado + `eth_getLogs`). Peor caso (órdenes abiertas las 24 h todo el mes): 2 × 5 760 ciclos/día × 30 ≈ **345 600 llamadas al mes por proveedor**. Si no hay órdenes abiertas **no se hace ninguna llamada**, así que el consumo real es menor.
- Planes: Chainstack Developer incluye 3 M de unidades/mes y cobra excedente; Ankr Freemium incluye 200 M de créditos/mes. Con el peor caso se usa ~12 % de Chainstack (si cada llamada costara 1 unidad; si `eth_getLogs` pesara más, el margen sigue siendo amplio).
- **Tope configurable:** contador mensual de llamadas por proveedor (`RpcUsage`). `PAYMENT_WATCHER_MONTHLY_CALL_CAP` (por defecto 1 000 000 por proveedor, muy por debajo del plan). Al alcanzarlo el vigilante **se pausa**, queda en la auditoría (`PAYMENT_WATCHER_PAUSED`), se envía un aviso por email al Super Admin (una vez) y el pago pegando el hash **sigue funcionando**. Estado visible en `GET /payments/watcher/status`.
- Las consultas de sorteo, verificación de hash y entrega de premio **no** se cuentan en el tope (son pocas); si se quiere, se pueden sumar después.

## Limitaciones conocidas
- Un pago cuyo bloque se finaliza **después** de vencer la reserva (15 min) no se aprueba solo: queda como transferencia huérfana para el operador (devolución o aprobación manual). Se recomienda pagar con tiempo.
- El vigilante empareja solo por monto exacto; una transferencia desde un exchange que descuente comisión nunca coincide y requiere pegar el hash.
- Transferencias menores a `PAYMENT_WATCHER_ORPHAN_MIN_AMOUNT` (0.1) sin orden asociada no se guardan (evita ruido de polvo).

## Correcciones tras QA (30 dic)

1. **Hora del bloque (crítico).** El vigilante solo aprueba si la hora del bloque de la transferencia es ≥ la creación de la orden y ≤ el vencimiento de su reserva (una orden que ya pegó su hash solo exige ser posterior a su creación). Sin hora de bloque conocida no se aprueba sola. La hora se obtiene una vez por bloque distinto (1–2 llamadas extra solo cuando hay transferencias).
2. **Enfriamiento de montos.** Una firma de decimales no se reutiliza hasta 24 h después del vencimiento de la reserva de la orden que la tuvo (`PAYABLE_AMOUNT_COOLDOWN_HOURS`, por defecto 24). Razonamiento: un pago tardío de una reserva vencida no puede confundirse con una orden nueva que recibió el mismo monto. Las órdenes abiertas siguen siendo únicas por wallet+token.
3. **Pago tardío con hash.** Una orden vencida (no excluida ni cancelada, evento activo y sin congelar) admite el hash: se valida en la cadena y, si es real y va a la wallet correcta, pasa a **revisión del operador** (`pago-tardio`), nunca se aprueba sola. La pantalla lo explica. La transferencia huérfana indica la orden vencida que tenía ese monto.
4. **Pausa por tope.** Aviso rojo/ámbar visible en "Revisión de pagos" (usa `/payments/watcher/status`), sin depender del email.

Limitación conocida: un pago tardío aprobado a mano por el operador debe verificar que los números sigan libres; si ya se vendieron, corresponde devolver.
