import {
  AuditParticipant, DrawResultForAudit, EventForAudit, FreezeForAudit, PrizeDeliveryForAudit, ReceivingWalletForAudit, WinnerForAudit,
} from "./public-audit-data";

export const PUBLIC_AUDIT_DATA_REPOSITORY = Symbol("PublicAuditDataRepository");

export interface PublicAuditDataRepository {
  findEventForAudit(eventId: string): Promise<EventForAudit | null>;
  listApprovedParticipantsBeforeCutoff(eventId: string, cutoffAt: Date): Promise<AuditParticipant[]>;
  /** Regla A+B: todas las órdenes APROBADAS (tras el congelamiento ya no entra ninguna más). */
  listApprovedParticipants(eventId: string): Promise<AuditParticipant[]>;
  findFreeze(eventId: string): Promise<FreezeForAudit | null>;
  countApprovedParticipantsLive(eventId: string): Promise<number>;
  findDrawResult(eventId: string): Promise<DrawResultForAudit | null>;
  findWinner(eventId: string): Promise<WinnerForAudit | null>;
  findPrizeDelivery(eventDrawWinnerId: string): Promise<PrizeDeliveryForAudit | null>;
  listReceivingWallets(eventId: string): Promise<ReceivingWalletForAudit[]>;
  /** Aplazamientos del sorteo (del más antiguo al más reciente), públicos. */
  listPostponements(eventId: string): Promise<{ previousDate: Date; newDate: Date; reason: string; createdAt: Date }[]>;
}
