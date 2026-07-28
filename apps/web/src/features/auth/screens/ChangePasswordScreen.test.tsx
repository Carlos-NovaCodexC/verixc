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
import { ChangePasswordScreen } from "./ChangePasswordScreen";

function renderScreen() {
  const setPendingAuth = vi.fn();
  const queryClient = new QueryClient();
  const value = {
    status: "CHANGE_PASSWORD_REQUIRED" as const,
    pendingAuthToken: "pending-token",
    role: null,
    setPendingAuth,
    setAuthenticated: vi.fn(),
    clearSession: vi.fn(),
  };
  render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={value}>
        <ChangePasswordScreen />
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  return { setPendingAuth };
}

describe("ChangePasswordScreen", () => {
  it("muestra un error si las contraseñas no coinciden, sin llamar a la API", async () => {
    renderScreen();
    const user = userEvent.setup();

    await user.type(screen.getByLabelText("Nueva contraseña"), "unaContraseñaSegura2026");
    await user.type(screen.getByLabelText("Confirmar contraseña"), "otra-distinta");
    await user.click(screen.getByRole("button", { name: /continuar/i }));

    expect(screen.getByText("Las contraseñas no coinciden.")).toBeInTheDocument();
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it("envía el cambio y avanza al siguiente gate cuando coinciden", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      status: "TOTP_ENROLLMENT_REQUIRED",
      pendingAuthToken: "nuevo-pending-token",
    });
    const { setPendingAuth } = renderScreen();
    const user = userEvent.setup();

    await user.type(screen.getByLabelText("Nueva contraseña"), "unaContraseñaSegura2026");
    await user.type(screen.getByLabelText("Confirmar contraseña"), "unaContraseñaSegura2026");
    await user.click(screen.getByRole("button", { name: /continuar/i }));

    await waitFor(() =>
      expect(setPendingAuth).toHaveBeenCalledWith("nuevo-pending-token", "TOTP_ENROLLMENT_REQUIRED"),
    );
    expect(apiFetch).toHaveBeenCalledWith(
      "/auth/password/change",
      expect.objectContaining({
        body: JSON.stringify({ pendingAuthToken: "pending-token", newPassword: "unaContraseñaSegura2026" }),
      }),
    );
  });
});
