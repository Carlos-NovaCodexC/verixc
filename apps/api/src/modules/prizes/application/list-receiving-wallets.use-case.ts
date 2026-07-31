import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { EVENT_REPOSITORY, EventRepository } from "../../campaigns/domain/event.repository";
import { EventReceivingWallet } from "../domain/event-receiving-wallet";
import { EVENT_RECEIVING_WALLET_REPOSITORY, EventReceivingWalletRepository } from "../domain/event-receiving-wallet.repository";

@Injectable()
export class ListReceivingWalletsUseCase {
  constructor(
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
    @Inject(EVENT_RECEIVING_WALLET_REPOSITORY) private readonly walletRepository: EventReceivingWalletRepository,
  ) {}

  async execute(campaignId: string, eventId: string): Promise<EventReceivingWallet[]> {
    const event = await this.eventRepository.findById(eventId);
    if (!event || event.campaignId !== campaignId) throw new NotFoundException("evento no encontrado");
    return this.walletRepository.listByEvent(eventId);
  }
}
