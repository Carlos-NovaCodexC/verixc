import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../shared/api/http-client", async () => {
  const actual = await vi.importActual<typeof import("../../shared/api/http-client")>("../../shared/api/http-client");
  return { ...actual, apiFetch: vi.fn() };
});

import { apiFetch } from "../../shared/api/http-client";
import { AuthContext } from "../auth/hooks/AuthContext";
import { OrdersListScreen } from "./OrdersListScreen";

function renderScreen() {
  const queryClient = new QueryClient();
  const value = {
    status: "AUTHENTICATED" as const,
    pendingAuthToken: null,
    role: "OPERATOR" as const,
    setPendingAuth: vi.fn(),
    setAuthenticated: vi.fn(),
    clearSession: vi.fn(),
  };
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/campaigns/c1/events/e1/orders"]}>
        <AuthContext.Provider value={value}>
          <Routes>
            <Route path="/campaigns/:campaignId/events/:eventId/orders" element={<OrdersListScreen />} />
          </Routes>
        </AuthContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("OrdersListScreen", () => {
  it("lista las órdenes del evento con su estado", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: "order-1", publicName: "Ana", whatsapp: "+50688887777", quantity: 2, status: "RESERVADA", expiresAt: new Date().toISOString() },
    ]);
    renderScreen();

    await waitFor(() => expect(screen.getByText("Ana")).toBeInTheDocument());
    expect(apiFetch).toHaveBeenCalledWith("/events/e1/orders");
  });

  it("muestra el botón Cancelar solo en órdenes RESERVADA", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: "order-1", publicName: "Reservada", whatsapp: "+1", quantity: 1, status: "RESERVADA", expiresAt: new Date().toISOString() },
      { id: "order-2", publicName: "Expirada", whatsapp: "+2", quantity: 1, status: "EXPIRADA", expiresAt: new Date().toISOString() },
    ]);
    renderScreen();

    // Espera por "+1" (whatsapp), no por "Reservada": el nombre público de la
    // orden de prueba coincide textualmente con el nombre del estado
    // RESERVADA, y ambos son ahora elementos aislados (celda + Badge) tras
    // el rediseño — "+1" identifica la fila sin ambigüedad.
    await waitFor(() => expect(screen.getByText("+1")).toBeInTheDocument());
    expect(screen.getAllByRole("button", { name: /cancelar/i })).toHaveLength(1);
  });

  it("cancela una orden RESERVADA tras confirmar", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    (apiFetch as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce([{ id: "order-1", publicName: "Ana", whatsapp: "+1", quantity: 1, status: "RESERVADA", expiresAt: new Date().toISOString() }])
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce([]);
    renderScreen();
    const user = userEvent.setup();

    await waitFor(() => expect(screen.getByText("Ana")).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: /cancelar/i }));

    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/orders/order-1/cancel", { method: "PATCH" }));
  });
});
