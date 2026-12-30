import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { PUBLIC_AUDIT_DATA_REPOSITORY, PublicAuditDataRepository } from "../domain/public-audit-data.repository";
import { DRAW_ATTEMPT_HISTORY_REPOSITORY, DrawAttemptHistoryRepository } from "../domain/draw-attempt-history";
const FREEZE_MINUTES_BEFORE_DRAW = 10; // lottery/domain/draw-rule-ab.ts

import { GetOrGenerateEventAuditReportUseCase } from "./get-or-generate-event-audit-report.use-case";

const FORMULA_DESCRIPTION = "sha256(blockHash + eventId) mod 10^digitCount";
const FORMULA_DESCRIPTION_AB =
  "índice = sha256(blockHash + eventId) mod N, sobre la lista congelada de N números vendidos ordenada de menor a mayor (posición 0 = primer número)";
const RECALCULATION_STEPS_AB = [
  "1. Descarga la lista congelada de números vendidos (freeze.numbers) y verifica que su SHA256 coincide con freeze.numbersSha256.",
  "2. Busca en BNB Smart Chain el primer bloque cuyo timestamp sea mayor o igual a la hora del sorteo (eventDate) y confirma que es el bloque draw.blockNumber y que ya estaba finalizado.",
  "3. Calcula sha256(blockHash + eventId) con ambos textos en minúsculas, sin espacios, el hash empezando por 0x tal como lo devuelve la cadena, y toma el resultado como un número hexadecimal entero.",
  "4. índice = ese número mod N (N = draw.soldNumbersCount). El número ganador es freeze.numbers[índice].",
];

