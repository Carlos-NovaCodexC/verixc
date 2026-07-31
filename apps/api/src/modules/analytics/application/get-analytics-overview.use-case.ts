import { Inject, Injectable } from "@nestjs/common";
import { calculateConversionRate, summarizeOrderStatuses, sumRevenueByCurrency } from "../domain/analytics-calculations";
import { AnalyticsOverview } from "../domain/analytics-overview";
import { ANALYTICS_REPOSITORY, AnalyticsRepository } from "../domain/analytics.repository";

@Injectable()
export class GetAnalyticsOverviewUseCase {
  constructor(@Inject(ANALYTICS_REPOSITORY) private readonly analyticsRepository: AnalyticsRepository) {}

  async execute(): Promise<AnalyticsOverview> {
    const raw = await this.analyticsRepository.getOverviewData();
    const ordersByStatus = summarizeOrderStatuses(raw.ordersByStatus);
    const totalOrders = Object.values(ordersByStatus).reduce((sum, count) => sum + count, 0);

    return {
      totalOrders,
      conversionRate: calculateConversionRate(ordersByStatus.APROBADA, totalOrders),
      revenueByCurrency: sumRevenueByCurrency(raw.totalValueByStatusAndCurrency),
      ordersByStatus,
      drawsCompleted: raw.drawsCompletedCount,
      prizeDeliveries: { delivered: raw.prizeDeliveredCount, pending: raw.prizePendingCount },
    };
  }
}
