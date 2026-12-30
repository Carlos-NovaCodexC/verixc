import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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

describe("AppShell — barra inferior móvil", () => {
  it("SUPER_ADMIN ve Inicio, Pagos, Campañas y Más en la barra «Secciones»", () => {
    renderWithRole("SUPER_ADMIN");
    const nav = screen.getByRole("navigation", { name: "Secciones" });
    expect(nav.className).toContain("md:hidden");
    expect(nav.className).toMatch(/safe-area-inset-bottom/);
    expect(screen.getByRole("link", { name: "Ir a Inicio" })).toHaveAttribute("href", "/admin");
    expect(screen.getByRole("link", { name: "Ir a Pagos" })).toHaveAttribute("href", "/pagos/revision");
    expect(screen.getByRole("link", { name: "Ir a Campañas" })).toHaveAttribute("href", "/campaigns");
    expect(screen.getByRole("button", { name: "Más" })).toBeInTheDocument();
  });

  it("OPERATOR no ve Campañas en la barra", () => {
    renderWithRole("OPERATOR");
    expect(screen.queryByRole("link", { name: "Ir a Campañas" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ir a Pagos" })).toBeInTheDocument();
  });

  it("«Más» abre Usuarios y Soporte (solo SUPER_ADMIN) y Cerrar sesión", async () => {
    renderWithRole("SUPER_ADMIN");
    await userEvent.click(screen.getByRole("button", { name: "Más" }));
    const menu = screen.getByRole("menu");
    expect(within(menu).getByRole("menuitem", { name: "Usuarios" })).toHaveAttribute("href", "/users");
    expect(within(menu).getByRole("menuitem", { name: "Soporte" })).toHaveAttribute("href", "/support-channels");
    expect(within(menu).getByRole("menuitem", { name: "Cerrar sesión" })).toBeInTheDocument();
  });

  it("el contenido deja espacio inferior para no quedar tapado por la barra", () => {
    renderWithRole("SUPER_ADMIN");
    expect(screen.getByText("contenido").parentElement?.className).toMatch(/pb-\[calc\(6rem\+env\(safe-area-inset-bottom\)\)\]/);
  });
});
