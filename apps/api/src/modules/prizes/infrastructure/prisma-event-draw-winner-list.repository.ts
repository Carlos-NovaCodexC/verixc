import { Inject, Injectable } from "@nestjs/common";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { EventDrawWinnerListItem, EventDrawWinnerListRepository, EventDrawWinnerRef } from "../domain/event-draw-winner-list.repository";

@Injectable()
export class PrismaEventDrawWinnerListRepository implements EventDrawWinnerListRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async listByEvent(eventId: string): Promise<EventDrawWinnerListItem[]> {
    const draw = await this.prisma.eventDraw.findUnique({ where: { eventId }, select: { id: true } });
    if (!draw) return [];

    const winners = await this.prisma.eventDrawWinner.findMany({
      where: { eventDrawId: draw.id },
      select: {
        id: true,
        orderId: true,
        order: {
          select: {
            publicName: true, whatsapp: true, telegram: true, email: true, quantity: true,
            numbers: { select: { number: true } },
          },
        },
        prizeDelivery: { select: { destinationWallet: true, deliveryTxHash: true, deliveredAt: true } },
      },
    });

    return winners.map((w) => ({
      eventDrawWinnerId: w.id,
      orderId: w.orderId,
      publicName: w.order.publicName,
      whatsapp: w.order.whatsapp,
      telegram: w.order.telegram,
      email: w.order.email,
      quantity: w.order.quantity,
      numbers: w.order.numbers.map((n) => n.number),
      delivery: w.prizeDelivery
        ? {
            destinationWallet: w.prizeDelivery.destinationWallet,
            deliveryTxHash: w.prizeDelivery.deliveryTxHash,
            deliveredAt: w.prizeDelivery.deliveredAt.toISOString(),
          }
        : null,
    }));
  }

  async findById(eventDrawWinnerId: string): Promise<EventDrawWinnerRef | null> {
    const winner = await this.prisma.eventDrawWinner.findUnique({
      where: { id: eventDrawWinnerId },
      select: { id: true, orderId: true, eventDraw: { select: { eventId: true } } },
    });
    return winner ? { id: winner.id, eventId: winner.eventDraw.eventId, orderId: winner.orderId } : null;
  }
}
