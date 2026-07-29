import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../shared/api/http-client", async () => {
  const actual = await vi.importActual<typeof import("../../shared/api/http-client")>("../../shared/api/http-client");
  return { ...actual, apiFetch: vi.fn() };
});

import { apiFetch } from "../../shared/api/http-client";
import { OrderConfirmationScreen } from "./OrderConfirmationScreen";

function renderScreen() {
  // retry: false — sin esto, un mock que rechaza (ver el test de 404 abajo)
  // reintenta 3 veces por defecto antes de que isError se vuelva true,
  // haciendo el test lento e innecesariamente dependiente del backoff interno
  // de TanStack Query.
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/ordenes/token-123"]}>
        <Routes>
          <Route path="/ordenes/:accessToken" element={<OrderConfirmationScreen />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("OrderConfirmationScreen", () => {
  it("muestra el estado, la cantidad, el total, y los números de la orden", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: "order-1", publicName: "Ana", quantity: 2, totalValue: 4, currency: "USDT_BEP20",
      status: "RESERVADA", expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
      numbers: [{ number: 5 }, { number: 12 }],
    });
    renderScreen();

    await waitFor(() => expect(screen.getByText(/Reservada/)).toBeInTheDocument());
    expect(screen.getByText(/5, 12/)).toBeInTheDocument();
    expect(apiFetch).toHaveBeenCalledWith("/orders/token-123");
  });

  it("muestra la cuenta regresiva cuando la orden está RESERVADA", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: "order-1", publicName: "Ana", quantity: 1, totalValue: 2, currency: "USDT_BEP20",
      status: "RESERVADA", expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
      numbers: [{ number: 5 }],
    });
    renderScreen();

    await waitFor(() => expect(screen.getByText(/Vence en/)).toBeInTheDocument());
  });

  it("no muestra cuenta regresiva cuando la orden ya no está RESERVADA", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: "order-1", publicName: "Ana", quantity: 1, totalValue: 2, currency: "USDT_BEP20",
      status: "EXPIRADA", expiresAt: new Date(Date.now() - 60_000).toISOString(),
      numbers: [{ number: 5 }],
    });
    renderScreen();

    await waitFor(() => expect(screen.getByText(/Expirada/)).toBeInTheDocument());
    expect(screen.queryByText(/Vence en/)).not.toBeInTheDocument();
  });

  it("muestra un mensaje cuando el accessToken no existe (404)", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("404"));
    renderScreen();

    await waitFor(() => expect(screen.getByText("No se encontró la orden.")).toBeInTheDocument());
  });
});
