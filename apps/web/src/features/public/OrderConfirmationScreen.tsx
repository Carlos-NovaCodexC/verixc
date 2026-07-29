import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "react-router-dom";
import { apiFetch } from "../../shared/api/http-client";
import { copy } from "../../shared/copy";
import { PublicShell } from "./PublicShell";

type OrderStatus =
  | "RESERVADA" | "PAGO_EN_VERIFICACION" | "APROBADA" | "RECHAZADA" | "EXPIRADA" | "CANCELADA" | "REQUIERE_REVISION";

interface OrderDetail {
  id: string;
  publicName: string;
  quantity: number;
  totalValue: number;
  currency: "USDT_BEP20" | "USDC_BEP20";
  status: OrderStatus;
  expiresAt: string;
  numbers: { number: number }[];
}

export function OrderConfirmationScreen() {
  const { accessToken } = useParams<{ accessToken: string }>();

  const orderQuery = useQuery({
    queryKey: ["orders", accessToken],
    queryFn: () => apiFetch<OrderDetail>(`/orders/${accessToken}`),
    refetchInterval: 15_000,
  });

  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);

  useEffect(() => {
    if (!orderQuery.data || orderQuery.data.status !== "RESERVADA") {
      setRemainingSeconds(null);
      return;
    }
    const expiresAt = new Date(orderQuery.data.expiresAt).getTime();
    const tick = () => setRemainingSeconds(Math.max(0, Math.floor((expiresAt - Date.now()) / 1000)));
    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [orderQuery.data]);

  if (orderQuery.isError) {
    return (
      <PublicShell>
        <p className="text-text-secondary">{copy.orders.orderNotFound}</p>
      </PublicShell>
    );
  }

  if (!orderQuery.data) {
    return (
      <PublicShell>
        <p className="text-text-secondary">{copy.common.loading}</p>
      </PublicShell>
    );
  }

  const order = orderQuery.data;

  return (
    <PublicShell>
      <h1 className="mb-2 text-xl font-bold text-text-primary">
        {copy.orders.statusLabel}: {copy.orders.statusNames[order.status]}
      </h1>

      {remainingSeconds !== null && (
        <p className="mb-4 text-text-secondary">
          {copy.orders.expiresInLabel(Math.floor(remainingSeconds / 60), remainingSeconds % 60)}
        </p>
      )}

      <p className="mb-2 text-text-primary">
        {copy.orders.quantityLabel}: {order.quantity} — {copy.orders.totalLabel}: {order.totalValue.toFixed(2)} {order.currency}
      </p>

      <p className="mb-4 text-text-secondary">{order.numbers.map((n) => n.number).join(", ")}</p>
    </PublicShell>
  );
}
