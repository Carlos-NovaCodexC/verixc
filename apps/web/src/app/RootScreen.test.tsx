import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

const mockUseAuth = vi.fn();
vi.mock("../features/auth/hooks/AuthContext", () => ({ useAuth: () => mockUseAuth() }));

vi.mock("../shared/api/http-client", async () => {
  const actual = await vi.importActual<typeof import("../shared/api/http-client")>("../shared/api/http-client");
  return { ...actual, apiFetch: vi.fn().mockResolvedValue(null) };
});

import { copy } from "../shared/copy";
import { RootScreen } from "./RootScreen";

function renderAt(initialEntry: string) {
  const queryClient = new QueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/" element={<RootScreen />} />
          <Route path="/admin" element={<div>panel admin</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("RootScreen", () => {
  it("muestra la landing pública cuando no hay sesión", () => {
    mockUseAuth.mockReturnValue({ status: "UNAUTHENTICATED" });
    renderAt("/");
    expect(screen.getByText(copy.landing.heroSubtitle)).toBeInTheDocument();
    expect(screen.queryByText("panel admin")).not.toBeInTheDocument();
  });

  it("redirige a /admin cuando hay sesión autenticada", () => {
    mockUseAuth.mockReturnValue({ status: "AUTHENTICATED" });
    renderAt("/");
    expect(screen.getByText("panel admin")).toBeInTheDocument();
  });

  it("muestra la landing mientras el estado de sesión está cargando", () => {
    mockUseAuth.mockReturnValue({ status: "LOADING" });
    renderAt("/");
    expect(screen.getByText(copy.landing.heroSubtitle)).toBeInTheDocument();
  });
});
