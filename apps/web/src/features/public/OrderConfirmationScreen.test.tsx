import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../shared/api/http-client", async () => {
  const actual = await vi.importActual<typeof import("../../shared/api/http-client")>("../../shared/api/http-client");
  return { ...actual, apiFetch: vi.fn() };
});

import { apiFetch, ApiError } from "../../shared/api/http-client";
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

function mockApiByPath(handlers: Record<string, () => unknown>) {
  (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string) => {
    const handler = handlers[path];
    if (!handler) throw new Error(`ruta no mockeada en el test: ${path}`);
    const result = handler();
    return result instanceof Error ? Promise.reject(result) : Promise.resolve(result);
  });
}

const baseOrder = {
  id: "order-1", publicName: "Ana", quantity: 2, totalValue: 4, currency: "USDT_BEP20",
  status: "RESERVADA", expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
  numbers: [{ number: 5 }, { number: 12 }],
};

const noPaymentYet = {
  orderStatus: "RESERVADA", paymentTxHash: null, paymentAmountReceived: null,
  staffReviewNote: null, paymentRejectionReason: null,
};

describe("OrderConfirmationScreen", () => {
  it("muestra el estado, la cantidad, el total, y los números de la orden", async () => {
    mockApiByPath({ "/orders/token-123": () => baseOrder, "/orders/token-123/payment": () => noPaymentYet });
    renderScreen();

    await waitFor(() => expect(screen.getByText(/Reservada/)).toBeInTheDocument());
    expect(screen.getByText(/5, 12/)).toBeInTheDocument();
  });

  it("muestra la cuenta regresiva cuando la orden está RESERVADA", async () => {
    mockApiByPath({ "/orders/token-123": () => baseOrder, "/orders/token-123/payment": () => noPaymentYet });
    renderScreen();
    await waitFor(() => expect(screen.getByText(/Vence en/)).toBeInTheDocument());
  });

  it("no muestra cuenta regresiva cuando la orden ya no está RESERVADA", async () => {
    mockApiByPath({
      "/orders/token-123": () => ({ ...baseOrder, status: "EXPIRADA", expiresAt: new Date(Date.now() - 60_000).toISOString() }),
      "/orders/token-123/payment": () => ({ ...noPaymentYet, orderStatus: "EXPIRADA" }),
    });
    renderScreen();
    await waitFor(() => expect(screen.getByText(/Expirada/)).toBeInTheDocument());
    expect(screen.queryByText(/Vence en/)).not.toBeInTheDocument();
  });

  it("muestra un mensaje cuando el accessToken no existe (404)", async () => {
    mockApiByPath({ "/orders/token-123": () => new ApiError(404, "no encontrada") });
    renderScreen();
    await waitFor(() => expect(screen.getByText("No se encontró la orden.")).toBeInTheDocument());
  });

  it("permite enviar el hash cuando la orden está RESERVADA, y refresca el estado", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string, options?: RequestInit) => {
      const key = options?.method === "POST" ? `${path}_POST` : path;
      const handlers: Record<string, () => unknown> = {
        "/orders/token-123": () => baseOrder,
        "/orders/token-123/payment": () => noPaymentYet,
        "/orders/token-123/payment_POST": () => ({ orderStatus: "APROBADA", outcome: "aprobado" }),
      };
      const handler = handlers[key];
      if (!handler) throw new Error(`ruta no mockeada: ${key}`);
      return Promise.resolve(handler());
    });
    renderScreen();
    const user = userEvent.setup();

    await waitFor(() => expect(screen.getByLabelText(/hash de la transacción/i)).toBeInTheDocument());
    await user.type(screen.getByLabelText(/hash de la transacción/i), "0x" + "a".repeat(64));
    await user.click(screen.getByRole("button", { name: /enviar comprobante/i }));

    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith(
        "/orders/token-123/payment",
        expect.objectContaining({ method: "POST", body: JSON.stringify({ txHash: "0x" + "a".repeat(64) }) }),
      ),
    );
  });

  it("no muestra el formulario de hash cuando la orden ya está APROBADA", async () => {
    mockApiByPath({
      "/orders/token-123": () => ({ ...baseOrder, status: "APROBADA" }),
      "/orders/token-123/payment": () => ({ ...noPaymentYet, orderStatus: "APROBADA", paymentAmountReceived: 4 }),
    });
    renderScreen();
    await waitFor(() => expect(screen.getByText(/Aprobada/)).toBeInTheDocument());
    expect(screen.queryByLabelText(/hash de la transacción/i)).not.toBeInTheDocument();
  });

  it("muestra el aviso de excedente cuando el monto recibido supera el total esperado", async () => {
    mockApiByPath({
      "/orders/token-123": () => ({ ...baseOrder, status: "APROBADA" }),
      "/orders/token-123/payment": () => ({ ...noPaymentYet, orderStatus: "APROBADA", paymentAmountReceived: 5 }),
    });
    renderScreen();
    await waitFor(() => expect(screen.getByText(/posible que te devolvamos el excedente/i)).toBeInTheDocument());
  });

  it("muestra la nota de revisión manual cuando REQUIERE_REVISION tiene staffReviewNote", async () => {
    mockApiByPath({
      "/orders/token-123": () => ({ ...baseOrder, status: "REQUIERE_REVISION" }),
      "/orders/token-123/payment": () => ({ ...noPaymentYet, orderStatus: "REQUIERE_REVISION", staffReviewNote: "monto levemente insuficiente, contactando al participante" }),
    });
    renderScreen();
    await waitFor(() => expect(screen.getByText(/monto levemente insuficiente/i)).toBeInTheDocument());
  });

  it("muestra el motivo específico de rechazo (hash duplicado) en vez del mensaje genérico", async () => {
    mockApiByPath({
      "/orders/token-123": () => ({ ...baseOrder, status: "RECHAZADA" }),
      "/orders/token-123/payment": () => ({ ...noPaymentYet, orderStatus: "RECHAZADA", paymentRejectionReason: "hash-duplicado" }),
    });
    renderScreen();
    await waitFor(() => expect(screen.getByText(/comprobante ya fue utilizado/i)).toBeInTheDocument());
    expect(screen.queryByText(/verifica el comprobante e inténtalo de nuevo/i)).not.toBeInTheDocument();
  });

  it("muestra el motivo específico de rechazo (wallet incorrecta)", async () => {
    mockApiByPath({
      "/orders/token-123": () => ({ ...baseOrder, status: "RECHAZADA" }),
      "/orders/token-123/payment": () => ({ ...noPaymentYet, orderStatus: "RECHAZADA", paymentRejectionReason: "wallet-incorrecta" }),
    });
    renderScreen();
    await waitFor(() => expect(screen.getByText(/no se envió a la wallet correcta/i)).toBeInTheDocument());
  });

  it("muestra el motivo específico de rechazo (token incorrecto)", async () => {
    mockApiByPath({
      "/orders/token-123": () => ({ ...baseOrder, status: "RECHAZADA" }),
      "/orders/token-123/payment": () => ({ ...noPaymentYet, orderStatus: "RECHAZADA", paymentRejectionReason: "token-incorrecto" }),
    });
    renderScreen();
    await waitFor(() => expect(screen.getByText(/token distinto al esperado/i)).toBeInTheDocument());
  });

  it("muestra el motivo específico de revisión (monto insuficiente) cuando no hay nota manual", async () => {
    mockApiByPath({
      "/orders/token-123": () => ({ ...baseOrder, status: "REQUIERE_REVISION" }),
      "/orders/token-123/payment": () => ({ ...noPaymentYet, orderStatus: "REQUIERE_REVISION", paymentRejectionReason: "monto-insuficiente" }),
    });
    renderScreen();
    await waitFor(() => expect(screen.getByText(/monto recibido fue menor al esperado/i)).toBeInTheDocument());
  });

  it("la nota manual del staff tiene prioridad sobre el motivo automático cuando ambos existen", async () => {
    mockApiByPath({
      "/orders/token-123": () => ({ ...baseOrder, status: "RECHAZADA" }),
      "/orders/token-123/payment": () => ({
        ...noPaymentYet, orderStatus: "RECHAZADA",
        paymentRejectionReason: "hash-duplicado", staffReviewNote: "revisado manualmente, ver ticket #42",
      }),
    });
    renderScreen();
    await waitFor(() => expect(screen.getByText(/ver ticket #42/i)).toBeInTheDocument());
    expect(screen.queryByText(/comprobante ya fue utilizado/i)).not.toBeInTheDocument();
  });

  it("cae al mensaje genérico si el motivo no es uno de los códigos conocidos", async () => {
    mockApiByPath({
      "/orders/token-123": () => ({ ...baseOrder, status: "RECHAZADA" }),
      "/orders/token-123/payment": () => ({ ...noPaymentYet, orderStatus: "RECHAZADA", paymentRejectionReason: "motivo-nuevo-no-mapeado" }),
    });
    renderScreen();
    await waitFor(() => expect(screen.getByText(/verifica el comprobante e inténtalo de nuevo/i)).toBeInTheDocument());
  });
});
