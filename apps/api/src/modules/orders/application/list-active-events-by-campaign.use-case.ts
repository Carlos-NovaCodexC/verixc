import { Inject, Injectable } from "@nestjs/common";
import { EVENT_REPOSITORY, EventRepository } from "../../campaigns/domain/event.repository";
import { Event } from "../../campaigns/domain/event";

@Injectable()
export class ListActiveEventsByCampaignUseCase {
  constructor(@Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository) {}

  async execute(campaignId: string): Promise<Event[]> {
    const events = await this.eventRepository.listByCampaign(campaignId);
    return events.filter((e) => e.status === "ACTIVA" || e.status === "FINALIZADA");
  }
}
