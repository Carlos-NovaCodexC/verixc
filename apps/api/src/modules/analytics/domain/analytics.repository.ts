import { Currency, OrderStatus } from "./analytics-calculations";

export const ANALYTICS_REPOSITORY = Symbol("AnalyticsRepository");

export interface RawOverviewData {
  ordersByStatus: Partial<Record<OrderStatus, number>>;
  totalValueByStatusAndCurrency: Partial<Record<OrderStatus, Partial<Record<Currency, number>>>>;
  drawsCompletedCount: number;
  prizeDeliveredCount: number;
  prizePendingCount: number;
}

export interface RawCampaignData {
  campaignId: string;
  campaignName: string;
  campaignStatus: "BORRADOR" | "ACTIVA" | "FINALIZADA" | "CANCELADA";
  currency: Currency;
  ordersByStatus: Partial<Record<OrderStatus, number>>;
  totalValueByStatusAndCurrency: Partial<Record<OrderStatus, Partial<Record<Currency, number>>>>;
  drawsCompletedCount: number;
  prizeDeliveredCount: number;
  prizePendingCount: number;
}

export interface AnalyticsRepository {
  getOverviewData(): Promise<RawOverviewData>;
  listCampaignData(): Promise<RawCampaignData[]>;
}
