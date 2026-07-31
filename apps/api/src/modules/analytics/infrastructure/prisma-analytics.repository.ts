import { Inject, Injectable } from "@nestjs/common";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { Currency, OrderStatus } from "../domain/analytics-calculations";
import { AnalyticsRepository, RawCampaignData, RawOverviewData } from "../domain/analytics.repository";

function buildOrdersByStatus(groups: Array<{ status: string; _count: { _all: number } }>): Partial<Record<OrderStatus, number>> {
  const result: Partial<Record<OrderStatus, number>> = {};
  for (const group of groups) result[group.status as OrderStatus] = group._count._all;
  return result;
}

function buildTotalValueByStatusAndCurrency(
  groups: Array<{ status: string; currency: string; _sum: { totalValue: { toNumber(): number } | null } }>,
): Partial<Record<OrderStatus, Partial<Record<Currency, number>>>> {
  const result: Partial<Record<OrderStatus, Partial<Record<Currency, number>>>> = {};
  for (const group of groups) {
    const status = group.status as OrderStatus;
    const currency = group.currency as Currency;
    result[status] = { ...result[status], [currency]: group._sum.totalValue?.toNumber() ?? 0 };
  }
  return result;
}

@Injectable()
export class PrismaAnalyticsRepository implements AnalyticsRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async getOverviewData(): Promise<RawOverviewData> {
    const [statusGroups, statusCurrencyGroups, drawsCompletedCount, prizeDeliveredCount, prizePendingCount] = await Promise.all([
      this.prisma.order.groupBy({ by: ["status"], _count: { _all: true } }),
      this.prisma.order.groupBy({ by: ["status", "currency"], _sum: { totalValue: true } }),
      this.prisma.eventDraw.count({ where: { status: "COMPLETADO" } }),
      this.prisma.prizeDelivery.count(),
      this.prisma.eventDrawWinner.count({ where: { prizeDelivery: null } }),
    ]);

    return {
      ordersByStatus: buildOrdersByStatus(statusGroups),
      totalValueByStatusAndCurrency: buildTotalValueByStatusAndCurrency(statusCurrencyGroups),
      drawsCompletedCount,
      prizeDeliveredCount,
      prizePendingCount,
    };
  }

  async listCampaignData(): Promise<RawCampaignData[]> {
    const campaigns = await this.prisma.campaign.findMany({
      select: { id: true, name: true, status: true, currency: true },
      orderBy: { createdAt: "desc" },
    });

    return Promise.all(campaigns.map((campaign) => this.getCampaignData(campaign)));
  }

  private async getCampaignData(campaign: {
    id: string;
    name: string;
    status: string;
    currency: string;
  }): Promise<RawCampaignData> {
    const events = await this.prisma.event.findMany({ where: { campaignId: campaign.id }, select: { id: true } });
    const eventIds = events.map((e) => e.id);

    const [statusGroups, statusCurrencyGroups, drawsCompletedCount, prizePendingCount, prizeDeliveredCount] = await Promise.all([
      this.prisma.order.groupBy({ by: ["status"], where: { eventId: { in: eventIds } }, _count: { _all: true } }),
      this.prisma.order.groupBy({ by: ["status", "currency"], where: { eventId: { in: eventIds } }, _sum: { totalValue: true } }),
      this.prisma.eventDraw.count({ where: { eventId: { in: eventIds }, status: "COMPLETADO" } }),
      this.prisma.eventDrawWinner.count({ where: { eventDraw: { eventId: { in: eventIds } }, prizeDelivery: null } }),
      this.prisma.prizeDelivery.count({ where: { eventDrawWinner: { eventDraw: { eventId: { in: eventIds } } } } }),
    ]);

    return {
      campaignId: campaign.id,
      campaignName: campaign.name,
      campaignStatus: campaign.status as RawCampaignData["campaignStatus"],
      currency: campaign.currency as Currency,
      ordersByStatus: buildOrdersByStatus(statusGroups),
      totalValueByStatusAndCurrency: buildTotalValueByStatusAndCurrency(statusCurrencyGroups),
      drawsCompletedCount,
      prizeDeliveredCount,
      prizePendingCount,
    };
  }
}
