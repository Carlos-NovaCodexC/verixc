import { useInfiniteQuery } from "@tanstack/react-query";
import { FormEvent, useState } from "react";
import { apiFetch } from "../../shared/api/http-client";
import { AppShell } from "../../shared/components/AppShell";
import { Button } from "../../shared/components/ui/button";
import { copy } from "../../shared/copy";

interface AuditEntry {
  id: string;
  actorUserId: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  ip: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

const PAGE = 50;

/** Visor de solo lectura del log interno de auditoría (Super Administrador). */
export function AuditLogScreen() {
  const [actionInput, setActionInput] = useState("");
  const [action, setAction] = useState("");

  const query = useInfiniteQuery({
    queryKey: ["audit-log", action],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams({ limit: String(PAGE) });
      if (pageParam) params.set("before", pageParam);
      if (action) params.set("action", action);
      return apiFetch<AuditEntry[]>(`/audit-log?${params.toString()}`);
    },
    getNextPageParam: (last) => (last.length === PAGE ? last[last.length - 1].createdAt : undefined),
  });
  const rows = query.data?.pages.flat() ?? [];

  function handleFilter(event: FormEvent) {
    event.preventDefault();
    setAction(actionInput.trim());
  }

  return (
    <AppShell>
      <h1 className="mb-4 text-xl font-bold text-text-primary">{copy.auditLog.title}</h1>
      <p className="mb-4 text-sm text-text-secondary">{copy.auditLog.help}</p>
      <form onSubmit={handleFilter} className="mb-6 flex flex-wrap items-end gap-2">
        <div>
          <label htmlFor="audit-action" className="mb-1 block text-sm text-text-secondary">{copy.auditLog.filterLabel}</label>
          <input
            id="audit-action" value={actionInput} onChange={(e) => setActionInput(e.target.value)} placeholder="PAYMENT_AUTO_APPROVED"
            className="h-10 rounded-lg border border-white/[0.12] bg-surface px-3 font-mono text-sm text-text-primary"
          />
        </div>
        <Button type="submit" variant="secondary" size="sm">{copy.auditLog.filterButton}</Button>
      </form>

      {rows.length === 0 && !query.isLoading && <p className="text-text-secondary">{copy.auditLog.empty}</p>}
      <ul className="space-y-2">
        {rows.map((row) => (
          <li key={row.id} className="rounded-card border border-white/[0.08] bg-surface-secondary p-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono font-semibold text-text-primary">{row.action}</span>
              <time className="text-xs text-slate-400" dateTime={row.createdAt}>{new Date(row.createdAt).toLocaleString()}</time>
            </div>
            <p className="mt-1 text-text-secondary">
              {row.entityType} <span className="break-all font-mono">{row.entityId}</span>
              {row.ip && <> · <span className="font-mono">{row.ip}</span></>}
            </p>
            {row.metadata && <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-all rounded bg-surface p-2 font-mono text-xs text-text-secondary">{JSON.stringify(row.metadata)}</pre>}
          </li>
        ))}
      </ul>
      {query.hasNextPage && (
        <Button variant="secondary" className="mt-4" onClick={() => query.fetchNextPage()} disabled={query.isFetchingNextPage}>
          {copy.auditLog.loadMore}
        </Button>
      )}
    </AppShell>
  );
}
