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
