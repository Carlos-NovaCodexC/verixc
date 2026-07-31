import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("../shared/api/http-client", async () => {
  const actual = await vi.importActual<typeof import("../shared/api/http-client")>("../shared/api/http-client");
  return { ...actual, apiFetch: vi.fn() };
});

import { apiFetch } from "../shared/api/http-client";
import { AuthProvider } from "../features/auth/hooks/AuthContext";
import { App } from "./App";

describe("App", () => {
  it("redirige a un usuario no autenticado a la pantalla de login", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("401"));
    const queryClient = new QueryClient();
    // "/" ahora es la landing pública (RootScreen, Módulo 8) — para probar
    // la redirección de rutas protegidas se navega a /admin, el nuevo home
    // del panel autenticado.
    window.history.pushState({}, "", "/admin");

    render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <App />
        </AuthProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => expect(screen.getByLabelText("Email")).toBeInTheDocument());
  });
});
