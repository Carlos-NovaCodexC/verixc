import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { apiFetch } from "../../shared/api/http-client";
import { copy } from "../../shared/copy";
import { PublicShell } from "./PublicShell";

interface ActiveCampaignSummary {
  id: string;
  name: string;
  currency: "USDT_BEP20" | "USDC_BEP20";
  eventCount: number;
}

export function PublicCatalogScreen() {
  const campaignsQuery = useQuery({
    queryKey: ["public", "campaigns"],
    queryFn: () => apiFetch<ActiveCampaignSummary[]>("/public/campaigns"),
  });

  return (
    <PublicShell>
      <h1 className="mb-6 text-xl font-bold text-text-primary">{copy.public.catalogTitle}</h1>

      {campaignsQuery.data?.length === 0 && <p className="text-text-secondary">{copy.public.noCampaigns}</p>}

      <ul className="space-y-2">
        {campaignsQuery.data?.map((campaign) => (
          <li key={campaign.id} className="rounded bg-surface-secondary p-3">
            <Link to={`/participar/${campaign.id}`} className="text-text-primary hover:text-brand-primary">
              {campaign.name}
              <span className="ml-2 text-xs text-text-secondary">
                {campaign.currency} · {copy.campaigns.eventCountLabel(campaign.eventCount)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </PublicShell>
  );
}
