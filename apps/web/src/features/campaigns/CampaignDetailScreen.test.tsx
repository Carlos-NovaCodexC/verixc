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

  const lotteryEventDue = {
    id: "e1", name: "Evento lotería", status: "ACTIVA",
    eventDate: new Date(Date.now() - 60_000).toISOString(), selectionMethod: "LOTTERY",
    lotteryName: "Lotería Nacional",
  };

  it("muestra el botón 'Registrar resultado' para un evento LOTTERY, ACTIVA, con eventDate ya pasada y sin sorteo completado, y prellena el nombre de lotería declarado", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce(campaign)
      .mockResolvedValueOnce([lotteryEventDue])
      .mockResolvedValueOnce(undefined); // GET .../draw — sin EventDraw aún (cuerpo vacío real, ver Tarea 12)
    renderScreen();
    const user = userEvent.setup();

    await waitFor(() => expect(screen.getByRole("button", { name: "Registrar resultado" })).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Registrar resultado" }));
    expect(screen.getByLabelText(copy.lottery.lotteryNameLabel)).toHaveValue("Lotería Nacional");
  });

  it("no muestra el botón para un evento BLOCKCHAIN — solo aplica a LOTTERY", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce(campaign)
      .mockResolvedValueOnce([{ ...lotteryEventDue, selectionMethod: "BLOCKCHAIN" }]);
    renderScreen();

    await waitFor(() => expect(screen.getByText("Evento lotería")).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Registrar resultado" })).not.toBeInTheDocument();
  });

  it("no muestra el botón para un evento LOTTERY cuya eventDate todavía no llega", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce(campaign)
      .mockResolvedValueOnce([{ ...lotteryEventDue, eventDate: new Date(Date.now() + 60 * 60_000).toISOString() }]);
    renderScreen();

    await waitFor(() => expect(screen.getByText("Evento lotería")).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Registrar resultado" })).not.toBeInTheDocument();
  });

  it("completa el flujo: abre el formulario, pide step-up, y al confirmar hace el PATCH correcto con stepUpToken real", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string, options?: RequestInit) => {
      if (path === "/campaigns/c1" && !options) return Promise.resolve(campaign);
      if (path === "/campaigns/c1/events") return Promise.resolve([lotteryEventDue]);
      if (path === "/campaigns/c1/events/e1/draw" && !options) return Promise.resolve(undefined);
      if (path === "/auth/step-up/verify") return Promise.resolve({ stepUpToken: "step-up-token-real" });
      if (path === "/campaigns/c1/events/e1/draw/manual" && options?.method === "PATCH") return Promise.resolve({ winnersCount: 2 });
      return Promise.reject(new Error(`ruta no mockeada en el test: ${path} ${options?.method ?? "GET"}`));
    });
    const user = userEvent.setup();
    renderScreen();
    await waitFor(() => expect(screen.getByRole("button", { name: "Registrar resultado" })).toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: "Registrar resultado" }));
    await user.type(screen.getByLabelText(copy.lottery.winningNumberLabel), "07");
    await user.clear(screen.getByLabelText(copy.lottery.lotteryNameLabel));
    await user.type(screen.getByLabelText(copy.lottery.lotteryNameLabel), "Lotería Nacional");
    await user.type(screen.getByLabelText(copy.lottery.officialUrlLabel), "https://loterianacional.example/resultados");
    await user.click(screen.getByRole("button", { name: "Continuar" }));

    await waitFor(() => expect(screen.getByText(copy.lottery.stepUpTitle)).toBeInTheDocument());
    await user.type(screen.getByLabelText(copy.lottery.stepUpCodeLabel), "123456");
    await user.click(screen.getByRole("button", { name: copy.lottery.stepUpConfirm }));

    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith(
      "/campaigns/c1/events/e1/draw/manual",
      expect.objectContaining({
        method: "PATCH",
        body: JSON.stringify({
          stepUpToken: "step-up-token-real", winningNumber: "07",
          lotteryName: "Lotería Nacional", officialUrl: "https://loterianacional.example/resultados", screenshotUrl: null,
        }),
      }),
    ));
  });

  it("muestra 'Código inválido' cuando el step-up responde 401 (código TOTP incorrecto)", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string, options?: RequestInit) => {
      if (path === "/campaigns/c1" && !options) return Promise.resolve(campaign);
      if (path === "/campaigns/c1/events") return Promise.resolve([lotteryEventDue]);
      if (path === "/campaigns/c1/events/e1/draw" && !options) return Promise.resolve(undefined);
      if (path === "/auth/step-up/verify") return Promise.reject(new ApiError(401, "código TOTP inválido"));
      return Promise.reject(new Error(`ruta no mockeada en el test: ${path} ${options?.method ?? "GET"}`));
    });
    const user = userEvent.setup();
    renderScreen();
    await waitFor(() => expect(screen.getByRole("button", { name: "Registrar resultado" })).toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: "Registrar resultado" }));
    await user.type(screen.getByLabelText(copy.lottery.winningNumberLabel), "07");
    await user.type(screen.getByLabelText(copy.lottery.officialUrlLabel), "https://loterianacional.example/resultados");
    await user.click(screen.getByRole("button", { name: "Continuar" }));
    await waitFor(() => expect(screen.getByText(copy.lottery.stepUpTitle)).toBeInTheDocument());
    await user.type(screen.getByLabelText(copy.lottery.stepUpCodeLabel), "000000");
    await user.click(screen.getByRole("button", { name: copy.lottery.stepUpConfirm }));

    await waitFor(() => expect(screen.getByText(copy.lottery.stepUpInvalidCode)).toBeInTheDocument());
  });

  it("muestra un mensaje de rate limit cuando el step-up responde 429", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string, options?: RequestInit) => {
      if (path === "/campaigns/c1" && !options) return Promise.resolve(campaign);
      if (path === "/campaigns/c1/events") return Promise.resolve([lotteryEventDue]);
      if (path === "/campaigns/c1/events/e1/draw" && !options) return Promise.resolve(undefined);
      if (path === "/auth/step-up/verify") return Promise.reject(new ApiError(429, "ThrottlerException: Too Many Requests"));
      return Promise.reject(new Error(`ruta no mockeada en el test: ${path} ${options?.method ?? "GET"}`));
    });
    const user = userEvent.setup();
    renderScreen();
    await waitFor(() => expect(screen.getByRole("button", { name: "Registrar resultado" })).toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: "Registrar resultado" }));
    await user.type(screen.getByLabelText(copy.lottery.winningNumberLabel), "07");
    await user.type(screen.getByLabelText(copy.lottery.officialUrlLabel), "https://loterianacional.example/resultados");
    await user.click(screen.getByRole("button", { name: "Continuar" }));
    await waitFor(() => expect(screen.getByText(copy.lottery.stepUpTitle)).toBeInTheDocument());
    await user.type(screen.getByLabelText(copy.lottery.stepUpCodeLabel), "123456");
    await user.click(screen.getByRole("button", { name: copy.lottery.stepUpConfirm }));

    await waitFor(() => expect(screen.getByText(copy.lottery.stepUpRateLimited)).toBeInTheDocument());
    expect(screen.queryByText(copy.lottery.stepUpInvalidCode)).not.toBeInTheDocument();
  });

  it("muestra un mensaje genérico cuando el step-up falla por un error de servidor/red (no 401 ni 429)", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string, options?: RequestInit) => {
      if (path === "/campaigns/c1" && !options) return Promise.resolve(campaign);
      if (path === "/campaigns/c1/events") return Promise.resolve([lotteryEventDue]);
      if (path === "/campaigns/c1/events/e1/draw" && !options) return Promise.resolve(undefined);
      if (path === "/auth/step-up/verify") return Promise.reject(new ApiError(500, "internal error"));
      return Promise.reject(new Error(`ruta no mockeada en el test: ${path} ${options?.method ?? "GET"}`));
    });
    const user = userEvent.setup();
    renderScreen();
    await waitFor(() => expect(screen.getByRole("button", { name: "Registrar resultado" })).toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: "Registrar resultado" }));
    await user.type(screen.getByLabelText(copy.lottery.winningNumberLabel), "07");
    await user.type(screen.getByLabelText(copy.lottery.officialUrlLabel), "https://loterianacional.example/resultados");
    await user.click(screen.getByRole("button", { name: "Continuar" }));
    await waitFor(() => expect(screen.getByText(copy.lottery.stepUpTitle)).toBeInTheDocument());
    await user.type(screen.getByLabelText(copy.lottery.stepUpCodeLabel), "123456");
    await user.click(screen.getByRole("button", { name: copy.lottery.stepUpConfirm }));

    await waitFor(() => expect(screen.getByText(copy.lottery.stepUpGenericError)).toBeInTheDocument());
  });

  it("muestra el resumen de solo lectura cuando el sorteo ya está COMPLETADO, sin el botón de registrar", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce(campaign)
      .mockResolvedValueOnce([lotteryEventDue])
      .mockResolvedValueOnce({ status: "COMPLETADO", winningNumber: "07", nextAttemptAt: null, winners: [{ orderId: "o1", publicName: "Ana" }] });
    renderScreen();

    await waitFor(() => expect(screen.getByText(copy.lottery.winnersSummary("07", 1))).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Registrar resultado" })).not.toBeInTheDocument();
  });

  const finalizedEvent = {
    id: "e1", name: "Evento finalizado", status: "FINALIZADA",
    eventDate: new Date(Date.now() - 60_000).toISOString(), selectionMethod: "BLOCKCHAIN", lotteryName: null,
  };

  it("muestra los ganadores de un evento FINALIZADA con su contacto, y permite registrar la entrega vía step-up", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string, options?: RequestInit) => {
      if (path === "/campaigns/c1" && !options) return Promise.resolve(campaign);
      if (path === "/campaigns/c1/events") return Promise.resolve([finalizedEvent]);
      if (path === "/campaigns/c1/events/e1/draw/winners" && !options) {
        return Promise.resolve([{
          eventDrawWinnerId: "winner-1", orderId: "order-1", publicName: "Ana Pérez", whatsapp: "+50688887777",
          telegram: null, email: null, quantity: 1, numbers: [7], delivery: null,
        }]);
      }
      if (path === "/auth/step-up/verify") return Promise.resolve({ stepUpToken: "step-up-token-real" });
      if (path === "/campaigns/c1/events/e1/draw/winners/winner-1/delivery" && options?.method === "POST") {
        return Promise.resolve({ id: "delivery-1" });
      }
      return Promise.reject(new Error(`ruta no mockeada en el test: ${path} ${options?.method ?? "GET"}`));
    });
    const user = userEvent.setup();
    renderScreen();

    await waitFor(() => expect(screen.getByText("Ana Pérez")).toBeInTheDocument());
    expect(screen.getByText(/\+50688887777/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: copy.prizes.registerDeliveryButton }));
    await user.type(screen.getByLabelText(copy.prizes.destinationWalletLabel), "0x1111111111111111111111111111111111111111");
    await user.type(screen.getByLabelText(copy.prizes.deliveryTxHashLabel), "0xrealhash");
    await user.type(screen.getByLabelText(copy.prizes.deliveredAtDateLabel), "2026-08-01");
    await user.type(screen.getByLabelText(copy.prizes.deliveredAtTimeLabel), "12:00");
    await user.click(screen.getByRole("button", { name: copy.prizes.submitButton }));

    await waitFor(() => expect(screen.getByText(copy.prizes.stepUpTitle)).toBeInTheDocument());
    await user.type(screen.getByLabelText(copy.prizes.stepUpCodeLabel), "123456");
    await user.click(screen.getByRole("button", { name: copy.prizes.stepUpConfirm }));

    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith(
      "/campaigns/c1/events/e1/draw/winners/winner-1/delivery",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          stepUpToken: "step-up-token-real", destinationWallet: "0x1111111111111111111111111111111111111111",
          deliveryTxHash: "0xrealhash", deliveredAt: new Date("2026-08-01T12:00").toISOString(),
        }),
      }),
    ));
  });

  it("muestra el resumen de solo lectura cuando la entrega ya está registrada, sin el botón", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce(campaign)
      .mockResolvedValueOnce([finalizedEvent])
      .mockResolvedValueOnce([{
        eventDrawWinnerId: "winner-1", orderId: "order-1", publicName: "Ana Pérez", whatsapp: "+50688887777",
        telegram: null, email: null, quantity: 1, numbers: [7],
        delivery: { destinationWallet: "0x1111111111111111111111111111111111111111", deliveryTxHash: "0xrealhash", deliveredAt: "2026-08-01T12:00:00.000Z" },
      }]);
    renderScreen();

    await waitFor(() => expect(screen.getByText(copy.prizes.deliveredSummary("0x1111111111111111111111111111111111111111", "0xrealhash"))).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: copy.prizes.registerDeliveryButton })).not.toBeInTheDocument();
  });
});
