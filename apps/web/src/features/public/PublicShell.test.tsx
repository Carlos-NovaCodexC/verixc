import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../shared/api/http-client", async () => {
  const actual = await vi.importActual<typeof import("../../shared/api/http-client")>("../../shared/api/http-client");
  return { ...actual, apiFetch: vi.fn() };
});

import { apiFetch } from "../../shared/api/http-client";
import { copy } from "../../shared/copy";
import { PublicShell } from "./PublicShell";

function renderShell() {
  const queryClient = new QueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <PublicShell><p>contenido</p></PublicShell>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("PublicShell — botones de soporte", () => {
  it("no muestra ningún botón si no hay ningún canal activo", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce([]);
    renderShell();

    await waitFor(() => expect(screen.getByText("contenido")).toBeInTheDocument());
    expect(screen.queryByText(copy.public.contactSupportButtonByType.WHATSAPP)).not.toBeInTheDocument();
    expect(screen.queryByText(copy.public.contactSupportButtonByType.TELEGRAM)).not.toBeInTheDocument();
  });

  it("muestra un solo botón con su etiqueta específica cuando hay un único canal activo", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce([
      { type: "WHATSAPP", handle: "50688887777", link: "https://wa.me/50688887777" },
    ]);
    renderShell();

    await waitFor(() => expect(screen.getByText(copy.public.contactSupportButtonByType.WHATSAPP)).toBeInTheDocument());
    expect(screen.getByText(copy.public.contactSupportButtonByType.WHATSAPP).closest("a")).toHaveAttribute("href", "https://wa.me/50688887777");
    expect(screen.queryByText(copy.public.contactSupportButtonByType.TELEGRAM)).not.toBeInTheDocument();
  });

  it("muestra un botón por cada canal activo, cada uno con su propio link, cuando hay varios simultáneamente", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce([
      { type: "WHATSAPP", handle: "50688887777", link: "https://wa.me/50688887777" },
      { type: "TELEGRAM", handle: "verixc_soporte", link: "https://t.me/verixc_soporte" },
    ]);
    renderShell();

    await waitFor(() => expect(screen.getByText(copy.public.contactSupportButtonByType.WHATSAPP)).toBeInTheDocument());
    expect(screen.getByText(copy.public.contactSupportButtonByType.WHATSAPP).closest("a")).toHaveAttribute("href", "https://wa.me/50688887777");
    expect(screen.getByText(copy.public.contactSupportButtonByType.TELEGRAM).closest("a")).toHaveAttribute("href", "https://t.me/verixc_soporte");
  });
});

describe("PublicShell — barra inferior", () => {
  it("incluye la barra de navegación inferior y deja espacio para que no tape el contenido", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce([]);
    renderShell();
    expect(screen.getByRole("navigation", { name: copy.publicNav.ariaLabel })).toBeInTheDocument();
    expect(screen.getByText("contenido").parentElement?.className).toMatch(/pb-\[calc\(6rem\+env\(safe-area-inset-bottom\)\)\]/);
  });

  it("sube los botones de soporte por encima de la barra en móvil", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce([
      { type: "WHATSAPP", handle: "1", link: "https://wa.me/1" },
    ]);
    renderShell();
    const link = await screen.findByText(copy.public.contactSupportButtonByType.WHATSAPP);
    expect(link.closest("div.fixed")?.className).toMatch(/bottom-\[calc\(5rem\+env\(safe-area-inset-bottom\)\)\]/);
  });
});

describe("PublicShell — navegación de escritorio", () => {
  it("muestra arriba (solo escritorio) Inicio, Mis órdenes, Consultar y Reglas, y centra el contenido", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce([]);
    renderShell();
    const nav = screen.getByRole("navigation", { name: copy.publicNav.desktopAriaLabel });
    expect(nav.querySelector("ul")?.className).toMatch(/hidden/);
    expect(nav.querySelector("ul")?.className).toMatch(/md:flex/);
    for (const [label, href] of [[copy.publicNav.home, "/participar"], [copy.publicNav.myOrders, "/mis-ordenes"], [copy.publicNav.consult, "/consultar"], [copy.publicNav.rules, "/reglas"]]) {
      const link = Array.from(nav.querySelectorAll("a")).find((a) => a.textContent === label);
      expect(link?.getAttribute("href")).toBe(href);
    }
    expect(screen.getByText("contenido").parentElement?.className).toMatch(/mx-auto/);
    expect(screen.getByText("contenido").parentElement?.className).toMatch(/max-w-/);
  });
});
