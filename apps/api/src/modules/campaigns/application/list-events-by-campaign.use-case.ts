import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { CAMPAIGN_REPOSITORY, CampaignRepository } from "../domain/campaign.repository";
import { Event } from "../domain/event";
import { EVENT_REPOSITORY, EventRepository } from "../domain/event.repository";

@Injectable()
export class ListEventsByCampaignUseCase {
  constructor(
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
    @Inject(CAMPAIGN_REPOSITORY) private readonly campaignRepository: CampaignRepository,
  ) {}

  async execute(campaignId: string): Promise<Event[]> {
    const campaign = await this.campaignRepository.findById(campaignId);
    if (!campaign) throw new NotFoundException("campaña no encontrada");
    return this.eventRepository.listByCampaign(campaignId);
  }
}
