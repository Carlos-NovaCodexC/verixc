import { Currency, OrderStatus, PrizeDeliverySummary } from "./analytics-calculations";

export interface AnalyticsOverview {
  totalOrders: number;
  conversionRate: number;
  revenueByCurrency: Record<Currency, number>;
  ordersByStatus: Record<OrderStatus, number>;
  drawsCompleted: number;
  prizeDeliveries: PrizeDeliverySummary;
}
