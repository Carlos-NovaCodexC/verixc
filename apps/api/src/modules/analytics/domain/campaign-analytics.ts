import { Currency, OrderStatus, PrizeDeliverySummary } from "./analytics-calculations";

export interface CampaignAnalytics {
  campaignId: string;
  campaignName: string;
  campaignStatus: "BORRADOR" | "ACTIVA" | "FINALIZADA" | "CANCELADA";
  currency: Currency;
  totalOrders: number;
  conversionRate: number;
  ordersByStatus: Record<OrderStatus, number>;
  revenue: number;
  drawsCompleted: number;
  prizeDeliveries: PrizeDeliverySummary;
}
