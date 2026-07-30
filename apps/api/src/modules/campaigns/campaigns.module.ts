import { forwardRef, Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module";
import { AuthModule } from "../auth/auth.module";
import { OrdersModule } from "../orders/orders.module";
import { CAMPAIGN_REPOSITORY } from "./domain/campaign.repository";
import { EVENT_REPOSITORY } from "./domain/event.repository";
import { PrismaCampaignRepository } from "./infrastructure/prisma-campaign.repository";
import { PrismaEventRepository } from "./infrastructure/prisma-event.repository";
import { LocalImageStorageService } from "./infrastructure/local-image-storage.service";
import { CreateCampaignUseCase } from "./application/create-campaign.use-case";
import { UpdateCampaignUseCase } from "./application/update-campaign.use-case";
import { ChangeCampaignStatusUseCase } from "./application/change-campaign-status.use-case";
import { ListCampaignsUseCase } from "./application/list-campaigns.use-case";
import { GetCampaignUseCase } from "./application/get-campaign.use-case";
import { DeleteCampaignUseCase } from "./application/delete-campaign.use-case";
import { UploadCampaignImageUseCase } from "./application/upload-campaign-image.use-case";
import { CreateEventUseCase } from "./application/create-event.use-case";
import { UpdateEventUseCase } from "./application/update-event.use-case";
import { ChangeEventStatusUseCase } from "./application/change-event-status.use-case";
import { ListEventsByCampaignUseCase } from "./application/list-events-by-campaign.use-case";
import { GetEventUseCase } from "./application/get-event.use-case";
import { DeleteEventUseCase } from "./application/delete-event.use-case";
import { CampaignsController } from "./presentation/campaigns.controller";
import { EventsController } from "./presentation/events.controller";

@Module({
  imports: [AuditModule, AuthModule, forwardRef(() => OrdersModule)],
  controllers: [CampaignsController, EventsController],
  providers: [
    { provide: CAMPAIGN_REPOSITORY, useClass: PrismaCampaignRepository },
    { provide: EVENT_REPOSITORY, useClass: PrismaEventRepository },
    LocalImageStorageService,
    CreateCampaignUseCase,
    UpdateCampaignUseCase,
    ChangeCampaignStatusUseCase,
    ListCampaignsUseCase,
    GetCampaignUseCase,
    DeleteCampaignUseCase,
    UploadCampaignImageUseCase,
    CreateEventUseCase,
    UpdateEventUseCase,
    ChangeEventStatusUseCase,
    ListEventsByCampaignUseCase,
    GetEventUseCase,
    DeleteEventUseCase,
  ],
  exports: [CAMPAIGN_REPOSITORY, EVENT_REPOSITORY, LocalImageStorageService],
})
export class CampaignsModule {}
