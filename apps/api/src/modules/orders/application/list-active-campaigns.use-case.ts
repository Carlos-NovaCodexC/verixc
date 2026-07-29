import { Inject, Injectable } from "@nestjs/common";
import { CAMPAIGN_REPOSITORY, CampaignRepository } from "../../campaigns/domain/campaign.repository";
import { CampaignSummary } from "../../campaigns/domain/campaign";

@Injectable()
export class ListActiveCampaignsUseCase {
  constructor(@Inject(CAMPAIGN_REPOSITORY) private readonly campaignRepository: CampaignRepository) {}

  async execute(): Promise<CampaignSummary[]> {
    const campaigns = await this.campaignRepository.listWithEventCount();
    return campaigns.filter((c) => c.status === "ACTIVA");
  }
}
