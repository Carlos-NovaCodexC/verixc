import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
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
  id: "e1",
  name: "Evento 1",
  prizeDescription: "100 USDT",
  digitCount: 2,
  numberPrice: 2,
  maxBuyersPerNumber: 2,
  eventDate: new Date(Date.now() + 24 * 60 * 60_000).toISOString(),
  salesCutoffMinutes: 120,
  status: "ACTIVA",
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

async function addNumber(user: ReturnType<typeof userEvent.setup>, value: string) {
  const input = screen.getByLabelText(/^número$/i);
  await user.clear(input);
  await user.type(input, value);
  await user.click(screen.getByRole("button", { name: /agregar/i }));
}

function queryCart(text: string) {
  const list = screen.queryByRole("list", { name: "Tu selección" });
  return list ? within(list).queryByText(text) : null;
}

describe("PublicEventScreen", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("permite escribir un número disponible, agregarlo sin aviso, muestra el total, y crea la orden", async () => {
    mockApiByPath({
      "/public/events/e1": () => activeEventFixture,
      "/public/events/e1/numbers": () => [],
      "/events/e1/orders": () => ({ accessToken: "token-123" }),
    });
    renderScreen();
    const user = userEvent.setup();

    await waitFor(() => expect(screen.getByText("Evento 1")).toBeInTheDocument());
    await addNumber(user, "5");
    await addNumber(user, "12");

    expect(within(screen.getByRole("list", { name: "Tu selección" })).getByText("05")).toBeInTheDocument();
    expect(within(screen.getByRole("list", { name: "Tu selección" })).getByText("12")).toBeInTheDocument();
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
          captchaToken: "captcha-token",
        }),
      }),
    );
  });

  it("rechaza agregar un número agotado (alcanzó maxBuyersPerNumber), con mensaje claro", async () => {
    mockApiByPath({
      "/public/events/e1": () => activeEventFixture,
      "/public/events/e1/numbers": () => [{ number: 5, count: 2 }],
    });
    renderScreen();
    const user = userEvent.setup();

    await waitFor(() => expect(screen.getByText("Evento 1")).toBeInTheDocument());
    await addNumber(user, "05");

    expect(screen.getByText(/ese número ya no está disponible/i)).toBeInTheDocument();
    expect(queryCart("05")).not.toBeInTheDocument();
  });

  it("permite agregar un número parcialmente ocupado, con un aviso visible", async () => {
    mockApiByPath({
      "/public/events/e1": () => activeEventFixture,
      "/public/events/e1/numbers": () => [{ number: 7, count: 1 }],
    });
    renderScreen();
    const user = userEvent.setup();

    await waitFor(() => expect(screen.getByText("Evento 1")).toBeInTheDocument());
    await addNumber(user, "7");

    expect(within(screen.getByRole("list", { name: "Tu selección" })).getByText("07")).toBeInTheDocument();
    expect(screen.getByText(/ya fue elegido por 1 de 2 cupos disponibles/i)).toBeInTheDocument();
  });

  it("rechaza agregar el mismo número dos veces", async () => {
    mockApiByPath({
      "/public/events/e1": () => activeEventFixture,
      "/public/events/e1/numbers": () => [],
    });
    renderScreen();
    const user = userEvent.setup();

    await waitFor(() => expect(screen.getByText("Evento 1")).toBeInTheDocument());
    await addNumber(user, "5");
    await addNumber(user, "5");

    expect(screen.getByText(/ese número ya está en tu lista/i)).toBeInTheDocument();
    expect(within(screen.getByRole("list", { name: "Tu selección" })).getAllByText("05")).toHaveLength(1);
  });

  it("rechaza un número fuera de rango para el digitCount del evento", async () => {
    mockApiByPath({
      "/public/events/e1": () => activeEventFixture,
      "/public/events/e1/numbers": () => [],
    });
    renderScreen();
    const user = userEvent.setup();

    await waitFor(() => expect(screen.getByText("Evento 1")).toBeInTheDocument());
    await addNumber(user, "150");

    expect(screen.getByText(/el número debe estar entre 0 y 99/i)).toBeInTheDocument();
  });

  it("el botón Al azar agrega un número libre a la selección", async () => {
    mockApiByPath({
      "/public/events/e1": () => activeEventFixture,
      "/public/events/e1/numbers": () => [],
    });
    renderScreen();
    const user = userEvent.setup();

    await waitFor(() => expect(screen.getByText("Evento 1")).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Al azar" }));
    expect(within(screen.getByRole("list", { name: "Tu selección" })).getAllByRole("button", { name: /quitar/i })).toHaveLength(1);
  });

  it("permite quitar un número ya agregado", async () => {
    mockApiByPath({
      "/public/events/e1": () => activeEventFixture,
      "/public/events/e1/numbers": () => [],
    });
    renderScreen();
    const user = userEvent.setup();

    await waitFor(() => expect(screen.getByText("Evento 1")).toBeInTheDocument());
    await addNumber(user, "5");
    expect(within(screen.getByRole("list", { name: "Tu selección" })).getByText("05")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /quitar/i }));
    expect(queryCart("05")).not.toBeInTheDocument();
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
        return numbersCallCount === 1 ? [] : [{ number: 5, count: 1 }];
      },
      "/events/e1/orders": () => new ApiError(409, "números no disponibles", { numbers: [5] }),
    });
    renderScreen();
    const user = userEvent.setup();

    await waitFor(() => expect(screen.getByText("Evento 1")).toBeInTheDocument());
    await addNumber(user, "5");
    await user.type(screen.getByLabelText(/nombre público/i), "Ana");
    await user.type(screen.getByLabelText(/whatsapp/i), "+50688887777");
    resolveCaptcha("captcha-token");

    await user.click(screen.getByRole("button", { name: /crear orden/i }));

    await waitFor(() => expect(screen.getByText(/algunos números ya no están disponibles/i)).toBeInTheDocument());
  });

  it("muestra un mensaje de ventas cerradas y oculta el formulario cuando el margen de corte ya pasó", async () => {
    mockApiByPath({
      "/public/events/e1": () => ({
        ...activeEventFixture,
        eventDate: new Date(Date.now() + 30 * 60_000).toISOString(),
        salesCutoffMinutes: 120,
      }),
      "/public/events/e1/numbers": () => [],
    });
    renderScreen();

    await waitFor(() => expect(screen.getByText("Evento 1")).toBeInTheDocument());
    expect(screen.getByText(/las ventas para este evento ya cerraron/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/nombre público/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/^número$/i)).not.toBeInTheDocument();
  });

  it("muestra el formulario normalmente cuando el margen de corte todavía no llega", async () => {
    mockApiByPath({
      "/public/events/e1": () => ({
        ...activeEventFixture,
        eventDate: new Date(Date.now() + 3 * 60 * 60_000).toISOString(),
        salesCutoffMinutes: 120,
      }),
      "/public/events/e1/numbers": () => [],
    });
    renderScreen();

    await waitFor(() => expect(screen.getByText("Evento 1")).toBeInTheDocument());
    expect(screen.queryByText(/las ventas para este evento ya cerraron/i)).not.toBeInTheDocument();
    expect(screen.getByLabelText(/nombre público/i)).toBeInTheDocument();
  });

  it("muestra el nombre de la lotería declarado cuando selectionMethod es LOTTERY", async () => {
    mockApiByPath({
      "/public/events/e1": () => ({ ...activeEventFixture, selectionMethod: "LOTTERY", lotteryName: "Lotería Nacional" }),
      "/public/events/e1/numbers": () => [],
    });
    renderScreen();

    await waitFor(() => expect(screen.getByText("Evento 1")).toBeInTheDocument());
    expect(screen.getByText("Sorteo realizado por: Lotería Nacional")).toBeInTheDocument();
  });

  it("no muestra información de lotería cuando selectionMethod es BLOCKCHAIN", async () => {
    mockApiByPath({
      "/public/events/e1": () => ({ ...activeEventFixture, selectionMethod: "BLOCKCHAIN", lotteryName: null }),
      "/public/events/e1/numbers": () => [],
    });
    renderScreen();

    await waitFor(() => expect(screen.getByText("Evento 1")).toBeInTheDocument());
    expect(screen.queryByText(/sorteo realizado por/i)).not.toBeInTheDocument();
  });

  it("no muestra información de lotería si es LOTTERY pero lotteryName no fue declarado", async () => {
    mockApiByPath({
      "/public/events/e1": () => ({ ...activeEventFixture, selectionMethod: "LOTTERY", lotteryName: null }),
      "/public/events/e1/numbers": () => [],
    });
    renderScreen();

    await waitFor(() => expect(screen.getByText("Evento 1")).toBeInTheDocument());
    expect(screen.queryByText(/sorteo realizado por/i)).not.toBeInTheDocument();
  });

  it("muestra el link 'Ver auditoría de este evento' apuntando a la ruta correcta", async () => {
    mockApiByPath({
      "/public/events/e1": () => activeEventFixture,
      "/public/events/e1/numbers": () => [],
    });
    renderScreen();

    await waitFor(() => expect(screen.getByText("Evento 1")).toBeInTheDocument());
    expect(screen.getByRole("link", { name: "Ver auditoría de este evento" })).toHaveAttribute(
      "href", "/participar/c1/e1/auditoria",
    );
  });

  it("cuando el evento está FINALIZADA, muestra el mensaje de evento finalizado y oculta el formulario de compra", async () => {
    mockApiByPath({
      "/public/events/e1": () => ({ ...activeEventFixture, status: "FINALIZADA" }),
      "/public/events/e1/numbers": () => [],
    });
    renderScreen();

    await waitFor(() => expect(screen.getByText("Evento 1")).toBeInTheDocument());
    expect(screen.getByText(/este evento ya finalizó/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/^número$/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/nombre público/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/las ventas para este evento ya cerraron/i)).not.toBeInTheDocument();
  });

  it("cuando el evento está FINALIZADA, el link 'Ver auditoría de este evento' sigue visible y funcional", async () => {
    mockApiByPath({
      "/public/events/e1": () => ({ ...activeEventFixture, status: "FINALIZADA" }),
      "/public/events/e1/numbers": () => [],
    });
    renderScreen();

    await waitFor(() => expect(screen.getByText("Evento 1")).toBeInTheDocument());
    expect(screen.getByRole("link", { name: "Ver auditoría de este evento" })).toHaveAttribute(
      "href", "/participar/c1/e1/auditoria",
    );
  });
});

describe("PublicEventScreen — cuadrícula de números", () => {
  beforeEach(() => vi.clearAllMocks());

  it("tocar un número de la cuadrícula lo agrega a la selección y volver a tocarlo lo quita; escribir un número salta a su bloque", async () => {
    mockApiByPath({
      "/public/events/e1": () => ({ ...activeEventFixture, digitCount: 3 }),
      "/public/events/e1/numbers": () => [{ number: 7, count: 2 }],
      "/public/support-channel": () => [],
    });
    renderScreen();
    const user = userEvent.setup();
    expect(await screen.findByRole("button", { name: "007, agotado" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "012" }));
    expect(screen.getByRole("button", { name: "012, seleccionado" })).toBeInTheDocument();
    expect(screen.getByText(/Números seleccionados: 1/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "012, seleccionado" }));
    expect(screen.getByText(/Números seleccionados: 0/)).toBeInTheDocument();

    await user.type(screen.getByLabelText(/^número$/i), "456");
    expect(screen.getByRole("group", { name: /Números 400 a 499/ })).toBeInTheDocument();
  });
});
