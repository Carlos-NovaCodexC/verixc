import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { apiFetch } from "../../shared/api/http-client";
import { copy } from "../../shared/copy";
import { AppShell } from "../../shared/components/AppShell";
import { Badge } from "../../shared/components/ui/badge";
import { Button } from "../../shared/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, STACK_TABLE_CLASS } from "../../shared/components/ui/table";

const CAMPAIGN_STATUS_BADGE_VARIANT: Record<string, "success" | "warning" | "danger" | "neutral"> = {
  BORRADOR: "neutral",
  ACTIVA: "success",
  FINALIZADA: "neutral",
  CANCELADA: "danger",
};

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
        <Button asChild>
          <Link to="/campaigns/new">{copy.campaigns.createButton}</Link>
        </Button>
      </div>

      <Table className={STACK_TABLE_CLASS}>
        <TableHeader>
          <TableRow>
            <TableHead>{copy.campaigns.nameLabel}</TableHead>
            <TableHead>{copy.common2.statusLabel}</TableHead>
            <TableHead>{copy.common2.currencyLabel}</TableHead>
            <TableHead>{copy.common2.eventsLabel}</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {campaignsQuery.data?.map((campaign) => (
            <TableRow key={campaign.id}>
              <TableCell>
                <Link to={`/campaigns/${campaign.id}`} className="hover:text-brand-primary">
                  {campaign.name}
                </Link>
              </TableCell>
              <TableCell>
                <Badge variant={CAMPAIGN_STATUS_BADGE_VARIANT[campaign.status] ?? "neutral"}>{copy.common2.statusNames[campaign.status] ?? campaign.status}</Badge>
              </TableCell>
              <TableCell>{copy.common2.currencyNames[campaign.currency] ?? campaign.currency}</TableCell>
              <TableCell>{copy.campaigns.eventCountLabel(campaign.eventCount)}</TableCell>
              <TableCell>
                {campaign.status === "BORRADOR" && (
                  <Button variant="secondary" size="sm" onClick={() => handleDelete(campaign.id)}>
                    {copy.campaigns.deleteButton}
                  </Button>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </AppShell>
  );
}
