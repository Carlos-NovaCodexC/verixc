import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../shared/api/http-client", async () => {
  const actual = await vi.importActual<typeof import("../../shared/api/http-client")>("../../shared/api/http-client");
  return { ...actual, apiFetch: vi.fn().mockResolvedValue(null) };
});

import { copy } from "../../shared/copy";
import { LandingScreen } from "./LandingScreen";

function renderScreen() {
  const queryClient = new QueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <LandingScreen />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("LandingScreen", () => {
  it("muestra el hero con el slogan oficial y el CTA hacia /participar", () => {
    renderScreen();
    expect(screen.getByText(copy.landing.heroSubtitle)).toBeInTheDocument();
    expect(screen.getByText(copy.landing.heroTagline)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: copy.landing.heroCta })).toHaveAttribute("href", "/participar");
  });

  it("muestra los 5 pasos de Cómo funciona", () => {
    renderScreen();
    copy.landing.howItWorksSteps.forEach((step) => {
      expect(screen.getByText(step)).toBeInTheDocument();
    });
  });

  it("muestra los 5 puntos de Transparencia", () => {
    renderScreen();
    copy.landing.transparencyItems.forEach((item) => {
      expect(screen.getByText(item)).toBeInTheDocument();
    });
  });
});
