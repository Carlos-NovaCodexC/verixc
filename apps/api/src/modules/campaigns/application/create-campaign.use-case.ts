import { Inject, Injectable } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { Campaign, CampaignCurrency } from "../domain/campaign";
import { CAMPAIGN_REPOSITORY, CampaignRepository } from "../domain/campaign.repository";

export interface CreateCampaignInput {
  name: string;
  description: string;
  currency: CampaignCurrency;
  rules: string;
}

@Injectable()
export class CreateCampaignUseCase {
  constructor(
    @Inject(CAMPAIGN_REPOSITORY) private readonly campaignRepository: CampaignRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(input: CreateCampaignInput, actorUserId: string): Promise<Campaign> {
    const campaign = await this.campaignRepository.create(input);

    await this.recordAuditEvent.execute({
      actorUserId,
      action: "CAMPAIGN_CREATED",
      entityType: "Campaign",
      entityId: campaign.id,
    });

    return campaign;
  }
}
