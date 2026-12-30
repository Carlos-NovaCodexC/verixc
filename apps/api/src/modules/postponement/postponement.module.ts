import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module";
import { AuthModule } from "../auth/auth.module";
import { CampaignsModule } from "../campaigns/campaigns.module";
import { EVENT_POSTPONEMENT_REPOSITORY } from "./domain/event-postponement.repository";
import { PrismaEventPostponementRepository } from "./infrastructure/prisma-event-postponement.repository";
import { ListPostponementsUseCase } from "./application/list-postponements.use-case";
import { PostponeEventUseCase } from "./application/postpone-event.use-case";
import { RequestPostponementRefundUseCase } from "./application/request-postponement-refund.use-case";
import { PostponementController } from "./presentation/postponement.controller";

@Module({
  imports: [AuditModule, AuthModule, CampaignsModule],
  controllers: [PostponementController],
  providers: [
    { provide: EVENT_POSTPONEMENT_REPOSITORY, useClass: PrismaEventPostponementRepository },
    ListPostponementsUseCase,
    PostponeEventUseCase,
    RequestPostponementRefundUseCase,
  ],
  exports: [EVENT_POSTPONEMENT_REPOSITORY, ListPostponementsUseCase],
})
export class PostponementModule {}
