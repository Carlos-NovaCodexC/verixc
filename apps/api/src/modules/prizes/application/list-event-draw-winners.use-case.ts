import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { EVENT_REPOSITORY, EventRepository } from "../../campaigns/domain/event.repository";
import { EVENT_DRAW_WINNER_LIST_REPOSITORY, EventDrawWinnerListItem, EventDrawWinnerListRepository } from "../domain/event-draw-winner-list.repository";

@Injectable()
export class ListEventDrawWinnersUseCase {
  constructor(
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
    @Inject(EVENT_DRAW_WINNER_LIST_REPOSITORY) private readonly winnerListRepository: EventDrawWinnerListRepository,
  ) {}

  async execute(campaignId: string, eventId: string): Promise<EventDrawWinnerListItem[]> {
    const event = await this.eventRepository.findById(eventId);
    if (!event || event.campaignId !== campaignId) throw new NotFoundException("evento no encontrado");
    return this.winnerListRepository.listByEvent(eventId);
  }
}
