import { CalendarClock } from "lucide-react";
import { copy } from "../../shared/copy";
import { formatPostponementDate, Postponement } from "./postponements";

/** Aviso público "Sorteo pospuesto": fecha anterior, nueva y motivo del último aplazamiento. */
export function PostponedNotice({ postponements }: { postponements: Postponement[] | undefined }) {
  if (!postponements || postponements.length === 0) return null;
  const last = postponements[postponements.length - 1];
  return (
    <div role="status" className="mb-4 flex max-w-2xl items-start gap-3 rounded-2xl border border-warning/40 bg-warning/10 p-4 text-sm">
      <CalendarClock className="mt-0.5 h-5 w-5 shrink-0 text-warning" aria-hidden="true" />
      <div>
        <p className="font-semibold text-warning">{copy.postponement.noticeTitle}</p>
        <p className="mt-1 text-text-primary">
          {copy.postponement.noticeDates(formatPostponementDate(last.previousDate), formatPostponementDate(last.newDate))}
        </p>
        <p className="mt-1 text-text-secondary">{copy.postponement.reasonLabel}: {last.reason}</p>
        <p className="mt-1 text-xs text-text-secondary">{copy.postponement.timezoneNote}</p>
      </div>
    </div>
  );
}
