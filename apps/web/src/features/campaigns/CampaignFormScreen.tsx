import { FormEvent, useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate, useParams } from "react-router-dom";
import { apiFetch } from "../../shared/api/http-client";
import { copy } from "../../shared/copy";
import { AppShell } from "../../shared/components/AppShell";
import { Button } from "../../shared/components/ui/button";
import { Card, CardContent } from "../../shared/components/ui/card";
import { Input } from "../../shared/components/ui/input";
import { Label } from "../../shared/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../shared/components/ui/select";
import { Textarea } from "../../shared/components/ui/textarea";

interface Campaign {
  id: string;
  name: string;
  description: string;
  imageUrl: string | null;
  status: string;
  currency: "USDT_BEP20" | "USDC_BEP20";
  rules: string;
}

type Currency = "USDT_BEP20" | "USDC_BEP20";

export function CampaignFormScreen() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const isEditing = Boolean(id);

  const campaignQuery = useQuery({
    queryKey: ["campaigns", id],
    queryFn: () => apiFetch<Campaign>(`/campaigns/${id}`),
    enabled: isEditing,
  });

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [currency, setCurrency] = useState<Currency>("USDT_BEP20");
  const [rules, setRules] = useState("");
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [savedCampaignId, setSavedCampaignId] = useState<string | null>(null);

  useEffect(() => {
    if (campaignQuery.data) {
      setName(campaignQuery.data.name);
      setDescription(campaignQuery.data.description);
      setCurrency(campaignQuery.data.currency);
      setRules(campaignQuery.data.rules);
    }
  }, [campaignQuery.data]);

  const saveMutation = useMutation({
    mutationFn: () =>
      isEditing
        ? apiFetch<Campaign>(`/campaigns/${id}`, {
            method: "PATCH",
            body: JSON.stringify({ name, description, currency, rules }),
          })
        : apiFetch<Campaign>("/campaigns", {
            method: "POST",
            body: JSON.stringify({ name, description, currency, rules }),
          }),
  });

  const uploadImageMutation = useMutation({
    mutationFn: (campaignId: string) => {
      const formData = new FormData();
      formData.append("file", imageFile as File);
      return apiFetch<{ imageUrl: string }>(`/campaigns/${campaignId}/image`, { method: "POST", body: formData });
    },
    onSuccess: (_data, campaignId) => navigate(`/campaigns/${campaignId}`),
  });

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (savedCampaignId) {
      uploadImageMutation.mutate(savedCampaignId);
      return;
    }
    const campaign = await saveMutation.mutateAsync();
    if (imageFile) {
      setSavedCampaignId(campaign.id);
      uploadImageMutation.mutate(campaign.id);
    } else {
      navigate(`/campaigns/${campaign.id}`);
    }
  }

  return (
    <AppShell>
      <h1 className="mb-6 text-xl font-bold text-text-primary">
        {isEditing ? copy.campaigns.editTitle : copy.campaigns.createTitle}
      </h1>

      {savedCampaignId && uploadImageMutation.isError && (
        <p className="mb-4 rounded bg-surface-secondary p-3 text-sm text-warning">
          {copy.campaigns.savedImageFailed}
        </p>
      )}

      <Card className="max-w-lg">
        <CardContent className="pt-6">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <Label htmlFor="name">{copy.campaigns.nameLabel}</Label>
              <Input id="name" value={name} onChange={(e) => setName(e.target.value)} required />
            </div>
            <div>
              <Label htmlFor="description">{copy.campaigns.descriptionLabel}</Label>
              <Textarea id="description" value={description} onChange={(e) => setDescription(e.target.value)} required />
            </div>
            <div>
              <Label htmlFor="currency">{copy.campaigns.currencyLabel}</Label>
              <Select value={currency} onValueChange={(value) => setCurrency(value as Currency)}>
                <SelectTrigger id="currency" aria-label={copy.campaigns.currencyLabel}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="USDT_BEP20">USDT (BEP20)</SelectItem>
                  <SelectItem value="USDC_BEP20">USDC (BEP20)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="rules">{copy.campaigns.rulesLabel}</Label>
              <Textarea id="rules" value={rules} onChange={(e) => setRules(e.target.value)} required />
            </div>
            <div>
              <Label htmlFor="image">{copy.campaigns.imageLabel}</Label>
              <input
                id="image"
                type="file"
                accept="image/*"
                onChange={(e) => setImageFile(e.target.files?.[0] ?? null)}
                className="w-full text-text-primary"
              />
            </div>
            <Button type="submit" disabled={saveMutation.isPending || uploadImageMutation.isPending} className="w-full">
              {savedCampaignId
                ? copy.campaigns.retryImageUpload
                : saveMutation.isPending
                  ? copy.campaigns.saving
                  : copy.campaigns.save}
            </Button>
          </form>
        </CardContent>
      </Card>
    </AppShell>
  );
}
