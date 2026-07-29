import { FormEvent, useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useParams } from "react-router-dom";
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
}

interface CreatedOrder {
  accessToken: string;
}

export function PublicEventScreen() {
  const { eventId } = useParams<{ campaignId: string; eventId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const captchaRef = useRef<HTMLDivElement>(null);

  const eventQuery = useQuery({
    queryKey: ["public", "events", eventId],
    queryFn: () => apiFetch<ActiveEvent>(`/public/events/${eventId}`),
  });
  const numbersQuery = useQuery({
    queryKey: ["public", "events", eventId, "numbers"],
    queryFn: () => apiFetch<number[]>(`/public/events/${eventId}/numbers`),
  });

  const [selectedNumbers, setSelectedNumbers] = useState<number[]>([]);
  const [publicName, setPublicName] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [telegram, setTelegram] = useState("");
  const [email, setEmail] = useState("");
  const [captchaToken, setCaptchaToken] = useState("");
  const [unavailableNumbers, setUnavailableNumbers] = useState<number[] | null>(null);

  const hasEventData = Boolean(eventQuery.data);

  useEffect(() => {
    // El <div ref={captchaRef}> solo existe en la rama que se renderiza una
    // vez que eventQuery.data está disponible — un efecto con deps [] se
    // dispara en el primer montaje, cuando esa rama (y el ref) todavía no
    // existen, así que el widget nunca se renderizaría en el caso real donde
    // el evento tarda cualquier cantidad de tiempo en cargar.
    if (!hasEventData) return;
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
  }, [hasEventData]);

  const createOrderMutation = useMutation({
    mutationFn: () =>
      apiFetch<CreatedOrder>(`/events/${eventId}/orders`, {
        method: "POST",
        body: JSON.stringify({
          numbers: selectedNumbers,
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

  function toggleNumber(number: number) {
    setSelectedNumbers((current) =>
      current.includes(number) ? current.filter((n) => n !== number) : [...current, number],
    );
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
  const exhausted = new Set(numbersQuery.data ?? []);
  const range = 10 ** activeEvent.digitCount;
  const total = selectedNumbers.length * activeEvent.numberPrice;

  return (
    <PublicShell>
      <h1 className="mb-2 text-xl font-bold text-text-primary">{activeEvent.name}</h1>
      <p className="mb-6 text-text-secondary">{activeEvent.prizeDescription}</p>

      <div className="mb-6 grid grid-cols-10 gap-1">
        {Array.from({ length: range }, (_, number) => {
          const label = String(number).padStart(activeEvent.digitCount, "0");
          const isExhausted = exhausted.has(number);
          const isSelected = selectedNumbers.includes(number);
          return (
            <button
              key={number}
              type="button"
              disabled={isExhausted}
              title={isExhausted ? copy.public.numberExhausted : undefined}
              onClick={() => toggleNumber(number)}
              className={`rounded p-1 text-xs ${
                isExhausted
                  ? "cursor-not-allowed bg-surface-secondary text-text-secondary line-through"
                  : isSelected
                    ? "bg-brand-gradient text-white"
                    : "bg-surface-secondary text-text-primary"
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      <p className="mb-4 text-text-primary">
        {copy.orders.selectedNumbersLabel}: {selectedNumbers.length} — {copy.orders.totalLabel}: {total.toFixed(2)}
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
          disabled={selectedNumbers.length === 0 || !captchaToken || createOrderMutation.isPending}
          className="w-full rounded bg-brand-gradient py-2 font-semibold text-white"
        >
          {createOrderMutation.isPending ? copy.orders.creatingOrder : copy.orders.createOrderButton}
        </button>
      </form>
    </PublicShell>
  );
}
