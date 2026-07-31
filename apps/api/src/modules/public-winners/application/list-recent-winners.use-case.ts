import { Inject, Injectable } from "@nestjs/common";
import { RECENT_WINNERS_REPOSITORY, RecentWinnersRepository } from "../domain/recent-winners.repository";

const RECENT_WINNERS_LIMIT = 10;

export interface RecentWinnerResponse {
  eventDrawWinnerId: string;
  campaignId: string;
  campaignName: string;
  eventId: string;
  eventName: string;
  prizeDescription: string;
  publicName: string;
  numbers: number[];
  createdAt: string;
  delivery: { destinationWallet: string; deliveryTxHash: string; deliveredAt: string } | null;
}

@Injectable()
export class ListRecentWinnersUseCase {
  constructor(@Inject(RECENT_WINNERS_REPOSITORY) private readonly recentWinnersRepository: RecentWinnersRepository) {}

  async execute(): Promise<RecentWinnerResponse[]> {
    const winners = await this.recentWinnersRepository.listRecent(RECENT_WINNERS_LIMIT);
    return winners.map((w) => ({
      eventDrawWinnerId: w.eventDrawWinnerId, campaignId: w.campaignId, campaignName: w.campaignName,
      eventId: w.eventId, eventName: w.eventName, prizeDescription: w.prizeDescription,
      publicName: w.publicName, numbers: w.numbers, createdAt: w.createdAt.toISOString(),
      delivery: w.delivery
        ? { destinationWallet: w.delivery.destinationWallet, deliveryTxHash: w.delivery.deliveryTxHash, deliveredAt: w.delivery.deliveredAt.toISOString() }
        : null,
    }));
  }
}
