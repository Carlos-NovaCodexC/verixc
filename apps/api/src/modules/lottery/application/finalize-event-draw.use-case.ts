import { Inject, Injectable } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { EVENT_REPOSITORY, EventRepository } from "../../campaigns/domain/event.repository";
import { ORDER_REPOSITORY, OrderRepository } from "../../orders/domain/order.repository";
import { EVENT_DRAW_REPOSITORY, EventDrawRepository } from "../domain/event-draw.repository";

export interface FinalizeEventDrawInput {
  eventId: string;
  winningNumber: string;
  method: "BLOCKCHAIN" | "LOTTERY";
  blockNumber?: bigint;
  blockHash?: string;
  sha256Hash?: string;
  lotteryName?: string;
  officialUrl?: string;
  screenshotUrl?: string | null;
  eventDeclaredLotteryName?: string | null;
  enteredByUserId?: string;
  // Regla A+B
  winnerIndex?: number;
  soldNumbersCount?: number;
  blockTimestamp?: Date;
  blockFinalized?: boolean;
  crossChecked?: boolean;
  actorUserId: string | null;
  ip: string | null;
  userAgent: string | null;
}

@Injectable()
export class FinalizeEventDrawUseCase {
  constructor(
    @Inject(EVENT_DRAW_REPOSITORY) private readonly eventDrawRepository: EventDrawRepository,
    @Inject(ORDER_REPOSITORY) private readonly orderRepository: OrderRepository,
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(input: FinalizeEventDrawInput): Promise<{ winnersCount: number }> {
    const numberAsInt = parseInt(input.winningNumber, 10);
    const winningOrders = await this.orderRepository.findApprovedByEventAndNumber(input.eventId, numberAsInt);
    const winnerOrderIds = winningOrders.map((o) => o.id);

    await this.eventDrawRepository.completeDraw(input.eventId, {
      winningNumber: input.winningNumber,
      blockNumber: input.blockNumber ?? null,
      blockHash: input.blockHash ?? null,
      sha256Hash: input.sha256Hash ?? null,
      lotteryName: input.lotteryName ?? null,
      officialUrl: input.officialUrl ?? null,
      screenshotUrl: input.screenshotUrl ?? null,
      enteredByUserId: input.enteredByUserId ?? null,
      winnerOrderIds,
      winnerIndex: input.winnerIndex ?? null,
      soldNumbersCount: input.soldNumbersCount ?? null,
      blockTimestamp: input.blockTimestamp ?? null,
      blockFinalized: input.blockFinalized ?? null,
      crossChecked: input.crossChecked ?? null,
    });

    await this.eventRepository.update(input.eventId, { status: "FINALIZADA" });

    await this.recordAuditEvent.execute({
      actorUserId: input.actorUserId,
      action: input.method === "BLOCKCHAIN" ? "DRAW_COMPLETED" : "MANUAL_DRAW_RECORDED",
      entityType: "Event",
      entityId: input.eventId,
      ip: input.ip,
      userAgent: input.userAgent,
      metadata: {
        winningNumber: input.winningNumber,
        blockNumber: input.blockNumber !== undefined ? input.blockNumber.toString() : null,
        blockHash: input.blockHash ?? null,
        sha256Hash: input.sha256Hash ?? null,
        lotteryName: input.lotteryName ?? null,
        officialUrl: input.officialUrl ?? null,
        screenshotUrl: input.screenshotUrl ?? null,
        eventDeclaredLotteryName: input.eventDeclaredLotteryName ?? null,
        lotteryNameMismatch: input.method === "LOTTERY"
          ? (input.eventDeclaredLotteryName ?? null) !== null && input.eventDeclaredLotteryName !== input.lotteryName
          : null,
        winnerOrderIds,
        winnersCount: winnerOrderIds.length,
        winnerIndex: input.winnerIndex ?? null,
        soldNumbersCount: input.soldNumbersCount ?? null,
        blockTimestamp: input.blockTimestamp ? input.blockTimestamp.toISOString() : null,
        crossChecked: input.crossChecked ?? null,
      },
    });

    return { winnersCount: winnerOrderIds.length };
  }
}
