import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../shared/api/http-client", async () => {
  const actual = await vi.importActual<typeof import("../../shared/api/http-client")>("../../shared/api/http-client");
  return { ...actual, apiFetch: vi.fn() };
});

import { apiFetch } from "../../shared/api/http-client";
import { AuthContext } from "../auth/hooks/AuthContext";
import { copy } from "../../shared/copy";
import { AnalyticsScreen } from "./AnalyticsScreen";

function renderScreen(role: "SUPER_ADMIN" | "OPERATOR") {
  const queryClient = new QueryClient();
  const value = {
    status: "AUTHENTICATED" as const,
    pendingAuthToken: null,
    role,
    setPendingAuth: vi.fn(),
    setAuthenticated: vi.fn(),
    clearSession: vi.fn(),
  };
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <AuthContext.Provider value={value}>
          <AnalyticsScreen />
        </AuthContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const OVERVIEW_FIXTURE = {
  totalOrders: 10,
  conversionRate: 0.6,
  revenueByCurrency: { USDT_BEP20: 120, USDC_BEP20: 0 },
  ordersByStatus: {
    RESERVADA: 1, PAGO_EN_VERIFICACION: 0, APROBADA: 6, RECHAZADA: 0, EXPIRADA: 3, CANCELADA: 0, REQUIERE_REVISION: 0,
  },
  drawsCompleted: 4,
  prizeDeliveries: { delivered: 3, pending: 1 },
};

describe("AnalyticsScreen", () => {
  it("Operador ve el mensaje de bienvenida y no llama a ningún endpoint de analíticas", async () => {
    renderScreen("OPERATOR");

    expect(await screen.findByText(copy.dashboard.welcome)).toBeInTheDocument();
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it("Super Admin ve un estado de carga mientras llegan los datos", () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockReturnValue(new Promise(() => undefined));
    renderScreen("SUPER_ADMIN");

    expect(screen.getByText(copy.analytics.loading)).toBeInTheDocument();
  });

  it("Super Admin ve los KPIs globales una vez cargan los datos", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string) =>
      path === "/analytics/overview" ? Promise.resolve(OVERVIEW_FIXTURE) : Promise.resolve([]),
    );
    renderScreen("SUPER_ADMIN");

    expect(await screen.findByText("10")).toBeInTheDocument();
    expect(screen.getByText("4")).toBeInTheDocument();
    expect(screen.getByText("3 / 1")).toBeInTheDocument();
  });

  it("la tasa de conversión nunca aparece sin la distribución de órdenes por estado, en la misma vista", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string) =>
      path === "/analytics/overview" ? Promise.resolve(OVERVIEW_FIXTURE) : Promise.resolve([]),
    );
    renderScreen("SUPER_ADMIN");

    expect(await screen.findByText("60%")).toBeInTheDocument();
    expect(screen.getByText(copy.analytics.orderStatusDistributionTitle)).toBeInTheDocument();
    expect(screen.getByText(`${copy.orders.statusNames.APROBADA}: 6`)).toBeInTheDocument();
    expect(screen.getByText(`${copy.orders.statusNames.EXPIRADA}: 3`)).toBeInTheDocument();
  });
});
