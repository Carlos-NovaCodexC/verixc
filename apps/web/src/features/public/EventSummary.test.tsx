import userEvent from "@testing-library/user-event";
import { copy } from "../../shared/copy";
import { act, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EventSummary, formatCountdown } from "./EventSummary";

describe("formatCountdown", () => {
  it("separa días, horas, minutos y segundos", () => {
    expect(formatCountdown(((2 * 24 + 14) * 3600 + 37 * 60 + 8) * 1000)).toEqual({ days: 2, hours: 14, minutes: 37, seconds: 8 });
  });
  it("no baja de cero", () => {
    expect(formatCountdown(-5000)).toEqual({ days: 0, hours: 0, minutes: 0, seconds: 0 });
  });
});

describe("EventSummary", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-22T05:22:52Z")); });
  afterEach(() => vi.useRealTimers());

  const event = { name: "Navidad", prizeDescription: "500 USDT", digitCount: 3, numberPrice: 2, maxBuyersPerNumber: 1, eventDate: "2026-12-25T01:00:00Z", salesCutoffMinutes: 60 };

  it("muestra premio, precio, cuenta regresiva, barra de vendidos y la línea de tiempo del sorteo", () => {
    render(<MemoryRouter><EventSummary event={event} soldNumbers={620} /></MemoryRouter>);
    expect(screen.getByText("500 USDT")).toBeInTheDocument();
    expect(screen.getByText(/2 USDT por número · hasta 1 comprador por número/)).toBeInTheDocument();
    expect(screen.getByText("2")).toBeInTheDocument(); // días
    expect(screen.getByText(/620 de 1\.000 vendidos/)).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "62");
    expect(screen.getByText("Cierre de compras")).toBeInTheDocument();
    expect(screen.getByText("Lista congelada")).toBeInTheDocument();
    expect(screen.getByText("Sorteo")).toBeInTheDocument();
  });

  it("la cuenta regresiva avanza cada segundo", () => {
    render(<MemoryRouter><EventSummary event={event} soldNumbers={0} /></MemoryRouter>);
    const before = screen.getByTestId("countdown-seconds").textContent;
    act(() => { vi.advanceTimersByTime(2000); });
    expect(screen.getByTestId("countdown-seconds").textContent).not.toBe(before);
  });

  it("el premio va en dorado (premio mayor)", () => {
    render(<MemoryRouter><EventSummary event={event} soldNumbers={0} /></MemoryRouter>);
    expect(screen.getByText("500 USDT").className).toMatch(/text-brand-premium/);
  });

  it("Compartir usa el menú del sistema si existe, y si no copia el enlace", async () => {
    vi.useRealTimers();
    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "share", { value: share, configurable: true });
    render(<MemoryRouter><EventSummary event={event} soldNumbers={0} /></MemoryRouter>);
    await userEvent.click(screen.getByRole("button", { name: copy.public.shareButton }));
    expect(share).toHaveBeenCalledWith(expect.objectContaining({ title: "Navidad", url: window.location.href }));

    Object.defineProperty(navigator, "share", { value: undefined, configurable: true });
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await userEvent.click(screen.getByRole("button", { name: copy.public.shareButton }));
    expect(writeText).toHaveBeenCalledWith(window.location.href);
    expect(await screen.findByText(copy.public.shareCopied)).toBeInTheDocument();
  });
});
