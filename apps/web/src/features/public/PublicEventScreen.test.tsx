import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../shared/api/http-client", async () => {
  const actual = await vi.importActual<typeof import("../../shared/api/http-client")>("../../shared/api/http-client");
  return { ...actual, apiFetch: vi.fn() };
});

vi.mock("../../shared/turnstile", () => ({
  loadTurnstileScript: vi.fn().mockResolvedValue(undefined),
  renderTurnstile: vi.fn().mockReturnValue("widget-1"),
  removeTurnstile: vi.fn(),
}));

import { apiFetch, ApiError } from "../../shared/api/http-client";
import { renderTurnstile } from "../../shared/turnstile";
import { PublicEventScreen } from "./PublicEventScreen";

function renderScreen() {
  const queryClient = new QueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/participar/c1/e1"]}>
        <Routes>
          <Route path="/participar/:campaignId/:eventId" element={<PublicEventScreen />} />
          <Route path="/ordenes/:accessToken" element={<div>confirmación de orden</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function resolveCaptcha(token: string) {
  const callback = (renderTurnstile as unknown as ReturnType<typeof vi.fn>).mock.calls[0][1].callback;
  act(() => callback(token));
}

const activeEventFixture = {
  id: "e1", name: "Evento 1", prizeDescription: "100 USDT", digitCount: 2, numberPrice: 2, maxBuyersPerNumber: 1,
};

// TanStack Query no garantiza que las dos queryFn de esta pantalla (evento y
// números) se invoquen en el mismo orden en que se declaran los useQuery —
// una cola mockResolvedValueOnce compartida por ambas es frágil porque puede
// asignarle a cada query la respuesta pensada para la otra. Se responde según
// la ruta solicitada en vez de según el orden de la llamada.
function mockApiByPath(handlers: Record<string, () => unknown>) {
  (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string) => {
    const handler = handlers[path];
    if (!handler) throw new Error(`ruta no mockeada en el test: ${path}`);
    const result = handler();
    return result instanceof Error ? Promise.reject(result) : Promise.resolve(result);
  });
}

describe("PublicEventScreen", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("permite seleccionar números, muestra el total, y crea la orden", async () => {
    mockApiByPath({
      "/public/events/e1": () => activeEventFixture,
      "/public/events/e1/numbers": () => [],
      "/events/e1/orders": () => ({ accessToken: "token-123" }),
    });
    renderScreen();
    const user = userEvent.setup();

    await waitFor(() => expect(screen.getByText("Evento 1")).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "05" }));
    await user.click(screen.getByRole("button", { name: "12" }));

    expect(screen.getByText(/Total: 4.00/)).toBeInTheDocument();

    await user.type(screen.getByLabelText(/nombre público/i), "Ana");
    await user.type(screen.getByLabelText(/whatsapp/i), "+50688887777");
    resolveCaptcha("captcha-token");

    await user.click(screen.getByRole("button", { name: /crear orden/i }));

    await waitFor(() => expect(screen.getByText("confirmación de orden")).toBeInTheDocument());
    expect(apiFetch).toHaveBeenCalledWith(
      "/events/e1/orders",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          numbers: [5, 12],
          publicName: "Ana",
          whatsapp: "+50688887777",
          telegram: undefined,
          email: undefined,
          captchaToken: "captcha-token",
        }),
      }),
    );
  });

  it("el botón de crear orden está deshabilitado sin números seleccionados o sin CAPTCHA resuelto", async () => {
    mockApiByPath({
      "/public/events/e1": () => activeEventFixture,
      "/public/events/e1/numbers": () => [],
    });
    renderScreen();

    await waitFor(() => expect(screen.getByText("Evento 1")).toBeInTheDocument());
    expect(screen.getByRole("button", { name: /crear orden/i })).toBeDisabled();
  });

  it("muestra los números no disponibles cuando el backend responde 409", async () => {
    let numbersCallCount = 0;
    mockApiByPath({
      "/public/events/e1": () => activeEventFixture,
      "/public/events/e1/numbers": () => {
        numbersCallCount += 1;
        return numbersCallCount === 1 ? [] : [5];
      },
      "/events/e1/orders": () => new ApiError(409, "números no disponibles", { numbers: [5] }),
    });
    renderScreen();
    const user = userEvent.setup();

    await waitFor(() => expect(screen.getByText("Evento 1")).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "05" }));
    await user.type(screen.getByLabelText(/nombre público/i), "Ana");
    await user.type(screen.getByLabelText(/whatsapp/i), "+50688887777");
    resolveCaptcha("captcha-token");

    await user.click(screen.getByRole("button", { name: /crear orden/i }));

    await waitFor(() => expect(screen.getByText(/algunos números ya no están disponibles/i)).toBeInTheDocument());
  });
});
