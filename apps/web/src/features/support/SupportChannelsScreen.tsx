import { FormEvent, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "../../shared/api/http-client";
import { copy } from "../../shared/copy";
import { AppShell } from "../../shared/components/AppShell";
import { Badge } from "../../shared/components/ui/badge";
import { Button } from "../../shared/components/ui/button";
import { Card, CardContent } from "../../shared/components/ui/card";
import { Input } from "../../shared/components/ui/input";
import { Label } from "../../shared/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../shared/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, STACK_TABLE_CLASS } from "../../shared/components/ui/table";

type SupportChannelType = "WHATSAPP" | "TELEGRAM";

interface SupportChannel {
  id: string;
  type: SupportChannelType;
  handle: string;
  isActive: boolean;
}

export function SupportChannelsScreen() {
  const queryClient = useQueryClient();
  const channelsQuery = useQuery({ queryKey: ["support-channels"], queryFn: () => apiFetch<SupportChannel[]>("/support-channels") });

  const [type, setType] = useState<SupportChannelType>("WHATSAPP");
  const [handle, setHandle] = useState("");

  const createMutation = useMutation({
    mutationFn: () => apiFetch<SupportChannel>("/support-channels", { method: "POST", body: JSON.stringify({ type, handle }) }),
    onSuccess: () => {
      setHandle("");
      queryClient.invalidateQueries({ queryKey: ["support-channels"] });
      queryClient.invalidateQueries({ queryKey: ["public", "support-channel"] });
    },
  });

  const activateMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/support-channels/${id}`, { method: "PATCH", body: JSON.stringify({ isActive: true }) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["support-channels"] });
      queryClient.invalidateQueries({ queryKey: ["public", "support-channel"] });
    },
  });

  const deactivateMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/support-channels/${id}`, { method: "PATCH", body: JSON.stringify({ isActive: false }) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["support-channels"] });
      queryClient.invalidateQueries({ queryKey: ["public", "support-channel"] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/support-channels/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["support-channels"] });
      queryClient.invalidateQueries({ queryKey: ["public", "support-channel"] });
    },
  });

  function handleCreate(event: FormEvent) {
    event.preventDefault();
    if (!handle.trim()) return;
    createMutation.mutate();
  }

  function handleDelete(id: string) {
    if (window.confirm(copy.support.deleteConfirm)) deleteMutation.mutate(id);
  }

  return (
    <AppShell>
      <h1 className="mb-6 text-xl font-bold text-text-primary">{copy.support.title}</h1>

      <Table className={STACK_TABLE_CLASS}>
        <TableHeader>
          <TableRow>
            <TableHead>{copy.support.typeLabel}</TableHead>
            <TableHead>{copy.support.handleLabel}</TableHead>
            <TableHead>{copy.common2.statusLabel}</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {channelsQuery.data?.map((channel) => (
            <TableRow key={channel.id}>
              <TableCell>{copy.support.typeNames[channel.type]}</TableCell>
              <TableCell>{channel.handle}</TableCell>
              <TableCell>
                {channel.isActive && <Badge variant="success">{copy.support.activeBadge}</Badge>}
              </TableCell>
              <TableCell>
                <div className="flex justify-end gap-2">
                  {!channel.isActive && (
                    <Button variant="secondary" size="sm" onClick={() => activateMutation.mutate(channel.id)}>
                      {copy.support.activateButton}
                    </Button>
                  )}
                  {channel.isActive && (
                    <Button variant="secondary" size="sm" onClick={() => deactivateMutation.mutate(channel.id)}>
                      {copy.support.deactivateButton}
                    </Button>
                  )}
                  <Button variant="secondary" size="sm" onClick={() => handleDelete(channel.id)}>
                    {copy.support.deleteButton}
                  </Button>
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      <Card className="mt-6 max-w-lg">
        <CardContent className="pt-6">
          <form onSubmit={handleCreate} className="space-y-4">
            <div>
              <Label htmlFor="type">{copy.support.typeLabel}</Label>
              <Select value={type} onValueChange={(value) => setType(value as SupportChannelType)}>
                <SelectTrigger id="type" aria-label={copy.support.typeLabel}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="WHATSAPP">{copy.support.typeNames.WHATSAPP}</SelectItem>
                  <SelectItem value="TELEGRAM">{copy.support.typeNames.TELEGRAM}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="handle">{copy.support.handleLabel}</Label>
              <Input id="handle" value={handle} onChange={(e) => setHandle(e.target.value)} />
            </div>
            <Button type="submit">{copy.support.createButton}</Button>
          </form>
        </CardContent>
      </Card>
    </AppShell>
  );
}
