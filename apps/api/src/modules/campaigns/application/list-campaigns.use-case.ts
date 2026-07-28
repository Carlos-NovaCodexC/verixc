import { Inject, Injectable } from "@nestjs/common";
import { CampaignSummary } from "../domain/campaign";
import { CAMPAIGN_REPOSITORY, CampaignRepository } from "../domain/campaign.repository";

@Injectable()
export class ListCampaignsUseCase {
  constructor(@Inject(CAMPAIGN_REPOSITORY) private readonly campaignRepository: CampaignRepository) {}

  execute(): Promise<CampaignSummary[]> {
    return this.campaignRepository.listWithEventCount();
  }
}
