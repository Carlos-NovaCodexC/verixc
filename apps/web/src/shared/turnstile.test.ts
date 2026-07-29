import { beforeEach, describe, expect, it } from "vitest";
import { loadTurnstileScript } from "./turnstile";

describe("loadTurnstileScript", () => {
  beforeEach(() => {
    document.head.innerHTML = "";
    delete (window as unknown as { turnstile?: unknown }).turnstile;
  });

  it("resuelve inmediatamente si window.turnstile ya existe", async () => {
    (window as unknown as { turnstile: unknown }).turnstile = {};
    await expect(loadTurnstileScript()).resolves.toBeUndefined();
    expect(document.querySelectorAll("script")).toHaveLength(0);
  });

  it("agrega el script de Turnstile al <head> y resuelve cuando carga", async () => {
    const promise = loadTurnstileScript();
    const script = document.querySelector("script")!;
    expect(script.src).toBe("https://challenges.cloudflare.com/turnstile/v0/api.js");
    script.dispatchEvent(new Event("load"));
    await expect(promise).resolves.toBeUndefined();
  });

  it("rechaza si el script falla al cargar", async () => {
    const promise = loadTurnstileScript();
    const script = document.querySelector("script")!;
    script.dispatchEvent(new Event("error"));
    await expect(promise).rejects.toThrow();
  });

  it("reutiliza el script ya presente en el DOM en vez de agregar uno nuevo", async () => {
    const first = loadTurnstileScript();
    const second = loadTurnstileScript();
    expect(document.querySelectorAll("script")).toHaveLength(1);
    document.querySelector("script")!.dispatchEvent(new Event("load"));
    await Promise.all([first, second]);
  });
});
