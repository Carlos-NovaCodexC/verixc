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
import { AuditLogScreen } from "./AuditLogScreen";

const entry = (i: number, over = {}) => ({
  id: `a${i}`, actorUserId: "u1", action: "PAYMENT_AUTO_APPROVED", entityType: "Order", entityId: `order-${i}`, ip: "1.2.3.4", userAgent: "x",
  metadata: { txHash: "0xabc" }, createdAt: new Date(2026, 11, 30, 10, 0, 60 - i).toISOString(), ...over,
});

function renderScreen() {
  const value = { status: "AUTHENTICATED" as const, pendingAuthToken: null, role: "SUPER_ADMIN" as const, setPendingAuth: vi.fn(), setAuthenticated: vi.fn(), clearSession: vi.fn() };
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter><AuthContext.Provider value={value}><AuditLogScreen /></AuthContext.Provider></MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("AuditLogScreen", () => {
  it("lista los eventos con acción, entidad, IP y detalle", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([entry(1)]);
    renderScreen();
    expect(await screen.findByText("PAYMENT_AUTO_APPROVED")).toBeInTheDocument();
    expect(screen.getByText("order-1")).toBeInTheDocument();
    expect(screen.getByText("1.2.3.4")).toBeInTheDocument();
    expect(screen.getByText(/0xabc/)).toBeInTheDocument();
  });

  it("filtra por acción y pide más registros anteriores con «Cargar más»", async () => {
    const mock = apiFetch as unknown as ReturnType<typeof vi.fn>;
    mock.mockResolvedValue(Array.from({ length: 50 }, (_, i) => entry(i)));
    renderScreen();
    await screen.findAllByText("PAYMENT_AUTO_APPROVED");
    await userEvent.click(screen.getByRole("button", { name: "Cargar más" }));
    await waitFor(() => expect(mock.mock.calls.some(([p]) => String(p).includes("before="))).toBe(true));

    await userEvent.type(screen.getByLabelText("Filtrar por acción"), "ORDERS_EXPORTED");
    await userEvent.click(screen.getByRole("button", { name: "Filtrar" }));
    await waitFor(() => expect(mock.mock.calls.some(([p]) => String(p).includes("action=ORDERS_EXPORTED"))).toBe(true));
  });
});
