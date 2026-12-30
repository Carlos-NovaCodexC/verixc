import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "../../shared/api/http-client";
import { getIntlLocale } from "../../shared/i18n";

export interface Postponement {
  previousDate: string;
  newDate: string;
  reason: string;
  postponedAt: string;
}

/** Aplazamientos públicos de un evento (vacío si nunca se pospuso o la consulta falla). */
export function usePublicPostponements(eventId: string | undefined) {
  return useQuery({
    queryKey: ["public", "events", eventId, "postponements"],
    queryFn: () => apiFetch<Postponement[]>(`/public/events/${eventId}/postponements`),
    enabled: Boolean(eventId),
    retry: false,
  });
}

export function formatPostponementDate(iso: string): string {
  return new Intl.DateTimeFormat(getIntlLocale(), {
    day: "2-digit", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Bogota",
  }).format(new Date(iso));
}
