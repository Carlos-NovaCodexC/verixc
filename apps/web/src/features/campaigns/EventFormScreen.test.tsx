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
import { AuthContext } from "../auth/hooks/AuthContext";
import { EventFormScreen } from "./EventFormScreen";

function renderScreen(initialPath = "/campaigns/c1/events/new") {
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
      <MemoryRouter initialEntries={[initialPath]}>
        <AuthContext.Provider value={value}>
          <Routes>
            <Route path="/campaigns/:campaignId/events/new" element={<EventFormScreen />} />
            <Route path="/campaigns/:campaignId/events/:eventId/edit" element={<EventFormScreen />} />
            <Route path="/campaigns/:campaignId" element={<div>detalle de campaña</div>} />
          </Routes>
        </AuthContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("EventFormScreen", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("crea un evento con un preset de repetición de números y navega al detalle de la campaña", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "e1", campaignId: "c1" });
    renderScreen();
    const user = userEvent.setup();

    await user.type(screen.getByLabelText(/^nombre$/i), "Evento 1");
    await user.type(screen.getByLabelText(/premio/i), "100 USDT");
    await user.type(screen.getByLabelText(/^fecha$/i), "2026-12-01");
    await user.type(screen.getByLabelText(/^hora$/i), "20:00");
    await user.selectOptions(screen.getByLabelText(/cantidad de dígitos/i), "3");
    // El campo arranca en 1 (numberPrice inicial); sin limpiarlo, type("2") lo
    // concatena y produce 12 en vez de 2.
    const numberPriceInput = screen.getByLabelText(/precio por número/i);
    await user.clear(numberPriceInput);
    await user.type(numberPriceInput, "2");
    await user.selectOptions(screen.getByLabelText(/máximo de compradores/i), "5");
    // El margen de corte de ventas ya arranca en 120 (2 horas), visible por defecto.
    expect(screen.getByLabelText(/margen de corte de ventas/i)).toHaveValue(120);
    await user.click(screen.getByRole("button", { name: /guardar/i }));

    await waitFor(() => expect(screen.getByText("detalle de campaña")).toBeInTheDocument());
    expect(apiFetch).toHaveBeenCalledWith(
      "/campaigns/c1/events",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          name: "Evento 1",
          prizeDescription: "100 USDT",
          eventDate: new Date("2026-12-01T20:00").toISOString(),
          selectionMethod: "BLOCKCHAIN",
          digitCount: 3,
          numberPrice: 2,
          salesCutoffMinutes: 120,
          maxBuyersPerNumber: 5,
        }),
      }),
    );
  });

  it("permite elegir 'Personalizado' y capturar un valor propio de repetición de números", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "e1", campaignId: "c1" });
    renderScreen();
    const user = userEvent.setup();

    await user.type(screen.getByLabelText(/^nombre$/i), "Evento 1");
    await user.type(screen.getByLabelText(/premio/i), "100 USDT");
    await user.type(screen.getByLabelText(/^fecha$/i), "2026-12-01");
    await user.type(screen.getByLabelText(/^hora$/i), "20:00");
    const numberPriceInput = screen.getByLabelText(/precio por número/i);
    await user.clear(numberPriceInput);
    await user.type(numberPriceInput, "2");
    await user.selectOptions(screen.getByLabelText(/máximo de compradores/i), "custom");
    // La etiqueta del campo personalizado reutiliza copy.events.maxBuyersCustomOption
    // ("Personalizado") tal cual, sin el prefijo "valor" que tenía este selector.
    // El campo arranca en 1 (customMaxBuyers inicial); sin limpiarlo, type("25")
    // lo concatena y produce 125 en vez de 25.
    const customInput = screen.getByLabelText(/^personalizado$/i);
    await user.clear(customInput);
    await user.type(customInput, "25");
    await user.click(screen.getByRole("button", { name: /guardar/i }));

    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith(
        "/campaigns/c1/events",
        expect.objectContaining({ body: expect.stringContaining('"maxBuyersPerNumber":25') }),
      ),
    );
  });
});
