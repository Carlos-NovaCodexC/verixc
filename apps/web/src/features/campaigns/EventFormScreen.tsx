import { FormEvent, useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useParams } from "react-router-dom";
import { apiFetch } from "../../shared/api/http-client";
import { classifyStepUpError } from "../../shared/api/step-up-error";
import { copy } from "../../shared/copy";
import { AppShell } from "../../shared/components/AppShell";
import { Badge } from "../../shared/components/ui/badge";
import { Button } from "../../shared/components/ui/button";
import { Card, CardContent } from "../../shared/components/ui/card";
import { Input } from "../../shared/components/ui/input";
import { Label } from "../../shared/components/ui/label";
import { cn } from "../../shared/lib/utils";

// Los 3 <select> de este formulario (selectionMethod, digitCount,
// maxBuyersPerNumber) se mantienen como <select> nativo estilizado, NO como
// el componente Select de shadcn/Radix: la suite de tests de este archivo
// usa user.selectOptions() de Testing Library en varios puntos, que solo
// funciona contra un <select> real (Radix no renderiza uno) — convertirlos
// habría forzado reescribir esas interacciones sin necesidad real, en el
// archivo de mayor riesgo del bloque. Se estiliza con las mismas clases que
// Input para mantener consistencia visual sin ese riesgo.
const NATIVE_SELECT_CLASSNAME =
  "flex h-10 w-full rounded-md border border-white/10 bg-surface-secondary px-3 py-2 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand-primary";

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
  prizeAmount: string | null;
  prizeCurrency: "USDT_BEP20" | "USDC_BEP20" | null;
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
  const [prizeAmount, setPrizeAmount] = useState("");
  const [prizeCurrency, setPrizeCurrency] = useState<"USDT_BEP20" | "USDC_BEP20">("USDT_BEP20");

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
      setPrizeAmount(event.prizeAmount ?? "");
      setPrizeCurrency(event.prizeCurrency ?? "USDT_BEP20");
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
        prizeAmount: prizeAmount.trim(),
        prizeCurrency,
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

      <Card className="max-w-lg">
      <CardContent className="pt-6">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <Label htmlFor="name">{copy.events.nameLabel}</Label>
          <Input id="name" value={name} onChange={(e) => setName(e.target.value)} required />
        </div>
        <div>
          <Label htmlFor="prizeDescription">{copy.events.prizeDescriptionLabel}</Label>
          <Input id="prizeDescription" value={prizeDescription} onChange={(e) => setPrizeDescription(e.target.value)} required />
        </div>
        {/* Fecha y hora en inputs separados, no un solo type="datetime-local":
            en Chromium, tras el 4º dígito del año el foco no avanza al
            segmento de hora (sí avanza correctamente día->mes->año). Un
            usuario que teclea la fecha y sigue tecleando la hora sin pausar
            ve esos dígitos absorbidos por el año, dejando la hora vacía y
            el campo entero inválido — confirmado tanto en este componente
            como en un <input> nativo sin React de por medio. */}
        <div>
          <Label htmlFor="eventDate">{copy.events.eventDateLabel}</Label>
          <Input id="eventDate" type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} required />
        </div>
        <div>
          <Label htmlFor="eventTime">{copy.events.eventTimeLabel}</Label>
          <Input id="eventTime" type="time" value={eventTime} onChange={(e) => setEventTime(e.target.value)} required />
        </div>
        <div>
          <Label htmlFor="selectionMethod">{copy.events.selectionMethodLabel}</Label>
          <select
            id="selectionMethod"
            value={selectionMethod}
            onChange={(e) => setSelectionMethod(e.target.value as SelectionMethod)}
            className={cn(NATIVE_SELECT_CLASSNAME)}
          >
            <option value="BLOCKCHAIN">{copy.common2.selectionMethodNames.BLOCKCHAIN}</option>
            <option value="LOTTERY">{copy.common2.selectionMethodNames.LOTTERY}</option>
          </select>
        </div>
        {selectionMethod === "LOTTERY" && (
          <div>
            <Label htmlFor="lotteryName">{copy.events.lotteryNameLabel}</Label>
            <Input id="lotteryName" value={lotteryName} onChange={(e) => setLotteryName(e.target.value)} />
          </div>
        )}
        <div>
          <Label htmlFor="digitCount">{copy.events.digitCountLabel}</Label>
          <select
            id="digitCount"
            value={digitCount}
            onChange={(e) => setDigitCount(Number(e.target.value))}
            className={cn(NATIVE_SELECT_CLASSNAME)}
          >
            <option value={2}>2 dígitos (00-99)</option>
            <option value={3}>3 dígitos (000-999)</option>
            <option value={4}>4 dígitos (0000-9999)</option>
          </select>
        </div>
        {isEditing && eventQuery.data && !eventQuery.data.prizeAmount && (
          <p role="alert" className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm text-warning">
            {copy.events.prizeAmountMissingNotice}
          </p>
        )}
        <div>
          <Label htmlFor="prizeAmount">{copy.events.prizeAmountLabel}</Label>
          <Input
            id="prizeAmount" inputMode="decimal" pattern="\d{1,12}(\.\d{1,6})?" placeholder="100"
            value={prizeAmount} onChange={(e) => setPrizeAmount(e.target.value)} required
          />
        </div>
        <div>
          <Label htmlFor="prizeCurrency">{copy.events.prizeCurrencyLabel}</Label>
          <select
            id="prizeCurrency" value={prizeCurrency}
            onChange={(e) => setPrizeCurrency(e.target.value as "USDT_BEP20" | "USDC_BEP20")}
            className="h-10 w-full rounded-md border border-border bg-surface px-3 text-sm"
          >
            <option value="USDT_BEP20">USDT (BEP20)</option>
            <option value="USDC_BEP20">USDC (BEP20)</option>
          </select>
        </div>
        <div>
          <Label htmlFor="numberPrice">{copy.events.numberPriceLabel}</Label>
          <Input
            id="numberPrice" type="number" min={0.000001} step="any"
            value={numberPrice} onChange={(e) => setNumberPrice(Number(e.target.value))} required
          />
        </div>
        <div>
          <Label htmlFor="salesCutoffMinutes">{copy.events.salesCutoffMinutesLabel}</Label>
          <Input
            id="salesCutoffMinutes" type="number" min={0} step={1}
            value={salesCutoffMinutes} onChange={(e) => setSalesCutoffMinutes(Number(e.target.value))} required
          />
        </div>
        <div>
          <Label htmlFor="maxBuyersPerNumber">{copy.events.maxBuyersPerNumberLabel}</Label>
          <select
            id="maxBuyersPerNumber"
            value={maxBuyersPreset}
            onChange={(e) => setMaxBuyersPreset(e.target.value)}
            className={cn(NATIVE_SELECT_CLASSNAME)}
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
            <Label htmlFor="customMaxBuyers">{copy.events.maxBuyersCustomOption}</Label>
            <Input
              id="customMaxBuyers" type="number" min={1}
              value={customMaxBuyers} onChange={(e) => setCustomMaxBuyers(Number(e.target.value))} required
            />
          </div>
        )}
        <Button type="submit" disabled={saveMutation.isPending} className="w-full">
          {saveMutation.isPending ? copy.events.saving : copy.events.save}
        </Button>
      </form>
      </CardContent>
      </Card>

      <Card className="mt-6 max-w-lg">
        <CardContent className="pt-6">
          <h2 className="mb-2 text-sm font-semibold text-text-primary">{copy.events.walletHistoryTitle}</h2>
          {!isEditing && <p className="mb-2 text-xs text-text-secondary">{copy.events.receivingWalletDisabledNote}</p>}
          {isEditing && (
            <>
              <div className="mb-4 space-y-2">
                {walletsQuery.data?.map((wallet) => (
                  <div key={wallet.id} className="flex items-center justify-between rounded bg-surface p-2 text-sm">
                    <div>
                      <p className="text-text-primary">{wallet.address}{wallet.label && <span> — {wallet.label}</span>}</p>
                      {wallet.isActive ? (
                        <Badge variant="success" className="mt-1">{copy.events.walletActiveBadge}</Badge>
                      ) : (
                        <p className="text-xs text-text-secondary">
                          {copy.events.walletInactiveSince(new Date(wallet.deactivatedAt!).toLocaleString())}
                        </p>
                      )}
                    </div>
                    {!wallet.isActive && (
                      <Button variant="secondary" size="sm" onClick={() => handleActivateWallet(wallet.id)}>
                        {copy.events.activateWalletButton}
                      </Button>
                    )}
                  </div>
                ))}
              </div>
              <form onSubmit={handleOpenAddWallet} className="space-y-2">
                <Label htmlFor="newWalletAddress">{copy.events.newWalletAddressLabel}</Label>
                <Input id="newWalletAddress" value={newWalletAddress} onChange={(e) => setNewWalletAddress(e.target.value)} />
                <Label htmlFor="newWalletLabel">{copy.events.newWalletLabelLabel}</Label>
                <Input id="newWalletLabel" value={newWalletLabel} onChange={(e) => setNewWalletLabel(e.target.value)} />
                <Button type="submit" variant="secondary">
                  {copy.events.addWalletButton}
                </Button>
              </form>
            </>
          )}
        </CardContent>
      </Card>

      {showStepUpModal && (
        <div className="fixed inset-0 flex items-center justify-center bg-black/50 px-4">
          <Card className="w-full max-w-sm">
            <CardContent className="pt-6">
              <form onSubmit={handleStepUpSubmit}>
                <h2 className="mb-6 text-xl font-bold text-text-primary">{copy.events.stepUpTitle}</h2>
                <Label htmlFor="stepUpCode">{copy.events.stepUpCodeLabel}</Label>
                <Input
                  id="stepUpCode"
                  value={stepUpCode}
                  onChange={(e) => setStepUpCode(e.target.value)}
                  className="mb-4"
                  required
                />
                {stepUpError && <p className="mb-4 text-sm text-warning">{stepUpError}</p>}
                <div className="flex gap-2">
                  <Button type="button" variant="secondary" className="w-full" onClick={handleCancelStepUp}>
                    {copy.events.stepUpCancel}
                  </Button>
                  <Button type="submit" disabled={walletActionMutation.isPending} className="w-full">
                    {walletActionMutation.isPending ? copy.events.saving : copy.events.stepUpConfirm}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}
    </AppShell>
  );
}
