import { FormEvent, useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate, useParams } from "react-router-dom";
import { apiFetch } from "../../shared/api/http-client";
import { copy } from "../../shared/copy";
import { AppShell } from "../../shared/components/AppShell";

type SelectionMethod = "BLOCKCHAIN" | "LOTTERY";
const MAX_BUYERS_PRESETS = ["1", "2", "3", "5", "10"] as const;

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
}

export function EventFormScreen() {
  const { campaignId, eventId } = useParams<{ campaignId: string; eventId?: string }>();
  const navigate = useNavigate();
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

  useEffect(() => {
    if (eventQuery.data) {
      const event = eventQuery.data;
      setName(event.name);
      setPrizeDescription(event.prizeDescription);
      setEventDate(event.eventDate.slice(0, 10));
      setEventTime(event.eventDate.slice(11, 16));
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
    </AppShell>
  );
}
