import { FormEvent, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "../../shared/api/http-client";
import { copy } from "../../shared/copy";
import { AppShell } from "../../shared/components/AppShell";

interface OperatorSummary {
  id: string;
  email: string;
  isActive: boolean;
  totpEnabled: boolean;
  mustChangePassword: boolean;
}

export function UsersScreen() {
  const queryClient = useQueryClient();
  const [email, setEmail] = useState("");
  const [lastTemporaryPassword, setLastTemporaryPassword] = useState<string | null>(null);

  const operatorsQuery = useQuery({
    queryKey: ["operators"],
    queryFn: () => apiFetch<OperatorSummary[]>("/users"),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ operatorId: string; temporaryPassword: string }>("/users", {
        method: "POST",
        body: JSON.stringify({ email }),
      }),
    onSuccess: (data) => {
      setLastTemporaryPassword(data.temporaryPassword);
      setEmail("");
      queryClient.invalidateQueries({ queryKey: ["operators"] });
    },
  });

  const deactivateMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/users/${id}/deactivate`, { method: "PATCH" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["operators"] }),
  });

  const resetPasswordMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch<{ temporaryPassword: string }>(`/users/${id}/reset-password`, { method: "POST" }),
    onSuccess: (data) => setLastTemporaryPassword(data.temporaryPassword),
  });

  function handleCreate(event: FormEvent) {
    event.preventDefault();
    createMutation.mutate();
  }

  return (
    <AppShell>
      <h1 className="mb-6 text-xl font-bold text-text-primary">{copy.users.title}</h1>

      <form onSubmit={handleCreate} className="mb-6 flex gap-2">
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder={copy.users.emailPlaceholder}
          className="rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
          required
        />
        <button type="submit" className="rounded bg-brand-gradient px-4 py-2 font-semibold text-white">
          {copy.users.createSubmit}
        </button>
      </form>

      {lastTemporaryPassword && (
        <p className="mb-6 rounded bg-surface-secondary p-3 text-sm text-text-primary">
          {copy.users.temporaryPasswordNotice}{" "}
          <span className="font-mono">{lastTemporaryPassword}</span>
        </p>
      )}

      <ul className="space-y-2">
        {operatorsQuery.data?.map((operator) => (
          <li key={operator.id} className="flex items-center justify-between rounded bg-surface-secondary p-3">
            <span className="text-text-primary">
              {operator.email} {!operator.isActive && <span className="text-danger">{copy.users.inactiveTag}</span>}
            </span>
            <div className="flex gap-2">
              <button onClick={() => resetPasswordMutation.mutate(operator.id)} className="text-sm text-brand-primary">
                {copy.users.resetPassword}
              </button>
              <button onClick={() => deactivateMutation.mutate(operator.id)} className="text-sm text-danger">
                {copy.users.deactivate}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </AppShell>
  );
}
