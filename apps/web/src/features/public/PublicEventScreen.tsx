import { FormEvent, useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router-dom";
import { apiFetch, ApiError } from "../../shared/api/http-client";
import { copy } from "../../shared/copy";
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
  const [email, setEmail] = useState("");
  const [captchaToken, setCaptchaToken] = useState("");
  const [unavailableNumbers, setUnavailableNumbers] = useState<number[] | null>(null);

  const hasEventData = Boolean(eventQuery.data);
  const salesClosed = hasEventData && isSalesCutoffPassed(eventQuery.data as ActiveEvent);

  useEffect(() => {
    // El <div ref={captchaRef}> solo existe en la rama que se renderiza una
    // vez que eventQuery.data está disponible y las ventas siguen abiertas —
    // un efecto con deps [] se dispara en el primer montaje, cuando esa rama
    // (y el ref) todavía no existen, así que el widget nunca se renderizaría
    // en el caso real donde el evento tarda cualquier cantidad de tiempo en
    // cargar.
    if (!hasEventData || salesClosed) return;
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
  }, [hasEventData, salesClosed]);

  const createOrderMutation = useMutation({
    mutationFn: () =>
      apiFetch<CreatedOrder>(`/events/${eventId}/orders`, {
        method: "POST",
        body: JSON.stringify({
          numbers: cart.map((entry) => entry.number),
          publicName,
          whatsapp,
          telegram: telegram || undefined,
          email: email || undefined,
          captchaToken,
        }),
      }),
    onSuccess: (order) => navigate(`/ordenes/${order.accessToken}`),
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
      <h1 className="mb-2 text-xl font-bold text-text-primary">{activeEvent.name}</h1>
      <p className={activeEvent.selectionMethod === "LOTTERY" && activeEvent.lotteryName ? "mb-2 text-text-secondary" : "mb-6 text-text-secondary"}>
        {activeEvent.prizeDescription}
      </p>
      {activeEvent.selectionMethod === "LOTTERY" && activeEvent.lotteryName && (
        <p className="mb-6 text-sm text-text-secondary">{copy.public.lotteryInfoLabel(activeEvent.lotteryName)}</p>
      )}

      <Link to={`/participar/${campaignId}/${eventId}/auditoria`} className="mb-6 inline-block text-sm text-brand-primary">
        Ver auditoría de este evento
      </Link>

      {salesClosed ? (
        <p className="rounded bg-surface-secondary p-4 text-text-primary">{copy.public.salesClosedMessage}</p>
      ) : (
        <>
          <div className="mb-4 max-w-lg">
            <label className="mb-1 block text-sm text-text-secondary" htmlFor="numberInput">
              {copy.public.numberInputLabel}
            </label>
            <div className="flex gap-2">
              <input
                id="numberInput"
                value={numberInput}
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
                className="w-full rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
              />
              <button
                type="button"
                onClick={addNumber}
                className="shrink-0 rounded bg-brand-gradient px-4 py-2 font-semibold text-white"
              >
                {copy.public.addNumberButton}
              </button>
            </div>
            {numberInputError && <p className="mt-2 text-sm text-warning">{numberInputError}</p>}
          </div>

          {cart.length > 0 && (
            <ul className="mb-6 max-w-lg space-y-2">
              {cart.map((entry) => (
                <li
                  key={entry.number}
                  className="flex items-center justify-between rounded bg-surface-secondary px-3 py-2"
                >
                  <div>
                    <span className="font-semibold text-text-primary">
                      {String(entry.number).padStart(activeEvent.digitCount, "0")}
                    </span>
                    {entry.warning && <p className="text-xs text-warning">{entry.warning}</p>}
                  </div>
                  <button
                    type="button"
                    onClick={() => removeNumber(entry.number)}
                    className="text-sm text-text-secondary underline"
                  >
                    {copy.public.removeNumberButton}
                  </button>
                </li>
              ))}
            </ul>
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

          <form onSubmit={handleSubmit} className="max-w-lg space-y-4">
            <div>
              <label className="mb-1 block text-sm text-text-secondary" htmlFor="publicName">
                {copy.orders.publicNameLabel}
              </label>
              <input
                id="publicName"
                value={publicName}
                onChange={(e) => setPublicName(e.target.value)}
                className="w-full rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-sm text-text-secondary" htmlFor="whatsapp">
                {copy.orders.whatsappLabel}
              </label>
              <input
                id="whatsapp"
                value={whatsapp}
                onChange={(e) => setWhatsapp(e.target.value)}
                className="w-full rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-sm text-text-secondary" htmlFor="telegram">
                {copy.orders.telegramLabel}
              </label>
              <input
                id="telegram"
                value={telegram}
                onChange={(e) => setTelegram(e.target.value)}
                className="w-full rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm text-text-secondary" htmlFor="email">
                {copy.orders.emailLabel}
              </label>
              <input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
              />
            </div>
            <div>
              <p className="mb-1 text-sm text-text-secondary">{copy.public.captchaLabel}</p>
              <div ref={captchaRef} />
            </div>
            <button
              type="submit"
              disabled={cart.length === 0 || !captchaToken || createOrderMutation.isPending}
              className="w-full rounded bg-brand-gradient py-2 font-semibold text-white"
            >
              {createOrderMutation.isPending ? copy.orders.creatingOrder : copy.orders.createOrderButton}
            </button>
          </form>
        </>
      )}
    </PublicShell>
  );
}

function isSalesCutoffPassed(event: ActiveEvent): boolean {
  const cutoffAt = new Date(new Date(event.eventDate).getTime() - event.salesCutoffMinutes * 60_000);
  return new Date() >= cutoffAt;
}
