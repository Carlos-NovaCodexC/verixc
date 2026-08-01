import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { EVENT_REPOSITORY, EventRepository } from "../../campaigns/domain/event.repository";
import { Event } from "../../campaigns/domain/event";

@Injectable()
export class GetActiveEventUseCase {
  constructor(@Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository) {}

  async execute(id: string): Promise<Event> {
    const event = await this.eventRepository.findById(id);
    if (!event || (event.status !== "ACTIVA" && event.status !== "FINALIZADA")) throw new NotFoundException("evento no encontrado");
    return event;
  }
}
