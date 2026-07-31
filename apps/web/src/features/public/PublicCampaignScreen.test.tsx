import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../shared/api/http-client", async () => {
  const actual = await vi.importActual<typeof import("../../shared/api/http-client")>("../../shared/api/http-client");
  return { ...actual, apiFetch: vi.fn() };
});

import { apiFetch } from "../../shared/api/http-client";
import { PublicCampaignScreen } from "./PublicCampaignScreen";

function renderScreen() {
  const queryClient = new QueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/participar/c1"]}>
        <Routes>
          <Route path="/participar/:campaignId" element={<PublicCampaignScreen />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("PublicCampaignScreen", () => {
  it("muestra los datos de la campaña y sus eventos activos", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string) => {
      if (path === "/public/campaigns/c1") return Promise.resolve({ id: "c1", name: "Festival Cripto", description: "desc", imageUrl: null, rules: "reglas" });
      if (path === "/public/campaigns/c1/events") return Promise.resolve([{ id: "e1", name: "Evento 1", prizeDescription: "100 USDT", eventDate: "2026-12-01T20:00:00.000Z" }]);
      if (path === "/public/support-channel") return Promise.resolve(null);
      throw new Error(`ruta no mockeada: ${path}`);
    });
    renderScreen();

    await waitFor(() => expect(screen.getByText("Festival Cripto")).toBeInTheDocument());
    expect(screen.getByText("Evento 1")).toBeInTheDocument();
    expect(apiFetch).toHaveBeenCalledWith("/public/campaigns/c1");
    expect(apiFetch).toHaveBeenCalledWith("/public/campaigns/c1/events");
  });

  it("muestra un mensaje cuando la campaña no tiene eventos activos", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string) => {
      if (path === "/public/campaigns/c1") return Promise.resolve({ id: "c1", name: "Festival Cripto", description: "desc", imageUrl: null, rules: "reglas" });
      if (path === "/public/campaigns/c1/events") return Promise.resolve([]);
      if (path === "/public/support-channel") return Promise.resolve(null);
      throw new Error(`ruta no mockeada: ${path}`);
    });
    renderScreen();

    await waitFor(() => expect(screen.getByText("Esta campaña no tiene eventos activos.")).toBeInTheDocument());
  });
});
