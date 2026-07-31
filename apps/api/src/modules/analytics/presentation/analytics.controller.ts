import { Controller, Get, UseGuards } from "@nestjs/common";
import { Role } from "@verixc/shared";
import { JwtAuthGuard } from "../../auth/presentation/jwt-auth.guard";
import { Roles } from "../../auth/presentation/roles.decorator";
import { RolesGuard } from "../../auth/presentation/roles.guard";
import { GetAnalyticsOverviewUseCase } from "../application/get-analytics-overview.use-case";
import { ListCampaignAnalyticsUseCase } from "../application/list-campaign-analytics.use-case";

@Controller("analytics")
@UseGuards(JwtAuthGuard, RolesGuard)
export class AnalyticsController {
  constructor(
    private readonly getOverview: GetAnalyticsOverviewUseCase,
    private readonly listCampaigns: ListCampaignAnalyticsUseCase,
  ) {}

  @Get("overview")
  @Roles(Role.SUPER_ADMIN)
  overview() {
    return this.getOverview.execute();
  }

  @Get("campaigns")
  @Roles(Role.SUPER_ADMIN)
  campaigns() {
    return this.listCampaigns.execute();
  }
}
