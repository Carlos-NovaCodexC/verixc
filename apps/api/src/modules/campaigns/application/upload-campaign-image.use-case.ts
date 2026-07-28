import { Inject, Injectable, NotFoundException, PayloadTooLargeException } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { CAMPAIGN_REPOSITORY, CampaignRepository } from "../domain/campaign.repository";
import { LocalImageStorageService } from "../infrastructure/local-image-storage.service";

const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

@Injectable()
export class UploadCampaignImageUseCase {
  constructor(
    @Inject(CAMPAIGN_REPOSITORY) private readonly campaignRepository: CampaignRepository,
    private readonly imageStorage: LocalImageStorageService,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(campaignId: string, fileBuffer: Buffer, actorUserId: string): Promise<{ imageUrl: string }> {
    const campaign = await this.campaignRepository.findById(campaignId);
    if (!campaign) throw new NotFoundException("campaña no encontrada");
    if (fileBuffer.length > MAX_IMAGE_BYTES) {
      throw new PayloadTooLargeException("la imagen no puede superar 2MB");
    }

    const imageUrl = await this.imageStorage.saveCampaignImage(campaignId, fileBuffer);
    await this.campaignRepository.update(campaignId, { imageUrl });

    await this.recordAuditEvent.execute({
      actorUserId,
      action: "CAMPAIGN_IMAGE_UPDATED",
      entityType: "Campaign",
      entityId: campaignId,
    });

    return { imageUrl };
  }
}
