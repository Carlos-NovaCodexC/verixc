import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../shared/api/http-client", async () => {
  const actual = await vi.importActual<typeof import("../../shared/api/http-client")>("../../shared/api/http-client");
  return { ...actual, apiFetch: vi.fn() };
});

import { apiFetch, ApiError } from "../../shared/api/http-client";
import { copy } from "../../shared/copy";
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
          lotteryName: null,
        }),
      }),
    );
  });

  it("el campo de nombre de lotería solo aparece con selectionMethod LOTTERY, y viaja en el body al guardar", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "e1", campaignId: "c1" });
    renderScreen();
    const user = userEvent.setup();

    expect(screen.queryByLabelText(/nombre de la lotería/i)).not.toBeInTheDocument();

    await user.type(screen.getByLabelText(/^nombre$/i), "Evento 1");
    await user.type(screen.getByLabelText(/premio/i), "100 USDT");
    await user.type(screen.getByLabelText(/^fecha$/i), "2026-12-01");
    await user.type(screen.getByLabelText(/^hora$/i), "20:00");
    await user.selectOptions(screen.getByLabelText(/método de selección/i), "LOTTERY");
    const numberPriceInput = screen.getByLabelText(/precio por número/i);
    await user.clear(numberPriceInput);
    await user.type(numberPriceInput, "2");

    await user.type(screen.getByLabelText(/nombre de la lotería/i), "Lotería Nacional");
    await user.click(screen.getByRole("button", { name: /^guardar$/i }));

    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith(
        "/campaigns/c1/events",
        expect.objectContaining({ body: expect.stringContaining('"lotteryName":"Lotería Nacional"') }),
      ),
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

  it("el campo de wallet aparece deshabilitado en modo creación, con la nota explicativa", async () => {
    renderScreen();
    await waitFor(() => expect(screen.getByLabelText(/wallet receptora/i)).toBeDisabled());
    expect(screen.getByText(/guarda el evento primero/i)).toBeInTheDocument();
  });

  it("en modo edición, permite guardar la wallet vía el flujo de step-up", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string, options?: RequestInit) => {
      if (path === "/campaigns/c1/events/e1" && !options) {
        return Promise.resolve({
          id: "e1", campaignId: "c1", name: "Evento 1", prizeDescription: "100 USDT",
          eventDate: "2026-12-01T20:00:00.000Z", selectionMethod: "BLOCKCHAIN", digitCount: 3,
          numberPrice: 2, salesCutoffMinutes: 120, maxBuyersPerNumber: 5, receivingWalletAddress: null,
        });
      }
      if (path === "/auth/step-up/verify") {
        return Promise.resolve({ stepUpToken: "step-up-token-123" });
      }
      if (path === "/campaigns/c1/events/e1/receiving-wallet") {
        return Promise.resolve({ receivingWalletAddress: "0x55d398326f99059fF775485246999027B3197955" });
      }
      throw new Error(`ruta no mockeada: ${path}`);
    });
    renderScreen("/campaigns/c1/events/e1/edit");
    const user = userEvent.setup();

    await waitFor(() => expect(screen.getByLabelText(/wallet receptora/i)).toBeEnabled());
    await user.type(screen.getByLabelText(/wallet receptora/i), "0x55d398326f99059fF775485246999027B3197955");
    await user.click(screen.getByRole("button", { name: /guardar wallet/i }));

    await waitFor(() => expect(screen.getByLabelText(/código de autenticación/i)).toBeInTheDocument());
    await user.type(screen.getByLabelText(/código de autenticación/i), "123456");
    await user.click(screen.getByRole("button", { name: /confirmar/i }));

    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith(
        "/campaigns/c1/events/e1/receiving-wallet",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ stepUpToken: "step-up-token-123", receivingWalletAddress: "0x55d398326f99059fF775485246999027B3197955" }),
        }),
      ),
    );
    await waitFor(() => expect(screen.queryByLabelText(/código de autenticación/i)).not.toBeInTheDocument());
  });

  it("muestra 'Código inválido' cuando el step-up responde 401 (código TOTP incorrecto)", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string, options?: RequestInit) => {
      if (path === "/campaigns/c1/events/e1" && !options) {
        return Promise.resolve({
          id: "e1", campaignId: "c1", name: "Evento 1", prizeDescription: "100 USDT",
          eventDate: "2026-12-01T20:00:00.000Z", selectionMethod: "BLOCKCHAIN", digitCount: 3,
          numberPrice: 2, salesCutoffMinutes: 120, maxBuyersPerNumber: 5, receivingWalletAddress: null,
        });
      }
      if (path === "/auth/step-up/verify") return Promise.reject(new ApiError(401, "código TOTP inválido"));
      throw new Error(`ruta no mockeada: ${path}`);
    });
    renderScreen("/campaigns/c1/events/e1/edit");
    const user = userEvent.setup();

    await waitFor(() => expect(screen.getByLabelText(/wallet receptora/i)).toBeEnabled());
    await user.type(screen.getByLabelText(/wallet receptora/i), "0x55d398326f99059fF775485246999027B3197955");
    await user.click(screen.getByRole("button", { name: /guardar wallet/i }));
    await waitFor(() => expect(screen.getByLabelText(/código de autenticación/i)).toBeInTheDocument());
    await user.type(screen.getByLabelText(/código de autenticación/i), "000000");
    await user.click(screen.getByRole("button", { name: /confirmar/i }));

    await waitFor(() => expect(screen.getByText(copy.events.stepUpInvalidCode)).toBeInTheDocument());
  });

  it("muestra un mensaje de rate limit cuando el step-up responde 429", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string, options?: RequestInit) => {
      if (path === "/campaigns/c1/events/e1" && !options) {
        return Promise.resolve({
          id: "e1", campaignId: "c1", name: "Evento 1", prizeDescription: "100 USDT",
          eventDate: "2026-12-01T20:00:00.000Z", selectionMethod: "BLOCKCHAIN", digitCount: 3,
          numberPrice: 2, salesCutoffMinutes: 120, maxBuyersPerNumber: 5, receivingWalletAddress: null,
        });
      }
      if (path === "/auth/step-up/verify") return Promise.reject(new ApiError(429, "ThrottlerException: Too Many Requests"));
      throw new Error(`ruta no mockeada: ${path}`);
    });
    renderScreen("/campaigns/c1/events/e1/edit");
    const user = userEvent.setup();

    await waitFor(() => expect(screen.getByLabelText(/wallet receptora/i)).toBeEnabled());
    await user.type(screen.getByLabelText(/wallet receptora/i), "0x55d398326f99059fF775485246999027B3197955");
    await user.click(screen.getByRole("button", { name: /guardar wallet/i }));
    await waitFor(() => expect(screen.getByLabelText(/código de autenticación/i)).toBeInTheDocument());
    await user.type(screen.getByLabelText(/código de autenticación/i), "123456");
    await user.click(screen.getByRole("button", { name: /confirmar/i }));

    await waitFor(() => expect(screen.getByText(copy.events.stepUpRateLimited)).toBeInTheDocument());
    expect(screen.queryByText(copy.events.stepUpInvalidCode)).not.toBeInTheDocument();
  });

  it("muestra un mensaje genérico cuando el step-up falla por un error de servidor/red (no 401 ni 429)", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string, options?: RequestInit) => {
      if (path === "/campaigns/c1/events/e1" && !options) {
        return Promise.resolve({
          id: "e1", campaignId: "c1", name: "Evento 1", prizeDescription: "100 USDT",
          eventDate: "2026-12-01T20:00:00.000Z", selectionMethod: "BLOCKCHAIN", digitCount: 3,
          numberPrice: 2, salesCutoffMinutes: 120, maxBuyersPerNumber: 5, receivingWalletAddress: null,
        });
      }
      if (path === "/auth/step-up/verify") return Promise.reject(new ApiError(500, "internal error"));
      throw new Error(`ruta no mockeada: ${path}`);
    });
    renderScreen("/campaigns/c1/events/e1/edit");
    const user = userEvent.setup();

    await waitFor(() => expect(screen.getByLabelText(/wallet receptora/i)).toBeEnabled());
    await user.type(screen.getByLabelText(/wallet receptora/i), "0x55d398326f99059fF775485246999027B3197955");
    await user.click(screen.getByRole("button", { name: /guardar wallet/i }));
    await waitFor(() => expect(screen.getByLabelText(/código de autenticación/i)).toBeInTheDocument());
    await user.type(screen.getByLabelText(/código de autenticación/i), "123456");
    await user.click(screen.getByRole("button", { name: /confirmar/i }));

    await waitFor(() => expect(screen.getByText(copy.events.stepUpGenericError)).toBeInTheDocument());
  });

  it("cancelar el modal de step-up a mitad de camino no llama a ningún endpoint de wallet ni de step-up", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string, options?: RequestInit) => {
      if (path === "/campaigns/c1/events/e1" && !options) {
        return Promise.resolve({
          id: "e1", campaignId: "c1", name: "Evento 1", prizeDescription: "100 USDT",
          eventDate: "2026-12-01T20:00:00.000Z", selectionMethod: "BLOCKCHAIN", digitCount: 3,
          numberPrice: 2, salesCutoffMinutes: 120, maxBuyersPerNumber: 5, receivingWalletAddress: null,
        });
      }
      throw new Error(`ruta no mockeada: ${path} (el flujo canceló antes de llegar aquí)`);
    });
    renderScreen("/campaigns/c1/events/e1/edit");
    const user = userEvent.setup();

    await waitFor(() => expect(screen.getByLabelText(/wallet receptora/i)).toBeEnabled());
    await user.type(screen.getByLabelText(/wallet receptora/i), "0x55d398326f99059fF775485246999027B3197955");
    await user.click(screen.getByRole("button", { name: /guardar wallet/i }));

    await waitFor(() => expect(screen.getByLabelText(/código de autenticación/i)).toBeInTheDocument());
    // Escribe un código pero cancela antes de confirmar — ni /auth/step-up/verify
    // ni /receiving-wallet deben haberse llamado nunca.
    await user.type(screen.getByLabelText(/código de autenticación/i), "999999");
    await user.click(screen.getByRole("button", { name: /^cancelar$/i }));

    expect(screen.queryByLabelText(/código de autenticación/i)).not.toBeInTheDocument();
    expect(apiFetch).not.toHaveBeenCalledWith("/auth/step-up/verify", expect.anything());
    expect(apiFetch).not.toHaveBeenCalledWith("/campaigns/c1/events/e1/receiving-wallet", expect.anything());

    // El input de wallet conserva lo que el usuario ya había escrito (no se limpia al cancelar).
    expect(screen.getByLabelText(/wallet receptora/i)).toHaveValue("0x55d398326f99059fF775485246999027B3197955");

    // Reabrir el modal después de cancelar debe pedir el código de nuevo, vacío
    // (no debe quedar el "999999" cancelado en el estado).
    await user.click(screen.getByRole("button", { name: /guardar wallet/i }));
    await waitFor(() => expect(screen.getByLabelText(/código de autenticación/i)).toHaveValue(""));
  });

  it("el campo de wallet se habilita al entrar a editar un evento recién creado", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string, options?: RequestInit) => {
      if (path === "/campaigns/c1/events" && options?.method === "POST") {
        return Promise.resolve({ id: "e1", campaignId: "c1" });
      }
      if (path === "/campaigns/c1/events/e1" && !options) {
        return Promise.resolve({
          id: "e1", campaignId: "c1", name: "Evento 1", prizeDescription: "100 USDT",
          eventDate: "2026-12-01T20:00:00.000Z", selectionMethod: "BLOCKCHAIN", digitCount: 3,
          numberPrice: 2, salesCutoffMinutes: 120, maxBuyersPerNumber: 5, receivingWalletAddress: null,
        });
      }
      throw new Error(`ruta no mockeada: ${path}`);
    });

    // 1. Crear el evento — el formulario de creación navega de inmediato
    //    (comportamiento ya probado de Módulo 2, sin cambios).
    renderScreen();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/^nombre$/i), "Evento 1");
    await user.type(screen.getByLabelText(/premio/i), "100 USDT");
    await user.type(screen.getByLabelText(/^fecha$/i), "2026-12-01");
    await user.type(screen.getByLabelText(/^hora$/i), "20:00");
    const numberPriceInput = screen.getByLabelText(/precio por número/i);
    await user.clear(numberPriceInput);
    await user.type(numberPriceInput, "2");
    expect(screen.getByLabelText(/wallet receptora/i)).toBeDisabled();
    await user.click(screen.getByRole("button", { name: /^guardar$/i }));
    await waitFor(() => expect(screen.getByText("detalle de campaña")).toBeInTheDocument());

    // 2. El flujo real del admin es entrar a editar ESE evento recién creado
    //    desde el detalle de campaña — se simula montando una instancia nueva
    //    de la pantalla en la ruta de edición, tal como haría el router real
    //    al navegar a "Editar" desde la lista de eventos.
    renderScreen("/campaigns/c1/events/e1/edit");
    await waitFor(() => expect(screen.getByLabelText(/wallet receptora/i)).toBeEnabled());
  });

  it("preserva eventDate al editar y guardar sin tocar fecha/hora (round-trip UTC -> campos -> UTC)", async () => {
    const originalEventDate = "2026-07-31T08:00:00.000Z";
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string, options?: RequestInit) => {
      if (path === "/campaigns/c1/events/e1" && !options) {
        return Promise.resolve({
          id: "e1", campaignId: "c1", name: "Evento 1", prizeDescription: "100 USDT",
          eventDate: originalEventDate, selectionMethod: "BLOCKCHAIN", digitCount: 3,
          numberPrice: 2, salesCutoffMinutes: 120, maxBuyersPerNumber: 5, receivingWalletAddress: null,
        });
      }
      if (path === "/campaigns/c1/events/e1" && options?.method === "PATCH") {
        return Promise.resolve({ id: "e1", campaignId: "c1" });
      }
      throw new Error(`ruta no mockeada: ${path}`);
    });
    renderScreen("/campaigns/c1/events/e1/edit");
    const user = userEvent.setup();

    await waitFor(() => expect(screen.getByLabelText(/^nombre$/i)).toHaveValue("Evento 1"));
    await user.click(screen.getByRole("button", { name: /^guardar$/i }));

    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith(
        "/campaigns/c1/events/e1",
        expect.objectContaining({
          method: "PATCH",
          body: expect.stringContaining(`"eventDate":"${originalEventDate}"`),
        }),
      ),
    );
  });
});
