import { Inject, Injectable } from "@nestjs/common";
import { calculateConversionRate, summarizeOrderStatuses, sumRevenueByCurrency } from "../domain/analytics-calculations";
import { CampaignAnalytics } from "../domain/campaign-analytics";
import { ANALYTICS_REPOSITORY, AnalyticsRepository } from "../domain/analytics.repository";

@Injectable()
export class ListCampaignAnalyticsUseCase {
  constructor(@Inject(ANALYTICS_REPOSITORY) private readonly analyticsRepository: AnalyticsRepository) {}

  async execute(): Promise<CampaignAnalytics[]> {
    const rawCampaigns = await this.analyticsRepository.listCampaignData();

    return rawCampaigns.map((raw) => {
      const ordersByStatus = summarizeOrderStatuses(raw.ordersByStatus);
      const totalOrders = Object.values(ordersByStatus).reduce((sum, count) => sum + count, 0);
      const revenueByCurrency = sumRevenueByCurrency(raw.totalValueByStatusAndCurrency);

      return {
        campaignId: raw.campaignId,
        campaignName: raw.campaignName,
        campaignStatus: raw.campaignStatus,
        currency: raw.currency,
        totalOrders,
        conversionRate: calculateConversionRate(ordersByStatus.APROBADA, totalOrders),
        ordersByStatus,
        revenue: revenueByCurrency[raw.currency],
        drawsCompleted: raw.drawsCompletedCount,
        prizeDeliveries: { delivered: raw.prizeDeliveredCount, pending: raw.prizePendingCount },
      };
    });
  }
}
