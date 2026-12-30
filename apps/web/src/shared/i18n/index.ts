import { en } from "./locales/en";
import { es } from "./locales/es";
import type { Copy } from "./locales/es";
import { pt } from "./locales/pt";

export const SUPPORTED_LOCALES = ["es", "en", "pt"] as const;
export type Locale = (typeof SUPPORTED_LOCALES)[number];

const STORAGE_KEY = "verixc.locale";
const DICTIONARIES: Record<Locale, Copy> = { es, en, pt };
/** Formato de números y fechas por idioma. */
const INTL_LOCALE: Record<Locale, string> = { es: "es-CO", en: "en-US", pt: "pt-BR" };

let current: Locale = "es";
const listeners = new Set<() => void>();

const isLocale = (value: unknown): value is Locale => (SUPPORTED_LOCALES as readonly string[]).includes(value as string);

export function getLocale(): Locale {
  return current;
}

export function getIntlLocale(): string {
  return INTL_LOCALE[current];
}

export function setLocale(locale: Locale): void {
  if (!isLocale(locale) || locale === current) return;
  current = locale;
  try {
    localStorage.setItem(STORAGE_KEY, locale);
  } catch {
    // sin almacenamiento: el idioma vale solo para esta sesión
  }
  if (typeof document !== "undefined") document.documentElement.lang = locale;
  listeners.forEach((listener) => listener());
}

export function subscribeLocale(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Idioma inicial: el que la persona eligió y quedó guardado; si no, SIEMPRE
 * español. A propósito no se usa el idioma del navegador (decisión de Carlos).
 * El parámetro se conserva por compatibilidad y se ignora.
 */
export function detectLocale(_browserLanguages?: readonly string[]): Locale {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (isLocale(stored)) return stored;
  } catch {
    // ignorar
  }
  return "es";
}

/** Textos del idioma activo: se leen en el momento del uso, así que siguen al idioma elegido. */
export const copy: Copy = new Proxy({} as Copy, {
  get: (_target, property: string) => DICTIONARIES[current][property as keyof Copy],
  ownKeys: () => Reflect.ownKeys(DICTIONARIES[current]),
  getOwnPropertyDescriptor: (_target, property) => ({ enumerable: true, configurable: true, value: DICTIONARIES[current][property as keyof Copy] }),
  has: (_target, property) => property in DICTIONARIES[current],
});
