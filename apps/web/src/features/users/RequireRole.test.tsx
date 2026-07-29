import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { AuthContext } from "../auth/hooks/AuthContext";
import { RequireRole } from "./RequireRole";

function renderWithRole(role: "SUPER_ADMIN" | "OPERATOR" | null) {
  const value = {
    status: "AUTHENTICATED" as const,
    pendingAuthToken: null,
    role,
    setPendingAuth: () => {},
    setAuthenticated: () => {},
    clearSession: () => {},
  };
  return render(
    <AuthContext.Provider value={value}>
      <MemoryRouter initialEntries={["/users"]}>
        <Routes>
          <Route
            path="/users"
            element={
              <RequireRole role="SUPER_ADMIN">
                <div>panel de usuarios</div>
              </RequireRole>
            }
          />
          <Route path="/" element={<div>dashboard</div>} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

function renderWithRoleArray(role: "SUPER_ADMIN" | "OPERATOR" | null) {
  const value = {
    status: "AUTHENTICATED" as const,
    pendingAuthToken: null,
    role,
    setPendingAuth: () => {},
    setAuthenticated: () => {},
    clearSession: () => {},
  };
  return render(
    <AuthContext.Provider value={value}>
      <MemoryRouter initialEntries={["/orders"]}>
        <Routes>
          <Route
            path="/orders"
            element={
              <RequireRole role={["SUPER_ADMIN", "OPERATOR"]}>
                <div>panel de órdenes</div>
              </RequireRole>
            }
          />
          <Route path="/" element={<div>dashboard</div>} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

describe("RequireRole", () => {
  it("muestra el contenido si el rol coincide", () => {
    renderWithRole("SUPER_ADMIN");
    expect(screen.getByText("panel de usuarios")).toBeInTheDocument();
  });

  it("redirige a / si el rol no coincide", () => {
    renderWithRole("OPERATOR");
    expect(screen.getByText("dashboard")).toBeInTheDocument();
  });

  it("con un arreglo de roles, muestra el contenido si el rol actual está incluido", () => {
    renderWithRoleArray("OPERATOR");
    expect(screen.getByText("panel de órdenes")).toBeInTheDocument();
  });

  it("con un arreglo de roles, redirige a / si el rol actual no está incluido", () => {
    renderWithRoleArray(null);
    expect(screen.getByText("dashboard")).toBeInTheDocument();
  });
});
