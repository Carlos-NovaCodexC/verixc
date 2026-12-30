import { Inject, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { CompleteDrawInput, EventDraw, FailedAttemptEvidence } from "../domain/event-draw";
import { EventDrawRepository } from "../domain/event-draw.repository";

const CLAIM_TIMEOUT_MS = 5 * 60_000;

const EVENT_DRAW_SELECT = {
  id: true, eventId: true, method: true, status: true, winningNumber: true,
  blockNumber: true, blockHash: true, sha256Hash: true, attemptCount: true, nextAttemptAt: true,
  lotteryName: true, officialUrl: true, screenshotUrl: true, enteredByUserId: true, drawnAt: true,
  winnerIndex: true, soldNumbersCount: true,
  winners: { select: { orderId: true, order: { select: { publicName: true } } } },
} as const;

type EventDrawRow = Prisma.EventDrawGetPayload<{ select: typeof EVENT_DRAW_SELECT }>;

function toDomainEventDraw(row: EventDrawRow): EventDraw {
  return {
    id: row.id,
    eventId: row.eventId,
    method: row.method,
    status: row.status,
    winningNumber: row.winningNumber,
    blockNumber: row.blockNumber === null ? null : row.blockNumber.toString(),
    blockHash: row.blockHash,
    sha256Hash: row.sha256Hash,
    attemptCount: row.attemptCount,
    nextAttemptAt: row.nextAttemptAt,
    lotteryName: row.lotteryName,
    officialUrl: row.officialUrl,
    screenshotUrl: row.screenshotUrl,
    enteredByUserId: row.enteredByUserId,
    drawnAt: row.drawnAt,
    winnerIndex: row.winnerIndex,
    soldNumbersCount: row.soldNumbersCount,
    winners: row.winners.map((w) => ({ orderId: w.orderId, publicName: w.order.publicName })),
  };
}

@Injectable()
export class PrismaEventDrawRepository implements EventDrawRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async claimAttempt(eventId: string, now: Date): Promise<boolean> {
    const claimHorizon = new Date(now.getTime() + CLAIM_TIMEOUT_MS);

    const updated = await this.prisma.eventDraw.updateMany({
      where: { eventId, status: { in: ["PENDIENTE", "SIN_GANADOR_REINTENTANDO"] }, nextAttemptAt: { lte: now } },
      data: { nextAttemptAt: claimHorizon },
    });
    if (updated.count === 1) return true;

    try {
      await this.prisma.eventDraw.create({
        data: { eventId, method: "BLOCKCHAIN", status: "SIN_GANADOR_REINTENTANDO", nextAttemptAt: claimHorizon, attemptCount: 0 },
      });
      return true;
    } catch (error) {
      // P2002: la fila ya existía (otro proceso ganó la carrera del CREATE,
      // o ya existía sin estar due) — en ambos casos, no lo reclamamos.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return false;
      throw error;
    }
  }

  async findByEventId(eventId: string): Promise<EventDraw | null> {
    const row = await this.prisma.eventDraw.findUnique({ where: { eventId }, select: EVENT_DRAW_SELECT });
    return row ? toDomainEventDraw(row) : null;
  }

  async rescheduleWithoutProgress(eventId: string, nextAttemptAt: Date): Promise<void> {
    await this.prisma.eventDraw.update({
      where: { eventId },
      data: { status: "SIN_GANADOR_REINTENTANDO", nextAttemptAt },
    });
  }

  async recordFailedAttempt(eventId: string, evidence: FailedAttemptEvidence, nextAttemptAt: Date): Promise<void> {
    await this.prisma.eventDraw.update({
      where: { eventId },
      data: {
        status: "SIN_GANADOR_REINTENTANDO",
        blockNumber: evidence.blockNumber,
        blockHash: evidence.blockHash,
        winningNumber: evidence.computedNumber,
        attemptCount: { increment: 1 },
        nextAttemptAt,
      },
    });
  }

  async deleteIfNotCompleted(eventId: string): Promise<void> {
    await this.prisma.eventDraw.deleteMany({ where: { eventId, status: { not: "COMPLETADO" } } });
  }

  async ensureExistsForManualEntry(eventId: string): Promise<void> {
    await this.prisma.eventDraw.upsert({
      where: { eventId },
      create: { eventId, method: "LOTTERY", status: "PENDIENTE" },
      update: {},
    });
  }

  async completeDraw(eventId: string, input: CompleteDrawInput): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.eventDraw.update({
        where: { eventId },
        data: {
          status: "COMPLETADO",
          winningNumber: input.winningNumber,
          blockNumber: input.blockNumber,
          blockHash: input.blockHash,
          sha256Hash: input.sha256Hash,
          lotteryName: input.lotteryName,
          officialUrl: input.officialUrl,
          screenshotUrl: input.screenshotUrl,
          enteredByUserId: input.enteredByUserId,
          drawnAt: new Date(),
          nextAttemptAt: null,
          winnerIndex: input.winnerIndex ?? null,
          soldNumbersCount: input.soldNumbersCount ?? null,
          blockTimestamp: input.blockTimestamp ?? null,
          blockFinalized: input.blockFinalized ?? null,
          crossChecked: input.crossChecked ?? null,
        },
        select: { id: true },
      });
      if (input.winnerOrderIds.length > 0) {
        await tx.eventDrawWinner.createMany({
          data: input.winnerOrderIds.map((orderId) => ({ eventDrawId: updated.id, orderId })),
        });
      }
    });
  }
}
