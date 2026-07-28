import { ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { CAMPAIGN_REPOSITORY, CampaignRepository } from "../domain/campaign.repository";

@Injectable()
export class DeleteCampaignUseCase {
  constructor(
    @Inject(CAMPAIGN_REPOSITORY) private readonly campaignRepository: CampaignRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(campaignId: string, actorUserId: string): Promise<void> {
    const campaign = await this.campaignRepository.findById(campaignId);
    if (!campaign) throw new NotFoundException("campaña no encontrada");
    if (campaign.status !== "BORRADOR") {
      throw new ConflictException("solo se puede eliminar una campaña en estado BORRADOR");
    }

    await this.campaignRepository.delete(campaignId);

    await this.recordAuditEvent.execute({
      actorUserId,
      action: "CAMPAIGN_DELETED",
      entityType: "Campaign",
      entityId: campaignId,
    });
  }
}
