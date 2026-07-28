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
import { VerifyTotpScreen } from "./VerifyTotpScreen";

function renderScreen() {
  const setAuthenticated = vi.fn();
  const queryClient = new QueryClient();
  const value = {
    status: "TOTP_VERIFICATION_REQUIRED" as const,
    pendingAuthToken: "pending-token",
    role: null,
    setPendingAuth: vi.fn(),
    setAuthenticated,
    clearSession: vi.fn(),
  };
  render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={value}>
        <VerifyTotpScreen />
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  return { setAuthenticated };
}

describe("VerifyTotpScreen", () => {
  it("autentica con un código válido", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ accessToken: "access-token" });
    const { setAuthenticated } = renderScreen();
    const user = userEvent.setup();

    await user.type(screen.getByLabelText(/código de autenticación/i), "123456");
    await user.click(screen.getByRole("button", { name: /verificar/i }));

    await waitFor(() => expect(setAuthenticated).toHaveBeenCalledWith("access-token"));
  });

  it("muestra un error con un código inválido", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("código 2FA inválido"));
    renderScreen();
    const user = userEvent.setup();

    await user.type(screen.getByLabelText(/código de autenticación/i), "000000");
    await user.click(screen.getByRole("button", { name: /verificar/i }));

    await waitFor(() => expect(screen.getByText("Código inválido.")).toBeInTheDocument());
  });
});
