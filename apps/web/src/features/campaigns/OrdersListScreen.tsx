import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "react-router-dom";
import { apiDownload, apiFetch } from "../../shared/api/http-client";
import { copy } from "../../shared/copy";
import { AppShell } from "../../shared/components/AppShell";
import { Badge } from "../../shared/components/ui/badge";
import { Button } from "../../shared/components/ui/button";
import { formatPostponementDate, Postponement } from "../postponement/postponements";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, STACK_TABLE_CLASS } from "../../shared/components/ui/table";

type OrderStatus =
  | "RESERVADA" | "PAGO_EN_VERIFICACION" | "APROBADA" | "RECHAZADA" | "EXPIRADA" | "CANCELADA" | "REQUIERE_REVISION" | "EXCLUIDA_DEVOLUCION";

const ORDER_STATUS_BADGE_VARIANT: Record<OrderStatus, "success" | "warning" | "danger" | "neutral"> = {
  RESERVADA: "neutral",
  PAGO_EN_VERIFICACION: "warning",
  APROBADA: "success",
  RECHAZADA: "danger",
  EXPIRADA: "danger",
  CANCELADA: "danger",
  REQUIERE_REVISION: "warning",
  EXCLUIDA_DEVOLUCION: "neutral",
};

interface OrderSummary {
  id: string;
  accessToken: string;
  publicName: string;
  whatsapp: string;
  quantity: number;
  status: OrderStatus;
  expiresAt: string;
}

export function OrdersListScreen() {
  const { eventId } = useParams<{ eventId: string }>();
  const queryClient = useQueryClient();
  const [exportError, setExportError] = useState(false);

  const ordersQuery = useQuery({
    queryKey: ["events", eventId, "orders"],
    queryFn: () => apiFetch<OrderSummary[]>(`/events/${eventId}/orders`),
  });

  const postponementsQuery = useQuery({
    queryKey: ["events", eventId, "postponements"],
    queryFn: () => apiFetch<Postponement[]>(`/events/${eventId}/postponements`),
    retry: false,
  });
  const lastPostponement = postponementsQuery.data?.length ? postponementsQuery.data[postponementsQuery.data.length - 1] : null;

  const cancelOrderMutation = useMutation({
    mutationFn: (orderId: string) => apiFetch(`/orders/${orderId}/cancel`, { method: "PATCH" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["events", eventId, "orders"] }),
  });

  async function handleExport() {
    setExportError(false);
    try {
      const blob = await apiDownload(`/events/${eventId}/orders/export.csv`);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "ordenes.csv";
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      setExportError(true);
    }
  }

  function whatsappHref(order: OrderSummary): string {
    const digits = order.whatsapp.replace(/\D/g, "");
    const message = copy.orders.notifyMessage(order.publicName, `${window.location.origin}/ordenes/${order.accessToken}`);
    return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
  }

  // Aviso del cambio de fecha a quien ya compró: fecha nueva, motivo y enlace a su orden (donde puede pedir devolución).
  function postponedHref(order: OrderSummary, postponement: Postponement): string {
    const digits = order.whatsapp.replace(/\D/g, "");
    const message = copy.postponement.notifyMessage(
      order.publicName, formatPostponementDate(postponement.newDate), postponement.reason, `${window.location.origin}/ordenes/${order.accessToken}`,
    );
    return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
  }

  function handleCancel(orderId: string) {
    if (window.confirm(copy.orders.cancelConfirm)) {
      cancelOrderMutation.mutate(orderId);
    }
  }

  return (
    <AppShell>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold text-text-primary">{copy.orders.listTitle}</h1>
        <Button variant="secondary" size="sm" onClick={handleExport}>{copy.orders.exportCsv}</Button>
      </div>
      {lastPostponement && (
        <p role="status" className="mb-4 rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm text-text-primary">
          {copy.postponement.adminBanner(formatPostponementDate(lastPostponement.newDate))}
        </p>
      )}
      {exportError && <p role="alert" className="mb-4 text-sm text-danger">{copy.orders.exportError}</p>}

      <Table className={STACK_TABLE_CLASS}>
        <TableHeader>
          <TableRow>
            <TableHead>{copy.orders.publicNameLabel}</TableHead>
            <TableHead>{copy.orders.whatsappLabel}</TableHead>
            <TableHead>{copy.common2.statusLabel}</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {ordersQuery.data?.map((order) => (
            <TableRow key={order.id}>
              <TableCell>{order.publicName}</TableCell>
              <TableCell>{order.whatsapp}</TableCell>
              <TableCell>
                <Badge variant={ORDER_STATUS_BADGE_VARIANT[order.status]}>{copy.orders.statusNames[order.status]}</Badge>
                {order.status === "APROBADA" && (
                  <Button asChild variant="secondary" size="sm">
                    <a href={whatsappHref(order)} target="_blank" rel="noreferrer">{copy.orders.notifyWhatsapp}</a>
                  </Button>
                )}
                {order.status === "APROBADA" && lastPostponement && (
                  <Button asChild variant="secondary" size="sm">
                    <a href={postponedHref(order, lastPostponement)} target="_blank" rel="noreferrer">{copy.postponement.notifyButton}</a>
                  </Button>
                )}
                {order.status === "RESERVADA" && (
                  <p className="mt-1 text-xs text-text-secondary">
                    {copy.orders.expiresAtLabel}: {new Date(order.expiresAt).toLocaleTimeString()}
                  </p>
                )}
              </TableCell>
              <TableCell>
                {order.status === "RESERVADA" && (
                  <Button variant="secondary" size="sm" onClick={() => handleCancel(order.id)}>
                    {copy.orders.cancelButton}
                  </Button>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </AppShell>
  );
}
