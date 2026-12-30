import { FREEZE_MINUTES_BEFORE_DRAW } from "../../lottery/domain/draw-rule-ab";
import { EventStatus } from "../../campaigns/domain/event";
import { OrderStatus } from "../../orders/domain/order";

export interface EventPostponement {
  id: string;
  eventId: string;
  previousDate: Date;
  newDate: Date;
  reason: string;
  actorUserId: string;
  createdAt: Date;
}

export const MIN_REASON_LENGTH = 10;
export const MAX_REASON_LENGTH = 500;

/** "invalid": dato mal enviado (400). "conflict": el estado actual no lo permite (409). */
export class PostponementRuleError extends Error {
  constructor(public readonly kind: "invalid" | "conflict", message: string) {
    super(message);
  }
}

interface EventState { status: EventStatus; drawRuleVersion: number; eventDate: Date }

function freezeTime(eventDate: Date): number {
  return eventDate.getTime() - FREEZE_MINUTES_BEFORE_DRAW * 60_000;
}

function assertOpenForChanges(event: EventState, hasFreeze: boolean, now: Date): void {
  if (event.status !== "ACTIVA") throw new PostponementRuleError("conflict", "solo se puede cambiar el sorteo de un evento activo");
  if (event.drawRuleVersion < 2) throw new PostponementRuleError("conflict", "este evento usa la regla de sorteo original y no admite aplazamiento");
  if (hasFreeze || now.getTime() >= freezeTime(event.eventDate)) {
    throw new PostponementRuleError("conflict", "la lista de números ya se congeló (10 minutos antes del sorteo): no se puede cambiar");
  }
}

/**
 * Solo se puede POSPONER (nunca adelantar), antes del congelamiento, con motivo escrito.
 * Así nadie puede elegir un momento que le convenga: el sorteo sigue usando el bloque de la nueva hora.
 */
export function assessPostponement(input: { event: EventState; hasFreeze: boolean; now: Date; newDate: Date; reason: string }): void {
  const reason = input.reason.trim();
  if (reason.length < MIN_REASON_LENGTH || reason.length > MAX_REASON_LENGTH) {
    throw new PostponementRuleError("invalid", `el motivo debe tener entre ${MIN_REASON_LENGTH} y ${MAX_REASON_LENGTH} caracteres`);
  }
  if (Number.isNaN(input.newDate.getTime())) throw new PostponementRuleError("invalid", "fecha inválida");
  if (input.newDate.getTime() <= input.event.eventDate.getTime()) {
    throw new PostponementRuleError("invalid", "la nueva fecha debe ser posterior a la actual: el sorteo solo se puede posponer");
  }
  if (input.newDate.getTime() <= input.now.getTime()) throw new PostponementRuleError("invalid", "la nueva fecha debe estar en el futuro");
  assertOpenForChanges(input.event, input.hasFreeze, input.now);
}

/** Devolución voluntaria tras un aplazamiento: solo órdenes aprobadas y antes del congelamiento. */
export function assessRefundRequest(input: { orderStatus: OrderStatus; event: EventState; hasFreeze: boolean; postponementCount: number; now: Date }): void {
  if (input.orderStatus !== "APROBADA") throw new PostponementRuleError("conflict", "solo las órdenes aprobadas pueden pedir devolución");
  if (input.postponementCount === 0) throw new PostponementRuleError("conflict", "el sorteo de este evento no fue pospuesto");
  assertOpenForChanges(input.event, input.hasFreeze, input.now);
}
