import { CompleteDrawInput, EventDraw, FailedAttemptEvidence } from "./event-draw";

export const EVENT_DRAW_REPOSITORY = Symbol("EventDrawRepository");

export interface EventDrawRepository {
  // Reclama el próximo intento para eventId: crea la fila si no existe
  // (primer intento) o la actualiza si ya tocaba (updateMany condicional).
  // Devuelve false si otro proceso ya lo reclamó, o si todavía no toca.
  claimAttempt(eventId: string, now: Date): Promise<boolean>;
  findByEventId(eventId: string): Promise<EventDraw | null>;
  // Sin órdenes aprobadas todavía, o anomalía/RPC caído — no fue un
  // intento real de bloque, attemptCount no se incrementa.
  rescheduleWithoutProgress(eventId: string, nextAttemptAt: Date): Promise<void>;
  // Se consultó un bloque real y nadie tenía el número — attemptCount++.
  recordFailedAttempt(eventId: string, evidence: FailedAttemptEvidence, nextAttemptAt: Date): Promise<void>;
  completeDraw(eventId: string, input: CompleteDrawInput): Promise<void>;
  // LOTTERY: garantiza que exista la fila antes del registro manual — a
  // diferencia de BLOCKCHAIN (claimAttempt), aquí no hay scheduler que la
  // reclame antes; el propio caso de uso manual la crea en su primer uso.
  // Idempotente (upsert por eventId, que es @unique).
  // Evento sin ventas cancelado: la fila de intento ya no tiene sentido (solo si no se completó).
  deleteIfNotCompleted(eventId: string): Promise<void>;
  ensureExistsForManualEntry(eventId: string): Promise<void>;
}
