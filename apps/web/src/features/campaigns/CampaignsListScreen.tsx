import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { apiFetch } from "../../shared/api/http-client";
import { copy } from "../../shared/copy";
import { AppShell } from "../../shared/components/AppShell";

interface CampaignSummary {
  id: string;
  name: string;
  status: "BORRADOR" | "ACTIVA" | "FINALIZADA" | "CANCELADA";
  currency: "USDT_BEP20" | "USDC_BEP20";
  eventCount: number;
}

export function CampaignsListScreen() {
  const queryClient = useQueryClient();

  const campaignsQuery = useQuery({
    queryKey: ["campaigns"],
    queryFn: () => apiFetch<CampaignSummary[]>("/campaigns"),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/campaigns/${id}`, { method: "DELETE" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["campaigns"] }),
  });

  function handleDelete(id: string) {
    if (window.confirm(copy.campaigns.deleteConfirm)) {
      deleteMutation.mutate(id);
    }
  }

  return (
    <AppShell>
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-xl font-bold text-text-primary">{copy.campaigns.listTitle}</h1>
        <Link to="/campaigns/new" className="rounded bg-brand-gradient px-4 py-2 font-semibold text-white">
          {copy.campaigns.createButton}
        </Link>
      </div>

      <ul className="space-y-2">
        {campaignsQuery.data?.map((campaign) => (
          <li key={campaign.id} className="flex items-center justify-between rounded bg-surface-secondary p-3">
            <Link to={`/campaigns/${campaign.id}`} className="text-text-primary hover:text-brand-primary">
              {campaign.name}
              <span className="ml-2 text-xs text-text-secondary">
                {campaign.status} · {campaign.currency} · {copy.campaigns.eventCountLabel(campaign.eventCount)}
              </span>
            </Link>
            {campaign.status === "BORRADOR" && (
              <button onClick={() => handleDelete(campaign.id)} className="text-sm text-danger">
                {copy.campaigns.deleteButton}
              </button>
            )}
          </li>
        ))}
      </ul>
    </AppShell>
  );
}
