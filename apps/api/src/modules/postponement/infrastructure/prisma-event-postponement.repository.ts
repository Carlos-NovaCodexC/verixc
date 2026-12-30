import { Inject, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { OrderStatus } from "../../orders/domain/order";
import {
  EventPostponementRepository, PostponeInput, RefundRequestInput, RefundRequestResult,
} from "../domain/event-postponement.repository";
import { assessPostponement, assessRefundRequest, EventPostponement, PostponementRuleError } from "../domain/postponement";

const MAX_SERIALIZATION_RETRIES = 4;
const REFUND_NOTE = "Devolución solicitada por la persona tras el aplazamiento del sorteo.";

@Injectable()
export class PrismaEventPostponementRepository implements EventPostponementRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  private async serializable<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.prisma.$transaction(work, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      } catch (error) {
        const retryable = error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034";
        if (!retryable || attempt >= MAX_SERIALIZATION_RETRIES) throw error;
      }
    }
  }

  postpone(input: PostponeInput): Promise<EventPostponement> {
    return this.serializable(async (tx) => {
      const event = await tx.event.findUnique({ where: { id: input.eventId }, include: { freeze: { select: { id: true } } } });
      if (!event) throw new PostponementRuleError("conflict", "evento no encontrado");
      assessPostponement({
        event: { status: event.status, drawRuleVersion: event.drawRuleVersion, eventDate: event.eventDate },
        hasFreeze: event.freeze !== null, now: input.now, newDate: input.newDate, reason: input.reason,
      });
      await tx.event.update({ where: { id: event.id }, data: { eventDate: input.newDate } });
      return tx.eventPostponement.create({
        data: { eventId: event.id, previousDate: event.eventDate, newDate: input.newDate, reason: input.reason.trim(), actorUserId: input.actorUserId },
      });
    });
  }

  requestRefund(input: RefundRequestInput): Promise<RefundRequestResult | null> {
    return this.serializable(async (tx) => {
      const order = await tx.order.findUnique({
        where: { accessToken: input.accessToken },
        select: { id: true, status: true, eventId: true, event: { select: { status: true, drawRuleVersion: true, eventDate: true, freeze: { select: { id: true } }, _count: { select: { postponements: true } } } } },
      });
      if (!order) return null;
      assessRefundRequest({
        orderStatus: order.status as OrderStatus,
        event: { status: order.event.status, drawRuleVersion: order.event.drawRuleVersion, eventDate: order.event.eventDate },
        hasFreeze: order.event.freeze !== null, postponementCount: order.event._count.postponements, now: input.now,
      });
      await tx.order.update({ where: { id: order.id }, data: { status: "EXCLUIDA_DEVOLUCION", staffReviewNote: REFUND_NOTE } });
      return { orderId: order.id, eventId: order.eventId };
    });
  }

  async listByEvent(eventId: string): Promise<EventPostponement[]> {
    return this.prisma.eventPostponement.findMany({ where: { eventId }, orderBy: { createdAt: "asc" } });
  }
}
