import { FormEvent, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "../../shared/api/http-client";
import { copy } from "../../shared/copy";
import { AppShell } from "../../shared/components/AppShell";
import { Badge } from "../../shared/components/ui/badge";
import { Button } from "../../shared/components/ui/button";
import { Card, CardContent } from "../../shared/components/ui/card";
import { Input } from "../../shared/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, STACK_TABLE_CLASS } from "../../shared/components/ui/table";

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

      <Card className="mb-6">
        <CardContent className="pt-6">
          <form onSubmit={handleCreate} className="flex gap-2">
            <Input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={copy.users.emailPlaceholder}
              required
            />
            <Button type="submit" className="shrink-0">
              {copy.users.createSubmit}
            </Button>
          </form>
        </CardContent>
      </Card>

      {lastTemporaryPassword && (
        <p className="mb-6 rounded bg-surface-secondary p-3 text-sm text-text-primary">
          {copy.users.temporaryPasswordNotice}{" "}
          <span className="font-mono">{lastTemporaryPassword}</span>
        </p>
      )}

      <Table className={STACK_TABLE_CLASS}>
        <TableHeader>
          <TableRow>
            <TableHead>Email</TableHead>
            <TableHead>{copy.common2.statusLabel}</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {operatorsQuery.data?.map((operator) => (
            <TableRow key={operator.id}>
              <TableCell>{operator.email}</TableCell>
              <TableCell>
                {!operator.isActive && <Badge variant="danger">{copy.users.inactiveTag}</Badge>}
              </TableCell>
              <TableCell>
                <div className="flex justify-end gap-2">
                  <Button variant="secondary" size="sm" onClick={() => resetPasswordMutation.mutate(operator.id)}>
                    {copy.users.resetPassword}
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => deactivateMutation.mutate(operator.id)}>
                    {copy.users.deactivate}
                  </Button>
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </AppShell>
  );
}
