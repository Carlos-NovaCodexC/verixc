import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { apiFetch } from "../../shared/api/http-client";
import { ApiError } from "../../shared/api/http-client";
import { ChainValue } from "../../shared/components/ChainValue";
import { classifyStepUpError } from "../../shared/api/step-up-error";
import { copy } from "../../shared/copy";
import { AppShell } from "../../shared/components/AppShell";
import { Badge } from "../../shared/components/ui/badge";
import { Button } from "../../shared/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../../shared/components/ui/card";
import { Input } from "../../shared/components/ui/input";
import { Label } from "../../shared/components/ui/label";
import { PostponeEventForm } from "../postponement/PostponeEventForm";

const CAMPAIGN_STATUS_BADGE_VARIANT: Record<string, "success" | "warning" | "danger" | "neutral"> = {
  BORRADOR: "neutral",
  ACTIVA: "success",
  FINALIZADA: "neutral",
  CANCELADA: "danger",
};

const EVENT_STATUS_BADGE_VARIANT: Record<string, "success" | "warning" | "danger" | "neutral"> = {
  BORRADOR: "neutral",
  ACTIVA: "success",
  FINALIZADA: "neutral",
  CANCELADA: "danger",
};

type CampaignStatus = "BORRADOR" | "ACTIVA" | "FINALIZADA" | "CANCELADA";
type EventStatus = "BORRADOR" | "ACTIVA" | "FINALIZADA" | "CANCELADA";
type SelectionMethod = "BLOCKCHAIN" | "LOTTERY";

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
  selectionMethod: SelectionMethod;
  lotteryName: string | null;
}

interface EventDrawView {
  status: "PENDIENTE" | "SIN_GANADOR_REINTENTANDO" | "COMPLETADO";
  winningNumber: string | null;
  nextAttemptAt: string | null;
  winners: { orderId: string; publicName: string }[];
}

interface PrizeDeliveryWinner {
  eventDrawWinnerId: string;
  orderId: string;
  publicName: string;
  whatsapp: string;
  telegram: string | null;
  quantity: number;
  numbers: number[];
  delivery: { destinationWallet: string; deliveryTxHash: string; deliveredAt: string } | null;
}

const getNextCampaignStatus = (): Record<CampaignStatus, { status: CampaignStatus; label: string }[]> => ({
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
});

const getNextEventStatus = (): Record<EventStatus, { status: EventStatus; label: string }[]> => ({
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
});

