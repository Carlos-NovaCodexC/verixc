import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../shared/api/http-client", async () => {
  const actual = await vi.importActual<typeof import("../../shared/api/http-client")>("../../shared/api/http-client");
  return { ...actual, apiFetch: vi.fn() };
});

vi.mock("qrcode", () => ({ default: { toDataURL: vi.fn().mockResolvedValue("data:image/png;base64,FAKE") } }));

import { apiFetch, ApiError } from "../../shared/api/http-client";
import { copy } from "../../shared/copy";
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
  id: "order-1", publicName: "Ana", quantity: 2, totalValue: 4, payableAmount: 4.0137, currency: "USDT_BEP20",
  status: "RESERVADA", expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
  numbers: [{ number: 5 }, { number: 12 }],
};

const noPaymentYet = {
  orderStatus: "RESERVADA", paymentTxHash: null, paymentAmountReceived: null, payableAmount: 4.0137, excessAmount: null,
  staffReviewNote: null, paymentRejectionReason: null,
  receivingWalletAddress: "0x799ed1471831fa771844563e340B76469D468a63",
};

describe("OrderConfirmationScreen", () => {
  it("muestra el estado, la cantidad, el total, y los números de la orden", async () => {
    mockApiByPath({ "/orders/token-123": () => baseOrder, "/orders/token-123/payment": () => noPaymentYet });
    renderScreen();

    await waitFor(() => expect(screen.getByText(/Reservada/)).toBeInTheDocument());
    expect(screen.getByText("05")).toBeInTheDocument();
    expect(screen.getByText("12")).toBeInTheDocument();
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

  it("distingue un error de servidor (500) de una orden inexistente (404) — hallazgo real del checkpoint: ambos mostraban el mismo mensaje engañoso", async () => {
    mockApiByPath({ "/orders/token-123": () => new ApiError(500, "internal server error") });
    renderScreen();
    await waitFor(() => expect(screen.getByText("Ocurrió un error al cargar la orden. Intenta de nuevo en unos momentos.")).toBeInTheDocument());
    expect(screen.queryByText("No se encontró la orden.")).not.toBeInTheDocument();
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

  it("pagó de más: aprobada, con el excedente, aviso de mensaje privado y de que la devolución cuesta la transacción", async () => {
    mockApiByPath({
      "/orders/token-123": () => ({ ...baseOrder, status: "APROBADA" }),
      "/orders/token-123/payment": () => ({ ...noPaymentYet, orderStatus: "APROBADA", paymentAmountReceived: 5, excessAmount: "0.9863" }),
    });
    renderScreen();
    const notice = await screen.findByText(/pagaste de más/i);
    expect(notice).toHaveTextContent("0.9863");
    expect(notice).toHaveTextContent(/mensaje privado/i);
    expect(notice).toHaveTextContent(/costo de la transacción/i);
  });

  it("muestra el monto exacto a pagar (con la firma de decimales) y el aviso destacado de pagar exacto o pegar el hash", async () => {
    mockApiByPath({ "/orders/token-123": () => baseOrder, "/orders/token-123/payment": () => noPaymentYet });
    renderScreen();
    expect(await screen.findByText(/4\.0137/)).toBeInTheDocument();
    expect(screen.getByText(/debes pagar el monto exacto/i)).toHaveTextContent(/pegar el hash/i);
    expect(screen.getByRole("button", { name: /copiar monto/i })).toBeInTheDocument();
  });

  it("orden anterior a E5 (sin monto firmado): muestra el total sin el aviso de monto exacto", async () => {
    mockApiByPath({
      "/orders/token-123": () => ({ ...baseOrder, payableAmount: null }),
      "/orders/token-123/payment": () => ({ ...noPaymentYet, payableAmount: null }),
    });
    renderScreen();
    await waitFor(() => expect(screen.getByText(copy.payments.currencyNetworkNames.USDT_BEP20)).toBeInTheDocument());
    expect(screen.queryByText(/debes pagar el monto exacto/i)).not.toBeInTheDocument();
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

  it("muestra la wallet receptora, el monto con moneda/red, y un QR cuando la orden admite pago", async () => {
    mockApiByPath({ "/orders/token-123": () => baseOrder, "/orders/token-123/payment": () => noPaymentYet });
    renderScreen();

    await waitFor(() => expect(screen.getByText("0x799ed1471831fa771844563e340B76469D468a63")).toBeInTheDocument());
    expect(screen.getByText("4.0137")).toBeInTheDocument();
    expect(screen.getByText(copy.payments.currencyNetworkNames.USDT_BEP20)).toBeInTheDocument();
    expect(await screen.findByAltText(/código qr/i)).toHaveAttribute("src", "data:image/png;base64,FAKE");
    expect(screen.getByRole("button", { name: /copiar dirección/i })).toBeInTheDocument();
  });

  it("el botón copiar copia la dirección de la wallet al portapapeles", async () => {
    mockApiByPath({ "/orders/token-123": () => baseOrder, "/orders/token-123/payment": () => noPaymentYet });
    renderScreen();
    const user = userEvent.setup();
    // Definido después de userEvent.setup() adrede: user-event v14 instala su
    // propio stub de navigator.clipboard durante setup() (para simular
    // copy/paste), pisando cualquier mock definido antes — confirmado
    // reproduciéndolo de forma aislada antes de este fix.
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });

    await waitFor(() => expect(screen.getByText("0x799ed1471831fa771844563e340B76469D468a63")).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: /copiar dirección/i }));

    expect(writeText).toHaveBeenCalledWith("0x799ed1471831fa771844563e340B76469D468a63");
  });

  it("no muestra las instrucciones de pago cuando la orden ya está APROBADA", async () => {
    mockApiByPath({
      "/orders/token-123": () => ({ ...baseOrder, status: "APROBADA" }),
      "/orders/token-123/payment": () => ({ ...noPaymentYet, orderStatus: "APROBADA", paymentAmountReceived: 4 }),
    });
    renderScreen();
    await waitFor(() => expect(screen.getByText(/Aprobada/)).toBeInTheDocument());
    expect(screen.queryByText("0x799ed1471831fa771844563e340B76469D468a63")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /copiar/i })).not.toBeInTheDocument();
  });

  describe("reserva vencida (QA E5)", () => {
    const expired = { ...baseOrder, status: "EXPIRADA", expiresAt: new Date(Date.now() - 60_000).toISOString() };
    const expiredPayment = { ...noPaymentYet, orderStatus: "EXPIRADA" };

    it("permite pegar el hash si ya pagaste, y explica que el pago irá a revisión (sin volver a mostrar cómo pagar)", async () => {
      mockApiByPath({ "/orders/token-123": () => expired, "/orders/token-123/payment": () => expiredPayment });
      renderScreen();
      expect(await screen.findByText(copy.payments.expiredPaidNotice)).toBeInTheDocument();
      expect(screen.getByLabelText(copy.payments.txHashLabel)).toBeInTheDocument();
      expect(screen.queryByText(copy.payments.howToPayTitle)).not.toBeInTheDocument();
    });

    it("tras enviar el hash, un pago tardío válido muestra que quedó en revisión", async () => {
      (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string, init?: { method?: string }) => {
        if (path === "/orders/token-123") return Promise.resolve(expired);
        if (path === "/orders/token-123/payment" && init?.method === "POST")
          return Promise.resolve({ orderStatus: "REQUIERE_REVISION", outcome: "requiere-revision", reason: "pago-tardio" });
        return Promise.resolve(expiredPayment);
      });
      renderScreen();
      await userEvent.type(await screen.findByLabelText(copy.payments.txHashLabel), "0x" + "a".repeat(64));
      await userEvent.click(screen.getByRole("button", { name: copy.payments.submitButton }));
      expect(await screen.findByText(copy.payments.rejectionReasons["pago-tardio"])).toBeInTheDocument();
    });
  });

  describe("pantalla de pago según Mockups v2", () => {
    const TOKEN = "0x55d398326f99059fF775485246999027B3197955";
    const withToken = { ...noPaymentYet, tokenContractAddress: TOKEN };
    beforeEach(() => mockApiByPath({ "/orders/token-123": () => baseOrder, "/orders/token-123/payment": () => withToken }));

    it("muestra el anillo de cuenta regresiva, los números como fichas y el aviso de solo red BSC", async () => {
      renderScreen();
      expect(await screen.findByRole("timer", { name: copy.payments.reservationTimerLabel })).toBeInTheDocument();
      const chips = screen.getByRole("list", { name: copy.payments.yourNumbersLabel });
      expect(within(chips).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["05", "12"]);
      expect(screen.getByText(copy.payments.bscOnlyNotice)).toBeInTheDocument();
    });

    it("solo el monto va grande en monoespaciada; la frase de la red va aparte", async () => {
      renderScreen();
      const amount = await screen.findByText("4.0137");
      expect(amount.className).toMatch(/font-mono/);
      expect(amount.className).toMatch(/text-2xl/);
      expect(screen.getByText(copy.payments.currencyNetworkNames.USDT_BEP20).className).not.toMatch(/font-mono|text-2xl/);
    });

    it("ofrece abrir Trust Wallet y MetaMask con el monto exacto, y guardar el enlace de la orden", async () => {
      renderScreen();
      const trust = await screen.findByRole("link", { name: copy.payments.openTrustWallet });
      expect(trust.getAttribute("href")).toContain("link.trustwallet.com/send");
      expect(trust.getAttribute("href")).toContain("amount=4.0137");
      const meta = screen.getByRole("link", { name: copy.payments.openMetaMask });
      expect(meta.getAttribute("href")).toContain(`/send/${TOKEN}@56/transfer`);
      expect(meta.getAttribute("href")).toContain("uint256=4013700000000000000");

      const writeText = vi.fn().mockResolvedValue(undefined);
      Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
      await userEvent.click(screen.getByRole("button", { name: copy.payments.saveOrderLink }));
      expect(writeText).toHaveBeenCalledWith(window.location.href);
    });

    it("sin contrato configurado oculta los botones de wallet pero mantiene el resto", async () => {
      mockApiByPath({ "/orders/token-123": () => baseOrder, "/orders/token-123/payment": () => ({ ...noPaymentYet, tokenContractAddress: null }) });
      renderScreen();
      await screen.findByText("4.0137");
      expect(screen.queryByRole("link", { name: copy.payments.openTrustWallet })).not.toBeInTheDocument();
    });
  });
});
