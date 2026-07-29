import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { apiFetch } from "../../shared/api/http-client";
import { copy } from "../../shared/copy";
import { AppShell } from "../../shared/components/AppShell";

type CampaignStatus = "BORRADOR" | "ACTIVA" | "FINALIZADA" | "CANCELADA";
type EventStatus = "BORRADOR" | "ACTIVA" | "FINALIZADA" | "CANCELADA";

interface Campaign {
  id: string;
  name: string;
  description: string;
  imageUrl: string | null;
  status: CampaignStatus;
  currency: "USDT_BEP20" | "USDC_BEP20";
  rules: string;
}

interface EventSummary {
  id: string;
  name: string;
  status: EventStatus;
  eventDate: string;
}

const NEXT_CAMPAIGN_STATUS: Record<CampaignStatus, { status: CampaignStatus; label: string }[]> = {
  BORRADOR: [
    { status: "ACTIVA", label: copy.campaigns.activate },
    { status: "CANCELADA", label: copy.campaigns.cancel },
  ],
  ACTIVA: [
    { status: "FINALIZADA", label: copy.campaigns.finalize },
    { status: "CANCELADA", label: copy.campaigns.cancel },
  ],
  FINALIZADA: [],
  CANCELADA: [],
};

const NEXT_EVENT_STATUS: Record<EventStatus, { status: EventStatus; label: string }[]> = {
  BORRADOR: [
    { status: "ACTIVA", label: copy.events.activate },
    { status: "CANCELADA", label: copy.events.cancel },
  ],
  ACTIVA: [
    { status: "FINALIZADA", label: copy.events.finalize },
    { status: "CANCELADA", label: copy.events.cancel },
  ],
  FINALIZADA: [],
  CANCELADA: [],
};

export function CampaignDetailScreen() {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();

  const campaignQuery = useQuery({
    queryKey: ["campaigns", id],
    queryFn: () => apiFetch<Campaign>(`/campaigns/${id}`),
  });

  const eventsQuery = useQuery({
    queryKey: ["campaigns", id, "events"],
    queryFn: () => apiFetch<EventSummary[]>(`/campaigns/${id}/events`),
  });

  const changeCampaignStatusMutation = useMutation({
    mutationFn: (status: CampaignStatus) =>
      apiFetch<Campaign>(`/campaigns/${id}/status`, { method: "PATCH", body: JSON.stringify({ status }) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["campaigns", id] }),
  });

  const changeEventStatusMutation = useMutation({
    mutationFn: ({ eventId, status }: { eventId: string; status: EventStatus }) =>
      apiFetch(`/campaigns/${id}/events/${eventId}/status`, { method: "PATCH", body: JSON.stringify({ status }) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["campaigns", id, "events"] }),
  });

  const deleteEventMutation = useMutation({
    mutationFn: (eventId: string) => apiFetch(`/campaigns/${id}/events/${eventId}`, { method: "DELETE" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["campaigns", id, "events"] }),
  });

  function handleDeleteEvent(eventId: string) {
    if (window.confirm(copy.events.deleteConfirm)) {
      deleteEventMutation.mutate(eventId);
    }
  }

  if (!campaignQuery.data) {
    return (
      <AppShell>
        <p className="text-text-secondary">{copy.common.loading}</p>
      </AppShell>
    );
  }

  const campaign = campaignQuery.data;

  return (
    <AppShell>
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-text-primary">{campaign.name}</h1>
          <p className="text-sm text-text-secondary">{campaign.status}</p>
        </div>
        <div className="flex gap-2">
          {NEXT_CAMPAIGN_STATUS[campaign.status].map(({ status, label }) => (
            <button
              key={status}
              onClick={() => changeCampaignStatusMutation.mutate(status)}
              className="rounded bg-surface-secondary px-3 py-2 text-sm text-text-primary"
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {campaign.imageUrl && <img src={campaign.imageUrl} alt={campaign.name} className="mb-6 max-w-md rounded-card" />}

      <p className="mb-6 text-text-secondary">{campaign.description}</p>

      <div className="mb-6 flex items-center justify-between">
        <h2 className="text-lg font-semibold text-text-primary">{copy.events.listTitle}</h2>
        <Link
          to={`/campaigns/${id}/events/new`}
          className="rounded bg-brand-gradient px-3 py-2 text-sm font-semibold text-white"
        >
          {copy.campaigns.createEventButton}
        </Link>
      </div>

      <ul className="space-y-2">
        {eventsQuery.data?.map((event) => (
          <li key={event.id} className="flex items-center justify-between rounded bg-surface-secondary p-3">
            <Link to={`/campaigns/${id}/events/${event.id}/edit`} className="text-text-primary hover:text-brand-primary">
              {event.name} <span className="ml-2 text-xs text-text-secondary">{event.status}</span>
            </Link>
            <div className="flex gap-2">
              <Link to={`/campaigns/${id}/events/${event.id}/orders`} className="text-sm text-brand-primary">
                {copy.orders.viewOrdersLink}
              </Link>
              {NEXT_EVENT_STATUS[event.status].map(({ status, label }) => (
                <button
                  key={status}
                  onClick={() => changeEventStatusMutation.mutate({ eventId: event.id, status })}
                  className="text-sm text-brand-primary"
                >
                  {label}
                </button>
              ))}
              {event.status === "BORRADOR" && (
                <button onClick={() => handleDeleteEvent(event.id)} className="text-sm text-danger">
                  {copy.events.deleteButton}
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </AppShell>
  );
}