function EventDrawSection({ campaignId, event }: { campaignId: string; event: EventSummary }) {
  const queryClient = useQueryClient();
  const eventDatePassed = new Date(event.eventDate).getTime() <= Date.now();
  const [showForm, setShowForm] = useState(false);
  const [winningNumber, setWinningNumber] = useState("");
  const [lotteryName, setLotteryName] = useState(event.lotteryName ?? "");
  const [officialUrl, setOfficialUrl] = useState("");
  const [screenshotUrl, setScreenshotUrl] = useState<string | null>(null);
  const [showStepUpModal, setShowStepUpModal] = useState(false);
  const [stepUpCode, setStepUpCode] = useState("");
  const [stepUpError, setStepUpError] = useState<string | null>(null);

  const drawQuery = useQuery({
    queryKey: ["campaigns", campaignId, "events", event.id, "draw"],
    queryFn: () => apiFetch<EventDrawView | null>(`/campaigns/${campaignId}/events/${event.id}/draw`),
    enabled: event.selectionMethod === "LOTTERY" && eventDatePassed,
  });

  const uploadScreenshotMutation = useMutation({
    mutationFn: (file: File) => {
      const formData = new FormData();
      formData.append("file", file);
      return apiFetch<{ screenshotUrl: string }>(`/campaigns/${campaignId}/events/${event.id}/draw/screenshot`, {
        method: "POST",
        body: formData,
      });
    },
    onSuccess: (data) => setScreenshotUrl(data.screenshotUrl),
  });

  const recordManualMutation = useMutation({
    mutationFn: async () => {
      const { stepUpToken } = await apiFetch<{ stepUpToken: string }>("/auth/step-up/verify", {
        method: "POST",
        body: JSON.stringify({ code: stepUpCode }),
      });
      return apiFetch(`/campaigns/${campaignId}/events/${event.id}/draw/manual`, {
        method: "PATCH",
        body: JSON.stringify({ stepUpToken, winningNumber, lotteryName, officialUrl, screenshotUrl }),
      });
    },
    onSuccess: () => {
      setShowStepUpModal(false);
      setShowForm(false);
      setStepUpCode("");
      setStepUpError(null);
      queryClient.invalidateQueries({ queryKey: ["campaigns", campaignId, "events", event.id, "draw"] });
      queryClient.invalidateQueries({ queryKey: ["campaigns", campaignId, "events"] });
    },
    onError: (error) => {
      const kind = classifyStepUpError(error);
      setStepUpError(
        kind === "invalid" ? copy.lottery.stepUpInvalidCode
          : kind === "rate-limited" ? copy.lottery.stepUpRateLimited
          : copy.lottery.stepUpGenericError,
      );
    },
  });

  if (event.selectionMethod !== "LOTTERY" || !eventDatePassed) return null;

  const draw = drawQuery.data;

  if (draw?.status === "COMPLETADO") {
    return (
      <p className="text-xs text-text-secondary">
        {draw.winners.length === 0
          ? copy.lottery.noWinnersSummary(draw.winningNumber ?? "")
          : copy.lottery.winnersSummary(draw.winningNumber ?? "", draw.winners.length)}
      </p>
    );
  }

  return (
    <div>
      {!showForm && (
        <Button variant="secondary" size="sm" onClick={() => setShowForm(true)}>
          {copy.lottery.registerResultButton}
        </Button>
      )}
      {showForm && (
        <div className="mt-2 space-y-2">
          <Label htmlFor={`winningNumber-${event.id}`} className="text-xs">{copy.lottery.winningNumberLabel}</Label>
          <Input id={`winningNumber-${event.id}`} value={winningNumber} onChange={(e) => setWinningNumber(e.target.value)} />
          <Label htmlFor={`lotteryName-${event.id}`} className="text-xs">{copy.lottery.lotteryNameLabel}</Label>
          <Input id={`lotteryName-${event.id}`} value={lotteryName} onChange={(e) => setLotteryName(e.target.value)} />
          <Label htmlFor={`officialUrl-${event.id}`} className="text-xs">{copy.lottery.officialUrlLabel}</Label>
          <Input id={`officialUrl-${event.id}`} value={officialUrl} onChange={(e) => setOfficialUrl(e.target.value)} />
          <Label htmlFor={`screenshot-${event.id}`} className="text-xs">{copy.lottery.screenshotLabel}</Label>
          <input
            id={`screenshot-${event.id}`}
            type="file"
            accept="image/*"
            onChange={(e) => e.target.files?.[0] && uploadScreenshotMutation.mutate(e.target.files[0])}
            className="w-full text-sm text-text-secondary"
          />
          {uploadScreenshotMutation.isPending && <p className="text-xs text-text-secondary">{copy.lottery.uploadingScreenshot}</p>}
          {uploadScreenshotMutation.isError && <p className="text-xs text-warning">{copy.lottery.screenshotUploadError}</p>}
          <Button size="sm" onClick={() => setShowStepUpModal(true)}>
            {copy.lottery.submitButton}
          </Button>
        </div>
      )}
      {showStepUpModal && (
        <div className="fixed inset-0 flex items-center justify-center bg-black/50 px-4">
          <Card className="w-full max-w-sm">
            <CardContent className="pt-6">
              <form onSubmit={(e) => { e.preventDefault(); setStepUpError(null); recordManualMutation.mutate(); }}>
                <h2 className="mb-6 text-xl font-bold text-text-primary">{copy.lottery.stepUpTitle}</h2>
                <Label htmlFor={`stepUpCode-${event.id}`}>{copy.lottery.stepUpCodeLabel}</Label>
                <Input
                  id={`stepUpCode-${event.id}`}
                  value={stepUpCode}
                  onChange={(e) => setStepUpCode(e.target.value)}
                  className="mb-4"
                  required
                />
                {stepUpError && <p className="mb-4 text-sm text-warning">{stepUpError}</p>}
                <div className="flex gap-2">
                  <Button type="button" variant="secondary" className="w-full" onClick={() => setShowStepUpModal(false)}>
                    {copy.lottery.stepUpCancel}
                  </Button>
                  <Button type="submit" disabled={recordManualMutation.isPending} className="w-full">
                    {recordManualMutation.isPending ? copy.lottery.submitting : copy.lottery.stepUpConfirm}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}
      {draw?.status === "SIN_GANADOR_REINTENTANDO" && draw.nextAttemptAt && (
        <p className="mt-1 text-xs text-text-secondary">{copy.lottery.retryingSummary(new Date(draw.nextAttemptAt).toLocaleString())}</p>
      )}
    </div>
  );
}

function PrizeDeliverySection({ campaignId, event }: { campaignId: string; event: EventSummary }) {
  const queryClient = useQueryClient();
  const [registeringFor, setRegisteringFor] = useState<string | null>(null);
  const [destinationWallet, setDestinationWallet] = useState("");
  const [deliveryTxHash, setDeliveryTxHash] = useState("");
  const [deliveredAtDate, setDeliveredAtDate] = useState("");
  const [deliveredAtTime, setDeliveredAtTime] = useState("");
  const [showStepUpModal, setShowStepUpModal] = useState(false);
  const [stepUpCode, setStepUpCode] = useState("");
  const [stepUpError, setStepUpError] = useState<string | null>(null);

  const winnersQuery = useQuery({
    queryKey: ["campaigns", campaignId, "events", event.id, "draw", "winners"],
    queryFn: () => apiFetch<PrizeDeliveryWinner[]>(`/campaigns/${campaignId}/events/${event.id}/draw/winners`),
    enabled: event.status === "FINALIZADA",
  });

  const registerDeliveryMutation = useMutation({
    mutationFn: async () => {
      const { stepUpToken } = await apiFetch<{ stepUpToken: string }>("/auth/step-up/verify", {
        method: "POST", body: JSON.stringify({ code: stepUpCode }),
      });
      return apiFetch(`/campaigns/${campaignId}/events/${event.id}/draw/winners/${registeringFor}/delivery`, {
        method: "POST",
        body: JSON.stringify({
          stepUpToken, destinationWallet, deliveryTxHash,
          deliveredAt: new Date(`${deliveredAtDate}T${deliveredAtTime}`).toISOString(),
        }),
      });
    },
    onSuccess: () => {
      setShowStepUpModal(false); setStepUpCode(""); setStepUpError(null); setRegisteringFor(null);
      setDestinationWallet(""); setDeliveryTxHash(""); setDeliveredAtDate(""); setDeliveredAtTime("");
      queryClient.invalidateQueries({ queryKey: ["campaigns", campaignId, "events", event.id, "draw", "winners"] });
    },
    onError: (error) => {
      // La verificación on-chain de la entrega responde 409/422 con un motivo claro en español: se muestra tal cual.
      if (error instanceof ApiError && (error.status === 409 || error.status === 422) && error.message) {
        setStepUpError(error.message);
        return;
      }
      const kind = classifyStepUpError(error);
      setStepUpError(kind === "invalid" ? copy.prizes.stepUpInvalidCode : kind === "rate-limited" ? copy.prizes.stepUpRateLimited : copy.prizes.stepUpGenericError);
    },
  });

  if (event.status !== "FINALIZADA") return null;
  const winners = winnersQuery.data;
  if (!winners || winners.length === 0) return null;

  return (
    <div className="mt-2">
      <h3 className="text-xs font-semibold text-text-secondary">{copy.prizes.winnersTitle}</h3>
      <div className="space-y-2">
        {winners.map((winner) => (
          <Card key={winner.eventDrawWinnerId}>
            <CardContent className="space-y-1 pt-4 text-xs">
              <p className="text-text-primary">
                <span>{winner.publicName}</span>
                <span> — {copy.prizes.winnerNumbersLabel}: {winner.numbers.join(", ")}</span>
              </p>
              <p className="text-text-secondary">
                {winner.whatsapp}{winner.telegram ? ` · ${winner.telegram}` : ""}
              </p>
              {winner.delivery ? (
                <div className="mt-1 space-y-1 text-text-secondary">
                  <div><span className="mr-2">{copy.publicAudit.deliveredWalletLabel}</span><ChainValue kind="address" value={winner.delivery.destinationWallet} /></div>
                  <div><span className="mr-2">{copy.publicAudit.deliveredTxLabel}</span><ChainValue kind="tx" value={winner.delivery.deliveryTxHash} /></div>
                </div>
              ) : registeringFor === winner.eventDrawWinnerId ? (
                <div className="mt-1 space-y-1">
                  <Label htmlFor={`destinationWallet-${winner.eventDrawWinnerId}`} className="text-text-secondary">{copy.prizes.destinationWalletLabel}</Label>
                  <Input
                    id={`destinationWallet-${winner.eventDrawWinnerId}`} value={destinationWallet}
                    onChange={(e) => setDestinationWallet(e.target.value)}
                  />
                  <Label htmlFor={`deliveryTxHash-${winner.eventDrawWinnerId}`} className="text-text-secondary">{copy.prizes.deliveryTxHashLabel}</Label>
                  <Input
                    id={`deliveryTxHash-${winner.eventDrawWinnerId}`} value={deliveryTxHash}
                    onChange={(e) => setDeliveryTxHash(e.target.value)}
                  />
                  <Label htmlFor={`deliveredAtDate-${winner.eventDrawWinnerId}`} className="text-text-secondary">{copy.prizes.deliveredAtDateLabel}</Label>
                  <Input
                    id={`deliveredAtDate-${winner.eventDrawWinnerId}`} type="date" value={deliveredAtDate}
                    onChange={(e) => setDeliveredAtDate(e.target.value)}
                  />
                  <Label htmlFor={`deliveredAtTime-${winner.eventDrawWinnerId}`} className="text-text-secondary">{copy.prizes.deliveredAtTimeLabel}</Label>
                  <Input
                    id={`deliveredAtTime-${winner.eventDrawWinnerId}`} type="time" value={deliveredAtTime}
                    onChange={(e) => setDeliveredAtTime(e.target.value)}
                  />
                  <Button size="sm" onClick={() => setShowStepUpModal(true)}>
                    {copy.prizes.submitButton}
                  </Button>
                </div>
              ) : (
                <Button variant="secondary" size="sm" className="mt-1" onClick={() => setRegisteringFor(winner.eventDrawWinnerId)}>
                  {copy.prizes.registerDeliveryButton}
                </Button>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
      {showStepUpModal && (
        <div className="fixed inset-0 flex items-center justify-center bg-black/50 px-4">
          <Card className="w-full max-w-sm">
            <CardContent className="pt-6">
              <form onSubmit={(e) => { e.preventDefault(); setStepUpError(null); registerDeliveryMutation.mutate(); }}>
                <h2 className="mb-6 text-xl font-bold text-text-primary">{copy.prizes.stepUpTitle}</h2>
                <Label htmlFor="prizeStepUpCode">{copy.prizes.stepUpCodeLabel}</Label>
                <Input id="prizeStepUpCode" value={stepUpCode} onChange={(e) => setStepUpCode(e.target.value)} className="mb-4" required />
                {stepUpError && <p className="mb-4 text-sm text-warning">{stepUpError}</p>}
                <div className="flex gap-2">
                  <Button type="button" variant="secondary" className="w-full" onClick={() => setShowStepUpModal(false)}>
                    {copy.prizes.stepUpCancel}
                  </Button>
                  <Button type="submit" disabled={registerDeliveryMutation.isPending} className="w-full">
                    {copy.prizes.stepUpConfirm}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}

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
      <Card className="mb-6">
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle>{campaign.name}</CardTitle>
              <Badge variant={CAMPAIGN_STATUS_BADGE_VARIANT[campaign.status] ?? "neutral"} className="mt-1">
                {copy.common2.statusNames[campaign.status] ?? campaign.status}
              </Badge>
            </div>
            <div className="flex gap-2">
              {getNextCampaignStatus()[campaign.status].map(({ status, label }) => (
                <Button key={status} variant="secondary" size="sm" onClick={() => changeCampaignStatusMutation.mutate(status)}>
                  {label}
                </Button>
              ))}
            </div>
          </div>
        </CardHeader>
        <CardContent className="pt-0">
          {campaign.imageUrl && <img src={campaign.imageUrl} alt={campaign.name} className="mb-4 max-w-md rounded-card" />}
          <p className="text-text-secondary">{campaign.description}</p>
        </CardContent>
      </Card>

      <div className="mb-6 flex items-center justify-between">
        <h2 className="text-lg font-semibold text-text-primary">{copy.events.listTitle}</h2>
        <Button asChild>
          <Link to={`/campaigns/${id}/events/new`}>{copy.campaigns.createEventButton}</Link>
        </Button>
      </div>

      <div className="space-y-3">
        {eventsQuery.data?.map((event) => (
          <Card key={event.id}>
            <CardContent className="pt-6">
              <div className="flex items-center justify-between">
                <Link to={`/campaigns/${id}/events/${event.id}/edit`} className="text-text-primary hover:text-brand-primary">
                  {event.name}
                </Link>
                <Badge variant={EVENT_STATUS_BADGE_VARIANT[event.status] ?? "neutral"}>{copy.common2.statusNames[event.status] ?? event.status}</Badge>
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button asChild variant="secondary" size="sm">
                  <Link to={`/campaigns/${id}/events/${event.id}/orders`}>{copy.orders.viewOrdersLink}</Link>
                </Button>
                {getNextEventStatus()[event.status].map(({ status, label }) => (
                  <Button
                    key={status}
                    variant="secondary"
                    size="sm"
                    onClick={() => changeEventStatusMutation.mutate({ eventId: event.id, status })}
                  >
                    {label}
                  </Button>
                ))}
                {event.status === "BORRADOR" && (
                  <Button variant="secondary" size="sm" onClick={() => handleDeleteEvent(event.id)}>
                    {copy.events.deleteButton}
                  </Button>
                )}
              </div>
              {event.status === "ACTIVA" && <PostponeEventForm campaignId={id!} eventId={event.id} currentDate={event.eventDate} />}
              <EventDrawSection campaignId={id!} event={event} />
              <PrizeDeliverySection campaignId={id!} event={event} />
            </CardContent>
          </Card>
        ))}
      </div>
    </AppShell>
  );
}
