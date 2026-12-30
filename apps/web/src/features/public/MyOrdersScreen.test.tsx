import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../shared/api/http-client", async () => {
  const actual = await vi.importActual<typeof import("../../shared/api/http-client")>("../../shared/api/http-client");
  return { ...actual, apiFetch: vi.fn() };
});
import { apiFetch } from "../../shared/api/http-client";
import { saveMyOrder } from "./my-orders-storage";
import { MyOrdersScreen } from "./MyOrdersScreen";

const mockFetch = apiFetch as unknown as ReturnType<typeof vi.fn>;
function renderScreen() {
  return render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><MyOrdersScreen /></MemoryRouter></QueryClientProvider>);
}

describe("MyOrdersScreen", () => {
  beforeEach(() => { localStorage.clear(); mockFetch.mockReset(); });

  it("sin órdenes guardadas invita a consultar por WhatsApp", () => {
    renderScreen();
    expect(screen.getByText(/Aún no hay órdenes en este dispositivo/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Consultar por WhatsApp/ })).toHaveAttribute("href", "/consultar");
  });

  it("lista las órdenes guardadas con su estado actual y enlace", async () => {
    saveMyOrder({ accessToken: "tok1", eventName: "Navidad" });
    mockFetch.mockResolvedValue({ id: "o1", publicName: "X", quantity: 2, totalValue: 4, payableAmount: 4.0012, currency: "USDT_BEP20", status: "APROBADA", expiresAt: "2026-12-30T10:00:00Z", numbers: [{ number: 5 }, { number: 9 }] });
    renderScreen();
    expect(await screen.findByText("Navidad")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText("Aprobada")).toBeInTheDocument());
    expect(screen.getByText("9")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Ver orden/ })).toHaveAttribute("href", "/ordenes/tok1");
  });
});
