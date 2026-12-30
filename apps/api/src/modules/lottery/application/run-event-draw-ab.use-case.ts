import { Inject, Injectable } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { EVENT_REPOSITORY, EventRepository } from "../../campaigns/domain/event.repository";
import { BscRpcClient } from "../../payments/infrastructure/bsc-rpc.client";
import { computeWinnerIndex, selectWinningNumber } from "../domain/draw-rule-ab";
import { EVENT_DRAW_REPOSITORY, EventDrawRepository } from "../domain/event-draw.repository";
import { EVENT_FREEZE_REPOSITORY, EventFreezeRepository } from "../domain/event-freeze.repository";
import { FinalizeEventDrawUseCase } from "./finalize-event-draw.use-case";
import { FreezeEventUseCase } from "./freeze-event.use-case";

const NOT_FINAL_RETRY_MS = 30_000;
const ANOMALY_RETRY_MS = 60_000;

/**
 * Motor de sorteo con la regla A+B (docs/decisiones-2026-12.md §2):
 *  A. bloque = el primero de BSC con timestamp >= hora del sorteo, solo si ya está finalizado;
 *  B. ganador = posición SHA256(blockHash + eventId) mod N de la lista congelada de números vendidos.
 * Un único bloque, sin reintentos de bloque: los reintentos solo repiten la misma consulta
 * (la búsqueda es determinista) cuando el RPC falla, discrepa o el bloque aún no está finalizado.
 */
@Injectable()
export class RunEventDrawAbUseCase {
  constructor(
    @Inject(EVENT_DRAW_REPOSITORY) private readonly eventDrawRepository: EventDrawRepository,
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
    @Inject(EVENT_FREEZE_REPOSITORY) private readonly freezeRepository: EventFreezeRepository,
    private readonly freezeEvent: FreezeEventUseCase,
    private readonly bscRpcClient: BscRpcClient,
    private readonly finalizeEventDraw: FinalizeEventDrawUseCase,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(eventId: string, now: Date = new Date()): Promise<void> {
    const claimed = await this.eventDrawRepository.claimAttempt(eventId, now);
    if (!claimed) return;

    const event = await this.eventRepository.findById(eventId);
    if (!event || event.status !== "ACTIVA" || event.drawRuleVersion < 2) return;
    if (now.getTime() < event.eventDate.getTime()) return;

    // Servidor caído en T-10: al volver se congela ahora (marcado como tardío) y se sortea igual.
    const freeze = (await this.freezeRepository.findByEventId(eventId)) ?? (await this.freezeEvent.execute(eventId, now));
    if (!freeze) return;

    if (freeze.numbers.length === 0) {
      await this.eventRepository.update(eventId, { status: "CANCELADA" });
      await this.eventDrawRepository.deleteIfNotCompleted(eventId);
      await this.recordAuditEvent.execute({
        actorUserId: null, action: "EVENT_CANCELLED_NO_SALES", entityType: "Event", entityId: eventId, ip: null, userAgent: null,
        metadata: { reason: "sin números vendidos al congelar", numbersSha256: freeze.numbersSha256 },
      });
      return;
    }

    const block = await this.bscRpcClient.findDrawBlock(event.eventDate);

    if (block.kind === "not-final-yet") {
      await this.eventDrawRepository.rescheduleWithoutProgress(eventId, new Date(now.getTime() + NOT_FINAL_RETRY_MS));
      return;
    }
    if (block.kind === "anomaly") {
      await this.eventDrawRepository.rescheduleWithoutProgress(eventId, new Date(now.getTime() + ANOMALY_RETRY_MS));
      await this.recordAuditEvent.execute({
        actorUserId: null, action: "DRAW_PROVIDER_ANOMALY", entityType: "Event", entityId: eventId, ip: null, userAgent: null,
        metadata: { ankrSummary: block.ankrSummary, chainstackSummary: block.chainstackSummary },
      });
      return;
    }
    if (block.kind === "unavailable") {
      await this.eventDrawRepository.rescheduleWithoutProgress(eventId, new Date(now.getTime() + ANOMALY_RETRY_MS));
      await this.recordAuditEvent.execute({
        actorUserId: null, action: "DRAW_RPC_UNAVAILABLE", entityType: "Event", entityId: eventId, ip: null, userAgent: null,
      });
      return;
    }

    const { sha256Hash, index } = computeWinnerIndex(block.blockHash, eventId, freeze.numbers.length);
    const winningNumber = selectWinningNumber(freeze.numbers, index, event.digitCount);

    await this.finalizeEventDraw.execute({
      eventId, winningNumber, method: "BLOCKCHAIN",
      blockNumber: block.blockNumber, blockHash: block.blockHash, sha256Hash,
      winnerIndex: index, soldNumbersCount: freeze.numbers.length,
      blockTimestamp: block.blockTimestamp, blockFinalized: true, crossChecked: block.crossChecked,
      actorUserId: null, ip: null, userAgent: null,
    });
  }
}
