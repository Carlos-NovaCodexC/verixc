import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { AuthContext } from "../../features/auth/hooks/AuthContext";
import { AppShell } from "./AppShell";

function renderWithRole(role: "SUPER_ADMIN" | "OPERATOR" | null) {
  const value = {
    status: "AUTHENTICATED" as const,
    pendingAuthToken: null,
    role,
    setPendingAuth: vi.fn(),
    setAuthenticated: vi.fn(),
    clearSession: vi.fn(),
  };
  return render(
    <AuthContext.Provider value={value}>
      <MemoryRouter>
        <AppShell>
          <p>contenido</p>
        </AppShell>
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

describe("AppShell", () => {
  it("muestra el link a Campañas para SUPER_ADMIN", () => {
    renderWithRole("SUPER_ADMIN");
    expect(screen.getByRole("link", { name: "Campañas" })).toBeInTheDocument();
  });

  it("no muestra el link a Campañas para OPERATOR", () => {
    renderWithRole("OPERATOR");
    expect(screen.queryByRole("link", { name: "Campañas" })).not.toBeInTheDocument();
  });

  it("muestra el link a Revisión de pagos para SUPER_ADMIN, apuntando a /pagos/revision", () => {
    renderWithRole("SUPER_ADMIN");
    expect(screen.getByRole("link", { name: "Revisión de pagos" })).toHaveAttribute("href", "/pagos/revision");
  });

  it("muestra el link a Revisión de pagos para OPERATOR, apuntando a /pagos/revision", () => {
    renderWithRole("OPERATOR");
    expect(screen.getByRole("link", { name: "Revisión de pagos" })).toHaveAttribute("href", "/pagos/revision");
  });

  it("muestra el link a Soporte para SUPER_ADMIN, apuntando a /support-channels", () => {
    renderWithRole("SUPER_ADMIN");
    expect(screen.getByRole("link", { name: "Soporte" })).toHaveAttribute("href", "/support-channels");
  });

  it("no muestra el link a Soporte para OPERATOR", () => {
    renderWithRole("OPERATOR");
    expect(screen.queryByRole("link", { name: "Soporte" })).not.toBeInTheDocument();
  });
});
