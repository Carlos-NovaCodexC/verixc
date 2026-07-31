import { FormEvent, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "../../shared/api/http-client";
import { copy } from "../../shared/copy";
import { AppShell } from "../../shared/components/AppShell";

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
    onSuccess: () => { setHandle(""); queryClient.invalidateQueries({ queryKey: ["support-channels"] }); },
  });

  const activateMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/support-channels/${id}`, { method: "PATCH", body: JSON.stringify({ isActive: true }) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["support-channels"] }),
  });

  const deactivateMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/support-channels/${id}`, { method: "PATCH", body: JSON.stringify({ isActive: false }) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["support-channels"] }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/support-channels/${id}`, { method: "DELETE" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["support-channels"] }),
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

      <ul className="mb-6 space-y-2">
        {channelsQuery.data?.map((channel) => (
          <li key={channel.id} className="flex items-center justify-between rounded bg-surface-secondary p-3">
            <div>
              <p className="text-text-primary"><span>{copy.support.typeNames[channel.type]}: </span><span>{channel.handle}</span></p>
              {channel.isActive && <p className="text-xs text-text-secondary">{copy.support.activeBadge}</p>}
            </div>
            <div className="flex gap-2">
              {!channel.isActive && (
                <button onClick={() => activateMutation.mutate(channel.id)} className="text-sm text-brand-primary">
                  {copy.support.activateButton}
                </button>
              )}
              {channel.isActive && (
                <button onClick={() => deactivateMutation.mutate(channel.id)} className="text-sm text-text-secondary">
                  {copy.support.deactivateButton}
                </button>
              )}
              <button onClick={() => handleDelete(channel.id)} className="text-sm text-danger">
                {copy.support.deleteButton}
              </button>
            </div>
          </li>
        ))}
      </ul>

      <form onSubmit={handleCreate} className="max-w-lg space-y-4">
        <div>
          <label className="mb-1 block text-sm text-text-secondary" htmlFor="type">{copy.support.typeLabel}</label>
          <select
            id="type" value={type} onChange={(e) => setType(e.target.value as SupportChannelType)}
            className="w-full rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
          >
            <option value="WHATSAPP">{copy.support.typeNames.WHATSAPP}</option>
            <option value="TELEGRAM">{copy.support.typeNames.TELEGRAM}</option>
          </select>
        </div>
        <div>
          <label className="mb-1 block text-sm text-text-secondary" htmlFor="handle">{copy.support.handleLabel}</label>
          <input
            id="handle" value={handle} onChange={(e) => setHandle(e.target.value)}
            className="w-full rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
          />
        </div>
        <button type="submit" className="rounded bg-brand-gradient px-4 py-2 text-sm font-semibold text-white">
          {copy.support.createButton}
        </button>
      </form>
    </AppShell>
  );
}
