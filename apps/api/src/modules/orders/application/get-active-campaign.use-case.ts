import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { CAMPAIGN_REPOSITORY, CampaignRepository } from "../../campaigns/domain/campaign.repository";
import { Campaign } from "../../campaigns/domain/campaign";

@Injectable()
export class GetActiveCampaignUseCase {
  constructor(@Inject(CAMPAIGN_REPOSITORY) private readonly campaignRepository: CampaignRepository) {}

  async execute(id: string): Promise<Campaign> {
    const campaign = await this.campaignRepository.findById(id);
    if (!campaign || campaign.status !== "ACTIVA") throw new NotFoundException("campaña no encontrada");
    return campaign;
  }
}
