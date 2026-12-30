import { useQuery } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react";
import { apiFetch } from "../../shared/api/http-client";
import { copy } from "../../shared/copy";

interface WatcherStatus {
  monthlyCallCap: number;
  usage: { provider: string; calls: number }[];
  paused: boolean;
}

/** Aviso visible cuando la revisión automática de pagos se pausó por el tope mensual de consultas (no depende del email). */
export function WatcherPausedBanner() {
  const query = useQuery({
    queryKey: ["payments", "watcher-status"],
    queryFn: () => apiFetch<WatcherStatus>("/payments/watcher/status"),
    refetchInterval: 60_000,
  });
  const status = query.data;
  if (!status?.paused) return null;

  const providers = status.usage.filter((u) => u.calls >= status.monthlyCallCap).map((u) => u.provider).join(", ");
  return (
    <div role="alert" className="mb-6 flex items-start gap-3 rounded-card border border-warning/40 bg-warning/10 p-4 text-sm text-warning">
      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
      <div>
        <p className="font-semibold">{copy.payments.watcherPausedTitle}</p>
        <p className="mt-1">{copy.payments.watcherPausedBody(providers)}</p>
      </div>
    </div>
  );
}
