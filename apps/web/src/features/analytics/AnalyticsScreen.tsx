import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "../../shared/api/http-client";
import { copy } from "../../shared/copy";
import { AppShell } from "../../shared/components/AppShell";
import { useAuth } from "../auth/hooks/AuthContext";
import { Badge } from "../../shared/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "../../shared/components/ui/card";

export type OrderStatus =
  | "RESERVADA" | "PAGO_EN_VERIFICACION" | "APROBADA" | "RECHAZADA" | "EXPIRADA" | "CANCELADA" | "REQUIERE_REVISION";
export type Currency = "USDT_BEP20" | "USDC_BEP20";

export const ORDER_STATUS_BADGE_VARIANT: Record<OrderStatus, "success" | "warning" | "danger" | "neutral"> = {
  RESERVADA: "neutral",
  PAGO_EN_VERIFICACION: "warning",
  APROBADA: "success",
  RECHAZADA: "danger",
  EXPIRADA: "danger",
  CANCELADA: "danger",
  REQUIERE_REVISION: "warning",
};

export const ORDER_STATUSES: OrderStatus[] = [
  "RESERVADA", "PAGO_EN_VERIFICACION", "APROBADA", "RECHAZADA", "EXPIRADA", "CANCELADA", "REQUIERE_REVISION",
];

export interface AnalyticsOverview {
  totalOrders: number;
  conversionRate: number;
  revenueByCurrency: Record<Currency, number>;
  ordersByStatus: Record<OrderStatus, number>;
  drawsCompleted: number;
  prizeDeliveries: { delivered: number; pending: number };
}

export function formatPercent(rate: number): string {
  return `${Math.round(rate * 100)}%`;
}

export function OrderStatusDistribution({ ordersByStatus }: { ordersByStatus: Record<OrderStatus, number> }) {
  return (
    <div className="flex flex-wrap gap-2">
      {ORDER_STATUSES.map((status) => (
        <Badge key={status} variant={ORDER_STATUS_BADGE_VARIANT[status]}>
          {copy.orders.statusNames[status]}: {ordersByStatus[status]}
        </Badge>
      ))}
    </div>
  );
}

export function AnalyticsScreen() {
  const { role } = useAuth();

  if (role === "OPERATOR") {
    return (
      <AppShell>
        <Card>
          <CardContent className="pt-6 text-text-secondary">{copy.dashboard.welcome}</CardContent>
        </Card>
      </AppShell>
    );
  }

  return <SuperAdminAnalytics />;
}

function SuperAdminAnalytics() {
  const overviewQuery = useQuery({
    queryKey: ["analytics", "overview"],
    queryFn: () => apiFetch<AnalyticsOverview>("/analytics/overview"),
  });

  if (overviewQuery.isLoading) {
    return (
      <AppShell>
        <p className="text-text-secondary">{copy.analytics.loading}</p>
      </AppShell>
    );
  }

  const overview = overviewQuery.data;

  return (
    <AppShell>
      <h1 className="mb-6 text-xl font-bold text-text-primary">{copy.analytics.title}</h1>

      {overview && (
        <>
          <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-4">
            <Card>
              <CardHeader>
                <CardTitle>{copy.analytics.totalOrdersLabel}</CardTitle>
              </CardHeader>
              <CardContent className="text-3xl font-bold text-text-primary">{overview.totalOrders}</CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>{copy.analytics.revenueLabel} (USDT)</CardTitle>
              </CardHeader>
              <CardContent className="text-3xl font-bold text-text-primary">{overview.revenueByCurrency.USDT_BEP20.toFixed(2)}</CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>{copy.analytics.revenueLabel} (USDC)</CardTitle>
              </CardHeader>
              <CardContent className="text-3xl font-bold text-text-primary">{overview.revenueByCurrency.USDC_BEP20.toFixed(2)}</CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>{copy.analytics.drawsCompletedLabel}</CardTitle>
              </CardHeader>
              <CardContent className="text-3xl font-bold text-text-primary">{overview.drawsCompleted}</CardContent>
            </Card>
          </div>

          <div className="mb-6 grid grid-cols-1 gap-4 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>{copy.analytics.conversionRateLabel}</CardTitle>
              </CardHeader>
              <CardContent className="text-3xl font-bold text-text-primary">{formatPercent(overview.conversionRate)}</CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>{copy.analytics.orderStatusDistributionTitle}</CardTitle>
              </CardHeader>
              <CardContent>
                <OrderStatusDistribution ordersByStatus={overview.ordersByStatus} />
              </CardContent>
            </Card>
          </div>

          <Card className="mb-6">
            <CardHeader>
              <CardTitle>{copy.analytics.prizeDeliveriesLabel}</CardTitle>
            </CardHeader>
            <CardContent className="text-3xl font-bold text-text-primary">
              {overview.prizeDeliveries.delivered} / {overview.prizeDeliveries.pending}
            </CardContent>
          </Card>
        </>
      )}
    </AppShell>
  );
}
