import { MemoryRouter, Route, Routes } from "react-router-dom";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AuthContext, AuthStatus } from "../features/auth/hooks/AuthContext";
import { Gate } from "./Gate";

function renderWithStatus(status: AuthStatus, initialPath: string) {
  const value = { status, pendingAuthToken: null, role: null, setPendingAuth: () => {}, setAuthenticated: () => {}, clearSession: () => {} };
  return render(
    <AuthContext.Provider value={value}>
      <MemoryRouter initialEntries={[initialPath]}>
        <Routes>
          <Route path="*" element={<Gate><div>contenido protegido</div></Gate>} />
          <Route path="/login" element={<div>pantalla de login</div>} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

describe("Gate", () => {
  it("redirige a /login si no está autenticado", () => {
    renderWithStatus("UNAUTHENTICATED", "/");
    expect(screen.getByText("pantalla de login")).toBeInTheDocument();
  });

  it("muestra el contenido si el estado ya coincide con la ruta actual", () => {
    renderWithStatus("AUTHENTICATED", "/");
    expect(screen.getByText("contenido protegido")).toBeInTheDocument();
  });

  it("muestra un estado de carga mientras status=LOADING", () => {
    renderWithStatus("LOADING", "/");
    expect(screen.getByText(/cargando/i)).toBeInTheDocument();
  });
});
