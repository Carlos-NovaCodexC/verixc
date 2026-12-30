import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { PublicBottomNav } from "./PublicBottomNav";

function renderAt(path: string) {
  return render(<MemoryRouter initialEntries={[path]}><PublicBottomNav /></MemoryRouter>);
}

describe("PublicBottomNav", () => {
  it("muestra Inicio, Mis órdenes, Consultar y Reglas con sus rutas", () => {
    renderAt("/participar");
    const nav = screen.getByRole("navigation", { name: "Navegación principal" });
    expect(nav).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Inicio/ })).toHaveAttribute("href", "/participar");
    expect(screen.getByRole("link", { name: /Mis órdenes/ })).toHaveAttribute("href", "/mis-ordenes");
    expect(screen.getByRole("link", { name: /Consultar/ })).toHaveAttribute("href", "/consultar");
    expect(screen.getByRole("link", { name: /Reglas/ })).toHaveAttribute("href", "/reglas");
  });

  it("marca la pestaña activa con aria-current", () => {
    renderAt("/reglas");
    expect(screen.getByRole("link", { name: /Reglas/ })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: /Inicio/ })).not.toHaveAttribute("aria-current");
  });

  it("solo se muestra en móvil y respeta la zona segura del iPhone", () => {
    renderAt("/participar");
    const nav = screen.getByRole("navigation", { name: "Navegación principal" });
    expect(nav.className).toContain("md:hidden");
    expect(nav.className).toContain("fixed");
    expect(nav.style.paddingBottom || nav.className).toMatch(/safe-area-inset-bottom/);
  });
});
