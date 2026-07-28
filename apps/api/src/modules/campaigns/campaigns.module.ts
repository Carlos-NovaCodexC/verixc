import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module";
import { AuthModule } from "../auth/auth.module";
import { CAMPAIGN_REPOSITORY } from "./domain/campaign.repository";
import { PrismaCampaignRepository } from "./infrastructure/prisma-campaign.repository";
import { LocalImageStorageService } from "./infrastructure/local-image-storage.service";
import { CreateCampaignUseCase } from "./application/create-campaign.use-case";
import { UpdateCampaignUseCase } from "./application/update-campaign.use-case";
import { ChangeCampaignStatusUseCase } from "./application/change-campaign-status.use-case";
import { ListCampaignsUseCase } from "./application/list-campaigns.use-case";
import { GetCampaignUseCase } from "./application/get-campaign.use-case";
import { DeleteCampaignUseCase } from "./application/delete-campaign.use-case";
import { UploadCampaignImageUseCase } from "./application/upload-campaign-image.use-case";
import { CampaignsController } from "./presentation/campaigns.controller";

@Module({
  imports: [AuditModule, AuthModule],
  controllers: [CampaignsController],
  providers: [
    { provide: CAMPAIGN_REPOSITORY, useClass: PrismaCampaignRepository },
    LocalImageStorageService,
    CreateCampaignUseCase,
    UpdateCampaignUseCase,
    ChangeCampaignStatusUseCase,
    ListCampaignsUseCase,
    GetCampaignUseCase,
    DeleteCampaignUseCase,
    UploadCampaignImageUseCase,
  ],
  exports: [CAMPAIGN_REPOSITORY],
})
export class CampaignsModule {}
