import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../../shared/api/http-client", async () => {
  const actual = await vi.importActual<typeof import("../../../shared/api/http-client")>(
    "../../../shared/api/http-client",
  );
  return { ...actual, apiFetch: vi.fn() };
});

import { apiFetch } from "../../../shared/api/http-client";
import { AuthContext } from "../hooks/AuthContext";
import { LoginScreen } from "./LoginScreen";

function renderScreen() {
  const setPendingAuth = vi.fn();
  const queryClient = new QueryClient();
  const value = {
    status: "UNAUTHENTICATED" as const,
    pendingAuthToken: null,
    role: null,
    setPendingAuth,
    setAuthenticated: vi.fn(),
    clearSession: vi.fn(),
  };
  render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={value}>
        <LoginScreen />
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  return { setPendingAuth };
}

describe("LoginScreen", () => {
  it("llama a setPendingAuth con el pendingAuthToken y el status devueltos", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      status: "TOTP_VERIFICATION_REQUIRED",
      pendingAuthToken: "token-abc",
    });
    const { setPendingAuth } = renderScreen();
    const user = userEvent.setup();

    await user.type(screen.getByLabelText("Email"), "admin@verixc.local");
    await user.type(screen.getByLabelText("Contraseña"), "unaContraseñaSegura2026");
    await user.click(screen.getByRole("button", { name: /ingresar/i }));

    await waitFor(() => expect(setPendingAuth).toHaveBeenCalledWith("token-abc", "TOTP_VERIFICATION_REQUIRED"));
  });

  it("muestra un mensaje de error si las credenciales son inválidas", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("credenciales inválidas"));
    renderScreen();
    const user = userEvent.setup();

    await user.type(screen.getByLabelText("Email"), "admin@verixc.local");
    await user.type(screen.getByLabelText("Contraseña"), "mala");
    await user.click(screen.getByRole("button", { name: /ingresar/i }));

    await waitFor(() => expect(screen.getByText("Credenciales inválidas.")).toBeInTheDocument());
  });
});
