import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { Event, SelectionMethod, validateDigitCount, validateMaxBuyersPerNumber } from "../domain/event";
import { EVENT_REPOSITORY, EventRepository } from "../domain/event.repository";

export interface UpdateEventInput {
  name: string;
  prizeDescription: string;
  eventDate: Date;
  selectionMethod: SelectionMethod;
  digitCount: number;
  maxBuyersPerNumber: number;
  numberPrice: number;
  salesCutoffMinutes: number;
  lotteryName: string | null;
}

@Injectable()
export class UpdateEventUseCase {
  constructor(
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(campaignId: string, eventId: string, input: UpdateEventInput, actorUserId: string): Promise<Event> {
    const existing = await this.eventRepository.findById(eventId);
    if (!existing || existing.campaignId !== campaignId) throw new NotFoundException("evento no encontrado");

    validateDigitCount(input.digitCount);
    validateMaxBuyersPerNumber(input.maxBuyersPerNumber);

    const updated = await this.eventRepository.update(eventId, input);

    await this.recordAuditEvent.execute({
      actorUserId,
      action: "EVENT_UPDATED",
      entityType: "Event",
      entityId: eventId,
    });

    return updated;
  }
}
