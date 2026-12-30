import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { CAMPAIGN_REPOSITORY, CampaignRepository } from "../domain/campaign.repository";
import { CURRENT_DRAW_RULE_VERSION } from "@verixc/shared";
import { Event, PrizeCurrency, SelectionMethod, validateDigitCount, validateMaxBuyersPerNumber, validateSalesCutoffMinutes } from "../domain/event";
import { EVENT_REPOSITORY, EventRepository } from "../domain/event.repository";

export interface CreateEventInput {
  campaignId: string;
  name: string;
  prizeDescription: string;
  eventDate: Date;
  selectionMethod: SelectionMethod;
  digitCount: number;
  maxBuyersPerNumber: number;
  numberPrice: number;
  salesCutoffMinutes: number;
  lotteryName: string | null;
  prizeAmount: string;
  prizeCurrency: PrizeCurrency;
}

@Injectable()
export class CreateEventUseCase {
  constructor(
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
    @Inject(CAMPAIGN_REPOSITORY) private readonly campaignRepository: CampaignRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(input: CreateEventInput, actorUserId: string): Promise<Event> {
    const campaign = await this.campaignRepository.findById(input.campaignId);
    if (!campaign) throw new NotFoundException("campaña no encontrada");

    validateDigitCount(input.digitCount);
    validateMaxBuyersPerNumber(input.maxBuyersPerNumber);
    validateSalesCutoffMinutes(input.salesCutoffMinutes);

    const event = await this.eventRepository.create({ ...input, drawRuleVersion: CURRENT_DRAW_RULE_VERSION });

    await this.recordAuditEvent.execute({
      actorUserId,
      action: "EVENT_CREATED",
      entityType: "Event",
      entityId: event.id,
      metadata: { campaignId: input.campaignId },
    });

    return event;
  }
}
