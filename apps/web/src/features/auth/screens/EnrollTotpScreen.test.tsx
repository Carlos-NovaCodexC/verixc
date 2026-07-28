import { StrictMode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

vi.mock("qrcode", () => ({ default: { toDataURL: vi.fn().mockResolvedValue("data:image/png;base64,FAKE") } }));

vi.mock("../../../shared/api/http-client", async () => {
  const actual = await vi.importActual<typeof import("../../../shared/api/http-client")>(
    "../../../shared/api/http-client",
  );
  return { ...actual, apiFetch: vi.fn() };
});

import { apiFetch } from "../../../shared/api/http-client";
import { AuthContext } from "../hooks/AuthContext";
import { EnrollTotpScreen } from "./EnrollTotpScreen";

function renderScreen() {
  const setAuthenticated = vi.fn();
  const queryClient = new QueryClient();
  const value = {
    status: "TOTP_ENROLLMENT_REQUIRED" as const,
    pendingAuthToken: "pending-token",
    role: null,
    setPendingAuth: vi.fn(),
    setAuthenticated,
    clearSession: vi.fn(),
  };
  render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={value}>
        <EnrollTotpScreen />
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  return { setAuthenticated };
}

describe("EnrollTotpScreen", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("muestra el QR y el secreto manual tras solicitar el enrolamiento", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      secret: "PLAIN-SECRET",
      otpAuthUri: "otpauth://totp/VERIXC:admin@verixc.local?secret=PLAIN-SECRET",
    });
    renderScreen();

    await waitFor(() => expect(screen.getByAltText(/código qr/i)).toBeInTheDocument());
    expect(screen.getByText(/PLAIN-SECRET/)).toBeInTheDocument();
  });

  it("al confirmar con un código válido muestra los códigos de respaldo, y al reconocerlos autentica", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({ secret: "PLAIN-SECRET", otpAuthUri: "otpauth://totp/x" })
      .mockResolvedValueOnce({ accessToken: "final-access-token", backupCodes: Array.from({ length: 10 }, (_, i) => `code-${i}`) });
    const { setAuthenticated } = renderScreen();
    const user = userEvent.setup();

    await waitFor(() => expect(screen.getByLabelText(/código de 6 dígitos/i)).toBeInTheDocument());
    await user.type(screen.getByLabelText(/código de 6 dígitos/i), "123456");
    await user.click(screen.getByRole("button", { name: /confirmar/i }));

    await waitFor(() => expect(screen.getByText("code-0")).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: /ya guardé mis códigos/i }));

    expect(setAuthenticated).toHaveBeenCalledWith("final-access-token");
  });

  it("solo invoca apiFetch una sola vez incluso bajo StrictMode (doble montaje)", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      secret: "PLAIN-SECRET",
      otpAuthUri: "otpauth://totp/VERIXC:admin@verixc.local?secret=PLAIN-SECRET",
    });

    const setAuthenticated = vi.fn();
    const queryClient = new QueryClient();
    const value = {
      status: "TOTP_ENROLLMENT_REQUIRED" as const,
      pendingAuthToken: "pending-token",
      role: null,
      setPendingAuth: vi.fn(),
      setAuthenticated,
      clearSession: vi.fn(),
    };

    render(
      <StrictMode>
        <QueryClientProvider client={queryClient}>
          <AuthContext.Provider value={value}>
            <EnrollTotpScreen />
          </AuthContext.Provider>
        </QueryClientProvider>
      </StrictMode>,
    );

    await waitFor(() => expect(screen.getByAltText(/código qr/i)).toBeInTheDocument());

    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(apiFetch).toHaveBeenCalledWith("/auth/2fa/enroll", expect.any(Object));
  });

  it("muestra error si el enrolamiento inicial falla", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("Error de red"));
    renderScreen();

    await waitFor(() => expect(screen.getByText(/No se pudo generar el código de verificación/i)).toBeInTheDocument());
    expect(screen.queryByText(/Generando código/i)).not.toBeInTheDocument();
  });
});
