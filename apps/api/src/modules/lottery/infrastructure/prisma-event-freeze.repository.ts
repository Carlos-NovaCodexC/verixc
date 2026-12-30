import { Inject, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { hashFrozenNumbers, FREEZE_MINUTES_BEFORE_DRAW } from "../domain/draw-rule-ab";
import { EventDateChangedError, EventFreeze, FreezeParams } from "../domain/event-freeze";
import { EventFreezeRepository } from "../domain/event-freeze.repository";

const MAX_SERIALIZATION_RETRIES = 4;

@Injectable()
export class PrismaEventFreezeRepository implements EventFreezeRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async findByEventId(eventId: string): Promise<EventFreeze | null> {
    return this.prisma.eventFreeze.findUnique({ where: { eventId } });
  }

  async findEventIdsDueForFreeze(now: Date): Promise<string[]> {
    const horizon = new Date(now.getTime() + FREEZE_MINUTES_BEFORE_DRAW * 60_000);
    const events = await this.prisma.event.findMany({
      where: { drawRuleVersion: 2, status: "ACTIVA", eventDate: { lte: horizon }, freeze: null },
      select: { id: true },
    });
    return events.map((e) => e.id);
  }

  async freeze(eventId: string, params: FreezeParams): Promise<EventFreeze> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.prisma.$transaction((tx) => this.freezeInTransaction(tx, eventId, params), {
          // Serializable: una aprobación concurrente no puede colarse entre la exclusión y la lectura de la lista.
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        });
      } catch (error) {
        const retryable =
          (error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2034" || error.code === "P2002"));
        if (!retryable || attempt >= MAX_SERIALIZATION_RETRIES) throw error;
        const existing = await this.findByEventId(eventId);
        if (existing) return existing;
      }
    }
  }

  private async freezeInTransaction(tx: Prisma.TransactionClient, eventId: string, params: FreezeParams): Promise<EventFreeze> {
    const existing = await tx.eventFreeze.findUnique({ where: { eventId } });
    if (existing) return existing;

    // Si el sorteo se pospuso mientras tanto, esta hora de congelamiento ya no es la vigente.
    const event = await tx.event.findUnique({ where: { id: eventId }, select: { eventDate: true, status: true } });
    if (!event || event.status !== "ACTIVA" || event.eventDate.getTime() - FREEZE_MINUTES_BEFORE_DRAW * 60_000 !== params.freezeAt.getTime()) {
      throw new EventDateChangedError();
    }

    // Las reservas sin pago que sigan vivas simplemente expiran (no hay nada que devolver).
    await tx.order.updateMany({ where: { eventId, status: "RESERVADA" }, data: { status: "EXPIRADA" } });

    const excludedFromPayment = await tx.order.updateMany({
      where: { eventId, status: { in: ["PAGO_EN_VERIFICACION", "REQUIERE_REVISION"] } },
      data: { status: "EXCLUIDA_DEVOLUCION" },
    });
    const excludedRejected = await tx.order.updateMany({
      where: { eventId, status: "RECHAZADA", paymentTxHash: { not: null } },
      data: { status: "EXCLUIDA_DEVOLUCION" },
    });
    const excludedLate = await tx.order.updateMany({
      where: { eventId, status: "APROBADA", approvedAt: { gt: params.freezeAt } },
      data: { status: "EXCLUIDA_DEVOLUCION" },
    });

    const rows = await tx.orderNumber.findMany({
      where: { order: { eventId, status: "APROBADA" } },
      select: { number: true },
      distinct: ["number"],
      orderBy: { number: "asc" },
    });
    const numbers = rows.map((r) => r.number);
    const approvedOrdersCount = await tx.order.count({ where: { eventId, status: "APROBADA" } });

    return tx.eventFreeze.create({
      data: {
        eventId,
        freezeAt: params.freezeAt,
        closeAt: params.closeAt,
        lateFreeze: params.lateFreeze,
        numbers,
        numbersSha256: hashFrozenNumbers(numbers),
        approvedOrdersCount,
        excludedOrdersCount: excludedFromPayment.count + excludedRejected.count + excludedLate.count,
      },
    });
  }
}
