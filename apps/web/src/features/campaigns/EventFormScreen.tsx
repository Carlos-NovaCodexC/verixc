import { FormEvent, useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useParams } from "react-router-dom";
import { apiFetch } from "../../shared/api/http-client";
import { classifyStepUpError } from "../../shared/api/step-up-error";
import { copy } from "../../shared/copy";
import { AppShell } from "../../shared/components/AppShell";

type SelectionMethod = "BLOCKCHAIN" | "LOTTERY";
const MAX_BUYERS_PRESETS = ["1", "2", "3", "5", "10"] as const;

// El valor que llega de la API está en UTC. Los <input type="date"> / <input
// type="time"> no tienen noción de zona horaria — lo que el usuario ve y
// edita es siempre hora LOCAL del navegador. Si se precargaran los dígitos
// crudos de UTC tal cual, cada guardado (incluso sin tocar fecha/hora)
// reinterpretaría esos dígitos como locales y los convertiría a UTC de
// nuevo, desplazando eventDate por el offset de zona horaria en cada
// edición — bug real encontrado en el checkpoint manual de Módulo 5.
function toLocalDateTimeParts(isoString: string): { date: string; time: string } {
  const d = new Date(isoString);
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
  };
}

interface Event {
  id: string;
  campaignId: string;
  name: string;
  prizeDescription: string;
  eventDate: string;
  selectionMethod: SelectionMethod;
  digitCount: number;
  numberPrice: number;
  salesCutoffMinutes: number;
  maxBuyersPerNumber: number;
  receivingWalletAddress: string | null;
  lotteryName: string | null;
}

interface ReceivingWallet {
  id: string;
  address: string;
  label: string | null;
  isActive: boolean;
  createdAt: string;
  deactivatedAt: string | null;
}

