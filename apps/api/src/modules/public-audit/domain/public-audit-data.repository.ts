import {
  AuditParticipant, DrawResultForAudit, EventForAudit, PrizeDeliveryForAudit, ReceivingWalletForAudit, WinnerForAudit,
} from "./public-audit-data";

export const PUBLIC_AUDIT_DATA_REPOSITORY = Symbol("PublicAuditDataRepository");

export interface PublicAuditDataRepository {
  findEventForAudit(eventId: string): Promise<EventForAudit | null>;
  listApprovedParticipantsBeforeCutoff(eventId: string, cutoffAt: Date): Promise<AuditParticipant[]>;
  countApprovedParticipantsLive(eventId: string): Promise<number>;
  findDrawResult(eventId: string): Promise<DrawResultForAudit | null>;
  findWinner(eventId: string): Promise<WinnerForAudit | null>;
  findPrizeDelivery(eventDrawWinnerId: string): Promise<PrizeDeliveryForAudit | null>;
  listReceivingWallets(eventId: string): Promise<ReceivingWalletForAudit[]>;
}
