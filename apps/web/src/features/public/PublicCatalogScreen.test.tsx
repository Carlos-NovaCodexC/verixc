import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../shared/api/http-client", async () => {
  const actual = await vi.importActual<typeof import("../../shared/api/http-client")>("../../shared/api/http-client");
  return { ...actual, apiFetch: vi.fn() };
});

import { apiFetch } from "../../shared/api/http-client";
import { PublicCatalogScreen } from "./PublicCatalogScreen";

function renderScreen() {
  const queryClient = new QueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <PublicCatalogScreen />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("PublicCatalogScreen", () => {
  it("lista las campañas activas sin requerir autenticación", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: "c1", name: "Festival Cripto", currency: "USDT_BEP20", eventCount: 2 },
    ]);
    renderScreen();

    await waitFor(() => expect(screen.getByText("Festival Cripto")).toBeInTheDocument());
    expect(apiFetch).toHaveBeenCalledWith("/public/campaigns");
  });

  it("muestra un mensaje cuando no hay campañas activas", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    renderScreen();

    await waitFor(() => expect(screen.getByText("No hay campañas activas en este momento.")).toBeInTheDocument());
  });
});
