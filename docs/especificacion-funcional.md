# VERIXC — Especificación funcional original

> Convertido desde `VERIXC.docx` (jul 2026). Las decisiones posteriores que la modifican están en `docs/decisiones-2026-12.md` y prevalecen sobre este documento.

============================================================

VERIXC - ESPECIFICACIÓN FUNCIONAL V1.0

============================================================

Nombre de la Plataforma:

VERIXC

Slogan Principal:

Campañas promocionales verificables con blockchain

Slogan Secundario:

Cada resultado puede ser verificado por ti mismo.

Descripción Oficial:

VERIXC es una plataforma de campañas promocionales verificables mediante blockchain y auditoría pública, diseñada para ofrecer transparencia total en cada evento, permitiendo que cualquier participante pueda comprobar por sí mismo la legitimidad de los resultados, los participantes registrados y la entrega de los premios.

============================================================

1\. OBJETIVO DEL PROYECTO

============================================================

Desarrollar una plataforma web PWA Mobile First que permita la creación y administración de campañas promocionales con múltiples eventos y premios, utilizando blockchain o loterías oficiales como mecanismo de selección de ganadores.

El sistema debe priorizar:

\- Transparencia.

\- Auditoría pública.

\- Verificación blockchain.

\- Facilidad de uso.

\- Seguridad.

\- Escalabilidad.

============================================================

2\. STACK TECNOLÓGICO

============================================================

Frontend:

\- React

\- Vite

\- TypeScript

\- Tailwind CSS

\- PWA

Backend:

\- NestJS

\- TypeScript

Base de Datos:

\- PostgreSQL

Infraestructura:

\- VPS Linux

\- Nginx

\- SSL

\- PM2 o Docker

Blockchain:

\- BNB Smart Chain (BSC)

Tokens soportados:

\- USDT BEP20

\- USDC BEP20

============================================================

3\. FILOSOFÍA DEL SISTEMA

============================================================

La transparencia no se promete, se verifica.

Cada resultado debe poder ser auditado por cualquier participante.

Toda la información pública necesaria deberá estar disponible dentro del sistema para que cualquier persona pueda comprobar:

\- Participantes.

\- Ganadores.

\- Método utilizado.

\- Resultado obtenido.

\- Hashes.

\- Bloques blockchain.

\- Entrega de premios.

============================================================

4\. TIPOS DE USUARIO

============================================================

Público:

\- No requiere registro.

\- No requiere login.

Super Administrador:

\- Acceso completo.

\- Login obligatorio.

No existirán usuarios registrados normales.

============================================================

5\. MÉTODOS DE SELECCIÓN DE GANADORES

============================================================

A. Blockchain Verificable

El sistema determina automáticamente el resultado.

Proceso:

1\. Llega la fecha y hora del evento.

2\. Se consulta el último bloque minado de BSC.

3\. Se obtiene el hash completo del bloque.

4\. Se concatena:

hash_del_bloque + id_evento

5\. Se aplica SHA256.

6\. Se convierte a entero.

7\. Se aplica módulo según cantidad de dígitos.

2 dígitos:

resultado % 100

3 dígitos:

resultado % 1000

4 dígitos:

resultado % 10000

8\. Se agregan ceros a la izquierda cuando sea necesario.

Ejemplos:

7 =\> 0007

83 =\> 0083

542 =\> 0542

Todo el proceso debe ser visible públicamente.

------------------------------------------------------------

B. Lotería Oficial

El administrador registra:

\- Nombre de la lotería.

\- URL oficial.

\- Resultado ganador.

Opcional:

\- Captura de pantalla.

El resultado se publica junto con la fuente oficial.

============================================================

6\. CAMPAÑAS

============================================================

Una campaña representa una promoción completa.

Ejemplo:

Campaña:

Festival Cripto 5000 USDT

La campaña contiene:

\- Nombre

\- Descripción

\- Imagen

\- Estado

\- Moneda

\- Reglas

\- Eventos

Estados:

\- Borrador

\- Activa

\- Finalizada

\- Cancelada

============================================================

7\. EVENTOS

============================================================

Cada campaña puede tener múltiples eventos.

Ejemplo:

Evento 1

100 USDT

Evento 2

200 USDT

Evento 3

500 USDT

Evento Principal

4200 USDT

Todos los eventos son configurables.

Cada evento tendrá:

\- Nombre

\- Premio

\- Fecha

\- Hora

\- Método de selección

\- Cantidad de dígitos

\- Estado

============================================================

8\. CONFIGURACIÓN DE NÚMEROS

============================================================

Cantidad de dígitos:

\- 2

\- 3

\- 4

Ejemplos:

2 dígitos:

00-99

3 dígitos:

000-999

4 dígitos:

0000-9999

============================================================

9\. COMPRA DE PARTICIPACIONES

============================================================

No existe registro de usuarios.

El participante diligencia:

\- Nombre público

\- WhatsApp

\- Telegram (opcional)

\- Correo (opcional)

El nombre público será visible públicamente.

WhatsApp y Telegram serán privados.

============================================================

10\. ÓRDENES

============================================================

El participante no compra números directamente.

El participante crea una ORDEN.

Ejemplo:

Orden \#784

Números:

2006

1458

7788

3001

9000

Cantidad:

5

Valor unitario:

2 USDT

Total:

10 USDT

============================================================

11\. RESERVA DE NÚMEROS

============================================================

Al crear una orden:

Los números quedan reservados durante:

15 minutos

Durante ese tiempo:

Nadie más puede comprarlos.

