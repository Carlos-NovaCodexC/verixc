import { ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { EVENT_REPOSITORY, EventRepository } from "../domain/event.repository";

@Injectable()
export class DeleteEventUseCase {
  constructor(
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(campaignId: string, eventId: string, actorUserId: string): Promise<void> {
    const event = await this.eventRepository.findById(eventId);
    if (!event || event.campaignId !== campaignId) throw new NotFoundException("evento no encontrado");
    if (event.status !== "BORRADOR") {
      throw new ConflictException("solo se puede eliminar un evento en estado BORRADOR");
    }

    await this.eventRepository.delete(eventId);

    await this.recordAuditEvent.execute({
      actorUserId,
      action: "EVENT_DELETED",
      entityType: "Event",
      entityId: eventId,
    });
  }
}
