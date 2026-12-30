import { useMutation } from "@tanstack/react-query";
import { FormEvent, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ApiError, apiFetch } from "../../shared/api/http-client";
import { Button } from "../../shared/components/ui/button";
import { copy } from "../../shared/copy";
import { cn } from "../../shared/lib/utils";
import { loadTurnstileScript, removeTurnstile, renderTurnstile } from "../../shared/turnstile";
import { orderStatusClassName, orderStatusLabel } from "./order-status-badge";
import { PublicShell } from "./PublicShell";

interface LookupResult {
  accessToken: string;
  publicName: string;
  eventName: string;
  campaignName: string;
  status: string;
  numbers: number[];
  totalValue: number;
  currency: string;
  createdAt: string;
  outcome: "GANADOR" | "NO_GANADOR" | null;
}

const inputClass = "h-[50px] w-full rounded-xl border border-white/[0.12] bg-surface px-3.5 text-base text-text-primary";

export function ConsultOrdersScreen() {
  const captchaRef = useRef<HTMLDivElement>(null);
  const [whatsapp, setWhatsapp] = useState("");
  const [hashTail, setHashTail] = useState("");
  const [captchaToken, setCaptchaToken] = useState("");

  useEffect(() => {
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
  }, []);

  const lookup = useMutation({
    mutationFn: () =>
      apiFetch<LookupResult[]>("/public/orders/lookup", {
        method: "POST",
        body: JSON.stringify({ whatsapp, hashTail, captchaToken }),
      }),
  });

  const hashValid = /^[0-9a-fA-F]{6}$/.test(hashTail);
  const canSubmit = whatsapp.replace(/\D/g, "").length >= 7 && hashValid && captchaToken !== "" && !lookup.isPending;

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (canSubmit) lookup.mutate();
  }

  const errorMessage =
    lookup.error instanceof ApiError && lookup.error.status === 429
      ? copy.consult.tooMany
      : lookup.error
        ? copy.consult.genericError
        : null;

  return (
    <PublicShell>
      <main className="mx-auto max-w-lg">
        <h1 className="mb-2 text-2xl font-extrabold text-text-primary">{copy.consult.heading}</h1>
        <p className="mb-5 text-text-secondary">{copy.consult.intro}</p>

        <form onSubmit={onSubmit} className="rounded-2xl border border-white/[0.08] bg-surface-secondary p-5">
          <label htmlFor="consult-whatsapp" className="mb-1.5 block text-sm font-semibold">{copy.consult.whatsappLabel}</label>
          <input id="consult-whatsapp" type="tel" inputMode="tel" autoComplete="tel" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} className={inputClass} />

          <label htmlFor="consult-hash" className="mb-1.5 mt-4 block text-sm font-semibold">{copy.consult.hashTailLabel}</label>
          <div className="flex items-center gap-2">
            <span aria-hidden="true" className="font-mono text-slate-500">0x…</span>
            <input
              id="consult-hash"
              value={hashTail}
              maxLength={6}
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              onChange={(e) => setHashTail(e.target.value.trim())}
              className={cn(inputClass, "flex-1 font-mono text-lg font-semibold tracking-[0.2em]")}
            />
          </div>

          <div ref={captchaRef} className="mt-4" />
          <Button type="submit" disabled={!canSubmit} className="mt-4 h-[52px] w-full rounded-[14px] text-base">
            {lookup.isPending ? copy.consult.searching : copy.consult.submit}
          </Button>
          <p className="mt-3 text-xs leading-relaxed text-slate-400">{copy.consult.privacyNote}</p>
        </form>

        {errorMessage && <p role="alert" className="mt-4 rounded-xl bg-danger/15 p-3 text-sm text-danger">{errorMessage}</p>}

        {lookup.data && lookup.data.length === 0 && <p className="mt-6 text-text-secondary">{copy.consult.noResults}</p>}

        {lookup.data && lookup.data.length > 0 && (
          <section className="mt-6">
            <div className="mb-3 flex items-baseline justify-between">
              <h2 className="text-lg font-semibold">{copy.consult.resultsTitle(lookup.data.length)}</h2>
              <span className="text-xs text-slate-400">{copy.consult.newestFirst}</span>
            </div>
            <ul className="flex flex-col gap-3">
              {lookup.data.map((order) => (
                <li key={order.accessToken} className={cn("rounded-2xl border bg-surface-secondary p-4", order.outcome === "GANADOR" ? "border-brand-premium" : "border-white/[0.08]")}>
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="font-semibold">{order.eventName}</span>
                    {order.outcome === "GANADOR" ? (
                      <span className="rounded-full bg-brand-premium/15 px-2.5 py-1 text-[11px] font-semibold text-brand-premium">{copy.consult.winner}</span>
                    ) : (
                      <span className={cn("rounded-full px-2.5 py-1 text-[11px] font-semibold", orderStatusClassName(order.status))}>
                        {order.outcome === "NO_GANADOR" ? copy.consult.notWinner : orderStatusLabel(order.status)}
                      </span>
                    )}
                  </div>
                  <p className="mb-2 text-xs text-slate-400">{order.publicName} · {order.campaignName}</p>
                  <div className="mb-3 flex flex-wrap gap-1.5">
                    {order.numbers.map((n) => (
                      <span key={n} className="rounded-lg bg-surface px-2.5 py-1.5 font-mono text-[13px] font-semibold">{n}</span>
                    ))}
                  </div>
                  <Link to={`/ordenes/${order.accessToken}`} className="text-sm font-semibold text-brand-primary">{copy.consult.viewOrder}</Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
    </PublicShell>
  );
}
