import { Inject, Injectable } from "@nestjs/common";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { RecentWinner } from "../domain/recent-winner";
import { RecentWinnersRepository } from "../domain/recent-winners.repository";

@Injectable()
export class PrismaRecentWinnersRepository implements RecentWinnersRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async listRecent(limit: number): Promise<RecentWinner[]> {
    const winners = await this.prisma.eventDrawWinner.findMany({
      orderBy: { createdAt: "desc" },
      take: limit,
      select: {
        id: true,
        createdAt: true,
        order: { select: { publicName: true, numbers: { select: { number: true } } } },
        eventDraw: {
          select: {
            event: {
              select: { id: true, name: true, prizeDescription: true, campaignId: true, campaign: { select: { name: true } } },
            },
          },
        },
        prizeDelivery: { select: { destinationWallet: true, deliveryTxHash: true, deliveredAt: true } },
      },
    });

    return winners.map((w) => ({
      eventDrawWinnerId: w.id,
      campaignId: w.eventDraw.event.campaignId,
      campaignName: w.eventDraw.event.campaign.name,
      eventId: w.eventDraw.event.id,
      eventName: w.eventDraw.event.name,
      prizeDescription: w.eventDraw.event.prizeDescription,
      publicName: w.order.publicName,
      numbers: w.order.numbers.map((n) => n.number),
      createdAt: w.createdAt,
      delivery: w.prizeDelivery
        ? { destinationWallet: w.prizeDelivery.destinationWallet, deliveryTxHash: w.prizeDelivery.deliveryTxHash, deliveredAt: w.prizeDelivery.deliveredAt }
        : null,
    }));
  }
}
