import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../shared/api/http-client", async () => {
  const actual = await vi.importActual<typeof import("../../shared/api/http-client")>("../../shared/api/http-client");
  return { ...actual, apiFetch: vi.fn() };
});

import { apiFetch } from "../../shared/api/http-client";
import { AuthContext } from "../auth/hooks/AuthContext";
import { PaymentsReviewScreen } from "./PaymentsReviewScreen";

function renderScreen() {
  const queryClient = new QueryClient();
  const value = {
    status: "AUTHENTICATED" as const, pendingAuthToken: null, role: "OPERATOR" as const,
    setPendingAuth: vi.fn(), setAuthenticated: vi.fn(), clearSession: vi.fn(),
  };
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <AuthContext.Provider value={value}>
          <PaymentsReviewScreen />
        </AuthContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const queue = {
  requiresReview: [{
    orderId: "order-1", accessToken: "token-1", publicName: "Ana", eventId: "event-1",
    totalValue: 10, currency: "USDT_BEP20", status: "REQUIERE_REVISION",
    paymentTxHash: "0xhash", paymentTokenContract: null, paymentAmountReceived: 8,
    paymentSubmittedAt: new Date().toISOString(), staffReviewNote: null,
  }],
  recentlyRejected: [],
  stalePendingVerification: [],
};

describe("PaymentsReviewScreen", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("lista las órdenes que requieren revisión", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(queue);
    renderScreen();
    await waitFor(() => expect(screen.getByText(/Ana/)).toBeInTheDocument());
    expect(screen.getByText(/0xhash/)).toBeInTheDocument();
  });

  it("aprobar llama a PATCH .../payment-review con decision APROBADA", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(queue);
    renderScreen();
    const user = userEvent.setup();
    await waitFor(() => expect(screen.getByText(/Ana/)).toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: /aprobar/i }));

    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith(
        "/orders/order-1/payment-review",
        expect.objectContaining({ method: "PATCH", body: JSON.stringify({ decision: "APROBADA", note: null }) }),
      ),
    );
  });

  it("rechazar sin nota no llama a la API — exige nota primero", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(queue);
    const originalAlert = window.alert;
    window.alert = vi.fn();
    renderScreen();
    const user = userEvent.setup();
    await waitFor(() => expect(screen.getByText(/Ana/)).toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: /rechazar/i }));

    expect(window.alert).toHaveBeenCalled();
    // solo GET (cola de revisión + transferencias sin orden), ningún PATCH
    expect((apiFetch as unknown as ReturnType<typeof vi.fn>).mock.calls.every(([, options]) => !options)).toBe(true);
    window.alert = originalAlert;
  });

  it("rechazar con nota llama a PATCH .../payment-review con decision RECHAZADA y la nota", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(queue);
    renderScreen();
    const user = userEvent.setup();
    await waitFor(() => expect(screen.getByText(/Ana/)).toBeInTheDocument());

    await user.type(screen.getByPlaceholderText(/nota/i), "hash ilegible");
    await user.click(screen.getByRole("button", { name: /rechazar/i }));

    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith(
        "/orders/order-1/payment-review",
        expect.objectContaining({ method: "PATCH", body: JSON.stringify({ decision: "RECHAZADA", note: "hash ilegible" }) }),
      ),
    );
  });

  // Hallazgo real del checkpoint manual: tras decidir una orden, seguía
  // apareciendo en "Requieren revisión" con los mismos botones. El backend
  // ya devuelve el grupo correcto (verificado con la consulta real contra
  // la DB) — esta prueba reproduce el ciclo completo click→mutación→refetch
  // tal como lo vive un admin real, con una segunda respuesta de GET que
  // ya no trae la orden en requiresReview (igual que el backend real).
  it("tras rechazar una orden, la quita de 'Requieren revisión' y la muestra en 'Rechazadas recientes' sin recargar la página", async () => {
    const queueAfterDecision = {
      requiresReview: [],
      recentlyRejected: [{ ...queue.requiresReview[0], status: "RECHAZADA", staffReviewNote: "hash ilegible" }],
      stalePendingVerification: [],
    };
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string, options?: RequestInit) => {
      if (options?.method === "PATCH") return Promise.resolve(undefined);
      return Promise.resolve((apiFetch as unknown as ReturnType<typeof vi.fn>).mock.calls.filter((c: unknown[]) => !(c[1] as RequestInit | undefined)?.method).length <= 1 ? queue : queueAfterDecision);
    });
    renderScreen();
    const user = userEvent.setup();
    await waitFor(() => expect(screen.getByText(/Ana/)).toBeInTheDocument());

    await user.type(screen.getByPlaceholderText(/nota/i), "hash ilegible");
    await user.click(screen.getByRole("button", { name: /rechazar/i }));

    await waitFor(() => expect(screen.getByText("Rechazadas recientes (30 días)")).toBeInTheDocument());
    const requiresReviewSection = screen.getByText("Requieren revisión").closest("section")!;
    expect(requiresReviewSection).toHaveTextContent(/no hay/i);
  });

  describe("aviso de pausa de la revisión automática", () => {
    function mockByPath(status: unknown) {
      (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string) => {
        if (path === "/payments/watcher/status") return Promise.resolve(status);
        if (path === "/payments/incoming-transfers/orphans") return Promise.resolve([]);
        return Promise.resolve(queue);
      });
    }

    it("muestra una alerta visible cuando el vigilante está pausado por el tope de consultas", async () => {
      mockByPath({ month: "2027-01", monthlyCallCap: 1000, usage: [{ provider: "ankr", calls: 1000 }], paused: true });
      renderScreen();
      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent(/revisión automática de pagos está en pausa/i);
      expect(alert).toHaveTextContent(/ankr/i);
    });

    it("no muestra alerta cuando el vigilante funciona con normalidad", async () => {
      mockByPath({ month: "2027-01", monthlyCallCap: 1000, usage: [{ provider: "ankr", calls: 10 }], paused: false });
      renderScreen();
      await waitFor(() => expect(screen.getByText(/Ana/)).toBeInTheDocument());
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });
  });
});
