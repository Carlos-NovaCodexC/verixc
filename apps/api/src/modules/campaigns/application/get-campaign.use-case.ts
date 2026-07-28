import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { Campaign } from "../domain/campaign";
import { CAMPAIGN_REPOSITORY, CampaignRepository } from "../domain/campaign.repository";

@Injectable()
export class GetCampaignUseCase {
  constructor(@Inject(CAMPAIGN_REPOSITORY) private readonly campaignRepository: CampaignRepository) {}

  async execute(id: string): Promise<Campaign> {
    const campaign = await this.campaignRepository.findById(id);
    if (!campaign) throw new NotFoundException("campaña no encontrada");
    return campaign;
  }
}
