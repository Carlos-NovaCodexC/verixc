import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

const mockUseAuth = vi.fn();
vi.mock("../features/auth/hooks/AuthContext", () => ({ useAuth: () => mockUseAuth() }));

import { RootScreen } from "./RootScreen";

function renderAt(initialEntry: string) {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/" element={<RootScreen />} />
        <Route path="/admin" element={<div>panel admin</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("RootScreen", () => {
  it("muestra la landing pública cuando no hay sesión", () => {
    mockUseAuth.mockReturnValue({ status: "UNAUTHENTICATED" });
    renderAt("/");
    expect(screen.getByText("VERIXC")).toBeInTheDocument();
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
    expect(screen.getByText("VERIXC")).toBeInTheDocument();
  });
});
