import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { EVENT_REPOSITORY, EventRepository } from "../../campaigns/domain/event.repository";
import { EventDraw } from "../domain/event-draw";
import { EVENT_DRAW_REPOSITORY, EventDrawRepository } from "../domain/event-draw.repository";

@Injectable()
export class GetEventDrawUseCase {
  constructor(
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
    @Inject(EVENT_DRAW_REPOSITORY) private readonly eventDrawRepository: EventDrawRepository,
  ) {}

  async execute(campaignId: string, eventId: string): Promise<EventDraw | null> {
    const event = await this.eventRepository.findById(eventId);
    if (!event || event.campaignId !== campaignId) throw new NotFoundException("evento no encontrado");
    return this.eventDrawRepository.findByEventId(eventId);
  }
}
