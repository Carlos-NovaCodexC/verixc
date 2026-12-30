import { Injectable, Inject } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { EVENT_REPOSITORY, EventRepository } from "../../campaigns/domain/event.repository";
import { ORDER_REPOSITORY, OrderRepository } from "../../orders/domain/order.repository";
import { BscRpcClient } from "../../payments/infrastructure/bsc-rpc.client";
import { computeWinningNumber } from "../domain/draw-formula";
import { EVENT_DRAW_REPOSITORY, EventDrawRepository } from "../domain/event-draw.repository";
import { FinalizeEventDrawUseCase } from "./finalize-event-draw.use-case";

const RETRY_DELAY_MS = 20 * 60_000; // VERIXC.docx §18, literal — no es la propia decisión del equipo

@Injectable()
export class RunEventDrawUseCase {
  constructor(
    @Inject(EVENT_DRAW_REPOSITORY) private readonly eventDrawRepository: EventDrawRepository,
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
    @Inject(ORDER_REPOSITORY) private readonly orderRepository: OrderRepository,
    private readonly bscRpcClient: BscRpcClient,
    private readonly finalizeEventDraw: FinalizeEventDrawUseCase,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(eventId: string): Promise<void> {
    const now = new Date();
    const claimed = await this.eventDrawRepository.claimAttempt(eventId, now);
    if (!claimed) return;

    const event = await this.eventRepository.findById(eventId);
    if (!event || event.status !== "ACTIVA") return;
    // Regla original (drawRuleVersion 1). Los eventos con regla A+B los procesa RunEventDrawAbUseCase.
    if (event.drawRuleVersion >= 2) return;

    const nextAttemptAt = new Date(now.getTime() + RETRY_DELAY_MS);

    const hasApprovedOrder = await this.orderRepository.existsApprovedByEvent(eventId);
    if (!hasApprovedOrder) {
      await this.eventDrawRepository.rescheduleWithoutProgress(eventId, nextAttemptAt);
      return;
    }

    const blockResult = await this.bscRpcClient.getLatestFinalizedBlockCrossChecked();

    if (blockResult.kind === "anomaly") {
      await this.eventDrawRepository.rescheduleWithoutProgress(eventId, nextAttemptAt);
      await this.recordAuditEvent.execute({
        actorUserId: null, action: "DRAW_PROVIDER_ANOMALY", entityType: "Event", entityId: eventId,
        ip: null, userAgent: null,
        metadata: { ankrSummary: blockResult.ankrSummary, chainstackSummary: blockResult.chainstackSummary },
      });
      return;
    }

    if (blockResult.kind === "unavailable") {
      await this.eventDrawRepository.rescheduleWithoutProgress(eventId, nextAttemptAt);
      await this.recordAuditEvent.execute({
        actorUserId: null, action: "DRAW_RPC_UNAVAILABLE", entityType: "Event", entityId: eventId,
        ip: null, userAgent: null,
      });
      return;
    }

    const { winningNumber, sha256Hash } = computeWinningNumber(blockResult.blockHash, eventId, event.digitCount);
    const numberAsInt = parseInt(winningNumber, 10);
    const winningOrders = await this.orderRepository.findApprovedByEventAndNumber(eventId, numberAsInt);

    if (winningOrders.length === 0) {
      await this.eventDrawRepository.recordFailedAttempt(
        eventId,
        { blockNumber: blockResult.blockNumber, blockHash: blockResult.blockHash, computedNumber: winningNumber },
        nextAttemptAt,
      );
      await this.recordAuditEvent.execute({
        actorUserId: null, action: "DRAW_NO_WINNER", entityType: "Event", entityId: eventId,
        ip: null, userAgent: null,
        metadata: {
          blockNumber: blockResult.blockNumber.toString(), blockHash: blockResult.blockHash,
          computedNumber: winningNumber, sha256Hash,
        },
      });
      return;
    }

    await this.finalizeEventDraw.execute({
      eventId, winningNumber, method: "BLOCKCHAIN",
      blockNumber: blockResult.blockNumber, blockHash: blockResult.blockHash, sha256Hash,
      actorUserId: null, ip: null, userAgent: null,
    });
  }
}
