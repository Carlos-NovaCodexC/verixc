import { afterEach, describe, expect, it, vi } from "vitest";
import { copy } from "../copy";
import { detectLocale, getLocale, setLocale, subscribeLocale, SUPPORTED_LOCALES } from "./index";
import { en } from "./locales/en";
import { es } from "./locales/es";
import { pt } from "./locales/pt";

afterEach(() => { setLocale("es"); localStorage.clear(); });

describe("idioma activo", () => {
  it("por defecto es español y copy responde al idioma elegido al momento de leerlo", () => {
    expect(getLocale()).toBe("es");
    expect(copy.common.loading).toBe("Cargando…");
    setLocale("en");
    expect(copy.common.loading).toBe(en.common.loading);
    setLocale("pt");
    expect(copy.common.loading).toBe(pt.common.loading);
    expect(copy.common.loading).not.toBe(es.common.loading);
  });

  it("guarda la elección, actualiza <html lang> y avisa a los suscriptores", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeLocale(listener);
    setLocale("pt");
    expect(localStorage.getItem("verixc.locale")).toBe("pt");
    expect(document.documentElement.lang).toBe("pt");
    expect(listener).toHaveBeenCalledTimes(1);
    setLocale("pt"); // sin cambio: no avisa
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it("ignora idiomas no soportados", () => {
    setLocale("fr" as never);
    expect(getLocale()).toBe("es");
  });
});

describe("detectLocale", () => {
  it("prioriza lo guardado, luego el idioma del navegador, y cae en español", () => {
    localStorage.setItem("verixc.locale", "en");
    expect(detectLocale(["pt-BR"])).toBe("en");
    localStorage.clear();
    expect(detectLocale(["pt-BR", "es"])).toBe("pt");
    expect(detectLocale(["en-US"])).toBe("en");
    expect(detectLocale(["fr-FR"])).toBe("es");
    expect(detectLocale([])).toBe("es");
  });

  it("no revienta si localStorage no está disponible", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("bloqueado"); });
    expect(detectLocale(["en"])).toBe("en");
    vi.restoreAllMocks();
  });
});

type Shape = string | Shape[] | { [k: string]: Shape } | ((...args: never[]) => unknown);
function compare(a: Shape, b: Shape, path: string, problems: string[]) {
  if (typeof a === "function") {
    if (typeof b !== "function") problems.push(`${path}: debe ser función`);
    else if (a.length !== b.length) problems.push(`${path}: distinta cantidad de parámetros`);
    return;
  }
  if (typeof a === "string") {
    if (typeof b !== "string") problems.push(`${path}: debe ser texto`);
    else if (b.trim() === "") problems.push(`${path}: vacío`);
    return;
  }
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) problems.push(`${path}: distinta cantidad de elementos`);
    else a.forEach((item, i) => compare(item, b[i], `${path}[${i}]`, problems));
    return;
  }
  if (typeof b !== "object" || b === null || Array.isArray(b)) { problems.push(`${path}: debe ser objeto`); return; }
  const keysA = Object.keys(a).sort();
  const keysB = Object.keys(b).sort();
  if (keysA.join("|") !== keysB.join("|")) {
    problems.push(`${path}: claves distintas (faltan: ${keysA.filter((k) => !keysB.includes(k)).join(",")}; sobran: ${keysB.filter((k) => !keysA.includes(k)).join(",")})`);
  }
  for (const key of keysA) if (key in b) compare((a as Record<string, Shape>)[key], (b as Record<string, Shape>)[key], `${path}.${key}`, problems);
}

describe("paridad de traducciones", () => {
  it.each([["en", en], ["pt", pt]] as const)("%s tiene exactamente la misma estructura que es", (_name, dict) => {
    const problems: string[] = [];
    compare(es as unknown as Shape, dict as unknown as Shape, "copy", problems);
    expect(problems).toEqual([]);
  });

  it("los textos con valores (funciones) los incluyen en cada idioma", () => {
    for (const dict of [es, en, pt]) {
      expect(dict.orders.expiresInLabel(5, 7)).toContain("5");
      expect(dict.orders.expiresInLabel(5, 7)).toContain("07");
    }
  });

  it("hay tres idiomas soportados", () => {
    expect([...SUPPORTED_LOCALES]).toEqual(["es", "en", "pt"]);
  });
});
