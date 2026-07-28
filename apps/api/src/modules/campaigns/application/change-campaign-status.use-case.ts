import { ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { Campaign, CampaignStatus, canTransitionCampaignStatus } from "../domain/campaign";
import { CAMPAIGN_REPOSITORY, CampaignRepository } from "../domain/campaign.repository";

@Injectable()
export class ChangeCampaignStatusUseCase {
  constructor(
    @Inject(CAMPAIGN_REPOSITORY) private readonly campaignRepository: CampaignRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(campaignId: string, status: CampaignStatus, actorUserId: string): Promise<Campaign> {
    const campaign = await this.campaignRepository.findById(campaignId);
    if (!campaign) throw new NotFoundException("campaña no encontrada");
    if (!canTransitionCampaignStatus(campaign.status, status)) {
      throw new ConflictException(`no se puede pasar de ${campaign.status} a ${status}`);
    }

    const updated = await this.campaignRepository.update(campaignId, { status });

    await this.recordAuditEvent.execute({
      actorUserId,
      action: "CAMPAIGN_STATUS_CHANGED",
      entityType: "Campaign",
      entityId: campaignId,
      metadata: { from: campaign.status, to: status },
    });

    return updated;
  }
}
