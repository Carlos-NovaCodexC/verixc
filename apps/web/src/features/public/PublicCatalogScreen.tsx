import { useQuery } from "@tanstack/react-query";
import { Ticket } from "lucide-react";
import { Link } from "react-router-dom";
import { apiFetch } from "../../shared/api/http-client";
import { Badge } from "../../shared/components/ui/badge";
import { Card, CardHeader, CardTitle } from "../../shared/components/ui/card";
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

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {campaignsQuery.data?.map((campaign) => (
          <Link key={campaign.id} to={`/participar/${campaign.id}`} className="h-full">
            <Card className="h-full overflow-hidden transition-transform hover:-translate-y-0.5 hover:border-brand-primary">
              <div className="flex h-28 items-center justify-center bg-brand-gradient">
                <Ticket className="h-10 w-10 text-white/90" aria-hidden="true" />
              </div>
              <CardHeader>
                <CardTitle>{campaign.name}</CardTitle>
                <Badge variant="neutral">
                  {copy.common2.currencyNames[campaign.currency] ?? campaign.currency} · {copy.campaigns.eventCountLabel(campaign.eventCount)}
                </Badge>
              </CardHeader>
            </Card>
          </Link>
        ))}
      </div>
    </PublicShell>
  );
}
