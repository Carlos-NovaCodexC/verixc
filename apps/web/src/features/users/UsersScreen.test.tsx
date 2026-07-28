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
import { UsersScreen } from "./UsersScreen";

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
  render(
    <MemoryRouter>
      <QueryClientProvider client={queryClient}>
        <AuthContext.Provider value={value}>
          <UsersScreen />
        </AuthContext.Provider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

describe("UsersScreen", () => {
  it("lista los Operadores devueltos por la API", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: "op-1", email: "operador@verixc.local", isActive: true, totpEnabled: true, mustChangePassword: false },
    ]);
    renderScreen();
    await waitFor(() => expect(screen.getByText("operador@verixc.local")).toBeInTheDocument());
  });

  it("crea un Operador y muestra la contraseña temporal devuelta", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce({ operatorId: "op-2", temporaryPassword: "temporal-xyz" })
      .mockResolvedValueOnce([]);
    renderScreen();
    const user = userEvent.setup();

    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/users"));
    await user.type(screen.getByPlaceholderText("email@verixc.com"), "nuevo@verixc.local");
    await user.click(screen.getByRole("button", { name: /crear operador/i }));

    await waitFor(() => expect(screen.getByText("temporal-xyz")).toBeInTheDocument());
  });
});