export interface PublicAuditEventData {
  eventId: string;
  campaignId: string;
  campaignName: string;
  eventName: string;
  eventDate: string;
  selectionMethod: "BLOCKCHAIN" | "LOTTERY";
  liveApprovedParticipantCount: number;
  drawRuleVersion: number;
  timeline: { closeAt: string; freezeAt: string; drawAt: string } | null;
  freeze: {
    frozenAt: string; numbersCount: number; numbersSha256: string; numbers: number[];
    approvedOrdersCount: number; excludedOrdersCount: number; lateFreeze: boolean;
  } | null;
  recalculationSteps: string[] | null;
  pdfReportStatus: "pendiente_cierre_ventas" | "disponible";
  pdfReport: { pdfUrl: string; pdfSha256: string; generatedAt: string; participantCount: number } | null;
  postponements: { previousDate: string; newDate: string; reason: string; postponedAt: string }[];
  wallets: { address: string; label: string | null; isActive: boolean; createdAt: string; deactivatedAt: string | null }[];
  draw: {
    method: "BLOCKCHAIN" | "LOTTERY";
    status: "PENDIENTE" | "SIN_GANADOR_REINTENTANDO" | "COMPLETADO";
    winningNumber: string | null;
    blockNumber: string | null;
    blockHash: string | null;
    sha256Hash: string | null;
    formulaDescription: string;
    winnerIndex: number | null;
    soldNumbersCount: number | null;
    blockTimestamp: string | null;
    blockFinalized: boolean | null;
    crossChecked: boolean | null;
    crossCheckWarning: string | null;
    lotteryName: string | null;
    officialUrl: string | null;
    screenshotUrl: string | null;
  } | null;
  attemptHistory: { action: string; createdAt: string; detail: Record<string, unknown> }[];
  winner: {
    publicName: string;
    numbers: number[];
    quantity: number;
    prizeDelivery: {
      destinationWallet: string; deliveryTxHash: string; deliveredAt: string;
      verifiedOnChain: boolean; verifiedBlockNumber: string | null; verifiedAmount: string | null;
    } | null;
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

    const isAb = event.drawRuleVersion >= 2;
    const [reportResult, liveCount, drawResult, winner, wallets, attemptHistory, freeze, postponements] = await Promise.all([
      this.getOrGenerateReport.execute(eventId),
      this.publicAuditDataRepository.countApprovedParticipantsLive(eventId),
      this.publicAuditDataRepository.findDrawResult(eventId),
      this.publicAuditDataRepository.findWinner(eventId),
      this.publicAuditDataRepository.listReceivingWallets(eventId),
      this.drawAttemptHistoryRepository.listByEvent(eventId),
      isAb ? this.publicAuditDataRepository.findFreeze(eventId) : Promise.resolve(null),
      this.publicAuditDataRepository.listPostponements(eventId),
    ]);

    const prizeDelivery = winner ? await this.publicAuditDataRepository.findPrizeDelivery(winner.eventDrawWinnerId) : null;

    return {
      eventId: event.id, campaignId: event.campaignId, campaignName: event.campaignName, eventName: event.eventName,
      eventDate: event.eventDate.toISOString(), selectionMethod: event.selectionMethod,
      liveApprovedParticipantCount: liveCount,
      drawRuleVersion: isAb ? event.drawRuleVersion : 1,
      timeline: isAb
        ? {
            closeAt: new Date(event.eventDate.getTime() - event.salesCutoffMinutes * 60_000).toISOString(),
            freezeAt: new Date(event.eventDate.getTime() - FREEZE_MINUTES_BEFORE_DRAW * 60_000).toISOString(),
            drawAt: event.eventDate.toISOString(),
          }
        : null,
      freeze: freeze
        ? {
            frozenAt: freeze.frozenAt.toISOString(), numbersCount: freeze.numbers.length, numbersSha256: freeze.numbersSha256,
            numbers: freeze.numbers, approvedOrdersCount: freeze.approvedOrdersCount,
            excludedOrdersCount: freeze.excludedOrdersCount, lateFreeze: freeze.lateFreeze,
          }
        : null,
      postponements: postponements.map((p) => ({ previousDate: p.previousDate.toISOString(), newDate: p.newDate.toISOString(), reason: p.reason, postponedAt: p.createdAt.toISOString() })),
      recalculationSteps: isAb && drawResult?.method === "BLOCKCHAIN" ? RECALCULATION_STEPS_AB : null,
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
            formulaDescription: isAb ? FORMULA_DESCRIPTION_AB : FORMULA_DESCRIPTION,
            winnerIndex: drawResult.winnerIndex ?? null, soldNumbersCount: drawResult.soldNumbersCount ?? null,
            blockTimestamp: drawResult.blockTimestamp ? drawResult.blockTimestamp.toISOString() : null,
            blockFinalized: drawResult.blockFinalized ?? null, crossChecked: drawResult.crossChecked ?? null,
            crossCheckWarning: isAb && drawResult.status === "COMPLETADO" && drawResult.crossChecked === false
              ? "Este sorteo se calculó con un solo proveedor RPC: no hubo verificación cruzada Ankr/Chainstack. Verifica el bloque tú mismo en BscScan."
              : null,
            lotteryName: drawResult.lotteryName,
            officialUrl: drawResult.officialUrl, screenshotUrl: drawResult.screenshotUrl,
          }
        : null,
      attemptHistory: attemptHistory.map((a) => ({ action: a.action, createdAt: a.createdAt.toISOString(), detail: a.detail })),
      winner: winner
        ? {
            publicName: winner.publicName, numbers: winner.numbers, quantity: winner.quantity,
            prizeDelivery: prizeDelivery
              ? { destinationWallet: prizeDelivery.destinationWallet, deliveryTxHash: prizeDelivery.deliveryTxHash, deliveredAt: prizeDelivery.deliveredAt.toISOString(),
                  verifiedOnChain: prizeDelivery.verifiedOnChain, verifiedBlockNumber: prizeDelivery.verifiedBlockNumber, verifiedAmount: prizeDelivery.verifiedAmount }
              : null,
          }
        : null,
    };
  }
}
