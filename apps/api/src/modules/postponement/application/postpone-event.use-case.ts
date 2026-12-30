import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { EVENT_REPOSITORY, EventRepository } from "../../campaigns/domain/event.repository";
import { EVENT_POSTPONEMENT_REPOSITORY, EventPostponementRepository } from "../domain/event-postponement.repository";
import { EventPostponement, PostponementRuleError } from "../domain/postponement";

export function translateRuleError(error: unknown): never {
  if (error instanceof PostponementRuleError) {
    throw error.kind === "invalid" ? new BadRequestException(error.message) : new ConflictException(error.message);
  }
  throw error;
}

@Injectable()
export class PostponeEventUseCase {
  constructor(
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
    @Inject(EVENT_POSTPONEMENT_REPOSITORY) private readonly repository: EventPostponementRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(campaignId: string, eventId: string, input: { newDate: Date; reason: string }, actorUserId: string): Promise<EventPostponement> {
    const event = await this.eventRepository.findById(eventId);
    if (!event || event.campaignId !== campaignId) throw new NotFoundException("evento no encontrado");

    let postponement: EventPostponement;
    try {
      postponement = await this.repository.postpone({ eventId, newDate: input.newDate, reason: input.reason, actorUserId, now: new Date() });
    } catch (error) {
      translateRuleError(error);
    }

    await this.recordAuditEvent.execute({
      actorUserId, action: "EVENT_POSTPONED", entityType: "Event", entityId: eventId,
      metadata: { previousDate: postponement.previousDate.toISOString(), newDate: postponement.newDate.toISOString(), reason: postponement.reason },
    });
    return postponement;
  }
}
