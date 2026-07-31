import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { ANALYTICS_REPOSITORY } from "./domain/analytics.repository";
import { PrismaAnalyticsRepository } from "./infrastructure/prisma-analytics.repository";
import { GetAnalyticsOverviewUseCase } from "./application/get-analytics-overview.use-case";
import { ListCampaignAnalyticsUseCase } from "./application/list-campaign-analytics.use-case";
import { AnalyticsController } from "./presentation/analytics.controller";

@Module({
  imports: [AuthModule],
  controllers: [AnalyticsController],
  providers: [
    { provide: ANALYTICS_REPOSITORY, useClass: PrismaAnalyticsRepository },
    GetAnalyticsOverviewUseCase,
    ListCampaignAnalyticsUseCase,
  ],
})
export class AnalyticsModule {}
