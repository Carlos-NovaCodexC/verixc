import { FormEvent, useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router-dom";
import { apiFetch, ApiError } from "../../shared/api/http-client";
import { Button } from "../../shared/components/ui/button";
import { Card, CardContent } from "../../shared/components/ui/card";
import { Input } from "../../shared/components/ui/input";
import { Label } from "../../shared/components/ui/label";
import { Separator } from "../../shared/components/ui/separator";
import { copy } from "../../shared/copy";
import { PostponedNotice } from "../postponement/PostponedNotice";
import { usePublicPostponements } from "../postponement/postponements";
import { EventSummary } from "./EventSummary";
import { NumberGrid } from "./NumberGrid";
import { saveMyOrder } from "./my-orders-storage";
import { loadTurnstileScript, removeTurnstile, renderTurnstile } from "../../shared/turnstile";
import { PublicShell } from "./PublicShell";

interface ActiveEvent {
  id: string;
  name: string;
  prizeDescription: string;
  digitCount: number;
  numberPrice: number;
  maxBuyersPerNumber: number;
  eventDate: string;
  salesCutoffMinutes: number;
  selectionMethod: "BLOCKCHAIN" | "LOTTERY";
  lotteryName: string | null;
  status: "ACTIVA" | "FINALIZADA";
}

interface NumberOccupancy {
  number: number;
  count: number;
}

interface CartEntry {
  number: number;
  warning: string | null;
}

interface CreatedOrder {
  accessToken: string;
}

export function PublicEventScreen() {
  const { campaignId, eventId } = useParams<{ campaignId: string; eventId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const captchaRef = useRef<HTMLDivElement>(null);

  const eventQuery = useQuery({
    queryKey: ["public", "events", eventId],
    queryFn: () => apiFetch<ActiveEvent>(`/public/events/${eventId}`),
  });
  const postponementsQuery = usePublicPostponements(eventId);
  const numbersQuery = useQuery({
    queryKey: ["public", "events", eventId, "numbers"],
    queryFn: () => apiFetch<NumberOccupancy[]>(`/public/events/${eventId}/numbers`),
  });

  const [numberInput, setNumberInput] = useState("");
  const [numberInputError, setNumberInputError] = useState<string | null>(null);
  const [cart, setCart] = useState<CartEntry[]>([]);
  const [publicName, setPublicName] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [telegram, setTelegram] = useState("");
  const [captchaToken, setCaptchaToken] = useState("");
  const [unavailableNumbers, setUnavailableNumbers] = useState<number[] | null>(null);

  const hasEventData = Boolean(eventQuery.data);
  const eventFinished = hasEventData && (eventQuery.data as ActiveEvent).status === "FINALIZADA";
  const salesClosed = hasEventData && !eventFinished && isSalesCutoffPassed(eventQuery.data as ActiveEvent);
  const showPurchaseForm = hasEventData && !eventFinished && !salesClosed;

  useEffect(() => {
    // El <div ref={captchaRef}> solo existe en la rama que se renderiza una
    // vez que eventQuery.data está disponible, el evento no ha finalizado, y
    // las ventas siguen abiertas — un efecto con deps [] se dispara en el
    // primer montaje, cuando esa rama (y el ref) todavía no existen, así que
    // el widget nunca se renderizaría en el caso real donde el evento tarda
    // cualquier cantidad de tiempo en cargar.
    if (!showPurchaseForm) return;
    let widgetId: string | undefined;
    loadTurnstileScript().then(() => {
      if (!captchaRef.current) return;
      widgetId = renderTurnstile(captchaRef.current, {
        sitekey: import.meta.env.VITE_TURNSTILE_SITE_KEY ?? "",
        callback: (token: string) => setCaptchaToken(token),
      });
    });
    return () => {
      if (widgetId) removeTurnstile(widgetId);
    };
  }, [showPurchaseForm]);

  const createOrderMutation = useMutation({
    mutationFn: () =>
      apiFetch<CreatedOrder>(`/events/${eventId}/orders`, {
        method: "POST",
        body: JSON.stringify({
          numbers: cart.map((entry) => entry.number),
          publicName,
          whatsapp,
          telegram: telegram || undefined,
          captchaToken,
        }),
      }),
    onSuccess: (order) => {
      saveMyOrder({ accessToken: order.accessToken, eventName: eventQuery.data?.name ?? "" });
      navigate(`/ordenes/${order.accessToken}`);
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) {
        const numbers = (error.body as { numbers?: number[] } | undefined)?.numbers ?? [];
        setUnavailableNumbers(numbers);
        queryClient.invalidateQueries({ queryKey: ["public", "events", eventId, "numbers"] });
      }
    },
  });

  function addNumber() {
    const activeEvent = eventQuery.data;
    if (!activeEvent) return;

    const trimmed = numberInput.trim();
    const parsed = Number(trimmed);
    if (trimmed === "" || !Number.isInteger(parsed)) {
      setNumberInputError(copy.public.numberInvalidFormat);
      return;
    }

    const range = 10 ** activeEvent.digitCount;
    if (parsed < 0 || parsed >= range) {
      setNumberInputError(copy.public.numberOutOfRange(range - 1));
      return;
    }

    if (cart.some((entry) => entry.number === parsed)) {
      setNumberInputError(copy.public.numberAlreadyInCart);
      return;
    }

    const occupancy = (numbersQuery.data ?? []).find((entry) => entry.number === parsed);
    const count = occupancy?.count ?? 0;

    if (count >= activeEvent.maxBuyersPerNumber) {
      setNumberInputError(copy.public.numberExhaustedError);
      return;
    }

    const warning = count > 0 ? copy.public.numberPartiallyTakenWarning(count, activeEvent.maxBuyersPerNumber) : null;
    setCart((current) => [...current, { number: parsed, warning }]);
    setNumberInput("");
    setNumberInputError(null);
  }

  function toggleNumber(number: number) {
    if (cart.some((entry) => entry.number === number)) {
      removeNumber(number);
      return;
    }
    const activeEvent = eventQuery.data;
    if (!activeEvent) return;
    const count = (numbersQuery.data ?? []).find((entry) => entry.number === number)?.count ?? 0;
    if (count >= activeEvent.maxBuyersPerNumber) return;
    const warning = count > 0 ? copy.public.numberPartiallyTakenWarning(count, activeEvent.maxBuyersPerNumber) : null;
    setCart((current) => [...current, { number, warning }]);
    setNumberInputError(null);
  }

  function pickLucky() {
    const activeEvent = eventQuery.data;
    if (!activeEvent) return;
    const total = 10 ** activeEvent.digitCount;
    const busy = new Map((numbersQuery.data ?? []).map((o) => [o.number, o.count]));
    const free: number[] = [];
    for (let n = 0; n < total; n++) {
      if (cart.some((c) => c.number === n)) continue;
      if ((busy.get(n) ?? 0) < activeEvent.maxBuyersPerNumber) free.push(n);
    }
    if (free.length === 0) return;
    toggleNumber(free[Math.floor(Math.random() * free.length)]);
  }

  function removeNumber(number: number) {
    setCart((current) => current.filter((entry) => entry.number !== number));
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setUnavailableNumbers(null);
    createOrderMutation.mutate();
  }

  if (!eventQuery.data) {
    return (
      <PublicShell>
        <p className="text-text-secondary">{copy.common.loading}</p>
      </PublicShell>
    );
  }

  const activeEvent = eventQuery.data;
  const total = cart.length * activeEvent.numberPrice;

  return (
    <PublicShell>
      <PostponedNotice postponements={postponementsQuery.data} />
      <EventSummary event={activeEvent} soldNumbers={(numbersQuery.data ?? []).length} />
      {activeEvent.selectionMethod === "LOTTERY" && activeEvent.lotteryName && (
        <p className="mb-4 text-sm text-text-secondary">{copy.public.lotteryInfoLabel(activeEvent.lotteryName)}</p>
      )}
      <Link to={`/participar/${campaignId}/${eventId}/auditoria`} className="mb-6 inline-block text-sm text-brand-primary">
        {copy.public.viewAuditLink}
      </Link>

      {eventFinished ? (
        <p className="rounded bg-surface-secondary p-4 text-text-primary">{copy.public.eventFinishedMessage}</p>
      ) : salesClosed ? (
        <p className="rounded bg-surface-secondary p-4 text-text-primary">{copy.public.salesClosedMessage}</p>
      ) : (
        <>
          <div className="mb-4 max-w-lg">
            <Label htmlFor="numberInput">{copy.public.numberInputLabel}</Label>
            <div className="flex gap-2">
              <Input
                id="numberInput"
                value={numberInput}
                inputMode="numeric"
                onChange={(e) => {
                  setNumberInput(e.target.value);
                  setNumberInputError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addNumber();
                  }
                }}
              />
              <Button type="button" onClick={addNumber} className="shrink-0">
                {copy.public.addNumberButton}
              </Button>
            </div>
            {numberInputError && <p className="mt-2 text-sm text-warning">{numberInputError}</p>}
          </div>

          <div className="mb-6 max-w-2xl">
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="text-xs text-slate-400">{copy.public.gridHint}</p>
              <Button type="button" variant="secondary" size="sm" onClick={pickLucky} className="shrink-0">{copy.public.luckyButton}</Button>
            </div>
            <NumberGrid
              digitCount={activeEvent.digitCount}
              maxBuyersPerNumber={activeEvent.maxBuyersPerNumber}
              occupancy={numbersQuery.data ?? []}
              selected={cart.map((entry) => entry.number)}
              onToggle={toggleNumber}
              focusNumber={numberInput.trim() !== "" && Number.isInteger(Number(numberInput)) ? Number(numberInput) : null}
            />
          </div>

          {cart.length > 0 && (
            <div role="list" aria-label={copy.public.cartLabel} className="mb-6 flex max-w-lg flex-wrap gap-2">
              {cart.map((entry) => (
                <div key={entry.number} role="listitem" className="flex flex-col gap-1">
                  <div className="flex items-center gap-2 rounded-full bg-surface-secondary py-1 pl-3 pr-1">
                    <span className="text-sm font-semibold text-text-primary">
                      {String(entry.number).padStart(activeEvent.digitCount, "0")}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeNumber(entry.number)}
                      className="rounded-full px-2 py-0.5 text-xs text-text-secondary underline"
                    >
                      {copy.public.removeNumberButton}
                    </button>
                  </div>
                  {entry.warning && <p className="text-xs text-warning">{entry.warning}</p>}
                </div>
              ))}
            </div>
          )}

          <p className="mb-4 text-text-primary">
            {copy.orders.selectedNumbersLabel}: {cart.length} — {copy.orders.totalLabel}: {total.toFixed(2)}
          </p>

          {unavailableNumbers && unavailableNumbers.length > 0 && (
            <p className="mb-4 rounded bg-surface-secondary p-3 text-sm text-warning">
              {copy.orders.numbersUnavailable}{" "}
              {unavailableNumbers.map((n) => String(n).padStart(activeEvent.digitCount, "0")).join(", ")}
            </p>
          )}

          <Separator className="mb-6 max-w-lg" />

          <Card className="max-w-lg">
            <CardContent className="pt-6">
              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <Label htmlFor="publicName">{copy.orders.publicNameLabel}</Label>
                  <Input id="publicName" value={publicName} onChange={(e) => setPublicName(e.target.value)} required />
                </div>
                <div>
                  <Label htmlFor="whatsapp">{copy.orders.whatsappLabel}</Label>
                  <Input id="whatsapp" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} required />
                </div>
                <div>
                  <Label htmlFor="telegram">{copy.orders.telegramLabel}</Label>
                  <Input id="telegram" value={telegram} onChange={(e) => setTelegram(e.target.value)} />
                </div>
                <div>
                  <p className="mb-1 text-sm text-text-secondary">{copy.public.captchaLabel}</p>
                  <div ref={captchaRef} />
                </div>
                <Button
                  type="submit"
                  disabled={cart.length === 0 || !captchaToken || createOrderMutation.isPending}
                  className="w-full"
                >
                  {createOrderMutation.isPending ? copy.orders.creatingOrder : copy.orders.createOrderButton}
                </Button>
              </form>
            </CardContent>
          </Card>
        </>
      )}
    </PublicShell>
  );
}

function isSalesCutoffPassed(event: ActiveEvent): boolean {
  const cutoffAt = new Date(new Date(event.eventDate).getTime() - event.salesCutoffMinutes * 60_000);
  return new Date() >= cutoffAt;
}
