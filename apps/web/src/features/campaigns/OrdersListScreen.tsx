import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "react-router-dom";
import { apiFetch } from "../../shared/api/http-client";
import { copy } from "../../shared/copy";
import { AppShell } from "../../shared/components/AppShell";

type OrderStatus =
  | "RESERVADA" | "PAGO_EN_VERIFICACION" | "APROBADA" | "RECHAZADA" | "EXPIRADA" | "CANCELADA" | "REQUIERE_REVISION";

interface OrderSummary {
  id: string;
  publicName: string;
  whatsapp: string;
  quantity: number;
  status: OrderStatus;
  expiresAt: string;
}

export function OrdersListScreen() {
  const { eventId } = useParams<{ eventId: string }>();
  const queryClient = useQueryClient();

  const ordersQuery = useQuery({
    queryKey: ["events", eventId, "orders"],
    queryFn: () => apiFetch<OrderSummary[]>(`/events/${eventId}/orders`),
  });

  const cancelOrderMutation = useMutation({
    mutationFn: (orderId: string) => apiFetch(`/orders/${orderId}/cancel`, { method: "PATCH" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["events", eventId, "orders"] }),
  });

  function handleCancel(orderId: string) {
    if (window.confirm(copy.orders.cancelConfirm)) {
      cancelOrderMutation.mutate(orderId);
    }
  }

  return (
    <AppShell>
      <h1 className="mb-6 text-xl font-bold text-text-primary">{copy.orders.listTitle}</h1>

      <ul className="space-y-2">
        {ordersQuery.data?.map((order) => (
          <li key={order.id} className="flex items-center justify-between rounded bg-surface-secondary p-3">
            <span className="text-text-primary">
              {order.publicName}
              <span className="ml-2 text-xs text-text-secondary">
                {order.whatsapp} · {copy.orders.statusNames[order.status]}
                {order.status === "RESERVADA" &&
                  ` · ${copy.orders.expiresAtLabel}: ${new Date(order.expiresAt).toLocaleTimeString()}`}
              </span>
            </span>
            {order.status === "RESERVADA" && (
              <button onClick={() => handleCancel(order.id)} className="text-sm text-danger">
                {copy.orders.cancelButton}
              </button>
            )}
          </li>
        ))}
      </ul>
    </AppShell>
  );
}
