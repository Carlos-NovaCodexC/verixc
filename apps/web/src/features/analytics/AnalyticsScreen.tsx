import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "../../shared/api/http-client";
import { copy } from "../../shared/copy";
import { AppShell } from "../../shared/components/AppShell";
import { useAuth } from "../auth/hooks/AuthContext";
import { Badge } from "../../shared/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "../../shared/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../../shared/components/ui/table";

export type OrderStatus =
  | "RESERVADA" | "PAGO_EN_VERIFICACION" | "APROBADA" | "RECHAZADA" | "EXPIRADA" | "CANCELADA" | "REQUIERE_REVISION" | "EXCLUIDA_DEVOLUCION";
export type Currency = "USDT_BEP20" | "USDC_BEP20";

export const ORDER_STATUS_BADGE_VARIANT: Record<OrderStatus, "success" | "warning" | "danger" | "neutral"> = {
  RESERVADA: "neutral",
  PAGO_EN_VERIFICACION: "warning",
  APROBADA: "success",
  RECHAZADA: "danger",
  EXPIRADA: "danger",
  CANCELADA: "danger",
  REQUIERE_REVISION: "warning",
  EXCLUIDA_DEVOLUCION: "neutral",
};

export const ORDER_STATUSES: OrderStatus[] = [
  "RESERVADA", "PAGO_EN_VERIFICACION", "APROBADA", "RECHAZADA", "EXPIRADA", "CANCELADA", "REQUIERE_REVISION", "EXCLUIDA_DEVOLUCION",
];

export interface AnalyticsOverview {
  totalOrders: number;
  conversionRate: number;
  revenueByCurrency: Record<Currency, number>;
  ordersByStatus: Record<OrderStatus, number>;
  drawsCompleted: number;
  prizeDeliveries: { delivered: number; pending: number };
}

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
  prizeDeliveries: { delivered: number; pending: number };
}

type SortableColumn = "campaignName" | "totalOrders" | "conversionRate" | "revenue" | "drawsCompleted";

const getSortableColumns = (): Array<{ key: SortableColumn; label: string }> => [
  { key: "campaignName", label: copy.analytics.campaignNameColumn },
  { key: "totalOrders", label: copy.analytics.ordersColumn },
  { key: "conversionRate", label: copy.analytics.conversionColumn },
  { key: "revenue", label: copy.analytics.revenueColumn },
  { key: "drawsCompleted", label: copy.analytics.drawsColumn },
];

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
  const campaignsQuery = useQuery({
    queryKey: ["analytics", "campaigns"],
    queryFn: () => apiFetch<CampaignAnalytics[]>("/analytics/campaigns"),
  });

  const [sortColumn, setSortColumn] = useState<SortableColumn | null>(null);
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("asc");

  const sortedCampaigns = useMemo(() => {
    const rows = campaignsQuery.data ?? [];
    if (!sortColumn) return rows;
    const sorted = [...rows].sort((a, b) => {
      const aValue = a[sortColumn];
      const bValue = b[sortColumn];
      if (typeof aValue === "string" && typeof bValue === "string") return aValue.localeCompare(bValue);
      return (aValue as number) - (bValue as number);
    });
    return sortDirection === "asc" ? sorted : sorted.reverse();
  }, [campaignsQuery.data, sortColumn, sortDirection]);

  function handleSort(column: SortableColumn) {
    if (column === sortColumn) {
      setSortDirection((current) => (current === "asc" ? "desc" : "asc"));
    } else {
      setSortColumn(column);
      setSortDirection("asc");
    }
  }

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

      <h2 className="mb-2 text-lg font-bold text-text-primary">{copy.analytics.campaignsTableTitle}</h2>
      {campaignsQuery.isLoading ? (
        <p className="text-text-secondary">{copy.analytics.loading}</p>
      ) : sortedCampaigns.length === 0 ? (
        <p className="text-text-secondary">{copy.analytics.noCampaigns}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              {getSortableColumns().map((column) => (
                <TableHead key={column.key}>
                  <button type="button" onClick={() => handleSort(column.key)} className="font-semibold hover:text-text-primary">
                    {column.label}
                  </button>
                </TableHead>
              ))}
              <TableHead>{copy.analytics.statusColumn}</TableHead>
              <TableHead>{copy.analytics.statusesColumn}</TableHead>
              <TableHead>{copy.analytics.prizesColumn}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sortedCampaigns.map((campaign) => (
              <TableRow key={campaign.campaignId}>
                <TableCell>{campaign.campaignName}</TableCell>
                <TableCell>{campaign.totalOrders}</TableCell>
                <TableCell>{formatPercent(campaign.conversionRate)}</TableCell>
                <TableCell>{campaign.revenue.toFixed(2)} {campaign.currency}</TableCell>
                <TableCell>{campaign.drawsCompleted}</TableCell>
                <TableCell>{campaign.campaignStatus}</TableCell>
                <TableCell>
                  <OrderStatusDistribution ordersByStatus={campaign.ordersByStatus} />
                </TableCell>
                <TableCell>{campaign.prizeDeliveries.delivered} / {campaign.prizeDeliveries.pending}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </AppShell>
  );
}
