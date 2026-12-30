import { EventPostponement } from "./postponement";

export const EVENT_POSTPONEMENT_REPOSITORY = Symbol("EventPostponementRepository");

export interface PostponeInput { eventId: string; newDate: Date; reason: string; actorUserId: string; now: Date }
export interface RefundRequestInput { accessToken: string; now: Date }
export interface RefundRequestResult { orderId: string; eventId: string }

export interface EventPostponementRepository {
  /**
   * Transacción serializable: relee el evento, comprueba las reglas (activo, regla A+B, sin congelar,
   * antes de T−10, solo hacia adelante), cambia la fecha y registra el aplazamiento. Lanza PostponementRuleError.
   */
  postpone(input: PostponeInput): Promise<EventPostponement>;
  /** Orden APROBADA -> EXCLUIDA_DEVOLUCION (cola de devoluciones, libera sus números). null si el token no existe. */
  requestRefund(input: RefundRequestInput): Promise<RefundRequestResult | null>;
  listByEvent(eventId: string): Promise<EventPostponement[]>;
}
