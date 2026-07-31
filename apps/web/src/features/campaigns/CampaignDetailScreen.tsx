import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { apiFetch } from "../../shared/api/http-client";
import { classifyStepUpError } from "../../shared/api/step-up-error";
import { copy } from "../../shared/copy";
import { AppShell } from "../../shared/components/AppShell";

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
  email: string | null;
  quantity: number;
  numbers: number[];
  delivery: { destinationWallet: string; deliveryTxHash: string; deliveredAt: string } | null;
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
        <button onClick={() => setShowForm(true)} className="text-sm text-brand-primary">
          {copy.lottery.registerResultButton}
        </button>
      )}
      {showForm && (
        <div className="mt-2 space-y-2">
          <label className="block text-xs text-text-secondary" htmlFor={`winningNumber-${event.id}`}>
            {copy.lottery.winningNumberLabel}
          </label>
          <input
            id={`winningNumber-${event.id}`}
            value={winningNumber}
            onChange={(e) => setWinningNumber(e.target.value)}
            className="w-full rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
          />
          <label className="block text-xs text-text-secondary" htmlFor={`lotteryName-${event.id}`}>
            {copy.lottery.lotteryNameLabel}
          </label>
          <input
            id={`lotteryName-${event.id}`}
            value={lotteryName}
            onChange={(e) => setLotteryName(e.target.value)}
            className="w-full rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
          />
          <label className="block text-xs text-text-secondary" htmlFor={`officialUrl-${event.id}`}>
            {copy.lottery.officialUrlLabel}
          </label>
          <input
            id={`officialUrl-${event.id}`}
            value={officialUrl}
            onChange={(e) => setOfficialUrl(e.target.value)}
            className="w-full rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
          />
          <label className="block text-xs text-text-secondary" htmlFor={`screenshot-${event.id}`}>
            {copy.lottery.screenshotLabel}
          </label>
          <input
            id={`screenshot-${event.id}`}
            type="file"
            accept="image/*"
            onChange={(e) => e.target.files?.[0] && uploadScreenshotMutation.mutate(e.target.files[0])}
            className="w-full text-sm text-text-secondary"
          />
          {uploadScreenshotMutation.isPending && <p className="text-xs text-text-secondary">{copy.lottery.uploadingScreenshot}</p>}
          {uploadScreenshotMutation.isError && <p className="text-xs text-warning">{copy.lottery.screenshotUploadError}</p>}
          <button
            onClick={() => setShowStepUpModal(true)}
            className="rounded bg-brand-gradient px-3 py-2 text-sm font-semibold text-white"
          >
            {copy.lottery.submitButton}
          </button>
        </div>
      )}
      {showStepUpModal && (
        <div className="fixed inset-0 flex items-center justify-center bg-black/50 px-4">
          <form
            onSubmit={(e) => { e.preventDefault(); setStepUpError(null); recordManualMutation.mutate(); }}
            className="w-full max-w-sm rounded-card bg-surface-secondary p-8"
          >
            <h2 className="mb-6 text-xl font-bold text-text-primary">{copy.lottery.stepUpTitle}</h2>
            <label className="mb-1 block text-sm text-text-secondary" htmlFor={`stepUpCode-${event.id}`}>
              {copy.lottery.stepUpCodeLabel}
            </label>
            <input
              id={`stepUpCode-${event.id}`}
              value={stepUpCode}
              onChange={(e) => setStepUpCode(e.target.value)}
              className="mb-4 w-full rounded border border-white/10 bg-surface px-3 py-2 text-text-primary"
              required
            />
            {stepUpError && <p className="mb-4 text-sm text-warning">{stepUpError}</p>}
            <div className="flex gap-2">
              <button type="button" onClick={() => setShowStepUpModal(false)} className="w-full rounded border border-white/10 py-2 text-text-primary">
                {copy.lottery.stepUpCancel}
              </button>
              <button type="submit" disabled={recordManualMutation.isPending} className="w-full rounded bg-brand-gradient py-2 font-semibold text-white">
                {recordManualMutation.isPending ? copy.lottery.submitting : copy.lottery.stepUpConfirm}
              </button>
            </div>
          </form>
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
      <ul className="space-y-2">
        {winners.map((winner) => (
          <li key={winner.eventDrawWinnerId} className="rounded bg-surface p-2 text-xs">
            <p className="text-text-primary">
              <span>{winner.publicName}</span>
              <span> — {copy.prizes.winnerNumbersLabel}: {winner.numbers.join(", ")}</span>
            </p>
            <p className="text-text-secondary">
              {winner.whatsapp}{winner.telegram ? ` · ${winner.telegram}` : ""}{winner.email ? ` · ${winner.email}` : ""}
            </p>
            {winner.delivery ? (
              <p className="mt-1 text-text-secondary">{copy.prizes.deliveredSummary(winner.delivery.destinationWallet, winner.delivery.deliveryTxHash)}</p>
            ) : registeringFor === winner.eventDrawWinnerId ? (
              <div className="mt-1 space-y-1">
                <label className="block text-text-secondary" htmlFor={`destinationWallet-${winner.eventDrawWinnerId}`}>{copy.prizes.destinationWalletLabel}</label>
                <input
                  id={`destinationWallet-${winner.eventDrawWinnerId}`} value={destinationWallet}
                  onChange={(e) => setDestinationWallet(e.target.value)}
                  className="w-full rounded border border-white/10 bg-surface-secondary px-2 py-1 text-text-primary"
                />
                <label className="block text-text-secondary" htmlFor={`deliveryTxHash-${winner.eventDrawWinnerId}`}>{copy.prizes.deliveryTxHashLabel}</label>
                <input
                  id={`deliveryTxHash-${winner.eventDrawWinnerId}`} value={deliveryTxHash}
                  onChange={(e) => setDeliveryTxHash(e.target.value)}
                  className="w-full rounded border border-white/10 bg-surface-secondary px-2 py-1 text-text-primary"
                />
                <label className="block text-text-secondary" htmlFor={`deliveredAtDate-${winner.eventDrawWinnerId}`}>{copy.prizes.deliveredAtDateLabel}</label>
                <input
                  id={`deliveredAtDate-${winner.eventDrawWinnerId}`} type="date" value={deliveredAtDate}
                  onChange={(e) => setDeliveredAtDate(e.target.value)}
                  className="w-full rounded border border-white/10 bg-surface-secondary px-2 py-1 text-text-primary"
                />
                <label className="block text-text-secondary" htmlFor={`deliveredAtTime-${winner.eventDrawWinnerId}`}>{copy.prizes.deliveredAtTimeLabel}</label>
                <input
                  id={`deliveredAtTime-${winner.eventDrawWinnerId}`} type="time" value={deliveredAtTime}
                  onChange={(e) => setDeliveredAtTime(e.target.value)}
                  className="w-full rounded border border-white/10 bg-surface-secondary px-2 py-1 text-text-primary"
                />
                <button
                  onClick={() => setShowStepUpModal(true)}
                  className="rounded bg-brand-gradient px-3 py-1 text-xs font-semibold text-white"
                >
                  {copy.prizes.submitButton}
                </button>
              </div>
            ) : (
              <button onClick={() => setRegisteringFor(winner.eventDrawWinnerId)} className="mt-1 text-brand-primary">
                {copy.prizes.registerDeliveryButton}
              </button>
            )}
          </li>
        ))}
      </ul>
      {showStepUpModal && (
        <div className="fixed inset-0 flex items-center justify-center bg-black/50 px-4">
          <form
            onSubmit={(e) => { e.preventDefault(); setStepUpError(null); registerDeliveryMutation.mutate(); }}
            className="w-full max-w-sm rounded-card bg-surface-secondary p-8"
          >
            <h2 className="mb-6 text-xl font-bold text-text-primary">{copy.prizes.stepUpTitle}</h2>
            <label className="mb-1 block text-sm text-text-secondary" htmlFor="prizeStepUpCode">{copy.prizes.stepUpCodeLabel}</label>
            <input
              id="prizeStepUpCode" value={stepUpCode} onChange={(e) => setStepUpCode(e.target.value)}
              className="mb-4 w-full rounded border border-white/10 bg-surface px-3 py-2 text-text-primary" required
            />
            {stepUpError && <p className="mb-4 text-sm text-warning">{stepUpError}</p>}
            <div className="flex gap-2">
              <button type="button" onClick={() => setShowStepUpModal(false)} className="w-full rounded border border-white/10 py-2 text-text-primary">
                {copy.prizes.stepUpCancel}
              </button>
              <button type="submit" disabled={registerDeliveryMutation.isPending} className="w-full rounded bg-brand-gradient py-2 font-semibold text-white">
                {copy.prizes.stepUpConfirm}
              </button>
            </div>
          </form>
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
            <EventDrawSection campaignId={id!} event={event} />
            <PrizeDeliverySection campaignId={id!} event={event} />
          </li>
        ))}
      </ul>
    </AppShell>
  );
}
