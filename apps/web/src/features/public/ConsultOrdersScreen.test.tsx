import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../shared/api/http-client", async () => {
  const actual = await vi.importActual<typeof import("../../shared/api/http-client")>("../../shared/api/http-client");
  return { ...actual, apiFetch: vi.fn() };
});
vi.mock("../../shared/turnstile", () => ({
  loadTurnstileScript: () => Promise.resolve(),
  renderTurnstile: (_c: HTMLElement, o: { callback: (t: string) => void }) => { o.callback("captcha-ok"); return "w1"; },
  removeTurnstile: vi.fn(),
}));
import { apiFetch, ApiError } from "../../shared/api/http-client";
import { ConsultOrdersScreen } from "./ConsultOrdersScreen";

const mockFetch = apiFetch as unknown as ReturnType<typeof vi.fn>;
function renderScreen() {
  return render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><ConsultOrdersScreen /></MemoryRouter></QueryClientProvider>);
}

describe("ConsultOrdersScreen", () => {
  it("envía WhatsApp + final del hash y muestra apodo, números y estado", async () => {
    mockFetch.mockResolvedValue([
      { accessToken: "t1", publicName: "ElCaribe", eventName: "Navidad", campaignName: "Fiestas", status: "APROBADA", numbers: [7, 42], totalValue: 4, currency: "USDT_BEP20", createdAt: "2026-12-30T10:00:00Z", outcome: null },
    ]);
    renderScreen();
    await userEvent.type(screen.getByLabelText("WhatsApp"), "+57 300 000 0000");
    await userEvent.type(screen.getByLabelText(/Últimos 6 caracteres/), "7BE410");
    await waitFor(() => expect(screen.getByRole("button", { name: "Consultar" })).toBeEnabled());
    await userEvent.click(screen.getByRole("button", { name: "Consultar" }));

    await waitFor(() => expect(screen.getByText("Navidad")).toBeInTheDocument());
    const [path, init] = mockFetch.mock.calls.at(-1)!;
    expect(path).toBe("/public/orders/lookup");
    expect(JSON.parse(init.body)).toEqual({ whatsapp: "+57 300 000 0000", hashTail: "7BE410", captchaToken: "captcha-ok" });
    expect(screen.getByText("ElCaribe", { exact: false })).toBeInTheDocument();
    expect(screen.getByText("42")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Ver orden/ })).toHaveAttribute("href", "/ordenes/t1");
  });

  it("muestra aviso cuando no hay coincidencias", async () => {
    mockFetch.mockResolvedValue([]);
    renderScreen();
    await userEvent.type(screen.getByLabelText("WhatsApp"), "+57 300 000 0000");
    await userEvent.type(screen.getByLabelText(/Últimos 6 caracteres/), "000000");
    await waitFor(() => expect(screen.getByRole("button", { name: "Consultar" })).toBeEnabled());
    await userEvent.click(screen.getByRole("button", { name: "Consultar" }));
    expect(await screen.findByText(/No encontramos órdenes/)).toBeInTheDocument();
  });

  it("avisa del límite de consultas (429)", async () => {
    mockFetch.mockRejectedValue(new ApiError(429, "Too Many Requests", undefined));
    renderScreen();
    await userEvent.type(screen.getByLabelText("WhatsApp"), "+57 300 000 0000");
    await userEvent.type(screen.getByLabelText(/Últimos 6 caracteres/), "000000");
    await waitFor(() => expect(screen.getByRole("button", { name: "Consultar" })).toBeEnabled());
    await userEvent.click(screen.getByRole("button", { name: "Consultar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/demasiadas consultas/i);
  });

  it("deshabilita Consultar con el hash incompleto", async () => {
    renderScreen();
    await userEvent.type(screen.getByLabelText("WhatsApp"), "+57 300 000 0000");
    await userEvent.type(screen.getByLabelText(/Últimos 6 caracteres/), "12");
    expect(screen.getByRole("button", { name: "Consultar" })).toBeDisabled();
  });
});
