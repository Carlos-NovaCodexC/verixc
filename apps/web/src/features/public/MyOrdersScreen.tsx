import { useQueries } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { apiFetch } from "../../shared/api/http-client";
import { copy } from "../../shared/copy";
import { cn } from "../../shared/lib/utils";
import { listMyOrders } from "./my-orders-storage";
import { orderStatusClassName, orderStatusLabel } from "./order-status-badge";
import { PublicShell } from "./PublicShell";

interface OrderSummary {
  status: string;
  numbers: { number: number }[];
}

export function MyOrdersScreen() {
  const stored = listMyOrders();
  const queries = useQueries({
    queries: stored.map((order) => ({
      queryKey: ["public", "my-order", order.accessToken],
      queryFn: () => apiFetch<OrderSummary>(`/orders/${order.accessToken}`),
    })),
  });

  return (
    <PublicShell>
      <main className="mx-auto max-w-2xl">
        <h1 className="mb-1 text-2xl font-extrabold text-text-primary">{copy.myOrders.title}</h1>
        <p className="mb-5 text-text-secondary">{copy.myOrders.intro}</p>
        {stored.length === 0 ? (
          <div className="rounded-card border border-white/[0.08] bg-surface-secondary p-5">
            <p className="text-text-primary">{copy.myOrders.empty}</p>
            <p className="mt-1 text-sm text-text-secondary">{copy.myOrders.emptyHint}</p>
            <Link to="/consultar" className="mt-3 inline-block font-semibold text-brand-primary">{copy.myOrders.consultLink}</Link>
          </div>
        ) : (
          <ul className="flex flex-col gap-3">
            {stored.map((order, index) => {
              const query = queries[index];
              return (
                <li key={order.accessToken} className="rounded-card border border-white/[0.08] bg-surface-secondary p-4">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="font-semibold text-text-primary">{order.eventName}</span>
                    {query.data && (
                      <span className={cn("rounded-full px-2.5 py-1 text-[11px] font-semibold", orderStatusClassName(query.data.status))}>
                        {orderStatusLabel(query.data.status)}
                      </span>
                    )}
                  </div>
                  {query.data && (
                    <div className="mb-2 flex flex-wrap gap-1.5">
                      {query.data.numbers.map((n) => (
                        <span key={n.number} className="rounded-lg bg-surface px-2.5 py-1.5 font-mono text-[13px] font-semibold">{n.number}</span>
                      ))}
                    </div>
                  )}
                  {query.isError && <p className="mb-2 text-sm text-text-secondary">{copy.myOrders.loadError}</p>}
                  <Link to={`/ordenes/${order.accessToken}`} className="text-sm font-semibold text-brand-primary">{copy.myOrders.viewOrder}</Link>
                </li>
              );
            })}
          </ul>
        )}
      </main>
    </PublicShell>
  );
}
