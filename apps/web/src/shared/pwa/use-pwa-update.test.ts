import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePwaUpdate } from "./use-pwa-update";

type Listener = () => void;
function fakeWorker() {
  const listeners: Record<string, Listener[]> = {};
  return { state: "installing", postMessage: vi.fn(), addEventListener: (e: string, l: Listener) => (listeners[e] ??= []).push(l), emit: (e: string) => listeners[e]?.forEach((l) => l()) };
}

describe("usePwaUpdate", () => {
  const reload = vi.fn();
  beforeEach(() => {
    Object.defineProperty(window, "location", { value: { ...window.location, reload }, configurable: true });
  });
  afterEach(() => vi.restoreAllMocks());

  it("avisa solo cuando hay un service worker nuevo esperando y ya había uno controlando la página", async () => {
    const installing = fakeWorker();
    const regListeners: Listener[] = [];
    const registration = { waiting: null as unknown, installing, update: vi.fn(), addEventListener: (_e: string, l: Listener) => regListeners.push(l) };
    const swListeners: Record<string, Listener[]> = {};
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: { controller: {}, register: vi.fn().mockResolvedValue(registration), addEventListener: (e: string, l: Listener) => (swListeners[e] ??= []).push(l) },
    });

    const { result } = renderHook(() => usePwaUpdate());
    await act(async () => { await Promise.resolve(); });
    expect(result.current.needRefresh).toBe(false);

    await act(async () => { regListeners.forEach((l) => l()); installing.state = "installed"; installing.emit("statechange"); });
    expect(result.current.needRefresh).toBe(true);

    registration.waiting = installing;
    act(() => result.current.update());
    expect(installing.postMessage).toHaveBeenCalledWith({ type: "SKIP_WAITING" });
    act(() => swListeners["controllerchange"]?.forEach((l) => l()));
    expect(reload).toHaveBeenCalled();
  });

  it("sin soporte de service workers no hace nada", () => {
    Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: undefined });
    const { result } = renderHook(() => usePwaUpdate());
    expect(result.current.needRefresh).toBe(false);
  });
});
