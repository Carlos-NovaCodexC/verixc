import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../shared/api/http-client", async () => {
  const actual = await vi.importActual<typeof import("../../shared/api/http-client")>("../../shared/api/http-client");
  return { ...actual, apiFetch: vi.fn() };
});

import { apiFetch } from "../../shared/api/http-client";
import { copy } from "../../shared/copy";
import { AuthContext } from "../auth/hooks/AuthContext";
import { CampaignDetailScreen } from "./CampaignDetailScreen";

const campaign = {
  id: "c1", name: "Festival Cripto", description: "desc", imageUrl: null,
  status: "BORRADOR", currency: "USDT_BEP20", rules: "reglas",
};

function renderScreen() {
  const queryClient = new QueryClient();
  const value = {
    status: "AUTHENTICATED" as const,
    pendingAuthToken: null,
    role: "SUPER_ADMIN" as const,
    setPendingAuth: vi.fn(),
    setAuthenticated: vi.fn(),
    clearSession: vi.fn(),
  };
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/campaigns/c1"]}>
        <AuthContext.Provider value={value}>
          <Routes>
            <Route path="/campaigns/:id" element={<CampaignDetailScreen />} />
          </Routes>
        </AuthContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("CampaignDetailScreen", () => {
  // apiFetch está mockeado a nivel de módulo (persiste entre tests de este
  // archivo); sin limpiar su historial, las colas de mockResolvedValueOnce
  // de un test se agotan a mitad del siguiente y generan refetches contra un
  // mock vacío ("Query data cannot be undefined").
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("muestra los datos de la campaña y sus eventos", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce(campaign)
      .mockResolvedValueOnce([{ id: "e1", name: "Evento 1", status: "BORRADOR", eventDate: "2026-12-01T20:00:00.000Z" }]);
    renderScreen();

    await waitFor(() => expect(screen.getByText("Festival Cripto")).toBeInTheDocument());
    expect(screen.getByText("Evento 1")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: copy.orders.viewOrdersLink })).toBeInTheDocument();
  });

  it("activa la campaña al hacer clic en Activar", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce(campaign)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce({ ...campaign, status: "ACTIVA" });
    renderScreen();
    const user = userEvent.setup();

    await waitFor(() => expect(screen.getByText("Festival Cripto")).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: /^activar$/i }));

    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith("/campaigns/c1/status", {
        method: "PATCH",
        body: JSON.stringify({ status: "ACTIVA" }),
      }),
    );
  });

  it("muestra el botón Eliminar solo en eventos BORRADOR", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce(campaign)
      .mockResolvedValueOnce([
        { id: "e1", name: "Evento borrador", status: "BORRADOR", eventDate: "2026-12-01T20:00:00.000Z" },
        { id: "e2", name: "Evento activo", status: "ACTIVA", eventDate: "2026-12-01T20:00:00.000Z" },
      ]);
    renderScreen();

    await waitFor(() => expect(screen.getByText("Evento borrador")).toBeInTheDocument());
    expect(screen.getAllByRole("button", { name: /eliminar/i })).toHaveLength(1);
  });
});
