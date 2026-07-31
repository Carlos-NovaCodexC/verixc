import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { PUBLIC_AUDIT_DATA_REPOSITORY, PublicAuditDataRepository } from "../domain/public-audit-data.repository";
import { DRAW_ATTEMPT_HISTORY_REPOSITORY, DrawAttemptHistoryRepository } from "../domain/draw-attempt-history";
import { GetOrGenerateEventAuditReportUseCase } from "./get-or-generate-event-audit-report.use-case";

const FORMULA_DESCRIPTION = "sha256(blockHash + eventId) mod 10^digitCount";

export interface PublicAuditEventData {
  eventId: string;
  campaignId: string;
  campaignName: string;
  eventName: string;
  eventDate: string;
  selectionMethod: "BLOCKCHAIN" | "LOTTERY";
  liveApprovedParticipantCount: number;
  pdfReportStatus: "pendiente_cierre_ventas" | "disponible";
  pdfReport: { pdfUrl: string; pdfSha256: string; generatedAt: string; participantCount: number } | null;
  wallets: { address: string; label: string | null; isActive: boolean; createdAt: string; deactivatedAt: string | null }[];
  draw: {
    method: "BLOCKCHAIN" | "LOTTERY";
    status: "PENDIENTE" | "SIN_GANADOR_REINTENTANDO" | "COMPLETADO";
    winningNumber: string | null;
    blockNumber: string | null;
    blockHash: string | null;
    sha256Hash: string | null;
    formulaDescription: string;
    lotteryName: string | null;
    officialUrl: string | null;
    screenshotUrl: string | null;
  } | null;
  attemptHistory: { action: string; createdAt: string; detail: Record<string, unknown> }[];
  winner: {
    publicName: string;
    numbers: number[];
    quantity: number;
    prizeDelivery: { destinationWallet: string; deliveryTxHash: string; deliveredAt: string } | null;
  } | null;
}

@Injectable()
export class GetEventAuditDataUseCase {
  constructor(
    @Inject(PUBLIC_AUDIT_DATA_REPOSITORY) private readonly publicAuditDataRepository: PublicAuditDataRepository,
    @Inject(DRAW_ATTEMPT_HISTORY_REPOSITORY) private readonly drawAttemptHistoryRepository: DrawAttemptHistoryRepository,
    private readonly getOrGenerateReport: GetOrGenerateEventAuditReportUseCase,
  ) {}

  async execute(eventId: string): Promise<PublicAuditEventData> {
    const event = await this.publicAuditDataRepository.findEventForAudit(eventId);
    if (!event) throw new NotFoundException("evento no encontrado");

    const [reportResult, liveCount, drawResult, winner, wallets, attemptHistory] = await Promise.all([
      this.getOrGenerateReport.execute(eventId),
      this.publicAuditDataRepository.countApprovedParticipantsLive(eventId),
      this.publicAuditDataRepository.findDrawResult(eventId),
      this.publicAuditDataRepository.findWinner(eventId),
      this.publicAuditDataRepository.listReceivingWallets(eventId),
      this.drawAttemptHistoryRepository.listByEvent(eventId),
    ]);

    const prizeDelivery = winner ? await this.publicAuditDataRepository.findPrizeDelivery(winner.eventDrawWinnerId) : null;

    return {
      eventId: event.id, campaignId: event.campaignId, campaignName: event.campaignName, eventName: event.eventName,
      eventDate: event.eventDate.toISOString(), selectionMethod: event.selectionMethod,
      liveApprovedParticipantCount: liveCount,
      pdfReportStatus: reportResult.status,
      pdfReport: reportResult.status === "disponible"
        ? {
            pdfUrl: reportResult.report.pdfPath, pdfSha256: reportResult.report.pdfSha256,
            generatedAt: reportResult.report.generatedAt.toISOString(), participantCount: reportResult.report.participantCount,
          }
        : null,
      wallets: wallets.map((w) => ({
        address: w.address, label: w.label, isActive: w.isActive,
        createdAt: w.createdAt.toISOString(), deactivatedAt: w.deactivatedAt ? w.deactivatedAt.toISOString() : null,
      })),
      draw: drawResult
        ? {
            method: drawResult.method, status: drawResult.status, winningNumber: drawResult.winningNumber,
            blockNumber: drawResult.blockNumber, blockHash: drawResult.blockHash, sha256Hash: drawResult.sha256Hash,
            formulaDescription: FORMULA_DESCRIPTION, lotteryName: drawResult.lotteryName,
            officialUrl: drawResult.officialUrl, screenshotUrl: drawResult.screenshotUrl,
          }
        : null,
      attemptHistory: attemptHistory.map((a) => ({ action: a.action, createdAt: a.createdAt.toISOString(), detail: a.detail })),
      winner: winner
        ? {
            publicName: winner.publicName, numbers: winner.numbers, quantity: winner.quantity,
            prizeDelivery: prizeDelivery
              ? { destinationWallet: prizeDelivery.destinationWallet, deliveryTxHash: prizeDelivery.deliveryTxHash, deliveredAt: prizeDelivery.deliveredAt.toISOString() }
              : null,
          }
        : null,
    };
  }
}