Si no se recibe pago:

Estado:

EXPIRADA

Los números vuelven a estar disponibles.

============================================================

12\. CONFIGURACIÓN DE REPETICIÓN DE NÚMEROS

============================================================

Configurable por evento.

Opciones:

\- 1 comprador máximo

\- 2 compradores máximos

\- 3 compradores máximos

\- 5 compradores máximos

\- 10 compradores máximos

\- Valor personalizado

Cuando se alcanza el límite:

Número agotado.

============================================================

13\. PAGOS

============================================================

Monedas:

\- USDT BEP20

\- USDC BEP20

Red:

\- BNB Smart Chain

Proceso:

1\. Usuario realiza pago.

2\. Envía hash.

3\. Sistema valida automáticamente.

Validaciones:

\- Existe transacción.

\- Confirmada.

\- Wallet correcta.

\- Token correcto.

\- Hash no utilizado.

\- Monto correcto.

============================================================

14\. ESTADOS DE ÓRDENES

============================================================

RESERVADA

Esperando pago.

PAGO_EN_VERIFICACION

Hash recibido.

APROBADA

Pago válido.

RECHAZADA

Pago inválido.

EXPIRADA

No pagó en 15 minutos.

CANCELADA

Cancelada por administrador.

REQUIERE_REVISION

Monto incorrecto.

============================================================

15\. PAGOS CON MONTOS INCORRECTOS

============================================================

Si envía menos dinero:

REQUIERE_REVISION

Mensaje:

"Tu pago es inferior al valor requerido.

Comunícate con soporte."

Si envía más dinero:

La orden puede aprobarse.

Mostrar mensaje:

"Se detectó un pago superior al requerido.

Si deseas solicitar devolución del excedente,

comunícate con soporte."

============================================================

16\. HASHES DUPLICADOS

============================================================

Cada hash solo puede utilizarse una vez.

Si ya existe:

Rechazar automáticamente.

Mensaje:

"Este hash ya fue registrado anteriormente."

============================================================

17\. WALLETS

============================================================

El administrador podrá:

\- Agregar wallet.

\- Editar wallet.

\- Activar wallet.

\- Desactivar wallet.

Se mantendrá historial completo.

Nunca sobrescribir registros.

============================================================

18\. GANADORES SIN COINCIDENCIA

============================================================

Si el número ganador no fue comprado:

El sistema publica:

"No existe ganador para este evento.

Se realizará una nueva búsqueda en 20 minutos."

A los 20 minutos:

Se utiliza un nuevo bloque.

El proceso se repite hasta encontrar ganador.

Todo queda registrado en auditoría.

============================================================

19\. ENTREGA DE PREMIOS

============================================================

El administrador se comunica con el ganador.

Solicita wallet destino.

Realiza transferencia.

Registra:

\- Hash de la transacción.

\- Fecha.

\- Hora.

Información pública.

============================================================

20\. TRANSPARENCIA PÚBLICA

============================================================

Mostrar:

\- Participantes.

\- Cantidad de participantes.

\- Ganadores.

\- Wallet receptora.

\- Resultado.

\- Método utilizado.

\- Historial.

============================================================

21\. PDF OFICIAL

============================================================

Antes de cada evento:

Generar PDF oficial.

Contenido:

\- Participantes.

\- Números.

\- Fechas.

Disponible para descarga pública.

============================================================

22\. HASH SHA256 DEL PDF

============================================================

Generar hash SHA256.

Publicarlo públicamente.

Permitir:

Verificar Integridad

Proceso:

Usuario sube PDF.

Sistema recalcula hash.

Resultado:

✓ Documento auténtico

o

✗ Documento modificado

============================================================

23\. MÓDULO DE AUDITORÍA

============================================================

Sección independiente.

Mostrar:

\- Bloque utilizado.

\- Hash blockchain.

\- ID del evento.

\- Fórmula utilizada.

\- Resultado calculado.

\- PDF oficial.

\- SHA256 PDF.

\- Historial de intentos.

\- Ganador final.

\- Hash de entrega del premio.

============================================================

24\. LANDING PAGE

============================================================

Sección Hero

VERIXC

Campañas promocionales verificables con blockchain

Cada resultado puede ser verificado por ti mismo.

------------------------------------------------------------

¿Cómo funciona?

1\. Selecciona tus números.

2\. Realiza tu pago.

3\. El sistema verifica tu transacción.

4\. Participas automáticamente.

5\. El resultado se genera mediante blockchain o lotería oficial.

------------------------------------------------------------

Transparencia

\- Blockchain verificable.

\- Loterías oficiales.

\- Auditoría pública.

\- PDF verificable.

\- Hash SHA256.

------------------------------------------------------------

Campañas activas

Listado dinámico.

------------------------------------------------------------

Últimos ganadores

Listado dinámico.

------------------------------------------------------------

Auditoría pública

Acceso a toda la información verificable.

------------------------------------------------------------

Preguntas frecuentes.

============================================================

25\. PRINCIPIOS FUNDAMENTALES DEL PROYECTO

============================================================

1\. Mobile First.

2\. PWA.

3\. Transparencia total.

4\. Auditoría pública.

5\. Verificación blockchain.

6\. Sin intervención humana en resultados blockchain.

7\. Historial completo de eventos.

8\. Información verificable por cualquier usuario.

9\. Escalable para futuras campañas.

10\. Cada resultado puede ser verificado por cualquier participante.

============================================================

FIN DE LA ESPECIFICACIÓN FUNCIONAL V1.0

VERIXC

============================================================
