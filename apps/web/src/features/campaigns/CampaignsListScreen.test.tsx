import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../shared/api/http-client", async () => {
  const actual = await vi.importActual<typeof import("../../shared/api/http-client")>("../../shared/api/http-client");
  return { ...actual, apiFetch: vi.fn() };
});

import { apiFetch } from "../../shared/api/http-client";
import { AuthContext } from "../auth/hooks/AuthContext";
import { CampaignsListScreen } from "./CampaignsListScreen";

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
      <MemoryRouter>
        <AuthContext.Provider value={value}>
          <CampaignsListScreen />
        </AuthContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("CampaignsListScreen", () => {
  it("lista las campañas con su estado y cantidad de eventos", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: "c1", name: "Festival Cripto", status: "BORRADOR", currency: "USDT_BEP20", eventCount: 2 },
    ]);
    renderScreen();

    await waitFor(() => expect(screen.getByText("Festival Cripto")).toBeInTheDocument());
    expect(screen.getByText(/2 eventos/)).toBeInTheDocument();
  });

  it("muestra el botón Eliminar solo en campañas BORRADOR, y lo omite en otras", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: "c1", name: "Borrador", status: "BORRADOR", currency: "USDT_BEP20", eventCount: 0 },
      { id: "c2", name: "Activa", status: "ACTIVA", currency: "USDT_BEP20", eventCount: 0 },
    ]);
    renderScreen();

    await waitFor(() => expect(screen.getByText("Borrador")).toBeInTheDocument());
    const deleteButtons = screen.getAllByRole("button", { name: /eliminar/i });
    expect(deleteButtons).toHaveLength(1);
  });

  it("elimina una campaña BORRADOR tras confirmar", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    (apiFetch as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce([{ id: "c1", name: "Borrador", status: "BORRADOR", currency: "USDT_BEP20", eventCount: 0 }])
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce([]);
    renderScreen();
    const user = userEvent.setup();

    await waitFor(() => expect(screen.getByText("Borrador")).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: /eliminar/i }));

    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith("/campaigns/c1", { method: "DELETE" }),
    );
  });
});
