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

describe("PublicShell — botón de soporte", () => {
  it("no muestra el botón si no hay ningún canal activo", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce(null);
    renderShell();

    await waitFor(() => expect(screen.getByText("contenido")).toBeInTheDocument());
    expect(screen.queryByText(copy.public.contactSupportButton)).not.toBeInTheDocument();
  });

  it("muestra el botón con el link correcto cuando hay un canal activo", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ type: "WHATSAPP", handle: "50688887777", link: "https://wa.me/50688887777" });
    renderShell();

    await waitFor(() => expect(screen.getByText(copy.public.contactSupportButton)).toBeInTheDocument());
    expect(screen.getByText(copy.public.contactSupportButton).closest("a")).toHaveAttribute("href", "https://wa.me/50688887777");
  });
});
