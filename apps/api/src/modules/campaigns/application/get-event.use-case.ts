import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { Event } from "../domain/event";
import { EVENT_REPOSITORY, EventRepository } from "../domain/event.repository";

@Injectable()
export class GetEventUseCase {
  constructor(@Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository) {}

  async execute(campaignId: string, eventId: string): Promise<Event> {
    const event = await this.eventRepository.findById(eventId);
    if (!event || event.campaignId !== campaignId) throw new NotFoundException("evento no encontrado");
    return event;
  }
}
