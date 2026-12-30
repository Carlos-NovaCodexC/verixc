import { Share2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { copy } from "../../shared/copy";
import { getIntlLocale } from "../../shared/i18n";

interface Props {
  event: {
    name: string;
    prizeDescription: string;
    digitCount: number;
    numberPrice: number;
    maxBuyersPerNumber: number;
    eventDate: string;
    salesCutoffMinutes: number;
  };
  soldNumbers: number;
  rulesHref?: string;
}

export function formatCountdown(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  return { days: Math.floor(total / 86400), hours: Math.floor((total % 86400) / 3600), minutes: Math.floor((total % 3600) / 60), seconds: total % 60 };
}

const FREEZE_MINUTES = 10;
const pad2 = (n: number) => String(n).padStart(2, "0");
const timeFormatter = () => new Intl.DateTimeFormat(getIntlLocale(), { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Bogota" });
const dateFormatter = () => new Intl.DateTimeFormat(getIntlLocale(), { day: "2-digit", month: "short", year: "numeric", timeZone: "America/Bogota" });

export function EventSummary({ event, soldNumbers, rulesHref = "/reglas" }: Props) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const [shareCopied, setShareCopied] = useState(false);
  async function handleShare() {
    const url = window.location.href;
    try {
      if (typeof navigator.share === "function") {
        await navigator.share({ title: event.name, text: event.prizeDescription, url });
      } else {
        await navigator.clipboard.writeText(url);
        setShareCopied(true);
        setTimeout(() => setShareCopied(false), 2000);
      }
    } catch {
      // La persona canceló el menú de compartir.
    }
  }

  const drawAt = new Date(event.eventDate).getTime();
  const { days, hours, minutes, seconds } = formatCountdown(drawAt - now);
  const totalNumbers = 10 ** event.digitCount;
  const percent = Math.min(100, Math.round((soldNumbers / totalNumbers) * 100));
  const timeline = [
    { label: copy.public.timelineClose, at: drawAt - event.salesCutoffMinutes * 60_000 },
    { label: copy.public.timelineFreeze, at: drawAt - FREEZE_MINUTES * 60_000 },
    { label: copy.public.timelineDraw, at: drawAt },
  ];
  const units = [
    { value: String(days), label: copy.public.countdownDays, id: "days" },
    { value: pad2(hours), label: copy.public.countdownHours, id: "hours" },
    { value: pad2(minutes), label: copy.public.countdownMinutes, id: "minutes" },
    { value: pad2(seconds), label: copy.public.countdownSeconds, id: "seconds" },
  ];

  return (
    <>
      <section className="mb-4 max-w-2xl rounded-2xl border border-white/[0.08] bg-surface-secondary p-5">
        <div className="flex items-start justify-between gap-2">
          <h1 className="text-lg font-semibold text-text-primary">{event.name}</h1>
          <button type="button" onClick={handleShare} className="flex h-10 shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.12] px-3 text-sm text-text-primary">
            <Share2 className="h-4 w-4" aria-hidden="true" />
            {shareCopied ? copy.public.shareCopied : copy.public.shareButton}
          </button>
        </div>
        <p className="mb-1 text-xs text-slate-400">{copy.public.digitsLabel(event.digitCount)}</p>
        <p className="text-3xl font-extrabold text-brand-premium">{event.prizeDescription}</p>
        <p className="mb-4 mt-1 text-sm text-text-secondary">
          {copy.public.priceLine(event.numberPrice, event.maxBuyersPerNumber)}
        </p>
        <div className="mb-4 grid grid-cols-4 gap-2" role="timer" aria-label={copy.public.countdownLabel}>
          {units.map((u) => (
            <div key={u.id} className="rounded-xl bg-surface py-2.5 text-center">
              <div data-testid={`countdown-${u.id}`} className="font-mono text-xl font-bold text-text-primary">{u.value}</div>
              <div className="text-[11px] text-slate-400">{u.label}</div>
            </div>
          ))}
        </div>
        <div className="mb-1.5 flex justify-between text-xs text-text-secondary">
          <span>{copy.public.soldLine(soldNumbers, totalNumbers)}</span>
          <span>{percent}%</span>
        </div>
        <div role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label={copy.public.soldProgressLabel} className="h-2 overflow-hidden rounded-full bg-surface">
          <div className="h-full rounded-full bg-brand-gradient transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${percent}%` }} />
        </div>
      </section>

      <section className="mb-6 max-w-2xl rounded-2xl border border-white/[0.08] bg-surface-secondary p-5">
        <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-400">{dateFormatter().format(drawAt)} · {copy.public.timezoneNote}</p>
        <div className="mb-3 grid grid-cols-3 gap-2">
          {timeline.map((t) => (
            <div key={t.label} className="rounded-xl bg-surface p-3 text-center">
              <div className="font-mono text-lg font-bold text-text-primary">{timeFormatter().format(t.at)}</div>
              <div className="text-[11px] text-slate-400">{t.label}</div>
            </div>
          ))}
        </div>
        <Link to={rulesHref} className="text-sm text-text-secondary">
          {copy.public.drawRuleSummary(timeFormatter().format(drawAt))} <span className="font-semibold text-brand-primary">{copy.public.seeRules}</span>
        </Link>
      </section>
    </>
  );
}
