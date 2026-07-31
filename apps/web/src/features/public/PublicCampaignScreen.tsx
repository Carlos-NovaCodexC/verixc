import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { apiFetch } from "../../shared/api/http-client";
import { Card, CardHeader, CardTitle } from "../../shared/components/ui/card";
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
      {campaign.imageUrl && (
        <img src={campaign.imageUrl} alt={campaign.name} className="mb-6 max-h-64 w-full rounded-card object-cover" />
      )}
      <h1 className="mb-2 text-2xl font-bold text-text-primary">{campaign.name}</h1>
      <p className="mb-8 text-text-secondary">{campaign.description}</p>

      <h2 className="mb-4 text-lg font-semibold text-text-primary">{copy.public.eventsTitle}</h2>
      {eventsQuery.data?.length === 0 && <p className="text-text-secondary">{copy.public.noEvents}</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        {eventsQuery.data?.map((event) => (
          <Link key={event.id} to={`/participar/${campaignId}/${event.id}`}>
            <Card className="transition-colors hover:border-brand-primary">
              <CardHeader>
                <CardTitle>{event.name}</CardTitle>
                <p className="text-sm text-text-secondary">{event.prizeDescription}</p>
              </CardHeader>
            </Card>
          </Link>
        ))}
      </div>
    </PublicShell>
  );
}
