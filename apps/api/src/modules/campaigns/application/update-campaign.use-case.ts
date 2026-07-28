import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { Campaign, CampaignCurrency } from "../domain/campaign";
import { CAMPAIGN_REPOSITORY, CampaignRepository } from "../domain/campaign.repository";

export interface UpdateCampaignInput {
  name: string;
  description: string;
  currency: CampaignCurrency;
  rules: string;
}

@Injectable()
export class UpdateCampaignUseCase {
  constructor(
    @Inject(CAMPAIGN_REPOSITORY) private readonly campaignRepository: CampaignRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(campaignId: string, input: UpdateCampaignInput, actorUserId: string): Promise<Campaign> {
    const existing = await this.campaignRepository.findById(campaignId);
    if (!existing) throw new NotFoundException("campaña no encontrada");

    const updated = await this.campaignRepository.update(campaignId, input);

    await this.recordAuditEvent.execute({
      actorUserId,
      action: "CAMPAIGN_UPDATED",
      entityType: "Campaign",
      entityId: campaignId,
    });

    return updated;
  }
}
