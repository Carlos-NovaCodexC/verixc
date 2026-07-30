import { ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { CAMPAIGN_REPOSITORY, CampaignRepository } from "../domain/campaign.repository";
import { canTransitionEventStatus, Event, EventStatus } from "../domain/event";
import { EVENT_REPOSITORY, EventRepository } from "../domain/event.repository";

@Injectable()
export class ChangeEventStatusUseCase {
  constructor(
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
    @Inject(CAMPAIGN_REPOSITORY) private readonly campaignRepository: CampaignRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(campaignId: string, eventId: string, status: EventStatus, actorUserId: string): Promise<Event> {
    const event = await this.eventRepository.findById(eventId);
    if (!event || event.campaignId !== campaignId) throw new NotFoundException("evento no encontrado");
    if (!canTransitionEventStatus(event.status, status)) {
      throw new ConflictException(`no se puede pasar de ${event.status} a ${status}`);
    }

    if (status === "ACTIVA") {
      const campaign = await this.campaignRepository.findById(campaignId);
      if (!campaign || campaign.status !== "ACTIVA") {
        throw new ConflictException("la campaña debe estar ACTIVA para activar el evento");
      }
      if (!event.receivingWalletAddress) {
        throw new ConflictException("el evento debe tener una wallet receptora configurada para activarse");
      }
    }

    const updated = await this.eventRepository.update(eventId, { status });

    await this.recordAuditEvent.execute({
      actorUserId,
      action: "EVENT_STATUS_CHANGED",
      entityType: "Event",
      entityId: eventId,
      metadata: { from: event.status, to: status },
    });

    return updated;
  }
}
