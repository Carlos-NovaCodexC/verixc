import { useMutation, useQueryClient } from "@tanstack/react-query";
import { FormEvent, useState } from "react";
import { ApiError, apiFetch } from "../../shared/api/http-client";
import { Button } from "../../shared/components/ui/button";
import { Input } from "../../shared/components/ui/input";
import { Label } from "../../shared/components/ui/label";
import { Textarea } from "../../shared/components/ui/textarea";
import { copy } from "../../shared/copy";
import { formatPostponementDate } from "./postponements";

interface Props {
  campaignId: string;
  eventId: string;
  currentDate: string;
}

/** Super Admin: pospone el sorteo (solo hacia adelante, con motivo) antes del congelamiento de la lista. */
export function PostponeEventForm({ campaignId, eventId, currentDate }: Props) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [newDate, setNewDate] = useState("");
  const [reason, setReason] = useState("");

  const mutation = useMutation({
    mutationFn: () =>
      apiFetch(`/campaigns/${campaignId}/events/${eventId}/postpone`, {
        method: "POST",
        body: JSON.stringify({ newDate: new Date(`${newDate}:00-05:00`).toISOString(), reason }),
      }),
    onSuccess: () => {
      setOpen(false);
      setNewDate("");
      setReason("");
      void queryClient.invalidateQueries({ queryKey: ["campaigns", campaignId, "events"] });
      void queryClient.invalidateQueries({ queryKey: ["events", eventId] });
      void queryClient.invalidateQueries({ queryKey: ["public", "events", eventId, "postponements"] });
    },
  });

  const canSubmit = newDate !== "" && reason.trim().length >= 10 && !mutation.isPending;

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!canSubmit) return;
    if (window.confirm(copy.postponement.confirm)) mutation.mutate();
  }

  if (!open) {
    return (
      <div className="mt-3">
        <Button type="button" variant="secondary" size="sm" onClick={() => setOpen(true)}>{copy.postponement.openButton}</Button>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="mt-3 space-y-3 rounded-xl border border-white/10 bg-surface p-4" aria-label={copy.postponement.formTitle}>
      <p className="text-sm font-semibold text-text-primary">{copy.postponement.formTitle}</p>
      <p className="text-xs text-text-secondary">{copy.postponement.formHelp(formatPostponementDate(currentDate))}</p>
      <div>
        <Label htmlFor={`postpone-date-${eventId}`}>{copy.postponement.newDateLabel}</Label>
        <Input id={`postpone-date-${eventId}`} type="datetime-local" value={newDate} onChange={(e) => setNewDate(e.target.value)} required />
      </div>
      <div>
        <Label htmlFor={`postpone-reason-${eventId}`}>{copy.postponement.reasonLabel}</Label>
        <Textarea id={`postpone-reason-${eventId}`} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={3} required />
      </div>
      {mutation.error && (
        <p role="alert" className="text-sm text-danger">
          {mutation.error instanceof ApiError && mutation.error.message ? mutation.error.message : copy.postponement.genericError}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={!canSubmit}>{mutation.isPending ? copy.postponement.saving : copy.postponement.submit}</Button>
        <Button type="button" variant="secondary" size="sm" onClick={() => setOpen(false)}>{copy.postponement.cancel}</Button>
      </div>
    </form>
  );
}
