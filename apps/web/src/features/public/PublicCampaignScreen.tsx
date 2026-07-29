import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { apiFetch } from "../../shared/api/http-client";
import { copy } from "../../shared/copy";
import { PublicShell } from "./PublicShell";

interface ActiveCampaign {
  id: string;
  name: string;
  description: string;
  imageUrl: string | null;
  rules: string;
}

interface ActiveEventSummary {
  id: string;
  name: string;
  prizeDescription: string;
  eventDate: string;
}

export function PublicCampaignScreen() {
  const { campaignId } = useParams<{ campaignId: string }>();

  const campaignQuery = useQuery({
    queryKey: ["public", "campaigns", campaignId],
    queryFn: () => apiFetch<ActiveCampaign>(`/public/campaigns/${campaignId}`),
  });

  const eventsQuery = useQuery({
    queryKey: ["public", "campaigns", campaignId, "events"],
    queryFn: () => apiFetch<ActiveEventSummary[]>(`/public/campaigns/${campaignId}/events`),
  });

  if (!campaignQuery.data) {
    return (
      <PublicShell>
        <p className="text-text-secondary">{copy.common.loading}</p>
      </PublicShell>
    );
  }

  const campaign = campaignQuery.data;

  return (
    <PublicShell>
      <h1 className="mb-2 text-xl font-bold text-text-primary">{campaign.name}</h1>
      {campaign.imageUrl && <img src={campaign.imageUrl} alt={campaign.name} className="mb-4 max-w-md rounded-card" />}
      <p className="mb-6 text-text-secondary">{campaign.description}</p>

      <h2 className="mb-4 text-lg font-semibold text-text-primary">{copy.public.eventsTitle}</h2>
      {eventsQuery.data?.length === 0 && <p className="text-text-secondary">{copy.public.noEvents}</p>}
      <ul className="space-y-2">
        {eventsQuery.data?.map((event) => (
          <li key={event.id} className="rounded bg-surface-secondary p-3">
            <Link to={`/participar/${campaignId}/${event.id}`} className="text-text-primary hover:text-brand-primary">
              {event.name} <span className="ml-2 text-xs text-text-secondary">{event.prizeDescription}</span>
            </Link>
          </li>
        ))}
      </ul>
    </PublicShell>
  );
}
