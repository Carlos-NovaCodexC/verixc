import { EventFreeze, FreezeParams } from "./event-freeze";

export const EVENT_FREEZE_REPOSITORY = Symbol("EventFreezeRepository");

export interface EventFreezeRepository {
  findByEventId(eventId: string): Promise<EventFreeze | null>;
  /**
   * Congela el evento en una sola transacción serializable (idempotente: si ya está congelado
   * devuelve el congelamiento existente):
   *  - RESERVADA -> EXPIRADA;
   *  - PAGO_EN_VERIFICACION, REQUIERE_REVISION, RECHAZADA con hash y APROBADA después de la hora
   *    de congelamiento -> EXCLUIDA_DEVOLUCION (cola de devoluciones);
   *  - lista ordenada de números distintos de las órdenes APROBADAS + su SHA256.
   */
  freeze(eventId: string, params: FreezeParams): Promise<EventFreeze>;
  /** Eventos con regla A+B, ACTIVA, ya en hora de congelar (T - 10 min <= now) y sin congelar. */
  findEventIdsDueForFreeze(now: Date): Promise<string[]>;
}