export function EventFormScreen() {
  const { campaignId, eventId } = useParams<{ campaignId: string; eventId?: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const isEditing = Boolean(eventId);

  const eventQuery = useQuery({
    queryKey: ["campaigns", campaignId, "events", eventId],
    queryFn: () => apiFetch<Event>(`/campaigns/${campaignId}/events/${eventId}`),
    enabled: isEditing,
  });

  const [name, setName] = useState("");
  const [prizeDescription, setPrizeDescription] = useState("");
  const [eventDate, setEventDate] = useState("");
  const [eventTime, setEventTime] = useState("");
  const [selectionMethod, setSelectionMethod] = useState<SelectionMethod>("BLOCKCHAIN");
  const [digitCount, setDigitCount] = useState(2);
  const [numberPrice, setNumberPrice] = useState(1);
  const [salesCutoffMinutes, setSalesCutoffMinutes] = useState(120);
  const [maxBuyersPreset, setMaxBuyersPreset] = useState<string>("1");
  const [customMaxBuyers, setCustomMaxBuyers] = useState(1);
  const [lotteryName, setLotteryName] = useState("");

  const [newWalletAddress, setNewWalletAddress] = useState("");
  const [newWalletLabel, setNewWalletLabel] = useState("");
  const [pendingWalletAction, setPendingWalletAction] = useState<{ kind: "add" } | { kind: "activate"; walletId: string } | null>(null);
  const [showStepUpModal, setShowStepUpModal] = useState(false);
  const [stepUpCode, setStepUpCode] = useState("");
  const [stepUpError, setStepUpError] = useState<string | null>(null);

  const walletsQuery = useQuery({
    queryKey: ["campaigns", campaignId, "events", eventId, "receiving-wallets"],
    queryFn: () => apiFetch<ReceivingWallet[]>(`/campaigns/${campaignId}/events/${eventId}/receiving-wallets`),
    enabled: isEditing,
  });

  useEffect(() => {
    if (eventQuery.data) {
      const event = eventQuery.data;
      setName(event.name);
      setPrizeDescription(event.prizeDescription);
      const { date, time } = toLocalDateTimeParts(event.eventDate);
      setEventDate(date);
      setEventTime(time);
      setSelectionMethod(event.selectionMethod);
      setDigitCount(event.digitCount);
      setNumberPrice(event.numberPrice);
      setSalesCutoffMinutes(event.salesCutoffMinutes);
      if ((MAX_BUYERS_PRESETS as readonly string[]).includes(String(event.maxBuyersPerNumber))) {
        setMaxBuyersPreset(String(event.maxBuyersPerNumber));
      } else {
        setMaxBuyersPreset("custom");
        setCustomMaxBuyers(event.maxBuyersPerNumber);
      }
      setLotteryName(event.lotteryName ?? "");
    }
  }, [eventQuery.data]);

  const saveMutation = useMutation({
    mutationFn: () => {
      const maxBuyersPerNumber = maxBuyersPreset === "custom" ? customMaxBuyers : Number(maxBuyersPreset);
      const body = JSON.stringify({
        name,
        prizeDescription,
        eventDate: new Date(`${eventDate}T${eventTime}`).toISOString(),
        selectionMethod,
        digitCount,
        numberPrice,
        salesCutoffMinutes,
        maxBuyersPerNumber,
        lotteryName: selectionMethod === "LOTTERY" ? (lotteryName.trim() || null) : null,
      });
      return isEditing
        ? apiFetch<Event>(`/campaigns/${campaignId}/events/${eventId}`, { method: "PATCH", body })
        : apiFetch<Event>(`/campaigns/${campaignId}/events`, { method: "POST", body });
    },
    onSuccess: () => navigate(`/campaigns/${campaignId}`),
  });

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    saveMutation.mutate();
  }

  const walletActionMutation = useMutation({
    mutationFn: async () => {
      const { stepUpToken } = await apiFetch<{ stepUpToken: string }>("/auth/step-up/verify", {
        method: "POST", body: JSON.stringify({ code: stepUpCode }),
      });
      if (pendingWalletAction?.kind === "add") {
        return apiFetch(`/campaigns/${campaignId}/events/${eventId}/receiving-wallets`, {
          method: "POST", body: JSON.stringify({ stepUpToken, address: newWalletAddress, label: newWalletLabel || undefined }),
        });
      }
      return apiFetch(`/campaigns/${campaignId}/events/${eventId}/receiving-wallets/${pendingWalletAction!.walletId}/activate`, {
        method: "PATCH", body: JSON.stringify({ stepUpToken }),
      });
    },
    onSuccess: () => {
      setShowStepUpModal(false); setStepUpCode(""); setStepUpError(null); setPendingWalletAction(null);
      setNewWalletAddress(""); setNewWalletLabel("");
      queryClient.invalidateQueries({ queryKey: ["campaigns", campaignId, "events", eventId, "receiving-wallets"] });
    },
    onError: (error) => {
      const kind = classifyStepUpError(error);
      setStepUpError(kind === "invalid" ? copy.events.stepUpInvalidCode : kind === "rate-limited" ? copy.events.stepUpRateLimited : copy.events.stepUpGenericError);
    },
  });

  function handleOpenAddWallet(event: FormEvent) {
    event.preventDefault();
    if (!newWalletAddress.trim()) return;
    setPendingWalletAction({ kind: "add" });
    setShowStepUpModal(true);
  }

  function handleActivateWallet(walletId: string) {
    setPendingWalletAction({ kind: "activate", walletId });
    setShowStepUpModal(true);
  }

  function handleStepUpSubmit(event: FormEvent) {
    event.preventDefault();
    setStepUpError(null);
    walletActionMutation.mutate();
  }

  function handleCancelStepUp() {
    setShowStepUpModal(false);
    setStepUpCode("");
    setStepUpError(null);
  }

  return (
    <AppShell>
      <h1 className="mb-6 text-xl font-bold text-text-primary">
        {isEditing ? copy.events.editTitle : copy.events.createTitle}
      </h1>

      <form onSubmit={handleSubmit} className="max-w-lg space-y-4">
        <div>
          <label className="mb-1 block text-sm text-text-secondary" htmlFor="name">
            {copy.events.nameLabel}
          </label>
          <input
            id="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
            required
          />
        </div>
        <div>
          <label className="mb-1 block text-sm text-text-secondary" htmlFor="prizeDescription">
            {copy.events.prizeDescriptionLabel}
          </label>
          <input
            id="prizeDescription"
            value={prizeDescription}
            onChange={(e) => setPrizeDescription(e.target.value)}
            className="w-full rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
            required
          />
        </div>
        {/* Fecha y hora en inputs separados, no un solo type="datetime-local":
            en Chromium, tras el 4º dígito del año el foco no avanza al
            segmento de hora (sí avanza correctamente día->mes->año). Un
            usuario que teclea la fecha y sigue tecleando la hora sin pausar
            ve esos dígitos absorbidos por el año, dejando la hora vacía y
            el campo entero inválido — confirmado tanto en este componente
            como en un <input> nativo sin React de por medio. */}
        <div>
          <label className="mb-1 block text-sm text-text-secondary" htmlFor="eventDate">
            {copy.events.eventDateLabel}
          </label>
          <input
            id="eventDate"
            type="date"
            value={eventDate}
            onChange={(e) => setEventDate(e.target.value)}
            className="w-full rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
            required
          />
        </div>
        <div>
          <label className="mb-1 block text-sm text-text-secondary" htmlFor="eventTime">
            {copy.events.eventTimeLabel}
          </label>
          <input
            id="eventTime"
            type="time"
            value={eventTime}
            onChange={(e) => setEventTime(e.target.value)}
            className="w-full rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
            required
          />
        </div>
        <div>
          <label className="mb-1 block text-sm text-text-secondary" htmlFor="selectionMethod">
            {copy.events.selectionMethodLabel}
          </label>
          <select
            id="selectionMethod"
            value={selectionMethod}
            onChange={(e) => setSelectionMethod(e.target.value as SelectionMethod)}
            className="w-full rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
          >
            <option value="BLOCKCHAIN">Blockchain verificable</option>
            <option value="LOTTERY">Lotería oficial</option>
          </select>
        </div>
        {selectionMethod === "LOTTERY" && (
          <div>
            <label className="mb-1 block text-sm text-text-secondary" htmlFor="lotteryName">
              {copy.events.lotteryNameLabel}
            </label>
            <input
              id="lotteryName"
              value={lotteryName}
              onChange={(e) => setLotteryName(e.target.value)}
              className="w-full rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
            />
          </div>
        )}
        <div>
          <label className="mb-1 block text-sm text-text-secondary" htmlFor="digitCount">
            {copy.events.digitCountLabel}
          </label>
          <select
            id="digitCount"
            value={digitCount}
            onChange={(e) => setDigitCount(Number(e.target.value))}
            className="w-full rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
          >
            <option value={2}>2 dígitos (00-99)</option>
            <option value={3}>3 dígitos (000-999)</option>
            <option value={4}>4 dígitos (0000-9999)</option>
          </select>
        </div>
        <div>
          <label className="mb-1 block text-sm text-text-secondary" htmlFor="numberPrice">
            {copy.events.numberPriceLabel}
          </label>
          <input
            id="numberPrice"
            type="number"
            min={0.000001}
            step="any"
            value={numberPrice}
            onChange={(e) => setNumberPrice(Number(e.target.value))}
            className="w-full rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
            required
          />
        </div>
        <div>
          <label className="mb-1 block text-sm text-text-secondary" htmlFor="salesCutoffMinutes">
            {copy.events.salesCutoffMinutesLabel}
          </label>
          <input
            id="salesCutoffMinutes"
            type="number"
            min={0}
            step={1}
            value={salesCutoffMinutes}
            onChange={(e) => setSalesCutoffMinutes(Number(e.target.value))}
            className="w-full rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
            required
          />
        </div>
        <div>
          <label className="mb-1 block text-sm text-text-secondary" htmlFor="maxBuyersPerNumber">
            {copy.events.maxBuyersPerNumberLabel}
          </label>
          <select
            id="maxBuyersPerNumber"
            value={maxBuyersPreset}
            onChange={(e) => setMaxBuyersPreset(e.target.value)}
            className="w-full rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
          >
            {MAX_BUYERS_PRESETS.map((preset) => (
              <option key={preset} value={preset}>
                {preset}
              </option>
            ))}
            <option value="custom">{copy.events.maxBuyersCustomOption}</option>
          </select>
        </div>
        {maxBuyersPreset === "custom" && (
          <div>
            <label className="mb-1 block text-sm text-text-secondary" htmlFor="customMaxBuyers">
              {copy.events.maxBuyersCustomOption}
            </label>
            <input
              id="customMaxBuyers"
              type="number"
              min={1}
              value={customMaxBuyers}
              onChange={(e) => setCustomMaxBuyers(Number(e.target.value))}
              className="w-full rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
              required
            />
          </div>
        )}
        <button
          type="submit"
          disabled={saveMutation.isPending}
          className="w-full rounded bg-brand-gradient py-2 font-semibold text-white"
        >
          {saveMutation.isPending ? copy.events.saving : copy.events.save}
        </button>
      </form>

      <div className="mt-6 max-w-lg">
        <h2 className="mb-2 text-sm font-semibold text-text-primary">{copy.events.walletHistoryTitle}</h2>
        {!isEditing && <p className="mb-2 text-xs text-text-secondary">{copy.events.receivingWalletDisabledNote}</p>}
        {isEditing && (
          <>
            <ul className="mb-4 space-y-2">
              {walletsQuery.data?.map((wallet) => (
                <li key={wallet.id} className="flex items-center justify-between rounded bg-surface-secondary p-2 text-sm">
                  <div>
                    <p className="text-text-primary">{wallet.address}{wallet.label && <span> — {wallet.label}</span>}</p>
                    <p className="text-xs text-text-secondary">
                      {wallet.isActive ? copy.events.walletActiveBadge : copy.events.walletInactiveSince(new Date(wallet.deactivatedAt!).toLocaleString())}
                    </p>
                  </div>
                  {!wallet.isActive && (
                    <button onClick={() => handleActivateWallet(wallet.id)} className="text-sm text-brand-primary">
                      {copy.events.activateWalletButton}
                    </button>
                  )}
                </li>
              ))}
            </ul>
            <form onSubmit={handleOpenAddWallet} className="space-y-2">
              <label className="mb-1 block text-sm text-text-secondary" htmlFor="newWalletAddress">{copy.events.newWalletAddressLabel}</label>
              <input
                id="newWalletAddress" value={newWalletAddress} onChange={(e) => setNewWalletAddress(e.target.value)}
                className="w-full rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
              />
              <label className="mb-1 block text-sm text-text-secondary" htmlFor="newWalletLabel">{copy.events.newWalletLabelLabel}</label>
              <input
                id="newWalletLabel" value={newWalletLabel} onChange={(e) => setNewWalletLabel(e.target.value)}
                className="w-full rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
              />
              <button type="submit" className="rounded border border-white/10 px-4 py-2 text-sm text-text-primary">
                {copy.events.addWalletButton}
              </button>
            </form>
          </>
        )}
      </div>

      {showStepUpModal && (
        <div className="fixed inset-0 flex items-center justify-center bg-black/50 px-4">
          <form onSubmit={handleStepUpSubmit} className="w-full max-w-sm rounded-card bg-surface-secondary p-8">
            <h2 className="mb-6 text-xl font-bold text-text-primary">{copy.events.stepUpTitle}</h2>
            <label className="mb-1 block text-sm text-text-secondary" htmlFor="stepUpCode">
              {copy.events.stepUpCodeLabel}
            </label>
            <input
              id="stepUpCode"
              value={stepUpCode}
              onChange={(e) => setStepUpCode(e.target.value)}
              className="mb-4 w-full rounded border border-white/10 bg-surface px-3 py-2 text-text-primary"
              required
            />
            {stepUpError && <p className="mb-4 text-sm text-warning">{stepUpError}</p>}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleCancelStepUp}
                className="w-full rounded border border-white/10 py-2 text-text-primary"
              >
                {copy.events.stepUpCancel}
              </button>
              <button
                type="submit"
                disabled={walletActionMutation.isPending}
                className="w-full rounded bg-brand-gradient py-2 font-semibold text-white"
              >
                {walletActionMutation.isPending ? copy.events.saving : copy.events.stepUpConfirm}
              </button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}
