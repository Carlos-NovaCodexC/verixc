import { useSyncExternalStore } from "react";
import { getLocale, Locale, setLocale, subscribeLocale, SUPPORTED_LOCALES } from "./index";

const NAMES: Record<Locale, string> = { es: "Español", en: "English", pt: "Português" };

export function LanguageSelector({ className }: { className?: string }) {
  const locale = useSyncExternalStore(subscribeLocale, getLocale, getLocale);
  return (
    <select
      aria-label="Idioma / Language / Idioma"
      value={locale}
      onChange={(event) => setLocale(event.target.value as Locale)}
      className={className ?? "h-9 rounded-lg border border-white/[0.12] bg-surface px-2 text-sm text-text-primary"}
    >
      {SUPPORTED_LOCALES.map((code) => (
        <option key={code} value={code}>{NAMES[code]}</option>
      ))}
    </select>
  );
}
